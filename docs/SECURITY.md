# Security

| Threat | Control | Where |
|---|---|---|
| SQL injection | Parameterised queries only; tsquery input reduced to `[a-z0-9]` | all `*.repository.js`, routes |
| XSS | React text rendering only (no `dangerouslySetInnerHTML`); evidence links only if `https://github.com/`; strict CSP and security headers on API (`securityHeaders` in `middlewares/`) | `frontend/src`, `app.js` |
| CSRF | SameSite=Lax cookies + Origin/Referer must equal `FRONTEND_ORIGIN` for non-GET | `requireSameOrigin` |
| Broken access / IDOR | `requireAuth`; every user-owned query filtered by `req.user.id`; 404 for not-yours | bookmarks, analysis, users |
| Session hijacking | 256-bit random id, only SHA-256 hash stored, HttpOnly, Secure in prod, server-side expiry, logout deletes | `auth.service.js` |
| OAuth attacks | `state` (constant-time compare) + PKCE S256 in short-lived HttpOnly cookie; server-side code exchange; no scopes; token never stored | `auth.routes.js` |
| SSRF | Only `api.github.com` (`src/integrations/github/client.js`) and the configured AI URL are contacted; URLs in issue text are never fetched; repo names and file paths validated | `src/integrations/github/client.js`, `src/modules/evidence/extract.js` |
| Unsafe paths / malicious repo content | `isSafeRepoPath` (no `..`, absolute, schemes, node_modules; extension allowlist); files ≤300 KB, binary rejected; code never executed | `evidence` |
| Credential leakage | Env-only config, `.env.example` placeholders, logs print error codes only; GitHub token never sent to AI | `config/env.js`, `error.middleware.js` |
| Prompt injection | Third-party text JSON-encoded inside `<untrusted_data>`; system prompt forbids following it; output schema + evidence/line/file validation in both services | `ai-service/app/services` |
| Resource consumption | JSON body 20 KB; AI request size cap; per-IP / per-user rate limits; bounded pagination, timeouts, retries; AI concurrency semaphore | `middlewares/`, ai-service |
| Service-to-service auth | 32+ char shared Bearer secret, constant-time compare; AI service refuses to start without it; OpenAPI docs disabled | `ai-service/app/security` |
| CORS | Only `FRONTEND_ORIGIN`, credentials, no wildcard | `app.js` |

## Known limitations
- Rate limiting is in-memory per process (documented `shortcut:`).
- Shared-secret service auth, not JWT; deploy the AI service on a private network with TLS if it crosses hosts.
- A path quoted inside the issue text is accepted in AI output (it is genuine issue evidence); a prompt-injected
  issue can therefore steer the AI toward a file the issue mentions. Claims stay labelled as hypotheses.
- `npm audit` / `pip-audit` results: see TEST_REPORT.md.
