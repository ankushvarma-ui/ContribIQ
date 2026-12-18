import db from '../../config/database.js';
import gh, { GitHubRateLimitError } from '../../integrations/github/client.js';
import { repoSchema, issueSchema, timelineEventSchema, contentFileSchema, parseEach } from '../../integrations/github/schemas.js';
import { detectMentions, repoTechnologies } from '../skills/matching.js';
import { computeAvailability } from '../availability/availability.js';
import * as repos from './repositories.repository.js';
import * as issues from '../issues/issues.repository.js';
import AppError from '../../utils/AppError.js';

const MAX_MANIFEST_BYTES = 200_000;
const DAY = 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Run a sub-observation; failures become "unknown" (null) and are recorded, never treated as false. */
async function observe(completeness, name, fn) {
  try {
    const v = await fn();
    completeness[name] = 'ok';
    return v;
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

/** ".../repos/o/r/contents/docs/CONTRIBUTING.md" -> "docs/CONTRIBUTING.md"; malformed -> null (unknown). */
export function contributingPath(url) {
  if (typeof url !== 'string' || !url.includes('/contents/')) return null;
  try { return decodeURIComponent(url.split('/contents/')[1].split('?')[0]) || null; } catch { return null; }
}

export const hasRealTestScript = (manifest) => {
  if (!manifest) return null;
  const t = manifest.scripts?.test;
  return typeof t === 'string' && !/no test specified/i.test(t);
};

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
  const [owner, repo] = fullName.split('/');
  const res = await gh.ghPaginate('/repos/{owner}/{repo}/issues/{issue_number}/timeline', { owner, repo, issue_number: number }, { maxPages: 3 });
  const { valid } = parseEach(timelineEventSchema, res.items);
  // Truncated timelines may hide a linked PR, so treat them as not fully checked.
  return res.truncated ? null : valid;
}

/** Re-check comments, assignments and linked PRs for one issue right before a user investigates it. */
export async function refreshAvailability(issue) {
  const events = await fetchTimeline(issue.repo_full_name, issue.number);
  const avail = computeAvailability(issue, events);
  await issues.saveAvailability(issue.id, avail, events);
  return avail;
}

export async function syncRepository(fullName, { activityPerRepo = 25, now = new Date() } = {}) {
  if (!gh.isValidRepoName(fullName)) throw new AppError(400, 'INVALID_REPOSITORY', 'Invalid repository name');
  const [owner, repo] = fullName.split('/');
  const jobId = await repos.startJob('repository', fullName);
  const stats = { issuesSeen: 0, issuesRejected: 0, inserted: 0, updated: 0, closed: 0, activityChecked: 0 };
  const completeness = {};
  try {
    const repoRes = await gh.ghGet('/repos/{owner}/{repo}', { owner, repo });
    const parsedRepo = repoSchema.safeParse(repoRes.data);
    if (!parsedRepo.success) throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'Repository payload failed validation');
    const r = parsedRepo.data;

    const eligible = !r.private && !r.archived && !r.disabled;
    let languages = null, manifest = null, community = null, externalPrs = null;
    if (eligible) {
      languages = await observe(completeness, 'languages', async () => (await gh.ghGet('/repos/{owner}/{repo}/languages', { owner, repo })).data);
      manifest = await observe(completeness, 'manifest', async () => decodeManifest((await gh.ghGet('/repos/{owner}/{repo}/contents/{path}', { owner, repo, path: 'package.json' })).data));
      community = await observe(completeness, 'community', async () => (await gh.ghGet('/repos/{owner}/{repo}/community/profile', { owner, repo })).data);
      externalPrs = await observe(completeness, 'external_prs', async () => {
        const since = new Date(now - 90 * DAY).toISOString().slice(0, 10);
        const res = await gh.ghGet('/search/issues', { q: `repo:${fullName} is:pr is:merged merged:>=${since}`, per_page: 100 });
        await sleep(2100); // search API allows ~30 req/min
        const items = res.data?.items ?? [];
        return items.filter((p) => ['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'NONE'].includes(p.author_association)).length;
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
    const techs = repoTechnologies({ languages, manifest });
    const saved = await db.withTransaction(async (c) => {
      const s = await repos.upsertRepository(c, row);
      await repos.replaceTechnologies(c, s.id, techs);
      return s;
    });

    if (!eligible) {
      await repos.finishJob(jobId, 'succeeded', { ...stats, skipped: r.private ? 'private' : 'archived' });
      return { fullName, skipped: true, stats };
    }

    const list = await gh.ghPaginate('/repos/{owner}/{repo}/issues', { owner, repo, state: 'open', sort: 'updated', direction: 'desc' }, { maxPages: 2, etag: saved.issues_etag });
    if (list.notModified) {
      stats.notModified = true;
    } else {
      const onlyIssues = list.items.filter((i) => !i.pull_request); // the issues endpoint also returns PRs
      const { valid, rejected } = parseEach(issueSchema, onlyIssues);
      stats.issuesSeen = valid.length;
      stats.issuesRejected = rejected;
      const normalized = valid.map((raw) => {
        const n = normalizeIssue(raw);
        return { ...n, mentioned_skills: detectMentions(n), raw };
      });
      const ids = await db.withTransaction(async (c) => {
        const out = [];
        for (const n of normalized) {
          const res = await issues.upsertIssue(c, saved.id, n);
          res.inserted ? stats.inserted++ : stats.updated++;
          out.push({ id: res.id, ...n });
        }
        // Only a complete listing proves an issue is no longer open.
        if (!list.truncated && rejected === 0) stats.closed = await issues.closeMissing(c, saved.id, normalized.map((n) => n.github_id));
        return out;
      });
      // Timelines for the most recently updated issues; the rest stay "unknown" until viewed.
      for (const [idx, n] of ids.entries()) {
        if (idx < activityPerRepo) {
          const events = await observe(completeness, 'timeline', () => fetchTimeline(fullName, n.number));
          await issues.saveAvailability(n.id, computeAvailability(n, events), events);
          if (events) stats.activityChecked++;
        } else {
          await issues.saveAvailability(n.id, computeAvailability(n, null), null);
        }
      }
      await repos.setIssuesEtag(saved.id, list.truncated ? null : list.headers.etag);
    }
    const status = Object.values(completeness).some((v) => v === 'failed') ? 'partial' : 'succeeded';
    await repos.finishJob(jobId, status, stats);
    return { fullName, status, stats };
  } catch (err) {
    await repos.finishJob(jobId, err instanceof GitHubRateLimitError ? 'partial' : 'failed', stats, String(err.code || err.status || err.message).slice(0, 200)).catch(() => {});
    throw err;
  }
}
