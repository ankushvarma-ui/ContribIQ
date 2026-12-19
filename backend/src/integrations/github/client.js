// GitHub REST client on Octokit (@octokit/core). Only https://api.github.com is ever called;
// URLs found inside issue text are never fetched.
import { Octokit } from '@octokit/core';
import { z } from 'zod';
import config from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
export const isValidRepoName = (name) => typeof name === 'string' && REPO_RE.test(name) && !name.includes('..');

export class GitHubRateLimitError extends AppError {
  constructor(resetAt) {
    super(503, 'GITHUB_RATE_LIMITED', 'GitHub rate limit reached; showing cached data', { resetAt });
  }
}

// Remaining calls in the "core" bucket (search has its own, smaller bucket and is not mixed in).
export const rateState = { remaining: null, resetAt: null };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function trackRate(headers) {
  if (headers.get('x-ratelimit-resource') !== 'core') return;
  rateState.remaining = Number(headers.get('x-ratelimit-remaining'));
  rateState.resetAt = new Date(Number(headers.get('x-ratelimit-reset')) * 1000).toISOString();
}

// One client per fetch implementation (tests pass a fake fetch). The token stays server-side.
const clients = new Map();
function client(fetchImpl) {
  if (!clients.has(fetchImpl)) {
    clients.set(fetchImpl, new Octokit({ auth: config.GITHUB_TOKEN, userAgent: 'contribiq', request: { fetch: fetchImpl } }));
  }
  return clients.get(fetchImpl);
}

/**
 * GET an API path such as "/repos/a/b". Retries network errors and 5xx (not 4xx), stops on rate limit.
 * Returns { data, headers (a Headers object), notModified }. Other failures throw an Error with .status.
 */
export async function ghGet(path, params = {}, { etag, retries = 2, fetchImpl = fetch } = {}) {
  if (rateState.remaining === 0 && new Date(rateState.resetAt) > new Date()) throw new GitHubRateLimitError(rateState.resetAt);
  if (!path.startsWith('/') || /[\s{}]/.test(path)) throw new AppError(500, 'BAD_GITHUB_PATH', 'Invalid GitHub API path');
  const headers = { 'x-github-api-version': '2022-11-28' };
  if (etag) headers['if-none-match'] = etag;

  for (let attempt = 0; ; attempt++) {
    let status, resHeaders;
    try {
      const res = await client(fetchImpl).request(`GET ${path}`, { ...params, headers, request: { signal: AbortSignal.timeout(15000) } });
      resHeaders = new Headers(res.headers);
      trackRate(resHeaders);
      return { data: res.data, headers: resHeaders, notModified: false };
    } catch (err) {
      // Octokit reports network failures as status 500, and 304 Not Modified as an error.
      status = err.status ?? 500;
      resHeaders = new Headers(err.response?.headers ?? {});
      trackRate(resHeaders);
      if (status === 304) return { data: null, headers: resHeaders, notModified: true };
      const limited = status === 429 || (status === 403 && (resHeaders.get('x-ratelimit-remaining') === '0' || resHeaders.has('retry-after')));
      if (limited) throw new GitHubRateLimitError(rateState.resetAt);
      if (status < 500 || attempt >= retries) throw Object.assign(new Error(`GitHub returned ${status}`), { status });
    }
    await sleep(500 * 2 ** attempt);
  }
}

/** Read a list endpoint page by page, up to maxPages. truncated = there were more pages we did not read. */
export async function ghPaginate(path, params = {}, { maxPages = 3, perPage = 100, etag, fetchImpl } = {}) {
  const items = [];
  let firstHeaders;
  for (let page = 1; page <= maxPages; page++) {
    const res = await ghGet(path, { ...params, per_page: perPage, page }, { etag: page === 1 ? etag : undefined, fetchImpl });
    if (res.notModified) return { items: null, notModified: true, headers: res.headers, truncated: false };
    if (page === 1) firstHeaders = res.headers;
    if (!Array.isArray(res.data)) throw new AppError(502, 'GITHUB_BAD_RESPONSE', 'Unexpected GitHub list response');
    items.push(...res.data);
    const hasNext = /rel="next"/.test(res.headers.get('link') || '');
    if (!hasNext || res.data.length < perPage) return { items, notModified: false, headers: firstHeaders, truncated: false };
  }
  return { items, notModified: false, headers: firstHeaders, truncated: true };
}

// ---------- shapes of the GitHub data we use (anything else is kept as raw JSON) ----------

const login = z.object({ login: z.string() }).loose();

export const repoSchema = z.object({
  id: z.number().int(),
  full_name: z.string(),
  html_url: z.string().url(),
  description: z.string().nullable().optional(),
  private: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  default_branch: z.string().nullable().optional(),
  language: z.string().nullable().optional(),
  stargazers_count: z.number().int().nullable().optional(),
  pushed_at: z.string().nullable().optional(),
  license: z.object({ spdx_id: z.string().nullable().optional() }).loose().nullable().optional(),
}).loose();

export const issueSchema = z.object({
  id: z.number().int(),
  number: z.number().int(),
  title: z.string(),
  body: z.string().nullable().optional(),
  html_url: z.string().url(),
  state: z.enum(['open', 'closed']),
  labels: z.array(z.union([z.string(), z.object({ name: z.string().nullable().optional() }).loose()])).default([]),
  assignees: z.array(login).nullable().optional(),
  user: login.nullable().optional(),
  comments: z.number().int().default(0),
  created_at: z.string(),
  updated_at: z.string(),
  pull_request: z.unknown().optional(),
}).loose();

export const timelineEventSchema = z.object({
  event: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  actor: login.nullable().optional(),
  user: login.nullable().optional(),
  body: z.string().nullable().optional(),
  source: z.object({
    issue: z.object({
      number: z.number().int().optional(),
      title: z.string().optional(),
      html_url: z.string().optional(),
      state: z.string().optional(),
      pull_request: z.object({ merged_at: z.string().nullable().optional() }).loose().nullable().optional(),
      updated_at: z.string().optional(),
    }).loose().optional(),
  }).loose().nullable().optional(),
}).loose();

export const contentFileSchema = z.object({
  type: z.literal('file'),
  path: z.string(),
  size: z.number().int(),
  encoding: z.string().optional(),
  content: z.string().optional(),
  html_url: z.string().nullable().optional(),
  sha: z.string(),
}).loose();

/** Keep the items that match the schema and count the rest (never throws). */
export function parseEach(schema, list) {
  const valid = [];
  let rejected = 0;
  for (const item of list ?? []) {
    const r = schema.safeParse(item);
    if (r.success) valid.push(r.data); else rejected++;
  }
  return { valid, rejected };
}
