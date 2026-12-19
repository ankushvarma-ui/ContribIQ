// Canonical skills and the directed skill graph in PostgreSQL.
import { withTransaction } from '../../config/database.js';
import taxonomy, { relationships, SKILL_POLICY_VERSION } from '../../config/taxonomy.js';
import { config } from '../recommendations/ranking.js';

/** Write src/taxonomy.js into the skills tables. Idempotent; run by scripts/migrate.js. */
export async function syncTaxonomy() {
  await withTransaction(async (c) => {
    await c.query(
      `INSERT INTO skills (key, label, category) SELECT * FROM unnest($1::text[], $2::text[], $3::text[])
       ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, category = EXCLUDED.category`,
      [taxonomy.map((t) => t.key), taxonomy.map((t) => t.label), taxonomy.map((t) => t.category)],
    );
    await c.query("DELETE FROM skill_relationships WHERE source = 'taxonomy'");
    await c.query(
      `INSERT INTO skill_relationships (from_skill, to_skill, relation_type, weight, policy_version)
       SELECT f, t, r, w, $5 FROM unnest($1::text[], $2::text[], $3::text[], $4::real[]) AS x(f, t, r, w)`,
      [relationships.map((e) => e[0]), relationships.map((e) => e[1]), relationships.map((e) => e[2]), relationships.map((e) => e[3]), SKILL_POLICY_VERSION],
    );
  });
}

/**
 * Skills reachable from `keys` over approved edges, excluding `keys` themselves.
 * Returns { related: Map(key -> { path, depth, weight }), complete }. On timeout or error it degrades
 * to direct matching only (complete=false) instead of failing the search.
 */
export async function expandSkills(keys, { maxDepth, maxNodes, timeoutMs, relationTypes } = config.graph) {
  if (!keys.length) return { related: new Map(), complete: true };
  try {
    const rows = await withTransaction(async (c) => {
      await c.query(`SET LOCAL statement_timeout = ${Number(timeoutMs) | 0}`);
      // path stops cycles; the strongest path per skill wins (weights multiply along a path, never sum across paths).
      const res = await c.query(
        `WITH RECURSIVE walk(skill, depth, path, weight) AS (
            SELECT k, 0, ARRAY[k], 1::real FROM unnest($1::text[]) AS k
            UNION ALL
            SELECT r.to_skill, w.depth + 1, w.path || r.to_skill, (w.weight * r.weight)::real
              FROM walk w JOIN skill_relationships r ON r.from_skill = w.skill
             WHERE w.depth < $2 AND r.relation_type = ANY($4::text[]) AND NOT r.to_skill = ANY(w.path))
         SELECT * FROM (
           SELECT DISTINCT ON (skill) skill, depth, path, weight FROM walk
            WHERE depth > 0 AND NOT skill = ANY($1::text[])
            ORDER BY skill, weight DESC, depth) best
         ORDER BY weight DESC, skill LIMIT $3`,
        [keys, maxDepth, maxNodes, relationTypes],
      );
      return res.rows;
    });
    return { related: new Map(rows.map((r) => [r.skill, { path: r.path, depth: r.depth, weight: Number(r.weight.toFixed(3)) }])), complete: true };
  } catch (err) {
    if (err.dbUnavailable) throw err;
    console.error('skill graph expansion failed:', err.code || err.message);
    return { related: new Map(), complete: false };
  }
}
