# Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Express 5 + native `pg` + zod v4 only (Octokit, helmet, cookie-parser removed 2026-12-18, see D13) | Required stack |
| D2 | No dotenv: `node --env-file-if-exists` (Node 24) | One less dependency |
| D3 | No React Router: 20-line hash router | Stack restriction; hash routing needs no server config |
| D4 | No linter dependency: `npm run lint` = `node --check` over all files | Minimal tooling for MVP |
| D5 | Ollama removed (user request, 2026-12-16); single provider adapter via the official `anthropic` SDK, model `claude-opus-5-5`, Pydantic structured output, server-side refusal fallback enabled (`ANTHROPIC_REFUSAL_FALLBACK=0` to turn off) | Replaceable `LlmProvider` interface kept; `AI_PROVIDER=none` runs without AI |
| D6 | Service auth = shared Bearer secret, not JWT | Single private caller; constant-time compare; simpler than issuing JWTs |
| D7 | Validation of AI output in **both** FastAPI and Express | Defence in depth; Express trusts no external service |
| D8 | Any invalid reference rejects the whole report | Simpler and safer than partial pruning |
| D9 | Sync is a manual CLI (`npm run sync`), no scheduler | Spec: no unnecessary recurring jobs |
| D10 | Timelines fetched for 25 most recent issues per repo; others `unknown` until viewed | Rate-limit budget |
| D11 | Anonymous exposures not recorded | Client-supplied seeds could inflate congestion |
| D12 | Vite dev proxy for `/api` | Keeps the session cookie first-party, no CORS in dev |
| D13 | Simplification rewrite (user request, 2026-12-18): flat backend (`src/{logic,services,routes}` + one file each for config, db, middleware, github, ai); GitHub via `fetch` instead of Octokit; security headers and cookie parsing written inline (~20 lines) instead of helmet/cookie-parser; frontend `fetch` instead of Axios; AI service in 5 files with no abstract base class | Fewer files and dependencies to read; behaviour and tests kept; PostgreSQL kept (user choice) |
| D14 | No Docker (user request, 2026-12-18): Dockerfiles and docker-compose.yml removed | Runs directly on local Node, Python and PostgreSQL |
| D15 | Skill graph in PostgreSQL (2026-12-19): `skills` + directed `skill_relationships` (types `builds_on`, `requires_runtime`), written from reviewed `src/config/taxonomy.js` by `npm run migrate`; bounded recursive CTE (depth 2, 50 nodes, 500 ms) in `modules/skills/skillGraph.repository.js`; strongest path wins, weights never summed; graph hits reported as `graphMatched` and scored at half their path weight; failed traversal degrades to direct matching with `graphComplete: false` | Revised spec E1; additive migration keeps existing `skill_key` columns; no second database, no AI |
| D16 | Revised spec adopted (user decision, 2026-12-19): Axios in the frontend, `@octokit/core` for GitHub (custom `fetch` injected in tests; our own retry, rate-limit and ETag logic kept), backend moved to `src/{config,middlewares,utils,integrations,modules}`, AI service split into routes/schemas/services/providers/security with `AI_PROVIDER=none|ollama|claude` | Supersedes the library and layout parts of D1, D5 and D13. Ollama is loopback-only with a pinned model; Claude needs `CLAUDE_APPROVED=1`; no automatic provider fallback |
| D17 | No Docker Compose (user decision, 2026-12-19, overrides the spec's optional Compose) | All tools run locally; D14 stands |
| D18 | AI report cache (migration 003): key = sha256(provider, model, prompt version, exact evidence package); only `completed` reports are reused; any evidence, model or prompt change misses the cache. Daily call cap `AI_DAILY_LIMIT` in the AI service | Spec module I; the package holds only public data, so the cache is shared across users |
