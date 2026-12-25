// GATE (FEAT-302, DEC-440 / DEC-498 / DEC-517): every set-back POI pad is reachable from its road by its gravel driveway.
//   BUG-243 (DEC-589): so is every auto shop, a lay-by one too (its pad leveled with the road at the bay).
//   node test/poi-driveway.mjs [--seed=<s>[,<s>…]] [--census] [--json=<file>]   (no --seed: the pinned random seeds + BUG-315's,
//   BUG-320's and BUG-341's below; --census adds BUG-315's eight census seeds, a sweep for a driveway change, not the gate)
//
// On each seed's story region (test/lib/story-region.mjs, built as main.js builds it), for every POI whose pad is set back:
//   1. it HAS a driveway, and it is the one main.js draws: the gravel ribbon (road-carve.js driveRibbon) sits LIFT over the
//      carved ground (analyticHeight, the surface the terrain mesh, the physics heightfield and the wheels read) at every
//      vertex, and those same arrays are its collider (main.js drivePhysics): MESH == PHYSICS.
//   2. NO STEP where it meets the pad or a paved lot (under STEP_MAX), nor at the asphalt edge (under STEP_ROAD_MAX: the
//      terrain mesh's 1 m cells meet the ribbon's exact edge there, a few cm of interpolation; an ordinary road edge drops
//      roadClearanceMargin, 0.15 m, onto its shoulder dirt).
//   3. THE TRUCK CLIMBS IT: along every mouth's centerline (asphalt edge to pad) no 0.25 m step steeper than GRADE_MAX (the
//      drivetrain-climb gate has the truck climb 30 % from a stop). Across it (±1 m) no cross slope over TILT_MAX, or,
//      beside a road steeper than that, over the road's own grade at the mouth + TILT_ROAD_EXTRA: at the asphalt edge the
//      driveway IS the road's plane (road-carve.js driveAt), so its tilt there is the grade the truck is already on, and
//      it eases to the flat pad.
//   4. EVERY PARKING SPACE OPENS ONTO IT: each of the model's park boxes, pump zones and lot lies, along the road, inside a
//      straight mouth's span; that mouth reaches the pad, and a PAVED lot's road-side edge (the pad itself is flat ground).
//   5. NO WATER UNDER IT: no point of the driveway (0.5 m lattice) in a stream channel or a pond's no-go disc. A lay-by shop's
//      mouth lies on the road's own shoulder, which crosses a stream as the road's causeway (DEC-069): those points pass
//      (BUG-341: 1743576837's flare had 2 of them, 0.45 m off the asphalt).
//   6. IT REACHES THE ROAD AND HAS NO HOLE (BUG-320): the builder's road-end samples lie on the asphalt edge (road.queryNearest,
//      within 3 cm); across every mouth (flare included), from that edge along the mouth's own direction, the first point the
//      ribbon covers (its triangles, plan view) lies within GAP_MAX (BUG-341: along the pad normal a slanted ramp's outer corner
//      missed the ribbon and read the probe's 6 m limit as "6.02 m short" on 24 of 300 seeds, with no gap on the ground); and every point of the footprint driveAt carves (0.25 m lattice,
//      0.1 m inside) lies under a ribbon triangle. The max gap and the max uncovered area are printed.
// Reports the grade / tilt distribution by shape and road grade at the mouth. Exit 1 on any failure.
import { writeFileSync } from 'node:fs'
import { buildStoryRegion, STORY_SEEDS } from './lib/story-region.mjs'
import { PROP_MODELS } from '../data/prop-models.js'
import { driveAt, driveRibbon } from '../src/road-carve.js'

const STEP_MAX = 0.03, STEP_ROAD_MAX = 0.05, GRADE_MAX = 0.25, TILT_MAX = 0.15, TILT_ROAD_EXTRA = 0.025, LIFT = 0.02, GAP_MAX = 0.15
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d
// BUG-315: the owner's run seed (its world 100 / 100 / 180 is Classic, the params' default), whose gas station is a lay-by
// on a 13.6 % road (its set-back needed 3.46 m of earthwork, over the 3 m cap of the day; DEC-675 raised it to 4 m). BUG-320: BUG-315's census seeds
// (test/bug315-setback-census.mjs): 3743571790's winnebago is the 30° pad whose driveway stopped 2.1 m short of the road.
const CENSUS = ['1821680533', '2577010915', '992809375', '3382025844', '3268461744', '2297611115', '3743571790', '1967110319']
// BUG-341 (the 300-seed sweep): two 30° homes whose near ramp ran 75° off straight-in, 60 and 22 % across; an auto shop 30° off
// square whose drive crossed a stream; a motorhome whose pad stood on the other leg of its own road.
const BUG341 = ['384370086', '1799637907', '1510380470']
const seeds = arg('seed', [...STORY_SEEDS, '3536081374', ...(process.argv.includes('--census') ? CENSUS : ['3743571790']), ...BUG341].join(',')).split(',')
const rows = [], fails = []
let gapMax = 0, gapAt = '', holeMax = 0, holeAt = ''
const fail = (s, q, what) => { fails.push(`seed ${s} ${q.modelKey ?? q.type} @ ${q.x.toFixed(0)},${q.z.toFixed(0)}: ${what}`) }

for (const s of seeds) {
    const r = buildStoryRegion(s)
    const road = r.poi._d.getRoad(), terrain = r.poi._d.getTerrain(), water = r.poi._d.getWater()
    let setBack = 0
    for (const q of r.poi.list()) {
        if (!((q.setback ?? 0) > 0) && q.type !== 'autoShop') continue
        setBack++
        const d = q.drive
        if (!d) { fail(s, q, 'set back (or an auto shop) with no driveway'); continue }
        if (d.fit === 'none') fail(s, q, 'no driveway shape stands (BUG-320: the search must not keep this site)')
        const at = (u, v) => [q.x + q.tx * u + q.nx * v, q.z + q.tz * u + q.nz * v]
        const H = (u, v) => terrain.analyticHeight(...at(u, v)), R = (u, v) => road.sampleRoadTopY(...at(u, v))
        const edgeV = (u) => {   // the ribbon edge's v at u, linear between samples (as driveAt reads it)
            const n = d.us.length - 1, f = Math.min(n, Math.max(0, (u - d.us[0]) / (d.us[n] - d.us[0]) * n)), k = Math.min(n - 1, Math.floor(f))
            return d.vs[k] + (d.vs[k + 1] - d.vs[k]) * (f - k)
        }
        const v1 = -q.halfWid

        // 1. the ribbon on the carved ground (its arrays are the collider, main.js)
        const rib = driveRibbon(q, (x, z) => terrain.analyticHeight(x, z), LIFT)
        let ribOff = 0
        for (let i = 0; i < rib.positions.length; i += 3) {
            const p = rib.positions
            ribOff = Math.max(ribOff, Math.abs(p[i + 1] - LIFT - terrain.analyticHeight(p[i], p[i + 2])))
        }
        if (ribOff > 1e-3) fail(s, q, `ribbon off the carved ground by ${ribOff.toFixed(4)} m`)   // 1 mm: Float32 positions
        // FEAT-383: one edge distance per vertex, ≥ 0, zero on the outline and wider than the 0.5 m dither band inside
        const e = rib.edge
        if (e.length * 3 !== rib.positions.length || !e.every(x => x >= 0) || Math.min(...e) !== 0 || Math.max(...e) < 0.5)
            fail(s, q, `edge distances wrong (n ${e.length}, min ${Math.min(...e)}, max ${Math.max(...e)})`)

        // 2 + 3. steps, grade, tilt per mouth
        let stepRoad = 0, stepPad = 0, stepLot = 0, grade = 0, tilt = 0, roadGrade = 0
        const big = (a, b) => Math.abs(b) > Math.abs(a) ? b : a
        const mouths = d.parts.filter(p => !p.run)
        for (const p of mouths) {
            for (let k = -1; k <= 1; k += 0.25) {   // across the mouth's body (no flare)
                const u0 = p.u + k * p.hw * 0.95, ve = edgeV(u0)
                stepRoad = big(stepRoad, H(u0, ve + 0.02) - R(u0, ve - 0.02))
                const u1 = p.u + p.shear + k * p.hw * 0.95
                stepPad = big(stepPad, H(u1, v1 + 0.05) - H(u1, v1 - 0.05))
                if (p.vEnd > v1 + 0.1) stepLot = big(stepLot, H(u1, p.vEnd - 0.05) - H(u1, p.vEnd + 0.05))
            }
            const ve = edgeV(p.u), L = Math.hypot(v1 - ve, p.shear), N = Math.ceil(L / 0.25)
            const ex = p.shear / L, ev = (v1 - ve) / L   // unit direction along the mouth in (u, v)
            let prev = null
            for (let i = 0; i <= N; i++) {
                const f = i / N, u = p.u + p.shear * f, v = ve + 0.02 + (v1 - ve - 0.02) * f, h = H(u, v)
                if (prev != null) grade = Math.max(grade, Math.abs(h - prev) / (L / N))
                prev = h
                tilt = Math.max(tilt, Math.abs(H(u + ev, v - ex) - H(u - ev, v + ex)) / 2)
            }
            roadGrade = Math.max(roadGrade, Math.abs(R(p.u + 1, ve - 0.5) - R(p.u - 1, ve - 0.5)) / 2)
        }
        if (Math.abs(stepRoad) > STEP_ROAD_MAX || Math.max(Math.abs(stepPad), Math.abs(stepLot)) > STEP_MAX)
            fail(s, q, `step road ${stepRoad.toFixed(3)} pad ${stepPad.toFixed(3)} lot ${stepLot.toFixed(3)} m`)
        if (grade > GRADE_MAX) fail(s, q, `grade ${(100 * grade).toFixed(1)} %`)
        if (tilt > Math.max(TILT_MAX, roadGrade + TILT_ROAD_EXTRA)) fail(s, q, `cross slope ${(100 * tilt).toFixed(1)} % beside a road at ${(100 * roadGrade).toFixed(1)} %`)

        // 4. every parking space opens onto a straight mouth (model frame → pad frame, as poi.js _driveway does)
        const spec = PROP_MODELS[q.modelKey]
        const yaw = q.modelYaw ?? q.yaw ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw)
        const along = Math.abs(q.tx * cs - q.tz * sn) >= Math.SQRT1_2
        const ox = (q.modelX ?? q.x) - q.x, oz = (q.modelZ ?? q.z) - q.z
        let spaces = 0
        for (const b of [spec?.park, ...(spec?.pumpZones ?? []), spec?.lot]) {
            if (!b) continue
            spaces++
            const cx = ox + b.x * cs + b.z * sn, cz = oz - b.x * sn + b.z * cs, u = cx * q.tx + cz * q.tz, v = cx * q.nx + cz * q.nz
            const hu = along ? b.halfX : b.halfZ, hv = along ? b.halfZ : b.halfX
            const open = mouths.some(p => p.shear === 0 && p.u - p.hw <= u - hu + 0.01 && p.u + p.hw >= u + hu - 0.01
                && p.vEnd >= (b === spec.lot && b.paved ? Math.max(v1, v - hv) : v1) - 0.01)
            if (!open) fail(s, q, `parking box at model (${b.x}, ${b.z}), along ${(u - hu).toFixed(2)}..${(u + hu).toFixed(2)} from ${(v - hv).toFixed(2)}, does not open onto the driveway (mouths ${mouths.map(p => `${(p.u - p.hw).toFixed(2)}..${(p.u + p.hw).toFixed(2)} to ${p.vEnd.toFixed(2)}`).join(', ')})`)
        }

        // 5. water under the driveway
        let wet = 0
        const R0 = d.reach + 1, shoulder = (road._params.roadHalfWidth ?? 5) + (road._params.roadShoulderWidth ?? 2.5)
        for (let u = -R0; u <= R0; u += 0.5) for (let v = -R0; v <= 0; v += 0.5) {
            const dr = driveAt(q, q.tx * u + q.nx * v, q.tz * u + q.nz * v)
            if (!dr || dr.sd > 0) continue
            const [x, z] = at(u, v)
            if (!(q.setback > 0) && road.queryNearest(x, z, shoulder)) continue   // on the road's own shoulder: its causeway
            if (water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel) wet++
        }
        if (wet) fail(s, q, `${wet} driveway points on water`)

        // 6. the ribbon reaches the asphalt edge (BUG-320)
        const P = rib.positions, I = rib.indices, halfW = road._params.roadHalfWidth ?? 5
        const covered = (x, z) => {
            for (let k = 0; k < I.length; k += 3) {
                const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3
                const d1 = (x - P[b]) * (P[a + 2] - P[b + 2]) - (P[a] - P[b]) * (z - P[b + 2])
                const d2 = (x - P[c]) * (P[b + 2] - P[c + 2]) - (P[b] - P[c]) * (z - P[c + 2])
                const d3 = (x - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (z - P[a + 2])
                if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true
            }
            return false
        }
        // The builder's edge samples (1 m apart) must lie ON the asphalt edge; between them the gap is read from that edge,
        // not from a fresh road.queryNearest (it stuck to a tile-seam point until BUG-321; the builder's own edge is the truth).
        let gap = 0, edgeOff = 0
        for (let i = 0; i < d.us.length; i++) {
            const [x, z] = at(d.us[i], d.vs[i]), nr = road.queryNearest(x, z, halfW + 8)
            if (nr?.point) edgeOff = Math.max(edgeOff, Math.abs(Math.hypot(nr.point.x - x, nr.point.z - z) - halfW))
        }
        for (const p of mouths) for (let k = -0.95; k <= 0.951; k += 0.1) {
            const u = p.u + k * (p.hw + p.flare), v = edgeV(u), L = Math.hypot(v1 - edgeV(p.u), p.shear), du = p.shear / L, dv = (v1 - edgeV(p.u)) / L
            let g = 0
            while (g < 6 && !covered(...at(u + g * du, v + g * dv))) g += 0.02
            gap = Math.max(gap, g)
        }
        // And NO HOLE: every point of the driveway's footprint (driveAt, the carve's own shape: mouths, flares, a
        // residence's run), 0.1 m inside its outline, on a 0.25 m lattice, lies under a ribbon triangle.
        let holes = 0
        const vLo = Math.min(...d.vs) - 0.5, vHi = Math.max(v1, ...d.parts.map(p => p.run ? p.v1 : p.vEnd)) + 0.5
        for (let u = -d.reach - 1; u <= d.reach + 1; u += 0.25) for (let v = vLo; v <= vHi; v += 0.25) {
            const dr = driveAt(q, q.tx * u + q.nx * v, q.tz * u + q.nz * v)
            if (dr && dr.sd <= -0.1 && !covered(...at(u, v))) holes++
        }
        if (gap > gapMax) { gapMax = gap; gapAt = `seed ${s} ${q.modelKey ?? q.type} @ ${q.x.toFixed(1)},${q.z.toFixed(1)}` }
        const hole = holes * 0.0625
        if (hole > holeMax) { holeMax = hole; holeAt = `seed ${s} ${q.modelKey ?? q.type} @ ${q.x.toFixed(1)},${q.z.toFixed(1)}` }
        if (hole > 0) fail(s, q, `${hole.toFixed(2)} m² of the driveway's footprint has no ribbon over it`)
        if (edgeOff > 0.03) fail(s, q, `the driveway's road end is ${edgeOff.toFixed(3)} m off the asphalt edge`)
        if (gap > GAP_MAX) fail(s, q, `the driveway stops ${gap.toFixed(2)} m short of the asphalt edge`)

        const row = { seed: s, model: q.modelKey, type: q.type, fit: d.fit, grade, tilt, roadGrade, stepRoad, stepPad, stepLot, spaces, wet, gap, hole,
            residence: !!spec?.tags?.includes('residence'), x: q.x, z: q.z }
        rows.push(row)
        console.log(`seed ${s} ${(q.modelKey ?? q.type).padEnd(16)} ${d.fit.padEnd(8)} grade ${(100 * grade).toFixed(1).padStart(5)}% tilt ${(100 * tilt).toFixed(1).padStart(5)}% road ${(100 * roadGrade).toFixed(1).padStart(5)}% steps ${stepRoad.toFixed(3)} ${stepPad.toFixed(3)} ${stepLot.toFixed(3)} spaces ${spaces} wet ${wet} gap ${gap.toFixed(2)} hole ${hole.toFixed(2)} @ ${q.x.toFixed(0)},${q.z.toFixed(0)}`)
    }
    console.log(`seed ${s}: ${setBack} set-back pads and auto shops of ${r.poi.list().length} POIs`)
}

const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? 100 * b[Math.min(b.length - 1, Math.floor(p * (b.length - 1) + 0.5))] : NaN }
const dist = (rs, k) => `median ${pct(rs.map(r => r[k]), 0.5).toFixed(1)} p90 ${pct(rs.map(r => r[k]), 0.9).toFixed(1)} max ${pct(rs.map(r => r[k]), 1).toFixed(1)} %`
const byFit = {}
for (const r of rows) (byFit[r.fit] ??= []).push(r)
console.log(`\n${rows.length} driveways on ${seeds.length} seeds`)
for (const [fit, rs] of Object.entries(byFit)) console.log(`  ${fit.padEnd(8)} ${String(rs.length).padStart(4)}  grade ${dist(rs, 'grade')} · tilt ${dist(rs, 'tilt')} · road ${dist(rs, 'roadGrade')}`)
console.log(`  tilt over 10 %: ${rows.filter(r => r.tilt > 0.10).length}, over 15 %: ${rows.filter(r => r.tilt > 0.15).length}, over 20 %: ${rows.filter(r => r.tilt > 0.20).length} · grade over 15 %: ${rows.filter(r => r.grade > 0.15).length}, over 20 %: ${rows.filter(r => r.grade > 0.20).length} · on water: ${rows.filter(r => r.wet).length}`)
console.log(`  road-edge gap (BUG-320): max ${gapMax.toFixed(2)} m (${gapAt || 'none'}) · uncovered footprint: max ${holeMax.toFixed(2)} m² (${holeAt || 'none'})`)
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(rows, null, 1))
for (const f of fails) console.log(`FAIL ${f}`)
console.log(fails.length ? `FAIL ${fails.length}` : 'PASS')
process.exit(fails.length ? 1 : 0)
