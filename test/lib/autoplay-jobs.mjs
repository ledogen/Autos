// test/lib/autoplay-jobs.mjs — FEAT-393 stage 3 (DEC-691, DEC-685): the jobs the AI takes from the offer board, and the recorder that
// logs them. PURE: no browser, no files, no Node imports, so test/autoplay.mjs loads it in Node (the recorder) and in the page
// (pickJob, via Vite) alike. `node test/lib/autoplay-jobs.mjs` runs the self-check.

/** Knobs, not rulings. No haul stock, no paper tour. */
export const JOB = {
  // Freight and fragile loads are handed over strapped at accept (main.js _loadFreight), so they ride the delivery flow. Demolition (12-22 fix 7) is driven to its site like
  // a delivery, then rammed: ramLine below bends the line through the targets, pass after pass, until the last one falls and the game settles it.
  families: ['delivery', 'fragile', 'freight', 'demolition'],
  must: ['freight', 'demolition', 'pickup'],     // 12-22 fix 7: one of each a run whenever a board offers it (three were skipped), before everything else, deed or no deed; lane H5: after the first plain job; a pickup (out, park, back) once a run only
  variety: ['fragile', 'passenger'],   // a KIND (jobKind) of these not yet taken is taken next, so the readers see each played once (run 5b fix 3). Only a kind on THIS board is preferred.
  ramPasses: 6,      // drives along a demolition site before the job is given up
  ramFromM: 150,     // m before the first target where the ram line takes over from the job's route
  minKm: 0.4,        // a shorter job pays less than the card and the park cost
  maxKm: 10,         // a longer one risks the deadline and the AI's own trouble rate on the way (FEAT-400: 6 left Bonnie's 7.05 km job untaken for 16 min)
  nextGiverS: 2,     // run 2 fix 8: after a skipped giver with another one left, that one is read at once
  retryAfterS: 120,  // wall seconds before the board is read again after a failed take or a card with nothing takeable
  skipGiverS: 1200,  // FEAT-400: a giver whose offers were all untakeable is left alone this long; the next giver is tried instead
}

/**
 * The offer to take, or null. cands: [{ idx, id, family, fetch, km, payBase, payMax, parS }] (payBase/payMax null when the card showed none).
 * Rule: takeable (family in the list, not a fetch, km inside the band), the ones that offer a deed first (noDeed: "off the books" earns none;
 * all of them when none does), then the best base pay per km; the shorter one when pay is unknown.
 */
/** Run 5b fix 3: the kind of an offer the readers count: a passenger ride is its own kind inside the delivery family. */
export const jobKind = c => c.fetch ? 'pickup' : c.passenger ? 'passenger' : c.family
/** Lane H5: a plain job: one load, one drive, a time grade. The fast driver is for these (PLAIN_KINDS), and a run's first job is one. */
const PLAIN_KINDS = ['delivery', 'fragile']
export const isPlain = c => PLAIN_KINDS.includes(jobKind(c))
/** The kinds the next job should be, for the choice of the giver: a plain one first, then each `must` not yet played. */
export const wantKind = (kind, taken) => PLAIN_KINDS.some(k => taken.has(k)) ? JOB.must.includes(kind) && !taken.has(kind) : PLAIN_KINDS.includes(kind)
/** Run 5j item 12: why the rule never takes this offer (null: it does). An offer it does not take is remembered, so its giver is not seated at again. */
export const ruleMiss = (c, th = JOB, taken = new Set()) => !th.families.includes(c.family) ? 'a kind it does not play' : c.fetch && taken.has('pickup') ? 'one pickup a run' : c.km < th.minKm ? 'too short' : c.km > th.maxKm ? 'too far' : null
export const ruleOk = (c, th = JOB, taken = new Set()) => ruleMiss(c, th, taken) === null
export function pickJob (cands, th = JOB, taken = new Set()) {
  const ok0 = cands.filter(c => ruleOk(c, th, taken)), other = ok0.filter(c => !isRepeat(c, taken)), all = other.length ? other : ok0
  const plain = PLAIN_KINDS.some(k => taken.has(k)) ? [] : all.filter(isPlain)   // lane H5: the first job is a plain one (driven fast, fastPick), so a B and a whole deed are on film early
  const must = plain.length ? [] : all.filter(c => th.must.includes(jobKind(c)) && !taken.has(jobKind(c)))   // 12-22 fix 7
  const pool = plain.length ? plain : all
  const deeds = must.length ? must : pool.some(c => !c.noDeed) ? pool.filter(c => !c.noDeed) : pool
  const fresh = deeds.filter(c => th.variety.includes(jobKind(c)) && !taken.has(jobKind(c)))   // run 2 fix 9
  const ok = fresh.length ? fresh : deeds
  const score = c => c.payBase != null ? c.payBase / c.km : -c.km * 1e-3
  return ok.reduce((b, c) => !b || score(c) > score(b) ? c : b, null)
}

/** Lane H5: a second demolition job (the same task, the same D: two readers would have quit on it). */
const isRepeat = (c, taken) => jobKind(c) === 'demolition' && taken.has('demolition')
/** Run 2 fix 10: a pick that earns no deed, or a second demolition job, waits while another giver is still unread this round (`seen`: giver ids read since the last take). */
export function holdForDeed (pick, giverId, otherIds, seen, taken = new Set(), last = false) {   // last (lane H6 fix 1): one deed short, a once-a-run kind without a deed waits too
  if (!pick || (!isRepeat(pick, taken) && (!pick.noDeed || (!last && JOB.must.includes(jobKind(pick)))))) return false
  seen.add(giverId)
  return otherIds.some(id => !seen.has(id))
}

/** The giver to read now, of `list` ([{ id, d, want }]) not skipped (`skip`: id → wall ms it is skipped until). 12-22 fix 8: one not yet visited before a visited one (always the
 *  nearest was the same two roads all hour), one that offers a kind still to play (`want`) first of those, then the nearest. */
export function pickGiver (list, skip, now, visited = new Set()) {
  const rank = q => q.first ? 3 : visited.has(q.id) ? 0 : q.want ? 2 : 1   // first (lane H6 fix 9): the run's one stop at a roadside thing (roadsideStop)
  return list.filter(q => !((skip.get(q.id) ?? 0) > now)).reduce((b, q) => !b || rank(q) > rank(b) || (rank(q) === rank(b) && q.d < b.d) ? q : b, null)
}

// ── 12-22 fix 7: the demolition drive ──
/** The driver on the ram line: on the line itself (no lane of its own). The drivers' other settings do not apply. Lane H5: 13 m/s (29 mph) on the pavement, was 9: 135 s for 11 drums. */
export const RAM_DRIVER = { vMax: 11, kLat: 0.5, kBrake: 0.4, keepRight: false }   // lane H6 fix 7: 25 mph, the whole line at 20 to 25
/** Off the pavement it slows to this (21 mph; lane H6 fix 7: it was 10 mph, and a C by 15 s). At a steady 20 mph a bank at the shoulder once popped a half-worn tire (12-22): a person takes that risk. */
export const RAM_OFF_MS = 9.5
/** Lane H5: ...and it is down to that BEFORE the wheels leave the pavement: the speed (m/s) allowed at (x, z) on a pass. off: ramLine's metres off the centreline, per point of the line. */
const RAM_EDGE_M = 4, RAM_SLOW = 2   // m off the centreline where the outer wheels reach the deck's edge (5 m, half a track 0.75); m/s2 of the light brake that sheds the speed
export function ramCap (line, off, x, z) {
  let k = 0; for (let i = 1; i < line.length; i++) if (Math.hypot(line[i].x - x, line[i].z - z) < Math.hypot(line[k].x - x, line[k].z - z)) k = i
  for (let i = k, d = 0; i < line.length && d < 60; i++) {
    if (off[i] > RAM_EDGE_M) return Math.sqrt(RAM_OFF_MS ** 2 + 2 * RAM_SLOW * Math.max(0, d - 3))   // 3 m: the front axle is ahead of the middle
    if (i + 1 < line.length) d += Math.hypot(line[i + 1].x - line[i].x, line[i + 1].z - line[i].z)
  }
  return Infinity
}
const cum = poly => { const s = [0]; for (let i = 1; i < poly.length; i++) s.push(s[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].z - poly[i - 1].z)); return s }
/** Where (x, z) sits on a line: { s: arc of the nearest point, lat: m to its right, len: the line's length }. */
export function onLine (poly, x, z) {
  const S = cum(poly); let best = { d: Infinity }
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], dx = poly[i + 1].x - a.x, dz = poly[i + 1].z - a.z, l = Math.hypot(dx, dz); if (!l) continue
    const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (l * l))), ex = x - a.x - u * dx, ez = z - a.z - u * dz, d = Math.hypot(ex, ez)
    if (d < best.d) best = { d, s: S[i] + u * l, lat: (-ex * dz + ez * dx) / l }
  }
  return { s: best.s, lat: best.lat, len: S.at(-1) }
}
const RAM = { rampM: 32, inM: 0.2, padM: 200, outM: 40 }   // m over which the line leaves the road and comes back; m short of a target's middle the truck's own middle passes (its wheels stay on the shoulder); m of line before and after
/** One pass along the site: the road's centreline `base` ([{ x, y, z }]) bent through the standing targets ([{ x, z }]), backward for dir −1. A target on the other shoulder
 *  too close after the last one aimed at (the truck cannot cross in time) is left for the next pass. → { line, off: m off the centreline per point, aimed } */
export function ramLine (base, targets, dir = 1) {
  const S = cum(base), T = targets.map(q => onLine(base, q.x, q.z)).sort((a, b) => dir * (a.s - b.s)), aim = []
  for (const q of T) { const p = aim.at(-1); if (!p || Math.sign(p.lat) === Math.sign(q.lat) || Math.abs(q.s - p.s) >= 2 * RAM.rampM) aim.push(q) }
  if (!aim.length) return { line: [], off: [], aimed: 0 }
  const lo = Math.min(...aim.map(q => q.s)) - (dir > 0 ? RAM.padM : RAM.outM), hi = Math.max(...aim.map(q => q.s)) + (dir > 0 ? RAM.outM : RAM.padM)
  const off = s => { let o = 0; for (const q of aim) { const u = Math.max(0, 1 - Math.abs(s - q.s) / RAM.rampM), v = Math.sign(q.lat) * Math.max(0, Math.abs(q.lat) - RAM.inM) * u * u * (3 - 2 * u); if (Math.abs(v) > Math.abs(o)) o = v } return o }
  const offs = [], line = base.flatMap((p, i) => {
    if (S[i] < lo || S[i] > hi) return []
    const a = base[Math.max(0, i - 1)], b = base[Math.min(base.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = off(S[i])
    offs.push(Math.abs(o)); return [{ x: p.x - (b.z - a.z) / l * o, y: p.y, z: p.z + (b.x - a.x) / l * o }]
  })
  return { line: dir > 0 ? line : line.reverse(), off: dir > 0 ? offs : offs.reverse(), aimed: aim.length }
}
/** When the next pass starts: before the first one, ramFromM short of the nearest target along the job's route; after it, at the pass's own end, or stopped within 30 m of it (the Driving AI stops up to 25 m short of a line's end, then turns round). `pos` { x, z, v }. */
export function ramDue (job, line, targets, pos, th = JOB) {
  if (!targets.length) return false
  const me = onLine(line, pos.x, pos.z)
  return job.pass ? me.s > me.len - (pos.v < 1.5 ? 30 : 15) : me.s > Math.min(...targets.map(q => onLine(line, q.x, q.z).s)) - th.ramFromM
}

/** The jobs recorder. take() when one is accepted, done() on its result card, fail() on anything else; summary() reads it back.
 *  @param o.emit (event) => void — { t, rec: 'job', kind: 'take'|'done'|'fail', … } */
export function createJobsRec ({ emit = () => {} } = {}) {
  const jobs = []   // one row per taken job: terms at accept, then the outcome
  const board = { reads: 0, empty: 0, nothingTakeable: 0 }
  const open = new Map()
  const r2 = x => Math.round(x * 100) / 100
  function read (found, takeable) { board.reads++; if (!found) board.empty++; else if (!takeable) board.nothingTakeable++ }
  /** t, id, family, poi, km, parS, payBase, payMax, rank thresholds, due (game h), money0 */
  function take (j) { const row = { ...j, outcome: null }; jobs.push(row); open.set(j.id, row); emit({ t: j.t, rec: 'job', kind: 'take', capture: false, ...j }) }
  /** The result card: { t, id, grade, elapsedS, parS, payout, tip, points, money1 } */
  function done (d) {
    const row = open.get(d.id) ?? {}; open.delete(d.id)
    Object.assign(row, { outcome: 'delivered', grade: d.grade, elapsedS: d.elapsedS, ratio: d.parS > 0 ? r2(d.elapsedS / d.parS) : null, payout: d.payout ?? 0, tip: d.tip ?? 0, points: d.points ?? 0 })
    emit({ t: d.t, rec: 'job', kind: 'done', capture: false, id: d.id, grade: d.grade, elapsedS: d.elapsedS, parS: d.parS, ratio: row.ratio, payout: row.payout, tip: row.tip, points: row.points })
  }
  /** why: expired | towed | abandoned | no route | no card | ... (id may be unknown when the take itself failed) */
  function fail (f) {
    const row = open.get(f.id); open.delete(f.id)
    if (row) Object.assign(row, { outcome: 'failed', why: f.why })
    else jobs.push({ id: f.id ?? null, outcome: 'failed', why: f.why, t: f.t })   // a take that never happened: no km, so `taken` skips it
    emit({ t: f.t, rec: 'job', kind: 'fail', capture: false, id: f.id ?? null, why: f.why })
  }
  function summary () {
    const d = jobs.filter(j => j.outcome === 'delivered'), f = jobs.filter(j => j.outcome === 'failed')
    const by = (rows, k) => rows.reduce((o, j) => { o[j[k]] = (o[j[k]] ?? 0) + 1; return o }, {})
    const sum = (rows, k) => rows.reduce((s, j) => s + (j[k] ?? 0), 0)
    const ratios = d.map(j => j.ratio).filter(x => x != null).sort((a, b) => a - b)
    return { taken: jobs.filter(j => j.id != null && j.km != null).length, delivered: d.length, failed: f.length, failWhy: by(f, 'why'), grades: by(d.filter(j => j.family !== 'fragile'), 'grade'), fragileGrades: by(d.filter(j => j.family === 'fragile'), 'grade'),   // run 5g fix 22: a courier's letter is a time, a fragile one is the cargo's condition: never one table
     
      payout: r2(sum(d, 'payout')), tips: r2(sum(d, 'tip')), km: r2(sum(d, 'km')), medianRatio: ratios.length ? ratios[Math.floor(ratios.length / 2)] : null,
      payPerKm: sum(d, 'km') > 0 ? r2(sum(d, 'payout') / sum(d, 'km')) : null, board, rows: jobs }
  }
  return { read, take, done, fail, summary }
}

/** Lane H5: the fast preset drives the first PLAIN job (courier or fragile) and every fastN-th after it (2 = alternate), the standard driver the others. Lane H6 fix 1: the fast one also
 *  takes every IMPATIENT job (rank times tighter: ts < 1) and, one deed short of the goal, every job. → { n: the plain jobs counted so far, fast } */
export const fastPick = (pick, nPlain, fastN, deeds = 0) => ({ n: nPlain + (isPlain(pick) ? 1 : 0), fast: (isPlain(pick) && nPlain % fastN === 0) || (pick.ts ?? 1) < 1 || lastDeed(deeds) })
/** Lane H6 fix 1: 5 deeds or more and the goal (6, on the HUD) not met: nothing scripted, and a plain job that gives a deed before any other. */
export const lastDeed = deeds => deeds >= 5 && deeds < 6
export const forLastDeed = (cands, deeds) => { const d = lastDeed(deeds) ? cands.filter(c => isPlain(c) && !c.noDeed) : []; return d.length ? d : cands }
/** Lane H6 fix 9: the giver of the run's one roadside stop: a stranded driver or a motorhome with a job (`roadside`) that a drive has gone by (`passed`), or, with none passed by the third job, the
 *  nearest there is. list: [{ id, d, roadside }] → id or null. */
export const roadsideStop = (list, passed, nTaken) => list.filter(q => q.roadside && (passed.has(q.id) || nTaken >= 3)).sort((a, b) => passed.has(b.id) - passed.has(a.id) || a.d - b.d)[0]?.id ?? null
/** Lane H6 fix 9: how high to throw a paper (rad) so that it comes down `dist` m away and `drop` m below the hand: the lowest arc that carries it. The hand's 16 m/s and the paper's drag are src/throw.js's
 *  (THROW_PARAMS, handed in); a player learns them from the first throw. null: out of reach. */
export function paperPitch (dist, drop, { throwSpeed, dragK }) {
  for (let deg = -20; deg <= 45; deg++) {
    const a = deg * Math.PI / 180; let x = 1.2 * Math.cos(a), y = 1.2 * Math.sin(a), vx = throwSpeed * Math.cos(a), vy = throwSpeed * Math.sin(a), top = -9
    for (let t = 0; t < 5 && (vy > 0 || y > -drop); t += 0.01) { const v = Math.hypot(vx, vy); vx -= dragK * v * vx * 0.01; vy -= (9.81 + dragK * v * vy) * 0.01; x += vx * 0.01; y += vy * 0.01; top = Math.max(top, y) }
    if (x >= dist && top > -drop) return a
  }
  return null
}
/** Lane H6 fix 9: brake now for the porch? rem: metres of road left to it, d: metres straight to it, v: m/s (a leg that comes back over itself is near its end long before it is there). */
export const porchDue = (rem, d, v) => d < 40 && rem <= v * v / 10 + v * 0.3 + 1
/** Playtest 12: the drive line past a porch (the Driving AI stops short of a line's end): the tour's own next points, up to `maxPts`, but never where it turns back over the line already drawn. A tour that comes back
 *  past the truck put it on the return pass (routeFacing and the autopilot take the nearest point): seated against the tour three times, "Wrong way", then stuck at that line's end. Under 40 m of road: straight on. */
export function pastPorch (leg, next, maxPts = 60) {
  const line = leg.slice(), n0 = leg.length
  for (const q of next.slice(1, maxPts)) {
    const a = line.at(-1), dx = q.x - a.x, dz = q.z - a.z
    if (Math.hypot(dx, dz) < 0.01) continue   // where two segments join the point is held twice
    if (line.some((p, i) => i < line.length - 1 && Math.hypot(p.x - q.x, p.z - q.z) < 8 && (line[i + 1].x - p.x) * dx + (line[i + 1].z - p.z) * dz < 0)) break
    line.push(q)
  }
  let i = line.length - 2; while (i > 0 && Math.hypot(line.at(-1).x - line[i].x, line.at(-1).z - line[i].z) < 0.01) i--
  const e = line.at(-1), b = line[i], l = Math.hypot(e.x - b.x, e.z - b.z) || 1, short = Math.max(0, 11 - (line.length - n0))
  for (let k = 1; k <= Math.min(10, short); k++) line.push({ x: e.x + (e.x - b.x) / l * 4 * k, y: e.y, z: e.z + (e.z - b.z) / l * 4 * k })
  return line.slice(n0)
}
/** Run 4 fix 9: why the job in hand ends now (null = delivered), or undefined while it runs. A destroyed/lost load ("CARGO DESTROYED · park and clean up")
 *  ends it at once: park and abandon, not four minutes of a dead job. `j`: { towed, state, result, mission, onJob, ageMs }. */
export function jobEndWhy (j) {
  if (j.towed) return 'towed'
  if (j.state === 'done') return j.result?.expired ? 'expired' : j.result?.abandoned ? 'abandoned' : null
  if (j.mission?.expired) return 'expired'
  if (j.mission?.failed) return 'cargo destroyed: parked and abandoned'
  if (!j.onJob) return undefined
  if (j.ageMs > 25 * 60000) return 'abandoned: no arrival in 25 min'
}
/** Run 4 fix 11: the seat for a job's start: `aheadM` along the route (not on its first point, which can be the door's apron), facing `lookM` further on. → { x, z, h }
 *  Lane H5: never where the route passes within 8 m the other way (it leaves and comes back over itself: the game's line then takes the first pass, and says "Wrong way"). */
export function seatOn (poly, aheadM = 10, lookM = 8) {
  const at = (from, m) => { let k = from, s = 0; while (k < poly.length - 1 && s < m) { s += Math.hypot(poly[k + 1].x - poly[k].x, poly[k + 1].z - poly[k].z); k++ } return k }
  const back = a => { const n = poly.length - 1, d = i => ({ x: poly[Math.min(i + 1, n)].x - poly[Math.min(i, n - 1)].x, z: poly[Math.min(i + 1, n)].z - poly[Math.min(i, n - 1)].z }), da = d(a)
    return poly.slice(0, at(a, 40)).some((p, i) => { const di = d(i); return Math.hypot(p.x - poly[a].x, p.z - poly[a].z) < 8 && di.x * da.x + di.z * da.z < 0 }) }
  const a0 = at(0, aheadM); let a = a0; while (a < poly.length - 2 && back(a)) a++
  if (a >= poly.length - 2) a = a0
  const b = at(a, lookM), A = poly[a], B = poly[b === a ? Math.min(a + 1, poly.length - 1) : b]
  return { x: A.x, z: A.z, h: Math.atan2(-(B.x - A.x), -(B.z - A.z)) }
}

// ── self-check ──────────────────────────────────────────────────────────────────────────────────────────────────────────
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('autoplay-jobs.mjs') && import.meta.url.endsWith('autoplay-jobs.mjs')) {
  const c = (o) => ({ idx: 0, id: 'a', family: 'delivery', fetch: false, km: 2, payBase: 10, payMax: 14, parS: 120, ...o })
  const best = pickJob([c({ id: 'a' }), c({ id: 'b', km: 1, payBase: 8 }), c({ id: 'c', family: 'haul', km: 1, payBase: 99 }), c({ id: 'd', fetch: true, km: 1, payBase: 99 }), c({ id: 'e', km: 12, payBase: 99 }), c({ id: 'f', km: 0.1, payBase: 99 })])
  const noPay = pickJob([c({ id: 'a', payBase: null, km: 3 }), c({ id: 'b', payBase: null, km: 1 })])
  // FEAT-400 fixes 4 and 5: a deed-offering job beats a richer off-the-books one; the limit is 10 km; a skipped giver passes to the next
  const dd = pickJob([c({ id: 'a', payBase: 50, noDeed: true }), c({ id: 'b', payBase: 5 })])
  const onlyNoDeed = pickJob([c({ id: 'a', payBase: 50, noDeed: true })])
  const far = pickJob([c({ id: 'bonnie', km: 7.05, payBase: 30 })])
  const sk = new Map([['near', 5000]]), gl = [{ id: 'near', d: 100 }, { id: 'far', d: 900 }]
  const g1 = pickGiver(gl, sk, 1000)?.id, g2 = pickGiver(gl, sk, 6000)?.id, g3 = pickGiver([gl[0]], sk, 1000)
  const ev = [], R = createJobsRec({ emit: e => ev.push(e) })
  R.read(false, false); R.read(true, false); R.read(true, true)
  R.take({ t: 1, id: 'j1', km: 2, parS: 120, payBase: 10 }); R.take({ t: 2, id: 'j2', km: 1, parS: 60, payBase: 8 }); R.take({ t: 3, id: 'j3', km: 3, parS: 200, payBase: 20 })
  R.done({ t: 4, id: 'j1', grade: 'A', elapsedS: 100, parS: 120, payout: 11, tip: 1, points: 5 }); R.fail({ t: 5, id: 'j2', why: 'expired' }); R.fail({ t: 6, id: null, why: 'no card' })
  const s = R.summary()
  // lane H6 fix 1: 12-23 11:45's last job (IMPATIENT, 5 deeds, the standard driver's turn) goes to the fast driver, for either reason; freight too at 5; at 6 the turns are back; at 5 a plain deed job before a richer or a once-a-run one
  const ld = [c({ id: 'fr', family: 'freight', payBase: 90 }), c({ id: 'nd', noDeed: true, payBase: 80 }), c({ id: 'deed', payBase: 3 })]
  const okLast = fastPick(c({ ts: 0.9 }), 1, 2).fast && fastPick(c(), 1, 2, 5).fast && fastPick(ld[0], 1, 2, 5.5).fast && !fastPick(c(), 1, 2, 4.5).fast && !fastPick(c(), 1, 2, 6).fast &&
    pickJob(forLastDeed(ld, 5), JOB, new Set(['delivery']))?.id === 'deed' && pickJob(forLastDeed(ld, 4), JOB, new Set(['delivery']))?.id === 'fr' && forLastDeed(ld.slice(0, 2), 5).length === 2
  // lane H6 fix 9: the roadside stop: one gone by first, else the nearest from the third job on, never a house; it outranks every giver
  const rs = [{ id: 'house', d: 1 }, { id: 'rv', d: 50, roadside: true }, { id: 'str', d: 90, roadside: true }]
  const okRoadside = roadsideStop(rs, new Set(['str']), 0) === 'str' && roadsideStop(rs, new Set(), 2) === null && roadsideStop(rs, new Set(), 3) === 'rv' && pickGiver([{ id: 'w', d: 1, want: true }, { id: 'str', d: 90, first: true }], new Map(), 0, new Set(['str'])).id === 'str'
  // ...the paper: the game's own launch (16 m/s, drag) carries it to a porch 10.5 and 15.5 m off, level, uphill and downhill; 40 m is out of reach; the brake comes in time and never on a leg's first pass
  const { THROW_PARAMS: TP } = await import('../../src/throw.js'), pp = [paperPitch(10.5, 2, TP), paperPitch(15.5, 2, TP), paperPitch(10.5, -1, TP), paperPitch(15.5, 6, TP)]
  const okPaper = pp.every(a => a !== null && a < 0.7) && pp[1] > pp[0] && pp[2] > pp[0] && pp[3] < pp[1] && paperPitch(40, 2, TP) === null && porchDue(15, 15, 12) && !porchDue(30, 30, 12) && !porchDue(5, 200, 12) && porchDue(1, 1, 0)
  const R2 = createJobsRec(); R2.take({ t: 1, id: 'x', family: 'fragile', km: 1 }); R2.take({ t: 1, id: 'y', family: 'delivery', km: 1 }); R2.done({ t: 2, id: 'x', grade: 'S' }); R2.done({ t: 2, id: 'y', grade: 'C' })
  const s2 = R2.summary(), okGrades = s2.fragileGrades.S === 1 && s2.grades.C === 1 && s2.grades.S === undefined   // run 5g fix 22
  const tk = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'fr', family: 'fragile', payBase: 5 }), c({ id: 'dm', family: 'demolition', payBase: 6 })], JOB, new Set(['fragile']))
  const tk2 = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'fr', family: 'fragile', payBase: 5 })], JOB, new Set(['fragile', 'demolition']))
  const seen = new Set(), nd = c({ noDeed: true }), h1 = holdForDeed(nd, 'g1', ['g2'], seen), h2 = holdForDeed(nd, 'g2', ['g1'], seen), h3 = holdForDeed(c({}), 'g1', ['g2'], new Set())
  const pk = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'ride', passenger: true, payBase: 5 })], JOB, new Set(['fragile'])), pk2 = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'ride', passenger: true, payBase: 5 })], JOB, new Set(['fragile', 'passenger'])), pk3 = pickJob([c({ id: 'p', payBase: 50 })], JOB, new Set())
  const ok = pk?.id === 'ride' && pk2?.id === 'p' && pk3?.id === 'p' &&   // run 5b fix 3: a ride on the board is taken once; none on it never blocks the pick; taken, it is no longer preferred
     tk?.id === 'dm' &&   // 12-22 fix 7: a demolition offer is taken once, whatever it pays
     tk2?.id === 'p' && h1 && !h2 && !h3 && JOB.nextGiverS < 10 && dd?.id === 'b' && onlyNoDeed?.id === 'a' && far?.id === 'bonnie' && g1 === 'far' && g2 === 'near' && g3 === null && best?.id === 'b' && noPay?.id === 'b' && pickJob([c({ family: 'haul' })]) === null &&
    s.taken === 3 && s.delivered === 1 && s.failed === 2 && s.failWhy.expired === 1 && s.failWhy['no card'] === 1 && s.payout === 11 && s.km === 2 && s.payPerKm === 5.5 &&
    s.medianRatio === 0.83 && s.grades.A === 1 && s.board.reads === 3 && s.board.empty === 1 && s.board.nothingTakeable === 1 && ev.length === 6 && ev.filter(e => e.kind === 'fail').length === 2
  // run 4 fixes 8, 9, 11, each against its own failure mode
  // lane H5: the plain ones go fast, standard, fast; the first one is fast; lane H6: an IMPATIENT one is always fast
  let nF = 0; const fSeq = [{ family: 'demolition' }, {}, { ts: 0.9 }, { family: 'fragile' }, { family: 'freight' }, { ts: 0.9 }, { ts: 1.1 }, { passenger: true }, { family: 'fragile' }].map(o => { const r = fastPick(c(o), nF, 2); nF = r.n; return r.fast ? 'F' : '.' }).join('')
  const okFast = fSeq === '.FFF.FF..' && nF === 6
  // lane H5: a run's first job is a plain one, the musts come after it; a pickup once a run; a second demolition job only when nothing else is there, and only after the other givers are read
  const h5 = [c({ id: 'dm', family: 'demolition', payBase: 60 }), c({ id: 'p', payBase: 5 }), c({ id: 'pu', fetch: true, payBase: 9 })], T = (...k) => new Set(k)
  const okFirst = pickJob(h5)?.id === 'p' && pickJob(h5, JOB, T('delivery'))?.id === 'dm' && pickJob(h5, JOB, T('delivery', 'demolition'))?.id === 'pu' && pickJob(h5, JOB, T('delivery', 'demolition', 'pickup'))?.id === 'p' && pickJob([h5[0]], JOB, T('demolition'))?.id === 'dm' &&
    holdForDeed(h5[0], 'g1', ['g2'], new Set(), T('demolition')) && !holdForDeed(h5[0], 'g1', [], new Set(), T('demolition')) && !holdForDeed(h5[0], 'g1', ['g2'], new Set()) && wantKind('delivery', T()) && !wantKind('demolition', T()) && wantKind('demolition', T('fragile')) && !wantKind('demolition', T('fragile', 'demolition')) &&
    ruleMiss(h5[2], JOB, T('pickup')) === 'one pickup a run' && ruleMiss(c({ km: 12 })) === 'too far' && ruleMiss(c()) === null
  const run = { onJob: true, ageMs: 1, state: 'running', mission: {} }
  const okEnd = jobEndWhy(run) === undefined && /cargo destroyed/.test(jobEndWhy({ ...run, mission: { failed: true } })) && jobEndWhy({ ...run, state: 'done', result: {} }) === null && jobEndWhy({ ...run, state: 'done', result: { expired: true } }) === 'expired' && jobEndWhy({ ...run, towed: true }) === 'towed' && jobEndWhy({ ...run, ageMs: 26 * 60000 }) !== undefined
  const poly = [{ x: 0, z: 0 }, { x: 0, z: -3 }, { x: 0, z: -12 }, { x: 0, z: -30 }, { x: 20, z: -30 }], sp = seatOn(poly)
  // lane H5: a start that runs 14 m out and comes back over itself: the seat is past the start, on the way out for good
  const oab = [...[0, 4, 8, 12, 14].map(x => ({ x, z: 0 })), ...[12, 8, 4, 0, -4, -8, -12, -16, -20, -40, -60].map(x => ({ x, z: 0.1 }))], so = seatOn(oab)
  const okBack = so.x <= -8 && so.x >= -16 && Math.abs(so.h - Math.PI / 2) < 0.1
  const okSeat = okBack && sp.z === -12 && Math.abs(sp.h) < 1e-9 && seatOn([{ x: 0, z: 0 }, { x: 5, z: 0 }]).x === 5   // 10 m on, nose along -Z (heading 0); a short line still seats
  const okRule = ruleOk(c()) && ruleOk(c({ fetch: true })) && !ruleOk(c({ fetch: true }), JOB, new Set(['pickup'])) && !ruleOk(c({ km: 12 })) && ruleOk(c({ family: 'freight' })) && ruleOk(c({ family: 'demolition' })) && !ruleOk(c({ family: 'haul' })) && pickJob([c({ fetch: true })], JOB, new Set(['pickup'])) === null   // run 5j item 12
  // 12-22 fix 7: freight and demolition once each, over a richer courier and over the deed rule; taken, the courier is back; a no-deed freight job is not held for another giver
  const mb = [c({ id: 'p', payBase: 50 }), c({ id: 'f', family: 'freight', payBase: 5, noDeed: true })]
  const okMust = pickJob(mb, JOB, new Set(['delivery']))?.id === 'f' && pickJob(mb, JOB, new Set(['freight']))?.id === 'p' && !holdForDeed(mb[1], 'g1', ['g2'], new Set())
  // 12-22 fix 8: unvisited before nearest, a wanted kind before both; all visited: the nearest
  const gv = [{ id: 'near', d: 100 }, { id: 'new', d: 900 }, { id: 'want', d: 2000, want: true }], pg = v => pickGiver(gv, new Map(), 0, new Set(v))?.id
  const okGiver = pg(['near']) === 'want' && pg(['near', 'want']) === 'new' && pg(['near', 'want', 'new']) === 'near' && pickGiver(gv, new Map([['want', 9]]), 0, new Set(['near'])).id === 'new'
  // 12-22 fix 7: the ram line passes within the truck's half width (0.8 m) of each target it aims at, never leaves the road's edge by more than the target, holds R > 15 m, starts and ends on the road;
  // the opposite shoulder 20 m on waits for the next pass; backward it runs the other way
  const rd = Array.from({ length: 251 }, (_, i) => ({ x: i * 4, y: 0, z: 0 })), tg = [{ x: 500, z: 6.25 }, { x: 502, z: 6.25 }, { x: 520, z: -6.25 }, { x: 700, z: -6.25 }]
  const f1 = ramLine(rd, tg), b1 = ramLine(rd, tg, -1), nr = (L, q) => Math.min(...L.map(p => Math.hypot(p.x - q.x, p.z - q.z)))
  const rad = f1.line.slice(1, -1).map((p, i) => { const a = f1.line[i], b = f1.line[i + 2], k = Math.abs(a.z - 2 * p.z + b.z) / 16; return k ? 1 / k : Infinity })
  const okRam = f1.aimed === 3 && nr(f1.line, tg[0]) < 0.8 && nr(f1.line, tg[3]) < 0.8 && nr(f1.line, tg[2]) > 5 && Math.max(...f1.line.map(p => Math.abs(p.z))) < 6.25 && Math.min(...rad) > 15 && f1.line[0].x === 300 && f1.line[0].z === 0 && f1.line.at(-1).x === 740 && f1.line.at(-1).z === 0 &&
    b1.line[0].x > b1.line.at(-1).x && nr(b1.line, tg[2]) < 0.8 && ramLine(rd, []).line.length === 0 && onLine(rd, 10, 3).lat === 3 && onLine(rd, 10, 3).s === 10
  const okDue = !ramDue({ pass: 0 }, rd, tg, { x: 340, z: 0 }) && ramDue({ pass: 0 }, rd, tg, { x: 360, z: 0 }) && !ramDue({ pass: 1 }, f1.line, tg, { x: 700, z: 0 }) && ramDue({ pass: 1 }, f1.line, tg, { x: 730, z: 0 }) && ramDue({ pass: 1 }, f1.line, tg, { x: 715, z: 0, v: 0.5 }) && !ramDue({ pass: 1 }, f1.line, tg, { x: 715, z: 0, v: 8 }) && !ramDue({ pass: 1 }, f1.line, [], { x: 730, z: 0 })
  // ...and the game's own driver, on src/autopilot.js's self-check bicycle, really runs the aimed targets down (the body 1.66 m wide, 4.6 m long), pass after pass until none stands, and each pass ends where ramDue sees it
  const { createAutopilot, makeRoute } = await import('../../src/autopilot.js'), car = { wheelbase: 2.85, maxSteerAngle: 0.52, speedSteerRef: 15, frictionCoeff: 0.8, pacejkaD: 1, roadHalfWidth: 5 }
  const bend = Array.from({ length: 251 }, (_, i) => ({ x: i * 4, y: 0, z: 60 * Math.sin(i * 4 / 160) }))   // R > 400 m sweeps under the bends of the line
  let vOff = 0, vOn = 0, T1 = 0   // lane H5: the fastest with the wheels off the pavement, the fastest anywhere, the seconds
  const run1 = road1 => {
    const at = (s, lat) => { let i = 0; while (onLine(road1, road1[i].x, road1[i].z).s < s) i++; const a = road1[i], b = road1[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); return { x: a.x - (b.z - a.z) / l * lat, z: a.z + (b.x - a.x) / l * lat } }
    let left = [[300, 6.25], [303, 6.25], [340, -6.25], [500, -6.25], [650, 6.25], [900, -6.25]].map(q => at(...q)), pass = 0
    for (; left.length && pass < 4; pass++) {
      const { line, off } = ramLine(road1, left, pass % 2 ? -1 : 1), A = line[0], B = line[1]
      let h = Math.atan2(-(B.x - A.x), -(B.z - A.z)), x = A.x, z = A.z, v = 0, st = 0, due = false
      const ap = createAutopilot({ car, route: makeRoute([{ points: line }], () => 0.5, { x, z, dir: { x: B.x - A.x, z: B.z - A.z } }), ...RAM_DRIVER }); ap.locate({ x, z })
      for (let t = 0; t < 240 && !(due = ramDue({ pass: 1 }, line, [{ x: 0, z: 0 }], { x, z, v }) && t > 5); t += 1 / 60) {
        const c = ap.step({ position: { x, y: 0, z }, velocity: { x: -Math.sin(h) * v, y: 0, z: -Math.cos(h) * v }, quaternion: { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) } }, 1 / 60)
        if (c.trouble) break
        const cap = ramCap(line, off, x, z); if (v > cap) { c.throttle = 0; c.brake = 0.3 }
        T1 += 1 / 60; if (off[line.reduce((b, p, i) => Math.hypot(p.x - x, p.z - z) < Math.hypot(line[b].x - x, line[b].z - z) ? i : b, 0)] > 4.5) vOff = Math.max(vOff, v); vOn = Math.max(vOn, v)
        st += Math.max(-2 / 60, Math.min(2 / 60, c.steer - st))
        v = Math.max(-3, Math.min(40, v + (c.hand ? -Math.sign(v) * Math.min(7, Math.abs(v) * 60) : c.brake > 0 ? (v > 0.556 ? -7 : -2.5) * c.brake : 4 * c.throttle) / 60))
        h += v * Math.tan(st) / car.wheelbase / 60; x -= Math.sin(h) * v / 60; z -= Math.cos(h) * v / 60
        left = left.filter(q => { const fx = -Math.sin(h), fz = -Math.cos(h), dx = q.x - x, dz = q.z - z; return !(Math.abs(dx * fx + dz * fz) < 2.3 && Math.abs(-dx * fz + dz * fx) < 0.83) })
      }
      if (!due) return 'pass ' + (pass + 1) + ' never ended'
    }
    return left.length ? left.length + ' still stand: ' + JSON.stringify(left.map(q => { const L = ramLine(road1, left).line; return { on: onLine(road1, q.x, q.z), miss: onLine(L, q.x, q.z) } })) : pass
  }
  const ram = [run1(rd), run1(bend)], okDrive = ram.every(p => p === 2) && vOff > 8 && vOff < 10.5 && vOn < 11.8
  if (!okDrive) console.log('the ram drive:', ram, { vOff, vOn, T1 })
  // playtest 12: 60 m to the porch, 35 m on, then back over the same bend 200 m past the truck: the drawn line faces the truck's way at its place (the old 60-point tail did not); a tour that goes on is kept whole
  const arc = (s0, s1, step = 4) => { const n = Math.ceil(Math.abs(s1 - s0) / step); return Array.from({ length: n + 1 }, (_, k) => { const s = s0 + (s1 - s0) * k / n; return { x: 80 * Math.sin(s / 80), y: 0, z: 80 - 80 * Math.cos(s / 80) } }) }
  const { routeFacing } = await import('./autoplay-halt.mjs'), pLeg = arc(0, 60), pBack = [...arc(60, 95), ...arc(95, -150)], pOn = arc(60, 200)
  const at0 = [1, 2, 3, 5, 6, 7, 9, 10, 11].map(s => ({ x: 80 * Math.sin(s / 80), z: 80 - 80 * Math.cos(s / 80), h: Math.atan2(-Math.cos(s / 80), -Math.sin(s / 80)) })), wrongAt = line => at0.filter(p => routeFacing(line, p.x, p.z, p.h).wrong).length
  const okPast = wrongAt(pLeg.concat(pBack.slice(1, 60))) > 0 && wrongAt(pLeg.concat(pastPorch(pLeg, pBack))) === 0 && pastPorch(pLeg, pOn).length === pOn.length - 1 && pastPorch(pLeg, []).length === 10 && pastPorch(pLeg, arc(60, 0)).length === 10
  const oks = { okPast, okDrive, okFirst, okFast, okEnd, okSeat, okGrades, okLast, okRoadside, okPaper, okRule, okMust, okGiver, okRam, okDue }
  if (Object.values(oks).some(v => !v)) { console.log('FAIL', oks); process.exit(1) }
  console.log(JSON.stringify({ ...s, rows: s.rows.length })); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1)
}
