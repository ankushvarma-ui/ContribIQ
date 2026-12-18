// Syntax check for every .js file (node --check). No linter dependency needed for an MVP.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const roots = ['server.js', 'src', 'scripts', 'tests'];
const files = [];
const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).forEach((f) => walk(join(p, f))) : p.endsWith('.js') && files.push(p));
roots.forEach(walk);
let failed = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { failed++; console.error(String(e.stderr)); }
}
console.log(`${files.length - failed}/${files.length} files OK`);
process.exitCode = failed ? 1 : 0;
