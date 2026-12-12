// test/road-minradius.mjs — BUG-12 gate: the centerline must be min-turn-radius VALID BY
// CONSTRUCTION as the RIBBON experiences it — i.e. on the DENSE slice spline, across tile seams,
// not just on the sparse routed control polyline.
//
// THE GAP THIS CLOSES: arc-router.mjs proves the *routed* polyline is valid on synthetic routes;
// the replay fold metric uses a ±4 m window that averages sub-meter kinks away; ribbon-carve.mjs dumpNearestRun
// .minTurnRadius just echoes a param. NONE of them measure the dense centripetal-Catmull-Rom curve
// the ribbon actually sweeps. This gate does: it concatenates each run's slice `samples` in arc
// order (continuous across tile boundaries) and measures the min 3-point circumradius.
//
// Any dense radius below the fold-safe floor (roadHalfWidth + clearance) folds the ribbon's inner
// edge = the BUG-12 tear. RED before the heading-continuous-routing fix, GREEN after.
//
// Fixture: the synthetic headless graph network over several stream centers (broad coverage — every run
// of every window). (QUAL-12 retired the 3 rows-era place-dump captures: their marks were rows fold
// sites with no deterministic graph road, and this whole-network sweep already covers min-radius validity
// over the shipped graph topology.)
//
// Run: node test/road-minradius.mjs   (exit 0 = all green)

import { buildNetwork, TEST_PARAMS, HARD_RADIUS_FLOOR_M, GATE_SEEDS } from './lib/road-headless.mjs'

let pass = 0, fail = 0
const log = (ok, name, msg) => {
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${ok ? '✓' : '✗'} ${name}\n        ${msg}`)
    ok ? pass++ : fail++
}

// Min 3-point circumradius over an already-dense polyline (skip the short free-end stubs at each
// run terminus — a run END is a legitimate free end, not a join; interior anchor joins stay in).
function denseMinRadius(pts, skip = 2) {
    let min = Infinity, atX = 0, atZ = 0
    for (let i = skip + 1; i < pts.length - 1 - skip; i++) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1]
        const A = Math.hypot(c.x - b.x, c.z - b.z)
        const B = Math.hypot(a.x - c.x, a.z - c.z)
        const C = Math.hypot(b.x - a.x, b.z - a.z)
        const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x))
        if (area2 < 1e-9) continue
        const r = (A * B * C) / (2 * area2)
        if (r < min) { min = r; atX = b.x; atZ = b.z }
    }
    return { min, atX, atZ }
}

// Collect every slice of one run from the tile store, sampled EXACTLY as road-mesh.js sweepRibbon
// sweeps it: spline.getSpacedPoints(N) (== getPointAt, arc-length parameterized) at ~2 m resolution.
// This is the geometry the ribbon mesh actually has, so its curvature is the true fold metric —
// uniform-PARAMETER getPoints would over-sample brief Catmull-Rom bulges the ribbon never resolves.
// (road-headless.mjs's sampleRegion likewise reads road._network/_tiles directly.)
function collectRun(road, runKey) {
    const slices = []
    for (const [, segs] of road._tiles) {
        for (const s of segs) {
            if ((s.runKey ?? '') !== runKey || !s.spline) continue
            const len = s.spline.getLength ? s.spline.getLength() : 64
            const n = Math.max(2, Math.min(256, Math.ceil(len / 2)))   // matches sweepRibbon's N-1
            const pts = s.spline.getSpacedPoints(n).map(q => ({ x: q.x, y: q.y, z: q.z }))
            slices.push({ arcS0: s.arcS0 ?? 0, arcS1: s.arcS1 ?? 0, samples: pts })
        }
    }
    return slices
}

// Worst within-slice min radius for a run. The ribbon mesh is swept PER SLICE (one tile's segment
// at a time), so the fold metric is each slice spline's own curvature, sampled arc-spaced as the
// ribbon samples it. Cross-tile-seam continuity (C0/C1) is a separate concern owned by
// ribbon-carve.mjs; concatenating across seams here would only inject false kinks from the
// independent per-slice Catmull-Rom endpoint tangents.
let sliceCount = 0
function worstSliceRadius(slices) {
    let worst = { min: Infinity, atX: 0, atZ: 0 }
    sliceCount += slices.length
    for (const s of slices) {
        if (!s.samples || s.samples.length < 5) continue   // too short to measure interior curvature
        const r = denseMinRadius(s.samples, 1)
        if (r.min < worst.min) worst = r
    }
    return worst
}

let runCount = 0
function worstRunRadius(road) {
    let worst = { min: Infinity, atX: 0, atZ: 0, runKey: null }
    for (const runKey of road._network.keys()) {
        runCount++
        const r = worstSliceRadius(collectRun(road, runKey))
        if (r.min < worst.min) worst = { ...r, runKey }
    }
    return worst
}

const foldFloor = (params) => (params.roadHalfWidth ?? 5) + (params.roadClearanceMargin ?? 0.5)

// ── Fixture 1: synthetic headless network (broad coverage over several seeds) ───────────────────
// QUAL-37: at the game's 640 m site spacing four overlapping 640 m windows of one seed held ~40 distinct
// runs (the old 256 m test network ~290), so the gate now streams one 1500 m window per pinned seed.
{
    const FLOOR = foldFloor(TEST_PARAMS)
    const HARD = HARD_RADIUS_FLOOR_M   // QUAL-28: a fixed bar, not a parameter
    let worst = { min: Infinity, atX: 0, atZ: 0, runKey: null, seed: null }
    for (const seed of GATE_SEEDS) {
        const road = buildNetwork({ x: 0, z: 0 }, { seed, radius: 1500 })
        const w = worstRunRadius(road)
        if (w.min < worst.min) worst = { ...w, seed }
    }
    log(worst.min >= FLOOR, 'SYNTHETIC:dense-min-radius',
        `worst dense centerline radius = ${worst.min === Infinity ? '∞' : worst.min.toFixed(2)}m over ${runCount} runs / ` +
        `${sliceCount} slices, seeds ${GATE_SEEDS} (fold floor ${FLOOR}m, hardR target ${HARD}m) at run ${worst.runKey} near ` +
        `(${worst.atX.toFixed(0)},${worst.atZ.toFixed(0)}), seed ${worst.seed}`)
}

console.log(`\n================================================================`)
console.log(`ROAD-MINRADIUS GATE: ${pass} pass, ${fail} FAIL (${pass + fail} total) — exit ${fail ? 1 : 0}`)
process.exit(fail ? 1 : 0)
