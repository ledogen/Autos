// CENSUS (BUG-330, DEC-689), not a gate: the burger joint's road grade (poi.js mouthGrade, the steepest 8 m chord within
// 50 m either way of its mouth) per seed, and every POI's pad, as JSON Lines on stdout.
//   node test/joint-grade-census.mjs <seed…>            the rule as built
//   BEFORE=1 node test/joint-grade-census.mjs <seed…>   the joint's `mouthGrades` stripped: the siting before BUG-330
// Compare two runs' `pads` to count re-picks. ~35 s of CPU a seed.
import { POI_ROSTER, mouthGrade } from '../src/poi.js'
import { buildStoryRegion } from './lib/story-region.mjs'

if (process.env.BEFORE) for (const slot of POI_ROSTER) delete slot.mouthGrades
for (const s of process.argv.slice(2)) {
    const { road, out } = buildStoryRegion(s)
    const j = out.find(q => q.type === 'foodVendor')
    console.log(JSON.stringify({ seed: s, joint: j && { id: j.id, x: Math.round(j.x), z: Math.round(j.z), grade: +mouthGrade(road, j).toFixed(4) },
        pads: out.map(q => `${q.type}:${q.id}`) }))
}
