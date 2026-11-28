// test/tire-size.mjs — FEAT-330 gate (DEC-506): the all-terrain tire is taller, per corner, live on a swap.
//
// The radius is published by the real parts path (src/parts.js fit → params._wheelRadius) and driven by the real
// stepPhysics on flat ground (test/lib/flat-drive.mjs). The strut mount stays the chassis' (data/ranger.js
// wheelRadius), so a taller tire lifts the truck by its own extra radius and turns slower at the same road speed:
//   §1 the parts path: stock tires publish no size, an all-terrain corner publishes 0.394 m on that corner only
//   §2 at rest, swapped live from stock to four all-terrains: the body rises ~26 mm (0.394 − 0.368)
//   §3 coasting at 15 m/s: the undriven fronts turn ~6.6 % slower per m/s (0.368 / 0.394)
//   §4 a mixed fit (one all-terrain corner) drives, steers and brakes with every state finite

import { drive } from './lib/flat-drive.mjs'
import { RANGER_PARAMS } from '../data/ranger.js'
import { PARTS } from '../data/parts.js'
import { PartsSystem } from '../src/parts.js'
import { DamageModel } from '../src/damage.js'

let fails = 0
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++ }

const R0 = RANGER_PARAMS.wheelRadius, RAT = PARTS.tireOffroad.radius
const radii = (fits) => {
  const params = { ...RANGER_PARAMS }
  const parts = new PartsSystem({ params, damage: new DamageModel({ params }), onChange () {} })
  parts.start()
  for (const [id, socket] of fits) parts.fit(id, null, socket)
  return params._wheelRadius.slice()
}

// §1
const stock = radii([]), allAT = radii(['tireFL', 'tireFR', 'tireRL', 'tireRR'].map(s => ['tireOffroad', s]))
const oneAT = radii([['tireOffroad', 'tireRL']])
check(stock.every(r => r === null), `stock tires publish no size: [${stock}]`)
check(allAT.every(r => r === RAT) && RAT === 0.394, `four all-terrains publish ${RAT} m each: [${allAT}]`)
check(oneAT.join() === [null, null, RAT, null].join(), `one on RL publishes on RL only: [${oneAT}]`)

// §2 — live swap at rest
let yStock = null, t = 0
const rest = await drive({ input: () => ({}), tMax: 6, onStep: (vs, P, dt) => {
  t += dt
  if (yStock === null && t >= 2.5) { yStock = vs.position.y; P._wheelRadius = allAT }
} })
const lift = rest.state[1] - yStock
check(Math.abs(lift - (RAT - R0)) < 0.003, `swapped to all-terrains at rest, the body rises ${(lift * 1000).toFixed(1)} mm (want ${((RAT - R0) * 1000).toFixed(0)} ± 3)`)

// §3 — equal road speed, wheel speed
const coast = async (r) => {
  const out = await drive({ v0: 15, extra: { _wheelRadius: r }, input: () => ({}), tMax: 2 })
  return 0.5 * (Math.abs(out.state[3]) + Math.abs(out.state[4])) / out.speed   // front ω per m/s
}
const kStock = await coast(stock), kAT = await coast(allAT)
const ratio = kAT / kStock
check(Math.abs(ratio - R0 / RAT) < 0.005, `at equal road speed the all-terrains turn ${((1 - ratio) * 100).toFixed(2)} % slower (want ${((1 - R0 / RAT) * 100).toFixed(2)})`)

// §4 — mixed fit
const mixed = await drive({ v0: 10, extra: { _wheelRadius: oneAT },
  input: (t) => t < 3 ? { throttle: 0.6, steer: 0.15 } : { brake: 1 }, tMax: 5 })
check(mixed.state.every(Number.isFinite) && mixed.trace.every(row => row.every(Number.isFinite)),
  `a mixed fit (RL all-terrain) drives, steers and brakes with every state finite (end speed ${mixed.speed.toFixed(2)} m/s)`)

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
