// INFRA-23 / DEC-754: the public repo must not carry the owner's host name, home path, private tracker repo or
// claude.ai page links. Greps the content of every tracked text file; fails with file:line.
// Private values belong in the git-ignored .planning/local.json / .planning/local-links.md (tools/tracker-dir.mjs).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PATTERNS = [/m4air/, /\.ts\.net/, /\/Users\/ledogen/, /ledorepo/, /github\.com[:/]ledogen/, /claude\.ai\/(artifact|code)/];
// Files that must name the patterns to describe them.
const ALLOW = new Set(['test/privacy-scrub.mjs', '.planning/todos/pending/infra-23-privacy-scrub-main.md']);
const ALLOW_PREFIX = ['.planning/decisions/dec-754-'];

const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);
const bad = [];
for (const f of files) {
  if (ALLOW.has(f) || ALLOW_PREFIX.some(p => f.startsWith(p))) continue;
  let buf; try { buf = readFileSync(resolve(ROOT, f)); } catch { continue; }
  // Binary (.glb, images): Blender writes the source path into embedded PNG tEXt chunks, so the home path is checked here too.
  if (buf.subarray(0, 8000).includes(0)) { if (/\/Users\/ledogen/.test(buf.toString('latin1'))) bad.push(`${f}  home path in binary (PNG tEXt?)`); continue; }
  buf.toString('utf8').split('\n').forEach((line, i) => {
    for (const re of PATTERNS) if (re.test(line)) bad.push(`${f}:${i + 1}  ${re}`);
  });
}
if (bad.length) { console.error(bad.slice(0, 60).join('\n') + (bad.length > 60 ? `\n… ${bad.length - 60} more` : '')); console.log(`FAIL ${bad.length} private-detail hit(s)`); process.exit(1); }
console.log(`PASS privacy-scrub: ${files.length} tracked files clean`);
