# Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Express 5 + native `pg`, zod v4, Octokit; helmet + cookie-parser only extra deps | Required stack; helmet = vetted security headers; cookie-parser = signed-free cookie parsing |
| D2 | No dotenv: `node --env-file-if-exists` (Node 24) | One less dependency |
| D3 | No React Router: 20-line hash router | Stack restriction; hash routing needs no server config |
| D4 | No linter dependency: `npm run lint` = `node --check` over all files | Minimal tooling for MVP |
| D5 | Ollama removed (user request, 2026-12-16); single provider adapter via the official `anthropic` SDK, model `claude-opus-5-5`, Pydantic structured output, server-side refusal fallback enabled (`ANTHROPIC_REFUSAL_FALLBACK=0` to turn off) | Replaceable `LlmProvider` interface kept; `LLM_PROVIDER=none` runs without AI |
| D6 | Service auth = shared Bearer secret, not JWT | Single private caller; constant-time compare; simpler than issuing JWTs |
| D7 | Validation of AI output in **both** FastAPI and Express | Defence in depth; Express trusts no external service |
| D8 | Any invalid reference rejects the whole report | Simpler and safer than partial pruning |
| D9 | Sync is a manual CLI (`npm run sync`), no scheduler | Spec: no unnecessary recurring jobs |
| D10 | Timelines fetched for 25 most recent issues per repo; others `unknown` until viewed | Rate-limit budget |
| D11 | Anonymous exposures not recorded | Client-supplied seeds could inflate congestion |
| D12 | Vite dev proxy for `/api` | Keeps the session cookie first-party, no CORS in dev |
