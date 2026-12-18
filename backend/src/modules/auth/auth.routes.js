import { Router } from 'express';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';
import rateLimit from '../../middlewares/rateLimit.middleware.js';
import { SESSION_COOKIE, sessionCookieOptions } from '../../middlewares/auth.middleware.js';
import * as auth from './auth.service.js';

const OAUTH_COOKIE = 'ciq_oauth';
const oauthCookieOpts = { httpOnly: true, secure: env.isProd, sameSite: 'lax', path: '/api/auth', maxAge: 10 * 60 * 1000 };
const router = Router();

router.get('/me', (req, res) => {
  res.json({ user: req.user ?? null, authEnabled: env.authEnabled });
});

router.get('/github/login', rateLimit({ max: 20 }), (req, res) => {
  if (!env.authEnabled) throw new AppError(503, 'AUTH_DISABLED', 'GitHub sign-in is not configured on this server');
  const { url, state, verifier } = auth.createAuthorization();
  res.cookie(OAUTH_COOKIE, JSON.stringify({ state, verifier }), oauthCookieOpts);
  res.redirect(302, url);
});

router.get('/github/callback', rateLimit({ max: 20 }), async (req, res) => {
  const fail = (reason) => res.redirect(302, `${env.FRONTEND_ORIGIN}/#/signin?error=${encodeURIComponent(reason)}`);
  let stored = null;
  try { stored = JSON.parse(req.cookies?.[OAUTH_COOKIE] ?? 'null'); } catch { stored = null; }
  res.clearCookie(OAUTH_COOKIE, { path: '/api/auth' });
  const { code, state } = req.query;
  if (!env.authEnabled) return fail('disabled');
  if (typeof code !== 'string' || code.length > 200 || !auth.statesMatch(state, stored?.state)) return fail('invalid_state');
  try {
    const ghUser = await auth.exchangeCodeForUser(code, stored.verifier);
    const { sessionId, userId } = await auth.upsertUserAndCreateSession(ghUser);
    res.cookie(SESSION_COOKIE, sessionId, sessionCookieOptions());
    res.redirect(302, `${env.FRONTEND_ORIGIN}/#/${(await auth.hasSkills(userId)) ? 'dashboard' : 'onboarding'}`);
  } catch (err) {
    console.error('OAuth callback failed:', err.code || err.message);
    fail('exchange_failed');
  }
});

router.post('/logout', async (req, res) => {
  await auth.destroySession(req.cookies?.[SESSION_COOKIE]);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
});

export default router;
