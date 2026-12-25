// test/bug343-wall-census.mjs — BUG-343 census (rainy-day script, NOT a gate): the walls in the carved ground inside bends.
//
// Per seed: every arc under --rmax m radius in the seed's STORY region (buildRoadRegion) and in a FREE-ROAM window (origin,
// 900 m), then every hairpin (one run turning > 120° within 100 m), and every ringed junction. The analytic ground (what the wheels touch, and what
// the terrain mesh samples at 1 m) is read on a 0.1 m grid within 1 m of the arc's center and a 0.5 m grid out to its radius;
// 0.5 m round a junction out to 30 m. A pair of neighbors that drops more than --slope m per m is refined at 2 cm.
//   STEP  = a drop over 0.3 m in 0.1 m of ground (72°), off every deck, pad and bore.
// A step's site: "worst per m" = the steepest 0.1 m, "total" = the fall along the grid line while it stays steeper than
// 1.5 : 1, "from center" = the nearest distance of any of its ends to a road's centerline. cause: center = within 1.5 m of an arc center (the
// nearest arc is undefined there), arm = the winner jumps along its own run, run = the winner changes run, section = neither.
//
//   node test/bug343-wall-census.mjs <seed…> [--rmax=20] [--what=story,free] [--out=<json>] [--no-junctions] [--sites (every step in the json)]

import { writeFileSync } from 'node:fs'
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'

const seeds = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const opt = (k, d) => process.argv.find((s) => s.startsWith(`--${k}=`))?.split('=')[1] ?? d
const RMAX = +opt('rmax', 20), WHAT = opt('what', 'story,free').split(','), OUT = opt('out'), JUNC = !process.argv.includes('--no-junctions')
const HW = P.roadHalfWidth, SW = HW + P.roadShoulderWidth, STEP = 0.3
if (!seeds.length) { console.error('usage: node test/bug343-wall-census.mjs <seed…>'); process.exit(2) }

const rows = []
for (const s of seeds) for (const what of WHAT) {
  let road, seed
  if (what === 'story') ({ seed, road } = buildRoadRegion(s))
  else { seed = +s; road = new RoadSystem(seed, P); wirePondNoGo(road, seed, P); road.setRadius(900); road.update(new THREE.Vector3()) }
  const T = makeTerrainHeadless(seed, P, road), h = (x, z) => T.analyticHeight(x, z)
  // every arc of every run, with its center
  const arcs = [], hair = []
  for (const [key, e] of road._network) {
    const cl = e.centerline; if (!cl || key.endsWith('~p')) continue
    cl.primitives.forEach((p, i) => {
      if (!p.kappa || p.length < 0.5) return
      const k = p.kappa, R = 1 / Math.abs(k)
      if (R <= 40) arcs.push({ key, s: cl.starts[i] + p.length / 2, R, turn: Math.abs(p.length * k) * 57.3, x: p.x0 - Math.sin(p.theta0) / k, z: p.z0 + Math.cos(p.theta0) / k })
    })
    for (let i = 0; i < cl.primitives.length; i++) {   // hairpins: > 120° of one-way turn within 100 m
      let t = 0, L = 0, j = i, sg = 0
      for (; j < cl.primitives.length; j++) { const p = cl.primitives[j], a = p.length * p.kappa; if (a && sg && Math.sign(a) !== sg) break; if (a) sg = Math.sign(a); L += p.length; if (L > 100) break; t += Math.abs(a) }
      if (t > 2.09 && cl.primitives[i].kappa) { hair.push([key, cl.starts[i], cl.starts[i] + Math.min(L, 100)]); i = j }
    }
  }
  const nearC = (x, z) => arcs.some((a) => Math.hypot(a.x - x, a.z - z) < 1.5)
  const at = (x, z) => {
    const n = road._resolveRoadSurface(x, z); if (!n) return { d: Infinity }
    const dx = x - n.point.x, dz = z - n.point.z, d = Math.hypot(dx, dz), a = n.arcS + dx * n.tangent.x + dz * n.tangent.z
    const bore = !!road.tunnelSpanAt(n.runKey, a, -30) || n.rivals.some((r) => road.tunnelSpanAt(r.runKey, r.arcS, -30))
    const pad = !!road._junctionPadCarve(x, z, 0, -Infinity)?.padTopY || (road._connectorCarve(x, z, undefined, -Infinity)?.lat ?? Infinity) < HW
    return { d, a, key: n.runKey, bore, pad }
  }
  // steps on a grid of pitch g over the disc (cx, cz, rad): [{worst, total, from, cause}]
  const scan = (cx, cz, rad, g, inner = 0) => {
    const n = Math.ceil(rad / g), W = 2 * n + 1, H = new Float64Array(W * W).fill(NaN), out = []
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = (i - n) * g, z = (j - n) * g; if (x * x + z * z <= rad * rad) H[j * W + i] = h(cx + x, cz + z) }
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) for (const [di, dj] of [[1, 0], [0, 1]]) {
      const a = H[j * W + i], b = i + di < W && j + dj < W ? H[(j + dj) * W + i + di] : NaN
      if (!(Math.abs(a - b) > STEP)) continue
      const x0 = cx + (i - n) * g, z0 = cz + (j - n) * g
      if (Math.hypot(x0 - cx, z0 - cz) < inner) continue
      const m = Math.round(g / 0.02), y = Array.from({ length: m + 6 }, (_, k) => h(x0 + di * k * 0.02, z0 + dj * k * 0.02))
      let w = 0, wk = 0; for (let k = 0; k + 5 < y.length; k++) { const d = Math.abs(y[k + 5] - y[k]); if (d > w) { w = d; wk = k } }
      if (w < STEP) continue
      const e0 = [x0 + di * wk * 0.02, z0 + dj * wk * 0.02], e1 = [e0[0] + di * 0.1, e0[1] + dj * 0.1], A = at(...e0), B = at(...e1)
      if (A.bore || B.bore || A.pad || B.pad || Math.min(A.d, B.d) < HW) continue
      const sg = Math.sign(y[wk + 5] - y[wk]), walk = (x, z, q) => { let t = 0, p = h(x, z), xx = x, zz = z; for (let k = 0; k < 60; k++) { const c = h(xx += di * 0.1 * q, zz += dj * 0.1 * q); if ((c - p) * sg * q < 0.15) break; t += Math.abs(c - p); p = c } return t }
      out.push({ perM: w * 10, total: w + walk(...e0, -1) + walk(...e1, 1), from: Math.min(A.d, B.d), x: e0[0], z: e0[1], key: A.key, arc: A.a,
        cause: nearC(...e0) ? 'center' : A.key !== B.key ? 'run' : Math.abs(A.a - B.a) > 3 ? 'arm' : 'section' })
    }
    return out
  }
  const group = (name, sites) => {   // sites: [{ id, steps }]
    const hit = sites.filter((q) => q.steps.length), all = hit.flatMap((q) => q.steps.map((t) => ({ ...t, id: q.id })))
    const w = all.reduce((a, b) => (b.perM > (a?.perM ?? 0) ? b : a), null), t = all.reduce((a, b) => (b.total > (a?.total ?? 0) ? b : a), null)
    const cs = {}; for (const q of hit) for (const c of new Set(q.steps.map((u) => u.cause))) cs[c] = (cs[c] ?? 0) + 1
    const row = { seed: s, what, name, n: sites.length, hit: hit.length, perM: w?.perM ?? 0, total: t?.total ?? 0, from: all.length ? Math.min(...all.map((u) => u.from)) : null,
      shoulder: hit.filter((q) => q.steps.some((u) => u.from < SW)).length, causes: cs, worst: w, deepest: t, sites: process.argv.includes('--sites') ? hit : undefined }
    rows.push(row)
    console.log(`${s} ${what.padEnd(5)} ${name.padEnd(9)} ${String(hit.length).padStart(4)} of ${String(sites.length).padStart(4)} with a step · worst ${row.perM.toFixed(1)} m/m · total ${row.total.toFixed(2)} m · nearest ${row.from?.toFixed(1) ?? '–'} m · on shoulder ${row.shoulder} · ${JSON.stringify(cs)}${w ? ` · worst at (${w.x.toFixed(2)}, ${w.z.toFixed(2)}) ${w.key} arc ${w.arc?.toFixed(1)}; deepest at (${t.x.toFixed(2)}, ${t.z.toFixed(2)}) ${t.key}` : ''}`)
  }
  const bends = arcs.filter((a) => a.R <= RMAX)
  const B = bends.map((a) => ({ id: `${a.key}@${a.s.toFixed(0)}`, a, steps: [...scan(a.x, a.z, 1, 0.1), ...scan(a.x, a.z, a.R, 0.5, 1)] }))
  group('bends', B)
  group('hairpins', hair.map(([key, s0, s1]) => ({ id: key, steps: B.filter((b) => b.a.key === key && b.a.s >= s0 && b.a.s <= s1).flatMap((b) => b.steps) })))
  if (JUNC) {
    road._detectNodeJunctions()
    group('junctions', [...road._nodeJunctions.values()].filter((q) => q.ring).map((q) => ({ id: q.pos.x.toFixed(0) + ',' + q.pos.z.toFixed(0), steps: scan(q.pos.x, q.pos.z, 30, 0.5) })))
  }
}
for (const name of ['bends', 'hairpins', 'junctions']) for (const what of WHAT) {
  const q = rows.filter((r) => r.name === name && r.what === what); if (!q.length) continue
  const cs = {}; for (const r of q) for (const [c, n] of Object.entries(r.causes)) cs[c] = (cs[c] ?? 0) + n
  const fr = q.map((r) => r.from).filter((v) => v !== null)
  console.log(`ALL ${what} ${name}: ${q.reduce((a, r) => a + r.hit, 0)} of ${q.reduce((a, r) => a + r.n, 0)} with a step · worst ${Math.max(...q.map((r) => r.perM)).toFixed(1)} m/m · total ${Math.max(...q.map((r) => r.total)).toFixed(2)} m · nearest ${fr.length ? Math.min(...fr).toFixed(1) : '–'} m from a centerline · on shoulder ${q.reduce((a, r) => a + r.shoulder, 0)} · ${JSON.stringify(cs)}`)
}
if (OUT) writeFileSync(OUT, JSON.stringify(rows, null, 1))
