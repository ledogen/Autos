/**
 * src/gps.js — FEAT-39 GPS navigation assist: a minimal in-world route overlay.
 *
 * Two cues, nothing else:
 *   1. CHEVRONS — flat "V" glyphs painted just above the ribbon, pinned to a fixed lattice in
 *      world space so you drive INTO them rather than pushing them along ahead of you. They say
 *      "you are on the route", and each dissolves as you reach it.
 *   2. JUNCTION ARROW — a flat board standing UPRIGHT at the next intersection, aimed straight
 *      down the road you should take. Upright because a horizontal glyph is met almost exactly
 *      edge-on from a chase cam, which is the one orientation a driver cannot read. Shown only at
 *      REAL intersections — graph nodes of degree 3+ — never at a degree-2 node where the road is
 *      just bending through. That filter is what keeps the overlay non-invasive.
 * Plus a slow ring at the destination, so the last leg has a target (mission arrival is a bare
 * 28 m radius otherwise).
 *
 * This is a GUIDANCE aid, per FEAT-39: it never touches the input path, the physics, or the par
 * oracle. It reads the route the mission already computed (`mission.segments`, built in
 * mission.js `_roll()`) and nothing else — no RoadSystem query per frame, so it is also free of
 * road-streaming coupling.
 *
 * The route math (bakeRoute / advanceProgress / sampleRoute) is deliberately THREE-free and
 * exported, so test/gps-route.mjs can exercise it headlessly.
 */

import * as THREE from 'three'
import { WIND, patchGuide, trailRibbon } from './wind-trail.js'

// ── tuning ──────────────────────────────────────────────────────────────────────────────────
const BAKE_DS      = 6      // m between baked route vertices
const CHEV_COUNT   = 10     // chevrons alive at once (the pool that gets recycled forward)
const CHEV_SPACING = 15     // m between chevrons — also the world lattice they are pinned to
// Low and flat, like road paint. Height is a trap for these: lifted clear of the surface they
// float above crests instead of following them, and a horizontal glyph seen from a low chase cam
// is nearly edge-on, so the higher it sits the thinner it reads.
const CHEV_HOVER   = 0.35   // m above the routed road surface
const CHEV_FADE    = 3      // chevrons over which the far end ramps in
const CHEV_NEAR    = 20     // m: a chevron fades out over the last stretch as you drive into it
const START_HOVER  = 0.3    // m: the flat start arrow floats this far above the road (DEC-303: well clear of z-fighting, still reads as painted)
const ARROW_HOVER  = 2.0    // m: the board's bottom edge clears the road by this much (owner-set)
const ARROW_IN     = 140    // m: arrow starts fading in
const ARROW_FULL   = 110    // m: fully opaque
const ARROW_PAST   = 12     // m past the node before it is dropped
const RING_HOVER   = 1.4
// FEAT-215: wrong way. True while the truck points >120° off the route's direction (cos < UT_ON),
// clears once it is within ~100° (cos > UT_OFF) — the gap is the hysteresis so it does not flicker at 90–120°.
const UT_MIN_SPEED = 1.0   // BUG-332: m/s; below this the truck is parked and "wrong way" stays closed
const UT_ON        = -0.5
const UT_OFF       = -0.2
// DEC-287: the wrong-way flag feeds the HUD alert (main.js); the 3D U-turn arrow is gone.
// Mission start (DEC-287, DEC-297): ONE fixed arrow (DEC-303: laid flat on the road like a painted one, so it reads from any side) STAND_BEHIND m BEHIND the truck's route progress, along the road
// the other way from the route, pointing down the route: a player facing the wrong way sees it ahead. Gone START_GONE_M away.
const STAND_BEHIND = 10     // m back along the road, opposite the route, from where the truck stood at accept
export const START_GONE_M = 20   // m the truck travels (either way) from where it accepted before the start board goes
// FEAT-218: an objective further than this from the route's last road point is OFF the road: it gets the turn arrow, not the ring.
const OFFROAD_M    = 3      // a demolition target stands ~5 m off the centerline; a courier's end is on it
// FEAT-297 (DEC-434): the marker over an off-road objective: points straight down, spins about the vertical, bobs.
const OBJ_ARROW_H   = 3.0   // m: its height, tip to tail
const OBJ_MARGIN    = 1.5   // m: the tip hovers this far above the objective's roof; real geometry at a fixed world spot (FEAT-316, owner 11-20: no scaling, no keeping it on screen)
const OBJ_NO_TOP    = 3.0   // m above the road: the roof of an objective that is no POI (a house, a demolition target)
const OBJ_SPIN      = 2.0   // rad/s about the vertical: one turn in 3.1 s
const OBJ_BOB       = 0.25  // m amplitude of the bob, at 2.4 rad/s
const TAN_SPAN     = 20     // m of route averaged into the exit direction at a junction
const REACQUIRE_M  = 40     // lateral error that forces a full-route re-scan
// FEAT-61 self-overlap (a paper route drives some streets out and back). A vertex counts as a
// REVISIT when it is within REVISIT_M of a vertex at least REVISIT_ARC_M earlier along the route.
// 10 m is a road width — the two passes are the same tarmac, not a parallel road. 150 m is well
// past the longest legitimate hairpin, so a bend that folds back on itself is not mistaken for a
// second visit to the same place.
const REVISIT_M     = 10    // m
const REVISIT_ARC_M = 150   // m
// Progress search window, in baked vertices (× BAKE_DS for meters). The forward reach used to be
// 40 vertices — 240 m — which is far more than a frame of travel and long enough to see the RETURN
// leg of a hairpin. On a tight switchback the outbound and inbound legs pass within a few meters,
// so the far leg wins the nearest test and `s` snaps ~55 m up the route: the chevron lattice
// teleports past the bend and the driver watches them vanish. 15 vertices (90 m) still swallows any
// plausible per-frame advance (~4 m at 145 km/h on a 100 ms frame) with 20× margin, while staying
// well inside the ~50 m at which this network's hairpins fold back on themselves.
const FWD_V        = 15
const BACK_V       = 8
// The overlay's one color — chevrons, junction arrow and destination ring share the material.
export const GPS_COLOR = 0x66e0ff
// FEAT-414: two looks behind one switch, for the owner to choose (the loser is deleted). Both are normal alpha blending
// (the old ADDITIVE cyan flooded the screen from inside the junction board) and fade inside 3 m of the camera.
//   flat  — art direction A: one flat faceted colour, opaque, lit by the sun and the headlights like road paint.
//   wind  — "currents in the wind, swoopy magical trails": thin ribbons with comets running along them (wind-trail.js),
//           translucent white, or `wind-earthy`, the owner's other colour. Self-lit like the old overlay.
// lit = the diffuse share by day (flat paint 1, wind 0), glow = the emissive share; setNight trades them (DEC-329).
export const GUIDE_LOOKS = {
  flat:          { color: GPS_COLOR, lit: 1, glow: 0.35, wind: 0, opacity: 1 },
  wind:          { color: 0xf2efe6, lit: 0, glow: 1.0,  wind: 1, opacity: 0.85 },
  'wind-earthy': { color: 0xcdb48c, lit: 0, glow: 1.0,  wind: 1, opacity: 0.85 },
}
// FEAT-238 / DEC-329: at night the overlay's OWN glow drops to this fraction of its day value (a faint
// trace so the far chevrons stay findable) and the headlights light the glyphs instead.
export const GPS_NIGHT_FLOOR = 0.12
const GPS_LIT_GAIN = 2.5     // night diffuse gain: the grazing headlight on a flat glyph is weak, so lift it

// ── pure route math (THREE-free — gated by test/gps-route.mjs) ──────────────────────────────

/**
 * Flatten a mission route into a world polyline with elevation, plus its junctions.
 *
 * ELEVATION SOURCE (the bug that made this overlay useless for its whole life): `seg.gradeAt` is
 * the PAR ORACLE's elevation sampler — the routed design polyline (`_network.get(key).points[].y`,
 * road.js `_gradeSampler`). That is NOT the surface the world carves. The carve, the ribbon mesh
 * and the physics all read `RoadSystem.runProfile(s, runKey).gradeY`, a later pipeline stage, and
 * the two disagree by a per-run offset of up to 27 m. Measured over 12 k baked vertices (seed 6):
 * gradeAt lands 5.6 % of chevrons BELOW the road (depth-tested away → "they disappear") and 7.2 %
 * more than a meter ABOVE it ("floating in the sky"), which is exactly the reported symptom set.
 * runProfile tracks the real surface to 0.09 m at p90 — including at run ends, where the junction
 * arrow stands. So GPS bakes from runProfile and keeps gradeAt only as the unstreamed fallback.
 *
 * @param {Array<{centerline: {pointAt(s): {x,z}, length: number}, gradeAt: (s)=>number,
 *                s0: number, s1: number}>} segments  ordered in TRAVEL order; s1 < s0 means the
 *   edge is driven backwards (mission.js planner). Endpoints of the first/last edge are mid-edge.
 * @param {(seg: object, s: number) => (number|null)} [elevAt]  design elevation at arc `s` on
 *   `seg`, or null when that run is not streamed yet (then `seg.gradeAt` fills in and `partial` is
 *   set, so the caller can re-bake once the network grows). Omitted ⇒ gradeAt, which is what the
 *   headless fixtures in test/gps-route.mjs use.
 * @returns {{px: Float64Array, py: Float64Array, pz: Float64Array, cum: Float64Array,
 *            n: number, length: number, partial: boolean,
 *            junctions: Array<{i:number,s:number,deg:number,ox:number,oz:number}>}}
 *   `cum` is cumulative 3D arc from the route start. `junctions[].i` indexes the shared vertex.
 */
export function bakeRoute (segments, elevAt = null) {
  if (!segments || segments.length < 1) return null
  const xs = [], ys = [], zs = [], joinIdx = []
  let partial = false

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si]
    const span = seg.s1 - seg.s0
    const n = Math.max(1, Math.ceil(Math.abs(span) / BAKE_DS))
    // j starts at 1 for every segment after the first: the join vertex was already pushed as the
    // previous segment's endpoint, and duplicating it would put a zero-length span in `cum`.
    for (let j = (si === 0 ? 0 : 1); j <= n; j++) {
      const s = seg.s0 + span * (j / n)
      const p = seg.centerline.pointAt(s)
      let y = elevAt ? elevAt(seg, s) : null
      if (y == null) { y = seg.gradeAt(s); if (elevAt) partial = true }
      xs.push(p.x); ys.push(y); zs.push(p.z)
    }
    if (si < segments.length - 1) joinIdx.push(xs.length - 1)
  }

  const n = xs.length
  const px = Float64Array.from(xs), py = Float64Array.from(ys), pz = Float64Array.from(zs)
  const cum = new Float64Array(n)
  for (let i = 1; i < n; i++) {
    cum[i] = cum[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1], pz[i] - pz[i - 1])
  }
  const route = { px, py, pz, cum, n, length: cum[n - 1], partial, junctions: [] }
  route.segs = segments; route.joinIdx = joinIdx   // DEC-303: which segment owns a vertex (the flat start arrow's bank)
  route.back = { seg: segments[0], dir: Math.sign(segments[0].s1 - segments[0].s0) || 1 }   // DEC-297: the road behind the start
  route.firstArc = markCoverage(route)

  // Only REAL intersections get an arrow. `endDeg` is the degree of the graph node the edge ends
  // at (tagged in mission.js `_roll()`); degree 2 is the road bending through, and no angle
  // threshold can distinguish that from a junction — this network kinks hard at degree-2 nodes.
  // A missing tag is treated as a junction so a plumbing break is visible rather than silent.
  for (let k = 0; k < joinIdx.length; k++) {
    const i = joinIdx[k]
    const deg = segments[k].endDeg ?? 3
    if (deg < 3) continue
    const out = _dirFwd(route, i, TAN_SPAN)
    if (!out) continue
    route.junctions.push({ i, s: cum[i], deg, ox: out.x, oz: out.z })
  }
  return route
}

/**
 * For every baked vertex, the EARLIEST arc at which the route covers that same piece of tarmac.
 *
 * A point-to-point mission never drives the same road twice, so this used to be a question nobody
 * had to ask. FEAT-61's paper route does: a route with a dead-end street on it goes down and comes
 * back, and measured on seeds 6 and 90 a tour re-drives 1-6 of its edges and lies on top of itself
 * at **0.0 m**. The chevron lattice ahead of the truck then crosses the return pass and draws
 * arrows on the tarmac under you pointing the other way (owner: "shows directions in both ways").
 *
 * `firstArc[i]` is the arc of the earliest vertex within REVISIT_M of vertex i — its own `cum[i]`
 * when nothing earlier covers it. That is strictly more than a "this is a second pass" flag, and
 * the difference is the whole fix: a flag cannot tell WHICH pass the truck is currently on, so
 * suppressing on it blanked the entire return leg the moment the player turned around, and the
 * guidance simply stopped (owner: "turned me around and ended right here"). With the arc, the
 * consumer can ask the only question that matters — is the earlier pass still AHEAD of me? — and
 * suppress just the ghost. See `_placeChevrons`.
 *
 * A uniform grid keeps this linear: a 19 km route bakes ~3200 vertices and the pairwise form would
 * be 10 M tests. Exported for test/gps-route.mjs.
 */
export function markCoverage (route) {
  const { px, pz, cum, n } = route
  const firstArc = new Float64Array(n)
  const cell = new Map()
  const key = (cx, cz) => `${cx},${cz}`
  for (let i = 0; i < n; i++) {
    firstArc[i] = cum[i]
    const cx = Math.floor(px[i] / REVISIT_M), cz = Math.floor(pz[i] / REVISIT_M)
    // Look only at what is ALREADY in the grid — i.e. strictly earlier vertices.
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        for (const j of cell.get(key(cx + ox, cz + oz)) || []) {
          if (cum[i] - cum[j] < REVISIT_ARC_M) continue
          if (cum[j] >= firstArc[i]) continue
          if ((px[j] - px[i]) ** 2 + (pz[j] - pz[i]) ** 2 <= REVISIT_M * REVISIT_M) firstArc[i] = cum[j]
        }
      }
    }
    const k = key(cx, cz)
    if (!cell.has(k)) cell.set(k, [])
    cell.get(k).push(i)
  }
  return firstArc
}

/**
 * Where along the baked route is (x, z)?
 *
 * Windowed around `lastIdx` so it costs ~50 distance tests a frame and stays monotonic through
 * a route that doubles back on itself. Falls back to a full scan when the lateral error blows
 * past REACQUIRE_M, so a wrong turn (or a teleport) re-acquires cleanly.
 *
 * SELF-OVERLAP IS ALREADY SAFE HERE, and it is worth writing down because it looks like it should
 * not be: on a route that drives the same road twice both passes are the same tarmac to the
 * millimeter, but `_scanNearest` keeps a candidate only on a STRICT improvement, so an exact tie
 * goes to the earlier index — the outbound pass — and the full-scan fallback cannot throw progress
 * onto the way back. The FEAT-61 turnaround defect was in the chevron LATTICE, not in here.
 *
 * @returns {{idx: number, s: number, lat: number}} s = arc along the route, lat = lateral error.
 */
export function advanceProgress (route, x, z, lastIdx = 0) {
  let best = _scanNearest(route, x, z, Math.max(0, lastIdx - BACK_V), Math.min(route.n - 1, lastIdx + FWD_V))
  if (best.lat > REACQUIRE_M) {
    const full = _scanNearest(route, x, z, 0, route.n - 1)
    if (full.lat < best.lat) best = full
  }
  return best
}

function _scanNearest (route, x, z, i0, i1) {
  const { px, pz, cum } = route
  let bi = i0, bd = Infinity
  for (let i = i0; i <= i1; i++) {
    const d = (px[i] - x) ** 2 + (pz[i] - z) ** 2
    if (d < bd) { bd = d; bi = i }
  }
  // Refine against the two adjacent spans so `s` is continuous rather than quantized to BAKE_DS.
  let bs = cum[bi], blat = Math.sqrt(bd)
  for (const j of [bi - 1, bi]) {
    if (j < 0 || j + 1 >= route.n) continue
    const ax = px[j], az = pz[j], bx = px[j + 1], bz = pz[j + 1]
    const ex = bx - ax, ez = bz - az
    const L2 = ex * ex + ez * ez
    if (L2 < 1e-9) continue
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / L2))
    const lat = Math.hypot(ax + ex * t - x, az + ez * t - z)
    if (lat < blat) { blat = lat; bs = cum[j] + (cum[j + 1] - cum[j]) * t; bi = j }
  }
  return { idx: bi, s: bs, lat: blat }
}

/** Unit XZ direction leaving vertex `i`, averaged forward over `span` meters. */
function _dirFwd (route, i, span) {
  let j = i
  while (j < route.n - 1 && route.cum[j] - route.cum[i] < span) j++
  return _unit(route.px[j] - route.px[i], route.pz[j] - route.pz[i])
}

function _unit (x, z) {
  const m = Math.hypot(x, z)
  return m < 1e-6 ? null : { x: x / m, z: z / m }
}

/**
 * Interpolated world point + travel direction at arc `s` along the route.
 * `hint` is a starting vertex index (the caller marches forward, so this is O(1) amortized).
 *
 * `grade` is the signed rise-over-run of the span (dy / horizontal length) — the road's pitch at
 * this point, which the chevrons lie back into so they are not met edge-on on a climb.
 */
export function sampleRoute (route, s, hint = 0) {
  const { px, py, pz, cum, n } = route
  const sc = Math.min(Math.max(s, 0), cum[n - 1])
  let i = Math.min(Math.max(hint, 0), n - 2)
  while (i > 0 && cum[i] > sc) i--
  while (i < n - 2 && cum[i + 1] < sc) i++
  const span = cum[i + 1] - cum[i]
  const t = span > 1e-6 ? (sc - cum[i]) / span : 0
  const ex = px[i + 1] - px[i], ey = py[i + 1] - py[i], ez = pz[i + 1] - pz[i]
  const dir = _unit(ex, ez) || { x: 0, z: 1 }
  const horiz = Math.hypot(ex, ez)
  return {
    x: px[i] + ex * t,
    y: py[i] + ey * t,
    z: pz[i] + ez * t,
    dx: dir.x, dz: dir.z,
    grade: horiz > 1e-6 ? ey / horiz : 0,
    idx: i,
  }
}

// ── geometry ────────────────────────────────────────────────────────────────────────────────

/**
 * A flat "V" chevron lying in XZ, apex pointing local +Z (the travel direction). Hand-built
 * rather than extruded: it is four triangles and needs no shape triangulation at load.
 */
function _chevronGeometry () {
  const W = 1.5, D = 1.6, T = 0.6
  //      p0 apex-outer            p3 apex-inner
  const p = [
    [0, D / 2], [W, -D / 2], [W, -D / 2 - T], [0, D / 2 - T], [-W, -D / 2], [-W, -D / 2 - T],
  ]
  const tri = [[0, 1, 2], [0, 2, 3], [0, 3, 5], [0, 5, 4]]   // wound so the normal is +Y
  const pos = []
  for (const [a, b, c] of tri) {
    for (const k of [a, b, c]) pos.push(p[k][0], 0, p[k][1])
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

/**
 * The junction arrow: a plain flat arrow standing UPRIGHT on its edge, like a sign board, tip
 * pointing along local +X.
 *
 * It stands vertically because a horizontal glyph is the one thing a driver cannot see — from a
 * chase cam you meet it almost exactly edge-on, which is what killed the earlier flat curved
 * version. Standing up, it presents its face; and because the whole board is aimed straight down
 * the road you are meant to take, the direction it indicates IS its orientation. No left/right
 * variants, no turn-angle sweep — the road does the talking.
 *
 * Built in XY (x = along the arrow, y = up) with its bottom edge on y = 0, so the mesh position
 * is where it stands.
 */
function _arrowGeometry () {
  const L = 7.5, hl = 3.2, shaft = 1.5, hw = 3.2   // total length, head length, shaft/head heights
  const s = new THREE.Shape()
  s.moveTo(0, -shaft / 2)
  s.lineTo(L - hl, -shaft / 2)
  s.lineTo(L - hl, -hw / 2)
  s.lineTo(L, 0)
  s.lineTo(L - hl, hw / 2)
  s.lineTo(L - hl, shaft / 2)
  s.lineTo(0, shaft / 2)
  s.closePath()
  const g = new THREE.ShapeGeometry(s)
  // Center it on the node along its length, and lift so the board sits ON the mesh origin.
  g.translate(-L / 2, hw / 2, 0)
  return g
}

/**
 * FEAT-297: the marker over an off-road objective: a down arrow with its TIP on y = 0 and its tail up. Two crossed
 * vanes (one in XY, one in ZY), so it reads from every side as it spins instead of vanishing edge-on twice a turn.
 */
function _markerGeometry () {
  const L = OBJ_ARROW_H, hl = L * 0.45, shaft = L * 0.18, hw = L * 0.6
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.lineTo(hw / 2, hl)
  s.lineTo(shaft / 2, hl)
  s.lineTo(shaft / 2, L)
  s.lineTo(-shaft / 2, L)
  s.lineTo(-shaft / 2, hl)
  s.lineTo(-hw / 2, hl)
  s.closePath()
  return [new THREE.ShapeGeometry(s), new THREE.ShapeGeometry(s).rotateY(Math.PI / 2)]
}

// ── FEAT-414 wind-look geometry: the same glyphs drawn as trails (wind-trail.js), in the same frames as the flat ones ──
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const bez = (a, b, c, d, n = 20) => new THREE.CubicBezierCurve3(a, b, c, d).getPoints(n)
const UP = V(0, 1, 0), FACE = V(0, 0, 1)
const radial = (p) => V(p.x, 0, p.z).normalize()
const TRAIL_W = 0.32   // m: a strand's width at its widest

/** The chevron as two swooping arms that cross just past the apex, plus a short centre thread. XZ, apex +Z. */
function _windChevron () {
  const arm = (s) => ({ pts: bez(V(-1.9 * s, 0, -1.8), V(-1.3 * s, 0, -0.2), V(-0.6 * s, 0, 0.5), V(0.25 * s, 0, 1.0)),
    normal: UP, w: TRAIL_W, seed: s > 0 ? 0 : 0.5 })
  return trailRibbon([arm(1), arm(-1),
    { pts: bez(V(0, 0, -2.2), V(0.25, 0, -1.4), V(-0.25, 0, -0.6), V(0, 0, 0.1)), normal: UP, w: TRAIL_W * 0.7, seed: 0.25 }])
}

/** The junction board as three swaying shaft threads and two head strands sweeping into the tip. XY, tip +X, bottom y = 0. */
function _windArrow () {
  const cy = 1.6, strands = []
  for (const [k, dy] of [[0, -0.5], [1, 0], [2, 0.5]]) {
    const pts = []
    for (let i = 0; i <= 24; i++) {
      const x = -3.75 + 6.4 * i / 24
      pts.push(V(x, cy + dy + 0.22 * Math.sin(x * 1.1 + k * 2.1), 0))
    }
    strands.push({ pts, normal: FACE, w: TRAIL_W, seed: k * 0.31 })
  }
  for (const s of [1, -1]) strands.push({ pts: bez(V(0.2, cy + 1.9 * s, 0), V(1.6, cy + 1.4 * s, 0), V(2.9, cy + 0.5 * s, 0), V(3.85, cy, 0)),
    normal: FACE, w: TRAIL_W, seed: s > 0 ? 0.6 : 0.85 })
  return trailRibbon(strands)
}

/** The objective marker as three threads spiralling down a cone onto its tip (y = 0), running downward. */
function _windMarker () {
  const L = OBJ_ARROW_H, strands = []
  for (let k = 0; k < 3; k++) {
    const pts = []
    for (let i = 0; i <= 30; i++) {
      const u = i / 30, r = 0.05 + 0.85 * (1 - u), a = k * 2.0944 + u * 1.25 * 6.2832
      pts.push(V(r * Math.cos(a), 0.1 + (L - 0.1) * (1 - u), r * Math.sin(a)))
    }
    strands.push({ pts, normal: radial, w: TRAIL_W * 0.8, seed: k / 3 })
  }
  return trailRibbon(strands)
}

/** The destination ring as three currents circling it, each rising and falling once round (radius 6, like the torus). */
function _windRing () {
  const strands = []
  for (let k = 0; k < 3; k++) {
    const pts = []
    for (let i = 0; i <= 64; i++) {
      const a = k * 2.0944 + i / 64 * 6.2832 * 0.8
      pts.push(V(6 * Math.cos(a), 0.6 * Math.sin(a * 2 + k), 6 * Math.sin(a)))
    }
    strands.push({ pts, normal: radial, w: TRAIL_W * 1.2, seed: k / 3 })
  }
  return trailRibbon(strands)
}

/** DEC-287: the start board goes once the truck is START_GONE_M from where it accepted, either way. */
export const startBoardGone = (at, car) => Math.hypot(car.x - at.x, car.z - at.z) > START_GONE_M

// ── the system ──────────────────────────────────────────────────────────────────────────────

export class GpsSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {{ getRoute: () => object|null, getCar: () => {x:number,z:number},
   *           getRoad?: () => object|null }} opts
   *   getRoute returns the live mission object (with `.segments`) while navigation should be
   *   shown, else null. Identity change ⇒ rebake.
   *   getRoad returns the RoadSystem, read ONLY at bake time (not per frame) for the design
   *   profile the carve actually uses — see bakeRoute's ELEVATION SOURCE note.
   */
  constructor (scene, { getRoute, getCar, getFwd = null, getSpeed = null, getRoad = null, getObjectiveTopY = null }) {
    this._scene = scene
    this._getRoute = getRoute
    this._getCar = getCar
    this._getSpeed = getSpeed
    this._getFwd = getFwd     // FEAT-215: the truck's forward {x, z}, unit, horizontal
    this._uturn = false       // DEC-287: wrong way (read by main.js for the HUD alert)
    this._startPending = false   // markStart() armed, waiting for a baked route
    this._startAt = null      // {x, z}: where the truck was when the start board was placed
    this._getRoad = getRoad
    this._getObjectiveTopY = getObjectiveTopY   // FEAT-297: (objective) -> world Y of its roof, or null when it is no POI
    this._route = null
    this._src = null          // the mission object the current bake came from (identity compare)
    this._bakeRev = -1        // road._networkRev the current bake was taken at
    this._idx = 0
    this._t = 0

    this.group = new THREE.Group()
    this.group.name = 'gps'
    this.group.renderOrder = 3
    scene.add(this.group)

    // FEAT-414: normal alpha blending (additive flooded the screen from inside the board), one material per glyph so
    // each fades on its own opacity, all patched by wind-trail.js (near fade, instance fade, the wind strand). Every
    // state the look switch touches is a uniform or a GL state (colour, opacity, depthWrite), never a define, so the
    // program set is fixed from load. FEAT-238: Lambert so the headlights reach it; setNight trades lit for glow.
    this._mats = []
    const mat = () => {
      const m = patchGuide(new THREE.MeshLambertMaterial({
        color: GPS_COLOR, emissive: GPS_COLOR, transparent: true, side: THREE.DoubleSide, flatShading: true,
      }))
      this._mats.push(m)
      return m
    }

    this._chevGeo = _chevronGeometry()
    this._chevMat = mat()
    this._chev = new THREE.InstancedMesh(this._chevGeo, this._chevMat, CHEV_COUNT)
    this._chev.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this._chev.frustumCulled = false
    this._chev.renderOrder = 3
    this._chev.visible = false
    for (let i = 0; i < CHEV_COUNT; i++) this._chev.setColorAt(i, new THREE.Color(1, 1, 1))
    this.group.add(this._chev)

    this._arrowGeo = _arrowGeometry()
    this._arrowMat = mat()
    this._arrow = new THREE.Mesh(this._arrowGeo, this._arrowMat)
    this._arrow.frustumCulled = false
    this._arrow.renderOrder = 3
    this._arrow.visible = false
    this.group.add(this._arrow)

    this._objMat = mat()
    this._objArrow = new THREE.Group()   // FEAT-218 / FEAT-297: the down arrow over an off-road objective
    for (const g of _markerGeometry()) {
      const m = new THREE.Mesh(g, this._objMat)
      m.frustumCulled = false
      m.renderOrder = 3
      this._objArrow.add(m)
    }
    this._objArrow.visible = false
    this.group.add(this._objArrow)

    this._startMat = mat()
    // DEC-287/DEC-303: the same arrow, fixed at the mission's start, laid FLAT (a copy of the geometry: xy -> xz, centered)
    const laid = (g) => g.clone().translate(0, -1.6, 0).rotateX(-Math.PI / 2)
    this._startArrow = new THREE.Mesh(laid(this._arrowGeo), this._startMat)
    this._startArrow.rotation.order = 'YZX'   // yaw, then pitch with the grade, then roll with the bank
    this._startArrow.frustumCulled = false
    this._startArrow.renderOrder = 3
    this._startArrow.visible = false
    this.group.add(this._startArrow)

    this._ringGeo = new THREE.TorusGeometry(6, 0.35, 8, 40)
    this._ringGeo.rotateX(Math.PI / 2)
    this._ringMat = mat()
    this._ring = new THREE.Mesh(this._ringGeo, this._ringMat)
    this._ring.frustumCulled = false
    this._ring.renderOrder = 3
    this._ring.visible = false
    this.group.add(this._ring)

    // FEAT-414: both looks' geometry, built once; setLook swaps which one each mesh draws.
    const windArrow = _windArrow()
    this._geos = {
      flat: { chev: this._chevGeo, arrow: this._arrowGeo, start: this._startArrow.geometry, ring: this._ringGeo,
        obj: this._objArrow.children.map(c => c.geometry) },
      wind: { chev: _windChevron(), arrow: windArrow, start: laid(windArrow), ring: _windRing(), obj: [_windMarker(), null] },
    }

    this._dummy = new THREE.Object3D()
    this._col = new THREE.Color()
    this._night = 0
    this.enabled = true
    this.setLook('flat')
  }

  /** FEAT-414: 'flat' | 'wind' | 'wind-earthy' (GUIDE_LOOKS). Also flips the zone curtains (WIND.uWind, FEAT-415). */
  setLook (name) {
    const L = GUIDE_LOOKS[name] ?? GUIDE_LOOKS.flat, G = this._geos[L.wind ? 'wind' : 'flat']
    this._look = L
    this.lookName = GUIDE_LOOKS[name] ? name : 'flat'
    WIND.uWind.value = L.wind
    this._chev.geometry = G.chev
    this._arrow.geometry = G.arrow
    this._startArrow.geometry = G.start
    this._ring.geometry = G.ring
    this._objArrow.children.forEach((c, i) => { c.visible = !!G.obj[i]; if (G.obj[i]) c.geometry = G.obj[i] })
    for (const m of this._mats) m.depthWrite = !L.wind   // the flat look is opaque paint; the trails are see-through
    this._chevMat.opacity = this._startMat.opacity = L.opacity
    this.setNight(this._night)
  }

  /** FEAT-41 seam: the story-mode assists page flips this. */
  setEnabled (v) {
    this.enabled = !!v
    if (!this.enabled) this._hideAll()
  }

  /** FEAT-238: n = night factor 0..1 (1 = dark). Own glow falls to GPS_NIGHT_FLOOR, lit term (headlights) rises. */
  setNight (n) {
    this._night = n
    const L = this._look, glow = (1 - n * (1 - GPS_NIGHT_FLOOR)) * L.glow
    for (const m of this._mats) {
      m.emissive.set(L.color)
      m.emissiveIntensity = glow
      m.color.set(L.color).multiplyScalar(L.lit + n * (GPS_LIT_GAIN - L.lit))
    }
  }

  /** Drop the baked route (seed change / world teardown). Re-bakes on the next update. */
  clearRoute () { this._route = null; this._src = null; this._bakeRev = -1; this._hideAll() }

  /**
   * Design elevation on `seg` at arc `s`, from the SAME profile the carve, the ribbon mesh and the
   * physics read — `RoadSystem.runProfile(...).gradeY`. Returns null when the run is not in the
   * network (the far end of a long route is often not streamed yet at offer time), so bakeRoute
   * can fall back and flag the bake `partial`; `update` then re-bakes as the network grows.
   *
   * runProfile is keyed on the run's own DRIVEN arc, and so is the `s` that reaches here: BUG-41
   * re-parameterized edgeParData's sampler onto that same domain, so the two indices name the same
   * physical point by construction. They did NOT before — on a merged run the sampler still carried
   * the pre-merge centerline arc, and one `s` named points up to 17.3 m apart along the road.
   * Measured over 5 k route samples on seed 6 the resulting elevation matches the carved surface to
   * 0.09 m at p90 (0.26 m worst within 10 m of a run end, where the junction arrow stands) — pinned
   * by test/gps-route.mjs so a re-parameterization of either arc cannot drift this silently.
   */
  _profileY (seg, s) {
    const road = this._getRoad?.()
    if (!road || !seg.runKey || !road._network?.has(seg.runKey)) return null
    const p = road.runProfile(s, seg.runKey)
    return Number.isFinite(p?.gradeY) ? p.gradeY : null
  }

  _hideAll () { this._chev.visible = false; this._arrow.visible = false; this._ring.visible = false; this._objArrow.visible = false; this._startArrow.visible = false; this._startPending = false; this._uturn = false }

  update (dt) {
    if (!this.enabled) return
    const mission = this._getRoute?.()
    if (!mission || !mission.segments?.length) {
      if (this._route) this.clearRoute()
      return
    }
    // Re-bake on a new mission, and also whenever the road network has grown under a PARTIAL bake:
    // a route baked at offer time reaches past the streamed band, and those far segments fell back
    // to the (wrong-by-meters) par sampler. One cheap revision compare per frame; the bake itself
    // only re-runs while something is still missing.
    //
    // FEAT-63 rides this identity check and needs nothing else: a re-planned paper route arrives as
    // a NEW object, so it re-bakes here and `_idx = 0` re-acquires progress against the new line.
    // Do not "optimize" the compare into a deep or id-based one — the cheap identity test is the
    // whole seam a re-plan hangs on.
    const rev = this._getRoad?.()?._networkRev ?? -1
    if (mission !== this._src || (this._route?.partial && rev !== this._bakeRev)) {
      // Progress resets only for a NEW route. A partial re-bake of the same mission samples the
      // same segments at the same XZ vertices (only elevation fills in), so `_idx` stays valid —
      // resetting it would let the windowed scan snap to the outbound pass of an out-and-back.
      if (mission !== this._src) this._idx = 0
      this._src = mission
      this._route = bakeRoute(mission.segments, (seg, s) => this._profileY(seg, s))
      this._bakeRev = rev
    }
    const route = this._route
    if (!route || route.n < 2) { this._hideAll(); return }

    this._t += dt
    const car = this._getCar()
    const prog = advanceProgress(route, car.x, car.z, this._idx)
    this._idx = prog.idx

    this._placeChevrons(route, prog.s)
    this._placeArrow(route, prog.s)
    this._updateWrongWay(route, prog.s)
    this._placeStart(route, prog.s, car)
    // FEAT-187: a route flagged noRing (a demolition job's) has no destination circle — its targets wear halos.
    this._placeRing(route, prog.s)
  }

  /**
   * Chevrons are pinned to a FIXED lattice in world space — arc `k * CHEV_SPACING` along the
   * route — not to an offset ahead of the truck. So they hold still and you drive into them,
   * rather than gliding along in front of you like a tow rope. The ten instances are just a pool
   * recycled forward: as `s` crosses a lattice step every instance shifts one slot, and the
   * lattice positions themselves never move.
   */
  _placeChevrons (route, s) {
    const k0 = Math.floor(s / CHEV_SPACING)
    let hint = this._idx
    let any = false
    for (let i = 0; i < CHEV_COUNT; i++) {
      const sc = (k0 + i) * CHEV_SPACING
      // Fade in at the far end, and fade OUT over the last CHEV_NEAR meters — the one you are
      // about to reach dissolves instead of vanishing under the bumper.
      const far  = Math.min(1, (CHEV_COUNT - 1 - i) / CHEV_FADE)
      const near = Math.min(1, Math.max(0, (sc - s) / CHEV_NEAR))
      const k = Math.min(far, near)
      const d = this._dummy
      if (sc > route.length || k <= 0.01) {
        d.scale.setScalar(0)          // past the destination, or already driven through
        d.position.set(0, -1e4, 0)
        d.updateMatrix()
        this._chev.setMatrixAt(i, d.matrix)
        continue
      }
      const p = sampleRoute(route, sc, hint)
      hint = p.idx
      // GHOST SUPPRESSION (FEAT-61). On a route that drives a street out and back, the chevron
      // lattice ahead of you crosses the RETURN pass — same tarmac, arrows pointing the other way.
      //
      // THE TEST IS "IS THE EARLIER PASS STILL AHEAD OF ME", not "is this a second pass". Those come
      // apart exactly when it matters: once you HAVE turned around, the leg you are driving is the
      // second pass over that tarmac, and suppressing on second-pass-ness blanked every chevron for
      // the rest of the route — the guidance stopped dead at the turnaround (owner, 2026-08-09).
      // Here a chevron is a ghost only while the pass that covers the same ground sooner is itself
      // still in front of the truck; the moment the truck is past it, this becomes the live pass and
      // draws normally.
      const firstArc = route.firstArc?.[p.idx]
      if (firstArc != null && firstArc < sc - REVISIT_ARC_M && firstArc >= s - REVISIT_M) {
        d.scale.setScalar(0)
        d.position.set(0, -1e4, 0)
        d.updateMatrix()
        this._chev.setMatrixAt(i, d.matrix)
        continue
      }
      d.position.set(p.x, p.y + CHEV_HOVER, p.z)
      // Yaw onto the travel direction (rotY maps local +Z onto (sin, cos)), then PITCH the glyph
      // back into the road's slope. Flat-in-XZ chevrons are met almost exactly edge-on by the chase
      // cam on a climb — the one orientation that hides a shape — so on an uphill they thinned to a
      // line. Lying in the road plane instead, the camera sees the same face it sees of the tarmac.
      // Rotation order matters: yaw about world Y first, then pitch about the glyph's own X.
      d.rotation.set(0, Math.atan2(p.dx, p.dz), 0)
      d.rotateX(-Math.atan(p.grade))
      d.scale.setScalar(1)
      d.updateMatrix()
      this._chev.setMatrixAt(i, d.matrix)
      this._chev.setColorAt(i, this._col.setScalar(k))
      any = true
    }
    this._chev.instanceMatrix.needsUpdate = true
    if (this._chev.instanceColor) this._chev.instanceColor.needsUpdate = true
    this._chev.visible = any
  }

  _placeArrow (route, s) {
    // The next real intersection ahead. bakeRoute has already dropped degree-2 nodes, so every
    // entry here is somewhere the driver genuinely has a choice.
    let j = null
    for (const jn of route.junctions) {
      if (jn.s - s < -ARROW_PAST) continue
      if (jn.s - s > ARROW_IN) break
      j = jn; break
    }
    if (!j) { this._arrow.visible = false; return }

    const dist = j.s - s
    const fade = dist > ARROW_FULL
      ? 1 - (dist - ARROW_FULL) / (ARROW_IN - ARROW_FULL)
      : Math.min(1, (dist + ARROW_PAST) / ARROW_PAST)      // fades back out just past the node
    this._arrow.position.set(
      route.px[j.i],
      route.py[j.i] + ARROW_HOVER + Math.sin(this._t * 1.6) * 0.12,
      route.pz[j.i])
    // Board stands upright, aimed straight down the EXIT road: rotY maps local +X onto
    // (cos, -sin), so yaw = atan2(-oz, ox) puts the tip on the outgoing direction.
    this._arrow.rotation.set(0, Math.atan2(-j.oz, j.ox), 0)
    this._arrowMat.opacity = Math.max(0, Math.min(1, fade)) * this._look.opacity
    this._arrow.visible = this._arrowMat.opacity > 0.02
  }

  _updateWrongWay (route, s) {
    const f = this._getFwd?.()
    if (!f || route.length - s < 30 || this._getSpeed?.() < UT_MIN_SPEED) { this._uturn = false; return }   // BUG-332: a parked truck points nowhere in particular
    // FEAT-406: the route's direction UNDER the truck, not 8 m on: a route's own 130-160° junction turn read 8 m ahead points
    // against a truck that is driving it correctly.
    const t = sampleRoute(route, s)
    const c = f.x * t.dx + f.z * t.dz
    this._uturn = c < UT_ON || (this._uturn && c < UT_OFF)
  }

  /** True while the truck points against the route (hysteresis UT_ON / UT_OFF). */
  get wrongWay () { return this._uturn }

  /** DEC-287: a mission was accepted: the next baked frame stands the start board on the road ahead, fixed. */
  markStart () { this._startPending = true; this._startArrow.visible = false; this._startAt = null }

  /**
   * DEC-297: the point STAND_BEHIND m back along the road from route arc `s`, with the route's direction there.
   * Inside the route it is just arc s - 10. Before the route's start it walks the first edge's own centerline the
   * other way (clamped at the edge's end, a junction or road end); with under 1 m of road there it extrapolates
   * straight back along the first tangent at the route's start height.
   */
  _behind (route, s) {
    const want = STAND_BEHIND - s
    const p0 = sampleRoute(route, 0), { seg, dir } = route.back
    if (want <= 0) {
      const p = sampleRoute(route, s - STAND_BEHIND)
      const { segs, joinIdx: J } = route
      let k = 0
      while (k < J.length && J[k] < p.idx + 1) k++   // the segment whose vertex run holds this span
      const a = k ? J[k - 1] : 0, b = k < J.length ? J[k] : route.n - 1, sg = segs[k]
      const f = Math.min(1, Math.max(0, (s - STAND_BEHIND - route.cum[a]) / ((route.cum[b] - route.cum[a]) || 1)))
      return { ...p, bank: this._bank(sg, sg.s0 + (sg.s1 - sg.s0) * f, Math.sign(sg.s1 - sg.s0) || 1) }
    }
    const room = dir > 0 ? seg.s0 : seg.centerline.length - seg.s0   // road left behind the first point
    const d = Math.min(want, Math.max(room, 0))
    if (d < 1) return { ...p0, x: p0.x - p0.dx * want, z: p0.z - p0.dz * want }
    const sa = seg.s0 - dir * d, q = seg.centerline.pointAt(sa)
    return { ...p0, x: q.x, z: q.z, y: this._profileY(seg, sa) ?? seg.gradeAt(sa), bank: this._bank(seg, sa, dir) }
  }

  /** sin(camber) of the road at segment arc `s`, signed to rise on the RIGHT of the route's direction (`dir` = the run's); 0 when unstreamed. */
  _bank (seg, s, dir) {
    const road = this._getRoad?.()
    if (s < Math.min(seg.s0, seg.s1) || s > Math.max(seg.s0, seg.s1)) return 0
    if (!road || !seg.runKey || !road._network?.has(seg.runKey)) return 0
    const c = road.camberProfile(s, seg.runKey)
    return Number.isFinite(c) ? Math.sin(c) * dir : 0
  }

  _placeStart (route, s, car) {
    if (this._startPending) {
      this._startPending = false
      const p = this._behind(route, s)
      this._startArrow.position.set(p.x, p.y + START_HOVER, p.z)
      // DEC-303: lies on the road like a painted arrow: yaw tip on the direction of travel, pitch with the grade, roll with the bank
      this._startArrow.rotation.set(-Math.asin(p.bank ?? 0), Math.atan2(-p.dz, p.dx), Math.atan(p.grade))
      this._startAt = { x: car.x, z: car.z }
    }
    if (this._startAt && startBoardGone(this._startAt, car)) this._startAt = null
    this._startArrow.visible = !!this._startAt
  }

  /**
   * The route's end. An objective that sits OFF the road (FEAT-218: `objective` further than OFFROAD_M from the
   * route's last road point: a paper stop, a demolition target, a POI) gets the marker over IT (FEAT-297, DEC-434): an
   * arrow pointing straight down, its tip OBJ_MARGIN over the roof, spinning and bobbing; one on the road keeps the ring.
   */
  _placeRing (route, s) {
    const remain = route.length - s
    const n = route.n - 1
    const o = this._src?.objective ?? this._src?.customers?.at(-1)   // a paper round ends at its last customer
    const off = o && Math.hypot(o.x - route.px[n], o.z - route.pz[n]) > OFFROAD_M
    this._ring.visible = this._objArrow.visible = false
    if (remain > 260) return
    const fade = Math.min(1, (260 - remain) / 60)
    if (off) {
      const top = this._getObjectiveTopY?.(o) ?? route.py[n] + OBJ_NO_TOP
      this._objArrow.position.set(o.x, top + OBJ_MARGIN + Math.sin(this._t * 2.4) * OBJ_BOB, o.z)   // depth-tested (DEC-462): walls and props still hide it
      this._objArrow.rotation.y = this._t * OBJ_SPIN
      this._objMat.opacity = fade * this._look.opacity
      this._objArrow.visible = true
      return
    }
    if (this._src?.noRing) return
    this._ring.position.set(route.px[n], route.py[n] + RING_HOVER, route.pz[n])
    this._ring.rotation.y = this._t * 0.5
    this._ringMat.opacity = fade * this._look.opacity
    this._ring.visible = true
  }

}

/**
 * Self-contained lil-gui folder (same pattern as addPropGui) so debug.js stays untouched.
 * Default ON: until the FEAT-41 assists page exists, playtesters and par calibration want it up.
 */
export function addGpsGui (gui, gps) {
  const f = gui.addFolder('GPS (FEAT-39)')
  f.close()
  const state = { enabled: true, look: gps.lookName }
  f.add(state, 'enabled').name('Navigation arrows').onChange(v => gps.setEnabled(v))
  // FEAT-414: the owner's choice between the two looks (flips the zone curtains too, FEAT-415). Temporary: the loser goes.
  f.add(state, 'look', Object.keys(GUIDE_LOOKS)).name('Arrow + zone look').onChange(v => gps.setLook(v))
  return f
}
