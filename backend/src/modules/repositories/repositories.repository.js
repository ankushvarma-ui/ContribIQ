import db from '../../config/database.js';

export async function upsertRepository(client, r) {
  const { rows } = await client.query(
    `INSERT INTO repositories (github_id, full_name, html_url, description, default_branch, primary_language, license_spdx,
        stars, is_private, is_archived, pushed_at, has_contributing, contributing_path, has_test_script,
        external_merged_prs_90d, raw, completeness, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
     ON CONFLICT (github_id) DO UPDATE SET
        full_name=EXCLUDED.full_name, html_url=EXCLUDED.html_url, description=EXCLUDED.description,
        default_branch=EXCLUDED.default_branch, primary_language=EXCLUDED.primary_language, license_spdx=EXCLUDED.license_spdx,
        stars=EXCLUDED.stars, is_private=EXCLUDED.is_private, is_archived=EXCLUDED.is_archived, pushed_at=EXCLUDED.pushed_at,
        has_contributing=EXCLUDED.has_contributing, contributing_path=EXCLUDED.contributing_path,
        has_test_script=EXCLUDED.has_test_script, external_merged_prs_90d=EXCLUDED.external_merged_prs_90d,
        raw=EXCLUDED.raw, completeness=EXCLUDED.completeness, synced_at=now()
     RETURNING id, issues_etag`,
    [r.github_id, r.full_name, r.html_url, r.description, r.default_branch, r.primary_language, r.license_spdx,
      r.stars, r.is_private, r.is_archived, r.pushed_at, r.has_contributing, r.contributing_path, r.has_test_script,
      r.external_merged_prs_90d, r.raw, r.completeness],
  );
  return rows[0];
}

export async function replaceTechnologies(client, repositoryId, techs) {
  await client.query('DELETE FROM repository_technologies WHERE repository_id = $1', [repositoryId]);
  for (const t of techs) {
    await client.query(
      'INSERT INTO repository_technologies (repository_id, skill_key, source, evidence) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [repositoryId, t.skill_key, t.source, t.evidence],
    );
  }
}

export async function setIssuesEtag(repositoryId, etag) {
  await db.query('UPDATE repositories SET issues_etag = $2 WHERE id = $1', [repositoryId, etag ?? null]);
}

export async function startJob(kind, target) {
  const { rows } = await db.query("INSERT INTO synchronization_jobs (kind, target, status) VALUES ($1,$2,'running') RETURNING id", [kind, target]);
  return rows[0].id;
}

export async function finishJob(id, status, stats, error) {
  await db.query('UPDATE synchronization_jobs SET status=$2, stats=$3, error=$4, finished_at=now() WHERE id=$1', [id, status, stats, error ?? null]);
}

export async function listRepositories() {
  const { rows } = await db.query(
    `SELECT r.id, r.full_name, r.html_url, r.description, r.primary_language, r.license_spdx, r.stars, r.is_archived,
            r.pushed_at, r.has_contributing, r.has_test_script, r.external_merged_prs_90d, r.completeness, r.synced_at,
            coalesce(array_agg(DISTINCT t.skill_key) FILTER (WHERE t.skill_key IS NOT NULL), '{}') AS technologies,
            (SELECT count(*)::int FROM issues i WHERE i.repository_id = r.id AND i.state = 'open') AS open_issues
       FROM repositories r LEFT JOIN repository_technologies t ON t.repository_id = r.id
      WHERE r.is_private = false
      GROUP BY r.id ORDER BY r.full_name`,
  );
  return rows;
}

export async function lastSync() {
  const { rows } = await db.query("SELECT max(finished_at) AS last_finished FROM synchronization_jobs WHERE status IN ('succeeded','partial')");
  return rows[0]?.last_finished ?? null;
}
