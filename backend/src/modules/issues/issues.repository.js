import db from '../../config/database.js';

const ISSUE_COLUMNS = `
  i.id, i.repository_id, i.number, i.title, i.body, i.html_url, i.state, i.labels, i.assignees, i.author_login,
  i.comments_count, i.gh_created_at, i.gh_updated_at, i.mentioned_skills, i.availability, i.availability_reasons,
  i.availability_checked_at, i.synced_at,
  r.full_name AS repo_full_name, r.html_url AS repo_html_url, r.is_archived AS repo_is_archived, r.is_private AS repo_is_private,
  r.pushed_at AS repo_pushed_at, r.has_contributing AS repo_has_contributing, r.contributing_path AS repo_contributing_path,
  r.has_test_script AS repo_has_test_script, r.default_branch AS repo_default_branch, r.synced_at AS repo_synced_at,
  coalesce((SELECT array_agg(DISTINCT t.skill_key) FROM repository_technologies t WHERE t.repository_id = r.id), '{}') AS repo_skills`;

export async function upsertIssue(client, repositoryId, i) {
  const { rows } = await client.query(
    `INSERT INTO issues (github_id, repository_id, number, title, body, html_url, state, labels, assignees, author_login,
        comments_count, gh_created_at, gh_updated_at, mentioned_skills, raw, synced_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15, now())
     ON CONFLICT (github_id) DO UPDATE SET
        title=EXCLUDED.title, body=EXCLUDED.body, state=EXCLUDED.state, labels=EXCLUDED.labels, assignees=EXCLUDED.assignees,
        comments_count=EXCLUDED.comments_count, gh_updated_at=EXCLUDED.gh_updated_at, mentioned_skills=EXCLUDED.mentioned_skills,
        raw=EXCLUDED.raw, synced_at=now()
     RETURNING id, (xmax = 0) AS inserted`,
    [i.github_id, repositoryId, i.number, i.title, i.body, i.html_url, i.state, i.labels, i.assignees, i.author_login,
      i.comments_count, i.gh_created_at, i.gh_updated_at, i.mentioned_skills, i.raw],
  );
  return rows[0];
}

/** Mark previously-open issues that disappeared from a COMPLETE open-issue listing as closed. */
export async function closeMissing(client, repositoryId, openGithubIds) {
  const { rowCount } = await client.query(
    "UPDATE issues SET state='closed', synced_at=now() WHERE repository_id=$1 AND state='open' AND NOT (github_id = ANY($2::bigint[]))",
    [repositoryId, openGithubIds],
  );
  return rowCount;
}

export async function saveAvailability(issueId, { status, reasons }, events) {
  if (events) {
    await db.query(
      `INSERT INTO issue_activity (issue_id, events_raw, fetched_at) VALUES ($1,$2,now())
       ON CONFLICT (issue_id) DO UPDATE SET events_raw=EXCLUDED.events_raw, fetched_at=now()`,
      [issueId, JSON.stringify(events)],
    );
  }
  // Without fresh events, never overwrite an observed status with "unknown"; only a new assignee
  // (positive evidence from the issue record itself) may override it.
  await db.query(
    `UPDATE issues SET availability=$2, availability_reasons=$3,
            availability_checked_at = CASE WHEN $4 THEN now() ELSE availability_checked_at END
      WHERE id=$1 AND ($4 OR availability_checked_at IS NULL OR $2 = 'likely_occupied')`,
    [issueId, status, JSON.stringify(reasons), Boolean(events)],
  );
}

export async function getIssue(id) {
  const { rows } = await db.query(`SELECT ${ISSUE_COLUMNS} FROM issues i JOIN repositories r ON r.id = i.repository_id WHERE i.id = $1 AND r.is_private = false`, [id]);
  return rows[0] ?? null;
}

export async function getActivity(issueId) {
  const { rows } = await db.query('SELECT events_raw, fetched_at FROM issue_activity WHERE issue_id = $1', [issueId]);
  return rows[0] ?? null;
}

/** Candidate pool for ranking: open issues where the issue or its repository involves a selected skill. */
export async function listCandidates(skills, poolSize) {
  const { rows } = await db.query(
    `SELECT ${ISSUE_COLUMNS} FROM issues i JOIN repositories r ON r.id = i.repository_id
      WHERE i.state='open' AND r.is_private=false AND r.is_archived=false
        AND (i.mentioned_skills && $1::text[]
             OR EXISTS (SELECT 1 FROM repository_technologies t WHERE t.repository_id = r.id AND t.skill_key = ANY($1::text[])))
      ORDER BY i.gh_updated_at DESC LIMIT $2`,
    [skills, poolSize],
  );
  return rows;
}

export async function search({ q, skills, availability, labelled, repository, limit, offset }) {
  const where = ["i.state='open'", 'r.is_private=false', 'r.is_archived=false'];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  let rank = 'NULL::real';
  if (q) {
    const ref = p(q);
    where.push(`i.search_doc @@ websearch_to_tsquery('english', ${ref})`);
    rank = `ts_rank(i.search_doc, websearch_to_tsquery('english', ${ref}))`;
  }
  if (skills?.length) {
    const ref = p(skills);
    where.push(`(i.mentioned_skills && ${ref}::text[] OR EXISTS (SELECT 1 FROM repository_technologies t WHERE t.repository_id=r.id AND t.skill_key = ANY(${ref}::text[])))`);
  }
  if (availability?.length) where.push(`i.availability = ANY(${p(availability)}::text[])`);
  if (labelled === 'labelled') where.push('cardinality(i.labels) > 0');
  if (labelled === 'unlabelled') where.push('cardinality(i.labels) = 0');
  if (repository) where.push(`r.full_name = ${p(repository)}`);
  const sql = `SELECT ${ISSUE_COLUMNS}, ${rank} AS text_rank, count(*) OVER() AS total
                 FROM issues i JOIN repositories r ON r.id=i.repository_id
                WHERE ${where.join(' AND ')}
                ORDER BY text_rank DESC NULLS LAST, i.gh_updated_at DESC, i.id
                LIMIT ${p(limit)} OFFSET ${p(offset)}`;
  const { rows } = await db.query(sql, params);
  return { total: Number(rows[0]?.total ?? 0), rows: rows.map(({ total, ...r }) => r) };
}

/** Closed issues in the same repository that share words with this one (historical context). */
export async function relatedIssues(repositoryId, issueId, title, limit = 5) {
  // Keywords are reduced to [a-z0-9] so the OR-joined to_tsquery string cannot carry tsquery syntax.
  const words = [...new Set((title.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []))].slice(0, 8);
  if (!words.length) return [];
  const { rows } = await db.query(
    `SELECT id, number, title, html_url, state FROM issues
      WHERE repository_id=$1 AND id<>$2 AND search_doc @@ to_tsquery('english', $3)
      ORDER BY (state='closed') DESC, ts_rank(search_doc, to_tsquery('english', $3)) DESC LIMIT $4`,
    [repositoryId, issueId, words.join(' | '), limit],
  );
  return rows;
}
