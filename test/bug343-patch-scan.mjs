// test/bug343-patch-scan.mjs — BUG-343 dense scan (rainy-day script, NOT a gate; the gate is test/hint-reuse.mjs).
//
// Walks one road and compares the PERF-43 wheel patch (road.surfacePatch at a hub, then analyticHeight(p, patch)) with a
// fresh analyticHeight(p) at six points round every hub, laterals −16…16 m by 0.5 m. Prints three classes by the point's own
// distance off center: deck (roadHalfWidth), shoulder (+ roadShoulderWidth), bank (beyond) — points, count over the gate's
// 2.5 mm, worst and where. At the worst bank point it also prints both frames and the drawn terrain mesh's height there
// (TerrainSystem._buildCarveTable's vertices, on both diagonals of the cell), which is the truth (DEC-069).
//
//   node test/bug343-patch-scan.mjs <seed> <runKey> [--from=<arc m>] [--to=<arc m>] [--step=0.25]
//   node test/bug343-patch-scan.mjs 1768572700 g:0,1,0:1,2,1 --from=157 --to=207        (the known bend)

import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { TerrainSystem, CHUNK_SIZE, GRID_SAMPLES } from '../src/terrain.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { makeTerrainHeadless, makeNoise } from './lib/terrain-headless.mjs'

const [seedArg, key] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const opt = (k, d) => { const a = process.argv.find((s) => s.startsWith(`--${k}=`)); return a ? +a.split('=')[1] : d }
if (!key) { console.error('usage: node test/bug343-patch-scan.mjs <seed> <runKey> [--from=] [--to=] [--step=]'); process.exit(2) }
const seed = +seedArg, TOL = 2.5e-3, HW = P.roadHalfWidth, SW = HW + P.roadShoulderWidth
const road = new RoadSystem(seed, P); road.setRadius(900); road.update(new THREE.Vector3(0, 0, 0))   // the gate's window
const cl = road._network.get(key)?.centerline
if (!cl) { console.error(`no run ${key} within 900 m of the origin on seed ${seed}`); process.exit(2) }
const T = makeTerrainHeadless(seed, P, road)

const cls = { deck: { n: 0, over: 0, d: 0 }, shoulder: { n: 0, over: 0, d: 0 }, bank: { n: 0, over: 0, d: 0 } }
const OFF = [[0.05, 0], [0, 0.05], [-0.05, 0], [0.3, 0.2], [-0.3, -0.2], [0.2, -0.35]]   // within the tread's reach of a hub
for (let a = opt('from', 1), to = Math.min(cl.length - 1, opt('to', Infinity)); a <= to; a += opt('step', 0.25)) {
  const p = cl.pointAt(a), q = cl.pointAt(a + 0.5), l = Math.hypot(q.x - p.x, q.z - p.z), tx = (q.x - p.x) / l, tz = (q.z - p.z) / l
  for (let lat = -16; lat <= 16; lat += 0.5) {
    const hx = p.x - tz * lat, hz = p.z + tx * lat
    for (const [i, j] of OFF) {
      const x = hx + i, z = hz + j, patch = {}
      road._hintCache = null
      const qy = T.analyticHeight(hx, hz, undefined, 1e9) + P.wheelRadius
      road.surfacePatch(hx, hz, qy, patch)
      const viaPatch = T.analyticHeight(x, z, patch, qy), fresh = T.analyticHeight(x, z, undefined, qy), d = Math.abs(viaPatch - fresh)
      const off = Math.abs(road.debugSampleAt(x, z).lat), c = off <= HW ? cls.deck : off <= SW ? cls.shoulder : cls.bank
      c.n++; if (d > TOL) c.over++
      if (d > c.d) Object.assign(c, { d, hx, hz, x, z, qy, off, viaPatch, fresh })
    }
  }
}
for (const [k, c] of Object.entries(cls)) console.log(`${k.padEnd(8)} ${c.over} of ${c.n} over ${TOL * 1000} mm, worst ${(c.d * 1000).toFixed(1)} mm${c.d ? ` at (${c.x.toFixed(2)}, ${c.z.toFixed(2)}), hub (${c.hx.toFixed(2)}, ${c.hz.toFixed(2)}), ${c.off.toFixed(1)} m off center` : ''}`)

const w = cls.bank
if (w.d) {
  const show = (nr) => nr ? `arc ${nr.arcS.toFixed(2)} kappa ${(nr.kappa ?? 0).toFixed(4)} rivals [${nr.rivals.map((r) => `${r.runKey} arc ${r.arcS.toFixed(2)} weight ${r.m?.toFixed(4)}`).join('; ')}]` : 'none'
  const patch = {}; road._hintCache = null; road.surfacePatch(w.hx, w.hz, w.qy, patch)
  console.log(`\nworst bank point: patch ${w.viaPatch.toFixed(3)}  fresh ${w.fresh.toFixed(3)}  hub ${T.analyticHeight(w.hx, w.hz, undefined, w.qy).toFixed(3)}`)
  console.log(`  hub frame    ${show(patch.nr)}   reused at the point: ${road._hintHolds(patch.nr, w.x, w.z)}`)
  console.log(`  fresh frame  ${show(road._resolveRoadSurface(w.x, w.z))}`)
  // the drawn mesh: the chunk's own carve table over raw heights, at the four vertices round the point
  const S = CHUNK_SIZE, N = GRID_SAMPLES, cell = S / (N - 1), cx = Math.floor(w.x / S), cz = Math.floor(w.z / S), n = makeNoise(seed)
  const raw = new Float32Array(N * N)
  for (let zi = 0; zi < N; zi++) for (let xi = 0; xi < N; xi++) raw[zi * N + xi] = T.rawHeightWorld(cx * S + xi * cell, cz * S + zi * cell)
  const t = TerrainSystem.prototype._buildCarveTable.call({ _roadSystem: road, _params: P, _noiseCoarse: n.noiseCoarse, _noiseFine: n.noiseFine, _noiseRegional: n.noiseRegional }, cx, cz, raw)
  const Y = (xi, zi) => { const i = zi * N + xi, h = raw[i]; return t ? h + t[i * 2] * (t[i * 2 + 1] - h) : h }
  const fx = (w.x - cx * S) / cell, fz = (w.z - cz * S) / cell, xi = Math.floor(fx), zi = Math.floor(fz), u = fx - xi, v = fz - zi
  const a = Y(xi, zi), b = Y(xi + 1, zi), c = Y(xi, zi + 1), d = Y(xi + 1, zi + 1)
  const d1 = u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d)
  const d2 = u >= v ? a + u * (b - a) + v * (d - b) : a + v * (c - a) + u * (d - c)
  console.log(`  mesh cell ${cell.toFixed(2)} m, corners ${[a, b, c, d].map((y) => y.toFixed(3)).join(' ')}; mesh height here ${d1.toFixed(3)} or ${d2.toFixed(3)} (by diagonal)`)
  console.log(`  fresh heights along z through the point: ${[-0.4, -0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2, 0.4].map((o) => `${o}: ${T.analyticHeight(w.x, w.z + o, undefined, w.qy).toFixed(3)}`).join('  ')}`)
}
