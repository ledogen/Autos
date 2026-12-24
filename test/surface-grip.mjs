// GATE (FEAT-423, DEC-838): what a surface does to the tire, the truck, par and the bot. All on synthetic ground, no worldgen.
//   1. the tire: grip per surface and tire, the loose curve's later peak (prints force against slip angle, asphalt and gravel)
//   2. the truck: new asphalt is bit-identical to no surface at all; braking and coasting on gravel and dirt; the stock truck on
//      Old tires climbs the steepest road that can be marked, from a standstill, on both
//   3. par: a road reads longer by what its grip costs
//   4. the bot: round one bend, slower on gravel by the root of the grip
//   node test/surface-grip.mjs
import * as THREE from 'three'
import { stepPhysics } from '../src/physics.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { computeTireForces, optimalSlipAngle, surfaceGrip, tireOn } from '../src/tire.js'
import { DamageModel } from '../src/damage.js'
import { computePar } from '../src/par.js'
import { createAutopilot, makeRoute } from '../src/autopilot.js'
import { RANGER_PARAMS as R } from '../data/ranger.js'
import { PARTS } from '../data/parts.js'
import { SURFACES as S, LOOSE_MAX_GRADE } from '../data/road-surface.js'
import { makeEngineCtx } from './lib/engine-ctx.mjs'
import { check, done } from './lib/check.mjs'

const deg = 180 / Math.PI, near = (a, b, e) => Math.abs(a - b) <= e

// 1. the tire
const Fn = 4000
const force = (surf, a) => {
  const p = tireOn(R, surf), s = Math.min(p.tireRelaxationLength * Math.tan(a), p.tireBreakawaySlip * p.tireSlipVelRef)
  return Math.abs(computeTireForces(0, s, Fn, p, surfaceGrip(R, 0, surf)).Flat)
}
const top = force(null, 0.9)
console.log('  slip angle  asphalt  gravel (÷ new asphalt\'s peak)   each ÷ its own peak')
for (const a of [2, 4, 6, 8, 10, 14, 18, 24, 34, 45]) {
  const f = force(null, a / deg) / top, g = force(S.gravel, a / deg) / top
  console.log(`  ${String(a).padStart(6)}°     ${f.toFixed(3)}    ${g.toFixed(3)}                         ${f.toFixed(2)}  ${(g / S.gravel.grip).toFixed(2)}`)
}
for (const [k, want] of [['new', 1], ['aged', 0.97], ['old', 0.92], ['gravel', 0.85], ['dirt', 0.85]]) check(`peak force on ${k} is ${want} of new asphalt's`, near(force(S[k], 0.9) / top, want, 0.002), (force(S[k], 0.9) / top).toFixed(4))
check('asphalt and no surface keep the vehicle\'s own curve', tireOn(R, null) === R && tireOn(R, S.old) === R)
check('the loose peak is further out', optimalSlipAngle(tireOn(R, S.gravel)) > optimalSlipAngle(R) + 2 / deg, `${optimalSlipAngle(tireOn(R, S.gravel)) * deg} ${optimalSlipAngle(R) * deg}`)
// A tire's params as src/parts.js publishes them on all four corners.
const on = (id) => ({ ...R, _tireLooseGrip: Array(4).fill(PARTS[id].looseGrip / PARTS[id].grip), _tireMuScale: Array(4).fill(PARTS[id].grip) })
const OLD = 'tireOld', STD = 'tireStandard', SPORT = 'tireSport', AT = 'tireOffroad'
const eff = (id, surf) => PARTS[id].grip * surfaceGrip(on(id), 0, surf)
for (const [id, l] of [[OLD, 0.9], [STD, 0.98], [SPORT, 0.9], [AT, 1.15]]) check(`${id}: ${l} on loose ground, ${PARTS[id].grip} on asphalt`, near(eff(id, S.gravel), 0.85 * l, 1e-9) && near(eff(id, S.ground), l, 1e-9) && near(eff(id, S.new), PARTS[id].grip, 1e-9))
// DEC-880: worn tires, through the damage model's own publish.
for (const id of [OLD, STD, SPORT]) {
  const mu = (c, k) => { const P = { ...on(id), _tireGrip: Array(4).fill(PARTS[id].grip) }, d = new DamageModel(); d.set('tireFL', c); d.publish(P); return 0.8 * P._tireMuScale[0] * surfaceGrip(P, 0, S[k]) }
  const cs = Array.from({ length: 21 }, (_, i) => i / 20)
  check(`${id}: gravel is never under dirt nor over new asphalt, new to bald`, cs.every(c => mu(c, 'gravel') >= mu(c, 'dirt') && mu(c, 'gravel') <= mu(c, 'new') * 1.006))
  check(`${id}: bald on gravel ${mu(0, 'gravel').toFixed(3)}, at 10 % ${mu(0.1, 'gravel').toFixed(3)}: still a loose road, not ice`, mu(0, 'gravel') > 0.39 && mu(0.1, 'gravel') > 0.46)
  check(`${id}: pavement and off the road wear as they did`, near(mu(0, 'new'), 0.55 * mu(1, 'new'), 1e-9) && near(mu(0, 'ground'), 0.55 * mu(1, 'ground'), 1e-9))
}

// 2. the truck, up a slope of `g` (forward is −z). Wheels only: the chassis has no ground under it.
async function ride (surface, { g = 0, v0 = 0, T = 8, thr = 0, brk = 0, P: over = R, until = () => false } = {}) {
  const P = { ...over, _tireFz: [0, 0, 0, 0], _suspForceAccum: [0, 0, 0, 0], _hubNormalXZ: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 })) }
  const eq = computeStaticEquilibrium(P), V = THREE.Vector3, h = (z) => -g * z, n = new V(0, 1, g).normalize(), gear = v0 > 15 ? 3 : v0 && !brk ? 0 : 1
  const vs = {
    position: new V(0, eq.bodyY + 0.02, 0), velocity: new V(0, g * v0, -v0), quaternion: new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), n), angularVelocity: new V(),
    steerAngle: 0, throttle: thr, brake: brk, smoothThrottle: thr, smoothBrake: brk, wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })), wheelOmega: Array(4).fill(v0 / P.wheelRadius), wheelPhase: [0, 0, 0, 0],
    slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0], strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 1500, gear, shiftTimer: 0, activeGear: gear, SR: 0, TR: 2 },
  }
  const ctx = await makeEngineCtx(vs, P, { groundFn: () => -50, extent: 200, cell: 50 })
  const q = (x, y, z, r) => {
    const d = r - (y - h(z)) * n.y
    return d > 0 ? [{ normal: n.clone(), depth: d, contactPoint: new V(x, y, z).addScaledVector(n, d - r), ...(surface && { surface }) }] : []
  }
  let t = 0
  for (; t < T && !until(vs); t += 1 / 60) stepPhysics(vs, P, 1 / 60, q, ctx)
  ctx.dispose()
  return { v: -vs.velocity.z, m: -vs.position.z, t }
}
{
  const o = { T: 5, thr: 0.8 }, a = await ride(null, o), b = await ride(S.new, o)
  check('new asphalt drives bit for bit as no surface', a.v === b.v && a.m === b.m && a.v > 5, `${a.v} ${b.v}`)
  const stop = async (surf, P) => (await ride(surf, { v0: 20, T: 12, brk: 1, P, until: (v) => v.velocity.z > -0.3 })).m
  const asph = await stop(S.new, on(STD)), grav = await stop(S.gravel, on(STD)), gAT = await stop(S.gravel, on(AT))
  console.log(`  72 km/h to rest: new asphalt ${asph.toFixed(1)} m, gravel ${grav.toFixed(1)} m (Standard), ${gAT.toFixed(1)} m (All-terrain)`)
  // Gravel holds μ 0.8 × 0.85 × 0.98 = 0.666 plus 0.025 rolling and a little drag; the rear brakes stop just short of that, and further short on asphalt.
  const dg = 20 * 20 / 2 / grav / 9.81
  check(`a full stop on gravel pulls its μ (${dg.toFixed(3)} g for 0.666 + 0.025)`, dg > 0.65 && dg < 0.7 && grav > 1.05 * asph)
  check('All-terrain tires shorten it by about 0.98 / 1.15', near(gAT / grav, 0.98 / 1.15, 0.06), (gAT / grav).toFixed(3))
  const coast = async (surf) => { const r = await ride(surf, { v0: 8, T: 3 }); return (8 - r.v) / r.t / 9.81 }
  const c0 = await coast(S.new), cg = await coast(S.gravel), cd = await coast(S.dirt)
  check(`rolling resistance over asphalt's: gravel + ${(cg - c0).toFixed(4)} g, dirt + ${(cd - c0).toFixed(4)} g (0.010, 0.020)`, near(cg - c0, 0.010, 0.002) && near(cd - c0, 0.020, 0.003))
  for (const k of ['gravel', 'dirt']) {
    const r = await ride(S[k], { g: LOOSE_MAX_GRADE, T: 10, thr: 1, P: on(OLD) })
    check(`the stock truck on Old tires climbs ${LOOSE_MAX_GRADE * 100} % ${k} from a standstill (${(r.v * 3.6).toFixed(0)} km/h after 10 s, ${r.m.toFixed(0)} m)`, r.v > 3 && r.m > 15)
  }
}

// 3. par: 1.2 km of R 40 m bend, whole or with its middle third loose.
{
  const road = (L, surface) => ({ centerline: { length: L, curvatureAt: () => 1 / 40, tangentAt: () => ({ x: 1, z: 0 }), surface }, gradeAt: () => 0, s0: 0, s1: L })
  const T = (s) => computePar([road(1200, s)]).time, t0 = T(), tg = T(S.gravel), td = T(S.dirt)
  console.log(`  par, 1.2 km at R 40 m: asphalt ${t0.toFixed(1)} s, dirt ${td.toFixed(1)} s, gravel ${tg.toFixed(1)} s`)
  check('a bend\'s par grows as 1 / √grip', near(tg / t0, 1 / Math.sqrt(0.85), 0.02) && near(td / t0, 1 / Math.sqrt(0.85), 0.02), `${(tg / t0).toFixed(3)} ${(td / t0).toFixed(3)}`)
  const mid = (s) => computePar([road(400), road(400, s), road(400)]).time
  check('a third of it gravel costs about a third of that', near((mid(S.gravel) - mid()) / (tg - t0), 1 / 3, 0.06), ((mid(S.gravel) - mid()) / (tg - t0)).toFixed(3))
}

// 4. the bot on a 60 m ring, a point mass held on the line: it only has to pick a speed.
{
  const Rm = 60, ring = [0, 1, 2, 3].map(k => ({ points: Array.from({ length: 33 }, (_, i) => { const a = (k + i / 32) * Math.PI / 2; return { x: Rm * Math.cos(a), y: 0, z: Rm * Math.sin(a) } }) }))
  const lap = (surf) => {
    let s = 1
    const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), from = { x: Rm, z: 0, dir: { x: 0, z: 1 } }
    const car = { wheelbase: 2.85, maxSteerAngle: 0.52, speedSteerRef: 15, frictionCoeff: 0.8, pacejkaD: 1, roadHalfWidth: 5 }
    const ap = createAutopilot({ car, route: makeRoute(ring, rng, from), surfaceAt: () => surf })
    ap.locate(from)
    let a = 0, v = 0, sum = 0, n = 0
    for (let t = 0; t < 40; t += 1 / 60) {
      const h = Math.PI - a, x = Rm * Math.cos(a), z = Rm * Math.sin(a)
      const c = ap.step({ position: { x, y: 0, z }, velocity: { x: -Math.sin(h) * v, y: 0, z: -Math.cos(h) * v }, quaternion: { x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) } }, 1 / 60)
      v = Math.max(0, v + (4 * c.throttle - 7 * c.brake) / 60); a += v / Rm / 60
      if (t > 20) { sum += v; n++ }
    }
    return sum / n
  }
  const v0 = lap(null), vg = lap(S.gravel)
  check(`the bot rounds a 60 m bend at ${(vg * 3.6).toFixed(0)} km/h on gravel, ${(v0 * 3.6).toFixed(0)} on asphalt (√0.85 = 0.92)`, near(vg / v0, Math.sqrt(0.85), 0.05), (vg / v0).toFixed(3))
}
done()
