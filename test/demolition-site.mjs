// GATE (FEAT-65): where a demolition job's targets stand (src/demolition.js siteTargets).
//
// Per seed, the story region exactly as story mode builds it (spawn, 2800 m warm, validateArea → the
// main piece, POIs + houses), the board with the requisition open, then for every demolition offer
// (the farms' scrap drums, the work sites' old sign line) and the camp's own line:
//
//   1. IT PLANS — a roadside job (no destination POI); the camp's line leaves FROM the camp.
// Every dressing (each demolition THINGS row and the camp's line) is placed on EVERY planned route — a
// dressing doesn't care who gave the job, and a seed may roll no work-site job at all.
//
//   2. SAME EVERY TIME — siteTargets on the same plan gives the same targets, to the bit (SM-INV-12).
//   3. A FULL SITE — at least the dressing's minimum count, less two (a site may come out short).
//   4. ON THE SHOULDER — every target off every deck (the nearest centreline is not within the half-width), its centre half a shoulder past the deck edge of
//      its own route within 0.5 m, within the route's last siteM, at least nodeClearM from any
//      junction node, out of water, its footprint no steeper than maxSlope, standing on the lowest
//      ground under it.
//   5. THE GUIDE (FEAT-267, DEC-399 = the paper round's DEC-398) — every target's recorded `u` is its own point on the
//      route; siteStops gives one stop a cluster, on its route's road at the members' mean u; the tour the game plans
//      (paper-route.js planGuideJob, from the truck through the clusters standing) reaches every cluster from the route's
//      start; 15 m past the first cluster with the rest standing it turns BACK (the shorter tour), and 15 m short of the
//      last cluster with only it and the far first one standing it goes ON.
//
// Heavy: routes a full 2800 m region per seed (~15 s each).
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { WaterSystem } from '../src/water.js'
import { PoiSystem } from '../src/poi.js'
import { OfferBoard } from '../src/offer-board.js'
import { THINGS, REQUISITION } from '../data/offers.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { validateArea, discArea } from '../src/world-validate.js'
import { MissionSystem, buildGraphAdj, REGION_MARGIN } from '../src/mission.js'
import { REGION_RADIUS_M, REGION_WARM_RADIUS_M } from '../src/story.js'
import { siteTargets, siteStops, DEMOLITION_PARAMS as D, TARGET_TYPES } from '../src/demolition.js'
import { rolledCount } from '../src/demolition-count.js'
import { planGuideJob, tourLeg } from '../src/paper-route.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { spawnDecision } from './lib/spawn-decision.mjs'
import { wirePondNoGo } from './lib/pond-no-go.mjs'

// BUG-111: '8' replaced '1' when the region network took the game's pond no-go — seed 1's real 06:00 board posts no
// farm or work-site demolition offer (it did only on the pond-blind roads); 8's posts 2 (4 and 5 also post).
const SEEDS = ['8', '6']
const drain = (it) => { if (!it) return null; let r; do r = it.next(); while (!r.done); return r.value }
let fails = 0, posted = 0
const check = (label, ok, detail = '') => {
    console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
    if (!ok) fails++
}

for (const s of SEEDS) {
    const seed = parseWorldSeed(s), t0 = Date.now()
    const sp = spawnDecision(seed, P)
    const C = { x: sp.x, z: sp.z }
    const road = new RoadSystem(seed, P)
    wirePondNoGo(road, seed, P)   // BUG-111: the game's pond no-go, before the first stream
    road.setRadius(REGION_WARM_RADIUS_M)
    road.update(new THREE.Vector3(C.x, 0, C.z))
    const rep = validateArea(road, C, discArea(REGION_RADIUS_M, REGION_MARGIN), P)
    const region = { x: C.x, z: C.z, r: REGION_RADIUS_M, nodes: rep.mainNodes }
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain,
                                getSeed: () => seed, getParams: () => P })
    poi.build(C, REGION_RADIUS_M, rep.mainNodes)
    poi.buildHouses(C, REGION_RADIUS_M, rep.mainNodes)
    const list = poi.list()
    const camp = list.find((q) => q.type === 'expeditionCamp')
    console.log(`seed ${s}  ${((Date.now() - t0) / 1000).toFixed(0)} s`)

    const ms = new MissionSystem({ getRoad: () => road, getCar: () => C, getSeed: () => seed, getRegion: () => region,
                                   teleport () {}, setMapOpen () {}, onChange () {} })
    const board = new OfferBoard({ seed, pois: list, nowH: 6 })
    board.openLines(6)
    const planOne = (o, exclude) => ms.planOffer(list.find((q) => q.id === o.poiId),
        { rng: board.routeRng(o), dest: board.destWish(o, list, exclude) })
    // The same world the game hands siteTargets (main.js _planOne).
    const world = { road, height: (x, z) => terrain.analyticHeight(x, z), halfWidth: P.roadHalfWidth,
                    isWater: (x, z) => !!water.pondAt(x, z) || water.streamChannelAt(x, z).inChannel }
    const g = road.networkGraph()
    const { adj } = buildGraphAdj(g, () => true, rep.mainNodes)
    const junctions = [...adj.entries()].filter(([, e]) => e.length >= 3).map(([k]) => g.pos(g.idOf.get(k))).filter(Boolean)

    const offers = []
    for (const id of board.sources()) for (const o of board.offers(id, 6)) if (board.spec(o)?.family === 'demolition') offers.push(o)
    const line = board.offers(camp.id, 6).find((o) => o._spec.family === 'demolition')
    check('the camp posts its demolition line, given at the camp itself', !!line && line.poiId === camp.id)
    if (line) offers.push(line)
    // Per seed it is only reported: a seed's 06:00 board may roll none (seed 6's, since BUG-67's re-seat
    // moved node 1,0,0 and with it the roster, 2026-11-04). Every dressing is placed on every route
    // anyway; the fixture as a whole must still exercise a farm / work-site post (checked after the loop).
    console.log(`       demolition offers on the board: ${offers.length - (line ? 1 : 0)} (farms and work sites)`)
    posted += offers.length - (line ? 1 : 0)

    const dressings = [...THINGS, ...REQUISITION].filter((t) => t.family === 'demolition').map((t) => [t.id, t.targets])
    let ms0 = 0, nCalls = 0
    const bad = { plan: [], same: [], full: [], count: [], over: [], deck: [], off: [], site: [], junction: [], water: [], slope: [], ground: [], u: [], stops: [], reach: [], back: [], on: [] }
    let msTour = 0, nTour = 0, nBack = 0
    for (const o of offers) {
        const m = board.planDistinct(o, planOne)
        // BUG-88: a newcomer repeating an older sibling's thing is re-rolled to another job (planDistinct writes the
        // new spec), so it is judged as what it became: seed 8's second work-site oldSignLine became a memo once
        // BUG-234's X junction reshuffled the roster. A job that is no longer demolition is not this gate's.
        const spc = board.spec(o)
        if (spc.family !== 'demolition') { console.log(`       re-rolled off demolition: ${o.poiId.slice(-12)} → ${spc.thingId}`); continue }
        const tag = `${spc.thingId}@${o.poiId.slice(-12)}`
        if (!m || m.endPoiId) { bad.plan.push(`${tag}${m ? ' (ends at a POI)' : ' (no plan)'}`); continue }
        if (o === line && Math.hypot(m.poly[0].x - camp.roadX, m.poly[0].z - camp.roadZ) > 30) bad.plan.push(`${tag} (does not leave from the camp)`)
        for (const [dId, dressing] of dressings) {
        const tag = `${dId} on ${spc.thingId}@${o.poiId.slice(-12)}`
        const key = `demo:${seed}:${o.id}`
        const t1 = performance.now()
        const T = siteTargets(m, dressing, key, world)
        ms0 += performance.now() - t1; nCalls++
        if (JSON.stringify(siteTargets(m, dressing, key, world)) !== JSON.stringify(T)) bad.same.push(tag)
        const want = dressing.reduce((a, grp) => a + grp.n[0], 0)
        if (T.length > rolledCount(dressing, key)) bad.over.push(`${tag}`)
        if (rolledCount(dressing, key) !== T.length) bad.count.push(`${tag} card ${rolledCount(dressing, key)} stood ${T.length}`)
        if (T.length < want - 2) bad.full.push(`${tag} ${T.length}/${want}`)
        // The route's own centreline, 1 m apart, each point with its metres-before-the-end.
        const pts = []
        let u = 0
        for (let i = m.segments.length - 1; i >= 0; i--) {
            const sg = m.segments[i], len = Math.abs(sg.s1 - sg.s0), dir = sg.s1 >= sg.s0 ? 1 : -1
            for (let d = 0; d <= len; d += 1) { const p = sg.centerline.pointAt(sg.s1 - dir * d); pts.push({ x: p.x, z: p.z, u: u + d }) }
            u += len
        }
        const roadAt = (uu) => pts.reduce((a, p) => Math.abs(p.u - uu) < Math.abs(a.u - uu) ? p : a)
        for (const t of T) {
            const fr = Math.hypot(...[0, 2].map((i) => PROP_MODELS[TARGET_TYPES[t.kind].model].collision.size[i])) / 2
            const near = pts.reduce((a, p) => { const d = Math.hypot(p.x - t.x, p.z - t.z); return d < a.d ? { d, u: p.u } : a }, { d: Infinity, u: 0 })
            const nr = road.queryNearest(t.x, t.z, 20)
            if (nr && Math.hypot(nr.point.x - t.x, nr.point.z - t.z) < P.roadHalfWidth + fr * 0.4) bad.deck.push(tag)   // its footprint clear of every deck (fr is a diagonal: 0.4 of it is ~the half-depth)
            if (Math.abs(near.d - (P.roadHalfWidth + D.shoulderOff)) > 0.5) bad.off.push(`${tag} ${near.d.toFixed(2)} m`)
            if (near.u > D.siteM + 1) bad.site.push(`${tag} ${near.u.toFixed(0)} m`)
            if (junctions.some((n) => Math.hypot(n.x - t.x, n.z - t.z) < D.nodeClearM - P.roadHalfWidth - D.shoulderOff)) bad.junction.push(tag)
            if (world.isWater(t.x, t.z)) bad.water.push(tag)
            const hs = [[0, 0], [fr, 0], [-fr, 0], [0, fr], [0, -fr]].map(([a, b]) => world.height(t.x + a, t.z + b))
            if ((Math.max(...hs) - Math.min(...hs)) / (2 * fr) > D.maxSlope + 0.25) bad.slope.push(tag)   // axis-aligned probes, not the route's: slack
            if (t.y > world.height(t.x, t.z) + 1e-9) bad.ground.push(`${tag} floats ${(t.y - world.height(t.x, t.z)).toFixed(3)} m`)
            if (Math.abs(near.u - t.u) > 1.5) bad.u.push(`${tag} u ${t.u.toFixed(0)} vs ${near.u.toFixed(0)} m`)
        }
        // 5. THE GUIDE — one stop a cluster on the route's own road, and the tour the game plans through them.
        const mm = { ...m, targets: T }, all = T.map((_, j) => j)
        const stops = siteStops(mm, all), nG = new Set(T.map(t => t.g)).size
        const meanU = (st) => st.members.reduce((a, i) => a + T[i].u, 0) / st.members.length
        if (stops.length !== nG || stops.some(st => {
            const c = road.edgeParData(st.aId, st.bId)?.centerline?.pointAt(st.s), r = roadAt(meanU(st))
            return !c || Math.hypot(c.x - r.x, c.z - r.z) > 1.5
        })) bad.stops.push(tag)
        const tour = (car, idx) => { const t1 = performance.now(), r = drain(planGuideJob(road, car, siteStops(mm, idx), region)); msTour += performance.now() - t1; nTour++; return r }
        // From the route's first node, 5 m on: the camp's own road is cut at the wall (one node on the graph), so off it
        // there is no tour and the GPS keeps the job's route (main.js) until the truck is on the network.
        const g1 = m.segments[Math.min(1, m.segments.length - 1)], d1 = Math.sign(g1.s1 - g1.s0)
        const t0 = tour(g1.centerline.pointAt(g1.s0 + d1 * Math.min(5, Math.abs(g1.s1 - g1.s0) / 2)), all)
        if (!t0 || t0.customers.length !== stops.length || tourLeg(t0).customers[0] !== t0.first.c) bad.reach.push(`${tag} (${t0 ? `${t0.customers.length}/${stops.length}${t0.first ? '' : ' no first'}` : 'no tour'})`)
        const byU = [...stops].sort((a, b) => meanU(b) - meanU(a)), first = byU[0], last = byU.at(-1)
        if (stops.length >= 2 && meanU(first) - meanU(last) > 60) {
            nBack++
            // Missed the first: 15 m past it, everything standing — back for it is the shorter tour. The guide's first stop
            // is behind the truck (u above it). BUG-258 (2026-11-28): it need not be `first` itself — on the rounded ridges
            // seed 6's reqSigns@54 stands a second cluster 3 m short of the first (u 945 vs 948), and the guide turns back to
            // that one, then the first.
            const tb = tour(roadAt(meanU(first) - 15), all), tbFirst = stops.find(st => st.id === tb?.first?.c.id)
            if (!tbFirst || !(meanU(tbFirst) > meanU(first) - 15)) bad.back.push(`${tag} → ${tb?.first?.c.id}`)
            // Only the far first one and the last (15 m ahead) standing — on to the last, then back.
            const tf = tour(roadAt(meanU(last) + 15), [...first.members, ...last.members])
            if (tf?.first?.c.id !== last.id) bad.on.push(`${tag} → ${tf?.first?.c.id}`)
        }
        const us = T.map(t => t.u).sort((a, b) => a - b), gap = Math.max(0, ...us.slice(1).map((u, j) => u - us[j]))
        console.log(`       ${tag.padEnd(40)} ${(m.distance / 1000).toFixed(1)} km  ${T.length}/${want}+ targets: ${[...new Set(T.map((t) => t.kind))].join(' ')}  · widest gap ${gap.toFixed(0)} m`)
        }
    }
    check('every demolition job plans a roadside job (the camp\'s from the camp)', !bad.plan.length, bad.plan.join(', '))
    check('the same targets on every placement', !bad.same.length, bad.same.join(', '))
    // FEAT-256: the card names the ROLLED count (before any route exists); a tight road drops 1-2 (`tries`). Report-only.
    console.log(`       card count vs stood: ${bad.count.length ? bad.count.join(', ') : 'all equal'}`)
    check('no site stands MORE than its card names (FEAT-256)', !bad.over.length, bad.over.join(', '))
    check('every site at least its dressing\'s minimum, less two', !bad.full.length, bad.full.join(', '))
    check('no target on a deck', !bad.deck.length, `${bad.deck.length}`)
    check(`every target half a shoulder past its route's deck edge (${P.roadHalfWidth + D.shoulderOff} m ± 0.5)`, !bad.off.length, bad.off.slice(0, 5).join(', '))
    check(`every target within the route's last ${D.siteM} m`, !bad.site.length, bad.site.slice(0, 5).join(', '))
    check('no target at a junction', !bad.junction.length, `${bad.junction.length}`)
    check('no target in water', !bad.water.length, `${bad.water.length}`)
    check('no target on a footprint steeper than the limit', !bad.slope.length, `${bad.slope.length}`)
    check('every target stands on the lowest ground under it, never above the ground at its centre', !bad.ground.length, bad.ground.slice(0, 3).join(', '))
    check('every target\'s u is its own point on the route (± 1.5 m)', !bad.u.length, bad.u.slice(0, 5).join(', '))
    check('siteStops: one stop a cluster, on its route\'s road at the members\' mean u (± 1.5 m)', !bad.stops.length, bad.stops.slice(0, 5).join(', '))
    check('the tour from the route\'s first node reaches every cluster; the GPS leg ends at its first', !bad.reach.length, bad.reach.slice(0, 5).join(', '))
    check(`15 m past the first cluster, the rest standing: the guide turns back for it (${nBack} sites)`, nBack > 0 && !bad.back.length, bad.back.slice(0, 5).join(', '))
    check('15 m short of the last cluster, only it and the far first standing: the guide goes on first', !bad.on.length, bad.on.slice(0, 5).join(', '))
    console.log(`       tour from the truck: ${(msTour / Math.max(1, nTour)).toFixed(1)} ms per plan (${nTour} plans)`)
    console.log(`       siteTargets: ${(ms0 / Math.max(1, nCalls)).toFixed(1)} ms per site (${nCalls} sites)`)
}

check(`a farm or work site posts a demolition offer on some seed's board (${posted})`, posted > 0)
// DEC-430: no demolition line wears a road sign (ASSET-31, sign-*.glb), and its work-zone signs belong to no pool.
const dressKinds = [...THINGS, ...REQUISITION].filter((t) => t.family === 'demolition').flatMap((t) => t.targets.flatMap((g) => g.kinds))
const roadSigns = dressKinds.filter((k) => PROP_MODELS[TARGET_TYPES[k].model].url.includes('/sign-'))
check(`DEC-430: no demolition target is a road sign (${roadSigns.join(' ') || 'none'})`, roadSigns.length === 0)
const pooled = Object.keys(PROP_MODELS).filter((k) => PROP_MODELS[k].url?.includes('/work-') && PROP_MODELS[k].tags?.length)
check(`DEC-430: the work-zone signs are in no model pool (${pooled.join(' ') || 'none'})`, pooled.length === 0)
if (fails) { console.log(`\ndemolition-site: ${fails} FAIL`); process.exit(1) }
console.log('\ndemolition-site: all ok')
