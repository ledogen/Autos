// test/road-window-keep.mjs — BUG-341: a moving free-roam window never drops or re-shapes the road being driven.
//
// The bug (owner, 2026-12-24, seed 2251607914): the play window registered an edge only when one of its two SITES was
// inside the streamed box. A road leaves the straight line between its sites by up to ~560 m, so the box could move off
// both sites while the truck was on the road between them. Its mesh and carve went from under the truck.
//
// The gate streams R 320 exactly as the game does (a warm builder with the frame loop's own 96 m / band gates, each new
// window exported and ADOPTED into a live instance), along the owner's capture and along whole roads of two more seeds.
// After every adopt and every 48 m it compares the live road with a cold WIDE build (R 1600) at every road vertex near the
// truck, both ways:
//   DROPPED   the wide world has road there, the live one has none (the owner's bug)
//   RESHAPED  both have it, more than 0.05 m of deck height apart
//   GHOST     only the live one has it
// None may occur within KEEP m.
//
// Before the fix: seed 2251607914 DROPPED 130 (closest 4 m) and RESHAPED 7; seed 3310045521 RESHAPED (9 cm, 131 m away: a
// T whose trunk lay outside the box). After: none on any seed, out to the full 320 m.
//
// Run: node test/road-window-keep.mjs [seed …]   (exit 0 = the live road is the world's road)

import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { WaterSystem } from '../src/water.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

const R = 320              // Normal quality, the default play radius
const KEEP = R - 96        // m — the disc a window still covers after the truck has moved the 96 m re-stream gate
const REF_R = 1600, WALK_R = 700, STEP = 24
// The capture's stream centers, thinned: spawn, west to the junction, the reset, then the east branch to the mark.
const OWNER = [[2410, 236], [114, 106], [169, 204], [262, 203], [336, 117], [355, 92], [334, 0], [290, -83], [245, -94],
  null, [114, 106], [168, 205], [263, 206], [348, 111], [358, 104], [387, 142], [418, 179], [448, 215], [481, 250],
  [525, 268], [573, 273], [615, 296], [649, 329], [691, 347], [728, 325], [764, 287], [796, 252], [824, 212]]
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number)
const CASES = args.length ? args.map((seed) => ({ seed })) : [
  { seed: 2251607914, at: [450, 100], route: OWNER },
  { seed: 3310045521 }, { seed: 733194077 },
]

let fail = 0
for (const { seed, at = [0, 0], route } of CASES) {
  const { rawHeightWorld } = makeTerrainHeadless(seed, P, null)
  const water = new WaterSystem(seed, P, rawHeightWorld)
  const discs = (a, b, c, d) => water.pondsNear(a, b, c, d).flatMap((p) => [p.floorX, p.floorZ, p.radius + p.skirt])
  const make = (r) => { const s = new RoadSystem(seed, P); s.setWaterNoGo((x, z) => water.isRoadNoGo(x, z), discs); s.setRadius(r); return s }
  const ref = make(REF_R); ref.update(new THREE.Vector3(at[0], 0, at[1]))
  const verts = (net) => [...net._network.values()].flatMap((e) => e.points.filter((_, i) => i % 4 === 0))
  const refPts = verts(ref)
  const inWalk = (p) => Math.hypot(p.x - at[0], p.z - at[1]) < WALK_R

  // The drive: the given route, else every road of the wide world inside WALK_R of the center, end to end.
  const legs = route ? [[]] : [...ref._network.values()].map((e) => e.points.filter(inWalk).filter((_, i) => i % (STEP / 4) === 0).map((p) => [p.x, p.z])).filter((l) => l.length > 4)
  if (route) for (const w of route) {   // null = a teleport: no driving between the two
    const leg = legs.at(-1)
    if (!w) { legs.push([]); continue }
    const a = leg.at(-1), d = a ? Math.hypot(w[0] - a[0], w[1] - a[1]) : 0
    if (a && d < 400) for (let s = STEP; s < d; s += STEP) leg.push([a[0] + (w[0] - a[0]) * s / d, a[1] + (w[1] - a[1]) * s / d])
    leg.push(w)
  }

  const builder = make(R), live = make(R)
  let rev = -1, adopts = 0, checked = 0, n = 0, km = 0
  const bad = { DROPPED: { n: 0, d: Infinity }, RESHAPED: { n: 0, d: Infinity }, GHOST: { n: 0, d: Infinity } }
  const note = (kind, d, msg) => { const b = bad[kind]; if (d < KEEP) b.n++; if (d < b.d) { b.d = d; b.msg = msg } }
  for (const leg of legs) for (const [cx, cz] of leg) {
    n++; km += STEP / 1000
    builder.update(new THREE.Vector3(cx, 0, cz))
    const swap = builder._networkRev !== rev
    if (swap) { rev = builder._networkRev; live.adoptNetwork(builder.exportNetwork()); adopts++ }
    if ((!swap && n % 2) || Math.hypot(cx - at[0], cz - at[1]) > WALK_R + 100) continue
    for (const [pts, mine] of [[refPts, false], [verts(live), true]]) for (const p of pts) {
      const d = Math.hypot(p.x - cx, p.z - cz)
      if (d > R) continue
      const L = live.debugSampleAt(p.x, p.z), W = ref.debugSampleAt(p.x, p.z)
      if (d < KEEP) checked++
      const msg = `(${p.x.toFixed(0)},${p.z.toFixed(0)}) seen from (${cx.toFixed(0)},${cz.toFixed(0)}), wide ${W.runKey || 'none'} ${W.gradeY?.toFixed(2)}, live ${L.runKey || 'none'} ${L.gradeY?.toFixed(2)}`
      if (mine) { if (L.hit && !W.hit) note('GHOST', d, msg) }
      else if (W.hit && !L.hit) note('DROPPED', d, msg)
      else if (W.hit && Math.abs(L.gradeY - W.gradeY) > 0.05) note('RESHAPED', d, msg)
    }
  }
  const ok = checked > 1000 && Object.values(bad).every((b) => !b.n)
  if (!ok) fail++
  console.log(`[${ok ? 'PASS' : 'FAIL'}] seed ${seed}: ${km.toFixed(1)} km driven, ${adopts} networks adopted, ${checked} road points checked within ${KEEP} m`)
  for (const [k, b] of Object.entries(bad)) console.log(`        ${k}: ${b.n} within ${KEEP} m${b.msg ? `; closest anywhere ${b.d.toFixed(0)} m at ${b.msg}` : ''}`)
}
console.log(fail ? `\nroad-window-keep: ${fail} FAILED` : '\nroad-window-keep: all passed')
process.exit(fail ? 1 : 0)
