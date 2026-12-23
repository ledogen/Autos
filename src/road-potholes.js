// src/road-potholes.js: FEAT-423 slice 4 (DEC-846): potholes, stamped into the finished asphalt at discrete spots.
//
// PURE and seeded: a function of the finished network, the world seed and the run's own key, worked out a cell at a time when
// first asked for (RoadSystem.potholeCell keeps the cell until the network changes). Nothing is saved, no height profile moves.
//
// THE RULE: each side of a road is cut into cells of HOLE_CELL_M along its arc, and a cell holds one hole or none. The chance
// comes from the asphalt's own condition there (road-quality.js, the value the paint and the cracks read): none on new asphalt,
// sparse on aged, frequent on old. A hole lies wholly inside its own cell and its own side, so one lookup answers any point.
//
// One shape for every reader: holeDepth(hole, x, z), keyed by world x, z. The tires get it in road.js _sampleCarve; the drawn
// ribbon, which is also the body's collider, puts vertices on it (road-mesh.js _stampHole).

import { SURFACES, NEW_ABOVE, HOLE_CELL_M, HOLE_MAX_CHANCE, HOLE_CHIPPED, HOLE_KINDS } from '../data/road-surface.js'
import { TUTORIAL } from '../data/tutorial.js'
import { seedFor, mulberry32, djb2, parseWorldSeed } from './seed.js'
import { roadQuality } from './road-quality.js'
import { potholeNoise } from './road-carve.js'
import { CHUNK_SIZE } from './terrain-height.js'

const LANE_MID = 2.2, TRACK = 0.8        // m: a lane's two wheel paths, as road-mesh.js draws them on a loose road
const RAGGED = 0.22                      // the rim runs this much in and out of the round
const DIRT_COVER = 0.025                 // m a hole's floor stays above the carved dirt, which lies roadClearanceMargin under the deck
const CLEAR_JUNCTION = 4, CLEAR_END = 8, CLEAR_BORE = 6   // m of whole road kept past a pad's mouth, at a run's end, round a bore
const _f = { gradeY: 0, tx: 1, tz: 0 }

/** The rim's radius in direction `a` (atan2(dz, dx)). */
export const rimAt = (h, a) => h.r * (1 + RAGGED * (0.6 * Math.cos(2 * a + h.p2) + 0.4 * Math.cos(3 * a + h.p3)))

/** How deep hole `h` is at (x, z): its floor level across `flat` of the radius, then half a cosine up to the rim. */
export function holeDepth (h, x, z) {
    const dx = x - h.x, dz = z - h.z, r2 = dx * dx + dz * dz
    if (r2 >= h.reach * h.reach) return 0
    const t = (Math.sqrt(r2) / rimAt(h, Math.atan2(dz, dx)) - h.flat) / (1 - h.flat)
    return t <= 0 ? h.depth : t >= 1 ? 0 : h.depth * 0.5 * (1 + Math.cos(Math.PI * t))
}

/** The hole in cell `i` on side `side` (−1 left, +1 right) of run `key` (network entry `e`), or null. */
export function makeHole (road, key, e, i, side) {
    if (SURFACES[e.surface]?.loose || e.story) return null
    const seed = road._worldSeed, P = road._params, mid = (i + 0.5) * HOLE_CELL_M
    const worn = 1 - roadQuality(mid, key, seed) / NEW_ABOVE
    if (worn <= 0) return null
    const rng = mulberry32(seedFor(seed, 'pothole', djb2(key), 2 * i + (side > 0 ? 1 : 0)))
    if (rng() >= HOLE_MAX_CHANCE * worn * worn) return null
    const kind = rng() < HOLE_CHIPPED ? 'chipped' : 'sunk', K = HOLE_KINDS[kind]
    const r = K.r[0] + (K.r[1] - K.r[0]) * rng(), deep = K.depth[0] + (K.depth[1] - K.depth[0]) * rng(), reach = r * (1 + RAGGED)
    const s = mid + (rng() - 0.5) * (HOLE_CELL_M - 6.4)      // 3.2 m in from each end: past the widest hole and a mesh row
    const lat = side * Math.max(reach + 0.16, LANE_MID + (rng() < 0.5 ? -TRACK : TRACK) + (rng() - 0.5) * 0.6)
    const h = { kind, s, lat, r, reach, flat: K.flat, shade: K.shade, p2: rng() * 6.283, p3: rng() * 6.283, x: 0, z: 0, depth: 0 }

    // Not at a run's end, in a bore, or on a pad or its mouth.
    const o = e.arcOrigin ?? 0
    if (s + o < CLEAR_END || s + o > e.polyCum.at(-1) - CLEAR_END || road.tunnelSpanAt(key, s, -CLEAR_BORE)) return null
    road._detectNodeJunctions()
    for (const j of road._junctionCarveArcs?.get(key) ?? []) if (Math.abs(s - j.arc) < (j.mouth ?? j.cutback ?? road.junctionCutbackDist()) + CLEAR_JUNCTION + reach) return null
    // Not on the tutorial's drives: a new player's first legs are scripted, and a hole can cost a tire.
    if (seed === parseWorldSeed(TUTORIAL.seed) && TUTORIAL.paved.includes(key.slice(2).split(':').sort().join('|'))) return null
    // Whole inside one tile's slice of the ribbon, or two tiles would each have to stamp half of it.
    const room = 1.4 * reach + 0.3, tile = (a) => { const p = road.runPointAt(key, a); return `${Math.floor(p.x / CHUNK_SIZE)},${Math.floor(p.z / CHUNK_SIZE)}` }
    if (tile(s - room) !== tile(s) || tile(s + room) !== tile(s)) return null

    const c = road.runPointAt(key, s), f = road.runFrameAt(s, key, _f), n = Math.hypot(f.tx, f.tz) || 1
    h.x = c.x + f.tz / n * lat; h.z = c.z - f.tx / n * lat
    // On this run's own deck (not where another road's ribbon or pad lies on top), and not over a stream's culvert.
    if (road._resolveRoadSurface(h.x, h.z)?.runKey !== key || road._junctionPadCarve(h.x, h.z, 0, -Infinity)?.padTopY != null || road.streamAt?.(h.x, h.z)) return null
    // The dirt under the deck is carved without knowing of the hole or the waviness: never dig down to it.
    h.depth = Math.min(deep, P.roadClearanceMargin - DIRT_COVER + Math.min(0, potholeNoise(h.x, h.z, roadQuality(s, key, seed), P)))
    return h
}

/** Every hole of run `key` whose middle lies between arcs s0 and s1. */
export function holesBetween (road, key, s0, s1) {
    const out = []
    for (let i = Math.floor(s0 / HOLE_CELL_M); i * HOLE_CELL_M < s1; i++) for (const side of [-1, 1]) {
        const h = road.potholeCell(key, i, side)
        if (h && h.s >= s0 && h.s <= s1) out.push(h)
    }
    return out
}
