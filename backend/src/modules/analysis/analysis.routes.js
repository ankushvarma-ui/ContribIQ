import { Router } from 'express';
import { z } from 'zod';
import db from '../../config/database.js';
import validate from '../../middlewares/validation.middleware.js';
import rateLimit from '../../middlewares/rateLimit.middleware.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import AppError from '../../utils/AppError.js';
import * as issues from '../issues/issues.repository.js';
import { getEvidence } from '../evidence/evidence.service.js';
import { requestAnalysis, AiUnavailableError } from '../../integrations/ai/aiClient.js';
import { validateAiResponse } from './reportValidator.js';
import { idParam } from '../issues/issues.presenter.js';

const router = Router();
router.use(requireAuth);

/** Bounded, credential-free package: issue text and evidence excerpts only. */
export function buildPackage(issue, evidence) {
  return {
    issue: { title: issue.title.slice(0, 300), body: (issue.body ?? '').slice(0, 8000), labels: issue.labels.slice(0, 20) },
    evidence: evidence.slice(0, 25).map((e) => ({
      id: e.evidence_key, kind: e.kind, title: e.title.slice(0, 200), path: e.path ?? null,
      line_start: e.line_start ?? null, line_end: e.line_end ?? null, excerpt: e.excerpt.slice(0, 1500),
    })),
  };
}

async function saveReport(userId, issueId, status, report, reason, provider) {
  const { rows } = await db.query(
    `INSERT INTO analysis_reports (user_id, issue_id, status, report, rejection_reason, provider)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, status, report, rejection_reason, provider, created_at`,
    [userId, issueId, status, report ? JSON.stringify(report) : null, reason ?? null, provider ?? null],
  );
  return rows[0];
}

router.post('/', rateLimit({ windowMs: 3600_000, max: 10, key: (req) => `ai:${req.user.id}` }),
  validate({ body: z.object({ issueId: z.number().int().positive() }).strict() }), async (req, res) => {
    const issue = await issues.getIssue(req.valid.body.issueId);
    if (!issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
    const { evidence, guidance, warnings } = await getEvidence(issue);
    let saved;
    try {
      const raw = await requestAnalysis(buildPackage(issue, evidence));
      const v = validateAiResponse(raw, evidence);
      saved = v.ok
        ? await saveReport(req.user.id, issue.id, 'completed', v.report, null, v.provider)
        : await saveReport(req.user.id, issue.id, 'rejected', null, v.reason, raw?.provider);
    } catch (err) {
      if (!(err instanceof AiUnavailableError)) throw err;
      saved = await saveReport(req.user.id, issue.id, 'unavailable', null, err.reason, null);
    }
    // Evidence and conventional guidance are always returned, so the page works without AI.
    res.status(201).json({ analysis: saved, evidence, guidance, warnings });
  });

router.get('/', validate({ query: z.object({ issueId: z.coerce.number().int().positive() }) }), async (req, res) => {
  const { rows } = await db.query(
    `SELECT id, status, report, rejection_reason, provider, created_at FROM analysis_reports
      WHERE user_id=$1 AND issue_id=$2 ORDER BY created_at DESC LIMIT 1`,
    [req.user.id, req.valid.query.issueId],
  );
  res.json({ analysis: rows[0] ?? null });
});

router.get('/:id', validate({ params: idParam }), async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, issue_id, status, report, rejection_reason, provider, created_at FROM analysis_reports WHERE id=$1 AND user_id=$2',
    [req.valid.params.id, req.user.id],
  );
  // Same 404 for "not yours" and "does not exist" (no IDOR oracle).
  if (!rows[0]) throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found');
  res.json({ analysis: rows[0] });
});

export default router;
