// Collects evidence for an issue (issue text, linked files, contribution guide, related PRs/issues) and caches it.
import { query, withTransaction } from '../../config/database.js';
import { ghGet, GitHubRateLimitError, contentFileSchema } from '../../integrations/github/client.js';
import { extractFromIssue, snippetWindow, isSafeRepoPath, clip, buildGuidance } from './extract.js';
import * as issues from '../issues/issues.repository.js';

const MAX_SOURCE_BYTES = 300_000;
const MAX_ITEMS = 25;
const FRESH_MS = 24 * 3600 * 1000;

/** Text of one repository file, or null if it is missing, too big or binary. */
async function fetchText(fullName, path, ref) {
  if (!isSafeRepoPath(path)) return null;
  try {
    const res = await ghGet(`/repos/${fullName}/contents/${path}`, ref ? { ref } : {});
    const f = contentFileSchema.safeParse(res.data);
    if (!f.success || f.data.size > MAX_SOURCE_BYTES || f.data.encoding !== 'base64') return null;
    const text = Buffer.from(f.data.content ?? '', 'base64').toString('utf8');
    if (text.includes('\u0000')) return null;
    return { text, html_url: f.data.html_url };
  } catch (err) {
    if (err instanceof GitHubRateLimitError) throw err;
    return null; // reported to the user as "could not be retrieved"
  }
}

/** Commit SHA of the default branch, so snippets point at a fixed version of the file. */
async function headSha(fullName, branch) {
  if (!branch) return null;
  try {
    const res = await ghGet(`/repos/${fullName}/commits/${encodeURIComponent(branch)}`);
    return /^[0-9a-f]{40}$/.test(res.data?.sha ?? '') ? res.data.sha : null;
  } catch (err) {
    if (err instanceof GitHubRateLimitError) throw err;
    return null;
  }
}

/** Build the evidence list. remote=false uses only the issue text (no GitHub calls). */
export async function collectEvidence(issue, { remote = true } = {}) {
  const items = [];
  const warnings = [];
  const add = (e) => { if (items.length < MAX_ITEMS) items.push({ ...e, evidence_key: `E${items.length + 1}`, excerpt: clip(e.excerpt) }); };
  const found = extractFromIssue(issue);
  const url = issue.html_url;

  add({ kind: 'issue_description', title: `Issue #${issue.number}: ${issue.title}`, source_url: url, excerpt: issue.body?.trim() || '(empty issue body)' });
  for (const e of found.errors) add({ kind: 'error_message', title: 'Reported error', source_url: url, excerpt: e });
  for (const f of found.stackFrames.slice(0, 5)) add({ kind: 'stack_frame', title: `Stack frame ${f.fn ?? '(anonymous)'}`, source_url: url, excerpt: `${f.fn ?? ''} ${f.file}:${f.line}`.trim() });
  for (const c of found.codeBlocks) add({ kind: 'code_block', title: 'Code sample from issue', source_url: url, excerpt: c });
  for (const id of found.identifiers) add({ kind: 'identifier', title: `Identifier ${id}`, source_url: url, excerpt: id });

  if (!remote) {
    warnings.push('Sign in to collect source files and contribution guides from GitHub');
  } else {
    try {
      const docPath = issue.repo_contributing_path;
      if (docPath && isSafeRepoPath(docPath)) {
        const doc = await fetchText(issue.repo_full_name, docPath);
        if (doc) add({ kind: 'contributing_doc', title: `Contribution guide (${docPath})`, source_url: doc.html_url ?? issue.repo_html_url, path: docPath, excerpt: doc.text });
      }
      const sha = found.files.length ? await headSha(issue.repo_full_name, issue.repo_default_branch) : null;
      for (const f of found.files.slice(0, 3)) {
        const src = await fetchText(issue.repo_full_name, f.path, sha ?? undefined);
        if (!src) { warnings.push(`Referenced file ${f.path} could not be retrieved`); continue; }
        const base = `${issue.repo_html_url}/blob/${sha ?? issue.repo_default_branch}/${f.path}`;
        const win = snippetWindow(src.text, { line: f.line, identifiers: found.identifiers });
        if (win) {
          add({ kind: 'source_snippet', title: `${f.path} lines ${win.line_start}-${win.line_end}`, source_url: `${base}#L${win.line_start}-L${win.line_end}`, commit_sha: sha, path: f.path, line_start: win.line_start, line_end: win.line_end, excerpt: win.excerpt });
        } else {
          const lines = src.text.split('\n');
          add({ kind: 'file_reference', title: `${f.path} (referenced in issue)`, source_url: base, commit_sha: sha, path: f.path, line_start: 1, line_end: Math.min(15, lines.length), excerpt: lines.slice(0, 15).join('\n') });
        }
      }
    } catch (err) {
      if (!(err instanceof GitHubRateLimitError)) throw err;
      warnings.push('GitHub rate limit reached; source and documentation evidence may be incomplete');
    }
  }

  const activity = await issues.getActivity(issue.id);
  for (const ev of activity?.events_raw ?? []) {
    const src = ev.event === 'cross-referenced' ? ev.source?.issue : null;
    if (src?.pull_request && typeof src.html_url === 'string' && src.html_url.startsWith('https://github.com/')) {
      const state = src.pull_request.merged_at ? 'merged' : src.state;
      add({ kind: 'related_pr', title: `Pull request #${src.number} (${state})`, source_url: src.html_url, excerpt: `${src.title ?? ''} [${state}]` });
    }
  }
  for (const r of await issues.relatedIssues(issue.repository_id, issue.id, issue.title)) {
    add({ kind: 'related_issue', title: `Issue #${r.number} (${r.state})`, source_url: r.html_url, excerpt: r.title });
  }
  return { items, warnings };
}

async function storeEvidence(issueId, items) {
  await withTransaction(async (c) => {
    // Two users refreshing the same issue at once would otherwise interleave DELETE/INSERT and break the unique keys.
    await c.query('SELECT pg_advisory_xact_lock($1)', [issueId]);
    await c.query('DELETE FROM issue_evidence WHERE issue_id=$1', [issueId]);
    for (const e of items) {
      await c.query(
        `INSERT INTO issue_evidence (issue_id, evidence_key, kind, title, source_url, commit_sha, path, line_start, line_end, excerpt)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [issueId, e.evidence_key, e.kind, e.title, e.source_url, e.commit_sha ?? null, e.path ?? null, e.line_start ?? null, e.line_end ?? null, e.excerpt],
      );
    }
  });
}

async function loadEvidence(issueId) {
  const { rows } = await query(
    `SELECT evidence_key, kind, title, source_url, commit_sha, path, line_start, line_end, excerpt, collected_at
       FROM issue_evidence WHERE issue_id=$1 ORDER BY id`,
    [issueId],
  );
  return rows;
}

/** Cached evidence if under 24h old, else a fresh collection. Always includes the non-AI guidance. */
export async function getEvidence(issue, { refresh = false, remote = true } = {}) {
  let items = await loadEvidence(issue.id);
  let warnings = [];
  const stale = !items.length || Date.now() - new Date(items[0].collected_at) > FRESH_MS;
  if (!remote && stale) {
    // Signed-out users: issue text only, computed here and not saved (no GitHub calls).
    const local = await collectEvidence(issue, { remote: false });
    const now = new Date().toISOString();
    return { evidence: local.items.map((e) => ({ ...e, collected_at: now })), warnings: local.warnings, guidance: buildGuidance(local.items, issue) };
  }
  if (refresh || stale) {
    const fresh = await collectEvidence(issue);
    warnings = fresh.warnings;
    await storeEvidence(issue.id, fresh.items);
    items = await loadEvidence(issue.id);
  }
  return { evidence: items, warnings, guidance: buildGuidance(items, issue) };
}
