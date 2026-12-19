# TRACK — development progress

Legend: ✅ done and verified · 🟡 implemented, partially verified · ⛔ blocked

| ID | Feature | Acceptance criteria | Status | Tests | Known limitations / next action |
|----|---------|--------------------|--------|-------|---------------------------------|
| P0 | Feasibility | Tooling inspected; GitHub reachable; PG running | ✅ | live GitHub check, migrate on local PG 18 | - |
| P1 | Foundation | env validation, pg pool, error handler, health/readiness, CORS, security headers, migration runner | ✅ | api.test, db.integration.test | - |
| P2 | GitHub integration | validation, pagination, timeout, bounded retry, rate-limit stop, ETag, upsert, sync jobs, completeness | 🟡 | github.test, db.integration.test, real sync of expressjs/express (57 issues) | full 45-repo sync needs `GITHUB_TOKEN` |
| P3 | Skill matching and search | taxonomy, manifest/language confirmation, mentions vs inferred, FTS + filters; skill graph (D15) in recommendations and issue detail | 🟡 | engines.test, api.test, db.integration.test (92 pass) | graph not yet used by `/api/issues` search; no `skill_aliases`/`issue_skills` tables yet (aliases stay in taxonomy.js, mentions in `issues.mentioned_skills`); no pg_trgm; no cursor pagination; 30-issue relevance benchmark not done |
| P4 | Availability and ranking | 4 statuses, unknown when unobserved, re-check before investigating, weights in config, hard filters, diversity, congestion | ✅ logic / 🟡 SQL | engines.test, api.test | exposures SQL untested on real DB |
| P5 | UI and auth | 10 pages, theme, skeleton, empty and error states; OAuth+PKCE, sessions, bookmarks, preferences, privacy export/delete | 🟡 | build, smoke test, api.test | OAuth e2e and mobile visual check pending |
| P6 | Evidence | issue evidence, CONTRIBUTING, source snippets at commit, related PRs/issues, insufficient-evidence | 🟡 | engines.test, api.test | real GitHub contents fetch untested |
| P7 | AI service | FastAPI, service auth, Pydantic, size/concurrency/timeout/daily limits, `AI_PROVIDER=none|ollama|claude` with no fallback, Ollama loopback + pinned model/digest, Claude opt-in, dual validation, report cache, app works without AI | ✅ (mocked) | 34 pytest + api.test + db.integration (cache) | no real model call executed (Ollama not installed, Claude not approved); 30-snapshot AI evaluation not done |
| P8 | Final verification | review, security review, regression, docs, local run | 🟡 | see TEST_REPORT | no Docker (removed on request) |

## Security findings (review on 2026-12-16)
5 confirmed, 5 fixed and retested (see TEST_REPORT #2–#6). Residual risks: in-memory rate limit, shared-secret service
auth, prompt injection can still steer AI hypotheses toward files the issue itself mentions.

## Simplification rewrite (2026-12-18)
User asked for simpler code: React + CSS + Bootstrap, Node + Express, Python FastAPI. Decision D13 (PostgreSQL, pg and
zod kept by user choice; Octokit, helmet, cookie-parser and Axios removed). Backend: 44 files to 32, in
`src/{logic,services,routes}` plus single files for config, db, middleware, github, ai. AI service: 13 modules to 5.
Baseline before the rewrite: commit 45fe198.

All 11 ponytail audit/review findings fixed:
| # | Finding | Fix | Test |
|---|---|---|---|
| 1 | `KEY=` (empty) in .env crashed startup | `parseConfig` drops empty values | engines.test "settings" |
| 2 | Closed issues stayed open in big repos | sync also lists issues closed since the oldest open `synced_at`, marks them closed | sync.test |
| 3 | AI service 422 shown as "unavailable" | `AiError('rejected')` for 422 | api.test |
| 4 | Concurrent evidence refreshes could clash | `pg_advisory_xact_lock(issue_id)` before DELETE/INSERT | api.test "evidence storage" |
| 5 | Signed-in users briefly saw an empty skill list | `loaded` set after the profile arrives | build only (no frontend test runner) |
| 6 | List endpoints sent full issue bodies | `presentIssue(i, { withBody })`; only detail includes body | api.test |
| 7 | Search quota mixed into core rate state | track only `x-ratelimit-resource: core` | github.test |
| 8 | `recommendation_exposures` grew forever | `pruneExposures(7)` at the end of `npm run sync` | none (SQL only; needs real DB) |
| 9 | Unused `asyncHandler.js` | deleted | - |
| 10 | GitHub client exported two ways | named exports only | - |
| 11 | `crypto.randomUUID` missing on plain HTTP | `crypto.getRandomValues` hex seed | build only |

## Revised spec switch (2026-12-19)
| Change | Files | Tests |
|---|---|---|
| Axios client | `frontend/src/api.js` | build |
| Octokit GitHub client | `backend/src/integrations/github/client.js` | github.test (fakes now send `content-type: application/json`, as GitHub does), live call: 304 + pagination OK |
| `modules/` layout | all of `backend/src` | 93 backend tests, all entry modules import |
| AI providers, gating, daily limit | `ai-service/app/**` | 34 pytest |
| AI report cache | `migrations/003_analysis_cache.sql`, `modules/analysis/analysis.routes.js`, `aiClient.js` | db.integration "reuses a completed AI report..." |

## Next action
1. Use graph expansion in `/api/issues` search too, with match reasons per result.
2. Build the 30-issue hand-labelled snapshot set and measure precision@k with and without the graph.
3. Add `GITHUB_TOKEN` and run the full seed sync.
4. Decide with the user on the spec items that conflict with earlier requests (D16).
