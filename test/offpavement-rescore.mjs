// FEAT-393 / DEC-696 item 3 (rainy-day, not a gate; needs perf-runs/cycle1-*). // node test/offpavement-rescore.mjs  — re-scores every cycle-1 offPavement event's trail with the old (centre) and new (wheels) test.
import * as THREE from 'three'
import { readFileSync, readdirSync } from 'node:fs'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { deckOf } from '../src/autopilot.js'
import { wheelsOnDeck } from './lib/autoplay-rec.mjs'
const tot = { events: 0, oldFire: 0, newFire: 0 }; const rows = []
for (const [dir, seed] of [['default', 1166977095], ['default', 700917722], ['touge', 1974342060], ['touge', 700917722]]) {
  const base = `perf-runs/cycle1-${dir}/${seed}`
  const evs = readFileSync(`${base}/events.jsonl`, 'utf8').split('\n').filter(l => l.includes('"offPavement"')).map(l => JSON.parse(l))
  const road = new RoadSystem(seed, P); wirePondNoGo(road, seed, P); road.setRadius(1500)
  const deck = deckOf(road, P.roadHalfWidth ?? 5)
  for (const e of evs) {
    road.update(new THREE.Vector3(e.x, 0, e.z))
    const tr = JSON.parse(readFileSync(`${base}/${e.trail}`, 'utf8')).rows
    // longest run (s) of rows where `off(i)`; rows are ~0.1 s apart (t in ms)
    const run = (off) => { let best = 0, t0 = null; for (let i = 0; i < tr.length; i++) { if (off(i)) { t0 ??= tr[i][0]; best = Math.max(best, (tr[i][0] - t0) / 1000 + 0.1) } else t0 = null } return best }
    const heading = i => { const a = tr[Math.max(0, i - 1)], b = tr[Math.min(tr.length - 1, i + 1)]; return Math.atan2(b[1] - a[1], b[2] - a[2]) }
    const oldS = run(i => !deck(tr[i][1], tr[i][2]))
    const newS = run(i => !wheelsOnDeck(deck, tr[i][1], tr[i][2], heading(i), P.wheelbase / 2, P.trackFront / 2))
    // a real one: the same drive 14 m to its left, past the shoulder (deck edge 5 m + the truck's half-width)
    const sh = (i, k) => [tr[i][1] + Math.cos(heading(i)) * 14, tr[i][2] - Math.sin(heading(i)) * 14][k]
    const farS = run(i => !wheelsOnDeck(deck, sh(i, 0), sh(i, 1), heading(i), P.wheelbase / 2, P.trackFront / 2))
    tot.far = (tot.far ?? 0) + (farS >= 0.9 ? 1 : 0)
    tot.events++; if (oldS >= 0.9) tot.oldFire++; if (newS >= 0.9) tot.newFire++
    rows.push({ seed, x: e.x, z: e.z, oldS: +oldS.toFixed(1), newS: +newS.toFixed(1) })
  }
}
console.log(JSON.stringify(tot)); for (const r of rows) console.log(JSON.stringify(r))
