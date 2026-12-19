import { describe, it, expect, vi, afterEach } from 'vitest';

// Fake database: records every query and answers the few that need rows back.
const calls = [];
vi.mock('../src/config/database.js', () => {
  const query = vi.fn(async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('INSERT INTO synchronization_jobs')) return { rows: [{ id: 1 }], rowCount: 1 };
    if (sql.includes('INSERT INTO repositories')) return { rows: [{ id: 5, issues_etag: null }], rowCount: 1 };
    if (sql.includes('INSERT INTO issues')) return { rows: [{ id: 50, inserted: true }], rowCount: 1 };
    if (sql.includes('min(synced_at)')) return { rows: [{ at: '2026-12-01T00:00:00Z' }], rowCount: 1 };
    if (sql.includes('github_id = ANY($2::bigint[])') && !sql.includes('NOT')) return { rows: [], rowCount: params[1].length };
    return { rows: [], rowCount: 0 };
  });
  return { query, withTransaction: async (fn) => fn({ query }), pool: { end: async () => {} } };
});

const { syncRepository } = await import('../src/modules/repositories/sync.service.js');

const issue = (id, state) => ({ id, number: id, title: `Issue ${id}`, html_url: `https://github.com/a/b/issues/${id}`, state, labels: [], comments: 0, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' });
const repo = { id: 9, full_name: 'a/b', html_url: 'https://github.com/a/b', private: false, archived: false, default_branch: 'main' };

afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; });

describe('repository sync', () => {
  it('closes issues that GitHub reports closed, even when the open listing is incomplete', async () => {
    const urls = [];
    const fullPage = Array.from({ length: 100 }, (_, i) => issue(1000 + i, 'open'));
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(url);
      const json = (body, headers = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
      if (url.endsWith('/repos/a/b')) return json(repo);
      if (url.includes('/issues?state=open')) return json(fullPage, { link: '<x>; rel="next"' }); // full pages and more exist
      if (url.includes('/issues?state=closed')) return json([issue(200, 'closed')]);
      if (url.includes('/timeline')) return json([]);
      return new Response('{}', { status: 404 }); // languages, manifest, community, search: unknown
    }));

    const result = await syncRepository('a/b');

    expect(urls.some((u) => u.includes('state=closed') && u.includes('since=2026-12-01'))).toBe(true);
    const markClosed = calls.find((c) => c.sql.includes("SET state='closed'") && !c.sql.includes('NOT'));
    expect(markClosed.params).toEqual([5, [200]]);
    expect(calls.some((c) => c.sql.includes('NOT (github_id'))).toBe(false); // truncated listing proves nothing
    expect(result.stats.closed).toBe(1);
  });
});
