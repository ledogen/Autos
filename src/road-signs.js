/**
 * src/road-signs.js — FEAT-72 / FEAT-279 Tier 1: warning signs DERIVED from the built road (DEC-501, owner 2026-11-20:
 * "derived only, and a gate fails on any false sign").
 *
 * A sign is a reading of the registered network, never a scatter: the run's deck points give the bend and the grade, the
 * run ends give the junction and its legs, the slide finder (rockslide.js candidateAt) gives the cut. Pure: a function of
 * (road, height, water, region), no randomness, so the same seed stands the same signs (SM-INV-12) and nothing is saved.
 * main.js calls it once per story region behind the loading screen; the signs then stream in through FEAT-278's clutter
 * queue and are knocked like the lawn furniture (DEC-501 "knocked flying as a rigid body; it stands again when its patch
 * re-streams" = DEC-473's ornament path). Gate: test/road-signs.mjs.
 *
 * Tier 1 = the shipped models (ASSET-31) where each is honest (the dive, FEAT-279-signs.html §4):
 *   signCurves    a SERIES: two or more bends needing ≥ seriesDropKmh of slowing, each entered < seriesGapM after the
 *                 last one's exit (the dive's census rule). Mirrored so the S starts the way the first bend turns.
 *   signGrade     facing DOWNHILL traffic at the top of ≥ 15 % down held ≥ 150 m (DEC-501), gaps < 20 m bridged.
 *   signTee+Stop  every stem of a 3-way (the leg outside _throughPair's most anti-parallel pair): T sign 60–120 m back,
 *                 STOP at the mouth (DEC-501 "T sign and STOP on every stem").
 *   signCross+Stop every approach to a ≥ 4-way gets the crossroad sign; its two minor legs also get the STOP.
 *   signRockslide each slide AREA, both directions: the stations the slide finder accepts, merged when < slideMergeM apart
 *                 (DEC-501's note: "Merge multiple slide areas if they are near").
 * NOT here (Tier 2, no model yet): single bends ≥ 30 km/h and lone hairpins (Turn / Curve / Hairpin faces), the 0.25 g
 * MPH advisory plaque, the grade-percent plaque, the hidden side-road sign. signIcy stays unplaced (no ice).
 *
 * CLEARANCE RULE (every sign): on the travel-right, 7 m (else 6 m) from the centreline (2 m or 1 m out on the 2.5 m
 * shoulder, never the asphalt), else the same on the left; no other road's asphalt within asphaltClearM; outside every junction pad and every POI lot (pads,
 * keepOut padClearM); not in a tunnel span ± tunnelClearM (3 m: a STOP fits between a portal and the pad it opens onto, BUG-262); not in a pond or a stream channel; the ground under it within
 * maxDeckDy of the deck (so never on a bridge, a causeway fill, in a bore or a cut face); clear of another sign by
 * minGapM; inside the region disc. A spot that fails slides along the road inside the sign's window; none fits → the
 * hazard is EXEMPT with its reason (the gate counts those).
 */

import { PAR_REF } from './par.js'
import { candidateAt, faceAt, runAt } from './rockslide.js'
import { throughPair } from './road.js'

export const SIGN_PARAMS = {
    ds: 2,                // m, resample step along a run (the census's)
    kWin: 5,              // samples each side for the 3-point curvature / the grade difference (±10 m)
    bendR: 300,           // m: a bend is a same-hand stretch tighter than this…
    bendTurnDeg: 10,      // …turning at least this
    v0: 15,               // m/s: the reference's speed leaving a run's start node (the census)
    seriesDropKmh: 15,    // a series' bends each need this much slowing (the census's "winding road")
    seriesGapM: 150,      // the next bend entered this soon after the last one's exit
    advisoryG: 0.25,      // DEC-501: the advisory lateral acceleration (sets where a curve sign stands)
    reactS: 1.5, comfortBrake: 3.4,   // the dive: reaction time [s], comfortable deceleration [m/s²]
    gradeMin: 0.15, gradeHoldM: 150, gradeGapM: 20,   // DEC-501 + the census's gap bridge
    teeM: [60, 120],      // the dive: T / crossroad sign this far back from the node
    stopMaxM: 45,         // STOP: the first clear spot walking back from the node, at most this far
    slideStepM: 5, slideV: 20, slideMergeM: 250,   // the finder's station step + approach speed; merge areas this close
    // m from the centreline, tried in order: roadHalfWidth 5 + 2 (or 1) of the 2.5 m shoulder, travel-right; then the
    // left shoulder (MUTCD 2A: where the right is obstructed), mostly an oblique mouth whose right side hugs the other road
    sideM: [7, 6, -7, -6],
    asphaltClearM: 6,     // m: another road's centreline at least this far (its 5 m asphalt + 1)
    padClearM: 1, tunnelClearM: 3, maxDeckDy: 1.0, minGapM: 12, edgeM: 30,
    slideStepSeatM: 2,    // m between tries when a spot fails
    // A hazard that starts at its run's start node has its approach on another road: the sign may stand this far INTO
    // it (still true there: ≥ 120 m of the 150 m descent left, inside the slide area). A series' sign never stands
    // inside its first bend.
    gradeInM: 30, slideInM: 100,
}

const G = 9.81

// ── Run geometry (the census's readings, on the registered deck points) ──────────────────────────────

function resample (e, ds) {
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

/** Signed κ (+ = a right turn travelling +arc) from the 3-point circle at ±k samples, and the grade over the same span. */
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

const corner = (k) => Math.sqrt(PAR_REF.mu * G / Math.max(1e-6, Math.abs(k)))

/** Par's reference accelerating along the samples in travel order (drag, grade), capped at each bend's √(μgR). */
function forward (kap, gr, dir, ds, v0) {
    const n = kap.length, v = new Float64Array(n), at = (i) => dir > 0 ? i : n - 1 - i
    v[0] = Math.min(v0, corner(kap[at(0)]))
    for (let i = 1; i < n; i++) {
        const a = PAR_REF.accel * (1 - (v[i - 1] / PAR_REF.vMax) ** 2) - G * dir * gr[at(i)]
        v[i] = Math.min(corner(kap[at(i)]), PAR_REF.vCeil, Math.sqrt(Math.max(0, v[i - 1] ** 2 + 2 * a * ds)))
    }
    return v   // indexed in TRAVEL order
}

/** Same-hand stretches with |κ| ≥ 1/bendR turning ≥ bendTurnDeg: [{ i0, i1, imin, R, turn (signed rad, +arc sense) }]. */
function bendsOf (kap, P) {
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
 * One run's geometric hazards per travel direction: [{ type: 'series' | 'grade', dir, h (hazard start arc), dWant,
 * right (series: the first bend turns right) }]. Exported for the gate's census.
 */
export function runHazards (e, P = SIGN_PARAMS) {
    const S = resample(e, P.ds), n = S.length, L = S[n - 1].s
    const { kap, gr } = runReadings(S, P.kWin)
    const bends = bendsOf(kap, P), out = []
    for (const dir of [1, -1]) {
        const v = forward(kap, gr, dir, P.ds, P.v0)
        const ti = (i) => dir > 0 ? i : n - 1 - i          // sample index → travel index (and back: it is an involution)
        const arcT = (t) => dir > 0 ? t * L / (n - 1) : L - t * L / (n - 1)
        // series
        let chain = null, lastExit = -Infinity
        const order = dir > 0 ? bends : [...bends].reverse()
        for (const b of order) {
            const entry = ti(dir > 0 ? b.i0 : b.i1), exit = ti(dir > 0 ? b.i1 : b.i0)   // travel indices
            const va = v[Math.max(0, entry - 1)], vs = corner(1 / b.R)
            if ((va - vs) * 3.6 < P.seriesDropKmh) continue
            const entryM = entry * L / (n - 1)
            if (chain && entryM - lastExit < P.seriesGapM) chain.count++
            else {
                if (chain?.count >= 2) out.push(chain.hz)
                const vAdv = Math.sqrt(P.advisoryG * G * b.R)
                const dWant = va * P.reactS + Math.max(0, va * va - vAdv * vAdv) / (2 * P.comfortBrake)
                chain = { count: 1, hz: { type: 'series', dir, h: arcT(entry), dWant, right: dir * b.turn > 0, R: b.R, firstM: (b.i1 - b.i0) * L / (n - 1) } }
            }
            lastExit = exit * L / (n - 1)
        }
        if (chain?.count >= 2) out.push(chain.hz)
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
        // the reference's speed arriving at the run end (for the junction signs' setback)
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
function seat (ctx, e, h, dir, tries, placed) {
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
    const hz = new Map(runs.map(([k, e]) => [k, runHazards(e, P)]))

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
    // 2. Grades, then series.
    for (const type of ['grade', 'series']) for (const [key, e] of runs) for (const o of hz.get(key)) {
        if (o.type !== type) continue
        const c = runAt(e.points, e.polyCum, o.h)
        if (!inCore(c.x, c.z)) continue
        put(type === 'grade' ? 'signGrade' : 'signCurves', type, e, key, o.h, o.dir, around(o.dWant, type === 'grade' ? -P.gradeInM : 0, o.dWant + 100, P.slideStepSeatM),
            type === 'series' ? { mirror: !o.right } : {})
    }
    // 3. Slide areas: the finder's accepted stations (either approach), merged when < slideMergeM apart; one sign each way.
    for (const [key, e] of runs) {
        const L = e.polyCum.at(-1), areas = [], step = P.slideStepM
        const accepts = (s) => {
            if (s > L) return false
            const c = runAt(e.points, e.polyCum, s)
            // faceAt first: two thirds of the stations have no face, and candidateAt would look for it once per approach
            return inCore(c.x, c.z) && !!(faceAt(height, c, 1) || faceAt(height, c, -1))
                && !!(candidateAt(road, height, e, s, 1, P.slideV) || candidateAt(road, height, e, s, -1, P.slideV))
        }
        for (let s = 0; s <= L; s += step) {
            if (!accepts(s)) continue
            // An area grows while the next accepted station is < slideMergeM on. Looking from the FAR end of that window
            // back finds the same end as a station-by-station walk, at one finder call per window on a long cut
            // (the finder is ~0.4 ms a station; a region's cuts are ~a third of its road).
            const a = { s0: s, s1: s }
            for (let found = true; found;) {
                found = false
                for (let t = a.s1 + Math.ceil(P.slideMergeM / step - 1) * step; t > a.s1; t -= step) if (accepts(t)) { a.s1 = t; found = true; break }
            }
            areas.push(a)
            s = a.s1
        }
        for (const a of areas) for (const dir of [1, -1]) {
            const h = dir > 0 ? a.s0 : a.s1
            put('signRockslide', 'slide', e, key, h, dir, around(P.reactS * P.slideV, -Math.min(P.slideInM, a.s1 - a.s0), P.reactS * P.slideV + 100, P.slideStepSeatM), { s0: a.s0, s1: a.s1 })
        }
    }
    return { signs, exempt }
}
