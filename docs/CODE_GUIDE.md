# ContribIQ code guide (for beginners)

This guide explains the whole codebase in plain words: what each part does, the syntax it uses, and the
built-in functions you will meet. Every example is copied from (or shortened from) the real files.

Contents
1. The big picture: three programs talking to each other
2. Where to start reading
3. JavaScript syntax used everywhere (frontend and backend)
4. Frontend: React + Bootstrap
5. Backend: Node.js + Express + PostgreSQL
6. AI service: Python + FastAPI
7. Glossary
8. How to run it

---

## 1. The big picture

ContribIQ is **three separate programs**. Each one runs in its own terminal.

```
 Browser                      Backend                          AI service (optional)
 frontend/  (React)  ──HTTP──► backend/  (Node + Express) ──HTTP──► ai-service/  (Python + FastAPI)
 port 5173                     port 4000                           port 8001
                                  │            │
                                  ▼            ▼
                            PostgreSQL     GitHub API
                            (database)     (api.github.com)
```

| Program | Language | Job |
|---|---|---|
| `frontend/` | JavaScript + React | The web pages you see. Asks the backend for data and shows it. |
| `backend/` | JavaScript + Node.js | The server. Checks every request, reads/writes the database, calls GitHub, calls the AI service. |
| `ai-service/` | Python | Optional. Takes one issue and its evidence, asks the configured model (none, local Ollama, or opt-in Claude) to explain it, checks the answer. |

**One request, end to end** (you open an issue page):
1. React page `IssueDetail.jsx` calls `api.issue(12)` in `frontend/src/api.js`.
2. That sends `GET /api/issues/12` to the backend.
3. Express finds the matching route in `backend/src/modules/issues/issues.routes.js`.
4. The route calls `getIssue(12)` in `backend/src/modules/issues/issues.repository.js`, which runs an SQL query.
5. The route sends JSON back. React stores it with `setState(...)` and the page redraws.

---

## 2. Where to start reading

Read in this order. Each step only needs the ones before it.

| # | File | Why |
|---|---|---|
| 1 | `backend/src/app.js` | The list of everything the server can do (all routes in one place). |
| 2 | `backend/src/modules/bookmarks/bookmarks.routes.js` | The simplest full route file: check input, run SQL, send JSON. |
| 3 | `backend/src/middlewares/` | Code that runs before every route (login check, errors...). |
| 4 | `backend/src/modules/availability/availability.js` | Pure logic, no database: easy to read and test. |
| 5 | `frontend/src/api.js` | How the browser talks to the backend. |
| 6 | `frontend/src/pages/Saved.jsx` | The simplest page. |
| 7 | `frontend/src/App.jsx` | Which page shows for which URL. |
| 8 | `ai-service/app/main.py` then `services/analysis_service.py` | The AI service. |

Skip on first reading: `modules/repositories/sync.service.js` (GitHub import), `modules/evidence/extract.js` (regular expressions),
`modules/recommendations/ranking.js` (scoring maths).

---

## 3. JavaScript syntax used everywhere

The frontend and backend are both JavaScript, so this section covers both.

### Variables and functions
```js
const MAX_ITEMS = 25;          // const: cannot be reassigned
let attempt = 0;               // let: can change later
function clip(s, n = 1500) {}  // normal function; n has a default value
const double = (x) => x * 2;   // arrow function: a short way to write a function
```

### Strings
```js
`Issue #${issue.number}: ${issue.title}`   // template literal: backticks + ${...} insert values
```

### Objects and arrays
```js
const user = { id: 1, login: 'amy' };        // object
const { id, login } = user;                   // destructuring: take fields out into variables
const [a, b] = route.parts;                   // same for arrays (first and second item)
const copy = { ...issue, state: 'closed' };   // spread: copy all fields, then override one
items.push(...res.data);                      // spread an array into separate arguments
```

### Safe access to things that may be missing
```js
issue.body?.trim()        // ?.  "optional chaining": if body is null/undefined, stop and give undefined
profile?.skills ?? []     // ??  "nullish coalescing": if the left side is null/undefined, use the right side
a || b                    // ||  use b if a is falsy (also false, 0, '')
```

### Conditions
```js
if (!issue) throw new AppError(404, 'ISSUE_NOT_FOUND', 'Issue not found');
const label = saved ? 'Saved ✓' : 'Save issue';   // ternary: condition ? ifTrue : ifFalse
```

### Waiting for slow things: async / await
Calling the database, GitHub or the backend takes time. These calls return a **Promise** (a value that arrives later).
```js
async function loadIssue(id) {           // async: this function can wait
  const issue = await getIssue(id);      // await: pause here until the answer arrives
  return issue;
}
```

### Errors: try / catch / throw
```js
try {
  const raw = await requestAnalysis(pkg);
} catch (err) {                          // runs if anything inside try throws
  if (!(err instanceof AiError)) throw err;   // not our expected error? pass it on
}
```

### Classes (used only for error types)
```js
export class AppError extends Error {    // a new kind of Error with extra fields
  constructor(status, code, message) {
    super(message);                      // call the parent (Error) constructor
    this.status = status;
  }
}
```

### Modules: import / export
Each file is a module. It shares things with `export` and uses other files with `import`.
```js
export function getIssue(id) {}                        // named export
export default router;                                 // default export (one per file)
import { getIssue, presentIssue } from '../issues/issues.repository.js';  // import named exports
import router from './modules/issues/issues.routes.js';                   // import the default export
import * as issues from '../issues/issues.repository.js';               // everything, used as issues.getIssue()
```

### Array built-ins (used all over)
| Method | What it does | Example |
|---|---|---|
| `map` | make a new array by changing each item | `rows.map((r) => presentIssue(r))` |
| `filter` | keep the items that pass a test | `list.filter((i) => !i.pull_request)` |
| `some` | true if at least one item passes | `items.some((x) => x.issue_id === id)` |
| `find` / `findIndex` | first matching item / its position | `lines.findIndex(...)` |
| `includes` | is this value in the array/string? | `['GET','HEAD'].includes(req.method)` |
| `slice` | a part of an array or string | `title.slice(0, 300)` |
| `join` / `split` | array → string / string → array | `skills.join(',')`, `'a,b'.split(',')` |
| `push` | add to the end | `items.push(x)` |
| `entries` | `[index, item]` pairs, for loops | `for (const [i, x] of list.entries())` |
| `Array.from` | build an array | `Array.from({ length: 3 }, (_, i) => i)` → `[0,1,2]` |

### Other built-ins
| Built-in | What it does |
|---|---|
| `JSON.stringify(obj)` / `JSON.parse(text)` | object → text / text → object |
| `new Set(list)` | a list with no duplicates; `set.has(x)` checks membership |
| `new Map()` | a dictionary: `map.set(k, v)`, `map.get(k)` |
| `Object.entries(obj)` / `Object.fromEntries(pairs)` | object ↔ list of `[key, value]` pairs |
| `new Date(iso)`, `Date.now()` | dates; `Date.now()` is milliseconds since 1970 |
| `Math.min / max / round / floor` | maths |
| `Number(x)`, `String(x)`, `Boolean(x)` | convert types |
| `/regex/.test(text)`, `text.match(/re/g)` | regular expressions: pattern matching on text |
| `fetch(url, options)` | send an HTTP request (built into browsers and Node.js) |
| `AbortSignal.timeout(ms)` | give up on a `fetch` after `ms` milliseconds |
| `new URL(...)`, `new URLSearchParams(...)` | build/parse web addresses and `?a=1&b=2` parts safely |
| `encodeURIComponent(s)` | make text safe to put inside a URL |

---

## 4. Frontend: React + Bootstrap (`frontend/src`)

### Files
| File | Job |
|---|---|
| `main.jsx` | Starts React and loads Bootstrap CSS + `styles.css`. |
| `App.jsx` | The menu bar, plus "which page for which URL" (the router). Holds shared state. |
| `api.js` | **Every** backend call, through one Axios instance. Pages never call Axios or `fetch` themselves. |
| `state.js` | Small helpers: hash router, shared context, theme, saved skills, `timeAgo`. |
| `styles.css` | Our own CSS on top of Bootstrap (colours for availability badges, skeletons...). |
| `components/` | Reusable pieces: `IssueCard`, `SkillPicker`, `EvidenceList`, `ui.jsx` (badges, alerts). |
| `pages/` | One file per screen: Landing, SignIn, ProfileForm, Dashboard, Search, IssueDetail, Report, Saved, Privacy. |

### JSX: HTML inside JavaScript
A React **component** is a function that returns what to show.
```jsx
export function ErrorAlert({ message, onRetry }) {      // { message, onRetry } = the "props" (inputs)
  if (!message) return null;                            // show nothing
  return (
    <div className="alert alert-danger" role="alert">   {/* className, not class */}
      <span>{message}</span>                            {/* {...} inserts a JS value */}
      {onRetry && <button onClick={onRetry}>Retry</button>}   {/* && = show only if onRetry exists */}
    </div>
  );
}
// Used like an HTML tag:  <ErrorAlert message={state.error} onRetry={load} />
```
Lists: `{items.map((b) => <li key={b.issue_id}>{b.title}</li>)}`. Each item needs a unique `key`.

Security note: React shows `{text}` as plain text, never as HTML, so text from GitHub issues cannot run code.

### React hooks (built-in functions whose names start with `use`)
| Hook | What it does | Example in the code |
|---|---|---|
| `useState` | a value that redraws the page when it changes | `const [saved, setSaved] = useState(false);` then `setSaved(true)` |
| `useEffect` | run code after the page shows (e.g. load data); re-run when the listed values change | `useEffect(() => { load(); }, [load]);` |
| `useCallback` | keep the same function between redraws (so `useEffect` doesn't loop) | `const load = useCallback(async () => {...}, [id]);` |
| `useMemo` | keep a computed value until its inputs change | the shared context object in `App.jsx` |
| `createContext` / `useContext` | share data with all pages without passing props down | `AppContext` in `state.js`; pages call `useApp()` |

Our own hooks (in `state.js`): `useRoute()` (current URL), `useTheme()` (light/dark), `useApp()` (shared data).

### The usual page pattern
```jsx
export default function Saved() {
  const [state, setState] = useState({ loading: true, items: [], error: null });

  const load = useCallback(async () => {
    try { setState({ loading: false, items: (await api.bookmarks()).items, error: null }); }
    catch (err) { setState({ loading: false, items: [], error: errorMessage(err) }); }
  }, []);

  useEffect(() => { load(); }, [load]);        // load once when the page opens

  if (state.loading) return <SkeletonList />;  // 1. loading
  if (state.error) return <ErrorAlert message={state.error} onRetry={load} />;   // 2. error
  return ( ...list of items... );              // 3. data
}
```

### Routing without a library
URLs look like `http://localhost:5173/#/issue/12`. The part after `#` is read by `parseHash()` in `state.js`,
and `App.jsx` picks the page with plain `if / else if`. `navigate('/search')` changes the page.

### Browser built-ins used
| Built-in | Where | What |
|---|---|---|
| `window.location.hash` + `hashchange` event | `state.js` | read the URL after `#`, notice when it changes |
| `localStorage.getItem / setItem` | `state.js` | remember theme and chosen skills in the browser (no passwords or tokens are stored) |
| `matchMedia('(prefers-color-scheme: dark)')` | `state.js` | does the computer use dark mode? |
| `crypto.getRandomValues` | `state.js` | random visitor id |
| `document.getElementById(...).scrollIntoView()` | `IssueDetail.jsx` | jump to an evidence item |
| `axios.create({ baseURL: '/api' })` | `api.js` | talk to the backend (library, not built in) |

### Bootstrap
Bootstrap is a CSS library: you style things by adding class names, no CSS needed.
`container`, `row`, `col-lg-8` (layout grid) · `btn btn-primary` (buttons) · `alert alert-danger` (messages) ·
`badge` · `card` · `form-control`, `form-select` (inputs) · `d-flex gap-2` (flexbox) · `mb-3`, `py-4` (margin/padding) ·
`text-body-secondary` (grey text). Dark mode: `data-bs-theme="dark"` on `<html>` (set in `useTheme`).

---

## 5. Backend: Node.js + Express + PostgreSQL (`backend/`)

### Files
| File | Job |
|---|---|
| `server.js` | Starts the server on port 4000. |
| `src/app.js` | Builds the Express app: middleware first, then all routes. |
| `src/config/env.js` | Reads `.env` settings and checks them with zod. |
| `src/config/database.js` | The database connection (`pool`), `query()` and `withTransaction()`. |
| `src/middlewares/*.middleware.js` | Runs before routes: security headers, CORS, cookies, login, CSRF, rate limit, input checks, errors. |
| `src/integrations/github/client.js` | Calls `api.github.com` through Octokit (`@octokit/core`), with timeouts, retries, rate limits + the expected shapes of GitHub data. |
| `src/integrations/ai/aiClient.js` | Calls the Python AI service. |
| `src/config/taxonomy.js` | The list of skills (React, Express, PostgreSQL...). |
| `src/modules/<area>/` | One folder per feature: `auth`, `users`, `skills`, `repositories`, `issues`, `availability`, `recommendations`, `evidence`, `analysis`, `bookmarks`, `feedback`. Inside: `*.routes.js` (URLs), `*.repository.js` / `*.service.js` (SQL and GitHub work) and plain files such as `matching.js`, `availability.js`, `ranking.js` (**pure functions**, no database or network, easiest to test). |
| `src/utils/AppError.js` | The error type for expected problems (bad input, not found). |
| `migrations/*.sql` | Create and extend the database tables (001 tables, 002 skill graph, 003 AI report cache). |
| `scripts/` | Command-line jobs: `migrate.js` (create tables), `sync.js` (import from GitHub). |
| `tests/` | Automated tests (Vitest). |

### Express in 5 lines
```js
const router = Router();
router.get('/:id', validate({ params: idParam }), async (req, res) => {   // URL /api/issues/12
  const issue = await getIssue(req.valid.params.id);   // req = the incoming request
  res.json({ issue });                                 // res = the answer we send
});
```
- `router.get / post / put / delete(path, ...functions)`: the functions run left to right.
- `:id` in the path is a parameter: `/api/issues/12` → `req.params.id === '12'`.
- `req.query` = the `?a=1` part · `req.body` = JSON sent by the browser · `req.cookies` = cookies · `req.user` = signed-in user (set by `loadSession`).
- `res.json(obj)` send JSON · `res.status(204).end()` send "OK, nothing to return" · `res.cookie(...)` set a cookie · `res.redirect(url)`.
- `app.use(fn)` runs `fn` for every request.

### Middleware
A middleware is a function `(req, res, next) => {}`. It either finishes the request or calls `next()` to continue.
```js
export function requireAuth(req, res, next) {
  if (!req.user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required');  // stop here
  next();                                                                         // continue
}
```
If anything throws, Express skips to `errorHandler` (last in `app.js`), which turns the error into a safe JSON message.

### Checking input with zod
Never trust what the browser sends. zod describes what a valid value looks like:
```js
const body = z.object({
  issueId: z.number().int().positive(),
  kind: z.enum(['irrelevant_recommendation', 'other']),
  comment: z.string().max(1000).optional(),
}).strict();                       // .strict(): extra unknown fields are an error
const result = body.safeParse(req.body);   // { success: true, data } or { success: false, error }
```
`validate({ body })` in `middlewares/` does this for you and puts the clean values in `req.valid.body`.
Other zod words you'll see: `.default(x)`, `.nullable()`, `.transform(fn)` (change the value), `.refine(fn)` (custom check),
`.pipe(...)` (check again after transform), `.loose()` (allow extra fields), `z.coerce.number()` (turn `"12"` into `12`).

### Database: SQL with pg
```js
const { rows } = await query('SELECT * FROM bookmarks WHERE user_id=$1', [req.user.id]);
```
- `$1, $2...` are **placeholders**. The values go separately in the array. Never glue user text into SQL: that's how SQL injection happens.
- `rows` is an array of objects, one per row. `rowCount` = how many rows changed.
- `withTransaction(async (c) => {...})`: everything inside either all succeeds or is all undone.
- SQL words used: `INSERT ... ON CONFLICT DO UPDATE` (insert or update if it exists = "upsert"), `RETURNING` (give back the saved row), `JOIN`, `ANY($1::text[])` (value is in this list), `websearch_to_tsquery` (full-text search).

### Node.js built-ins
| Built-in | Where | What |
|---|---|---|
| `createHash('sha256')` (`node:crypto`) | `middlewares/` | store only a fingerprint (hash) of the session id, never the id itself |
| `randomBytes(32)` | `modules/auth/auth.routes.js` | unguessable session ids and OAuth state |
| `timingSafeEqual` | `modules/auth/auth.routes.js` | compare secrets without leaking timing |
| `Buffer.from(text, 'base64')` | `modules/repositories/sync.service.js`, `evidence.js` | GitHub sends file contents in base64; this decodes them |
| `process.env` | `config/env.js` | settings from `.env` |
| `readFile`, `readdir` (`node:fs/promises`) | `scripts/migrate.js` | read the SQL files |
| `setTimeout` inside `new Promise` (`sleep`) | `integrations/github/client.js` | wait before retrying |

### Login (simple version)
1. "Sign in" → `/api/auth/github/login` → redirect to GitHub.
2. GitHub sends the user back to `/api/auth/github/callback?code=...`.
3. The backend swaps the code for the user's GitHub name and **throws the GitHub token away**.
4. It creates a random session id, saves its hash in the `sessions` table, and puts the id in an HttpOnly cookie (JavaScript cannot read it).
5. On every request, `loadSession` looks up the cookie and sets `req.user`.

---

## 6. AI service: Python + FastAPI (`ai-service/app`)

### Files
| File | Job |
|---|---|
| `config.py` | Reads settings from `ai-service/.env` and the shell. Refuses to start without a 32+ character `SERVICE_TOKEN`, with an unknown `AI_PROVIDER`, with Claude but no `CLAUDE_APPROVED=1`, or with an Ollama URL that is not this machine. |
| `schemas/request.py`, `schemas/response.py` | Pydantic classes: the request from the backend; the report the model must produce and the checked report sent back. |
| `providers/base.py` | `ProviderError` and what a provider must offer (`name`, `generate_report`). |
| `providers/ollama_provider.py` | Local Ollama model over HTTPX, answer forced into the `LlmReport` JSON schema. |
| `providers/claude_provider.py` | `ClaudeProvider`: Claude with the official `anthropic` library (opt-in only). |
| `services/issue_explainer.py` | The fixed prompt and `PROMPT_VERSION`. |
| `services/evidence_validator.py` | `validate_report`: rejects answers citing evidence, lines or files that were not sent. |
| `services/analysis_service.py` | Daily limit, max requests at once, timeout. |
| `security/` | Shared-secret check and request size limit. |
| `routes/health.py`, `routes/analysis.py` | `/health`, `/ready`, `POST /internal/v1/analyze`. |
| `main.py` | Builds the app and picks exactly one provider (never a fallback). |

### Python syntax used
```python
import os                                  # use a built-in module
from app.schemas import AnalysisRequest    # import one name from our own file

def build_user_prompt(req: AnalysisRequest) -> str:   # ": AnalysisRequest" and "-> str" are type hints (documentation only)
    return f"<untrusted_data>\n{data}\n</untrusted_data>"   # f-string: like JS `${...}`

async def analyze(self, req):              # async/await: same idea as JavaScript
    raw = await self.provider.generate_report(...)

class ReportRejected(Exception):           # a new error type
    """Docstring: a description of the class."""

raise ReportRejected("claim cites evidence that was not supplied")   # throw an error
try: ...
except ProviderError as e: ...             # catch an error
raise ProviderError("timed out") from e    # new error that remembers the original

by_id = {e.id: e for e in req.evidence}               # dict comprehension: build a dictionary in one line
paths = [e.path for e in req.evidence if e.path]       # list comprehension: build a list in one line
if any(i not in by_id for i in c.evidence_ids): ...    # any(): true if at least one item passes
value: str | None = None                               # "str or None"
```
Indentation (spaces at the start of a line) **is** the syntax in Python: it marks what is inside an `if`, `for` or function.

### Decorators: the `@` lines
`@something` above a function or class wraps it with extra behaviour.
```python
@dataclass(frozen=True)        # makes a simple settings class; frozen = cannot be changed later
class Settings: ...

@app.get("/health")            # FastAPI: "call this function for GET /health"
async def health():
    return {"status": "ok"}    # a dict is sent back as JSON automatically
```

### Pydantic: checked data classes
```python
class EvidenceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")      # unknown fields are an error
    id: str = Field(pattern=r"^E\d{1,3}$")         # must look like E1, E25...
    kind: Literal["issue_description", "source_snippet"]   # only these values
    path: Optional[str] = Field(default=None, max_length=200)
```
FastAPI checks every request against these classes for you and rejects bad input with status 422.
`Model.model_validate(dict)` checks a dict · `obj.model_dump()` turns it back into a dict.

### FastAPI pieces in `main.py` and `routes/`
| Piece | What |
|---|---|
| `create_app()` | builds the app (a "factory", so tests can build one with a fake provider) |
| `@app.post("/internal/v1/analyze", dependencies=[Depends(require_service_token)])` | run `require_service_token` first; it rejects calls without the secret |
| `Header()` | read a request header (here `Authorization`) |
| `HTTPException(status_code=503)` | stop and answer with that status |
| `@app.middleware("http")` | runs for every request (here: reject bodies that are too big) |
| `@app.exception_handler(...)` | turns unexpected errors into a safe message |

### Python built-ins used
| Built-in | What |
|---|---|
| `os.environ.get("KEY", "default")` | read a setting |
| `pathlib.Path` | file paths; `.is_file()`, `.read_text()` |
| `json.dumps(obj)` | object → JSON text |
| `re.compile(pattern)`, `.finditer(text)` | regular expressions |
| `hmac.compare_digest(a, b)` | compare secrets safely (same time for every input) |
| `asyncio.Semaphore(n)` | allow at most `n` analyses at once |
| `asyncio.wait_for(task, timeout=...)` | give up after a time limit |
| `int()`, `float()`, `len()`, `any()` | convert types, length, "is any true" |

### The model calls (`providers/`)
Ollama: `POST /api/chat` with `format=LlmReport.model_json_schema()` makes the local model answer in the `LlmReport` shape.
Claude: `client.messages.parse(..., output_format=LlmReport)` does the same. Either way `evidence_validator.py` then
checks every claim cites evidence that was really sent.

---

## 7. Glossary
| Word | Meaning |
|---|---|
| API | A set of URLs a program answers, usually with JSON. |
| JSON | Text format for data: `{"id": 1, "tags": ["a"]}`. |
| HTTP status | Number in every answer: 200 OK, 201 created, 204 OK/no content, 400 bad input, 401 not signed in, 403 forbidden, 404 not found, 413 too big, 422 rejected, 429 too many requests, 500 server bug, 503 temporarily unavailable. |
| Route | One URL + method (`GET /api/bookmarks`) and the code that answers it. |
| Middleware | Code that runs before routes, for every request. |
| Promise / async / await | A way to wait for slow work without freezing the program. |
| Environment variable / `.env` | Settings and secrets kept outside the code. |
| Hash | A one-way fingerprint of text; you cannot get the text back. |
| CORS | Browser rule: which websites may call our API. |
| CSRF | An attack where another site makes your browser send a request; blocked by checking the `Origin` header. |
| Rate limit | Max number of requests per minute/hour. |
| Upsert | Insert a row, or update it if it already exists. |
| Transaction | A group of database changes that all happen, or none do. |
| Component / props / state | React: a piece of UI / its inputs / its own changing data. |

---

## 8. How to run it
Three terminals (see README.md for details):
```powershell
cd backend; npm run dev          # http://localhost:4000  (needs DATABASE_URL in backend/.env)
cd frontend; npm run dev         # http://localhost:5173  (open this in the browser)
cd ai-service; .venv\Scripts\uvicorn --factory app.main:create_app --host 127.0.0.1 --port 8001   # optional
```
Tests: `cd backend; npm test` · `cd ai-service; .venv\Scripts\python -m pytest -q`
