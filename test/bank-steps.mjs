// GATE (BUG-129/130): the carved ground beside roads has no cliffs the earthwork does not have. A CEILING gate.
//
// On random seeds (pond no-go wired), lines across every run every 8 m of arc, both sides, 5.3–28 m out at 0.1 m, on
// analyticHeight. A STEP is > 0.5 m between neighbors 0.1 m apart, off the asphalt and away from bores (portal faces
// are by design). Steps are clustered into sites per run/side within 6 m of arc and classed by the resolve flip
// across them: a switchback's ARM FLIP (the same run, its arc jumping), a RUN FLIP, or IN-SECTION.
//
// GATING: no arm-flip site (BUG-130: every distinct pass of the winner's run is a rival, faded in, so the union is
// symmetric at the flip; main had 12 on these seeds, up to 10.09 m), and the other sites under CEIL (ratcheted:
// lower it when it improves), and no wall at a bend's center or round a junction (BUG-343). Reported: the worst site per class.
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

const SEEDS = ['24316861', '861989012', '1768572700']   // random seeds (the BUG-129 census; the third had BUG-343's 9.2 m junction wall)
const R = 900, STEP = 0.5
// in-section + run-flip sites over STEP. 2026-11-07 (BUG-130): 7 on these two seeds (main before it: 14, worst 8.69 m, plus 12 arm flips up to 10.09 m)
// 2026-11-28 (BUG-258 rounded ridges, owner card bug258-three-limits item 1, DEC-538): 10 on the rounded terrain; on an
// 8-seed census 27 of the 30 new flips come from one pair of parallel roads.
// 2026-12-24 (BUG-343 bend fill): 3; seven in-section sites were the banks between a bend's arms.
// 2026-12-24 (BUG-343 junctions): 0, over three seeds.
const CEIL = 0
const sites = [], centers = [], junctions = [], CENTER_MAX = 0.3   // m in 0.1 m
for (const S of SEEDS) {
  const ws = parseWorldSeed(S), road = new RoadSystem(ws, P)
  wirePondNoGo(road, ws, P); road.setRadius(R + 300); road.update(new THREE.Vector3(0, 0, 0))
  const terr = makeTerrainHeadless(ws, P, road)
  const cls = (x0, z0, x1, z1) => {
    const n0 = road._resolveRoadSurface(x0, z0), n1 = road._resolveRoadSurface(x1, z1)
    for (const [n, x, z] of [[n0, x0, z0], [n1, x1, z1]]) {
      if (!n) continue
      const a = n.arcS + (x - n.point.x) * n.tangent.x + (z - n.point.z) * n.tangent.z
      if (road.tunnelSpanAt(n.runKey, a, -30) || (n.rivals ?? []).some((rv) => road.tunnelSpanAt(rv.runKey, rv.arcS, -30))) return 'bore'
      if (Math.abs((x - n.point.x) * n.tangent.z - (z - n.point.z) * n.tangent.x) < (P.roadHalfWidth ?? 5) + 0.5) return 'deck'
    }
    if (!n0 || !n1) return 'in-section'
    if (n0.runKey !== n1.runKey) return 'run-flip'
    const a0 = n0.arcS + (x0 - n0.point.x) * n0.tangent.x + (z0 - n0.point.z) * n0.tangent.z, a1 = n1.arcS + (x1 - n1.point.x) * n1.tangent.x + (z1 - n1.point.z) * n1.tangent.z
    return Math.abs(a1 - a0) > 5 ? 'arm-flip' : 'in-section'
  }
  // BUG-343: round every junction out to 30 m on a 0.5 m grid; a pair that drops over STEP is read again every 2 cm
  for (const n of road._detectNodeJunctions().values()) {
    if (!n.ring) continue
    const o = { S, d: 0, x: n.pos.x, z: n.pos.z }, W = 121, H = new Float64Array(W * W)
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) H[j * W + i] = Math.hypot(i - 60, j - 60) <= 60 ? terr.analyticHeight(n.pos.x + (i - 60) / 2, n.pos.z + (j - 60) / 2) : NaN
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (i + di >= W || j + dj >= W || !(Math.abs(H[j * W + i] - H[(j + dj) * W + i + di]) > STEP)) continue
      const x = n.pos.x + (i - 60) / 2, z = n.pos.z + (j - 60) / 2, y = Array.from({ length: 31 }, (_, t) => terr.analyticHeight(x + di * t / 50, z + dj * t / 50))
      for (let t = 0; t < 26; t++) {
        const d = Math.abs(y[t + 5] - y[t]); if (d <= o.d) continue
        const p = [x + di * t / 50, z + dj * t / 50, x + di * (t + 5) / 50, z + dj * (t + 5) / 50], kind = cls(...p)
        if (kind !== 'bore' && kind !== 'deck' && !road._junctionPadCarve(p[0], p[1], 0)?.padTopY && !road._junctionPadCarve(p[2], p[3], 0)?.padTopY) Object.assign(o, { d, x: p[0], z: p[1] })
      }
    }
    junctions.push(o)
  }
  for (const [k, e] of road._network) {
    if (k.endsWith('~p') || !e.polyCum) continue
    for (const p of e.centerline?.primitives ?? []) {
      const r = 1 / p.kappa, x = p.x0 - Math.sin(p.theta0) * r, z = p.z0 + Math.cos(p.theta0) * r
      if (Math.abs(r) > 20 || Math.hypot(x, z) > R || cls(x, z, x, z) === 'bore' || road._junctionPadCarve(x, z, 0)) continue
      const o = { S, k, d: 0, x, z }
      for (let a = 0; a < 4; a++) for (let t = -1.5, c = Math.cos(a * Math.PI / 4), s = Math.sin(a * Math.PI / 4), prev = NaN; t <= 1.5; t += 0.1) {
        const h = terr.analyticHeight(x + c * t, z + s * t); if (Math.abs(h - prev) > o.d) o.d = Math.abs(h - prev); prev = h
      }
      centers.push(o)
    }
    const L = e.polyCum.at(-1)
    for (let s = 4; s < L - 4; s += 8) {
      if (road.tunnelSpanAt(k, s)) continue
      const c = road.runPointAt(k, s); if (Math.hypot(c.x, c.z) > R) continue
      const q = road.runPointAt(k, s + 0.5), tx = (q.x - c.x) / 0.5, tz = (q.z - c.z) / 0.5
      for (const side of [1, -1]) {
        let prev = null
        for (let l = 5.3; l <= 28; l += 0.1) {
          const x = c.x + side * tz * l, z = c.z - side * tx * l, h = terr.analyticHeight(x, z)
          if (prev != null && Math.abs(h - prev) > STEP) {
            const kind = cls(c.x + side * tz * (l - 0.1), c.z - side * tx * (l - 0.1), x, z)
            if (kind !== 'bore' && kind !== 'deck') {
              const near = sites.find((o) => o.S === S && o.k === k && o.side === side && o.kind === kind && Math.abs(o.s - s) < 6.1)
              if (near) { if (Math.abs(h - prev) > near.d) Object.assign(near, { d: Math.abs(h - prev), s, x, z }) }
              else sites.push({ S, k, side, s, kind, d: Math.abs(h - prev), x, z })
            }
          }
          prev = h
        }
      }
    }
  }
}
let fails = 0
// BUG-343: the ground at the center of a bend, where every point of the arc is equally far. Four lines through each arc's
// center, ±1.5 m; before the fill (road.js BEND_FILL_R) it stood in walls of up to 11 m in 0.1 m at 239 of 284 bends.
const worstC = centers.reduce((a, b) => (b.d > a.d ? b : a), { d: 0 })
console.log(`bend centers: ${centers.length} arcs, steepest ${worstC.d.toFixed(2)} m in 0.1 m at ${worstC.S} (${worstC.x?.toFixed(1)}, ${worstC.z?.toFixed(1)}) ${worstC.k}`)
if (centers.length < 5 || worstC.d > CENTER_MAX) { fails++; console.log(`  FAIL: over ${CENTER_MAX} m in 0.1 m, or fewer than 5 arcs`) }
// The passes of a road that comes back past its own junction, and the reach of the junction's blend, stood in walls of up to 9.2 m.
const worstJ = junctions.reduce((a, b) => (b.d > a.d ? b : a), { d: 0 }), badJ = junctions.filter((o) => o.d > STEP)
console.log(`junctions: ${junctions.length}, steepest ${worstJ.d.toFixed(2)} m in 0.1 m at ${worstJ.S} (${worstJ.x?.toFixed(2)}, ${worstJ.z?.toFixed(2)}); over ${STEP} m: ${badJ.length}`)
if (junctions.length < 20 || badJ.length) { fails++; console.log(`  FAIL: over ${STEP} m in 0.1 m, or fewer than 20 junctions`) }
for (const kind of ['arm-flip', 'run-flip', 'in-section']) {
  const q = sites.filter((o) => o.kind === kind).sort((a, b) => b.d - a.d)
  console.log(`${kind}: ${q.length} sites with a step > ${STEP} m${q.length ? `, worst ${q[0].d.toFixed(2)} m at ${q[0].S} (${q[0].x.toFixed(1)}, ${q[0].z.toFixed(1)}) ${q[0].k}` : ''}`)
}
const arm = sites.filter((o) => o.kind === 'arm-flip').length, rest = sites.length - arm
if (arm) { fails++; console.log(`  FAIL ${arm} switchback arm-flip site(s) step > ${STEP} m`) }
if (rest > CEIL) { fails++; console.log(`  FAIL ${rest} in-section/run-flip sites > ceiling ${CEIL}`) }
else if (rest < CEIL) console.log(`  (${rest} < ceiling ${CEIL}: lower CEIL to ${rest})`)
console.log(fails ? `FAIL: ${fails}` : 'PASS')
process.exit(fails ? 1 : 0)
