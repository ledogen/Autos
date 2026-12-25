// test/boss-exit.mjs — BUG-341 gate: the opened exit joins the roads the player can drive on (boss-slide.js leadsIn).
// 5 of 300 random seeds (3816589533, 2768442743, 2067170683, 3887631445, 1993968287) opened an exit into a stranded pocket:
// it reached in to 1902 m, under the 2200 m the old test asked for, and joined nothing, so no road led to the camp. The same
// shapes here as a hand-made network, so the gate costs nothing; the five seeds themselves: node test/world-sweep.mjs --seed=<s>.
// Run: node test/boss-exit.mjs
import { leadsIn } from '../src/boss-slide.js'

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const N = { m1: [0, 2000], m2: [500, 2300], wIn: [900, 1950], wOut: [1000, 2450], wOut2: [600, 2480], p1: [-900, 1700], p2: [-1000, 2250], x: [-1100, 2600] }
const id = (k) => [k, 0, 0], P = (k) => ({ x: N[k][0], z: N[k][1] })
const C = { x: 0, z: 0 }, IN = 2200, main = new Set([id('m1').join(','), id('m2').join(',')])
// the main piece (m1–m2) and a pocket that reaches in to 1924 m (p1–p2), plus the case's own roads
const world = (...edges) => ({ _network: new Map([['m1', 'm2'], ['p1', 'p2'], ...edges].map(([a, b]) => [`${a}:${b}`, { cellA: id(a), cellB: id(b), points: [P(a), P(b)] }])) })

ok(leadsIn(world(['m2', 'x']), 'm2:x', C, IN, main), 'an exit off the main piece leads in')
ok(!leadsIn(world(['p2', 'x']), 'p2:x', C, IN, main), 'an exit off a stranded pocket does not')
ok(leadsIn(world(['p2', 'x']), 'p2:x', C, IN), '(the old test, with no piece list, let it through)')
ok(!leadsIn(world(['p1', 'x']), 'p1:x', C, IN, main), 'nor one that starts at the pocket\'s deep node')
ok(leadsIn(world(['wOut', 'x'], ['wOut2', 'wOut'], ['m2', 'wOut2']), 'wOut:x', C, IN, main), 'an exit that joins the main piece over roads past the wall does (the way out exempts them)')
ok(!leadsIn(world(['wOut', 'x'], ['wIn', 'wOut'], ['wIn', 'wOut2'], ['m2', 'wOut2']), 'wOut:x', C, IN, main), 'one that joins it only through a pocket and back out over the wall does not (the edge fade closes that road)')
process.exit(fail)
