// CHECK (not a gate): node test/feat302-drive-census.mjs --seed=<s>[,<s>…] [--json=<file>]
//
// FEAT-302 rework 3 (DEC-498). Every driveway of a story region, measured on the carved ground the terrain mesh, the
// physics heightfield and the wheels all read (analyticHeight):
//   step road   the ground just past the asphalt edge minus the asphalt just inside it, across each mouth (want ~0)
//   step pad    the ground just outside the pad's near side minus just inside, across each mouth's end (want ~0)
//   step lot    the ground just before the lot's road-side edge minus just past it (want ~0; the gas station's slab
//               lip, 3 cm, is the model's own and not counted)
//   grade       the steepest 0.25 m step along a mouth's centreline, asphalt edge to pad (a trailer's ramp: 45°)
//   tilt        the steepest cross slope of a mouth, across its centreline (the ramp crossing the set-back diagonally)
//   length      a mouth's centreline length (+ a lot's run onto the pad, + a trailer's level run)
// Plus fit ('parallel' / 'lot' / 'middle' / 'none': no mouth fits its own road clear of a junction), the build cost of the
// driveway records and of the gravel ribbon (ms per region), and the ribbon's vertices. Exit 1 on a step > 0.03 m.
import { writeFileSync } from 'node:fs'
import { buildStoryRegion } from './lib/story-region.mjs'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { driveRibbon } from '../src/road-carve.js'
import { PoiSystem } from '../src/poi.js'

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d
const seeds = arg('seed', '1231671296').split(',')
let driveMs = 0
const orig = PoiSystem.prototype._driveway
PoiSystem.prototype._driveway = function (...a) { const t = performance.now(); const r = orig.apply(this, a); driveMs += performance.now() - t; return r }
const rows = [], regions = []
for (const s of seeds) {
    driveMs = 0
    const r = buildStoryRegion(s)
    const road = r.poi._d.getRoad(), terrain = r.poi._d.getTerrain()
    const H0 = (x, z) => terrain.analyticHeight(x, z)
    let ribMs = 0, verts = 0, n = 0, setBack = 0
    for (const q of r.poi.list()) {
        if ((q.setback ?? 0) > 0) setBack++
        const d = q.drive
        if (!d) continue
        n++
        const t0 = performance.now(), rib = driveRibbon(q, H0); ribMs += performance.now() - t0; verts += rib.positions.length / 3
        const at = (u, v) => [q.x + q.tx * u + q.nx * v, q.z + q.tz * u + q.nz * v]
        const H = (u, v) => terrain.analyticHeight(...at(u, v)), R = (u, v) => road.sampleRoadTopY(...at(u, v))
        const edgeV = (u) => { const k = Math.max(0, Math.min(d.us.length - 1, Math.round((u - d.us[0]) / (d.us[d.us.length - 1] - d.us[0]) * (d.us.length - 1)))); return d.vs[k] }
        const v1 = -q.halfWid
        let stepRoad = 0, stepPad = 0, stepLot = 0, grade = 0, tilt = 0, length = 0
        const big = (a, b) => Math.abs(b) > Math.abs(a) ? b : a
        for (const p of d.parts) {
            if (p.run) { length += p.u1 - p.u0; continue }
            for (let k = -1; k <= 1; k += 0.25) {   // across the mouth's body (no flare)
                const u0 = p.u + k * p.hw * 0.95, ve = edgeV(u0)
                stepRoad = big(stepRoad, H(u0, ve + 0.02) - R(u0, ve - 0.02))
                const u1 = p.u + p.shear + k * p.hw * 0.95
                stepPad = big(stepPad, H(u1, v1 + 0.05) - H(u1, v1 - 0.05))
                if (p.vEnd > v1 + 0.1) stepLot = big(stepLot, H(u1, p.vEnd - 0.05) - H(u1, p.vEnd + 0.05))
            }
            // along the centreline, asphalt edge → pad: grade along it, tilt across it (±1 m)
            const ve = edgeV(p.u), L = Math.hypot(v1 - ve, p.shear), N = Math.ceil(L / 0.25)
            const ex = p.shear / L, ev = (v1 - ve) / L   // unit direction in (u, v)
            let prev = null
            for (let i = 0; i <= N; i++) {
                const f = i / N, u = p.u + p.shear * f, v = ve + 0.02 + (v1 - ve - 0.02) * f, h = H(u, v)
                if (prev != null) grade = Math.max(grade, Math.abs(h - prev) / (L / N))
                prev = h
                tilt = Math.max(tilt, Math.abs(H(u + ev, v - ex) - H(u - ev, v + ex)) / 2)
            }
            length += L + Math.max(0, p.vEnd - v1)
        }
        const spec = PROP_MODELS[q.modelKey]
        const row = { seed: s, model: q.modelKey, type: q.type, fit: d.fit, length, grade, tilt, stepRoad, stepPad, stepLot,
            rise: q.y - d.ys[d.ys.length >> 1], residence: !!spec?.tags?.includes('residence'), x: q.x, z: q.z, roadX: q.roadX, roadZ: q.roadZ }
        rows.push(row)
        console.log(`seed ${s} ${(q.modelKey ?? q.type).padEnd(16)} ${d.fit.padEnd(8)} len ${length.toFixed(1).padStart(5)} grade ${(100 * grade).toFixed(1).padStart(5)}% tilt ${(100 * tilt).toFixed(1).padStart(5)}% step road ${stepRoad.toFixed(3)} pad ${stepPad.toFixed(3)} lot ${stepLot.toFixed(3)} rise ${row.rise.toFixed(2)} @ ${q.x.toFixed(0)},${q.z.toFixed(0)}`)
    }
    regions.push({ seed: s, pois: r.poi.list().length, setBack, drives: n, driveMs, ribMs, verts })
    console.log(`seed ${s}: ${n} driveways of ${setBack} set-back pads; records ${driveMs.toFixed(1)} ms, gravel ribbon ${ribMs.toFixed(1)} ms, ${verts} vertices`)
}
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN }
const byFit = {}
for (const r of rows) (byFit[r.fit] ??= []).push(r)
console.log('\nby shape:')
for (const [fit, rs] of Object.entries(byFit)) {
    const types = {}; for (const r of rs) types[r.model ?? r.type] = (types[r.model ?? r.type] ?? 0) + 1
    console.log(`  ${fit.padEnd(8)} ${rs.length}  ${Object.entries(types).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    console.log(`           length median ${q(rs.map(r => r.length), 0.5).toFixed(1)} max ${Math.max(...rs.map(r => r.length)).toFixed(1)} m · grade median ${(100 * q(rs.map(r => r.grade), 0.5)).toFixed(1)} p95 ${(100 * q(rs.map(r => r.grade), 0.95)).toFixed(1)} max ${(100 * Math.max(...rs.map(r => r.grade))).toFixed(1)} % · tilt max ${(100 * Math.max(...rs.map(r => r.tilt))).toFixed(1)} %`)
}
const res = rows.filter(r => r.residence)
console.log(`residences with a driveway: ${res.length}, parallel ${res.filter(r => r.fit === 'parallel').length}, fell back to the middle mouth ${res.filter(r => r.fit !== 'parallel').length}`)
const worst = k => rows.reduce((m, r) => Math.max(m, Math.abs(r[k])), 0)
console.log(`steps (max |m|): road edge ${worst('stepRoad').toFixed(3)}, pad edge ${worst('stepPad').toFixed(3)}, lot edge ${worst('stepLot').toFixed(3)}`)
console.log(`per region: records ${regions.map(r => r.driveMs.toFixed(1)).join(' / ')} ms, gravel ribbon ${regions.map(r => r.ribMs.toFixed(1)).join(' / ')} ms`)
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ rows, regions }, null, 1))
const bad = rows.filter(r => Math.abs(r.stepRoad) > 0.03 || Math.abs(r.stepPad) > 0.03 || Math.abs(r.stepLot) > 0.03).length
console.log(bad ? `FAIL ${bad}` : 'PASS')
process.exit(bad ? 1 : 0)
