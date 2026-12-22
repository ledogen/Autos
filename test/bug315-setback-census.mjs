// BUG-315 census (rainy-day script, not a gate): the set-back SEARCH (DEC-673) against the build before it.
//   node test/bug315-setback-census.mjs [--seed=a,b,…] [--before=<poi.js>] [--p=key:value,…] [--json=<file>]
// Per seed (test/lib/story-region.mjs's road half, the POI build as main.js does it) it builds the region's POIs with
// --before's PoiSystem (default: main's src/poi.js, the pool sited with the fixed 3 m set-back) and with this checkout's,
// in the order before, after, before, after (the second of each is timed: the first warms the road's caches). Reports:
//   - roster lay-bys before → after, and the gas stations / stores that keep a lay-by on a flat road (poiLaybyFlatGrade)
//   - the pool's site count before → after, per pad kind
//   - ms per POI build, before → after
//   - JANK per set-back pad after (carved ground, the pads handed over): the steepest bank within 5 m of the building's
//     footprint, the highest ground within 15 m over its roofline, the driveway's grade and cross tilt (the site's
//     estimates), the road's turn over 20 m at the pad, the pad's angle; the 8 worst by a combined score are the
//     screenshot picks (`shots`, set 'jank': `node test/bug315-shots.mjs --census=<json> --only=jank`).
// Classic (terrain 100 / POI 100 / roads 180) IS the params' default (src/settings.js).
import { homedir } from 'node:os'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { buildRoadRegion, STORY_SEEDS } from './lib/story-region.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { WaterSystem } from '../src/water.js'
import { PoiSystem } from '../src/poi.js'
import { REGION_RADIUS_M } from '../src/story.js'

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d
const RANDOM = ['1821680533', '2577010915', '992809375', '3382025844', '3268461744', '2297611115', '3743571790', '1967110319']
const seeds = arg('seed', [...STORY_SEEDS, '3536081374', ...RANDOM].join(',')).split(',')
const json = arg('json', null)
// --p=key:value,… overrides the after build's params (e.g. --p=poiPadYawMax:0,poiPadSlide:0: the set-back distance alone)
const PA = { ...P, ...Object.fromEntries(arg('p', '').split(',').filter(Boolean).map((kv) => kv.split(':')).map(([k, v]) => [k, +v])) }
const { PoiSystem: Before } = await import(arg('before', join(homedir(), 'CodeShit/CarGame/src/poi.js')))
const deg = (r) => r * 180 / Math.PI
const f = (v, n = 2) => v.toFixed(n)

const rows = [], jank = []
for (const s of seeds) {
    const { seed, C, road, rep } = buildRoadRegion(s)
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    const run = {}
    for (const [tag, Cls] of [['before', Before], ['after', PoiSystem], ['before', Before], ['after', PoiSystem]]) {
        const poi = new Cls({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain, getSeed: () => seed, getParams: () => tag === 'after' ? PA : P })
        const t0 = performance.now()
        const out = poi.build(C, REGION_RADIUS_M, rep.mainNodes).filter((q) => q.type !== 'expeditionCamp')
        run[tag] = { ms: performance.now() - t0, out, pool: poi.pool() }
    }
    const sum = (tag) => {
        const { out, pool, ms } = run[tag], kinds = {}
        for (const q of pool) kinds[q.padKind ?? 'std'] = (kinds[q.padKind ?? 'std'] ?? 0) + 1
        return { ms, pois: out.length, layBys: out.filter((q) => !(q.setback > 0)).length, pool: pool.length, kinds,
                 flatKeep: out.filter((q) => !(q.setback > 0) && (q.type === 'gasStation' || q.type === 'generalStore') && q.flat).length,
                 angled: out.filter((q) => q.padYaw).length }
    }
    const row = { seed: s, before: sum('before'), after: sum('after') }
    rows.push(row)
    console.log(`seed ${s}: lay-bys ${row.before.layBys} → ${row.after.layBys} of ${row.after.pois}, pool ${row.before.pool} → ${row.after.pool}, `
        + `build ${f(row.before.ms, 0)} → ${f(row.after.ms, 0)} ms, angled ${row.after.angled}, flat-kept ${row.after.flatKeep}`)

    // JANK: the after build's pads are the road's now (it ran last), so analyticHeight is the carved ground
    const H = (x, z) => terrain.analyticHeight(x, z)
    for (const q of run.after.out) {
        if (!(q.setback > 0)) continue
        const yaw = q.modelYaw ?? q.yaw, cs = Math.cos(yaw), sn = Math.sin(yaw), ox = q.modelX ?? q.x, oz = q.modelZ ?? q.z
        const boxes = q.collision?.boxes ?? [{ c: [0, (q.collision?.size?.[1] ?? 1.6) / 2, 0], s: q.collision?.size ?? [1.6, 1.6, 1.6] }]
        const x0 = Math.min(...boxes.map((b) => b.c[0] - b.s[0] / 2)), x1 = Math.max(...boxes.map((b) => b.c[0] + b.s[0] / 2))
        const z0 = Math.min(...boxes.map((b) => b.c[2] - b.s[2] / 2)), z1 = Math.max(...boxes.map((b) => b.c[2] + b.s[2] / 2))
        const roof = q.baseY + Math.max(...boxes.map((b) => b.c[1] + b.s[1] / 2))
        const out = (x, z) => Math.max(x0 - x, x - x1, z0 - z, z - z1)   // > 0 outside the footprint's rectangle (model frame)
        let bank = 0, over = -Infinity
        for (let x = x0 - 15; x <= x1 + 15; x += 1) for (let z = z0 - 15; z <= z1 + 15; z += 1) {
            const d = out(x, z)
            if (d <= 0) continue
            const wx = ox + x * cs + z * sn, wz = oz - x * sn + z * cs
            over = Math.max(over, H(wx, wz) - roof)
            if (d <= 5) bank = Math.max(bank, Math.atan(Math.hypot(H(wx + 0.5, wz) - H(wx - 0.5, wz), H(wx, wz + 0.5) - H(wx, wz - 0.5))))
        }
        const cl = road.edgeParData(q.aId, q.bId).centerline
        const ta = cl.tangentAt(q.s - 10), tb = cl.tangentAt(q.s + 10)
        const bend = Math.abs(deg(Math.atan2(ta.x * tb.z - ta.z * tb.x, ta.x * tb.x + ta.z * tb.z)))
        const j = { seed: s, type: q.type, modelKey: q.modelKey, x: +f(q.x, 1), z: +f(q.z, 1), roadX: +f(q.roadX, 1), roadZ: +f(q.roadZ, 1),
                    setback: +f(q.setback, 2), yawDeg: +f(deg(q.padYaw ?? 0), 0), cut: +f(q.cut), bankDeg: +f(deg(bank), 1), overRoof: +f(over),
                    grade: +f(q.driveGrade, 3), tilt: +f(q.driveTilt, 3), bendDeg: +f(bend, 1), fit: q.drive?.fit }
        j.score = +f(deg(bank) / 45 + Math.max(0, over) / 2 + q.driveGrade / 0.15 + q.driveTilt / 0.15 + bend / 45 + Math.abs(j.yawDeg) / 30)
        jank.push(j)
    }
}

// ── tables ───────────────────────────────────────────────────────────────────────────────────
const tot = (k, t) => rows.reduce((a, r) => a + r[t][k], 0)
console.log(`\nseeds (${seeds.length}): ${seeds.join(' ')}`)
console.log(`roster lay-bys: ${tot('layBys', 'before')} → ${tot('layBys', 'after')} of ${tot('pois', 'after')} POIs `
    + `(after: ${tot('flatKeep', 'after')} gas stations / stores kept on a flat road; ${tot('angled', 'after')} pads angled)`)
const kinds = [...new Set(rows.flatMap((r) => [...Object.keys(r.before.kinds), ...Object.keys(r.after.kinds)]))]
console.log(`pool sites: ${tot('pool', 'before')} → ${tot('pool', 'after')}  (` + kinds.map((k) =>
    `${k} ${rows.reduce((a, r) => a + (r.before.kinds[k] ?? 0), 0)} → ${rows.reduce((a, r) => a + (r.after.kinds[k] ?? 0), 0)}`).join(', ') + ')')
const ms = (t) => rows.map((r) => r[t].ms).sort((a, b) => a - b)
const med = (a) => a[a.length >> 1]
console.log(`POI build ms: median ${f(med(ms('before')), 0)} → ${f(med(ms('after')), 0)}, total ${f(tot('ms', 'before'), 0)} → ${f(tot('ms', 'after'), 0)}`)
const count = (k, v) => jank.filter((j) => j[k] === v).length
console.log(`\nset-back pads after: ${jank.length}; set-back ${[...new Set(jank.map((j) => j.setback))].sort((a, b) => a - b).map((v) => `${v} m: ${count('setback', v)}`).join(' · ')}; `
    + `yaw ${[0, 15, -15, 30, -30].map((y) => `${y}°: ${count('yawDeg', y)}`).join(' · ')}`)
console.log(`bank within 5 m over 30°: ${jank.filter((j) => j.bankDeg > 30).length} pads; ground over the roofline: ${jank.filter((j) => j.overRoof > 0).length} pads`)

const top = [...jank].sort((a, b) => b.score - a.score).slice(0, 8)
console.log('\nJANK TOP 8 (score = bank/45° + over-roof/2 m + grade/0.15 + tilt/0.15 + bend/45° + yaw/30°):')
for (const [i, j] of top.entries()) console.log(`${i + 1}. ${f(j.score)} seed ${j.seed} ${j.type} (${j.modelKey}) @${j.x},${j.z}: set-back ${j.setback} m, yaw ${j.yawDeg}°, `
    + `cut ${j.cut} m, bank ${j.bankDeg}°, over roof ${j.overRoof} m, grade ${f(j.grade * 100, 1)} %, tilt ${f(j.tilt * 100, 1)} %, bend ${j.bendDeg}°, ${j.fit}`)
const shots = top.map((j, i) => ({ set: 'jank', params: {}, what: `jank${i + 1}`, cap: `#${i + 1} bank ${f(j.bankDeg, 0)}° roof${j.overRoof >= 0 ? '+' : ''}${f(j.overRoof, 1)} m `
    + `grade ${f(j.grade * 100, 0)}% tilt ${f(j.tilt * 100, 0)}% bend ${f(j.bendDeg, 0)}° yaw ${j.yawDeg}°`, ...j }))
if (json) writeFileSync(json, JSON.stringify({ seeds, rows, jank, shots }, null, 1))
