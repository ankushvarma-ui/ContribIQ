// Real-database tests. They run only when TEST_DATABASE_URL is set (in backend/.env or the shell) and the
// database name ends in "_test", because every run deletes and recreates all ContribIQ tables in it.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import request from 'supertest';

const url = process.env.TEST_DATABASE_URL;
const dbName = url ? new URL(url).pathname.slice(1) : '';
const enabled = Boolean(url) && dbName.endsWith('_test');

const ORIGIN = 'http://localhost:5173';
const TABLES = ['skill_relationships', 'skills', 'feedback', 'analysis_reports', 'bookmarks', 'recommendation_exposures', 'synchronization_jobs', 'issue_evidence',
  'issue_activity', 'issues', 'repository_technologies', 'repositories', 'user_skills', 'sessions', 'users', 'schema_migrations'];

describe.skipIf(!enabled)('PostgreSQL integration', () => {
  let db, app, issues, hashSessionId, syncRepository, pruneExposures, skillsSvc;
  const sid = 'i'.repeat(43);
  const cookie = `ciq_session=${sid}`;
  let repoId, issueId;

  beforeAll(async () => {
    db = await import('../src/config/database.js');
    ({ default: app } = await import('../src/app.js'));
    issues = await import('../src/modules/issues/issues.repository.js');
    ({ hashSessionId } = await import('../src/middlewares/auth.middleware.js'));
    ({ syncRepository, pruneExposures } = await import('../src/modules/repositories/sync.service.js'));

    // Fresh schema from the real migration file.
    await db.query(`DROP TABLE IF EXISTS ${TABLES.join(', ')} CASCADE`);
    for (const f of (await readdir(new URL('../migrations/', import.meta.url))).sort()) await db.query(await readFile(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
    skillsSvc = await import('../src/modules/skills/skillGraph.repository.js');
    await skillsSvc.syncTaxonomy();

    const { rows: [user] } = await db.query("INSERT INTO users (github_id, login) VALUES (1, 'alice') RETURNING id");
    await db.query("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [hashSessionId(sid), user.id]);
    const { rows: [repo] } = await db.query(
      `INSERT INTO repositories (github_id, full_name, html_url, is_private, is_archived, raw, pushed_at, has_contributing)
       VALUES (10, 'acme/web', 'https://github.com/acme/web', false, false, '{}', now(), true) RETURNING id`);
    repoId = repo.id;
    await db.query("INSERT INTO repository_technologies (repository_id, skill_key, source) VALUES ($1, 'express', 'manifest')", [repoId]);
  }, 30000);

  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => { await db?.pool.end(); });

  const issue = (over = {}) => ({
    github_id: 100, number: 1, title: 'Router crashes on empty path segment', body: 'TypeError: boom when calling `app.route`',
    html_url: 'https://github.com/acme/web/issues/1', state: 'open', labels: ['bug'], assignees: [], author_login: 'bob',
    comments_count: 0, gh_created_at: '2026-11-01T00:00:00Z', gh_updated_at: new Date().toISOString(),
    mentioned_skills: ['express'], raw: { id: 100 }, ...over,
  });

  it('upserts an issue without creating duplicates', async () => {
    const first = await db.withTransaction((c) => issues.upsertIssue(c, repoId, issue()));
    const second = await db.withTransaction((c) => issues.upsertIssue(c, repoId, issue({ title: 'Router crashes (updated)' })));
    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);
    expect(second.id).toBe(first.id);
    const { rows } = await db.query('SELECT count(*)::int AS n, max(title) AS title FROM issues');
    expect(rows[0]).toEqual({ n: 1, title: 'Router crashes (updated)' });
    issueId = Number(first.id);
  });

  it('keeps an observed availability when a later sync has no timeline', async () => {
    await issues.saveAvailability(issueId, { status: 'possible_competition', reasons: [{ code: 'claim_comment', text: 'x' }] }, []);
    await issues.saveAvailability(issueId, { status: 'unknown', reasons: [] }, null);
    expect((await issues.getIssue(issueId)).availability).toBe('possible_competition');
    // A new assignee is positive evidence and may override it.
    await issues.saveAvailability(issueId, { status: 'likely_occupied', reasons: [] }, null);
    expect((await issues.getIssue(issueId)).availability).toBe('likely_occupied');
    await issues.saveAvailability(issueId, { status: 'potentially_available', reasons: [] }, []);
  });

  it('searches with full-text search and treats hostile text as plain data', async () => {
    const hit = await request(app).get('/api/issues/search').query({ q: 'router crashes', skills: 'express' });
    expect(hit.status).toBe(200);
    expect(hit.body.total).toBe(1);
    expect(hit.body.items[0].repository.fullName).toBe('acme/web');
    expect(hit.body.items[0]).not.toHaveProperty('body');
    const evil = await request(app).get('/api/issues/search').query({ q: "x'; DROP TABLE issues; --" });
    expect(evil.status).toBe(200);
    expect((await db.query('SELECT count(*)::int AS n FROM issues')).rows[0].n).toBe(1);
  });

  it('serves the issue detail with its body', async () => {
    const r = await request(app).get(`/api/issues/${issueId}`);
    expect(r.status).toBe(200);
    expect(r.body.issue.body).toContain('TypeError');
  });

  it('finds related issues with the OR text query', async () => {
    await db.withTransaction((c) => issues.upsertIssue(c, repoId, issue({ github_id: 101, number: 2, title: 'Router path matching is slow', state: 'closed' })));
    const related = await issues.relatedIssues(repoId, issueId, 'Router crashes on empty path segment');
    expect(related.map((r) => r.number)).toEqual([2]);
  });

  it('closes issues: by complete listing and by GitHub closed list', async () => {
    const { id } = await db.withTransaction((c) => issues.upsertIssue(c, repoId, issue({ github_id: 102, number: 3, title: 'Gone' })));
    expect(await db.withTransaction((c) => issues.closeMissing(c, repoId, [100]))).toBe(1); // 102 not in listing
    expect((await issues.getIssue(id)).state).toBe('closed');
    await db.query("UPDATE issues SET state='open' WHERE id=$1", [id]);
    expect(await issues.oldestOpenSync(repoId)).toBeInstanceOf(Date);
    expect(await db.withTransaction((c) => issues.markClosed(c, repoId, [102]))).toBe(1);
    expect((await issues.getIssue(id)).state).toBe('closed');
  });

  it('recommends, records views once per day, and prunes old views', async () => {
    await request(app).put('/api/users/me').set('Origin', ORIGIN).set('Cookie', cookie)
      .send({ skills: ['express'], experience: 'beginner', contribution_types: ['bug_fix'] }).expect(200);
    const first = await request(app).get('/api/recommendations').set('Cookie', cookie);
    expect(first.status).toBe(200);
    expect(first.body.items.map((i) => i.issue.id)).toContain(issueId);
    await request(app).get('/api/recommendations').set('Cookie', cookie).expect(200);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM recommendation_exposures WHERE issue_id=$1', [issueId]);
    expect(rows[0].n).toBe(1);
    await db.query("UPDATE recommendation_exposures SET shown_at = now() - interval '8 days'");
    expect(await pruneExposures(7)).toBe(1);
  });

  it('bookmarks and feedback are stored per user', async () => {
    await request(app).put(`/api/bookmarks/${issueId}`).set('Origin', ORIGIN).set('Cookie', cookie).send({ note: 'try this' }).expect(204);
    await request(app).put(`/api/bookmarks/${issueId}`).set('Origin', ORIGIN).set('Cookie', cookie).send({}).expect(204); // no duplicate
    const list = await request(app).get('/api/bookmarks').set('Cookie', cookie);
    expect(list.body.items).toHaveLength(1);
    await request(app).put('/api/bookmarks/999999').set('Origin', ORIGIN).set('Cookie', cookie).send({}).expect(404);
    await request(app).post('/api/feedback').set('Origin', ORIGIN).set('Cookie', cookie).send({ issueId, kind: 'other', comment: 'ok' }).expect(201);
  });

  it('stores evidence and replaces it on refresh', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); // GitHub: nothing found
    const first = await request(app).get(`/api/issues/${issueId}/evidence`).set('Cookie', cookie);
    expect(first.status).toBe(200);
    expect(first.body.evidence[0].kind).toBe('issue_description');
    const again = await request(app).get(`/api/issues/${issueId}/evidence?refresh=1`).set('Cookie', cookie);
    expect(again.body.evidence.length).toBe(first.body.evidence.length);
    const { rows } = await db.query('SELECT count(*)::int AS n FROM issue_evidence WHERE issue_id=$1', [issueId]);
    expect(rows[0].n).toBe(first.body.evidence.length);
  });

  it('reuses a completed AI report only for the same evidence package and AI identity', async () => {
    let identity = { status: 'ready', provider: 'ollama', model: 'qwen2.5-coder:7b', prompt_version: 'p1' };
    const report = {
      provider: 'ollama',
      report: {
        summary: 'Router crashes.', reported_behaviour: 'TypeError', expected_behaviour: 'no crash',
        claims: [{ text: 'The reporter sees a TypeError', state: 'unverified_hypothesis', evidence_ids: ['E1'] }],
        investigation_steps: [{ text: 'Reproduce E1', evidence_ids: ['E1'] }], learning_requirements: [], clarification_questions: [],
      },
    };
    const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const fetchStub = vi.fn(async (u) => {
      if (String(u).endsWith('/ready')) return json(identity);
      if (String(u).includes('/internal/v1/analyze')) return json(report);
      return new Response('{}', { status: 404 }); // GitHub lookups for evidence: unknown
    });
    vi.stubGlobal('fetch', fetchStub);
    const analyze = () => request(app).post('/api/analysis').set('Origin', ORIGIN).set('Cookie', cookie).send({ issueId });
    const analyzeCalls = () => fetchStub.mock.calls.filter(([u]) => String(u).includes('/internal/v1/analyze')).length;

    const first = await analyze();
    expect(first.body.analysis.status).toBe('completed');
    expect(first.body.analysis.cached).toBeUndefined();
    const second = await analyze();
    expect(second.body.analysis).toMatchObject({ status: 'completed', cached: true });
    expect(analyzeCalls()).toBe(1);

    identity = { ...identity, model: 'qwen3:4b' }; // a different model must not reuse the old answer
    const third = await analyze();
    expect(third.body.analysis.cached).toBeUndefined();
    expect(analyzeCalls()).toBe(2);
    await db.query('DELETE FROM analysis_reports');
  });

  it('saves an analysis as unavailable when AI is off, and exports then deletes the account', async () => {
    const a = await request(app).post('/api/analysis').set('Origin', ORIGIN).set('Cookie', cookie).send({ issueId });
    expect(a.status).toBe(201);
    expect(a.body.analysis.status).toBe('unavailable');
    const exp = await request(app).get('/api/users/me/export').set('Cookie', cookie);
    expect(exp.body.bookmarks).toHaveLength(1);
    expect(exp.body.analysisReports).toHaveLength(1);
    await request(app).delete('/api/users/me').set('Origin', ORIGIN).set('Cookie', cookie).expect(204);
    const left = await db.query('SELECT (SELECT count(*) FROM sessions)::int AS s, (SELECT count(*) FROM bookmarks)::int AS b, (SELECT count(*) FROM feedback)::int AS f');
    expect(left.rows[0]).toEqual({ s: 0, b: 0, f: 0 });
  });

  it('syncs a repository from (faked) GitHub into the real tables', async () => {
    const gh = (id, state) => ({ id, number: id, title: `Express router bug ${id}`, body: "import x from 'express'", html_url: `https://github.com/acme/api/issues/${id}`, state, labels: [], comments: 0, created_at: '2026-11-01T00:00:00Z', updated_at: new Date().toISOString() });
    vi.stubGlobal('fetch', vi.fn(async (u) => {
      const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
      if (u.endsWith('/repos/acme/api')) return json({ id: 20, full_name: 'acme/api', html_url: 'https://github.com/acme/api', private: false, archived: false, default_branch: 'main' });
      if (u.includes('/languages')) return json({ JavaScript: 1000 });
      if (u.includes('/issues?state=open')) return json([gh(500, 'open'), gh(501, 'open')]);
      if (u.includes('/timeline')) return json([]);
      if (u.includes('/issues?state=closed')) return json([]);
      return new Response('{}', { status: 404 });
    }));
    const r = await syncRepository('acme/api');
    expect(r.status).toBe('succeeded');
    expect(r.stats).toMatchObject({ issuesSeen: 2, inserted: 2, activityChecked: 2 });
    const { rows } = await db.query("SELECT availability FROM issues i JOIN repositories r ON r.id=i.repository_id WHERE r.full_name='acme/api'");
    expect(rows.map((x) => x.availability)).toEqual(['potentially_available', 'potentially_available']);
    const job = await db.query("SELECT status FROM synchronization_jobs WHERE target='acme/api'");
    expect(job.rows[0].status).toBe('succeeded');
  });

  it('skill graph: taxonomy sync is idempotent; expansion follows direction, depth, node bounds and avoids cycles', async () => {
    const count = async () => (await db.query('SELECT (SELECT count(*) FROM skills)::int AS s, (SELECT count(*) FROM skill_relationships)::int AS r')).rows[0];
    const before = await count();
    await skillsSvc.syncTaxonomy();
    expect(await count()).toEqual(before);

    const { related, complete } = await skillsSvc.expandSkills(['express']);
    expect(complete).toBe(true);
    expect(related.get('nodejs')).toEqual({ path: ['express', 'nodejs'], depth: 1, weight: 0.7 });
    expect(related.get('javascript')).toEqual({ path: ['express', 'nodejs', 'javascript'], depth: 2, weight: 0.42 });
    expect((await skillsSvc.expandSkills(['javascript'])).related.size).toBe(0); // no reverse traversal
    const opts = { maxDepth: 1, maxNodes: 50, timeoutMs: 500, relationTypes: ['builds_on', 'requires_runtime'] };
    expect([...(await skillsSvc.expandSkills(['express'], opts)).related.keys()]).toEqual(['nodejs']);
    expect((await skillsSvc.expandSkills(['express', 'nextjs'], { ...opts, maxDepth: 2, maxNodes: 1 })).related.size).toBe(1);

    // A reviewed reverse edge creates a cycle; the walk must still terminate without revisiting nodes.
    await db.query("INSERT INTO skill_relationships VALUES ('javascript', 'typescript', 'builds_on', 0.5, 'test', 'v-test')");
    const cyc = await skillsSvc.expandSkills(['typescript']);
    expect([...cyc.related.keys()]).toEqual(['javascript']);
    await db.query("DELETE FROM skill_relationships WHERE source = 'test'");
  });

  it('skill graph: a failing traversal degrades to direct matching instead of failing the request', async () => {
    const r = await skillsSvc.expandSkills(['express'], { maxDepth: 'x', maxNodes: 50, timeoutMs: 500, relationTypes: ['builds_on'] });
    expect(r).toEqual({ related: new Map(), complete: false });
  });

  it('recommendations report graph hints separately from direct matches', async () => {
    const res = await request(app).get('/api/recommendations?skills=express').set('Origin', ORIGIN);
    expect(res.status).toBe(200);
    expect(res.body.graphComplete).toBe(true);
    expect(res.body.relatedSkills.nodejs.path).toEqual(['express', 'nodejs']);
    for (const item of res.body.items) expect(item.match.issueMatched.concat(item.match.repoMatched)).toContain('express');
  });
});
