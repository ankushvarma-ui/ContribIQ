import { Router } from 'express';
import { z } from 'zod';
import db from '../../config/database.js';
import validate from '../../middlewares/validation.middleware.js';
import rateLimit from '../../middlewares/rateLimit.middleware.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import AppError from '../../utils/AppError.js';

const router = Router();

const body = z.object({
  issueId: z.number().int().positive(),
  kind: z.enum(['irrelevant_recommendation', 'incorrect_availability', 'inaccurate_ai_explanation', 'other']),
  comment: z.string().trim().max(1000).optional(),
}).strict();

// Stored for offline review only; nothing here changes ranking automatically.
router.post('/', requireAuth, rateLimit({ max: 30, key: (req) => `fb:${req.user.id}` }), validate({ body }), async (req, res) => {
  const { issueId, kind, comment } = req.valid.body;
  const { rowCount } = await db.query(
    'INSERT INTO feedback (user_id, issue_id, kind, comment) SELECT $1, id, $3, $4 FROM issues WHERE id=$2',
    [req.user.id, issueId, kind, comment || null],
  );
  if (!rowCount) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  res.status(201).json({ ok: true });
});

export default router;
