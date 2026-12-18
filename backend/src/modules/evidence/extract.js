// Deterministic evidence extraction from issue text: regexes and exact identifiers only.
const EXT = '(?:js|mjs|cjs|jsx|ts|tsx|json|md|css|html)';
const FILE_RE = new RegExp(`(?<![\\w/.:@-])((?:\\.\\/)?(?:[\\w@.-]+\\/)*[\\w.-]+\\.${EXT})(?::(\\d{1,6}))?(?::\\d{1,6})?(?![\\w])`, 'g');
// Line-scoped patterns (applied per line, lines capped) to avoid catastrophic backtracking on hostile issue bodies.
const STACK_RE = /^[ \t]*at[ \t]+(?:([^()\n]+?)[ \t]+\()?([^()\s]+):(\d+):(\d+)\)?[ \t]*$/;
const ERROR_RE = /\b(?:[A-Z]\w{0,40}Error|ERR_[A-Z_]{1,40})\b[: ]/;
const MAX_TEXT = 20000;
const MAX_LINE = 500;
const IDENT_RE = /`([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?:\(\))?`/g;
const CODE_RE = /```[\w-]*\n([\s\S]*?)```/g;
const ALLOWED_EXT = new RegExp(`\\.${EXT}$`);

export const clip = (s, n = 1500) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Repository-relative, no traversal, no absolute/URL forms, allowlisted extension. */
export function isSafeRepoPath(p) {
  if (typeof p !== 'string' || p.length === 0 || p.length > 200) return false;
  if (p.startsWith('/') || p.includes('\\') || p.includes('//') || /^[a-z]+:/i.test(p)) return false;
  if (p.split('/').some((seg) => seg === '..' || seg === '.' || seg === '')) return false;
  if (p.includes('node_modules/')) return false;
  return /^[\w@.\-/]+$/.test(p) && ALLOWED_EXT.test(p);
}

export function extractFromIssue({ title = '', body = '' }) {
  const text = (body || '').slice(0, MAX_TEXT);
  const lines = text.split('\n').filter((l) => l.length <= MAX_LINE);
  const files = new Map(); // path -> line (from stack frames / path:line)
  const stackFrames = [];
  for (const l of lines) {
    const m = STACK_RE.exec(l);
    if (!m) continue;
    stackFrames.push({ fn: m[1]?.trim() ?? null, file: m[2], line: Number(m[3]) });
    const rel = m[2].replace(/^(?:file:\/\/)?.*?\/(?=(?:src|lib|test|tests|packages)\/)/, '');
    if (isSafeRepoPath(rel) && !files.has(rel)) files.set(rel, Number(m[3]));
  }
  for (const m of lines.join('\n').matchAll(FILE_RE)) {
    const p = m[1].replace(/^\.\//, '');
    if (!p.includes('/') && !/^(?:index|package)\./.test(p)) continue; // bare names like "foo.js" are too ambiguous
    if (isSafeRepoPath(p) && !files.has(p)) files.set(p, m[2] ? Number(m[2]) : null);
  }
  const errors = [...new Set(lines.filter((l) => ERROR_RE.test(l) && !STACK_RE.test(l)).map((l) => l.trim()))].slice(0, 5);
  const identifiers = [...new Set([...`${title}\n${lines.join('\n')}`.matchAll(IDENT_RE)].map((m) => m[1]))]
    .filter((id) => id.length >= 3 && id.length <= 80).slice(0, 10);
  // shortcut: CODE_RE is lazy and anchored on ``` fences; text is capped at MAX_TEXT so worst case stays bounded.
  const codeBlocks = [...text.matchAll(CODE_RE)].map((m) => m[1].trim()).filter(Boolean).slice(0, 3);
  return {
    files: [...files.entries()].slice(0, 5).map(([path, line]) => ({ path, line })),
    stackFrames: stackFrames.slice(0, 10),
    errors,
    identifiers,
    codeBlocks,
  };
}

/** Find the most relevant line window in a source file for a given anchor line or identifiers. */
export function snippetWindow(source, { line, identifiers = [] }, radius = 8) {
  const lines = source.split('\n');
  let center = line && line <= lines.length ? line : null;
  if (!center) {
    for (const id of identifiers) {
      const last = id.split('.').pop();
      const idx = lines.findIndex((l) => new RegExp(`\\b${last.replace(/[$]/g, '\\$')}\\b`).test(l));
      if (idx >= 0) { center = idx + 1; break; }
    }
  }
  if (!center) return null;
  const start = Math.max(1, center - radius);
  const end = Math.min(lines.length, center + radius);
  return { line_start: start, line_end: end, excerpt: lines.slice(start - 1, end).join('\n') };
}
