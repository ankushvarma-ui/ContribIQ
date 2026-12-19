# Test Report

## Re-run after the simplification rewrite — 2026-12-18
| Suite | Command | Result |
|---|---|---|
| Backend syntax | `npm run lint` | 32/32 files OK |
| Backend unit + API + sync (Vitest + Supertest, mocked DB/GitHub/AI) | `npm test` | **76 passed, 0 failed** (69 before + 7 new for findings 1, 2, 3, 4, 6, 7 and the GitHub URL check) |
| AI service | `pytest -q` | **20 passed, 0 failed** |
| Frontend build | `npm run build` | success (JS 261 kB / 80 kB gzip; was 319 kB with Axios) |
| Dependency audit | `npm audit` backend + frontend | 0 vulnerabilities |

Test changes: imports moved to the new paths; GitHub client tests now fake `fetch` instead of Octokit; the API test's
fake database now applies the real `markUnavailable`, and its "unexpected SQL error" fixture got a real SQLSTATE code
(`42601`), as PostgreSQL always sends one. No assertion was removed or weakened.
Still not executed: everything under "Not executed (blocked)" below.

## First run — 2026-12-16

## Executed results
| Suite | Command | Result |
|---|---|---|
| Backend syntax | `npm run lint` | 44/44 files OK |
| Backend unit + API (Vitest + Supertest, mocked DB/GitHub/AI) | `npm test` | **69 passed, 0 failed** |
| AI service (Pytest, fake provider + stubbed SDK client) | `pytest -q` | **20 passed, 0 failed** |
| Frontend production build | `vite build` | success (JS 319 kB / 101 kB gzip) |
| Dependency audit | `npm audit` (backend prod, frontend), `pip-audit` | 0 known vulnerabilities |
| Live GitHub check (real API, no DB) | scratch script via `ghGet`/`ghPaginate` + schemas on `expressjs/express` | repo valid; 8/8 issues valid, 0 rejected; ETag present; found the self-package defect fixed below |
| Browser smoke test (backend without DB + Vite) | landing, onboarding, dashboard | renders; DB-down shows "Service temporarily unavailable" + Retry |

## Coverage of required scenarios
Invalid payloads, missing GitHub fields, pagination truncation and mid-page failure, duplicate prevention (upsert by
GitHub id; SQL-level, see "Not executed"), archived/private repositories (ranking filters + sync skip), closed issues,
incorrect technology matches, unknown availability, ranking determinism and diversity, unauthorized operations,
cross-user access (bookmarks, reports), SQL-injection parameter binding, malicious paths, invalid OAuth state,
expired sessions, CSRF, AI auth failure, malformed AI output, fabricated evidence ids, lines and files,
source-confirmed claims backed only by issue text, AI timeout, prompt-injection delimiting, core operation without AI,
database outage (503), GitHub rate limit (stop without retry), regex DoS, per-user AI limit.

## Defects found and fixed in this session
1. Live data: a package's own name was not counted as its technology (`expressjs/express` was not tagged Express). Fixed plus test.
2. Review: regex DoS in stack-trace extraction (unauthenticated). Line-scoped regexes and a 20k cap. Test < 250 ms on hostile input.
3. Review: anonymous callers could burn the GitHub token quota. GitHub-backed refresh and evidence now need sign-in. Tests.
4. Review: `source_confirmed` could be backed only by issue text. Rejected in both validators. Tests.
5. Review: sync overwrote observed availability with `unknown`. SQL guard added (**needs a real-DB test**).
6. Review: `decodeURIComponent` could throw during sync. Wrapped, plus test.
7. Browser: driver-level DB auth failures returned 500 instead of 503. Classified in `database.js`, plus test.
8. SQL alias bug in `recordExposures` (`id` resolved to `e.id`). Fixed during implementation (**needs a real-DB test**).

Test changes made: one AI-service test fixture was wrong (its "fabricated file" also appeared in the issue body). It was
corrected to use a truly absent path. One API test exceeded the real per-user AI rate limit. It now rotates users, and
a dedicated rate-limit test was added. No assertion was weakened.

## Not executed (blocked)
- **Migrations, sync and all SQL against real PostgreSQL**: the local server requires a password that was not provided.
- **Real LLM call**: no provider credentials configured; the adapter is tested with a stubbed SDK client only.
- **GitHub OAuth end-to-end**: no OAuth App configured.
- **Docker**: removed on request (2026-12-18). The project runs directly on Node, Python and a local PostgreSQL.
- **Mobile layout**: built with Bootstrap responsive grid and collapsible filters/nav, but not visually verified at phone width.

## Accuracy check on real GitHub issues (2026-12-19)

12 open issues from expressjs/express, axios/axios and vitejs/vite were labelled by hand and compared with the availability rules.

| | Before | After |
|---|---|---|
| Availability status matches the hand label | 9 / 12 | 11 / 12 (the miss is a bot issue, now hidden from lists) |

Fixes: pull requests in forks or other repositories no longer count as work on the issue (`modules/availability/availability.js`, test in `engines.test.js`); issues opened by bots (`*[bot]`, e.g. Renovate dashboards) are left out of recommendations and search (`modules/issues/issues.repository.js`).

Not measured: the AI report itself (`AI_PROVIDER=none`, no API key) and the 11 PostgreSQL integration tests (the `contribiq` database login is rejected).

## Revised spec switch (2026-12-19)
- backend `npm run lint`: 40/40 files OK; `npm test`: 5 files, **93 passed** (includes 15 real-PostgreSQL tests on `contribiq_test`).
- ai-service `pytest -q`: **34 passed** (adds Ollama provider, config gating, no-fallback, daily limit).
- frontend `npm run build`: OK; `npm audit`: 0 vulnerabilities (backend and frontend).
- Live: Octokit client against api.github.com (repo, conditional 304, one issues page); new backend on port 4001 against the
  local `contribiq` database: readiness, repositories, recommendations with skill-graph paths, search, issue detail, evidence.
- Not run: a real Ollama or Claude call; browser check of the UI against the new backend (the old backend process on port 4000 was not restarted).
