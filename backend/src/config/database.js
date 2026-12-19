// PostgreSQL connection pool. All SQL in this project uses $1, $2... parameters, never string building.
import pg from 'pg';
import config from './env.js';

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 10000,
});

// An idle connection error must not crash the server; the next query reports it.
pool.on('error', (err) => console.error('database pool error:', err.code || err.message));

// Connection and login failures (no SQLSTATE code, or classes 08/28/3D/53/57P) mean "database down", not "bad query".
const DOWN = /^(08|28|3D|53|57P)/;
export function markUnavailable(err) {
  if (!err.code || DOWN.test(err.code) || ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET'].includes(err.code)) {
    err.dbUnavailable = true;
  }
  return err;
}

export async function query(text, params) {
  try {
    return await pool.query(text, params);
  } catch (err) {
    throw markUnavailable(err);
  }
}

/** Run fn(client) inside BEGIN/COMMIT; any error rolls everything back. */
export async function withTransaction(fn) {
  const client = await pool.connect().catch((err) => { throw markUnavailable(err); });
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
