// test/lib/autoplay-jobs.mjs — FEAT-393 stage 3 (DEC-691, DEC-685): the jobs the AI takes from the offer board, and the recorder that
// logs them. PURE: no browser, no files, no Node imports, so test/autoplay.mjs loads it in Node (the recorder) and in the page
// (pickJob, via Vite) alike. `node test/lib/autoplay-jobs.mjs` runs the self-check.

/** Knobs, not rulings. v1 takes plain deliveries only: no pickup park (fetch), no load/strap, no site, no haul stock, no paper tour. */
export const JOB = {
  // Run 2 fixes 9: fragile (its load is handed over strapped at accept: main.js, no page action) and demolition (the site stands from accept, the job
  // ends roadside like a delivery) ride the same flow. Freight, haul and fetch still need a load / strap / pickup park the harness does not drive.
  // TODO(run 3 fix 7): demolition is NOT taken (0 of 11 targets, six minutes of "Wrong way"). Taking it needs the bot to AIM: read the targets'
  // positions (noRing: true, no mark on them), drive to within throwing / ramming range, and face the truck at each one until it breaks.
  families: ['delivery', 'fragile'],
  variety: ['fragile', 'passenger'],   // a KIND (jobKind) of these not yet taken is taken first, so the readers see each played once (run 5b fix 3). Not done, the harness cannot: fetch (the park at the pickup), freight/haul (load, strap), papers (the tour), demolition (aiming). Only a kind on THIS board is preferred: never a hunt for one.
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
export const jobKind = c => c.passenger ? 'passenger' : c.family
/** Run 5j item 12: does the rule take this offer at all (family, no fetch, inside the km band)? An offer it does not take is remembered, so its giver is not seated at again. */
export const ruleOk = (c, th = JOB) => th.families.includes(c.family) && !c.fetch && c.km >= th.minKm && c.km <= th.maxKm
export function pickJob (cands, th = JOB, taken = new Set()) {
  const all = cands.filter(c => ruleOk(c, th))
  const deeds = all.some(c => !c.noDeed) ? all.filter(c => !c.noDeed) : all
  const fresh = deeds.filter(c => th.variety.includes(jobKind(c)) && !taken.has(jobKind(c)))   // run 2 fix 9
  const ok = fresh.length ? fresh : deeds
  const score = c => c.payBase != null ? c.payBase / c.km : -c.km * 1e-3
  return ok.reduce((b, c) => !b || score(c) > score(b) ? c : b, null)
}

/** Run 2 fix 10: a pick that earns no deed waits while another giver is still unread this round (`seen`: giver ids read since the last take). */
export function holdForDeed (pick, giverId, otherIds, seen) {
  if (!pick || !pick.noDeed) return false
  seen.add(giverId)
  return otherIds.some(id => !seen.has(id))
}

/** The giver to read now: the nearest of `list` ([{ id, d }]) not skipped. `skip` is a Map id → wall ms it is skipped until. */
export function pickGiver (list, skip, now) {
  return list.filter(q => !((skip.get(q.id) ?? 0) > now)).reduce((b, q) => !b || q.d < b.d ? q : b, null)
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

/** Run 4 fix 8: the fast preset goes to the FASTN-th COURIER job (family delivery), not the FASTN-th job of any kind (a fragile one broke 27 s in).
 *  → { n: the courier count after this job, fast } */
export const fastPick = (family, nCourier, fastN) => { const n = nCourier + (family === 'delivery' ? 1 : 0); return { n, fast: family === 'delivery' && n === fastN } }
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
/** Run 4 fix 11: the seat for a job's start: `aheadM` along the route (not on its first point, which can be the door's apron), facing `lookM` further on. → { x, z, h } */
export function seatOn (poly, aheadM = 10, lookM = 8) {
  const at = (from, m) => { let k = from, s = 0; while (k < poly.length - 1 && s < m) { s += Math.hypot(poly[k + 1].x - poly[k].x, poly[k + 1].z - poly[k].z); k++ } return k }
  const a = at(0, aheadM), b = at(a, lookM), A = poly[a], B = poly[b === a ? Math.min(a + 1, poly.length - 1) : b]
  return { x: A.x, z: A.z, h: Math.atan2(-(B.x - A.x), -(B.z - A.z)) }
}

/** Run 5g fix 15 (5h fix 7): the fast preset's job (the FASTN-th courier) must be a plain one (rank-time scale 1): an IMPATIENT job (lines 10 % tighter) got C twice and no B/A/S courier is on film.
 *  → the pick itself, or the best plain courier among `cands` ({ ts: thresholdScale }), or null (none: this board does not host the fast job). */
export const plainForFast = (pick, cands, nTaken, fastN, th = JOB, took = new Set()) => !pick || !fastPick(pick.family, nTaken, fastN).fast || (pick.ts ?? 1) === 1 ? pick : pickJob(cands.filter(c => (c.ts ?? 1) === 1), th, took)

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
  const fc = [c({ id: 'imp', ts: 0.9, payBase: 20 }), c({ id: 'plain', payBase: 5 })]
  const okPlain = plainForFast(fc[0], fc, 2, 3)?.id === 'plain' && plainForFast(fc[0], fc, 0, 3)?.id === 'imp' && plainForFast(fc[0], [fc[0]], 2, 3) === null && plainForFast(fc[1], fc, 2, 3)?.id === 'plain'   // run 5g fix 15: only the fast slot swaps
  const R2 = createJobsRec(); R2.take({ t: 1, id: 'x', family: 'fragile', km: 1 }); R2.take({ t: 1, id: 'y', family: 'delivery', km: 1 }); R2.done({ t: 2, id: 'x', grade: 'S' }); R2.done({ t: 2, id: 'y', grade: 'C' })
  const s2 = R2.summary(), okGrades = s2.fragileGrades.S === 1 && s2.grades.C === 1 && s2.grades.S === undefined   // run 5g fix 22
  const tk = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'fr', family: 'fragile', payBase: 5 }), c({ id: 'dm', family: 'demolition', payBase: 6 })], JOB, new Set(['fragile']))
  const tk2 = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'fr', family: 'fragile', payBase: 5 })], JOB, new Set(['fragile', 'demolition']))
  const seen = new Set(), nd = c({ noDeed: true }), h1 = holdForDeed(nd, 'g1', ['g2'], seen), h2 = holdForDeed(nd, 'g2', ['g1'], seen), h3 = holdForDeed(c({}), 'g1', ['g2'], new Set())
  const pk = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'ride', passenger: true, payBase: 5 })], JOB, new Set(['fragile'])), pk2 = pickJob([c({ id: 'p', payBase: 50 }), c({ id: 'ride', passenger: true, payBase: 5 })], JOB, new Set(['fragile', 'passenger'])), pk3 = pickJob([c({ id: 'p', payBase: 50 })], JOB, new Set())
  const ok = pk?.id === 'ride' && pk2?.id === 'p' && pk3?.id === 'p' &&   // run 5b fix 3: a ride on the board is taken once; none on it never blocks the pick; taken, it is no longer preferred
     tk?.id === 'p' &&   // run 3 fix 7: a demolition offer (even the best-paid per km) is never the pick
     tk2?.id === 'p' && h1 && !h2 && !h3 && JOB.nextGiverS < 10 && pickJob([c({ family: 'freight' })]) === null && dd?.id === 'b' && onlyNoDeed?.id === 'a' && far?.id === 'bonnie' && g1 === 'far' && g2 === 'near' && g3 === null && best?.id === 'b' && noPay?.id === 'b' && pickJob([c({ family: 'haul' })]) === null &&
    s.taken === 3 && s.delivered === 1 && s.failed === 2 && s.failWhy.expired === 1 && s.failWhy['no card'] === 1 && s.payout === 11 && s.km === 2 && s.payPerKm === 5.5 &&
    s.medianRatio === 0.83 && s.grades.A === 1 && s.board.reads === 3 && s.board.empty === 1 && s.board.nothingTakeable === 1 && ev.length === 6 && ev.filter(e => e.kind === 'fail').length === 2
  // run 4 fixes 8, 9, 11, each against its own failure mode
  const f = [['fragile', 0], ['delivery', 0], ['fragile', 1], ['delivery', 1], ['delivery', 2]].map(([fam, n]) => fastPick(fam, n, 3))
  const okFast = !f[0].fast && !f[1].fast && !f[2].fast && !f[3].fast && f[4].fast && f[4].n === 3 && !fastPick('fragile', 2, 3).fast   // the 3rd job of any kind (fragile) is not it
  const run = { onJob: true, ageMs: 1, state: 'running', mission: {} }
  const okEnd = jobEndWhy(run) === undefined && /cargo destroyed/.test(jobEndWhy({ ...run, mission: { failed: true } })) && jobEndWhy({ ...run, state: 'done', result: {} }) === null && jobEndWhy({ ...run, state: 'done', result: { expired: true } }) === 'expired' && jobEndWhy({ ...run, towed: true }) === 'towed' && jobEndWhy({ ...run, ageMs: 26 * 60000 }) !== undefined
  const poly = [{ x: 0, z: 0 }, { x: 0, z: -3 }, { x: 0, z: -12 }, { x: 0, z: -30 }, { x: 20, z: -30 }], sp = seatOn(poly)
  const okSeat = sp.z === -12 && Math.abs(sp.h) < 1e-9 && seatOn([{ x: 0, z: 0 }, { x: 5, z: 0 }]).x === 5   // 10 m on, nose along -Z (heading 0); a short line still seats
  const okRule = ruleOk(c()) && !ruleOk(c({ fetch: true })) && !ruleOk(c({ km: 12 })) && !ruleOk(c({ family: 'freight' })) && pickJob([c({ fetch: true })]) === null   // run 5j item 12
  if (!(okFast && okEnd && okSeat && okGrades && okPlain && okRule)) { console.log('FAIL', { okFast, okEnd, okSeat, okGrades, okPlain, okRule }); process.exit(1) }
  console.log(JSON.stringify({ ...s, rows: s.rows.length })); console.log(ok ? 'PASS' : 'FAIL'); process.exit(ok ? 0 : 1)
}
