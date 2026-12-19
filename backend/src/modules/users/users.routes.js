// The signed-in user's own profile: read, update, export, delete.
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, SESSION_COOKIE } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validation.middleware.js';
import { skillKeys, contributionTypes } from '../../config/taxonomy.js';
import * as users from './users.service.js';

const router = Router();
router.use(requireAuth);

const profileSchema = z.object({
  skills: z.array(z.string().refine((k) => skillKeys.has(k), 'Unknown skill')).max(40).transform((a) => [...new Set(a)]),
  experience: z.enum(['beginner', 'intermediate', 'advanced']),
  contribution_types: z.array(z.enum(contributionTypes)).max(contributionTypes.length).transform((a) => [...new Set(a)]),
  include_occupied: z.boolean().default(false),
}).strict();

router.get('/me', async (req, res) => {
  res.json({ profile: await users.getProfile(req.user.id) });
});

router.put('/me', validate({ body: profileSchema }), async (req, res) => {
  res.json({ profile: await users.updateProfile(req.user.id, req.valid.body) });
});

router.get('/me/export', async (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="contribiq-data.json"');
  res.json(await users.exportData(req.user.id));
});

router.delete('/me', async (req, res) => {
  await users.deleteAccount(req.user.id);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
});

export default router;
