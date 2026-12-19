// Client for the private Python AI service. It only ever receives issue text and evidence excerpts:
// no user identity, cookies or GitHub tokens.
import config from '../../config/env.js';

const MAX_RESPONSE_CHARS = 200_000;

/** status is 'unavailable' (could not get an answer) or 'rejected' (the service refused the answer). */
export class AiError extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
    this.reason = reason;
  }
}

export async function requestAnalysis(pkg, fetchImpl = fetch) {
  if (!config.aiEnabled) throw new AiError('unavailable', 'AI service is not configured');
  let res;
  try {
    res = await fetchImpl(new URL('/internal/v1/analyze', config.AI_SERVICE_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.AI_SERVICE_TOKEN}` },
      body: JSON.stringify(pkg),
      signal: AbortSignal.timeout(config.AI_TIMEOUT_MS),
      redirect: 'error',
    });
  } catch (err) {
    throw new AiError('unavailable', err.name === 'TimeoutError' ? 'AI service timed out' : 'AI service unreachable');
  }
  if (res.status === 401 || res.status === 403) throw new AiError('unavailable', 'AI service rejected authentication');
  // 422: the service ran, but its own checks refused the model's answer.
  if (res.status === 422) throw new AiError('rejected', 'AI output failed the AI service checks');
  if (!res.ok) throw new AiError('unavailable', `AI service returned ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_RESPONSE_CHARS) throw new AiError('rejected', 'AI response too large');
  try { return JSON.parse(text); } catch { throw new AiError('rejected', 'AI response was not JSON'); }
}

/**
 * "provider|model|prompt_version" the AI service runs now, or null when it is not ready or unreachable.
 * Used only as part of the report cache key; null means "do not use the cache".
 */
export async function aiIdentity(fetchImpl = fetch) {
  if (!config.aiEnabled) return null;
  try {
    const res = await fetchImpl(new URL('/ready', config.AI_SERVICE_URL), { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!res.ok) return null;
    const b = await res.json();
    const parts = [b?.provider, b?.model, b?.prompt_version];
    return parts.every((p) => typeof p === 'string' && p.length > 0 && p.length < 200) ? parts.join('|') : null;
  } catch {
    return null;
  }
}
