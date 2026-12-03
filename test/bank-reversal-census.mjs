// RAINY-DAY (BUG-277) — not a gate. The bank-reversal bump on plain road: census, closed-form check, candidate cures.
//
// WHAT IS MEASURED. The tire deck the struts ride (terrain analyticHeight, potholes off) along every run of the alpha
// region (REGION_RADIUS_M disc round the spawn probe base), every 0.5 m, at the center line and at two wheel-track
// pairs: the truck centered on the road (±half track, 0.715 m) and the truck in its lane (outer wheel at 2.5 + 0.715 =
// 3.215 m). PLAIN road only: ≥ END m from a run's ends (connector mouths, junction blends), the camber profile equal to
// the run's own slew march (no junction / crossing / story-cut ease), and the center line on this run's own deck.
//   bump(L)  a track's height minus the mean of the two heights L/2 either side (an L straightedge's mid-ordinate).
//            L = 8 m is the bars' straightedge (DEC-461, connector-bend-bumps: 10 / 15 cm); L = 3 m ≈ the wheelbase
//            (2.85 m). Implied vertical acceleration at V: v²·κ with κ = 8·bump/L² (the circle through the 3 points).
//   bank part  the antisymmetric half (y(+l) − y(−l))/2: the deck's crown and grade cancel, l·sin(bank) is left.
// A REVERSAL is the bank going from ≤ −B° to ≥ +B° (or back) inside one run; a SLEW CORNER is where the march's rate
// limit (roadCamberRate) starts or stops binding. Closed form for a corner with ≥ L/2 of slew on its slewing side:
//   bank bump = l·r·L/4·cos(bank)   (a grade break of l·r on the track; r = 1.5 °/m → 0.0262 rad/m)
// CURES are patched inside this script only (the measured deck ± l·(sin θcure − sin θ)): roadCamberRate 1.0 / 0.75, a
// centered moving average of the current bank over Lb (rounds every corner with a parabola: C1, same rate), and a
// smoothstep over each rate-limited stretch (C1, same length), all applied to the UNROUNDED march (camberRoundM 0); since
// BUG-277 src rounds the bank's corners over 16 m (row 'built'), and slew corners are located on the unrounded march. Cost: the shortfall of the bank's lateral support
// against its own target, g·(tan θtarget − tan θ) on the target's side (speed-independent: a bank carries g·tan θ).
//
// Run: node test/bank-reversal-census.mjs [--seeds=a,b,…] [--radius=2500] [--round=0] [--site]   (--site: the ticket's site only)
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { spawnProbeBase } from './lib/spawn-decision.mjs'

const arg = (n) => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1]
// 12 random seeds drawn 2026-12-01 (crypto.randomInt); seed 6 is a test seed and is not among them.
const SEEDS = (arg('seeds') ?? '1125229830,3171546449,2464351733,4271510899,992939583,2124104682,2736698254,3154372469,3901925821,2567370235,1603405461,3167574237').split(',')
const RAD = +(arg('radius') ?? REGION_RADIUS_M)
const P = { ...RANGER_PARAMS, potholeEnabled: false, ...(arg('round') != null ? { camberRoundM: +arg('round') } : {}) }   // --round=0: src as before BUG-277
const HT = P.trackRear / 2, LANES = [HT, 2.5 + HT], V = 20, G = 9.81, D = 180 / Math.PI
const H = 0.5, END = 30, B = 5, R = (P.roadCamberRate ?? 1.5) / D
const CHORDS = [8, 3]
const pct = (a, q) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }
const cm = (v) => (v * 100).toFixed(1)
const gOf = (bump, L) => V * V * 8 * bump / (L * L) / G

function build (S, R0) {
  const ws = parseWorldSeed(S), road = new RoadSystem(ws, P)
  const water = wirePondNoGo(road, ws, P)
  const { baseX, baseZ } = spawnProbeBase(ws, P)
  road.setRadius(R0 + 300); road.update(new THREE.Vector3(baseX, 0, baseZ))
  const T = makeTerrainHeadless(ws, P, road, { sampleAt: (x, z, s, raw) => water.streamCarveSample(x, z, s, raw) })
  return { ws, road, T, cx: baseX, cz: baseZ }
}
const lerpAt = (arcPos, vals, a) => {
  let lo = 0, hi = arcPos.length - 1
  if (a <= arcPos[0]) return vals[0]; if (a >= arcPos[hi]) return vals[hi]
  while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (arcPos[m] <= a) lo = m; else hi = m }
  return vals[lo] + (vals[hi] - vals[lo]) * (a - arcPos[lo]) / ((arcPos[hi] - arcPos[lo]) || 1)
}
// the run's own slew march with roadCamberRate patched and the BUG-277 corner rounding OFF (script-only): the raw march
const marchAt = (road, e, seed, rate) => {
  const keep = road._params.roadCamberRate, keepR = road._params.camberRoundM
  road._params.roadCamberRate = rate; road._params.camberRoundM = 0
  const r = road._computeCamberArrays(e.points, e.arcOrigin, seed); road._params.roadCamberRate = keep; road._params.camberRoundM = keepR
  return r
}

// One run sampled every H m: deck heights at 0, ±l per lane, bank (profile + own march), plain mask.
function sampleRun (road, T, k, e, opts = {}) {
  const L = e.polyCum.at(-1), a0 = -(e.arcOrigin ?? 0), n = Math.floor(L / H) + 1
  const seed = road._runStartCamber(k)
  const own = road._computeCamberArrays(e.points, e.arcOrigin, seed)
  const tgt = marchAt(road, e, seed, 1e6)   // rate unlimited = the target bank (windowed curvature → saturating bank)
  const raw = marchAt(road, e, seed, P.roadCamberRate ?? 1.5)   // the unrounded march: slew corners are found on it
  const s = new Float64Array(n), th = new Float64Array(n), thOwn = new Float64Array(n), thT = new Float64Array(n), thRaw = new Float64Array(n)
  const yc = new Float64Array(n), gy = new Float64Array(n), x = new Float64Array(n), z = new Float64Array(n)
  const yl = LANES.map(() => [new Float64Array(n), new Float64Array(n)])
  const plain = new Uint8Array(n), rp = {}
  for (let i = 0; i < n; i++) {
    s[i] = i * H
    // BUG-292: the wheel point rides the analytic center line (the curve physics and the ribbon use). The old frame (the
    // polyline + the ±0.25 m chord's normal) swung by φ at each vertex, so its off-centre point jumped 2·l·tan(φ/2) along
    // the road: a fake step of that × grade (up to 58 cm in lane at 19° / 38 %), never in the deck.
    let c, tx, tz
    if (e.centerline && e.clArc) { const sc = lerpAt(e.polyCum, e.clArc, s[i]), t = e.centerline.tangentAt(sc); c = e.centerline.pointAt(sc); tx = t.x; tz = t.z }
    else { c = road.runPointAt(k, s[i]); const q = road.runPointAt(k, Math.min(L, s[i] + 0.25)), p = road.runPointAt(k, Math.max(0, s[i] - 0.25))
      const tl = Math.hypot(q.x - p.x, q.z - p.z) || 1; tx = (q.x - p.x) / tl; tz = (q.z - p.z) / tl }
    x[i] = c.x; z[i] = c.z
    th[i] = road.camberProfile(a0 + s[i], k); thOwn[i] = lerpAt(own.arcPos, own.camberRad, a0 + s[i]); thT[i] = lerpAt(tgt.arcPos, tgt.camberRad, a0 + s[i])
    thRaw[i] = lerpAt(raw.arcPos, raw.camberRad, a0 + s[i])
    gy[i] = road.runProfile(a0 + s[i], k, rp).gradeY
    yc[i] = T.analyticHeight(c.x, c.z, undefined, gy[i] + 1)
    LANES.forEach((l, j) => { for (const sd of [0, 1]) { const g = sd ? -l : l
      yl[j][sd][i] = T.analyticHeight(c.x + tz * g, c.z - tx * g, undefined, gy[i] + 1) } })
    plain[i] = (opts.all || (s[i] >= END && s[i] <= L - END)) && Math.abs(th[i] - thOwn[i]) < 1e-6 && !road.tunnelSpanAt(k, a0 + s[i])
      && (opts.all || Math.hypot(c.x - opts.cx, c.z - opts.cz) <= RAD) ? 1 : 0
  }
  return { k, L, n, s, th, thOwn, thT, thRaw, yc, gy, x, z, yl, plain, a0, e, seed }
}
// mid-ordinate of y over chord L at i (NaN unless all three samples are plain)
const bumpAt = (y, plain, i, L) => { const m = Math.round(L / 2 / H); if (i < m || i + m >= y.length || !plain[i - m] || !plain[i] || !plain[i + m]) return NaN
  return y[i] - (y[i - m] + y[i + m]) / 2 }

// Bank variants (cures) on a sampled run, all in the run's frame (radians per sample).
function variants (road, r) {
  const at = (arr) => Float64Array.from(r.s, (si) => lerpAt(arr.arcPos, arr.camberRad, r.a0 + si))
  const box = (Lb) => { const m = Math.round(Lb / 2 / H), o = Float64Array.from(r.thRaw)
    for (let i = 0; i < r.n; i++) { let a = 0, c = 0; for (let j = Math.max(0, i - m); j <= Math.min(r.n - 1, i + m); j++) { a += r.thRaw[j]; c++ } o[i] = a / c }
    return o }
  const smooth = () => { const o = Float64Array.from(r.thRaw)   // each maximal rate-limited stretch → smoothstep between its ends
    let i = 1
    while (i < r.n) {
      if (Math.abs(r.thRaw[i] - r.thRaw[i - 1]) / H < 0.98 * R) { i++; continue }
      let j = i; while (j < r.n && Math.abs(r.thRaw[j] - r.thRaw[j - 1]) / H >= 0.98 * R && Math.sign(r.thRaw[j] - r.thRaw[j - 1]) === Math.sign(r.thRaw[i] - r.thRaw[i - 1])) j++
      const a = i - 1, b = j - 1, A = r.thRaw[a], Bv = r.thRaw[b]
      for (let q = a; q <= b; q++) { const t = (q - a) / ((b - a) || 1); o[q] = A + (Bv - A) * t * t * (3 - 2 * t) }
      i = j
    }
    return o }
  return {
    'built (src, rounded 16 m since BUG-277)': r.thOwn,
    'march 1.5 °/m, unrounded (before BUG-277)': r.thRaw,
    'rate 1.0 °/m': at(marchAt(road, r.e, r.seed, 1.0)),
    'rate 0.75 °/m': at(marchAt(road, r.e, r.seed, 0.75)),
    'round 8 m (C1)': box(8),
    'round 16 m (C1)': box(16),
    'smoothstep, same length (C1)': smooth(),
  }
}

// ── the ticket's site: seed 3872516096, node (915.0, 157.7) ─────────────────────────────────────────────────
if (process.argv.includes('--site')) {
  const { road, T } = build('3872516096', 400)
  const X = 915.0, Z = 157.7
  let best = null
  for (const [k, e] of road._network) { if (k.endsWith('~p') || !e.polyCum) continue
    for (const [end, p] of [[0, e.points[0]], [1, e.points.at(-1)]]) { if (Math.hypot(p.x - X, p.z - Z) < 1) {
      const r = sampleRun(road, T, k, e, { all: true })
      const near = Array.from(r.th).filter((_, i) => (end ? r.L - r.s[i] : r.s[i]) <= 60)
      const lo = Math.min(...near) * D, hi = Math.max(...near) * D
      console.log(`leg ${k} (end ${end ? 'B' : 'A'} at the node, ${r.L.toFixed(1)} m): bank ${lo.toFixed(1)}° .. ${hi.toFixed(1)}° within 60 m of the node`)
      if (!best || hi - lo > best.sw) best = { r, end, sw: hi - lo }
    } } }
  if (!best) { console.log('site not found'); process.exit(1) }
  const { r, end } = best, dist = (i) => end ? r.L - r.s[i] : r.s[i]
  console.log(`S-bend leg ${r.k}: distance from node · bank · dθ/ds · bank-only bump 8 m at l = ${LANES.map(l => l.toFixed(3)).join(' / ')} · track bump 8 m (worst wheel) at those l`)
  for (let i = 0; i < r.n; i++) { const d = dist(i); if (d > 60 || (Math.round(d * 2) % 4)) continue
    const dth = (r.th[Math.min(r.n - 1, i + 1)] - r.th[Math.max(0, i - 1)]) / (2 * H) * D
    const ones = new Uint8Array(r.n).fill(1)
    const bb = LANES.map((_, j) => bumpAt(Float64Array.from(r.yl[j][0], (v, q) => (v - r.yl[j][1][q]) / 2), ones, i, 8))
    const tb = LANES.map((_, j) => Math.max(Math.abs(bumpAt(r.yl[j][0], ones, i, 8)), Math.abs(bumpAt(r.yl[j][1], ones, i, 8))))
    console.log(`  ${d.toFixed(0).padStart(3)} m  ${(r.th[i] * D).toFixed(1).padStart(6)}°  ${dth.toFixed(2).padStart(6)} °/m  bank ${bb.map(cm).join(' / ')} cm  track ${tb.map(cm).join(' / ')} cm`)
  }
  // derivative evidence: θ' and θ'' around the first rate-limit corner on this leg, at three step sizes
  const k = r.k, a0 = r.a0
  let c0 = -1; for (let i = 1; i < r.n; i++) if (Math.abs(r.th[i] - r.th[i - 1]) / H >= 0.98 * R && Math.abs(r.th[i - 1] - r.th[Math.max(0, i - 2)]) / H < 0.98 * R && dist(i) <= 60) { c0 = i; break }
  if (c0 > 0) {
    const sc = r.s[c0 - 1]; let sk = sc; for (let ss = sc - 1; ss <= sc + 1; ss += 0.01) { const f = (u) => road.camberProfile(a0 + u, k)
      if (Math.abs((f(ss + 0.01) - f(ss)) / 0.01 - (f(ss) - f(ss - 0.01)) / 0.01) > Math.abs((f(sk + 0.01) - f(sk)) / 0.01 - (f(sk) - f(sk - 0.01)) / 0.01)) sk = ss }
    console.log(`slew corner at ${dist(Math.round(sk / H)).toFixed(1)} m from the node (arc ${sk.toFixed(2)}):`)
    for (const h of [1, 0.25, 0.05]) { const f = (u) => road.camberProfile(a0 + u, k) * D
      console.log(`  h ${h} m: θ' before ${((f(sk) - f(sk - h)) / h).toFixed(3)} °/m, after ${((f(sk + h) - f(sk)) / h).toFixed(3)} °/m, θ'' ${((f(sk + h) - 2 * f(sk) + f(sk - h)) / (h * h)).toFixed(2)} °/m²`) }
  }
  process.exit(0)
}

// ── census ──────────────────────────────────────────────────────────────────────────────────────────────────
// Per plain sample and lane pair (worst wheel): TRACK = the measured deck's bump; BANK = the bump of l·sin θ (the bank's
// share, exact: the deck is gradeY + crown + l·sin θ off the connectors); REST = the measured deck minus l·sin θ.
const T8 = 0.3 * G * 64 / 8 / V / V     // 0.3 g at V over an 8 m chord: 5.9 cm
const stat = () => ({ track: [], bank: [], rest: [] })
const base = LANES.map(() => ({ c8: stat(), c3: stat() })), revs = [], corners = [], VARS = {}
let KM = 0, RUNS = 0
const CHK = { steady: 0, nSteady: 0, rate: 0, peakDrop: [] }   // BUG-277: the rounding's own guarantees
for (const S of SEEDS) {
  const t0 = Date.now(), { road, T, cx, cz } = build(S, RAD)
  let km = 0, nRev = 0, nCorner = 0
  for (const [k, e] of road._network) {
    if (k.endsWith('~p') || !e.polyCum || e.polyCum.at(-1) < 2 * END + 10) continue
    const p0 = e.points[0]
    if (Math.hypot(p0.x - cx, p0.z - cz) > RAD + e.polyCum.at(-1)) continue
    const r = sampleRun(road, T, k, e, { cx, cz })
    const offs = []; for (let i = 0; i < r.n; i++) if (r.plain[i]) offs.push(r.yc[i] - r.gy[i])
    if (offs.length < 20) continue
    const off = pct(offs, 0.5)   // the deck check: the center line is this run's own deck (gradeY + crown/clearance)
    for (let i = 0; i < r.n; i++) if (r.plain[i] && Math.abs(r.yc[i] - r.gy[i] - off) > 0.03) r.plain[i] = 0
    RUNS++
    let pn = 0; for (let i = 0; i < r.n; i++) pn += r.plain[i]
    km += pn * H / 1000
    const sb = Float64Array.from(r.th, Math.sin)
    const rest = LANES.map((l, j) => [0, 1].map(sd => Float64Array.from(r.yl[j][sd], (v, q) => v - (sd ? -1 : 1) * l * sb[q])))
    const worst = (f) => { const a = Math.abs(f(0)), b = Math.abs(f(1)); return a > b ? a : b }   // NaN-safe max of two
    const at = (i, j, L) => ({ track: worst(sd => bumpAt(r.yl[j][sd], r.plain, i, L)), bank: LANES[j] * Math.abs(bumpAt(sb, r.plain, i, L)),
      rest: worst(sd => bumpAt(rest[j][sd], r.plain, i, L)) })
    for (let i = 0; i < r.n; i += 2) LANES.forEach((_, j) => { for (const [c, L] of [['c8', 8], ['c3', 3]]) {
      const m = at(i, j, L); if (m.track === m.track) for (const f of ['track', 'bank', 'rest']) base[j][c][f].push(m[f]) } })
    // slew corners: the rate limit starts or stops binding between segment i and i+1
    const lim = (i) => i > 0 && Math.abs(r.thRaw[i] - r.thRaw[i - 1]) / H >= 0.98 * R   // on the unrounded march
    for (let i = 9; i < r.n - 9; i++) {
      if (!r.plain[i] || lim(i) === lim(i + 1)) continue
      nCorner++
      // the ticket's closed form: a held bank meeting a full-rate slew (4 m of each) is a grade break of l·r on the track,
      // so its 8 m mid-ordinate is l·r·L/4·cos θ (3.74 cm at 0.715 m, 16.8 cm at 3.215 m)
      let full = true; for (let q = 1; q <= 8; q++) if (!(lim(i + 1) ? lim(i + q) : lim(i + 1 - q))) full = false
      const other = Math.abs(lim(i + 1) ? r.thRaw[i] - r.thRaw[i - 8] : r.thRaw[i + 8] - r.thRaw[i]) / 4
      const straight = full && other < 0.15 / D
      const s1 = (r.thRaw[i] - r.thRaw[i - 8]) / 4, s2 = (r.thRaw[i + 8] - r.thRaw[i]) / 4
      const closedF = HT * R * 8 / 4 * Math.cos(r.thRaw[i]), pred = HT * Math.abs(bumpAt(sb, r.plain, i, 8))
      const meas = Math.abs(bumpAt(Float64Array.from(r.yl[0][0], (v, q) => (v - r.yl[0][1][q]) / 2), r.plain, i, 8))
      // slope step: the in-lane track's bank part, slope over 0.5 m 1 m after vs 1 m before, worst within ±8 m (l·r = 8.4 % at a C0 corner)
      let sstep = 0; for (let q = Math.max(2, i - 16); q <= Math.min(r.n - 3, i + 16); q++) if (r.plain[q - 2] && r.plain[q + 2])
        sstep = Math.max(sstep, LANES[1] * Math.abs((sb[q + 2] - sb[q + 1]) - (sb[q - 1] - sb[q - 2])) / H)
      if (meas === meas) corners.push({ i, dRate: Math.abs(s2 - s1) * D, straight, closedF, pred, meas, sstep, m8: LANES.map((_, j) => at(i, j, 8)) })
    }
    // reversals: the bank from ≤ −B° to ≥ +B° (or back) inside one plain stretch
    const V0 = variants(road, r)
    let side = 0, peak = 0, peakI = 0, leave = 0
    for (let i = 0; i < r.n; i++) {
      const t = r.thOwn[i] * D
      if (!r.plain[i]) { side = 0; continue }
      if (side && Math.sign(t) === side) { if (Math.abs(t) > Math.abs(peak)) { peak = t; peakI = i } if (Math.abs(t) >= B) leave = i }
      if (Math.abs(t) >= B && Math.sign(t) !== side) {
        if (side) {
          let j = i; while (j + 1 < r.n && r.plain[j + 1] && Math.abs(r.thOwn[j + 1]) >= Math.abs(r.thOwn[j]) && Math.sign(r.thOwn[j + 1]) === Math.sign(t)) j++
          const a = Math.max(0, peakI - 8), b = Math.min(r.n - 1, j + 8)
          let rt = 0; for (let q = leave + 1; q <= i; q++) rt += Math.abs(r.thRaw[q] - r.thRaw[q - 1]); rt /= ((i - leave) * H || 1)
          const ev = { S, k, x: r.x[i], z: r.z[i], swing: Math.abs(peak) + Math.abs(r.thOwn[j] * D), slewLimited: rt >= 0.95 * R, m: LANES.map(() => ({ track: 0, bank: 0, rest: 0 })) }
          for (let q = a; q <= b; q++) LANES.forEach((_, ln) => { const m = at(q, ln, 8); for (const f of ['track', 'bank', 'rest']) if (m[f] > ev.m[ln][f]) ev.m[ln][f] = m[f] })
          revs.push(ev); nRev++
          const aa = Math.max(0, a - 32), bb = Math.min(r.n - 1, b + 32)
          for (const [name, th] of Object.entries(V0)) {
            const VV = VARS[name] ??= { track: LANES.map(() => []), bank: LANES.map(() => []), cost: [] }
            const sc = Float64Array.from(th, Math.sin)
            LANES.forEach((l, ln) => { let w = 0, wb = 0
              for (const sd of [0, 1]) { const y = Float64Array.from(rest[ln][sd], (v, q) => v + (sd ? -1 : 1) * l * sc[q])
                for (let q = aa; q <= bb; q++) { const v = Math.abs(bumpAt(y, r.plain, q, 8)); if (v > w) w = v } }
              for (let q = aa; q <= bb; q++) { const v = l * Math.abs(bumpAt(sc, r.plain, q, 8)); if (v > wb) wb = v }
              VV.track[ln].push(w); VV.bank[ln].push(wb) })
          }
        }
        side = Math.sign(t); peak = t; peakI = i; leave = i
      }
    }
    // BUG-277 checks: a steady corner (the raw march within ±0.1° over the 16 m window) keeps its bank; the rate stays ≤ R
    let pkR = 0, pkB = 0
    for (let i = 16; i < r.n - 16; i++) { if (!r.plain[i]) continue
      let lo = Infinity, hi = -Infinity; for (let q = -16; q <= 16; q++) { const v = r.thRaw[i + q]; if (v < lo) lo = v; if (v > hi) hi = v }
      if (hi - lo < 0.1 / D && Math.abs(r.thRaw[i]) > 2 / D) { CHK.nSteady++; CHK.steady = Math.max(CHK.steady, Math.abs(r.thOwn[i] - r.thRaw[i])) }
      if (r.plain[i - 1]) CHK.rate = Math.max(CHK.rate, Math.abs(r.thOwn[i] - r.thOwn[i - 1]) / H)
      pkR = Math.max(pkR, Math.abs(r.thRaw[i])); pkB = Math.max(pkB, Math.abs(r.thOwn[i])) }
    if (pkR > 2 / D) CHK.peakDrop.push((pkR - pkB) * D)
    for (const [name, th] of Object.entries(V0)) {   // cost: the bank's support short of its target, every 1 m of plain road
      const VV = VARS[name] ??= { track: LANES.map(() => []), bank: LANES.map(() => []), cost: [] }
      for (let i = 0; i < r.n; i += 2) if (r.plain[i]) { const tg = r.thT[i]; VV.cost.push(Math.max(0, Math.sign(tg) * (Math.tan(tg) - Math.tan(th[i])))) }
    }
  }
  KM += km
  console.log(`seed ${S}: ${km.toFixed(1)} km plain road, ${nRev} reversals, ${nCorner} slew corners  (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
}

const mx = (a) => a.reduce((m, v) => (v > m ? v : m), -Infinity)
const d4 = (a) => `${cm(pct(a, 0.5))} / ${cm(pct(a, 0.9))} / ${cm(pct(a, 0.99))} / ${cm(mx(a))}`
const share = (a, t) => `${(100 * a.filter(v => v > t).length / (a.length || 1)).toFixed(1)} %`
console.log(`\n${SEEDS.length} seeds, ${RUNS} runs, ${KM.toFixed(1)} km of plain road (r ≤ ${RAD} m of the spawn probe base)`)
const sl = revs.filter(e => e.slewLimited)
console.log(`reversals (bank ≤ −${B}° → ≥ +${B}° in one run): ${revs.length} = ${(revs.length / KM).toFixed(2)} per km; at the slew limit ${sl.length}; swing median ${pct(revs.map(e => e.swing), 0.5).toFixed(1)}°, p90 ${pct(revs.map(e => e.swing), 0.9).toFixed(1)}°, worst ${mx(revs.map(e => e.swing)).toFixed(1)}°`)
console.log(`slew corners (rate limit starts/stops binding): ${corners.length} = ${(corners.length / KM).toFixed(2)} per km; rate change at the corner median ${pct(corners.map(c => c.dRate), 0.5).toFixed(2)} °/m`)
console.log(`bumps are median / p90 / p99 / worst, cm, 8 m straightedge unless said; worst wheel of the pair; 0.3 g at ${V} m/s = ${cm(T8)} cm`)
LANES.forEach((l, j) => {
  const B8 = base[j].c8, B3 = base[j].c3
  console.log(`\n— wheel tracks ±${l.toFixed(3)} m (${j ? 'truck in its lane: outer wheel' : 'truck centred'})`)
  console.log(`  all plain road, every 1 m: track ${d4(B8.track)} · bank part ${d4(B8.bank)} · rest ${d4(B8.rest)}; track > 0.3 g ${share(B8.track, T8)}, > 10 cm ${share(B8.track, 0.10)}`)
  console.log(`  all plain road, 3 m chord: track ${d4(B3.track)} · bank part ${d4(B3.bank)} · rest ${d4(B3.rest)}  (0.3 g at 3 m = ${cm(0.3 * G * 9 / 8 / V / V)} cm)`)
  for (const [nm, set] of [['per reversal', revs], ['  at slew limit', sl], ['per slew corner', corners.map(c => ({ m: c.m8.map(x => x) }))]]) {
    const tr = set.map(e => e.m[j].track), bk = set.map(e => e.m[j].bank), rs = set.map(e => e.m[j].rest)
    console.log(`  ${nm}: track ${d4(tr)} (> 0.3 g ${share(tr, T8)}, > 10 cm ${share(tr, 0.10)}, > 15 cm ${share(tr, 0.15)}) · bank part ${d4(bk)} (> 0.3 g ${share(bk, T8)}) · rest ${d4(rs)}`)
  }
})
{ const a = corners.map(c => c.sstep); console.log(`\nslew corner, in-lane bank part slope step (0.5 m slopes, 1.5 m apart): median ${(100 * pct(a, 0.5)).toFixed(2)} %, p90 ${(100 * pct(a, 0.9)).toFixed(2)} %, worst ${(100 * mx(a)).toFixed(2)} % (C0 corner l·r = ${(100 * LANES[1] * R).toFixed(1)} %)`) }
const st = corners.filter(c => c.straight)
const rat = (f) => { const a = st.map(f).filter(v => v === v && isFinite(v)); return `median ${pct(a, 0.5).toFixed(3)}, p10 ${pct(a, 0.1).toFixed(3)}, p90 ${pct(a, 0.9).toFixed(3)}` }
console.log(`\nclosed form, l·r·L/4·cos θ at l = ${HT} (a held bank (|θ'| < 0.15 °/m) meeting 4 m of full-rate slew, n ${st.length} of ${corners.length}):`)
console.log(`  profile's own bank bump / closed form: ${rat(c => c.pred / c.closedF)}`)
console.log(`  measured deck's antisymmetric bump / closed form: ${rat(c => c.meas / c.closedF)}`)
{ const q = corners.map(c => c.meas / c.pred).filter(v => isFinite(v)); console.log(`  every slew corner: measured deck's antisymmetric bump / the profile's l·sin θ bump: median ${pct(q, 0.5).toFixed(3)}, p10 ${pct(q, 0.1).toFixed(3)}, p90 ${pct(q, 0.9).toFixed(3)} (n ${q.length})`) }
for (const e of revs.slice().sort((a, b) => b.m[1].track - a.m[1].track).slice(0, 3))
  console.log(`  worst reversal: seed ${e.S} (${e.x.toFixed(1)}, ${e.z.toFixed(1)}) ${e.k}, swing ${e.swing.toFixed(1)}°: track ${cm(e.m[0].track)} / ${cm(e.m[1].track)} cm, bank part ${cm(e.m[0].bank)} / ${cm(e.m[1].bank)} cm`)
console.log(`\nBUG-277 rounding: steady-corner bank (raw within ±0.1° over 16 m, |bank| > 2°) built − raw: worst ${(CHK.steady * D).toFixed(4)}° (n ${CHK.nSteady}); built bank rate worst ${(CHK.rate * D).toFixed(3)} °/m (limit ${(R * D).toFixed(2)}); run peak |bank| drop median ${pct(CHK.peakDrop, 0.5).toFixed(3)}°, p90 ${pct(CHK.peakDrop, 0.9).toFixed(3)}°, worst ${mx(CHK.peakDrop).toFixed(3)}° (n ${CHK.peakDrop.length} runs)`)
console.log(`\ncures at every reversal (worst over its window ±16 m; median / p90 / worst cm) · cost over all plain road (bank support short of target)`)
console.log(`variant | bank part centred | bank part in lane | track in lane | in lane > 0.3 g | short > 0.02 g | short p99 / worst (g)`)
for (const [name, VV] of Object.entries(VARS)) {
  const f = (a) => `${cm(pct(a, 0.5))} / ${cm(pct(a, 0.9))} / ${cm(mx(a))}`
  console.log(`${name} | ${f(VV.bank[0])} | ${f(VV.bank[1])} | ${f(VV.track[1])} | ${share(VV.track[1], T8)} | ${share(VV.cost, 0.02)} | ${pct(VV.cost, 0.99).toFixed(3)} / ${mx(VV.cost).toFixed(3)}`)
}
