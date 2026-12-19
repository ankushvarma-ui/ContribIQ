# Software Requirements (MVP)

| ID | Requirement | Implemented in |
|----|-------------|----------------|
| FR-A | Optional GitHub sign-in (no scopes, PKCE + state, server-side exchange, token discarded, HttpOnly session cookie, logout, expiry) | `modules/auth/auth.routes.js`, `middlewares/` |
| FR-B | Manual skill profile (languages, frameworks, databases, tools, concepts, contribution types, experience) | `modules/users/users.routes.js`, `modules/users/users.service.js`, `taxonomy.js`, `frontend/src/pages/ProfileForm.jsx` |
| FR-C | Repository-first discovery over a bounded seed list (~45 repos); visibility/archive/license/activity/contribution docs/external PR history recorded | `scripts/sync.js`, `modules/repositories/sync.service.js` |
| FR-D | GitHub extraction via REST API with validation, pagination, timeouts, bounded retries, rate-limit stop, ETag conditional requests, upserts, sync jobs, completeness tracking, raw payload kept | `github.js`, `modules/repositories/sync.service.js` |
| FR-E | Deterministic matching: manifest + language confirmation, issue mentions, inferred prerequisites kept separate; FTS search | `modules/skills/matching.js`, `modules/issues/issues.repository.js` |
| FR-F | Availability statuses from assignees, comments, timeline, linked PRs; refreshed before investigation | `modules/availability/availability.js`, `modules/issues/issues.routes.js` |
| FR-G | Transparent configurable ranking, hard filters, per-repo diversity, congestion penalty, per-user tiebreak | `modules/recommendations/recommendations.routes.js`, `modules/recommendations/ranking.js` |
| FR-H | Bounded evidence: issue text, errors, stack frames, file refs, identifiers, CONTRIBUTING, source snippets at a commit, related PRs/issues; insufficient-evidence reporting | `modules/evidence/extract.js`, `modules/evidence/evidence.service.js` |
| FR-I | Optional FastAPI AI service; structured output; evidence-id/line/file validation in both services | `ai-service/`, `modules/analysis/analysis.routes.js`, `modules/analysis/reportValidator.js` |
| FR-J | Bookmarks and feedback (stored, never auto-applied to ranking) | `modules/bookmarks/bookmarks.routes.js`, `modules/feedback/feedback.routes.js` |
| FR-UI | 10 pages: landing, sign-in, onboarding, dashboard, search, issue detail, report, saved, preferences, privacy | `frontend/src/pages` |

Non-functional: parameterised SQL only, no secrets in logs, AI optional, unknown ≠ false, no claims of
certainty, responsive and accessible UI with light/dark themes.
