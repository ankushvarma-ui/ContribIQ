import env from '../../config/env.js';

const MAX_RESPONSE_BYTES = 200_000;

export class AiUnavailableError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

/**
 * POST the evidence package to the private FastAPI service. No user identity or GitHub
 * credentials are ever included. Throws AiUnavailableError on any transport failure.
 */
export async function requestAnalysis(pkg, fetchImpl = fetch) {
  if (!env.aiEnabled) throw new AiUnavailableError('AI service is not configured');
  let res;
  try {
    res = await fetchImpl(new URL('/internal/v1/analyze', env.AI_SERVICE_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.AI_SERVICE_TOKEN}` },
      body: JSON.stringify(pkg),
      signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
      redirect: 'error',
    });
  } catch (err) {
    throw new AiUnavailableError(err.name === 'TimeoutError' ? 'AI service timed out' : 'AI service unreachable');
  }
  if (res.status === 401 || res.status === 403) throw new AiUnavailableError('AI service rejected authentication');
  if (!res.ok) throw new AiUnavailableError(`AI service returned ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_RESPONSE_BYTES) throw new AiUnavailableError('AI response too large');
  try { return JSON.parse(text); } catch { throw new AiUnavailableError('AI response was not JSON'); }
}
