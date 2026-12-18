# Architecture

```
React + Bootstrap (Vite, hash router)  ──/api (same origin via Vite proxy / reverse proxy)──►  Express API
                                                                                             │
                     ┌───────────────────────────┬─────────────────────────────┬─────────────┤
                     ▼                           ▼                             ▼             ▼
               PostgreSQL (pg Pool)     GitHub REST (Octokit,         Core engines        Private FastAPI AI service
                                        api.github.com only)         (pure functions)     (Bearer secret, no DB/GitHub)
                                                                                                  │
                                                                                         Provider adapter (Anthropic SDK)
```

## Backend layout (`backend/src`)
- `config/` env validation (zod), pg pool, taxonomy, ranking weights, seed repositories.
- `integrations/github/` Octokit wrapper (timeout, bounded retry, rate-limit stop, ETag) + zod schemas.
- `integrations/ai/` fetch client to the AI service (timeout, size cap, no identity/credentials).
- `modules/<feature>/` `*.routes.js` (HTTP), `*.service.js` (logic), `*.repository.js` (SQL).
  Pure engines: `skills/matching.js`, `availability/availability.js`, `recommendations/ranking.js`,
  `evidence/extract.js`, `evidence/guidance.js`, `analysis/reportValidator.js`.
- `middlewares/` session loading, auth guard, Origin-based CSRF guard, validation, rate limit, errors.

## Data flow
1. `npm run sync` (manual, bounded) → for each seed repo: repo metadata, languages, package.json,
   community profile, recent external merged PRs → issues (2 pages, ETag) → timelines for the 25 most
   recently updated issues → availability.
2. Dashboard → candidate pool (open issues touching user skills) → hard filters → score → diversity → exposures logged.
3. Issue page → availability re-checked if older than 15 min (cached value + warning if GitHub fails) →
   evidence (cached 24 h) + conventional guidance.
4. Report → evidence package (issue text + excerpts) → AI service → schema + reference validation in
   FastAPI **and** Express → stored as `completed`, `rejected` or `unavailable`.

## Failure policy
| Failure | Behaviour |
|---|---|
| GitHub down / rate-limited | cached data + `availabilityRefresh.stale` / evidence warnings; sync stops and records `partial` |
| Missing GitHub fields | record rejected (counted) or field stored as NULL = unknown |
| DB down | 503 `DATABASE_UNAVAILABLE`; readiness 503 |
| AI disabled / timeout / auth failure | `analysis.status = unavailable`; evidence + guidance still returned |
| Malformed AI output / bad reference | `analysis.status = rejected` with reason |
| No source files found | issue-level evidence only, `insufficientEvidence: true`, no root cause |
