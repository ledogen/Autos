// ── FEAT-47: the story-mode day clock ──────────────────────────────────────────────────────
//
// A story run is played in DAYS. This module owns the one authoritative in-game clock: a 24-hour
// hour-of-day float that wheels round in `dayLengthSec` of simulated time (RATIFIED: 24 minutes —
// main.js steps it inside the fixed physics step, FEAT-113, so it is real time unless the sim lags), and the
// day counter it rolls over into. It drives the sky, and later phases hang energy/blinks/doze and
// the sleep boundary off the same clock.
//
// Story-only lifecycle: main.js's story deps call start() when the region goes live and stop() when
// it exits, so free roam never ticks this and pays nothing. update() is a hard no-op until start().
//
// Isolation discipline (the story.js / poi.js rule): this module imports NOTHING from the engine. It
// reaches the sky exclusively through the `deps` adapter main.js hands it, which keeps the clock
// headless-testable and keeps sky internals out of story-layer code.
//
// DAY_PARAMS lives in day-params.js (re-exported here, INFRA-19), deliberately NOT in RANGER_PARAMS: a day* key landing in that object
// would re-route the whole world for a clock tunable (the same reason POI_PARAMS stands apart —
// see the comment above the PoiSystem construction in main.js).

import { runLog } from './run-log.js'   // FEAT-242: the opt-in run log (every hook is behind runLog.on)
import { DAY_PARAMS } from './day-params.js'   // INFRA-19: the tunables in their own module (damage.js / mission.js read only these)
export { DAY_PARAMS }

/**
 * THE CLOCK'S PAUSE PATH ("The clock runs, pauses, or skips", DESIGN.md). main.js's fixed step skips
 * DaySystem.update() while this holds: a pitched camp (FEAT-118; its confirm face is not camp yet), the
 * service screen (SM-3), the tutorial's safe drive (FEAT-170; FEAT-229: both its legs), and the parking brake's latch (FEAT-194
 * part 3, owner 2026-11-13). Energy, hunger and every offer's expiry read clockH, so they stand still with
 * it; fuel and coolant are the engine's, not the clock's, and keep running. DEC-289 (owner, 2026-11-15): a
 * job in hand does NOT stand still under the latch — main.js hands its parked steps to spendParked() on the
 * mission, the paper route and the board, so its elapsed, rank and deadline run on at the driving rate. The latch is its own stop test (park-brake.js: a Space tap under PARK_SPEED), so there is no
 * second speed threshold here: a handbrake slide never latches, so it never holds the clock.
 * BUG-241 (DEC-497): the map opened at rest holds it too (`mapAtRest`: main.js _parkLocked's own at-rest test, PARK_SPEED); opened rolling, the clock runs.
 */
export const clockHeld = (camp, service, tutorial, parked, mapAtRest = false) => !!(camp || service || tutorial || parked || mapAtRest)

/**
 * SM-INV-12 RUN-LAYER STATE. This is THE run-scoped state object: the things that belong to a story
 * run rather than to the world. The invariant it exists to keep is a timing one — run state advances
 * only at DAY / SLEEP BOUNDARIES, never per frame, so nothing downstream of it can become a function
 * of how long you idled. Worldgen stays pure f(seed, params) and never reads this.
 *
 * It resets on run reset (start()), and headless gates pin a default `runState` rather than letting
 * a test drift the day. Keep it minimal — a field earns its place here only if a run boundary is the
 * only thing that may move it.
 */
export const runState = {
    day: 1,   // 1-based day index of the current run; increments at each midnight crossed
}

/** BUG-211: a meal adding under this many hours is wholly wasted; one losing over MEAL_WASTE_H is partly. [DEFAULT] */
export const MEAL_NONE_H = 0.05, MEAL_WASTE_H = 0.25

export class DaySystem {
    /**
     * @param {object} deps - adapter into main.js (keeps this module free of engine imports):
     *   setTimeOfDay(hour) — push an hour-of-day (0..24) to the sky
     */
    constructor (deps) {
        this._deps = deps
        this._running = false
        this._hour = DAY_PARAMS.dayStartHour
        this._lastPushH = NaN   // hour of the last sky push; NaN = nothing pushed yet
        this._ctrls = []

        // ── Energy / blinks ───────────────────────────────────────────────────────────────────
        this._energyH   = DAY_PARAMS.fullEnergyH
        this._coffeeDebt = 0
        this._crashes   = []      // energy drinks' crashes still to come: [{ atH (clockH), h }]
        this._fedUntilH = Infinity   // FEAT-169: clockH the last meal's hold runs out (start() serves the first)
        // SM-INV-12 FLAG-GATE. Blinks and dozes are live-reactive, so they are OFF at construction
        // and stay off until main.js turns them on for a live story region. Headless gates never
        // construct this system at all, and even if they did, attenuation() is identically 1 and
        // eyelidFactor() identically 0 while disabled.
        this._blinksEnabled = false
        this._blink     = null    // active envelope: {closeMs, holdMs, openMs, loss, t}
        this._nextBlinkH = Infinity   // in-game hours remaining until the next scheduled blink
        this._signalArmed = true      // the once-per-entry TIRED signal blink; re-arms above tiredAtH
    }

    /**
     * Begin a story run: dawn of day 1, full tank of energy, and seat the sky at that hour. FEAT-170: the
     * opening's tutorial evening starts it earlier — `start(0, 19.5)`, day 0, the evening before day 1.
     */
    start (day = 1, hour = DAY_PARAMS.dayStartHour) {
        this._running = true
        this._hour = hour
        runState.day = day
        this._energyH = DAY_PARAMS.fullEnergyH
        this._coffeeDebt = 0
        this._crashes = []
        this._fedUntilH = this.clockH() + DAY_PARAMS.mealHoldH
        this._blink = null
        this._warn = null   // QUAL-41 GAME-01: a doze announced in the last run is not this one's
        this._signalArmed = true
        this._nextBlinkH = Infinity
        this._push(true)
    }

    /** FEAT-42: the clock and the energy ladder, for the run save. Blink envelopes are transient. */
    snapshot () {
        return { day: runState.day, hour: this._hour, energyH: this._energyH, coffeeDebt: this._coffeeDebt,
                 crashes: this._crashes.map(c => ({ ...c })), signalArmed: this._signalArmed, fedUntilH: this._fedUntilH }
    }

    /** FEAT-42: put a snapshot() back (after start()) and seat the sky on its hour. */
    restore (s) {
        runState.day = s.day
        this._hour = s.hour
        this._energyH = s.energyH
        this._coffeeDebt = s.coffeeDebt
        this._crashes = s.crashes.map(c => ({ ...c }))
        this._signalArmed = s.signalArmed
        this._fedUntilH = s.fedUntilH ?? this.clockH() + DAY_PARAMS.mealHoldH   // a save from before hunger wakes fed
        this._push(true)
    }

    /**
     * Leave story mode. Stop ticking and hand the sky back the free-roam noon look — free roam has
     * no clock, so whatever hour the run ended on must not persist into it.
     */
    stop () {
        this._running = false
        this._lastPushH = NaN
        this._blink = null   // never leave an eyelid half-shut behind in free roam
        this._deps.setTimeOfDay(12)
    }

    /**
     * Advance the clock by `dtSec` of simulated time (main.js: PHYSICS_DT per fixed step). No-op
     * outside story mode.
     *
     * MIDNIGHT IS A DAY BOUNDARY: the wrap past 24 is exactly the run boundary SM-INV-12 permits
     * runState to advance on, so incrementing `day` here is the invariant, not a violation of it.
     */
    update (dtSec) {
        if (!this._running || !(dtSec > 0)) return
        const perSec = 24 / DAY_PARAMS.dayLengthSec
        const dHour = dtSec * perSec, h0 = this.clockH()
        this._hour += dHour
        while (this._hour >= 24) { this._hour -= 24; runState.day++ }
        // BEING AWAKE COSTS AN HOUR PER HOUR — energy is denominated in hours of waking left, so the
        // drain is the hour advance itself (plus hunger's share past the meal's hold, FEAT-169). Floors
        // at −sleepDebtMaxH: past empty the meter keeps falling into sleep debt (owner, 2026-08-02), so
        // the night that repays it must be longer.
        this._drainAwake(h0, dHour)
        this._crash()
        this._updateBlinks(dHour, dtSec)
        this._push(false)
    }

    /** FEAT-229 (DEC-357): the eyelids alone, at this step's rate, with the clock and the meters held (the tutorial's drive,
     *  clockHeld) — its sleepy driver blinks without the hours being lived. */
    blinkOnly (dtSec) {
        if (this._running && dtSec > 0) this._updateBlinks(dtSec * 24 / DAY_PARAMS.dayLengthSec, dtSec)
    }

    /** BUG-278: advance a blink envelope already in flight, and nothing else. main.js calls it on every step the clock is
     *  HELD (parked latch, camp, service, map at rest) — update() is skipped there, so without it a lid caught mid-blink
     *  froze shut until the clock ran again. QUAL-41 GAME-01: a doze's premonition (FEAT-375) froze the same way, near full
     *  strength for as long as the truck sat parked; it now plays out and LAPSES — a doze lands only on a running clock. */
    finishBlink (dtSec) {
        this._stepLid(dtSec)
        const w = this._warn
        if (w && (w.t += dtSec * 1000) >= w.leadMs) this._warn = null
    }

    _stepLid (dtSec) {
        const b = this._blink
        if (!b) return
        b.t += dtSec * 1000
        if (b.t >= b.closeMs + b.holdMs + b.openMs) this._blink = null
    }

    /** Current hour of day, 0..24 continuous. */
    hour () { return this._hour }

    /** Current 1-based day index of the run (mirrors runState.day). */
    day () { return runState.day }

    /**
     * FEAT-67: the run's ABSOLUTE game clock, in game-hours since midnight before day 1 —
     * `(day − 1)·24 + hour`. Continuous across midnight and across a sleep jump, which is what the
     * mission board's expiry timers need: hour() wraps at 24, and a timer on a wrapping clock would
     * expire every offer at midnight.
     */
    clockH () { return (runState.day - 1) * 24 + this._hour }

    // ── Energy, stages, coffee ────────────────────────────────────────────────────────────────
    //
    // THE ENERGY LADDER (ratified 2026-07-30; tank 18 → 16 h 2026-08-02, run-shape.md). Energy is
    // hours-of-waking remaining, full = 16 h, draining 1:1 with the in-game clock. The stages read
    // the REMAINDER, not elapsed time, so a coffee genuinely walks the driver back down the ladder:
    //   rested    > 4 h left            — nothing happens
    //   sleepy   <= 4 h  (12 h awake)   — eyelids + slower steering (×0.75 → ×0.5 at 0 h), no doze. A warning you feel.
    //   tired    <= 2 h  (14 h awake)   — one long signal blink on entry, then 300–900 ms DOZES
    //   exhausted <= 0   (16 h awake)   — 700–1600 ms dozes
    // SM-INV-1: a doze drops the inputs and lets the physics decide. It is never a fail state and
    // never forces a crash — on a straight you coast, on a mountain switchback you had better have
    // stopped for coffee.

    /** Energy remaining, in hours of waking. */
    energyH () { return this._energyH }

    /** A full tank, in hours — the denominator of the sleep dialogue's energy meter. */
    fullEnergyH () { return DAY_PARAMS.fullEnergyH }

    /** The meter's floor (negative): the deepest sleep debt, −sleepDebtMaxH. */
    debtFloorH () { return -DAY_PARAMS.sleepDebtMaxH }

    /** @returns {'rested'|'sleepy'|'tired'|'exhausted'} */
    stage () { return this.stageFor(this._energyH) }

    /** The stage a given energy value reads as — pure; the sleep preview colors ride on it. */
    stageFor (e) {
        if (e <= 0)                   return 'exhausted'
        if (e <= DAY_PARAMS.tiredAtH) return 'tired'
        if (e <= DAY_PARAMS.sleepyAtH) return 'sleepy'
        return 'rested'
    }

    /** Hours of energy the NEXT wake-up will be docked for coffee already drunk. */
    coffeeDebt () { return this._coffeeDebt }

    /**
     * A cup of coffee: hours back now, a smaller number of hours off the next wake-up.
     * NET POSITIVE BY DESIGN (+5 now vs −1 tomorrow, DEC-378) — coffee is a real tool, not a trap; the cost
     * is that tomorrow's day is shorter, which is a scheduling problem, not a punishment.
     * The debt is only HELD here in Phase B; Phase D's sleep flow is what charges and clears it.
     */
    drinkCoffee () {
        this._energyH = Math.min(DAY_PARAMS.fullEnergyH, this._energyH + DAY_PARAMS.coffeeReliefH)
        this._coffeeDebt += DAY_PARAMS.coffeeDebtH
        runLog.on && runLog.event('drink', { what: 'coffee', energyH: this._energyH, debtH: this._coffeeDebt })
        this._syncGui()
    }

    /** An energy drink: hours back now, and a crash of half that later the same day (see DAY_PARAMS). */
    drinkEnergy () {
        this._energyH = Math.min(DAY_PARAMS.fullEnergyH, this._energyH + DAY_PARAMS.energyDrinkReliefH)
        this._crashes.push({ atH: this.clockH() + DAY_PARAMS.energyDrinkCrashAfterH, h: DAY_PARAMS.energyDrinkCrashH })
        runLog.on && runLog.event('drink', { what: 'energyDrink', energyH: this._energyH })
        this._syncGui()
    }

    /**
     * FEAT-250 (DEC-376): a food adds its satiety to the counter — from 0 when hungry, never past satietyCapH (the
     * rest is wasted). Never lowers a counter already over the cap (the debug 'eat' sets none, an old save might).
     */
    eat (satietyH) {
        runLog.on && runLog.event('eat', { satietyH, fedLeftH0: this.fedLeftH(), hungry: this.hungry() })
        this._fedUntilH = this.clockH() + this.leftAfterMeal(satietyH)
    }

    /** FEAT-301 (DEC-438): what fedLeftH() reads right after a meal of `satietyH` — eat()'s own result, so the hover
     *  preview of the post-meal state can never disagree with it. */
    leftAfterMeal (satietyH) {
        const left = this.fedLeftH()
        return Math.max(left, Math.max(0, left) + this.mealGainH(satietyH))
    }

    /**
     * BUG-211: the hours a meal of `satietyH` would add to fedLeftH() — eat()'s own rule (FEAT-250, DEC-376: holds ADD,
     * capped at satietyCapH), so the eat refusal (main.js, a meal wholly wasted stays in the bag) and the eat preview
     * can never disagree with it: min(cap − current, the meal), 0 at or over the cap.
     */
    mealGainH (satietyH) {
        const left = Math.max(0, this.fedLeftH())
        return Math.max(0, Math.min(DAY_PARAMS.satietyCapH - left, satietyH))
    }

    /** BUG-211: what a meal of `satietyH` would waste now: 'all' (adds under MEAL_NONE_H), 'some' (loses over MEAL_WASTE_H)
     *  or null — the inventory's warning before eating. Null with hunger off. */
    mealWaste (satietyH) {
        if (!DAY_PARAMS.hungerOn) return null
        const gain = this.mealGainH(satietyH)
        return gain < MEAL_NONE_H ? 'all' : satietyH - gain > MEAL_WASTE_H ? 'some' : null
    }

    /** Past the last meal's hold. The energy box says so in its hunger word and bar (FEAT-198), never a number. */
    hungry () { return DAY_PARAMS.hungerOn && this.clockH() > this._fedUntilH + DAY_PARAMS.hungerGraceH }

    /** FEAT-169: the energy meter's hunger word — stuffed / full / content / peckish / hungry — or null with hunger
     *  off. A word, never a number; since FEAT-198 (owner, 2026-11-11) it sits over its own scrolling bar, like energy.
     *  'hungry' exactly when hungry() is. */
    hungerWord (left = this.fedLeftH()) {
        if (!DAY_PARAMS.hungerOn) return null
        return DAY_PARAMS.hungerWords.find(([h]) => left >= h)?.[1] ?? (left >= -DAY_PARAMS.hungerGraceH ? 'peckish' : 'hungry')
    }

    /** Hours left on the last meal's hold — negative once hungry. Scrolls the energy box's hunger bar (FEAT-198). */
    fedLeftH () { return this._fedUntilH - this.clockH() }

    /**
     * Hours of energy hunger adds to being awake from clockH h0 to h1 — 0 while fed. The rate over 1 is
     * 0 up to the hold's end, a linear ramp for hungryRampH, then flat, so its integral is closed-form
     * and a 30 min skip costs exactly what living through it would.
     */
    _hungerCost (h0, h1) {
        if (!DAY_PARAMS.hungerOn) return 0
        const P = DAY_PARAMS, R = P.hungryRampH, a = P.hungryRate - 1, b = P.starvingRate - P.hungryRate
        const extra = (t) => {
            const x = t - this._fedUntilH - P.hungerGraceH
            return x <= 0 ? 0 : x < R ? a * x + b * x * x / (2 * R) : (a + b / 2) * R + (a + b) * (x - R)
        }
        return extra(h1) - extra(h0)
    }

    /** FEAT-409: 0..3 arrows for the energy meter: 0 fed, 1 hungry (first half of the ramp), 2 (second half), 3 starving (past the ramp). */
    drainArrows () {
        if (!DAY_PARAMS.hungerOn) return 0
        const x = this.clockH() - this._fedUntilH - DAY_PARAMS.hungerGraceH, R = DAY_PARAMS.hungryRampH
        return x <= 0 ? 0 : x < R / 2 ? 1 : x < R ? 2 : 3
    }

    /** Land every energy-drink crash the clock has reached. */
    _crash () {
        if (!this._crashes.length) return
        const now = this.clockH()
        for (const c of this._crashes) if (c.atH <= now) {
            this._energyH = Math.max(-DAY_PARAMS.sleepDebtMaxH, this._energyH - c.h)
            runLog.on && runLog.event('crash', { lostH: c.h, energyH: this._energyH })
        }
        this._crashes = this._crashes.filter(c => c.atH > now)
    }

    /**
     * FEAT-55 debug: jump the meter to an exact energy value (clamped to the meter's domain).
     * Pure state write — the blink scheduler re-reads the stage on the next update() tick, and
     * the tired signal re-arms through the same crossing logic a coffee uses.
     */
    setEnergy (h) {
        this._energyH = Math.max(-DAY_PARAMS.sleepDebtMaxH, Math.min(DAY_PARAMS.fullEnergyH, h))
        this._syncGui()
    }

    // ── Time skips: making camp, and sleeping (FEAT-45 Phase D) ───────────────────────────────
    //
    // Both are the same shape — the clock jumps, the screen is black across the jump, and NO BLINK
    // MAY FIRE INSIDE IT. A skip is not lived through, so an eyelid envelope started before it must
    // not be advanced by it and the scheduler must not deliver the blinks the skipped hours would
    // have bought. `_endSkip` is what enforces that, and both entry points go through it.

    /** Being awake `dH` hours from clockH `h0`: an hour per hour plus hunger's share, floored at −sleepDebtMaxH. */
    _drainAwake (h0, dH) {
        this._energyH = Math.max(-DAY_PARAMS.sleepDebtMaxH, this._energyH - dH - this._hungerCost(h0, h0 + dH))
    }

    /** FEAT-410: the last clock jump ({ sleep, fromH, hours }), once: null after it is taken. The caller says the line. */
    takeSkip () { const s = this._skip ?? null; this._skip = null; return s }

    /**
     * Advance the clock by `m` in-game MINUTES with no blinks — the make-camp chore (30 min).
     * Energy drains through exactly the same 1:1 path update() uses: time passed, and being awake
     * for it cost what being awake always costs.
     */
    advanceMinutes (m) {
        const dH = Math.max(0, m) / 60, h0 = this.clockH()
        runLog.on && runLog.event('timeSkip', { min: m, energyH0: this._energyH })
        this._skip = { sleep: false, fromH: h0, hours: dH }   // FEAT-410: read once by takeSkip()
        this._advanceHours(dH)
        this._drainAwake(h0, dH)
        this._crash()
        this._endSkip()
    }

    /**
     * A night's sleep: `hours` on the clock, `r(vibe)` hours of energy per hour slept, then the
     * coffee loan comes due at the moment of waking.
     *
     * THE COFFEE LOAN IS CHARGED ONCE, AT WAKE, AND CLEARED. Order matters, and this exact order is
     * what makes the owner's rule ("sleeping can offset the loan — sleep in a bit more") true: the
     * night's recovery and the debt are settled UNCAPPED, and only the result is clamped to a full
     * tank. Clamping to full before charging the debt would price every extra hour at zero once the
     * tank filled, so no amount of sleeping in could ever pay a cup off. Floors at −sleepDebtMaxH —
     * a short night from deep sleep debt can genuinely wake you still exhausted (owner, 2026-08-02).
     *
     * @param {number} hours integer hours from the sleep timer
     * @param {number|'truck'} vibe  0..1 campsite score (mom's house passes a fixed 0.5), or
     *                              'truck' for a night in the cab (truckSleepRateH)
     * @param {number} [rest]       the camp sleeping gear's recovery bonus (items.md §2b), 0.15 = +15%
     */
    sleep (hours, vibe, rest = 0) {
        const h = Math.max(0, hours), e0 = this._energyH, debt0 = this._coffeeDebt
        this._skip = { sleep: true, fromH: this.clockH(), hours: h }   // FEAT-410: read once by takeSkip()
        this._fedUntilH += h   // FEAT-173: the hold does not run asleep — a hungry bedtime wakes exactly as hungry
        this._advanceHours(h)
        this._crashes = []   // slept off (DAY_PARAMS energyDrink*)
        // ONE CODE PATH with the sleep dialogue's live preview: previewWake IS this arithmetic, and
        // sleep() is previewWake plus the two mutations (clock already advanced, debt cleared). They
        // cannot drift because there is only one of them.
        this._energyH = this.previewWake(h, vibe, rest)
        this._coffeeDebt = 0
        runLog.on && runLog.event('sleep', { hours: h, vibe, rest, rateH: this.recoveryRate(vibe, rest), energyH0: e0, energyH1: this._energyH,
            coffeeDebtH: debt0, wakeDay: this.day(), wakeHr: this._hour })
        this._endSkip()
    }

    /**
     * What energy sleeping `hours` at a site of `vibe` would leave you with — the settled-then-clamp
     * arithmetic of sleep(), WITHOUT touching the clock, the energy or the coffee debt.
     *
     * This is what the sleep slider previews, so the player can just drag until the meter looks full
     * and commit; it is the same function sleep() applies, so the preview is the outcome and not a
     * second model of it. See sleep()'s note on why the debt is settled before the clamp.
     *
     * @param {number} hours
     * @param {number} vibe 0..1
     * @returns {number} energy in hours at wake, in [−sleepDebtMaxH, fullEnergyH]
     */
    previewWake (hours, vibe, rest = 0) {
        const settled = this._energyH + this.recoveryRate(vibe, rest) * Math.max(0, hours) - this._coffeeDebt
        return Math.max(-DAY_PARAMS.sleepDebtMaxH, Math.min(DAY_PARAMS.fullEnergyH, settled))
    }

    /** FEAT-400: whole hours of sleep here until the tank is full (the sleep slider's steps), 0 when it is. previewWake turned round. */
    hoursToFull (vibe, rest = 0) {
        return Math.max(0, Math.ceil((DAY_PARAMS.fullEnergyH + this._coffeeDebt - this._energyH) / this.recoveryRate(vibe, rest) - 1e-9))
    }

    /** Hour-of-day (0..24) the clock would read after sleeping `hours`. Pure — the slider's readout. */
    previewWakeHour (hours) {
        const h = (this._hour + Math.max(0, hours)) % 24
        return h < 0 ? h + 24 : h
    }

    /** Hours of energy one hour of sleep buys at this campsite. See the arithmetic in DAY_PARAMS.
     *  `rest` is the sleeping gear's bonus, added up and applied once: ×(1 + rest) [DEFAULT]. */
    recoveryRate (vibe, rest = 0) {
        if (vibe === 'truck') return DAY_PARAMS.truckSleepRateH
        const v = Math.max(0, Math.min(1, vibe ?? 0.5))
        return (DAY_PARAMS.sleepRateWorstH + (DAY_PARAMS.sleepRateBestH - DAY_PARAMS.sleepRateWorstH) * v) * (1 + rest)
    }

    /** Clock-only jump, sharing update()'s midnight rule (the run boundary SM-INV-12 permits). */
    _advanceHours (dH) {
        this._hour += dH
        while (this._hour >= 24) { this._hour -= 24; runState.day++ }
    }

    /** FEAT-372: where energy and the hunger counter land after `h` hours skipped from now — advanceMinutes' own path
     *  (_drainAwake, then the crashes it reaches), on locals. Pure. */
    outlookAfter (h) {
        const h0 = this.clockH(), floor = -DAY_PARAMS.sleepDebtMaxH
        let e = Math.max(floor, this._energyH - h - this._hungerCost(h0, h0 + h))
        for (const c of this._crashes) if (c.atH <= h0 + h) e = Math.max(floor, e - c.h)
        const left = this.fedLeftH() - h
        return { energyH: e, fedLeftH: left, energyStage: this.stageFor(e), hungerWord: this.hungerWord(left) }
    }

    /** Close a time skip: no blink survives it, no blink is owed for it, and the sky jumps at once. */
    _endSkip () {
        this._blink = null
        this._warn = null             // QUAL-41 GAME-01: nor a doze announced before it
        this._nextBlinkH = Infinity   // re-drawn against the stage the skip left us in
        this._signalArmed = this._energyH > DAY_PARAMS.tiredAtH
        this._push(true)
    }

    // ── Blinks and dozes ──────────────────────────────────────────────────────────────────────

    /** SM-INV-12 flag-gate. main.js turns this on for a live story region and off on exit. */
    setBlinksEnabled (on) {
        this._blinksEnabled = !!on
        if (!on) { this._blink = null; this._warn = null }
        this._nextBlinkH = Infinity   // re-drawn on the next update against the current stage
    }

    /** Eyelid closure 0..1 (1 = fully shut). Identically 0 when disabled or between blinks. */
    eyelidFactor () {
        const b = this._blink
        if (!b) return 0
        if (b.t < b.closeMs)             return b.t / b.closeMs
        if (b.t < b.closeMs + b.holdMs)  return 1
        return Math.max(0, 1 - (b.t - b.closeMs - b.holdMs) / b.openMs)
    }

    // Gated with the blinks: drowsiness effects are on only where the eyelids can fire (never free roam).
    steerRateScale () {
        if (!this._blinksEnabled || this.stage() === 'rested') return 1
        const t = Math.max(0, this._energyH) / DAY_PARAMS.sleepyAtH   // 1 at sleepy onset → 0 exhausted
        return DAY_PARAMS.exhaustedSteerScale + t * (DAY_PARAMS.sleepySteerScale - DAY_PARAMS.exhaustedSteerScale)
    }

    /**
     * Driver-input factor for vehicle.js: 0 while dozing, 1 otherwise. IDENTICALLY 1 whenever blinks
     * are disabled, no blink is running, or the running blink is a no-loss one (sleepy / the tired
     * signal) — so the flag-off path is provably inert.
     */
    attenuation () {
        const b = this._blink
        if (!b || !b.loss) return 1
        return (b.t >= b.closeMs && b.t < b.closeMs + b.holdMs) ? 0 : 1
    }

    /**
     * Fire a blink of the CURRENT stage's flavor immediately (debug button; also the path the
     * scheduler takes). No-op when the stage doesn't blink.
     */
    forceBlink () {
        const s = this.stage()
        if (s === 'sleepy')    return this._beginBlink(DAY_PARAMS.sleepyBlinkMs / 2, 0, DAY_PARAMS.sleepyBlinkMs / 2, false)
        if (s === 'tired')     return this._beginBlink(DAY_PARAMS.lidTravelMs, this._drawHold(DAY_PARAMS.tiredMinMs, DAY_PARAMS.tiredMaxMs), DAY_PARAMS.lidTravelMs, true)
        if (s === 'exhausted') return this._beginBlink(DAY_PARAMS.lidTravelMs, this._drawHold(DAY_PARAMS.exhaustedMinMs, DAY_PARAMS.exhaustedMaxMs), DAY_PARAMS.lidTravelMs, true)
    }

    /**
     * The scheduler. Two clocks meet here on purpose: blink CADENCE is measured in in-game hours
     * (dHour) so the escalation tracks the day however fast the day is set to run, while the blink
     * ENVELOPE is advanced by real dtSec — a 400 ms doze must last 400 ms of the player's time no
     * matter what dayLengthSec is.
     *
     * RNG: plain Math.random. Run-layer randomness is unconstrained by SM-INV-12 — that invariant
     * governs WORLDGEN purity (pure f(seed, params), window-invariant); nothing here feeds worldgen.
     */
    _updateBlinks (dHour, dtSec) {
        // Advance any running envelope first, so a blink already in flight finishes cleanly even if
        // the flag flips or the stage changes underneath it.
        this._stepLid(dtSec)
        if (!this._blinksEnabled) { this._blink = null; this._warn = null; return }
        if (this._warn) {
            this._warn.t += dtSec * 1000
            if (this._warn.t >= this._warn.leadMs) { this._warn = null; this.forceBlink() }   // lands on the stage it lands in
        }

        const stage = this.stage()

        // The TIRED SIGNAL: exactly one long, harmless blink the moment the driver crosses into
        // tired — the tell that the next blinks will take the wheel with them. Re-arms whenever
        // energy climbs back above the threshold (coffee), so it fires again on the next crossing.
        if (this._energyH > DAY_PARAMS.tiredAtH) this._signalArmed = true
        else if (this._signalArmed) {
            this._signalArmed = false
            const q = DAY_PARAMS.signalBlinkMs / 4
            this._beginBlink(q, DAY_PARAMS.signalBlinkMs / 2, q, false)
            this._nextBlinkH = this._drawGapH(stage)
            return
        }

        if (stage === 'rested') { this._nextBlinkH = Infinity; return }
        if (!(this._nextBlinkH < Infinity)) this._nextBlinkH = this._drawGapH(stage)

        this._nextBlinkH -= dHour
        if (this._nextBlinkH > 0) return
        this._nextBlinkH = this._drawGapH(stage)
        if (this._blink || this._warn) return   // never stack blinks
        // FEAT-375: a DOZE (loss stage) is announced first; the lead runs in real ms, like the envelope.
        if (stage !== 'sleepy' && DAY_PARAMS.premonitionStrength > 0) {
            const lo = DAY_PARAMS.premonitionMinMs, hi = Math.max(lo, DAY_PARAMS.premonitionMaxMs)
            this._warn = { t: 0, leadMs: lo + Math.random() * (hi - lo) }
        } else this.forceBlink()
    }

    /** FEAT-375: premonition envelope 0..1 (0 when no doze is pending). One pulse, two when the lead is >= 2 s. */
    premonition () {
        const w = this._warn
        if (!w) return 0
        const n = w.leadMs >= 2000 ? 2 : 1
        return Math.sin(Math.PI * n * Math.min(1, w.t / w.leadMs)) ** 2
    }

    /** Exponential gap (Poisson process) around the current stage's mean, in in-game hours. */
    _drawGapH (stage) {
        const mean = stage === 'tired'     ? DAY_PARAMS.blinkMeanTiredH
                   : stage === 'exhausted' ? DAY_PARAMS.blinkMeanExhaustedH
                   :                         DAY_PARAMS.blinkMeanSleepyH
        return Math.max(1e-4, mean) * -Math.log(1 - Math.random())
    }

    /** Uniform doze duration in ms. */
    _drawHold (minMs, maxMs) { return minMs + Math.random() * Math.max(0, maxMs - minMs) }

    _beginBlink (closeMs, holdMs, openMs, loss) {
        this._blink = { closeMs: Math.max(1, closeMs), holdMs: Math.max(0, holdMs), openMs: Math.max(1, openMs), loss, t: 0 }
    }

    /**
     * THE PUSH COST — why the sky is pushed on a quantized ladder rather than every frame.
     * SkySystem.setTimeOfDay() integrates the atmosphere into the sky LUT on the CPU (~2 ms), and
     * main.js hooks onLookApplied to re-light the prop impostors. ~2 ms a frame is far too much for a
     * look that changes imperceptibly between frames. So the clock runs continuously and only pushes
     * once the hour has moved a full `dayLookQuantH` (default 0.1 h ≈ one push per 6 s real at a
     * 24-min day; the sun moves ~1.5° a push).
     * SKY_CYCLE.playing stays FALSE throughout — this system is the sole driver of the story sky;
     * letting sky.js self-advance too would double-drive it and re-bake per frame.
     */
    _push (force) {
        const q = Math.max(1e-4, DAY_PARAMS.dayLookQuantH)
        if (!force && Math.abs(this._hour - this._lastPushH) < q) return
        this._lastPushH = this._hour
        this._deps.setTimeOfDay(this._hour)
        this._syncGui()   // the read-outs ride the same ladder — no per-frame GUI work
    }

    /**
     * Self-contained debug folder (the SkySystem.addGui / addPropGui pattern — attaches to the
     * existing panel, no edit to debug.js). Hidden in story mode by the existing setDebugLockout,
     * which hides the whole panel.
     */
    addGui (gui) {
        if (!gui) return null
        const f = gui.addFolder('Story · Day (FEAT-47)')

        // Read-outs: lil-gui has no live binding, so these are plain controllers refreshed from the
        // frame loop's GUI tick via updateDisplay() (the same trick sky.js uses for its hour slider).
        const read = { day: runState.day, hour: '07:00', energy: '16.0 h', stage: 'rested', coffeeDebt: '0 h' }
        this._ctrls.push(f.add(read, 'day').name('day').disable())
        this._ctrls.push(f.add(read, 'hour').name('hour').disable())
        this._ctrls.push(f.add(read, 'energy').name('energy').disable())
        this._ctrls.push(f.add(read, 'stage').name('stage').disable())
        this._ctrls.push(f.add(read, 'coffeeDebt').name('coffee debt').disable())
        this._read = read
        this._syncGui()

        f.add(DAY_PARAMS, 'dayLengthSec', 60, 2880, 10).name('day length (s)')
        f.add(DAY_PARAMS, 'dayLookQuantH', 0.02, 0.5, 0.01).name('sky push step (h)')

        // Energy / blink tunables (SM-INV-3: none of this ever reaches the driving HUD — the
        // eyelids ARE the readout in play; these numbers exist for tuning only).
        f.add(DAY_PARAMS, 'fullEnergyH', 4, 24, 0.5).name('full energy (h)')
        f.add(DAY_PARAMS, 'sleepyAtH', 0, 8, 0.5).name('sleepy at (h left)')
        f.add(DAY_PARAMS, 'sleepySteerScale', 0.3, 1, 0.05).name('sleepy steer rate ×')
        f.add(DAY_PARAMS, 'exhaustedSteerScale', 0.3, 1, 0.05).name('exhausted steer rate ×')
        f.add(DAY_PARAMS, 'tiredAtH', 0, 6, 0.5).name('tired at (h left)')
        f.add(DAY_PARAMS, 'coffeeReliefH', 0, 10, 0.5).name('coffee relief (h)')
        f.add(DAY_PARAMS, 'coffeeDebtH', 0, 10, 0.5).name('coffee debt (h)')
        f.add(DAY_PARAMS, 'sleepRateWorstH', 0.5, 6, 0.05).name('sleep rate worst (h/h)')
        f.add(DAY_PARAMS, 'sleepRateBestH', 0.5, 6, 0.05).name('sleep rate best (h/h)')
        f.add(DAY_PARAMS, 'truckSleepRateH', 0.25, 6, 0.05).name('sleep rate truck (h/h)')
        f.add(DAY_PARAMS, 'hungerOn').name('hunger')
        f.add(DAY_PARAMS, 'hungryRate', 1, 3, 0.05).name('hungry drain ×')
        f.add(DAY_PARAMS, 'starvingRate', 1, 3, 0.05).name('starving drain ×')
        f.add(DAY_PARAMS, 'hungryRampH', 0, 12, 0.5).name('hunger ramp (h)')
        f.add(DAY_PARAMS, 'mealHoldH', 0, 16, 0.5).name('standard meal hold (h)')
        f.add(DAY_PARAMS, 'satietyCapH', 4, 24, 0.5).name('satiety cap (h)')
        f.add(DAY_PARAMS, 'blinkMeanSleepyH', 0.1, 4, 0.05).name('sleepy gap (h)')
        f.add(DAY_PARAMS, 'blinkMeanTiredH', 0.1, 4, 0.05).name('tired gap (h)')
        f.add(DAY_PARAMS, 'blinkMeanExhaustedH', 0.1, 4, 0.05).name('exhausted gap (h)')
        f.add(DAY_PARAMS, 'sleepyBlinkMs', 80, 800, 10).name('sleepy blink (ms)')
        f.add(DAY_PARAMS, 'signalBlinkMs', 200, 2000, 10).name('signal blink (ms)')
        f.add(DAY_PARAMS, 'dozeRollS', 0.1, 2, 0.05).name('doze throttle roll-off (s)')
        f.add(DAY_PARAMS, 'lidTravelMs', 20, 300, 5).name('lid travel (ms)')
        f.add(DAY_PARAMS, 'tiredMinMs', 50, 2000, 10).name('tired doze min (ms)')
        f.add(DAY_PARAMS, 'tiredMaxMs', 50, 2000, 10).name('tired doze max (ms)')
        f.add(DAY_PARAMS, 'exhaustedMinMs', 50, 3000, 10).name('exhausted doze min (ms)')
        f.add(DAY_PARAMS, 'exhaustedMaxMs', 50, 3000, 10).name('exhausted doze max (ms)')
        f.add(DAY_PARAMS, 'premonitionMinMs', 0, 5000, 100).name('doze warning min (ms)')
        f.add(DAY_PARAMS, 'premonitionMaxMs', 0, 5000, 100).name('doze warning max (ms)')
        f.add(DAY_PARAMS, 'premonitionStrength', 0, 1, 0.05).name('doze warning strength')

        const acts = {
            coffee: () => this.drinkCoffee(),
            eat:    () => this.eat(DAY_PARAMS.mealHoldH),
            blink:  () => this.forceBlink(),
            blinksEnabled: this._blinksEnabled,
        }
        f.add(acts, 'coffee').name('drink coffee')
        f.add(acts, 'eat').name('eat a standard meal')
        f.add(acts, 'blink').name('force blink')
        f.add(acts, 'blinksEnabled').name('blinks enabled')
            .onChange(v => this.setBlinksEnabled(v))

        // FEAT-55 debug: jump straight to a stage boundary (owner-requested rig — exercising the
        // doze ladder and the energy meter without driving a day out). Values, not deltas.
        const fe = f.addFolder('set energy')
        const jump = {
            rested:    () => this.setEnergy(6),
            sleepy:    () => this.setEnergy(DAY_PARAMS.sleepyAtH),
            tired:     () => this.setEnergy(DAY_PARAMS.tiredAtH),
            exhausted: () => this.setEnergy(0),
        }
        fe.add(jump, 'rested').name('6 h — rested')
        fe.add(jump, 'sleepy').name('4 h — sleepy')
        fe.add(jump, 'tired').name('2 h — tired')
        fe.add(jump, 'exhausted').name('0 h — exhausted')
        fe.close()
        return f
    }

    /** Refresh the folder's read-outs. Cheap; safe to call before addGui() has ever run. */
    _syncGui () {
        if (!this._read) return
        this._read.day = runState.day
        const h = Math.floor(this._hour), m = Math.floor((this._hour - h) * 60)
        this._read.hour = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
        this._read.energy = `${this._energyH.toFixed(1)} h`
        this._read.stage = this.stage()
        this._read.coffeeDebt = `${this._coffeeDebt.toFixed(1)} h`
        for (const c of this._ctrls) c.updateDisplay()
    }
}
