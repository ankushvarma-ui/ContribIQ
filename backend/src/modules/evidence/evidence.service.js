import db from '../../config/database.js';
import gh, { GitHubRateLimitError } from '../../integrations/github/client.js';
import { contentFileSchema } from '../../integrations/github/schemas.js';
import * as issues from '../issues/issues.repository.js';
import { extractFromIssue, snippetWindow, isSafeRepoPath, clip } from './extract.js';
import { buildGuidance } from './guidance.js';

const MAX_SOURCE_BYTES = 300_000;
const MAX_ITEMS = 25;
const FRESH_MS = 24 * 3600 * 1000;

async function fetchText(fullName, path, ref) {
  if (!isSafeRepoPath(path)) return null;
  const [owner, repo] = fullName.split('/');
  try {
    const res = await gh.ghGet('/repos/{owner}/{repo}/contents/{path}', { owner, repo, path, ...(ref ? { ref } : {}) });
    const f = contentFileSchema.safeParse(res.data);
    if (!f.success || f.data.size > MAX_SOURCE_BYTES || f.data.encoding !== 'base64') return null;
    const text = Buffer.from(f.data.content ?? '', 'base64').toString('utf8');
    if (text.includes('\u0000')) return null; // binary
    return { text, html_url: f.data.html_url };
  } catch (err) {
    if (err instanceof GitHubRateLimitError) throw err;
    return null; // 404 / failure => file unavailable, reported as missing evidence
  }
}

async function headSha(fullName, branch) {
  if (!branch) return null;
  const [owner, repo] = fullName.split('/');
  try {
    const res = await gh.ghGet('/repos/{owner}/{repo}/commits/{ref}', { owner, repo, ref: branch });
    return typeof res.data?.sha === 'string' && /^[0-9a-f]{40}$/.test(res.data.sha) ? res.data.sha : null;
  } catch (err) {
    if (err instanceof GitHubRateLimitError) throw err;
    return null;
  }
}

/** Collect evidence for an issue. Issue-level evidence never needs GitHub; source evidence is best-effort. */
export async function collectEvidence(issue, { remote = true } = {}) {
  const items = [];
  const add = (e) => { if (items.length < MAX_ITEMS) items.push({ ...e, evidence_key: `E${items.length + 1}`, excerpt: clip(e.excerpt) }); };
  const ex = extractFromIssue(issue);
  const warnings = [];

  add({ kind: 'issue_description', title: `Issue #${issue.number}: ${issue.title}`, source_url: issue.html_url, excerpt: issue.body?.trim() || '(empty issue body)' });
  ex.errors.forEach((e) => add({ kind: 'error_message', title: 'Reported error', source_url: issue.html_url, excerpt: e }));
  ex.stackFrames.slice(0, 5).forEach((f) => add({ kind: 'stack_frame', title: `Stack frame ${f.fn ?? '(anonymous)'}`, source_url: issue.html_url, excerpt: `${f.fn ?? ''} ${f.file}:${f.line}`.trim() }));
  ex.codeBlocks.forEach((c) => add({ kind: 'code_block', title: 'Code sample from issue', source_url: issue.html_url, excerpt: c }));
  ex.identifiers.forEach((id) => add({ kind: 'identifier', title: `Identifier ${id}`, source_url: issue.html_url, excerpt: id }));

  let sha = null;
  if (!remote) warnings.push('Sign in to collect source files and contribution guides from GitHub');
  else try {
    if (issue.repo_contributing_path && isSafeRepoPath(issue.repo_contributing_path)) {
      const doc = await fetchText(issue.repo_full_name, issue.repo_contributing_path);
      if (doc) add({ kind: 'contributing_doc', title: `Contribution guide (${issue.repo_contributing_path})`, source_url: doc.html_url ?? issue.repo_html_url, path: issue.repo_contributing_path, excerpt: doc.text });
    }
    if (ex.files.length) {
      sha = await headSha(issue.repo_full_name, issue.repo_default_branch);
      for (const f of ex.files.slice(0, 3)) {
        const src = await fetchText(issue.repo_full_name, f.path, sha ?? undefined);
        if (!src) { warnings.push(`Referenced file ${f.path} could not be retrieved`); continue; }
        const win = snippetWindow(src.text, { line: f.line, identifiers: ex.identifiers });
        const base = `${issue.repo_html_url}/blob/${sha ?? issue.repo_default_branch}/${f.path}`;
        if (win) {
          add({ kind: 'source_snippet', title: `${f.path} lines ${win.line_start}-${win.line_end}`, source_url: `${base}#L${win.line_start}-L${win.line_end}`, commit_sha: sha, path: f.path, line_start: win.line_start, line_end: win.line_end, excerpt: win.excerpt });
        } else {
          const head = src.text.split('\n').slice(0, 15).join('\n');
          add({ kind: 'file_reference', title: `${f.path} (referenced in issue)`, source_url: base, commit_sha: sha, path: f.path, line_start: 1, line_end: Math.min(15, src.text.split('\n').length), excerpt: head });
        }
      }
    }
  } catch (err) {
    if (!(err instanceof GitHubRateLimitError)) throw err;
    warnings.push('GitHub rate limit reached; source and documentation evidence may be incomplete');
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
  await db.withTransaction(async (c) => {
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

export async function loadEvidence(issueId) {
  const { rows } = await db.query(
    `SELECT evidence_key, kind, title, source_url, commit_sha, path, line_start, line_end, excerpt, collected_at
       FROM issue_evidence WHERE issue_id=$1 ORDER BY id`, [issueId]);
  return rows;
}

/** Cached evidence (<24h) or a fresh collection; returns evidence plus non-AI guidance. */
export async function getEvidence(issue, { refresh = false, remote = true } = {}) {
  let items = await loadEvidence(issue.id);
  let warnings = [];
  const stale = !items.length || Date.now() - new Date(items[0].collected_at) > FRESH_MS;
  if (!remote && stale) {
    // Anonymous: issue-level evidence only, computed locally and not stored (no GitHub calls).
    const local = await collectEvidence(issue, { remote: false });
    return { evidence: local.items.map((e) => ({ ...e, collected_at: new Date().toISOString() })), warnings: local.warnings, guidance: buildGuidance(local.items, issue) };
  }
  if (refresh || stale) {
    const fresh = await collectEvidence(issue);
    warnings = fresh.warnings;
    await storeEvidence(issue.id, fresh.items);
    items = await loadEvidence(issue.id);
  }
  return { evidence: items, warnings, guidance: buildGuidance(items, issue) };
}
