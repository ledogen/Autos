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
//   • THE CREEP AND THE HEARTBEAT ARE THE WARNING (DEC-555, DEC-560; the heartbeat returned by DEC-627): no
//     glow, no letter tile. The next cell slides toward the arrow, and in the last `escalateS` seconds before a
//     line a kick-drum heartbeat rises from 48 to 140 bpm (`intensity`, `heartbeatStep`; heartbeat-audio.js).
//   • THE OFFER'S GATE IS MARKED, AND CROSSING IT IS THE "OPTIONAL ITEM LOST" BEAT. A gate of X is earned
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
 * Which bar a job gets (QUAL-36 DEC-399/DEC-181; FEAT-361 DEC-626, DEC-628): 'full' = the clock is the letter, bar with the
 * item's gate mark and the deed pips; 'tip' = haul and freight (always, whoever the giver), the clock decides the tip, no
 * marks (the deed is the count / kg). Fragile is 'full' since DEC-822: it ranks on time as a courier job does (it is
 * strapped, so it has a cargoKg too: test it first). Every job has a bar.
 */
export function rankBarMode (job) {
    return !job.fragile && (job.bundles || job.cargoKg) ? 'tip' : 'full'
}
/** DEC-822: does this job's bar carry the deed pips (1 at the B line, 1/2 at the C line)? Only where the letter on the bar
 *  earns the deed: not haul / freight, not an off-the-books job, a requisition line or an unpaid test job. */
export function deedPips (job) {
    return rankBarMode(job) === 'full' && job.deeds !== 'none' && !job.line && !!job.fromPoi
}

/** DEC-848: how many cells of the tape, from S, still earn a whole deed and a half: `deedOf(letter)` is economy.js deedsFor at the
 *  load's condition now. The pips stand on those lines: 3 and 4 by the letter alone, 4 and 5 cared for, 0 (no whole) and 4 smashed. */
export function pipCells (deedOf) {
    const n = (d) => RANK_ORDER.filter(l => deedOf(l) >= d).length
    return { whole: n(1), half: n(0.5) }
}

/** The pips' widths, px: a bare glyph with its tick; each pip with label and tick (12 px JetBrains Mono, index.html .rt-pip). */
const PIP = { bare: 13, whole: 60, half: 74 }
const PIP_TEXT = { whole: '1 deed', half: '1/2 deed' }
/**
 * Where the two deed pips stand under the bar. A pip ends on its own line, tick and all, and is drawn ONLY while that line is in the
 * window: a pip parked at the edge stood under the wrong letter and read "S = 1 deed, A = 1/2" (FEAT-400). Until the first line comes
 * into view its rule is said in words at the right edge instead ("B or better: 1 deed"). A label with no room is dropped, its glyph stays.
 * @param {{whole:number, half:number}} cells — pipCells: how many cells from S earn it, 0 = not on offer
 * @param {number} x0 — where the S cell starts, px from the window's left edge
 * @param {number} cellW
 * @param {number} w — the window's width, px
 * @returns {{whole:object|null, half:object|null}} {right: the pip's right edge, label, tick, text}, or null = not drawn
 */
export function pipLayout (cells, x0, cellW, w) {
    const edge = w - 2, first = cells.whole ? 'whole' : 'half'
    const pip = (k) => {
        const x = x0 + cells[k] * cellW
        if (!cells[k] || x < PIP.bare) return null
        if (x <= edge) return { right: x, label: x >= PIP[k], tick: true, text: PIP_TEXT[k] }
        return k === first ? { right: edge, label: true, tick: false, text: `${RANK_ORDER[cells[k] - 1]} or better: ${PIP_TEXT[k]}` } : null
    }
    return { whole: pip('whole'), half: pip('half') }
}

export const RANK_TIMER_PARAMS = {
    appearS:    15,     // s — the bar pops up this long before the S/A line, not before (paper rounds)
    // R-22 (owner, 2026-10-24): on a courier job the bar shows only NEAR THE GOAL — "if you're
    // definitely not making C there's no need to watch it go S > A > B". main.js latches it on once the
    // route remaining is inside the last nearFrac of the drive (never under nearMinM), and from then
    // to the end of the job. A paper round has no one goal, so it keeps appearS.
    nearFrac:   0.25,
    nearMinM:   400,    // m
    beatS:      3,      // s — how long the "optional item lost" / "too slow" beat holds on screen
    // The heartbeat (FEAT-87, back by DEC-627) [owner, 2026-10-01: "slow and mild leading into fast, stronger
    // pulsing right before breakaway"; top 140 bpm, 2026-10-02]: ONE oscillator whose frequency ramps with
    // intensity² and whose peaks fire the kick. No randomness.
    escalateS:  10,     // s — a line within this many seconds starts the heartbeat
    pulseHzMin: 0.8,    // Hz — the oscillator at the start of the ramp (48 bpm)
    pulseHzMax: 140 / 60, // Hz — …at the line (140 bpm)
    heartMin:   0.35,   // heartbeat loudness at the start of the ramp (→ 1 at the line; × 0.5 for a light line)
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
 * @returns {{shown:boolean, letter:string, intensity:number, heavy:boolean, lost:boolean, slow:boolean}}
 *   `shown`     the timer is on screen — from appearS before the S/A line to the end of the job
 *   `letter`    the band under the arrow now
 *   `intensity` 0 → 1 over the last escalateS seconds before the NEXT line, 0 further out and in D (the heartbeat)
 *   `heavy`     the next line is the bonus gate or the C/D line
 *   `lost`      the bonus gate went past on THIS step (fires once)
 *   `slow`      the C/D line went past on THIS step (fires once)
 */
export function rankTimerFrame (layout, elapsed, prevElapsed, P = RANK_TIMER_PARAMS) {
    if (!layout) return { shown: false, letter: 'D', intensity: 0, heavy: false, lost: false, slow: false }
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
    const nextT = i < 4 ? layout.bands[i].t1 : null   // the line ahead; none once in D
    const intensity = nextT == null ? 0 : Math.min(1, Math.max(0, 1 - (nextT - e) / P.escalateS))
    const heavy = nextT != null && (nextT === layout.gateT || nextT === layout.slowT)
    return { shown, letter, intensity, heavy, lost: crossed(layout.gateT), slow: crossed(layout.slowT) }
}

/**
 * BUG-303 / DEC-627: one step of the heartbeat oscillator. Its frequency ramps pulseHzMin → pulseHzMax with intensity²;
 * the phase INTEGRATES (phase += 2π·f·dt) so the ramp is continuous. A beat fires on the step the phase crosses a PEAK
 * (sin = 1, phase = π/2 + 2πk). Calm (intensity 0) resets the phase and is silent.
 * @returns {{phase:number, beat:boolean, level:number}} `level` is the kick's loudness 0..1 (× 0.5 for a light line)
 */
export function heartbeatStep (phase, intensity, dt, heavy, P = RANK_TIMER_PARAMS) {
    if (intensity <= 0) return { phase: 0, beat: false, level: 0 }
    const freq = P.pulseHzMin + (P.pulseHzMax - P.pulseHzMin) * intensity * intensity
    const next = phase + 2 * Math.PI * freq * dt
    const peak = (p) => Math.floor((p - Math.PI / 2) / (2 * Math.PI))
    return { phase: next, beat: peak(next) > peak(phase), level: (P.heartMin + (1 - P.heartMin) * intensity) * (heavy ? 1 : 0.5) }
}
