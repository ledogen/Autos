// test/fallback-probe.mjs — QUAL-37: a node preload that records which fallback sites are REACHED, i.e.
// read a key on an object that lacks it. Rainy-day tool, NOT a gate.
//
//   FALLBACK_SITES=sites.txt FALLBACK_LOG=hits.log NODE_OPTIONS=--import=$PWD/test/fallback-probe.mjs \
//     node test/run-all.mjs --changed=src/physics.js,…
//
// sites.txt: one `src/file.js:line key` per line (the DISAGREE rows of test/fallback-scan.mjs). The probe
// puts a getter for each key on Object.prototype: it fires only when the object has no own property of that
// name, logs `site key | process` once if the read comes from a listed line, and returns undefined, so the
// code still takes its fallback. A write defines a normal own property. Run it on an UNEDITED checkout (the
// line numbers must match). Side effect: `'key' in anyObject` becomes true, so it is a probe, not a gate.

import { readFileSync, appendFileSync } from 'node:fs'

const sites = new Set(), keys = new Set(), seen = new Set(), LOG = process.env.FALLBACK_LOG
for (const l of readFileSync(process.env.FALLBACK_SITES, 'utf8').trim().split('\n')) {
  const [s, k] = l.split(' ')
  sites.add(s + ' ' + k); keys.add(k)
}
for (const k of keys) {
  Object.defineProperty(Object.prototype, k, {
    configurable: true, enumerable: false,
    get () {
      const m = (new Error().stack.split('\n')[2] || '').match(/\/(src\/[\w-]+\.js):(\d+):/)
      const t = m && `${m[1]}:${m[2]} ${k}`
      if (t && sites.has(t) && !seen.has(t)) { seen.add(t); appendFileSync(LOG, `${t} | ${process.argv.slice(1).join(' ').slice(-80)}\n`) }
      return undefined
    },
    set (v) { Object.defineProperty(this, k, { value: v, writable: true, enumerable: true, configurable: true }) },
  })
}
