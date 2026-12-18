import { Router } from 'express';
import taxonomy, { contributionTypes } from '../../config/taxonomy.js';

const router = Router();
const payload = {
  skills: taxonomy.map(({ key, label, category }) => ({ key, label, category })),
  contributionTypes,
};

router.get('/', (req, res) => res.json(payload));

export default router;
