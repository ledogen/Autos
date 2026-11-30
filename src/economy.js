// ── FEAT-53: the story-mode economy spine — payout, wallet, mission points ────────────────
//
// Implements the RATIFIED performance model (DESIGN.md "The performance model", 2026-08-01):
//
//     ratio  = elapsed / par                    (par = referenceTime × PAR_SLACK — see par.js)
//     max    = k × par × payTier                the most a job can pay (payTier = regionTier — FEAT-168)
//     tip    = clamp((TIP_ZERO − ratio) / (TIP_ZERO − FULL_TIP_RATIO), 0, 1)     share of the tip pool
//     payout = max × (BASE_FRAC + (1 − BASE_FRAC) × tip)
//
// THE LINE, RE-CUT [owner, 2026-09-30 — SM-INV-4 amended; supersedes the 2026-08-16 anchors]:
//   • COMPLETION ALONE PAYS HALF THE MAX. `baseFrac` 0.5 — the guaranteed BASE PAY every offer card
//     quotes. A job can be failed on time (a D) and still settle it. There is no time limit.
//   • THE CLOCK EARNS THE OTHER HALF, AS A TIP. The whole tip at the day-1 S threshold (ratio 0.652,
//     `fullTipRatio`) and faster — the max is a hard ceiling, there is nothing above it. Half the
//     tip exactly at par (ratio 1.0, the C/D line), so a bare C pays base + 25 % of max = 75 %.
//     `tipZero` is SOLVED from that, never picked: (z − 1)/(z − fullTipRatio) = 0.5 ⇒
//     z = 2 − fullTipRatio = 1.348. Between par and z a near-miss D still earns a shrinking tip
//     (the payout stays continuous in ratio — no cliff at the pass line); past z a D is base only.
//   • k IS THE MAX RATE, anchored to the owner's day-1 numbers on the AVERAGE region-1 job:
//     completion $5, max $10. The average job is par 180 s = 3 game hours — MEASURED 2026-09-30
//     (303 anchored rolls through the real planner, seeds 6 + 90: mean 182 s, median 182 s), and
//     the owner ruled that length right: with the drive to the next giver and the odd stop for
//     food or parts, two such jobs fill the working day. So k = 10/180 $ per par-second. (The
//     run-shape "~5–7 h" figure was the plan; the measurement is the fact — re-measure before
//     moving k, never re-anchor k to a nominal length.)
//   • BREAK-EVEN IS A DAY, NOT A RATIO [owner, 2026-09-30]. A day's costs are 1.5 × the reference
//     job's base pay — $7.50 on day 1, scaling with dayTier while the pay does not (FEAT-168). Two jobs driven poorly ($5 + $5) or
//     one driven very well ($10) make a good day; one at-par C ($7.50) is exactly level. Nothing
//     in this module charges that cost — it is the anchor SM-3's repair/upkeep prices are authored
//     against, and it REPLACES the old "$13-19 region-1 day" (two break-even jobs at the old k).
//     This retires "break-even is the B/C boundary" and "par loses money" (2026-08-16).
//   • A JOB never charges the player: the loss past the base is the day and the wear. Money leaves
//     the wallet only by spend() — fuel at the pump and the tow (FEAT-50), the first debits.
//
// WHAT SCALES AND WHAT DOES NOT. PAY IS LOCKED TO THE REGION (FEAT-168, owner 2026-11-05: "payment
// shouldnt scale with the day but item costs and fuel should... otherwise there is no incentive to
// hurry up and collect good deeds"). This is FEAT-117's ratified "dayTier leaves pay" (DESIGN.md
// 2026-10-14) without its reputation multiplier, which stays parked in FEAT-117. COSTS ride the day:
// parts, repairs, the tow and fuel are × dayTier. So a day's work buys less as the run drags on, and
// the deeds gate is the thing to hurry for. Base and tip are both shares of the same max, so the tip
// keeps its share of the PAY; against the day's costs it shrinks, by design. What does NOT move is the pair of
// RATIOS the tip is earned between. SM-INV-4: payout is continuous in the ratio and rank is display
// only, so money must never be a function of the letter. `fullTipRatio` is pinned to region 1's
// time S threshold (RANK_TABLE.time), so an S earns the whole tip.
//
// SM-INV-2 — the difficulty ramp lives HERE, never in par. The rank thresholds step by REGION
//   (RANK_TABLE, owner 2026-10-21 — design-amendments-2026-10-21-mission-recut.md §11b; the day
//   ramp on the letters is retired). The day moves only dayTier. NOTHING in this module can reach
//   computePar: par is priced once, by geometry, and never moves.
// SM-INV-3 — this module computes numbers. Rank is display bucketing (par.js gradeRun), shown on
//   on the result card and, since FEAT-87, live on the rank-timer strip as boundary proximity
//   (never digits); nothing here renders, and no consumer may derive an ETA/countdown from these
//   values.
// SM-INV-14 — progress is MISSION POINTS: 1 at B or better, ½ at C, 0 at D, on EVERY type's own
//   letter (FEAT-138 — haul's count, freight's kg, fragile's health, courier's time). Run-layer,
//   resets with the run. Points buy access (region gating, SM-4); money buys parts (SM-3).
//
// Isolation discipline (the story.js / day.js rule): imports NOTHING. Day arrives through the
// deps adapter; thresholds flow OUT to par.js's gradeRun as an argument. Headless by nature.
//
// ECONOMY_PARAMS lives here, deliberately NOT in RANGER_PARAMS: an economy key landing in that
// object would re-route the whole world every time a payout tunable moved (the same reason
// DAY_PARAMS and POI_PARAMS stand apart).

/**
 * Tunables. ⚠ PROVISIONAL (FEAT-53, 2026-08-01) — the owner's balancing pass (Phase D) replaces
 * these; the SHAPE is ratified, the numbers are not.
 *
 * ⚠ THE PAYOUT LINE WAS RE-CUT 2026-09-30 (module header). The `k` / `breakEven` / `payoutZero`
 * bullets below are the HISTORY of the retired line — `breakEven` and the cap no longer exist, and
 * k is now the MAX rate (10/180 $ per par-second, header), not the break-even rate. They stay because they explain how the
 * rank bands and the tier table got their values, which the re-cut did not touch.
 *
 * Derivation notes:
 *   • k is a pure currency-scale choice (break-even is an identity under SM-INV-4 — one day's
 *     maintenance is DEFINED as k × the day's par-seconds at the break-even ratio, so any k
 *     balances). 0.30 $/s was derived 2026-08-02 against the mu-0.90 par scale.
 *     RE-DERIVED 2026-08-16 for the re-anchor: k_new = k_old × breakEven = 0.30 × 0.80 = 0.24.
 *     The derivation: a day spent driving at the break-even ratio b covers real time T, so its
 *     par-time is T/b; requiring k_new × (T/b) × m(b) = k_old × T with m(b) = 1 gives k_new =
 *     k_old × b. This holds the dollar VALUE of a break-even day fixed across the re-anchor, so
 *     the $130-190 region-1 day and SM-3's repair bills authored against it stay valid — even
 *     though par itself grew by PAR_SLACK and mu dropped 0.90 → 0.80.
 *     RE-DERIVED AGAIN 2026-09-07 by the SAME rule, for the v2 band re-cut (see par.js
 *     RANK_THRESHOLDS_DEFAULT): breakEven rode B from 0.80 to 0.85, so k ∝ b gives
 *     k = 0.024 × 0.85/0.80 = 0.0255. A break-even day is worth exactly the same dollars as before
 *     — 0.024 × T/0.80 === 0.0255 × T/0.85 === 0.03·T — which is the whole point of the rule: the
 *     letters moved, the wage did not.
 *   • dayTierTable is the COST curve since FEAT-168 (pay left it). RE-CUT 2026-11-05 to
 *     1.065^(d−1): day 7 = 1.46×, day 12 = 2.0×, day 20 = 3.3×. The old ×1.15/day curve (2.66 by
 *     day 8, a ~5× asymptote) reached 3.68× by day 12, the owner's expected region-1 run length:
 *     a day's costs (1.5 × a base pay) would be $27.60 against ~$20 for two top jobs at flat pay.
 *     At 1.065, two average B jobs (~$17.80) still clear day 12's $15 of costs.
 *   • payoutZero was re-solved alongside breakEven in the 2026-09-07 re-cut, from the SAME anchor
 *     that fixed it at 1.20 before: par (ratio 1.0) pays exactly half a unit. m(1) = 0.5 with
 *     b = 0.85 gives (z − 1)/(z − 0.85) = 0.5 ⇒ z = 1.15. Consequence worth knowing: the anchors
 *     now sit 0.30 of ratio apart instead of 0.40, so the payout LINE is ~33% steeper — margin is
 *     worth more per unit of ratio, while both anchor VALUES are unchanged. That steepening falls
 *     out of the band re-cut; it was not a separate decision.
 *   • C is pinned at exactly 1.0 in every region: par is the pass line by definition (the 2026-08-16
 *     re-anchor). The day ramp that once tightened S/A/B by day (rankDayLate, −0.02 by day 20)
 *     retired 2026-10-21 (FEAT-138); thresholds step by region instead (RANK_TABLE).
 */
/** The cost curve for a per-day growth g: g^(day − 1) for days 1..30, to the cent. */
export const dayTierCurve = (g) => Array.from({ length: 30 }, (_, i) => Math.round(g ** i * 100) / 100)

export const ECONOMY_PARAMS = {
    // THE MAX RATE [owner, 2026-09-30]: $ per second of par a job pays at its ceiling (an S drive),
    // before the day/region tier. Anchored to the day-1 AVERAGE job — par 180 s (measured), region
    // 1 — completing for $5 and maxing at $10. Pure currency scale: every ratio and relative price
    // is independent of it. (History: 0.30 → 0.24 → 0.024 → 0.0255 as the BREAK-EVEN rate of the
    // retired line; see the docblock above.) FEAT-69 (owner, 2026-11-06): PAR_SLACK 1.15 → 1.495 made
    // that same average job's par 180 × 1.3 = 234 s, so k ÷ 1.3 holds its $5 / $10 — pay at each letter's
    // line stays put, and only the times move.
    k:            10 / 234,

    // The payout line, as named anchors rather than magic numbers in the formula (module header).
    baseFrac:     0.5,    // completion alone: this share of the max is guaranteed — the card's "Base pay"
    fullTipRatio: 0.652,  // the whole tip at this ratio and faster — MUST equal RANK_TABLE.time[0].S (gated)
    tipZero:      1.348,  // where the tip runs out — SOLVED: 2 − fullTipRatio, so par earns half (gated)
    // FEAT-139: health a fragile line eases per km of route, per tier (owner, 2026-10-24: 3 / 2 / 1 points/km).
    fragileLinePerKm: { veryFragile: 0.03, fragile: 0.02, sturdy: 0.01 },

    // GAME-FEEL REVIEW 2026-10-23 (R-01): the run opens with the LAST PAYCHECK from the burger joint —
    // opening.md's own proposed flavour ("a closing door, not a floor"). One max day-1 job's worth. It
    // exists for a structural reason: the haul yard sells its stock up front (FEAT-114 §5b) and a $0
    // wallet made the always-on yard the first disabled button a new player meets. Scales with
    // nothing: a fixed day-1 sum.
    startCash:    10,
    // GAME-FEEL REVIEW 2026-10-23 (R-02): the good deeds that open the expedition camp (FEAT-103,
    // owner 2026-10-19: "gated by 6 good deeds"). The ONE copy: the run HUD's "2 / 6", the result
    // card's tally and the intro card all read it. FEAT-103 reads it when the camp lands.
    // DEC-120 (owner, 2026-11-13): 6, chosen over FEAT-168's agent default of 10.
    campDeeds:    6,

    // ── FEAT-138 RANK THRESHOLDS, BY TYPE AND REGION [owner, 2026-10-21] ──────────────────────
    // Every type ranks on its own axis (design-amendments-2026-10-21-mission-recut.md §1–2, §11b).
    // Each list is indexed by region (1-based → [0]); past the list holds the last entry, the
    // regionTier clamp. Keyed by region, NEVER by the day and NEVER by the player's truck (FEAT-112:
    // offers are the same for every vehicle). Read through rankTable().
    RANK_TABLE: {
        // A RATIO (elapsed/par), lower is better — courier, papers, the one-piece fetch (FEAT-132).
        // Region 1 MUST equal par.js RANK_THRESHOLDS_DEFAULT (this module imports nothing, so it's a
        // mirrored constant — the economy gate asserts the equality). B widened 0.85 → 0.87 (owner,
        // 2026-10-01). C is par in every region. R2/R3 PROVISIONAL: the owner may tighten them
        // slightly ("I could maybe see wanting to scale timing slightly as well").
        time: [
            { S: 0.652, A: 0.707, B: 0.794, C: 1.00 },   // FEAT-69 rank spread (owner, 2026-11-06; par.js)
            { S: 0.652, A: 0.707, B: 0.794, C: 1.00 },   // PROVISIONAL
            { S: 0.652, A: 0.707, B: 0.794, C: 1.00 },   // PROVISIONAL
        ],
        // PIECES DELIVERED, higher is better, per haul cargo (one yard per region, each its own cargo).
        // S = a BRIMMING stock-Ranger bed, MEASURED 2026-10-22 by test/measure-haul-brim.mjs: the game's
        // loader, the truck parked square, 5 seeds per N; the bed is full to the rail at ~20–21, N 26
        // is the largest load whose heap stays within half a bundle of the rail (N 28 mounds), and a
        // median 25 of those stay aboard → S 25. A/B/C = 85/70/55 % of S, rounded UP (a whole bundle
        // clears a line). R2/R3 PROVISIONAL: later regions' cargo sets S past brimming (§11b).
        haul: {
            firewood: [
                { S: 25, A: 22, B: 18, C: 14 },
                { S: 25, A: 22, B: 18, C: 14 },   // PROVISIONAL
                { S: 25, A: 22, B: 18, C: 14 },   // PROVISIONAL
            ],
        },
        // KG DELIVERED, higher is better. PROVISIONAL — the owner play-tests and signs off. S / A are
        // 125 / 100 % of the Ranger's 570 kg rating (FEAT-112). GAME-FEEL REVIEW 2026-10-24 (R-18, owner:
        // "freight should always give at least half a good deed … full over ~300 kg"): B is the old C
        // line (285 kg, half the rating; FEAT-69, owner 2026-11-17: an even 300 kg, the median freight post) and C is ZERO — a strapped load always arrives, so every
        // freight job earns at least ½ a deed and a light load is a lighter deed, never none. R2/R3 S
        // sits past what the stock truck can legally carry (that region's upgrades reach it).
        freight: [
            { S: 712, A: 570, B: 300, C: 0 },   // PROVISIONAL
            { S: 712, A: 570, B: 300, C: 0 },   // PROVISIONAL
            { S: 712, A: 570, B: 300, C: 0 },   // PROVISIONAL
        ],
        // CONDITION ON ARRIVAL (health 0..1), higher is better, PER FRAGILITY TIER (owner, 2026-10-23,
        // lever A: the harder cargo gets the easier line; the tier is data/offers.js `tier`). Read
        // through fragileLines(), which eases every line by fragileLinePerKm per km of route. The
        // same in every region (§11b: later regions post more sensitive cargo instead), so ONE row
        // each. Whole percents: the card and the HUD print them, so "83%" is exactly 0.83. Fragile is
        // the old single row (FEAT-97, a letter per ~1/15 below 90 %); very fragile and sturdy signed
        // off by the owner, 2026-10-24.
        fragile: {
            veryFragile: [{ S: 0.80, A: 0.72, B: 0.64, C: 0.56 }],
            fragile:     [{ S: 0.90, A: 0.83, B: 0.77, C: 0.70 }],
            sturdy:      [{ S: 0.95, A: 0.90, B: 0.85, C: 0.80 }],
        },
    },

    // THE END-OF-RUN PAYOUT CEILING [measured 2026-08-17 at the then k 0.024 — RESOLVED by regionMult
    // below; the figures are that day's, and region-1 par now measures ~3 h]. The owner's stated targets are ~$5-15
    // per mission at the start and ~$500-1500 at the end — a ~100× spread. The economy cannot
    // deliver that, and k cannot fix it, because k scales BOTH ends equally. The whole spread comes
    // from two multipliers: the day tier (1.00 → 4.58 by day 20) and mission length (region 1 par
    // ~5-7 in-game h → region 6 ~12 h, and 1 in-game hour is 60 s real at dayLengthSec 1440). That
    // is 4.58 × 2 ≈ 9× total. Measured end-of-run mission at k 0.024: ~$85, not $500-1500.
    // Closing it needs a structural change, not a tuning one: raise the tier asymptote well past
    // its ratified ~5× ceiling, make late missions far longer, or add a per-region multiplier
    // (a new dial). All three are owner decisions — do not pick one here.
    //
    // ── PER-REGION PAYOUT MULTIPLIER [owner, 2026-08-17] ──────────────────────────────────────
    // 1-based by region index; region 7+ holds the last entry. THE reason to push into new country.
    //
    // Why this exists and dayTier does not cover it (owner's reasoning, recorded because it is the
    // whole point): dayTier rises to keep pace with escalating maintenance, so reward and cost climb
    // together and a run that merely survives longer nets nothing. Progression has to come from
    // somewhere the treadmill cannot follow — and that is the region. Moving to harder country is a
    // CHOICE the player earns with mission points, and the payout step is what makes it worth
    // making. (Region and day do correlate through the run schedule, but the step is earned, not
    // accrued.)
    //
    // Geometric, ×~1.64 per region, 1 → 12 across the ratified six. Solved from the owner's stated
    // end targets: a day-20 region-6 mission (par ~720 s, tier 4.58, a B drive) pays ~$1000 at
    // regionMult 12, against ~$9 for a day-1 region-1 job — the ~100× spread k alone could not
    // reach (see the ceiling note above, now resolved by this dial).
    //
    // ⚠ NOT YET FED A REAL INDEX. Multi-region progression is FEAT-28 / milestone SM-4 and does not
    // exist — story.js builds exactly ONE bounded region. `EconomySystem` takes the index through
    // its deps adapter (`getRegion`), which currently returns 1 everywhere, so this table is inert
    // until SM-4 lands. It is built now so the economy is not the thing blocking that milestone.
    regionMult: [1.0, 1.6, 2.7, 4.4, 7.3, 12.0],

    // COST multiplier per run day, 1-based; day 31+ holds the last entry. tier(1) === 1 is the anchor:
    // day-1 prices are the authored ones. Parts, repairs, the tow and fuel ride it; pay does not
    // (FEAT-168). 1.065^(d−1), to the cent [DEFAULT] (derivation in the docblock above).
    // FEAT-296: the growth is the difficulty's cost row (data/difficulty.js; src/difficulty.js rebuilds the table).
    dayTierTable: dayTierCurve(1.065),

    // ── FEAT-50 THE TOW [owner, 2026-10-16] — USER-OWNED ─────────────────────────────────────
    // Out of fuel and parked, the Recovery chip offers a tow to the nearest place that sells fuel.
    // Price = (flat call-out + per-km) × dayTier, so it rides the same treadmill as everything else.
    // NEAR-PROHIBITIVE by design (DESIGN.md "Death & the tow decision"): $10 + $2/km makes a 2 km
    // tow $14 on day 1 — about two at-par jobs — and the hours are the other half of the bill.
    towFlat:       10,    // $ — call-out fee
    towPerKm:      2,     // $ per km of tow (straight line to the destination)
    towBaseHours:  3,     // game h — the wait for the truck: you're in the boonies, 3 h at least (owner, 2026-10-23)
    towHoursPerKm: 0.5,   // game h per km — the haul itself
    // FEAT-162 amendment 5 (owner, 2026-11-05): the mobile tire service is the shop's parts + labour ×
    // this, plus towFlat, × dayTier; it waits as the tow from the nearest shop would (src/recovery.js).
    roadsideMarkup: 1.5,  // [DEFAULT]
}

/** Rank colours (DEC-559, replacing DESIGN.md's white A): S blue, then A·B·C·D = olive · mustard · orange · red, the Roamer palette. */
export const RANK_COLOR = { D: '#C4302A', C: '#B5622A', B: '#A8862A', A: '#556B1C', S: '#2F6FA8' }

// ── Pure functions ─────────────────────────────────────────────────────────────────────────

/**
 * Payout multiplier for a REGION (1-based). Clamps both ends: region <1 reads as 1, past the table
 * holds the last entry. Pure step function, exactly like dayTier — the two multiply.
 */
export function regionTier (region) {
    const t = ECONOMY_PARAMS.regionMult
    const i = Math.min(Math.max(1, Math.floor(region || 1)), t.length) - 1
    return t[i]
}

/** DEC-364: the day number every ECONOMY reader (dayTier, expeditionGrade, fuel jitter, moon) counts in. DEC-360 renumbered the
 *  run for the player's eyes (free will opens on day 1, was day 0); for the same time since free will opened this returns the
 *  old number, so no cost, gate or grade moved. Anything new keyed on the day number takes `econDayOf(daySystem.day())`. */
export const econDayOf = (day) => day - 1

/** Payout multiplier for a run day. Step function of the table; past the table's last day holds; day <1 clamps. */
export function dayTier(day) {
    const t = ECONOMY_PARAMS.dayTierTable
    const i = Math.min(Math.max(1, Math.floor(day)), t.length) - 1
    return t[i]
}

/**
 * FEAT-138: a type's rank thresholds in a region — `kind` 'time' | 'freight', or 'haul' / 'fragile' with the
 * cargo id. Region clamps like regionTier: <1 reads as 1, past the list holds the last entry.
 */
export function rankTable (kind, region, cargoId) {
    const T = ECONOMY_PARAMS.RANK_TABLE
    const rows = Array.isArray(T[kind]) ? T[kind] : T[kind][cargoId]   // haul by cargo, fragile by tier
    return rows[Math.min(Math.max(1, Math.floor(region || 1)), rows.length) - 1]
}

/**
 * FEAT-139: a fragile job's {S, A, B, C} health lines — its tier's row, each line eased by
 * its tier's fragileLinePerKm per km of the planned route (owner, 2026-10-23; per tier 2026-10-24). More road is more chances at the
 * few big hits that dominate damage, so a long drive is a little more forgiving; a short one, the most
 * lucrative per minute, keeps the full line. Whole percents, floored at 0. `km` is frozen with the
 * route, so the card, the HUD and the settle read the same lines.
 * ponytail: linear in km, uncapped — a region-1 route is a few km; cap it if long routes reach 0.
 */
export function fragileLines (region, tier, km) {
    const t = rankTable('fragile', region, tier)
    const d = ECONOMY_PARAMS.fragileLinePerKm[tier] * Math.max(0, km || 0)
    const ease = (x) => Math.max(0, Math.round((x - d) * 100) / 100)
    return { S: ease(t.S), A: ease(t.A), B: ease(t.B), C: ease(t.C) }
}

/**
 * The SM-INV-4 payout line [RE-CUT 2026-09-30 — module header]. Continuous in ratio — the rank
 * letter is a display skin over this curve, never an input to it. Returns 0 for any degenerate
 * input (par ≤ 0, non-finite ratio): a mispriced or broken route pays nothing rather than NaN-ing
 * the wallet.
 *
 * Bounded on both sides: never below the base (`baseFrac` of the max — completion alone), never
 * above the max (the whole tip, at `fullTipRatio` and faster). Both anchors are fixed — see the
 * module header on why money must never follow the letters.
 */
export function payoutFor(par, ratio, tier) {
    if (!isFinite(par) || par <= 0 || !isFinite(ratio) || !isFinite(tier)) return 0
    const P = ECONOMY_PARAMS
    const tip = Math.min(Math.max((P.tipZero - ratio) / (P.tipZero - P.fullTipRatio), 0), 1)
    return P.k * par * tier * (P.baseFrac + (1 - P.baseFrac) * tip)
}

/**
 * FEAT-67: the "Base pay" an offer card quotes — THE GUARANTEED AMOUNT [owner, 2026-09-29]:
 * `baseFrac` of the job's max under `payTier`, times the offer's cash multiplier (BONUS_PAY_MULT on
 * a bonus offer, else 1). It is what settle() pays for a drive slow enough that the tip has run
 * out, and every faster drive pays this plus a tip.
 *
 * Rounded to the cent exactly the way settle() rounds, so the offer card and the result card can
 * never disagree by a cent. Recomputed on every call from ECONOMY_PARAMS — never cached — because the
 * balancing pass retunes those tables and a quote frozen at roll time would lie.
 */
export function basePay (par, payTier, payMult = 1) {
    if (!isFinite(par) || par <= 0 || !isFinite(payTier)) return 0
    return _cents(ECONOMY_PARAMS.baseFrac * ECONOMY_PARAMS.k * par * payTier * payMult)
}

/**
 * GAME-FEEL REVIEW 2026-10-23 (R-03): the two numbers the offer card quotes — the guaranteed base and
 * the most the drive can pay (base + the whole tip pool × tipMult). Both to the cent, the base
 * exactly basePay() so the result card still answers it. Restores the 2026-08-17 "pay range on the
 * card" (struck 2026-09-30 for a base-only quote): a tip the player can see is a tip they can plan
 * toward; one they can't is a surprise, which is nice once and then just hidden information.
 */
export function payRange (par, payTier, payMult = 1, tipMult = 1) {
    const base = basePay(par, payTier, payMult)
    const line = _cents(payoutFor(par, 0, payTier) * payMult)   // ratio 0: the whole tip
    return { base, max: _cents(base + (line - base) * tipMult) }
}

/**
 * The payout as the two cards state it [owner, 2026-09-29]: `base` is the guaranteed amount the
 * offer card quoted (basePay), `tip` is everything the line paid above it, `total` is what the
 * wallet receives. Rounded to the cent the way settle() rounds, and the split is exact to the
 * cent — base + tip === total in whole cents — so the result card's rows always sum to what was
 * paid. The subtraction runs in integer cents: in float dollars 7.33 − 5.17 is not 2.16. tip ≥ 0
 * by construction: the line never pays below its floor, and rounding is monotone.
 */
export function splitPayout (par, ratio, payTier, payMult = 1, tipMult = 1) {
    const lineC = Math.round(payoutFor(par, ratio, payTier) * payMult * 100)
    const baseC = Math.min(lineC, Math.round(basePay(par, payTier, payMult) * 100))   // min: a non-finite ratio pays 0 for both
    // FEAT-96: `tipMult` scales the tip ALONE (freight tips less — data/offers.js FREIGHT_TIP_MULT).
    const tipC  = Math.round((lineC - baseC) * tipMult)
    return { base: baseC / 100, tip: tipC / 100, total: (baseC + tipC) / 100 }
}

/**
 * FEAT-97 / FEAT-138: fragile pay (owner, 2026-10-21 — design-amendments-2026-10-21-mission-recut.md
 * §3–4, reversing the 10-14/10-15 condition tip and guaranteed base). HALF the base is guaranteed and
 * the other half × health: "the cargo is always worth delivering as long as it's not destroyed". The
 * tip is SPEED, the time line's tip at `ratio` like every other type — speed pays, and speed breaks
 * the load. Destroyed (health 0) has failed and pays nothing. Integer cents, so base + tip === total
 * exactly, as splitPayout guarantees.
 */
export function splitFragilePayout (par, ratio, health, payTier, payMult = 1, tipMult = 1) {
    const h = isFinite(health) ? Math.min(1, Math.max(0, health)) : 0
    if (h <= 0) return { base: 0, tip: 0, total: 0 }
    const line = splitPayout(par, ratio, payTier, payMult, tipMult)
    const baseC = Math.round(line.base * 100 * (0.5 + 0.5 * h))
    const tipC = Math.round(line.tip * 100)
    return { base: baseC / 100, tip: tipC / 100, total: (baseC + tipC) / 100 }
}

/**
 * DEC-403 (owner, 2026-11-17): what the first `k` of a demolition job's `n` targets have paid of its `base` —
 * n equal shares to the cent, the rounding remainder on the last, so the n shares sum to the base exactly.
 */
export function sharesPaid (base, n, k) {
    const baseC = Math.round(base * 100), shareC = Math.floor(baseC / n)
    return (k >= n ? baseC : Math.max(0, k) * shareC) / 100
}

/** Rank letters, best first. Index order IS the "or better" order bonusEarned reads. */
export const RANKS = ['S', 'A', 'B', 'C', 'D']

/**
 * FEAT-67: is an offer's bonus earned by this letter? A gate of X is earned at X or better; 'S' is
 * S only; D never earns (D exists to tell you that you were slow), whatever the gate says.
 */
export function bonusEarned (letter, gate) {
    const i = RANKS.indexOf(letter), g = RANKS.indexOf(gate)
    if (i < 0 || g < 0 || letter === 'D' || gate === 'D') return false
    return i <= g
}

/** SM-INV-14: 1 point at B or better, ½ at C, 0 at D. Never a function of time taken. */
export function pointsFor(letter) {
    if (letter === 'S' || letter === 'A' || letter === 'B') return 1
    if (letter === 'C') return 0.5
    return 0
}

// ── Run-layer state ────────────────────────────────────────────────────────────────────────

/**
 * SM-INV-12 run-layer state — a SIBLING of day.js's `runState`, deliberately not a field on it.
 * runState's contract is "advances only at day/sleep boundaries"; the wallet moves at mission
 * settlement, which is not such a boundary, so putting money there would falsify that contract
 * (and the day-clock gate that pins it). Same layer, different clock. Resets on run reset.
 *
 * halfPoints is an INTEGER (points × 2): points accrue in halves (SM-INV-14), and summing 0.5
 * floats across a 20-mission run invites 4.999999 at a region gate that asks for 5.
 */
/**
 * expedition-rewards option 4 (owner, 2026-11-07: "2, 3 and 4. great ideas"): the five requisition lines' grades and
 * the days the run took make one EXPEDITION GRADE on the win card [DEFAULT]: the lines' mean (S 4 · A 3 · B 2 · C 1 ·
 * D 0), plus `perDay` for every day under `days` (the owner's 12-day run, rank-spread-knock 2026-11-06) and minus it
 * for every day over, clamped to D..S and rounded to the nearest letter.
 */
export const EXPEDITION = { days: 12, perDay: 0.25 }
const GRADE_PTS = { S: 4, A: 3, B: 2, C: 1, D: 0 }
/** A letter's points (S 4 … D 0), −1 for none: compares two grades. */
export const gradePoints = (g) => GRADE_PTS[g] ?? -1
export function expeditionGrade (grades, day) {
    const mean = grades.reduce((a, g) => a + (GRADE_PTS[g] ?? 0), 0) / Math.max(1, grades.length)
    const pts = Math.max(0, Math.min(4, mean + (EXPEDITION.days - day) * EXPEDITION.perDay))
    return pts >= 3.5 ? 'S' : pts >= 2.5 ? 'A' : pts >= 1.5 ? 'B' : pts >= 0.5 ? 'C' : 'D'
}

export const runEconomy = {
    money: 0,        // dollars, to the CENT. Every mutation rounds to 2 dp so a run's worth of
                     // additions cannot drift into 20.700000000000003 — see addSpot()
    halfPoints: 0,   // mission points × 2
    missions: 0,     // settled (paid) missions this run
    // FEAT-146: the run summary's rows. Earned is derived (money + spent − startCash − pocket), so no counter.
    ranks: { D: 0, C: 0, B: 0, A: 0, S: 0 },   // settled missions by letter
    spent: 0,        // dollars out through spend(), to the cent
    freeRepairs: 0,  // expedition-rewards option 2: the crew's line at A or better — repairs owed at a bench for nothing
    // FEAT-184 (DEC-150): a played tutorial holds the last paycheck back until its end and runs on pocket change.
    pocket: 0,           // the pocket change given on top of startCash (so Earned subtracts it too)
    paycheckDue: false,  // the last paycheck is still to be paid (payPaycheck)
}

/** Round to whole cents. Money is added a paper at a time now, so drift is a real hazard. */
const _cents = (v) => Math.round(v * 100) / 100

/**
 * Money as the player reads it (owner, 2026-08-15): cents below $100, whole dollars at or above.
 * Small change matters when a single paper is worth $5.17 and the wallet is the score; by three
 * figures the cents are noise on a number you are reading at a glance.
 */
export function formatMoney (v) {
    const n = isFinite(v) ? v : 0
    return n < 100
        ? n.toFixed(2)
        : Math.round(n).toLocaleString('en-US')
}

export class EconomySystem {
    /**
     * @param {object} deps - adapter into main.js (keeps this module free of engine imports):
     *   getDay() — current 1-based run day (daySystem.day()); defaults to day 1 so headless
     *              gates and free roam get day-1 terms without constructing a DaySystem.
     */
    constructor (deps = {}) {
        this._getDay = deps.getDay ?? (() => 1)
        // getRegion() — 1-based region index. Defaults to 1: multi-region progression is FEAT-28 /
        // SM-4 and unbuilt, so nothing supplies a real index yet. Wired now so the economy is ready.
        this._getRegion = deps.getRegion ?? (() => 1)
        this._read = null
        this._ctrls = []
    }

    /** Begin a story run: empty wallet, zero deeds. Called from onRegionLive beside daySystem.start(). */
    start () {
        runEconomy.money = ECONOMY_PARAMS.startCash   // R-01: the last paycheck
        runEconomy.halfPoints = 0
        runEconomy.missions = 0
        runEconomy.ranks = { D: 0, C: 0, B: 0, A: 0, S: 0 }
        runEconomy.spent = 0
        runEconomy.freeRepairs = 0
        runEconomy.pocket = 0
        runEconomy.paycheckDue = false
    }

    /** FEAT-184 (DEC-150, owner 2026-11-14: "you shouldnt get your last paycheck until the end of the tutorial so you'll
     *  have pocket change"): at a played tutorial's start, the wallet is `pocket` and the paycheck waits. */
    withholdPaycheck (pocket) {
        runEconomy.money = _cents(pocket)
        runEconomy.pocket = _cents(pocket)
        runEconomy.paycheckDue = true
    }

    /** The tutorial is over (or skipped): the last paycheck, startCash, lands. True if it was still due. */
    payPaycheck () {
        if (!runEconomy.paycheckDue) return false
        runEconomy.paycheckDue = false
        runEconomy.money = _cents(runEconomy.money + ECONOMY_PARAMS.startCash)
        return true
    }

    /**
     * The terms of a job at the moment it is ACCEPTED — pay tier, region and time thresholds, frozen.
     * mission.js stamps this onto the mission so settlement reads the contract you took, not the
     * place you finished in. The thresholds are the REGION's
     * (FEAT-138), never the day's; haul and freight read theirs from `region` at settle
     * (rankTable), which is the same thing, since the table is static per region.
     */
    terms () {
        const day = this._getDay()
        const region = this._getRegion()
        const dt = dayTier(day), rt = regionTier(region)
        // payTier is the ONE number consumers should multiply by: the earned region step alone
        // (FEAT-168: the day no longer moves pay). dayTier rides along for costs and the readout.
        // Frozen at accept with everything else — a job accepted in region 2 pays region 2's rate
        // even if it is settled after moving on.
        return Object.freeze({
            day, region, dayTier: dt, regionTier: rt, payTier: rt,
            thresholds: Object.freeze({ ...rankTable('time', region) }),
        })
    }

    /**
     * Settle a finished POI job: price the result against its accepted terms, accrue, and report.
     * `result` is mission.js's result object ({elapsed, par, ratio, letter, ...}); `mission`
     * carries the terms stamped at accept (missing terms → day-1 defaults, the same fallback
     * gradeRun used to letter it).
     */
    settle (result, mission) {
        const t = mission?.terms ?? { payTier: regionTier(1) }
        // FEAT-67: a bonus offer pays `payMult` (BONUS_PAY_MULT) of the line — a multiplier on the
        // whole curve, so pay stays continuous in the ratio (SM-INV-4). Frozen on the mission at
        // accept with the rest of the terms; a job with no board offer behind it pays the full line.
        const mult = isFinite(mission?.payMult) ? mission.payMult : 1
        // Base + tip, as the cards state it (owner, 2026-09-29). `payout` stays the total. Every type
        // tips on SPEED, the plain ratio (FEAT-138). FEAT-96: freight's tip is then scaled by its
        // tip multiplier (a FEAT-69 balancing knob). A haul's payMult already carries the pieces
        // delivered (main.js onSettle), so base and tip both scale with the load.
        // FEAT-199 (owner, 2026-11-11) RETIRES R-04's "the item IS the tip": a bonus offer pays the full
        // cash line like any job. Its item is optional — main.js's result card takes its cost off this
        // payout only if the player picks it (offer-board.js itemCost).
        const tipMult = isFinite(mission?.tipMult) ? mission.tipMult : 1
        // FEAT-97: a fragile job (result.health set by main.js) cuts half its base by condition.
        const tier = t.payTier ?? 1
        const { base, tip, total: payout } = result.health != null
            ? splitFragilePayout(result.par, result.ratio, result.health, tier, mult, tipMult)
            : splitPayout(result.par, result.ratio, tier, mult, tipMult)
        // FEAT-138: good deeds read the letter on EVERY type — and the letter is already the type's
        // own axis (haul's count, freight's kg, fragile's health). The share and health bands retired.
        // FEAT-142: Off the books earns no deed; The right thing to do adds ½ at C or better.
        const points = mission?.deeds === 'none' ? 0
            : pointsFor(result.letter) + (mission?.deeds === 'extraHalf' && pointsFor(result.letter) > 0 ? 0.5 : 0)
        // DEC-403: a demolition job's base was banked a share per target as each fell (payTarget) — the wallet
        // takes the rest here, so a full clear pays base + tip exactly once.
        runEconomy.money = _cents(runEconomy.money + payout - (mission?.targets ? mission.sitePaid ?? 0 : 0))
        runEconomy.halfPoints += points * 2
        runEconomy.missions += 1
        if (result.letter in runEconomy.ranks) runEconomy.ranks[result.letter]++
        return { payout, base, tip, points, award: this._award(mission?.bonus, result.letter) }
    }

    /**
     * DEC-403: demolition's `k`-th target is down — bank its share of the job's base (basePay on the terms frozen at
     * accept, as settle() prices it) on the spot. Pays what the first k have earned less what is already banked
     * (`mission.sitePaid`, saved with the job), so two falling in one poll pay both, and a resume re-seeing k pays nothing.
     */
    payTarget (mission, k) {
        const mult = isFinite(mission?.payMult) ? mission.payMult : 1
        const base = basePay(mission.par, (mission.terms ?? { payTier: regionTier(1) }).payTier ?? 1, mult)
        const paid = sharesPaid(base, mission.targets.length, k)
        const share = this.addSpot(paid - (mission.sitePaid ?? 0))
        mission.sitePaid = Math.max(paid, mission.sitePaid ?? 0)
        return share
    }

    /**
     * FEAT-67: the offer's bonus if the letter earned it — `{ rewardId, name, gate, letter }` for the
     * result card — or null. Money is untouched here: the full cash is paid, and main.js's result card
     * (FEAT-199) spends the item's cost and grants it (FEAT-122 inventory) only if the player takes it.
     */
    _award (bonus, letter) {
        if (!bonus || !bonusEarned(letter, bonus.gate)) return null
        return { rewardId: bonus.rewardId, name: bonus.name, gate: bonus.gate, letter }
    }

    /**
     * Settle a mission that PRICED ITSELF (FEAT-61, the paper route).
     *
     * Coverage/accuracy types do not run through payoutFor() — that is the SM-INV-4 margin line, and
     * it answers a question they are not asking (DESIGN.md: "not every mission type is scored on
     * margin… rank is computed per-axis"). They arrive with a payout and a letter already worked out
     * on their own axis.
     *
     * What they do NOT get to decide is the wallet: money, deeds and the mission count accrue here,
     * through the same lines settle() uses, so there is exactly one place run money is made.
     * pointsFor() is shared deliberately — a letter is worth the same deeds whatever earned it.
     */
    settleFlat (payout, letter, bonus = null) {
        const paid = _cents(Math.max(0, isFinite(payout) ? payout : 0))
        const points = pointsFor(letter)
        runEconomy.money = _cents(runEconomy.money + paid)
        runEconomy.halfPoints += points * 2
        runEconomy.missions += 1
        if (letter in runEconomy.ranks) runEconomy.ranks[letter]++
        return { payout: paid, points, award: this._award(bonus, letter) }
    }

    /**
     * Money earned MID-MISSION and banked on the spot (FEAT-61, owner 2026-08-15) — the paper
     * route's accuracy bonus, paid as each paper lands rather than at the finish.
     *
     * Deliberately NOT settleFlat: this accrues no points and does not count a mission, because it
     * is not a settlement. It is the same wallet through the same module, which is the part that
     * matters — there is still exactly one place run money is made.
     */
    addSpot (amount) {
        const paid = _cents(Math.max(0, isFinite(amount) ? amount : 0))
        runEconomy.money = _cents(runEconomy.money + paid)
        return paid
    }

    /**
     * FEAT-50: money OUT — the pump's sale, a tow. Refuses (returns false, charges nothing) rather
     * than going negative: every caller prices against the wallet first (the pump stops at what you
     * can pay), so a refusal is a caller bug, not a debt.
     */
    spend (amount) {
        const cost = _cents(Math.max(0, isFinite(amount) ? amount : 0))
        if (cost > runEconomy.money + 1e-9) return false
        runEconomy.money = _cents(runEconomy.money - cost)
        runEconomy.spent = _cents(runEconomy.spent + cost)
        return true
    }

    money () { return runEconomy.money }

    /** The day tier today — what a price authored at day-1 rates is multiplied by (FEAT-50 tow). */
    tierNow () { return dayTier(this._getDay()) }

    points () { return runEconomy.halfPoints / 2 }
    missionCount () { return runEconomy.missions }

    /** For the HUD paint — one object, no DOM knowledge here (SM-INV-3 lives in the renderer). */
    snapshot () {
        return { money: runEconomy.money, halfPoints: runEconomy.halfPoints, missions: runEconomy.missions }
    }

    /** Self-contained debug folder (the DaySystem.addGui pattern — no edit to debug.js). */
    addGui (gui) {
        if (!gui) return null
        const f = gui.addFolder('Story · Economy (FEAT-53)')
        const read = { money: '$0', deeds: '0', missions: 0, tier: '1.00' }
        this._ctrls.push(f.add(read, 'money').name('wallet').disable())
        this._ctrls.push(f.add(read, 'deeds').name('good deeds').disable())
        this._ctrls.push(f.add(read, 'missions').name('missions').disable())
        this._ctrls.push(f.add(read, 'tier').name('day tier').disable())
        this._read = read
        // Test money (owner, 2026-10-22): fund a run to try priced things without driving for it.
        f.add({ add: () => { runEconomy.money = _cents(runEconomy.money + 50) } }, 'add').name('wallet +$50')
        // Test deeds (owner, 2026-10-30): reach the camp's gate (FEAT-103 campDeeds) without driving for it.
        f.add({ deed: () => { runEconomy.halfPoints += 2 } }, 'deed').name('good deed +1')
        f.add(ECONOMY_PARAMS, 'k', 0.005, 0.2, 0.0005).name('k (max $/par-sec)')
        f.add(ECONOMY_PARAMS, 'baseFrac', 0, 1, 0.05).name('base pay (× max)')
        f.add(ECONOMY_PARAMS, 'towFlat', 0, 50, 0.5).name('tow: call-out $')
        f.add(ECONOMY_PARAMS, 'towPerKm', 0, 20, 0.25).name('tow: $ per km')
        f.add(ECONOMY_PARAMS, 'towBaseHours', 0, 6, 0.25).name('tow: base hours')
        f.add(ECONOMY_PARAMS, 'towHoursPerKm', 0, 3, 0.05).name('tow: hours per km')
        f.add(ECONOMY_PARAMS, 'roadsideMarkup', 1, 4, 0.05).name('tire service: × shop price')
        f.close()
        return f
    }

    /** Refresh the GUI readouts (called from the frame loop's GUI tick, day.js pattern). */
    syncGui () {
        if (!this._read) return
        this._read.money = '$' + formatMoney(runEconomy.money)
        this._read.deeds = formatDeeds(runEconomy.halfPoints)
        this._read.missions = runEconomy.missions
        this._read.tier = dayTier(this._getDay()).toFixed(2)
        for (const c of this._ctrls) c.updateDisplay()
    }
}

/**
 * Display helper: halfPoints → "3.5" style copy.
 *
 * DECIMAL, NOT THE ½ GLYPH (owner, 2026-08-09). The vulgar fraction was chosen to say "this is a
 * designed half, not a rounding artifact" (SM-INV-14 — a C keeps a weak run moving), but at the
 * HUD's font size it renders as a smudge. A number has to be legible before it can be expressive.
 */
export function formatDeeds(halfPoints) {
    const whole = Math.floor(halfPoints / 2)
    return `${whole}${halfPoints % 2 === 1 ? '.5' : ''}`
}
