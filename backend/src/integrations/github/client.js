import { Octokit } from '@octokit/rest';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const isValidRepoName = (fullName) => typeof fullName === 'string' && REPO_RE.test(fullName) && !fullName.includes('..');

export class GitHubRateLimitError extends AppError {
  constructor(resetAt) {
    super(503, 'GITHUB_RATE_LIMITED', 'GitHub rate limit reached; showing cached data', { resetAt });
  }
}

const silent = { debug() {}, info() {}, warn() {}, error() {} };
// Only api.github.com is ever contacted (Octokit default baseUrl); URLs from issue text are never fetched.
const octokit = new Octokit({ auth: env.GITHUB_TOKEN, userAgent: 'contribiq-mvp', log: silent });

export const rateState = { remaining: null, resetAt: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function trackRate(headers = {}) {
  if (headers['x-ratelimit-remaining'] !== undefined) rateState.remaining = Number(headers['x-ratelimit-remaining']);
  if (headers['x-ratelimit-reset'] !== undefined) rateState.resetAt = new Date(Number(headers['x-ratelimit-reset']) * 1000).toISOString();
}

/**
 * GET a GitHub REST route with timeout, bounded retries (network/5xx only) and rate-limit stop.
 * Returns { data, headers, notModified }.
 */
export async function ghGet(route, params = {}, { etag, timeoutMs = 15000, retries = 2, client = octokit } = {}) {
  if (rateState.remaining === 0 && rateState.resetAt && new Date(rateState.resetAt) > new Date()) {
    throw new GitHubRateLimitError(rateState.resetAt);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await client.request(`GET ${route}`, {
        ...params,
        headers: { ...(etag ? { 'if-none-match': etag } : {}), 'x-github-api-version': '2022-11-28' },
        request: { signal: AbortSignal.timeout(timeoutMs) },
      });
      trackRate(res.headers);
      return { data: res.data, headers: res.headers, notModified: false };
    } catch (err) {
      const status = err.status;
      trackRate(err.response?.headers);
      if (status === 304) return { data: null, headers: err.response?.headers ?? {}, notModified: true };
      if (status === 429 || (status === 403 && (rateState.remaining === 0 || err.response?.headers?.['retry-after']))) {
        throw new GitHubRateLimitError(rateState.resetAt);
      }
      const transient = !status || status >= 500;
      if (!transient || attempt >= retries) throw err;
      await sleep(500 * 2 ** attempt);
    }
  }
}

/** Page through a list endpoint, stopping at maxPages. Reports whether data was truncated. */
export async function ghPaginate(route, params = {}, { maxPages = 3, perPage = 100, etag, client } = {}) {
  const items = [];
  let firstHeaders = {};
  for (let page = 1; page <= maxPages; page++) {
    const res = await ghGet(route, { ...params, per_page: perPage, page }, { etag: page === 1 ? etag : undefined, client });
    if (res.notModified) return { items: null, notModified: true, headers: res.headers, truncated: false };
    if (page === 1) firstHeaders = res.headers;
    if (!Array.isArray(res.data)) throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'Unexpected GitHub list response');
    items.push(...res.data);
    const hasNext = /rel="next"/.test(res.headers.link || '');
    if (!hasNext || res.data.length < perPage) return { items, notModified: false, headers: firstHeaders, truncated: false };
  }
  return { items, notModified: false, headers: firstHeaders, truncated: true };
}

export default { ghGet, ghPaginate, isValidRepoName, rateState };
