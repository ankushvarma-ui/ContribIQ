// Copies public repository and issue data from GitHub into PostgreSQL.
import { query, withTransaction } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import {
  ghGet, ghPaginate, isValidRepoName, GitHubRateLimitError,
  repoSchema, issueSchema, timelineEventSchema, contentFileSchema, parseEach,
} from '../../integrations/github/client.js';
import { detectMentions, repoTechnologies } from '../skills/matching.js';
import { computeAvailability } from '../availability/availability.js';
import * as issues from '../issues/issues.repository.js';

const MAX_MANIFEST_BYTES = 200_000;
const DAY = 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run one optional lookup. A failure is recorded and returns null ("unknown"), never "false". */
async function observe(completeness, name, fn) {
  try {
    const value = await fn();
    completeness[name] = 'ok';
    return value;
  } catch (err) {
    if (err instanceof GitHubRateLimitError) throw err;
    completeness[name] = err.status === 404 ? 'not_found' : 'failed';
    return null;
  }
}

export function decodeManifest(file) {
  const parsed = contentFileSchema.safeParse(file);
  if (!parsed.success || parsed.data.size > MAX_MANIFEST_BYTES || parsed.data.encoding !== 'base64') return null;
  try { return JSON.parse(Buffer.from(parsed.data.content ?? '', 'base64').toString('utf8')); } catch { return null; }
}

/** ".../repos/o/r/contents/docs/CONTRIBUTING.md" -> "docs/CONTRIBUTING.md"; anything odd -> null. */
export function contributingPath(url) {
  if (typeof url !== 'string' || !url.includes('/contents/')) return null;
  try { return decodeURIComponent(url.split('/contents/')[1].split('?')[0]) || null; } catch { return null; }
}

/** npm's default "no test specified" script does not count as tests. null = unknown. */
export function hasRealTestScript(manifest) {
  if (!manifest) return null;
  const t = manifest.scripts?.test;
  return typeof t === 'string' && !/no test specified/i.test(t);
}

export function normalizeIssue(raw) {
  return {
    github_id: raw.id,
    number: raw.number,
    title: raw.title.slice(0, 500),
    body: raw.body ?? null,
    html_url: raw.html_url,
    state: raw.state,
    labels: raw.labels.map((l) => (typeof l === 'string' ? l : l.name)).filter(Boolean),
    assignees: (raw.assignees ?? []).map((a) => a.login),
    author_login: raw.user?.login ?? null,
    comments_count: raw.comments,
    gh_created_at: raw.created_at,
    gh_updated_at: raw.updated_at,
  };
}

async function fetchTimeline(fullName, number) {
  const res = await ghPaginate(`/repos/${fullName}/issues/${number}/timeline`, {}, { maxPages: 3 });
  // A cut-off timeline may hide a linked PR, so treat it as "not checked".
  return res.truncated ? null : parseEach(timelineEventSchema, res.items).valid;
}

/** Re-check comments, assignees and linked PRs for one issue (called right before a user looks at it). */
export async function refreshAvailability(issue) {
  const events = await fetchTimeline(issue.repo_full_name, issue.number);
  const availability = computeAvailability(issue, events);
  await issues.saveAvailability(issue.id, availability, events);
  return availability;
}

async function upsertRepository(client, r) {
  const { rows } = await client.query(
    `INSERT INTO repositories (github_id, full_name, html_url, description, default_branch, primary_language, license_spdx,
        stars, is_private, is_archived, pushed_at, has_contributing, contributing_path, has_test_script,
        external_merged_prs_90d, raw, completeness, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
     ON CONFLICT (github_id) DO UPDATE SET
        full_name=EXCLUDED.full_name, html_url=EXCLUDED.html_url, description=EXCLUDED.description,
        default_branch=EXCLUDED.default_branch, primary_language=EXCLUDED.primary_language, license_spdx=EXCLUDED.license_spdx,
        stars=EXCLUDED.stars, is_private=EXCLUDED.is_private, is_archived=EXCLUDED.is_archived, pushed_at=EXCLUDED.pushed_at,
        has_contributing=EXCLUDED.has_contributing, contributing_path=EXCLUDED.contributing_path,
        has_test_script=EXCLUDED.has_test_script, external_merged_prs_90d=EXCLUDED.external_merged_prs_90d,
        raw=EXCLUDED.raw, completeness=EXCLUDED.completeness, synced_at=now()
     RETURNING id, issues_etag`,
    [r.github_id, r.full_name, r.html_url, r.description, r.default_branch, r.primary_language, r.license_spdx,
      r.stars, r.is_private, r.is_archived, r.pushed_at, r.has_contributing, r.contributing_path, r.has_test_script,
      r.external_merged_prs_90d, r.raw, r.completeness],
  );
  return rows[0];
}

async function replaceTechnologies(client, repositoryId, techs) {
  await client.query('DELETE FROM repository_technologies WHERE repository_id = $1', [repositoryId]);
  for (const t of techs) {
    await client.query(
      'INSERT INTO repository_technologies (repository_id, skill_key, source, evidence) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [repositoryId, t.skill_key, t.source, t.evidence],
    );
  }
}

async function startJob(target) {
  const { rows } = await query("INSERT INTO synchronization_jobs (kind, target, status) VALUES ('repository',$1,'running') RETURNING id", [target]);
  return rows[0].id;
}

async function finishJob(id, status, stats, error) {
  await query('UPDATE synchronization_jobs SET status=$2, stats=$3, error=$4, finished_at=now() WHERE id=$1', [id, status, stats, error ?? null]);
}

/** Read GitHub's facts about one repository (only public, non-archived ones get the extra lookups). */
async function fetchRepository(fullName, now, completeness) {
  const repoRes = await ghGet(`/repos/${fullName}`);
  const parsed = repoSchema.safeParse(repoRes.data);
  if (!parsed.success) throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'Repository data failed validation');
  const r = parsed.data;
  const eligible = !r.private && !r.archived && !r.disabled;

  let languages = null, manifest = null, community = null, externalPrs = null;
  if (eligible) {
    languages = await observe(completeness, 'languages', async () => (await ghGet(`/repos/${fullName}/languages`)).data);
    manifest = await observe(completeness, 'manifest', async () => decodeManifest((await ghGet(`/repos/${fullName}/contents/package.json`)).data));
    community = await observe(completeness, 'community', async () => (await ghGet(`/repos/${fullName}/community/profile`)).data);
    externalPrs = await observe(completeness, 'external_prs', async () => {
      const since = new Date(now - 90 * DAY).toISOString().slice(0, 10);
      const res = await ghGet('/search/issues', { q: `repo:${fullName} is:pr is:merged merged:>=${since}`, per_page: 100 });
      await sleep(2100); // the search API allows about 30 calls per minute
      return (res.data?.items ?? []).filter((p) => ['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'NONE'].includes(p.author_association)).length;
    });
  }
  const contributing = community?.files?.contributing;
  const row = {
    github_id: r.id,
    full_name: r.full_name,
    html_url: r.html_url,
    description: r.description ?? null,
    default_branch: r.default_branch ?? null,
    primary_language: r.language ?? null,
    license_spdx: r.license?.spdx_id ?? null,
    stars: r.stargazers_count ?? null,
    is_private: r.private,
    is_archived: Boolean(r.archived || r.disabled),
    pushed_at: r.pushed_at ?? null,
    has_contributing: community ? Boolean(contributing) : null,
    contributing_path: contributingPath(contributing?.url),
    has_test_script: hasRealTestScript(manifest),
    external_merged_prs_90d: externalPrs,
    raw: repoRes.data,
    completeness,
  };
  return { row, eligible, techs: repoTechnologies({ languages, manifest }), skipped: r.private ? 'private' : 'archived' };
}

/** Save the open issues and close the ones GitHub says are closed. */
async function syncIssues(fullName, repo, stats) {
  const list = await ghPaginate(`/repos/${fullName}/issues`, { state: 'open', sort: 'updated', direction: 'desc' }, { maxPages: 2, etag: repo.issues_etag });
  if (list.notModified) {
    stats.notModified = true;
    return [];
  }
  const { valid, rejected } = parseEach(issueSchema, list.items.filter((i) => !i.pull_request)); // this endpoint also lists PRs
  stats.issuesSeen = valid.length;
  stats.issuesRejected = rejected;
  const normalized = valid.map((raw) => {
    const n = normalizeIssue(raw);
    return { ...n, mentioned_skills: detectMentions(n), raw };
  });
  const saved = await withTransaction(async (c) => {
    const out = [];
    for (const n of normalized) {
      const res = await issues.upsertIssue(c, repo.id, n);
      if (res.inserted) stats.inserted++; else stats.updated++;
      out.push({ ...n, id: res.id });
    }
    // Only a complete listing proves that a missing issue is no longer open.
    if (!list.truncated && rejected === 0) stats.closed += await issues.closeMissing(c, repo.id, normalized.map((n) => n.github_id));
    return out;
  });

  // Big repositories do not fit in one listing, so also ask GitHub what was closed since we last saw it open.
  const since = await issues.oldestOpenSync(repo.id);
  if (since) {
    const closed = await ghPaginate(`/repos/${fullName}/issues`, { state: 'closed', since: new Date(since).toISOString() }, { maxPages: 3 });
    const ids = parseEach(issueSchema, closed.items.filter((i) => !i.pull_request)).valid.map((i) => i.id);
    if (ids.length) stats.closed += await withTransaction((c) => issues.markClosed(c, repo.id, ids));
  }
  await query('UPDATE repositories SET issues_etag = $2 WHERE id = $1', [repo.id, list.truncated ? null : list.headers.get('etag')]);
  return saved;
}

export async function syncRepository(fullName, { activityPerRepo = 25, now = new Date() } = {}) {
  if (!isValidRepoName(fullName)) throw new AppError(400, 'INVALID_REPOSITORY', 'Invalid repository name');
  const jobId = await startJob(fullName);
  const stats = { issuesSeen: 0, issuesRejected: 0, inserted: 0, updated: 0, closed: 0, activityChecked: 0 };
  const completeness = {};
  try {
    const { row, eligible, techs, skipped } = await fetchRepository(fullName, now, completeness);
    const repo = await withTransaction(async (c) => {
      const saved = await upsertRepository(c, row);
      await replaceTechnologies(c, saved.id, techs);
      return saved;
    });
    if (!eligible) {
      await finishJob(jobId, 'succeeded', { ...stats, skipped });
      return { fullName, skipped: true, stats };
    }

    const saved = await syncIssues(fullName, repo, stats);
    // Check the timeline of the most recently updated issues; the rest stay "unknown" until someone opens them.
    for (const [index, issue] of saved.entries()) {
      let events = null;
      if (index < activityPerRepo) {
        events = await observe(completeness, 'timeline', () => fetchTimeline(fullName, issue.number));
        if (events) stats.activityChecked++;
      }
      await issues.saveAvailability(issue.id, computeAvailability(issue, events), events);
    }
    const status = Object.values(completeness).includes('failed') ? 'partial' : 'succeeded';
    await finishJob(jobId, status, stats);
    return { fullName, status, stats };
  } catch (err) {
    const status = err instanceof GitHubRateLimitError ? 'partial' : 'failed';
    await finishJob(jobId, status, stats, String(err.code || err.status || err.message).slice(0, 200)).catch(() => {});
    throw err;
  }
}

/** Remove recommendation views older than the congestion window (the table would grow forever otherwise). */
export async function pruneExposures(days) {
  const { rowCount } = await query('DELETE FROM recommendation_exposures WHERE shown_at < now() - make_interval(days => $1)', [days]);
  return rowCount;
}
