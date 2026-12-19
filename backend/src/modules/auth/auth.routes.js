// GitHub sign-in (OAuth with PKCE). We only read the public identity; the GitHub token is thrown away.
import { Router } from 'express';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import config from '../../config/env.js';
import { withTransaction, query } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';
import { rateLimit } from '../../middlewares/rateLimit.middleware.js';
import { SESSION_COOKIE, sessionCookieOptions, hashSessionId } from '../../middlewares/auth.middleware.js';
import { hasSkills } from '../users/users.service.js';

const router = Router();
const OAUTH_COOKIE = 'ciq_oauth';
const oauthCookieOptions = { httpOnly: true, secure: config.isProd, sameSite: 'lax', path: '/api/auth', maxAge: 10 * 60 * 1000 };
const b64url = (buf) => buf.toString('base64url');
const redirectUri = () => `${config.BACKEND_PUBLIC_URL}/api/auth/github/callback`;

export function statesMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length < 32) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const tokenSchema = z.object({ access_token: z.string().min(1) }).loose();
const userSchema = z.object({ id: z.number().int(), login: z.string().min(1).max(39), avatar_url: z.string().url().nullable().optional() }).loose();

/** Swap the one-time code for a token, read who the user is, then forget the token. */
async function exchangeCodeForUser(code, verifier) {
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: config.GITHUB_CLIENT_ID, client_secret: config.GITHUB_CLIENT_SECRET, code, redirect_uri: redirectUri(), code_verifier: verifier }),
    signal: AbortSignal.timeout(10000),
  });
  const token = tokenSchema.safeParse(await tokenRes.json().catch(() => null));
  if (!tokenRes.ok || !token.success) throw new AppError(401, 'OAUTH_EXCHANGE_FAILED', 'GitHub sign-in failed');
  const userRes = await fetch('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token.data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'contribiq' },
    signal: AbortSignal.timeout(10000),
  });
  const user = userSchema.safeParse(await userRes.json().catch(() => null));
  if (!userRes.ok || !user.success) throw new AppError(401, 'OAUTH_PROFILE_FAILED', 'Could not read GitHub profile');
  return user.data;
}

/** Save the user and open a session. The cookie holds a random id; the database stores only its hash. */
async function createSession(ghUser) {
  const sessionId = b64url(randomBytes(32));
  const userId = await withTransaction(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO users (github_id, login, avatar_url) VALUES ($1,$2,$3)
       ON CONFLICT (github_id) DO UPDATE SET login=EXCLUDED.login, avatar_url=EXCLUDED.avatar_url, updated_at=now()
       RETURNING id`,
      [ghUser.id, ghUser.login, ghUser.avatar_url ?? null],
    );
    await c.query('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))', [hashSessionId(sessionId), rows[0].id, config.SESSION_TTL_HOURS]);
    await c.query('DELETE FROM sessions WHERE expires_at < now()');
    return rows[0].id;
  });
  return { sessionId, userId };
}

router.get('/me', (req, res) => {
  res.json({ user: req.user ?? null, authEnabled: config.authEnabled });
});

router.get('/github/login', rateLimit({ max: 20 }), (req, res) => {
  if (!config.authEnabled) throw new AppError(503, 'AUTH_DISABLED', 'GitHub sign-in is not configured on this server');
  const state = b64url(randomBytes(32));
  const verifier = b64url(randomBytes(48));
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: config.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri(),
    state,
    code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    scope: '', // no scopes: public identity only, no access to repositories
    allow_signup: 'true',
  }).toString();
  res.cookie(OAUTH_COOKIE, JSON.stringify({ state, verifier }), oauthCookieOptions);
  res.redirect(302, url.toString());
});

router.get('/github/callback', rateLimit({ max: 20 }), async (req, res) => {
  const fail = (reason) => res.redirect(302, `${config.FRONTEND_ORIGIN}/#/signin?error=${encodeURIComponent(reason)}`);
  let stored = null;
  try { stored = JSON.parse(req.cookies[OAUTH_COOKIE] ?? 'null'); } catch { stored = null; }
  res.clearCookie(OAUTH_COOKIE, { path: '/api/auth' });
  const { code, state } = req.query;
  if (!config.authEnabled) return fail('disabled');
  if (typeof code !== 'string' || code.length > 200 || !statesMatch(state, stored?.state)) return fail('invalid_state');
  try {
    const { sessionId, userId } = await createSession(await exchangeCodeForUser(code, stored.verifier));
    res.cookie(SESSION_COOKIE, sessionId, sessionCookieOptions());
    res.redirect(302, `${config.FRONTEND_ORIGIN}/#/${(await hasSkills(userId)) ? 'dashboard' : 'onboarding'}`);
  } catch (err) {
    console.error('OAuth callback failed:', err.code || err.message);
    fail('exchange_failed');
  }
});

router.post('/logout', async (req, res) => {
  const raw = req.cookies[SESSION_COOKIE];
  if (typeof raw === 'string') await query('DELETE FROM sessions WHERE id_hash=$1', [hashSessionId(raw)]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
});

export default router;
