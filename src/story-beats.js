// src/story-beats.js — FEAT-396 (DEC-826): which free-play story beat is due. Pure: main.js _beatTick / _shopBeat hand in the
// run's state and play the cards (data/dialogue.js BEATS) through the tutorial's own queue. Every main trigger is read off run
// state that the save carries, and "said" is the dialogue system's seen set (dialogueSeen in the save), so a resume neither
// loses a main beat nor repeats one. No beat explains anything (DEC-692): a hint is src/hints.js.

export const BEAT = { roadM: 1200, roadMinM: 500, campM: 80, bigOrder: 75 }   // [DEFAULT] m to the camp; $ of one checkout

/** The run's next main beat, or null, one at a time. `s`: { missions, day, hour, deedsMet, oneShort (a whole deed or less to go), half (half of the deeds), bossTaken, bossLive, campM (m,
 *  Infinity with no camp), pricesUp (the cost of things is over day 1's), closing (driving toward it, no job in hand) }; `has(key)`: said this run. */
export function beatDue (s, has) {
    const toCamp = s.deedsMet && !s.bossTaken
    for (const [key, when] of [
        ['beat-final', s.bossLive],
        ['beat-deeds', toCamp],
        ['beat-camp', toCamp && s.campM < BEAT.campM],
        ['beat-road', toCamp && s.closing && s.campM < BEAT.roadM && s.campM > BEAT.roadMinM],
        ['beat-firstjob', s.missions === 1],
        ['beat-morning', s.day === 2 && s.hour >= 5 && s.hour < 12],   // DEC-360: free play opens on day 1
        ['beat-morning3', s.day === 3 && s.hour >= 5 && s.hour < 12 && !s.deedsMet],
        ['beat-prices', s.pricesUp && s.hour >= 12 && !s.bossTaken],   // the first day it costs more; after noon: the mornings have their own calls
        ['beat-note', has('note-given')],   // main.js marks it at the delivery of the private note
        ['beat-halfway', s.half && !s.oneShort && !s.deedsMet],
        ['beat-oneshort', s.oneShort && !s.deedsMet],
    ]) if (when && !has(key)) return key
    return null
}

/** What the shopkeeper says to a paid cart (DEC-715), or null. `lines`: [{ m, goal, tire, family }], the last two the part's
 *  own. The rarest thing first: a new kind of tire, the first upgrade, a big order, then the two pleasantries. */
export function shopBeat (lines, spend, has) {
    if (!(spend > 0)) return null
    const tire = (f) => lines.some(l => l.tire && l.family === f && l.m.startsWith('buy'))
    for (const [key, when] of [
        ['beat-tire-sport', tire('sport')], ['beat-tire-offroad', tire('offroad')], ['beat-tire-hd', tire('hd')],
        ['beat-upgrade', lines.some(l => l.goal === 'truck')],
        ['beat-bigorder', spend >= BEAT.bigOrder], ['beat-order', true], ['beat-order2', true],
    ]) if (when && !has(key)) return key
    return null
}
