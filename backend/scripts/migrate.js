// Applies src/database/migrations/*.sql in name order, each in its own transaction, once.
import { readdir, readFile } from 'node:fs/promises';
import db from '../src/config/database.js';

const dir = new URL('../src/database/migrations/', import.meta.url);

try {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const { rows } = await db.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(new URL(file, dir), 'utf8');
    await db.withTransaction(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
    });
    console.log('applied', file);
  }
  console.log('migrations up to date');
} catch (err) {
  console.error('migration failed:', err.code || '', err.message);
  process.exitCode = 1;
} finally {
  await db.pool.end();
}
