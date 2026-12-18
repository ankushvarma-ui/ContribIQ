# ContribIQ — working notes for Claude

Read first: `docs/TRACK.md` (status and next action), then `docs/DECISIONS.md` and `docs/ARCHITECTURE.md`.

## Stack constraints (do not change without approval)
- Frontend: React (JS only), Bootstrap 5, custom CSS, Axios (only via `frontend/src/api.js`), Vite. No TS, Tailwind, UI kits or router libraries.
- Backend: Node/Express ESM, `pg` Pool, zod, Octokit. No ORMs. Default exports for modules; SQL lives in `*.repository.js` (or in small route files) and is always parameterised.
- AI: `ai-service/` FastAPI + Pydantic, provider behind `app/providers/base.py`. No LangChain, embeddings, vector DBs, training or agents. The AI service never talks to the DB or GitHub.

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
