// INFRA-19: the requisition's loaded total (FEAT-292, DEC-424) and the seeded streams it shares with the offer board,
// moved verbatim from offer-board.js so poi.js (the camp choice) does not import the whole board.
import { REQUISITION } from '../data/offers.js'
import { djb2, mulberry32 } from './seed.js'

export const rngFor = (key) => mulberry32(djb2(key))
export const routeRngFor = (seed, offer) => rngFor(`offer:${seed}:${offer.poiId}:${offer.slot}:${offer.k}:route`)

/** FEAT-103: a requisition line's source — the nearest POI of its `from` type to the camp, ties to the id. */
export const lineSource = (pois, camp, type) => {
    const d2 = (q) => (q.x - camp.x) ** 2 + (q.z - camp.z) ** 2
    return (pois || []).filter(q => q.type === type).sort((a, b) => (d2(a) - d2(b)) || (a.id < b.id ? -1 : 1))[0]
}
/** FEAT-103: a fetch line goes to the camp and nowhere else, at any length (mission.js `anyLeg`). FEAT-292
 *  (DEC-424): it leaves its source by the nearer end of the source's road (`nearerEnd`), not the seeded one. */
export const lineDest = (campOnly) => ({ kind: 'poi', pick: 0, pois: campOnly, strict: true, anyLeg: true, nearerEnd: true })

/**
 * FEAT-292 (DEC-424): the requisition's LOADED TOTAL in road meters with `camp` as the camp — every line planned
 * exactly as the board plans it (the same source, route stream and destination wish; `plan` is
 * MissionSystem.planOffer): the four fetch lines source → camp plus the signs line out from the camp. Null when a
 * line has no source or does not plan. poi.js reads it to choose the camp's crossing.
 */
export function requisitionTotal (seed, pois, camp, plan) {
    let sum = 0
    for (const [i, line] of REQUISITION.entries()) {
        const src = lineSource(pois, camp, line.from)
        const m = src && plan(src, { rng: routeRngFor(seed, { poiId: src.id, slot: `r${i}`, k: 0 }),
            dest: line.targets ? { kind: 'roadside' } : lineDest([camp]) })
        if (!m) return null
        sum += m.distance
    }
    return sum
}
