// test/stub-turnaround-census.mjs — FEAT-392 (DEC-686) census: every stub end of a story region, its grade over the last
// 15 m before and after the level turnaround. Rainy-day script, NOT a gate (test/stub-turnaround.mjs is the gate).
//
// "Before" is the same build with RoadSystem._applyStubTurnaround switched off on the instance (profile caches dropped),
// so the two columns differ by the turnaround alone. Per end: the steepest 1 m grade over the last 15 m (runProfile, the
// surface the deck, carve and physics share), the steepest over the 15 m ease before it (after vs before: the ease may
// never be steeper than the road was), the tip's height change (the cut or fill the level end asks for), and whether
// poi.js stood a barricade row there.
//
//   node test/stub-turnaround-census.mjs <seed…> [--at=seed:x:z,…] [--json=out.json]
import { writeFileSync } from 'node:fs'
import { buildStoryRegion } from './lib/story-region.mjs'
import { REGION_RADIUS_M } from '../src/story.js'

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3)
const seeds = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const at = new Map(arg('at') ? arg('at').split(',').map((t) => { const [s, x, z] = t.split(':'); return [s, { x: +x, z: +z }] }) : [])
const rows = []

/** Per stub end: { key, atA, x, z, max15, maxEase } on the profile as it stands. */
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
        out.push({ key, atA, x: end.x, z: end.z, max15, maxEase, yTip: y(0) })
    }
    return out
}

for (const s of seeds) {
    const t0 = Date.now()
    const { road, C, poi } = buildStoryRegion(s)
    const after = readEnds(road, C)
    const own = road._applyStubTurnaround
    road._applyStubTurnaround = () => undefined
    const before = readEnds(road, C)
    road._applyStubTurnaround = own
    road.invalidateProfileCaches()
    const bars = poi.barricades()
    const near = (p) => Math.min(...bars.map((b) => Math.hypot(b.x - p.x, b.z - p.z)))
    const pin = at.get(s)
    const ends = after.map((a, i) => ({ seed: s, ...a, before: before[i].max15, beforeEase: before[i].maxEase,
        dTip: a.yTip - before[i].yTip, barM: near(a), pin: pin ? Math.hypot(a.x - pin.x, a.z - pin.z) : null }))
    rows.push(...ends)
    const steep = ends.filter((r) => r.before > 0.08)
    console.log(`seed ${s} (C ${C.x.toFixed(0)}, ${C.z.toFixed(0)}): ${ends.length} stub ends, ${steep.length} steeper than 8 % before; ` +
        `after: worst last-15 m ${(Math.max(0, ...ends.map((r) => r.max15)) * 100).toFixed(1)} %, ` +
        `ease over its own ${ends.filter((r) => r.maxEase > r.beforeEase + 0.005).length}, no row ${ends.filter((r) => !(r.barM < 3)).length} ` +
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
console.log(`\nTOTAL ${seeds.length} seeds: ${all} stub ends; before > 8 %: ${st.length}; after > 1 %: ${rows.filter((r) => r.max15 > 0.01).length}; ` +
    `rows missing: ${rows.filter((r) => !(r.barM < 3)).length}; worst tip cut/fill ${Math.max(0, ...st.map((r) => Math.abs(r.dTip))).toFixed(2)} m`)
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(rows, null, 1))
