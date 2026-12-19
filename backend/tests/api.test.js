import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';

// In-memory stand-in for PostgreSQL: each test installs a handler(sql, params) => rows.
const dbState = { handler: () => [], calls: [] };
vi.mock('../src/config/database.js', async (importOriginal) => {
  const { markUnavailable } = await importOriginal(); // same error classification as the real module
  const query = vi.fn(async (sql, params) => {
    dbState.calls.push({ sql, params });
    try {
      const out = await dbState.handler(sql, params ?? []);
      return Array.isArray(out) ? { rows: out, rowCount: out.length } : out;
    } catch (err) {
      throw markUnavailable(err);
    }
  });
  return { query, withTransaction: async (fn) => fn({ query }), pool: { end: async () => {} }, markUnavailable };
});

const { default: app } = await import('../src/app.js');
const { default: config } = await import('../src/config/env.js');
const { hashSessionId } = await import('../src/middlewares/auth.middleware.js');

const ORIGIN = 'http://localhost:5173';
const SID_A = 'a'.repeat(43);
const SID_B = 'b'.repeat(43);
const SID_C = 'c'.repeat(43);
const users = { [hashSessionId(SID_A)]: { id: 1, login: 'alice' }, [hashSessionId(SID_B)]: { id: 2, login: 'bob' }, [hashSessionId(SID_C)]: { id: 3, login: 'carol' } };
const cookie = (sid) => `ciq_session=${sid}`;

const ISSUE = {
  id: 10, repository_id: 3, number: 5, title: 'Crash in lib/router/index.js', body: 'TypeError: boom\nSee lib/router/index.js:12', html_url: 'https://github.com/a/b/issues/5',
  state: 'open', labels: [], assignees: [], comments_count: 0, gh_created_at: '2026-11-01', gh_updated_at: '2026-11-20', mentioned_skills: ['express'],
  availability: 'potentially_available', availability_reasons: [], availability_checked_at: new Date().toISOString(),
  repo_full_name: 'a/b', repo_html_url: 'https://github.com/a/b', repo_skills: ['javascript'], repo_is_archived: false, repo_is_private: false,
  repo_default_branch: 'main', repo_contributing_path: null,
};
const EVIDENCE = [
  { evidence_key: 'E1', kind: 'issue_description', title: 'Issue', source_url: ISSUE.html_url, excerpt: ISSUE.body, path: null, line_start: null, line_end: null, collected_at: new Date().toISOString() },
  { evidence_key: 'E2', kind: 'source_snippet', title: 'lib/router/index.js', source_url: 'https://github.com/a/b/blob/sha/lib/router/index.js#L5-L20', excerpt: 'code', path: 'lib/router/index.js', line_start: 5, line_end: 20, collected_at: new Date().toISOString() },
];

/** Default handler: sessions by hash, issue 10 exists, evidence cached. */
function baseHandler(sql, params) {
  if (sql.includes('FROM sessions s JOIN users')) return users[params[0]] ? [users[params[0]]] : [];
  if (sql.includes('FROM issues i JOIN repositories r ON r.id = i.repository_id WHERE i.id = $1')) return params[0] === 10 ? [ISSUE] : [];
  if (sql.includes('FROM issue_evidence')) return EVIDENCE;
  if (sql.includes('INSERT INTO analysis_reports')) return [{ id: 99, status: params[2], report: params[3] && JSON.parse(params[3]), rejection_reason: params[4], provider: params[5] }];
  return [];
}

beforeEach(() => {
  dbState.handler = baseHandler;
  dbState.calls = [];
  config.aiEnabled = true;
  vi.unstubAllGlobals();
});

describe('platform', () => {
  it('health is up without database', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
  });

  it('readiness reports 503 when the database is down', async () => {
    dbState.handler = () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); };
    const r = await request(app).get('/api/health/ready');
    expect(r.status).toBe(503);
  });

  it('database outage returns a controlled 503 without internals', async () => {
    dbState.handler = () => { throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }); };
    const r = await request(app).get('/api/issues/search?q=router');
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(r.body)).not.toMatch(/5432|ECONNREFUSED|stack/);
  });

  it('unexpected errors do not leak SQL or stack traces', async () => {
    dbState.handler = () => { throw Object.assign(new Error('syntax error at or near "SELECT secret FROM x"'), { code: '42601' }); };
    const r = await request(app).get('/api/issues/search');
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toMatch(/SELECT|secret/);
  });

  it('sets security headers and no x-powered-by', async () => {
    const r = await request(app).get('/api/health');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toBeDefined();
  });

  it('CORS is only granted to the configured origin', async () => {
    const ok = await request(app).get('/api/health').set('Origin', ORIGIN);
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    const evil = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('input validation and injection', () => {
  it('rejects unknown skills and invalid filters', async () => {
    expect((await request(app).get('/api/issues/search?skills=react,not-a-skill')).status).toBe(400);
    expect((await request(app).get('/api/issues/search?availability=free')).status).toBe(400);
    expect((await request(app).get('/api/issues/search?repository=../../etc')).status).toBe(400);
    expect((await request(app).get('/api/issues/abc')).status).toBe(400);
  });

  it('passes search text only as a bound parameter (SQL injection resistance)', async () => {
    const evil = "x'; DROP TABLE users; --";
    const r = await request(app).get('/api/issues/search').query({ q: evil });
    expect(r.status).toBe(200);
    const call = dbState.calls.find((c) => c.sql.includes('websearch_to_tsquery'));
    expect(call.sql).not.toContain('DROP TABLE');
    expect(call.params).toContain(evil);
  });

  it('rejects oversized and malformed JSON bodies', async () => {
    const big = await request(app).post('/api/feedback').set('Origin', ORIGIN).set('Cookie', cookie(SID_A)).send({ comment: 'x'.repeat(30000) });
    expect(big.status).toBe(413);
    const bad = await request(app).post('/api/feedback').set('Origin', ORIGIN).set('Cookie', cookie(SID_A)).set('Content-Type', 'application/json').send('{oops');
    expect(bad.status).toBe(400);
  });

  it('search results leave out issue bodies; the detail page includes them', async () => {
    dbState.handler = (sql, p) => (sql.includes('count(*) OVER()') ? [{ ...ISSUE, total: 1 }] : baseHandler(sql, p));
    const list = await request(app).get('/api/issues/search');
    expect(list.body.items[0].title).toBe(ISSUE.title);
    expect(list.body.items[0]).not.toHaveProperty('body');
    const detail = await request(app).get('/api/issues/10');
    expect(detail.body.issue.body).toBe(ISSUE.body);
  });

  it('recommendations need skills', async () => {
    const r = await request(app).get('/api/recommendations');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('NO_SKILLS');
  });
});

describe('authentication, sessions and CSRF', () => {
  it('protected endpoints reject anonymous users', async () => {
    expect((await request(app).get('/api/bookmarks')).status).toBe(401);
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    expect((await request(app).post('/api/analysis').set('Origin', ORIGIN).send({ issueId: 10 })).status).toBe(401);
  });

  it('expired or unknown session is treated as signed out', async () => {
    const r = await request(app).get('/api/bookmarks').set('Cookie', cookie('z'.repeat(43)));
    expect(r.status).toBe(401);
    const q = dbState.calls.find((c) => c.sql.includes('FROM sessions'));
    expect(q.sql).toContain('expires_at > now()');
  });

  it('malformed session cookies never reach the database', async () => {
    await request(app).get('/api/bookmarks').set('Cookie', "ciq_session=' OR 1=1 --");
    expect(dbState.calls.some((c) => c.sql.includes('FROM sessions'))).toBe(false);
  });

  it('rejects cross-site state-changing requests', async () => {
    const r = await request(app).put('/api/bookmarks/10').set('Cookie', cookie(SID_A)).set('Origin', 'https://evil.example').send({});
    expect(r.status).toBe(403);
    const none = await request(app).post('/api/auth/logout').set('Cookie', cookie(SID_A));
    expect(none.status).toBe(403);
  });

  it('OAuth login sets state cookie and uses PKCE with no scopes', async () => {
    const r = await request(app).get('/api/auth/github/login');
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.location);
    expect(loc.host).toBe('github.com');
    expect(loc.searchParams.get('code_challenge_method')).toBe('S256');
    expect(loc.searchParams.get('scope')).toBe('');
    expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly/);
  });

  it('OAuth callback with invalid or missing state is rejected without a token exchange', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const r = await request(app).get('/api/auth/github/callback?code=abc&state=forged')
      .set('Cookie', `ciq_oauth=${encodeURIComponent(JSON.stringify({ state: 'S'.repeat(43), verifier: 'v' }))}`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain('error=invalid_state');
    expect(fetchSpy).not.toHaveBeenCalled();
    const noCookie = await request(app).get('/api/auth/github/callback?code=abc&state=' + 'S'.repeat(43));
    expect(noCookie.headers.location).toContain('error=invalid_state');
  });

  it('logout deletes the server-side session', async () => {
    const r = await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie(SID_A));
    expect(r.status).toBe(204);
    expect(dbState.calls.some((c) => c.sql.startsWith('DELETE FROM sessions') && c.params[0] === hashSessionId(SID_A))).toBe(true);
  });
});

describe('GitHub quota protection', () => {
  it('anonymous users cannot force GitHub refreshes', async () => {
    expect((await request(app).post('/api/issues/10/availability/refresh').set('Origin', ORIGIN)).status).toBe(401);
  });

  it('anonymous issue views use cached availability and never call GitHub', async () => {
    const stale = { ...ISSUE, availability_checked_at: '2020-01-01T00:00:00Z' };
    dbState.handler = (sql, p) => (sql.includes('WHERE i.id = $1') ? [stale] : baseHandler(sql, p));
    const r = await request(app).get('/api/issues/10');
    expect(r.status).toBe(200);
    expect(r.body.availabilityRefresh.cachedOnly).toBe(true);
    expect(dbState.calls.some((c) => c.sql.includes('issue_activity'))).toBe(false);
  });

  it('anonymous evidence on a cache miss is computed locally and not stored', async () => {
    dbState.handler = (sql, p) => (sql.includes('FROM issue_evidence') ? [] : baseHandler(sql, p));
    const r = await request(app).get('/api/issues/10/evidence');
    expect(r.status).toBe(200);
    expect(r.body.evidence[0].kind).toBe('issue_description');
    expect(r.body.warnings.join(' ')).toMatch(/Sign in/);
    expect(dbState.calls.some((c) => c.sql.includes('INSERT INTO issue_evidence'))).toBe(false);
  });
});

describe('evidence storage', () => {
  it('locks the issue before replacing its evidence, so two refreshes cannot interleave', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    dbState.handler = (sql, p) => (sql.includes('FROM issue_evidence') && !dbState.calls.some((c) => c.sql.includes('INSERT INTO issue_evidence')) ? [] : baseHandler(sql, p));
    const r = await request(app).get('/api/issues/10/evidence').set('Cookie', cookie(SID_A));
    expect(r.status).toBe(200);
    const sqls = dbState.calls.map((c) => c.sql);
    const lock = sqls.findIndex((q) => q.includes('pg_advisory_xact_lock'));
    expect(lock).toBeGreaterThan(-1);
    expect(lock).toBeLessThan(sqls.findIndex((q) => q.startsWith('DELETE FROM issue_evidence')));
  });
});

describe('authorization (IDOR)', () => {
  it('bookmark queries are always scoped to the signed-in user', async () => {
    await request(app).get('/api/bookmarks').set('Cookie', cookie(SID_B));
    const q = dbState.calls.find((c) => c.sql.includes('FROM bookmarks b'));
    expect(q.params).toEqual([2]);
    await request(app).delete('/api/bookmarks/10').set('Origin', ORIGIN).set('Cookie', cookie(SID_B));
    const d = dbState.calls.find((c) => c.sql.startsWith('DELETE FROM bookmarks'));
    expect(d.sql).toContain('user_id=$1');
    expect(d.params).toEqual([2, 10]);
  });

  it("one user cannot read another user's analysis report", async () => {
    const reports = { 7: { id: 7, user_id: 1 } };
    dbState.handler = (sql, p) => (sql.includes('FROM analysis_reports WHERE id=$1 AND user_id=$2')
      ? (reports[p[0]]?.user_id === p[1] ? [reports[p[0]]] : []) : baseHandler(sql, p));
    expect((await request(app).get('/api/analysis/7').set('Cookie', cookie(SID_A))).status).toBe(200);
    expect((await request(app).get('/api/analysis/7').set('Cookie', cookie(SID_B))).status).toBe(404);
  });

  it('profile updates only accept known skills and touch only the caller', async () => {
    const bad = await request(app).put('/api/users/me').set('Origin', ORIGIN).set('Cookie', cookie(SID_A))
      .send({ skills: ['react', "'; drop"], experience: 'beginner', contribution_types: [] });
    expect(bad.status).toBe(400);
    const extra = await request(app).put('/api/users/me').set('Origin', ORIGIN).set('Cookie', cookie(SID_A))
      .send({ skills: ['react'], experience: 'beginner', contribution_types: [], user_id: 2 });
    expect(extra.status).toBe(400);
  });
});

describe('AI analysis is optional and untrusted', () => {
  // alice is used until her 10/hour AI limit; later tests run as bob.
  let sid = SID_A;
  const post = () => request(app).post('/api/analysis').set('Origin', ORIGIN).set('Cookie', cookie(sid)).send({ issueId: 10 });
  const goodReport = {
    provider: 'test',
    report: {
      summary: 'Router crashes on empty segment.', reported_behaviour: 'crash', expected_behaviour: '404',
      claims: [{ text: 'The crash is raised in lib/router/index.js', state: 'unverified_hypothesis', evidence_ids: ['E2'], location: { evidence_id: 'E2', line: 12 } }],
      investigation_steps: [{ text: 'Read E2', evidence_ids: ['E2'] }], learning_requirements: [], clarification_questions: [],
    },
  };
  const aiReturns = (body, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it('core evidence and guidance still work when AI is disabled', async () => {
    config.aiEnabled = false;
    const r = await post();
    expect(r.status).toBe(201);
    expect(r.body.analysis.status).toBe('unavailable');
    expect(r.body.evidence.length).toBeGreaterThan(0);
    expect(r.body.guidance.steps.length).toBeGreaterThan(0);
  });

  it('accepts a well-formed report with valid evidence references', async () => {
    aiReturns(goodReport);
    const r = await post();
    expect(r.body.analysis.status).toBe('completed');
  });

  it('sends a bearer token and no user identity or GitHub credentials to the AI service', async () => {
    aiReturns(goodReport);
    await post();
    const [url, init] = fetch.mock.calls.find(([u]) => String(u).includes('/internal/v1/analyze'));
    expect(String(url)).toContain('/internal/v1/analyze');
    // The only other call is the readiness check, which sends nothing.
    for (const [u, i] of fetch.mock.calls.filter(([u]) => !String(u).includes('/internal/v1/analyze'))) {
      expect(String(u)).toMatch(/\/ready$/);
      expect(i?.body).toBeUndefined();
      expect(i?.headers).toBeUndefined();
    }
    expect(init.headers.Authorization).toMatch(/^Bearer x{40}$/);
    expect(init.body).not.toMatch(/alice|ciq_session|github_pat|ghp_/);
  });

  it('rejects malformed AI output', async () => {
    aiReturns({ provider: 'x', report: { summary: 'only summary' } });
    const r = await post();
    expect(r.body.analysis.status).toBe('rejected');
    expect(r.body.analysis.rejection_reason).toMatch(/Malformed/);
  });

  it('rejects fabricated evidence ids, out-of-range lines and invented files', async () => {
    const fake = structuredClone(goodReport); fake.report.claims[0].evidence_ids = ['E9']; fake.report.claims[0].location = null;
    aiReturns(fake);
    expect((await post()).body.analysis.status).toBe('rejected');

    const line = structuredClone(goodReport); line.report.claims[0].location.line = 400;
    aiReturns(line);
    expect((await post()).body.analysis.rejection_reason).toMatch(/Line reference/);

    const file = structuredClone(goodReport); file.report.claims[0].text = 'Bug is in lib/secret/hidden.js';
    aiReturns(file);
    expect((await post()).body.analysis.rejection_reason).toMatch(/file that is not in the evidence/);
  });

  it('shows an AI-service refusal (422) as rejected, not unavailable', async () => {
    aiReturns({ detail: 'rejected' }, 422);
    const r = await request(app).post('/api/analysis').set('Origin', ORIGIN).set('Cookie', cookie(SID_C)).send({ issueId: 10 });
    expect(r.body.analysis.status).toBe('rejected');
  });

  it('rejects source-confirmed claims with no evidence', async () => {
    const r0 = structuredClone(goodReport); r0.report.claims[0] = { text: 'It is definitely X', state: 'source_confirmed', evidence_ids: [] };
    aiReturns(r0);
    expect((await post()).body.analysis.status).toBe('rejected');
  });

  it('rejects source-confirmed claims backed only by issue text', async () => {
    const r0 = structuredClone(goodReport); r0.report.claims[0] = { text: 'The router is broken', state: 'source_confirmed', evidence_ids: ['E1'] };
    aiReturns(r0);
    expect((await post()).body.analysis.rejection_reason).toMatch(/no repository source evidence/);
    const ok = structuredClone(goodReport); ok.report.claims[0] = { text: 'handle() exists', state: 'source_confirmed', evidence_ids: ['E2'] };
    aiReturns(ok);
    expect((await post()).body.analysis.status).toBe('completed');
  });

  it('enforces the per-user AI request limit', async () => {
    config.aiEnabled = false;
    let last;
    for (let i = 0; i < 11; i++) last = await post();
    expect(last.status).toBe(429);
    sid = SID_B;
    expect((await post()).status).toBe(201);
  });

  it('AI timeout or auth failure degrades to unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }));
    const t = await post();
    expect(t.body.analysis.status).toBe('unavailable');
    expect(t.body.analysis.rejection_reason).toMatch(/timed out/);
    aiReturns({ detail: 'nope' }, 401);
    expect((await post()).body.analysis.rejection_reason).toMatch(/authentication/);
  });
});
