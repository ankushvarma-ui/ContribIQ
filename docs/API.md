# API (Express, prefix `/api`)

Errors: `{ "error": { "code", "message", "details?" } }`. Non-GET requests need `Origin: FRONTEND_ORIGIN`.
🔒 = signed-in session required.

| Method | Path | Notes |
|---|---|---|
| GET | `/health`, `/health/ready` | liveness; readiness checks DB (503 if down) |
| GET | `/status` | `{ aiEnabled, authEnabled }` |
| GET | `/auth/me` | `{ user \| null, authEnabled }` |
| GET | `/auth/github/login` → `/auth/github/callback` | OAuth redirect flow |
| POST | `/auth/logout` | deletes session |
| GET | `/skills` | taxonomy `{ skills[{key,label,category}], contributionTypes }` |
| GET/PUT/DELETE 🔒 | `/users/me` | profile `{ skills[], experience, contribution_types[], include_occupied }`; DELETE removes account |
| GET 🔒 | `/users/me/export` | all stored user data (JSON download) |
| GET | `/repositories` | tracked repos + `lastSync` |
| GET | `/recommendations?skills=a,b&seed=&limit=&includeOccupied=0\|1` | ranked items with `score`, `factors`, `match`, `interest`; signed-in users default to profile skills |
| GET | `/issues/search?q=&skills=&availability=&labelled=any\|labelled\|unlabelled&repository=&page=&pageSize=` | PostgreSQL FTS. List items have no `body`; `GET /issues/:id` includes it |
| GET | `/issues/:id?skills=` | issue + `match` + `availabilityRefresh {stale, error?}` |
| POST | `/issues/:id/availability/refresh` | forced re-check (rate-limited) |
| GET | `/issues/:id/evidence?refresh=1` | `{ evidence[], guidance, warnings[] }` (refresh only when signed in) |
| POST 🔒 | `/analysis` `{ issueId }` | `{ analysis{status: completed\|rejected\|unavailable}, evidence, guidance, warnings }` (10/h per user) |
| GET 🔒 | `/analysis?issueId=`, `/analysis/:id` | own reports only |
| GET 🔒 | `/bookmarks`; PUT/DELETE `/bookmarks/:issueId` | |
| POST 🔒 | `/feedback` `{ issueId, kind, comment? }` | kinds: irrelevant_recommendation, incorrect_availability, inaccurate_ai_explanation, other |

## AI service (private)
`POST /internal/v1/analyze` (Bearer `SERVICE_TOKEN`) body `{ issue{title,body,labels}, evidence[{id,kind,title,path,line_start,line_end,excerpt}] }`
→ 200 `{ provider, report }`, 401 bad token, 413 too large, 422 invalid request or rejected report, 503 unavailable/busy.
`GET /health`, `GET /ready` (503 when no provider is configured).
