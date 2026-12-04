// src/rank-timer.js — FEAT-87: the live rank timer, pure math.
//
// A mission's rank is the par ratio (elapsed / par) bucketed by the thresholds FROZEN at accept
// (FEAT-53). Laid out along a time axis those thresholds are four lines ahead of the player —
// S→A, A→B, B→C, C→D — and the run starts in S. This module turns a mission's contract into that
// line-up (`rankTimerLayout`) and, per frame, answers "which band am I in, and did a line just go
// past" (`rankTimerFrame`). run-hud.js owns the DOM: the rank scroller (FEAT-342, DEC-555) — a tape of
// equal-width cells, one per letter, sliding under a fixed arrow. `tapeX` is the one piece of
// geometry the rank, energy and hunger scrollers share.
//
// What is binding here (DESIGN.md SM-INV-3 as amended 2026-08-17, and the FEAT-87 rulings):
//   • BOUNDARY PROXIMITY ON THE BAR; the digits live elsewhere. This module hands out seconds so the
//     tape can be placed; the bar itself never shows them. Q-6 (owner, 2026-10-31) reversed the old
//     digit ban: BEFORE the bar shows, the promise overlay prints "finish in x:xx or better for S
//     rank" from these same seconds (main.js _promiseRows); once the bar is up it replaces that.
//   • NOT THERE UNTIL IT MATTERS (owner, 2026-10-01). The bar pops up `appearS` (15) seconds before
//     the S/A line and stays for the rest of the job. `shown` is that decision.
//   • THE CREEP IS THE ONLY WARNING (DEC-555, DEC-560): no glow, no heartbeat, no letter tile. The
//     next cell slides toward the arrow; that is all the player is told before a line goes past.
//   • THE OFFER'S GATE IS MARKED, AND CROSSING IT IS THE "BONUS LOST" BEAT. A gate of X is earned
//     at X or better (economy.js bonusEarned), so the bonus lapses the instant the X band ends:
//     gate 'S' is the S/A line, 'A' the A/B line, 'B' the B/C line, 'C' the C/D line. `lost` fires
//     on exactly the frame elapsed steps over it.
//   • D IS VISUAL PRESSURE, NOT A CLIFF. `slow` fires when the C/D line goes past so the bar can
//     make a moment of it; the tip underneath steps at these same lines (SM-INV-4, DEC-572) and this
//     module never touches money.
//
// Pure: imports nothing, no DOM, no clock of its own (elapsed comes from the mission state
// machine, which is what the result card grades on — the bar and the letter cannot disagree).

/** Rank letters in the order the bands lie along the time axis. */
export const RANK_ORDER = ['S', 'A', 'B', 'C', 'D']

/**
 * Which bar a job gets (QUAL-36 DEC-399/DEC-181; FEAT-361 DEC-626): 'full' = hurried job, bar with the deed gate mark;
 * 'tip' = calm job whose clock still decides the tip (a HAUL always, fragile / freight only with an Impatient giver),
 * no gate mark (the deed is the count / condition / kg); null = no bar.
 */
export function rankBarMode (job) {
    const calm = !!(job.fragile || job.bundles || job.cargoKg)
    if (!calm) return 'full'
    return job.bundles || job.traits?.includes('impatient') ? 'tip' : null
}

export const RANK_TIMER_PARAMS = {
    appearS:    15,     // s — the bar pops up this long before the S/A line, not before (paper rounds)
    // R-22 (owner, 2026-10-24): on a courier job the bar shows only NEAR THE GOAL — "if you're
    // definitely not making C there's no need to watch it go S > A > B". main.js latches it on once the
    // route remaining is inside the last nearFrac of the drive (never under nearMinM), and from then
    // to the end of the job. A paper round has no one goal, so it keeps appearS.
    nearFrac:   0.25,
    nearMinM:   400,    // m
    beatS:      1.4,    // s — how long the "bonus lost" / "too slow" beat holds on screen
}

/**
 * FEAT-342 (DEC-555): where a value sits on a scroller's tape, in px from the tape's left edge. The tape is equal-width
 * cells; cell k covers `boundaries[k]` .. `boundaries[k + 1]` of the value, so a state that lasts twice as long still
 * takes one cell and the arrow creeps across it at half the speed (piecewise linear). The last cell is open-ended:
 * `boundaries.at(-1)` is where the arrow reaches its MIDDLE and stops.
 * @param {number} value
 * @param {number[]} boundaries  ascending, one more than there are cells
 * @param {number} cellW
 */
export function tapeX (value, boundaries, cellW) {
    const n = boundaries.length - 1
    if (value <= boundaries[0]) return 0
    for (let k = 0; k < n; k++) {
        const lo = boundaries[k], hi = boundaries[k + 1]
        if (value < hi) return (k + (value - lo) / (hi - lo) * (k === n - 1 ? 0.5 : 1)) * cellW
    }
    return (n - 0.5) * cellW
}

/**
 * The band line-up for one accepted job: where each letter starts and ends in SECONDS of elapsed.
 *
 * @param {number} par — the job's par (seconds)
 * @param {{S:number,A:number,B:number,C:number}} thresholds — the ratios frozen at accept
 * @param {string|null} [gate] — the offer's bonus gate letter (S/A/B/C), or null for no bonus
 * @returns {{bands:Array<{letter:string,t0:number,t1:number}>, gateT:number|null, slowT:number, tape:number[]}|null}
 *   `bands` run S→D contiguous from 0; D's `t1` is Infinity. `gateT` is the second the bonus
 *   lapses (null without a gate). `slowT` is the C/D line. `tape` is the boundaries `tapeX` wants (D's end: one C band
 *   past the C/D line, where the arrow stops mid-cell). Null for a degenerate par.
 */
export function rankTimerLayout (par, thresholds, gate = null) {
    if (!isFinite(par) || par <= 0 || !thresholds) return null
    const edges = [0, thresholds.S * par, thresholds.A * par, thresholds.B * par, thresholds.C * par, Infinity]
    const bands = RANK_ORDER.map((letter, i) => ({ letter, t0: edges[i], t1: edges[i + 1] }))
    // The gate's band ends where its letter lapses — the last second the bonus is still earnable.
    const gi = gate ? RANK_ORDER.indexOf(gate) : -1
    const gateT = (gi >= 0 && gi < 4) ? bands[gi].t1 : null   // D is never a gate (economy.js)
    // `par`/`thresholds` ride along so the frame can bucket by RATIO with gradeRun's own
    // arithmetic (`ratio <= threshold`), not by comparing seconds against a product — the two
    // differ by an ulp at the line, and the bar must never show a letter the card won't.
    return { bands, gateT, slowT: edges[4], tape: [...edges.slice(0, 5), 2 * edges[4] - edges[3]], par, thresholds: { ...thresholds } }
}

/** The band a ratio falls in — gradeRun's bucketing, verbatim (on the line is still the better letter). */
function letterAt (ratio, T) {
    if (ratio <= T.S) return 'S'
    if (ratio <= T.A) return 'A'
    if (ratio <= T.B) return 'B'
    if (ratio <= T.C) return 'C'
    return 'D'
}

/**
 * One frame of the timer.
 *
 * @param {ReturnType<typeof rankTimerLayout>} layout
 * @param {number} elapsed — seconds on the mission clock now
 * @param {number} prevElapsed — the same, last frame (crossings are detected on the step)
 * @param {object} [P]
 * @returns {{shown:boolean, letter:string, lost:boolean, slow:boolean}}
 *   `shown`     the timer is on screen — from appearS before the S/A line to the end of the job
 *   `letter`    the band under the arrow now
 *   `lost`      the bonus gate went past on THIS step (fires once)
 *   `slow`      the C/D line went past on THIS step (fires once)
 */
export function rankTimerFrame (layout, elapsed, prevElapsed, P = RANK_TIMER_PARAMS) {
    if (!layout) return { shown: false, letter: 'D', lost: false, slow: false }
    const e = Math.max(0, elapsed), T = layout.thresholds
    const shown = e >= layout.bands[0].t1 - P.appearS
    const letter = letterAt(e / layout.par, T)
    const prevLetter = letterAt(Math.max(0, prevElapsed) / layout.par, T)
    const i = RANK_ORDER.indexOf(letter)
    // A line is crossed on the step whose letter is worse than the last step's — by letters, so a
    // beat fires on exactly the frame the card's letter would change, never an ulp early or late.
    const li = RANK_ORDER.indexOf(prevLetter)
    const crossed = (t) => {
        if (t == null || !isFinite(t)) return false
        const k = layout.bands.findIndex(b => b.t1 === t)     // the band that ends on this line
        return li <= k && i > k
    }
    return { shown, letter, lost: crossed(layout.gateT), slow: crossed(layout.slowT) }
}
