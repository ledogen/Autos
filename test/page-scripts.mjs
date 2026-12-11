// GATE: every inline <script> in the owner's hand-edited pages parses: the tracker (tools/dashboard/*.html)
// and the deep dives (.planning/dives/*.html).
//
// A single missing comma once shipped the Alpha Lanes tracker page dead ("connecting to the store…",
// 2026-11-01). That page family is gone (INFRA-11); QUAL-40 TEST-04 repointed the gate at what replaced it.
// Parse only — vm.Script compiles the code without running it, so the page's browser globals are never
// touched. A module script is checked by `node --check --input-type=module` (vm.Script cannot parse import).
import { readdirSync, readFileSync } from 'node:fs'
import { Script } from 'node:vm'
import { spawnSync } from 'node:child_process'

const DIRS = ['../tools/dashboard/', '../.planning/dives/'].map(d => new URL(d, import.meta.url))
let fails = 0, n = 0
for (const DIR of DIRS) for (const f of readdirSync(DIR).filter(f => f.endsWith('.html'))) {
  const html = readFileSync(new URL(f, DIR), 'utf8')
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)]
  scripts.forEach(([, attrs, code], i) => {
    n++
    try {
      if (/type="module"/.test(attrs)) {
        const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: code, encoding: 'utf8' })
        if (r.status) throw new Error(r.stderr.split('\n').find(l => l.includes('Error')) ?? r.stderr)
      } else new Script(code, { filename: `${f}#script${i}` })
      console.log(`[ ok ] ${f} script ${i}`)
    }
    catch (e) { fails++; console.log(`[FAIL] ${f} script ${i}  ${e.message}`) }
  })
}
if (!n) { console.log('[FAIL] no inline scripts found — the glob or the regex is wrong'); fails++ }
console.log(fails ? `${fails} FAILED` : `PASS (${n} scripts)`)
process.exit(fails ? 1 : 0)
