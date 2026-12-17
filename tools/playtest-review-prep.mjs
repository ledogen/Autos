// tools/playtest-review-prep.mjs — DEC-727 / FEAT-400: make the playtest review mechanical.
//
//   node tools/playtest-review-prep.mjs <package> [--scratch=<dir>] [--previous=<older SYNTHESIS.md>]
//       copies the persona-visible part of the package (frames/, timeline.jsonl, store.md) into <scratch>/pkg, makes
//       <scratch>/pkg/reports/, renders the prompts into <scratch>/prompts/<id>.md (sim, sandbox,
//       synthesis) and prints one JSON line: { scratch, pkg, prompts: {id: path}, out }. The synthesis writes <package>/SYNTHESIS.md.
//   node tools/playtest-review-prep.mjs <package> --collect=<scratch>
//       copies <scratch>/pkg/reports/*.md back into <package>/reports/ (after the readers are done).
//   node tools/playtest-review-prep.mjs --check        pure-node self-check.
// <package> is a wip/playtest/<stamp>/ folder; its _withheld/ never goes into the scratch copy. Template files: test/playtest-review/.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const T = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'playtest-review')
const tpl = n => readFileSync(join(T, n), 'utf8')
const fill = (s, m) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!(k in m)) throw new Error('unfilled {{' + k + '}}'); return m[k] })

export function prep(pkgIn, { scratch, previous } = {}) {
  const src = resolve(pkgIn)
  for (const f of ['frames', 'timeline.jsonl', 'store.md']) if (!existsSync(join(src, f))) throw new Error(`${src}: no ${f}`)
  scratch = resolve(scratch || mkdtempSync(join(tmpdir(), 'playtest-review-')))
  const pkg = join(scratch, 'pkg'), pdir = join(scratch, 'prompts')
  rmSync(pkg, { recursive: true, force: true })
  mkdirSync(join(pkg, 'reports'), { recursive: true }); mkdirSync(pdir, { recursive: true })
  for (const f of ['frames', 'timeline.jsonl', 'store.md']) cpSync(join(src, f), join(pkg, f), { recursive: true })
  const personas = JSON.parse(tpl('personas.json')), prompts = {}
  for (const p of personas) {
    const s10 = p.recommend ? `10. One paragraph: what this game would need for ${p.recommend} to recommend it to a friend.` : ''
    prompts[p.id] = join(pdir, p.id + '.md')
    writeFileSync(prompts[p.id], fill(tpl('reader.md'), { PKG: pkg, PERSONA: p.who, REPORT: p.report, SECTION10: s10 }).replace('\n\nBe honest', '\nBe honest'))
  }
  const out = join(src, 'SYNTHESIS.md')
  const prev = previous ? resolve(previous) : null
  prompts.synthesis = join(pdir, 'synthesis.md')
  writeFileSync(prompts.synthesis, fill(tpl('synthesis.md'), {
    PKG: pkg, WITHHELD: join(src, '_withheld', 'autoplay'), OUT: out,
    REPORTS: personas.map(p => join(pkg, 'reports', p.report)).join(', '),
    PREVIOUS: prev ? `- The previous run's synthesis: ${prev}` : '',
    COMPARE: prev ? "11. Compared with the previous run's synthesis: what got fixed, what is new, what got worse." : '',
  }))
  return { scratch, pkg, prompts, out }
}

export function collect(pkgIn, scratch) {
  const from = join(resolve(scratch), 'pkg', 'reports'), to = join(resolve(pkgIn), 'reports')
  mkdirSync(to, { recursive: true }); cpSync(from, to, { recursive: true })
  return readdirSync(to)
}

function check() {
  const d = mkdtempSync(join(tmpdir(), 'ptr-check-')), pk = join(d, 'p')
  mkdirSync(join(pk, 'frames'), { recursive: true }); mkdirSync(join(pk, '_withheld'))
  writeFileSync(join(pk, 'frames', '0001.jpg'), 'x'); writeFileSync(join(pk, 'timeline.jsonl'), '{}\n')
  writeFileSync(join(pk, 'store.md'), 's'); writeFileSync(join(pk, '_withheld', 'secret.txt'), 'no')
  const r = prep(pk, { scratch: join(d, 's'), previous: join(d, 'old.md') })
  const ok = (c, m) => { if (!c) { console.error('FAIL ' + m); process.exit(1) } }
  ok(existsSync(join(r.pkg, 'frames', '0001.jpg')) && !existsSync(join(r.pkg, '_withheld')), 'copy leaks or misses')
  ok(Object.keys(r.prompts).length === 3, 'three prompts: two readers + the synthesis (DEC-731)')
  const all = Object.values(r.prompts).map(p => readFileSync(p, 'utf8'))
  ok(all.every(t => !/\{\{/.test(t)), 'unfilled placeholder')
  ok(!Object.entries(r.prompts).filter(([k]) => k !== 'synthesis').some(([, p]) => readFileSync(p, 'utf8').includes('_withheld')), 'a reader prompt names _withheld')
  ok(readFileSync(r.prompts.sandbox, 'utf8').includes('10. One paragraph') && readFileSync(r.prompts.sim, 'utf8').includes('10. One paragraph'), 'section 10')
  ok(readFileSync(r.prompts.synthesis, 'utf8').includes('11. Compared'), 'compare')
  writeFileSync(join(r.pkg, 'reports', 'sim.md'), 'r'); collect(pk, r.scratch)
  ok(existsSync(join(pk, 'reports', 'sim.md')), 'collect')
  rmSync(d, { recursive: true, force: true }); console.log('playtest-review-prep self-check PASS')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = k => (a.find(x => x.startsWith(`--${k}=`)) || '').slice(k.length + 3) || null
  if (a.includes('--check')) check()
  else if (!a.find(x => !x.startsWith('--'))) { console.error('usage: node tools/playtest-review-prep.mjs <package> [--scratch=<dir>] [--previous=<SYNTHESIS.md>] | --collect=<scratch> | --check'); process.exit(1) }
  else if (opt('collect')) console.log(collect(a.find(x => !x.startsWith('--')), opt('collect')).join('\n'))
  else console.log(JSON.stringify(prep(a.find(x => !x.startsWith('--')), { scratch: opt('scratch'), previous: opt('previous') })))
}
