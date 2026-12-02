// test/fallback-scan.mjs — QUAL-37: list every `obj.key ?? literal` / `obj.key || literal` in the given
// src files and compare the literal with the value the vehicle data publishes. Rainy-day tool, NOT a gate.
//
//   node test/fallback-scan.mjs src/physics.js src/tire.js … > scan.txt
//
// One line per site: CLASS file:line  expression  data=<RANGER_PARAMS value> [VARIES: per VEHICLES preset].
//   agree     the literal equals the data value: harmless
//   DISAGREE  the literal differs: it only runs if the wiring breaks, and then gives a different game
//   OR-RUNS   `||` on a key whose data value is falsy: the fallback runs every time (equal values are harmless)
//   EXPR      the fallback is an expression; compare by hand
//   ABSENT    the data does not define the key: runtime state, an optional input, or a phantom knob
// Literals only: `x ?? CONST` shows as EXPR, and array-index guards (`a[i] || 0`) are not listed.
//
// Whether a DISAGREE site is ever REACHED is a separate, measured question: run the affected gates with
// test/fallback-probe.mjs preloaded (see its header). The 2026-12-01 physics/audio pass did exactly that.

import { readFileSync } from 'node:fs'
import { RANGER_PARAMS as R } from '../data/ranger.js'
import { VEHICLES as V } from '../data/vehicles.js'

const ROOT = new URL('..', import.meta.url).pathname
const re = /([\w$\]\)]+)(\?)?\.([A-Za-z_$][\w$]*)\s*(\?\?|\|\|)\s*(0x[0-9a-fA-F]+|-?[\d.]+(?:e-?\d+)?|'[^']*'|"[^"]*"|true|false|null|\[[^\]]*\]|\{\s*\}|[A-Za-z_$][\w$.]*)/g
const fmt = v => typeof v === 'object' ? JSON.stringify(v)?.slice(0, 30) : String(v)

for (const f of process.argv.slice(2)) {
  readFileSync(ROOT + f, 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return
    for (const [, obj, , key, op, lit] of line.matchAll(re)) {
      let litV
      try { litV = Function('return (' + lit + ')')() } catch { litV = Symbol('expr') }
      const inR = key in R
      const vals = Object.entries(V).map(([n, p]) => [n, p[key]])
      const varies = vals.some(([, v]) => fmt(v) !== fmt(R[key]))
      const cls = !inR ? 'ABSENT'
        : typeof litV === 'symbol' ? 'EXPR'
        : op === '||' && !R[key] ? 'OR-RUNS'
        : fmt(litV) === fmt(R[key]) ? 'agree' : 'DISAGREE'
      console.log(`${cls.padEnd(8)} ${f}:${i + 1}  ${obj}.${key} ${op} ${lit}  data=${inR ? fmt(R[key]) : '-'}`
        + (varies ? ' VARIES:' + vals.map(([n, v]) => n + '=' + fmt(v)).join(',') : ''))
    }
  })
}
