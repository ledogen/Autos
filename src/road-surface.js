// src/road-surface.js: FEAT-423 (DEC-838): which roads of a story region are gravel or dirt.
//
// PURE and seeded: a function of the finished network, the placed POIs and the world seed. Nothing is saved; the main thread
// marks the live network once the roster is placed (main.js onRegionLive), and exportNetwork / adoptNetwork carry the mark to
// every copy. Free roam has no whole network to rank, so it stays paved.
//
// THE RULE: whole roads, node to node. Each road that may be loose (under the grade limit, no bore, long enough, no must-reach
// place on it, not one of the story's own roads) gets a random rank from the seed. Going down the ranks, a road is marked if its
// two ends stay joined by pavement without it. The story trims the roads that leave the region (boss-slide.js), and with them
// most ways round, so that alone stops at 7 to 11 % of the length; a second pass fills the share with roads that only leave the
// must-reach places joined by pavement. So those can always be reached from each other on pavement; another place may stand past
// a gravel road.

import { LOOSE_MAX_GRADE, LOOSE_SHARE, LOOSE_MIN_M, LOOSE_DIRT, PAVED_POIS } from '../data/road-surface.js'
import { TUTORIAL } from '../data/tutorial.js'
import { seedFor, mulberry32, djb2, parseWorldSeed } from './seed.js'

const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`

/** The steepest `span` m of a run (a road._network entry), rise / run, off its own points: the profile its deck is built on. */
function steepest ({ points: p, polyCum: c }, span = 20) {
    let m = 0
    for (let i = 0, j = 0; i < p.length; i++) {
        while (j < p.length && c[j] - c[i] < span) j++
        if (j < p.length) m = Math.max(m, Math.abs(p[j].y - p[i].y) / (c[j] - c[i]))
    }
    return m
}

/**
 * Mark the region's loose roads on `road` (RoadSystem.setSurfaces). Only road length inside the region counts to the share.
 * @param {object} o  road, pois: [{ type, aId, bId }], center: {x, z}, radius
 * @returns {{ share: number, marked: Array<{ key, surface, len, grade }> }}
 */
export function markRoadSurfaces ({ road, pois, center, radius }) {
    const g = road.networkGraph()
    const paved = new Set(road._worldSeed === parseWorldSeed(TUTORIAL.seed) ? TUTORIAL.paved : []), must = []
    for (const q of pois) if (PAVED_POIS.includes(q.type) && q.aId && q.bId) { must.push(g.key(q.aId)); paved.add(pairKey(g.key(q.aId), g.key(q.bId))) }
    const adj = new Map(), cand = []
    let total = 0
    for (const [a, b, key] of g.edges) {
        const e = road._network.get(key), ka = g.key(a), kb = g.key(b), pair = pairKey(ka, kb), len = e.polyCum.at(-1)
        const inside = len * e.points.filter(p => Math.hypot(p.x - center.x, p.z - center.z) <= radius).length / e.points.length
        const ed = { key, ka, kb, len, inside, loose: false }
        for (const [p, q] of [[ka, kb], [kb, ka]]) { if (!adj.has(p)) adj.set(p, []); adj.get(p).push([q, ed]) }
        total += inside
        if (!inside || len < LOOSE_MIN_M || e.tunnelSpans?.length || e.story || e.mapOpen || paved.has(pair)) continue
        ed.grade = steepest(e)
        if (ed.grade > LOOSE_MAX_GRADE) continue
        const rng = mulberry32(seedFor(road._worldSeed, 'roadsurface', djb2(pair)))
        ed.rank = rng(); ed.surface = rng() < LOOSE_DIRT ? 'dirt' : 'gravel'
        cand.push(ed)
    }
    const joins = (ed, nodes) => {   // does pavement join these nodes without it?
        const seen = new Set([nodes[0]]), open = [nodes[0]]
        while (open.length) for (const [q, f] of adj.get(open.pop())) if (f !== ed && !f.loose && !seen.has(q)) { seen.add(q); open.push(q) }
        return nodes.every(n => seen.has(n))
    }
    const marked = []
    let sum = 0
    cand.sort((p, q) => p.rank - q.rank)
    for (const nodesOf of [(ed) => [ed.ka, ed.kb], () => must]) for (const ed of cand) {
        if (sum >= LOOSE_SHARE * total) break
        if (ed.loose || !joins(ed, nodesOf(ed))) continue
        ed.loose = true; sum += ed.inside
        marked.push({ key: ed.key, surface: ed.surface, len: ed.len, grade: ed.grade })
    }
    road.setSurfaces(marked)
    return { share: total ? sum / total : 0, marked }
}
