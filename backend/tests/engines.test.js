import { describe, it, expect } from 'vitest';
import { detectMentions, repoTechnologies, matchSkills } from '../src/modules/skills/matching.js';
import { computeAvailability, isClaimComment } from '../src/modules/availability/availability.js';
import { rankIssues, scoreIssue, clarityScore } from '../src/modules/recommendations/ranking.js';
import { extractFromIssue, isSafeRepoPath, snippetWindow, buildGuidance } from '../src/modules/evidence/extract.js';

const NOW = new Date('2026-12-01T00:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

describe('technology matching', () => {
  it('detects explicit mentions by alias and code-form package names', () => {
    expect(detectMentions({ title: 'Crash in React.js hook', body: "import x from 'express'" })).toEqual(expect.arrayContaining(['react', 'express']));
  });
  it('does not treat the English words "express" or "next" as technologies', () => {
    const m = detectMentions({ title: 'Please express the next steps clearly', body: 'We react quickly to reports.' });
    expect(m).not.toContain('express');
    expect(m).not.toContain('nextjs');
    expect(m).not.toContain('react');
  });
  it('does not match aliases inside other words', () => {
    expect(detectMentions({ title: 'vitesse jestful', body: '' })).toEqual([]);
  });
  it('confirms repo technologies from languages (>=2%) and package.json', () => {
    const t = repoTechnologies({ languages: { JavaScript: 980, CSS: 10, TypeScript: 10 }, manifest: { dependencies: { pg: '^8' }, devDependencies: { vitest: '^1' } } });
    const keys = t.map((x) => `${x.skill_key}:${x.source}`);
    expect(keys).toContain('javascript:language');
    expect(keys).not.toContain('css:language');
    expect(keys).toContain('postgresql:manifest');
    expect(keys).toContain('vitest:manifest');
  });
  it("counts a package's own name as its technology (found against live expressjs/express data)", () => {
    expect(repoTechnologies({ manifest: { name: 'express', devDependencies: { mocha: '1' } } }).map((t) => t.skill_key)).toContain('express');
  });
  it('separates issue-level mentions from repo-level inferred prerequisites', () => {
    const m = matchSkills(['react'], { mentioned: ['react', 'typescript'], repoTech: ['javascript', 'react'] });
    expect(m.issueMatched).toEqual(['react']);
    expect(m.missingFromProfile).toEqual(['typescript']);
    expect(m.inferredPrerequisites).toEqual(['javascript']);
    expect(m.eligible).toBe(true);
  });
  it('skill-graph hints are weaker than direct matches and reported separately', () => {
    const related = new Map([['nodejs', { path: ['express', 'nodejs'], depth: 1, weight: 0.7 }]]);
    const direct = matchSkills(['nodejs'], { mentioned: ['nodejs'], repoTech: [] });
    const viaGraph = matchSkills(['express'], { mentioned: ['nodejs'], repoTech: [] }, related);
    expect(viaGraph.eligible).toBe(true);
    expect(viaGraph.issueMatched).toEqual([]);
    expect(viaGraph.graphMatched).toEqual([{ skill: 'nodejs', path: ['express', 'nodejs'], depth: 1, weight: 0.7 }]);
    expect(viaGraph.missingFromProfile).toEqual(['nodejs']); // a hint never proves competence
    expect(viaGraph.score).toBeLessThan(direct.score);
    expect(matchSkills(['express'], { mentioned: ['nodejs'], repoTech: [] }).eligible).toBe(false); // no graph, no hint
  });
  it('is not eligible without any overlap', () => {
    expect(matchSkills(['vue'], { mentioned: ['react'], repoTech: ['javascript'] }).eligible).toBe(false);
  });
});

describe('availability', () => {
  const open = { state: 'open', assignees: [] };
  it('is unknown when activity was not observed', () => {
    expect(computeAvailability(open, null, NOW).status).toBe('unknown');
  });
  it('assignee means likely occupied even without timeline', () => {
    expect(computeAvailability({ ...open, assignees: ['bob'] }, null, NOW).status).toBe('likely_occupied');
  });
  it('open linked PR means likely occupied', () => {
    const ev = [{ event: 'cross-referenced', source: { issue: { number: 9, state: 'open', html_url: 'https://github.com/a/b/pull/9', pull_request: { merged_at: null } } } }];
    expect(computeAvailability(open, ev, NOW).status).toBe('likely_occupied');
  });
  it('pull requests from forks or other repositories do not count', () => {
    const issue = { ...open, html_url: 'https://github.com/a/b/issues/1' };
    const pr = (url, state, merged_at = null) => ({ event: 'cross-referenced', source: { issue: { number: 9, state, html_url: url, updated_at: NOW.toISOString(), pull_request: { merged_at } } } });
    expect(computeAvailability(issue, [pr('https://github.com/fork/b/pull/9', 'open')], NOW).status).toBe('potentially_available');
    expect(computeAvailability(issue, [pr('https://github.com/a/docs/pull/2', 'closed', '2026-01-01')], NOW).status).toBe('potentially_available');
    expect(computeAvailability(issue, [pr('https://github.com/A/B/pull/3', 'open')], NOW).status).toBe('likely_occupied');
  });
  it('recent claim comment means possible competition; stale claim does not', () => {
    expect(computeAvailability(open, [{ event: 'commented', body: "Hi, I'd like to work on this!", created_at: daysAgo(3), user: { login: 'x' } }], NOW).status).toBe('possible_competition');
    expect(computeAvailability(open, [{ event: 'commented', body: 'Can I work on this?', created_at: daysAgo(200), user: { login: 'x' } }], NOW).status).toBe('potentially_available');
  });
  it('no signals with observed activity => potentially available (never "available")', () => {
    const r = computeAvailability(open, [{ event: 'commented', body: 'Same bug here', created_at: daysAgo(1) }], NOW);
    expect(r.status).toBe('potentially_available');
  });
  it('claim regex ignores unrelated text', () => {
    expect(isClaimComment('This works on my machine')).toBe(false);
    expect(isClaimComment('please assign me')).toBe(true);
  });
});

function issue(id, over = {}) {
  return {
    id, repository_id: over.repository_id ?? id, state: 'open', title: 'Router crashes on empty path segment',
    body: '## Steps to reproduce\n```js\napp.get("//")\n```\nExpected 404, actual crash',
    gh_updated_at: daysAgo(5), availability: 'potentially_available', mentioned_skills: ['express'], repo_skills: ['javascript', 'express'],
    repo_has_contributing: true, repo_has_test_script: true, repo_pushed_at: daysAgo(2), repo_is_archived: false, repo_is_private: false, ...over,
  };
}

describe('ranking', () => {
  const opts = { userSkills: new Set(['express']), now: NOW };
  it('applies hard filters independently of score', () => {
    expect(scoreIssue(issue(1, { state: 'closed' }), opts)).toBeNull();
    expect(scoreIssue(issue(1, { repo_is_archived: true }), opts)).toBeNull();
    expect(scoreIssue(issue(1, { availability: 'likely_occupied' }), opts)).toBeNull();
    expect(scoreIssue(issue(1, { availability: 'likely_occupied' }), { ...opts, includeOccupied: true })).not.toBeNull();
    expect(scoreIssue(issue(1, { mentioned_skills: ['vue'], repo_skills: ['vue'] }), opts)).toBeNull();
  });
  it('is deterministic for identical inputs', () => {
    const c = Array.from({ length: 30 }, (_, i) => issue(i + 1, { repository_id: (i % 6) + 1 }));
    const a = rankIssues(c, { ...opts, viewerSeed: 'u1' }).map((r) => r.issue.id);
    const b = rankIssues([...c].reverse(), { ...opts, viewerSeed: 'u1' }).map((r) => r.issue.id);
    expect(a).toEqual(b);
  });
  it('spreads equally-suitable issues differently for different users', () => {
    const c = Array.from({ length: 40 }, (_, i) => issue(i + 1));
    const a = rankIssues(c, { ...opts, viewerSeed: 'u1', limit: 5 }).map((r) => r.issue.id);
    const b = rankIssues(c, { ...opts, viewerSeed: 'u2', limit: 5 }).map((r) => r.issue.id);
    expect(a).not.toEqual(b);
  });
  it('limits issues per repository in the top results', () => {
    const c = Array.from({ length: 10 }, (_, i) => issue(i + 1, { repository_id: i < 8 ? 1 : 2 }));
    const top = rankIssues(c, { ...opts, limit: 4 });
    expect(top.slice(0, 3).filter((r) => r.issue.repository_id === 1).length).toBeLessThanOrEqual(2);
  });
  it('congestion lowers the score of heavily viewed issues', () => {
    const quiet = scoreIssue(issue(1), { ...opts, otherViewers: 0 }).score;
    const busy = scoreIssue(issue(1), { ...opts, otherViewers: 10 }).score;
    expect(busy).toBeLessThan(quiet);
  });
  it('unknown repository facts score neutral, not as false', () => {
    const unknown = scoreIssue(issue(1, { repo_has_contributing: null }), opts).factors.contributingDocs;
    expect(unknown).toBe(0.5);
  });
  it('rates structured issues clearer than one-liners', () => {
    expect(clarityScore(issue(1))).toBeGreaterThan(clarityScore({ title: 'bug', body: 'broken' }));
  });
});

describe('evidence extraction', () => {
  const body = [
    'TypeError: Cannot read properties of undefined (reading "path")',
    '    at Layer.handle (/home/me/app/node_modules/express/lib/router/layer.js:95:5)',
    'See lib/router/index.js:120 and `Router.handle`.',
    'Also https://evil.example.com/../../etc/passwd and ../../secret.js',
    '```js\napp.use(fn)\n```',
  ].join('\n');
  it('extracts errors, stack frames, safe file references and identifiers', () => {
    const ex = extractFromIssue({ title: 'Crash', body });
    expect(ex.errors[0]).toMatch(/TypeError/);
    expect(ex.stackFrames[0].line).toBe(95);
    expect(ex.files.map((f) => f.path)).toEqual(expect.arrayContaining(['lib/router/layer.js', 'lib/router/index.js']));
    expect(ex.files.find((f) => f.path === 'lib/router/index.js').line).toBe(120);
    expect(ex.files.some((f) => f.path.includes('..') || f.path.includes('passwd'))).toBe(false);
    expect(ex.identifiers).toContain('Router.handle');
    expect(ex.codeBlocks).toEqual(['app.use(fn)']);
  });
  it('stays fast on hostile bodies (regex DoS regression)', () => {
    const hostile = ['at ' + ' '.repeat(60000), '\n'.repeat(60000), 'at a (' + 'x:1'.repeat(20000), 'Error' + ' '.repeat(50000) + 'x'].join('\n');
    const t = performance.now();
    extractFromIssue({ title: 't', body: hostile });
    expect(performance.now() - t).toBeLessThan(250);
  });
  it('rejects unsafe paths', () => {
    for (const p of ['../a.js', '/etc/passwd.js', 'a//b.js', 'C:\\x.js', 'https://x/y.js', 'node_modules/x/y.js', 'a/./b.js', 'bin/run.sh']) {
      expect(isSafeRepoPath(p), p).toBe(false);
    }
    expect(isSafeRepoPath('lib/router/index.js')).toBe(true);
  });
  it('picks a line window around the anchor', () => {
    const src = Array.from({ length: 50 }, (_, i) => `line${i + 1}`).join('\n');
    expect(snippetWindow(src, { line: 20 }, 3)).toMatchObject({ line_start: 17, line_end: 23 });
    expect(snippetWindow(src, { identifiers: ['nothing'] })).toBeNull();
  });
  it('guidance reports insufficient evidence when no source files were found', () => {
    const g = buildGuidance([{ evidence_key: 'E1', kind: 'issue_description', title: 't' }], { html_url: 'u' });
    expect(g.insufficientEvidence).toBe(true);
    expect(g.note).toMatch(/no root cause/i);
  });
});

describe('database error classification', () => {
  it('treats driver/auth/connection failures as unavailable, but not SQL errors', async () => {
    const { markUnavailable } = await import('../src/config/database.js');
    expect(markUnavailable(new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string')).dbUnavailable).toBe(true);
    expect(markUnavailable(Object.assign(new Error('auth'), { code: '28P01' })).dbUnavailable).toBe(true);
    expect(markUnavailable(Object.assign(new Error('down'), { code: '57P01' })).dbUnavailable).toBe(true);
    expect(markUnavailable(Object.assign(new Error('syntax'), { code: '42601' })).dbUnavailable).toBeUndefined();
  });
});

describe('settings', () => {
  it('treats empty values from .env (KEY=) as not set instead of failing startup', async () => {
    const { parseConfig } = await import('../src/config/env.js');
    const { config, errors } = parseConfig({ AI_SERVICE_URL: '', AI_SERVICE_TOKEN: '', GITHUB_TOKEN: '', PORT: '' });
    expect(errors).toBeUndefined();
    expect(config.aiEnabled).toBe(false);
    expect(config.PORT).toBe(4000);
    expect(parseConfig({ AI_SERVICE_TOKEN: 'too-short' }).errors).toEqual(['AI_SERVICE_TOKEN']);
  });
});
