// FEAT-61 — the paper route: its economy, and the machine around it.
//
// TWO HALVES, and the split is deliberate. Above `PaperRouteSystem` everything is pure and
// headless — the accuracy law, the flat rate, the ladder — because that is the part that has to be
// RIGHT and the part a gate can actually pin (test/paper-route.mjs). Below it is the state machine,
// which owns the tour, one par, the stock and the settlement, and which needs a live RoadSystem.
//
// THE FARE IS THE MARGIN LINE; THE TIPS ARE THE DIFFERENCE [owner, 2026-08-17].
//
//     time  =  payoutFor(par, elapsed/par, payTier)   — the SAME function a POI job uses
//     tips  =  paperTip x k x par x payTier, per customer, scaled by throw accuracy
//
// This REVERSES the original ruling, which was that the route must price its own time money and
// never call payoutFor(). The reasoning then was that the margin line is the wrong shape for this
// mission; what that produced in practice was two time-payout curves with different ceilings. The
// route's own bonus SATURATED at expediteFull while the margin line kept climbing, so a paper round
// paid best relative to a POI job when you drove SLOWLY and inverted below ratio ~0.66 — the exact
// opposite of a reward. Sharing the function removes the possibility by construction.
//
// The owner's framing: you are paid for the drive like any other job, and every customer tips you
// on top for making the delivery and for how well you placed it. Not realistic; it does not need to
// be. The premium over a POI job is therefore largest at par (where the fare is smallest) and
// tapers as you drive faster — a fixed gratuity on a growing fare — and never inverts.
//
// SM-INV-4 is not bent by this: the margin line IS the invariant, and this mission now uses it
// verbatim instead of running a parallel curve beside it.
//
// The consequence that matters: this is the income floor (missions.md, ratified 2026-08-05). Papers
// you delivered are money you keep — the TIPS are the floor, banked per throw, and they survive a
// round that runs out of time. The fare is paid only for a finished round (FEAT-141).
//
// ── ACCURACY PAYS, THE CLOCK GRADES [ratified + implemented 2026-08-14] ─────────────────────────
//
// Accuracy scales the per-delivery rate and NOTHING else. The rank is the par ratio through the
// same gradeRun() every other mission type uses — par is the C/D boundary (SM-INV-3 as re-anchored
// 2026-08-16; this REVERSES the 2026-08-14 "par is a B, and B contains par" confirmation, owner's
// call, applied game-wide), the region's thresholds (FEAT-138) — gated on full coverage,
// because you can always be quick by skipping people.
//
// The shape this used to buy: "slow and careful" and "fast and ragged" paid about the same, which
// is what fixed bonusMax at 0.70. That equivalence RETIRED with the 2026-08-17 reshape — the fare
// is now the margin line, which rewards pace without limit, so speed carries more of the total than
// accuracy does. Accuracy is a tip, deliberately: `paperTip` is the one dial for how much it is
// worth, and raising it is how you give throwing more weight again.
//
// It replaced coverage × meanAccuracy, which made "how well did you throw" and "how well did you
// do" the same question and left the clock nothing to say.
//
// ── ANY N, AGAINST A DEADLINE [FEAT-141, owner 2026-10-21 — reverses 2026-09-29's "no time limit"] ──
//
// The plotter picks the N customers with the shortest route from Larry (planTourJob — which N as well as
// the order) and that route's par is the round's par. DEC-398 (owner, 2026-11-17, replacing FEAT-141's
// "any customer counts"): ONLY those N count, and only they are drawn; the GPS follows the shortest tour
// from the truck through the ones still owed. The round ENDS at the Nth delivery. The DEADLINE is par × 1.5 (data/offers.js
// DEADLINE_SLACK.papers): par is still the C/D line, the deadline is the end of D. Unfinished at the
// deadline — or out of papers short of N — the round is over: accuracy money already banked stays,
// and there is no fare, no letter and no ladder rung. A finished round at B or better on the top
// unlocked size earns the next one; the player may drive any unlocked size. The HUD shows the
// deadline as a CLOCK TIME, never a countdown (SM-INV-3).

import { ECONOMY_PARAMS, payoutFor, splitPayout } from './economy.js'
import { buildGraphAdj, graphDijkstra, START_ZONE_R, buildRunExport, TRACE_DIV, secPerGameH } from './mission.js'
import { computePar, gradeRun, RANK_THRESHOLDS_DEFAULT } from './par.js'
// The accuracy law is throw.js's, not restated here. It is one line of algebra and that is exactly
// why it must have one home: a second copy is a second thing to keep in step with the gate.
import { accuracyScore } from './throw.js'
import { polyCumOf, routeLeftM, traceRow } from './mission.js'

export const PAPER_PARAMS = {
    // (The deadline is not here: it is par × (1 + DEADLINE_SLACK.papers), the board's one rule for
    // every family — data/offers.js.)

    // The ROUTE SIZES Larry offers — the ladder. A finished round at B or better on the top unlocked
    // size unlocks the next (FEAT-141, reversing 2026-08-05's perfect-round rule), and the player may
    // drive any unlocked size. Run-layer, so it is re-earned every run like everything else.
    // BUG-134 (owner, 2026-11-07, bug134-route: "a. drop customers 4 / 7 / 9 / 11 customers"): was 4 / 9 / 12 / 15.
    tiers:       [4, 7, 9, 11],
    // …and how far out each rung's houses are PLACED, in metres of ROAD from Larry's house (owner,
    // 2026-10-15). PLACEMENT ONLY since FEAT-141: poi.js's buildHouses still fills the bands
    // innermost first (stamping `paperTier`), which spreads the customers outward, but the stamp no
    // longer decides who is on a route — every customer is deliverable and the plotter picks.
    //
    // ROAD DISTANCE FROM LARRY, NOT RINGS ROUND THE REGION CENTRE. The 2026-08-11 rings (1.0 / 1.5 /
    // 2.0 km straight-line from the centre) did not survive seed 1097699782: Larry sat 936 m out, on
    // the first ring's edge, so rung one could only offer houses behind him or across the middle and
    // drew a 7.10 km four-house route where a 2.20 km one existed on a street the ring excluded. The
    // route starts at Larry, so the only distance that prices it is the drive from his door.
    // 5 km is the outer band because the top route must not need much more than ~14 km of driving.
    tierRoadM:   [1000, 2000, 3000, 5000],
    // BUG-134: the longest round the plotter will plan, the owner's hard limit on the ~14 km budget. Past it, planTour
    // drops a house (option (a), owner 2026-11-07), so a round can be a house short of its rung.
    maxRouteM:   15500,
    // Spares as a fraction of the customer count, per tier: generous on the first route, thin on the
    // last (owner). A beginner's four-house route tolerates four fluffed throws; the eleven-house
    // route tolerates three and a third (four papers, rounded up), which is the difficulty curve stated as inventory.
    sparesFrac:  [1.00, 0.75, 0.50, 0.30],

    // THE TIP POOL [owner, 2026-08-17 — replaces paperW / bonusMax / expediteFull].
    //
    // The model changed shape, not just value. A paper round now pays:
    //
    //     time  =  EXACTLY the point-to-point margin line (economy.js payoutFor)
    //     tips  =  paperTip x k x par x payTier, split per customer and scaled by accuracy
    //
    // The owner's framing: every customer tips you for making the delivery and for how well you
    // placed it, on top of being paid for the drive like any other job. Not realistic; it does not
    // need to be. What it buys is that the CLOCK is priced identically to every other mission —
    // same function, same curve, no second time-payout with its own ceiling to drift out of step.
    //
    // Why the old shape had to go: the round's whole payout was a flat rate plus an expediency
    // bonus that SATURATED at expediteFull, while the margin line it was meant to beat keeps
    // climbing. So the paper route paid best relative to a POI job when you drove slowly and
    // INVERTED below ratio ~0.66. Worse, `bonusMax` was carrying two incompatible jobs at once:
    // 0.70 to hold the accuracy/speed equivalence, 1.50 to hold a flat premium. One constant,
    // two equations. Reusing the margin line deletes the conflict rather than trading it off.
    //
    // 0.30 = a perfect round's accuracy money is ~30% of the round's MAX fare (k·par·tier — the
    // yardstick moved with the 2026-09-30 payout re-cut; was a day-tier unit) on top of the fare [owner, 2026-08-17,
    // raised from the 0.20 that matched the original "about 20% more" ask]. The premium is largest
    // at par (where the fare is smallest) and tapers as you drive faster — how a tip behaves: a
    // fixed gratuity on a growing fare.
    //
    // This is ALSO the accuracy dial, and the only one. The fare rewards pace without a ceiling, so
    // raising paperTip is the single way to buy throwing more weight back against speed; the
    // accuracy swing on the total scales directly with it.
    paperTip:    0.30,
}

/**
 * RUN-LAYER state (SM-INV-12) — a sibling of economy.js's runEconomy for exactly the same reason:
 * the tier moves when a route is settled, which is not a day/sleep boundary, so it cannot live on
 * day.js's runState without falsifying that object's contract.
 *
 * `tier` is a 0-based index into PAPER_PARAMS.tiers. Resets to the first rung on every new run —
 * Larry does not remember last run, because last run did not happen.
 */
export const runPaper = {
    tier: 0,
}

export function resetPaperRun () {
    runPaper.tier = 0
}

/** How many customers this tier's route visits. */
export function customersForTier (tier = runPaper.tier) {
    const t = PAPER_PARAMS.tiers
    return t[Math.min(Math.max(0, tier | 0), t.length - 1)]
}

/**
 * The rungs as placement sees them: one cumulative `{ tier, d, n }` quota per rung, innermost first
 * — n customers within d metres of road from Larry. buildHouses tops each band up from the last and
 * stamps the houses it adds with `tier`, so a rung's route is everyone stamped at or below it.
 */
export function houseRungs (P = PAPER_PARAMS) {
    return P.tiers.map((n, i) => ({ tier: i, n, d: P.tierRoadM[Math.min(i, P.tierRoadM.length - 1)] }))
}

/**
 * How many papers you are handed: the customers, plus spares. Rounded UP — a fractional spare is
 * a spare, and rounding down would silently make the hardest route unwinnable by one throw.
 */
export function stockForTier (tier = runPaper.tier) {
    const i = Math.min(Math.max(0, tier | 0), PAPER_PARAMS.tiers.length - 1)
    const n = customersForTier(i)
    return n + Math.ceil(n * PAPER_PARAMS.sparesFrac[i])
}

/**
 * FEAT-282 (DEC-416, owner 2026-11-17): the per-throw read-out's accuracy word. The owner fixed only the bullseye
 * (within half a metre of the centre); great / ok / bad are cut on the pay a throw earns, q (throw.js accuracyScore,
 * linear 1.0 at the centre to 0.30 at the 3 m rim): great pays at least 3/4 of a paper (inside ~1.07 m), ok at least
 * a half (inside ~2.14 m), bad is the rest [DEFAULT]. `color` is a UI-STYLE token: blue, green, yellow, red.
 * A per-throw read-out, not a result card, so DEC-118's no-letter rule does not apply.
 */
export const BULLSEYE_M = 0.5
export const ACCURACY_TIERS = [
    { word: 'great', minQ: 0.75, color: 'var(--money)' },
    { word: 'ok',    minQ: 0.5,  color: 'var(--key)' },
    { word: 'bad',   minQ: 0,    color: 'var(--bad)' },
]
export function accuracyTier (q, dist) {
    if (dist <= BULLSEYE_M) return { word: 'bullseye', color: 'var(--accent-story)' }
    return ACCURACY_TIERS.find(t => q >= t.minQ)
}

/**
 * What ONE paper is worth at full accuracy — the per-delivery flat rate.
 *
 * Extracted from scoreRoute rather than duplicated, because the HUD now quotes it to the player the
 * instant a paper lands (owner, 2026-08-14) and a second copy of this expression is a second thing
 * to keep in step with the settlement. Derived, never authored, so the route tracks the same
 * economy as everything else; degenerate par pays zero rather than NaN-ing the wallet.
 */
export function tipPerPaper (par, customers, payTier = 1, P = PAPER_PARAMS) {
    const n = Math.max(0, customers | 0)
    return (isFinite(par) && par > 0 && n > 0)
        ? ECONOMY_PARAMS.k * par * payTier * P.paperTip / n
        : 0
}

/**
 * Price a finished route.
 *
 * @param {number[]} accuracies  one q value per DELIVERED paper (throw.js accuracyScore, all > 0).
 *                               Misses are simply absent — a spent paper that hit nothing is not a
 *                               delivery with a score of zero, it is not a delivery.
 * @param {number}   customers   how many people were on the route
 * @param {number}   elapsed     seconds taken
 * @param {number}   par         seconds the tour is worth (computePar over the whole tour — ONE par)
 * @param {number}   payTier     economy.js terms().payTier — dayTier × regionTier, frozen at accept
 *                               with the rest of the terms (renamed from `dayTier` 2026-08-17 when
 *                               the region multiplier landed; it is no longer the day alone)
 * @returns {{coverage,meanAccuracy,effDeliveries,score,letter,perPaper,timeMoney,base,tip,spot,payout,total,complete}}
 *          `base` + `tip` === payout to the cent: the guaranteed base pay and the time tip, as the
 *          result card states them (owner, 2026-09-29). `spot` is the accuracy money, banked per throw.
 */
export function scoreRoute (accuracies, customers, elapsed, par, payTier = 1, P = PAPER_PARAMS,
                            thresholds = RANK_THRESHOLDS_DEFAULT) {
    const n = Math.max(0, customers | 0)
    const delivered = accuracies?.length ?? 0
    // effDeliveries is the payout's unit: "how many papers' worth did you actually place". A
    // dead-centre throw contributes a whole one, the worst legal throw 0.30 of one.
    let eff = 0
    for (const q of (accuracies ?? [])) eff += (q > 0 && isFinite(q)) ? q : 0

    const coverage     = n > 0 ? Math.min(1, delivered / n) : 0
    const meanAccuracy = delivered > 0 ? eff / delivered : 0
    const score        = coverage * meanAccuracy
    const complete     = n > 0 && delivered >= n

    // THE CLOCK GRADES [ratified 2026-08-14]. The letter is the par ratio through the SAME
    // gradeRun() every other mission type uses — par is the C/D boundary (re-anchored 2026-08-16),
    // on the region's time thresholds (FEAT-138) — so a paper route's B means what a POI job's B
    // means.
    //
    // FEAT-141 (owner, 2026-10-21): par is the PLOTTED N-route's — the shortest way through any N
    // customers — and only a finished round (N delivered) is settled at all; the deadline is par ×
    // 1.5 (data/offers.js DEADLINE_SLACK.papers), so D is the band between par and the deadline. The
    // coverage-scaled par (parEff, owner 2026-08-15) retired with it: an unfinished round expires.
    const letter = gradeRun(elapsed, par, thresholds).letter

    // TIPS are per delivery, derived rather than authored so the round tracks the same economy
    // everything else does. Degenerate par (a broken tour) pays zero rather than NaN-ing the
    // wallet — the same guard payoutFor() carries.
    const perPaper = tipPerPaper(par, n, payTier, P)

    // THE CLOCK IS THE MARGIN LINE, NOT A SECOND CURVE [owner, 2026-08-17]. This mission used to
    // price its own time money and the module header used to boast that it never called
    // payoutFor(). That asymmetry is exactly what went wrong: two time-payout curves with
    // different ceilings cannot be kept in step, and the paper route ended up paying best for
    // driving SLOWLY. It now calls the shared function, so a paper round and a POI job are paid
    // identically for the same drive over the same road, and the tips are the difference.
    //
    // Priced on the round's par, like the letter (FEAT-141). The line's floor is the base pay,
    // guaranteed for a finished round; `base`/`tip` are the two rows the result card states, split
    // exactly as economy.js settles a POI job (the same splitPayout, so the cards agree to the cent).
    const timeMoney = par > 0 ? payoutFor(par, elapsed / par, payTier, thresholds) : 0
    const { base, tip } = par > 0 ? splitPayout(par, elapsed / par, payTier, 1, 1, thresholds) : { base: 0, tip: 0 }

    // TWO INCOME STREAMS, PAID AT DIFFERENT TIMES [owner, 2026-08-15].
    //
    //   accuracy -> `spot`, banked THE MOMENT each paper lands (EconomySystem.addSpot)
    //   time     -> `payout`, settled when the round ends
    //
    // The split is unchanged and the mapping got cleaner: `spot` IS the customers' tips, `payout`
    // IS the fare. What the player is told matches what the money is.
    const spot   = Math.max(0, perPaper * eff)
    const payout = Math.max(0, timeMoney)
    return { coverage, meanAccuracy, effDeliveries: eff, score, letter, perPaper, timeMoney,
             base, tip, spot, payout, total: spot + payout, complete }
}

/**
 * Did this round earn the next rung? FEAT-141 (owner, 2026-10-21): a FINISHED round at B or better.
 * Accuracy does not enter it — Larry is judging how you drive the route, not how pretty the throws
 * were. (The caller also requires the round to be the top unlocked size: a 4-house round does not
 * unlock the 12.)
 */
export function advancesTier (result) {
    return !!result?.complete && ['S', 'A', 'B'].includes(result.letter)
}

// ── the tour ────────────────────────────────────────────────────────────────────────────────────
//
// A route is ONE route with many stops, not many routes. SM-INV-2 is the reason the whole tour is
// concatenated and priced by a single computePar() call: par is the oracle's statement about a
// stretch of road, and summing fifteen little pars would be summing fifteen standing starts.

export const idKey = (id) => `${id[0]},${id[1]},${id[2]}`

// Stop count up to which the route's ORDER is solved exactly (Held-Karp, 2^n × n states). The
// ladder tops out at 15, so in practice every route is exact; the cap exists so a future tier
// cannot silently ask for a 2^n table.
const HELD_KARP_MAX = 15

// FEAT-63: masks between yields in the Held-Karp loop. Measured at fifteen stops the whole loop is
// ~14 ms over 32768 masks — 0.43 µs each — so 1024 masks is a ~0.45 ms slice. Small enough that the
// pump's budget is honoured rather than blown by one indivisible chunk, large enough that the yield
// itself is noise. Must be a power of two: the loop tests it with a bitmask.
const HK_CHUNK = 1024

// FEAT-63 re-plan tuning. All run-layer, none of it touches worldgen or par. An object rather
// than consts so the debug panel can put a dial on them (FEAT-61 Phase F) — offM and staleM in
// particular were reasoned about, never felt.
export const RR_PARAMS = {
    pollS:    0.25,   // s between trigger polls — the checks are cheap but not free
    offM:     45,     // m off the line before it counts as off the line. Comfortably past
                      // the polyline's own ~25 m vertex spacing (see _latToLine) and past
                      // any lay-by, so a wide corner cannot trip it.
    offS:     2.0,    // …and for this long. A wrong turn, not a wobble.
    minShowS: 0.4,    // minimum RECALCULATING time. The job takes ~120 ms, so without this
                      // the indicator would flash rather than inform.
    staleM:   50,     // m of drift that invalidates a finished job. Should never fire.
    tourS:    1.0,    // s between FEAT-266 quiet re-plans of the remaining tour from the truck: a house passed without a
                      // throw turns the line back within this (plus the ~ms job) when going back is the shorter tour
    snapM:    200,    // queryNearest search radius for the truck's own road point
    keepM:    5,      // BUG-212: m a re-planned tour must beat the one being followed by before the guide switches order.
                      // Tours tie to the metre (stops up to ~1 km apart), and the re-plan every tourS flipped the GPS leg
                      // between them every second or two. Census (test/gps-multistop-census.mjs, 6 random seeds, 448
                      // drives): 0 m left 2 flip-backs, 5 m and 25 m none — the smallest that stops it [census-measured]
}

const _now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/**
 * FEAT-291: THE GUIDE'S STATE for a job with several stops, done in any order — a demolition site's clusters (DEC-399)
 * and a multi-drop's owed stops. poll() re-plans the shortest tour from the truck through the stops still owed (planGuideJob)
 * whenever their count changes and every RR_PARAMS.tourS, keeping the order being followed (BUG-212); pump() spends a
 * frame's spare time on it. `tour` is the last plan that reached anybody (BUG-47: one that reached nobody keeps it); `leg`
 * is its tourLeg, the line the GPS draws, one object per plan (gps.js re-bakes on a new object). `extra` rides on the leg.
 */
export class TourGuide {
    constructor (extra = null) { this.extra = extra; this.it = null; this.tour = null; this.leg = null; this.order = null; this.left = -1; this.at = -Infinity }
    poll (road, car, stops, region, nowS) {
        if (this.it || !stops.length || (stops.length === this.left && nowS - this.at < RR_PARAMS.tourS)) return
        this.left = stops.length; this.at = nowS
        this.it = planGuideJob(road, car, stops, region, 100, this.order)
    }
    pump (budgetMs) {
        if (!this.it) return
        const r = stepJob(this.it, budgetMs)
        if (!r.done) return
        this.it = null
        if (r.value?.segments?.length) { this.tour = r.value; this.leg = { ...tourLeg(r.value), ...this.extra }; this.order = r.value.customers.map(c => c.id) }
    }
    /** Hand an unfinished plan's Held-Karp tables back (FEAT-267, _leaseHkTables). */
    cancel () { this.it?.return?.(); this.it = null }
}

/**
 * BUG-118 / BUG-260: guidance that follows the truck. Once it is RR_PARAMS.offM off a line for RR_PARAMS.offS, the line is
 * re-planned (plan(leg), by the caller) from the truck to the same destination. Guidance only: a job's route, par and
 * arrival never read it. A re-plan waits until the truck has moved offM from the last one, so a truck parked off the
 * tarmac does not plan every 2 s. `leg` is { base, ... } (base = the line in play); the tutorial's, the waypoint's and a
 * job's (BUG-260: it was fixed at accept) GPS lines all go through one instance.
 */
export class StrayGuide {
    constructor () { this.detour = null; this.offAt = 0 }   // detour: { base, route, x, z }
    /** The line to show for `base`: its re-plan from the truck when there is one. */
    line (base) { return this.detour && this.detour.base === base ? this.detour.route : base }
    tick (leg, v, nowMs, plan) {
        if (!leg) { this.detour = null; this.offAt = 0; return }
        const poly = this.line(leg.base)?.poly
        if (!poly?.length) return
        let off = Infinity
        for (const p of poly) off = Math.min(off, Math.hypot(p.x - v.x, p.z - v.z))
        if (off <= RR_PARAMS.offM) { this.offAt = 0; return }
        this.offAt ||= nowMs
        if (nowMs - this.offAt < RR_PARAMS.offS * 1000) return
        const d = this.detour
        if (d?.base === leg.base && Math.hypot(v.x - d.x, v.z - d.z) < RR_PARAMS.offM) return
        this.offAt = 0
        const route = plan(leg)
        // No plan (the truck off every road): keep the line, and the spot it failed at.
        this.detour = { base: leg.base, route: route?.segments?.length ? route : this.line(leg.base), x: v.x, z: v.z }
    }
}

/** BUG-260: the planner stop at a route's far end (its last segment's end, on the road), or null: the door a re-plan aims at. */
export function routeEndDoor (road, route) {
    const g = route?.segments?.at(-1)
    const p = g?.centerline?.pointAt(g.s1)
    return p && roadOrigin(road, p) && { ...roadOrigin(road, p), id: 'route-end' }
}

/**
 * FEAT-266/267: THE GUIDE — the shortest tour from the truck through `stops`, as a resumable planTourJob, or null when the
 * truck is off the network or nothing is left. Every stop is wanted: the job's own N, never a subset. The paper round's
 * re-plan (PaperRouteSystem._startReplan) and a demolition site's (main.js _updateSite, DEC-399) both plan through here.
 * `stops` need {id, aId, bId, s, x, z} (splitRoadGraph's point shape).
 */
export function planGuideJob (road, car, stops, region = null, margin = 100, prefer = null) {
    const origin = stops?.length ? roadOrigin(road, car) : null
    return origin ? planTourJob(road, origin, stops, stops.length, region, margin, prefer) : null
}

/**
 * Drain a planner job for up to `budgetMs` — at least one step, so a loaded frame slows it and never starves it (FEAT-63).
 * Returns the generator's last result: `.done` with `.value` the route once it has finished.
 */
export function stepJob (it, budgetMs) {
    const t0 = _now()
    let r
    do { r = it.next() } while (!r.done && _now() - t0 < budgetMs)
    return r
}

/**
 * FEAT-266: a tour's LEG to its first stop — what the in-world GPS draws, so each stop in turn carries the FEAT-218 turn
 * arrow (gps.js reads `customers.at(-1)`). `legM` is its length along the road. The tour itself when it has no first stop.
 */
export function tourLeg (line) {
    if (!line?.first) return line
    const segments = line.segments.slice(0, line.first.n)
    return { ...line, segments, customers: [line.first.c], legM: segments.reduce((a, g) => a + Math.abs(g.s1 - g.s0), 0) }
}

/**
 * A car's position as a planner stop: the same `{aId, bId, s}` shape Larry has. This is the one genuinely
 * new piece of machinery the sliced re-plan needs — everything else is the existing planner, driven
 * differently. main.js's tutorial GPS (BUG-118) plans from it too.
 *
 * queryNearest answers in (runKey, arc-along-run) and the planner wants a graph EDGE, so the edge is the
 * one whose arc span over that run contains the hit. Several edges can share a run (a merged deg-2 chain
 * reports its members), hence the span test rather than a key match. `snapM` is the search radius (FEAT-211: the map's
 * waypoint snaps from wherever it was dropped).
 */
export function roadOrigin (road, car, snapM = RR_PARAMS.snapM) {
    if (!road?.queryNearest || !car) return null
    const q = road.queryNearest(car.x, car.z, snapM)
    if (!q?.runKey) return null
    const g = road.networkGraph?.()
    if (!g?.edges) return null
    for (const [a, b, runKey] of g.edges) {
        if (runKey !== q.runKey) continue
        const ed = road.edgeParData(a, b)
        if (!ed?.centerline) continue
        const off = ed.arcOffset ?? 0
        const L = ed.arcLength ?? ed.centerline.length
        if (q.arcS < off - 1e-6 || q.arcS > off + L + 1e-6) continue
        return { id: 'origin:truck', aId: a, bId: b, s: q.arcS,
                 x: q.point.x, y: q.point.y, z: q.point.z }
    }
    return null
}

const _hkPool = []
/**
 * The Held-Karp scratch tables, leased rather than allocated (FEAT-63).
 *
 * At fifteen stops these are Float64Array(32768 × 15) ≈ 3.9 MB and Int16Array ≈ 1 MB. Allocating
 * five megabytes in the middle of a drive is a hitch in its own right and hands the collector a
 * large short-lived object immediately afterwards, which is the second hitch.
 *
 * There is normally exactly one lease and every job reuses it. The busy flag exists for the one
 * case that would otherwise corrupt a route silently: a synchronous `planTour` (a new route being
 * accepted) running while a sliced re-plan sits suspended mid-DP. That cannot happen today — a
 * re-plan is cancelled when the route ends — but "cannot happen today" is how this class of bug
 * ships, so the second caller gets its own tables instead of scribbling on the first one's.
 */
function _leaseHkTables (SZ, n) {
    const need = SZ * n
    let best = null
    for (const t of _hkPool) {
        if (!t.busy && t.dp.length >= need) { best = t; break }
    }
    if (!best) {
        best = { dp: new Float64Array(need), par: new Int16Array(need), busy: false }
        _hkPool.push(best)
    }
    best.busy = true
    return best
}

/** Node keys from `startK` to `goalK` inclusive, or null when the chain does not reach back. */
function _pathBack (prev, startK, goalK) {
    const out = []
    for (let k = goalK, n = 0; k != null && n < 512; k = prev.get(k), n++) {
        out.unshift(k)
        if (k === startK) return out
    }
    return null
}

/**
 * The road graph with Larry and `points` SPLICED IN as nodes at their (edge, arc) positions, inside
 * the region wall. The one road metric the paper route has: the planner routes on it, and placement
 * (poi.js buildHouses, through roadDistFromLarry) measures each house's band on it, so "1 km from
 * Larry" means the same drive in both places. Null when the network cannot hold Larry.
 *
 * `points` need {id, aId, bId, s}; a point whose edge crosses the wall is simply left out.
 */
export function splitRoadGraph (road, larry, points, region = null, margin = 100) {
    const g = road.networkGraph?.()
    if (!g?.edges?.length) return null

    const rMax = region ? region.r - margin : Infinity
    const inRegion = (p) => !region || Math.hypot(p.x - region.x, p.z - region.z) <= rMax
    const { posOf, idOf, adj } = buildGraphAdj(g, inRegion, region?.nodes)

    // A STOP IS A POINT ON A ROAD — not a junction, and not a whole street either.
    //
    // Both of the wrong answers were tried. Snapping each customer to the nearest END of its edge
    // left five of six customers never approached (a house sits mid-edge and can be most of a 640 m
    // street from either junction). Making the stop the whole EDGE fixed that and bought a worse
    // problem: the route then had to drive every customer's street end to end, so it ran past the
    // porch to finish the tarmac and turned around to come back — the owner drove exactly that.
    //
    // The honest model is the one the oracle already speaks: a customer is an (edge, arc) point, so
    // SPLIT the graph at those points. Each carrying edge becomes a chain a → c₁ → … → cₖ → b with
    // arc-length weights, Larry included, and then plain shortest paths do the right thing — the
    // route reaches the porch and carries on in whichever direction is actually shorter. Nothing
    // downstream needs to know: par already integrates partial edges by arc RANGE.
    const edgeKeyOf = (a, b) => {
        const ka = idKey(a), kb = idKey(b)
        return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
    }
    const edCache = new Map()
    const edgeData = (a, b) => {
        const key = edgeKeyOf(a, b)
        if (!edCache.has(key)) edCache.set(key, road.edgeParData(a, b) || null)
        return edCache.get(key)
    }

    // Gather the points to splice in, grouped by the edge that carries them.
    const onEdge = new Map()      // edge key → { aId, bId, ka, kb, pts: [{ id, s, cust }] }
    const addPoint = (q, cust) => {
        if (!q.aId || !q.bId) return false
        const ka = g.key(q.aId), kb = g.key(q.bId)
        if (!adj.has(ka) || !adj.has(kb)) return false       // edge crosses the region wall
        const ek = edgeKeyOf(q.aId, q.bId)
        if (!onEdge.has(ek)) onEdge.set(ek, { aId: q.aId, bId: q.bId, ka, kb, pts: [] })
        onEdge.get(ek).pts.push({ id: q.id, s: q.s, cust })
        return true
    }
    if (!addPoint(larry, null)) return null
    for (const c of points) addPoint(c, c)

    // THE SPLIT. Node degrees are read BEFORE the surgery — a spliced point is not a junction, and
    // an arrow raised at one would be the overlay inventing an intersection out of a house.
    const degOf = new Map()
    for (const [k, list] of adj) degOf.set(k, list.length)

    const ptKeyOf = new Map()     // point id → its node key in the split graph
    const ptInfo = new Map()      // node key → { ek, s } so segments can be cut at the right arc
    const edgeArc = new Map()     // edge key → { ed, off, L, kAtOff, kAtEnd }
    for (const [ek, e] of onEdge) {
        const ed = edgeData(e.aId, e.bId)
        if (!ed?.centerline) { onEdge.delete(ek); continue }
        const off = ed.arcOffset ?? 0
        const L = ed.arcLength ?? ed.centerline.length
        // Which node stands at arc `off`? Everything below is expressed in that orientation.
        const p0 = ed.centerline.pointAt(off)
        const pa = posOf.get(e.ka)
        const aAtOff = Math.hypot(p0.x - pa.x, p0.z - pa.z) < Math.hypot(p0.x - posOf.get(e.kb).x, p0.z - posOf.get(e.kb).z)
        const kAtOff = aAtOff ? e.ka : e.kb, kAtEnd = aAtOff ? e.kb : e.ka
        edgeArc.set(ek, { ed, off, L, kAtOff, kAtEnd })

        // Chain the points in arc order between the two real endpoints.
        const pts = e.pts
            .map(p => ({ ...p, s: Math.max(off, Math.min(off + L, p.s)) }))
            .sort((u, v) => u.s - v.s)
        const chain = [{ k: kAtOff, s: off }]
        pts.forEach((p, i) => {
            const k = `pt:${ek}:${i}`
            ptKeyOf.set(p.id, k)
            ptInfo.set(k, { ek, s: p.s })
            posOf.set(k, ed.centerline.pointAt(p.s))
            adj.set(k, [])
            chain.push({ k, s: p.s })
        })
        chain.push({ k: kAtEnd, s: off + L })

        // Unlink the two real endpoints from each other — the road between them now runs THROUGH
        // the spliced points, and leaving the direct link would offer a shortcut past the porch.
        for (const [x, y] of [[e.ka, e.kb], [e.kb, e.ka]]) {
            adj.set(x, (adj.get(x) || []).filter(l => l.to !== y))
        }
        // …and relink it as the chain. Weights are TRUE ARC — the same metric buildGraphAdj uses
        // for every other edge since BUG-52, so the spliced chain and the rest of the graph agree.
        for (let i = 0; i < chain.length - 1; i++) {
            const u = chain[i], v = chain[i + 1]
            const w = Math.abs(v.s - u.s)
            adj.get(u.k).push({ to: v.k, w })
            adj.get(v.k).push({ to: u.k, w })
        }
    }

    const larryK = ptKeyOf.get(larry.id)
    if (!larryK) return null
    return { adj, posOf, idOf, degOf, ptKeyOf, ptInfo, edgeArc, onEdge, edgeData, larryK }
}

/**
 * Metres of ROAD from Larry's door to each of `points`, by id — one Dijkstra over the split graph.
 * A point with no road back to Larry is absent from the map. Null when there is no graph at all.
 */
export function roadDistFromLarry (road, larry, points, region = null, margin = 100) {
    if (!road || !larry) return null
    const G = splitRoadGraph(road, larry, points, region, margin)
    if (!G) return null
    const { dist } = graphDijkstra(G.adj, G.larryK)
    const out = new Map()
    for (const [id, k] of G.ptKeyOf) {
        const d = dist.get(k)
        if (id !== larry.id && isFinite(d)) out.set(id, d)
    }
    return out
}

/**
 * Plan one route: order this tier's customers, route the whole thing, price it ONCE.
 *
 * Returns `{ customers, segments, poly, par, distance }` or null when the network cannot supply a
 * route (no Larry, no reachable customer, an edge the planner does not hold).
 *
 * COST: this is the expensive call — every edge the tour traverses is routed, and a fifteen-stop
 * route crosses many more edges than a point-to-point errand does. It runs once, behind Larry's
 * briefing cards, and never in the frame loop.
 *
 * @param {object} road      the planning RoadSystem (networkGraph + edgeParData)
 * @param {object} larry     the POI the route starts at — needs {aId, bId, s, x, z}
 * @param {Array}  allCust   the customers this route visits — poiSystem.customers(tier). WHO is on a
 *                           tier's route was decided when the houses were placed (buildHouses
 *                           stamps `paperTier`); the planner only orders and prices them.
 * @param {number} want      cap on how many of them to take (nearest-by-road chain from Larry)
 * @param {{x:number,z:number,r:number}|null} region  the story region wall, or null
 * @param {number} margin    keep the tour this far inside the wall
 */
export function planTour (road, larry, allCust, want, region = null, margin = 100) {
    const it = planRoundJob(road, larry, allCust, want, region, margin)
    let r = it.next()
    while (!r.done) r = it.next()
    return r.value
}

/**
 * BUG-134 (owner, 2026-11-07: option (a)): plan a ROUND, as a resumable job. A round over PAPER_PARAMS.maxRouteM is
 * planned again with one house fewer, until it fits; Held-Karp picks which house to leave off, so the shortest round
 * that fits wins. Everything that offers a round plans through this (planTour, the map card's preview), so the preview
 * is the round you get. The re-plan from the truck (FEAT-63) runs planTourJob itself and never drops a house: the
 * round was promised at the offer.
 */
export function* planRoundJob (road, larry, allCust, want, region = null, margin = 100) {
    for (let n = want; ; n--) {
        const r = yield* planTourJob(road, larry, allCust, n, region, margin)
        if (!r || r.distance <= PAPER_PARAMS.maxRouteM || n <= 1) return r
    }
}

/**
 * The planner itself, as a RESUMABLE job (FEAT-63).
 *
 * There is exactly one ordering algorithm in this file and this is it; `planTour` above is a thin
 * drain over the same generator. That is the whole reason the sliced re-plan is a small feature
 * rather than a risky one — a second planner would be free to drift from this one, and the gate
 * that compares them would be pinning two implementations instead of one.
 *
 * The yields are placed where the TIME is, and nowhere else. Measured on seed 6 the graph surgery
 * and the polyline build are sub-millisecond, so slicing them would buy nothing but state to get
 * wrong; the Dijkstras are ~0.1-0.2 ms each; and the Held-Karp mask loop is the whole 14 ms at
 * fifteen stops. So: one yield per Dijkstra, and one every HK_CHUNK masks. A single `next()` is
 * therefore always well under half a millisecond, which is what lets the pump honour a small
 * budget honestly rather than overshooting it by one enormous chunk.
 *
 * Same arguments, same return value as planTour.
 */
export function* planTourJob (road, larry, allCust, want, region = null, margin = 100, prefer = null) {
    if (!road || !larry || !allCust?.length || !(want > 0)) return null
    const G = splitRoadGraph(road, larry, allCust, region, margin)
    if (!G) return null
    const { adj, posOf, idOf, degOf, ptKeyOf, ptInfo, edgeArc, onEdge, edgeData, larryK } = G
    yield        // the surgery is done and it was sub-ms; everything expensive is below

    const searches = new Map()
    // `fresh` reports whether this call actually ran a search, so the loops below can yield only
    // when work happened rather than once per lookup.
    let fresh = false
    const searchFrom = (k) => {
        fresh = !searches.has(k)
        if (fresh) searches.set(k, graphDijkstra(adj, k))   // unbounded: one run answers "nearest customer" AND "by which roads"
        return searches.get(k)
    }

    // THE CANDIDATES (FEAT-141, owner 2026-10-21): every customer is deliverable, and the plotter
    // picks WHICH `want` of them as well as the order — the shortest route from Larry through any
    // `want`. Candidates are the reachable customers nearest Larry by road, capped at HELD_KARP_MAX
    // (placement makes at most the top rung's 15, so in practice that is all of them).
    const fromLarry = searchFrom(larryK).dist
    yield
    const order = allCust
        .filter(c => isFinite(fromLarry.get(ptKeyOf.get(c.id)) ?? Infinity))
        .sort((a, b) => fromLarry.get(ptKeyOf.get(a.id)) - fromLarry.get(ptKeyOf.get(b.id)))
        .slice(0, HELD_KARP_MAX)
    want = Math.min(want, order.length)
    if (!order.length) return null
    if (want === 1) order.splice(1)                      // one stop: the nearest, nothing to order

    // …WHICH `want` of them, and in WHICH ORDER: the SHORTEST, exactly. Held-Karp over the candidates,
    // grown only to `want` stops; the route is the cheapest state holding exactly `want` of them.
    //
    // 2-opt was not enough, and the reason is worth keeping. On an open path with a pinned start,
    // reversing a sub-run cannot rotate the sequence — turning A,B,C,D into D,A,B,C is not a
    // reversal of anything — so the very case that hurts most (one stop on the far side that ought
    // to be visited first) is outside the neighbourhood 2-opt can search. Held-Karp is exact and,
    // at fifteen stops, cheap: 2^15 × 15 states is a few million operations once per route, behind
    // the briefing cards. Above the ladder's top rung it falls back to the greedy order rather than
    // trying to allocate a 2^n table.
    {
        const keys = order.map(c => ptKeyOf.get(c.id))
        const n = keys.length
        const legLen = (a, b) => searchFrom(a).dist.get(b) ?? Infinity
        if (n > 1 && n <= HELD_KARP_MAX) {
            const D = []                                   // D[i][j] between stops
            for (let i = 0; i < n; i++) {
                // One row = at most one Dijkstra, run by its first lookup. Read before the row: `fresh` is the LAST
                // lookup's, which is cached by then (BUG-134: at 11 stops the rows never yielded).
                const fr = !searches.has(keys[i])
                D.push([])
                for (let j = 0; j < n; j++) D[i].push(i === j ? 0 : legLen(keys[i], keys[j]))
                if (fr) yield
            }
            const from = order.map(c => legLen(larryK, ptKeyOf.get(c.id)))
            const SZ = 1 << n
            // Borrowed, not allocated (FEAT-63): at fifteen stops these are ~3.9 MB + ~1 MB, and
            // allocating that mid-drive is its own hitch plus the GC event that follows it.
            const lease = _leaseHkTables(SZ, n)
            const { dp, par } = lease
            dp.fill(Infinity, 0, SZ * n)
            par.fill(-1, 0, SZ * n)
            try {
                for (let j = 0; j < n; j++) dp[(1 << j) * n + j] = from[j]
                const bits = (m) => { let c = 0; for (; m; m &= m - 1) c++; return c }
                for (let mask = 1; mask < SZ; mask++) {
                    // A state already holding `want` stops is an answer, never a step: no growing it.
                    if (bits(mask) >= want) { if ((mask & (HK_CHUNK - 1)) === 0) yield; continue }
                    for (let j = 0; j < n; j++) {
                        if (!(mask & (1 << j))) continue
                        const cur = dp[mask * n + j]
                        if (!isFinite(cur)) continue
                        for (let k = 0; k < n; k++) {
                            if (mask & (1 << k)) continue
                            const nm = mask | (1 << k)
                            const cand = cur + D[j][k]
                            if (cand < dp[nm * n + k]) { dp[nm * n + k] = cand; par[nm * n + k] = j }
                        }
                    }
                    // THE yield that matters — this loop is the entire 14 ms at fifteen stops.
                    if ((mask & (HK_CHUNK - 1)) === 0) yield
                }
                let bestM = -1, endJ = -1, bestT = Infinity
                for (let mask = 1; mask < SZ; mask++) {
                    if (bits(mask) !== want) continue
                    for (let j = 0; j < n; j++) if (dp[mask * n + j] < bestT) { bestT = dp[mask * n + j]; endJ = j; bestM = mask }
                }
                if (endJ >= 0 && isFinite(bestT)) {
                    const seq = []
                    for (let mask = bestM, j = endJ; j >= 0;) {
                        seq.unshift(order[j])
                        const pj = par[mask * n + j]
                        mask ^= (1 << j)
                        j = pj
                    }
                    // BUG-212 hysteresis: the order being followed (`prefer`, ids, the guide's remaining tour) is kept
                    // unless the best tour beats it by more than RR_PARAMS.keepM — the same tables price it.
                    const pi = prefer?.map(id => order.findIndex(c => c.id === id)).filter(i => i >= 0)   // the ones still owed
                    if (pi?.length === want) {
                        let cost = from[pi[0]]
                        for (let k = 1; k < pi.length; k++) cost += D[pi[k - 1]][pi[k]]
                        if (cost <= bestT + RR_PARAMS.keepM) seq.splice(0, seq.length, ...pi.map(i => order[i]))
                    }
                    order.splice(0, order.length, ...seq)
                }
            } finally {
                // finally, not a plain call: a job the pump abandons is closed by the generator
                // protocol (`.return()`), which runs this and hands the tables back. Without it an
                // abandoned re-plan would strand the lease and every later job would allocate.
                lease.busy = false
            }
        }
    }

    if (order.length > want) order.splice(want)       // never more stops than the round has

    // The node walk: Larry's point, then each stop in turn, along shortest paths through the split
    // graph. Consecutive duplicates collapse — two customers on one stretch share the road between.
    const walk = [larryK]
    let fromK = larryK
    for (const c of order) {
        const toK = ptKeyOf.get(c.id)
        if (toK === fromK) continue
        const prev = searchFrom(fromK).prev
        if (fresh) yield
        const leg = _pathBack(prev, fromK, toK)
        if (!leg) return null
        for (let i = 1; i < leg.length; i++) walk.push(leg[i])
        fromK = toK
    }

    // Which split-graph nodes are CUSTOMERS — so the segment that arrives at one can be marked as a
    // place the reference driver pulls up (par.js `stop`). Larry and the truck's own origin are
    // spliced points too and are deliberately NOT in here: you do not throw a paper at either.
    // A porch the route passes TWICE is one stop, not two: you throw on the first pass and drive
    // through on the way back. Consumed as the segments are built, so only the first arrival is
    // charged — without this a route that doubles back priced 13 stops for 12 customers.
    const custKeys = new Set(order.map(c => ptKeyOf.get(c.id)))
    // FEAT-266: the first porch the drive reaches, and how many segments get there — the GPS draws only that leg
    // (gpsLine), so each owed house in turn carries the FEAT-218 turn arrow (DEC-371's arrow, kept by DEC-398).
    const custAt = new Map(order.map(c => [ptKeyOf.get(c.id), c]))
    // FEAT-291: every porch in the order the drive reaches it — `n` segments and `p` poly points get there (a multi-drop
    // job cuts its legs at these). `first` is the head of it.
    const stopsAt = []

    const segments = [], poly = []
    const pushPoly = (cl, s0, s1) => {
        const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 25))
        for (let j = 0; j <= n; j++) {
            const p = cl.pointAt(s0 + (s1 - s0) * (j / n))
            poly.push({ x: p.x, z: p.z })
        }
    }

    // Turn each hop into an arc RANGE. A hop is either a whole edge between two real nodes, or a
    // stretch of a split edge with a spliced point at one or both ends.
    for (let i = 0; i < walk.length - 1; i++) {
        const uk = walk[i], vk = walk[i + 1]
        const uInfo = ptInfo.get(uk), vInfo = ptInfo.get(vk)
        let ek = uInfo?.ek ?? vInfo?.ek ?? null
        if (uInfo && vInfo && uInfo.ek !== vInfo.ek) return null      // not a real hop
        let ed, off, L, kAtOff
        if (ek) {
            ({ ed, off, L, kAtOff } = edgeArc.get(ek))
        } else {
            const a = idOf.get(uk), b = idOf.get(vk)
            if (!a || !b) return null
            ed = edgeData(a, b)
            if (!ed?.centerline) return null
            off = ed.arcOffset ?? 0
            L = ed.arcLength ?? ed.centerline.length
            const p0 = ed.centerline.pointAt(off), pu = posOf.get(uk)
            kAtOff = Math.hypot(p0.x - pu.x, p0.z - pu.z)
                   < Math.hypot(ed.centerline.pointAt(off + L).x - pu.x, ed.centerline.pointAt(off + L).z - pu.z)
                ? uk : vk
        }
        const arcOf = (k, info) => info ? info.s : (k === kAtOff ? off : off + L)
        const s0 = arcOf(uk, uInfo), s1 = arcOf(vk, vInfo)
        if (Math.abs(s1 - s0) < 1e-6) continue
        segments.push({
            centerline: ed.centerline, gradeAt: ed.gradeAt, s0, s1, runKey: ed.key,
            cellA: onEdge.get(ek)?.aId ?? idOf.get(uk), cellB: onEdge.get(ek)?.bId ?? idOf.get(vk),
            // A spliced point is a house, not an intersection — degree 2 keeps the overlay from
            // raising a turn arrow on somebody's front lawn.
            endDeg: vInfo ? 2 : (degOf.get(vk) ?? 3),
            // …but it IS a place you stop, and par has to know that even though the overlay must
            // not. The two flags say different things about the same point on purpose.
            stop: custKeys.delete(vk),
        })
        pushPoly(ed.centerline, s0, s1)
        if (segments.at(-1).stop) stopsAt.push({ n: segments.length, p: poly.length - 1, c: custAt.get(vk) })
    }
    if (!segments.length) return null

    // ONE par over the whole route (SM-INV-2) — and the reference driver COMES TO REST at every
    // porch, because the segments carry `stop`. Without that the oracle priced a fifteen-stop round
    // as an uninterrupted 73 km/h blast and the expediency bonus was unreachable by construction
    // (owner-reported 2026-08-14). No extra reference is needed: the stop is a property of the
    // route, so PAR_REF stays the one shared reference driver.
    const { time, distance } = computePar(segments)
    if (!(time > 0)) return null

    return { customers: order, segments, poly, polyCum: polyCumOf(poly), par: time, distance, edges: segments.length, first: stopsAt[0] ?? null, stopsAt }
}

// ── the mission ─────────────────────────────────────────────────────────────────────────────────

/**
 * The paper route, as a mission. A SIBLING of MissionSystem, not a mode inside it: that system is
 * shaped end-to-end around one start and one end (and four gates pin its settle path), whereas this
 * one has no destination at all — it has an inventory and fifteen porches.
 *
 * States:
 *   idle      nothing doing
 *   planning  the tour is being routed AND Larry is talking. Both have to finish before the offer
 *             can be shown, which is the point: the briefing is the cover for the routing.
 *   offer     the route, priced, with accept/decline
 *   staging   papers loaded, parked at Larry's, clock NOT running — same threshold a POI job uses
 *             (mission.js START_ZONE_R). You are on a pad facing whichever way you arrived, and the
 *             route should not be timing you while you turn around.
 *   running   papers in the truck, the clock running against par, until N are delivered or the deadline
 *   done      the result card, already settled
 *
 * Renderer-agnostic (the mission-panel pattern): it owns state, main.js owns the DOM.
 */
export class PaperRouteSystem {
    /**
     * @param {object} deps
     *   getRoad()    — the planning RoadSystem (a getter: main.js swaps instances on reseed)
     *   getPois()    — the PoiSystem (roster + customers)
     *   getRegion()  — the story region wall, or null
     *   getCar()     — the truck's position, for the start-zone threshold
     *   getTerms()   — economySystem.terms(); frozen at accept, exactly like a paid job
     *   getTargetR() — the delivery circle radius (POI_PARAMS.poiHouseTargetR)
     *   onSettle(payout, letter) — EconomySystem.settleFlat; the end-of-route money path
     *   onSpot(amount)  — EconomySystem.addSpot; accuracy money, banked as each paper lands
     *   onBriefing(done)  — play Larry's cards and call `done` when they are read
     *   setMapOpen(open)  — show/hide the 2D map, framed on the route (the offer's preview)
     *   onChange()   — repaint
     *   onEnd()      — the route is over: clear the papers off the lawns
     *   getClockH()  — FEAT-113: the world clock (DaySystem.clockH). The route's `elapsed` is world
     *                  time since the start line, and Larry's deadline (offer.dueH) is read on it.
     *                  Optional: without it (headless gates) elapsed sums the steps, nothing expires.
     */
    constructor ({ getRoad, getPois, getRegion, getCar, getSeed, getTerms, getTargetR,
                   onSettle, onSpot, onBriefing, setMapOpen, onChange, onEnd, getClockH }) {
        this._getClockH = getClockH ?? null
        this._onSpot = onSpot ?? (() => 0)
        this._setMapOpen = setMapOpen ?? (() => {})
        this._getRoad = getRoad
        this._getPois = getPois
        this._getRegion = getRegion ?? (() => null)
        this._getCar = getCar ?? (() => null)
        // getSeed() — world seed, for the export's per-500 m road-quality column (2026-08-17).
        this._getSeed = getSeed ?? (() => 0)
        this._getTerms = getTerms ?? (() => ({ payTier: 1 }))
        this._getTargetR = getTargetR ?? (() => 5)
        this._onSettle = onSettle ?? (() => null)
        this._onBriefing = onBriefing ?? ((done) => done())
        this._onChange = onChange ?? (() => {})
        this._onEnd = onEnd ?? (() => {})

        this.state = 'idle'
        this.error = null
        this.route = null        // THE CONTRACT: the tour as priced. customers, par.
        this.guide = null        // FEAT-63: THE LINE TO DRIVE, re-planned. Never carries par.
        this.run = null          // the live route — see accept()
        this.result = null
        this.giver = null        // the POI the route was taken from
        this.sizeIdx = 0         // FEAT-141: the chosen route size — an index into PAPER_PARAMS.tiers (≤ runPaper.tier)
        this.offer = null        // FEAT-67: the mission-board offer this route is (null outside the board)
        this._startZone = null   // the green threshold at Larry's while staging
        this._briefed = false
        this._planned = false

        // FEAT-63 re-plan state.
        this._rr = null          // the live sliced job, or null
        this._clock = 0          // seconds since the system last reset; drives the indicator only
        this._rrHideAt = 0       // …and the indicator's minimum display
        this._offRouteT = 0      // how long we have been off the line, in seconds
        this._checkT = 0         // trigger-poll accumulator
    }

    isActive () { return this.state !== 'idle' }
    /** True while the player is driving the route — the state everything else has to yield to. */
    isRunning () { return this.state === 'running' }
    /** Papers are aboard: staged at Larry's, or out on the route. */
    isCarrying () { return this.state === 'staging' || this.state === 'running' }

    /** The green threshold at Larry's while staging, or null. main.js draws it. */
    startZone () { return this.state === 'staging' ? this._startZone : null }

    /** How far past the start threshold the truck is; <= 0 means still inside it. */
    startZoneExitDist () {
        const z = this._startZone, car = this._getCar()
        if (!z || !car) return 0
        return Math.hypot(car.x - z.x, car.z - z.z) - z.r
    }

    /**
     * The route, in the shape the 2D map already draws a mission in ({start, end, poly}).
     *
     * The map drew every customer in the region but never the ROUTE, so there was no way — in game
     * or in a screenshot — to see which houses were on it or what line it took. That made a routing
     * complaint impossible to answer without rebuilding the region headlessly and guessing the
     * region centre. A route you cannot see is a route you cannot report a bug about.
     */
    markers () {
        // Whenever a route EXISTS — the offer included, exactly like MissionSystem.markers(). Seeing
        // the line before you accept is most of the point of an offer: it is the difference between
        // "nine customers, 7.9 km" as a number and as a shape you can decide about.
        const r = this.line()
        if (this.state === 'idle' || !r?.poly?.length) return null
        return { start: r.poly[0], end: r.poly[r.poly.length - 1], poly: r.poly }
    }

    /**
     * FEAT-30 calibration export for a finished paper round — the same `rangersim-run-export/2`
     * shape a point-to-point job produces, through the same shared builder (`buildRunExport`), so
     * both mission types land in one corpus and `test/calibrate-par.mjs` needs no special case.
     *
     * Why this exists [owner, 2026-08-17]: there was no way to save a paper round at all, so the
     * report that the route "seems too easy time-wise" could not be checked against data — par
     * cannot be fitted to a mission type that leaves no record.
     *
     * `extra.paper` carries what only this mission type knows and what a par fit actually needs.
     * The round is priced with a full STOP at every porch (planTour sets `stop`), so customer count
     * is a first-class term in its par rather than dressing.
     */
    exportRun (note = '') {
        const e = this._lastExport, r = this.result
        if (!e || !r || r.expired || r.outOfPapers) return null   // FEAT-113/141: an unfinished round has no run to describe
        const ratio = r.par > 0 ? r.elapsed / r.par : 0
        return buildRunExport({
            note,
            segs:  e.segments,
            result: {
                elapsed_s: +r.elapsed.toFixed(2), par_s: +r.par.toFixed(2),
                ratio: +ratio.toFixed(3), letter: r.letter,
                margin_s: +(r.par - r.elapsed).toFixed(2),
            },
            edges: e.edges,
            start: { x: +e.start.x.toFixed(1), z: +e.start.z.toFixed(1), heading_rad: 0 },
            end:   e.customers[e.customers.length - 1] ?? { x: 0, z: 0 },
            trace: e.trace,
            seed:  this._getSeed(),
            extra: {
                mission_type: 'paper_route',
                paper: {
                    size:          r.customers,   // FEAT-141: the round's N (any N of the customers)
                    customers:     r.customers,
                    delivered:     r.delivered,
                    coverage:      +r.coverage.toFixed(3),
                    mean_accuracy: +r.meanAccuracy.toFixed(3),
                    complete:      !!r.complete,
                    payout:        r.payout,
                    spot:          r.spot,
                },
            },
        })
    }

    /**
     * THE LINE THE PLAYER SHOULD DRIVE — the re-planned guide if there is one, otherwise the tour
     * as priced. This is what the GPS points along and what the 2D map draws.
     *
     * Deliberately NOT `this.route`, and the split is the whole safety property of FEAT-63:
     * `route` is the CONTRACT (who is on the round, what par is) and nothing in the re-plan path
     * may touch it, while `guide` is only a shape to follow. Scoring and the result card read
     * `route`; the renderers all read this.
     */
    line () { return this.guide ?? this.route }

    /**
     * FEAT-266: the in-world GPS's line — `line()` cut at its first porch. The map draws the whole tour; the GPS
     * draws the leg to the next house on it, so that house carries the turn arrow (gps.js reads `customers.at(-1)`).
     * Cached per line: gps.js re-bakes on a new OBJECT, so the same line must hand back the same leg.
     */
    gpsLine () {
        const l = this.line()
        if (!l?.first) return l
        if (this._leg?.src !== l) this._leg = { src: l, leg: tourLeg(l) }
        return this._leg.leg
    }

    /**
     * DEC-398: the POOL a round is planned from — the top rung's customers (customers(tier) is everyone placement
     * stamped at or below it). Every rung's N come from here, and only the round's planned N ever count or show.
     */
    _pool () { return this._getPois()?.customers(PAPER_PARAMS.tiers.length - 1) ?? [] }

    /** The customers on THIS route — not the region's. Read-only. */
    routeCustomers () { return this.route?.customers ?? [] }
    /** Has this customer already had their paper? */
    isDelivered (id) { return !!this.run?.hits.has(id) }

    /**
     * What a paper landed at accuracy `q` just earned, in dollars (FEAT-61, owner 2026-08-14).
     *
     * The FARE IS NOT IN HERE, and that is the honest choice rather than an omission: the fare
     * depends on when you finish, so quoting a share of it mid-route would be a promise the route
     * can still take back. This is the money already banked for that throw — which is
     * exactly the thing accuracy buys, and the reason it is worth showing the instant it lands.
     */
    paperValue (q) {
        if (!this.run || !this.route) return 0
        return tipPerPaper(this.route.par, this.run.n, this.run.payTier) * q
    }

    /** Papers still in the truck. Zero does not end the route; the last one LANDING does. */
    stock () { return this.run ? this.run.stock : 0 }
    delivered () { return this.run ? this.run.hits.size : 0 }

    /** FEAT-133: is a customer still owed a paper within r metres of (x, z)? (The pad's throw gate.) */
    owedWithin (x, z, r) {
        if (this.state !== 'running') return false
        return this.route.customers.some(c => !this.run.hits.has(c.id) && Math.hypot(c.x - x, c.z - z) < r)
    }
    /**
     * FEAT-311: metres left along the line the GPS follows (line(): the guide's tour from the truck) from (x, z) — to the
     * next porch still owed, and to the last — or null. mission.js _tourLeft's measure: the leg is matched on its own
     * slice of the line, the total adds the line past that porch (the tour ends at its last porch).
     */
    distancesLeft (x, z) {
        const l = this.state === 'running' ? this.line() : null
        const i = l?.polyCum ? l.stopsAt?.findIndex(s => !this.run.hits.has(s.c.id)) ?? -1 : -1, f = l?.stopsAt?.[i]
        if (!f) return null
        // BUG-258: matched from the porch before it (every one before f is delivered). On Larry's own round (before the
        // guide's tour from the truck lands) seed 1's line on the rounded ridges passes the same road twice before the next
        // porch, and the second pass matched the first: the number rose for 250 m.
        const leg = routeLeftM(l, x, z, f.p, i > 0 ? l.stopsAt[i - 1].p : 0)
        return [leg, leg + l.polyCum.at(-1) - l.polyCum[f.p]]
    }
    /** Seconds on the route's clock so far. Elapsed, not remaining: the HUD states the deadline as a clock time (SM-INV-3). */
    elapsed () { return this.run ? this.run.elapsed : 0 }

    /**
     * Take the route from Larry. Routing starts NOW and the briefing plays over the top of it: the
     * cards are two screens of reading the player has to do anyway, so the tour gets that long for
     * free (owner ruling). The offer is held until BOTH are finished, so a slow plan reads as a
     * long-winded uncle rather than as a hang.
     */
    open (giver, offer = null, sizeIdx = runPaper.tier) {
        if (this.state !== 'idle' || !giver) return
        this.giver = giver
        this.offer = offer
        // the top unlocked size by default; setSize() picks a smaller one. FEAT-62's scenario opens on its own rung.
        this.sizeIdx = Math.max(0, Math.min(sizeIdx, runPaper.tier))
        this.error = null
        this.result = null
        this.route = null
        this.guide = null
        this.run = null
        this._briefed = false
        this._planned = false
        this.state = 'planning'
        this._onChange()

        this._onBriefing(() => { this._briefed = true; this._maybeOffer() })
        // Off this tick so the briefing card is on screen before the routing blocks the thread.
        setTimeout(() => this._plan(), 0)
    }

    _plan () {
        if (this.state !== 'planning') return
        try {
            const larry = this.giver
            // FEAT-141 / DEC-398: the plotter picks the N with the shortest route from the pool, and only those N count.
            this.route = planTour(this._getRoad(), larry, this._pool(), customersForTier(this.sizeIdx),
                                  this._getRegion(), 100)
            if (!this.route) this.error = 'no route could be routed from here'
        } catch (e) {
            console.warn('[paper] tour planning failed', e)
            this.error = String(e && e.message || e)
            this.route = null
        }
        this._planned = true
        this._maybeOffer()
    }

    _maybeOffer () {
        if (this.state !== 'planning' || !this._planned || !this._briefed) return
        if (!this.route) { this.state = 'idle'; this._onChange(); return }
        this.state = 'offer'
        // The preview. Fires here, not on arrival at the pad: before this moment there is nothing
        // to look at, because the tour is still routing behind Larry's briefing cards.
        this._setMapOpen(true)
        this._onChange()
    }

    /** FEAT-141: the route sizes the player may choose — every rung up to the top unlocked one. */
    sizes () { return PAPER_PARAMS.tiers.slice(0, Math.min(runPaper.tier, PAPER_PARAMS.tiers.length - 1) + 1) }

    /**
     * FEAT-141: drive a different unlocked size. Re-plots on the spot (a few ms at the top size —
     * the briefing has already been read), and keeps the old plot if the new one cannot route.
     */
    setSize (idx) {
        if (this.state !== 'offer' || idx === this.sizeIdx || idx < 0 || idx >= this.sizes().length) return
        const r = planTour(this._getRoad(), this.giver, this._pool(), customersForTier(idx), this._getRegion(), 100)
        if (!r) return
        this.sizeIdx = idx
        this.route = r
        this._setMapOpen(true)
        this._onChange()
    }

    /**
     * Take the papers. Terms freeze here, exactly like a paid job's do — but the CLOCK does not
     * start here: you are parked on Larry's pad. It starts when you drive out of the threshold.
     */
    accept () {
        if (this.state !== 'offer' || !this.route) return
        const terms = this._getTerms() || { payTier: 1 }
        this.run = {
            n:        this.route.customers.length,   // FEAT-141: the round ends at the Nth delivery
            sizeIdx:  this.sizeIdx,
            stock:    stockForTier(this.sizeIdx),
            inFlight: 0,
            elapsed:  0,
            t0H:      0,              // FEAT-113: the world clock at the start line
            dueH:     this.offer?.dueH ?? null,   // FEAT-113: stamped by the board's take()
            expired:  false,
            payTier:  terms.payTier ?? 1,
            // Frozen WITH the day tier, for the same reason (FEAT-53): the rank ramp is part of the
            // deal you accepted. Now that the letter IS the par ratio, a route straddling midnight
            // would otherwise be graded on tomorrow's tighter thresholds.
            thresholds: terms.thresholds ?? RANK_THRESHOLDS_DEFAULT,
            hits:     new Map(),      // customer id → q, one entry per delivered customer
            trace:    [],             // driven-trace rows at TRACE_HZ (FEAT-30 calibration export)
            traceTick: 0,
            spotPaid: 0,              // Σ the cents onSpot banked — the result card's accuracy money (FEAT-53)
        }
        this._startZone = { x: this.giver.x, z: this.giver.z, y: this.giver.y ?? 0, r: START_ZONE_R }
        this.state = 'staging'
        this._setMapOpen(false)     // you have seen it; now drive
        this._onChange()
    }

    /**
     * FEAT-42: the round in hand as plain data, or null (no papers aboard, or a round from outside
     * the board). Papers in the air are not kept — they already left the stock — and neither are the
     * ones on the lawns: those are scenery, the hits are the record.
     */
    snapshot () {
        if (!this.isCarrying() || !this.offer) return null
        const { hits, trace, traceTick, inFlight, ...run } = this.run
        return { offerId: this.offer.id, giverId: this.giver.id, state: this.state, par: this.route.par,
                 sizeIdx: this.sizeIdx, run: { ...run, hits: [...hits] } }
    }

    /**
     * FEAT-42: put a saved round back in hand. The plot is re-run from Larry's at the same size
     * over the same customers, so it is the route that was taken; par is the saved one regardless —
     * the contract never re-prices. Returns false when no tour plans.
     */
    resume (giver, offer, s) {
        this.sizeIdx = s.sizeIdx ?? Math.min(runPaper.tier, s.run.sizeIdx ?? runPaper.tier)
        const route = planTour(this._getRoad(), giver, this._pool(), customersForTier(this.sizeIdx), this._getRegion(), 100)
        if (!route) return false
        route.par = s.par
        this.giver = giver
        this.offer = offer
        this.route = route
        this.guide = null
        this.result = null
        this.error = null
        this.run = { ...s.run, inFlight: 0, hits: new Map(s.run.hits), trace: [], traceTick: 0 }
        this._startZone = { x: giver.x, z: giver.z, y: giver.y ?? 0, r: START_ZONE_R }
        this._briefed = this._planned = true
        this.state = s.state
        this._startReplan('resume', true)   // the line from here to whoever is still owed
        this._onChange()
        return true
    }

    /** Hand the papers back. */
    decline () {
        if (this.state !== 'offer') return
        this._reset()
    }

    /** Dismiss the result card. */
    dismiss () {
        if (this.state !== 'done') return
        this._reset()
    }

    /**
     * FEAT-67: CANCEL the round — the player phones Larry. The cancel button is the only caller:
     * leaving the route or the region never cancels (owner, 2026-09-27). Returns the board offer id
     * so main.js can lock Larry's slot; nothing settles. Like a POI job it ends on its result card
     * (owner, 2026-10-15): "abandoned", $0, and the papers left in the truck; the papers come off
     * the lawns when the card is dismissed.
     */
    cancel () {
        if (!this.isCarrying()) return null
        const id = this.offer?.id ?? null
        this.result = { abandoned: true, elapsed: this.elapsed(), delivered: this.delivered(),
                        customers: this.route.customers.length, stock: this.stock() }
        this._cancelReplan()
        this.state = 'done'
        this.run = null
        this._lastExport = null
        this._onChange()
        return id
    }

    /**
     * FEAT-113: sign off a round whose deadline passed — the "mission expired" button, pressed
     * parked. Nothing settles (spot money already banked stays banked); the result card says so.
     * The board locked Larry's slot at the deadline itself.
     */
    expire () {
        if (!this.run?.expired || !this.isCarrying()) return null
        this._cancelReplan()
        this._rrHideAt = 0
        this.result = { expired: true, dueH: this.run.dueH }
        this.state = 'done'
        this.run = null
        this._onChange()
        return this.offer?.id ?? null
    }

    /** Leaving the region / the run: drop everything WITHOUT settling. */
    abort () {
        if (this.state === 'idle') return
        this._reset()
    }

    _reset () {
        // The papers stay on the lawns until the route is PUT DOWN, not until it ends. Clearing
        // them at the settlement would erase the trail of the route you just drove at the exact moment
        // the card asks you to look at how it went.
        const hadPapers = this.state === 'running' || this.state === 'done'
        // Declining or dismissing takes the preview down with the offer that raised it.
        if (this.state === 'offer') this._setMapOpen(false)
        this._cancelReplan()
        this._offRouteT = this._checkT = 0
        this._rrHideAt = 0
        this.state = 'idle'
        this.route = null
        this.guide = null
        this.run = null
        this.giver = null
        this.offer = null
        this.error = null
        this._startZone = null
        this._briefed = this._planned = false
        if (hadPapers) this._onEnd()
        this._onChange()
    }

    /** DEC-289: a parked step spends the round's time though the world clock stands still (MissionSystem.spendParked). */
    spendParked (dH) {
        const run = this.run
        if (!this.isCarrying() || !run || run.expired || !(dH > 0)) return false
        if (this.state === 'running') run.t0H -= dH
        if (!Number.isFinite(run.dueH)) return false
        run.dueH -= dH
        return true
    }

    /** Clocked off the fixed step. Two comparisons and a counter — nothing else happens per frame. */
    update (dt) {
        this._clock += dt
        // FEAT-113: past Larry's deadline the round is dead in hand until signed off (expire()).
        const run = this.run
        if (run && run.dueH != null && !run.expired && this._getClockH?.() >= run.dueH) {
            run.expired = true
            this._cancelReplan()
            this._onChange()
        }
        if (run?.expired) return
        if (this.state === 'staging') {
            // One distance check. Crossing the threshold is what starts the route — the same rule,
            // and the same green ring, a POI job uses.
            if (this.startZoneExitDist() > 0) {
                this.state = 'running'; run.elapsed = 0; run.t0H = this._getClockH?.() ?? 0
                this._onChange()
            }
            return
        }
        if (this.state !== 'running') return
        run.elapsed = this._getClockH ? (this._getClockH() - run.t0H) * secPerGameH() : run.elapsed + dt
        // Driven trace at TRACE_HZ, downsampled off the 60 Hz step — the same sampler a POI job
        // runs, so the two mission types produce directly comparable calibration exports. Cheap:
        // a 4-minute round is ~2400 rows, small next to the topology array.
        if ((this.run.traceTick++ % TRACE_DIV) === 0) {
            const c = this._getCar()
            if (c) this.run.trace.push(traceRow(c, this.run.elapsed))
        }
        this._replanTick(dt)
        // The clock only accumulates. The Nth porch or the empty truck ends the round (recordLanding),
        // the deadline expires it (above), or the player cancels it (FEAT-67).
    }

    // ── FEAT-63: the GPS always shows the shortest way to finish ────────────────────────────────
    /**
     * WHY THE GUIDE IS ALLOWED TO DISAGREE WITH PAR (owner, 2026-08-11).
     *
     * Par is frozen at accept and priced over the tour as planned (SM-INV-2). The moment the player
     * leaves that tour it stops being a route they are driving and becomes only a number they are
     * measured against — and the shortest way to finish from where they ACTUALLY are is therefore
     * their best remaining chance of coming in under it. Guiding them faithfully back along a line
     * they have already abandoned would be withholding help from someone who is already behind.
     *
     * So the guide re-plans and par never does. The two are not in tension; the second is the
     * reason for the first.
     */
    isRerouting () { return (!!this._rr && !this._rr.quiet) || this._clock < this._rrHideAt }

    /**
     * Is there a job to pump? Distinct from isRerouting() on purpose: a delivery's re-plan is
     * QUIET — it still has to be computed, but it is bookkeeping rather than news, and flashing
     * RECALCULATING after every paper would train the player to ignore the one time it matters.
     */
    hasReplan () { return !!this._rr }

    /**
     * Spend up to `budgetMs` of this frame's spare time on the live re-plan. Returns true while a
     * job is still outstanding. main.js calls this with whatever the frame did not use.
     *
     * At least one `next()` runs per call even on a zero budget, so a permanently loaded frame
     * cannot starve the job — it only slows it. And because a single `next()` is bounded (one
     * Dijkstra, or HK_CHUNK masks — both well under half a millisecond at fifteen stops), honouring
     * a small budget does not depend on the caller guessing the chunk size right.
     */
    pumpReroute (budgetMs = 2) {
        if (!this._rr) return false
        const r = stepJob(this._rr.it, budgetMs)
        if (!r.done) return true

        const job = this._rr
        this._rr = null
        const route = r.value

        // THE STALENESS GUARD. The job planned from where the truck WAS. At the measured ~120 ms
        // and 20 m/s that is under three metres, so this should never fire — it is here for a
        // frame-rate collapse, and it logs when it fires precisely because it means the budget
        // model was wrong somewhere.
        //
        // Measured against the CAR's own start position, not the origin the planner used. Those are
        // different points — the origin is snapped to the road — so comparing the two would call a
        // truck parked 60 m off the tarmac permanently stale and re-plan it forever, burning the
        // frame budget for as long as it sat there. The gate caught exactly that.
        //
        // One retry, then take what we have. A route planned from a hundred metres back is a little
        // stale at its first turn and completely fine after that; a re-plan that will not converge
        // is worse than either.
        const car = this._getCar()
        const drifted = car && Math.hypot(car.x - job.cx, car.z - job.cz) > RR_PARAMS.staleM
        if (drifted && !job.retry) {
            console.warn('[paper] re-plan went stale in flight — planning again from here')
            this._startReplan(job.reason, job.quiet, true)
            return !!this._rr
        }
        if (route?.segments?.length) {
            this.guide = route
            this._onChange()
        } else {
            // BUG-47: on a seed where the graph strands part of the region a re-plan can reach
            // nobody. Keep the previous line — a player mid-route must never be left without one.
            console.warn('[paper] re-plan produced no route — keeping the previous line')
        }
        return false
    }

    /** Poll the two triggers. O(customers) plus one polyline scan, four times a second. */
    _replanTick (dt) {
        if (!this.route || this._rr) return
        this._checkT += dt
        if (this._checkT < RR_PARAMS.pollS) return
        this._checkT = 0

        // TRIGGER T (FEAT-266, DEC-398) — the shortest remaining tour can change under a truck that never left the
        // line (it drove past an owed house without a throw), so re-plan it quietly every tourS. Nothing special-cases
        // the miss: going back is on the new line exactly when it is the shorter tour.
        this._tourT = (this._tourT ?? 0) + RR_PARAMS.pollS
        if (this._tourT >= RR_PARAMS.tourS) { this._tourT = 0; this._startReplan('tour', true); return }

        // TRIGGER B — genuinely off the line, for long enough that it is a wrong turn and not a
        // wide corner or a lay-by.
        const lat = this._latToLine()
        if (lat > RR_PARAMS.offM) {
            this._offRouteT += RR_PARAMS.pollS
            if (this._offRouteT >= RR_PARAMS.offS) { this._offRouteT = 0; this._startReplan('off route') }
        } else {
            this._offRouteT = 0
        }
    }

    /**
     * Distance from the truck to the line, from the baked polyline's vertices. Quantised by the
     * polyline's own ~25 m spacing, which is why RR_PARAMS.offM is comfortably larger than that — this
     * decides "wrong turn or not", and it does not need to be exact to do that.
     */
    _latToLine () {
        const poly = this.line()?.poly, car = this._getCar()
        if (!poly?.length || !car) return 0
        let best = Infinity
        for (let i = 0; i < poly.length; i++) {
            const d = (poly[i].x - car.x) ** 2 + (poly[i].z - car.z) ** 2
            if (d < best) best = d
        }
        return Math.sqrt(best)
    }

    /**
     * Start (or restart) a sliced re-plan of everything still undelivered.
     * `quiet` suppresses the indicator — see hasReplan().
     */
    _startReplan (reason, quiet = false, retry = false) {
        if (this.state !== 'running' || !this.route || !this.run) return
        // FEAT-266 (DEC-398, replacing BUG-194's nearest house): the GUIDE is the shortest tour from the truck
        // through exactly the round's planned houses still owed — candidates and `want` are that set, so it can
        // never reach for a house off the route. The priced tour, par and the deadline are untouched: this is
        // `guide`, never `route`.
        const left = this.route.customers.filter(c => !this.run.hits.has(c.id))
        const car = this._getCar()
        const keep = this.line().customers.filter(c => !this.run.hits.has(c.id)).map(c => c.id)   // BUG-212: the order followed
        const it = planGuideJob(this._getRoad(), car, left, this._getRegion(), 100, keep)
        if (!it) return              // nothing owed, or off the network entirely; try again on the next poll

        this._cancelReplan()
        this._rr = {
            it,
            // cx/cz is where the TRUCK was, which is what the staleness guard measures against;
            // the planner's origin is the road point nearest it, and the two are not the same place.
            cx: car.x, cz: car.z, reason, quiet, retry,
        }
        if (!quiet) this._rrHideAt = this._clock + RR_PARAMS.minShowS
        this._onChange()
    }

    /**
     * Drop a job. `.return()` rather than dropping the reference: the generator's `finally` hands
     * the Held-Karp tables back, and an abandoned job that never ran it would strand the lease and
     * make every later re-plan allocate five megabytes of its own.
     */
    _cancelReplan () {
        this._rr?.it?.return?.()
        this._rr = null
    }

    /**
     * A paper leaves your hand. Returns false when there are none left — the caller must not throw.
     * Stock is spent HERE and not at the landing: a paper in the air is a paper you no longer have,
     * and a route that ended on the throw before the last one landed would be counting wrong.
     */
    takePaper () {
        if (this.state !== 'running' || this.run.expired || this.run.stock <= 0) return false   // FEAT-113
        this.run.stock--
        this.run.inFlight++
        return true
    }

    /** Put a paper back: the solver produced no flight, so no throw happened. */
    refundPaper () {
        if (this.state !== 'running' || this.run.inFlight <= 0) return
        this.run.stock++
        this.run.inFlight--
    }

    /**
     * Score one landing against the route.
     *
     * Returns `{ customer, dist, q, credited, already }` for a paper that reached someone's circle,
     * `{ dist, q: 0 }` for a miss, or null when no route is running.
     *
     * NEAREST CUSTOMER ON THE ROUTE, credited ONCE. A second paper onto a porch that already has one
     * is not a second delivery — it is a paper spent, which is what the spares are for.
     */
    recordLanding (x, z) {
        if (this.state !== 'running') return null
        this.run.inFlight = Math.max(0, this.run.inFlight - 1)
        if (this.run.expired) return null   // FEAT-113: a paper in the air at the deadline scores nothing
        const R = this._getTargetR()
        let best = null, bd = Infinity
        for (const c of this.route.customers) {   // DEC-398: only the round's planned N count (FEAT-141's any-customer rule is gone)
            const d = Math.hypot(c.x - x, c.z - z)
            if (d < bd) { bd = d; best = c }
        }
        const q = best ? accuracyScore(bd, R) : 0
        let credited = false, already = false
        if (best && q > 0) {
            if (this.run.hits.has(best.id)) already = true
            else { this.run.hits.set(best.id, q); credited = true }
        }
        // The route ends on the LAST PAPER, not on the last throw: the last porch and the inventory
        // are the only two ways out, and an empty truck with one still in the air is neither yet.
        // What that throw just banked, quoted to the player on landing. Zero unless it credited —
        // a paper onto a porch that already has one is spent, and saying it earned something would
        // be the read-out lying about the one number it exists to show.
        // BANKED ON THE SPOT (owner, 2026-08-15). Accuracy money is paid the instant the paper
        // lands, not at the settlement, so the figure the read-out quotes is already in the wallet —
        // and the end-of-route payout is left a pure function of the clock.
        const pay = credited ? this._onSpot(this.paperValue(q)) : 0
        this.run.spotPaid = Math.round((this.run.spotPaid + pay) * 100) / 100
        // FEAT-141: the round ends at the Nth delivery — or, out of papers short of N, it is over.
        if (this.run.hits.size >= this.run.n || (this.run.stock <= 0 && this.run.inFlight <= 0)) {
            const out = { customer: best, dist: bd, q, credited, already, pay }
            if (this.run.hits.size >= this.run.n) this.finish(); else this.outOfPapers()
            return out
        }
        // FEAT-63 / BUG-48: RE-PLAN ON EVERY DELIVERY, not only on an out-of-order one.
        //
        // The old rule — "delivering in order leaves the remaining suffix optimal, so don't bother"
        // — was true about OPTIMALITY and wrong about the line. A served customer stayed on the
        // guide, and `advanceProgress` is a nearest-point projection rather than a ratchet, so
        // turning round and driving back the way you came walked `s` backwards and re-lit the
        // chevron lattice pointing at a porch that already had its paper (owner-reported, seed 90).
        //
        // The invariant that fixes it is not "re-plan when the order is wrong", it is THE LINE ONLY
        // EVER CONTAINS PEOPLE WHO ARE STILL OWED A PAPER. Re-planning here is how that is kept,
        // and it costs nothing the player can see: quiet, so no RECALCULATING flashes for something
        // that is not a wrong turn, and the previous line stays up for the ~120 ms it takes.
        if (credited) this._startReplan('delivered', true)
        return { customer: best, dist: bd, q, credited, already, pay }
    }

    /**
     * FEAT-141: out of papers short of N — the round is over, settled exactly like a deadline that
     * passed: accuracy money already banked stays; no fare, no letter, no rung. The board's slot
     * stays taken and locks at the deadline, as an expired round's does.
     */
    outOfPapers () {
        if (this.state !== 'running') return
        this._cancelReplan()
        this._rrHideAt = 0
        this.result = { outOfPapers: true, delivered: this.run.hits.size, customers: this.run.n, spot: this.run.spotPaid }
        this.state = 'done'
        this.run = null
        this._lastExport = null
        this._onChange()
    }

    /**
     * The empty truck or the last porch. Prices the route, settles it through the one money path,
     * and moves the ladder.
     */
    finish () {
        if (this.state !== 'running') return
        // FEAT-63: a re-plan in flight is answering a question the route no longer has. Dropping it
        // here also stops the indicator sticking: _clock only advances while papers are aboard, so
        // a job left alive past the end would hold RECALCULATING on screen over the result card.
        this._cancelReplan()
        this._rrHideAt = 0
        const n = this.run.n
        const accuracies = [...this.run.hits.values()]
        const r = scoreRoute(accuracies, n, this.run.elapsed, this.route.par, this.run.payTier,
                             PAPER_PARAMS, this.run.thresholds)
        const settled = this._onSettle(r.payout, r.letter) || {}
        // FEAT-141: B or better on the TOP unlocked size — a smaller round does not climb the ladder.
        const advanced = advancesTier(r) && this.run.sizeIdx === runPaper.tier
        if (advanced && runPaper.tier < PAPER_PARAMS.tiers.length - 1) runPaper.tier++
        this.result = {
            ...r,
            spot:      this.run.spotPaid,   // what was banked, to the cent — not re-priced from Σq
            customers: n,
            delivered: accuracies.length,
            elapsed:   this.run.elapsed,
            par:       this.route.par,
            payout:    settled.payout ?? Math.round(r.payout * 100) / 100,
            base:      r.base,          // to the cent, base + tip === payout (splitPayout)
            tip:       r.tip,
            points:    settled.points ?? 0,
            award:     settled.award ?? null,   // DEC-291: the item the round earned, if any — the result card offers it (cost already set by onSettle)
            advanced,
            nextTier:  advanced ? customersForTier() : null,
        }
        // Stash what the calibration export needs BEFORE the run object goes: the trace lives on
        // `run`, and `run` is about to be nulled. (FEAT-30, extended to the paper route 2026-08-17 —
        // there was previously no way to record a paper round at all, so par could not be fitted
        // against one.)
        this._lastExport = {
            segments: this.route.segments,
            edges:    this.route.edges,
            trace:    this.run.trace,
            start:    { x: this.giver?.x ?? 0, z: this.giver?.z ?? 0 },
            customers: this.route.customers.map(c => ({ x: +(c.x ?? 0).toFixed(1), z: +(c.z ?? 0).toFixed(1) })),
        }
        this.state = 'done'
        this.run = null
        this._onChange()
    }
}
