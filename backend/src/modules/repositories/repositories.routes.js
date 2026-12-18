import { Router } from 'express';
import * as repos from './repositories.repository.js';

const router = Router();

router.get('/', async (req, res) => {
  const [items, lastSync] = await Promise.all([repos.listRepositories(), repos.lastSync()]);
  res.json({ lastSync, items });
});

export default router;
