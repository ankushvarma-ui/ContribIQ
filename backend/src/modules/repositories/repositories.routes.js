// GET /api/repositories: the tracked repositories and the last sync time.
import { Router } from 'express';
import { query } from '../../config/database.js';

const router = Router();

router.get('/repositories', async (req, res) => {
  const [repos, sync] = await Promise.all([
    query(
      `SELECT r.id, r.full_name, r.html_url, r.description, r.primary_language, r.license_spdx, r.stars, r.is_archived,
              r.pushed_at, r.has_contributing, r.has_test_script, r.external_merged_prs_90d, r.completeness, r.synced_at,
              coalesce(array_agg(DISTINCT t.skill_key) FILTER (WHERE t.skill_key IS NOT NULL), '{}') AS technologies,
              (SELECT count(*)::int FROM issues i WHERE i.repository_id = r.id AND i.state = 'open') AS open_issues
         FROM repositories r LEFT JOIN repository_technologies t ON t.repository_id = r.id
        WHERE r.is_private = false
        GROUP BY r.id ORDER BY r.full_name`,
    ),
    query("SELECT max(finished_at) AS last_finished FROM synchronization_jobs WHERE status IN ('succeeded','partial')"),
  ]);
  res.json({ lastSync: sync.rows[0]?.last_finished ?? null, items: repos.rows });
});

export default router;
