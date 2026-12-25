/**
 * src/road-signs.js — FEAT-72 / FEAT-279: warning signs DERIVED from the built road (DEC-501, owner 2026-11-20:
 * "derived only, and a gate fails on any false sign"; DEC-512, owner 2026-11-27: the second round).
 *
 * A sign is a reading of the registered network, never a scatter: the run's deck points give the bend and the grade, the
 * run ends give the junction and its legs, and PAR'S OWN speed profile (par.js computePar over the run, the same
 * reference driver that prices every mission) gives how fast you arrive at each bend. Pure: a function of
 * (road, height, water, region), no randomness, so the same seed stands the same signs (SM-INV-12) and nothing is saved.
 * main.js calls it once per story region behind the loading screen; the signs then stream in through FEAT-278's clutter
 * queue and are knocked like the lawn furniture (DEC-501 "knocked flying as a rigid body; it stands again when its patch
 * re-streams" = DEC-473's ornament path). Gate: test/road-signs.mjs.
 *
 * The bend readings, per travel direction: a bend's APPROACH speed is par's peak since the last bend's exit (the
 * straightaway before it), its LIMIT is par's curvature envelope at its tightest (√(μgR) at par's μ), and its ADVISORY speed is
 * √(0.25 g · R) (DEC-501 "0.25 g, a real road's comfort").
 *   signCurves    a SERIES (W1-5): two or more bends needing ≥ seriesDropKmh of slowing, each entered < seriesGapM after
 *                 the last one's exit. Mirrored so the S starts the way the first bend turns. DEC-512: it stands about
 *                 seriesAtM before the first bend ("move it up to about 25 meters from the winding section").
 *   signHairpin   every bend turning ≥ hairpinDeg (W1-11, DEC-501 "every hairpin"; DEC-512 "hairpin signs"). Mirrored.
 *   signAdv<mph><L|R>  DEC-512's advisory double sign: the bend's hand in a diamond (W1-1 turn at ≤ 30, W1-2 curve
 *                 above) over a W13-1P MPH plaque, at a lone bend (not a hairpin, not in a series) whose approach is ≥
 *                 advisoryDropKmh over its limit (owner 2026-11-28, DEC-525: "15km threshold"). Posted: the advisory speed to
 *                 the nearest of ADVISORY_MPH (so below 15 → 10, above 55 → 60), never above the limit (none fits →
 *                 exempt) and always below the approach (else no sign: the bend needs no slowing at its posted speed).
 *   signGrade     facing DOWNHILL traffic at the top of ≥ 15 % down held ≥ 150 m (DEC-501), gaps < 20 m bridged.
 *   signTee+Stop  every stem of a 3-way (the leg outside _throughPair's most anti-parallel pair): T sign 60–120 m back,
 *                 STOP at the mouth (DEC-501 "T sign and STOP on every stem").
 *   signCross+Stop every approach to a ≥ 4-way gets the crossroad sign; its two minor legs also get the STOP.
 * NOT placed: signRockslide (DEC-512 "Remove all rock slide area signs": DEC-507 stands them on the expedition-camp leg
 * once its slides are built), signIcy (no ice). Not built: the grade-percent plaque, the hidden side-road sign.
 *
 * CLEARANCE RULE (every sign): on the travel-right, 7 m (else 6 m) from the centerline (2 m or 1 m out on the 2.5 m
 * shoulder, never the asphalt), else the same on the left; no other road's asphalt within asphaltClearM; outside every junction pad, every POI lot and every POI parking spot (BUG-287;
 * keepOut padClearM); not in a tunnel span ± tunnelClearM (3 m: a STOP fits between a portal and the pad it opens onto, BUG-262); not in a pond or a stream channel; the ground under it within
 * maxDeckDy of the deck (so never on a bridge, a causeway fill, in a bore or a cut face); clear of another sign by
 * minGapM; inside the region disc. A spot that fails slides along the road inside the sign's window; none fits → the
 * hazard is EXEMPT with its reason (the gate counts those).
 */

import { computePar, PAR_REF } from './par.js'
import { SURFACES } from '../data/road-surface.js'
import { runAt } from './rockslide.js'
import { throughPair } from './road.js'
import { overDropZone } from './poi.js'   // BUG-287: a POI's parking spot, in its own frame

/** The posted values: the owner, 2026-11-27 (round-2 card): "do signs every 10mph". */
export const ADVISORY_MPH = [10, 20, 30, 40, 50, 60]
const MPH = 0.44704   // m/s

export const SIGN_PARAMS = {
    ds: 2,                // m, resample step along a run (the census's)
    kWin: 5,              // samples each side for the 3-point curvature / the grade difference (±10 m)
    bendR: 300,           // m: a bend is a same-hand stretch tighter than this…
    bendTurnDeg: 10,      // …turning at least this
    hairpinDeg: 135,      // the dive's census: a hairpin turns this much or more
    seriesDropKmh: 15,    // a series' bends each need this much slowing (the census's "winding road")
    seriesGapM: 150,      // the next bend entered this soon after the last one's exit
    seriesAtM: 25, seriesMaxM: 60,   // DEC-512: a winding sign stands ~25 m before the series, never further than this
    advisoryDropKmh: 15,  // owner 2026-11-28 (DEC-525; was 10, DEC-520): a lone bend's sign when the approach is this much over its limit
    advisoryG: 0.25,      // DEC-501: the advisory lateral acceleration (the posted speed and where its sign stands)
    reactS: 1.5, comfortBrake: 3.4,   // the dive: reaction time [s], comfortable deceleration [m/s²]
    gradeMin: 0.15, gradeHoldM: 150, gradeGapM: 20,   // DEC-501 + the census's gap bridge
    teeM: [60, 120],      // the dive: T / crossroad sign this far back from the node
    stopMaxM: 45,         // STOP: the first clear spot walking back from the node, at most this far
    // m from the centerline, tried in order: roadHalfWidth 5 + 2 (or 1) of the 2.5 m shoulder, travel-right; then the
    // left shoulder (MUTCD 2A: where the right is obstructed), mostly an oblique mouth whose right side hugs the other road
    sideM: [7, 6, -7, -6],
    asphaltClearM: 6,     // m: another road's centerline at least this far (its 5 m asphalt + 1)
    padClearM: 1, tunnelClearM: 3, maxDeckDy: 1.0, minGapM: 12, edgeM: 30,
    slideStepSeatM: 2,    // m between tries when a spot fails
    // A grade that starts at its run's start node has its approach on another road: the sign may stand this far INTO
    // it (still true there: ≥ 120 m of the 150 m descent left). A bend's sign never stands inside a bend.
    gradeInM: 30,
}

const G = 9.81

// ── Run geometry (the census's readings, on the registered deck points) ──────────────────────────────

export function resample (e, ds) {
    const pc = e.polyCum, pts = e.points, L = pc[pc.length - 1]
    const n = Math.max(2, Math.ceil(L / ds)), out = []
    let j = 0
    for (let i = 0; i <= n; i++) {
        const s = L * i / n
        while (j < pc.length - 2 && pc[j + 1] < s) j++
        const t = (s - pc[j]) / Math.max(1e-9, pc[j + 1] - pc[j])
        const a = pts[j], b = pts[j + 1]
        out.push({ s, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t })
    }
    return out
}

/** Signed κ (+ = a right turn traveling +arc) from the 3-point circle at ±k samples, and the grade over the same span. */
export function runReadings (S, k) {
    const n = S.length, kap = new Float64Array(n), gr = new Float64Array(n)
    for (let i = 0; i < n; i++) {
        const a = S[Math.max(0, i - k)], b = S[i], c = S[Math.min(n - 1, i + k)]
        const abx = b.x - a.x, abz = b.z - a.z, bcx = c.x - b.x, bcz = c.z - b.z, acx = c.x - a.x, acz = c.z - a.z
        const d = Math.hypot(abx, abz) * Math.hypot(bcx, bcz) * Math.hypot(acx, acz)
        kap[i] = d > 1e-9 ? 2 * (abx * bcz - abz * bcx) / d : 0
        gr[i] = (c.y - a.y) / Math.max(1e-6, c.s - a.s)
    }
    return { kap, gr }
}

/** Par's reference speed (computePar's profile over this one run, src/par.js) at each of the run's n samples, in TRAVEL
 *  order. The same reference driver that prices every mission: from rest at the run's start, to rest at its end. */
function parSpeeds (road, e, dir, n) {
    const ed = e.cellA && e.cellB && road.edgeParData(e.cellA, e.cellB)
    const v = new Float64Array(n)
    if (!ed) return v
    const L = ed.centerline.length
    const { speeds } = computePar([{ centerline: ed.centerline, gradeAt: ed.gradeAt, s0: dir > 0 ? 0 : L, s1: dir > 0 ? L : 0 }])
    const N = speeds.length
    if (N < 2) return v
    for (let t = 0; t < n; t++) v[t] = speeds[Math.round(t / (n - 1) * (N - 1))]
    return v
}

/** The posted value: √(advisoryG · g · R) to the nearest of ADVISORY_MPH (ties down), never above `vLim` [m/s]; null if
 *  even the lowest is. */
export function postedMph (R, vLim, P = SIGN_PARAMS) {
    const adv = Math.sqrt(P.advisoryG * G * R) / MPH
    const ok = ADVISORY_MPH.filter(m => m * MPH <= vLim + 1e-9)
    if (!ok.length) return null
    return ok.reduce((b, m) => Math.abs(m - adv) < Math.abs(b - adv) ? m : b)
}

/** Same-hand stretches with |κ| ≥ 1/bendR turning ≥ bendTurnDeg: [{ i0, i1, imin, R, turn (signed rad, +arc sense) }]. */
export function bendsOf (kap, P) {
    const out = [], n = kap.length, kMin = 1 / P.bendR
    for (let i = 0; i < n;) {
        if (Math.abs(kap[i]) < kMin) { i++; continue }
        const sg = Math.sign(kap[i]); let j = i, imin = i, turn = 0
        while (j < n && Math.abs(kap[j]) >= kMin && Math.sign(kap[j]) === sg) {
            if (Math.abs(kap[j]) > Math.abs(kap[imin])) imin = j
            turn += kap[j] * P.ds; j++
        }
        if (Math.abs(turn) >= P.bendTurnDeg * Math.PI / 180) out.push({ i0: i, i1: j - 1, imin, R: 1 / Math.abs(kap[imin]), turn })
        i = j
    }
    return out
}

/**
 * One run's geometric hazards per travel direction: [{ type: 'series' | 'hairpin' | 'advisory' | 'grade' | 'end', dir,
 * h (hazard start arc), dWant, … }]. Bends carry right (the first bend turns right), R, vA (approach, m/s), vLim (par's
 * curvature limit in it), lo (the arc the bend's approach starts at: the last bend's exit or the run's start). Exported for the gate.
 */
export function runHazards (road, e, P = SIGN_PARAMS) {
    const S = resample(e, P.ds), n = S.length, L = S[n - 1].s
    const { kap, gr } = runReadings(S, P.kWin)
    const grip = SURFACES[e.surface]?.grip ?? 1   // FEAT-423: a loose bend is posted for what it holds, as par prices it
    P = { ...P, advisoryG: P.advisoryG * grip }
    const bends = bendsOf(kap, P), out = []
    const step = L / (n - 1)
    for (const dir of [1, -1]) {
        const v = parSpeeds(road, e, dir, n)
        const ti = (i) => dir > 0 ? i : n - 1 - i          // sample index → travel index (and back: it is an involution)
        const arcT = (t) => dir > 0 ? t * step : L - t * step
        // every bend in travel order with its approach (par's peak since the last bend's exit) and its limit (par's low in it)
        const order = (dir > 0 ? bends : [...bends].reverse()).map(b => ({ b, entry: ti(dir > 0 ? b.i0 : b.i1), exit: ti(dir > 0 ? b.i1 : b.i0) }))
        let prevExit = 0
        for (const o of order) {
            let vA = 0
            for (let t = prevExit; t <= o.entry; t++) vA = Math.max(vA, v[t])
            const vLim = Math.sqrt(PAR_REF.mu * grip * G * o.b.R)   // computePar's envelope (its step 1) at the bend's tightest
            Object.assign(o, { vA, vLim, lo: arcT(prevExit), loM: prevExit * step, entryM: o.entry * step, exitM: o.exit * step,
                right: dir * o.b.turn > 0, hairpin: Math.abs(o.b.turn) >= P.hairpinDeg * Math.PI / 180,
                drop: (vA - vLim) * 3.6 })
            prevExit = o.exit
        }
        // series: chains of bends each needing ≥ seriesDropKmh, entered < seriesGapM after the last one's exit
        let chain = null, lastExit = -Infinity
        const flush = () => { if (chain?.members.length >= 2) { for (const m of chain.members) m.inSeries = true; out.push(chain.hz) } }
        for (const o of order) {
            if (o.drop < P.seriesDropKmh) continue
            if (chain && o.entryM - lastExit < P.seriesGapM) chain.members.push(o)
            else {
                flush()
                chain = { members: [o], hz: { type: 'series', dir, h: arcT(o.entry), lo: o.lo, dWant: P.seriesAtM, right: o.right, R: o.b.R,
                    firstM: o.exitM - o.entryM, vA: o.vA, vLim: o.vLim } }
            }
            lastExit = o.exitM
        }
        flush()
        // hairpins (every one), then lone bends the approach overruns by ≥ advisoryDropKmh. Each sign stands where a driver
        // arriving at vA reacts and brakes comfortably to the bend's advisory speed (the dive's d = vA·t + (vA² − v²) / 2b).
        for (const o of order) {
            const vAdv = Math.sqrt(P.advisoryG * G * o.b.R)
            const dWant = o.vA * P.reactS + Math.max(0, o.vA * o.vA - vAdv * vAdv) / (2 * P.comfortBrake)
            const base = { dir, h: arcT(o.entry), lo: o.lo, dWant, right: o.right, R: o.b.R, vA: o.vA, vLim: o.vLim, firstM: o.exitM - o.entryM }
            if (o.hairpin) out.push({ type: 'hairpin', ...base })
            else if (!o.inSeries && o.drop >= P.advisoryDropKmh) {
                const mph = postedMph(o.b.R, o.vLim, P)
                if (mph == null || mph * MPH < o.vA) out.push({ type: 'advisory', ...base, mph })
            }
        }
        // grade: travel-downhill ≥ gradeMin, gaps < gradeGapM bridged, held ≥ gradeHoldM
        let len = 0, gap = 0, t0 = -1
        const close = () => {
            if (len >= P.gradeHoldM) out.push({ type: 'grade', dir, h: arcT(t0), dWant: Math.max(30, v[t0] * P.reactS), lenM: len })
            len = 0; gap = 0; t0 = -1
        }
        for (let t = 0; t < n; t++) {
            if (-dir * gr[ti(t)] >= P.gradeMin) { if (t0 < 0) t0 = t; len += P.ds + gap; gap = 0 }
            else if (len > 0) { gap += P.ds; if (gap >= P.gradeGapM) close() }
        }
        close()
        // par's speed 90 m before the run end (for the junction signs' setback)
        out.push({ type: 'end', dir, vEnd: v[Math.max(0, n - 1 - Math.round(90 / P.ds))] })
    }
    return out
}

// ── Junctions ────────────────────────────────────────────────────────────────────────────────────

/** Every node with ≥ 3 legs: nodeKey → { x, z, legs: [{ key, e, atStart, wx, wz, minor }] }. minor = outside the through pair. */
export function junctionLegs (road) {
    const nodes = new Map()
    const add = (id, key, e, atStart) => {
        if (!id) return
        const k = `${id[0]},${id[1]},${id[2]}`
        const p = atStart ? e.points[0] : e.points[e.points.length - 1]
        const st = road._strandAtEnd(e.points, atStart)
        if (!st) return
        if (!nodes.has(k)) nodes.set(k, { id, x: p.x, z: p.z, legs: [] })
        nodes.get(k).legs.push({ key, e, atStart, wx: st.wx, wz: st.wz })
    }
    for (const [key, e] of road._network) {
        if (!e.points || e.points.length < 3 || !e.polyCum || !e.cellA || !e.cellB) continue
        // Which node sits at which end: by distance (a trimmed run's ends are near, not on, its nodes).
        const pa = road._nodePos(e.cellA), p0 = e.points[0]
        const aAtStart = !pa || Math.hypot(p0.x - pa.x, p0.z - pa.z) <= Math.hypot(e.points.at(-1).x - pa.x, e.points.at(-1).z - pa.z)
        add(e.cellA, key, e, aAtStart)
        add(e.cellB, key, e, !aAtStart)
    }
    for (const [k, n] of nodes) {
        if (n.legs.length < 3) { nodes.delete(k); continue }
        const pair = throughPair(n.legs, road._promoted?.get(k)?.axis) || []
        n.legs.forEach((l, i) => { l.minor = !pair.includes(i) })
    }
    return nodes
}

// ── Seating ──────────────────────────────────────────────────────────────────────────────────────

/**
 * The first clear spot for a sign facing travel `dir` on run e, `dist` m before arc h, trying the distances in `tries`
 * order. Returns { x, y, z, yaw, s, dist }, or { why } (each failed check's count) when none fits.
 */
export function seat (ctx, e, h, dir, tries, placed) {
    const { road, height, isWater, inRegion, P } = ctx
    const L = e.polyCum[e.polyCum.length - 1], why = {}
    const no = (r) => { why[r] = (why[r] || 0) + 1 }
    for (const dist of tries) {
        const s = h - dir * dist
        if (s < 0 || s > L) { no('off the run'); continue }
        if (e.tunnelSpans?.some(sp => s > sp.s0 - P.tunnelClearM && s < sp.s1 + P.tunnelClearM)) { no('tunnel'); continue }
        const c = runAt(e.points, e.polyCum, s)
        const tx = dir * c.tx, tz = dir * c.tz
        for (const side of P.sideM) {
        const x = c.x - tz * side, z = c.z + tx * side          // + = travel-right
        if (!inRegion(x, z)) { no('region'); continue }
        const nr = road.queryNearest(x, z, P.asphaltClearM + 2)
        if (nr && Math.hypot(nr.point.x - x, nr.point.z - z) < P.asphaltClearM) { no('asphalt'); continue }
        if (road.junctionPadBlocked(x, z, P.padClearM)) { no('junction pad'); continue }
        if (road.poiPadBlocked(x, z, P.padClearM)) { no('POI lot'); continue }
        // BUG-287: nor in a POI's parking spot (FEAT-318's shoulder strip, or the model's own PARK box), which reaches out of the lot onto the shoulder
        if (road._padsAll?.some(q => q.park && overDropZone(q, x, z, P.padClearM, q.park))) { no('parking spot'); continue }
        if (isWater(x, z)) { no('water'); continue }
        const y = height(x, z), deck = road.sampleRoadTopY(c.x, c.z) ?? c.y   // the driven surface (a junction blends it)
        if (Math.abs(y - deck) > P.maxDeckDy) { no('ground off the deck'); continue }
        if (placed.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < P.minGapM ** 2)) { no('another sign'); continue }
        return { x, y, z, yaw: Math.atan2(tx, tz), s, dist, side }   // the face (model −Z) looks back at the oncoming truck
        }
    }
    return { why: Object.entries(why).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(', ') }
}

const range = (a, b, step) => { const o = []; for (let d = a; d <= b + 1e-9; d += step) o.push(d); return o }
/** dWant first, then alternately further and nearer, inside [lo, hi]. */
const around = (want, lo, hi, step) => {
    const o = [], w = Math.min(hi, Math.max(lo, want))
    for (let k = 0; ; k++) {
        const a = w + k * step, b = w - k * step
        if (a > hi && b < lo) return o
        if (a <= hi) o.push(a)
        if (k && b >= lo) o.push(b)
    }
}

// ── The whole region ─────────────────────────────────────────────────────────────────────────────

/**
 * Every Tier 1 sign of a region. `height(x, z)` = the carved ground (terrain analyticHeight), `isWater(x, z)` = pond or
 * stream channel, region = { x, z, r }. Returns { signs: [{ key, x, y, z, yaw, mirror, claim, runKey, s, dir, dist }],
 * exempt: [{ claim, runKey, dir, h, why }], hazards } — `hazards` counts what met a threshold (signed + exempt).
 */
export function placeRoadSigns (road, { height, isWater = () => false, region, P = SIGN_PARAMS }) {
    const inRegion = (x, z) => Math.hypot(x - region.x, z - region.z) <= region.r
    const inCore = (x, z) => Math.hypot(x - region.x, z - region.z) <= region.r - P.edgeM
    const ctx = { road, height, isWater, inRegion, P }
    const signs = [], exempt = []
    const put = (key, claim, e, runKey, h, dir, tries, extra = {}) => {
        const sp = seat(ctx, e, h, dir, tries, signs)
        if (sp.why == null) signs.push({ key, claim, runKey, dir, h, ...sp, mirror: false, ...extra })
        else exempt.push({ claim, runKey, dir, h, why: sp.why })
    }
    const runs = [...road._network].filter(([, e]) => e.points?.length >= 3 && e.polyCum)
    const hz = new Map(runs.map(([k, e]) => [k, runHazards(road, e, P)]))

    // 1. Junctions first: their spots are the tightest.
    for (const n of junctionLegs(road).values()) {
        if (!inCore(n.x, n.z)) continue
        const deg = n.legs.length
        for (const l of n.legs) {
            const e = l.e, L = e.polyCum.at(-1), dir = l.atStart ? -1 : 1, h = l.atStart ? 0 : L
            const vEnd = hz.get(l.key).find(o => o.type === 'end' && o.dir === dir).vEnd
            const dT = P.reactS * vEnd + vEnd * vEnd / (2 * P.comfortBrake)
            if (l.minor) put('signStop', deg === 3 ? 'stop3' : 'stop4', e, l.key, h, dir, range(0, P.stopMaxM, P.slideStepSeatM), { node: n.id })
            if (deg === 3 && l.minor) put('signTee', 'tee', e, l.key, h, dir, around(dT, P.teeM[0] - 20, P.teeM[1] + 30, P.slideStepSeatM), { node: n.id })
            if (deg >= 4) put('signCross', 'cross', e, l.key, h, dir, around(dT, P.teeM[0] - 20, P.teeM[1] + 30, P.slideStepSeatM), { node: n.id })
        }
    }
    // 2. Grades, then the bends. A bend's sign stands on its own approach: never inside the bend before it.
    const BEND_KEY = { series: () => 'signCurves', hairpin: () => 'signHairpin', advisory: (o) => `signAdv${o.mph}${o.right ? 'R' : 'L'}` }
    for (const type of ['grade', 'series', 'hairpin', 'advisory']) for (const [key, e] of runs) for (const o of hz.get(key)) {
        if (o.type !== type) continue
        const c = runAt(e.points, e.polyCum, o.h)
        if (!inCore(c.x, c.z)) continue
        if (type === 'grade') { put('signGrade', 'grade', e, key, o.h, o.dir, around(o.dWant, -P.gradeInM, o.dWant + 100, P.slideStepSeatM)); continue }
        if (type === 'advisory' && o.mph == null) { exempt.push({ claim: type, runKey: key, dir: o.dir, h: o.h, why: 'tighter than the lowest posted speed' }); continue }
        const room = Math.abs(o.h - o.lo)   // the approach: back to the last bend's exit (or the run's start)
        const tries = type === 'series' ? around(o.dWant, 10, Math.min(P.seriesMaxM, room), P.slideStepSeatM)
            : around(o.dWant, 0, Math.min(o.dWant + 100, room), P.slideStepSeatM)
        put(BEND_KEY[type](o), type, e, key, o.h, o.dir, tries,
            type === 'advisory' ? { mph: o.mph } : { mirror: !o.right })
    }
    return { signs, exempt }
}
