# ContribIQ

Evidence-based discovery of public GitHub issues you can contribute to. It provides deterministic skill
matching, public availability indicators, transparent and diversified ranking, source-linked evidence,
and an optional AI explanation that must cite that evidence.

```
frontend/    React 19 + Bootstrap 5 + Vite (hash router, Axios)
backend/     Node 24 + Express 5 + PostgreSQL (pg) + zod
ai-service/  Optional FastAPI + Pydantic: no AI (default), local Ollama, or opt-in Claude
docs/        PS, SRS, architecture, security, risks, API, database, tests, decisions, TRACK
```

New to the code? Start with [docs/CODE_GUIDE.md](docs/CODE_GUIDE.md): what each file does, the syntax and the built-in functions it uses.

## Run locally

Prerequisites: Node 24+, Python 3.12+, PostgreSQL 15+.

1. **Database**
   ```powershell
   psql -U postgres -c "CREATE USER contribiq WITH PASSWORD '<choose one>';" -c "CREATE DATABASE contribiq OWNER contribiq;"
   ```
2. **Backend**: copy `backend/.env.example` to `backend/.env` and fill in `DATABASE_URL`. A `GITHUB_TOKEN` is
   strongly recommended (fine-grained, public repositories, no permissions). Then:
   ```powershell
   cd backend; npm install; npm run migrate; npm run sync -- expressjs/express; npm run dev
   ```
   `npm run sync` with no arguments syncs the whole seed list. Unauthenticated, the 60 requests/hour limit
   allows only about 1–2 repositories per hour.
3. **Frontend**: `cd frontend; npm install; npm run dev`, then open http://localhost:5173.
4. **AI service (optional)**: copy `ai-service/.env.example` to `ai-service/.env` (the service reads this file itself), set `SERVICE_TOKEN` (the same value as
   `AI_SERVICE_TOKEN` in the backend) and choose `AI_PROVIDER`:
   - `none` (default): no AI; the app shows its rule-based investigation report.
   - `ollama`: a local model, e.g. `ollama pull qwen2.5-coder:7b`, then `OLLAMA_MODEL=qwen2.5-coder:7b`
     (optionally `OLLAMA_MODEL_DIGEST` from `ollama list`). `OLLAMA_URL` must be on this machine.
   - `claude`: cloud, opt-in. Needs `CLAUDE_APPROVED=1` plus credentials (`ant auth login`, or `ANTHROPIC_API_KEY`).
   `AI_DAILY_LIMIT` caps model calls per day. Then:
   ```powershell
   cd ai-service; python -m venv .venv; .venv\Scripts\pip install -r requirements.txt
   .venv\Scripts\uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8001
   ```
   Set `AI_SERVICE_URL=http://127.0.0.1:8001` in `backend/.env`.

GitHub sign-in is optional. Create a GitHub OAuth App with the callback URL
`http://localhost:4000/api/auth/github/callback` and set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.

## Tests
```powershell
cd backend; npm run lint; npm test
cd ai-service; .venv\Scripts\python -m pytest -q
cd frontend; npm run build
```

## Limits (MVP)
Availability and rankings are heuristics, not guarantees. AI output is optional, validated, and never presented
as verified. See `docs/TRACK.md` for open items.
