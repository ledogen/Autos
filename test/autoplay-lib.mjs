// test/autoplay-lib.mjs — FEAT-400: the autoplay harness's own self-checks (test/lib/), run as one gate: a decision that breaks costs an hour's capture otherwise.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check, done } from './lib/check.mjs'

for (const f of ['playtest', 'autoplay-needs', 'autoplay-jobs', 'autoplay-halt', 'autoplay-rec']) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`lib/${f}.mjs`, import.meta.url))], { encoding: 'utf8' })
  check(`test/lib/${f}.mjs self-check${r.status ? `: ${(r.stdout + r.stderr).slice(0, 1500)}` : ''}`, r.status === 0 && /PASS/.test(r.stdout))
}
{ const r = spawnSync(process.execPath, ['--check', fileURLToPath(new URL('autoplay.mjs', import.meta.url))], { encoding: 'utf8' })
  check(`test/autoplay.mjs parses ${r.stderr.slice(0, 300)}`, r.status === 0) }
done('autoplay-lib')
