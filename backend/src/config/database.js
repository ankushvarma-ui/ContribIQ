import pg from 'pg';
import env from './env.js';

const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 10000,
});

// An idle client error must not crash the process; queries will surface failures.
pool.on('error', (err) => console.error('pg pool error:', err.code || err.message));

// Errors returned by PostgreSQL carry a SQLSTATE code; connection/auth failures from the driver
// (e.g. "SASL ... password must be a string", ECONNREFUSED) do not or use connection classes.
const UNAVAILABLE = /^(08|28|3D|53|57P)/;
export function markUnavailable(err) {
  if (!err.code || UNAVAILABLE.test(err.code) || ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET'].includes(err.code)) err.dbUnavailable = true;
  return err;
}

async function query(text, params) {
  try { return await pool.query(text, params); } catch (err) { throw markUnavailable(err); }
}

async function withTransaction(fn) {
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

export default { pool, query, withTransaction };
