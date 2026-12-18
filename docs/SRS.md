# Software Requirements (MVP)

| ID | Requirement | Implemented in |
|----|-------------|----------------|
| FR-A | Optional GitHub sign-in (no scopes, PKCE + state, server-side exchange, token discarded, HttpOnly session cookie, logout, expiry) | `backend/src/modules/auth`, `middlewares/auth.middleware.js` |
| FR-B | Manual skill profile (languages, frameworks, databases, tools, concepts, contribution types, experience) | `modules/users`, `config/taxonomy.js`, `frontend/src/pages/ProfileForm.jsx` |
| FR-C | Repository-first discovery over a bounded seed list (~45 repos); visibility/archive/license/activity/contribution docs/external PR history recorded | `config/seedRepositories.js`, `modules/repositories/sync.service.js` |
| FR-D | GitHub extraction via REST API with validation, pagination, timeouts, bounded retries, rate-limit stop, ETag conditional requests, upserts, sync jobs, completeness tracking, raw payload kept | `integrations/github`, `sync.service.js` |
| FR-E | Deterministic matching: manifest + language confirmation, issue mentions, inferred prerequisites kept separate; FTS search | `modules/skills/matching.js`, `issues.repository.js` |
| FR-F | Availability statuses from assignees, comments, timeline, linked PRs; refreshed before investigation | `modules/availability`, `issues.routes.js` |
| FR-G | Transparent configurable ranking, hard filters, per-repo diversity, congestion penalty, per-user tiebreak | `modules/recommendations`, `config/ranking.js` |
| FR-H | Bounded evidence: issue text, errors, stack frames, file refs, identifiers, CONTRIBUTING, source snippets at a commit, related PRs/issues; insufficient-evidence reporting | `modules/evidence` |
| FR-I | Optional FastAPI AI service; structured output; evidence-id/line/file validation in both services | `ai-service/`, `modules/analysis` |
| FR-J | Bookmarks and feedback (stored, never auto-applied to ranking) | `modules/bookmarks`, `modules/feedback` |
| FR-UI | 10 pages: landing, sign-in, onboarding, dashboard, search, issue detail, report, saved, preferences, privacy | `frontend/src/pages` |

Non-functional: parameterised SQL only, no secrets in logs, AI optional, unknown ≠ false, no claims of
certainty, responsive and accessible UI with light/dark themes.
