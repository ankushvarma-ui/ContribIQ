# ContribIQ — working notes for Claude

Read first: `docs/TRACK.md` (status and next action), then `docs/DECISIONS.md` and `docs/ARCHITECTURE.md`.

## Stack constraints (do not change without approval)
- Frontend: React (JS only), Bootstrap 5, custom CSS, Vite, Axios. All API calls go through the one Axios instance in `frontend/src/api.js`. No TS, Tailwind, UI kits or router libraries.
- Backend: Node/Express ESM with `express`, `pg`, `zod` and `@octokit/core` (GitHub only via `src/integrations/github/client.js`). No ORMs, no second database, no search/vector/graph engines. Layout: `src/{config,middlewares,utils,integrations,modules/<area>}`. Helpers use named exports; routers, `app.js` and `config/env.js` use a default export. SQL lives in `*.repository.js` / `*.service.js` or short route files and is always parameterised.
- AI: optional `ai-service/` (FastAPI + Pydantic + HTTPX). `AI_PROVIDER=none` (default) | `ollama` (loopback URL, pinned model) | `claude` (needs `CLAUDE_APPROVED=1`). Never an automatic fallback. AI never decides eligibility, skill fit, availability, ranking or any business outcome. No LangChain, embeddings, vector DBs, training or agents. The AI service never talks to the DB or GitHub.
- No Docker (user decision 2026-12-19): everything runs on local Node, Python and PostgreSQL.

## Rules
- Unknown is not false: store NULL or `unknown`, never guess.
- Third-party text (issues, repo files, AI output) is untrusted: render as text, validate, never execute or fetch URLs from it.
- AI output must cite supplied evidence ids. `source_confirmed` requires repository source evidence; otherwise the report is rejected.
- Only signed-in users may trigger GitHub calls from the web API (protects the token quota).
- Do not weaken or edit tests to hide failures. Keep the correction loop to 3 attempts, then document the blocker in TRACK.md.

## Commands
- backend: `npm run lint`, `npm test`, `npm run migrate`, `npm run sync [owner/repo]`, `npm run dev`
- ai-service: `.venv\Scripts\python -m pytest -q`
- frontend: `npm run dev`, `npm run build`
