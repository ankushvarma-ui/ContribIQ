import { createHash } from 'node:crypto';
import { matchSkills } from '../skills/matching.js';

// Ranking settings. Scores only order issues; they are NOT a chance of success.
// Each factor is 0..1, multiplied by its weight, then added up.
export const config = {
  weights: {
    technical: 0.30,
    clarity: 0.15,
    contributingDocs: 0.08,
    availability: 0.17,
    reproduction: 0.10,
    repoActivity: 0.10,
    tests: 0.05,
    lowInterest: 0.05, // fewer other ContribIQ users looking at it => higher
  },
  availabilityValue: { potentially_available: 1, unknown: 0.5, possible_competition: 0.25, likely_occupied: 0 },
  congestion: { windowDays: 7, penaltyPerViewer: 0.03, maxPenalty: 0.25 },
  diversity: { maxPerRepository: 2 },
  issueMaxAgeDays: 730,
  candidatePoolSize: 300,
  // Skill-graph expansion bounds (provisional; see docs/DECISIONS.md D15).
  graph: { maxDepth: 2, maxNodes: 50, timeoutMs: 500, relationTypes: ['builds_on', 'requires_runtime'] },
  defaultLimit: 20,
};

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
export function scoreIssue(issue, { userSkills, relatedSkills, now = new Date(), includeOccupied = false, otherViewers = 0 }) {
  if (issue.state !== 'open' || issue.repo_is_archived || issue.repo_is_private) return null;
  if (!includeOccupied && issue.availability === 'likely_occupied') return null;
  if ((now - new Date(issue.gh_updated_at)) / DAY > config.issueMaxAgeDays) return null;

  const match = matchSkills(userSkills, { mentioned: issue.mentioned_skills ?? [], repoTech: issue.repo_skills ?? [] }, relatedSkills);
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
export function rankIssues(candidates, { userSkills, relatedSkills, viewerSeed = 'anon', now = new Date(), includeOccupied = false, viewersByIssue = new Map(), limit = config.defaultLimit }) {
  const scored = [];
  for (const issue of candidates) {
    const r = scoreIssue(issue, { userSkills, relatedSkills, now, includeOccupied, otherViewers: viewersByIssue.get(issue.id) ?? 0 });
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
