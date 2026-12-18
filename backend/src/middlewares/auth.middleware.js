import { createHash } from 'node:crypto';
import db from '../config/database.js';
import env from '../config/env.js';
import AppError from '../utils/AppError.js';

export const SESSION_COOKIE = 'ciq_session';
export const hashSessionId = (raw) => createHash('sha256').update(raw).digest('hex');

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: env.isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
});

/** Attach req.user when a valid, unexpired session cookie is present. Never fails the request. */
export async function loadSession(req, res, next) {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return next();
  try {
    const { rows } = await db.query(
      `SELECT u.id, u.login, u.avatar_url FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id_hash = $1 AND s.expires_at > now()`,
      [hashSessionId(raw)],
    );
    if (rows[0]) req.user = rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Sign in required'));
  next();
}

/** CSRF defence for cookie-authenticated state changes: the Origin must be our frontend. */
export function requireSameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  let origin = req.get('origin');
  if (!origin && req.get('referer')) { try { origin = new URL(req.get('referer')).origin; } catch { origin = null; } }
  if (origin !== env.FRONTEND_ORIGIN) return next(new AppError(403, 'CSRF_REJECTED', 'Cross-site request rejected'));
  next();
}
