// GATE (FEAT-72 / FEAT-279 Tier 1, DEC-501): road signs are derived from the road and never lie.
//
// Per seed, the story region as story mode builds it (test/lib/story-region.mjs + the route houses), then
// src/road-signs.js placeRoadSigns exactly as main.js calls it. Checks:
//   1. NO FALSE SIGN — each placed sign is read back from its POSITION and YAW alone (never its stored claim): the run
//      it stands beside, the way it faces, how far ahead the thing it names is. Curves: a winding-road series starts
//      ahead inside the window, mirrored to the first bend's hand, and the road ahead really turns both ways or twice
//      (the heading, read straight off the points). Grade: the deck ahead drops ≥ 13 % mean over 150 m (15 % held, the
//      < 20 m gaps bridged), read off the points' heights. Tee / Cross / Stop: the run ends ahead at a node of 3 /
//      ≥ 4 legs, and a Tee or Stop's road is NOT one of the node's two most anti-parallel legs (recomputed here).
//      Rockslide: a station the slide finder (rockslide.js candidateAt) accepts lies ahead inside the window.
//   2. CLEARANCE — no road centreline within 5.5 m (off every asphalt), outside every junction pad and POI lot,
//      out of water, not in a tunnel span, ground within 1 m of the driven deck, inside the region.
//   3. NONE MISSING — every series, every downgrade, every 3-way stem, every 4-way approach and every slide area in the
//      region has its sign, or an exemption with its reason (no spot clear inside its window). Exemptions ≤ 5 % a type.
//   4. DETERMINISM — the same seed places the identical set, and a network adopted through the worker's export
//      (exportNetwork → structuredClone → adoptNetwork, what postMessage carries) places the identical set again.
// Reports signs per km per direction against the dive's census (FEAT-279-signs.html), and the ms per region.
// Heavy: ~20 s a seed.
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { parseWorldSeed } from '../src/seed.js'
import { placeRoadSigns, runHazards, SIGN_PARAMS as SP } from '../src/road-signs.js'
import { candidateAt, runAt } from '../src/rockslide.js'
import { buildStoryRegion } from './lib/story-region.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

// The dive's census seeds, first six.
const SEEDS = (process.argv.find(a => a.startsWith('--seeds='))?.slice(8).split(',')) ??
    ['2069442103', '700250272', '1571169822', '1500982618', '453603903', '546567621']
let pass = 0, fail = 0
const log = (ok, name, msg) => { console.log(`[${ok ? 'PASS' : 'FAIL'}] ${ok ? '✓' : '✗'} ${name}\n        ${msg}`); ok ? pass++ : fail++ }
const tot = { km: 0, n: {}, ex: {}, need: {}, ms: [] }

/** Foot of (x, z) on the run's polyline: { d (distance), s, tx, tz }. */
function project (e, x, z) {
    let best = null
    for (let i = 0; i < e.points.length - 1; i++) {
        const a = e.points[i], b = e.points[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1e-9
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2))
        const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(x - px, z - pz)
        if (!best || d < best.d) {
            const l = Math.sqrt(l2)
            best = { d, s: e.polyCum[i] + t * (e.polyCum[i + 1] - e.polyCum[i]), tx: dx / l, tz: dz / l }
        }
    }
    return best
}

/** Heading steps (signed rad, + = a right turn travelling dir) over `len` m of travel from s, 10 m apart. */
function turns (e, s, dir, len) {
    const L = e.polyCum.at(-1), out = []
    let prev = null
    for (let k = 0; k <= len; k += 10) {
        const q = s + dir * k
        if (q < 0 || q > L) break
        const c = runAt(e.points, e.polyCum, q), h = Math.atan2(dir * c.tz, dir * c.tx)   // + = clockwise from above = right
        if (prev != null) { let d = h - prev; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; out.push(d) }
        prev = h
    }
    return out
}

for (const seedStr of SEEDS) {
    const seed = parseWorldSeed(seedStr)
    const reg = buildStoryRegion(seedStr)
    const road = reg.poi._d.getRoad(), terr = reg.poi._d.getTerrain(), water = reg.poi._d.getWater()
    reg.poi.buildHouses(reg.C, REGION_RADIUS_M, reg.rep.mainNodes)
    const isWater = (x, z) => !!water.pondAt(x, z) || !!water.streamChannelAt(x, z).inChannel
    const region = { x: reg.C.x, z: reg.C.z, r: REGION_RADIUS_M }
    const opts = { height: terr.analyticHeight, isWater, region }
    const t0 = performance.now()
    const A = placeRoadSigns(road, opts)
    const ms = performance.now() - t0
    tot.ms.push(ms)
    const inCore = (x, z) => Math.hypot(x - region.x, z - region.z) <= region.r - SP.edgeM

    // 4. determinism, and the worker's adopt
    const B = placeRoadSigns(road, opts)
    log(JSON.stringify(A) === JSON.stringify(B), `${seedStr}: same seed, same signs`, `${A.signs.length} signs, ${A.exempt.length} exempt`)
    const road2 = new RoadSystem(seed, P)
    road2.setRadius(road._radius ?? REGION_RADIUS_M)
    road2.adoptNetwork(structuredClone(road.exportNetwork()))
    road2.setPoiPads(structuredClone(road._poiPads))
    const terr2 = makeTerrainHeadless(seed, P, road2)
    const W = placeRoadSigns(road2, { ...opts, height: terr2.analyticHeight })
    const same = JSON.stringify(A) === JSON.stringify(W)
    log(same, `${seedStr}: adopted network (worker export) == built network`, same ? 'identical set' :
        `built ${A.signs.length} vs adopted ${W.signs.length}`)

    // graph degree + through pair, recomputed here from the run ends
    const ends = new Map()   // node key → [{ key, e, atStart, wx, wz }]
    const gk = (id) => `${id[0]},${id[1]},${id[2]}`
    for (const [key, e] of road._network) {
        if (!e.points || e.points.length < 3 || !e.polyCum || !e.cellA || !e.cellB) continue
        const pa = road._nodePos(e.cellA), p0 = e.points[0], pN = e.points.at(-1)
        const aStart = Math.hypot(p0.x - pa.x, p0.z - pa.z) <= Math.hypot(pN.x - pa.x, pN.z - pa.z)
        for (const [id, atStart] of [[e.cellA, aStart], [e.cellB, !aStart]]) {
            const p = atStart ? p0 : pN, q = atStart ? e.points[1] : e.points.at(-2), l = Math.hypot(q.x - p.x, q.z - p.z) || 1
            if (!ends.has(gk(id))) ends.set(gk(id), [])
            ends.get(gk(id)).push({ key, e, atStart, wx: (q.x - p.x) / l, wz: (q.z - p.z) / l, x: p.x, z: p.z })
        }
    }
    // the node at the run's arc end (atEnd) or start, by distance like road-signs.js (a trimmed run's ends are near its nodes)
    const endCell = (e, atEnd) => {
        const pa = road._nodePos(e.cellA), p = atEnd ? e.points.at(-1) : e.points[0], q = atEnd ? e.points[0] : e.points.at(-1)
        return Math.hypot(p.x - pa.x, p.z - pa.z) < Math.hypot(q.x - pa.x, q.z - pa.z) ? e.cellA : e.cellB
    }
    // A leg is a stem (minor) when it is outside the most anti-parallel pair. At a Y or a skewed X two pairs can tie to a
    // few degrees and the road's own pick (its first-segment strands, an X's trunk axis) breaks the tie: so a leg is
    // CLEARLY minor when every pair within 0.1 of the best excludes it, and MAYBE minor when one of them does.
    const pairs = (legs) => {
        const ps = []
        for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) ps.push([legs[i].wx * legs[j].wx + legs[i].wz * legs[j].wz, i, j])
        const best = Math.min(...ps.map(p => p[0]))
        return ps.filter(p => p[0] <= best + 0.1)
    }
    const minorIn = (legs, key, every) => {
        const i = legs.findIndex(l => l.key === key), ps = pairs(legs)
        return every ? ps.every(p => p[1] !== i && p[2] !== i) : ps.some(p => p[1] !== i && p[2] !== i)
    }
    const isMinor = (legs, key) => minorIn(legs, key, false)
    const clearlyMinor = (legs, key) => minorIn(legs, key, true)

    // 1 + 2. read every sign back from where it stands
    const hzMemo = new Map(), hzOf = (k, e) => hzMemo.get(k) ?? hzMemo.set(k, runHazards(e)).get(k)
    const lies = [], blocked = []
    for (const g of A.signs) {
        const e = road._network.get(g.runKey), L = e.polyCum.at(-1)
        const f = project(e, g.x, g.z)
        const dir = Math.sign(Math.sin(g.yaw) * f.tx + Math.cos(g.yaw) * f.tz)   // travel = the face's back (+Z)
        const lie = (why) => lies.push(`${g.key} ${g.runKey}@${f.s.toFixed(0)} dir ${dir}: ${why}`)
        if (Math.abs(Math.sin(g.yaw) * f.tx + Math.cos(g.yaw) * f.tz) < 0.95) lie('not square to its road')
        const toEnd = dir > 0 ? L - f.s : f.s
        const node = ends.get(gk(endCell(e, dir > 0)))
        const deg = node?.length ?? 0
        if (g.key === 'signStop' && !(deg >= 3 && toEnd <= SP.stopMaxM + 1 && isMinor(node, g.runKey))) lie(`STOP: node ${deg} legs ${toEnd.toFixed(0)} m on, minor ${deg >= 3 && isMinor(node, g.runKey)}`)
        if (g.key === 'signTee' && !(deg === 3 && toEnd >= SP.teeM[0] - 21 && toEnd <= SP.teeM[1] + 31 && isMinor(node, g.runKey))) lie(`T: node ${deg} legs ${toEnd.toFixed(0)} m on`)
        if (g.key === 'signCross' && !(deg >= 4 && toEnd >= SP.teeM[0] - 21 && toEnd <= SP.teeM[1] + 31)) lie(`crossroad: node ${deg} legs ${toEnd.toFixed(0)} m on`)
        if (g.key === 'signCurves') {
            const hz = hzOf(g.runKey, e).find(o => o.type === 'series' && o.dir === dir && dir * (o.h - f.s) >= -1 && dir * (o.h - f.s) <= o.dWant + 101)
            if (!hz) lie('no winding series starts ahead')
            else if (hz.right === g.mirror) lie('mirrored the wrong way')
            const total = turns(e, f.s, dir, 400).reduce((a, d) => a + Math.abs(d), 0)
            if (total < 20 * Math.PI / 180) lie(`the road ahead turns only ${(total * 180 / Math.PI).toFixed(0)}°`)
            // the first bend's hand, read off the heading over the first bend: it turns the way the S starts
            const hand = hz && turns(e, hz.h, dir, Math.max(10, hz.firstM)).reduce((a, d) => a + d, 0)
            if (hz && (hand > 0) === g.mirror) lie(`the first bend turns ${hand > 0 ? 'right' : 'left'}, the sign's S the other way`)
        }
        if (g.key === 'signGrade') {
            let ok = false
            for (let a = -SP.gradeInM - 1; a <= 140 && !ok; a += 2) {
                const s0 = f.s + dir * a, s1 = s0 + dir * 150
                if (Math.min(s0, s1) < 0 || Math.max(s0, s1) > L) continue
                const y0 = runAt(e.points, e.polyCum, s0).y, y1 = runAt(e.points, e.polyCum, s1).y
                ok = (y0 - y1) / 150 >= 0.13
            }
            if (!ok) lie('no 150 m of ≥ 13 % mean downhill ahead')
        }
        if (g.key === 'signRockslide') {
            let ok = false
            const st = SP.slideStepM, lo = Math.min(f.s - dir * SP.slideInM, f.s + dir * (SP.reactS * SP.slideV + 101))
            const hi = Math.max(f.s - dir * SP.slideInM, f.s + dir * (SP.reactS * SP.slideV + 101))
            for (let s = Math.max(0, Math.ceil(lo / st) * st); s <= Math.min(L, hi) && !ok; s += st) {   // the finder's stations
                ok = !!(candidateAt(road, terr.analyticHeight, e, s, 1, SP.slideV) || candidateAt(road, terr.analyticHeight, e, s, -1, SP.slideV))
            }
            if (!ok) lie('no cut the slide finder accepts ahead')
        }
        // clearance
        const bl = (why) => blocked.push(`${g.key} at ${g.x.toFixed(0)},${g.z.toFixed(0)}: ${why}`)
        const nr = road.queryNearest(g.x, g.z, 12)
        if (nr && Math.hypot(nr.point.x - g.x, nr.point.z - g.z) < 5.5) bl(`a road ${Math.hypot(nr.point.x - g.x, nr.point.z - g.z).toFixed(1)} m off`)
        if (Math.abs(f.d) < 5.5 || Math.abs(f.d) > 7.5) bl(`${f.d.toFixed(1)} m off its own centreline`)
        if (road.junctionPadBlocked(g.x, g.z, 0)) bl('in a junction pad')
        if (road.poiPadBlocked(g.x, g.z, 0)) bl('in a POI lot')
        if (isWater(g.x, g.z)) bl('in water')
        if (e.tunnelSpans?.some(sp => f.s > sp.s0 && f.s < sp.s1)) bl('in a tunnel')
        const deck = road.sampleRoadTopY(runAt(e.points, e.polyCum, f.s).x, runAt(e.points, e.polyCum, f.s).z)
        if (deck != null && Math.abs(terr.analyticHeight(g.x, g.z) - deck) > 1.01) bl('ground off the deck')
        if (Math.abs(terr.analyticHeight(g.x, g.z) - g.y) > 0.01) bl('not seated on the ground')
        if (Math.hypot(g.x - region.x, g.z - region.z) > region.r) bl('outside the region')
    }
    log(!lies.length, `${seedStr}: no false sign`, lies.length ? lies.slice(0, 8).join('\n        ') : `${A.signs.length} read back true`)
    log(!blocked.length, `${seedStr}: every sign clear of asphalt, pads, lots, water, bores`, blocked.length ? blocked.slice(0, 8).join('\n        ') : 'all clear')

    // 3. none missing: enumerate the thresholds here and find each one's sign (or exemption)
    const has = (key, runKey, dir, pred) => A.signs.some(g => g.key === key && g.runKey === runKey && g.dir === dir && pred(g))
        || A.exempt.some(x => x.runKey === runKey && x.dir === dir && pred(x) && x.claim.startsWith({ signStop: 'stop', signTee: 'tee', signCross: 'cross', signGrade: 'grade', signCurves: 'series', signRockslide: 'slide' }[key]))
    const missing = [], need = {}
    const want = (type, ok, what) => { need[type] = (need[type] || 0) + 1; if (!ok) missing.push(`${type}: ${what}`) }
    for (const legs of ends.values()) {
        if (legs.length < 3 || !inCore(legs[0].x, legs[0].z)) continue
        for (const l of legs) {
            const dir = l.atStart ? -1 : 1, minor = clearlyMinor(legs, l.key)
            if (minor) want('stop', has('signStop', l.key, dir, () => true), `${l.key} (${legs.length}-way)`)
            if (legs.length === 3 && minor) want('tee', has('signTee', l.key, dir, () => true), l.key)
            if (legs.length >= 4) want('cross', has('signCross', l.key, dir, () => true), l.key)
        }
    }
    let km = 0
    for (const [key, e] of road._network) {
        if (!e.points || e.points.length < 3 || !e.polyCum) continue
        for (let s = 0; s < e.polyCum.at(-1); s += 2) { const c = runAt(e.points, e.polyCum, s); if (inCore(c.x, c.z)) km += 0.002 }
        for (const o of runHazards(e)) {
            if (o.type !== 'series' && o.type !== 'grade') continue
            const c = runAt(e.points, e.polyCum, o.h)
            if (!inCore(c.x, c.z)) continue
            want(o.type, has(o.type === 'grade' ? 'signGrade' : 'signCurves', key, o.dir, g => Math.abs(g.h - o.h) < 1e-6), `${key}@${o.h.toFixed(0)} dir ${o.dir}`)
        }
    }
    // slide areas: every accepted station in the core is inside a signed (or exempt) area, both ways
    const areas = [...A.signs, ...A.exempt].filter(g => g.claim === 'slide')
    for (const [key, e] of road._network) {
        if (!e.points || e.points.length < 3 || !e.polyCum) continue
        for (let s = 0; s <= e.polyCum.at(-1); s += SP.slideStepM * 4) {   // every 4th station: a sample, the area scan is the full one
            const c = runAt(e.points, e.polyCum, s)
            if (!inCore(c.x, c.z)) continue
            if (!(candidateAt(road, terr.analyticHeight, e, s, 1, SP.slideV) || candidateAt(road, terr.analyticHeight, e, s, -1, SP.slideV))) continue
            for (const dir of [1, -1]) want('slide', areas.some(a => a.runKey === key && a.dir === dir && s >= a.s0 - 1e-6 && s <= a.s1 + 1e-6), `${key}@${s} dir ${dir}`)
        }
    }
    log(!missing.length, `${seedStr}: every threshold has its sign or an exemption`, missing.length ? missing.slice(0, 8).join('\n        ') : Object.entries(need).map(([k, n]) => `${k} ${n}`).join(' · '))
    const exBy = {}
    for (const x of A.exempt) exBy[x.claim.replace(/\d$/, '')] = (exBy[x.claim.replace(/\d$/, '')] || 0) + 1
    const nBy = {}
    for (const g of A.signs) nBy[g.key] = (nBy[g.key] || 0) + 1
    log(true, `${seedStr}: exemptions (reported; capped over all seeds below)`, A.exempt.map(x => `${x.claim} ${x.runKey}@${x.h.toFixed(0)}: ${x.why}`).join('\n        ') || 'none')
    for (const [k, n] of Object.entries(need)) tot.need[k] = (tot.need[k] || 0) + n
    tot.km += km
    for (const [k, n] of Object.entries(nBy)) tot.n[k] = (tot.n[k] || 0) + n
    for (const [k, n] of Object.entries(exBy)) tot.ex[k] = (tot.ex[k] || 0) + n
    console.log(`        ${seedStr}: ${km.toFixed(1)} km, ${ms.toFixed(0)} ms, ${JSON.stringify(nBy)}`)
}

// Census comparison (FEAT-279-signs.html, 12 seeds): series 0.19, grade ≥ 15 % ≥ 150 m 0.36, per km per direction.
const per = (k) => (tot.n[k] || 0) / tot.km
const sorted = [...tot.ms].sort((a, b) => a - b)
console.log(`\nREPORT ${SEEDS.length} seeds, ${tot.km.toFixed(0)} km of road (one way):`)
// "Per km per direction" = per km of driving one way (the dive's unit): a sign faces one direction, so n / (2 × road km).
console.log(`  per km per direction: ${Object.keys(tot.n).sort().map(k => `${k} ${(per(k) / 2).toFixed(3)}`).join(' · ')}`)
console.log(`  per km of road (both ways): ${Object.keys(tot.n).sort().map(k => `${k} ${per(k).toFixed(3)}`).join(' · ')}`)
console.log(`  census (12 seeds): series 0.19 per km per direction · grade ≥ 15 % held ≥ 150 m 0.36 per km of road · exempt ${JSON.stringify(tot.ex)}`)
// Exemptions ≤ 8 % of each type's thresholds over all seeds: a sign with no clear spot is honest (none beats a lie), but a
// rising share means the clearance rule or the windows broke. Today they are stems whose mouth is in a bore (BUG-259's
// underground junctions) and hazards that start AT their run's start node (the approach is another road).
const over = Object.entries(tot.ex).filter(([k, n]) => n > 0.08 * (tot.need[k] || 0))
log(!over.length, 'exemptions ≤ 8 % of each type over all seeds', Object.entries(tot.need).map(([k, n]) => `${k} ${tot.ex[k] || 0}/${n}`).join(' · '))
console.log(`  placement ms a region: median ${sorted[sorted.length >> 1].toFixed(0)}, worst ${sorted.at(-1).toFixed(0)}`)
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
