// GATE (FEAT-103 alpha): the expedition camp and its requisition.
//
// Per seed, the story region exactly as story mode builds it (spawn, 2800 m warm, validateArea → the
// main piece), then:
//
//   1. THE CAMP — one `expeditionCamp`, off its own edge (never the pool), on a road that crosses the
//      planners' wall: exactly one node of its edge is on the planners' graph, the pad inside the wall.
//   2. THE ROWS AND THE RETURNS (FEAT-154) — the camp's row at its pad, and a row at every crossing of
//      the planners' wall by a road off the planners' graph (crossings found HERE, independently); each
//      row evenly gapped across the paved road, every barricade on the deck, none floating or buried,
//      every striped face inward. From just outside each row, the edge fade's return spot is on a road
//      at the return radius or inside it, near that row, facing inward.
//   3. NOTHING ELSE MOVES — the same build with the camp siting switched off gives the same roster and
//      the same customers, and every ordinary offer plans the same route with the lines open or closed.
//      No ordinary offer ends at the camp (NOT_A_DESTINATION).
//   4. SAME EVERY LOAD — a second build of the seed sites the same camp and the same rows.
//   5. THE LINES — closed until openLines(); then all five live at the camp AND at their source; each
//      plans from its source to the camp through the camp edge's one inner node, inside the wall; no
//      deadline; abandon puts a line back unchanged, complete takes it off for good; no expiry.
//      FEAT-157: one line per type — a haul, a courier, a freight drum, a fragile crate, each spec carrying
//      its load and tier, each card's deed line in its own axis. FEAT-65: the fifth, demolition, is given
//      AT THE CAMP and plans OUT from it to a roadside site (inside the wall), never back to the camp.
//   6. THE CROSSING EVENS THE REQUISITION (FEAT-292, DEC-424) — against the same seed built with today's siting
//      (poiCampReqBand ∞): a world whose loaded total is within the band keeps its camp, rows, returns and line
//      sources exactly; one outside it moves to a crossing nearer the target, and its ordinary offers plan as before.
//      Every fetch line leaves its source by the nearer end (no longer than either forced exit); the crossing
//      chooser's distance-only total (par.js routeDistance) equals the board's planned one. The seeds hold one of each.
//
// Heavy: routes a full 2800 m region per seed (~15 s each).
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { WaterSystem } from '../src/water.js'
import { PoiSystem, POI_PARAMS } from '../src/poi.js'
import { OfferBoard } from '../src/offer-board.js'
import { requisitionTotal } from '../src/requisition.js'
import { routeDistance } from '../src/par.js'
import { REQUISITION, LINE_SUPPLY } from '../data/offers.js'
import { ITEMS } from '../data/items.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { validateArea, discArea } from '../src/world-validate.js'
import { MissionSystem, buildGraphAdj, REGION_MARGIN } from '../src/mission.js'
import { REGION_RADIUS_M, REGION_WARM_RADIUS_M } from '../src/story.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { spawnDecision } from './lib/spawn-decision.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'
import { wirePondNoGo } from './lib/pond-no-go.mjs'

const PINNED = ['1', '6', '2167923713', '3109505264', '3873008110', '398411380', '660454599', '2611481022']
const SEEDS = process.argv.length > 2 ? process.argv.slice(2) : PINNED   // a census: node test/expedition-camp.mjs <seed…>
// 2167923713: a BUG-63 parallel crosses the wall (FEAT-154). BUG-128: 3109505264, a road bowing past the wall lay on the fuel
// line's shortest path; 3873008110, the one gas station stood on such a road. 398411380: a row 20 m from a junction stood on
// its steep leg's vertical knee, 18 cm off its plane, until rows moved to fit one (poi.js _rowOnPlane) (2026-11-07).
// 660454599: the owner's lost run (FEAT-292), a 32 km requisition at today's crossing — its camp moves.
// 2611481022 (BUG-222): a sibling leg's row dropped the spots on the inside stretch of its neighbor, so the fade from
// that neighbor's row returned 51 m off on the sibling; a spot is now dropped only by a row on its own road.
const kept = { n: 0, moved: 0 }
let fails = 0
const check = (label, ok, detail = '') => {
    console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
    if (!ok) fails++
}

for (const s of SEEDS) {
    const t0 = Date.now()
    const { seed, C, road, rep } = buildRoadRegion(s)
    const region = { x: C.x, z: C.z, r: REGION_RADIUS_M, nodes: rep.mainNodes }
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    const build = (noCamp = false, today = false) => {
        const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain,
                                    getSeed: () => seed, getParams: () => (today ? { ...P, poiCampReqBand: Infinity } : P) })
        if (noCamp) poi._campCrossings = function * () {}
        poi.build(C, REGION_RADIUS_M, rep.mainNodes)
        poi.buildHouses(C, REGION_RADIUS_M, rep.mainNodes)
        return poi
    }
    const poi = build()
    const list = poi.list()
    const camp = list.find((q) => q.type === 'expeditionCamp')
    console.log(`seed ${s}  ${((Date.now() - t0) / 1000).toFixed(0)} s  camp ${camp ? `${camp.id} @ (${camp.x.toFixed(0)}, ${camp.z.toFixed(0)})` : 'NONE'}`)

    // 1.
    const wall = REGION_RADIUS_M - REGION_MARGIN
    const r = (p) => Math.hypot(p.x - C.x, p.z - C.z)
    const g = road.networkGraph()
    const { adj } = buildGraphAdj(g, (p) => r(p) <= wall, rep.mainNodes)
    check('one expedition camp, off its own edge (never the pool)',
        list.filter((q) => q.type === 'expeditionCamp').length === 1 && camp.id.startsWith('camp:')
            && !poi.pool().some((q) => q.edge === camp.edge) && camp.jobs)
    // FEAT-179 (owner, 11-06: "There should always be two service stations on the map"): two auto shops, inside the wall.
    const shops = list.filter((q) => q.type === 'autoShop')
    check('two auto shops (service stations), both inside the wall', shops.length === 2 && shops.every((q) => r(q) <= wall),
        shops.map((q) => r(q).toFixed(0) + ' m').join(', ') || 'none')
    if (!camp) continue
    const inA = adj.has(g.key(camp.aId)), inB = adj.has(g.key(camp.bId))
    const inner = inA ? g.key(camp.aId) : g.key(camp.bId)
    check('its edge has exactly ONE node on the planners\' graph — the road is cut at the wall', inA !== inB)
    check('its pad is inside the wall', r(camp) + camp.halfLen <= wall, `${r(camp).toFixed(0)} m`)

    // 2. The rows, in poi.barricades()' order: the camp's first, then one per road out.
    const bars = poi.barricades(), per = POI_PARAMS.poiRowBarricades
    const [bw, , bd] = PROP_MODELS.roadBarrier.collision.size
    const allRows = []
    for (let i = 0; i < bars.length; i += per) allRows.push(bars.slice(i, i + per))
    const mid = (row) => row[(per - 1) >> 1]
    const face = (b) => ({ x: -Math.sin(b.yaw), z: -Math.cos(b.yaw) })   // a model's -Z, the striped side
    // FEAT-392: the stub rows come last (poi.js _stubRows), one at each stub's tip inside the wall, facing back up its road
    // (test/stub-turnaround.mjs holds them); the rows checked here as roads out are the rest.
    const tips = road.stubEnds().filter((e) => r(e) <= wall)
    const tipOf = (row) => tips.find((e) => Math.hypot(mid(row).x - e.x, mid(row).z - e.z) < 3)
    const rows = allRows.filter((row) => !tipOf(row)), stubRows = allRows.filter(tipOf)
    check('every stub row faces back up its road', stubRows.every((row) => {
        const e = tipOf(row), L = road._network.get(e.key).polyCum.at(-1), q = road.runPointAt(e.key, e.atA ? 10 : L - 10), f = face(mid(row))
        return (q.x - e.x) * f.x + (q.z - e.z) * f.z > 0
    }), `${stubRows.length} stub rows`)
    // The crossings, found independently: every edge off the planners' graph, each change of side of the
    // wall along its centerline (5 m samples). The camp's edge is the camp's row.
    const crossings = [], seenE = new Set()
    for (const [a, b] of g.edges) {
        const ka = g.key(a), kb = g.key(b), ek = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
        if (seenE.has(ek) || ek === camp.edge || (adj.has(ka) && adj.has(kb))) continue
        seenE.add(ek)
        const ed = road.edgeParData(a, b)
        if (!ed?.centerline) continue
        const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
        let prev = r(ed.centerline.pointAt(off)) > wall
        for (let t = 5; t < L + 5; t += 5) {
            const p = ed.centerline.pointAt(off + Math.min(t, L)), out = r(p) > wall
            if (out !== prev) crossings.push(p)
            prev = out
        }
    }
    // FEAT-154: BUG-63's parallel runs (`~p`, not in networkGraph) are roads out too, read off the network itself.
    for (const [k, e] of road._network) {
        if (!k.endsWith('~p') || !e.polyCum || (adj.has(g.key(e.cellA)) && adj.has(g.key(e.cellB)))) continue
        const L = e.polyCum[e.polyCum.length - 1]
        let prev = r(road.runPointAt(k, 0)) > wall
        for (let t = 5; t < L + 5; t += 5) {
            const p = road.runPointAt(k, Math.min(t, L)), out = r(p) > wall
            if (out !== prev) crossings.push(p)
            prev = out
        }
    }
    const missing = crossings.filter((p) => !rows.slice(1).some((row) => Math.hypot(mid(row).x - p.x, mid(row).z - p.z) <= 25))
    check(`a row at every road out (${crossings.length} crossings, ${rows.length - 1} rows) and the camp's at its pad`,
        rows.length === crossings.length + 1 && !missing.length
            && Math.hypot(mid(rows[0]).x - camp.roadX, mid(rows[0]).z - camp.roadZ) <= POI_PARAMS.poiPadHalfLen + POI_PARAMS.poiCampBarrierGap + 2,
        `${missing.length} crossings without a row`)
    // Each row: even pitch across the road, outer ends on the paved edges, none overlapping.
    const pitchOk = allRows.every((row) => {
        const g2 = row.slice(1).map((b, i) => Math.hypot(b.x - row[i].x, b.z - row[i].z))
        return row.length === per && g2.every((d) => d > bw && Math.abs(d - g2[0]) < 1e-6)
            && Math.abs((per - 1) * g2[0] + bw - 2 * (P.roadHalfWidth ?? 5)) < 1e-6
    })
    check(`every row spans the paved road, ${per} barricades, evenly gapped, none overlapping`, pitchOk)
    check('every striped face looks back into the play area',
        rows.every((row) => { const f = face(mid(row)); return (C.x - mid(row).x) * f.x + (C.z - mid(row).z) * f.z > 0 }))
    // Each stands ON the deck: its base is the deck's plane under it (the body spawns at rest there), so
    // across its width and depth the deck is never more than 8 cm off that plane (a crown, a curve).
    let worst = 0, steep = 0, offDeck = 0
    for (const b of bars) {
        if (road.sampleRoadTopY(b.x, b.z) == null) offDeck++
        const ax = Math.cos(b.yaw), az = -Math.sin(b.yaw), f = face(b)   // +X across the road, -Z along it
        steep = Math.max(steep, Math.acos(b.n[1]) * 180 / Math.PI)
        for (let e = -bw / 2; e <= bw / 2 + 1e-9; e += bw / 6) for (const d of [-bd / 2, 0, bd / 2]) {
            const dx = ax * e + f.x * d, dz = az * e + f.z * d
            const y = road.sampleRoadTopY(b.x + dx, b.z + dz)
            if (y != null) worst = Math.max(worst, Math.abs(y - (b.y - (b.n[0] * dx + b.n[2] * dz) / b.n[1])))
        }
    }
    check('every barricade stands on the deck\'s plane: within 8 cm under its whole footprint',
        !offDeck && worst <= 0.08, `${offDeck} off the deck, worst ${worst.toFixed(3)} m`)
    console.log(`       steepest deck under a barricade: ${steep.toFixed(1)}°, worst fit ${(worst * 100).toFixed(1)} cm`)
    // The edge fade's return: from 20 m outside each row, a road spot at the return radius or inside,
    // near the row (below), its heading pointing inward.
    const rIn = wall - POI_PARAMS.poiEdgeReturnM
    // EXEMPT (BUG-128, 2026-11-07): a row whose road has NO END ON THE PLANNERS' GRAPH. It closes a stretch nothing
    // inside connects to (a road that dips into the circle with both ends outside it, or a road out of a stranded
    // pocket), so no return spot sits behind it, and the fade's answer, the nearest real road, is right however far.
    // The road is read under the row's middle barricade, which stands on the centerline.
    const linked = (row) => {
        const c = mid(row), q = road.queryNearest(c.x, c.z, 15)
        const e = q?.runKey ? g.edges.find(([, , k]) => k === q.runKey) ?? road._network.get(q.runKey) : null
        const [a, b] = Array.isArray(e) ? e : [e?.cellA, e?.cellB]
        return !!a && (adj.has(g.key(a)) || adj.has(g.key(b)))
    }
    const exempt = rows.slice(1).filter((row) => !linked(row)).length
    // Does the row's own road have a point the fade may use: rIn or less from the center, 10 m or more behind its rows? Read
    // off the road itself, not the game's spots, so a spot the game wrongly drops (BUG-222) still fails here.
    const ownIn = (row) => {
        const c = mid(row), k = road.queryNearest(c.x, c.z, 15)?.runKey, e = g.edges.find(([, , q]) => q === k)
        const ed = e && road.edgeParData(e[0], e[1]), off = ed?.arcOffset ?? 0
        const pts = ed?.centerline ? Array.from({ length: Math.floor((ed.arcLength ?? ed.centerline.length) / 10) + 1 }, (_, i) => ed.centerline.pointAt(off + 10 * i))
            : road._network.get(k)?.points ?? []
        const own = [...poi._rowsOf.values()].find((bs) => bs.includes(c)) ?? [c]
        return pts.some((p) => r(p) <= rIn && !own.some((b) => Math.hypot(p.x - b.x, p.z - b.z) < 60 && (p.x - b.x) * face(b).x + (p.z - b.z) * face(b).z < POI_PARAMS.poiEdgeReturnM + 1))
    }
    let farBack = 0
    const badBack = rows.slice(1).filter(linked).filter((row) => {
        const c = mid(row), f = face(c), back = poi.returnPoint(c.x - 20 * f.x, c.z - 20 * f.z)
        const fx = -Math.sin(back?.heading), fz = -Math.cos(back?.heading)
        // "The row" is the one nearest the truck, as in the game: where two roads part just inside the wall, 20 m past one row
        // can be 17 m from the other's (3247374578), and the truck goes back on that road.
        // Within 40 m; else on the row's OWN road, at its spot nearest the truck, however far (DEC-540: "10m inside the wall"
        // replaces any cap along the road; 1482993040's road runs along the wall and is first 10 m inside it 530 m back, there
        // already 27 m inside, so no depth is asked for beyond rIn); else, ONLY where the own road has no point 10 m inside the
        // wall (`ownIn`: its inner junction is itself almost on the wall, 3531270038), the nearest spot of any road: nothing
        // nearer exists, so no distance can be asked for (BUG-341: 37 of 300 seeds failed the 40 m asked there before).
        const dRow = back && Math.hypot(back.x - c.x, back.z - c.z)
        const dOut = (p) => Math.hypot(p.x - (c.x - 20 * f.x), p.z - (c.z - 20 * f.z))
        const to = (rw) => Math.min(...rw.map(dOut)), nearRow = rows.reduce((a, b) => (to(b) < to(a) ? b : a))
        const ek = [...poi._rowsOf].find(([, bs]) => bs.includes(mid(nearRow)))?.[0]
        const onOwn = back && poi._returns.some((p) => p.ek === ek && p.x === back.x && p.z === back.z)   // a node's spot is on every road there
        const near = back && (dRow <= 40 || (onOwn || !linked(nearRow) || !ownIn(nearRow)) && !poi._returns.some((p) => (!onOwn || p.ek === ek) && dOut(p) < dOut(back) - 1e-6))
        if (near) farBack = Math.max(farBack, dRow)
        return !back || r(back) > rIn + 1e-6 || !near
            || road.sampleRoadTopY(back.x, back.z) == null || (C.x - back.x) * fx + (C.z - back.z) * fz < 0
    })
    check(`from past every row the fade returns to a road inside ${rIn} m, near the row (40 m, its own road's nearest spot, or any road's where its own has none), facing in (${exempt} rows on unconnected roads exempt)`,
        !badBack.length, `${badBack.length} rows: ` + badBack.map((row) => {
            const c = mid(row), f = face(c), b = poi.returnPoint(c.x - 20 * f.x, c.z - 20 * f.z)
            return `row (${c.x.toFixed(0)}, ${c.z.toFixed(0)}) r ${r(c).toFixed(0)} on ${road.queryNearest(c.x, c.z, 15)?.runKey} → ${b ? `(${b.x.toFixed(0)}, ${b.z.toFixed(0)}) r ${r(b).toFixed(0)}, ${Math.hypot(b.x - c.x, b.z - c.z).toFixed(0)} m on ${road.queryNearest(b.x, b.z, 15)?.runKey}` : 'none'}`
        }).join('; '))
    console.log(`       farthest return: ${farBack.toFixed(0)} m from its row`)
    const late = rows.slice(1).filter((row) => r(mid(row)) > wall + POI_PARAMS.poiEdgeFadeM).length
    console.log(`       rows past the fade line (a junction just inside the wall): ${late}`)

    // 3.
    const bare = build(true)
    const ids = (p) => p.list().filter((q) => q.type !== 'expeditionCamp').map((q) => `${q.id}:${q.type}`).join()
        + '|' + p.customers().map((q) => q.id).join()
    check('the camp moves no other POI and no customer', ids(poi) === ids(bare))

    // 4.
    const rebuilt = build(), again = rebuilt.list().find((q) => q.type === 'expeditionCamp')
    const sig = (q) => q && JSON.stringify([q.id, q.x, q.z, q.s])
    check('the same camp and the same rows on every build of the seed',
        sig(again) === sig(camp) && JSON.stringify(rebuilt.barricades()) === JSON.stringify(bars))

    // 5.
    const ms = new MissionSystem({ getRoad: () => road, getCar: () => C, getSeed: () => seed, getRegion: () => region,
                                   teleport () {}, setMapOpen () {}, onChange () {} })
    const planOne = (board) => (o, exclude) => {
        const src = list.find((q) => q.id === o.poiId)
        return ms.planOffer(src, { rng: board.routeRng(o), dest: board.destWish(o, list, exclude) })
    }
    const closed = new OfferBoard({ seed, pois: list, nowH: 6 })
    const board = new OfferBoard({ seed, pois: list, nowH: 6 })
    check('closed until openLines(): nothing at the camp', board.offers(camp.id, 6).length === 0 && board.isGiver(camp.id))
    check('openLines() is true when it opens the lines and false on the idempotent repeat (FEAT-42 logs it)',
        board.openLines(6) === true && board.openLines(7) === false)
    const lines = board.offers(camp.id, 6)
    check(`every line has a source (${lines.length}/${REQUISITION.length})`, lines.length === REQUISITION.length)
    // FEAT-65: the demolition line's source IS the camp — one tag; every other line has two.
    check('each line is posted at its source too — the same offer (the camp\'s own line at the camp)',
        lines.every((o) => (o._spec.family === 'demolition' ? o.poiId === camp.id : o.poiId !== camp.id) && board.offers(o.poiId, 6).includes(o)))
    const fams = lines.map((o) => o._spec.family).sort().join()
    check(`one line per type: haul, courier, freight, fragile, demolition (${fams})`, fams === 'delivery,demolition,fragile,freight,haul')
    const fuel = lines.find((o) => o._spec.line === 'reqFuel')?._spec, gear = lines.find((o) => o._spec.line === 'reqGear')?._spec
    check('the fuel line is a 172 kg strapped drum; the camp gear a Fragile crate',
        fuel?.load === 'drum' && fuel.massKg === 172 && !fuel.fragile
            && gear?.load === 'largeCrate' && gear.fragile?.tier === 'fragile' && gear.fragile.breakG > 0)
    const axis = { haul: /bundles delivered/, freight: /upon delivery/, fragile: /C or better/, delivery: /C or better/, demolition: /C or better/ }   // FEAT-267: demolition ranks on time; DEC-822: so does fragile
    let bad = [], badDeed = []
    for (const o of lines) {
        const m = board.planDistinct(o, planOne(board))
        const deed = board.card(o, { nowH: 6, route: m })?.deed ?? ''
        if (!axis[o._spec.family].test(deed)) badDeed.push(`${o._spec.line}: "${deed}"`)
        const last = m?.segments.at(-1)
        const out = o._spec.family === 'demolition'   // FEAT-65: from the camp, out to a roadside site
        const ok = m && (out ? !m.endPoiId && Math.hypot(m.poly[0].x - camp.roadX, m.poly[0].z - camp.roadZ) < 30
                             : m.endPoiId === camp.id && Math.hypot(m.end.x - camp.roadX, m.end.z - camp.roadZ) < 1
                               && g.key(last.cellA) === g.key(camp.aId) && g.key(last.cellB) === g.key(camp.bId))
            && m.poly.every((p) => r(p) <= wall)
        if (!ok) bad.push(`${o._spec.line}${m ? '' : ' (no route)'}`)
        else console.log(`       ${o._spec.line.padEnd(12)} from ${o.type.padEnd(13)} ${(m.distance / 1000).toFixed(1)} km  par ${m.par.toFixed(0)} s`)
    }
    check('every line plans from its source to the camp, in through the one inner node (the demolition line out from the camp to roadside), inside the wall', !bad.length, bad.join(', '))
    check('every line card\'s deed reads its own axis', !badDeed.length, badDeed.join(', '))
    void inner

    // Ordinary offers: the same routes with the lines open or closed, and none ends at the camp.
    let moved = 0, toCamp = 0, n = 0
    for (const id of board.sources()) {
        for (const o of board.offers(id, 6)) {
            if (o._spec?.line || board.spec(o).family === 'papers') continue
            const a = board.planDistinct(o, planOne(board))
            const c = closed.offers(id, 6).find((x) => x.id === o.id)
            const z = c && closed.planDistinct(c, planOne(closed))
            n++
            if (JSON.stringify(a?.poly) !== JSON.stringify(z?.poly)) moved++
            if (a?.endPoiId === camp.id) toCamp++
        }
    }
    check(`ordinary offers plan the same with the lines open (${n})`, moved === 0, `${moved} moved`)
    check('no ordinary offer ends at the camp', toCamp === 0, `${toCamp}`)

    // 6. FEAT-292 (DEC-424).
    const PP = { ...POI_PARAMS, ...P }, T = PP.poiCampReqTargetM, band = PP.poiCampReqBand * T
    const tw = build(false, true), tList = tw.list(), tCamp = tList.find((q) => q.type === 'expeditionCamp')
    const total = (pois, c) => requisitionTotal(seed, pois, c, (q, o) => ms.planOffer(q, o))
    const L = lines.reduce((a, o) => a + (o.route?.distance ?? NaN), 0), L0 = total(tList, tCamp)
    const srcs = (b) => b.lines().map((l) => l.poiId).join()
    const tBoard = new OfferBoard({ seed, pois: tList, nowH: 6 })
    console.log(`       requisition ${(L / 1000).toFixed(1)} km (today's crossing ${(L0 / 1000).toFixed(1)} km): ${camp.id === tCamp.id ? 'kept' : `moved from ${tCamp.id}`}`)
    if (camp.id === tCamp.id) {
        kept.n++
        check('within the band: the camp, its rows, returns and line sources are today\'s exactly',
            Math.abs(L0 - T) <= band && JSON.stringify(camp) === JSON.stringify(tCamp)
                && JSON.stringify(poi.barricades()) === JSON.stringify(tw.barricades()) && JSON.stringify(poi._returns) === JSON.stringify(tw._returns)
                && srcs(board) === srcs(tBoard), `${(L0 / 1000).toFixed(1)} km`)
    } else {
        kept.moved++
        check('outside the band, the camp moved to a crossing nearer the target', Math.abs(L0 - T) > band && Math.abs(L - T) < Math.abs(L0 - T),
            `${(L0 / 1000).toFixed(1)} → ${(L / 1000).toFixed(1)} km`)
        // The camp is no destination and gives no ordinary job, so moving it re-plans none of them.
        let diff = 0
        for (const id of tBoard.sources()) for (const x of tBoard.offers(id, 6)) {
            if (x._spec?.line || tBoard.spec(x).family === 'papers') continue
            const y = board.offers(id, 6).find((o) => o.id === x.id)
            const a = tBoard.planDistinct(x, planOne(tBoard)), b = y && board.planDistinct(y, planOne(board))
            if (JSON.stringify(a?.poly) !== JSON.stringify(b?.poly)) diff++
        }
        check('its ordinary offers plan exactly as in today\'s world', diff === 0, `${diff} differ`)
    }
    check('the roster is today\'s: the camp is chosen after it', ids(poi) === ids(tw))
    const longer = []
    for (const o of lines.filter((x) => x._spec.family !== 'demolition' && x.route)) {
        const src = list.find((q) => q.id === o.poiId), dest = { ...board.destWish(o, list, new Set()), nearerEnd: false }
        const ex = [0.1, 0.9].map((u) => ms.planOffer(src, { rng: () => u, dest })?.distance ?? Infinity)
        if (!(o.route.distance <= Math.min(...ex) + 1e-6)) longer.push(`${o._spec.line} ${o.route.distance.toFixed(0)} vs ${ex.map((d) => d.toFixed(0))}`)
    }
    check('every fetch line leaves its source by the nearer end', !longer.length, longer.join(', '))
    const drift = lines.filter((o) => o.route).map((o) => Math.abs(routeDistance(o.route.segments) - o.route.distance)).reduce((a, b) => Math.max(a, b), 0)
    const memo = new Map(), Lfast = requisitionTotal(seed, list, camp, (q, o) => ms.planOffer(q, { ...o, distMemo: memo }))
    check('the chooser\'s distance-only total is the board\'s', drift < 1e-6 && Math.abs(Lfast - L) < 1e-6, `${drift} m, ${Lfast - L} m`)

    const o = lines[0]
    const taken = board.take(o.id, 6, 300)
    check('a taken line has no deadline and leaves both tags', taken?.dueH === Infinity
        && !board.offers(camp.id, 6).includes(o) && !board.offers(o.poiId, 6).includes(o))
    check('abandon puts it back unchanged (and says so)', board.abandon(o.id, 7) === true
        && board.offers(camp.id, 7).some((x) => x.id === o.id) && o.route === undefined)
    board.take(o.id, 7, 300)
    check('complete takes it off for good (and says so)', board.complete(o.id, 8, 'A') === true && board.lines().filter((l) => l.state === 'done').length === 1
        && !board.offers(camp.id, 200).some((x) => x.id === o.id) && board.offers(camp.id, 200).length === REQUISITION.length - 1)
    // expedition-rewards: a delivered line keeps its letter for the win card; a line abandoned first never had one.
    check('a delivered line keeps its grade; the others have none', board.lines().filter((l) => l.grade).map((l) => l.grade).join() === 'A'
        && board.lines().filter((l) => l.state !== 'done').every((l) => l.grade === null))
}
if (SEEDS === PINNED) check(`the seeds hold a kept camp and a moved one (${kept.n} kept, ${kept.moved} moved)`, kept.n > 0 && kept.moved > 0)

// BUG-225: PoiSystem.build never throws. Adversarial worlds, each built as story entry builds it (its spawn, the main
// piece) AND with no piece filter (story.js _checkSeed's degraded entry: the validator threw, nodes null). 6666666 at
// (0,0) with no filter threw in the camp's crossing chooser: a candidate reached only over a wall-bowing edge the
// planner drops, an Infinity distance passed a requisition line's [0, ∞] band (mission.js _roll).
const MUST_BUILD = [{ s: '6666666' }, { s: '6666666', C: { x: 0, z: 0 }, warm: REGION_RADIUS_M, filter: false }]
if (SEEDS === PINNED) for (const w of MUST_BUILD) {
    const seed = parseWorldSeed(w.s), C = w.C ?? spawnDecision(seed, P)
    const road = new RoadSystem(seed, P)
    if (!w.C) wirePondNoGo(road, seed, P)
    road.setRadius(w.warm ?? REGION_WARM_RADIUS_M)
    road.update(new THREE.Vector3(C.x, 0, C.z))
    const nodes = w.filter === false ? null : validateArea(road, C, discArea(REGION_RADIUS_M, REGION_MARGIN), P).mainNodes
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain, getSeed: () => seed, getParams: () => P })
    let err = null
    try { poi.build(C, REGION_RADIUS_M, nodes); poi.buildHouses(C, REGION_RADIUS_M, nodes) } catch (e) { err = e }
    const list = err ? [] : poi.list(), camp = list.find((q) => q.type === 'expeditionCamp')
    const ms = new MissionSystem({ getRoad: () => road, getRegion: () => ({ x: C.x, z: C.z, r: REGION_RADIUS_M, nodes }) })
    const L = camp && requisitionTotal(seed, list, camp, (q, o) => ms.planOffer(q, o))
    console.log(`\nBUG-225 must-build ${w.s} at (${C.x.toFixed(0)}, ${C.z.toFixed(0)}), ${nodes ? 'main piece' : 'no piece filter'}: ${camp?.id ?? 'no camp'}, ${L == null ? '—' : (L / 1000).toFixed(1) + ' km'}`)
    // With no piece filter a source may stand on a stranded piece (BUG-85), so only the main-piece build owes every line.
    check(`PoiSystem.build does not throw, and sites a camp${nodes ? ' whose every line plans' : ''}`, !err && !!camp && (!nodes || L > 0), String(err?.stack ?? err))
}
// expedition-rewards option 2: every line hands a supply back, and every supply item is real.
check('every requisition line has a supply, and every supply item is an item',
    REQUISITION.every((l) => LINE_SUPPLY[l.id]?.text) && Object.values(LINE_SUPPLY).every((s) => !s.item || ITEMS[s.item]),
    REQUISITION.filter((l) => !LINE_SUPPLY[l.id]).map((l) => l.id).join())

if (fails) { console.log(`\nexpedition-camp: ${fails} FAIL`); process.exit(1) }
console.log('\nexpedition-camp: all ok')
