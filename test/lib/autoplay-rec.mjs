// test/lib/autoplay-rec.mjs — FEAT-390: the recorders behind test/autoplay.mjs. Pure: the harness feeds the page's 10 Hz
// samples, the run log's damage lines and the driver's trouble reports in; events come out through `emit` and the totals
// through summary(). No browser, no files: `node test/lib/autoplay-rec.mjs` runs its self-check on a synthetic drive.
//
// A sample (the page's, 10 Hz): { t: ms (wall), sim: s (the game's sim clock: every rate and speed is per SIM second, so a
// loaded machine whose sim runs slow reads the same), x, y, z, v: m/s (ground speed), vy: m/s (vertical), yaw: rad, up: the
// truck's up-axis Y (1 upright, < 0.35 on its side), gr: grade % (the nose's rise per metre of run, + uphill), st: steer as a
// share of the lock the speed allows (−1..1), th, br: pedals 0..1, w: 0 on the deck, 1 on a junction pad, 2 off the
// pavement, vl: m/s sideways (slip), ap: the driver's state ('drive', 'reverse', 'rejoin', 'turn', … or the harness's
// 'tow' / 'reseat' / 'seat' while it is not driving), vT: the driver's target speed m/s, rN: the tightest radius within
// 35 m ahead (m, 999 = straight) }.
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
// Recorder 1 (perf) and 7 (the art board) live in the harness.

const G = 9.81
export const REV_GAP = 0.05          // a steering reversal: a swing of 5 % of the available lock against the last extreme
export const GRADE_BINS = [8, 12, 15]   // %
const JUMP_M = 20                      // farther than this between two 10 Hz samples is a teleport (tow, reseat), not travel
const COOL_S = 30                      // one event per kind per 30 s: a long climb is one climb

const DAMAGE = new Set(['impact', 'rimStrike', 'bumpStop', 'puncture', 'lifeLost'])
export const isDamage = e => DAMAGE.has(e)

/**
 * @param o.mu    the tires' μ (frictionCoeff × pacejkaD) for the grip-limit line
 * @param o.emit  (event) => void — { t, x, z, v (km/h), rec, kind, …numbers, capture: true when a place capture is wanted }
 */
export const UNFAIR_G = 0.5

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
  const sur = { assessed: 0, unfair: 0, blind: 0, worstG: 0 }
  const latHist = new Array(11).fill(0)   // seconds per 0.1 g bin, the last ≥ 1.0 g
  let lockT = 0, offT = 0, slowFrom = null

  const out = (s, rec, kind, nums = {}, capture = true) => {
    const k = `${rec}.${kind}`
    counts[k] = (counts[k] ?? 0) + 1
    emit({ t: s.t, x: Math.round(s.x), z: Math.round(s.z), yaw: s.yaw, km: +(m / 1000).toFixed(2), v: +(s.v * 3.6).toFixed(1), rec, kind, ...nums, capture })
  }
  const once = (s, kind, nums) => {
    if ((coolUntil[kind] ?? 0) > s.t) return
    coolUntil[kind] = s.t + COOL_S * 1000
    out(s, 'undrivable', kind, nums)
  }

  function sample (s) {
    const dt = last ? (s.sim != null && last.sim != null ? s.sim - last.sim : (s.t - last.t) / 1000) : 0
    const ds = last ? Math.hypot(s.x - last.x, s.z - last.z) : 0
    if (!last || ds > JUMP_M || dt <= 0 || dt > 1) {   // first sample, a teleport, or a gap: restart the continuous measures
      last = s; hist.length = 0; hist.push(s); climb = [{ m, y: s.y }]; ext = null; slowFrom = null; lockT = offT = 0
      return
    }
    m += ds
    if (s.ap === 'drive') driveS += dt
    if (s.v > 0.5) moveS += dt
    hist.push(s); while (hist.length && s.t - hist[0].t > 3000) hist.shift()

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
      forceN: e.forceN ?? e.peakN ?? e.hazardN ?? e.impulseNs, mph: e.mph, threshold: e.yieldN ?? e.floorN ?? e.popN ?? e.triggerMph, region: e.region, corner: e.corner }
    for (const k in nums) if (nums[k] === undefined) delete nums[k]
    out({ ...s, x: e.pos?.[0] ?? s.x, z: e.pos?.[2] ?? s.z, v: e.spd ?? s.v }, 'damage', e.e, nums)
  }

  /** Recorder 4: one bend the page assessed — { t, x, z, yaw, kind, R, vcKmh, v0Kmh, seenM, needG, blockedAt }. */
  function surprise (r) {
    sur.assessed++
    const { t, x, z, yaw, kind, ...nums } = r
    if (kind === 'blind') { sur.blind++; out({ t, x, z, yaw, v: (r.v0Kmh ?? 0) / 3.6 }, 'surprise', 'blind', nums); return }   // flagged, never unfair
    sur.worstG = Math.max(sur.worstG, r.needG)
    if (r.needG <= UNFAIR_G) return
    sur.unfair++
    out({ t, x, z, yaw, v: (r.v0Kmh ?? 0) / 3.6 }, 'surprise', kind, nums)
  }

  /** The page's trouble report: the driver gave up (stuck, on its side, …) and what the harness did about it. */
  function trouble (r) { out({ t: r.t, x: r.x, z: r.z, v: r.v ?? 0 }, 'undrivable', /stuck/.test(r.why) ? 'stuck' : 'trouble', { why: r.why, action: r.action }) }

  function summary () {
    const km = m / 1000, per = n => km > 0 ? +(n / km).toFixed(2) : null
    return {
      km: +km.toFixed(2), driveS: Math.round(driveS), moveS: Math.round(moveS),
      meanKmh: driveS > 0 ? +(m / driveS * 3.6).toFixed(1) : null, movingKmh: moveS > 0 ? +(m / moveS * 3.6).toFixed(1) : null,
      counts,
      pace: driveS > 0 ? Object.fromEntries(Object.entries(limitS).map(([k, v]) => [k, +(v / driveS * 100).toFixed(1)])) : null,
      surprises: { assessed: sur.assessed, unfair: sur.unfair, blind: sur.blind, unfairPer10km: km > 0 ? +(sur.unfair / km * 10).toFixed(2) : null, worstG: +sur.worstG.toFixed(2) },
      grade: { sPerKm: Object.fromEntries(GRADE_BINS.map(b => [`over${b}`, per(gradeS[b])])), steepest200m: steep },
      workload: { reversalsPerKm: per(reversals), brakesPerKm: per(brakes), nearLimitS: Math.round(nearLimitS), nearLimitPct: moveS > 0 ? +(nearLimitS / moveS * 100).toFixed(2) : null,
        latG: latHist.map(x => Math.round(x)), latGBins: '0.1 g bins from 0, the last ≥ 1.0 g; seconds' },
    }
  }

  return { sample, logLine, trouble, surprise, summary, get m () { return m } }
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
  drive(40, () => ({ v: 15, gr: 0 }))
  R.logLine({ e: 'impact', mph: 12, triggerMph: 5, dmg: { body: [1, 0.9] } })   // on the deck after 4 s of it: world signal
  drive(20, () => ({ v: 15, gr: 0, w: 1, st: 1 }))                            // a pad at full lock 2 s
  R.trouble({ t, x, z: 0, v: 0, why: 'stuck', action: 'reseat' })
  R.surprise({ t, x, z: 0, yaw: 0, kind: 'bend', needG: 0.3 }); R.surprise({ t, x, z: 0, yaw: 0, kind: 'crest', R: 40, needG: 0.7 }); R.surprise({ t, x, z: 0, yaw: 0, kind: 'blind', needG: null })
  const s = R.summary(), k = ev.map(e => e.kind)
  console.log(JSON.stringify(s), '\n', ev.map(e => `${e.rec}.${e.kind}${e.cause ? `(${e.cause}, ${e.where}${e.world ? ', world' : ''})` : ''}`).join(' '))
  const ok = s.km > 1.9 && s.km < 2.1 && s.grade.sPerKm.over12 > 10 && s.grade.steepest200m.pct >= 12.9 && s.grade.steepest200m.pct <= 14 &&
    s.workload.reversalsPerKm > 5 && ['climb', 'offPavement', 'bumpStop', 'impact', 'tightExit', 'stuck'].every(x => k.includes(x)) &&
    ev.find(e => e.kind === 'bumpStop').world === false && ev.find(e => e.kind === 'impact').world === true && ev.find(e => e.kind === 'impact').cause === 'prop' &&
    !k.includes('descent') && k.filter(x => x === 'climb').length === 1 &&
    s.workload.brakesPerKm < 1 && s.pace.corner > 20 && s.surprises.assessed === 3 && s.surprises.unfair === 1 && s.surprises.blind === 1 && s.surprises.worstG === 0.7 && k.includes('crest') && s.km > 1.9
  console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1)
}
