/**
 * src/road-quality.js — Per-stretch road quality computation.
 *
 * Extracted from road-mesh.js (Plan 09-06) to break the circular import that
 * would arise if terrain.js imported from road-mesh.js (road-mesh.js imports
 * terrain.js for CHUNK_SIZE, so that direction is forbidden).
 *
 * Consumers:
 *   - road-mesh.js  (the per-vertex q the road shader tiers on — D-02: the paint, and since DEC-838 the
 *                    asphalt's tone, cracks and patches — and the ribbon's waviness)
 *   - terrain-far.js (the same q on the far-off ribbon)
 *   - road.js       (the waviness' height on the carved surface — D-03 / SURF-06; the terrain mesh
 *                    carve reads it through road.js's shared resolver, not directly)
 *   - mission.js    (a column in the run export)
 *   - par.js        (a FRAGILE job's par slows on a worn road, DEC-883; any other job's does not)
 *
 * D-03: same per-stretch roadQuality value drives the look (road-mesh.js) and the
 * waviness (physics+mesh, SURF-06: road-carve.js potholeNoise — smooth lumps) and how often a pothole comes (road-potholes.js, DEC-846).
 *
 * Phase: 09-road-surface
 * Plan: 09-06 (extracted from 09-05)
 */

import { seedFor, mulberry32, djb2 } from './seed.js'

// ── Road quality constants (D-02/D-03) ───────────────────────────────────────
// ROAD_QUALITY_STRETCH: arc-length span per quality tier (meters). D-02.
export const ROAD_QUALITY_STRETCH = 500

// ROAD_QUALITY_BLEND: blend zone at stretch boundaries (meters). D-02.
export const ROAD_QUALITY_BLEND = 10

// runKey → djb2(runKey), the stretch seed's coordinate. A pure function of the string, memoized
// because roadQuality runs per ribbon section, carve vertex and wheel sample.
// ponytail: cleared wholesale at 4096 keys — a session's distinct runs, not a working set.
const _runKeyHash = new Map()
function runKeyHash(runKey) {
    let h = _runKeyHash.get(runKey)
    if (h === undefined) {
        if (_runKeyHash.size >= 4096) _runKeyHash.clear()
        h = djb2(String(runKey))
        _runKeyHash.set(runKey, h)
    }
    return h
}

/**
 * Compute the blended road quality value at arc-length `arcS` along a run.
 *
 * Algorithm (D-02):
 *   stretchIdx = floor(arcS / ROAD_QUALITY_STRETCH)
 *   Each stretch: quality = mulberry32(seedFor(worldSeed, 'roadquality', djb2(runKey), stretchIdx))()
 *   The LAST ROAD_QUALITY_BLEND meters of a stretch smoothstep-blend into the next stretch's value,
 *   so the value is continuous across the boundary. (It used to blend on both sides of the
 *   boundary, which snapped back to the old value right after crossing it.)
 *
 * Returns a value in [0, 1). Deterministic from (worldSeed, runKey, arcS) — D-16.
 *
 * D-03: This function IS the labeled `roadQuality` hook. Call it from any surface consumer
 * (markings in road-mesh.js, pothole severity in road.js).
 *
 * @param {number} arcS      — arc-length along the run (meters)
 * @param {string} runKey    — per-run identifier
 * @param {number} worldSeed — unsigned 32-bit world seed
 * @returns {number} road quality in [0, 1); higher = better condition
 */
export function roadQuality(arcS, runKey, worldSeed) {
    const rk = runKeyHash(runKey)
    const stretchIdx = Math.floor(arcS / ROAD_QUALITY_STRETCH)

    // Quality for the current stretch
    const q0 = mulberry32(seedFor(worldSeed, 'roadquality', rk, stretchIdx))()

    // Arc-length fraction within the current stretch [0, 1). R-09: arcS % S is negative for arcS < 0
    // (physics' tangent-extrapolated arcs just behind a run start), which skipped the blend — wrap it.
    // (Not arcS/S − stretchIdx: that rounds differently and moved positive arcs by an ulp too.)
    const mod = arcS % ROAD_QUALITY_STRETCH
    const fracInStretch = (mod < 0 ? mod + ROAD_QUALITY_STRETCH : mod) / ROAD_QUALITY_STRETCH

    // Blend at the END boundary (last ROAD_QUALITY_BLEND meters of this stretch)
    const blendStart = 1.0 - ROAD_QUALITY_BLEND / ROAD_QUALITY_STRETCH
    if (fracInStretch >= blendStart) {
        const q1 = mulberry32(seedFor(worldSeed, 'roadquality', rk, stretchIdx + 1))()
        // smoothstep blend: t goes 0→1 across the blend zone
        const tRaw = (fracInStretch - blendStart) / (ROAD_QUALITY_BLEND / ROAD_QUALITY_STRETCH)
        const t = tRaw * tRaw * (3 - 2 * tRaw)  // smoothstep
        return q0 + (q1 - q0) * t
    }

    return q0
}
