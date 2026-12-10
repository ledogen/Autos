// BUG-315 census (rainy-day script, not a gate): why story POIs stay lay-bys, and what each set-back knob would convert IN
// PLACE (DEC-672: the pool is sited with SITE_SETBACK, the live knobs only set the picked pads back). Measures; changes no default.
//   node test/bug315-setback-census.mjs [--seed=a,b,…] [--json=<file>]
// Per seed (test/lib/story-region.mjs's road half, the POI build as main.js does it) it builds the POIs once per SETTING below.
// The first (today's knobs) also asks, for every set-back try, which check rejected it, by relaxing them one at a time:
// geometry (a junction's reach, another road; the cross slope and tunnels are shared with the lay-by tier, so they never
// cause a fallback), earthwork at the pinned height (padRise = poiPadSetback x poiDriveGrade = 0.45 m of the road's top at the
// pad's middle and both ends) and at a free height, water (under the pad or its driveway band).
// Classic (terrain 100 / POI 100 / roads 180) IS the params' default (src/settings.js): the owner's run world and the default
// world are the same build.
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
const SETTINGS = [
    { name: 'today', p: {} },
    ...[3.5, 4, 5, 6].map((c) => ({ name: `cap ${c}`, p: { poiSetbackMaxCutFill: c } })),
    ...[0.2, 0.25, 0.3, 0.4].map((g) => ({ name: `grade ${g} (rise ${(3 * g).toFixed(2)})`, p: { poiDriveGrade: g } })),
    ...[4.5, 6].map((sb) => ({ name: `setback ${sb} (rise ${(sb * 0.15).toFixed(2)})`, p: { poiPadSetback: sb } })),
]
const kindOf = (t) => t === 'gasStation' || t === 'autoShop' ? t : 'other'
const f1 = (v) => v == null ? '-' : v === Infinity ? 'inf' : v.toFixed(2)
const at = (q) => `${q.edge}@${q.s}`   // a POI's station: what must not move

const rows = [], picks = [], moves = []
for (const s of seeds) {
    const t0 = Date.now()
    const { seed, C, road, rep } = buildRoadRegion(s)
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    let noWater = false, base = null
    for (const set of SETTINGS) {
        const poi = new PoiSystem({ getRoad: () => road, getWater: () => noWater ? null : water, getTerrain: () => terrain,
                                    getSeed: () => seed, getParams: () => ({ ...P, ...set.p }) })
        const ev = poi._evaluate.bind(poi), diag = new Map(), first = !base
        const split = (r, K) => {   // the worst cut (ground over the pad) and fill (pad over the ground) under the footprint
            let up = 0, dn = 0
            for (const [x, z] of poi._footprint(r.x, r.z, r.tx, r.tz, r.nx, r.nz, K, 5, 3)) {
                const g = terrain.analyticHeight(x, z); up = Math.max(up, g - r.y); dn = Math.max(dn, r.y - g)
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
            noWater = false
            const d = { side }
            if (!a) {
                const cp = ed.centerline.pointAt(s), ct = ed.centerline.tangentAt(s), tl = Math.hypot(ct.x, ct.z) || 1
                d.geo = poi._otherRoadNear(road, ed.key, cp.x + (ct.z / tl) * side * lat, cp.z - (ct.x / tl) * side * lat, lat) ? 'otherRoad' : 'junction'
            } else {
                Object.assign(d, { cut: a.cut, free: free?.cut, ...split(a, K) })
                d.water = !ev(road, ed, s, side, lat, relax)
            }
            diag.set(`${ed.key}|${s}|${side}`, d)
            return r
        }
        const out = poi.build(C, REGION_RADIUS_M, rep.mainNodes).filter((q) => q.type !== 'expeditionCamp')
        if (first) {
            base = new Map(out.map((q) => [at(q), q]))
            for (const q of out) {
                if (q.setback > 0) continue
                const sides = [1, -1].map((sd) => diag.get(`${q.runKey}|${q.s}|${sd}`))
                const clean = sides.filter((d) => d && !d.geo && !d.water)
                const need = clean.length ? Math.min(...clean.map((d) => d.cut)) : Infinity
                const needFree = clean.length ? Math.min(...clean.map((d) => d.free ?? Infinity)) : Infinity
                const reason = !sides.every(Boolean) ? 'no-try'
                    : !clean.length ? [...new Set(sides.map((d) => d.geo ?? 'water'))].join('+')
                    : needFree <= 3 ? 'grade-pin' : 'earthwork'
                rows.push({ seed: s, at: at(q), type: q.type, kind: kindOf(q.type), x: +q.x.toFixed(1), z: +q.z.toFixed(1), reason,
                            need: +need.toFixed(2), needFree: +needFree.toFixed(2), conv: {},
                            sides: sides.map((d) => d && { side: d.side, geo: d.geo, water: d.water, cut: d.cut && +d.cut.toFixed(2),
                                                            free: d.free && +d.free.toFixed(2), cutUp: d.cutUp && +d.cutUp.toFixed(2),
                                                            fillDn: d.fillDn && +d.fillDn.toFixed(2) }) })
            }
        }
        // per setting: POIs whose station is not today's (must be 0), the lay-bys it sets back, the set-back pads' earthwork
        const now = new Map(out.map((q) => [at(q), q]))
        moves.push({ seed: s, set: set.name, moved: [...base.keys()].filter((k) => now.get(k)?.type !== base.get(k).type).length })
        for (const r of rows) if (r.seed === s) r.conv[set.name] = now.get(r.at)?.setback > 0
        for (const q of out) if (q.setback > 0) picks.push({ seed: s, set: set.name, params: set.p, type: q.type, x: +q.x.toFixed(1),
            z: +q.z.toFixed(1), roadX: +q.roadX.toFixed(1), roadZ: +q.roadZ.toFixed(1), setback: q.setback, isNew: !(base.get(at(q))?.setback > 0),
            cut: +q.cut.toFixed(2), cutUp: +(q.cutUp ?? 0).toFixed(2), fillDn: +(q.fillDn ?? 0).toFixed(2) })
    }
    console.log(`seed ${s}: ${((Date.now() - t0) / 1000).toFixed(0)} s, ${base.size} POIs, ${rows.filter((r) => r.seed === s).length} lay-bys`)
}

// ── tables ───────────────────────────────────────────────────────────────────────────────────
console.log(`\nseeds: ${seeds.join(' ')}`)
const kinds = ['gasStation', 'autoShop', 'other']
const n = (f) => kinds.map((k) => String(rows.filter((r) => r.kind === k && f(r)).length).padStart(11)).join('') + String(rows.filter(f).length).padStart(9)
console.log('\nLAY-BYS today by fallback reason, by kind:')
console.log(''.padEnd(26) + kinds.map((k) => k.padStart(11)).join('') + '      all')
for (const re of [...new Set(rows.map((r) => r.reason))]) console.log(re.padEnd(26) + n((r) => r.reason === re))
console.log('total'.padEnd(26) + n(() => true))

console.log('\nLAY-BYS SET BACK IN PLACE per setting (real rebuild), by kind; then by reason; POIs moved (must be 0):')
const reasons = [...new Set(rows.map((r) => r.reason))]
console.log(''.padEnd(26) + kinds.map((k) => k.padStart(11)).join('') + '      all' + reasons.map((re) => re.padStart(11)).join('') + '   moved')
for (const set of SETTINGS.slice(1)) {
    const c = (r) => r.conv[set.name]
    console.log(set.name.padEnd(26) + n(c) + reasons.map((re) => String(rows.filter((r) => r.reason === re && c(r)).length).padStart(11)).join('')
        + String(moves.filter((m) => m.set === set.name).reduce((a, m) => a + m.moved, 0)).padStart(8))
}
console.log('cap check: predicted from the need at today\'s height: ' + [3.5, 4, 5, 6].map((c) => `${c} → ${rows.filter((r) => r.need <= c).length}`).join(', '))

console.log('\nevery lay-by: seed type @x,z reason need(free) | side +1 | side -1   (cut = worst |ground - pad|; up = cut, dn = fill)')
for (const r of rows) console.log(`${r.seed} ${r.type} @${r.x},${r.z} ${r.reason} ${f1(r.need)}(${f1(r.needFree)}) | ` + r.sides.map((d) => !d ? 'no try'
    : d.geo ? d.geo : `${d.water ? 'WET ' : ''}${f1(d.cut)} up ${f1(d.cutUp)} dn ${f1(d.fillDn)} free ${f1(d.free)}`).join(' | '))

// the pictures: per setting the worst cut and the worst fill among its set-back pads (today: all of them; every other setting:
// the pads it newly sets back, which is what it adds to the world)
console.log('\nSCREENSHOT PICKS per setting: the worst cut and the worst fill')
const shots = []
for (const set of SETTINGS) {
    const mine = picks.filter((p) => p.set === set.name && (set.name === 'today' || p.isNew))
    for (const [k, what] of [['cutUp', 'cut'], ['fillDn', 'fill']]) {
        const p = [...mine].sort((a, b) => b[k] - a[k])[0]
        if (!p) continue
        shots.push({ what, ...p })
        console.log(`${set.name}: ${what} ${p[k].toFixed(2)} m, seed ${p.seed} ${p.type} pad @${p.x},${p.z} road @${p.roadX},${p.roadZ} (${mine.length} pads)`)
    }
}
if (json) writeFileSync(json, JSON.stringify({ seeds, settings: SETTINGS, rows, moves, shots }, null, 1))
