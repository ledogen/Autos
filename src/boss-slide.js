/**
 * src/boss-slide.js — FEAT-326 slice 1, PROTOTYPE: one boss rock slide closing the road, broken with thrown charges.
 *
 * The physical core only (no route, clock, retry or mission wiring): the debug panel builds ONE slide on the road ahead
 * of the truck, the throw key (F, hold to aim, release to throw) throws charges while it stands, and each charge goes
 * off where it lands. Built against handles like rockslide.js: every body goes through DebrisSystem, the road and the
 * ground through what main.js hands in. No engine types here (CLAUDE.md § Import seams).
 *
 * Owner-fixed (DEC-491 and the FEAT-326 ticket): ~150 rocks a slide; oblong, stackable rocks in 7 sizes; a boss rock's
 * physics shape is a 12-point convex hull while the drawn rock is unchanged (the one MESH == PHYSICS exception);
 * 18 charges (owner, 2026-11-27); "split large rocks into smaller rocks. Then if it hits a small rock directly it just deletes it"; rocks
 * sleep until disturbed (the engine's own sleep, nothing added). The live slide's round rocks (rockslide.js) are
 * untouched. Every number marked [DEFAULT] is the prototype's simplest pick, listed in the ticket's Open questions.
 *
 * Slice 2 (DEC-496, the owner's drive): static rocks close both shoulders beside the slide, "a little bigger than the
 * largest rigid body rock" so they read as immovable. They are the game's static prop rocks (terrain-physics.js
 * PropPhysics): one static engine body of triangle meshes built from the drawn rocks' own triangles, and the same
 * triangles for the wheels through wheelContacts (main.js queryContacts `extra`, prop-collider.js sphereVsMesh) —
 * MESH == PHYSICS. The engine instance is HANDED in (as terrain-physics.js is); nothing here imports the adapter. A throw
 * waits BOSS.cooldownS after the last one.
 *
 * Slice 4 (DEC-507..510, "routing plus a drivable boss"): buildBossWorld trims the region's exits shortly past the edge,
 * scores each exit by the boss ground beyond it and opens the best, routes the camp leg (~2 km) and puts the camp at
 * its end, picks five sites with a 45° barrier 3 m up the slope on both sides (dug in up to 3 m where the ground lacks
 * one), and routes one dead-end boss road through them to an end pad. A pure function of the seed, built cold at story
 * go-live; nothing of it is saved (only the player's attempt is: saveAttempt). main.js builds each slide at the low-quality render distance and clears all rubble at the end.
 */

import * as THREE from 'three'
import { rockGeo, runAt, runNear, SLIDE } from './rockslide.js'
import { ECONOMY_PARAMS } from './economy.js'
import { computePar, PAR_REF } from './par.js'
import { DAY_PARAMS } from './day.js'
import { REGION_MARGIN, routeLeftM } from './mission.js'
import { thinHull } from './debris.js'
import { mulberry32 } from './seed.js'
import { sphereVsMesh } from './props/prop-collider.js'

export const BOSS = {
  rocks: 150,                       // DEC-491
  // Seven sizes: long semi-axis 0.25 → 1.2 m in a ×1.30 ladder, drawn 30:24:18:12:8:5:3 (the FEAT-326 research mix:
  // oblong granite ≈ 65 kg … 7.2 t, the biggest 2.4 × 1.2 × 1.6 m). The smallest is today's slide-rock size.
  sizeR: Array.from({ length: 7 }, (_, i) => 0.25 * (1.2 / 0.25) ** (i / 6)),
  sizeW: [30, 24, 18, 12, 8, 5, 3],
  axisScale: [1, 0.5, 0.65],        // long : tall : wide — the owner's "oblong, somewhat stackable"
  hullPts: 12,                      // DEC-491: the physics shape, the drawn rock's 12 most spread-out vertices
  aheadM: 40,                       // [DEFAULT] the slide's near face, this far ahead along the road
  widthM: 10,                       // across the road: the asphalt, edge to edge (road.js roadHalfWidth 5); the shoulders are rock
  depthM: 2.5,                      // [DEFAULT] mean fill height of the drop heap (it settles lower); DEC-496 "does not block
                                    // the road enough": 1.5 settled to a 0.62–0.75 m crest. Same rocks, shorter and taller heap
  charges: 18,                      // owner 2026-11-27: "lets lower to 18 total charges" (DEC-507 had 20)
  chargeKg: 2.5,                    // [DEFAULT] a thrown bundle
  armS: 0.15, fuseS: 4,             // [DEFAULT] impact fuse, live after armS; goes off at fuseS whatever it touched
  directR: 1.2,                     // [DEFAULT] m from the charge to a rock's surface: a "direct hit" (split / delete)
  smallMax: 1,                      // [DEFAULT] sizes 0..smallMax are "small": a direct hit deletes them
  blastR: 4,                        // [DEFAULT] m, the push reaches this far (to the rock's surface)
  blastK: 5000,                     // [DEFAULT] N·s/m²: impulse = K · πr² · (1 − d/blastR), r the rock's long semi-axis
  cooldownS: 3,                     // DEC-496: "a painfully slow delay between throws ... 3 seconds"
  // DEC-496 static shoulder rocks: long semi-axis ×1.25 the largest loose rock's (sizeR[6] = 1.2 m), the same blob and
  // axisScale, so 3.0 × 1.5 × 1.95 m before the blob's noise. Long axis across the road, laid side by side outward
  // from just inside the asphalt edge; their tapered ends overlap deep (centers 0.7 of the two half-spans apart), or the
  // junctions left 1.8 m gaps under 0.35 m (the proof's map).
  shoulderR: 1.5,
  // [DEFAULT] per shoulder: asphalt edge → ~22 m out. Not "until the hillside closes it": the proof drove the truck past
  // a slide along ground steeper than 30° beside the third rock, so the line runs on up the hill or down the drop.
  shoulderN: 8,
  shoulderInM: 0.6,                 // the first one's road face this far inside the asphalt edge (the pile thins at the edge);
                                    // the heap drops this much narrower, so no loose rock is born inside one
  shoulderSinkM: 0.25,              // sunk this far into the ground under it, along its tilt
}

/**
 * Slice 4 (DEC-507..510): the boss's ROAD. The story opens one exit of the region, routes a camp leg of a couple of km
 * up it, and from the camp a dead-end boss road through five slide sites picked FIRST, in the ground behind the camp.
 * Everything here is pure: the region's exits (road.js storyTrim), the raw ground, a water test. road.js addStoryRun
 * routes and solves what planBossWorld picks.
 *
 * A SITE (DEC-507, the owner's rule): no hillside needed, "a barrier to skipping": on BOTH sides, at every station
 * across the heap and marginM past it each way, the ground outward from the asphalt edge meets a slope of 1 or more
 * (45°), up (a WALL) or down (a DROP), wallLen m measured up the slope, starting within bandM of the center line, the
 * stretch the static shoulder rocks close. Where the ground has none, the boss road digs itself in, up to digMax m
 * ("we can dig the road down to create the slopes that contain the rock slide"), and its cut bank is a plane face at
 * ROUTE.bankSlope (road.js storyCut). Every [DEFAULT] is the prototype's pick, listed in the ticket.
 */
export const SITE = {
  bandM: 24,          // the shoulder rock line's reach from the center line (8 rocks a side)
  wallDeg: 45,        // DEC-507: "slope of 1"
  wallLen: 3,         // DEC-507: "3m up the slope" — measured along the slope (at exactly 45°, 2.1 m of height)
  marginM: 15,        // [DEFAULT] the barrier holds this far before and past the heap
  stepM: 0.25,        // the walk's step: a coarser one loses up to a step of slope at each end of the face
}

export const ROUTE = {
  trimM: 100,
  wayInM: 300,
  vias: true,         // the leg goes through the world's own road sites (false: one routed edge per piece, slice 4's first build)        // the way out (onWayOut) starts this far inside the region, well inside the edge fade's line         // [DEFAULT] DEC-509 "trim the roads shortly after the boundaries": this far past the region radius
  legM: 2000,         // DEC-507 "a couple kilometers up that road": the camp this far (straight line) from the exit's cut
  bossM: 7000,        // [DEFAULT] camp → end in a straight line; routed, 8–10 km of road (DEC-507)
  at: [0.15, 0.32, 0.49, 0.66, 0.83],   // [DEFAULT] the five sites' nominal places, as shares of camp → end
  winAlong: 300, winLat: 600, grid: 100, fine: 25,   // [DEFAULT] each site's search window (m) and its coarse/fine lattice
  turn: [-40, -20, 0, 20, 40],                       // [DEFAULT] headings tried at a site, degrees off the corridor
  digMax: 3,          // DEC-507: "up to 3 m"
  bankSlope: 1.2,     // [DEFAULT] the dug bank's face (50°): a 45° face would meet the rule only at its exact slope
  keepOutM: 300,      // [DEFAULT] every site this far outside the trim radius (clear of the closed exits' stubs)
  repick: 2,          // [DEFAULT] rounds of re-picking a site that fails as built
  siteGrade: 0.10,    // [DEFAULT] the ground's grade along a site's straight at most this (its deck follows the ground)
  siteGradeMax: 0.24, // ... and over every 8 m of it at most this: the profile solve's own cap (data/road-v2.js ROAD_V2.gMaxRoad)
  leaveM: 80,         // [DEFAULT] BUG-329: past each end of a site, the ground within a road's reach this far (leaveExcess)
  leaveDeg: [0, -15, 15, -30, 30],   // [DEFAULT] ... along one of these headings off the site's own (the reach and STORY_PIN_M hold it near the heading)
  digPad: 0.45,       // [DEFAULT] m dug past the need (within digMax): the deck's crown and the ground's own wobble
  rescue: 6,          // [DEFAULT] slice 9: rounds of moving a node of a piece that does not route (buildBossWorld)
  endTurn: [0, 8, -8, 16, -16],   // [DEFAULT] the end's bearing about the camp, degrees off the axis, tried in turn
  joinMax: 110,       // [DEFAULT] slice 9: the sharpest join (°) a story piece may meet a node with (region roads reach 90–134°; the boss road's 128° join on seed 3635579653 bent at R 8.8 m)
}

/** Mean heap length [m] along the road: build()'s length for the mean rock mix. */
export const heapLenM = (P = BOSS) => {
  const W = P.sizeW.reduce((a, b) => a + b, 0)
  return Math.max(3, P.rocks * P.sizeR.reduce((a, r, i) => a + P.sizeW[i] * 4.19 * r ** 3, 0) / W / (P.widthM * P.depthM))
}

/**
 * The wall or drop on one side of station `c` ({x, z, tx, tz}), or null: walking out from `halfW` in stepM steps, the
 * first run of same-sign stepM steps each ≥ wallDeg whose length along the slope adds up to wallLen, starting within bandM.
 * @returns {null | { d: number, len: number, kind: 'wall'|'drop' }} d = the center line to its foot (wall) or lip (drop) [m]
 */
export function wallAt (heightAt, c, side, halfW = 5, S = SITE) {
  const nx = -c.tz * side, nz = c.tx * side, st = S.stepM, tan = Math.tan(S.wallDeg * Math.PI / 180) * st - 1e-6
  let start = -1, acc = 0, sign = 0, hPrev = heightAt(c.x + nx * halfW, c.z + nz * halfW)
  for (let d = halfW; d < S.bandM + S.wallLen + 2; d += st) {
    const hn = heightAt(c.x + nx * (d + st), c.z + nz * (d + st)), dh = hn - hPrev, sg = Math.sign(dh)
    hPrev = hn
    if (Math.abs(dh) >= tan && (sg === sign || start < 0)) {
      if (start < 0) { if (d >= S.bandM) return null; start = d; sign = sg; acc = 0 }
      acc += Math.hypot(st, dh)
      if (acc >= S.wallLen) return { d: start, len: acc, kind: sign > 0 ? 'wall' : 'drop' }
    } else if (start >= 0) {
      start = -1; acc = 0; sign = 0
      if (Math.abs(dh) >= tan) { if (d >= S.bandM) return null; start = d; sign = sg; acc = Math.hypot(st, dh) }
    }
  }
  return null
}

/**
 * Does a site hold on the BUILT ground (the carved height)? Run `e` (points, polyCum), heap middle at arc `s`, every 3 m
 * from the heap's near end − marginM to its far end + marginM, both sides.
 * @returns {{ ok: boolean, fails: number, gap: [number, number], kind: [string, string] }} gap = the widest open ground
 *   from the asphalt edge to the barrier over the window [m], left then right; fails = stations × sides with none
 */
export function siteHolds (heightAt, e, s, S = SITE, P = BOSS) {
  const win = heapLenM(P) / 2 + S.marginM, half = P.widthM / 2, gap = [0, 0], kind = ['', '']
  if (e.tunnelSpans?.some(t => t.s1 > s - win - 20 && t.s0 < s + win + 20)) return { ok: false, fails: Infinity, gap, kind: ['bore', 'bore'] }
  let fails = 0
  const bad = []
  for (let k = -win; k <= win; k += 3) {
    const q = runAt(e.points, e.polyCum, s + k)
    for (const [i, side] of [[0, 1], [1, -1]]) {
      const w = wallAt(heightAt, q, side, half, S)
      if (!w) { fails++; bad.push([k, side]); continue }
      gap[i] = Math.max(gap[i], w.d - half); kind[i] ||= w.kind
    }
  }
  return { ok: fails === 0, fails, gap, kind, bad }
}

/**
 * A boss site's undug deck along its straight (site `q` {x, z, dx, dz}, window ±W m): ONE straight grade, the
 * least-squares line through the raw ground ~every 2 m, never the ground's short wobble. Owner's drive 2026-11-28: "the road
 * is really wobbly right where the first rock slide appears" — the deck had been the raw ground less the dig sample by
 * sample, its grade swinging up to 13 % between neighboring 4 m samples (563656175's first site). Not a parabola: its end
 * grades, which the reaches carry on, ran to the 24 % cap on noisy ground.
 * digNeed measures the dig against the raw ground; digPad covers the ground's wobble about the line.
 * @returns {(k: number) => number} the line's height k m along the heading from q
 */
export function siteDeck (rawH, q, W) {
  const ks = [], ys = []
  const m = Math.max(2, Math.round(W))   // 2m + 1 stations ~2 m apart, exactly symmetric about q
  for (let i = -m; i <= m; i++) { const k = W * i / m; ks.push(k); ys.push(rawH(q.x + q.dx * k, q.z + q.dz * k)) }
  let skk = 0, sky = 0, sy = 0
  ks.forEach((k, i) => { skk += k * k; sky += k * ys[i]; sy += ys[i] })   // the stations are symmetric about q: Σk = 0
  const g = sky / skk, a = sy / ks.length
  return (k) => a + g * k
}

/**
 * How far [m] the road must dig in at a site, the deck at `q` ({x, z, y?, tx, tz}; y absent = the raw ground at each
 * station) on raw ground `rawH`. Per side and station (every 4 m along the site's straight, ±(heap/2 + marginM + 5)):
 *   - a DROP: the raw ground falls ≥ 45° for wallLen m along the slope, starting past where the fill (roadFillSlope 3:1
 *     from the deck) meets it and within bandM: no dig;
 *   - else a CUT bank: the storyCut face rises at bankSlope from the carve core's edge (CORE_M) until it meets the raw
 *     ground; it must stand wallLen m along the slope. The least dig D (0…digMax) that makes it so.
 * The site's dig is the largest over both sides and the stations; Infinity when no D ≤ digMax serves, or a station is
 * wet (`isWet`: a stream or a pond), or the ground climbs more than siteGrade along the stretch.
 */
const CORE_M = 8   // road.js carveHalfWidth: roadHalfWidth 5 + roadCarveExtraWidth 3 (under roadMinTurnRadius 15)
export function digNeed (rawH, q, isWet = () => false, S = SITE, P = BOSS, R = ROUTE) {
  const win = heapLenM(P) / 2 + S.marginM, half = P.widthM / 2, hNeed = S.wallLen / Math.hypot(1, 1 / R.bankSlope) + 0.1
  const W = win + 5, ks = [0, -W, W]
  for (let k = -W + 4; k < W; k += 4) if (Math.abs(k) > 1) ks.push(k)
  const st = ks.map(k => ({ x: q.x + q.tx * k, z: q.z + q.tz * k, tx: q.tx, tz: q.tz }))
  if (st.some(c => isWet(c.x, c.z) || isWet(c.x - c.tz * half, c.z + c.tx * half) || isWet(c.x + c.tz * half, c.z - c.tx * half))) return Infinity
  if (Math.abs(rawH(st[2].x, st[2].z) - rawH(st[1].x, st[1].z)) > R.siteGrade * 2 * (win + 5)) return Infinity   // the stretch's deck follows the ground
  // ... dug in by a constant, so the ground along it must also be a grade the profile solve could build: at most siteGradeMax
  // over every 8 m (slice 9: seed 2715667106's site 3 sat on a 13 m knoll whose ends were level; its deck climbed 30 % and
  // fell 55 % over 55 m, the seed's worst grade and grade step; 1117504956 the same, a 56 %/10 m step).
  const along = ks.map((k, i) => [k, rawH(st[i].x, st[i].z)]).sort((a, b) => a[0] - b[0])
  for (let i = 2; i < along.length; i++) if (Math.abs(along[i][1] - along[i - 2][1]) > R.siteGradeMax * (along[i][0] - along[i - 2][0])) return Infinity
  let need = 0
  for (const c of st) {
    const y = q.y ?? rawH(c.x, c.z)
    for (const side of [1, -1]) {
      const nx = -c.tz * side, nz = c.tx * side
      const r = []   // raw over the deck, every 0.5 m from the core edge out to the band
      for (let lat = CORE_M; lat <= S.bandM; lat += 0.5) r.push(rawH(c.x + nx * lat, c.z + nz * lat) - y)
      const fillToe = CORE_M + 3 * Math.max(0, -r[0]) + 1
      if (fillToe < S.bandM && wallAt(rawH, c, side, fillToe, S)?.kind === 'drop') continue
      const bank = (D) => { for (let i = 0; i < r.length; i++) if (r[i] + D <= i * 0.5 * R.bankSlope) return Math.max(0, r[i] + D); return Infinity }
      if (bank(0) >= hNeed) continue
      if (bank(R.digMax) < hNeed) return Infinity
      let lo = 0, hi = R.digMax
      for (let it = 0; it < 10; it++) { const m = (lo + hi) / 2; if (bank(m) >= hNeed) hi = m; else lo = m }
      need = Math.max(need, hi)
    }
  }
  return need
}

/**
 * How far [m] the ground past site `q`'s ends ({x, z, tx, tz}; window ±W m) lies beyond a road's reach, the worse end:
 * per end, along each heading within R.leaveDeg of the site's own going out, the worst |raw − raw at the end| −
 * siteGradeMax·u over u = 10…leaveM m; the best heading. ≤ 0: a road leaving on the heading at the solve's own cap can
 * stay on the ground.
 * BUG-329 (owner capture, seed 4081516520): a pit (its walls both sides, the ground climbing 30–58 % past both ends) needs
 * no dig, so it won its window; the road reached it by a 300 m loop over the rim, diving in at −24 % in a 15 m cut, and
 * left it at 27.5 % in a 17 m cut. Measured on two seeds' 10 built sites (20 ends): the four ends with a defect beside
 * them (that loop, that climb, two more 25–32 % stretches in 10–25 m cuts) were 1.3–8.1 m past reach, the good ends
 * −0.7 to −2.4 (two more 1.6 and 13.2); per site (its worse end) 6.0–8.1 m against ≤ 1.6. As a hard rule it emptied a
 * window on 6 of 13 seeds (DEC-507: five slides), so bestSite ranks by it instead, with the site's own dig (digMax) as
 * slack: at 0 it also moved seed 2549792254's first site (0.2 m) and with it the crest-to-valley trial (FEAT-381).
 */
export function leaveExcess (rawH, q, W, R = ROUTE) {
  let out = -Infinity
  for (const sg of [-1, 1]) {
    const cx = q.x + sg * q.tx * W, cz = q.z + sg * q.tz * W, y0 = rawH(cx, cz), ux = sg * q.tx, uz = sg * q.tz
    let best = Infinity
    for (const off of R.leaveDeg) {
      const a = off * Math.PI / 180, dx = ux * Math.cos(a) - uz * Math.sin(a), dz = ux * Math.sin(a) + uz * Math.cos(a)
      let worst = -Infinity
      for (let u = 10; u <= R.leaveM && worst < best; u += 10) worst = Math.max(worst, Math.abs(rawH(cx + dx * u, cz + dz * u) - y0) - R.siteGradeMax * u)
      best = Math.min(best, worst)
    }
    out = Math.max(out, best)
  }
  return out
}

/** The best site in one search window round (cx, cz) along unit axis (ux, uz): one the road can get in and out of
 *  (leaveExcess ≤ digMax) when the window has one, then the least dig, then the heading nearest
 *  the axis, then the nearest the axis point. Coarse lattice, then (fine) the fine one round the coarse best. Points
 *  within 150 m of one in `skip` are passed over (a re-pick after a site failed as built). */
function bestSite (rawH, isWet, cx, cz, ux, uz, { fine = true, skip = [] } = {}, R = ROUTE) {
  let best = null
  const tryAt = (x, z, off) => {
    if (skip.some(o => Math.hypot(o.x - x, o.z - z) < 150)) return
    const a = off * Math.PI / 180, tx = ux * Math.cos(a) - uz * Math.sin(a), tz = ux * Math.sin(a) + uz * Math.cos(a)
    const dig = digNeed(rawH, { x, z, tx, tz }, isWet)
    if (!(dig <= R.digMax)) return
    const lv = leaveExcess(rawH, { x, z, tx, tz }, heapLenM() / 2 + SITE.marginM + 5, R)   // digNeed's window ends
    const c = { x, z, dx: tx, dz: tz, dig, rank: (lv > R.digMax ? 10 + lv : 0) + dig + Math.abs(off) / 400 + Math.hypot(x - cx, z - cz) / 20000 }
    if (!best || c.rank < best.rank) best = c
  }
  for (let a = -R.winAlong; a <= R.winAlong; a += R.grid) for (let l = -R.winLat; l <= R.winLat; l += R.grid)
    for (const off of R.turn) tryAt(cx + ux * a - uz * l, cz + uz * a + ux * l, off)
  if (best && fine) {
    const b0 = best, off0 = Math.round(Math.atan2(ux * b0.dz - uz * b0.dx, ux * b0.dx + uz * b0.dz) * 180 / Math.PI)
    for (let a = -R.grid; a <= R.grid; a += R.fine) for (let l = -R.grid; l <= R.grid; l += R.fine)
      for (const off of [off0 - 10, off0, off0 + 10]) tryAt(b0.x + ux * a - uz * l, b0.z + uz * a + ux * l, off)
  }
  return best
}

/** The flattest point (least height spread over a 12 m ring) on a 50 m lattice within `reach` of (x, z), dry. */
function flatAt (rawH, isWet, x, z, reach = 300) {
  let best = null
  for (let a = -reach; a <= reach; a += 50) for (let b = -reach; b <= reach; b += 50) {
    const px = x + a, pz = z + b
    if (isWet(px, pz)) continue
    const h = Array.from({ length: 8 }, (_, i) => rawH(px + 12 * Math.cos(i * Math.PI / 4), pz + 12 * Math.sin(i * Math.PI / 4)))
    const rank = Math.max(...h) - Math.min(...h) + Math.hypot(a, b) / 200
    if (!best || rank < best.rank) best = { x: px, z: pz, rank }
  }
  return best ?? { x, z }
}

/**
 * The straights on a line (points, polyCum): the stretches over which every 50 m window turns less than 2° (a radius over
 * ~1430 m held the whole way), headings every 5 m. DEC-524: "a super long straightaway" is a defect on the story roads.
 * @returns {Array<{ s0: number, s1: number }>} arc spans [m]
 */
export function straights (pts, cum, WIN = 50, DEG = 2, STEP = 5) {
  const L = cum.at(-1), th = []
  for (let s = 0; s <= L; s += STEP) { const c = runAt(pts, cum, s); th.push(Math.atan2(c.tz, c.tx)) }
  const k = WIN / STEP, ok = th.map((t, i) => i + k < th.length && Math.abs(Math.atan2(Math.sin(th[i + k] - t), Math.cos(th[i + k] - t))) < DEG * Math.PI / 180)
  const out = []
  for (let i = 0; i < ok.length; i++) if (ok[i]) { let j = i; while (j + 1 < ok.length && ok[j + 1]) j++; out.push({ s0: i * STEP, s1: Math.min(L, j * STEP + WIN) }); i = j }
  return out
}
export const longestStraight = (pts, cum) => straights(pts, cum).reduce((m, r) => Math.max(m, r.s1 - r.s0), 0)

const _dirTo = (a, b) => { const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { dx: (b.x - a.x) / l, dz: (b.z - a.z) / l } }

/**
 * DEC-507/510: which exit opens, where the camp stands, the five sites and the end. Every exit is scored by the ground
 * beyond it: the camp ROUTE.legM out along its outward axis (the exit's own heading, bent outward), then a corridor of
 * ROUTE.bossM on the same axis with five search windows (coarse lattice only, for the score); an exit's score is the
 * sites it finds, then their total dig. The winner's sites are then searched again on the fine lattice.
 * Pure: `exits` from road.js storyTrim (sorted), the region's center, the trim radius, raw ground, a water test.
 * @returns {{ exit, ux, uz, camp, win: Array<{x, z}>, sites: Array<{x, z, dx, dz, dig}>, end, scores } | null}
 */
export function planBossWorld (exits, center, trimR, rawH, isWet = () => false, R = ROUTE) {
  const plans = []
  const away = (st) => st && Math.hypot(st.x - center.x, st.z - center.z) > trimR + R.keepOutM ? st : null
  for (const ex of exits) {
    let ux = ex.x - center.x, uz = ex.z - center.z
    const rl = Math.hypot(ux, uz) || 1
    ux = ux / rl + ex.tx; uz = uz / rl + ex.tz
    const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul
    const camp = flatAt(rawH, isWet, ex.x + ux * R.legM, ex.z + uz * R.legM)
    const win = R.at.map(f => ({ x: camp.x + ux * R.bossM * f, z: camp.z + uz * R.bossM * f }))
    const sites = win.map(w => away(bestSite(rawH, isWet, w.x, w.z, ux, uz, { fine: false }, R))).filter(Boolean)
    plans.push({ exit: ex, ux, uz, camp, win, found: sites.length, dig: sites.reduce((a, s) => a + s.dig, 0) })
  }
  if (!plans.length) return null
  plans.sort((a, b) => (b.found - a.found) || (a.dig - b.dig) || (a.exit.key < b.exit.key ? -1 : 1))
  const p = plans[0]
  p.sites = p.win.map(w => away(bestSite(rawH, isWet, w.x, w.z, p.ux, p.uz, {}, R)))
  p.end = flatAt(rawH, isWet, p.camp.x + p.ux * R.bossM, p.camp.z + p.uz * R.bossM, 200)
  p.scores = plans.map(q => ({ key: q.exit.key, found: q.found, dig: +q.dig.toFixed(2) }))
  return p
}

/**
 * The boss world on a built story region, in place: trim at R + ROUTE.trimM (DEC-509), plan (planBossWorld), route the
 * camp leg from the open exit's cut and the boss road from the camp through the sites (road.js addStoryRun, the dig at
 * each site), hand the network over (storyRoadsDone), check each site on the built ground (`heightAt`, the carved
 * height: siteHolds). A site that fails as built is re-picked in its window (up to ROUTE.repick rounds) and the boss
 * road routed again. Then the camp moves to the leg's end (poi.js moveCamp).
 * @returns {{ plan, leg, boss, holds: Array<object>, rounds: number, ms: number } | null}
 */
/**
 * The way out of the region: the roads from `inR` inside it out to the open exit (the exit run, and every region run
 * that leads to its inner end while that end lies out past inR — never a closed exit, `closed`), then the leg and the
 * boss road. One flat segment list.
 * BUG (owner, 2026-11-27, reset on the right road): the old test asked which run was NEAREST, so an exit whose inner end
 * sat out past the edge-fade line left the road to it unexempted, and at a node the nearest run can be a closed stub.
 */
function wayOut (road, center, inR, exKey, closed, runs) {
  const dC = q => Math.hypot(q.x - center.x, q.z - center.z), ex = road._network.get(exKey).points, lines = [ex]
  const seen = new Set([exKey, ...closed]), open = [dC(ex[0]) < dC(ex.at(-1)) ? ex[0] : ex.at(-1)]
  let from = dC(open[0])
  for (let k = 0; k < 40 && open.length; k++) {   // back toward the centre: every run into a node out past inR, breadth first
    const p0 = open.shift()
    if (dC(p0) <= inR) continue
    for (const [key, e] of road._network) {
      if (seen.has(key) || e.story || !e.points?.length) continue
      const a = e.points[0], b = e.points.at(-1)
      const far = Math.hypot(a.x - p0.x, a.z - p0.z) < 1 ? b : Math.hypot(b.x - p0.x, b.z - p0.z) < 1 ? a : null
      if (!far) continue
      seen.add(key); lines.push(e.points); open.push(far); from = Math.min(from, dC(far))
    }
  }
  for (const e of runs) if (e) lines.push(e.points)
  return { ...segsOf(lines), from }
}

/**
 * True when (x, z) lies within `r` of the way out (wayOut): the story wall and the edge fade leave a truck there alone
 * (main.js, story.js, poi.js moveCamp's barricades; test/boss-slide-proof.mjs drives it). 25 m: the 7.5 m deck and
 * shoulder, the camp's pad beside it (12 m out, 4 m wide) and a cut corner; a truck that leaves the road by more is brought back.
 */
// ponytail: a scan of every segment (~3–4 k, ~10 µs); a grid if it ever runs per physics step on a long way
export function onWayOut (way, x, z, r = 25) {
  const s = way?.seg, r2 = r * r
  if (!s) return false
  for (let i = 0; i < s.length; i += 4) {
    const ax = s[i], az = s[i + 1], dx = s[i + 2] - ax, dz = s[i + 3] - az, L2 = dx * dx + dz * dz
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0
    const ex = ax + dx * t - x, ez = az + dz * t - z
    if (ex * ex + ez * ez <= r2) return true
  }
  return false
}

/** True when run `key`'s inner end (the one nearer `c`) joins, through the world's runs end to end, a point within `rIn` of `c`. */
function leadsIn (road, key, c, rIn) {
  const d = p => Math.hypot(p.x - c.x, p.z - c.z), id = cell => JSON.stringify(cell), ends = new Map()
  for (const e of road._network.values()) if (!e.story) for (const [u, v, p] of [[e.cellA, e.cellB, e.points.at(-1)], [e.cellB, e.cellA, e.points[0]]])
    (ends.get(id(u)) ?? ends.set(id(u), []).get(id(u))).push([id(v), p])
  const e = road._network.get(key), start = d(e.points[0]) < d(e.points.at(-1)) ? id(e.cellA) : id(e.cellB)
  const seen = new Set([start]), open = [start]
  while (open.length) for (const [v, p] of ends.get(open.pop()) ?? []) {
    if (d(p) <= rIn) return true
    if (!seen.has(v)) { seen.add(v); open.push(v) }
  }
  return false
}

export function buildBossWorld ({ road, pois, center, R, rawH, heightAt, isWet = () => false }) {
  const t0 = performance.now(), trimR = R + ROUTE.trimM
  // An exit must lead in: its inner end reaches the way out's start along the world's roads (2415355188: an exit whose
  // inner end, 2559 m out, joined only another road out, so the open exit could not be driven to).
  const exits = road.storyTrim(center, trimR).filter(ex => leadsIn(road, ex.key, center, R - ROUTE.wayInM))
  const plan = planBossWorld(exits, center, trimR, rawH, isWet)
  const msPlan = performance.now() - t0
  if (!plan) { road.storyRoadsDone(); return null }
  const ex = plan.exit, dir = (a, b) => _dirTo(a, b)
  const sites = () => plan.sites.filter(Boolean)
  const campNode = () => ({ x: plan.camp.x, z: plan.camp.z, ...dir(plan.camp, sites()[0] ?? plan.end) })
  // Road character (owner, 2026-11-27: the leg "was very very straight"): one routed edge of 2 km has no reason to bend
  // (cTurn prices every turn), where the world's roads wander because they join blue-noise, valley-snapped sites ~640 m
  // apart. So the leg goes through the world's own sites (road._anchorSites, the same vocabulary, past the trim); the boss
  // road through every other one (below).
  const SP = road._params?.roadSiteSpacing ?? 640
  // DEC-524 ("a super long straightaway"): at twice the spacing a piece between two sites (~1.2 km) took no via at all,
  // and with nothing to pass through it ran dead straight, boring through a ridge (seed 3358738440: a 657 m bore on a 1110 m
  // straight; 1117504956: 956 m; the region's longest bores 280–440 m). So a piece that bores longer than the region's
  // longest bore is routed again through at least one site (`force`: spaced no wider than half the piece). Only those: a
  // via on every piece longer than SP came out ~25 % twistier than the region, with new defects (R 5.7 m, 46 % grade steps).
  const vias = (a, b, S = SP, force = false) => {
    if (!ROUTE.vias) return []
    const D = Math.hypot(b.x - a.x, b.z - a.z)
    if (force && D > SP) S = Math.min(S, D / 2)
    const n = Math.round(D / S) - 1, ux = (b.x - a.x) / D, uz = (b.z - a.z) / D, out = []
    let tPrev = 0
    for (let k = 1; k <= n; k++) {
      const px = a.x + ux * D * k / (n + 1), pz = a.z + uz * D * k / (n + 1), cx = Math.floor(px / SP), cz = Math.floor(pz / SP), rc = Math.ceil(0.6 * S / SP)
      let best = null
      for (let i = -rc; i <= rc; i++) for (let j = -rc; j <= rc; j++) for (const st of road._anchorSites(cx + i, cz + j)) {
        const q = st.pos0, t = (q.x - a.x) * ux + (q.z - a.z) * uz, dd = Math.hypot(q.x - px, q.z - pz)
        if (t < tPrev + 0.4 * S || t > D - 0.4 * S || dd > 0.6 * S || isWet(q.x, q.z) || Math.hypot(q.x - center.x, q.z - center.z) < trimR + 50) continue
        // force: the nearest site at least S/8 off the chord (slice 9: the nearest one lay on it and the road stayed straight;
        // the farthest off, up to 0.6 S, bent the leg to R 7.1 m with a 39 %/10 m grade step on seed 3655922532)
        if (force && Math.abs((q.x - a.x) * uz - (q.z - a.z) * ux) < S / 8) continue
        if (!best || dd < best.dd) best = { x: q.x, z: q.z, t, dd }
      }
      // Slice 10 (320989984: no world site off the camp → site 1 chord, an 830 m straight through two bores): a forced via
      // with no world site is the flattest dry ground a quarter spacing off the chord, the flatter side.
      if (!best && force) best = [1, -1].map(sd => flatAt(rawH, isWet, px - uz * sd * S / 4, pz + ux * sd * S / 4, 100))
        .filter(q => q.rank != null && Math.hypot(q.x - center.x, q.z - center.z) >= trimR + 50).sort((p, q) => p.rank - q.rank)
        .map(q => ({ x: q.x, z: q.z, t: (q.x - a.x) * ux + (q.z - a.z) * uz }))[0] ?? null
      if (best) { out.push(best); tPrev = best.t }
    }
    return out
  }
  // Nodes a → (the sites between) → b, each via passed along the chord from the node before it to the node after it.
  const through = (a, b, from = a, to = b, sp = SP, force = false) => {
    const v = vias(from, to, sp, force), all = [a, ...v, b]
    return v.map((q, k) => ({ x: q.x, z: q.z, ..._dirTo(all[k], all[k + 2]) }))
  }
  const dC = q => Math.hypot(q.x - center.x, q.z - center.z)
  const regRuns = [...road._network.values()].filter(e => !e.story && e.points?.length > 1 && e.polyCum && e.points.every(q => dC(q) <= R))
  const boreMax = Math.max(0, ...regRuns.flatMap(e => (e.tunnelSpans ?? []).map(t => t.s1 - t.s0)))   // the region's longest bore
  const strMax = Math.max(0, ...regRuns.map(e => longestStraight(e.points, e.polyCum)))   // and its longest straight
  // Slice 9 (DEC-524 "a super long straightaway", 3 of the first 10 census seeds): which routed pieces of the boss road lie
  // on a straight longer than the region's longest, or bore longer than its longest bore. Returns their gaps (g = the site
  // stretches before the piece), the way the boss road's re-route names them.
  const tooStraight = (r) => {
    const out = new Set(), spans = straights(r.path.points, r.path.polyCum).filter(t => t.s1 - t.s0 > strMax)
    let g = 0, s = 0
    for (const e of r.entries) {
      const L = e.polyCum.at(-1)
      if (e.storyCut) g++
      else if ((e.tunnelSpans ?? []).some(t => t.s1 - t.s0 > boreMax) || spans.some(t => t.s0 < s + L && t.s1 > s)) out.add(g)
      s += L
    }
    return out
  }
  const exN = { id: ex.id, x: ex.x, z: ex.z, dx: ex.tx, dz: ex.tz }
  // Slice 10: the world's roads near the trim (the closed exits' stubs, the open exit's own run, a bulge's apex) are lines the
  // story roads may not cross or run onto (addStoryRun avoid; 878477069's leg ran over a trimmed road's end 22 m past its cut).
  const avoid = [...road._network.values()].filter(e => !e.story && e.points?.some(q => dC(q) > trimR - 60)).map(e => e.points)
  // Slice 10: a leg piece that does not route (a hook round a via and back across the leg: 3655922532, 2829222530) drops a
  // via, its far node first (never the camp), else its near one (never the cut), and the leg routes again.
  const legTry = (n, o) => {
    for (;;) {
      const r = road.addStoryRun(n, o), f = road._storyFailAt, m = f < n.length - 1 ? f : f - 1
      if (r || m < 1) return r
      n = n.filter((_, k) => k !== m)
    }
  }
  // The leg leaves the cut on the exit's own grade (gA: slice 10, the 15 %-up exit met a −4 % leg on 878477069).
  const leg = legTry([exN, ...through(exN, campNode()), campNode()], { yA: ex.y, gA: ex.g, joinMax: ROUTE.joinMax, avoid })
    ?? [{ yA: ex.y, gA: ex.g, joinMax: ROUTE.joinMax }, { yA: ex.y, gA: ex.g }].flatMap(o => [[exN, ...through(exN, campNode()), campNode()], [exN, campNode()]].map(n => [n, o]))
      .reduce((r, [n, o]) => r ?? road.addStoryRun(n, o), null)   // a crossing, then a sharp join, before no leg at all
  let boss = null, prev = null, holds = [], rounds = 0, rescued = 0
  const skip = plan.sites.map(() => [])
  for (; leg; rounds++) {
    const ss = sites(), last = ss.at(-1) ?? plan.camp
    // A site is a straight stretch through its window (heap ± marginM, + 5 m); its deck siteDeck's line less its dig
    // (DEC-507: dug in up to digMax).
    const W = heapLenM() / 2 + SITE.marginM + 5
    const dug = (st) => {
      const L = siteDeck(rawH, st, W), D = Math.min(ROUTE.digMax, st.dig + ROUTE.digPad)
      return (x, z) => L((x - st.x) * st.dx + (z - st.z) * st.dz) - D
    }
    const lp = leg.path.centerline.primitives.at(-1)   // the boss road leaves the camp the way the leg arrives (no kink at the join)
    const majorNodes = () => { const ss = sites(), last = ss.at(-1) ?? plan.camp
      return [{ ...campNode(), dx: Math.cos(lp.theta1), dz: Math.sin(lp.theta1) }, ...ss.map(st => ({ ...st, hold: W, holdY: dug(st) })), { x: plan.end.x, z: plan.end.z, ...dir(last, plan.end) }] }
    let major = majorNodes()
    const tip = (nd, sgn) => ({ x: nd.x + sgn * nd.dx * (nd.hold ?? 0), z: nd.z + sgn * nd.dz * (nd.hold ?? 0) })
    const viaNodes = (sp, force = new Set()) => { const n = [major[0]]; for (let i = 1; i < major.length; i++) n.push(...through(major[i - 1], major[i], tip(major[i - 1], 1), tip(major[i], -1), sp, force.has(i - 1)), major[i]); return n }
    // Through the world's sites at twice their spacing: the five sites already bend it, and with a via every 640 m it came
    // out ~20 % twistier than the region's roads; one piece sometimes has no corridor at all and costs
    // ~10 s finding that out (seed 2971426336, at twice the spacing). Fallbacks: every site, then one edge per piece.
    // A re-pick's pieces are keyed by their new ends: the last round's go first, and come back if this one does not route.
    for (const k of prev?.keys ?? []) road._network.delete(k)
    // Slice 10: each first clear of every other road (avoid), then as slice 9 built it (206566038: a piece hooked round
    // its site to 7 m from the piece in, no node would give way, and the road went to the last rung, joins unchecked).
    const rungs = (o) => road.addStoryRun(viaNodes(2 * SP), o) ?? road.addStoryRun(viaNodes(SP), o) ?? road.addStoryRun(major, o)
    const route = (joinMax = ROUTE.joinMax) => (joinMax != null && rungs({ bankSlope: ROUTE.bankSlope, joinMax, avoid })) || rungs({ bankSlope: ROUTE.bankSlope, joinMax })
    boss = route()
    // Slice 9 (seed 2840007499: the piece from the last site to the end had no legal profile on any rung, so the seed had
    // no boss road): the piece the bare node list could not route gives way. Its far node moves first, then its near one
    // (never the camp): a site is re-picked in its own window past the spots tried; the end is turned about the camp
    // (ROUTE.endTurn). Up to ROUTE.rescue rounds, each a full route() so the road is built as on every other seed.
    let turn = 0
    const moveNode = (m) => {   // major[m] (1..5 a site, the last the end) gives way; false when the end has no turn left
      if (m >= major.length - 1) {
        if (++turn >= ROUTE.endTurn.length) return false
        const a = ROUTE.endTurn[turn] * Math.PI / 180, ux = plan.ux * Math.cos(a) - plan.uz * Math.sin(a), uz = plan.ux * Math.sin(a) + plan.uz * Math.cos(a)
        plan.end = flatAt(rawH, isWet, plan.camp.x + ux * ROUTE.bossM, plan.camp.z + uz * ROUTE.bossM, 200)
      } else {
        const w = plan.sites.map((s, i) => s ? i : -1).filter(i => i >= 0)[m - 1]
        skip[w].push(plan.sites[w])
        plan.sites[w] = bestSite(rawH, isWet, plan.win[w].x, plan.win[w].z, plan.ux, plan.uz, { skip: skip[w] }) ?? plan.sites[w]
      }
      major = majorNodes()
      return true
    }
    for (let k = 0; !boss && k < ROUTE.rescue; k++) {
      const f = road._storyFailAt
      if (moveNode(k % 2 === 0 || f < 2 ? f : f - 1)) { rescued++; boss = route() }
    }
    if (!boss) boss = route(null)   // last: the nodes as they stand, a sharp join allowed, before no boss road at all
    // The gaps (major[g] → major[g + 1]) whose piece bores past the region's longest bore or lies on a straight past its longest:
    // routed again through a forced via; slice 10 (2376621794, 320989984: no world site lay off the gap's chord, so the
    // re-route came back as straight) then the far node of the first such gap gives way as in the rescue, up to ROUTE.rescue
    // rounds. A round that does not route puts the node and the road back.
    let long = boss ? tooStraight(boss) : new Set()
    for (let k = 0; long.size && k <= ROUTE.rescue; k++) {
      const was = { end: plan.end, sites: [...plan.sites] }
      if (k > 0 && !moveNode(Math.min(...long) + 1)) break
      for (const kk of boss.keys) road._network.delete(kk)
      const again = road.addStoryRun(viaNodes(2 * SP, long), { bankSlope: ROUTE.bankSlope, joinMax: ROUTE.joinMax, avoid })
        ?? road.addStoryRun(viaNodes(2 * SP, long), { bankSlope: ROUTE.bankSlope, joinMax: ROUTE.joinMax })
      if (again) { boss = again; long = tooStraight(boss); continue }
      boss.keys.forEach((kk, i) => road._network.set(kk, boss.entries[i]))
      plan.end = was.end; plan.sites = was.sites; major = majorNodes()
    }
    if (!boss && prev) prev.keys.forEach((k, i) => road._network.set(k, prev.entries[i]))
    road.storyRoadsDone()
    if (!boss) { boss = prev; break }   // a re-pick that does not route keeps the last road
    holds = boss.sites.map(st => siteHolds(heightAt, st.e, st.s))
    if (holds.every(h => h.ok) || rounds >= ROUTE.repick) break
    // Re-pick each failed site in its own window, past the ones already tried; the camp's heading follows the first.
    let i = 0
    for (let w = 0; w < plan.sites.length; w++) {
      if (!plan.sites[w]) continue
      if (!holds[i++].ok) {
        skip[w].push(plan.sites[w])
        plan.sites[w] = bestSite(rawH, isWet, plan.win[w].x, plan.win[w].z, plan.ux, plan.uz, { skip: skip[w] }) ?? plan.sites[w]
      }
    }
    prev = boss
  }
  if (boss) for (const e of boss.entries) e.mapHidden = true   // DEC-507: "the boss road is not drawn on the map" (the GPS line still guides)
  // DEC-507: the open exit and the camp leg are "drawn on the map" through the fog past the region's edge (map2d _drawFog).
  if (leg) for (const e of [road._network.get(ex.key), ...leg.entries]) if (e) e.mapOpen = true
  // DEC-509: the boss road's soft barrier, a barricade row GATE.atM up it from the camp's node. `way` (the leg's 25 m reach)
  // spares the boss road only that far; `wayBoss` (all of it) is spared once the mission is taken (sparedOnWay).
  const way = leg && wayOut(road, center, R - ROUTE.wayInM, ex.key, exits.map(e => e.key).filter(k => k !== ex.key), [leg.path])
  const wayBoss = boss && segsOf([boss.path.points])
  // A region road that bulges past the planners' wall and comes back in (both ends inside it) is no exit: FEAT-154 gives it
  // no row and the job planner may route along it, so the edge fade and the wall spare it too (slice 7: 2–4 such crossings
  // on 3 of 7 seeds).
  const wallR = R - REGION_MARGIN
  const bulge = segsOf([...road._network.values()].filter(e => !e.story && e.points?.length > 1 && dC(e.points[0]) <= wallR && dC(e.points.at(-1)) <= wallR &&
    e.points.some(q => dC(q) > wallR)).map(e => e.points))
  if (leg) pois?.moveCamp(leg.entries.map(e => [e.cellA, e.cellB]).reverse(), (x, z) => onWayOut(way, x, z))   // the camp sits on the leg, its last piece first
  const p0 = boss?.path.points[0]
  const gate = boss && pois?.bossGate?.(boss.entries[0].cellA, boss.entries[0].cellB, p0.x, p0.z, GATE.atM, GATE.backM)
  const lastE = boss?.entries.at(-1), party = lastE ? pois?.addCutOffParty?.(lastE.cellA, lastE.cellB) : null   // slice 12: the cut-off party's pad at the end
  return { plan, leg, boss, holds, party, rounds, rescued, way, wayBoss, bulge, gate, msPlan, ms: performance.now() - t0 }
}

/** DEC-509: the boss road's barricade row stands this far up it from the camp's node, inside the leg's 25 m spared reach (a
 *  truck pushed past it is reset ~5 m on); the reset puts it backM short of the row, facing the camp. [DEFAULT]s. */
export const GATE = { atM: 20, backM: 12 }

/**
 * DEC-120 / DEC-507: what the camp has for the driver. 'deeds' = fewer than campDeeds good deeds: the camp can be visited,
 * no mission; 'offer' = the boss mission to take; 'taken' (on the boss road); 'done' (the cut-off party reached).
 * `halfPoints` = economy.js snapshot().halfPoints (deeds × 2).
 */
export const campOffer = (halfPoints, run) => run?.done ? 'done' : run?.taken ? 'taken'
  : halfPoints >= 2 * ECONOMY_PARAMS.campDeeds ? 'offer' : 'deeds'

/** The edge fade and the wall leave a truck at (x, z) alone: on the way out (onWayOut), on a region road's bulge past the
 *  line (bw.bulge), or on the boss road once taken.
 *  While an attempt is live the reach is CLOCK.spareLiveM, so the bypass guard, not a teleport, answers a truck off the road. */
export const sparedOnWay = (bw, taken, x, z, live = false) => onWayOut(bw?.bulge, x, z) || (live
  ? onWayOut(bw?.way, x, z, CLOCK.spareLiveM) || onWayOut(bw?.wayBoss, x, z, CLOCK.spareLiveM)
  : onWayOut(bw?.way, x, z) || (!!taken && onWayOut(bw?.wayBoss, x, z)))

// ── DEC-511: the boss's clock, its fail and the bypass guard ─────────────────────────────────────────────────────────
// "timeskip to the start hour if started earlier. sync par with day clock so nighttime is the mission end"; DEC-507: "base
// it on par. then we add time to allow for the slides. price time to stop, throw 3 charges and accelerate again at each
// one". The day clock runs 24 game hours in DAY_PARAMS.dayLengthSec real seconds (1 s of par = 1 game minute).
// DEC-527 (replaces DEC-524's 06:30): "start time should be determined by the par timer. end of mission should be at 21:18".
// The fail point is CLOCK.endH on every seed; the start hour = endH − (par + five slide allowances) on that clock, per world.
export const CLOCK = {
  endH: 21.3,         // DEC-527: 21:18, the attempt's fail point on every seed
  throws: 3,          // DEC-507: "throw 3 charges" at each slide, each BOSS.cooldownS (DEC-496: 3 s) apart
  failH: 22,          // DEC-511: "if you fail it puts you back at camp at 10pm the same night"
  guardM: 25,         // the bypass guard (FEAT-326, 2026-11-23): "more than 25 m from the road's edge for 5 s"
  guardS: 5,
  edgeM: 5,           // the deck's half width: the guard's 25 m are from the road's edge, so 30 m from the center line
  spareLiveM: 250,    // ponytail: the wall and the edge fade spare this far from the leg and the boss road while an attempt
                      // is live (30 m + 5 s at 44 m/s), so no teleport lands inside the guard's warning
}

/**
 * The time one slide costs over driving through it at the par profile's speed `v` (m/s), from par's own reference (par.js
 * PAR_REF): braking at `brake` from v to rest, CLOCK.throws × BOSS.cooldownS standing (the third throw's 3 s let its blast
 * clear), then the powertrain's accel back to v against par's drag (a = accel · (1 − v²/vMax²)). Seconds.
 */
export function slideAllowS (v, R = PAR_REF, P = BOSS, C = CLOCK) {
  const u = Math.min(v, 0.999 * R.vMax) / R.vMax
  const lostBrake = v / (2 * R.brake)                                                     // v/b s for v²/2b m, which v covers in v/2b s
  const tAcc = (R.vMax / R.accel) * Math.atanh(u), dAcc = -(R.vMax ** 2 / (2 * R.accel)) * Math.log(1 - u * u)
  return lostBrake + C.throws * P.cooldownS + (v > 0 ? tAcc - dAcc / v : 0)
}

/**
 * The boss road's clock: par over the whole road (computePar on its runs in travel order, camp → end), each site's
 * allowance at the par profile's speed there, and the start hour (DEC-527: CLOCK.endH − par − the allowances).
 * { parS, allowS: [s], km, totalS, startH, endH } — or null when a run of it has no par data.
 */
export function bossClock (road, boss, C = CLOCK) {
  const segs = [], at = []
  let p = boss.path.points[0], acc = 0
  for (const e of boss.entries) {
    const ed = road.edgeParData(e.cellA, e.cellB)
    if (!ed) return null
    const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length, a = ed.centerline.pointAt(off), b = ed.centerline.pointAt(off + L)
    const fwd = Math.hypot(a.x - p.x, a.z - p.z) <= Math.hypot(b.x - p.x, b.z - p.z)
    segs.push({ centerline: ed.centerline, gradeAt: ed.gradeAt, s0: fwd ? off : off + L, s1: fwd ? off + L : off })
    at.push({ e, acc, fwd, L }); acc += L; p = fwd ? b : a
  }
  const par = computePar(segs), D = par.dist.at(-1) ?? 0
  // A site's speed: the profile at its heap's start, its arc on the route scaled to the profile's 3D distance.
  const vAt = (st) => {
    const r = at.find(q => q.e === st.e) ?? at[0], s = r.acc + (r.fwd ? st.s : r.L - st.s)
    const d = s * D / Math.max(1, acc), i = Math.max(0, par.dist.findIndex(x => x >= d))
    return par.speeds[i] ?? 0
  }
  const allowS = boss.sites.map(st => slideAllowS(vAt(st)))
  const totalS = par.time + allowS.reduce((t, x) => t + x, 0)
  return { parS: par.time, allowS, km: acc / 1000, totalS, startH: C.endH - totalS * 24 / DAY_PARAMS.dayLengthSec, endH: C.endH }
}

/** Taking the boss at `hour` (0..24): the hours to skip forward to `startH`, or null = refused until the next morning
 *  ([DEFAULT]: after the start hour the day is too short; after midnight the hour is early again). */
export const takeSkipH = (hour, startH) => hour <= startH ? startH - hour : null

/** A failed attempt at `hour`: the hours the clock skips to CLOCK.failH ("back at camp at 10pm the same night"). */
export const failSkipH = (hour, C = CLOCK) => Math.max(0, C.failH - hour)

/** The bypass guard: step(dt, off) with `off` = the truck past CLOCK.guardM from the road's edge. Returns the warning's
 *  seconds left while off (> 0), 0 on the road, or −1 once off for CLOCK.guardS: the attempt is called off. */
export class BypassGuard {
  constructor (C = CLOCK) { this.C = C; this.offS = 0 }
  step (dt, off) {
    this.offS = off ? this.offS + dt : 0
    return this.offS >= this.C.guardS ? -1 : off ? this.C.guardS - this.offS : 0
  }
  /** Off at (x, z): past the guard's reach of both the boss road and the way out (the leg, so the camp is on the road). */
  static off (bw, x, z, C = CLOCK) { return !onWayOut(bw?.wayBoss, x, z, C.guardM + C.edgeM) && !onWayOut(bw?.way, x, z, C.guardM + C.edgeM) }
}

/** A failed attempt (nightfall, a reset, the bypass guard): "it cant cost you anything but the mission attempt". The run is
 *  open to take again, every site unbuilt (they build afresh as the truck comes up to them). main.js does the rest: the
 *  rubble, the barrier, the clock and the truck. */
export function failRun (run) {
  run.taken = false; run.deadlineH = null
  for (const st of run.sites) st.built = st.cleared = false
  return run
}

// ── The attempt in the run save (DEC-056: a crash must not cost the run) ─────────────────────────────────────────────
// Player state only: the deadline, the charges, which slides are behind the truck. The road and the slides rebuild from the seed.
// [DEFAULT] A slide is saved cleared or not, never rock by rock: one only partly broken comes back WHOLE, with the charges
// the truck first reached it with (`arrival`), so a reload costs at most one slide's progress and never leaves fewer
// charges than a fresh arrival had.

/** [DEFAULT]s, m along the road: a slide is cleared once the truck is pastM beyond its heap; a truck resumed within nearM
 *  short of a heap about to be rebuilt is seated seatM short of it. */
export const RESUME = { pastM: 6, nearM: 10, seatM: 20 }

/** Slide `st` was just built: the charges the truck reached it with. */
export function reachSite (st, charges) { st.built = true; st.arrival = charges }

/** Mark the built slides the truck at (x, z) has got past (`st.leftM` = the road left to the end at the slide's middle). */
export function clearPassed (run, x, z, R = RESUME) {
  const left = routeLeftM(run.route, x, z)
  for (const st of run.sites) if (st.built && left < st.leftM - heapLenM() / 2 - R.pastM) st.cleared = true
}

/** The live attempt as plain data for the run save, or null when there is none. `charges` = in hand now. */
export const saveAttempt = (run, charges) => run?.taken && !run.done
  ? { deadlineH: run.deadlineH, charges: run.sites.find(st => st.built && !st.cleared)?.arrival ?? charges, cleared: run.sites.map(st => !!st.cleared) }
  : null

/** Put a saved attempt back on this world's run; false (the run untouched) when it does not fit. A cleared slide counts as built, so its rocks stay gone. */
export function resumeAttempt (run, s) {
  if (!run?.end || run.done || !Array.isArray(s?.cleared) || s.cleared.length !== run.sites.length || !Number.isFinite(s.charges)) return false
  run.taken = true; run.deadlineH = s.deadlineH ?? null
  run.sites.forEach((st, i) => { st.built = st.cleared = !!s.cleared[i] })
  return true
}

/** Where a truck resumed at (x, z) must stand instead: on the road short of an uncleared slide it would be inside of, facing it. Null = leave it. */
export function seatShort (run, x, z, R = RESUME) {
  const left = routeLeftM(run.route, x, z), half = heapLenM() / 2
  const st = run.sites.find(q => !q.cleared && left > q.leftM - half - R.pastM - 1 && left < q.leftM + half + R.nearM)
  if (!st) return null
  const { poly, polyCum } = run.route, p = runAt(poly, polyCum, polyCum.at(-1) - st.leftM - half - R.seatM)
  return { x: p.x, z: p.z, heading: Math.atan2(-p.tx, -p.tz) }
}

// ── DEC-507: the live slides on the camp leg ─────────────────────────────────────────────────────────────────────────
// "Whenever the player drives this leg, the engine throws the small live rock slide at them 3-5 times on the way to the
// camp" — every drive, both ways, from day one. Each drive rolls 3–5 ARM POINTS along the leg ahead of it; passing one
// arms the slide director (rockslide.js RockslideDirector), which scans ahead for the next candidate slope (a cut face
// with sight from the approach, judged at the truck's own speed) and times the release, as it does in free roam. A slide
// is owed per arm point passed, so a director still looking when the next point goes by fires twice in a row.
export const LEG = {
  min: 3, max: 5,   // DEC-507 "3-5 times"
  gapM: 150,        // [DEFAULT] m along the leg between two arm points of one drive
  tailM: 400,       // [DEFAULT] no arm point within this of the drive's far end (the director's scan reach, rockslide.js SCAN_AHEAD_M)
  headM: 60,        // [DEFAULT] nor within this of where the drive starts
  turnV: 3,         // [DEFAULT] m/s: heading the other way along the leg faster than this is a new drive (a turn round)
  signAtM: 40,      // [DEFAULT] the ROCK SLIDE sign this far in from each end of the leg
  signOffM: 7,      // FEAT-72's clearance rule: travel-right, 7 m from the center line (on the shoulder)
}

/** The leg's runs: { key, e, fwd (its arc runs exit → camp), legS(s) } — each run placed on the leg's whole path by its ends. */
export function legRuns (leg) {
  const P = leg.path.points, cum = leg.path.polyCum
  const at = (q) => { let b = 0, bd = Infinity; for (let i = 0; i < P.length; i++) { const d = (P[i].x - q.x) ** 2 + (P[i].z - q.z) ** 2; if (d < bd) { bd = d; b = i } } return cum[b] }
  return leg.keys.map((key, k) => {
    const e = leg.entries[k], a = at(e.points[0]), b = at(e.points.at(-1)), fwd = b >= a
    return { key, e, fwd, legS: s => fwd ? a + s : a - s }
  })
}

/** One drive's arm points: min..max leg arcs (from the exit), gapM apart, between headM past `fromS` and tailM short of the
 *  far end, in driving order. Fewer when the leg is too short for them. */
export function legPlan (L, out, fromS, rng, P = LEG) {
  const a = out ? fromS + P.headM : P.tailM, b = out ? L - P.tailM : fromS - P.headM, pts = []
  const n = P.min + Math.floor(rng() * (P.max - P.min + 1))
  for (let k = 0; k < 40 * n && pts.length < n && b > a; k++) {
    const s = a + rng() * (b - a)
    if (pts.every(q => Math.abs(q - s) >= P.gapM)) pts.push(s)
  }
  return pts.sort((x, y) => out ? x - y : y - x)
}

/**
 * The leg's live slides at run time: gate() is the slide director's story gate for one frame (RockslideDirector.update
 * `story`). A drive begins when the truck comes onto the leg (or turns round on it) and rolls its plan (legPlan); the
 * director is armed while the slides owed (arm points passed) outnumber the slides it has released this drive. The drive
 * ends when the truck is on a road that is not the leg; off any road it carries on. Outside a drive: no slide.
 */
export class LegSlides {
  constructor ({ road, leg, rng = Math.random, P = LEG }) {
    this._road = road; this._rng = rng; this.P = P
    this.runs = new Map(legRuns(leg).map(r => [r.key, r]))
    this.L = leg.path.polyCum.at(-1)
    this.drive = null       // { out, plan, ev0, owed, fired }
    this.drives = 0
  }

  /** The director's story gate this frame for the truck { x, z, vx, vz }. `dir` = the director (its release count). */
  gate (truck, dir) {
    const on = runNear(this._road, truck), r = on && this.runs.get(on.key)
    if (on && !r) this.drive = null   // on another road: the drive is over
    let d = this.drive
    if (r) {
      const legS = r.legS(on.s), out = (on.dir === 1) === r.fwd
      if (!d || (out !== d.out && on.v > this.P.turnV)) {   // onto the leg, or turned round on it: a drive the new way
        d = this.drive = { out, plan: legPlan(this.L, out, legS, this._rng, this.P), ev0: dir.events, owed: 0 }
        this.drives++
      }
      d.owed = d.plan.filter(s => d.out ? legS >= s : legS <= s).length
    }
    return { line: null, arm: !!d && d.owed > dir.events - d.ev0 }
  }
}

/**
 * DEC-507 / DEC-512: the "ROCK SLIDE" sign at the start of the leg each way — the slides are named to the player by it and
 * nothing else. Travel-right, signOffM from the center line (FEAT-72's rule), signAtM in from the end, slid on 10 m at a
 * time off any pad. [{ x, z, yaw }], the face (model −Z) toward the oncoming truck.
 */
export function legSignSpots (road, leg, P = LEG) {
  const pts = leg.path.points, cum = leg.path.polyCum, L = cum.at(-1), out = []
  for (const sgn of [1, -1]) {
    for (let k = 0; k < 10; k++) {
      const c = runAt(pts, cum, sgn > 0 ? P.signAtM + 10 * k : L - P.signAtM - 10 * k)
      const ux = sgn * c.tx, uz = sgn * c.tz, x = c.x - uz * P.signOffM, z = c.z + ux * P.signOffM
      if (road.poiPadBlocked?.(x, z, 3) || road.junctionPadBlocked?.(x, z, 3)) continue
      out.push({ x, z, yaw: Math.atan2(ux, uz) }); break
    }
  }
  return out
}

/** A flat segment list (onWayOut's shape) over polylines. */
function segsOf (lines) {
  const n = lines.reduce((t, l) => t + l.length, 0), seg = new Float64Array(4 * n)
  let m = 0
  for (const l of lines) for (let i = 1; i < l.length; i++) { seg[m++] = l[i - 1].x; seg[m++] = l[i - 1].z; seg[m++] = l[i].x; seg[m++] = l[i].z }
  return { seg: seg.subarray(0, m) }
}

/** Volume [m³] of a closed triangle mesh (non-indexed): the signed tetrahedra to the origin, summed. */
function meshVolume (geo) {
  const a = geo.attributes.position.array
  let v = 0
  for (let i = 0; i < a.length; i += 9) {
    v += a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) - a[i + 1] * (a[i + 3] * a[i + 8] - a[i + 5] * a[i + 6]) + a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6])
  }
  return Math.abs(v) / 6
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0)
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _c = new THREE.Color(), _q0 = new THREE.Quaternion(), _bp = new THREE.Vector3()
const _ZERO = new THREE.Matrix4().makeScale(0, 0, 0)

/**
 * FEAT-341: the cartoon blast (owner 2026-11-28: "cute cartoony explosion. fun playful video game vibes"). ART-STYLE.md:
 * flat colors, faceted, no textures. Balls, not sprites: an unlit fireball cluster (a yellow core, orange and red balls
 * flung out) under lit faceted dust puffs that billow out and up. Every ball pops up to size fast and then SHRINKS to
 * nothing (the cartoon "poof") rather than fading, so nothing is transparent. Two instanced meshes = two draw calls
 * for every blast at once; a blast that finds its pool full overwrites the oldest balls.
 */
const FIRE_COLS = [0xffe14d, 0xff9a2e, 0xf2552c]           // [DEFAULT] core, orange, red-orange
const PUFF_COLS = [0xe8dcc8, 0xcfc4b2, 0xb9ad9a]           // [DEFAULT] warm dust grays
const FIRE_N = 7, PUFF_N = 9, FX_POOL = 3                   // balls a blast; blasts the pool holds at once
class CartoonBlast {
  constructor (scene) {
    const geo = new THREE.IcosahedronGeometry(1, 1)
    const mk = (mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n)
      for (let i = 0; i < n; i++) { m.setMatrixAt(i, _ZERO); m.setColorAt(i, _c.setHex(0xffffff)) }
      m.count = 0; m.frustumCulled = false
      scene.add(m)
      return m
    }
    this._fire = mk(new THREE.MeshBasicMaterial(), FIRE_N * FX_POOL)
    this._puff = mk(new THREE.MeshLambertMaterial({ flatShading: true }), PUFF_N * FX_POOL)
    this._balls = []   // { mesh, slot, c, dir, dist, rise, smax, delay, life, age }
    this._cur = new Map([[this._fire, 0], [this._puff, 0]])
  }

  /** A blast at `c` sized to `R` m (BOSS.blastR). */
  spawn (c, R) {
    const ball = (mesh, col, dist, rise, smax, delay, life) => {
      const n = mesh.instanceMatrix.count, slot = this._cur.get(mesh)
      this._cur.set(mesh, (slot + 1) % n)
      const k = this._balls.findIndex(b => b.mesh === mesh && b.slot === slot)
      if (k >= 0) this._balls.splice(k, 1)
      mesh.setColorAt(slot, _c.setHex(col)); mesh.instanceColor.needsUpdate = true
      const a = Math.random() * Math.PI * 2, up = 0.15 + 0.7 * Math.random()   // the upper hemisphere, flattish
      const dir = new THREE.Vector3(Math.cos(a) * (1 - up), up, Math.sin(a) * (1 - up)).normalize()
      this._balls.push({ mesh, slot, c: { x: c.x, y: c.y, z: c.z }, dir, dist, rise, smax, delay, life, age: 0 })
    }
    ball(this._fire, FIRE_COLS[0], 0, 0.3 * R, 0.35 * R, 0, 0.32)
    for (let i = 1; i < FIRE_N; i++)
      ball(this._fire, FIRE_COLS[1 + (i & 1)], (0.25 + 0.25 * Math.random()) * R, 0.1 * R, (0.15 + 0.1 * Math.random()) * R, 0, 0.3 + 0.2 * Math.random())
    for (let i = 0; i < PUFF_N; i++)
      ball(this._puff, PUFF_COLS[i % 3], (0.45 + 0.4 * Math.random()) * R, (0.2 + 0.3 * Math.random()) * R,
        (0.18 + 0.14 * Math.random()) * R, 0.04 + 0.08 * Math.random(), 0.8 + 0.5 * Math.random())
  }

  update (dt) {
    if (!this._fire.count && !this._puff.count && !this._balls.length) return
    for (let i = this._balls.length - 1; i >= 0; i--) {
      const b = this._balls[i]
      b.age += dt
      const u = Math.max(0, (b.age - b.delay) / b.life)
      if (u >= 1) { this._balls.splice(i, 1); b.mesh.setMatrixAt(b.slot, _ZERO); continue }
      const out = 1 - (1 - u) ** 3                                  // ease-out flight
      const grow = 1 - (1 - Math.min(1, u / 0.18)) ** 3             // pops to size in the first 18 % of its life
      const shrink = u < 0.55 ? 1 : 1 - ((u - 0.55) / 0.45) ** 2    // then shrinks to nothing over the last 45 %
      const s = b.age < b.delay ? 0 : b.smax * grow * shrink
      _bp.set(b.c.x + b.dir.x * b.dist * out, b.c.y + b.dir.y * b.dist * out + b.rise * out, b.c.z + b.dir.z * b.dist * out)
      b.mesh.setMatrixAt(b.slot, _m.compose(_bp, _q0, _s.setScalar(Math.max(1e-4, s))))
    }
    for (const m of [this._fire, this._puff]) {
      m.count = this._balls.some(b => b.mesh === m) ? m.instanceMatrix.count : 0
      m.instanceMatrix.needsUpdate = true
    }
  }

  clear () {
    for (const b of this._balls) b.mesh.setMatrixAt(b.slot, _ZERO)
    this._balls.length = 0; this._fire.count = 0; this._puff.count = 0
  }
}

export class BossSlide {
  /** @param {{debris, scene, road: () => object, heightAt: (x:number, z:number) => number}} deps */
  constructor ({ debris, engine, scene, road, heightAt }, params = BOSS) {
    this._debris = debris; this._eng = engine; this._scene = scene; this._road = road; this._heightAt = heightAt; this.P = params
    this._mat = null
    const rng = mulberry32(0xb055)
    const mat = this._mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
    this._kinds = params.sizeR.map((r, i) => {
      const geo = rockGeo(r, rng, params.axisScale)
      const kind = `bossRock${i}`
      // The mass is the DRAWN rock's (granite × its volume), not the 12-point hull's (which sits inside it, 75–100 % of it).
      debris.load(kind, { template: new THREE.Mesh(geo, mat), hull: thinHull(geo.attributes.position.array, params.hullPts),
        massKg: SLIDE.density * meshVolume(geo), friction: SLIDE.friction, restitution: SLIDE.restitution, hazard: true })
      return kind
    })
    debris.load('bossCharge', { template: new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.12),
      new THREE.MeshLambertMaterial({ color: 0xc8321e, flatShading: true })), massKg: params.chargeKg, friction: 0.6, restitution: 0.1 })
    this.rocks = new Map()     // body → size index
    this.flights = []          // [{ body, t }] charges in the air
    this.charges = 0
    this.blasts = 0
    this.cooldown = 0          // s until the next throw is allowed (DEC-496)
    this.shoulders = []        // [{ x, y, z, c, nx, nz, hx, tris (world), R, mesh, p0 }] the static shoulder rocks
    this.shoulderBody = null   // the last slide's static engine body (one a slide)
    this._bodies = []          // every slide's
    this._blastFx = new CartoonBlast(scene)   // FEAT-341
    this.onBlast = null        // FEAT-341: (c) => void, main.js's sound and dust at a blast; set by the owner of the scene
  }

  get active () { return this.rocks.size > 0 || this.flights.length > 0 }

  /** Wheel contacts with the shoulder rocks, appended to `hits` (main.js queryContacts `extra`; prop-system.js's shape). */
  wheelContacts (cx, cy, cz, r, hits) {
    for (const k of this.shoulders) {
      const dx = cx - k.x, dy = cy - k.y, dz = cz - k.z, cull = r + k.R
      if (dx * dx + dy * dy + dz * dz >= cull * cull) continue
      const h = sphereVsMesh(cx, cy, cz, r, k.tris)   // world-space triangles: the rock may be tilted
      if (!h) continue
      const t = r - h.depth
      hits.push({ normal: new THREE.Vector3(h.nx, h.ny, h.nz), depth: h.depth, contactPoint: new THREE.Vector3(cx - h.nx * t, cy - h.ny * t, cz - h.nz * t) })
    }
  }

  /**
   * The static rocks on both shoulders at arc `s` of run `e`: from the asphalt edge outward, long axis across the road,
   * shoulderN a side. Each lies ON the ground's slope (tilted to the plane through its footprint, then lowered until no
   * corner of that footprint is under it, and sunk shoulderSinkM): set level, one on a steep bank was buried whole by
   * its own low corner (the proof's map). One static body; each rock a triangle mesh of its drawn faces, in world space.
   */
  _buildShoulders (e, s, rng) {
    const P = this.P, half = P.widthM / 2, H = this._heightAt
    const q = runAt(e.points, e.polyCum, s), nx = -q.tz, nz = q.tx, tx = q.tx, tz = q.tz   // the road's left normal, tangent
    const yaw = new THREE.Quaternion().setFromAxisAngle(_y, Math.atan2(-nz, nx))            // local +x (the long axis) → the normal
    this.shoulderBody = this._eng.createBody({ type: 'static', position: { x: 0, y: 0, z: 0 }, userData: { kind: 'prop' } })
    this._bodies.push(this.shoulderBody)
    const up = new THREE.Vector3(), v = new THREE.Vector3()
    for (const sg of [1, -1]) {
      let c = sg * (half - P.shoulderInM), prev = 0
      for (let k = 0; k < P.shoulderN; k++) {
        const geo = rockGeo(P.shoulderR, rng, P.axisScale)
        const bb = geo.boundingBox, hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2
        c += sg * (k ? 0.7 * (prev + hx) : hx); prev = hx
        const p = runAt(e.points, e.polyCum, s + (rng() - 0.5) * 0.6)
        const x = p.x + nx * c, z = p.z + nz * c, g0 = H(x, z)
        const at = (a, b) => H(x + nx * a + tx * b, z + nz * a + tz * b)
        const sn = (at(hx, 0) - at(-hx, 0)) / (2 * hx), st = (at(0, hz) - at(0, -hz)) / (2 * hz)   // the footprint's plane
        let drop = 0
        for (const [a, b] of [[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) drop = Math.min(drop, at(a, b) - (g0 + sn * a + st * b))
        up.set(-(sn * nx + st * tx), 1, -(sn * nz + st * tz)).normalize()
        const rot = new THREE.Quaternion().setFromUnitVectors(_y, up).multiply(yaw)
        const ctr = new THREE.Vector3(x, g0 + drop, z).addScaledVector(up, hy - P.shoulderSinkM)
        const loc = geo.attributes.position.array, n = loc.length / 3
        const tris = new Float32Array(loc.length), idx = new Uint32Array(n)
        for (let i = 0; i < n; i++) {   // local → world, as the mesh's own quaternion and position do
          v.fromArray(loc, i * 3).applyQuaternion(rot).add(ctr).toArray(tris, i * 3)
          idx[i] = i
        }
        this._eng.addMesh(this.shoulderBody, tris, idx, { friction: 0.8, restitution: 0 })   // terrain-physics.js PropPhysics' granite
        const mesh = new THREE.Mesh(geo, this._mat)
        mesh.position.copy(ctr); mesh.quaternion.copy(rot)
        mesh.receiveShadow = true   // as the loose rocks (debris.js): shaded, casting none
        this._scene.add(mesh)
        this.shoulders.push({ x: ctr.x, y: ctr.y, z: ctr.z, c, nx, nz, hx, tris, R: Math.hypot(hx, hy, hz), mesh, p0: ctr.clone() })
      }
    }
  }

  /**
   * Build the slide on the road ahead of `truck` ({x, z, fx, fz}: position and forward on the ground plane) and issue the
   * charges. Any earlier slide is cleared first. Rocks drop from a sphere-stacked heap and settle under gravity.
   * @returns {{x:number,z:number,tx:number,tz:number,s0:number,len:number,n:number,e:object,dir:number}|null} the slide's center and road
   *   tangent, its run `e` and travel sense `dir` along it (s0 and len are on that run's arc), or null off-road.
   */
  build (truck, seed = 1) {
    const on = runNear(this._road(), { x: truck.x, z: truck.z, vx: truck.fx, vz: truck.fz })
    return on && this.buildOn(on.e, on.s + on.dir * this.P.aheadM, on.dir, seed)
  }

  /** The slide with its near face at arc `s0` of run `e`, its heap running on in travel sense `dir` (build()'s result).
   *  `append` (slice 4, the boss road's five): keep the slides already standing and the charges left. */
  buildOn (e, s0, dir, seed = 1, append = false) {
    if (!append) this.clear()
    const road = this._road(), P = this.P, rng = mulberry32(seed)
    const tot = P.sizeW.reduce((a, b) => a + b, 0)
    const picks = Array.from({ length: P.rocks }, () => { let u = rng() * tot; let i = 0; while ((u -= P.sizeW[i]) >= 0 && i < 6) i++; return i })
    // Heap length from the bounding spheres' volume over width × depth (the research's heap).
    const len = Math.max(3, picks.reduce((a, i) => a + 4.19 * P.sizeR[i] ** 3, 0) / (P.widthM * P.depthM))
    const placed = []
    this._buildShoulders(e, s0 + dir * len / 2, rng)
    for (const i of picks) {
      const r = P.sizeR[i], along = rng() * len, across = (rng() - 0.5) * (P.widthM - 2 * P.shoulderInM - 2 * r)
      const q = runAt(e.points, e.polyCum, s0 + dir * along)
      const x = q.x - q.tz * across, z = q.z + q.tx * across
      let y = (road.sampleRoadTopY?.(x, z) ?? this._heightAt(x, z)) + r * P.axisScale[1] + 0.02
      for (const o of placed) {   // sit on whatever is already below (bounding spheres)
        const d2 = (o.x - x) ** 2 + (o.z - z) ** 2, rr = o.r + r + 0.02
        if (d2 < rr * rr) y = Math.max(y, o.y + Math.sqrt(rr * rr - d2))
      }
      placed.push({ x, y, z, r })
      _q.setFromAxisAngle(_y, rng() * Math.PI * 2)   // lying flat (tall axis up), any yaw
      this._spawnRock(i, { x, y, z }, { x: 0, y: 0, z: 0 }, _q)
    }
    if (!append) this.charges = P.charges
    const m = runAt(e.points, e.polyCum, s0 + dir * len / 2)
    return { x: m.x, z: m.z, tx: m.tx * dir, tz: m.tz * dir, s0, len, n: this.rocks.size, e, dir }
  }

  _spawnRock (size, p, v, q) {
    const h = this._debris.spawn(this._kinds[size], p, v, { spin: { x: 0, y: 0, z: 0 }, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true })
    if (h) this.rocks.set(h, size)
    return h
  }

  /** Throw one charge from `p` at velocity `v` (world, m and m/s). False when none are left, no slide stands, or the
   *  last throw was under BOSS.cooldownS ago (`cooldown` says how long is left). */
  throwCharge (p, v) {
    if (this.charges <= 0 || !this.rocks.size || this.cooldown > 0) return false
    const body = this._debris.spawn('bossCharge', p, v, { pinned: true })
    if (!body) return false
    this.charges--
    this.cooldown = this.P.cooldownS
    this.flights.push({ body, t: 0, p: { x: p.x, y: p.y, z: p.z } })   // p: where it is now (charge-audio.js's fuse)
    return true
  }

  /** One frame: charges in flight go off on their first touch (once armed) or at the fuse; the blast plays out. */
  update (dt) {
    this.cooldown = Math.max(0, this.cooldown - dt)
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]
      f.t += dt
      this._debris.pose(f.body, _p, _q)
      f.p.x = _p.x; f.p.y = _p.y; f.p.z = _p.z
      if (!(f.t >= this.P.fuseS || (f.t >= this.P.armS && this._debris.touching(f.body)))) continue
      this._debris.remove([f.body])
      this.flights.splice(i, 1)
      this.detonate({ x: _p.x, y: _p.y, z: _p.z })
    }
    this._blastFx.update(dt)
  }

  /**
   * A charge goes off at `c`. Distances are to a rock's SURFACE (center distance − its long semi-axis).
   * Within directR: a small rock is deleted, a large one splits into two of the next size down along its long axis.
   * Then every rock within blastR (the new pieces too) takes an impulse K · πr² · (1 − d/blastR) away from `c`:
   * pressure on its cross-section, so a big rock moves less than a small one.
   */
  detonate (c) {
    const P = this.P
    this.blasts++
    const near = []
    for (const [h, size] of this.rocks) {
      this._debris.pose(h, _p, _q)
      const d = Math.hypot(_p.x - c.x, _p.y - c.y, _p.z - c.z) - P.sizeR[size]
      if (d < P.blastR) near.push({ h, size, d, p: _p.clone(), q: _q.clone() })
    }
    const pushed = []
    for (const r of near) {
      if (r.d >= P.directR) { pushed.push(r); continue }
      this._debris.remove([r.h]); this.rocks.delete(r.h)
      if (r.size <= P.smallMax) continue
      // ponytail: the two pieces overlap inside the parent's outline; the engine pushes them apart as part of the burst.
      _ax.set(P.sizeR[r.size] / 2, 0, 0).applyQuaternion(r.q)
      for (const s of [1, -1]) {
        const p = { x: r.p.x + s * _ax.x, y: r.p.y + s * _ax.y, z: r.p.z + s * _ax.z }
        const h = this._spawnRock(r.size - 1, p, { x: 0, y: 0, z: 0 }, r.q)
        if (h) pushed.push({ h, size: r.size - 1, d: Math.max(0, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - P.sizeR[r.size - 1]), p: new THREE.Vector3(p.x, p.y, p.z) })
      }
    }
    for (const r of pushed) {
      const dx = r.p.x - c.x, dy = r.p.y - c.y, dz = r.p.z - c.z, l = Math.hypot(dx, dy, dz) || 1
      const J = P.blastK * Math.PI * P.sizeR[r.size] ** 2 * Math.max(0, 1 - r.d / P.blastR) / l
      this._debris.impulse(r.h, { x: J * dx, y: J * dy, z: J * dz }, r.p)
    }
    this._blastFx.spawn(c, P.blastR)
    this.onBlast?.(c)
  }

  /** Every rock and charge gone. */
  clear () {
    this._debris.remove([...this.rocks.keys(), ...this.flights.map(f => f.body)])
    this.rocks.clear(); this.flights.length = 0; this.charges = 0; this.cooldown = 0; this._blastFx.clear()
    for (const b of this._bodies) this._eng.destroyBody(b)
    for (const k of this.shoulders) { this._scene.remove(k.mesh); k.mesh.geometry.dispose() }
    this.shoulders = []; this.shoulderBody = null; this._bodies = []
  }
}
