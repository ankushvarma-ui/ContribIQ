// GET /api/skills: the skill list and contribution types.
import { Router } from 'express';
import taxonomy, { contributionTypes } from '../../config/taxonomy.js';

const router = Router();
const skills = taxonomy.map(({ key, label, category }) => ({ key, label, category }));

router.get('/skills', (req, res) => res.json({ skills, contributionTypes }));

export default router;
