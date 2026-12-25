// test/economy.mjs — FEAT-53 economy spine gate (SM-2).
//
// Pins the RATIFIED performance model (DESIGN.md "The performance model", 2026-08-01) — the
// SM-INV surface of the economy, all of it headless:
//
//   1. SM-INV-4 — the payout line's anchors. [RE-CUT 2026-09-30 — see section 1: base = half the
//      max, the tip the other half, break-even is a DAY.] As written 2026-08-16: break-even (the B/C boundary,
//      0.80) = k·par·tier exactly · par (1.0) = HALF that, because par is the failing line now ·
//      zero at 1.20 · the cap, and the zero floor over degenerate inputs.
//   2. parBase ∝ par — the anti-farming property: doubling the road doubles the base, so a loop
//      of tiny jobs never beats one honest haul.
//   3. SM-INV-14 — points are 1/½/0 at B+/C/D, accrue as INTEGER halves, and neither payout nor
//      points may ever increase with time taken.
//   4. SM-INV-2 (as amended) — the difficulty ramp lives in dayTier + rank thresholds; day 1
//      deep-equals par.js's RANK_THRESHOLDS_DEFAULT, C IS par (C === 1.0) on EVERY day and never
//      tightens, S stays reachable at day 20, and economy.js imports only par.js's rankBand (so `day` cannot
//      reach computePar even by accident).
//   5. The terms lock — a job settles on the region tier/thresholds frozen at ACCEPT, not at finish.
//      FEAT-168: the day no longer moves pay (payTier = 1); dayTier is the COST curve.
//   6. SM-INV-12 — run-layer boundary: money lives in runEconomy, NOT on day.js's runState
//      (whose contract is day/sleep boundaries only).
//
// Pure node: no THREE, no worldgen, no DOM.
import {
  ECONOMY_PARAMS, dayTier, rankTable, payoutFor, pointsFor,
  runEconomy, EconomySystem, formatDeeds, deedLabel, basePay, payRange, splitPayout, bonusEarned, RANKS,
  expeditionGrade, gradePoints, EXPEDITION, econDayOf, sharesPaid, dockLines, deedsFor,
} from '../src/economy.js'
import { RANK_COLOR } from '../src/ui-colors.js'
import { gradeRun, rankBand, RANK_THRESHOLDS_DEFAULT, amountGrade, PAR_SLACK } from '../src/par.js'
import { runState } from '../src/day.js'
import { itemCost, REWARD_LIST } from '../src/offer-board.js'   // FEAT-199: the item's price, capped at the pay
import { readFileSync } from 'node:fs'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps
const cents = (v) => Math.round(v * 100) / 100
// base + tip === total in WHOLE CENTS — float dollars cannot promise exact equality (7.33 − 5.17)
const sumsTo = (base, tip, total) => Math.round((base + tip) * 100) === Math.round(total * 100)

// Pin the provisional defaults this gate asserts against (a debug-slider default drifting should
// fail loudly HERE, not silently re-tune the gate).
const P = ECONOMY_PARAMS
const AVG_PAR = 180 * PAR_SLACK / 1.15   // the average region-1 job's par: 180 s measured at slack 1.15 (section 1), 234 s at FEAT-69's
check('pinned: tier table has 30 days, tier(1) === 0.9 (DEC-662 price level)', P.dayTierTable.length === 30 && dayTier(1) === 0.9)
// DEC-364: the day renumbering (DEC-360, free will opens on day 1) moved no cost. Run-day k read as the OLD main numbering k-1.
check('DEC-364: run-day 1..8 tiers equal the pre-renumbering ones',
  [1, 2, 3, 4, 5, 6, 7, 8].every(k => dayTier(econDayOf(k)) === dayTier(k - 1)) && econDayOf(3) === 2 && dayTier(econDayOf(1)) === 0.9 && dayTier(econDayOf(2)) === 0.9)
check('pinned: baseFrac 0.5, tipZero 1.348, DEC-572 TIP_SHARE S 1 · A .88 · B .72 · C .57 · D .25',
  P.baseFrac === 0.5 && P.tipZero === 1.348 && JSON.stringify(P.TIP_SHARE) === JSON.stringify({ S: 1, A: 0.88, B: 0.72, C: 0.57, D: 0.25 }))
// FEAT-69 RANK SPREAD (owner, 2026-11-06: "S 10% more forgiving. D 30% more forgiving. interpolate between"):
// par 30 % later (PAR_SLACK 1.15 → 1.495), each line's TIME later by a share interpolated on where it sat
// between S and C, and k ÷ 1.3 so pay at each line stays put. In seconds on the average job (par 180 → 234):
// S 138.6 → 152.6 (+10 %), A 145.8 → 165.4 (+13.5 %), B 156.6 → 185.8 (+18.7 %), C 180 → 234 (+30 %).
check('pinned: PAR_SLACK 1.495 and the FEAT-69 lines S 0.652 · A 0.707 · B 0.794 · C 1', PAR_SLACK === 1.495
  && RANK_THRESHOLDS_DEFAULT.S === 0.652 && RANK_THRESHOLDS_DEFAULT.A === 0.707 && RANK_THRESHOLDS_DEFAULT.B === 0.794 && RANK_THRESHOLDS_DEFAULT.C === 1)
{
  const was = { S: 0.77, A: 0.81, B: 0.87, C: 1 }, grow = k => 1.10 + 0.20 * (was[k] - was.S) / (was.C - was.S)
  check('FEAT-69: each line\'s time on the average job moved by its interpolated share (S +10 % … C +30 %, within 0.2 %)',
    ['S', 'A', 'B', 'C'].every(k => Math.abs(RANK_THRESHOLDS_DEFAULT[k] * 234 / (was[k] * 180) / grow(k) - 1) < 0.002))
  check('FEAT-69: k ÷ 1.3 holds the average job\'s max at $10 (par 234 s)', near(P.k * 234, 10, 1e-9) && near(P.k, 10 / 180 / 1.3, 1e-12))
}
// [RE-CUT 2026-09-30, owner] The retired line's anchors are GONE, not parked: break-even is a DAY
// now (1.5 base pays), not a ratio, and the max is a hard ceiling so there is no cap to insure.
check('the retired anchors are deleted (breakEven, payoutZero, payoutCap, payoutFloor)',
  P.breakEven === undefined && P.payoutZero === undefined && P.payoutCap === undefined && P.payoutFloor === undefined)
// DEC-572: the tip steps on the job's own rank lines; tipZero is only where the D band ends.
check('tipZero is the D band\'s end: past region 1\'s C line (1.0)', P.tipZero > P.RANK_TABLE.time[0].C)

// ── 1. SM-INV-4: the payout line's anchors [RE-CUT 2026-09-30, owner] ───────────────────────────
// DEC-572 (2026-11-30): completion alone pays half the max; the tip is the other half, ONE share per rank band
// (TIP_SHARE S 100 · A 88 · B 72 · C 57 · D 25 %), 0 past tipZero. Pay is constant inside a band and steps at each line.
{
  const par = 180, tier = 1.0
  const max = P.k * par * tier, base = P.baseFrac * max
  const R1 = rankTable('time', 1)
  const frac = (r) => payoutFor(par, r, tier) / max
  const want = (sh) => P.baseFrac + (1 - P.baseFrac) * sh
  check('the max is k·par·tier, paid at the S threshold', near(payoutFor(par, R1.S, tier), max))
  check('…and it is a CEILING: a faster drive pays no more (ratio 0.5, 0, −5)',
    near(payoutFor(par, 0.5, tier), max) && near(payoutFor(par, 0, tier), max) && near(payoutFor(par, -5, tier), max))
  check('completion alone pays HALF the max (past tipZero: 1.4, 1.5, 10)',
    near(payoutFor(par, 1.4, tier), base) && near(payoutFor(par, 1.5, tier), base) && near(payoutFor(par, 10, tier), base))
  check('DEC-572: pay is CONSTANT inside each band (mid-band == both ends, to the cent)', (() => {
    const bands = [[0, R1.S, 'S'], [R1.S, R1.A, 'A'], [R1.A, R1.B, 'B'], [R1.B, R1.C, 'C'], [R1.C, P.tipZero, 'D']]
    return bands.every(([lo, hi, L]) => [lo + 1e-6 + 0.01 * (hi - lo), (lo + hi) / 2, hi].every(r => near(frac(r), want(P.TIP_SHARE[L]), 1e-9)))
  })())
  check('DEC-572: pay DROPS at each rank line and again past the D band (one second past a line costs a band)',
    [[R1.S, 'S', 'A'], [R1.A, 'A', 'B'], [R1.B, 'B', 'C'], [R1.C, 'C', 'D'], [P.tipZero, 'D', null]].every(([line, a, b]) =>
      near(frac(line), want(P.TIP_SHARE[a]), 1e-9) && near(frac(line + 1e-6), b ? want(P.TIP_SHARE[b]) : P.baseFrac, 1e-9)
      && frac(line + 1e-6) < frac(line)))
  check('tipShare bands agree with gradeRun letters at, either side of, and between every line (HUD and tip cannot disagree)', (() => {
    for (let r = 0.3; r < 1.6; r += 0.0037) if (rankBand(r, R1) !== gradeRun(r * 180, 180, R1).letter) return false
    return [R1.S, R1.A, R1.B, R1.C].every(l => rankBand(l, R1) === gradeRun(l * 180, 180, R1).letter)
  })())
  check('the tip steps on the JOB\'s thresholds: a region-3 job pays by region-3 lines', (() => {
    const t = rankTable('time', 3)
    return near(payoutFor(par, t.A, tier, t) / max, want(P.TIP_SHARE.A), 1e-9) && near(payoutFor(par, t.A + 1e-6, tier, t) / max, want(P.TIP_SHARE.B), 1e-9)
  })())
  check('an S earns the WHOLE tip in every region', (() => {
    for (let rg = 1; rg <= 6; rg++) if (!near(payoutFor(par, rankTable('time', rg).S, tier, rankTable('time', rg)), max)) return false
    return true
  })())
  check('tier multiplies linearly', near(payoutFor(par, 1.0, 2.66), 2.66 * payoutFor(par, 1.0, 1.0)))
  // THE TIP SCALES WITH THE BASE [owner, 2026-09-30: "it would not be fun for tips to lose their value
  // after the first couple days. We want to keep some pressure on to drive fast"]. Base and tip are
  // both shares of the same max, so an S tip is worth the base pay at every tier. (FEAT-168: the tier
  // is the region's alone now; the day's costs rise past it — pinned in section 1b.)
  check('the tip rides the tier exactly like the base: an S tip === the base pay, at every tier', (() => {
    for (const t of [...P.dayTierTable, 1]) {
      const b = P.baseFrac * P.k * par * t
      if (!near(payoutFor(par, 0.5, t) - b, b, 1e-9 * b + 1e-12)) return false        // whole tip === base
      if (!near(payoutFor(par, 1.0, t) - b, P.TIP_SHARE.C * b, 1e-9 * b + 1e-12)) return false   // par (a C): its band's share
    }
    return true
  })())

  // THE OWNER'S DAY-1 NUMBERS, on the AVERAGE region-1 job — par 180 s, MEASURED 2026-09-30 (mean
  // 182 s over 303 planner rolls; owner: that length is right once the commute and stops are
  // counted), × 1.3 since FEAT-69's slack = 234 s. These are the anchor k is set from; if any of them
  // moves, the currency scale has been retuned and DESIGN.md is stale. Re-measure the average before
  // touching REF.
  const REF = AVG_PAR, t1 = 1   // pay never rides the cost curve (DEC-662)
  check('day 1: a D completion pays $5', near(payoutFor(REF, 2, t1), 5, 1e-9) && near(basePay(REF, t1), 5, 1e-9))
  check('day 1: the max (an S) pays $10', near(payoutFor(REF, P.RANK_TABLE.time[0].S, t1), 10, 1e-9))
  check('day 1: a bare C at par pays $7.85 (base + the C band\'s 57 % of the tip)', near(payoutFor(REF, 1, t1), 10 * (0.5 + 0.5 * P.TIP_SHARE.C), 1e-9))
  check('day 1 break-even ($7.50 = 1.5 base pays): two poor jobs OR one excellent job clear it, one poor job does not',
    2 * payoutFor(REF, 2, t1) > 7.5 && payoutFor(REF, P.RANK_TABLE.time[0].S, t1) > 7.5 && payoutFor(REF, 2, t1) < 7.5)

  // Base + tip, as the two cards state it (owner, 2026-09-29): the offer quotes base, the result
  // answers base + tip, and they sum to the cent.
  check('basePay IS baseFrac × the max, rounded to the cent like settle', basePay(par, tier) === cents(base))
  check('splitPayout: base + tip === total at every ratio, tip ≥ 0, base === basePay', (() => {
    return [0.5, 0.77, 0.85, 1.0, 1.1, 1.23, 5].every(r => {
      const sp = splitPayout(par, r, tier)
      return sumsTo(sp.base, sp.tip, sp.total) && sp.tip >= 0 && sp.base === basePay(par, tier)
          && sp.total === cents(payoutFor(par, r, tier))
    })
  })())
  check('splitPayout on a bonus multiplier: base and total both carry payMult', (() => {
    const sp = splitPayout(par, 0.8, tier, 2)
    return sp.base === basePay(par, tier, 2) && sp.total === cents(2 * payoutFor(par, 0.8, tier))
  })())
  check('splitPayout on degenerate par: everything 0', (() => {
    const sp = splitPayout(0, 1, tier); return sp.base === 0 && sp.tip === 0 && sp.total === 0
  })())
}

// ── 1b. FEAT-168: pay is locked to the region; costs ride the day [owner, 2026-11-05] ─────────────
// "payment shouldnt scale with the day but item costs and fuel should... otherwise there is no
// incentive to hurry up and collect good deeds." The cost curve came down to 1.065^(d−1) with it, and
// the run lengthened to 10 deeds (~12 days).
{
  let day = 1
  const eco = new EconomySystem({ getDay: () => day })
  const d1 = eco.terms(); day = 7
  const d7 = eco.terms()
  check('a day-7 job quotes the same base and max as day 1 (payTier === 1)',
    d1.payTier === d7.payTier && d7.payTier === 1
      && payRange(180, d7.payTier).base === payRange(180, d1.payTier).base && payRange(180, d7.payTier).max === payRange(180, d1.payTier).max)
  check('…while costs read the day-7 tier (1.31×) through tierNow and terms().dayTier',
    eco.tierNow() === 1.31 && d7.dayTier === 1.31)
  check('the cost curve is 0.9 × 1.065^(d−1) to the cent (DEC-662): day 7 1.31, day 12 1.80, day 20 2.98',
    P.dayTierTable.every((t, i) => t === Math.round(0.9 * 1.065 ** i * 100) / 100)
      && dayTier(7) === 1.31 && dayTier(12) === 1.8 && dayTier(20) === 2.98)
  check('the camp opens at 6 good deeds (DEC-120, owner 2026-11-13)', P.campDeeds === 6)
  // The ticket's check on the curve: a day's costs are 1.5 base pays × dayTier; two average B jobs
  // (at the B line, flat pay) must still clear day 12's.
  const costs12 = 1.5 * basePay(AVG_PAR, 1) * dayTier(12), twoB = 2 * payoutFor(AVG_PAR, rankTable('time', 1).B, 1)
  check(`two B jobs ($${twoB.toFixed(2)}) clear day 12's costs ($${costs12.toFixed(2)})`, twoB > costs12)
}

// ── 2. Floors at the base, finite, never NaN ────────────────────────────────────────────────────
{
  let ok = true
  const base = ECONOMY_PARAMS.baseFrac * ECONOMY_PARAMS.k * 180 * 1.5
  for (let r = P.tipZero + 0.001; r <= 10; r += 0.1) {
    const p = payoutFor(180, r, 1.5)
    if (!(near(p, base) && isFinite(p))) ok = false
  }
  check('payout === the base pay and finite over ratio tipZero..10 (a slow job never pays less)', ok)
  check('degenerate inputs pay 0, never NaN',
    payoutFor(0, 1.0, 1) === 0 && payoutFor(180, Infinity, 1) === 0 &&
    payoutFor(180, NaN, 1) === 0 && payoutFor(NaN, 1.0, 1) === 0 && payoutFor(180, 1.0, NaN) === 0)
}

// ── 3. parBase ∝ par: the anti-tiny-job-farming property ────────────────────────────────────────
{
  let ok = true
  for (const r of [0.7, 0.9, 1.0, 1.1]) {
    if (!near(payoutFor(360, r, 1.3), 2 * payoutFor(180, r, 1.3))) ok = false
  }
  check('doubling par at fixed ratio doubles payout (no tiny-job farming)', ok)
}

// ── 4. SM-INV-14: monotonicity — progress never increases with time taken ──────────────────────
{
  let payOk = true, ptsOk = true
  for (let day = 1; day <= 12; day++) {
    const th = rankTable('time', 1), tier = dayTier(day)
    let prevPay = Infinity, prevPts = Infinity
    for (let ratio = 0.5; ratio <= 2.0; ratio += 0.01) {
      const pay = payoutFor(180, ratio, tier)
      const pts = pointsFor(gradeRun(ratio * 180, 180, th).letter)
      if (pay > prevPay + 1e-9) payOk = false
      if (pts > prevPts) ptsOk = false
      prevPay = pay; prevPts = pts
    }
  }
  check('payout non-increasing in elapsed, days 1..12', payOk)
  check('points non-increasing in elapsed, days 1..12', ptsOk)
  check('pointsFor: S/A/B → 1, C → ½, D → 0',
    pointsFor('S') === 1 && pointsFor('A') === 1 && pointsFor('B') === 1 &&
    pointsFor('C') === 0.5 && pointsFor('D') === 0)
}

// ── 5. dayTier: non-decreasing steps, clamped past the table ────────────────────────────────────
{
  let mono = true
  for (let d = 1; d < 20; d++) if (dayTier(d + 1) < dayTier(d)) mono = false
  check('dayTier non-decreasing in day', mono)
  check('dayTier clamps flat past the table (day 50 === day 30)', dayTier(50) === dayTier(30))
  check('dayTier clamps below (day 0/−3 === day 1)', dayTier(0) === dayTier(1) && dayTier(-3) === dayTier(1))
}

// ── 5b. a region-1 job's pay (5-15 dollars) ───────────────────────────────────────────────────
// The per-region pay table was deleted (QUAL-40 GAME-07, DEC-683); its targets live in git history.
{
  const B_DRIVE = 0.75   // a B on region 1's time row (A 0.707 < 0.75 <= B 0.794, FEAT-69) - the reference drive
  const start = payoutFor(AVG_PAR, B_DRIVE, 1)
  check('a region-1 job pays $5-15', start >= 5 && start <= 15, `got $${start.toFixed(2)}`)
}

// ── 6. FEAT-138: the threshold table — by type and REGION, never by day ────────────────────────
// [RE-ANCHORED 2026-08-16] C sits exactly ON 1.0: par is the C/D boundary. [2026-10-21, FEAT-138] The
// day ramp retired; thresholds step by region (design-amendments-2026-10-21-mission-recut.md §11b).
{
  const T = P.RANK_TABLE
  const rows = [...T.time, ...T.haul.firewood, ...T.freight]
  check('time rows ordered S<A<B<C (lower is better)', T.time.every(t => t.S < t.A && t.A < t.B && t.B < t.C))
  check('count, kg and health rows ordered S>A>B>C (higher is better)',
    [...T.haul.firewood, ...T.freight].every(t => t.S > t.A && t.A > t.B && t.B > t.C))
  check('C IS par (=== 1.0) in EVERY region — the pass line never moves', T.time.every(t => t.C === 1.0))
  check('region 1 time deep-equals par.js RANK_THRESHOLDS_DEFAULT',
    ['S', 'A', 'B', 'C'].every(k => rankTable('time', 1)[k] === RANK_THRESHOLDS_DEFAULT[k]))
  check('gradeRun default arg IS region 1 (3-arg === 2-arg)',
    gradeRun(170, 180).letter === gradeRun(170, 180, rankTable('time', 1)).letter)
  // Haul S is MEASURED (test/measure-haul-brim.mjs, 2026-10-22: a brimming stock bed = 25); A/B/C
  // are 85/70/55 % of it rounded UP (owner, 2026-10-21 §12.1).
  check('haul firewood: S 25 (measured), A/B/C = ceil(85/70/55 % of S) in every region',
    T.haul.firewood.every(t => t.S === 25 && t.A === Math.ceil(0.85 * t.S) && t.B === Math.ceil(0.70 * t.S) && t.C === Math.ceil(0.55 * t.S)),
    JSON.stringify(T.haul.firewood[0]))
  check('freight R1 (PROVISIONAL): 712 / 570 / 300 / 0 kg — S/A at 125/100 % of the 570 kg rating, B an even 300 (FEAT-69), C at ZERO so every load earns at least ½ a deed (R-18)',
    ['S', 'A', 'B', 'C'].every((k, i) => rankTable('freight', 1)[k] === [712, 570, 300, 0][i]))
  check('the table lookup clamps (region 0 → 1, region 9 → the last row)',
    rankTable('time', 0) === T.time[0] && rankTable('freight', 9) === T.freight[T.freight.length - 1]
      && rankTable('haul', 1.7, 'firewood') === T.haul.firewood[0])
  check('every row has all four letters, finite', rows.every(t => ['S', 'A', 'B', 'C'].every(k => isFinite(t[k]))))
  // NOTHING READS THE DAY FOR A LETTER: the same region accepted on day 1 and day 20 gets identical
  // thresholds. (The day still moves dayTier — that is the cost treadmill, not difficulty or pay.)
  let day = 1
  const eco = new EconomySystem({ getDay: () => day })
  const early = eco.terms(); day = 20
  const late = eco.terms()
  check('terms(): day 1 and day 20 freeze the SAME thresholds in one region',
    ['S', 'A', 'B', 'C'].every(k => early.thresholds[k] === late.thresholds[k]) && early.dayTier !== late.dayTier)
  // S MUST STAY REACHABLE. The best HONEST drive in runs-v2/ is ratio 0.740 [2026-09-07; 0003, later
  // archived to runs-v2/pre-feat80-grip/; the best new-grip drive, 0019, is also 0.740]. A 0.668 run
  // skipped 471 m of its route and must not certify a threshold. Keep every region's S at or above it.
  // Those ratios were against par at PAR_SLACK 1.15; FEAT-69's 1.495 puts the same drive at 0.569.
  const honest = 0.740 * 1.15 / PAR_SLACK
  check(`S is reachable in every region (threshold ≥ the best HONEST recorded drive, ${honest.toFixed(3)} at today's slack)`,
    T.time.every(t => t.S >= honest))
}

// ── 7. Points accrue as exact integer halves ────────────────────────────────────────────────────
{
  const eco = new EconomySystem({ getDay: () => 1 })
  eco.start()
  // ratio 0.95 IS a C under the re-cut bands (B 0.794 < 0.95 ≤ C 1.00). It used to read 1.1, which
  // is now a D — the fixture would have been quietly self-contradictory.
  for (let i = 0; i < 20; i++) eco.settle({ par: 180, ratio: 0.95, letter: 'C' }, { terms: eco.terms() })
  check('20 C-grades === exactly 10.0 points (integer halves, no float drift)', eco.points() === 10.0)
  check('formatDeeds renders halves as a decimal, not the ½ glyph (owner, 2026-08-09 — the fraction was a smudge at HUD size)',
    formatDeeds(7) === '3.5' && formatDeeds(1) === '0.5' && formatDeeds(4) === '2')
  check('BUG-334: the result card prints the whole award (1.5 -> "1.5", not "1")', deedLabel(1.5) === '1.5' && deedLabel(1) === '1' && deedLabel(0.5) === '1/2')
}

// FEAT-184 (DEC-150): a played tutorial runs on pocket change; the paycheck lands once, at its end.
{
  const eco = new EconomySystem({ getDay: () => 1 })
  eco.start()
  eco.withholdPaycheck(3)
  check('the tutorial starts on pocket change, the paycheck due', runEconomy.money === 3 && runEconomy.paycheckDue && runEconomy.pocket === 3)
  eco.spend(3)
  check('…the paycheck lands once', eco.payPaycheck() && runEconomy.money === ECONOMY_PARAMS.startCash && !eco.payPaycheck()
    && runEconomy.money === ECONOMY_PARAMS.startCash)
  check('…and Earned (money + spent − startCash − pocket) reads 0', runEconomy.money + runEconomy.spent - ECONOMY_PARAMS.startCash - runEconomy.pocket === 0)
  eco.start()
  check('a new run clears both', runEconomy.pocket === 0 && !runEconomy.paycheckDue && !eco.payPaycheck())
}

// ── 8. Run-layer boundary (SM-INV-12) ───────────────────────────────────────────────────────────
{
  const eco = new EconomySystem({ getDay: () => 3 })
  runEconomy.money = 999; runEconomy.halfPoints = 9; runEconomy.missions = 4
  eco.start()
  check('start() opens the run on the last paycheck (R-01) with zero points/missions',
    runEconomy.money === ECONOMY_PARAMS.startCash && runEconomy.halfPoints === 0 && runEconomy.missions === 0)
  // ratio 0.75 IS a B under the re-cut bands (A 0.707 < 0.75 ≤ B 0.794, FEAT-69). Kept in step with the
  // bands on purpose: the fixture asserts a letter, so a band move that leaves it behind would have it
  // claiming a letter the ratio no longer earns (it read 0.78 before 2026-09-07, 0.83 before FEAT-69).
  const r = eco.settle({ par: 180, ratio: 0.75, letter: 'B' }, { terms: eco.terms() })
  check('settle accrues money + points + mission count',
    runEconomy.money === cents(ECONOMY_PARAMS.startCash + r.payout) && eco.points() === 1 && eco.missionCount() === 1)
  check('payout is to the cent', r.payout === cents(r.payout))
  check('payout keeps its cents (par 235 at par pays $7.53, not $8)', splitPayout(235, 1, 1).total === 7.88)
  check('runState stays narrow — no money/points on the day-boundary object',
    !('money' in runState) && !('halfPoints' in runState) && !('points' in runState))
}

// ── 8b. Haul: pay × the share of the load aboard (FEAT-88) ─────────────────────────────────────
// main.js's onSettle hands the economy a mission whose payMult is already × aboard / loaded — the
// per-bundle rate × the pieces delivered. The economy must carry that factor straight through: the
// same job with 9 of 12 bundles pays 9/12 of the full load (to the cent's rounding), base AND tip
// alike (dumping half the load never pays more), and base + tip still sum to the total.
{
  const eco = new EconomySystem({ getDay: () => 1 })
  eco.start()
  const terms = eco.terms(), res = { par: 360, ratio: 0.9, letter: 'B' }
  const full = eco.settle(res, { terms, payMult: 12 / 8 })
  const part = eco.settle(res, { terms, payMult: (12 / 8) * (9 / 12) })
  const none = eco.settle(res, { terms, payMult: 0 })
  check('9 of 12 bundles aboard pays 9/12 of the full load', Math.abs(part.payout - full.payout * 9 / 12) <= 0.01,
    `${part.payout} vs ${full.payout} × 0.75`)
  check('…the tip scales with the load too, not just the base', Math.abs(part.tip - full.tip * 9 / 12) <= 0.01)
  check('base + tip === total on a partial load', sumsTo(part.base, part.tip, part.payout))
  check('an empty bed pays nothing (floor at zero, SM-INV-4)', none.payout === 0)
  // FEAT-138: good deeds read the letter on every type — the share bands retired.
  const deeds = (letter) => eco.settle({ ...res, letter, aboard: 3, loaded: 12 }, { terms }).points
  check('haul good deeds follow the letter (pointsFor), not a share band',
    deeds('S') === 1 && deeds('B') === 1 && deeds('C') === 0.5 && deeds('D') === 0)
}

// ── 8c. FEAT-138: haul letters on the COUNT delivered, freight on the KG ────────────────────────
{
  const H = rankTable('haul', 1, 'firewood'), F = rankTable('freight', 1)
  const h = (n) => amountGrade(n, H), f = (kg) => amountGrade(kg, F)
  check('haul: 25 → S, 22 → A, 18 → B, 14 → C, 13 → D (each floor is inclusive)',
    h(25) === 'S' && h(30) === 'S' && h(24) === 'A' && h(22) === 'A' && h(18) === 'B' && h(14) === 'C' && h(13) === 'D' && h(0) === 'D')
  check('freight: 712 → S, 570 → A, 300 → B, anything lighter → C (never D: a strapped load always arrives, R-18)',
    f(712) === 'S' && f(711.9) === 'A' && f(570) === 'A' && f(428) === 'B' && f(300) === 'B' && f(299) === 'C' && f(1) === 'C')
  check('the letter never improves as pieces are lost',
    Array.from({ length: 31 }, (_, i) => 'DCBAS'.indexOf(h(30 - i))).every((v, i, a) => i === 0 || v <= a[i - 1]))
}

// ── 9. The terms: the day rides along, the pay is the region's ─────────────────────────────────
{
  let day = 3
  const eco = new EconomySystem({ getDay: () => day })
  eco.start()
  const terms = eco.terms()          // accepted on day 3
  day = 4                            // midnight passes mid-drive
  // Settle AT the full-tip ratio so the expected payout is exactly the max (k·par·tier) and the arithmetic
  // below stays readable. (At ratio 1.0 it would be half a unit — see the re-anchored payout line.)
  const settled = eco.settle({ par: AVG_PAR, ratio: P.RANK_TABLE.time[0].S, letter: 'S' }, { terms })
  check('settle pays the region tier, never the day\'s (day 3 accept, day 4 finish: $10)',
    settled.payout === cents(ECONOMY_PARAMS.k * AVG_PAR * 1) && settled.payout === 10)
  check('terms carry the region\'s thresholds (frozen)',
    terms.day === 3 && terms.thresholds.S === rankTable('time', terms.region).S && Object.isFrozen(terms.thresholds))
  check('terms: payTier === 1, dayTier rides along for costs',
    terms.payTier === 1 && terms.dayTier === dayTier(3))
}

// ── 9c. FEAT-67: the board's base-pay quote, bonus gates, and the bonus cash multiplier ─────────
{
  const eco = new EconomySystem({ getDay: () => 5 })
  eco.start()
  const terms = eco.terms()
  const par = 312.4
  // [2026-09-29] basePay is the GUARANTEED amount — what settle pays for a drive slow enough to
  // have run the tip out — and every settlement reports base + tip === payout. The offer card
  // quotes base; the result card answers with base and tip in the same words.
  const atPar = eco.settle({ par, ratio: 1, letter: 'C' }, { terms })
  const slow  = eco.settle({ par, ratio: 3, letter: 'D' }, { terms })
  check('basePay === what settle pays for a job FAILED on time (the card never lies)',
    basePay(par, terms.payTier) === slow.payout && slow.tip === 0 && slow.base === slow.payout,
    `${basePay(par, terms.payTier)} vs ${slow.payout}`)
  check('an at-par drive (a C) settles base + the C band share of the tip pool',
    atPar.base === basePay(par, terms.payTier) && sumsTo(atPar.base, atPar.tip, atPar.payout)
      && atPar.payout === cents((0.5 + 0.5 * ECONOMY_PARAMS.TIP_SHARE.C) * ECONOMY_PARAMS.k * par * terms.payTier))
  const k0 = ECONOMY_PARAMS.k
  const b1 = ECONOMY_PARAMS.baseFrac * k0 * par * terms.payTier
  ECONOMY_PARAMS.k = k0 * 2
  check('doubling k doubles basePay (recomputed from the tables, never cached)',
    basePay(par, terms.payTier) === cents(2 * b1))
  ECONOMY_PARAMS.k = k0

  // bonusEarned truth table: X earns at X or better, S is S only, D never earns.
  const want = { S: ['S'], A: ['S', 'A'], B: ['S', 'A', 'B'], C: ['S', 'A', 'B', 'C'] }
  let tt = true
  for (const gate of RANKS) for (const letter of RANKS) {
    const exp = gate !== 'D' && (want[gate] || []).includes(letter)
    if (bonusEarned(letter, gate) !== exp) tt = false
  }
  check('bonusEarned: X or better, S only, D never earns (full 5×5 truth table)', tt)

  // FEAT-199 (owner, 2026-11-11; retires R-04's "the item is the tip"): a bonus job pays the FULL cash
  // line, tip included. Its item is optional, off the cash at the result card (main.js), so settle never
  // touches money for it. payMult still scales the whole line.
  runEconomy.money = 0
  const plain = eco.settle({ par, ratio: 0.8, letter: 'A' }, { terms })
  const withRec = eco.settle({ par, ratio: 0.8, letter: 'A' }, { terms, bonus: { rewardId: 'x', name: 'X', gate: 'B' } })
  const halved = eco.settle({ par, ratio: 0.8, letter: 'A' },
                            { terms, bonus: { rewardId: 'x', name: 'X', gate: 'B' }, payMult: 0.5 })
  check('a bonus job pays exactly the plain job\'s cash, tip included (its item is optional, FEAT-199)',
    withRec.base === plain.base && withRec.tip === plain.tip && withRec.tip > 0 && withRec.payout === plain.payout)
  check('payMult still scales a bonus job\'s line', halved.payout === splitPayout(par, 0.8, terms.payTier, 0.5).total)
  check('an earned bonus is recorded as an award', withRec.award?.rewardId === 'x')
  // FEAT-199 CAP (owner, 2026-11-13): an item dearer than the job's whole pay costs exactly the pay — the
  // choice reads "take <item> + $0.00" and the wallet ends where it started (seen: $8 shoes on a $7.28 job).
  const dear = REWARD_LIST.reduce((m, w) => itemCost(w.id) > itemCost(m.id) ? w : m)
  const before = runEconomy.money
  const cheap = eco.settle({ par: 30, ratio: 0.8, letter: 'A' }, { terms, bonus: { rewardId: dear.id, name: dear.name, gate: 'B' } })
  const charge = itemCost(cheap.award.rewardId, cheap.payout)
  check('the cap: an item dearer than the job costs the job\'s pay, and taking it leaves the wallet unchanged',
    itemCost(dear.id) > cheap.payout && charge === cheap.payout && eco.spend(charge) && runEconomy.money === before,
    `${dear.id} $${itemCost(dear.id)} on a $${cheap.payout} job → $${charge}`)
  check('the cap leaves an item cheaper than the pay at its price', itemCost(dear.id, itemCost(dear.id) + 1) === itemCost(dear.id))
  // The care bonus: the dock's mirror. At or above the tier's top line (eased per km like the dock) +dockPct % of base + tip.
  for (const tier of ['veryFragile', 'fragile', 'sturdy']) for (const km of [0, 2.4]) {
    const job = { terms, fragile: { tier }, distance: km * 1000 }, top = dockLines(tier, km)[0], c = (v) => Math.round(v * 100)
    let bad = 0
    for (const [ratio, letter] of [[0.5, 'S'], [0.8, 'B'], [1, 'C'], [1.5, 'D']]) for (const p of [par, 187.3, 61.7]) {
      const at = (health, j = job) => eco.settle({ par: p, ratio, letter, health }, j)
      const plain = at(undefined, { terms }), on = at(top), full = at(1), under = at(top - 1e-6), gone = at(0)
      const step = Math.round((c(plain.base) + c(plain.tip)) * ECONOMY_PARAMS.dockPct / 100)
      const adds = (s) => c(s.base) + c(s.tip) + c(s.care ?? 0) - c(s.dock) === c(s.payout)
      if (!(c(on.care) === step && c(full.care) === step && on.dock === 0 && under.care === 0 && c(under.dock) === step
        && !('care' in plain) && gone.payout === 0 && gone.care === 0 && [plain, on, full, under, gone].every(adds)
        && [on, full, under].every(s => s.base === plain.base && s.tip === plain.tip))) bad++
    }
    check(`care bonus: ${tier} at ${km} km is paid on ${top} and at 100 %, docked a hair under, adds up, same base and tip`, bad === 0, `${bad} off`)
  }
  // DEC-848: the deed by letter × condition × tier (eased and not), fragile or not. Up on exactly the line that pays the care bonus.
  {
    const want = { S: [1, 1, 0.5], A: [1, 1, 0.5], B: [1, 1, 0.5], C: [1, 0.5, 0.5], D: [0.5, 0, 0] }   // cared for, between, smashed
    const ratioOf = { S: 0.3, A: 0.7, B: 0.8, C: 0.95, D: 1.5 }, eps = 1e-6
    let bad = '', n = 0, half = 0
    eco.start()
    for (const tier of ['veryFragile', 'fragile', 'sturdy']) for (const km of [0, 2.4]) {
      const L = dockLines(tier, km), low = L.at(-1), at = [[1, 0], [L[0], 0], [L[0] - eps, 1], [L[1], 1], [low, 1], [low - eps, 2], [0.01, 2]]
      for (const [letter, w] of Object.entries(want)) for (const [health, col] of at) for (const deeds of [undefined, 'none', 'extraHalf']) {
        const r = { par, ratio: ratioOf[letter], letter, health }, base = [1, 0.5, 0][Math.max(0, 'BCD'.indexOf(letter))]
        const extra = deeds === 'extraHalf' && letter !== 'D' ? 0.5 : 0, exp = deeds === 'none' ? 0 : w[col] + extra
        const s = eco.settle(r, { terms, deeds, fragile: { tier }, distance: km * 1000 }), plain = eco.settle(r, { terms, deeds, distance: km * 1000 })
        half += 2 * (s.points + plain.points); n++
        if (s.points !== exp || (s.deedMove ?? 0) !== (deeds === 'none' ? 0 : Math.sign(w[col] - base)) || (s.care > 0) !== (col === 0)
          || plain.points !== (deeds === 'none' ? 0 : base + extra) || 'deedMove' in plain || runEconomy.halfPoints !== half || !Number.isInteger(runEconomy.halfPoints))
          bad ||= JSON.stringify({ tier, km, letter, health, deeds, exp, got: s, plain: plain.points })
      }
    }
    check(`DEC-848: the deed table, fragile and not, and the run's half-deed tally (${n} settles each)`, n === 630 && !bad, bad)
    check('DEC-848: a destroyed load earns no deed', ['S', 'C', 'D'].every(l => deedsFor(l, 0, dockLines('fragile', 1)) === 0 && deedsFor(l, NaN, dockLines('fragile', 1)) === 0))
    eco.start(); eco.settle({ par, ratio: 0.95, letter: 'C', health: 0.99 }, { terms, fragile: { tier: 'fragile' } })
    eco.settle({ par, ratio: 1.5, letter: 'D', health: 0.99 }, { terms, fragile: { tier: 'fragile' } })
    const saved = JSON.parse(JSON.stringify(runEconomy)); eco.start(); Object.assign(runEconomy, saved)
    check('DEC-848: 1 + 1/2 deeds survive a save as 3 halves', runEconomy.halfPoints === 3 && formatDeeds(runEconomy.halfPoints) === '1.5' && runEconomy.ranks.C === 1 && runEconomy.ranks.D === 1)
  }
  { // FEAT-400: the playtest's tomatoes, 365 kg in 220.3 s on a 262.69 s par: a B by weight (a whole deed), the tip a C's by time (DEC-018, DEC-572)
    const letter = amountGrade(365, rankTable('freight', 1)), job = { terms, par: 262.6898, payMult: 1.1095, tipMult: 0.5, cargoKg: 365 }
    const at = (elapsed) => eco.settle({ par: job.par, ratio: elapsed / job.par, letter }, job), slow = at(220.3), quick = at(150)
    check('a heavy freight job ranks and earns its deed by weight, and is tipped by time alone',
      letter === 'B' && rankBand(220.3 / job.par, terms.thresholds) === 'C' && slow.points === 1 && quick.points === 1
      && Math.abs(slow.tip / quick.tip - ECONOMY_PARAMS.TIP_SHARE.C) < 0.005, JSON.stringify([letter, slow, quick])) }
  const pr = payRange(par, terms.payTier)
  check('payRange: base is basePay, max is the whole line at ratio 0 (R-03)',
    pr.base === basePay(par, terms.payTier) && pr.max === cents(payoutFor(par, 0, terms.payTier)))
  check('payRange honours the tip multiplier', payRange(par, terms.payTier, 1, 0.5).max < pr.max && payRange(par, terms.payTier, 1, 0.5).max > pr.base)
  // QUAL-41 GAME-03: the card's max is what an S drive is paid, to the cent, on every tip multiplier (freight's 0.5 rounded
  // a half cent the other way: card $3.97, S paid $3.98, 33 of 481 whole-second pars).
  let payOff = 0, payN = 0, payEg = ''
  for (let p = 60; p <= 900; p += 0.5) for (const pm of [1, 0.8, 1.5]) for (const tm of [0.5, 0.75, 1.5]) {
    payN++
    const card = payRange(p, terms.payTier, pm, tm).max, paid = splitPayout(p, 0, terms.payTier, pm, tm).total
    if (card !== paid) { payOff++; payEg ||= `par ${p} payMult ${pm} tipMult ${tm}: card ${card}, S pays ${paid}` }
  }
  check('payRange max === an S drive\'s settle (splitPayout ratio 0) on every par / payMult / tipMult', payOff === 0, `${payOff}/${payN} differ${payEg ? '; e.g. ' + payEg : ''}`)
  const missed = eco.settle({ par, ratio: 1.1, letter: 'D' }, { terms, bonus: { rewardId: 'y', name: 'Y', gate: 'C' } })
  check('a D earns no award, whatever the gate', missed.award === null)
  check('…but a D still settles its base pay (failed on time, not unpaid)', missed.payout >= basePay(par, terms.payTier))
}

// ── 10. Purity ──────────────────────────────────────────────────────────────────────────────────
{
  let stable = true
  const a = payoutFor(233.7, 0.87, 1.52), b = rankTable('time', 2), c = dayTier(6)
  for (let i = 0; i < 1000; i++) {
    if (payoutFor(233.7, 0.87, 1.52) !== a) stable = false
    const t = rankTable('time', 2)
    if (t.S !== b.S || t.C !== b.C) stable = false
    if (dayTier(6) !== c) stable = false
  }
  check('pure functions referentially transparent over 1000 calls', stable)
  const src = readFileSync(new URL('../src/economy.js', import.meta.url), 'utf8')
  check('economy.js imports only rankBand from par.js (day can never reach computePar)', (src.match(/^import\b.*$/gm) ?? []).join('\n') === "import { rankBand } from './par.js'")
  check('RANK_COLOR covers all five letters', ['D', 'C', 'B', 'A', 'S'].every(k => /^#[0-9a-f]{6}$/i.test(RANK_COLOR[k])))
}

console.log(fails === 0 ? '\neconomy gate: ALL OK' : `\neconomy gate: ${fails} FAILURE(S)`)

// ── FEAT-142: the deed traits — Off the books earns none, The right thing to do adds ½ at C or better
{
    const deedsOf = (letter, deeds) => {
        const before = runEconomy.halfPoints
        new EconomySystem().settle({ par: 300, ratio: 1, letter }, { terms: { payTier: 1 }, deeds })
        return (runEconomy.halfPoints - before) / 2
    }
    check('FEAT-142: Off the books earns no good deed, even at S', deedsOf('S', 'none') === 0)
    check('FEAT-142: The right thing to do adds ½ at C or better (B → 1½, C → 1)', deedsOf('B', 'extraHalf') === 1.5 && deedsOf('C', 'extraHalf') === 1)
    check('FEAT-142: …and nothing at D', deedsOf('D', 'extraHalf') === 0)
}
// FEAT-142: Impatient / Patient scale a courier's TIME thresholds at accept, frozen with the terms.
{
    const { MissionSystem } = await import('../src/mission.js')
    const termsAt = (scale) => {
        const ms = new MissionSystem({ getRoad: () => null, getCar: () => ({ x: 0, z: 0 }), teleport () {}, setMapOpen () {}, onChange () {},
                                       getTerms: () => ({ payTier: 1, thresholds: { ...RANK_THRESHOLDS_DEFAULT } }) })
        ms.state = 'offer'
        ms.mission = { fromPoi: 'p', startZone: { x: 0, z: 0, r: 10 }, start: { x: 0, z: 0, heading: 0 }, end: { x: 0, z: 0 }, thresholdScale: scale }
        ms.accept()
        return ms.mission.terms.thresholds
    }
    check(`FEAT-142: Impatient tightens a courier's time thresholds at accept (S ${RANK_THRESHOLDS_DEFAULT.S} → ${(RANK_THRESHOLDS_DEFAULT.S * 0.9).toFixed(4)})`,
      Math.abs(termsAt(0.9).S - RANK_THRESHOLDS_DEFAULT.S * 0.9) < 1e-12)
    check('FEAT-142: …Patient loosens them, and a job with no trait keeps the region\'s own', Math.abs(termsAt(1.1).C - 1.1) < 1e-12 && termsAt(1).B === RANK_THRESHOLDS_DEFAULT.B)
}
// DEC-403 (owner 2026-11-17): demolition pays the base a share per target as each falls, and the tip on time alone at the
// settle. Headless: a MissionSystem job settling through EconomySystem, with main.js's poll stood in by payTarget(m, k).
{
    const { MissionSystem, secPerGameH } = await import('../src/mission.js')
    let exact = true
    for (const base of [0.01, 0.07, 1, 3.63, 7.27, 12.34, 99.99]) for (let n = 1; n <= 17; n++) {
        let sum = 0
        for (let k = 1; k <= n; k++) sum += Math.round((sharesPaid(base, n, k) - sharesPaid(base, n, k - 1)) * 100)
        if (sum !== Math.round(base * 100) || sharesPaid(base, n, 0) !== 0) exact = false
    }
    check('DEC-403: the n shares sum to the base exactly, in whole cents (the remainder on the last)', exact)
    const eco = new EconomySystem()
    let clockH = 10
    const job = (n = 7) => {
        eco.start()
        const ms = new MissionSystem({ getRoad: () => null, getCar: () => ({ x: 0, z: 0, heading: 0, speed: 0 }), teleport () {}, setMapOpen () {}, onChange () {},
                                       getClockH: () => clockH, onSettle: (r, m) => eco.settle(r, m) })
        ms.state = 'running'; ms._t0H = clockH; ms.elapsed = 0
        ms.mission = { fromPoi: 'p', offerId: 'o', par: 300, terms: { payTier: 1, thresholds: { ...RANK_THRESHOLDS_DEFAULT } },
                       payMult: 1, targets: new Array(n).fill(0).map((_, i) => ({ g: i })), dueH: clockH + 3 * 300 / secPerGameH(), end: { x: 0, z: 0 } }
        return ms
    }
    const base = basePay(300, 1), w0 = ECONOMY_PARAMS.startCash
    {   // paid at the hit: each fall banks its share at once; a re-read of the same count (a resume) pays nothing
        const ms = job(), m = ms.mission
        let ok = true
        for (let k = 1; k <= 3; k++) { const before = runEconomy.money; eco.payTarget(m, k); ok &&= near(runEconomy.money - before, sharesPaid(base, 7, k) - sharesPaid(base, 7, k - 1), 1e-9) }
        const again = eco.payTarget(m, 3)
        check('DEC-403: each target pays its share into the wallet as it falls, and re-reading the same count pays nothing', ok && again === 0 && near(runEconomy.money, cents(w0 + sharesPaid(base, 7, 3))))
        // save/reload mid-job: the snapshot carries what is banked; the resumed job pays only the targets still to fall.
        const snap = ms.snapshot()
        const ms2 = job(); runEconomy.money = cents(w0 + sharesPaid(base, 7, 3))
        ms2.resume({ id: 'o' }, ms2.mission, snap)
        eco.payTarget(ms2.mission, 3); eco.payTarget(ms2.mission, 5)
        check('DEC-403: a save/reload mid-job keeps the shares paid and never re-pays them', snap.sitePaid === sharesPaid(base, 7, 3)
            && near(runEconomy.money, cents(w0 + sharesPaid(base, 7, 5))), `${snap.sitePaid} ${runEconomy.money}`)
    }
    {   // full clear inside the deadline: the wallet over the job is base + tip, exactly; the tip reads time alone
        const ms = job(), m = ms.mission
        for (let k = 1; k <= 7; k++) eco.payTarget(m, k)
        m.cleared = true
        clockH += 0.75 * 300 / secPerGameH(); ms.update(1 / 60)
        const r = ms.result, line = splitPayout(300, r.ratio, 1)
        check('DEC-403: a full clear pays base + tip exactly — the base a share a hit, only the tip at the settle',
            ms.state === 'done' && near(runEconomy.money, cents(w0 + line.base + line.tip)) && r.base === base && r.tip === line.tip && r.tip > 0,
            JSON.stringify({ w: runEconomy.money, want: w0 + line.base + line.tip, r: { base: r.base, tip: r.tip, ratio: r.ratio } }))
    }
    {   // the deadline with targets standing: no settle, no tip; the job keeps the k shares paid (expire()'s payout says so)
        const ms = job(), m = ms.mission
        for (let k = 1; k <= 4; k++) eco.payTarget(m, k)
        clockH = m.dueH + 0.01; ms.update(1 / 60)
        const off = ms.expire()
        check('DEC-403: an expiry with 4 of 7 down keeps exactly 4 shares and pays no tip', m.expired && off === 'o' && ms.result.expired
            && ms.result.payout === sharesPaid(base, 7, 4) && near(runEconomy.money, cents(w0 + sharesPaid(base, 7, 4))) && runEconomy.missions === 0)
    }
    {   // abandon mid-job: the shares stay paid, and the result says what the job put in the wallet
        const ms = job(), m = ms.mission
        for (let k = 1; k <= 2; k++) eco.payTarget(m, k)
        ms.cancel(null)
        check('DEC-403: an abandon keeps the shares already paid', ms.result.abandoned && ms.result.payout === sharesPaid(base, 7, 2)
            && near(runEconomy.money, cents(w0 + sharesPaid(base, 7, 2))))
    }
}
// expedition-rewards option 4 (owner 2026-11-07): the five lines' mean, ± a quarter grade a day against the 12-day run.
{
    const D = EXPEDITION.days
    check('expedition grade: five A lines on the 12th day is A', expeditionGrade(['A', 'A', 'A', 'A', 'A'], D) === 'A')
    check('…four days early lifts it a grade (S)', expeditionGrade(['A', 'A', 'A', 'A', 'A'], D - 4) === 'S')
    check('…four days late drops it a grade (B)', expeditionGrade(['A', 'A', 'A', 'A', 'A'], D + 4) === 'B')
    check('…a mixed sheet rounds to the nearest letter: S S B C C on the day is B (mean 2.4)',
        expeditionGrade(['S', 'S', 'B', 'C', 'C'], D) === 'B')
    check('…clamped: all S very early is S, all C very late is D', expeditionGrade(['S', 'S', 'S', 'S', 'S'], 1) === 'S'
        && expeditionGrade(['C', 'C', 'C', 'C', 'C'], D + 30) === 'D')
    check('…and grades compare by points (a best per seed)', gradePoints('S') > gradePoints('A') && gradePoints('D') > gradePoints(null))
}
process.exit(fails === 0 ? 0 : 1)
