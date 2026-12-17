// INFRA-19: DAY_PARAMS, moved verbatim from day.js so a clock-logic edit does not select every gate that only reads
// the day's length (damage.js, mission.js). day.js re-exports it; its header explains why it is not in RANGER_PARAMS.

/** Tunables. Clock only — none of this may ever enter RANGER_PARAMS. */
export const DAY_PARAMS = {
    dayLengthSec:  1440,   // s of real time per in-game day (RATIFIED: 24 minutes)
    dayStartHour:  7,      // hour a run's first day opens at
    dayLookQuantH: 0.1,    // in-game hours between sky pushes — see THE BAKE COST below

    // ── Energy (hours-equivalent; see THE ENERGY LADDER below) ────────────────────────────────
    fullEnergyH:   16,     // h of waking a full night buys; awake drains 1 h per in-game hour
                           //   (18 → 16, run-shape.md 2026-08-02: 16 + 8 h sleep closes the 24 h
                           //   day; at 18 dawn drifted 2 h per night)
    sleepyAtH:     4,      // energy remaining at/below which the driver is SLEEPY  (12 h awake)
    tiredAtH:      2,      // …TIRED      (14 h awake)
    // Steer-rate multiplier (owner 2026-10-21) — slower hands: steps to sleepySteerScale on entering
    // SLEEPY, then falls linearly with energy to exhaustedSteerScale at 0 h left and holds there.
    sleepySteerScale:    0.75,
    exhaustedSteerScale: 0.5,
    // EXHAUSTED is energy <= 0 (16 h awake). Exhaustion has no deeper STAGE — but see sleepDebtMaxH:
    // the number keeps falling below 0, so staying up late is repaid at the next sleep.
    // The ladder reads energy REMAINING (4/2/0), so the 2026-08-02 tank shrink moved the stages'
    // hours-awake onsets from 14/16/18 to 12/14/16 — the "last 4 h risky, last 2 dangerous" shape
    // is the ratified constant, per the owner's Phase-D ruling.

    // SLEEP DEBT (owner, 2026-08-02). Energy floors at −sleepDebtMaxH, not 0: an hour awake past
    // empty is an hour owed at the next sleep, so 0 h and −4 h are no longer the same night.
    // Capped at one night's worth (8 h) — the debt can cost you a whole extra average-site night,
    // never more. The STAGE ladder is untouched: everything below 0 is plain 'exhausted'
    // (consequence stays SM-INV-1 dozes; the debt deepens the ledger, not the punishment).
    sleepDebtMaxH: 8,

    // Coffee: relief now, debt against the NEXT wake-up. Deliberately net positive: +5 now (owner 2026-10-20), and
    // FEAT-261 / DEC-378 (owner, 2026-11-17: "Coffee should only take an hour of sleepiness the next day") 1 h off the
    // next wake-up per cup (was 2, ruled 2026-10-20).
    coffeeReliefH: 5,
    coffeeDebtH:   1,
    // Energy drink (owner, 2026-10-20): coffee's short, steep twin. Relief now, and a crash of half
    // that a few hours later, the SAME day — coffee borrows from tomorrow, this from this afternoon.
    // A sleep before the crash sleeps it off [DEFAULT]: the sleep preview and the night stay one sum.
    energyDrinkReliefH:     5,
    energyDrinkCrashH:      2.5,
    energyDrinkCrashAfterH: 4,
    // ── Hunger (FEAT-169, items.md §1d) — a RATE on the awake drain, never a meter (SM-INV-10) ──
    // A meal holds hunger off for its own hold (data/items.js `hold`). Past it the drain runs
    // ×hungryRate, rising linearly to ×starvingRate over hungryRampH (ruled 2026-10-20: ×1.25 → ×1.5;
    // the ramp [DEFAULT]). A run starts on a standard meal, and SLEEP STOPS THE CLOCK (FEAT-173, owner
    // 2026-11-06: "sleeping should not run the hunger meter", which retired 'bedtime counts as a meal'):
    // the hold stands still for the night, so a meal eaten at camp in the evening is all there at waking.
    // ON by default (owner, 2026-11-07, feat169-play: "turn it on by default but leave the toggle for me in case i
    // want to turn it off in playthrough"): food is buyable since FEAT-104. The toggle is the debug folder's 'hunger'.
    hungerOn:     true,
    hungryRate:   1.25,
    starvingRate: 1.5,
    hungryRampH:  4,
    // FEAT-296: hours the counter may fall below empty before the drain above starts. 0 = today; the difficulty's hunger
    // row raises it (data/difficulty.js hunger.graceH). Inside the grace the word stays 'peckish'.
    hungerGraceH: 0,
    mealHoldH:    8,      // a standard meal (the burger, the dinner invitation): the run's start and the debug 'eat'
    // FEAT-250 / DEC-376 (owner, 2026-11-17): hunger is ONE satiety counter, in hours of drain — fedLeftH(), clockH to
    // _fedUntilH. It falls 1 per awake hour (not asleep, FEAT-173) and each food ADDS its `satiety` (data/items.js), so
    // foods stack, up to satietyCapH [DEFAULT, owed]; the rest of a meal past the cap is wasted. The zones are the
    // counter's ranges, unchanged: stuffed 6..cap · full 4–6 · content 2–4 · peckish 0–2 · hungry below 0 (the drain ramp).
    satietyCapH:  12,
    // The energy meter's hunger word (owner, 2026-11-07: "stuffed / full / content / peckish / hungry just as a word that
    // appears in the sleep box"), by the counter, first match [DEFAULT]. Below 0: hungry.
    hungerWords:  [[6, 'stuffed'], [4, 'full'], [2, 'content'], [0, 'peckish']],

    // ── Sleep recovery (FEAT-45 Phase D) — hours of energy bought per hour slept ───────────────
    // THE ARITHMETIC (ratified 2026-07-30; rescaled 2026-08-02 with the 16 h tank).
    // r(vibe) = lerp(worst, best, vibe), so:
    //   • an AVERAGE site (vibe 0.5) gives r = (4/3 + 8/3)/2 = 2.0 h/h ⇒ 8 h × 2.0 = 16 h = FULL
    //     from empty. Eight hours at a decent site is the whole night, exactly as ratified.
    //   • the BEST site is exactly 2× the worst (8/3 / 4/3), so full-from-empty runs 6 h at best
    //     and 12 h at worst — unchanged by the rescale.
    // Change these two together or the "average = full in 8 h" contract quietly breaks.
    sleepRateWorstH: 4 / 3,
    sleepRateBestH:  8 / 3,
    // Sleeping in the truck (owner, 2026-10-19): allowed ANYWHERE, even off campable ground, at a
    // flat rate below the worst campsite's 4/3 — 8 h in the cab buys 8 h, waking half a tank from
    // empty. Not a vibe: the truck has no site to grade. Callers pass the 'truck' sentinel.
    truckSleepRateH: 1,

    // Blink cadence — MEAN IN-GAME HOURS BETWEEN BLINKS, per stage (Poisson ⇒ exponential gaps).
    // Three separate knobs so the escalation can be tuned by feel without touching the stage
    // thresholds. FEAT-151 (owner, 2026-10-26: "being tired in general is not dangerous enough"): was
    // once an hour in every stage; now it escalates — ~30 / 20 / 12 real seconds apart at 1 h ≈ 1 min.
    blinkMeanSleepyH:    0.5,
    blinkMeanTiredH:     0.33,
    blinkMeanExhaustedH: 0.2,

    // Blink shapes, REAL milliseconds (a blink is a real-time event, not a game-time one).
    sleepyBlinkMs:  250,   // total close→open envelope of the harmless sleepy blink
    signalBlinkMs:  800,   // the one long "it's about to get worse" blink on entering TIRED
    dozeRollS:      0.5,   // FEAT-374 (DEC-660): a doze rolls the throttle off linearly over this long, not at once
    lidTravelMs:    90,    // lid close (and open) time either side of a doze hold
    tiredMinMs:     300,   // doze hold range, TIRED      — control loss lasts exactly the hold
    tiredMaxMs:     900,   //   FEAT-151: 200–600 → 300–900, and EXHAUSTED 400–1000 → 700–1600
    exhaustedMinMs: 700,   // doze hold range, EXHAUSTED
    exhaustedMaxMs: 1600,

    // FEAT-375 / DEC-661: a faint vignette pulses in the REAL seconds before a doze lands. The lead is drawn per doze
    // from [min, max] when the scheduler decides the doze, so the warning is the doze's own schedule, never a guess.
    premonitionMinMs:   1000,
    premonitionMaxMs:   3000,
    premonitionStrength: 0.35,   // peak edge darkening, 0..1 (0 = off: dozes then land at once, as before)
}

// FEAT-374 (DEC-660): one step of the doze throttle factor. Falls toward `target` (the doze attenuation, 1 or 0) at 1/dozeRollS
// per second, rises at once. A doze shorter than dozeRollS ends mid-ramp: the foot never got all the way off.
export function dozeRollStep (cur, target, dt) {
  return target >= cur ? target : Math.max(target, cur - dt / Math.max(1e-3, DAY_PARAMS.dozeRollS))
}
