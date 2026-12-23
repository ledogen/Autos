// GATE (FEAT-72 / FEAT-279, DEC-501 + DEC-512): road signs are derived from the road and never lie.
//
// Per seed, the story region as story mode builds it (test/lib/story-region.mjs + the route houses), then
// src/road-signs.js placeRoadSigns exactly as main.js calls it. Checks:
//   1. NO FALSE SIGN — each placed sign is read back from its POSITION and YAW alone (never its stored claim): the run
//      it stands beside, the way it faces, how far ahead the thing it names is. Curves: a winding-road series starts
//      ahead inside the window, mirrored to the first bend's hand, and the road ahead really turns both ways or twice
//      (the heading, read straight off the points). Grade: the deck ahead drops ≥ 13 % mean over 150 m (15 % held, the
//      < 20 m gaps bridged), read off the points' heights. Tee / Cross / Stop: the run ends ahead at a node of 3 /
//      ≥ 4 legs, and a Tee or Stop's road is NOT one of the node's two most anti-parallel legs (recomputed here).
//      Hairpin: the road ahead turns ≥ 135° one way within its window, mirrored to that hand. Advisory: a bend ahead
//      turns the way the arrow points, its posted MPH is below par's approach and at or under par's speed in the bend,
//      and the face's number is that MPH. No rock slide sign anywhere (DEC-512).
//   2. CLEARANCE — no road centerline within 5.5 m (off every asphalt), outside every junction pad, POI lot and POI
//      parking spot (BUG-287: FEAT-318's shoulder strip or the model's PARK box),
//      out of water, not in a tunnel span, ground within 1 m of the driven deck, inside the region.
//   3. NONE MISSING — every series, every downgrade, every 3-way stem, every 4-way approach, every hairpin and every
//      advisory bend in the region has its sign, or an exemption with its reason (no spot clear inside its window). Exemptions ≤ 5 % a type.
//   4. DETERMINISM — the same seed places the identical set, and a network adopted through the worker's export
//      (exportNetwork → structuredClone → adoptNetwork, what postMessage carries) places the identical set again.
//   5. ROADSIDE (DEC-837, src/roadside.js) — the cones, barriers and farm things: the same set for the same seed and on the
//      adopted network; every corner of every piece ≥ 0.3 m off every road's asphalt (5 m from its centerline), so ≥ 2.8 m from the
//      nearest lane's middle; none on a junction pad, a POI lot or parking spot, in a tunnel, in water or by a `story` run (the
//      boss road, the camp leg); level with the driven shoulder; a ROAD WORK stand only on worn-out asphalt; sparse.
// Reports signs per km per direction against the dive's census (FEAT-279-signs.html), and the ms per region.
// Heavy: ~20 s a seed.
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { parseWorldSeed } from '../src/seed.js'
import { placeRoadSigns, runHazards, SIGN_PARAMS as SP } from '../src/road-signs.js'
import { placeRoadside, ROADSIDE } from '../src/roadside.js'
import { roadQuality } from '../src/road-quality.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { runAt } from '../src/rockslide.js'
import { overDropZone } from '../src/poi.js'
import { buildStoryRegion } from './lib/story-region.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

// The dive's census seeds, first six, + BUG-287's (a grade sign stood in mom's parking strip).
const SEEDS = (process.argv.find(a => a.startsWith('--seeds='))?.slice(8).split(',')) ??
    ['2069442103', '700250272', '1571169822', '1500982618', '453603903', '546567621', '3434494790']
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

/** Heading steps (signed rad, + = a right turn traveling dir) over `len` m of travel from s, 10 m apart. */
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

    // 5. the roadside clusters, placed as main.js places them
    {
        const side = { ...opts, seed, farms: reg.poi.list().filter(q => q.type === 'farm'),
            avoid: [...A.signs, ...reg.poi.mailboxes(), ...reg.poi.barricades(), ...reg.poi.list().flatMap(q => q.satellites ?? [])] }
        const R = placeRoadside(road, side), n = new Set(R.map(p => p.cluster)).size, km = (k) => new Set(R.filter(p => p.kind === k).map(p => p.cluster)).size
        const R2 = placeRoadside(road2, { ...side, height: terr2.analyticHeight })
        log(JSON.stringify(R) === JSON.stringify(placeRoadside(road, side)) && JSON.stringify(R) === JSON.stringify(R2),
            `${seedStr}: same seed, same roadside clusters, adopted network too`, `${n} clusters (${km('bend')} bend, ${km('work')} work, ${km('farm')} farm), ${R.length} pieces`)
        const bad = []
        let least = Infinity
        for (const p of R) {
            const [hx, , hz] = PROP_MODELS[p.key].collision.size.map(v => v / 2), c = Math.cos(p.yaw), sn = Math.sin(p.yaw)
            let own = null
            for (const [key, e] of road._network) {
                if (!e.polyCum || !e.points.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 60)) continue
                for (const [u, v] of [[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) {
                    const f = project(e, p.x + u * c + v * sn, p.z - u * sn + v * c)
                    if (!own || f.d < own.d) own = { ...f, key, e }
                }
            }
            least = Math.min(least, own.d)
            const at = `${p.kind} ${p.key} @${p.x.toFixed(0)},${p.z.toFixed(0)}`
            if (own.d < P.roadHalfWidth + 0.3) bad.push(`${at}: ${own.d.toFixed(2)} m from a centerline`)
            if (road.junctionPadBlocked(p.x, p.z) || road.poiPadBlocked(p.x, p.z)) bad.push(`${at}: on a pad`)
            if (road._padsAll.some(q => q.park && overDropZone(q, p.x, p.z, 0.5, q.park))) bad.push(`${at}: in a parking spot`)
            if (own.e.tunnelSpans?.some(t => own.s > t.s0 && own.s < t.s1)) bad.push(`${at}: in a tunnel`)
            if (isWater(p.x, p.z)) bad.push(`${at}: in water`)
            if (Math.abs(road.sampleRoadTopY(p.x, p.z) - p.y) > 1e-6) bad.push(`${at}: off the shoulder's top`)
            if (p.kind === 'work' && !(roadQuality(own.s, own.key, seed) <= ROADSIDE.wornQ + 0.02)) bad.push(`${at}: road work on sound asphalt`)
        }
        log(!bad.length, `${seedStr}: every roadside piece is off the lane and out of the places nothing may stand`,
            bad.length ? bad.slice(0, 5).join('; ') : `nearest corner ${least.toFixed(2)} m from a centerline: ${(least - P.roadHalfWidth).toFixed(2)} m off the asphalt, ${(least - P.roadHalfWidth / 2).toFixed(2)} m from the lane's middle`)
        log(n >= 6 && n <= 20, `${seedStr}: sparse (6 to 20 clusters a region)`, `${n}`)
        // The boss road and the camp leg are `story` runs: turn every run under a bend or work cluster into one, and none stands there.
        const under = [...new Set(R.filter(p => p.kind !== 'farm').map(p => road.queryNearest(p.x, p.z, 20).runKey))]
        for (const k of under) road._network.get(k).story = true
        const S = placeRoadside(road, side).filter(p => p.kind !== 'farm' && under.includes(road.queryNearest(p.x, p.z, 20).runKey))
        for (const k of under) delete road._network.get(k).story
        log(under.length > 0 && !S.length, `${seedStr}: nothing by a boss road or camp-leg run`, `${under.length} runs marked, ${S.length} pieces left on them`)
    }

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
    const hzMemo = new Map(), hzOf = (k, e) => hzMemo.get(k) ?? hzMemo.set(k, runHazards(road, e)).get(k)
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
            const hz = hzOf(g.runKey, e).find(o => o.type === 'series' && o.dir === dir && dir * (o.h - f.s) >= -1 && dir * (o.h - f.s) <= SP.seriesMaxM + 1)
            if (!hz) lie(`no winding series starts within ${SP.seriesMaxM} m ahead`)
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
        if (g.key === 'signRockslide') lie('a rock slide sign (DEC-512: none until the camp leg)')
        if (g.key === 'signHairpin') {
            const hz = hzOf(g.runKey, e).find(o => o.type === 'hairpin' && o.dir === dir && dir * (o.h - f.s) >= -1 && dir * (o.h - f.s) <= o.dWant + 101)
            if (!hz) lie('no hairpin ahead')
            // the hairpin's turn and hand, read off the heading from its entry to past its exit: the PEAK of the running
            // turn, since a switchback pair's next bend starts turning back inside that window
            let sum = 0
            let run = 0
            if (hz) for (const d of turns(e, hz.h, dir, Math.max(20, hz.firstM + 20))) { run += d; if (Math.abs(run) > Math.abs(sum)) sum = run }
            if (hz && Math.abs(sum) < (SP.hairpinDeg - 15) * Math.PI / 180) lie(`the hairpin turns only ${(Math.abs(sum) * 180 / Math.PI).toFixed(0)}°`)
            if (hz && (sum > 0) === g.mirror) lie(`the hairpin turns ${sum > 0 ? 'right' : 'left'}, the sign the other way`)
        }
        const adv = /^signAdv(\d+)([LR])$/.exec(g.key)
        if (adv) {
            const mph = +adv[1], right = adv[2] === 'R', v = mph * 0.44704
            const hz = hzOf(g.runKey, e).find(o => o.type === 'advisory' && o.dir === dir && dir * (o.h - f.s) >= -1 && dir * (o.h - f.s) <= o.dWant + 101)
            if (!hz) lie('no advisory bend ahead')
            else {
                if (hz.mph !== mph) lie(`posts ${mph}, the bend's advisory is ${hz.mph}`)
                if (!(v < hz.vA && v <= hz.vLim + 1e-6)) lie(`posts ${mph} mph: approach ${(hz.vA / 0.44704).toFixed(0)}, par in the bend ${(hz.vLim / 0.44704).toFixed(0)}`)
                const hand = turns(e, hz.h, dir, Math.max(10, hz.firstM)).reduce((a, d) => a + d, 0)
                if ((hand > 0) !== right) lie(`the bend turns ${hand > 0 ? 'right' : 'left'}, the arrow the other way`)
            }
        }
        // clearance
        const bl = (why) => blocked.push(`${g.key} at ${g.x.toFixed(0)},${g.z.toFixed(0)}: ${why}`)
        const nr = road.queryNearest(g.x, g.z, 12)
        if (nr && Math.hypot(nr.point.x - g.x, nr.point.z - g.z) < 5.5) bl(`a road ${Math.hypot(nr.point.x - g.x, nr.point.z - g.z).toFixed(1)} m off`)
        if (Math.abs(f.d) < 5.5 || Math.abs(f.d) > 7.5) bl(`${f.d.toFixed(1)} m off its own centreline`)
        if (road.junctionPadBlocked(g.x, g.z, 0)) bl('in a junction pad')
        if (road.poiPadBlocked(g.x, g.z, 0)) bl('in a POI lot')
        if (road._padsAll?.some(q => q.park && overDropZone(q, g.x, g.z, 0, q.park))) bl('in a parking spot')   // BUG-287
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
        || A.exempt.some(x => x.runKey === runKey && x.dir === dir && pred(x) && x.claim.startsWith({ signStop: 'stop', signTee: 'tee', signCross: 'cross', signGrade: 'grade', signCurves: 'series', signHairpin: 'hairpin' }[key] ?? (key.startsWith('signAdv') ? 'advisory' : '~')))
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
        for (const o of hzOf(key, e)) {
            if (!['series', 'grade', 'hairpin', 'advisory'].includes(o.type)) continue
            const c = runAt(e.points, e.polyCum, o.h)
            if (!inCore(c.x, c.z)) continue
            const k = { grade: 'signGrade', series: 'signCurves', hairpin: 'signHairpin', advisory: `signAdv${o.mph}${o.right ? 'R' : 'L'}` }[o.type]
            want(o.type, has(k, key, o.dir, g => Math.abs(g.h - o.h) < 1e-6), `${key}@${o.h.toFixed(0)} dir ${o.dir}`)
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
