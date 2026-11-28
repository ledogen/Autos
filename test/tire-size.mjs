// test/tire-size.mjs — FEAT-330 gate (DEC-506): the all-terrain tire is taller, per corner, live on a swap.
// FEAT-333 (DEC-521): and heavier — each corner's unsprung mass and spin inertia follow its fitted tire and wheel.
//
// The radius is published by the real parts path (src/parts.js fit → params._wheelRadius) and driven by the real
// stepPhysics on flat ground (test/lib/flat-drive.mjs). The strut mount stays the chassis' (data/ranger.js
// wheelRadius), so a taller tire lifts the truck by its own extra radius and turns slower at the same road speed:
//   §1 the parts path: stock tires publish no size, an all-terrain corner publishes 0.394 m on that corner only
//   §2 at rest, swapped live from stock to four all-terrains: the body rises ~26 mm (0.394 − 0.368)
//   §3 coasting at 15 m/s: the undriven fronts turn ~6.6 % slower per m/s (0.368 / 0.394)
//   §4 a mixed fit (one all-terrain corner) drives, steers and brakes with every state finite
//   §5 FEAT-333 the parts path: stock publishes no mass or inertia; an all-terrain corner 20.4 kg (18 + 14.4 − 12) and
//      κ²·m·r² + the wheel's share (src/parts.js cornerMassInertia); a save (snapshot → restore) brings them back
//   §6 the mass reaches the ground: at rest on heavier corners the four tires carry 4 · 2.4 kg · g more
//   §7 the inertia reaches the wheel: a front wheel spun up on a hoist and braked at a fixed pedal loses ω in the
//      ratio of the inertias (Δω = T·t / I)

import { drive } from './lib/flat-drive.mjs'
import { RANGER_PARAMS } from '../data/ranger.js'
import { PARTS } from '../data/parts.js'
import { PartsSystem, TIRE_GYRATION } from '../src/parts.js'
import { DamageModel } from '../src/damage.js'

let fails = 0
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++ }

const R0 = RANGER_PARAMS.wheelRadius, RAT = PARTS.tireOffroad.radius
const fitted = (fits) => {
  const params = { ...RANGER_PARAMS }
  const parts = new PartsSystem({ params, damage: new DamageModel({ params }), onChange () {} })
  parts.start()
  for (const [id, socket] of fits) parts.fit(id, null, socket)
  return { params, parts }
}
const radii = (fits) => fitted(fits).params._wheelRadius.slice()
const pub = ({ params: p }) => ({ _wheelRadius: p._wheelRadius.slice(), _wheelMass: p._wheelMass.slice(), _wheelInertia: p._wheelInertia.slice() })
const AT4 = ['tireFL', 'tireFR', 'tireRL', 'tireRR'].map(s => ['tireOffroad', s])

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
  if (yStock === null && t >= 2.5) { yStock = vs.position.y; Object.assign(P, pub(fitted(AT4))) }   // FEAT-333: mass and inertia too (the cores re-weigh)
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

// §5 — FEAT-333 mass and inertia off the parts path
const fStock = pub(fitted([])), fAT = pub(fitted(AT4)), fMixed = pub(fitted([['tireOffroad', 'tireRL'], ['tireSport', 'tireFR']]))
const k2 = TIRE_GYRATION ** 2, I0 = RANGER_PARAMS.wheelInertia, M0 = RANGER_PARAMS.wheelMass
const wheelI = I0 - k2 * PARTS.tireStandard.massKg * R0 * R0   // the stock wheel's share
const mAT = M0 + PARTS.tireOffroad.massKg - PARTS.tireStandard.massKg, iAT = k2 * PARTS.tireOffroad.massKg * RAT * RAT + wheelI
check(fStock._wheelMass.every(m => m === null) && fStock._wheelInertia.every(m => m === null), 'stock tires and wheels publish no mass or inertia')
check(fAT._wheelMass.every(m => Math.abs(m - 20.4) < 1e-9) && fAT._wheelInertia.every(I => Math.abs(I - iAT) < 1e-12),
  `four all-terrains: ${fAT._wheelMass[0].toFixed(1)} kg and ${fAT._wheelInertia[0].toFixed(3)} kg·m² a corner (+${((iAT / I0 - 1) * 100).toFixed(1)} % on ${I0})`)
const iSport = k2 * PARTS.tireSport.massKg * R0 * R0 + wheelI
check(fMixed._wheelMass.join() === [null, M0 - 0.5, mAT, null].join() && Math.abs(fMixed._wheelInertia[1] - iSport) < 1e-12 && fMixed._wheelInertia[2] === fAT._wheelInertia[2],
  `mixed (FR sport, RL all-terrain): [${fMixed._wheelMass}] kg, [${fMixed._wheelInertia.map(I => I?.toFixed(3) ?? null)}] kg·m²`)
{
  const f = fitted(AT4), snap = f.parts.snapshot()
  for (const [, s] of AT4) f.parts.fit('tireStandard', null, s)
  const back = pub(f), stockAgain = back._wheelMass.every(m => m === null)
  f.parts.restore(snap)
  check(stockAgain && JSON.stringify(pub(f)) === JSON.stringify(fAT), 'swapped back to stock publishes nothing; restoring the save brings the all-terrain mass and inertia back')
}

// §6 — the mass on the ground (stock size, so only the mass differs)
const restFz = async (extra) => {
  let fz = 0
  await drive({ input: () => ({}), tMax: 3, extra, onStep: (vs, P) => { fz = P._tireFz.reduce((a, b) => a + b, 0) } })
  return fz
}
const fz0 = await restFz({}), fz1 = await restFz({ _wheelMass: fAT._wheelMass })
const wantFz = 4 * (mAT - M0) * 9.81
check(Math.abs(fz1 - fz0 - wantFz) < 0.05 * wantFz, `at rest the heavier corners put ${(fz1 - fz0).toFixed(1)} N more on the tires (want ${wantFz.toFixed(1)})`)

// §7 — the spin inertia: front wheels spun to 40 rad/s on a hoist (body held 1 m up, rolling at 5 m/s so the service
// brake acts), braked at 0.25 pedal for 6 steps
const spinDown = async (extra) => {
  let n = 0, w0 = 0, w1 = 0
  const hoist = (vs) => { vs.position.y = 2; vs.velocity.set(0, 0, -5); vs.angularVelocity.set(0, 0, 0); vs.quaternion.identity() }
  await drive({ v0: 5, extra, tMax: 0.5, input: () => ({ brake: n >= 2 ? 0.25 : 0 }), onStep: (vs) => {
    hoist(vs); n++
    if (n === 2) { vs.wheelOmega[0] = 40; w0 = 40 }
    if (n === 8) w1 = vs.wheelOmega[0]
  } })
  return w0 - w1
}
const dw0 = await spinDown({}), dwAT = await spinDown({ _wheelRadius: fAT._wheelRadius, _wheelMass: fAT._wheelMass, _wheelInertia: fAT._wheelInertia })
check(dw0 > 5 && dwAT > 0 && Math.abs(dw0 / dwAT - iAT / I0) < 0.005,
  `braked on the hoist the all-terrain loses ${dwAT.toFixed(2)} rad/s to stock's ${dw0.toFixed(2)}: ratio ${(dw0 / dwAT).toFixed(4)} (want I ratio ${(iAT / I0).toFixed(4)})`)

// §8 — a mixed mass/inertia fit drives finite
const mixedMI = await drive({ v0: 10, extra: fMixed, input: (t) => t < 3 ? { throttle: 0.6, steer: 0.15 } : { brake: 1 }, tMax: 5 })
check(mixedMI.state.every(Number.isFinite) && mixedMI.trace.every(row => row.every(Number.isFinite)),
  `a mixed mass and inertia fit drives, steers and brakes with every state finite (end speed ${mixedMI.speed.toFixed(2)} m/s)`)

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS')
process.exit(fails ? 1 : 0)
