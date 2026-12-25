// src/story-beats.js — FEAT-396 (DEC-826): which free-play story beat is due. Pure: main.js _beatTick / _shopBeat hand in the
// run's state and play the cards (data/dialogue.js BEATS) through the tutorial's own queue. Every main trigger is read off run
// state that the save carries, and "said" is the dialogue system's seen set (dialogueSeen in the save), so a resume neither
// loses a main beat nor repeats one. No beat explains anything (DEC-692): a hint is src/hints.js.

import { DOOR, RIDE } from '../data/dialogue.js'
import { CALL } from '../data/tutorial.js'
import { rngFor } from './requisition.js'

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

const TIMED = new Set(['delivery', 'fragile', 'freight', 'demolition', 'papers'])   // the families whose letter is the clock's (haul counts the load)
/** How a hand-over went: 'rough' (the load), else 'late' (a C or a D on the clock), else 'good'. `r`: { letter, dockPct, aboard,
 *  loaded, line, meanAccuracy }, a job's or a paper round's result, or { letter } at a stop part-way. */
export function doorMood (family, r) {
    if (r.line && !r.line.delivered) return 'late'   // the camp did not count it
    if (r.dockPct > 0 || r.aboard < r.loaded || r.meanAccuracy < 0.5) return 'rough'
    return TIMED.has(family) && !r.line && 'CD'.includes(r.letter) ? 'late' : 'good'
}

/** FEAT-400 (finding 8): what the person at the door says, or null (mom's house: DEC-714).
 *  Seeded on the job and the stop (`id`, `leg`): the same hand-over after the same lines always says the same one. `said`: this
 *  run's lines, oldest first; none comes twice while its pool holds one not said yet, then the one said longest ago. `type`: the place's POI type, null at a roadside spot. Returns { who, text },
 *  who null unless the place has a cast of its own. */
export function doorLine ({ id, leg = 0, type = null, family, thingId = null, passenger = false, fetch = false, mood }, said = []) {
    if (type === 'momsHouse') return null
    const cast = DOOR.cast[type], row = cast ?? DOOR.kind[passenger ? 'ride' : fetch ? 'fetch' : DOOR.kind[thingId] ? thingId : family]
    const at = row === DOOR.kind.delivery && mood === 'good' ? DOOR.place[type ?? 'roadside'] : null
    const pool = [...(row?.[mood] ?? row?.good ?? []), ...(at ? [at, at] : [])]   // the place's own line at double weight
    if (!pool.length) return null
    const i = Math.floor(rngFor(`door:${id}:${leg}`)() * pool.length)
    return { who: cast?.who ?? null, text: [...pool.slice(i), ...pool.slice(0, i)].reduce((a, b) => said.lastIndexOf(b) < said.lastIndexOf(a) ? b : a) }
}

export const RIDE_AT = [0.12, 0.4, 0.66]   // [DEFAULT] of the way there: a passenger's three lines
/** A passenger's line that is due, or null: { key, text }. The last mark passed only, so a wait behind another card never brings
 *  two in a row; and only while the road left holds it (DEC-804), `runS(text)` being its reading time. */
export function rideLine (id, goneM, leftM, runS, has) {
    const i = RIDE_AT.findLastIndex(f => goneM >= f * (goneM + leftM)), key = `ride:${id}:${i}`
    if (i < 0 || has(key)) return null
    const text = RIDE[Math.floor(rngFor(`ride:${id}`)() * RIDE.length)][i]
    return leftM >= runS(text) * CALL.kmh / 3.6 + CALL.spareM ? { key, text } : null
}
