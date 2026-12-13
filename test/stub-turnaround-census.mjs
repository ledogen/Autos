// test/stub-turnaround-census.mjs — FEAT-392 (DEC-686) census: every stub end of a story region, its grade over the last
// 15 m before and after the level turnaround. Rainy-day script, NOT a gate (test/stub-turnaround.mjs is the gate).
// The columns are test/lib/stub-ends.mjs's, plus whether poi.js stood a barricade row at the end (inside the wall).
//
//   node test/stub-turnaround-census.mjs <seed…> [--at=seed:x:z,…] [--json=out.json]
import { writeFileSync } from 'node:fs'
import { buildStoryRegion } from './lib/story-region.mjs'
import { stubEndsBeforeAfter } from './lib/stub-ends.mjs'
import { REGION_RADIUS_M } from '../src/story.js'
import { REGION_MARGIN } from '../src/mission.js'

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3)
const seeds = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const at = new Map(arg('at') ? arg('at').split(',').map((t) => { const [s, x, z] = t.split(':'); return [s, { x: +x, z: +z }] }) : [])
const rows = []

for (const s of seeds) {
    const t0 = Date.now()
    const { road, C, poi } = buildStoryRegion(s)
    const ends0 = stubEndsBeforeAfter(road, C)
    const bars = poi.barricades()
    // poi.js stands a row only inside the planners' wall (REGION_RADIUS_M − REGION_MARGIN); past it barM is null.
    const near = (p) => Math.hypot(p.x - C.x, p.z - C.z) > REGION_RADIUS_M - REGION_MARGIN ? null : Math.min(...bars.map((b) => Math.hypot(b.x - p.x, b.z - p.z)))
    const pin = at.get(s)
    const ends = ends0.map((a) => ({ seed: s, ...a, barM: near(a), pin: pin ? Math.hypot(a.x - pin.x, a.z - pin.z) : null }))
    rows.push(...ends)
    const steep = ends.filter((r) => r.before > 0.08)
    console.log(`seed ${s} (C ${C.x.toFixed(0)}, ${C.z.toFixed(0)}): ${ends.length} stub ends, ${steep.length} steeper than 8 % before; ` +
        `after, on those: worst last-15 m ${(Math.max(0, ...steep.map((r) => r.max15)) * 100).toFixed(1)} %, ` +
        `ease over its own ${ends.filter((r) => r.maxEase > r.beforeEase + 0.005).length}, no row ${ends.filter((r) => !(r.barM < 3) && r.barM !== null).length} ` +
        `(${((Date.now() - t0) / 1000).toFixed(0)} s)`)
    for (const r of steep) console.log(`   (${r.x.toFixed(0)}, ${r.z.toFixed(0)})  ${(r.before * 100).toFixed(1)} % → ${(r.max15 * 100).toFixed(1)} %` +
        `  ease ${(r.beforeEase * 100).toFixed(1)} → ${(r.maxEase * 100).toFixed(1)} %  tip ${r.dTip >= 0 ? '+' : ''}${r.dTip.toFixed(2)} m` +
        (r.pin != null && r.pin < 60 ? `  ← the reported spot (${r.pin.toFixed(0)} m)` : ''))
    if (pin) {
        const n = ends.reduce((b, r) => (r.pin < (b?.pin ?? Infinity) ? r : b), null)
        console.log(`   reported (${pin.x}, ${pin.z}): nearest stub end ${n ? `${n.pin.toFixed(0)} m off, ${(n.before * 100).toFixed(1)} % → ${(n.max15 * 100).toFixed(1)} %` : 'none'}`)
    }
}
const all = rows.length, st = rows.filter((r) => r.before > 0.08)
console.log(`\nTOTAL ${seeds.length} seeds: ${all} stub ends; before > 8 %: ${st.length}; still > 1 % after: ${st.filter((r) => r.max15 > 0.01).length}; ` +
    `rows missing: ${rows.filter((r) => r.barM !== null && !(r.barM < 3)).length}, past the wall: ${rows.filter((r) => r.barM === null).length}; worst tip cut/fill ${Math.max(0, ...st.map((r) => Math.abs(r.dTip))).toFixed(2)} m`)
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(rows, null, 1))
