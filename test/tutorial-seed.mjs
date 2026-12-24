// GATE (FEAT-184, DEC-149; FEAT-229 box 3, DEC-304..308 + DEC-320..326): THE TUTORIAL SEED STILL PLAYS ITS BEATS.
//
// data/tutorial.js pins one world (3260616168, DEC-676, the owner's pick after BUG-315's re-pick, DEC-673, moved
// 2557780911's places; it replaced DEC-674's provisional 3086786342) for the first playthrough ever and every played
// tutorial (DEC-111, DEC-157). 2557780911 (DEC-526) replaced 1872706826 (DEC-402: the rounded ridges, DEC-513, moved its places), which replaced 3590618618 (DEC-351:
// too steep over the whole tutorial), which replaced 822480141
// (the census pick of 2026-11-14): that route sat at the median height of 144 m, the joint at 169 m among 46 trees with the
// 07:00 sun behind a hill, and the day ran 12.5 km. Its beats were picked off the census line, so a world-generation
// change that moves its places breaks the tutorial without failing anything else. This gate builds the region as story
// entry builds it (poi.build, then campSystem.build + growAreas, main.js onRegionLive) and walks DEC-835's order with
// each stop picked as main.js picks it (_joint, _mom, _larry, _gasShop, _campDoor, the flat in _eveningLessons, the
// tow in _nearestPoi) and each leg planned as _homeGuide plans it (the same planner, the same OfferBoard route stream):
//   joint → the gas station nearest the joint (DEC-776: the fill-up first, its pumps; DEC-835: then the
//   peanuts, a storefront bay that sells them) → mom's (the hand-over; the pack lands by her steps) → Larry's → the camping
//   area nearest the station → home, the flat FLAT.alongM along
//   its line from the camp, before its tunnel, the tow to the auto shop nearest the flat → mom's (the night, breakfast and the last paycheck: the end, DEC-835).
// Every stop exists, every leg plans to its stop, each leg's length is held to the census's within 10 % (so a re-routed
// leg shows before a player finds it), and each leg's wheel time at 50 km/h fits inside the stamped hours it spans
// (TUT_STAMPS, read from main.js itself; the clock is held while the tutorial drives, so the stamps carry the time).
// A failure means re-pick the seed (the census tools: wip/feat184/), never loosen this.
//
// Heavy: routes one full region (~25 s).
// SEARCH (BUG-315, a world-generation change re-picks): `--seed=<s> --free` walks another seed with the census pins (the
// places, the ± 10 % legs) report-only, and ends with one `SEARCH {json}` line: plays (every other check passed), the legs,
// the day's km, the longest leg, the route's mean height, its steepest climb and descent and its metres over 15 %.
import { readFileSync } from 'node:fs'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { WaterSystem } from '../src/water.js'
import { PoiSystem, dropZoneWorld } from '../src/poi.js'
import { MissionSystem, REGION_MARGIN, routeLeftM } from '../src/mission.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { CampSystem } from '../src/camp.js'
import { roadOrigin } from '../src/paper-route.js'
import { OfferBoard } from '../src/offer-board.js'
import { towHours } from '../src/fuel-stop.js'
import { ECONOMY_PARAMS } from '../src/economy.js'
import { startShelves, shelf } from '../src/shop-stock.js'
import { REACH_M, planGap } from '../src/world-items.js'
import { TUTORIAL, packToss, FLAT, flatDue } from '../data/tutorial.js'
import { markRoadSurfaces } from '../src/road-surface.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'

// The census line for 3260616168 (FEAT-403 added jointGas / gasMom 2026-12-20; `--seed=3260616168 --free` walked PASS 2026-12-10 at DEC-675's 4 m set-back cap;
// at 3 m, BUG-315's search, mom's sat 4 m nearer the road and Larry's 5 m): places (m), road legs (km), crow distances (km).
const AT = { joint: [1502, 203], mom: [-691, 149], larry: [433, 645], gas: [1781, -150], shop: [-132, 412] }
const KM = { jointGas: 0.46, gasMom: 3.45, momLarry: 2.90, larryCamp: 1.59, campMom: 3.14, campFlat: 0.49, shopMom: 0.86 }
const CROW = { stationCamp: 0.71, tow: 1.36 }   // from the camp's road door
const KMH = 50   // the wheel-time speed (§ 7)
// main.js's own stamps and firing hour, read from its source so the gate can never hold a stale copy.
const MAIN = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
const S = Function(`return ${MAIN.match(/const TUT_STAMPS = (\{[^}]*\})/)[1]}`)()
const FIRED_H = +MAIN.match(/const OPENING_START = \{ day: -?\d+, hour: (\d+(?:\.\d+)?) \}/)[1]

let fails = 0, pinned = false
const arg = (k) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const FREE = process.argv.includes('--free'), SEED = arg('seed') ?? TUTORIAL.seed
const check = (label, ok, detail = '') => {
    console.log(`  ${ok ? '[ ok ]' : pinned && FREE ? '[note]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
    if (!ok && !(pinned && FREE)) fails++
}
const pin = (fn) => (...a) => { pinned = true; try { return fn(...a) } finally { pinned = false } }   // a census pin: report-only under --free

const t0 = Date.now()
const { seed, C, road, rep } = buildRoadRegion(SEED)
const region = { x: C.x, z: C.z, r: REGION_RADIUS_M, nodes: rep.mainNodes }
const terrain = makeTerrainHeadless(seed, P, road), water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain, getSeed: () => seed, getParams: () => P })
poi.build(C, REGION_RADIUS_M, rep.mainNodes)
const list = poi.list(), of = (t) => list.filter(q => q.type === t)
const joint = of('foodVendor')[0], mom = of('momsHouse')[0], larry = of('larrysHouse')[0]
// main.js onRegionLive: the camp zones after the roster (mom's house handed in), then grown and filled on the planners' roads.
const camp = new CampSystem({ getRoad: () => road, getSeed: () => seed, getParams: () => P, getTerrain: () => terrain, getWater: () => water, treesNear: () => 0 })
camp.build(C, REGION_RADIUS_M, mom ?? null)
camp.growAreas(rep.mainNodes, p => Math.hypot(p.x - C.x, p.z - C.z) <= REGION_RADIUS_M - REGION_MARGIN)
const ms = new MissionSystem({ getRoad: () => road, getCar: () => C, getSeed: () => seed, getRegion: () => region, teleport () {}, setMapOpen () {}, onChange () {} })
// _homeGuide's plan: a fresh OfferBoard route stream per leg, keyed on mom's id (the real method, no board built).
const to = (from, stop) => from && stop ? ms.planOffer(from, { rng: OfferBoard.prototype.routeRng.call({ _seed: seed >>> 0 }, { poiId: mom.id, slot: 'eve', k: 0 }),
    dest: { kind: 'poi', pois: [stop], strict: true, anyLeg: true, nearest: true } }) : null
const km = (m) => m ? m.distance / 1000 : NaN
const crow = (a, b) => a && b ? Math.hypot(a.x - b.x, a.z - b.z) / 1000 : NaN
const near = pin((k, v, want) => check(`${k}: ${v.toFixed(2)} km, the census's ${want} ± 10 %`, Math.abs(v - want) <= 0.1 * want))
console.log(`seed ${SEED}: region routed in ${((Date.now() - t0) / 1000).toFixed(0)} s`)

// 1. The roster: every stop exists, each where the census put it.
check('one burger joint, mom\'s and Larry\'s; a gas station and an auto shop; a camp zone', of('foodVendor').length === 1 && !!mom && !!larry
    && of('gasStation').length >= 1 && of('autoShop').length >= 1 && camp.zones().length >= 1,
    JSON.stringify({ ...Object.fromEntries(['foodVendor', 'momsHouse', 'larrysHouse', 'gasStation', 'autoShop'].map(t => [t, of(t).length])), zones: camp.zones().length }))
const at = pin((k, q) => check(`${k} where the census put it (${AT[k]})`, !!q && Math.hypot(q.x - AT[k][0], q.z - AT[k][1]) <= 5,
    q ? `at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})` : 'missing'))
at('joint', joint); at('mom', mom); at('larry', larry)
// _gasShop: the station nearest the joint by crow (DEC-776), the tutorial's one station (DEC-835): the fill-up, then the peanuts.
const station = joint && of('gasStation').sort((a, b) => crow(a, joint) - crow(b, joint))[0]
at('gas', station)
startShelves(seed)
check('the station has pumps (DEC-776) and a storefront bay that sells the peanuts (DEC-323)', !!station?.park && !!station?.pumpZones?.length
    && shelf(station.id, 0, 'gasStation').some(r => r?.id === 'bagOfPeanuts'),   // an always row: any hour
    `park ${!!station?.park}, pumps ${station?.pumpZones?.length ?? 0}`)
// _campDoor: the road point the camp zone nearest the station was grown from (FEAT-299).
let campDoor = null, campZone = null, bd = Infinity
for (const zn of camp.zones()) {
    const o = station && roadOrigin(road, zn, 5), d = o ? Math.hypot(o.x - station.x, o.z - station.z) : Infinity
    if (d < bd) { bd = d; campDoor = o && { ...o, id: 'camp' }; campZone = zn }
}
check('the camping area nearest the station has a road door', !!campDoor)
near('the station → the camping area\'s door, by crow', crow(station, campDoor), CROW.stationCamp)

// 2. The pack lands beside her parking spot, toward her door (DEC-305), and a truck parked anywhere inside the box reaches it
// without moving (FEAT-424, DEC-850), either way round; it never comes down on one, nor on her yard, her or the trailer.
{ const FRESH = 0.6   // m: how far past its mark a fresh item is set (main.js _updateWorldItems)
  const pk = mom.park, t = packToss(pk), p = { x: t.x, z: t.z + FRESH }, L = P.bodyLength / 2, W = P.bodyWidth / 2, d = pk.dyaw ?? 0, k = Math.cos(d), n = Math.sin(d)
  let worst = 0, least = Infinity
  for (const slack of [0, 1]) for (const a of [-1, 0, 1]) for (const c of [-1, 0, 1]) {
    // slack 0: the whole truck inside the box; 1: its centre on the edge the spot still accepts
    const u = a * (slack ? pk.halfX + 0.3 : pk.halfX - L), v = c * (slack ? pk.halfZ + 0.3 : pk.halfZ - W)
    const gap = planGap(p, pk.x + u * k + v * n, pk.z - u * n + v * k, { fx: k, fz: -n, front: L, rear: L, half: W })
    if (!slack) worst = Math.max(worst, gap)
    least = Math.min(least, gap)
  }
  check(`the pack is ${worst.toFixed(1)} m from the farthest truck parked inside mom's box (the pick-up reaches ${REACH_M} m) and ${least.toFixed(1)} m clear of the nearest`, worst <= REACH_M - 0.5 && least >= 0.4)
  const box = (c, s) => Math.hypot(Math.max(0, Math.abs(p.x - c[0]) - s[0] / 2), Math.max(0, Math.abs(p.z - c[2]) - s[2] / 2))
  const w = dropZoneWorld(mom, p), near = [...(mom.collision.boxes ?? [{ c: [0, 0, 0], s: mom.collision.size }]).map(b => box(b.c, b.s)),
    ...mom.satellites.map(s => Math.hypot(s.x - w.x, s.z - w.z))]
  check(`it lands ${Math.min(...near).toFixed(1)} m clear of her trailer and her yard's pieces`, Math.min(...near) >= 1)
}

// 3. The legs, in DEC-835's order: each plans to its stop, each within the census's band.
const legs = {
    jointGas: [joint, station], gasMom: [station, mom], momLarry: [mom, larry], larryCamp: [larry, campDoor], campMom: [campDoor, mom],
}
const plan = Object.fromEntries(Object.entries(legs).map(([k, [a, b]]) => [k, to(a, b)]))
for (const [k, [, b]] of Object.entries(legs)) {
    const m = plan[k]
    check(`${k} plans to its stop (${m ? km(m).toFixed(2) + ' km' : '—'})`, !!m && m.endPoiId === b?.id)
    near(k, km(m), KM[k])
}
// The flat (_eveningLessons, FEAT-288 P4): on the drive home, by flatDue (data/tutorial.js), driven here along the line from
// the camping area's door and from EVERY spot that offers a camp (FEAT-424: from 37 of them it blew at the campfire); the tow
// (_nearestPoi) to the auto shop nearest it by crow; then the shop → mom's.
const home = plan.campMom, total = home?.polyCum.at(-1) ?? 0, alongLine = []
for (let i = 1; i < (home?.poly.length ?? 0); i++) {
    const a = home.poly[i - 1], b = home.poly[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5)
    for (let k = 1; k <= n; k++) alongLine.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n, s: home.polyCum[i - 1] + (home.polyCum[i] - home.polyCum[i - 1]) * k / n })
}
const inCamp = (p) => camp.zoneAt(p.x, p.z) === campZone
for (const p of alongLine) { p.left = routeLeftM(home, p.x, p.z); p.camp = inCamp(p); const nr = road.queryNearest(p.x, p.z, 15); p.bore = !!nr && !!road.tunnelSpanAt(nr.runKey ?? '', nr.arcS ?? 0) }
const tunnelM = alongLine.find(p => p.bore)?.s ?? null
const flatFrom = (v) => { const fromM = routeLeftM(home, v.x, v.z), s0 = total - fromM
    return alongLine.find(p => p.s >= s0 && flatDue({ fromM, leftM: p.left, speed: 15, onRoad: true, atCamp: p.camp })) }
const flatAt = home && flatFrom(campDoor), campFlatM = flatAt?.s ?? 0, nearShop = (p) => of('autoShop').filter(q => !q.hidden).sort((a, b) => crow(a, p) - crow(b, p))[0]
check('the drive home reaches the flat', !!flatAt)
near('the camping area → the flat, along the route', campFlatM / 1000, KM.campFlat)
// DEC-422: "before you go into the tunnel" — short of the drive home's first bore (DEC-426 Q5), held to ≥ 150 m.
check(`the flat goes off ${campFlatM.toFixed(0)} m along, ${tunnelM == null ? 'no tunnel' : (tunnelM - campFlatM).toFixed(0) + ' m before the tunnel at ' + tunnelM.toFixed(0) + ' m'} (≥ 150 m short)`,
    tunnelM == null || tunnelM - campFlatM >= 150)
const shop = flatAt && nearShop(flatAt)
{ const spots = [], at = []
    const [x0, x1, z0, z1] = campZone.bb
    for (let x = x0 - 40; x <= x1 + 40; x += 12) for (let z = z0 - 40; z <= z1 + 40; z += 12) {
        if (!inCamp({ x, z }) || !road.queryNearest(x, z, 20)) continue
        const g = camp.evaluate(x, z)
        if (g.inZone && g.withinTether && g.flat && g.pad) { spots.push({ x, z }); at.push({ f: flatFrom({ x, z }), s0: total - routeLeftM(home, x, z) }) }
    }
    const ran = at.map(q => q.f ? q.f.s - q.s0 : NaN), last = Math.max(...at.map(q => q.f?.s ?? Infinity))
    check(`from every one of the ${spots.length} spots that offer a camp it goes off on the road home, out of the camping area, ${Math.min(...ran).toFixed(0)} to ${Math.max(...ran).toFixed(0)} m from there, at most ${last.toFixed(0)} m along the line, by the same shop`,
        spots.length > 100 && at.every(q => q.f && !q.f.camp && q.f.s - q.s0 >= FLAT.alongM - 30 && q.f.s - q.s0 <= FLAT.alongM + 300 && (tunnelM == null || tunnelM - q.f.s >= 150) && nearShop(q.f) === shop))
    check('at rest it never goes off, wherever the truck stands; nor in the camping area, however far it has driven',
        [...spots, ...alongLine].every(p => !flatDue({ fromM: total, leftM: routeLeftM(home, p.x, p.z), speed: 0, onRoad: true, atCamp: inCamp(p) }))
        && !flatDue({ fromM: 1000, leftM: 0, speed: 15, onRoad: true, atCamp: true }) && !flatDue({ fromM: 1000, leftM: 0, speed: 15, onRoad: false, atCamp: false })) }
at('shop', shop)
near('the tow, the flat → the nearest auto shop by crow', crow(flatAt, shop), CROW.tow)
const shopMom = to(shop, mom)
check(`the shop → mom's plans (${shopMom ? km(shopMom).toFixed(2) + ' km' : '—'})`, !!shopMom && shopMom.endPoiId === mom?.id)
near('shopMom', km(shopMom), KM.shopMom)

// FEAT-423 (DEC-838): the tutorial's legs stay paved. TUTORIAL.paved lists every road they drive; the marking (road-surface.js) obeys it.
const g = road.networkGraph(), driven = new Set([...Object.values(plan), shopMom].flatMap(m => m?.segments ?? []).map(s => road._network.get(s.runKey)).filter(e => e?.cellA)
    .map(e => [g.key(e.cellA), g.key(e.cellB)].sort().join('|')))
const unlisted = [...driven].filter(k => !TUTORIAL.paved.includes(k))
pinned = true
check(`data/tutorial.js \`paved\` lists the ${driven.size} roads the legs drive`, !unlisted.length && driven.size === TUTORIAL.paved.length, `missing: ${JSON.stringify(unlisted)}`)
pinned = false
const loose = new Set(markRoadSurfaces({ road, pois: list, center: C, radius: REGION_RADIUS_M }).marked.map(m => m.key))
check(`no leg drives a gravel or dirt road (${loose.size} in the region)`, FREE || ![...Object.values(plan), shopMom].some(m => m?.segments.some(s => loose.has(s.runKey))))

// 4. The clock: held while driving, so each stretch's wheel time at 50 km/h must fit the stamped hours it spans
// (main.js _stampClock: reaching mom's starts 'pack', Larry's 'camp', Katie's talk 'home', mom's welcome 'bed'). The
// night's span also carries the tow's hours.
const towH = towHours(crow(flatAt, shop), ECONOMY_PARAMS)
const wheelH = (kmv) => kmv / KMH
const spans = [
    ['joint → the gas → mom\'s', km(plan.jointGas) + km(plan.gasMom), S.pack - FIRED_H],
    ['mom\'s → Larry\'s', km(plan.momLarry), S.camp - S.larry],
    ['Larry\'s → the camping area (until Katie)', km(plan.larryCamp), S.home - S.camp],
    ['home: the flat, the tow, the shop → mom\'s', campFlatM / 1000 + km(shopMom), S.bed - S.home - towH],
]
for (const [k, kmv, h] of spans) check(`${k}: ${(wheelH(kmv) * 60).toFixed(1)} min of wheel time fits ${(h * 60).toFixed(0)} min stamped`, wheelH(kmv) <= h)
const dayKm = spans.reduce((a, [, kmv]) => a + kmv, 0)
console.log(`  the tow ${towH.toFixed(2)} h lands at ${(S.home + towH).toFixed(2)} h; the whole tutorial ${dayKm.toFixed(2)} km, ${(wheelH(dayKm) * 60).toFixed(0)} min of wheel time`)

if (FREE) {   // the search line: grades from the road's top along every driven leg (the flat's drive home, then the shop's)
    let hM = 0, n = 0, up = 0, dn = 0, hard = 0
    const polys = [...['jointGas', 'gasMom', 'momLarry', 'larryCamp'].map(k => plan[k]?.poly ?? []), alongLine.slice(0, alongLine.indexOf(flatAt) + 1), shopMom?.poly ?? []]
    for (const pl of polys) {
        const pts = []
        for (let i = 1; i < pl.length; i++) {
            const L = Math.hypot(pl[i].x - pl[i - 1].x, pl[i].z - pl[i - 1].z)
            for (let t = 0; t < L; t += 10) pts.push({ x: pl[i - 1].x + (pl[i].x - pl[i - 1].x) * t / L, z: pl[i - 1].z + (pl[i].z - pl[i - 1].z) * t / L })
        }
        const ys = pts.map(p => road.sampleRoadTopY(p.x, p.z))
        for (let i = 2; i < ys.length; i++) {
            if (ys[i] == null || ys[i - 2] == null) continue
            const g = (ys[i] - ys[i - 2]) / 20
            up = Math.max(up, g); dn = Math.max(dn, -g); if (Math.abs(g) > 0.15) hard += 10
            hM += ys[i]; n++
        }
    }
    const legKm = { ...Object.fromEntries(Object.keys(legs).map(k => [k, +km(plan[k]).toFixed(2)])), campFlat: +(campFlatM / 1000).toFixed(2), shopMom: +km(shopMom).toFixed(2) }
    console.log('SEARCH ' + JSON.stringify({ seed: SEED, plays: !fails, dayKm: +dayKm.toFixed(2), longest: Math.max(...Object.values(legKm).filter(isFinite)),
        legKm, meanH: n ? +(hM / n).toFixed(0) : null, climb: +(up * 100).toFixed(1), descent: +(dn * 100).toFixed(1), hardM: hard }))
}
console.log(fails ? `\n${fails} TUTORIAL-SEED CHECK(S) FAILED` : '\nALL TUTORIAL-SEED CHECKS PASSED')
process.exit(fails ? 1 : 0)
