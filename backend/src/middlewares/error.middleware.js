// 404 and the central error handler.
import config from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// Express needs all four arguments to treat this as the error handler.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const send = (status, code, message, details) => res.status(status).json({ error: { code, message, details } });
  if (err instanceof AppError) return send(err.status, err.code, err.message, err.details);
  if (err.type === 'entity.too.large') return send(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  if (err.type === 'entity.parse.failed') return send(400, 'BAD_JSON', 'Malformed JSON body');
  if (err.dbUnavailable) return send(503, 'DATABASE_UNAVAILABLE', 'Service temporarily unavailable');
  // Log code and message only: never the request (it holds cookies).
  console.error('Unexpected error:', err.code || '', err.message);
  if (config.NODE_ENV === 'development') console.error(err.stack);
  send(500, 'INTERNAL', 'Unexpected server error');
}
