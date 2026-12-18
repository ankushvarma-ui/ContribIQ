import { Router } from 'express';
import { z } from 'zod';
import db from '../../config/database.js';
import validate from '../../middlewares/validation.middleware.js';
import { requireAuth } from '../../middlewares/auth.middleware.js';
import AppError from '../../utils/AppError.js';
import { idParam } from '../issues/issues.presenter.js';

const router = Router();
router.use(requireAuth);

// Every query is scoped by req.user.id, so one user can never read or change another's bookmarks.
router.get('/', async (req, res) => {
  const { rows } = await db.query(
    `SELECT b.issue_id, b.note, b.created_at, i.title, i.number, i.html_url, i.state, i.availability, i.availability_checked_at,
            r.full_name AS repo_full_name
       FROM bookmarks b JOIN issues i ON i.id=b.issue_id JOIN repositories r ON r.id=i.repository_id
      WHERE b.user_id=$1 ORDER BY b.created_at DESC`,
    [req.user.id],
  );
  res.json({ items: rows.map((r) => ({ ...r, issue_id: Number(r.issue_id) })) });
});

router.put('/:id', validate({ params: idParam, body: z.object({ note: z.string().max(500).optional() }).strict() }), async (req, res) => {
  const { rowCount } = await db.query(
    `INSERT INTO bookmarks (user_id, issue_id, note) SELECT $1, i.id, $3 FROM issues i WHERE i.id=$2
     ON CONFLICT (user_id, issue_id) DO UPDATE SET note=EXCLUDED.note`,
    [req.user.id, req.valid.params.id, req.valid.body.note ?? null],
  );
  if (!rowCount) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
  res.status(204).end();
});

router.delete('/:id', validate({ params: idParam }), async (req, res) => {
  await db.query('DELETE FROM bookmarks WHERE user_id=$1 AND issue_id=$2', [req.user.id, req.valid.params.id]);
  res.status(204).end();
});

export default router;
