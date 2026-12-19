// Cookies, sessions, sign-in checks and CSRF (same-origin) protection.
import { createHash } from 'node:crypto';
import config from '../config/env.js';
import { query } from '../config/database.js';
import { AppError } from '../utils/AppError.js';

export const SESSION_COOKIE = 'ciq_session';
export const hashSessionId = (raw) => createHash('sha256').update(raw).digest('hex');

export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: config.isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: config.SESSION_TTL_HOURS * 3600 * 1000,
});

/** Fill req.cookies from the Cookie header (values are URL-decoded, as res.cookie encodes them). */
export function parseCookies(req, res, next) {
  req.cookies = {};
  for (const part of (req.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    try { req.cookies[name] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip a malformed value */ }
  }
  next();
}

/** Set req.user when the session cookie is valid and not expired. Never blocks the request. */
export async function loadSession(req, res, next) {
  const raw = req.cookies[SESSION_COOKIE];
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return next();
  const { rows } = await query(
    `SELECT u.id, u.login, u.avatar_url FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = $1 AND s.expires_at > now()`,
    [hashSessionId(raw)],
  );
  if (rows[0]) req.user = rows[0];
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required');
  next();
}

/** CSRF protection: a request that changes data must come from our own frontend. */
export function requireSameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  let origin = req.get('origin');
  if (!origin && req.get('referer')) {
    try { origin = new URL(req.get('referer')).origin; } catch { origin = null; }
  }
  if (origin !== config.FRONTEND_ORIGIN) throw new AppError(403, 'CSRF_REJECTED', 'Cross-site request rejected');
  next();
}
