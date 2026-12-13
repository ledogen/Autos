// test/lib/stub-ends.mjs — FEAT-392 (DEC-686): a region's stub ends read before and after the level turnaround, for the
// census (test/stub-turnaround-census.mjs) and the gate (test/stub-turnaround.mjs).
//
// "Before" is the same build with RoadSystem._applyStubTurnaround switched off on the instance (profile caches dropped),
// so the two differ by the turnaround alone. Per end, on runProfile (the surface the deck, carve and physics share): the
// steepest 1 m grade over the last 15 m (`max15`), the steepest over the 15 m ease before it (`maxEase`), the tip's
// height change (`dTip`: the cut or fill the level end asks for).
import { REGION_RADIUS_M } from '../../src/story.js'

function readEnds (road, C) {
    const out = []
    road.invalidateProfileCaches()
    for (const end of road.stubEnds()) {
        if (Math.hypot(end.x - C.x, end.z - C.z) > REGION_RADIUS_M) continue
        const { key, atA } = end, e = road._network.get(key), L = e.polyCum.at(-1), o = e.arcOrigin ?? 0
        const y = (d) => road.runProfile((atA ? d : L - d) - o, key).gradeY
        let max15 = 0, maxEase = 0
        for (let d = 0; d < 30 && d + 1 <= L; d++) {
            const g = Math.abs(y(d + 1) - y(d))
            if (d < 15) max15 = Math.max(max15, g); else maxEase = Math.max(maxEase, g)
        }
        out.push({ key, atA, x: end.x, z: end.z, L, max15, maxEase, yTip: y(0) })
    }
    return out
}

/** Every stub end within REGION_RADIUS_M of C: { key, atA, x, z, L, max15, maxEase, before, beforeEase, dTip }. */
export function stubEndsBeforeAfter (road, C) {
    const after = readEnds(road, C)
    road._applyStubTurnaround = () => undefined   // an instance property over the prototype's method…
    const before = readEnds(road, C)
    delete road._applyStubTurnaround              // …and the method again
    road.invalidateProfileCaches()
    return after.map((a, i) => ({ ...a, before: before[i].max15, beforeEase: before[i].maxEase, dTip: a.yTip - before[i].yTip }))
}
