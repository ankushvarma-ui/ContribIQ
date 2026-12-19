# Architecture

```
React + Bootstrap (Vite, hash router, Axios)  ──/api (same origin via Vite proxy / reverse proxy)──►  Express API
                                                                                                    │
                     ┌───────────────────────────┬──────────────────────────────┬───────────────────┤
                     ▼                           ▼                              ▼                   ▼
   PostgreSQL (pg Pool, single DB)     GitHub REST (Octokit,          Deterministic core      Private FastAPI AI service
   tables + FTS + skill graph          api.github.com only)           (rules, no AI)          (optional, Bearer secret, no DB/GitHub)
                                                                                                    │
                                                                         one provider: none (default) | local Ollama | opt-in Claude
```

Every business decision (eligibility, skill fit, availability, ranking, diversity, guidance) is made by rules in Express.
The AI service only rewords supplied evidence; its output never changes scores, availability or order.

## Backend layout (`backend/`)
```
server.js            starts the app
migrations/          001 tables, 002 skill graph, 003 AI report cache; applied by scripts/migrate.js (also syncs the skill taxonomy)
scripts/             migrate.js, sync.js (with the seed repository list), check-syntax.js
src/
  app.js             Express setup and route mounting
  config/            env.js (settings, zod), database.js (pg pool, query, withTransaction), taxonomy.js (skills + reviewed edges)
  middlewares/       security, auth (cookies, sessions, CSRF), rateLimit, validation, error
  utils/AppError.js  expected-error type
  integrations/      github/client.js (Octokit: timeout, retry, rate-limit stop, ETag, zod shapes), ai/aiClient.js
  modules/
    auth/            auth.routes.js (OAuth + PKCE)
    users/           users.routes.js, users.service.js
    skills/          skills.routes.js, matching.js (pure), skillGraph.repository.js (bounded recursive CTE)
    repositories/    repositories.routes.js, sync.service.js (GitHub sync)
    issues/          issues.routes.js, issues.repository.js (SQL, FTS search)
    availability/    availability.js (pure rules)
    recommendations/ recommendations.routes.js, ranking.js (pure, weights in config)
    evidence/        extract.js (pure), evidence.service.js (collection + guidance)
    analysis/        analysis.routes.js (cache, AI call), reportValidator.js (pure)
    bookmarks/, feedback/   one routes file each
```
No controller/service/repository triples where a route file is a few lines; SQL stays in `*.repository.js`,
`*.service.js` or short route files, always parameterised.

## AI service layout (`ai-service/app`)
`config.py` settings and provider gating · `schemas/` request and response models · `providers/` base, Ollama (local only),
Claude (opt-in) · `services/` prompt (`issue_explainer.py`), evidence checks (`evidence_validator.py`), daily limit and
concurrency (`analysis_service.py`) · `security/` shared secret, body size · `routes/` health and analyze · `main.py` app factory.

## Data flow
1. `npm run sync` (manual, bounded) → for each seed repo: repo metadata, languages, package.json,
   community profile, recent external merged PRs → open issues (2 pages, ETag) → issues closed since we last saw them open → timelines for the 25 most
   recently updated issues → availability.
2. Dashboard → candidate pool (open issues touching user skills) → hard filters → score → diversity → exposures logged.
   The sync script also deletes recommendation views older than 7 days.
3. Issue page → availability re-checked if older than 15 min (cached value + warning if GitHub fails) →
   evidence (cached 24 h) + conventional guidance.
4. Report → evidence package (issue text + excerpts) → cache lookup (sha256 of package + provider + model + prompt version)
   → AI service → schema + reference validation in FastAPI **and** Express → stored as `completed`, `rejected` or `unavailable`.

## Failure policy
| Failure | Behaviour |
|---|---|
| GitHub down / rate-limited | cached data + `availabilityRefresh.stale` / evidence warnings; sync stops and records `partial` |
| Missing GitHub fields | record rejected (counted) or field stored as NULL = unknown |
| DB down | 503 `DATABASE_UNAVAILABLE`; readiness 503 |
| AI disabled / timeout / auth failure | `analysis.status = unavailable`; evidence + guidance still returned |
| Malformed AI output / bad reference / AI service 422 | `analysis.status = rejected` with reason |
| No source files found | issue-level evidence only, `insufficientEvidence: true`, no root cause |
