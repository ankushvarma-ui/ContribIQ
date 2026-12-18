import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import db from '../../config/database.js';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';
import { hashSessionId } from '../../middlewares/auth.middleware.js';

const b64url = (buf) => buf.toString('base64url');
export const redirectUri = () => `${env.BACKEND_PUBLIC_URL}/api/auth/github/callback`;

export function createAuthorization() {
  const state = b64url(randomBytes(32));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri(),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: '', // no scopes: public profile identity only, no repo or write access
    allow_signup: 'true',
  }).toString();
  return { url: url.toString(), state, verifier };
}

export function statesMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length < 32) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

const tokenSchema = z.object({ access_token: z.string().min(1) }).loose();
const userSchema = z.object({ id: z.number().int(), login: z.string().min(1).max(39), avatar_url: z.string().url().nullable().optional() }).loose();

/** Exchange the code server-side, read the identity, then drop the GitHub token (it is never stored). */
export async function exchangeCodeForUser(code, verifier, fetchImpl = fetch) {
  const tokenRes = await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: redirectUri(), code_verifier: verifier }),
    signal: AbortSignal.timeout(10000),
  });
  const token = tokenSchema.safeParse(await tokenRes.json().catch(() => null));
  if (!tokenRes.ok || !token.success) throw new AppError(401, 'OAUTH_EXCHANGE_FAILED', 'GitHub sign-in failed');
  const userRes = await fetchImpl('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token.data.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'contribiq-mvp' },
    signal: AbortSignal.timeout(10000),
  });
  const user = userSchema.safeParse(await userRes.json().catch(() => null));
  if (!userRes.ok || !user.success) throw new AppError(401, 'OAUTH_PROFILE_FAILED', 'Could not read GitHub profile');
  return user.data;
}

export async function upsertUserAndCreateSession(ghUser) {
  const raw = b64url(randomBytes(32));
  const userId = await db.withTransaction(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO users (github_id, login, avatar_url) VALUES ($1,$2,$3)
       ON CONFLICT (github_id) DO UPDATE SET login=EXCLUDED.login, avatar_url=EXCLUDED.avatar_url, updated_at=now()
       RETURNING id`,
      [ghUser.id, ghUser.login, ghUser.avatar_url ?? null],
    );
    await c.query("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3))", [hashSessionId(raw), rows[0].id, env.SESSION_TTL_HOURS]);
    await c.query('DELETE FROM sessions WHERE expires_at < now()');
    return rows[0].id;
  });
  return { sessionId: raw, userId };
}

export async function destroySession(raw) {
  if (typeof raw === 'string') await db.query('DELETE FROM sessions WHERE id_hash=$1', [hashSessionId(raw)]);
}

export async function hasSkills(userId) {
  const { rows } = await db.query('SELECT 1 FROM user_skills WHERE user_id=$1 LIMIT 1', [userId]);
  return rows.length > 0;
}
