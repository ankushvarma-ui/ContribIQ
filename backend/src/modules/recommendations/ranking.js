import { createHash } from 'node:crypto';
import config from '../../config/ranking.js';
import { matchSkills } from '../skills/matching.js';

const DAY = 86400000;
const clamp = (x) => Math.max(0, Math.min(1, x));

export function clarityScore({ title = '', body = '' }) {
  const b = body || '';
  let s = 0;
  if (b.length >= 150) s += 0.35; else if (b.length >= 40) s += 0.15;
  if (b.length > 8000) s -= 0.1; // wall-of-text
  if (/^#{1,4}\s|\*\*[^*]+\*\*:?/m.test(b)) s += 0.15; // structured sections
  if (/expected|actual|should|instead/i.test(b)) s += 0.25;
  if (/```|`[^`]+`/.test(b)) s += 0.15;
  if (title.length >= 15) s += 0.1;
  return clamp(s);
}

export function reproductionScore(body = '') {
  const b = body || '';
  let s = 0;
  if (/steps to reproduce|reproduction|repro\b|minimal (?:example|reproduction)|to reproduce/i.test(b)) s += 0.5;
  if (/```/.test(b)) s += 0.3;
  if (/stackblitz\.com|codesandbox\.io|github\.com\/[\w.-]+\/[\w.-]+\/?$/im.test(b)) s += 0.2;
  return clamp(s);
}

export function activityScore(pushedAt, now) {
  if (!pushedAt) return 0.5; // unknown -> neutral
  const days = (now - new Date(pushedAt)) / DAY;
  return clamp(1 - days / 365);
}

const triState = (v) => (v === true ? 1 : v === false ? 0 : 0.5); // null/undefined = unknown

/** Score one candidate. Returns null when a hard eligibility filter excludes it. */
export function scoreIssue(issue, { userSkills, now = new Date(), includeOccupied = false, otherViewers = 0 }) {
  if (issue.state !== 'open' || issue.repo_is_archived || issue.repo_is_private) return null;
  if (!includeOccupied && issue.availability === 'likely_occupied') return null;
  if ((now - new Date(issue.gh_updated_at)) / DAY > config.issueMaxAgeDays) return null;

  const match = matchSkills(userSkills, { mentioned: issue.mentioned_skills ?? [], repoTech: issue.repo_skills ?? [] });
  if (!match.eligible) return null;

  const w = config.weights;
  const { penaltyPerViewer, maxPenalty } = config.congestion;
  const lowInterest = clamp(1 - Math.min(otherViewers * penaltyPerViewer, maxPenalty) / maxPenalty);
  const factors = {
    technical: match.score,
    clarity: clarityScore(issue),
    contributingDocs: triState(issue.repo_has_contributing),
    availability: config.availabilityValue[issue.availability] ?? 0.5,
    reproduction: reproductionScore(issue.body),
    repoActivity: activityScore(issue.repo_pushed_at, now),
    tests: triState(issue.repo_has_test_script),
    lowInterest,
  };
  let score = 0;
  // lowInterest is the congestion penalty: issues already shown to many other users score lower.
  for (const [k, v] of Object.entries(factors)) score += (w[k] ?? 0) * v;
  return { score: Math.round(score * 1000) / 1000, factors, match };
}

const tiebreak = (seed, id) => createHash('sha256').update(`${seed}:${id}`).digest().readUInt32BE(0);

/**
 * Deterministic ranking: same inputs + same viewerSeed => same order.
 * viewerSeed spreads equally-scored issues differently per user so everyone does not get the same list.
 */
export function rankIssues(candidates, { userSkills, viewerSeed = 'anon', now = new Date(), includeOccupied = false, viewersByIssue = new Map(), limit = config.defaultLimit }) {
  const scored = [];
  for (const issue of candidates) {
    const r = scoreIssue(issue, { userSkills, now, includeOccupied, otherViewers: viewersByIssue.get(issue.id) ?? 0 });
    if (r) scored.push({ issue, ...r, tb: tiebreak(viewerSeed, issue.id) });
  }
  // Scores within 0.02 are treated as equally suitable; the per-viewer tiebreak orders them.
  scored.sort((a, b) => {
    const ba = Math.round(a.score / 0.02), bb = Math.round(b.score / 0.02);
    return bb - ba || a.tb - b.tb || a.issue.id - b.issue.id;
  });
  const perRepo = new Map();
  const picked = [];
  const overflow = [];
  for (const s of scored) {
    const n = perRepo.get(s.issue.repository_id) ?? 0;
    if (n < config.diversity.maxPerRepository) { picked.push(s); perRepo.set(s.issue.repository_id, n + 1); } else overflow.push(s);
  }
  return [...picked, ...overflow].slice(0, limit).map(({ tb, ...rest }) => rest);
}
