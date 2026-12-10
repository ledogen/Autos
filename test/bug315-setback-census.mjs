// BUG-315 census (rainy-day script, not a gate): why story POIs fall back to a lay-by, and what raising the set-back
// earthwork cap (poiSetbackMaxCutFill) would convert. Measures only; changes no limit.
//   node test/bug315-setback-census.mjs [--seed=a,b,…] [--caps=3,3.5,4,5,6] [--json=<file>]
// Per seed (test/lib/story-region.mjs's road half, the POI build as main.js does it) it builds the POIs once per cap.
// At the first cap it also asks, for every set-back try _padsOnEdge makes, which check rejected it, by relaxing them one
// at a time: geometry (a junction's reach, another road; the cross slope and tunnels are shared with the lay-by tier, so
// they never cause a fallback), earthwork (the cut/fill the pad needs at its pinned height, and at a free height: the pin
// is poiDriveGrade x poiPadSetback = 0.45 m of the road's top), water (under the pad or its driveway band).
// The world settings: Classic (terrain 100 / POI 100 / roads 180) IS the params' default (src/settings.js), so the owner's
// run world and the default world are the same build.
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
const caps = arg('caps', '3,3.5,4,5,6').split(',').map(Number)
const json = arg('json', null)
// the pad's height freedom (padRise = poiPadSetback x poiDriveGrade, 3 x 0.15 = 0.45 m today) the census also tries
const RISES = [0.6, 0.75, 0.9, 1.2]
const kindOf = (t) => t === 'gasStation' || t === 'autoShop' ? t : 'other'
const f1 = (v) => v == null ? '-' : v === Infinity ? 'inf' : v.toFixed(2)

const rows = [], picks = [], moves = []
for (const s of seeds) {
    const t0 = Date.now()
    const { seed, C, road, rep } = buildRoadRegion(s)
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    let noWater = false
    const ground = (x, z) => terrain.analyticHeight(x, z)
    let base = null
    for (const cap of caps) {
        const poi = new PoiSystem({ getRoad: () => road, getWater: () => noWater ? null : water, getTerrain: () => terrain,
                                    getSeed: () => seed, getParams: () => ({ ...P, poiSetbackMaxCutFill: cap }) })
        const ev = poi._evaluate.bind(poi), diag = new Map(), first = cap === caps[0]
        const split = (r, K) => {   // the worst cut (ground over the pad) and fill (pad over the ground) under the footprint
            let up = 0, dn = 0
            for (const [x, z] of poi._footprint(r.x, r.z, r.tx, r.tz, r.nx, r.nz, K, 5, 3)) {
                const g = ground(x, z); up = Math.max(up, g - r.y); dn = Math.max(dn, r.y - g)
            }
            return { cutUp: up, fillDn: dn }
        }
        poi._evaluate = function (road, ed, s, side, lat, K) {
            const r = ev(road, ed, s, side, lat, K)
            if (!(K.padRise > 0)) return r
            if (r) Object.assign(r, split(r, K))
            if (!first) return r
            const relax = { ...K, poiMaxCutFill: Infinity }
            noWater = true
            const a = ev(road, ed, s, side, lat, relax)
            const free = a && ev(road, ed, s, side, lat, { ...relax, padRise: 1e6 })
            const byRise = a && Object.fromEntries(RISES.map((h) => [h, ev(road, ed, s, side, lat, { ...relax, padRise: h })?.cut ?? Infinity]))
            noWater = false
            const d = { side }
            if (!a) {
                const cp = ed.centerline.pointAt(s), ct = ed.centerline.tangentAt(s), tl = Math.hypot(ct.x, ct.z) || 1
                const cx = cp.x + (ct.z / tl) * side * lat, cz = cp.z - (ct.x / tl) * side * lat
                d.geo = poi._otherRoadNear(road, ed.key, cx, cz, lat) ? 'otherRoad' : 'junction'
            } else {
                Object.assign(d, { cut: a.cut, free: free?.cut, byRise, ...split(a, K) })
                d.water = !ev(road, ed, s, side, lat, relax)
            }
            diag.set(`${ed.key}|${s}|${side}`, d)
            return r
        }
        const out = poi.build(C, REGION_RADIUS_M, rep.mainNodes).filter((q) => q.type !== 'expeditionCamp')
        const pool = poi.pool()
        if (first) {
            base = { out, ids: new Map(pool.map((q) => [q.id, q])), pool: pool.length, poolLay: pool.filter((q) => !(q.setback > 0)).length }
            for (const q of out) {
                if (q.setback > 0) continue
                const sides = [1, -1].map((sd) => diag.get(`${q.runKey}|${q.s}|${sd}`))
                const clean = sides.filter((d) => d && !d.geo && !d.water)
                const need = clean.length ? Math.min(...clean.map((d) => d.cut)) : Infinity
                const needFree = clean.length ? Math.min(...clean.map((d) => d.free ?? Infinity)) : Infinity
                const reason = !sides.every(Boolean) ? 'no-try'
                    : !clean.length ? [...new Set(sides.map((d) => d.geo ?? 'water'))].join('+')
                    : needFree <= caps[0] ? 'grade-pin' : 'earthwork'
                rows.push({ seed: s, type: q.type, kind: kindOf(q.type), x: +q.x.toFixed(1), z: +q.z.toFixed(1), reason,
                            need: +need.toFixed(2), needFree: +needFree.toFixed(2),
                            needRise: Object.fromEntries(RISES.map((h) => [h, clean.length ? Math.min(...clean.map((d) => d.byRise[h])) : Infinity])),
                            sides: sides.map((d) => d && { side: d.side, geo: d.geo, water: d.water, cut: d.cut && +d.cut.toFixed(2),
                                                            free: d.free && +d.free.toFixed(2), cutUp: d.cutUp && +d.cutUp.toFixed(2),
                                                            fillDn: d.fillDn && +d.fillDn.toFixed(2) }) })
            }
        }
        // per cap: which base POIs converted, which moved (no same-type POI within 15 m), and the placed set-back pads' earthwork
        let moved = 0
        for (const b of base.out) {
            const m = out.filter((q) => q.type === b.type).sort((u, v) => Math.hypot(u.x - b.x, u.z - b.z) - Math.hypot(v.x - b.x, v.z - b.z))[0]
            const near = m && Math.hypot(m.x - b.x, m.z - b.z) < 15
            if (!near) moved++
            if (!(b.setback > 0)) {
                const r = rows.find((r) => r.seed === s && r.x === +b.x.toFixed(1) && r.z === +b.z.toFixed(1))
                if (r) (r.conv ??= {})[cap] = !!(near && m.setback > 0)
            }
        }
        // a pad id is its edge plus its ORDER on the edge (_padsOnEdge `@out.length`): a pad that appears earlier on an edge
        // renumbers the later ones, and the roster's hash picks (keyed on the id) redraw
        const renum = pool.filter((q) => { const b = base.ids.get(q.id); return b && Math.hypot(b.x - q.x, b.z - q.z) > 15 }).length
        moves.push({ seed: s, cap, moved, renum, n: base.out.length, pool: pool.length, poolLay: pool.filter((q) => !(q.setback > 0)).length })
        for (const q of out) if (q.setback > 0) picks.push({ seed: s, cap, type: q.type, x: +q.x.toFixed(1), z: +q.z.toFixed(1),
            roadX: +q.roadX.toFixed(1), roadZ: +q.roadZ.toFixed(1), nx: +q.nx.toFixed(3), nz: +q.nz.toFixed(3),
            cut: +q.cut.toFixed(2), cutUp: +(q.cutUp ?? 0).toFixed(2), fillDn: +(q.fillDn ?? 0).toFixed(2) })
    }
    console.log(`seed ${s}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${base.out.length} POIs, ${rows.filter((r) => r.seed === s).length} lay-bys`)
}

// ── tables ───────────────────────────────────────────────────────────────────────────────────
console.log(`\nseeds: ${seeds.join(' ')}`)
console.log('\nLAY-BYS by fallback reason (cap ' + caps[0] + ' m), by kind:')
const kinds = ['gasStation', 'autoShop', 'other']
const reasons = [...new Set(rows.map((r) => r.reason))]
console.log('reason'.padEnd(22) + kinds.map((k) => k.padStart(11)).join('') + '      all')
for (const re of reasons) console.log(re.padEnd(22) + kinds.map((k) => String(rows.filter((r) => r.reason === re && r.kind === k).length).padStart(11)).join('') + String(rows.filter((r) => r.reason === re).length).padStart(9))
console.log('total'.padEnd(22) + kinds.map((k) => String(rows.filter((r) => r.kind === k).length).padStart(11)).join('') + String(rows.length).padStart(9))

console.log('\nLAY-BYS that SET BACK at each cap (real rebuild; predicted from the need in brackets):')
console.log('cap'.padEnd(8) + kinds.map((k) => k.padStart(11)).join('') + '      all   POIs moved   pool (lay-by)   ids renumbered')
for (const cap of caps) {
    const c = (k) => rows.filter((r) => (!k || r.kind === k) && r.conv?.[cap]).length
    const p = (k) => rows.filter((r) => (!k || r.kind === k) && r.need <= cap).length
    const mv = moves.filter((m) => m.cap === cap)
    console.log(String(cap).padEnd(8) + kinds.map((k) => `${c(k)} [${p(k)}]`.padStart(11)).join('') + `${c()} [${p()}]`.padStart(9)
        + String(mv.reduce((a, m) => a + m.moved, 0)).padStart(13) + `${mv.reduce((a, m) => a + m.pool, 0)} (${mv.reduce((a, m) => a + m.poolLay, 0)})`.padStart(16)
        + String(mv.reduce((a, m) => a + m.renum, 0)).padStart(17))
}

console.log('\nLAY-BYS that would set back with more HEIGHT FREEDOM (padRise; predicted from the need, no rebuild):')
console.log('padRise   poiDriveGrade@3m ' + caps.map((c) => `cap ${c}`.padStart(9)).join(''))
for (const h of [0.45, ...RISES]) console.log(`${h.toFixed(2)} m`.padEnd(10) + (h / 3).toFixed(3).padStart(16) + ' '
    + caps.map((c) => String(rows.filter((r) => (h === 0.45 ? r.need : r.needRise[h]) <= c).length).padStart(9)).join(''))
console.log('free'.padEnd(10) + '-'.padStart(16) + ' ' + caps.map((c) => String(rows.filter((r) => r.needFree <= c).length).padStart(9)).join(''))

console.log('\nevery lay-by: seed type @x,z reason need(free) | side +1 | side -1   (cut = worst |ground - pad|; up = cut, dn = fill)')
for (const r of rows) console.log(`${r.seed} ${r.type} @${r.x},${r.z} ${r.reason} ${f1(r.need)}(${f1(r.needFree)}) | ` + r.sides.map((d) => !d ? 'no try'
    : d.geo ? d.geo : `${d.water ? 'WET ' : ''}${f1(d.cut)} up ${f1(d.cutUp)} dn ${f1(d.fillDn)} free ${f1(d.free)}`).join(' | '))

console.log('\nSCREENSHOT PICKS per cap: the 2 worst cuts and 2 worst fills among placed set-back pads (all seeds)')
const shots = []
for (const cap of caps) {
    const at = picks.filter((p) => p.cap === cap)
    const top = (k) => [...at].sort((a, b) => b[k] - a[k]).slice(0, 2)
    for (const [k, what] of [['cutUp', 'cut'], ['fillDn', 'fill']]) for (const p of top(k)) {
        shots.push({ cap, what, ...p })
        console.log(`cap ${cap} ${what} ${p[k].toFixed(2)} m: seed ${p.seed} ${p.type} pad @${p.x},${p.z} road @${p.roadX},${p.roadZ}`)
    }
}
if (json) writeFileSync(json, JSON.stringify({ seeds, caps, rows, moves, shots }, null, 1))
