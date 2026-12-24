// test/autoplay-lib.mjs — FEAT-400: the autoplay harness's own self-checks (test/lib/), run as one gate: a decision that breaks costs an hour's capture otherwise.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { check, done } from './lib/check.mjs'

for (const f of ['playtest', 'autoplay-needs', 'autoplay-jobs', 'autoplay-halt', 'autoplay-rec', 'lows']) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`lib/${f}.mjs`, import.meta.url))], { encoding: 'utf8' })
  check(`test/lib/${f}.mjs self-check${r.status ? `: ${(r.stdout + r.stderr).slice(0, 1500)}` : ''}`, r.status === 0 && /PASS/.test(r.stdout))
}
{ const r = spawnSync(process.execPath, ['--check', fileURLToPath(new URL('autoplay.mjs', import.meta.url))], { encoding: 'utf8' })
  check(`test/autoplay.mjs parses ${r.stderr.slice(0, 300)}`, r.status === 0) }
{ const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), h = readFileSync(new URL('autoplay.mjs', import.meta.url), 'utf8')
  check('the camp ids the tutorial walk keys on are in index.html', ['camp-vibe', 'camp-row', 'camp-icon', 'cp-make', 'cp-break', 'mp-accept'].every(id => h.includes(`'${id}'`) && page.includes(`id="${id}"`)))
  check('a camp row that does not apply hides its box (12-22: "make camp" stood over the shop\'s prompt)', /#camp-row\[style\*="none"\] #camp-prompt \{ display: none !important; \}/.test(page)) }
done('autoplay-lib')
