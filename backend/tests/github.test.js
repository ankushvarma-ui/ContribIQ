import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ghGet, ghPaginate, isValidRepoName, rateState, GitHubRateLimitError } from '../src/integrations/github/client.js';
import { issueSchema, parseEach } from '../src/integrations/github/schemas.js';
import { normalizeIssue, decodeManifest, hasRealTestScript, contributingPath } from '../src/modules/repositories/sync.service.js';

const httpError = (status, headers = {}) => Object.assign(new Error(`HTTP ${status}`), { status, response: { headers } });

beforeEach(() => { rateState.remaining = null; rateState.resetAt = null; });

describe('GitHub client', () => {
  it('validates repository identifiers', () => {
    expect(isValidRepoName('expressjs/express')).toBe(true);
    for (const bad of ['a/../b', 'a', 'a/b/c', '../x', 'a b/c', 'https://github.com/a/b']) expect(isValidRepoName(bad), bad).toBe(false);
  });

  it('retries transient 5xx errors a bounded number of times', async () => {
    const client = { request: vi.fn().mockRejectedValue(httpError(502)) };
    await expect(ghGet('/x', {}, { client, retries: 2 })).rejects.toThrow('HTTP 502');
    expect(client.request).toHaveBeenCalledTimes(3);
  });

  it('does not retry 4xx errors', async () => {
    const client = { request: vi.fn().mockRejectedValue(httpError(404)) };
    await expect(ghGet('/x', {}, { client })).rejects.toThrow('HTTP 404');
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('stops on rate limit without retrying and blocks later calls until reset', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const client = { request: vi.fn().mockRejectedValue(httpError(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset })) };
    await expect(ghGet('/x', {}, { client })).rejects.toBeInstanceOf(GitHubRateLimitError);
    await expect(ghGet('/y', {}, { client })).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(client.request).toHaveBeenCalledTimes(1);
  });

  it('treats 304 as not modified (conditional request)', async () => {
    const client = { request: vi.fn().mockRejectedValue(httpError(304)) };
    const r = await ghGet('/x', {}, { client, etag: '"abc"' });
    expect(r.notModified).toBe(true);
    expect(client.request.mock.calls[0][1].headers['if-none-match']).toBe('"abc"');
  });

  it('paginates until there is no next link and flags truncation at maxPages', async () => {
    const page = (n, next) => ({ data: Array.from({ length: n }, (_, i) => ({ i })), headers: next ? { link: '<x>; rel="next"' } : {} });
    const client = { request: vi.fn().mockResolvedValueOnce(page(2, true)).mockResolvedValueOnce(page(1, false)) };
    const r = await ghPaginate('/x', {}, { client, perPage: 2, maxPages: 5 });
    expect(r.items).toHaveLength(3);
    expect(r.truncated).toBe(false);

    const always = { request: vi.fn().mockResolvedValue(page(2, true)) };
    const t = await ghPaginate('/x', {}, { client: always, perPage: 2, maxPages: 2 });
    expect(t.truncated).toBe(true);
    expect(always.request).toHaveBeenCalledTimes(2);
  });

  it('surfaces a failure in the middle of pagination instead of returning partial data as complete', async () => {
    const client = { request: vi.fn().mockResolvedValueOnce({ data: [{}, {}], headers: { link: 'rel="next"' } }).mockRejectedValue(httpError(404)) };
    await expect(ghPaginate('/x', {}, { client, perPage: 2 })).rejects.toThrow();
  });
});

describe('GitHub data validation', () => {
  const good = { id: 1, number: 2, title: 't', html_url: 'https://github.com/a/b/issues/2', state: 'open', labels: [{ name: 'bug' }, 'docs'], comments: 0, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' };

  it('accepts issues with missing optional fields and rejects ones missing required fields', () => {
    const { valid, rejected } = parseEach(issueSchema, [good, { ...good, title: undefined }, { ...good, state: 'weird' }, null]);
    expect(valid).toHaveLength(1);
    expect(rejected).toBe(3);
  });

  it('normalizes labels/assignees and keeps null body as null', () => {
    const n = normalizeIssue(issueSchema.parse({ ...good, body: null, assignees: [{ login: 'amy' }] }));
    expect(n.labels).toEqual(['bug', 'docs']);
    expect(n.assignees).toEqual(['amy']);
    expect(n.body).toBeNull();
  });

  it('derives the contributing path and treats malformed URLs as unknown', () => {
    expect(contributingPath('https://api.github.com/repos/a/b/contents/docs/CONTRIBUTING.md?ref=main')).toBe('docs/CONTRIBUTING.md');
    expect(contributingPath('https://api.github.com/repos/a/b/contents/%E0%A4%A')).toBeNull();
    expect(contributingPath(undefined)).toBeNull();
  });

  it('decodes package.json safely and treats default npm test script as no tests', () => {
    const enc = (o) => ({ type: 'file', path: 'package.json', size: 100, encoding: 'base64', sha: 'x', content: Buffer.from(JSON.stringify(o)).toString('base64') });
    expect(decodeManifest(enc({ name: 'x' }))).toEqual({ name: 'x' });
    expect(decodeManifest({ ...enc({}), content: Buffer.from('{oops').toString('base64') })).toBeNull();
    expect(decodeManifest({ ...enc({}), size: 10_000_000 })).toBeNull();
    expect(hasRealTestScript({ scripts: { test: 'echo "Error: no test specified" && exit 1' } })).toBe(false);
    expect(hasRealTestScript({ scripts: { test: 'vitest' } })).toBe(true);
    expect(hasRealTestScript(null)).toBeNull();
  });
});
