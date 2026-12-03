// RAINY-DAY (BUG-292) — not a gate. Does the off-centre deck step at a centre-line vertex?
//
// The claim tested: at each vertex of a run's polyline the deck at lateral offset l steps by 2·l·tan(φ/2)·grade
// (φ the vertex's deflection). Two ways of placing the wheel point at run arc s, lateral l:
//   chord     the polyline point (runPointAt) + l × the normal of the ±0.25 m chord through it — the frame
//             test/bank-reversal-census.mjs uses. Across a vertex its normal swings by φ inside 0.5 m of arc, so on the
//             inside of the bend the point runs BACKWARDS 2·l·tan(φ/2) along the road and forwards on the outside.
//   analytic  the run's analytic centre line (the curve the physics refines onto and the ribbon is swept on) at the
//             same arc + l × its own normal: the path a wheel traces holding its lane. In a BUG-53 departure band
//             (offCurveSpans) the run has left that curve: there the ribbon is drawn on, and physics projects onto, the
//             band's own continuous frame (_bandFrameAt, BUG-154), so this frame takes it too. BUG-298: on the centre line
//             a band's wheel "at 3.2 m" sat 1.6 m or more further out, past the drawn edge, and read the 15 cm
//             asphalt→dirt drop (28 false "steps", all in bands). SELF-CHECK: every analytic-frame point must resolve at
//             its own lateral ±10 cm (4 points read 2–4.7 cm off, a few mm of height), or the census measures its frame,
//             not the road (BUG-292, BUG-298); a miss exits 1.
// The deck height is the tire deck the struts ride (terrain analyticHeight, potholes off), at the point itself.
// STEP at a vertex = the jump left after removing the local slope:
//   J = [y(sv+δ) − y(sv−δ)] − ½·([y(sv+3δ) − y(sv+δ)] + [y(sv−δ) − y(sv−3δ)]),  δ = 0.3 m (straddles the chord swing)
// BUMP = a track's height minus the mean of the heights 4 m either side (8 m straightedge, as BUG-277's census).
// PLAIN road: ≥ 30 m from a run's ends, inside the region disc, no tunnel, and every point used resolves onto this run
// (debugSampleAt) — junction pads, crossings and overlaps are out.
//
// Run: node test/vertex-step-census.mjs [--seeds=a,b,…] [--radius=2500]
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { spawnProbeBase } from './lib/spawn-decision.mjs'

const arg = (n) => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1]
// the BUG-277 census's 12 random seeds (drawn 2026-12-01), so the two censuses compare; seed 6 is not among them
const SEEDS = (arg('seeds') ?? '1125229830,3171546449,2464351733,4271510899,992939583,2124104682,2736698254,3154372469,3901925821,2567370235,1603405461,3167574237').split(',')
const RAD = +(arg('radius') ?? REGION_RADIUS_M)
const P = { ...RANGER_PARAMS, potholeEnabled: false }
const LS = [0.7, 1.8, 3.215], DL = 0.3, END = 30, H = 0.5, D = 180 / Math.PI
const pct = (a, q) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }
const amax = (a) => { let m = -Infinity; for (const v of a) if (v > m) m = v; return m }
const cm = (v) => (v * 100).toFixed(1)

function build (S) {
  const ws = parseWorldSeed(S), road = new RoadSystem(ws, P), water = wirePondNoGo(road, ws, P)
  const { baseX, baseZ } = spawnProbeBase(ws, P)
  road.setRadius(RAD + 300); road.update(new THREE.Vector3(baseX, 0, baseZ))
  const T = makeTerrainHeadless(ws, P, road, { sampleAt: (x, z, s, raw) => water.streamCarveSample(x, z, s, raw) })
  return { road, T, cx: baseX, cz: baseZ }
}
// polyCum → clArc (the two paired per-run arc tables), linear
const toCl = (e, c) => { const a = e.polyCum, b = e.clArc; let lo = 0, hi = a.length - 1
  if (c <= a[0]) return b[0]; if (c >= a[hi]) return b[hi]
  while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (a[m] <= c) lo = m; else hi = m }
  return b[lo] + (b[hi] - b[lo]) * (c - a[lo]) / ((a[hi] - a[lo]) || 1) }

// the wheel point at polyline arc c (from the run's start), lateral l, in either frame; null off plain road
function pointAt (road, k, e, c, l, frame) {
  let x, z
  if (frame === 'chord') {
    const p = road.runPointAt(k, c), q = road.runPointAt(k, c + 0.25), o = road.runPointAt(k, c - 0.25)
    const tl = Math.hypot(q.x - o.x, q.z - o.z) || 1, tx = (q.x - o.x) / tl, tz = (q.z - o.z) / tl
    x = p.x + tz * l; z = p.z - tx * l
  } else {
    if (road._inBand(e, c)) { const f = road._bandFrameAt(e, c, {}); return { x: f.x + f.tz * l, z: f.z - f.tx * l } }
    const s = toCl(e, c), p = e.centerline.pointAt(s), t = e.centerline.tangentAt(s)
    x = p.x + t.z * l; z = p.z - t.x * l
  }
  return { x, z }
}

const FR = ['chord', 'analytic']
const steps = { chord: LS.map(() => []), analytic: LS.map(() => []) }   // per lateral: worst side's |J|
const bumps = { chord: [], analytic: [] }                               // in-lane 8 m bump, worst wheel of the pair
const worstB = []   // the analytic frame's 8 m bumps ≥ 15 cm: where and what
const big = [], bigA = []   // chord-frame steps ≥ 5 cm at the in-lane wheel: φ, grade, closed form, analytic step
const closed = []   // chord step / closed form at |φ| ≥ 3°, l = 3.215
let km = 0, nV = 0, frameMiss = 0, worstMiss = 0
console.log(`seeds ${SEEDS.join(',')} · region ${RAD} m · δ ${DL} m`)
for (const S of SEEDS) {
  const t0 = Date.now(), { road, T, cx, cz } = build(S)
  let sk = 0, sv = 0
  for (const [k, e] of road._network) {
    if (k.endsWith('~p') || !e.polyCum || !e.centerline || !e.clArc || e.points.length < 3) continue
    const L = e.polyCum.at(-1), a0 = -(e.arcOrigin ?? 0), pts = e.points
    const gy = (c) => road.runProfile(a0 + c, k).gradeY
    const deck = (c, l, frame) => { const p = pointAt(road, k, e, c, l, frame)
      if (Math.hypot(p.x - cx, p.z - cz) > RAD) return NaN
      const r = road.debugSampleAt(p.x, p.z)
      if (r.runKey !== k) return NaN
      if (frame === 'analytic') { const m = Math.abs(r.lat - l); if (m > worstMiss) worstMiss = m; if (m > 0.1) frameMiss++ }
      return T.analyticHeight(p.x, p.z, undefined, gy(c) + 1) }
    const plainC = (c) => c >= END && c <= L - END && !road.tunnelSpanAt(k, a0 + c)
    // vertex steps
    for (let i = 1; i < pts.length - 1; i++) {
      const c = e.polyCum[i]; if (!plainC(c - 3 * DL) || !plainC(c + 3 * DL)) continue
      const a1 = Math.atan2(pts[i].z - pts[i - 1].z, pts[i].x - pts[i - 1].x), a2 = Math.atan2(pts[i + 1].z - pts[i].z, pts[i + 1].x - pts[i].x)
      const phi = Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)), grade = (gy(c + 1) - gy(c - 1)) / 2
      const J = {}
      let ok = true
      for (const fr of FR) { J[fr] = LS.map(l => Math.max(...[l, -l].map(g => {
        const y = [-3, -1, 1, 3].map(m => deck(c + m * DL, g, fr)); if (y.some(v => v !== v)) { ok = false; return 0 }
        return Math.abs((y[2] - y[1]) - ((y[3] - y[2]) + (y[1] - y[0])) / 2) }))) }
      if (!ok) continue
      sv++; nV++
      for (const fr of FR) LS.forEach((_, j) => steps[fr][j].push(J[fr][j]))
      const cf = 2 * 3.215 * Math.tan(Math.abs(phi) / 2) * Math.abs(grade)
      if (Math.abs(phi) >= 3 / D && Math.abs(grade) >= 0.03) closed.push(J.chord[2] / cf)
      if (J.analytic[2] >= 0.05) bigA.push({ S, k, i, c, phi: phi * D, grade, analytic: J.analytic[2], chord: J.chord[2] })
      if (J.chord[2] >= 0.05) big.push({ S, k, i, phi: phi * D, grade, cf, chord: J.chord[2], analytic: J.analytic[2] })
    }
    // whole-track 8 m bump at the in-lane wheel pair, every H m, both frames
    const n = Math.floor(L / H) + 1, y = { chord: [new Float64Array(n), new Float64Array(n)], analytic: [new Float64Array(n), new Float64Array(n)] }
    const ok = new Uint8Array(n)
    for (let q = 0; q < n; q++) { const c = q * H; if (!plainC(c)) continue
      let good = true
      for (const fr of FR) for (const sd of [0, 1]) { const v = deck(c, sd ? -3.215 : 3.215, fr); y[fr][sd][q] = v; if (v !== v) good = false }
      ok[q] = good ? 1 : 0; if (good) sk += H / 1000 }
    for (let q = 8; q < n - 8; q++) { if (!ok[q] || !ok[q - 8] || !ok[q + 8]) continue
      for (const fr of FR) bumps[fr].push(Math.max(...[0, 1].map(sd => Math.abs(y[fr][sd][q] - (y[fr][sd][q - 8] + y[fr][sd][q + 8]) / 2))))
      const b = bumps.analytic.at(-1)
      if (b >= 0.15) { const s0 = toCl(e, q * H), kap = [-4, 0, 4].map(d => e.centerline.curvatureAt(Math.max(0, Math.min(e.centerline.length, s0 + d))))
        worstB.push({ S, k, c: q * H, b, chord: bumps.chord.at(-1), g: [-4, 0, 4].map(d => (gy(q * H + d + 0.5) - gy(q * H + d - 0.5)) * 100), R: kap.map(v => Math.abs(v) > 1e-6 ? 1 / Math.abs(v) : Infinity) }) } }
  }
  km += sk
  console.log(`seed ${S}: ${sv} vertices, ${sk.toFixed(1)} km plain in-lane track, ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
console.log(`\n${nV} vertices on ${km.toFixed(1)} km of plain road (vertex steps: worst of ±l; per km over the same km)`)
console.log('frame     l (m)  median  p90    p99    worst (cm)   per km > 2 / 5 / 10 cm')
for (const fr of FR) LS.forEach((l, j) => { const a = steps[fr][j], over = (t) => (a.filter(v => v > t).length / km).toFixed(2)
  console.log(`${fr.padEnd(9)} ${l.toFixed(3)}  ${cm(pct(a, .5)).padStart(5)}  ${cm(pct(a, .9)).padStart(5)}  ${cm(pct(a, .99)).padStart(5)}  ${cm(amax(a)).padStart(5)}        ${over(.02)} / ${over(.05)} / ${over(.10)}`) })
console.log(`closed form 2·l·tan(φ/2)·grade vs the chord-frame step at l 3.215 (|φ| ≥ 3°, |grade| ≥ 3 %, n ${closed.length}): ratio median ${pct(closed, .5).toFixed(3)}, p10–p90 ${pct(closed, .1).toFixed(2)}–${pct(closed, .9).toFixed(2)}`)
console.log('\nin-lane 8 m straightedge bump, worst wheel (cm): frame median / p90 / p99 / worst')
for (const fr of FR) { const a = bumps[fr]; console.log(`${fr.padEnd(9)} ${cm(pct(a, .5))} / ${cm(pct(a, .9))} / ${cm(pct(a, .99))} / ${cm(amax(a))}  (n ${a.length})`) }
big.sort((a, b) => b.chord - a.chord)
console.log(`\nchord-frame steps ≥ 5 cm at l 3.215: ${big.length} (${(big.length / km).toFixed(2)} per km). Worst 8:`)
for (const b of big.slice(0, 8)) console.log(`seed ${b.S} ${b.k} v${b.i}: φ ${b.phi.toFixed(1)}° grade ${(b.grade * 100).toFixed(1)} % · chord ${cm(b.chord)} cm (closed form ${cm(b.cf)}) · analytic ${cm(b.analytic)} cm`)
if (big.length) { const ph = big.map(b => Math.abs(b.phi)), gr = big.map(b => Math.abs(b.grade) * 100)
  console.log(`their |φ| median ${pct(ph, .5).toFixed(1)}° (p10 ${pct(ph, .1).toFixed(1)}), |grade| median ${pct(gr, .5).toFixed(1)} % (p10 ${pct(gr, .1).toFixed(1)})`) }
worstB.sort((a, b) => b.b - a.b)
console.log(`\nanalytic-frame in-lane 8 m bumps ≥ 15 cm: ${worstB.length} samples (${(worstB.length * H / 1000 / km * 1000).toFixed(1)} m per km). Worst 6 (grade % and radius m at −4 / 0 / +4 m):`)
for (const w of worstB.slice(0, 6)) console.log(`seed ${w.S} ${w.k} @${w.c.toFixed(1)} m: ${(w.b * 100).toFixed(1)} cm (chord ${(w.chord * 100).toFixed(1)}) · grade ${w.g.map(v => v.toFixed(1)).join(' / ')} · R ${w.R.map(v => v.toFixed(0)).join(' / ')}`)
bigA.sort((a, b) => b.analytic - a.analytic)
console.log(`\nanalytic-frame steps ≥ 5 cm at l 3.215: ${bigA.length}. Worst 8:`)
for (const b of bigA.slice(0, 8)) console.log(`seed ${b.S} ${b.k} v${b.i} @${b.c.toFixed(1)} m: φ ${b.phi.toFixed(1)}° grade ${(b.grade * 100).toFixed(1)} % · analytic ${cm(b.analytic)} cm · chord ${cm(b.chord)} cm`)
console.log(`\nframe self-check: ${frameMiss} analytic-frame points resolve > 10 cm off their own lateral (worst ${cm(worstMiss)} cm)`)
if (frameMiss) process.exit(1)
