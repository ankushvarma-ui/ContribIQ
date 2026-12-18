import { Router } from 'express';
import { z } from 'zod';
import db from '../../config/database.js';
import config from '../../config/ranking.js';
import validate from '../../middlewares/validation.middleware.js';
import rateLimit from '../../middlewares/rateLimit.middleware.js';
import AppError from '../../utils/AppError.js';
import * as issues from '../issues/issues.repository.js';
import { presentIssue, skillsParam } from '../issues/issues.presenter.js';
import { getProfile } from '../users/users.service.js';
import { rankIssues } from './ranking.js';

const router = Router();

const query = z.object({
  skills: skillsParam,
  seed: z.string().regex(/^[A-Za-z0-9-]{1,64}$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(config.defaultLimit),
  includeOccupied: z.enum(['0', '1']).optional(),
});

/** Distinct OTHER users who saw or bookmarked each issue recently (congestion signal). */
async function interestByIssue(issueIds, viewerKey) {
  if (!issueIds.length) return new Map();
  const { rows } = await db.query(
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

async function recordExposures(issueIds, viewerKey) {
  if (!issueIds.length) return;
  await db.query(
    `INSERT INTO recommendation_exposures (issue_id, viewer_key)
     SELECT u.iid, $2 FROM unnest($1::bigint[]) AS u(iid)
      WHERE NOT EXISTS (SELECT 1 FROM recommendation_exposures e WHERE e.issue_id = u.iid AND e.viewer_key = $2 AND e.shown_at > now() - interval '1 day')`,
    [issueIds, viewerKey],
  );
}

router.get('/', rateLimit({ max: 60 }), validate({ query }), async (req, res) => {
  const q = req.valid.query;
  const profile = req.user ? await getProfile(req.user.id) : null;
  const skills = q.skills.length ? q.skills : profile?.skills ?? [];
  if (!skills.length) throw new AppError(400, 'NO_SKILLS', 'Select at least one skill to get recommendations');
  const includeOccupied = q.includeOccupied ? q.includeOccupied === '1' : Boolean(profile?.include_occupied);
  // Only signed-in users are recorded, so anonymous clients cannot inflate congestion.
  const viewerKey = req.user ? String(req.user.id) : `anon:${q.seed ?? 'x'}`;

  const candidates = (await issues.listCandidates(skills, config.candidatePoolSize)).map((c) => ({ ...c, id: Number(c.id), repository_id: Number(c.repository_id) }));
  const interest = await interestByIssue(candidates.map((c) => c.id), viewerKey);
  const ranked = rankIssues(candidates, {
    userSkills: new Set(skills), viewerSeed: req.user ? `u${req.user.id}` : q.seed ?? 'anon',
    includeOccupied, viewersByIssue: interest, limit: q.limit,
  });
  if (req.user) await recordExposures(ranked.map((r) => r.issue.id), viewerKey);
  res.json({
    skills,
    note: 'Scores order opportunities by transparent factors; they are not probabilities of success.',
    weights: config.weights,
    candidates: candidates.length,
    items: ranked.map((r) => ({ issue: presentIssue(r.issue), score: r.score, factors: r.factors, match: r.match, interest: interest.get(r.issue.id) ?? 0 })),
  });
});

export default router;
