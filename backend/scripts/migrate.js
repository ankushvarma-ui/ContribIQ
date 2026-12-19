// Applies migrations/*.sql in name order, each once, each in its own transaction.
import { readdir, readFile } from 'node:fs/promises';
import { pool, query, withTransaction } from '../src/config/database.js';
import { syncTaxonomy } from '../src/modules/skills/skillGraph.repository.js';

const dir = new URL('../migrations/', import.meta.url);

try {
  await query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const { rows } = await query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(new URL(file, dir), 'utf8');
    await withTransaction(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
    });
    console.log('applied', file);
  }
  await syncTaxonomy();
  console.log('migrations up to date; skill taxonomy synced');
} catch (err) {
  console.error('migration failed:', err.code || '', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
