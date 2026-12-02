// src/gen-hold.js — PERF-33: the freeze guard's decision, pure so a node gate can drive it (QUAL-38 step 4).
// Owner ruling 2026-09-24: smooth driving beats everything EXCEPT at the edge of generation — if the
// truck would reach ground that is not built within HOLD_ENTER_S at its current speed, it is OK to
// freeze until drivable road exists. main.js owns what "ready" means (`_groundReadyAt`, `_readyAheadS`)
// and every side effect (the sim pause, the warning triangle, the perf event); this holds the timing.
const HOLD_ENTER_S = 2.0       // hold when ready ground ahead < this many seconds of travel
const HOLD_EXIT_S = 3.0        // release once this much is ready (hysteresis — no hold/release flapping)
const HOLD_MAX_S = 8           // a hold that has not cleared by now gives up (never soft-lock the game)…
const HOLD_COOLDOWN_S = 5      // …and the guard stands down this long before it may hold again
const HOLD_WARN_LINGER_S = 3   // the triangle outlives the hold so a sub-second one is still seen

export function createGenHold () {
  let hold = false, since = 0, cooldownUntil = 0, warnUntil = 0
  /** Once per frame. `readyAheadS(lookS)` = seconds of travel to ground that is not ready, looking
   *  `lookS` ahead (Infinity = all ready / stopped). It is a function, not a number, because it is only
   *  called on the branches that need it — with the guard off the world systems may not exist.
   *  @returns {{hold: boolean, warn: boolean}} hold = pause the sim; warn = show the triangle. */
  return function step (nowS, guardOn, readyAheadS) {
    if (!guardOn) {
      hold = false
    } else if (hold) {
      const timedOut = nowS - since > HOLD_MAX_S
      if (timedOut || readyAheadS(HOLD_EXIT_S) >= HOLD_EXIT_S) {
        hold = false
        if (timedOut) cooldownUntil = nowS + HOLD_COOLDOWN_S
      }
    } else if (nowS >= cooldownUntil && readyAheadS(HOLD_ENTER_S) < HOLD_ENTER_S) {
      hold = true
      since = nowS
    }
    if (hold) warnUntil = nowS + HOLD_WARN_LINGER_S
    return { hold, warn: nowS < warnUntil }
  }
}
