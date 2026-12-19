// AI explanation of an issue. Optional: evidence and guidance are always returned, even without AI.
import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { rateLimit } from '../../middlewares/rateLimit.middleware.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validation.middleware.js';
import { requestAnalysis, aiIdentity, AiError } from '../../integrations/ai/aiClient.js';
import { validateAiResponse } from './reportValidator.js';
import { getIssue, idParam } from '../issues/issues.repository.js';
import { getEvidence } from '../evidence/evidence.service.js';

const router = Router();
router.use(requireAuth);

/** What the AI service receives: issue text and evidence excerpts, size-limited. No user or credentials. */
export function buildPackage(issue, evidence) {
  return {
    issue: { title: issue.title.slice(0, 300), body: (issue.body ?? '').slice(0, 8000), labels: issue.labels.slice(0, 20) },
    evidence: evidence.slice(0, 25).map((e) => ({
      id: e.evidence_key, kind: e.kind, title: e.title.slice(0, 200), path: e.path ?? null,
      line_start: e.line_start ?? null, line_end: e.line_end ?? null, excerpt: e.excerpt.slice(0, 1500),
    })),
  };
}

async function saveReport(userId, issueId, status, report, reason, provider, cacheKey = null) {
  const { rows } = await query(
    `INSERT INTO analysis_reports (user_id, issue_id, status, report, rejection_reason, provider, cache_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, status, report, rejection_reason, provider, created_at`,
    [userId, issueId, status, report ? JSON.stringify(report) : null, reason ?? null, provider ?? null, cacheKey],
  );
  return rows[0];
}

const aiLimit = rateLimit({ windowMs: 3600_000, max: 10, key: (req) => `ai:${req.user.id}` });

router.post('/', aiLimit, validate({ body: z.object({ issueId: z.number().int().positive() }).strict() }), async (req, res) => {
  const issue = await getIssue(req.valid.body.issueId);
  if (!issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  const { evidence, guidance, warnings } = await getEvidence(issue);
  const pkg = buildPackage(issue, evidence);
  // Cache key: the exact evidence package plus the provider, model and prompt version that would answer it.
  const identity = await aiIdentity();
  const cacheKey = identity && createHash('sha256').update(`${identity}\n${JSON.stringify(pkg)}`).digest('hex');
  const cached = cacheKey && (await query(
    `SELECT report, provider FROM analysis_reports WHERE cache_key = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1`,
    [cacheKey],
  )).rows[0];
  if (cached) {
    const saved = await saveReport(req.user.id, issue.id, 'completed', cached.report, null, cached.provider, cacheKey);
    return res.status(201).json({ analysis: { ...saved, cached: true }, evidence, guidance, warnings });
  }
  let saved;
  try {
    const raw = await requestAnalysis(pkg);
    // The AI answer is untrusted: it must only cite evidence we actually sent.
    const check = validateAiResponse(raw, evidence);
    saved = check.ok
      ? await saveReport(req.user.id, issue.id, 'completed', check.report, null, check.provider, cacheKey)
      : await saveReport(req.user.id, issue.id, 'rejected', null, check.reason, raw?.provider);
  } catch (err) {
    if (!(err instanceof AiError)) throw err;
    saved = await saveReport(req.user.id, issue.id, err.status, null, err.reason, null);
  }
  res.status(201).json({ analysis: saved, evidence, guidance, warnings });
});

router.get('/', validate({ query: z.object({ issueId: z.coerce.number().int().positive() }) }), async (req, res) => {
  const { rows } = await query(
    `SELECT id, status, report, rejection_reason, provider, created_at FROM analysis_reports
      WHERE user_id=$1 AND issue_id=$2 ORDER BY created_at DESC LIMIT 1`,
    [req.user.id, req.valid.query.issueId],
  );
  res.json({ analysis: rows[0] ?? null });
});

router.get('/:id', validate({ params: idParam }), async (req, res) => {
  const { rows } = await query(
    'SELECT id, issue_id, status, report, rejection_reason, provider, created_at FROM analysis_reports WHERE id=$1 AND user_id=$2',
    [req.valid.params.id, req.user.id],
  );
  // Same 404 for "not yours" and "does not exist", so ids cannot be probed.
  if (!rows[0]) throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found');
  res.json({ analysis: rows[0] });
});

export default router;
