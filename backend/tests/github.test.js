import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ghGet, ghPaginate, isValidRepoName, rateState, GitHubRateLimitError, issueSchema, parseEach } from '../src/integrations/github/client.js';
import { normalizeIssue, decodeManifest, hasRealTestScript, contributingPath } from '../src/modules/repositories/sync.service.js';

// A fake fetch that returns these responses in order (the last one repeats).
function fakeFetch(...responses) {
  let i = 0;
  return vi.fn(async () => {
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r instanceof Error) throw r;
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } });
  });
}

beforeEach(() => { rateState.remaining = null; rateState.resetAt = null; });

describe('GitHub client', () => {
  it('validates repository identifiers', () => {
    expect(isValidRepoName('expressjs/express')).toBe(true);
    for (const bad of ['a/../b', 'a', 'a/b/c', '../x', 'a b/c', 'https://github.com/a/b']) expect(isValidRepoName(bad), bad).toBe(false);
  });

  it('only calls api.github.com and sends params as a query string', async () => {
    const fetchImpl = fakeFetch({ body: { ok: true } });
    await ghGet('/repos/a/b', { state: 'open' }, { fetchImpl });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.github.com/repos/a/b?state=open');
  });

  it('retries 5xx errors a bounded number of times', async () => {
    const fetchImpl = fakeFetch({ status: 502 });
    await expect(ghGet('/x', {}, { fetchImpl, retries: 2 })).rejects.toThrow('GitHub returned 502');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('does not retry 4xx errors', async () => {
    const fetchImpl = fakeFetch({ status: 404 });
    await expect(ghGet('/x', {}, { fetchImpl })).rejects.toMatchObject({ status: 404 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('stops on rate limit without retrying and blocks later calls until reset', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const fetchImpl = fakeFetch({ status: 403, headers: { 'x-ratelimit-resource': 'core', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset } });
    await expect(ghGet('/x', {}, { fetchImpl })).rejects.toBeInstanceOf(GitHubRateLimitError);
    await expect(ghGet('/y', {}, { fetchImpl })).rejects.toBeInstanceOf(GitHubRateLimitError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not let the small search quota block normal calls', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const searchEmpty = fakeFetch({ body: { items: [] }, headers: { 'x-ratelimit-resource': 'search', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset } });
    await ghGet('/search/issues', { q: 'x' }, { fetchImpl: searchEmpty });
    expect(rateState.remaining).toBeNull();
    await expect(ghGet('/repos/a/b', {}, { fetchImpl: fakeFetch({ body: {} }) })).resolves.toMatchObject({ notModified: false });
  });

  it('treats 304 as not modified (conditional request)', async () => {
    const fetchImpl = fakeFetch({ status: 304 });
    const r = await ghGet('/x', {}, { fetchImpl, etag: '"abc"' });
    expect(r.notModified).toBe(true);
    expect(fetchImpl.mock.calls[0][1].headers['if-none-match']).toBe('"abc"');
  });

  it('paginates until there is no next link and flags truncation at maxPages', async () => {
    const page = (n, next) => ({ body: Array.from({ length: n }, (_, i) => ({ i })), headers: next ? { link: '<x>; rel="next"' } : {} });
    const r = await ghPaginate('/x', {}, { fetchImpl: fakeFetch(page(2, true), page(1, false)), perPage: 2, maxPages: 5 });
    expect(r.items).toHaveLength(3);
    expect(r.truncated).toBe(false);

    const always = fakeFetch(page(2, true));
    const t = await ghPaginate('/x', {}, { fetchImpl: always, perPage: 2, maxPages: 2 });
    expect(t.truncated).toBe(true);
    expect(always).toHaveBeenCalledTimes(2);
  });

  it('surfaces a failure in the middle of pagination instead of returning partial data as complete', async () => {
    const fetchImpl = fakeFetch({ body: [{}, {}], headers: { link: 'rel="next"' } }, { status: 404 });
    await expect(ghPaginate('/x', {}, { fetchImpl, perPage: 2 })).rejects.toThrow();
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
