// GATE (FEAT-423, DEC-838): which roads are gravel and dirt. Builds a story region as story entry does (road, POIs, the boss world
// with its trim), marks it (src/road-surface.js) and holds the rule: the share, the grade limit, no bore, no short road, none of the
// story's own roads, no must-reach place's road, and pavement still joins the must-reach places; the same marks a second time and on an adopted copy of the network (the
// Worker's own export); the right surface under a tire on the deck, on a pad and off the road; par reads it.
//   node test/road-surface.mjs [--seeds=a,b,…]    (default: one pinned story seed; a table row prints per seed)
import { RoadSystem } from '../src/road.js'
import { markRoadSurfaces } from '../src/road-surface.js'
import { computePar } from '../src/par.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { LOOSE_MAX_GRADE, LOOSE_SHARE, LOOSE_MIN_M, PAVED_POIS, SURFACES } from '../data/road-surface.js'
import { buildStoryRegion, addBossWorld, STORY_SEEDS } from './lib/story-region.mjs'
import { check, done } from './lib/check.mjs'

const seeds = process.argv.find(a => a.startsWith('--seeds='))?.slice(8).split(',') ?? [STORY_SEEDS[0]]
const rows = []
for (const s of seeds) {
  const reg = buildStoryRegion(s), { seed, C, road, poi } = reg
  addBossWorld(reg)
  const pois = poi.list(), o = { road, pois, center: C, radius: REGION_RADIUS_M }
  const g = road.networkGraph(), rev = road._networkRev, r = markRoadSurfaces(o), loose = new Map(r.marked.map(m => [m.key, m]))
  const edge = (k) => g.edges.find(x => x[2] === k), at = `seed ${s}:`, N = r.marked.length
  check(`${at} the share is ${(r.share * 100).toFixed(1)} %`, r.share > LOOSE_SHARE - 0.03 && r.share < LOOSE_SHARE + 0.03)
  check(`${at} no loose road over the grade limit, short, or with a bore`, r.marked.every(m => m.grade <= LOOSE_MAX_GRADE && m.len >= LOOSE_MIN_M && !road._network.get(m.key).tunnelSpans?.length && !road._network.get(m.key).story))
  const must = pois.filter(q => PAVED_POIS.includes(q.type))
  check(`${at} the ${must.length} must-reach places stand on pavement`, must.length > 0 && must.every(q => !loose.has(road.edgeParData(q.aId, q.bId).key)))
  // The nodes the burger joint's road reaches, over every road and over pavement only.
  const flood = (paved) => {
    const seen = new Set([g.key(must[0].aId)])
    for (let n = 0; n !== seen.size;) {
      n = seen.size
      for (const [a, b, k] of g.edges) if (!paved || !loose.has(k)) { const p = g.key(a), q = g.key(b); if (seen.has(p) !== seen.has(q)) { seen.add(p); seen.add(q) } }
    }
    return seen
  }
  const all = flood(false), pav = flood(true)
  check(`${at} pavement joins the ${must.length} must-reach places (and ${pav.size} of ${all.size} junctions)`, must.every(q => pav.has(g.key(q.aId))))
  check(`${at} the tiles and the far ring are told (the network's rev)`, road._networkRev !== rev)
  check(`${at} the same roads marked again`, JSON.stringify(markRoadSurfaces(o).marked) === JSON.stringify(r.marked))
  // The Worker's seam: export, structured clone, adopt.
  const copy = new RoadSystem(seed, P)
  copy.setRadius(REGION_RADIUS_M); copy.adoptNetwork(structuredClone(road.exportNetwork()))
  check(`${at} an adopted copy carries every mark`, [...road._network].every(([k, v]) => copy._network.get(k)?.surface === v.surface))
  // Under a tire: 1 m right of the line at mid-road, live and on the copy; and 9 m out, off the deck.
  let hit = 0, off = 0, same = 0
  for (const m of r.marked) {
    const e = road._network.get(m.key), i = e.points.length >> 1, p = e.points[i], n = e.points[i + 1], L = Math.hypot(n.x - p.x, n.z - p.z), spot = (d) => [p.x - (n.z - p.z) / L * d, p.z + (n.x - p.x) / L * d]
    if (road.surfaceAt(...spot(1)).id === m.surface) hit++
    if (copy.surfaceAt(...spot(1)).id === m.surface) same++
    if (road.surfaceAt(...spot(9)).id === 'ground') off++
  }
  check(`${at} the deck reads its surface at mid-road (${hit}/${N}, the copy ${same}/${N}), 9 m out the ground (${off}/${N})`, hit === N && same === N && off >= N - 2)
  const pads = [...road._nodeJunctions.values()].filter(n => n.legs?.length > 2)
  const mixed = pads.filter(n => { const k = n.legs.map(l => loose.has(l.runKey)); return k.includes(true) && k.includes(false) })
  check(`${at} the ${mixed.length} pads where a loose road meets pavement are paved`, mixed.length > 0 && mixed.every(n => !road.padSurface(n).loose))
  // Par over the longest loose road, as marked and as if paved.
  const long = r.marked.reduce((a, b) => a.len > b.len ? a : b), q = road.edgeParData(...edge(long.key))
  const T = (surface) => { const cl = Object.create(q.centerline, { surface: { value: surface } }); return computePar([{ centerline: cl, gradeAt: q.gradeAt, s0: 0, s1: cl.length }]).time }
  const asIs = computePar([{ ...q, s0: 0, s1: q.centerline.length }]).time, paved = T(undefined)
  check(`${at} par on its longest loose road (${long.surface}, ${long.len.toFixed(0)} m): ${paved.toFixed(1)} s if paved, ${asIs.toFixed(1)} s as it is`, asIs === T(SURFACES[long.surface]) && asIs > paved)
  const g1 = r.marked.filter(m => m.surface === 'gravel').length
  rows.push({ seed: s, 'share %': +(r.share * 100).toFixed(1), gravel: g1, dirt: N - g1, 'longest m': Math.round(long.len), 'steepest 20 m %': +(100 * Math.max(...r.marked.map(m => m.grade))).toFixed(1), 'must-reach joined by pavement': `${must.filter(q => pav.has(g.key(q.aId))).length}/${must.length}`, 'other places on or past a loose road': `${pois.filter(q => q.aId && q.bId && (loose.has(road.edgeParData(q.aId, q.bId).key) || !pav.has(g.key(q.aId)))).length}/${pois.length - must.length}` })
}
console.table(rows)
done()
