// The ONE place that knows where the private tracker folder lives (INFRA-23, DEC-753).
// Order: $TRACKER_DIR, else `trackerDir` in the git-ignored `.planning/local.json` of the MAIN checkout
// (found through the git common dir, so every lane worktree reads the same file). `node tools/tracker-dir.mjs`
// prints it, for shell scripts: D=${TRACKER_DIR:-$(node tools/tracker-dir.mjs)}.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function trackerDir() {
  if (process.env.TRACKER_DIR) return process.env.TRACKER_DIR;
  const here = dirname(fileURLToPath(import.meta.url));
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here, encoding: 'utf8' }).trim();
  try { return JSON.parse(readFileSync(resolve(common, '..', '.planning', 'local.json'), 'utf8')).trackerDir; }
  catch { throw new Error('set TRACKER_DIR or "trackerDir" in .planning/local.json (git-ignored, main checkout)'); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(trackerDir());
