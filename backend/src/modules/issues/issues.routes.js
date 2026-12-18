import { Router } from 'express';
import { z } from 'zod';
import validate from '../../middlewares/validation.middleware.js';
import rateLimit from '../../middlewares/rateLimit.middleware.js';
import AppError from '../../utils/AppError.js';
import * as issues from './issues.repository.js';
import { presentIssue, skillsParam, idParam } from './issues.presenter.js';
import { matchSkills } from '../skills/matching.js';
import { refreshAvailability } from '../repositories/sync.service.js';
import { getEvidence } from '../evidence/evidence.service.js';
import { isValidRepoName } from '../../integrations/github/client.js';
import { getProfile } from '../users/users.service.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';

const router = Router();
const AVAILABILITY = ['potentially_available', 'possible_competition', 'likely_occupied', 'unknown'];
const STALE_MS = 15 * 60 * 1000;

const searchQuery = z.object({
  q: z.string().trim().max(200).optional(),
  skills: skillsParam,
  availability: z.string().max(200).optional()
    .transform((s) => (s ? s.split(',').filter(Boolean) : []))
    .pipe(z.array(z.enum(AVAILABILITY))),
  labelled: z.enum(['any', 'labelled', 'unlabelled']).default('any'),
  repository: z.string().max(140).refine(isValidRepoName, 'Invalid repository').optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

router.get('/search', rateLimit({ max: 120 }), validate({ query: searchQuery }), async (req, res) => {
  const { page, pageSize, ...f } = req.valid.query;
  const { total, rows } = await issues.search({ ...f, limit: pageSize, offset: (page - 1) * pageSize });
  res.json({ total, page, pageSize, items: rows.map(presentIssue) });
});

async function userSkills(req, fromQuery) {
  if (fromQuery.length) return fromQuery;
  return req.user ? (await getProfile(req.user.id))?.skills ?? [] : [];
}

async function loadIssue(id) {
  const issue = await issues.getIssue(id);
  if (!issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  return issue;
}

/** Refresh availability from GitHub if stale; on GitHub failure keep the cached value and say so. */
async function freshAvailability(issue, force) {
  const age = issue.availability_checked_at ? Date.now() - new Date(issue.availability_checked_at) : Infinity;
  if (!force && age < STALE_MS) return { stale: false };
  try {
    const a = await refreshAvailability(issue);
    issue.availability = a.status;
    issue.availability_reasons = a.reasons;
    issue.availability_checked_at = new Date().toISOString();
    return { stale: false };
  } catch (err) {
    return { stale: true, error: err.code === 'GITHUB_RATE_LIMITED' ? 'GitHub rate limit reached' : 'GitHub unavailable' };
  }
}

// Only signed-in users trigger GitHub calls, so anonymous traffic cannot drain the shared token quota.
router.get('/:id', validate({ params: idParam, query: z.object({ skills: skillsParam }) }), async (req, res) => {
  const issue = await loadIssue(req.valid.params.id);
  const refresh = req.user ? await freshAvailability(issue, false) : { stale: false, cachedOnly: true };
  const skills = await userSkills(req, req.valid.query.skills);
  res.json({
    issue: presentIssue(issue),
    availabilityRefresh: refresh,
    match: skills.length ? matchSkills(skills, { mentioned: issue.mentioned_skills, repoTech: issue.repo_skills }) : null,
  });
});

router.post('/:id/availability/refresh', requireAuth, rateLimit({ max: 20, key: (req) => `av:${req.user.id}` }), validate({ params: idParam }), async (req, res) => {
  const issue = await loadIssue(req.valid.params.id);
  const refresh = await freshAvailability(issue, true);
  res.json({ availability: presentIssue(issue).availability, availabilityRefresh: refresh });
});

router.get('/:id/evidence', rateLimit({ max: 30 }), validate({ params: idParam, query: z.object({ refresh: z.enum(['0', '1']).default('0') }) }), async (req, res) => {
  const issue = await loadIssue(req.valid.params.id);
  res.json(await getEvidence(issue, { refresh: req.valid.query.refresh === '1' && Boolean(req.user), remote: Boolean(req.user) }));
});

export default router;
