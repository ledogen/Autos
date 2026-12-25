// src/autopilot.js — the driving AI (FEAT-293, DEC-428; grown from PERF-40's bench autopilot, DEC-084). One instance per
// car: vehicle state and a road view in, driver controls out.
//
// PURE: no DOM, no window, no Three.js, no engine types. It reads a plain vehicle state (position / velocity / quaternion
// with x/y/z/w fields; ignition, drivetrain and fuel when present) and returns what a driver's hands and feet would do:
// steer as a road-wheel angle in radians (+ = LEFT, the vehicleState.steerAngle convention), throttle and brake in [0, 1],
// the handbrake, the ignition key, a gear request (manual box). It never writes a force. The consumer maps the controls
// onto the player's own control path (src/auto-drive.js → src/vehicle.js), or onto a virtual pad (test/playtest-bench.mjs),
// or straight onto vehicleState (test/drive-ai-soak.mjs). Deterministic: the only randomness is the rng it is handed.
//
// The classical stack, each layer replaceable on its own:
//   makeRoute(edges, rng, from)  WHERE — the road network as it streams in; a random exit at every junction (never the road
//                                it came on, never a > 150° switchback), so it drives for ever. A dead end (or the edge of
//                                the fence) ends the route: the driver stops there, three-point-turns and the route comes
//                                back down the same road. The bench may ask for the old teleport instead (deadEnd 'jump').
//                                With onDeck (the profiled drivers, BUG-323) a junction turn of 10° or more crosses the pad
//                                on the widest arc the deck holds, not at the node point (the back of a pulled-back pad).
//   speed plan                   HOW FAST — stations 8 m apart over the stopping distance (90–260 m): each bend's speed
//                                √(aLat·R), aLat a share of the tire's own μ (worn tires lower it), then a backward pass
//                                v_i = min(v_bend, √(v_{i+1}² + 2·a_dec·Δs)) with a_dec the braking budget less the grade's
//                                g·sinθ (a descent brakes worse, a climb better), a stop at the route's end, and a
//                                sight-distance cap (stop inside 90 m) that is what slows it on steep descents.
//   path tracking                WHERE TO POINT — pure pursuit (through the bicycle model with slip) on its LINE: its own
//                                lane, a quarter deck right of the centerline, or as much of the deck as its pace takes
//                                (the line of least curvature, relaxed station by station, DEC-690); the look-ahead 0.8 s
//                                of travel, cut to 0.8·R in a tight bend so it does not chord a hairpin.
//   actuation                    a PI speed loop with grade feed-forward onto throttle / brake (never the brake at a
//                                standstill: on the automatic that IS reverse), the handbrake to hold. On a manual the
//                                driver's own clutch foot and gear hand (footwork, below; BUG-240): it works with the
//                                player's clutch assistant on or off.
//   recovery                     stalled → crank; stuck → reverse out and try again (3 times); off the deck → drive back
//                                onto it; dead end → three-point turn. What a driver cannot fix — on its side or roof, a
//                                flat, an empty tank, a dead engine, three failed tries — stops it with `trouble` set,
//                                handbrake on. The consumer decides what then (hand back, a tow, a re-seat).
//   driver (FEAT-388)            WHO — two sliders, skill × pace (driverOf, below). None given = DEC-678's driver.
// Not here yet (an AI car needs them, the player's truck does not): other cars, right of way at junctions, obstacles.

import { makeClutchAssist, stepClutchAssist } from './clutch-assist.js'
import { wheelRadiusOf } from './suspension.js'
import { computeTireForces, gripLoad, optimalSlipAngle, surfaceGrip, tireOn, turnForceStick } from './tire.js'
import { engineDragNm } from './drivetrain.js'

/** FEAT-330: the driven (rear) tires' mean radius — what the revs and the hill hold turn on. */
const driveR = (car) => 0.5 * ((wheelRadiusOf(2, car) ?? 0.368) + (wheelRadiusOf(3, car) ?? 0.368))

const hyp = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (x, a, b) => x < a ? a : x > b ? b : x
const G = 9.81, DEG = Math.PI / 180
const GRID = 8      // m — the plan's station spacing (a fixed grid of the route's arc)
const JOIN_M = 6           // m — edge ends this close are one junction (road.js's node weld is tighter)
const MAX_TURN = 150 * DEG // a junction exit turning more than this is a switchback back the way it came: not taken

/** FEAT-388 (DEC-681): who is driving, as two sliders in [0, 1]. SKILL is how well it does what it means to (precise ↔
 *  sloppy); PACE is what it means to do (slow ↔ fast). createAutopilot({ skill, pace, seed }); pass neither and it is
 *  DEFAULT_DRIVER, DEC-678's driver (the bench, the gates): the pre-FEAT-386 numbers with the lane fixes. FEAT-386's
 *  named steps sit on the sliders: skill good 1 · normal ≈ 0.5 · bad 0; pace careful 0.4 · normal ≈ 0.57 · reckless ≈ 0.8.
 *  Every driver keeps its lane on straights and in a bore, takes the deck in a bend as far as its pace's `line`, and brakes for the deceleration its
 *  plan needs (brake feed-forward). Lane violations are not a setting: they come out of sloppy hands and a fast plan.
 *  SKILL, from PRECISE (1) to SLOPPY (0) along (1 − skill)², so the middle is FEAT-386's 'normal':
 *          look    pure pursuit's look-ahead, s of travel: shorter tracks tighter, longer is a lazy, late correction
 *          react   s between what it sees and what its hands and feet do (steer, target speed and brake, delayed together)
 *          wander  rad at the road wheel, the 1.5 s drift of its hands off the line it means (a slow random walk)
 *          judge   ± share it misjudges the grip of each 40 m of road by (a fresh guess per stretch, corners and braking)
 *          bias    the grip it believes in over the grip it has (> 1: it thinks the truck grips better than it does)
 *          ahead   s of travel its brake foot reads the plan over (FEAT-388): a precise driver brakes for the plan's next
 *                  second, firm and late; a sloppy one for whatever it sees slow far ahead, early and soft (10 s: the horizon)
 *          latMax  the most its pace may raise its corner budget by: a skilled driver keeps 0.71 μ (0.57 g, ~88 % of the
 *                  truck's skidpad 0.65 g. DEC-699: 0.75–0.78 μ ran 18 km of touge on six random worlds clean on the
 *                  automatic, but on the manual a −24 % descent bend at the limit spun it off, the engine's drag on the
 *                  unloaded rears on top of the stop); a sloppy one goes to 0.53 μ (1.25)
 *  PACE sets one factor K = 0.7 + 0.75·pace (0.7 … 1.45; the default's 0.4 is K = 1): cruise × K, the corner budget (kLat,
 *  a share of μ·g) × K², so every corner speed √(aLat·R) goes × K; the braking budget × K^2.3 (touge 0.89 μ = 7.0 m/s²,
 *  the truck's measured stop, near its full pedal's 7.7; grandma 0.19 μ); the throttle's rise 1.5 /s × K²; the brake pedal to the one that brakes 1.5·K² × its braking budget (only a low
 *  pace ever reaches that ceiling). The corner budget stops at the skill's latMax (above): past that, pace buys cruise and
 *  braking, not a tighter corner (the soak's touge at 0.88 μ ran 1.05 g p99, off the deck and once onto its side).
 *  DEC-690: the throttle's travel is a straight line in pace, thrMax = 0.4 + 0.6·pace (grandma 0.43 … touge 1.0): only
 *  the full pace floors it. A climb raises it to what the grade's own feed-forward needs plus 0.15 (it never stalls a hill).
 *  The LINE (DEC-690, DEC-681): `line` = the share of the road it will use, 0 up to pace 0.5, rising to 1 at pace 0.8. At
 *  0 it keeps its lane (the body right of the centreline); at 1 the whole deck, the racing line; `edge` m off the deck edge
 *  (1.5 precise … 3 sloppy: a drunk on the whole deck at 1.5 m spent 48 s of 9 km off it, at its 2.04 m 3.3 s). Lane
 *  violations come out drunk > touge > grandma > lawful (the soak: 143 / 110 / … / 9 s over the centreline in 9 km). Lane
 *  violations are not a setting: a fast plan takes the deck, sloppy hands wander out of the lane they mean. */
const PRECISE = { look: 0.8, react: 0,   wander: 0,     judge: 0,    bias: 1,    latMax: 1.85, ahead: 1 }    // FEAT-386 'good'
const SLOPPY  = { look: 1.0, react: 0.4, wander: 0.012, judge: 0.15, bias: 1.08, latMax: 1.25, ahead: 10 }   // FEAT-386 'bad'
export const DEFAULT_DRIVER = { skill: 1, pace: 0.4 }
/** The four the owner named (DEC-681). Lane violations come out drunk > touge > grandma; law-abiding keeps its lane. */
export const PRESETS = {
  grandma: { skill: 0.15, pace: 0.05 },  // unskilled, slow: gentle pedals, a low cruise (DEC-690: pace 0.05)
  drunk:   { skill: 0.4,  pace: 0.8 },   // bold but sloppy (≈ FEAT-386's normal × reckless)
  touge:   { skill: 1,    pace: 1 },     // skilled, fast, precise: at the truck's limit
  lawful:  { skill: 0.85, pace: 0.45 },  // attentive and moderate
}
/** The driver's numbers for a point on the sliders. */
export function driverOf ({ skill = DEFAULT_DRIVER.skill, pace = DEFAULT_DRIVER.pace } = {}) {
  const x = (1 - clamp(skill, 0, 1)) ** 2, P = clamp(pace, 0, 1), K = 0.7 + 0.75 * P, D = {}
  for (const k in PRECISE) D[k] = PRECISE[k] + (SLOPPY[k] - PRECISE[k]) * x
  return Object.assign(D, { cruise: K, lat: Math.min(K * K, D.latMax), brake: K ** 2.3, sight: 90, foot: 1.5 * K * K, thrMax: 0.4 + 0.6 * P, brkMax: 1.5 * K * K, line: clamp((P - 0.5) / 0.3, 0, 1), edge: 1.5 + 1.5 * x, band: clamp((P - 0.6) / 0.3, 0, 1) * (1 - x) })
}

/** The route: a random walk over road edges ({ points: [{x, y, z}…] }), joined into one polyline that grows on demand.
 *  `edges` is the LIVE network — a function returning an iterable of edges (or an array), read again at every junction, so
 *  roads that streamed in since are seen and roads not built yet are never planned through. Junctions are edge ENDS within
 *  JOIN_M of each other. `keep(x, z)` fences it: an edge with a point outside is not taken (a story region's wall), except
 *  the one the car starts on (BUG-327: a shop whose only road runs out past the fence): of that one it drives the stretch
 *  inside, and where the stretch meets the fence is a dead end.
 *  deadEnd 'stop': at a dead end extend() returns false (the driver stops and turns round, then turnAround()).
 *  deadEnd 'jump' (the bench): it jumps to a random edge elsewhere, the point carrying `jump: true`.
 *  onDeck(x, z) → bool (BUG-323; deckOf(road) below): the edges meet at the node point, which on a pulled-back pad is its
 *  BACK edge, 17–22 m behind where the legs join it, so a 146° exit turned there in zero radius and the truck ran off the
 *  back of the pad. Given the deck, a turn of 45° or more leaves the arriving leg and joins the next on the widest arc
 *  (≤ 30 m) whose whole path keeps 1 m of deck either side: the entry up to 40 m back on the arriving leg, the exit up to
 *  40 m out on the next, the arc tangent to both; a gentle turn (10–45°, FEAT-388) the same on an arc up to 120 m, or the
 *  plain join where none fits. A sharp exit no arc of minR (the truck's full-lock radius, 5 m on the Ranger) fits is not taken; with none left it is a dead end, and the driver turns round there. Without onDeck: today's
 *  route (edge to edge at the node point). `route.hold` (the driver's index) is never cut back past. */
export function makeRoute (edges, rng, from, { keep = () => true, deadEnd = 'stop', onDeck = null, minR = 5 } = {}) {
  const list = typeof edges === 'function' ? edges : () => edges
  const inside = q => keep(q.x, q.z)
  const ok = e => e.points?.length >= 2 && e.points.every(inside)
  const path = []
  let cur = null   // { e, end, lo, hi }: the edge being driven, entered at `end`, over its points lo..hi (BUG-327: the stretch inside the fence)
  const heading = (a, b) => Math.atan2(b.z - a.z, b.x - a.x)
  // An edge's points lo..hi in travel order. e/ei/ed: which edge point, driven which way (the soak prices par on them).
  const run = (e, end, lo = 0, hi = e.points.length - 1) => Array.from({ length: hi - lo + 1 }, (_, k) => { const ei = end === 0 ? lo + k : hi - k, q = e.points[ei]; return { x: q.x, y: q.y ?? 0, z: q.z, e, ei, ed: end } })
  const lay = (ob, i = 0, mark = null) => {
    for (; i < ob.length; i++) {
      const q = ob[i], last = path[path.length - 1], d = last ? hyp(last.x, last.z, q.x, q.z) : 0
      if (last && d < 0.5) continue   // where two edges join the junction point is held twice
      path.push({ ...q, s: last ? last.s + d : 0, ...mark }); mark = null
    }
  }
  // BUG-352: a line somebody else planned (a mission's, the GPS's) is ONE edge that runs through its junctions from node point to
  // node point, so its turns were corners of zero radius at the back of the pads: driven at 3 m/s and full lock, and still wide
  // of the deck. With onDeck its corners cross the pad on an arc, as the join of two edges does. A corner: a vertex that turns
  // 10° or more and over twice what either neighbor does (a bend shares its turn out over its vertices).
  const push = (e, end, mark = null, lo, hi) => {
    let ob = run(e, end, lo, hi)
    if (onDeck) ob = ob.filter((q, k) => !k || hyp(ob[k - 1].x, ob[k - 1].z, q.x, q.z) >= 0.5)
    const turn = ob.map((q, k) => onDeck && k && k < ob.length - 1 ? wrap(heading(q, ob[k + 1]) - heading(ob[k - 1], q)) : 0), a = turn.map(Math.abs)
    const cuts = [0, ...ob.map((_, k) => k).filter(k => a[k] >= 10 * DEG && a[k] > 2 * Math.max(a[k - 1], a[k + 1])), ob.length - 1]
    for (let i = 0; i + 1 < cuts.length; i++) {
      const leg = ob.slice(cuts[i], cuts[i + 1] + 1)
      if (i) join(leg, { turn: Math.round(-turn[cuts[i]] / DEG), exits: 1 }, padArc(leg)); else lay(leg, 0, mark)
    }
    cur = { e, end, lo: lo ?? 0, hi: hi ?? e.points.length - 1 }
  }
  // Start on the edge nearest `from`, heading whichever way is nearer the edge's far end from there (a random pick when
  // the caller has no heading; `from.dir` {x, z} picks the way the car faces).
  let bd = Infinity, be = null, bi = 0
  // BUG-327: any edge, nearest point inside the fence; the start is the stretch of it inside (lo..hi) around that point.
  for (const e of list()) if (e.points?.length >= 2) e.points.forEach((q, i) => { const d = hyp(q.x, q.z, from.x, from.z); if (d < bd && inside(q)) { bd = d; be = e; bi = i } })
  let lo = bi, hi = bi
  if (be) { while (lo > 0 && inside(be.points[lo - 1])) lo--; while (hi < be.points.length - 1 && inside(be.points[hi + 1])) hi++ }
  if (hi === lo) return { path, extend: () => false, turnAround: () => false, edges: 0 }
  let end = rng() < 0.5 ? 0 : 1
  if (from.dir) { const p = be.points, a = p[Math.max(lo, bi - 1)], b = p[Math.min(hi, bi + 1)]; end = (b.x - a.x) * from.dir.x + (b.z - a.z) * from.dir.z >= 0 ? 0 : 1 }

  // BUG-323: the arc across a junction pad from the path's end onto the leg `ob` (its points from the node out), or null (under 10°, or a gentle turn no arc fits: the plain
  // join), or false (a sharp turn, 45° or more, that nothing fits). FEAT-388 (DEC-690, junctions): a gentle turn, 10–45°,
  // is rounded too, on an arc up to 120 m: the plain join was a kink at the node point that the plan read as an R 17–24 m
  // bend (a 27° join slowed the default to 8 m/s) and the steering took as a step.
  const padArc = (ob) => {
    const memo = new Map(), deck = (x, z) => {
      const k = Math.round(x * 4) * 1e6 + Math.round(z * 4)
      let v = memo.get(k); if (v === undefined) memo.set(k, v = onDeck(x, z)); return v
    }
    const samples = (pts, back) => {   // every 2.5 m up to 40 m: { p, h (travel heading), i (index before p) }
      const out = []
      let acc = 0, want = 0
      const n = pts.length, lo = back ? Math.max(1, route.hold ?? 1) : 0
      for (let k = 0; k < n - 1 && want <= 40; k++) {
        const ia = back ? n - 1 - k : k, ib = back ? ia - 1 : ia + 1
        if (back && ib < lo) break
        const a = pts[ia], b = pts[ib], l = hyp(a.x, a.z, b.x, b.z)
        if (back && k > 0 && (a.turn !== undefined || a.jump || a.uturn)) break   // never back through the junction before
        while (want <= acc + l && want <= 40) {
          const f = l > 1e-6 ? (want - acc) / l : 0, hx = (back ? a.x - b.x : b.x - a.x) / (l || 1), hz = (back ? a.z - b.z : b.z - a.z) / (l || 1)
          out.push({ x: a.x + (b.x - a.x) * f, y: (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * f, z: a.z + (b.z - a.z) * f, hx, hz, i: back ? ib : ia })
          want += 2.5
        }
        acc += l
      }
      return out
    }
    const A = samples(path, true), B = samples(ob, false)
    if (!A.length || !B.length) return null
    const turn0 = Math.atan2(A[0].hx * B[0].hz - A[0].hz * B[0].hx, A[0].hx * B[0].hx + A[0].hz * B[0].hz)
    const sharp = Math.abs(turn0) >= 45 * DEG
    if (Math.abs(turn0) < 10 * DEG) return null
    const tries = []
    for (const a of A) for (const b of B) {
      const cr = a.hx * b.hz - a.hz * b.hx, ph = Math.atan2(cr, a.hx * b.hx + a.hz * b.hz)
      if (Math.abs(ph) < 20 * DEG || Math.abs(ph) > 178 * DEG) continue
      const Dx = b.x - a.x, Dz = b.z - a.z, t = (Dx * b.hz - Dz * b.hx) / cr, u = (a.hx * Dz - a.hz * Dx) / cr   // a + t·hA + u·hB = b
      if (t <= 0 || u <= 0) continue
      const tn = Math.tan(Math.abs(ph) / 2), R = Math.min(sharp ? 30 : 120, Math.min(t, u) / tn)
      if (R >= minR) tries.push({ a, b, ph, t, R, d: R * tn })
    }
    tries.sort((p, q) => q.R - p.R)
    if (!sharp) tries.length = Math.min(tries.length, 8)   // ponytail: a gentle turn tries its 8 widest (each ~1 ms of deck queries), else the plain join
    for (const { a, b, ph, t, R, d } of tries) {
      const sg = Math.sign(ph), Xx = a.x + t * a.hx, Xz = a.z + t * a.hz
      const TA = { x: Xx - d * a.hx, z: Xz - d * a.hz }, TB = { x: Xx + d * b.hx, z: Xz + d * b.hz }
      const Cx = TA.x - sg * R * a.hz, Cz = TA.z + sg * R * a.hx, a0 = Math.atan2(TA.z - Cz, TA.x - Cx)
      const nArc = Math.max(2, Math.ceil(Math.abs(ph) * R / 2))
      const arc = Array.from({ length: nArc + 1 }, (_, k) => { const an = a0 + ph * k / nArc; return { x: Cx + R * Math.cos(an), z: Cz + R * Math.sin(an) } })
      // the whole line, 0.5 m apart, with 1 m of deck either side; a gentle turn's 3.5 m on the right (−dz, dx), where the
      // lane runs (FEAT-388: a wide arc that cut the inside of a right turn put the lane off the pad)
      const line = [a, TA, ...arc.slice(1, -1), TB, b]
      const clear = (side) => {
        let ok = true
        for (let k = 0; k < line.length - 1 && ok; k++) {
          const p = line[k], q = line[k + 1], l = hyp(p.x, p.z, q.x, q.z), m = Math.max(1, Math.ceil(l / 0.5)), nx = -(q.z - p.z) / (l || 1), nz = (q.x - p.x) / (l || 1)
          for (let j = 0; j <= m && ok; j++) { const x = p.x + (q.x - p.x) * j / m, z = p.z + (q.z - p.z) * j / m; ok = deck(x, z) && deck(x + nx * side, z + nz * side) && deck(x - nx, z - nz) }
        }
        return ok
      }
      // mid (BUG-352): a sharp turn driven ON its arc, not in the lane right of it (relax): every right one, whose arc is already
      // 1 m off the inside edge, and a left one with no deck for the lane outside it
      if (clear(sharp ? 1 : 3.5)) return { a, b, pts: [TA, ...arc.slice(1, -1), TB], R, mid: sharp && (ph > 0 || !clear(3.5)) }
    }
    return sharp ? false : null
  }
  // The leg `ob` onto the path: across the pad (the path cut back to the arc's entry, the arc, the leg from its exit on), or plain.
  const join = (ob, mark, J) => {
    if (!J) { lay(ob, 0, mark); return }
    path.length = J.a.i + 1
    const all = [J.a, ...J.pts, J.b]
    mark = { ...mark, arcR: Math.round(J.R) }
    all.forEach((q, k) => {
      const last = path[path.length - 1], dd = hyp(last.x, last.z, q.x, q.z)
      if (dd < 0.5) return
      path.push({ x: q.x, y: J.a.y + (J.b.y - J.a.y) * k / (all.length - 1), z: q.z, s: last.s + dd, mid: J.mid, ...(k > 0 && mark) })
      if (k > 0) mark = null
    })
    lay(ob, J.b.i + 1)
  }

  const route = {
    path, junctions: 0, hold: 0,
    /** Append the next edge. Returns true if it grew, false at a dead end (deadEnd 'stop'). */
    extend () {
      const E = path[path.length - 1], P = path[Math.max(0, path.length - 2)], A = path[Math.max(0, path.length - 4)]
      const arrive = heading(A, E)
      const cands = []
      const fenced = cur.end === 0 ? cur.hi < cur.e.points.length - 1 : cur.lo > 0   // BUG-327: the stretch ends at the fence, a dead end
      if (!fenced) for (const e of list()) {
        const pts = e.points
        if (!pts || pts.length < 2) continue
        for (let end = 0; end < 2; end++) {
          const q = end ? pts[pts.length - 1] : pts[0]
          if (hyp(q.x, q.z, E.x, E.z) > JOIN_M) continue
          const q2 = end ? pts[pts.length - 2] : pts[1]
          if (hyp(q2.x, q2.z, P.x, P.z) < 1.5) continue                       // the road it arrived on
          const k = Math.min(3, pts.length - 1), qk = end ? pts[pts.length - 1 - k] : pts[k]
          const turn = wrap(heading(q, qk) - arrive)
          if (Math.abs(turn) > MAX_TURN || !ok(e)) continue
          cands.push({ e, end, turn })
        }
      }
      const pool = onDeck ? cands.filter(c => (c.arc = padArc(run(c.e, c.end))) !== false) : cands
      if (pool.length) {
        const c = pool[Math.floor(rng() * pool.length)]
        route.junctions++
        // turn: + = LEFT, degrees (the atan2(z, x) frame turns the other way: a left is negative there)
        const mark = { turn: Math.round(-c.turn / DEG), exits: pool.length }
        if (c.arc) { join(run(c.e, c.end), mark, c.arc); cur = { e: c.e, end: c.end, lo: 0, hi: c.e.points.length - 1 } } else push(c.e, c.end, mark)
        return true
      }
      if (deadEnd !== 'jump') return false
      const all = [...list()].filter(ok)
      if (!all.length) return false
      const e = all[Math.floor(rng() * all.length)], end0 = rng() < 0.5 ? 0 : 1
      push(e, end0, { jump: true })
      return true
    },
    /** The U-turn: the edge just driven, back the other way (after the driver has turned the car round). */
    turnAround () {
      if (!cur) return false
      push(cur.e, 1 - cur.end, { turn: 180, exits: 0, uturn: true }, cur.lo, cur.hi)
      return true
    },
    get edges () { let n = 0; for (const e of list()) if (ok(e)) n++; return n },
  }
  push(be, end, null, lo, hi)
  return route
}

/** BUG-323: the paved deck at (x, z) from a RoadSystem: inside a junction pad (the pad query the physics' road top uses,
 *  _junctionPadCarve) or within halfWidth of a run's centreline. ~11 µs a call. */
export const deckOf = (road, halfW = 5) => (x, z) => {
  if (road._junctionPadCarve(x, z, 0, -Infinity)?.padTopY != null) return true
  const q = road.queryNearest(x, z, halfW + 1)
  return !!q?.point && hyp(q.point.x, q.point.z, x, z) <= halfW
}

/**
 * @param o.car      the vehicle's params (RANGER_PARAMS shape): wheelbase, maxSteerAngle, speedSteerRef (the game's
 *                   speed-scaled steer envelope, vehicle.js M1-08), frictionCoeff · pacejkaD · _tireMuScale (the tire's μ),
 *                   transmissionType / gearRatios / finalDrive / wheelRadius (+ _wheelRadius) / engineRedlineRPM (a manual box), roadHalfWidth.
 * @param o.route    makeRoute(...)
 * @param o.inBore   optional (x, z) => bool — inside a tunnel: shorter look-ahead, 10 m/s cap
 * @param o.surfaceAt  optional (x, z) => surface (road.js surfaceAt) — FEAT-423: what the road ahead is made of; none = new asphalt
 * @param o.flat     optional () => bool — a flat tire (src/damage.js flat[]); the driver stops for it
 * @param o.keepRight  drive its own lane on the two-lane deck (default true); false keeps the centerline (the bench)
 * @param o.recover  true (default): fix what a driver can (above); false (the bench): report every trouble at once
 * @param o.vMax, o.kLat, o.kBrake   cruise (m/s); the cornering and braking budgets as shares of μ·g (× the pace's)
 * @param o.skill, o.pace, o.seed   FEAT-388: the driver, two sliders in [0, 1] (driverOf), and its own random seed
 */
export function createAutopilot ({ car, route, inBore = () => false, surfaceAt = () => null, flat = () => false, vMax = 24, kLat = 0.42, kBrake = 0.38,
  keepRight = true, recover = true, skill, pace, seed = 1 } = {}) {
  const { path } = route
  const D = driverOf({ skill, pace })
  vMax *= D.cruise; kLat *= D.lat; kBrake *= D.brake
  let rs = (seed >>> 0) || 1
  const rng = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
  const salt = D.judge ? (rng() * 2 ** 32) >>> 0 : 0
  // The grip it believes the road at arc position s has, as a share of its tires' own on new asphalt (muNow): the surface's
  // (FEAT-423, read off the road ahead as a driver sees it), times bias ± judge, one guess per 40 m (a hash of
  // the stretch, so the same bend reads the same from every frame).
  const belief = (s) => {
    const gr = gripAt(s)
    if (!D.judge) return D.bias * gr
    let h = (Math.floor(s / 40) ^ salt) >>> 0
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = (h ^ (h >>> 16)) >>> 0
    return (D.bias + D.judge * (h / 2 ** 32 * 2 - 1)) * gr
  }
  const seen = []   // [clock, steer, vT]: what it decided, waiting out its reaction time
  let wander = 0
  const halfW = car.roadHalfWidth ?? 5
  const NS = 40, skv = new Float64Array(NS), ssn = new Float64Array(NS), scs = new Float64Array(NS), sx = new Float64Array(NS), sz = new Float64Array(NS), sy = new Float64Array(NS), ss = new Float64Array(NS), sv = new Float64Array(NS), sr = new Float64Array(NS)
  // FEAT-388 (DEC-690): the line. Per station: the centreline point (cx, cz), its right normal (nx, nz), the offset sd it
  // means to drive at (m right of the centreline) and its grid record, kept by grid index between frames in `line`
  // ({ d, bore, sf, g }: bore and the surface, with its grip share, asked once per station, the only road queries the plan makes; a junction pad's arc counts as a
  // bore, its lane for every driver: a touge on the pad's outside spun off at a −95° junction where the lane holds).
  const cx = new Float64Array(NS), cz = new Float64Array(NS), nx = new Float64Array(NS), nz = new Float64Array(NS), sd = new Float64Array(NS), rec = new Array(NS)
  const line = new Map()
  const gripAt = (s) => line.get(Math.floor(s / GRID))?.g ?? 1
  let gDrop = null
  const station = (k, g, x, z, y, s, dx, dz, pad, mid) => {
    const l = Math.hypot(dx, dz) || 1
    cx[k] = x; cz[k] = z; sy[k] = y; ss[k] = s; nx[k] = -dz / l; nz[k] = dx / l
    let r = g === null ? null : line.get(g)
    if (g !== null && !r) { const sf = surfaceAt(x, z); line.set(g, r = { d: ap.lane, bore: !!inBore(x, z) || pad, mid, sf, g: Math.min(...[0, 1, 2, 3].map(i => surfaceGrip(car, i, sf))) }) }
    rec[k] = r; sd[k] = r ? r.d : ap.lane
  }
  // The corridor and the relaxation. Corridor: at line 0 the body right of the centreline (d ≥ 1.15 m, half the body's
  // 1.66 m + 0.3) and D.edge off the deck edge; at line 1 the whole deck between those edge margins; in a bore line 0 for
  // every driver (DEC-678). Whatever the corridor, a bend leaves the line a radius of RT (the Ranger's full lock is 5 m):
  // the lane of a right-hand hairpin is the bend's R − d, so that is where a lawful driver takes the centre, and only there.
  // Relaxation: RELAX passes a frame, each a Newton step on every station's d toward the least Σκ⁴ of the line through
  // it and its neighbours (κ⁴, not κ²: it widens the tightest bend most, which is what time is lost in), at most 0.05 m a
  // move, then a spring back to its lane (0.05 a pass at line 0: it stays in its lane; 0.001 at line 1, and 0.03 for
  // every driver where the centreline is straight, R > 300 m). A station inside the look-ahead holds its offset (the
  // point it aims at does not move under it), and its moves grow from 0 there to whole 60 m further out: the line the
  // plan brakes for does not change shape under the car (moving at full rate near the car it jumped the bend speeds
  // ±3 m/s frame to frame, and a touge entered a junction's R 15 m line 1 m/s over and slid off the deck). Stations live ~8 s ahead of the car, ~1400 passes: a station is on its line long before it is
  // driven, and the line it reaches moves only with what streams in at the horizon.
  const RT = 6.5, RELAX = 2, TIME_W = 2, SETUP = 6, HOLD_T = 1, MID_SLOPE = 0.12, kcs = new Float64Array(NS)
  const kap = (ax, az, bx, bz, qx, qz) => -2 * ((bx - ax) * (qz - az) - (bz - az) * (qx - ax)) / (hyp(ax, az, bx, bz) * hyp(bx, bz, qx, qz) * hyp(qx, qz, ax, az) + 1e-9)   // signed, + = left
  const lo = new Float64Array(NS), hi = new Float64Array(NS), sp = new Float64Array(NS), mob = new Float64Array(NS), base = new Float64Array(5)
  let lpLast = 0, thRNow = 0, kNow = 0, kLineNow = 0
  const kLine = (k, n) => k < 1 || k > n - 2 ? 0 : kap(sx[k - 1], sz[k - 1], sx[k], sz[k], sx[k + 1], sz[k + 1])
  const put = (k) => { sx[k] = cx[k] + nx[k] * sd[k]; sz[k] = cz[k] + nz[k] * sd[k] }
  const offAt = (n, s) => { let k = 1; while (k < n - 1 && ss[k] < s) k++; const a = k - 1; if (n < 2) return sd[0]; const t = clamp((s - ss[a]) / Math.max(0.1, ss[k] - ss[a]), 0, 1); return sd[a] + (sd[k] - sd[a]) * t }
  function relax (n) {
    const lane = ap.lane, hiE = halfW - D.edge, loL = lane ? Math.min(lane, 1.15) : 0, hiL = lane ? hiE : 0
    for (let k = 0; k < n; k++) put(k)
    if (!keepRight) return   // the bench: its own fixed offset (ap.lane)
    for (let k = 1; k < n - 1; k++) kcs[k] = kap(cx[k - 1], cz[k - 1], cx[k], cz[k], cx[k + 1], cz[k + 1])
    kcs[0] = kcs[n - 1] = 0
    for (let k = 0; k < n; k++) {
      const L = rec[k]?.bore ? 0 : D.line
      lo[k] = loL - L * (loL + hiE); hi[k] = hiL + L * (hiE - hiL)
      const kc = kcs[k]
      // on a straight every driver goes back to its lane; DEC-699: a straight within SETUP stations of a bend is the
      // bend's (its entry and exit): held to the right lane up to the bend, a right-hander's line had to enter from its
      // INSIDE, and the least-curvature line from there swung out to the left lane at the apex
      let bend = Math.abs(kc) >= 1 / 300
      for (let i = Math.max(1, k - SETUP); !bend && i <= Math.min(n - 2, k + SETUP); i++) bend = Math.abs(kcs[i]) >= 1 / 300
      sp[k] = !bend ? 0.03 : 0.05 + (0.001 - 0.05) * L
      if (kc < 0) { hi[k] = Math.min(hi[k], 1 / -kc - RT); lo[k] = Math.min(lo[k], hi[k]) }
      else if (kc > 0) { lo[k] = Math.max(lo[k], RT - 1 / kc); hi[k] = Math.max(hi[k], lo[k]) }
    }
    // BUG-352: a sharp turn's pad arc is the widest its deck holds, 1 m off the inside edge: the lane, 2.5 m right of it, cut a
    // right turn's R 8 down to 6 (full lock, 4 m/s, a second off the deck) and ran a left turn off the outside. There (padArc's
    // mid) the arc itself is the line, reached and left at MID_SLOPE m per m.
    for (let k = 0; k < n; k++) if (rec[k]?.mid) for (let i = 0; i < n; i++) { hi[i] = Math.min(hi[i], MID_SLOPE * Math.abs(ss[i] - ss[k])); lo[i] = Math.min(lo[i], hi[i]) }
    if (!D.line) { for (let k = 0; k < n; k++) if (rec[k]) { sd[k] = rec[k].d = clamp(lane, lo[k], hi[k]); put(k) } return }   // its lane, as far as the bend allows
    // ponytail: ~40 µs a step at line > 0 (the passes); an AI car in traffic would relax every few frames.
    // A move shifts station k, or the five around it on a hat (½ ⅔ 1 ⅔ ½ … weights 1 − |i|/3), by δ: the hat moves a whole
    // bend at once, which a single station's move cannot (it only kinks its neighbours), so a line converges in ~50 passes.
    // FEAT-388: and held a second of travel past the look-ahead (HOLD_T), not from it: the bend speed is the 3-point radius on
    // the 8 m grid, so 0.1 m of offset at one station is 0.003 /m of curvature, a R 300 bend read as R 150. Moving 35 m
    // from the car, a station on the line's run into the deck edge went R 314 → 138 in 0.3 s (its offset 3.28 → 3.44 m): a
    // 34 → 28 m/s plan where nothing changed on the road, braked at full pedal over a crest at 32 m/s, and it spun
    // (seed 1057705805, main too). Inside the braking reach the line is what it is braked for.
    const hold = lpLast + HOLD_T * Math.max(0, ap._vs?.velocity ? Math.hypot(ap._vs.velocity.x, ap._vs.velocity.z) : 0)
    for (let k = 0; k < n; k++) mob[k] = rec[k] && k > 0 && k < n - 1 ? clamp((ss[k] - projS - hold) / 60, 0, 1) : 0
    for (let k = 0; k < n; k++) if (rec[k] && !mob[k]) { sd[k] = rec[k].d = clamp(sd[k], lo[k], hi[k]); put(k) }   // aimed at already: it holds
    // DEC-699, the hairpin: Σκ⁴ alone takes a 180° bend on its OUTSIDE arc the whole way (an arc tangent to both outer
    // edges is the widest there is), so a right-hand hairpin's apex was in the left lane. Each station also pays its
    // time, segment / its bend's speed √(aLat/κ) (≤ vMax), against the centreline's, × TIME_W × the centreline's κ⁴ (the
    // same scale as the curvature it trades against, so a sweeper and a hairpin weigh alike): the shorter inside then
    // wins at the apex of a hairpin. Kinematic R 14 m 180°: apex 3.5 m outside → 2.5 m inside at the same speed; R 12 m
    // 90° and R 40 m 60° keep their apex.
    const aL = kLat * muNow() * G, tOf = (l, k) => l / Math.max(3, Math.min(vMax, Math.sqrt(aL / Math.max(1e-6, Math.abs(k)))))
    const E = (k, w) => { let e = 0; for (let i = Math.max(1, k - w - 1); i <= Math.min(n - 2, k + w + 1); i++) { const ki = kLine(i, n); e += ki ** 4 + TIME_W * kcs[i] ** 4 * tOf(hyp(sx[i], sz[i], sx[i + 1], sz[i + 1]), ki) / tOf(Math.max(0.1, ss[i + 1] - ss[i]), kcs[i]) } return e }
    const shift = (k, w, del) => { for (let i = -w; i <= w; i++) { const j = k + i; if (j >= 0 && j < n && mob[j]) { sd[j] = base[i + w] + del * mob[j] * (1 - Math.abs(i) / (w + 1)); put(j) } } }
    for (let it = 0; it < RELAX; it++) for (const w of [0, 2]) for (let k = 1; k < n - 1; k++) {
      if (!mob[k]) continue
      for (let i = -w; i <= w; i++) base[i + w] = sd[clamp(k + i, 0, n - 1)]
      shift(k, w, 0.05); const ep = E(k, w)
      shift(k, w, -0.05); const em = E(k, w)
      shift(k, w, 0); const e0 = E(k, w)
      const g = (ep - em) / 0.1, c = (ep - 2 * e0 + em) / 0.0025
      shift(k, w, clamp(c > 0 ? -0.5 * g / c : -Math.sign(g), -0.05, 0.05))
      for (let i = -w; i <= w; i++) { const j = k + i; if (j >= 0 && j < n && mob[j]) { sd[j] = rec[j].d = clamp(sd[j] + mob[j] * sp[j] * (lane - sd[j]), lo[j], hi[j]); put(j) } }
    }
  }
  let idx = 0, dist = 0, clock = 0, ended = false, retryT = 0, detour = null
  let state = 'drive', stateT = 0, trouble = null, leg = 0, legs = 0, tries = [], integ = 0, shiftCool = 0, gearWant = null, grNow = 0
  let offNow = 0, thrCap = 1, afF = 0, dtNow = 1 / 60, thrLast = 0, askLast = 0, brakeOn = false, brakeT = 1, ffOn = false, vTf = null, grF = null, thrBy = 0, stuckT = 0, flipT = 0, offT = 0, crankT = 0, revFrom = null, lat = 0, latC = 0, vTlast = 0
  const out = { steer: 0, throttle: 0, throttleDemand: 0, brake: 0, hand: false, key: false, shift: 0, clutch: 0, steerLimit: 0, trouble: null, state: 'drive' }

  const ahead = (i, m) => {   // the index `m` meters of route ahead of i, stopping short of a jump
    const s0 = path[i].s
    while (i < path.length - 2 && path[i + 1].s - s0 < m && !path[i + 1].jump) i++
    return i
  }
  const nearest = (p, lo, hi) => { let bi = lo, b = Infinity; for (let j = lo; j < hi; j++) { const d = hyp(path[j].x, path[j].z, p.x, p.z); if (d < b) { b = d; bi = j } } return bi }
  // Signed distance from the centerline at segment idx→idx+1, + = right of travel; and the arc position along it.
  let projS = 0
  const lateral = (p) => {
    const a = path[idx], b = path[Math.min(idx + 1, path.length - 1)]
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1
    const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l
    projS = a.s + clamp(t, -2, l + 2)
    return ((p.x - a.x) * -dz + (p.z - a.z) * dx) / l   // (−dz, dx) is right of travel
  }
  const go = (s) => { if (state !== s) { state = s; stateT = 0; leg = 0; legs = 0; integ = 0; brakeOn = ffOn = false; vTf = grF = null } }
  const giveUp = (why) => { trouble = why; go('stopped') }
  const muNow = () => {
    const m = car._tireMuScale
    return (car.frictionCoeff ?? 0.8) * (car.pacejkaD ?? 1) * (m ? Math.min(m[0], m[1], m[2], m[3]) : 1)
  }
  const manual = () => car.transmissionType === 'manual'
  // Full pedal's deceleration: the four service brakes' torque at the tire, over the mass (μ·g without the data).
  const aPedalOf = () => 2 * ((car.maxBrakeTorqueFront ?? 0) + (car.maxBrakeTorqueRear ?? 0)) / (driveR(car) * (car.mass + (car.stowedKg || 0))) || muNow() * G
  const reset = () => { line.clear(); gDrop = null; afF = 0; stuckT = flipT = offT = crankT = 0; integ = 0; trouble = null; tries = []; seen.length = 0; go('drive') }   // QUAL-41 PHYS-02: a new seat has no past to react to

  // The gear a manual box should be in at forward speed v (m/s), by engine speed and load: up once the revs pass a point
  // that rises with the throttle (2500 rpm at a light foot, ~78 % of the redline floored) AND the next gear lands at 2000
  // or more (300 over the lugging line below, so it never drops straight back); down when the revs fall under ~1700 (no
  // bogging), or one below when the climb has the throttle pinned under 2200 rpm.
  // DEC-699, the power band: a skilled driver at a high pace (D.band, 1 from pace 0.9 at skill 1) holds the revs between
  // 0.55 and 0.97 of the redline (3000–5300 on the Vulcan, whose power peaks at 4750–5200) whatever its foot does: up only
  // near the limiter, and down on the brakes as soon as the gear below lands under 0.95 of it, so it leaves a corner in
  // the gear it accelerates in. The blip in footwork (below) matches the revs on every downshift (heel and toe: the brake
  // foot stays on). The ratio steps (1.69 at most) keep 0.97 → 0.57 and 0.55 → 0.93 of the redline: it never hunts.
  const rpmIn = (g, v) => Math.abs(v) / driveR(car) * car.gearRatios[g - 1] * (car.finalDrive ?? 3.73) * 60 / (2 * Math.PI)
  // FEAT-388: the revs the driver reads off the tach in gear g: road speed through the gearing × the drive wheels' own slip.
  // This tire carries its drive at 10–16 % slip (the carcass model, tire.js), so in 1st on a 10 % climb the road speed read
  // 4700 rpm while the engine sat on the limiter at 5600 for 2.5 s at 0.1–0.5 m/s² (seed 1385724447): it never reached the
  // 5335 upshift, and the throttle cap took the pedal's pull from the torque at 4700. Read with the clutch locked, in that
  // gear, rolling; through a shift (clutch open or slipping) the last reading holds, or the unread 2nd looked 10 % slower
  // than it is and the band rule sent it straight back to 1st (a 1–2–1 hunt every second up a 10 % climb).
  // Only a driver who holds the band (D.band past 0.5, whole at 1: touge) drives by the tach; the rest keep shifting by the
  // road speed, as they did. Read by every driver, the band-0 presets' manuals shifted early (0.855 → 0.868 lawful) and the
  // drunk (band 0.43) went 3 → 7 interventions in 6 seeds, also at 0.43 of the reading (its outcomes flip on any change).
  let kTach = 1
  const tachW = clamp(2 * D.band - 1, 0, 1)
  const tachK = (v) => {
    const d = ap._vs?.drivetrain
    if (!manual() || !tachW || Math.abs(v) < 3) return (kTach = 1)
    if (d?.locked && !d.shifting && d.mGear >= 1) kTach = 1 + tachW * (clamp((d.engineRPM ?? 0) / Math.max(1, rpmIn(d.mGear, v)), 1, 1.5) - 1)
    return kTach
  }
  // FEAT-388 (owner watch, 2026-12-13: "hesitant to upshift esp driving uphill … too conservative about the next gear
  // bogging"): it also goes up as soon as the next gear's full-pedal wheel torque (the engine's curve at the rpm it lands
  // on × the ratio) carries what the foot asks of this gear now, thr × this gear's, with 15 % left over (so the climb, whose
  // pull is in thr, is carried too) and lands over the lugging line (2000; in the power band 0.6 of the redline).
  const curve = car.engineTorqueCurve ?? [[0, 1], [1e5, 1]]
  const torque = (rpm) => { let i = 1; while (i < curve.length - 1 && curve[i][0] < rpm) i++; const [r0, t0] = curve[i - 1], [r1, t1] = curve[i]; return t0 + (t1 - t0) * clamp((rpm - r0) / (r1 - r0), 0, 1) }
  const wheelT = (g, v, k = 1) => torque(Math.min(k * rpmIn(g, v), car.engineRedlineRPM ?? 5500)) * car.gearRatios[g - 1]
  const wantGear = (v, cur, thr) => {
    const n = car.gearRatios.length, red = car.engineRedlineRPM ?? 5500, b = D.band
    if (cur < 1) return 1
    let g = cur
    const up = 2500 + thr * (0.78 * red - 2500), down = 1700
    // read on the tach (tachK)
    const k = tachK(v), rp = (q) => k * rpmIn(q, v)
    const land = rp(g + 1) > 2000 + b * (0.5 * red - 2000)
    if (g < n && land && (rp(g) > up + b * (0.97 * red - up) || (thr > 0.05 && rp(g + 1) > 2000 + b * (0.6 * red - 2000) &&
      wheelT(g + 1, v, k) >= thr * wheelT(g, v, k) / 0.85))) g++
    else if (g > 1 && ((rp(g) < down + b * (0.55 * red - down) && rp(g - 1) < (b ? 0.95 : 9) * red) || (thr > 0.95 && rp(g) < 2200 && rp(g - 1) < 0.7 * red))) g--
    return g
  }
  // FEAT-388 (DEC-699): the REAR axle's own friction circle, which the whole-truck budgets above do not see. Engine braking is
  // a rear (RWD) longitudinal force on top of the rear brakes' share, and the rears carry the least load exactly when it
  // comes: braking on a descent moves weight forward. A manual at latMax 1.85 spun on a −24 % bend that way (seed
  // 909892992). Per kg of truck: the tires' whole braking fx = the deceleration a + g·sin of the descent moves
  // fx·h/L of the load forward, Nr = gN·weightRear − fx·h/L (gN: g·cosθ, less v²·κv over a crest), and the rear's grip
  // is 2·μ·gripLoad(Nr/2) (tire.js's load sensitivity). The rear's longitudinal force is the brakes' share β (rear / all
  // service torque) of what the engine leaves to them, plus the engine's pull fE: closed-throttle drag (drivetrain.js
  // engineDragNm) and the flywheel's own deceleration, both through the gearing (the converter has no engine braking: fE 0
  // on the automatic). Its lateral is weightRear of the truck's (the rear's share of the yaw balance). It must sit
  // inside that grip as the driver believes it (belief), whole: the pace's budgets (kBrake, kLat) are how hard it means to
  // drive, not the grip, and holding a slow driver's speed on a descent is braking it has to do (as kBrake's share of
  // the circle a grandma's 0.19 μ could not hold a −24 % bend: she crawled 1.8 km of 3 at 16 km/h).
  // ponytail: one circle per axle; the inside rear is lighter still in a bend and the diff splits the drag between the two.
  const mOf = () => car.mass + (car.stowedKg || 0)
  const betaR = (car.maxBrakeTorqueRear ?? 0) / Math.max(1, (car.maxBrakeTorqueFront ?? 0) + (car.maxBrakeTorqueRear ?? 0))
  const engA = (g, v, a) => {
    if (!manual() || g < 1) return 0
    const R = car.gearRatios[g - 1] * (car.finalDrive ?? 3.73), r = driveR(car)
    return (engineDragNm(car, Math.max(car.engineIdleRPM ?? 750, rpmIn(g, v))) * R / r + (car.engineInertia ?? 0) * R * R * Math.max(0, a) / (r * r)) / mOf()
  }
  const rearIn = (a, sn, ay, gN, g, v, bel) => {
    const fx = a - G * sn, wR = car.weightRear ?? 0.45
    if (fx <= 0 || !car.mass || !betaR) return true   // (no mass or brakes: no split to check, the kinematic self-check's car)   // gravity slows it: no braking on the rear (a climb's drive is the throttle's circle, pedals)
    const Nr = gN * wR - fx * (car.cgHeight ?? 0.55) / (car.wheelbase ?? 2.85)
    if (Nr <= 0) return false
    const C = 2 * muNow() * gripLoad(0.5 * Nr * mOf(), car) / mOf() * bel, fE = engA(g, v, a)
    const x = fx <= fE ? fx : betaR * fx + (1 - betaR) * fE
    return x * x + (ay * wR) ** 2 <= C * C
  }
  // FEAT-388: the throttle the rear tires carry in a bend. The old cap, 1.3·(1 − x²) of the pedal at x of the PACE's lateral
  // budget, held a touge at 0.1–0.3 of the pedal on every bend at its planned speed (225 s of part throttle in 27 km, 16 s lost
  // against the feasible plan) though the truck's rears had half their grip left. Per kg of truck: the rear carries
  // gN·weightRear + a·h/L (the drive's own pull moves load back); the bend moves ay·h·χ/T off the inside rear (χ: the rear's
  // share of the roll stiffness, springs + bars); each rear takes its share of the rear's lateral ay·weightRear by its grip;
  // the open diff gives both rears the inside one's drive, so the axle drives 2·√(Ci² − fy_i²). Over the pedal's pull at the
  // operating point (the curve at the rpm it turns, × the converter's multiplication on the automatic, × the gearing).
  const kRoll = (a) => (car[`suspensionStiffness${a}`] ?? 33000) + 2 * (car[`arbStiffness${a}`] ?? 0)
  const chiR = kRoll('Rear') / (kRoll('Front') + kRoll('Rear'))
  const thrRear = (v, ay, gr) => {
    const dv = ap._vs?.drivetrain, m = mOf(), g = manual() ? dv?.mGear ?? 0 : dv?.gear ?? 1
    if (!dv || !car.mass || g < 1) return 1
    let pull = car.gearRatios[g - 1] * (car.finalDrive ?? 3.73) * (car.engineTorqueScale ?? 1) * (car._engineDamageScale ?? 1) / (driveR(car) * m)
    if (manual()) pull *= torque(Math.min(tachK(v) * rpmIn(g, v), car.engineRedlineRPM ?? 5500))
    else {
      const rpm = Math.max(car.engineIdleRPM ?? 750, dv.engineRPM ?? 0), SR = Math.min(1, rpmIn(g, v) / rpm)
      pull *= torque(rpm) * (1 + ((car.converterStallTorqueRatio ?? 1) - 1) * Math.max(0, 1 - SR / (car.converterCouplingSR ?? 0.86)))
    }
    const cs = 1 / Math.sqrt(1 + gr * gr), wR = car.weightRear ?? 0.45, h = car.cgHeight ?? 0.55, bel = belief(projS)
    const dN = ay * h * chiR / (car.trackRear ?? 1.43), C = (n) => n > 0 ? muNow() * gripLoad(n * m, car) / m * bel : 0
    let fx = 0
    for (let i = 0; i < 2; i++) {   // the drive's own load transfer: once from no pull, once from the first answer
      const Nr = G * cs * wR + fx * h / (car.wheelbase ?? 2.85), Ca = C(0.5 * Nr - dN) + C(0.5 * Nr + dN), u = Math.min(1, ay * wR / (peakShare * Ca))
      fx = Ca * Math.sqrt(1 - u * u)
    }
    return clamp(fx / Math.max(1e-6, pull), 0.1, 1)
  }
  // The gears it may brake in at v: from where its box rule (wantGear's down rule, from the top) settles, up to the highest
  // still over the 1700 rpm lugging line: giving up the power band is what a driver does when the rears cannot take the drag.
  const g0Of = (v) => {
    const red = car.engineRedlineRPM ?? 5500, b = D.band, dn = 1700 + b * (0.55 * red - 1700), cap = (b ? 0.95 : 9) * red
    if (!manual()) return 0   // no engine braking to place
    let g = car.gearRatios.length; while (g > 1 && rpmIn(g, v) < dn && rpmIn(g - 1, v) < cap) g--; return g
  }
  const gTopOf = (v, g0) => { if (!g0) return 0; let g = car.gearRatios.length; while (g > g0 && rpmIn(g, v) < 1700) g--; return g }
  // the lowest of those gears the rear takes (the most engine braking it can use), or the highest when none does; 0 off the brakes
  const gearFor = (a, sn, ay, gN, v, bel) => {
    if (!manual() || a - G * sn <= 0) return 0
    const g0 = g0Of(v), gt = gTopOf(v, g0)
    let g = g0; while (g < gt && !rearIn(a, sn, ay, gN, g, v, bel)) g++
    return g
  }

  // Throttle / brake for a forward target speed vT at forward speed vF on grade gr (rise / run, + uphill). ff: a brake
  // pedal the plan's deceleration needs (driveStep, profiles only), on top of what the speed error asks for.
  const pedals = (vT, vF, gr, dt, ff = 0, lift = false) => {
    // BUG-324: the foot reads the plan's grade, and any RISE in its target speed, through a 0.4 s lag. Both are re-read
    // from the 8 m stations every frame and jump as the stations slide along the path (±1.5 m/s, ±1 % frame to frame on a
    // 13 % descent). A fall in the target is taken at once: lagging it ran a bad driver into bores 0.3 m wider and stopped
    // a driver too late at a dead end to turn round.
    const k = Math.min(1, dt / 0.4)
    vT = vTf = vTf === null || vT < vTf ? vT : vTf + (vT - vTf) * k
    gr = grF = grF === null ? gr : grF + (gr - grF) * k
    const e = vT - vF
    if (Math.abs(e) < 2) integ = clamp(integ + 0.15 * e * dt, -0.2, 0.4)   // conditional integration: no wind-up while it accelerates
    // FEAT-388: over the target with something slower ahead, no throttle: the integral and the climb's feed-forward held
    // 0.1–0.35 on a touge 1 m/s over a junction's R 15 m line, and it spun
    if (lift && e < -0.3) integ = Math.min(integ, 0)
    const u = lift && e < -0.3 ? Math.min(0, 0.3 * e + integ + clamp(0.12 + 3 * gr, -0.6, 0.8)) : 0.3 * e + integ + clamp(0.12 + 3 * gr, -0.6, 0.8)
    // A careful foot on a rear-drive truck: the throttle rises at most D.foot /s (1.5 for the default), is held back by what the
    // rear tires have left after the bend's lateral load (thrRear: the inside rear's friction circle, the open diff's limit),
    // and lifts when the truck yaws faster than its steering asks — oversteer (the same test as traction.js's, done by the
    // driver, so the assists' own setting is left as the player set it).
    const vs = ap._vs, r = vs.angularVelocity?.y ?? 0, rKin = vF * Math.tan(vs.steerAngle ?? 0) / car.wheelbase
    const circle = thrRear(vF, Math.max(Math.abs(r * vF), vF * vF * Math.abs(kNow)), gr)   // the bend it steers for, not only the yaw it has yet (bend entry)
    // FEAT-388: the yaw test counts only while the rear is really slipping, past 0.3 of its peak slip angle (|θr| > 0.3·αopt,
    // 60 % of its peak force): read alone it fired with the rear at 0.08 rad (55 % of its peak), mostly at a bend's exit as
    // the steering unwound faster than the yaw (73 s of part throttle in 27 km, 7 s lost). Yawing against the steering
    // (the rear out, countersteering) always lifts.
    // The margin is a slip angle above 9.5 m/s: the rear's slip past the front's by 0.03 rad, (|r| − |rKin|)·L/v. A fixed
    // 0.1 rad/s is 0.009 rad of balance at 31 m/s, which this truck's soft tires (αopt 0.3 rad) run in a steady 0.55 g bend:
    // it lifted 0.95 → 0.15 mid-bend, the lift unloaded the rear, and the yaw swung at ~2 s until it spun (seed 1057705805).
    const yawM = Math.max(0.1, 0.03 * Math.abs(vF) / car.wheelbase)
    const over = (Math.abs(r) > Math.abs(rKin) + yawM && Math.abs(thRNow) > 0.3 * aOpt) || (Math.abs(r) > yawM && Math.sign(r) !== Math.sign(rKin))
    const cap = over && vF > 3 ? 0.15 : circle
    thrCap = Math.min(1, Math.max(D.thrMax, 0.27 + 3 * gr))   // DEC-690: the pace's travel, or what the climb needs + 0.15
    out.throttle = vT < 0.3 ? 0 : Math.min(clamp(u, 0, thrCap), cap, thrLast + D.foot * dt)
    // FEAT-388 (DEC-749): what the foot ASKS for, before the rear circle and the oversteer lift trim it (the same loop, travel
    // and foot rate): the automatic schedules its shifts on it, as a box reads the pedal ahead of traction control.
    const ask = vT < 0.3 ? 0 : Math.min(clamp(u, 0, thrCap), askLast + D.foot * dt)
    { const L = [clamp(u, 0, 1), thrCap, cap, thrLast + D.foot * dt]; thrBy = L.indexOf(Math.min(...L)); if (thrBy === 2 && over && vF > 3) thrBy = 4 }   // what held the throttle: loop / travel / circle / foot / oversteer (ap.dbg)
    // BUG-324: the right foot has state, so it never strobes between the pedals. It goes onto the brake when the loop asks
    // past −0.12 or the plan's feed-forward past 0.08, and leaves it only once both have fallen back (−0.03 / 0.03) AND it
    // has been there 0.5 s (a foot does not leave the brake for one frame); the gap between is a coast. Off the brake it
    // coasts 0.3 s before the throttle (the foot crossing over), and the throttle then comes back from 0 at the foot's rate.
    if (vF < 1 && vT < 0.3) {   // below 1 m/s the brake pedal is not used: on the automatic it is the reverse pedal there
      out.brake = 0; out.throttle = 0; out.hand = true; integ = 0; brakeOn = false
    } else {
      brakeT += dt   // time since the foot last moved onto or off the brake
      if (!brakeOn && (u < -0.12 || ff > 0.08)) { brakeOn = true; brakeT = 0 }
      else if (brakeOn && u > -0.03 && ff < 0.03 && brakeT > 0.5) { brakeOn = false; brakeT = 0 }
      // FEAT-388: never past the pedal that brakes D.brkMax × its budget (the default's ceiling is 0.58 of the pedal), plus
      // what a descent takes, g·sinθ: a grandma's 0.16 of the pedal could not hold the truck on a −24 % grade (it ran
      // away to 14 m/s into a junction)
      out.brake = brakeOn ? Math.min(Math.max(0.05, clamp(-0.6 * u, 0, 1), ff), (D.brkMax * kBrake * muNow() * gripAt(projS) * G + G * Math.max(0, -gr) / Math.sqrt(1 + gr * gr)) / aPedalOf()) : 0
    }
    if (brakeOn || brakeT < 0.3) out.throttle = 0
    thrLast = out.throttle
    askLast = out.throttleDemand = out.throttle > 0 ? ask : 0
  }
  // Creep at signed speed vT (− = backwards) with the steer given, for the manoeuvres. On the automatic backwards is the
  // brake pedal at rest (drivetrain.js autoReverse); on the manual it is R and the throttle.
  const creep = (vT, vF, steer, dt) => {
    out.steer = steer
    const back = vT < 0
    if (manual()) gearTo(back ? -1 : 1)
    if (back) {
      if (vF > 0.5) { out.brake = 0.5; return }            // still rolling forwards: stop first
      const u = clamp(0.25 + 0.25 * (vF - vT), 0, 0.7)     // vF − vT > 0 means slower backwards than asked
      if (manual()) out.throttle = u; else out.brake = u
    } else {
      if (vF < -0.5) { out.throttle = manual() ? 0 : 0.5; out.hand = manual(); return }
      out.throttle = clamp(0.25 + 0.25 * (vT - vF), 0, 0.7)
    }
  }
  const gearTo = (g) => { gearWant = g }
  // BUG-240: the manual's footwork, after the speed loop has set the throttle. The clutch foot is the clutch assistant's own
  // law (src/clutch-assist.js) on a private instance, so it is a driver's foot whatever the player's setting: it bites as
  // the revs rise and slips into a launch, dips before the engine can be dragged to a stall, opens for a shift and comes
  // back as the revs match. The pedal it ends on goes out as out.clutch (1 = down); with the player's assistant on as
  // well, the sim takes the less engaged of the two. The gear hand: one press at a time towards gearWant, 0.35 s apart
  // (FEAT-185 lets a press move a shift in flight), never R rolling forwards. The right foot during a shift matches the
  // revs to the gear coming in: off for an upshift, a blip for a downshift. Hill start: the handbrake stays on until the
  // clutch carries the grade's holding torque at the disc, m·g·sinθ·r / (gear · final drive).
  const foot = makeClutchAssist(), footCar = Object.create(car, { clutchAssist: { value: true } })
  const footwork = (vs, vF, dt) => {
    const d = vs.drivetrain ?? {}, rpm = d.engineRPM ?? 0, cur = d.shifting ? d.shiftTo ?? 0 : d.mGear ?? 0
    let edge = 0
    if (gearWant !== null && gearWant !== cur && shiftCool <= 0 && !(gearWant < 0 && vF > 0.5)) { edge = Math.sign(gearWant - cur); shiftCool = 0.35 }
    const f = stepClutchAssist(foot, { pedal: 0, shift: edge, throttle: out.throttle }, { rpm, shifting: !!d.shifting }, footCar, dt)
    out.clutch = 1 - f.clutch; out.shift = f.shiftRequest
    if (foot.pending || d.shifting) {
      const g = d.shifting ? d.shiftTo : gearWant, idle = car.engineIdleRPM ?? 750
      out.throttle = g > 0 ? clamp((Math.max(idle, rpmIn(g, vF)) - rpm) / 1500, 0, 0.5) : 0
    }
    const g = d.mGear ?? 0
    if (g > 0 && out.throttle > 0 && vF < 0.3 && grNow > 0.02) {
      const hold = (car.mass + (car.stowedKg || 0)) * G * grNow / Math.sqrt(1 + grNow * grNow) * driveR(car) / (car.gearRatios[g - 1] * (car.finalDrive ?? 3.73))
      if (f.clutch * (car.clutchMaxTorque ?? 450) < hold) out.hand = true
    }
  }

  const ap = {
    get idx () { return idx }, get dist () { return dist }, get detouring () { return !!detour },
    get state () { return state }, get trouble () { return trouble }, get lat () { return lat }, get offset () { return offNow }, get vT () { return vTlast },
    dbg: null, _vs: null,
    /** Meters off the route's line to drive, + = right of travel. With keepRight it is a quarter of the deck; the bench
     *  sets it (PERF-42 rides the road edge with it). */
    lane: keepRight && halfW >= 4 ? halfW / 2 : 0,
    /** Snap the route position to the point nearest `p` (a car placed by someone else) and start afresh. */
    locate (p) { idx = nearest(p, 0, path.length); reset() },
    /** Where to re-seat the car to carry on: `m` meters ahead on the route, facing along it (the bench's teleport). */
    resume (m = 25) {
      idx = ahead(idx, m); if (path[idx + 1]?.jump) idx++   // BUG-254: a jump inside `m` is taken, never a seat at the dead end before it
      while (path.length - idx < 300 && route.extend()) { /* grow */ }
      const a = path[idx], b = path[Math.min(idx + 3, path.length - 1)]
      detour = null; reset()
      return { x: a.x, z: a.z, heading: Math.atan2(-(b.x - a.x), -(b.z - a.z)) }
    },
    /** Leave the road for `to` (any {x, z}), then come back onto the route `rejoin` meters ahead of here (the bench). */
    detour (to, rejoin = 250) { detour = { to, back: ahead(idx, rejoin), leg: 0, t0: clock } },
    /** The next junction ahead: { turn (deg, + left), exits, m } or null. For a status line; not for the step. */
    nextTurn () {
      for (let j = idx + 1; j < path.length && j < idx + 400; j++) if (path[j].turn !== undefined) return { turn: path[j].turn, exits: path[j].exits, m: Math.round(path[j].s - path[idx].s) }
      return ended ? { turn: null, exits: 0, m: Math.round(path[path.length - 1].s - path[idx].s) } : null
    },

    /** One control step. Returns the reused controls object (copy what you keep). */
    step (vs, dt) {
      ap._vs = vs; dtNow = dt
      clock += dt; stateT += dt; shiftCool -= dt; gearWant = null; grNow = 0
      const p = vs.position, q = vs.quaternion
      const v = Math.hypot(vs.velocity.x, vs.velocity.z)
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y))   // forward is −Z rotated by q
      const fl = Math.hypot(fx, fz) || 1, vF = (vs.velocity.x * fx + vs.velocity.z * fz) / fl
      const upY = 1 - 2 * (q.x * q.x + q.z * q.z)
      dist += v * dt
      out.steer = out.throttle = out.throttleDemand = out.brake = out.shift = out.clutch = 0; out.hand = out.key = false; out.trouble = null
      out.steerLimit = car.maxSteerAngle / (1 + v / car.speedSteerRef)

      // ── where on the route ──
      while (idx < path.length - 2 && !path[idx + 1].jump && !path[idx + 1].uturn &&
        hyp(path[idx + 1].x, path[idx + 1].z, p.x, p.z) <= hyp(path[idx].x, path[idx].z, p.x, p.z)) idx++
      if (idx > 1500) { path.splice(0, 1000); idx -= 1000; if (detour) detour.back = Math.max(0, detour.back - 1000) }
      retryT -= dt
      route.hold = idx + 2   // BUG-323: a pad arc never cuts the path back past the car
      if (!ended || retryT <= 0) {
        ended = false
        while (path.length - idx < 150) if (!route.extend()) { ended = true; retryT = 2; break }
      }
      latC = lateral(p); lat = latC - offNow
      if (path[idx + 1]?.jump && hyp(path[idx].x, path[idx].z, p.x, p.z) < 6) return report('route jump')

      // ── what a driver cannot drive through ──
      flipT = upY < 0.35 ? flipT + dt : 0
      if (flipT > 2) return report(upY < -0.3 ? 'on its roof' : 'on its side')
      const ign = vs.ignition?.state
      if (vs.fuel && vs.fuel.gal <= 0) return report('out of fuel')
      if ((vs.engineHealth ?? 1) <= 0) return report('engine seized')
      if (flat()) return report('flat tire')
      if (state === 'stopped') { out.hand = true; out.clutch = manual() ? 1 : 0; out.trouble = trouble; out.state = state; return out }
      if (ign && ign !== 'running') {
        if (!recover) return report('engine off')
        crankT += dt; out.key = true; out.hand = true; out.clutch = manual() ? 1 : 0; out.state = 'crank'
        if (crankT > 8) return report('engine will not start')
        return out
      }
      crankT = 0

      if (state === 'drive' && !detour) driveStep(p, fx / fl, fz / fl, v, vF, dt)
      else if (detour) detourStep(p, fx / fl, fz / fl, v, vF, dt)
      else if (state === 'turn') turnStep(p, fx / fl, fz / fl, vF, dt)
      else if (state === 'reverse') reverseStep(p, vF, dt)
      else if (state === 'rejoin') rejoinStep(p, fx / fl, fz / fl, v, vF, dt)
      if (out.trouble) return out
      if (manual()) footwork(vs, vF, dt)

      // ── trouble a driver can do something about ──
      const pushing = out.throttle > Math.min(0.45, 0.9 * thrCap) || (!manual() && out.brake > 0.3 && vF < 0.6)
      stuckT = pushing && Math.abs(vF) < 0.4 && state !== 'turn' ? stuckT + dt : 0
      if (stuckT > 3) {
        if (!recover) return report('stuck')
        stuckT = 0; tries = tries.filter(t => clock - t < 60); tries.push(clock)
        if (tries.length > 3) return report('stuck')
        revFrom = { x: p.x, z: p.z, steer: -0.5 * (vs.steerAngle ?? 0) }; go('reverse')
      }
      offT = Math.abs(latC) > halfW + 2.5 && state === 'drive' && !detour ? offT + dt : 0
      if (Math.abs(latC) > 40 && !detour && state !== 'reverse') return report('lost the road')
      if (offT > 1.5) { if (!recover) return report('off the route'); go('rejoin') }
      out.state = state
      return out
    },
  }

  function report (why) {
    if (recover) giveUp(why)
    out.steer = 0; out.throttle = 0; out.brake = 0; out.hand = true; out.clutch = manual() ? 1 : 0; out.trouble = why; out.state = recover ? 'stopped' : state
    return out
  }

  // Pure pursuit at the point `L` meters of arc ahead of the car's projection, shifted `off` m right of travel: the
  // curvature (1/m, + = left) of the circle from `p` that leaves it along the direction `ref` (an atan2(x, z) angle) and
  // passes through that point.
  function pursue (p, ref, L, off) {
    const s1 = projS + L
    let j = idx
    while (j < path.length - 2 && path[j + 1].s < s1 && !path[j + 1].jump && !path[j + 1].uturn) j++
    const a = path[j], b = path[Math.min(j + 1, path.length - 1)]
    const sl = b.s - a.s, t = sl > 1e-6 ? clamp((s1 - a.s) / sl, 0, 1) : 0
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1
    const tx = a.x + dx * t - dz / l * off, tz = a.z + dz * t + dx / l * off
    const alpha = wrap(Math.atan2(tx - p.x, tz - p.z) - ref)
    return 2 * Math.sin(alpha) / Math.max(3, hyp(tx, tz, p.x, p.z))
  }
  const kinSteer = (p, hx, hz, L, off) => Math.atan(car.wheelbase * pursue(p, Math.atan2(hx, hz), L, off))   // no slip: the manoeuvres
  // FEAT-388 steer: the wheel angle that puts the truck on curvature κ through the bicycle model WITH slip,
  //   δ = θr + atan(L·κ) + αf
  // θr the rear axle's course off the body axis (measured: the velocity of the rear axle, v + ω × r, in the body frame;
  // −αr in a steady bend), L·κ the front axle's swing on that circle, αf the front tires' slip angle for the lateral
  // acceleration v²·κ off this truck's own tire curve (tire.js: the path-normal force over its peak, steady state). Pure
  // pursuit used to aim from the BODY axis, which in a bend points inside the rear's course by αr (~5° at 0.45 g): it
  // under-steered by 2L·αr/Ld and ran wide until the offset made it up, ~2 m at Ld 22 m. Aimed from the rear's course it
  // asks the right circle, and θr, being measured, countersteers when the rear lets go (the body yaws in, θr swings out
  // by as much, the front wheels follow where the truck is going): nothing scripts it. Below 3 m/s θr is noise: 0.
  const bR = car.wheelbase * (car.weightFront ?? 0.5)   // CG → rear axle
  const tireOk = car.pacejkaB && car.tireRelaxationLength && car.tireNominalLoad
  // The tire's peak on the surface under it (FEAT-423: loose ground has a curve of its own, tire.js tireOn): the slip angle aOpt,
  // and the path-normal peak per wheel as a share of μ·Fn (the tire's own μ is muNow's). Worked out once per surface curve.
  const peaks = new Map()
  let aOpt = 0, peakShare = 1, onP = car
  const standOn = (sf) => {
    if (!tireOk) return
    onP = tireOn(car, sf)
    let k = peaks.get(onP)
    if (!k) {
      const a = optimalSlipAngle(onP), s = Math.min(onP.tireRelaxationLength * Math.tan(a), onP.tireBreakawaySlip * onP.tireSlipVelRef)
      peaks.set(onP, k = { a, share: Math.abs(computeTireForces(0, s, car.tireNominalLoad, onP).Flat) * Math.cos(a) /
        ((car.frictionCoeff ?? 0.8) * (car.pacejkaD ?? 1) * gripLoad(car.tireNominalLoad, car)) })
    }
    aOpt = k.a; peakShare = k.share
  }
  standOn(null)
  const aRoad = aOpt   // the let-go slip angle on asphalt
  const frontSlip = (aLat) => tireOk ? Math.sign(aLat) * aOpt * turnForceStick(onP, Math.abs(aLat) / (G * muNow() * gripAt(projS) * peakShare), aOpt) : 0
  function steerFor (p, hx, hz, vF, L, off) {
    const vs = ap._vs, r = vs.angularVelocity?.y ?? 0
    const rx = p.x - bR * hx, rz = p.z - bR * hz                                     // the rear axle
    const vrx = vs.velocity.x - r * bR * hz, vrz = vs.velocity.z + r * bR * hx       // its velocity, v + ω × (−bR·f)
    const thR = vF > 3 ? clamp(wrap(Math.atan2(vrx, vrz) - Math.atan2(hx, hz)), -0.6, 0.6) : 0
    const k = pursue({ x: rx, z: rz }, Math.atan2(hx, hz) + thR, L, off)
    thRNow = thR; kNow = k
    // DEC-699, the tank slapper: the front slip goes through a 0.15 s lag. It is the steady bend's slip, but asked of
    // the pursuit's every correction it multiplied the steering's gain on them by v²·dαf/da (~4× at 30 m/s): the full
    // pace and skill swung the wheel ±0.01–0.04 rad at ~0.8 Hz, the yaw ±0.05–0.1 rad/s (the soak: 101 swings, 41 s in
    // 18 km; lagged, 11 and 4.5 s), its steady bend unchanged.
    // FEAT-388: the slip off the tire curve is the LINE's bend (kLineNow); the pursuit's correction off it goes through the
    // curve's small-slip slope. Through the curve's own inverse a correction near the limit asked the flat top of the
    // tire: 4.9 → 7.0 m/s² at 29 m/s, light over a crest, asked 0.07 → 0.19 rad of front slip, and on landing the loaded
    // front bit with it (0.56 rad/s of yaw on a 0.15 rad/s bend) and it spun (seed 1057705805, main too).
    const aL = vF * vF * kLineNow
    afF += (frontSlip(aL) + 2 * frontSlip(0.5) * vF * vF * (k - kLineNow) - afF) * Math.min(1, dtNow / 0.15)
    return thR + Math.atan(car.wheelbase * k) + afF
  }

  function driveStep (p, hx, hz, v, vF, dt) {
    // Stations on the fixed 8 m grid of the route's arc (FEAT-388: a station stays where it is as the car moves, so the
    // plan's grade and bends no longer jump as stations slide along the path), from the one behind the car out over the
    // stopping distance; the last at the route's end, a jump or a turn round (`terminal`).
    const mu = muNow(), aLat = kLat * mu * G, aBrk = kBrake * mu * G
    const H = clamp(v * v / (2 * Math.max(0.8, aBrk * 0.5)) + 40, 90, 260)
    const g0 = Math.floor(projS / GRID) - 1   // two behind the car: the bend it is in has a radius on both sides
    if (gDrop === null || gDrop > g0) gDrop = g0 - 1
    for (; gDrop < g0 - 1; gDrop++) line.delete(gDrop)
    let j = idx
    while (j > 0 && path[j].s > g0 * GRID && !path[j].jump && !path[j].uturn) j--
    let n = 0, terminal = false, jumpAhead = false, c0 = 0
    for (let g = g0; n < NS; g++) {
      const s = Math.max(g * GRID, path[j].s)
      while (j < path.length - 1 && path[j + 1].s <= s && !path[j + 1].jump && !path[j + 1].uturn) j++
      const a = path[j], b = path[j + 1]
      if (!b || b.jump || b.uturn) {   // the end of what can be driven: its last point
        terminal = !!b || ended; jumpAhead = !!b?.jump
        if (!n || a.s - ss[n - 1] > 1) { const q = path[Math.max(0, j - 1)]; station(n++, null, a.x, a.z, a.y, a.s, a.x - q.x, a.z - q.z, false, false) }
        break
      }
      const t = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1)
      station(n++, g, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t, s, b.x - a.x, b.z - a.z, !a.e || !b.e, a.mid || b.mid)
      if (s - projS > H) break
    }
    standOn(line.get(Math.floor(projS / GRID))?.sf)
    // The line (DEC-690): each station's offset relaxed toward the line of least curvature inside its corridor (relax).
    relax(n)
    // Bend speeds on the line it drives, then the backward pass with the grade in the braking budget.
    let rNear = Infinity, rRoad = Infinity   // the tightest bend within 35 m: of its line, of the road's centreline
    for (let k = 0; k < n; k++) { sv[k] = vMax; sr[k] = Infinity; skv[k] = ssn[k] = 0; scs[k] = 1 }
    for (let k = 1; k + 1 < n; k++) {
      const R = 1 / Math.max(1e-9, Math.abs(kap(sx[k - 1], sz[k - 1], sx[k], sz[k], sx[k + 1], sz[k + 1])))
      sr[k] = R
      if (ss[k] - projS < 35 && ss[k + 1] > projS) { rNear = Math.min(rNear, R); rRoad = Math.min(rRoad, 1 / Math.max(1e-9, Math.abs(kap(cx[k - 1], cz[k - 1], cx[k], cz[k], cx[k + 1], cz[k + 1])))) }
      // FEAT-390 A4: over a crest (vertical curvature κv = −y'' > 0) the tires carry m·(g − v²·κv), so the grip a bend
      // has shrinks with speed: v²/R ≤ (aLat/g)·(g − v²·κv) → v² ≤ aLat / (1/R + aLat·κv/g). A sag earns no credit.
      const d1 = Math.max(0.1, ss[k] - ss[k - 1]), d2 = Math.max(0.1, ss[k + 1] - ss[k]), aB = aLat * belief(ss[k])
      const kv = skv[k] = Math.max(0, -2 * ((sy[k + 1] - sy[k]) / d2 - (sy[k] - sy[k - 1]) / d1) / (d1 + d2))
      sv[k] = Math.min(sv[k], Math.sqrt(aB / (1 / R + aB * kv / G)))
      // the rear circle (rearIn) holding the speed through the bend: on a descent that alone is braking, g·sinθ
      const gr = clamp((sy[k + 1] - sy[k]) / d2, -0.6, 0.6), sn = gr / Math.sqrt(1 + gr * gr), cs = 1 / Math.sqrt(1 + gr * gr), bel = belief(ss[k])
      const holds = (v) => rearIn(0, sn, v * v / R, G * cs - v * v * kv, gTopOf(v, g0Of(v)), v, bel)
      if (!holds(sv[k])) { let lo = 0, hi = sv[k]; for (let i = 0; i < 12; i++) { const m = 0.5 * (lo + hi); if (holds(m)) lo = m; else hi = m } sv[k] = lo }
      if (k === 1) sv[0] = sv[1]
    }
    // The end of the road: stop 8 m short of it (room to turn round), on the same profile the speed it aims for takes
    // (vT below). FEAT-388: the plan used to stop AT the end, so its brake feed-forward braked for a point 8 m on and the
    // speed loop made up the rest late: 7.7 m/s against a 3.5 target, and it stood 3.8 m short with its turn's forward legs
    // against the end's bank until the ten legs ran out (seed 909892992, x −537, z 757)
    if (terminal) for (let k = 0; k < n; k++) sv[k] = Math.min(sv[k], Math.sqrt(2 * 0.7 * aBrk * Math.max(0, ss[n - 1] - 8 - ss[k])))
    for (let k = n - 2; k >= 0; k--) {
      const ds = Math.max(0.1, ss[k + 1] - ss[k])
      const gr = clamp((sy[k + 1] - sy[k]) / ds, -0.6, 0.6)
      const sn = gr / Math.sqrt(1 + gr * gr), cs = 1 / Math.sqrt(1 + gr * gr)
      ssn[k] = sn; scs[k] = cs
      // the friction circle (FEAT-388): braking in a bend gets what the bend's lateral load leaves, √(1 − u²) of the budget
      // at u of its lateral budget, u read at the speed v_k itself (it braked 0.6 g on top of 0.57 g into a junction's
      // R 15 m line and spun off the deck)
      const aDec = Math.max(0.3, aBrk * belief(ss[k]) * cs + G * sn)
      // (implicit in v_k: f(a), the circle's deceleration at the speed a gives, falls with a, so the fixed point lies
      // between f(full) and f(f(full)): their mean)
      // ...and the most the rear circle (rearIn) takes at that speed, in the gear that leaves it the most room (gearFor
      // then picks the lowest one that fits)
      const bel = belief(ss[k])
      const rear = (a) => {
        const v2 = sv[k + 1] * sv[k + 1] + 2 * a * ds, v = Math.sqrt(v2), ay = v2 / sr[k], gN = G * cs - v2 * skv[k], gt = gTopOf(v, g0Of(v))
        if (rearIn(a, sn, ay, gN, gt, v, bel)) return a
        let lo = 0, hi = a; for (let i = 0; i < 12; i++) { const m = 0.5 * (lo + hi); if (rearIn(m, sn, ay, gN, gt, v, bel)) lo = m; else hi = m }
        return lo
      }
      const circ = (a) => { const u = Math.min(1, (sv[k + 1] * sv[k + 1] + 2 * a * ds) / (sr[k] * aLat * bel)); return Math.min(rear(a), Math.max(0.3, aBrk * bel * cs * Math.sqrt(1 - u * u) + G * sn)) }
      const a1 = circ(aDec), aIn = 0.5 * (a1 + circ(a1))
      // sight distance: whatever the plan says, stop inside 90 m on this slope
      sv[k] = Math.min(sv[k], Math.sqrt(sv[k + 1] * sv[k + 1] + 2 * aIn * ds), Math.sqrt(2 * aDec * D.sight))
    }
    // the car stands between stations c0 and c1 (the first is behind it): v² is linear in s under a constant deceleration
    while (c0 < n - 2 && ss[c0 + 1] <= projS) c0++
    const c1 = Math.min(n - 1, c0 + 1)
    grNow = clamp((sy[c1] - sy[c0]) / Math.max(0.1, ss[c1] - ss[c0]), -0.6, 0.6)
    // ...and the speed it aims for is the plan's 0.4 s ahead (FEAT-388): the foot, the crossover to the brake and the load
    // transfer lag, so a target read at the car kept a touge 1 m/s over every falling plan (the climb's feed-forward held
    // the throttle on 0.7 m/s over): +25 % lateral load into a junction's R 15 m line, and it spun off the deck.
    const sA = projS + 0.4 * Math.max(0, vF)
    let a0 = c0; while (a0 < n - 2 && ss[a0 + 1] <= sA) a0++
    const a1 = Math.min(n - 1, a0 + 1), f01 = clamp((sA - ss[a0]) / Math.max(0.1, ss[a1] - ss[a0]), 0, 1)
    let vT = Math.sqrt(sv[a0] * sv[a0] + (sv[a1] * sv[a1] - sv[a0] * sv[a0]) * f01)
    vT = Math.min(vMax, vT)
    if (terminal) vT = Math.min(vT, Math.sqrt(2 * 0.7 * aBrk * Math.max(0, ss[n - 1] - 8 - projS)))   // stop 8 m short of the end: room to turn round
    // Pure pursuit at the line's own offset where it aims (it sets up for a bend as the point enters it and is on its line
    // by the exit). FEAT-388: the bore no longer shortens the look-ahead or caps the speed (DEC-690, portals: it was a 10 m/s
    // cap read at the car, so it braked hard IN the portal and the look-ahead halved there, a steering step).
    const Lp = lpLast = Math.min(clamp((D.look * v + 3) * (aOpt / aRoad || 1), 5, 40), Math.max(4, 0.8 * rNear))   // DEC-699: 40 m, not 22 (0.7 s at 31 m/s: twitchy). FEAT-423: a loose road's softer tire answers later, so it aims further (1.4×), or it weaves ±0.5 rad/s
    offNow = offAt(n, projS)
    // the line's own bend over the pursuit's arc, weighted as pure pursuit weighs it (Lp − s: the aim's offset is ∫∫κ)
    kLineNow = 0; { let w = 0; for (let i = Math.max(1, c0); i < n - 1 && ss[i] < projS + Lp; i++) { const q = Math.max(0, projS + Lp - ss[i]); kLineNow += q * kLine(i, n); w += q } kLineNow = w > 0 ? kLineNow / w : 0 }
    let want = steerFor(p, hx, hz, vF, Lp, offAt(n, projS + Lp))
    // Brake feed-forward, from the braking point on: the deceleration that makes every station's planned speed half a second
    // early (the pedal and the load transfer lag), (vF² − v_k²) / 2d, less what the grade
    // gives (g·sinθ uphill), as a share of full pedal's deceleration. A station inside that half second is asked to be met
    // within the next half second (d ≥ vF/2), not in 1 m: BUG-324, 0.1 m/s over a station 8 m ahead read as full pedal, and
    // the plan's station-to-station noise pulsed the brake on a straight. FEAT-388: only the stations within D.ahead s of
    // travel (+ one station; 1 s for a precise driver): the backward pass already folds every slower station further on into them at the plan's
    // full deceleration. Read to the horizon, the average deceleration to a slow bend 140 m out passed 0.45 of the budget
    // and braked a touge at ~0.4 of the pedal from there, 2–4 m/s under its plan (−50 s in 27 km against the plan).
    let ff = 0, lift = false, gFloor = 0, kNeed = -1
    {
      let aNeed = 0; kNeed = -1
      for (let k = c1; k < n && ss[k] - projS <= D.ahead * vF + GRID; k++) { const d = ss[k] - projS - 0.5 * vF; if (sv[k] < vF) { const a = (vF * vF - sv[k] * sv[k]) / (2 * Math.max(1, 0.5 * vF, d)); if (a > aNeed) { aNeed = a; kNeed = k } } }
      const gSin = G * grNow / Math.sqrt(1 + grNow * grNow)   // what the climb takes off (a descent adds)
      const aPedal = aPedalOf()
      // From the braking point, not before; and once braking, on until the plan's need falls under 0.2 of the budget
      // (BUG-324: a single 0.7 line was a bang-bang loop, the brake taking the need under it and letting go at ~2 Hz).
      // FEAT-388: on at 0.45, not 0.7: the need of a station inside the half second is floored at 2·(vF − v), so 1–2 m/s
      // over a bend's speed read 2–4 m/s², never 0.7 of a touge's 7 m/s², and it coasted into a junction's R 15 m line
      // 2.5 m/s over (the speed loop alone brakes only past −0.4 m/s, −1.5 on a 7 % climb).
      const budget = Math.max(0.3, aBrk + gSin)
      ffOn = aNeed > (ffOn ? 0.2 : 0.45) * budget
      // FEAT-388: less what the engine already pulls in the gear it is in (clutch in: not mid-shift), so the rear brakes
      // and the engine together give the plan's deceleration, not the engine's on top of it
      const dv = ap._vs?.drivetrain
      if (ffOn) ff = clamp((aNeed - gSin - engA(dv && !dv.shifting ? dv.mGear ?? 0 : 0, vF, aNeed)) / aPedal, 0, 1)
      lift = aNeed > 0.1 * budget   // something slower ahead: over the target, the foot comes off (pedals)
      // the lowest gear the rear circle takes for what it brakes for here (gearFor): its box rule never goes below it
      const aC = Math.max(aNeed, (sv[c0] * sv[c0] - sv[c1] * sv[c1]) / (2 * Math.max(0.1, ss[c1] - ss[c0])))
      gFloor = gearFor(aC, ssn[c0], vF * vF / Math.min(sr[c0], sr[c1]), G * scs[c0] - vF * vF * skv[c0], vF, belief(projS))
    }
    if (D.wander) { wander += -wander * dt / 1.5 + D.wander * Math.sqrt(2 * dt / 1.5) * gauss(); want += wander }
    if (D.react) {   // it acts on what it saw D.react seconds ago
      seen.push([clock, want, vT, ff])
      while (seen.length > 1 && seen[1][0] <= clock - D.react) seen.shift()
      want = seen[0][1]; vT = seen[0][2]; ff = seen[0][3]
    }
    // At full lock: ease off, never to a stall. FEAT-388: above 8 m/s the lock is the AI's speed-scaled envelope (vehicle.js,
    // 0.52/(1 + v/15) rad: 0.2 at 25 m/s), met at the grip limit by the front slip it asks for, not by geometry; the target
    // is then the speed whose front slip fits the bend it steers for (steerFor's δ = θr + atan(L·κ) + αf(v²·κ)), not 0.7·v,
    // which full-braked a touge from 25 m/s to 13 under a plan of 25. Where even 3 m/s does not fit, the old 0.7·v.
    if (Math.abs(want) > 0.95 * out.steerLimit) {
      const lim = 0.95 * out.steerLimit, fit = (u) => Math.abs(thRNow + Math.atan(car.wheelbase * kNow) + frontSlip(u * u * kNow)) <= lim
      if (vF < 8 || !tireOk || !fit(3)) vT = Math.min(vT, Math.max(3, 0.7 * v))
      else { let lo = 3, hi = vF; for (let i = 0; i < 10; i++) { const m = 0.5 * (lo + hi); if (fit(m)) lo = m; else hi = m } vT = Math.min(vT, lo) }
    }
    out.steer = clamp(want, -out.steerLimit, out.steerLimit)
    vTlast = vT
    pedals(vT, vF, grNow, dt, ff, lift)
    // FEAT-388: off the throttle (the engine drags) never below the gear the rear circle allows (gFloor)
    if (manual()) gearTo(vT < 0.3 && vF < 0.5 ? 1 : Math.max(wantGear(vF, ap._vs?.drivetrain?.mGear ?? 0, out.throttle), out.throttle < (car.engineBrakeFade ?? 0.1) ? gFloor : 0))
    ap.dbg = { vT, rNear, rRoad, grade: grNow, thR: thRNow, k: kNow, vC: Math.sqrt(sv[c0] * sv[c0] + (sv[c1] * sv[c1] - sv[c0] * sv[c0]) * clamp((projS - ss[c0]) / Math.max(0.1, ss[c1] - ss[c0]), 0, 1)), aP: (sv[c0] * sv[c0] - sv[c1] * sv[c1]) / (2 * Math.max(0.1, ss[c1] - ss[c0])), plan: { ss, sv, sr, skv, sd, cx, cz, n }, s: projS, ffS: kNeed >= 0 ? ss[kNeed] : null, ffV: kNeed >= 0 ? sv[kNeed] : null, thrBy, lat: Math.abs((ap._vs?.angularVelocity?.y ?? 0) * vF), aB: Math.max(0.3, aBrk * belief(projS) * scs[c0] + G * ssn[c0]), ff }
    // Stopped at the end of the road: turn round. BUG-254: the end is the last station (ss[n − 1]), not the path's last
    // point: past a jump the path runs on along the edge jumped to, and the plan stops 8 m short of the jump, outside the
    // 6 m 'route jump' check above, so the bench's driver stood there for good with nothing reported.
    if (terminal && vF < 0.6 && ss[n - 1] - projS < 25 && state === 'drive') {
      if (jumpAhead) { report('route jump'); return }
      if (!recover) { report('dead end'); return }
      go('turn')
    }
  }

  // Three-point turn: forward on full left lock, backward on full right lock, until it faces back down the road. Each leg
  // ends where the bumper reaches the deck's edge (or the road's end), or after 8 s.
  function turnStep (p, hx, hz, vF, dt) {
    const E = path[path.length - 1], B = path[Math.max(0, path.length - 4)]
    const dx = E.x - B.x, dz = E.z - B.z, l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l
    const err = Math.abs(wrap(Math.atan2(hx, hz) - Math.atan2(-ux, -uz)))
    const latOf = (x, z) => (x - E.x) * -uz + (z - E.z) * ux   // + right of travel (towards E)
    const along = (x, z) => (x - E.x) * ux + (z - E.z) * uz
    const lock = car.maxSteerAngle
    if (err < 30 * DEG && leg % 2 === 0 && vF > -0.3) {
      route.turnAround()
      for (let j = path.length - 1; j > 0; j--) if (path[j].uturn) { idx = j; break }
      ended = false; go('drive'); return
    }
    const fwd = leg % 2 === 0, sgn = fwd ? 1 : -1, bx = p.x + sgn * hx * 2.6, bz = p.z + sgn * hz * 2.6
    const edge = Math.abs(latOf(bx, bz)) > halfW - 0.4 || along(bx, bz) > 2
    if ((edge && stateT > 0.8) || stateT > 8) { leg++; stateT = 0; if (++legs > 9) { giveUp('could not turn round'); report(trouble) } return }
    // Settle at the turn of each leg before the pedal changes direction
    if (stateT < 0.5 && Math.abs(vF) > 0.3) { out.steer = fwd ? lock : -lock; out.hand = true; return }
    creep(fwd ? 1.8 : -1.5, vF, fwd ? lock : -lock, dt)
  }

  // Stuck: back up ~6 m (4 s at most) on half the opposite lock, then drive on.
  function reverseStep (p, vF, dt) {
    if (hyp(p.x, p.z, revFrom.x, revFrom.z) > 6 || stateT > 4) { out.hand = true; if (stateT > 4.6 || Math.abs(vF) < 0.2) go('drive'); return }
    creep(-1.5, vF, revFrom.steer, dt)
  }

  // Off the deck: drive back to the route 12 m ahead of the nearest point, at walking pace.
  function rejoinStep (p, hx, hz, v, vF, dt) {
    if (Math.abs(latC) < halfW - 1) { go('drive'); return }
    if (stateT > 25) { giveUp('off the road'); report(trouble); return }
    out.steer = clamp(kinSteer(p, hx, hz, 12, 0), -out.steerLimit, out.steerLimit)
    pedals(4, vF, 0, dt)
    if (manual()) gearTo(wantGear(vF, ap._vs?.drivetrain?.mGear ?? 0, out.throttle))
  }

  // The bench's off-road leg: out to `to`, back onto the route at `back`.
  function detourStep (p, hx, hz, v, vF, dt) {
    const tg = detour.leg === 0 ? detour.to : path[detour.back]
    if (hyp(tg.x, tg.z, p.x, p.z) < 12) { if (detour.leg === 0) detour.leg = 1; else { idx = detour.back; detour = null } }
    else if (clock - detour.t0 > 90) { report('detour timed out'); return }
    const alpha = wrap(Math.atan2(tg.x - p.x, tg.z - p.z) - Math.atan2(hx, hz))
    out.steer = clamp(Math.atan2(2 * car.wheelbase * Math.sin(alpha), clamp(hyp(tg.x, tg.z, p.x, p.z), 4, 15)), -out.steerLimit, out.steerLimit)
    pedals(9, vF, 0, dt)
    if (manual()) gearTo(wantGear(vF, ap._vs?.drivetrain?.mGear ?? 0, out.throttle))
  }

  return ap
}

// Self-check: `node src/autopilot.js`. A kinematic bicycle (yaw rate = v·tan(steer)/wheelbase; the brake at rest is reverse,
// as on the automatic) on (1) a 100 m ring road cut into four edges: it must hold its lane within 1.5 m, reach the ring's
// corner speed and report no trouble; (2) a 200 m dead-end street: it must stop at the end, turn round on the 10 m deck
// without leaving it, and drive back; (3) wheels that cannot turn: it must try reversing out, then report 'stuck'; (4) the
// bench's mode (deadEnd 'jump', recover false) on that street with a second one to jump to: it must stop at the jump and
// report 'route jump' (BUG-254: it stopped 8 m short, where neither the jump nor the dead-end check could see it, for good).
// INFRA-01: Windows argv[1] is C:\x\y.js, the module URL file:///C:/x/y.js
if (typeof process !== 'undefined' && process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/'))) {
  let s = 1; const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const car = { wheelbase: 2.85, maxSteerAngle: 0.52, speedSteerRef: 15, frictionCoeff: 0.8, pacejkaD: 1, roadHalfWidth: 5 }
  const sim = (edges, from, h0, T, { stuck = false, deadEnd = 'stop', recover = true, prof = {} } = {}) => {
    const route = makeRoute(edges, rng, from, { deadEnd }), ap = createAutopilot({ car, route, recover, ...prof })
    ap.locate(from)
    let x = from.x, z = from.z, h = h0, v = 0, steer = 0, maxLat = 0, maxV = 0, trouble = null, states = new Set(), maxDeck = 0, minC = Infinity, thr = 0
    for (let t = 0; t < T && !trouble; t += 1 / 60) {
      const vs = { position: { x, y: 0, z }, velocity: { x: -Math.sin(h) * v, y: 0, z: -Math.cos(h) * v }, quaternion: { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) } }
      const c = ap.step(vs, 1 / 60); trouble = c.trouble; states.add(c.state)
      steer += clamp(c.steer - steer, -2.0 / 60, 2.0 / 60)   // PAD_PARAMS.steerSlewRate
      let a = 4 * c.throttle
      if (c.brake > 0) a = v > 0.556 ? -7 * c.brake : -2.5 * c.brake
      if (c.hand) a = -Math.sign(v) * Math.min(7, Math.abs(v) * 60)
      if (!stuck) v = clamp(v + a / 60, -3, 40)
      h += v * Math.tan(steer) / car.wheelbase / 60
      x -= Math.sin(h) * v / 60; z -= Math.cos(h) * v / 60
      if (t > 8 && c.state === 'drive') { maxLat = Math.max(maxLat, Math.abs(ap.lat)); minC = Math.min(minC, ap.lat + ap.offset) }
      thr = Math.max(thr, c.throttle)
      maxDeck = Math.max(maxDeck, Math.abs(ap.lat + ap.offset))
      maxV = Math.max(maxV, v)
    }
    return { maxLat, maxV, trouble, states, km: ap.dist / 1000, maxDeck, x, z, ap, minC, thr }
  }
  const R = 100, arc = (a0) => ({ points: Array.from({ length: 53 }, (_, i) => { const a = a0 + i / 52 * Math.PI / 2; return { x: R * Math.cos(a), y: 0, z: R * Math.sin(a) } }) })
  const ring = [0, 1, 2, 3].map(k => arc(k * Math.PI / 2))
  const a = sim(ring, { x: R, z: 0, dir: { x: 0, z: 1 } }, Math.PI, 60)
  const street = [{ points: Array.from({ length: 51 }, (_, i) => ({ x: 0, y: 0, z: -4 * i })) }]
  const b = sim(street, { x: 2.5, z: -20, dir: { x: 0, z: -1 } }, 0, 120)
  const c = sim(ring, { x: R, z: 0, dir: { x: 0, z: 1 } }, Math.PI, 60, { stuck: true })
  const far = { points: Array.from({ length: 51 }, (_, i) => ({ x: 500, y: 0, z: -4 * i })) }
  const d = sim([street[0], far], { x: 0, z: -20, dir: { x: 0, z: -1 } }, 0, 60, { deadEnd: 'jump', recover: false })
  const dSeat = d.ap.resume()   // the bench's re-seat: on the street jumped to, not again at the dead end
  // (6) BUG-323: a 146° junction exit on a round pad (22 m) at the back of which both roads end: with onDeck the route
  // crosses the pad on an arc, every point of it on the deck; without, it turns at the node point.
  const legA = { points: Array.from({ length: 31 }, (_, i) => ({ x: 0, y: 0, z: -4 * i })) }   // arrives from z −120 to 0
  const hB = { x: Math.sin(146 * DEG), z: Math.cos(146 * DEG) }   // 146° from the way it arrives (+z)
  const legB = { points: Array.from({ length: 31 }, (_, i) => ({ x: hB.x * 4 * i, y: 0, z: hB.z * 4 * i })) }
  const segD = (e, x, z) => { let b = Infinity; const q = e.points; for (let i = 0; i < q.length - 1; i++) { const dx = q[i + 1].x - q[i].x, dz = q[i + 1].z - q[i].z, u = clamp(((x - q[i].x) * dx + (z - q[i].z) * dz) / (dx * dx + dz * dz), 0, 1); b = Math.min(b, Math.hypot(q[i].x + dx * u - x, q[i].z + dz * u - z)) } return b }
  const padC = { x: 0.5 * (0 + hB.x * 16), z: 0.5 * (-16 + hB.z * 16) }
  const onDeck = (x, z) => segD(legA, x, z) <= 5 || segD(legB, x, z) <= 5 || Math.hypot(x - padC.x, z - padC.z) <= 16
  const rA = makeRoute([legA, legB], rng, { x: 0, z: -100, dir: { x: 0, z: 1 } }, { onDeck }); rA.extend()
  const arcPt = rA.path.find(q => q.arcR), offDeck = rA.path.filter(q => !onDeck(q.x, q.z)).length
  const rP = makeRoute([legA, legB], rng, { x: 0, z: -100, dir: { x: 0, z: 1 } }); rP.extend()
  // BUG-352: the same turn inside ONE edge (a mission's line): crossed on the same arc, on the deck
  const rL = makeRoute([{ points: [...legA.points].reverse().concat(legB.points) }], rng, { x: 0, z: -100, dir: { x: 0, z: 1 } }, { onDeck })
  const lineOk = rL.path.find(q => q.arcR)?.arcR === arcPt?.arcR && rL.path.every(q => onDeck(q.x, q.z)) && Math.abs(rL.path.at(-1).s - rA.path.at(-1).s) < 0.1
  console.log(`the same turn as a corner of one line (BUG-352): ${lineOk ? 'the same arc' : 'WRONG'}`)
  console.log(`pad arc (BUG-323): R ${arcPt?.arcR} m, ${offDeck} route points off the deck; plain route ${rP.path.some(q => q.arcR) ? 'has an arc (wrong)' : 'turns at the node'}`)
  // (5) FEAT-388: on the ring, full pace corners faster than the default, and skill 0 holds its lane worse than skill 1
  // (same seed, same pace).
  const pr = Object.fromEntries([['default', {}], ['touge', PRESETS.touge], ['sloppy', { skill: 0 }]].map(([k, d]) =>
    [k, sim(ring, { x: R, z: 0, dir: { x: 0, z: 1 } }, Math.PI, 60, { prof: { ...d, seed: 7 } })]))
  // (7) DEC-690: a left-hand 90° bend of R 30 m between straights. The lawful driver's body stays right of the
  // centreline (≥ 0.83 m) and its foot under 0.4 + 0.6·pace; touge takes the deck (its line crosses the centreline).
  const bend = [{ points: [...Array.from({ length: 26 }, (_, i) => ({ x: 0, y: 0, z: -4 * i })),
    ...Array.from({ length: 12 }, (_, i) => { const a = (i + 1) / 12 * Math.PI / 2; return { x: -30 + 30 * Math.cos(a), y: 0, z: -100 - 30 * Math.sin(a) } }),
    ...Array.from({ length: 40 }, (_, i) => ({ x: -34 - 4 * i, y: 0, z: -130 }))] }]
  const bd = Object.fromEntries(['lawful', 'touge'].map(k => [k, sim(bend, { x: 2.5, z: -2, dir: { x: 0, z: -1 } }, 0, 22, { prof: { ...PRESETS[k], seed: 7 } })]))
  console.log(`left bend R 30: ${Object.entries(bd).map(([k, r]) => `${k} nearest the centreline ${r.minC.toFixed(2)} m, throttle ≤ ${r.thr.toFixed(2)}, trouble ${r.trouble}`).join('; ')}`)
  console.log(`profiles on the ring: ${Object.entries(pr).map(([k, r]) => `${k} top ${r.maxV.toFixed(1)} m/s, off its line ${r.maxLat.toFixed(2)} m`).join('; ')}`)
  console.log(`ring: max off its lane ${a.maxLat.toFixed(2)} m, top ${a.maxV.toFixed(1)} m/s (corner speed ${Math.sqrt(0.42 * 0.8 * G * R).toFixed(1)}), ${a.km.toFixed(2)} km, trouble ${a.trouble}`)
  console.log(`dead end: states ${[...b.states].join(' > ')}, worst off the centreline ${b.maxDeck.toFixed(2)} m, ${b.km.toFixed(2)} km, trouble ${b.trouble}`)
  console.log(`wheels locked: states ${[...c.states].join(' > ')}, trouble ${c.trouble}`)
  console.log(`jump (bench mode): ${d.km.toFixed(2)} km, stopped at z ${d.z.toFixed(1)} (street ends at z -200), trouble ${d.trouble}, re-seat at x ${dSeat.x.toFixed(0)}`)
  const ok = a.maxLat < 1.5 && a.maxV > 15 && a.maxV < 20 && !a.trouble &&
    b.states.has('turn') && b.maxDeck < 5.5 && b.km > 0.35 && !b.trouble &&
    c.states.has('reverse') && c.trouble === 'stuck' && d.trouble === 'route jump' && dSeat.x === 500 &&
    pr.touge.maxV > pr.default.maxV + 2 && pr.sloppy.maxLat > pr.default.maxLat && !pr.sloppy.trouble &&
    bd.lawful.minC > 0.83 && bd.lawful.thr <= 0.4 + 0.6 * PRESETS.lawful.pace + 1e-9 && bd.touge.minC < 0 && !bd.lawful.trouble && !bd.touge.trouble &&
    arcPt?.arcR >= 5 && offDeck === 0 && lineOk && !rP.path.some(q => q.arcR)
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1)
}
