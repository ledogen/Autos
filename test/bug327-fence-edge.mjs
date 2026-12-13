// BUG-327: the Driving AI starts on a road that runs out past the region fence. Seed 1237291175's shop at (−247, 1801):
// its one edge reaches 2374 m from the region centre, past auto-drive's fence (2500 − 150 = 2350 m), and makeRoute used to
// drop it, so the driver said "no road within 40 m" with the truck on the deck. Now the route takes the stretch inside the
// fence and treats the crossing as a dead end. Built the way auto-drive.js builds it (keep, onDeck), facing both ways:
// the route starts within 40 m, every point stays inside the fence, and from the dead end it turns round and drives on.
import { buildRoadRegion } from './lib/story-region.mjs'
import { makeRoute, deckOf } from '../src/autopilot.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { check, done } from './lib/check.mjs'

const { C, road } = buildRoadRegion('1237291175')
const fence = REGION_RADIUS_M - 150, at = { x: -247, z: 1801 }
const keep = (x, z) => Math.hypot(x - C.x, z - C.z) < fence
const edges = () => road._network.values()
const far = (e) => Math.max(...e.points.map(q => Math.hypot(q.x - C.x, q.z - C.z)))
let near = null, nd = Infinity
for (const e of edges()) for (const q of e.points ?? []) { const d = Math.hypot(q.x - at.x, q.z - at.z); if (d < nd) { nd = d; near = e } }
check('the repro holds: the edge at the shop crosses the fence', nd < 5 && far(near) > fence, `nearest ${nd.toFixed(1)} m, reaches ${near && far(near).toFixed(0)} m vs ${fence}`)

let atFence = 0
for (const dir of [{ x: 0, z: 1 }, { x: 0, z: -1 }]) {
  let st = 7; const rng = () => ((st = (st * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const route = makeRoute(edges, rng, { ...at, dir }, { keep, onDeck: deckOf(road, RANGER_PARAMS.roadHalfWidth ?? 5) })
  const d0 = Math.min(Infinity, ...route.path.map(q => Math.hypot(q.x - at.x, q.z - at.z)))
  check(`facing z ${dir.z > 0 ? '+' : '−'}: the route starts within 40 m`, d0 < 40, `${d0} m`)
  // drive it on: extend to each dead end, turn round there, 12 times
  let turns = 0
  for (let i = 0; i < 60 && route.path.length && turns < 12; i++) if (!route.extend()) { route.turnAround(); turns++ }
  const P = route.path, out = P.filter(q => !keep(q.x, q.z)).length, km = (P.at(-1)?.s ?? 0) / 1000
  // a turn-round at the fence: the point before a U-turn within 20 m of it, and the U-turn starts where the truck stopped
  const ut = P.map((q, i) => i).filter(i => P[i].uturn && P[i - 1] && Math.hypot(P[i - 1].x - C.x, P[i - 1].z - C.z) > fence - 20)
  atFence += ut.length
  const step = Math.max(0, ...ut.map(i => Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z)))
  check(`facing z ${dir.z > 0 ? '+' : '−'}: every route point inside the fence`, out === 0, `${out} outside`)
  check(`facing z ${dir.z > 0 ? '+' : '−'}: a fence turn-round comes back from where it stopped`, step < 10, `${step.toFixed(1)} m`)
  check(`facing z ${dir.z > 0 ? '+' : '−'}: it drives on past the shop's road`, km > 1 && route.junctions > 0, `${km.toFixed(2)} km, ${route.junctions} junctions`)
  console.log(`  facing z ${dir.z > 0 ? '+' : '−'}: ${km.toFixed(2)} km, ${route.junctions} junctions, ${turns} turn-rounds, ${ut.length} at the fence`)
}
check('the fence crossing is a dead end it turns round at', atFence > 0, 'no turn-round at the fence')
done()
