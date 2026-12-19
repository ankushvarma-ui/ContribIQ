// SQL for issues, plus the public JSON shape of an issue.
import { z } from 'zod';
import { query } from '../../config/database.js';
import { skillKeys } from '../../config/taxonomy.js';

// ---------- request parameters ----------

// "a,b,c" -> list of known skill keys. An unknown key is an error, not silently dropped.
export const skillsParam = z.string().max(1000).optional()
  .transform((s) => (s ? [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))] : []))
  .pipe(z.array(z.string().refine((k) => skillKeys.has(k), 'Unknown skill')).max(40));

export const idParam = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

// ---------- public shape ----------

/** What the browser sees. Lists leave out the body (it can be large); the detail page includes it. */
export function presentIssue(i, { withBody = false } = {}) {
  return {
    id: Number(i.id),
    number: i.number,
    title: i.title,
    ...(withBody ? { body: i.body } : {}),
    htmlUrl: i.html_url,
    state: i.state,
    labels: i.labels,
    assignees: i.assignees,
    commentsCount: i.comments_count,
    createdAt: i.gh_created_at,
    updatedAt: i.gh_updated_at,
    mentionedSkills: i.mentioned_skills,
    availability: { status: i.availability, reasons: i.availability_reasons, checkedAt: i.availability_checked_at },
    repository: {
      id: Number(i.repository_id),
      fullName: i.repo_full_name,
      htmlUrl: i.repo_html_url,
      skills: i.repo_skills,
      hasContributing: i.repo_has_contributing,
      hasTestScript: i.repo_has_test_script,
      pushedAt: i.repo_pushed_at,
    },
    syncedAt: i.synced_at,
  };
}

// ---------- reads ----------

const ISSUE_COLUMNS = `
  i.id, i.repository_id, i.number, i.title, i.body, i.html_url, i.state, i.labels, i.assignees, i.author_login,
  i.comments_count, i.gh_created_at, i.gh_updated_at, i.mentioned_skills, i.availability, i.availability_reasons,
  i.availability_checked_at, i.synced_at,
  r.full_name AS repo_full_name, r.html_url AS repo_html_url, r.is_archived AS repo_is_archived, r.is_private AS repo_is_private,
  r.pushed_at AS repo_pushed_at, r.has_contributing AS repo_has_contributing, r.contributing_path AS repo_contributing_path,
  r.has_test_script AS repo_has_test_script, r.default_branch AS repo_default_branch, r.synced_at AS repo_synced_at,
  coalesce((SELECT array_agg(DISTINCT t.skill_key) FROM repository_technologies t WHERE t.repository_id = r.id), '{}') AS repo_skills`;

export async function getIssue(id) {
  const { rows } = await query(`SELECT ${ISSUE_COLUMNS} FROM issues i JOIN repositories r ON r.id = i.repository_id WHERE i.id = $1 AND r.is_private = false`, [id]);
  return rows[0] ?? null;
}

export async function getActivity(issueId) {
  const { rows } = await query('SELECT events_raw, fetched_at FROM issue_activity WHERE issue_id = $1', [issueId]);
  return rows[0] ?? null;
}

/** Open issues where the issue or its repository uses one of the skills (input for ranking). */
// Bot issues (dependency dashboards, release trackers) are not contribution opportunities.
const NOT_BOT = "COALESCE(i.author_login, '') NOT LIKE '%[bot]'";

export async function listCandidates(skills, limit) {
  const { rows } = await query(
    `SELECT ${ISSUE_COLUMNS} FROM issues i JOIN repositories r ON r.id = i.repository_id
      WHERE i.state='open' AND r.is_private=false AND r.is_archived=false AND ${NOT_BOT}
        AND (i.mentioned_skills && $1::text[]
             OR EXISTS (SELECT 1 FROM repository_technologies t WHERE t.repository_id = r.id AND t.skill_key = ANY($1::text[])))
      ORDER BY i.gh_updated_at DESC LIMIT $2`,
    [skills, limit],
  );
  return rows;
}

export async function search({ q, skills, availability, labelled, repository, limit, offset }) {
  const where = ["i.state='open'", 'r.is_private=false', 'r.is_archived=false', NOT_BOT];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; }; // adds a bound parameter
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
  const { rows } = await query(
    `SELECT ${ISSUE_COLUMNS}, ${rank} AS text_rank, count(*) OVER() AS total
       FROM issues i JOIN repositories r ON r.id=i.repository_id
      WHERE ${where.join(' AND ')}
      ORDER BY text_rank DESC NULLS LAST, i.gh_updated_at DESC, i.id
      LIMIT ${p(limit)} OFFSET ${p(offset)}`,
    params,
  );
  return { total: Number(rows[0]?.total ?? 0), rows };
}

/** Other issues in the same repository that share title words (past discussion, earlier fixes). */
export async function relatedIssues(repositoryId, issueId, title, limit = 5) {
  // Only [a-z0-9] words, so the joined to_tsquery string cannot contain query syntax.
  const words = [...new Set(title.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [])].slice(0, 8);
  if (!words.length) return [];
  const { rows } = await query(
    `SELECT id, number, title, html_url, state FROM issues
      WHERE repository_id=$1 AND id<>$2 AND search_doc @@ to_tsquery('english', $3)
      ORDER BY (state='closed') DESC, ts_rank(search_doc, to_tsquery('english', $3)) DESC LIMIT $4`,
    [repositoryId, issueId, words.join(' | '), limit],
  );
  return rows;
}

// ---------- writes (used by the sync) ----------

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

/** After a COMPLETE open-issue listing: any stored open issue not in it is no longer open. */
export async function closeMissing(client, repositoryId, openGithubIds) {
  const { rowCount } = await client.query(
    "UPDATE issues SET state='closed', synced_at=now() WHERE repository_id=$1 AND state='open' AND NOT (github_id = ANY($2::bigint[]))",
    [repositoryId, openGithubIds],
  );
  return rowCount;
}

/** Mark issues GitHub reported as closed. */
export async function markClosed(client, repositoryId, githubIds) {
  const { rowCount } = await client.query(
    "UPDATE issues SET state='closed', synced_at=now() WHERE repository_id=$1 AND state='open' AND github_id = ANY($2::bigint[])",
    [repositoryId, githubIds],
  );
  return rowCount;
}

/** Oldest time we last saw one of this repository's issues open (null if none are stored as open). */
export async function oldestOpenSync(repositoryId) {
  const { rows } = await query("SELECT min(synced_at) AS at FROM issues WHERE repository_id=$1 AND state='open'", [repositoryId]);
  return rows[0]?.at ?? null;
}

export async function saveAvailability(issueId, { status, reasons }, events) {
  if (events) {
    await query(
      `INSERT INTO issue_activity (issue_id, events_raw, fetched_at) VALUES ($1,$2,now())
       ON CONFLICT (issue_id) DO UPDATE SET events_raw=EXCLUDED.events_raw, fetched_at=now()`,
      [issueId, JSON.stringify(events)],
    );
  }
  // Without fresh events, keep a status we already observed; only a new assignee may replace it.
  await query(
    `UPDATE issues SET availability=$2, availability_reasons=$3,
            availability_checked_at = CASE WHEN $4 THEN now() ELSE availability_checked_at END
      WHERE id=$1 AND ($4 OR availability_checked_at IS NULL OR $2 = 'likely_occupied')`,
    [issueId, status, JSON.stringify(reasons), Boolean(events)],
  );
}
