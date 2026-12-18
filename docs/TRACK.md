# TRACK — development progress

Legend: ✅ done and verified · 🟡 implemented, partially verified · ⛔ blocked

| ID | Feature | Acceptance criteria | Status | Tests | Known limitations / next action |
|----|---------|--------------------|--------|-------|---------------------------------|
| P0 | Feasibility | Tooling inspected; GitHub reachable; PG running | 🟡 | live GitHub check | PG needs credentials (R7) |
| P1 | Foundation | env validation, pg pool, error handler, health/readiness, CORS, helmet, migration runner | 🟡 | api.test | migrations not run on real PG |
| P2 | GitHub integration | validation, pagination, timeout, bounded retry, rate-limit stop, ETag, upsert, sync jobs, completeness | 🟡 | github.test + live check | full sync not run (needs DB + token) |
| P3 | Skill matching and search | taxonomy, manifest/language confirmation, mentions vs inferred, FTS + filters | 🟡 | engines.test, api.test | manual relevance review against real issues pending |
| P4 | Availability and ranking | 4 statuses, unknown when unobserved, re-check before investigating, weights in config, hard filters, diversity, congestion | ✅ logic / 🟡 SQL | engines.test, api.test | exposures SQL untested on real DB |
| P5 | UI and auth | 10 pages, theme, skeleton, empty and error states; OAuth+PKCE, sessions, bookmarks, preferences, privacy export/delete | 🟡 | build, smoke test, api.test | OAuth e2e and mobile visual check pending |
| P6 | Evidence | issue evidence, CONTRIBUTING, source snippets at commit, related PRs/issues, insufficient-evidence | 🟡 | engines.test, api.test | real GitHub contents fetch untested |
| P7 | AI service | FastAPI, service auth, Pydantic, size/concurrency/timeout limits, one provider, dual validation, app works without AI | ✅ (mocked) | 20 pytest + api.test | no real LLM call executed |
| P8 | Final verification | review, security review, regression, docs, compose | 🟡 | see TEST_REPORT | compose not executed |

## Security findings (review on 2026-12-16)
5 confirmed, 5 fixed and retested (see TEST_REPORT #2–#6). Residual risks: in-memory rate limit, shared-secret service
auth, prompt injection can still steer AI hypotheses toward files the issue itself mentions.

## Next action
1. Provide `DATABASE_URL` (or create the `contribiq` role/db). Then run `npm run migrate`, `npm run sync -- expressjs/express`,
   and add real-DB integration tests for upserts/duplicates, `closeMissing`, `saveAvailability` guard, exposures and search.
2. Add `GITHUB_TOKEN` and run the full seed sync.
3. Optional: configure an OAuth App and AI credentials; run an end-to-end check.
