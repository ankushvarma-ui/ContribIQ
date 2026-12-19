// SQL for user profiles.
import { query, withTransaction } from '../../config/database.js';

export async function getProfile(userId) {
  const { rows } = await query(
    `SELECT u.id, u.login, u.avatar_url, u.experience, u.contribution_types, u.include_occupied, u.created_at,
            coalesce(array_agg(s.skill_key ORDER BY s.skill_key) FILTER (WHERE s.skill_key IS NOT NULL), '{}') AS skills
       FROM users u LEFT JOIN user_skills s ON s.user_id = u.id WHERE u.id = $1 GROUP BY u.id`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function updateProfile(userId, { skills, experience, contribution_types, include_occupied }) {
  await withTransaction(async (c) => {
    await c.query(
      'UPDATE users SET experience=$2, contribution_types=$3, include_occupied=$4, updated_at=now() WHERE id=$1',
      [userId, experience, contribution_types, include_occupied],
    );
    await c.query('DELETE FROM user_skills WHERE user_id=$1', [userId]);
    if (skills.length) await c.query('INSERT INTO user_skills (user_id, skill_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [userId, skills]);
  });
  return getProfile(userId);
}

/** Everything stored about the user (privacy: right of access). */
export async function exportData(userId) {
  const [profile, bookmarks, feedback, reports] = await Promise.all([
    getProfile(userId),
    query('SELECT issue_id, note, created_at FROM bookmarks WHERE user_id=$1', [userId]),
    query('SELECT issue_id, kind, comment, created_at FROM feedback WHERE user_id=$1', [userId]),
    query('SELECT id, issue_id, status, created_at FROM analysis_reports WHERE user_id=$1', [userId]),
  ]);
  return { profile, bookmarks: bookmarks.rows, feedback: feedback.rows, analysisReports: reports.rows };
}

export async function deleteAccount(userId) {
  // ON DELETE CASCADE removes sessions, skills, bookmarks, feedback and reports.
  await query('DELETE FROM users WHERE id=$1', [userId]);
}

export async function hasSkills(userId) {
  const { rows } = await query('SELECT 1 FROM user_skills WHERE user_id=$1 LIMIT 1', [userId]);
  return rows.length > 0;
}
