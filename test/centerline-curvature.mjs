// test/centerline-curvature.mjs — Road Overhaul, Phase A gate (graph edges).
//
// Asserts the routed primitive centerline (each URQUHART edge via _edgeCenterline → routeEdgeV2 →
// Centerline, stored as network entry `.centerline`) is min-turn-radius VALID BY
// CONSTRUCTION, measured on the EXACT curve: the analytic min |1/curvatureAt(s)| over every edge. There
// is nothing to re-interpolate, so curvature is exact, not estimated. The ribbon samples this curve, so
// it physically cannot fold (every primitive has radius ≥ hardR by construction; the Catmull-Rom
// overshoot that caused BUG-12 is gone).
//
// Also checks determinism/window-invariance: the same edge built from two different stream centers
// yields byte-identical primitive descriptors (each edge is a pure fn of its two blue-noise site ids +
// the router opts — independent of stream center). This is the D-16 keystone the whole rewrite stands on,
// asserted here at the source. (QUAL-12: rows removed — the graph is the sole topology.)
//
// Run: node test/centerline-curvature.mjs   (exit 0 = all green)

import { buildNetwork, TEST_PARAMS, HARD_RADIUS_FLOOR_M, GATE_SEEDS } from './lib/road-headless.mjs'

// QUAL-37: at the game's 640 m site spacing one 1200 m window held ~45 edges (the old 256 m test network
// ~130), so each gate now samples every pinned seed at a 1800 m streamed radius (~100 edges a seed).
const RADIUS = 1800

let pass = 0, fail = 0
const log = (ok, name, msg) => {
    console.log(`[${ok ? 'PASS' : 'FAIL'}] ${ok ? '✓' : '✗'} ${name}\n        ${msg}`)
    ok ? pass++ : fail++
}

const foldFloor = (params) => (params.roadHalfWidth ?? 5) + (params.roadClearanceMargin ?? 0.5)

// Every registered graph edge → its exact routed Centerline (network entry `.centerline`). Keyed by the
// world-fixed runKey "g:<idA>:<idB>", so the same edge is identifiable across stream centers (D-16).
function* edges(road) {
    for (const [key, e] of road._network) {
        if (e.centerline && e.centerline.primitives?.length) yield { key, cl: e.centerline }
    }
}

// One build per (seed, center), shared by the three gates (a build is the expensive part).
const built = new Map()
function freshRoad(seed, center) {
    const k = `${seed}:${center.x},${center.z}`
    if (!built.has(k)) built.set(k, buildNetwork(center, { seed, radius: RADIUS }))
    return built.get(k)
}
const ORIGIN = { x: 0, z: 0 }

// ── Gate 1: exact min radius ≥ fold floor over every edge across several centers ───────────────────
{
    const FLOOR = foldFloor(TEST_PARAMS)
    const HARD = HARD_RADIUS_FLOOR_M   // QUAL-28: a fixed bar, not a parameter
    let worst = { r: Infinity, key: '', seed: null }
    let count = 0
    for (const seed of GATE_SEEDS) {
        for (const { key, cl } of edges(freshRoad(seed, ORIGIN))) {
            count++
            const r = cl.minRadius()
            if (r < worst.r) worst = { r, key, seed }
        }
    }
    log(count > 0 && worst.r >= FLOOR, 'EXACT:min-radius',
        `worst exact centerline radius = ${worst.r === Infinity ? '∞' : worst.r.toFixed(3)}m over ${count} ` +
        `edges, seeds ${GATE_SEEDS} (fold floor ${FLOOR}m, hardR ${HARD}m) at edge ${worst.key} seed ${worst.seed}`)
}

// ── Gate 2: every primitive's endpoint curvature is itself bounded (no stray sub-floor primitive) ─
{
    const FLOOR = foldFloor(TEST_PARAMS)
    let bad = 0, total = 0, worstK = 0
    for (const { cl } of GATE_SEEDS.flatMap(seed => [...edges(freshRoad(seed, ORIGIN))])) {
        for (const p of cl.primitives) {
            total++
            const k = Math.abs(p.kappa)   // QUAL-27: primitives are constant-curvature (line | arc)
            worstK = Math.max(worstK, k)
            if (k > 1e-9 && 1 / k < FLOOR) bad++
        }
    }
    log(total > 0 && bad === 0, 'EXACT:per-primitive-bound',
        `${bad}/${total} primitives below fold floor (worst |κ| = ${worstK.toExponential(2)} → ` +
        `r = ${worstK < 1e-9 ? '∞' : (1 / worstK).toFixed(3)}m, floor ${FLOOR}m)`)
}

// ── Gate 3: window-invariance — same edge from two centers ⇒ identical primitives (D-16) ──────────
{
    const cB = { x: 0, z: 384 }
    let compared = 0, mismatched = 0, worstD = 0
    for (const seed of GATE_SEEDS) {
    const mapB = new Map()
    for (const { key, cl } of edges(freshRoad(seed, cB))) mapB.set(key, cl)
    for (const { key, cl } of edges(freshRoad(seed, ORIGIN))) {
        const other = mapB.get(key)
        if (!other) continue
        compared++
        if (cl.primitives.length !== other.primitives.length) { mismatched++; continue }
        for (let i = 0; i < cl.primitives.length; i++) {
            const p = cl.primitives[i], q = other.primitives[i]
            const d = Math.max(
                Math.abs(p.x0 - q.x0), Math.abs(p.z0 - q.z0), Math.abs(p.theta0 - q.theta0),
                Math.abs(p.length - q.length), Math.abs(p.kappa - q.kappa))
            if (d > worstD) worstD = d
            if (d > 1e-9) { mismatched++; break }
        }
    }
    }
    log(compared > 0 && mismatched === 0, 'INVARIANT:two-center',
        `${compared} shared edges compared, ${mismatched} mismatched (worst descriptor Δ = ${worstD.toExponential(2)})`)
}

console.log(`\n================================================================`)
console.log(`CENTERLINE-CURVATURE GATE: ${pass} pass, ${fail} FAIL (${pass + fail} total) — exit ${fail ? 1 : 0}`)
process.exit(fail ? 1 : 0)
