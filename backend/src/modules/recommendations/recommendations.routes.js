// Ranked issue recommendations for a set of skills.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { rateLimit } from '../../middlewares/rateLimit.middleware.js';
import { validate } from '../../middlewares/validation.middleware.js';
import { rankIssues, config } from './ranking.js';
import { listCandidates, presentIssue, skillsParam } from '../issues/issues.repository.js';
import { getProfile } from '../users/users.service.js';
import { expandSkills } from '../skills/skillGraph.repository.js';

const router = Router();

const querySchema = z.object({
  skills: skillsParam,
  seed: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(config.defaultLimit),
  includeOccupied: z.enum(['0', '1']).optional(),
});

/** How many OTHER users recently saw or saved each issue (a sign that it may get crowded). */
async function interestByIssue(issueIds, viewerKey) {
  if (!issueIds.length) return new Map();
  const { rows } = await query(
    `SELECT issue_id, count(DISTINCT k)::int AS n FROM (
        SELECT issue_id, viewer_key AS k FROM recommendation_exposures
         WHERE issue_id = ANY($1::bigint[]) AND shown_at > now() - make_interval(days => $3)
        UNION ALL
        SELECT issue_id, user_id::text FROM bookmarks WHERE issue_id = ANY($1::bigint[])
     ) x WHERE k <> $2 GROUP BY issue_id`,
    [issueIds, viewerKey, config.congestion.windowDays],
  );
  return new Map(rows.map((r) => [Number(r.issue_id), r.n]));
}

/** Remember what we showed (at most once per user, issue and day). Old rows are removed by the sync script. */
async function recordExposures(issueIds, viewerKey) {
  if (!issueIds.length) return;
  await query(
    `INSERT INTO recommendation_exposures (issue_id, viewer_key)
     SELECT u.iid, $2 FROM unnest($1::bigint[]) AS u(iid)
      WHERE NOT EXISTS (SELECT 1 FROM recommendation_exposures e WHERE e.issue_id = u.iid AND e.viewer_key = $2 AND e.shown_at > now() - interval '1 day')`,
    [issueIds, viewerKey],
  );
}

router.get('/', rateLimit({ max: 60 }), validate({ query: querySchema }), async (req, res) => {
  const q = req.valid.query;
  const profile = req.user ? await getProfile(req.user.id) : null;
  const skills = q.skills.length ? q.skills : profile?.skills ?? [];
  if (!skills.length) throw new AppError(400, 'NO_SKILLS', 'Select at least one skill to get recommendations');
  const includeOccupied = q.includeOccupied ? q.includeOccupied === '1' : Boolean(profile?.include_occupied);
  // Only signed-in users are recorded, so anonymous clients cannot fake crowding.
  const viewerKey = req.user ? String(req.user.id) : `anon:${q.seed ?? 'x'}`;

  const graph = await expandSkills(skills);
  const candidates = (await listCandidates([...skills, ...graph.related.keys()], config.candidatePoolSize))
    .map((c) => ({ ...c, id: Number(c.id), repository_id: Number(c.repository_id) }));
  const interest = await interestByIssue(candidates.map((c) => c.id), viewerKey);
  const ranked = rankIssues(candidates, {
    userSkills: new Set(skills),
    relatedSkills: graph.related,
    viewerSeed: req.user ? `u${req.user.id}` : q.seed ?? 'anon',
    includeOccupied,
    viewersByIssue: interest,
    limit: q.limit,
  });
  if (req.user) await recordExposures(ranked.map((r) => r.issue.id), viewerKey);
  res.json({
    skills,
    note: 'Scores order opportunities by transparent factors; they are not probabilities of success.',
    weights: config.weights,
    relatedSkills: Object.fromEntries(graph.related),
    graphComplete: graph.complete,
    candidates: candidates.length,
    items: ranked.map((r) => ({ issue: presentIssue(r.issue), score: r.score, factors: r.factors, match: r.match, interest: interest.get(r.issue.id) ?? 0 })),
  });
});

export default router;
