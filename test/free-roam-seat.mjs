// GATE (run-all): node test/free-roam-seat.mjs
//
// BUG-141 (owner, 2026-11-07: "it can still spawn you facing the end of a spur with nowhere to go … it should always
// spawn you on relatively level ground and not right at the end of the spur. Relatively level is like under a 20%
// grade"). Free roam seats the truck with RoadSystem.freeRoamSeat, from the spawn decision's road point. On four
// random seeds from the 100-seed census (wip/bug-141), one per rule today's spawn broke plus one it did not:
//
//   rules   the seat is at least 150 m from a dead end (walking through bends), and not facing the short way to a dead
//           end (the seat's tangent is the way the nose points: main.js seats it so);
//   grade   BUG-328 (owner 12-11: "no player ever spawns facing up a super steep hill"): every 8 m chord of deck from the
//           seat through the 50 m ahead of the nose is under 20 % (the seat prefers 10 %, reported);
//   bore    BUG-328 ("I also don't like spawning in tunnels"): the seat is in no bore, nor within 40 m of a portal;
//   stays   the seat is on a road of the streamed network, within 600 m of the spawn point (it may change runs);
//   clean   where the spawn broke no rule (seat and 50 m ahead under 10 %), the seat does not move it (< 1 m).
//
// Seeds: BUG-141's three from its 100-seed census (wip/bug-141) and BUG-328's from its census (ticket Log): seated in a
// bore, in a bore on a 20 % pitch, a 24 % pitch ahead of a 7 % seat; the clean one is from the BUG-328 census.
//
// The spawn DECISION itself (the story region's center, BUG-121) is world-determinism's, and unchanged.

import { spawnDecision } from './lib/spawn-decision.mjs'
import { RANGER_PARAMS as P } from '../data/ranger.js'

const SEEDS = [
  ['1536055470', 'right at a spur\'s dead end'],
  ['1016364815', 'on a 25 % grade'],
  ['2009835975', 'facing a dead end 1.1 km down a spur'],
  ['455381061', 'seated 160 m inside a bore'],
  ['321221343', 'in a bore on a 20 % pitch'],
  ['64659595', 'a 24 % pitch 40 m ahead'],
  ['804438396', 'clean'],
]
let fails = 0
const check = (label, ok, detail = '') => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${detail ? '  ' + detail : ''}`); if (!ok) fails++ }

for (const [seed, what] of SEEDS) {
  const d = spawnDecision(seed, P)
  if (!d.onRoad) { check(`seed ${seed}: spawns on a road`, false); continue }
  const road = d.road, s = road.freeRoamSeat(d.near)
  if (!s) { check(`seed ${seed}: a seat`, false); continue }
  // the run under the seat (searched here, not taken from the seat), its arc there, and the road each way from it
  let best = { d: Infinity }
  for (const [key, e] of road._network) {
    if (!e.points || e.points.length < 2) continue
    for (let i = 1; i < e.points.length; i++) {
      const a = e.points[i - 1], b = e.points[i], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((s.point.x - a.x) * ex + (s.point.z - a.z) * ez) / l2)) : 0
      const dd = Math.hypot(s.point.x - a.x - t * ex, s.point.z - a.z - t * ez)
      if (dd < best.d) best = { d: dd, key, e, s: e.polyCum[i - 1] + t * (e.polyCum[i] - e.polyCum[i - 1]), tx: ex, tz: ez }
    }
  }
  const { e, key } = best, C = e.polyCum, L = C[C.length - 1]
  const toA = best.s + road._deadEndReach(key, true), toB = L - best.s + road._deadEndReach(key, false)
  const fwdB = s.tangent.x * best.tx + s.tangent.z * best.tz > 0, ahead = fwdB ? toB : toA, behind = fwdB ? toA : toB
  // deck height along the run, and the steepest 8 m chord from the seat (±4 m) through 50 m ahead of the nose
  const at = (c) => {
    c = Math.max(0, Math.min(L, c)); let i = 1
    while (i < C.length - 1 && C[i] < c) i++
    const t = (c - C[i - 1]) / ((C[i] - C[i - 1]) || 1), a = e.points[i - 1], b = e.points[i]
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }
  }
  const chord = (u, v) => { const a = at(u), b = at(v); return Math.abs(b.y - a.y) / Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z)) }
  const dir = fwdB ? 1 : -1
  let steep = chord(best.s - 4, best.s + 4), aheadOnRun = true
  for (let u = 0; u < 50; u += 8) {
    const v = best.s + dir * Math.min(50, u + 8)
    if (v < 0 || v > L) { aheadOnRun = false; break }
    steep = Math.max(steep, chord(best.s + dir * u, v))
  }
  let portal = Infinity, inBore = !!road.boreSpanAt(key, best.s)
  for (const sp of e.tunnelSpans ?? []) portal = Math.min(portal, Math.abs(best.s - sp.s0), Math.abs(best.s - sp.s1))
  const moved = Math.hypot(s.point.x - d.x, s.point.z - d.z)
  console.log(`seed ${seed} (${what}): seat ${moved.toFixed(0)} m from the spawn${key === d.near.runKey ? '' : ' on another run'}, `
    + `steepest chord ${(steep * 100).toFixed(1)} % (the seat's own ${(s.grade * 100).toFixed(1)} %), `
    + `portal ${isFinite(portal) ? portal.toFixed(0) + ' m' : 'none'}, `
    + `dead end ${isFinite(Math.min(toA, toB)) ? Math.min(toA, toB).toFixed(0) + ' m' : 'none'}, ahead ${isFinite(ahead) ? ahead.toFixed(0) + ' m' : 'a junction'}`)
  check(`seed ${seed}: every 8 m chord through 50 m ahead under 20 %`, steep < 0.2 && aheadOnRun, aheadOnRun ? '' : 'the run ends inside 50 m ahead')
  check(`seed ${seed}: in no bore, 40 m from any portal`, !inBore && portal >= 40)
  check(`seed ${seed}: at least 150 m from a dead end`, Math.min(toA, toB) >= 150)
  check(`seed ${seed}: not facing the short way to a dead end`, !(ahead < behind))
  check(`seed ${seed}: on a road within 600 m`, best.d < 0.5 && moved <= 600, `${best.d.toFixed(2)} m off the run, ${moved.toFixed(0)} m moved`)
  if (what === 'clean') check(`seed ${seed}: a clean spawn does not move`, moved < 1)
}
console.log(fails ? `\n${fails} CHECK(S) FAILED` : '\nALL FREE-ROAM-SEAT CHECKS PASSED')
process.exit(fails ? 1 : 0)
