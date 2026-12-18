import env from '../config/env.js';

const DB_DOWN_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT']);

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// eslint-disable-next-line no-unused-vars
export default function errorHandler(err, req, res, next) {
  if (err.isOperational) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON body' } });
  }
  if (err.dbUnavailable || DB_DOWN_CODES.has(err.code)) {
    return res.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Service temporarily unavailable' } });
  }
  // Log the code and message only; never the request body or headers (cookies/tokens).
  console.error('Unhandled error:', err.code || '', err.message);
  if (!env.isProd && env.NODE_ENV !== 'test') console.error(err.stack);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Unexpected server error' } });
}
