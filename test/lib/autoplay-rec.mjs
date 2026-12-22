// test/lib/autoplay-rec.mjs — FEAT-390: the recorders behind test/autoplay.mjs. Pure: the harness feeds the page's 10 Hz
// samples, the run log's damage lines and the driver's trouble reports in; events come out through `emit` and the totals
// through summary(). No browser, no files: `node test/lib/autoplay-rec.mjs` runs its self-check on a synthetic drive.
//
// A sample (the page's, 10 Hz): { t: ms (wall), sim: s (the game's sim clock: every rate and speed is per SIM second, so a
// loaded machine whose sim runs slow reads the same), x, y, z, v: m/s (ground speed), vy: m/s (vertical), yaw: rad, up: the
// truck's up-axis Y (1 upright, < 0.35 on its side), gr: grade % (the nose's rise per metre of run, + uphill), st: steer as a
// share of the lock the speed allows (−1..1), th, br: pedals 0..1, w: 0 on the deck, 1 on a junction pad, 2 off the
// pavement, vl: m/s sideways (slip), ap: the driver's state ('drive', 'reverse', 'rejoin', 'turn', … or the harness's
// 'tow' / 'reseat' / 'seat' / 'chore' (FEAT-393 --needs) while it is not driving), vT: the driver's target speed m/s, rN: the tightest radius within
// 35 m ahead (m, 999 = straight) }.
//
// `w` is read at the four wheel contact points, not the truck's centre (DEC-696 item 3): the centre test read a truck
// straddling the deck edge, outer wheels still on the asphalt, as off the pavement. See wheelsOnDeck.
//
// The recorders (FEAT-390 ticket, numbered as there):
//   2 damage    the run log's damage lines (impact, rimStrike, bumpStop, puncture, lifeLost), each with WHERE it happened
//               (deck / pad / off) and a CAUSE read from the samples before it: rollover (up < 0.35), rock, debris, landing
//               (falling > 2.5 m/s in the second before), slide (> 2 m/s sideways), prop (an impact otherwise: a body), road
//               (a bump stop or rim strike on the road shape). `world: true` = on the pavement, the driver in 'drive' and
//               on the pavement for the 3 s before: no driver error, so the world is the suspect.
//   3 undrivable  stuck and the driver's other troubles (reported by the page), climb (throttle ≥ 0.9 on > 8 % with the
//               speed falling under 2 m/s), descent (brake ≥ 0.9 on < −8 % and still gaining ≥ 1.5 m/s over 2 s), tight exit
//               (on a junction pad at ≥ 98 % of the lock for 1 s), off pavement (the driver in 'drive', off the pavement 1 s).
//   5 grade     time per km above 8 / 12 / 15 % (|grade|), and the steepest sustained 200 m (by the truck's height).
//   6 workload  steering reversals per km (a swing of > REV_GAP of the lock against the last extreme, over 3 m/s), brake
//               applications per km (rising through 0.1 after ≥ 0.3 s off it: a pedal strobe, BUG-324, is one application),
//               time near the grip limit (|lateral g| ≥ 0.8 μ), lateral g histogram.
//   pace        what holds the driver's speed down, as a share of driving time: power (pinned throttle, short of its
//               target), cruise (at vMax), corner (the bend within 35 m), sight (the stop-inside-sight rule on this grade),
//               ahead (braking for something farther: a bend, a crest, a dead end). From `plan` = the driver's budgets.
//   4 surprise  the page assesses each bend on the route ahead (test/autoplay.mjs); surprise() takes the result and an
//               unfair one (> 0.5 g needed) becomes an event.
//   trail       every undrivable event carries the last 30 s of samples (TRAIL_S) as `trail` rows [t, x, z, v, st, th, br, gr, w, ap];
//               the harness moves them to trails/NNN-<kind>.json.
//   time/par    FEAT-393 (DEC-685): per STRETCH of route, the driven time over par's time for the same stretch. A stretch is
//               STRETCH_M (1 km) of route arc (`rs`, on one route `rk`), driven in one go: fixed windows because road runs
//               differ 10x in length and a ratio over a 60 m run is noise, and a fixed length makes two runs comparable.
//               A window with a tow, reseat, teleport or a new route in it is dropped. Par comes from src/par.js (the
//               game's own computePar) over the route's points ±PAR_MARGIN_M, so the reference is not a standing start
//               at the window's edge; parWindow() reads the window's time off that profile. takeStretches() hands the
//               closed windows to the harness, which prices them and returns them through parStretch(). S ≤ 0.652 (DEC-685).
// Recorder 1 (perf) and 7 (the art board) live in the harness.

import { computePar, PAR_SLACK, RANK_THRESHOLDS_DEFAULT } from '../../src/par.js'
const G = 9.81
export const STRETCH_M = 1000          // a time/par stretch: this much route arc
export const PAR_MARGIN_M = 200        // the route priced beyond the stretch each side, so par does not start/stop at its edges
const OFF_DRIVE = new Set(['tow', 'reseat', 'seat', 'stopped', 'chore'])   // not the driver driving: a window containing one is dropped

/** Par's time (s, PAR_SLACK applied: the pass standard) over route arc [a, b] from the route's points [[x, y, z, s]…] (a
 *  superset, ±PAR_MARGIN_M). The route polyline stands in for the centerline: curvature from the turn between tangents 6 m
 *  either side, grade from the points' own heights. null when the points do not cover the window. */
export function parWindow (pts, a, b) {
  if (!pts || pts.length < 3 || pts[0][3] > a + 1 || pts.at(-1)[3] < b - 1) return null
  const s0 = pts[0][3], L = pts.at(-1)[3] - s0
  const at = s => { s = Math.min(L, Math.max(0, s)) + s0; let i = 1; while (i < pts.length - 1 && pts[i][3] < s) i++
    const p = pts[i - 1], q = pts[i], k = q[3] > p[3] ? (s - p[3]) / (q[3] - p[3]) : 0; return { x: p[0] + (q[0] - p[0]) * k, y: p[1] + (q[1] - p[1]) * k, hx: q[0] - p[0], hz: q[2] - p[2] } }
  const tangentAt = s => { const { hx, hz } = at(s), l = Math.hypot(hx, hz) || 1; return { x: hx / l, z: hz / l } }
  const centerline = { length: L, tangentAt, curvatureAt: s => { const t0 = tangentAt(s - 6), t1 = tangentAt(s + 6); return Math.atan2(t0.x * t1.z - t0.z * t1.x, t0.x * t1.x + t0.z * t1.z) / 12 } }
  const par = computePar([{ centerline, gradeAt: s => at(s).y, s0: 0, s1: L }])
  // time over [a, b] off the unscaled reference profile: the same trapezoid computePar integrates, over the window's samples only
  const lo = a - s0, hi = b - s0, ds = L / (par.dist.at(-1) || 1)   // dist is 3D metres: scale to arc
  let t = 0
  for (let i = 1; i < par.dist.length; i++) {
    const x0 = par.dist[i - 1] * ds, x1 = par.dist[i] * ds
    if (x1 <= lo || x0 >= hi) continue
    const f = (Math.min(x1, hi) - Math.max(x0, lo)) / (x1 - x0)
    t += (par.dist[i] - par.dist[i - 1]) * f / Math.max(0.5, 0.5 * (par.speeds[i] + par.speeds[i - 1]))
  }
  return t * PAR_SLACK
}

const quant = (a, q) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : null }

// Recorder 1 (perf)
export const REV_GAP = 0.05          // a steering reversal: a swing of 5 % of the available lock against the last extreme
export const GRADE_BINS = [8, 12, 15]   // %
const JUMP_M = 20                      // farther than this between two 10 Hz samples is a teleport (tow, reseat), not travel
const COOL_S = 30                      // one event per kind per 30 s: a long climb is one climb
export const TRAIL_S = 30              // seconds of 10 Hz samples kept with each undrivable event
export const DEDUP_M = 25              // two surprises on one route within 25 m of arc are one site
const JUNC_M = 20                      // a bend with its apex this near a junction node is the route's own junction turn

/** FROZEN: the driver drives but its route arc has not gained `needM` in `windowS`. Rolling back and forth on a climb is not progress;
 *  a new route (the arc restarts, > 100 m back) or a pause (s = null: reseat, tow, the driver off) starts it afresh.
 *  Returns step(t ms, s m | null) → true once frozen. */
export function progressWatch ({ needM = 30, windowS = 180 } = {}) {
  let mark = null, markT = 0
  return (t, s) => {
    if (s == null) { mark = null; return false }
    if (mark === null || s < mark - 100 || s >= mark + needM) { mark = s; markT = t; return false }
    return t - markT > windowS * 1000
  }
}

/** Samples and run-log lines in the order they happened: by wall time (a sample's `t`, a line's `real`), a sample first on a tie.
 *  A line with no `real` goes last. Returns [{ s } | { l }]. */
export function interleave (samples, lines) {
  const items = [...samples.map(s => ({ t: s.t, k: 0, s })), ...lines.map(l => ({ t: l.real ?? Infinity, k: 1, l }))]
  return items.sort((a, b) => a.t - b.t || a.k - b.k)
}

const DAMAGE = new Set(['impact', 'rimStrike', 'bumpStop', 'puncture', 'lifeLost'])
export const isDamage = e => DAMAGE.has(e)

/**
 * @param o.mu    the tires' μ (frictionCoeff × pacejkaD) for the grip-limit line
 * @param o.emit  (event) => void — { t, x, z, v (km/h), rec, kind, …numbers, capture: true when a place capture is wanted }
 */
export const UNFAIR_G = 0.5

/** DEC-696 item 3: is any wheel of a truck at (x, z) heading `yaw` on the deck? `onDeck` is deckOf (src/autopilot.js): the
 *  road's own deck query, exact against the road mesh (the pad and the ribbon's edge). The centre of a truck can sit 5-8 m
 *  off the centreline at a bend or a portal with its inner wheels still on the asphalt; "off the pavement" is no wheel on it.
 *  Self-contained (no imports, no outer names): test/autoplay.mjs ships this function's source into the page. */
export function wheelsOnDeck (onDeck, x, z, yaw, halfBase, halfTrack) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw)
  for (const a of [-halfBase, halfBase]) for (const b of [-halfTrack, halfTrack]) if (onDeck(x + fx * a + fz * b, z + fz * a - fx * b)) return true
  return false
}

/** @param o.plan  { vMax, aLat, aBrk, sight } — the driver's cruise (m/s), corner and braking budgets (m/s²), sight (m) */
export function createRecorders ({ mu = 0.8, emit = () => {}, plan = null } = {}) {
  const hist = []          // the last 3 s of samples (cause, world signal)
  let last = null, m = 0, driveS = 0, moveS = 0
  const coolUntil = {}
  const counts = {}
  const gradeS = Object.fromEntries(GRADE_BINS.map(b => [b, 0]))
  let climb = [], steep = { pct: 0, x: 0, z: 0 }
  let ext = null, dir = 0, reversals = 0, brakes = 0, brakeOn = false, brakeOffT = 1, nearLimitS = 0
  const limitS = { power: 0, cruise: 0, corner: 0, sight: 0, ahead: 0 }
  const sur = { assessed: 0, unfair: 0, blind: 0, junction: 0, worstG: 0 }
  const latHist = new Array(11).fill(0)   // seconds per 0.1 g bin, the last ≥ 1.0 g
  let lockT = 0, offT = 0, slowFrom = null
  const trail = []         // the last TRAIL_S of samples, kept across teleports (what led up to a trouble)
  const sites = new Map()
  let win = null, closed = []   // the open time/par window { rk, a, t0 (sim s), x, z }, and the closed ones awaiting par
  const stretches = []          // priced: { rk, a, b, x, z, sim (s driven), par (s), ratio }  // route id → arcs (m) of the surprises already recorded on it

  const out = (s, rec, kind, nums = {}, capture = true) => {
    const k = `${rec}.${kind}`
    counts[k] = (counts[k] ?? 0) + 1
    emit({ t: s.t, x: Math.round(s.x), z: Math.round(s.z), yaw: s.yaw, km: +(m / 1000).toFixed(2), v: +(s.v * 3.6).toFixed(1), rec, kind, ...nums, capture })
  }
  const trailRows = () => trail.map(h => [h.t, h.x, h.z, h.v, h.st, h.th, h.br, h.gr, h.w, h.ap])
  const once = (s, kind, nums) => {
    if ((coolUntil[kind] ?? 0) > s.t) return
    coolUntil[kind] = s.t + COOL_S * 1000
    out(s, 'undrivable', kind, { ...nums, trail: trailRows() })
  }

  function sample (s) {
    trail.push(s); while (trail.length && s.t - trail[0].t > TRAIL_S * 1000) trail.shift()
    const dt = last ? (s.sim != null && last.sim != null ? s.sim - last.sim : (s.t - last.t) / 1000) : 0
    const ds = last ? Math.hypot(s.x - last.x, s.z - last.z) : 0
    if (!last || ds > JUMP_M || dt <= 0 || dt > 1) {   // first sample, a teleport, or a gap: restart the continuous measures
      win = null; last = s; hist.length = 0; hist.push(s); climb = [{ m, y: s.y }]; ext = null; slowFrom = null; lockT = offT = 0
      return
    }
    m += ds
    if (s.ap === 'drive') driveS += dt
    if (s.v > 0.5) moveS += dt
    hist.push(s); while (hist.length && s.t - hist[0].t > 3000) hist.shift()

    // time/par: fixed STRETCH_M windows of the route's arc, driven in one go
    if (OFF_DRIVE.has(s.ap) || s.rs == null || s.rs < 0 || (win && (win.rk !== s.rk || s.rs < win.a - 50))) win = null
    if (s.rs != null && s.rs >= 0 && !OFF_DRIVE.has(s.ap)) {
      const simT = s.sim ?? s.t / 1000
      if (!win) win = { rk: s.rk, a: s.rs, t0: simT, x: s.x, z: s.z }
      else if (s.rs - win.a >= STRETCH_M) { closed.push({ rk: win.rk, a: win.a, b: s.rs, x: win.x, z: win.z, sim: +(simT - win.t0).toFixed(1) }); win = { rk: s.rk, a: s.rs, t0: simT, x: s.x, z: s.z } }
    }

    // 5: grade
    const g = Math.abs(s.gr)
    if (s.v > 0.5) for (const b of GRADE_BINS) if (g > b) gradeS[b] += dt
    climb.push({ m, y: s.y, x: s.x, z: s.z })
    while (climb.length > 2 && m - climb[1].m >= 200) climb.shift()
    if (m - climb[0].m >= 200) {
      const pct = (s.y - climb[0].y) / (m - climb[0].m) * 100
      if (Math.abs(pct) > Math.abs(steep.pct)) steep = { pct: +pct.toFixed(1), x: Math.round(s.x), z: Math.round(s.z) }
    }

    // 6: workload (moving over 3 m/s)
    if (s.v > 3) {
      if (ext === null) ext = s.st
      else if (dir > 0 && s.st > ext) ext = s.st
      else if (dir < 0 && s.st < ext) ext = s.st
      if (dir >= 0 && s.st < ext - REV_GAP) { if (dir > 0) reversals++; dir = -1; ext = s.st }
      else if (dir <= 0 && s.st > ext + REV_GAP) { if (dir < 0) reversals++; dir = 1; ext = s.st }
      let dy = s.yaw - last.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      const lg = Math.abs(s.v * dy / dt) / G
      latHist[Math.min(10, Math.floor(lg * 10))] += dt
      if (lg >= 0.8 * mu) nearLimitS += dt
    }
    brakeOffT = s.br < 0.02 ? brakeOffT + dt : 0
    if (!brakeOn && s.br > 0.1) { brakeOn = true; brakes++ } else if (brakeOn && brakeOffT >= 0.3) brakeOn = false

    // pace: which cap the target speed sits on
    if (plan && s.ap === 'drive' && s.vT != null) {
      const gr = s.gr / 100, sn = gr / Math.sqrt(1 + gr * gr), cs = 1 / Math.sqrt(1 + gr * gr)
      const caps = { cruise: plan.vMax, corner: Math.sqrt(plan.aLat * (s.rN ?? 999)), sight: Math.sqrt(2 * Math.max(0.3, plan.aBrk * cs + G * sn) * plan.sight) }
      const [k, c] = Object.entries(caps).sort((a, b) => a[1] - b[1])[0]
      limitS[s.v < s.vT - 1.5 && s.th >= 0.9 ? 'power' : s.vT >= c - 1.5 ? k : 'ahead'] += dt
    }

    // 3: undrivable, read while the driver drives
    if (s.ap === 'drive') {
      // climb: pinned throttle on a steep grade, the speed bleeding away
      if (s.gr > 8 && s.th >= 0.9) { slowFrom ??= { t: s.t, v: s.v }; slowFrom.v = Math.max(slowFrom.v, s.v) } else slowFrom = null
      if (slowFrom && s.v < 2 && slowFrom.v > 4) once(s, 'climb', { grade: Math.round(s.gr), thr: s.th, fromKmh: +(slowFrom.v * 3.6).toFixed(0) })
      // descent: full brake downhill and still gaining
      const b2 = hist.find(h => s.t - h.t <= 2000)
      if (s.gr < -8 && s.br >= 0.9 && b2 && hist.every(h => h.t < b2.t || h.br >= 0.9) && s.v - b2.v >= 1.5) once(s, 'descent', { grade: Math.round(s.gr), gainMs: +(s.v - b2.v).toFixed(1) })
      // a junction exit tighter than the lock
      lockT = s.w === 1 && Math.abs(s.st) >= 0.98 && s.v > 1 ? lockT + dt : 0
      if (lockT >= 1) once(s, 'tightExit', { steer: +s.st.toFixed(2) })
      // off the pavement while following the road
      offT = s.w === 2 ? offT + dt : 0
      if (offT >= 1 && hist.some(h => h.w !== 2)) once(s, 'offPavement', {})
    } else { slowFrom = null; lockT = offT = 0 }
    last = s
  }

  /** One poll: its samples and its run-log lines (parsed), replayed in the order they happened, so a damage line is
   *  classified from the sample that was current when it was written, not the poll's last. */
  function feed (samples, lines) { for (const i of interleave(samples, lines)) { if (i.s) sample(i.s); else logLine(i.l) } }

  /** A run-log line (parsed). Damage lines become events; the rest are ignored here. */
  function logLine (e) {
    if (!isDamage(e.e) || !last) return
    const s = last, recent = ms => hist.filter(h => s.t - h.t <= ms)
    const dmg = Object.values(e.dmg ?? {}).reduce((a, [f, t]) => a + Math.max(0, f - t), 0)
    const rolled = Math.min(...recent(3000).map(h => h.up), s.up) < 0.35
    const cause = rolled || (e.e === 'lifeLost' && e.kind === 'rollover') ? 'rollover'
      : e.onRock || e.hit === 'rock' ? 'rock'
      : e.source === 'debris' ? 'debris'
      : e.e === 'impact' ? (recent(1000).some(h => Math.abs(h.vl) > 2) ? 'slide' : 'prop')
      : recent(1000).some(h => h.vy < -2.5) ? 'landing'
      : e.e === 'lifeLost' ? 'fatal' : 'road'
    const where = ['deck', 'pad', 'off'][s.w] ?? 'off'
    const world = s.w !== 2 && cause !== 'rollover' && recent(3000).every(h => h.w !== 2 && h.ap === 'drive')
    const nums = { where, cause, world, dmg: +dmg.toFixed(4), popped: e.popped?.length ? e.popped : undefined,
      forceN: e.forceN ?? e.peakN ?? e.hazardN ?? e.impulseNs, mph: e.mph, threshold: e.yieldN ?? e.floorN ?? e.popN ?? e.triggerMph, region: e.region, corner: e.corner,
      // owner 2026-12-16: the landing's speeds: ground speed (km/h) and the fall's peak vertical speed over the last 1 s (m/s, down < 0)
      landKmh: cause === 'landing' ? Math.round(s.v * 3.6) : undefined, landVy: cause === 'landing' ? +Math.min(...recent(1000).map(h => h.vy)).toFixed(1) : undefined }
    for (const k in nums) if (nums[k] === undefined) delete nums[k]
    out({ ...s, x: e.pos?.[0] ?? s.x, z: e.pos?.[2] ?? s.z, v: e.spd ?? s.v }, 'damage', e.e, nums)
  }

  /** Recorder 4: one bend the page assessed — { t, x, z, yaw, kind ('blind' | 'crest' | 'hairpin' | 'bend'), R, vcM (corner speed m/s),
   *  v0InvM (the speed the road before it invites, capped like the curvature rule), vRealM (the truck's own speed, its top over
   *  the last 30 s), seenM, route (id), s (arc on it, m), junc (apex within JUNC_M of a junction node) }.
   *  v0 = the lower of the two: a truck that never goes the 100 km/h cap is not surprised by what is only fast at 100.
   *  Needs the sight distance: (v0² − vc²) / 2 (seen − 1 s of reaction at v0), in g; over UNFAIR_G is unfair; seen less than
   *  5 m beyond the reaction is 'blind' (flagged, no g). A junction turn is its own kind, `junction`, never unfair. A site
   *  within DEDUP_M of arc of one already recorded on the same route is dropped. */
  function surprise (r) {
    const { t, x, z, yaw, kind, route, s: arc, junc, vcM, v0InvM, vRealM, seenM, ...rest } = r
    if (route != null && arc != null) {
      const seen = sites.get(route) ?? []
      if (seen.some(a => Math.abs(a - arc) < DEDUP_M)) return
      seen.push(arc); sites.set(route, seen)
    }
    sur.assessed++
    const v0 = Math.min(v0InvM, vRealM ?? Infinity), blind = seenM - v0 < 5
    const needG = blind ? null : (v0 * v0 - vcM * vcM) / (2 * (seenM - v0)) / G
    const nums = { ...rest, shape: kind, vcKmh: Math.round(vcM * 3.6), v0Kmh: Math.round(v0 * 3.6), v0InvKmh: Math.round(v0InvM * 3.6), seenM, needG: needG === null ? null : +needG.toFixed(2), s: arc }
    const at = { t, x, z, yaw, v: v0 }
    if (junc) { sur.junction++; out(at, 'surprise', 'junction', { ...nums, trail: trailRows() }, needG !== null && needG > UNFAIR_G); return }   // cycle 1: 171 junction events carried no evidence; now the approach trail always, a capture + shot when the turn needs > UNFAIR_G
    if (blind) { sur.blind++; out(at, 'surprise', 'blind', nums); return }   // flagged, never unfair
    sur.worstG = Math.max(sur.worstG, needG)
    if (needG <= UNFAIR_G) return
    sur.unfair++
    out(at, 'surprise', kind, nums)
  }

  /** The page's trouble report: the driver gave up (stuck, on its side, …) and what the harness did about it. */
  function trouble (r) { out({ t: r.t, x: r.x, z: r.z, v: r.v ?? 0 }, 'undrivable', /stuck/.test(r.why) ? 'stuck' : 'trouble', { why: r.why, action: r.action, trail: trailRows() }) }

  /** The closed time/par windows not yet priced; the harness gets the route's points for each and calls parStretch. */
  function takeStretches () { const c = closed; closed = []; return c }
  /** A closed window priced: par's time (s) for the same arc. */
  function parStretch (st, par) { stretches.push({ ...st, par: +par.toFixed(1), ratio: +(st.sim / par).toFixed(3) }) }

  function summary () {
    const rs = stretches.map(x => x.ratio), S = RANK_THRESHOLDS_DEFAULT.S
    const km = m / 1000, per = n => km > 0 ? +(n / km).toFixed(2) : null
    return {
      km: +km.toFixed(2), driveS: Math.round(driveS), moveS: Math.round(moveS),
      meanKmh: driveS > 0 ? +(m / driveS * 3.6).toFixed(1) : null, movingKmh: moveS > 0 ? +(m / moveS * 3.6).toFixed(1) : null,
      counts,
      timePar: rs.length ? { stretches: rs.length, stretchM: STRETCH_M, median: +quant(rs, 0.5).toFixed(3), p10: +quant(rs, 0.1).toFixed(3), p90: +quant(rs, 0.9).toFixed(3), sShare: +(rs.filter(r => r <= S).length / rs.length).toFixed(3), S } : null,
      pace: driveS > 0 ? Object.fromEntries(Object.entries(limitS).map(([k, v]) => [k, +(v / driveS * 100).toFixed(1)])) : null,
      surprises: { assessed: sur.assessed, unfair: sur.unfair, blind: sur.blind, junction: sur.junction, unfairPer10km: km > 0 ? +(sur.unfair / km * 10).toFixed(2) : null, worstG: +sur.worstG.toFixed(2) },
      grade: { sPerKm: Object.fromEntries(GRADE_BINS.map(b => [`over${b}`, per(gradeS[b])])), steepest200m: steep },
      workload: { reversalsPerKm: per(reversals), brakesPerKm: per(brakes), nearLimitS: Math.round(nearLimitS), nearLimitPct: moveS > 0 ? +(nearLimitS / moveS * 100).toFixed(2) : null,
        latG: latHist.map(x => Math.round(x)), latGBins: '0.1 g bins from 0, the last ≥ 1.0 g; seconds' },
    }
  }

  return { sample, feed, logLine, trouble, surprise, summary, trailRows, takeStretches, parStretch, stretches, get m () { return m } }
}

// ── self-check: a synthetic drive that must trip each detector once and add up its distance and grade ─────────────────
if (typeof process !== 'undefined' && process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {   // Windows too
  const ev = []
  const R = createRecorders({ emit: e => ev.push(e), plan: { vMax: 30, aLat: 4, aBrk: 3.7, sight: 90 } })
  let t = 0, x = 0, y = 0
  const base = { z: 0, vy: 0, yaw: 0, up: 1, st: 0, th: 0.3, br: 0, w: 0, vl: 0, ap: 'drive', vT: 20, rN: 999 }
  const drive = (n, f) => { for (let i = 0; i < n; i++) { t += 200; const s = { ...base, t, sim: t / 2000, x, y, ...f(i) }; x += s.v * 0.1; y += s.v * 0.1 * s.gr / 100; R.sample(s) } }
  drive(600, i => ({ v: 20, gr: 0, br: i < 40 && i % 3 === 0 ? 0.3 : 0, vT: 20, rN: i < 300 ? 100 : 999 }))   // 1.2 km flat (wall at half speed); a 0.2 s strobe = 1 application; a bend
  drive(300, i => ({ v: 20, gr: 13, st: i % 20 < 10 ? 0.2 : -0.2 }))          // 600 m at 13 %, weaving: reversals
  drive(80, i => ({ v: Math.max(1, 8 - i * 0.1), gr: 14, th: 1 }))           // a climb it cannot make
  drive(30, () => ({ v: 15, gr: 0, w: 2 }))                                   // off the pavement 3 s
  R.logLine({ e: 'bumpStop', peakN: 30000, floorN: 20000, dmg: { shockFL: [1, 0.97] } })   // on the grass: no world signal
  drive(3, () => ({ v: 25, gr: 0, vy: -4.2 }))                               // airborne, falling 4.2 m/s at 90 km/h
  R.logLine({ e: 'bumpStop', peakN: 30000, floorN: 20000, dmg: { shockFL: [1, 0.97] } })   // the landing: its speeds on the event
  drive(40, () => ({ v: 15, gr: 0 }))
  R.logLine({ e: 'impact', mph: 12, triggerMph: 5, dmg: { body: [1, 0.9] } })   // on the deck after 4 s of it: world signal
  drive(20, () => ({ v: 15, gr: 0, w: 1, st: 1 }))                            // a pad at full lock 2 s
  R.trouble({ t, x, z: 0, v: 0, why: 'stuck', action: 'reseat' })
  const sp = (o) => R.surprise({ t, x, z: 0, yaw: 0, kind: 'crest', R: 40, vcM: 10, v0InvM: 27.8, vRealM: 27.8, seenM: 60, route: 1, s: 100, ...o })
  sp({ kind: 'bend', vcM: 25, s: 100 })                    // 27.8 → 25 over 33 m: 0.33 g, fair
  sp({ s: 300 })                                           // 27.8 → 10 over 33 m: 1.1 g, unfair
  sp({ s: 310 })                                           // 10 m of arc from the one before: the same site, dropped
  sp({ s: 600, seenM: 30 })                                // seen 2 m beyond the reaction: blind
  sp({ s: 700, junc: true })                               // the route's own junction turn: its own kind, never unfair
  sp({ s: 900, vRealM: 15, vcM: 12 })                      // the same crest at the truck's 15 m/s: 0.2 g, fair (v0 = the real speed)
  sp({ s: 300, route: 2 })                                 // another route: counts again
  // interleave: a damage line written between two samples is classified from the sample before it, not the poll's last
  const iv = interleave([{ t: 3 }, { t: 1 }, { t: 2 }], [{ real: 2 }, { e: 'x' }]).map(i => i.s ? `s${i.s.t}` : `l${i.l.real ?? '-'}`).join(' ')
  const pw = progressWatch({ needM: 30, windowS: 180 }), fz = []
  for (let i = 0; i <= 40; i++) fz.push(pw(i * 10000, i % 2 ? 40 : 0))                // 400 s rolling 40 m forth and back: frozen once 180 s pass after the first +40
  const pw2 = progressWatch(), fz2 = []
  for (let i = 0; i <= 40; i++) fz2.push(pw2(i * 10000, i * 10))                      // 10 m per 10 s: never frozen
  const pw3 = progressWatch(); pw3(0, 5); pw3(100000, null)
  // time/par: a straight 3 km route driven at 20 m/s → 1 km windows; par on a flat straight is the reference cruise, so the ratio is > 0 and finite
  const R2 = createRecorders({ emit: () => {} })
  for (let i = 0; i < 1600; i++) R2.sample({ ...base, t: i * 200, sim: i * 0.2, x: i * 4, y: 0, z: 0, v: 20, gr: 0, rk: 1, rs: i * 4 })
  R2.sample({ ...base, t: 400000, sim: 400, x: 6400, y: 0, z: 0, v: 0, gr: 0, rk: 1, rs: 6400, ap: 'tow' })   // a tow closes nothing
  const sts = R2.takeStretches(), pts = Array.from({ length: 700 }, (_, i) => [i * 10, 0, 0, i * 10]).concat([])
  const pwin = parWindow(pts, 1000, 2000), pwNo = parWindow(pts, 6900, 8000)
  sts.forEach(st => R2.parStretch(st, pwin))
  const tp = R2.summary().timePar
  // wheelsOnDeck (DEC-696 item 3): the centre 5-8 m off the centreline reads off the pavement, the wheels say otherwise. A straight deck
  // |z| ≤ 5 (a portal's approach: the truck runs yawed to it), a bend of radius 40 (deck band ±5 round its centre, the truck on the outside).
  const straight = (x, z) => Math.abs(z) <= 5, bendDeck = (x, z) => Math.abs(Math.hypot(x, z) - 40) <= 5
  const hb = 1.425, ht = 0.715
  const wd = [wheelsOnDeck(straight, 0, 5.5, 0.35, hb, ht),       // centre 0.5 m past the edge, yawed 20°: a wheel still on it
    wheelsOnDeck(straight, 0, 6.2, Math.PI / 2, hb, ht),          // broadside, centre 6.2: the near wheels (z = 5.5) are off, none on the deck → off
    wheelsOnDeck(straight, 0, 7.5, 0, hb, ht),                    // clear of it: off
    wheelsOnDeck(bendDeck, 0, 45.6, Math.PI / 2, hb, ht),         // outside of the bend, centre 0.6 m past the edge, heading along it: the inner wheels on
    wheelsOnDeck(bendDeck, 0, 52, Math.PI / 2, hb, ht)]           // 7 m past the edge: off
  const wdOk = wd[0] === true && wd[1] === false && wd[2] === false && wd[3] === true && wd[4] === false
  const s = R.summary(), k = ev.map(e => e.kind)
  const tr = ev.find(e => e.kind === 'stuck').trail
  console.log(JSON.stringify(s), '\n', ev.map(e => `${e.rec}.${e.kind}${e.cause ? `(${e.cause}, ${e.where}${e.world ? ', world' : ''})` : ''}`).join(' '))
  const land = ev.find(e => e.kind === 'bumpStop' && e.cause === 'landing'), landOk = land?.landKmh === 90 && land?.landVy === -4.2 && ev.find(e => e.kind === 'impact').landKmh === undefined
  const ok = landOk && wdOk && sts.length === 6 && sts[0].sim === 50 && pwin > 20 && pwin < 120 && pwNo === null && tp.stretches === 6 && tp.median > 0.3 && tp.median < 2 && tp.sShare >= 0 && R2.takeStretches().length === 0 &&
    s.km > 1.9 && s.km < 2.1 && s.grade.sPerKm.over12 > 10 && s.grade.steepest200m.pct >= 12.9 && s.grade.steepest200m.pct <= 14 &&
    s.workload.reversalsPerKm > 5 && ['climb', 'offPavement', 'bumpStop', 'impact', 'tightExit', 'stuck'].every(x => k.includes(x)) &&
    ev.find(e => e.kind === 'bumpStop').world === false && ev.find(e => e.kind === 'impact').world === true && ev.find(e => e.kind === 'impact').cause === 'prop' &&
    !k.includes('descent') && k.filter(x => x === 'climb').length === 1 &&
    s.workload.brakesPerKm < 1 && s.pace.corner > 20 && s.surprises.assessed === 6 && s.surprises.unfair === 2 && s.surprises.blind === 1 && s.surprises.junction === 1 && k.includes('junction') && k.includes('crest') &&
    ev.filter(e => e.rec === 'surprise').length === 4 && ev.find(e => e.kind === 'junction').shape === 'crest' && Array.isArray(ev.find(e => e.kind === 'junction').trail) && ev.find(e => e.kind === 'junction').capture === true && ev.find(e => e.rec === 'surprise' && e.kind === 'crest' && e.s === 300 && e.route === undefined).needG > 1 &&
    s.surprises.worstG > 1 && ev.filter(e => e.rec === 'surprise' && e.s === 900).length === 0 &&
    iv === 's1 s2 l2 s3 l-' && fz.slice(0, 20).every(x => !x) && fz.slice(20).some(x => x) && fz2.every(x => !x) && pw3(200000, 5) === false &&
    tr.length > 140 && tr.length <= 151 && tr.at(-1)[0] - tr[0][0] <= 30000 && ev.filter(e => e.rec === 'undrivable' && e.kind === 'climb').every(e => e.trail.length > 100) && s.km > 1.9
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1)
}
