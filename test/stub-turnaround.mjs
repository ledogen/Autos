// test/stub-turnaround.mjs — FEAT-392 gate (DEC-686, owner 2026-12-11: "yes, level turnaround at steep stub ends" — "also
// place the roadblock signs at the end"). On the shared STORY_SEEDS regions (test/lib/story-region.mjs), every stub end
// (road.stubEnds(): a road ending at a graph leaf) within the region radius:
//   · that was steeper than 8 % anywhere over its last 15 m is now level there: no 1 m step over 1 % (runProfile, the one
//     surface the ribbon, the carve and physics read; road.js _applyStubTurnaround);
//   · its 15 m ease is never steeper than the road was there (+0.5 % for the Hermite interpolation);
//   · one not steeper than 8 % is untouched;
//   · inside the planners' wall it has a barricade row standing at its tip (poi.js _stubRows: the middle one within 3 m).
// At least one steep end must be seen over the seeds, or the gate proves nothing.
import { buildStoryRegion, STORY_SEEDS } from './lib/story-region.mjs'
import { stubEndsBeforeAfter } from './lib/stub-ends.mjs'
import { REGION_RADIUS_M } from '../src/story.js'
import { REGION_MARGIN } from '../src/mission.js'

let fail = 0, steep = 0
const ok = (c, m) => { if (!c) { console.log(`  ✗ ${m}`); fail = 1 } }
for (const s of STORY_SEEDS) {
    const { road, C, poi } = buildStoryRegion(s)
    const bars = poi.barricades(), wall = REGION_RADIUS_M - REGION_MARGIN
    const ends = stubEndsBeforeAfter(road, C)
    for (const e of ends) {
        const at = `${s} (${e.x.toFixed(0)}, ${e.z.toFixed(0)})`
        if (e.before > 0.08) {
            steep++
            ok(e.max15 <= 0.01, `${at}: steep end (${(e.before * 100).toFixed(1)} %) held level: worst ${(e.max15 * 100).toFixed(2)} %`)
            ok(e.maxEase <= e.beforeEase + 0.005, `${at}: ease ${(e.maxEase * 100).toFixed(1)} % ≤ the road's own ${(e.beforeEase * 100).toFixed(1)} %`)
        } else ok(e.max15 === e.before && e.dTip === 0, `${at}: a gentle end (${(e.before * 100).toFixed(1)} %) is untouched`)
        if (Math.hypot(e.x - C.x, e.z - C.z) <= wall) {
            const d = Math.min(...bars.map((b) => Math.hypot(b.x - e.x, b.z - e.z)))
            ok(d < 3, `${at}: a barricade row at the tip (nearest ${d.toFixed(1)} m)`)
        }
    }
    console.log(`  seed ${s}: ${ends.length} stub ends, ${ends.filter((e) => e.before > 0.08).length} steep`)
}
ok(steep > 0, `at least one steep stub end over ${STORY_SEEDS.length} seeds (saw ${steep})`)
console.log(fail ? 'stub-turnaround: FAIL' : `stub-turnaround: PASS (${steep} steep ends held level)`)
process.exit(fail)
