// CHECK (not a gate yet): node test/feat302-drive-mouth.mjs --seed=<s>[,<s>…]
//
// FEAT-302 (owner 2026-11-24): a set-back pad's driveway "connects to the road with what is effectively a junction":
// it carries the road's surface at the asphalt's edge and blends to the pad's. Per driveway, sampled every metre across
// the mouth's body, on the carved ground the terrain mesh and the physics both read (analyticHeight):
//   step   the carved ground just past the ribbon edge minus the asphalt just inside it (want ~0: flush, no drop)
//   slope  the ground's cross slope over the first 0.2 m past the edge minus the asphalt's over its last 0.2 m
//          (want ~0: the road's normal carried on)
//   pad    the ground just inside the pad minus the pad's dirt (want ~0)
//   grade  the steepest 0.25 m step from the edge to the pad
// Fails (exit 1) when |step| > 0.03 m, |slope| > 0.03 or |pad| > 0.03 m anywhere.
import { buildStoryRegion } from './lib/story-region.mjs'
import { RANGER_PARAMS as P } from '../data/ranger.js'

const seeds = ((process.argv.find((a) => a.startsWith('--seed=')) || '').split('=')[1] || '1231671296').split(',')
const cm = P.roadClearanceMargin ?? 0.15
let bad = 0
for (const s of seeds) {
    const r = buildStoryRegion(s)
    const road = r.poi._d.getRoad(), terrain = r.poi._d.getTerrain()
    for (const q of r.poi.list()) {
        const d = q.drive
        if (!d) continue
        const at = (u, v) => [q.x + q.tx * u + q.nx * v, q.z + q.tz * u + q.nz * v]
        const H = (u, v) => terrain.analyticHeight(...at(u, v)), R = (u, v) => road.sampleRoadTopY(...at(u, v))
        let step = 0, slope = 0, pad = 0, grade = 0, gAt = ''
        for (let k = 0; k < d.us.length; k++) {
            const u = d.us[k], v = d.vs[k]
            if (Math.abs(u - d.u) > d.hw) continue
            const e = H(u, v + 0.02) - R(u, v - 0.02)
            const sl = (H(u, v + 0.22) - H(u, v + 0.02)) / 0.2 - (R(u, v - 0.02) - R(u, v - 0.22)) / 0.2
            const p = H(u, -q.halfWid + 0.3) - (q.y - cm)
            if (Math.abs(e) > Math.abs(step)) step = e
            if (Math.abs(sl) > Math.abs(slope)) slope = sl
            if (Math.abs(p) > Math.abs(pad)) pad = p
            for (let vv = v + 0.02; vv < -q.halfWid; vv += 0.25) { const g = Math.abs(H(u, vv + 0.25) - H(u, vv)) / 0.25; if (g > grade) { grade = g; gAt = `u${(u - d.u).toFixed(1)} t${((vv - v) / (-q.halfWid - v)).toFixed(2)}` } }
        }
        const ok = Math.abs(step) <= 0.03 && Math.abs(slope) <= 0.03 && Math.abs(pad) <= 0.03
        if (!ok) bad++
        console.log(`${ok ? 'ok ' : 'BAD'} seed ${s} ${q.modelKey ?? q.type} w ${(2 * d.hw).toFixed(1)} step ${step.toFixed(3)} slope ${slope.toFixed(3)} pad ${pad.toFixed(3)} grade ${(100 * grade).toFixed(0)}% @${gAt} rise ${(q.y - d.ys[d.ys.length >> 1]).toFixed(2)}`)
    }
}
console.log(bad ? `FAIL ${bad}` : 'PASS')
process.exit(bad ? 1 : 0)
