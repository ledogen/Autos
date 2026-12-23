// test/unsprung-mass.mjs — DEC-845: the heavy hub is a real one. The chassis body the engine moves is one rigid lump
// that contains the hubs, brakes and axle (params.carrierMass*); suspension.js takes them out of it along the strut.
// Two checks on the real stepPhysics:
//   1. the split moves no weight: same total and same axle loads as with carrierMass 0;
//   2. the ride is the one Newton gives four separate masses: heave + pitch + front and rear hub, integrated finely
//      here from the textbook equations (absolute coordinates, nothing shared with src/), against the game's tire loads.
import * as THREE from 'three'
import { stepPhysics } from '../src/physics.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { makeEngineCtx } from './lib/engine-ctx.mjs'

let failed = 0
const check = (ok, msg) => { console.log(`${ok ? '[PASS]' : '[FAIL]'} ${msg}`); if (!ok) failed++ }
const G = 9.81
const q = (cx, cy, cz, r) => cy < r ? [{ normal: new THREE.Vector3(0, 1, 0), depth: r - cy, contactPoint: new THREE.Vector3(cx, 0, cz) }] : []

/** Settle a parked truck, kick the body (`vy` m/s, `wx` rad/s of pitch), return the axle loads before and for `T` s after. */
async function ride (over, { vy = 0, wx = 0, T = 1, hz = 60 } = {}) {
  // Equal body offsets, so the truck stands level and the linear reference has no tilt to miss (what is
  // left of the gap is mostly the tire's progressive carcass, which the reference does not have).
  const P = { ...RANGER_PARAMS, suspensionBodyOffsetFront: 0, suspensionBodyOffsetRear: 0, ...over, _tireFz: [0, 0, 0, 0], _suspForceAccum: [0, 0, 0, 0],
    _hubNormalXZ: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 })) }
  const eq = computeStaticEquilibrium(P)
  const vs = { position: new THREE.Vector3(0, eq.bodyY, 0), velocity: new THREE.Vector3(), quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0, wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })), wheelOmega: [0, 0, 0, 0], wheelPhase: [0, 0, 0, 0],
    slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0], strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 750, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 } }
  const ctx = await makeEngineCtx(vs, P, { groundFn: () => 0 })
  const axles = () => [P._tireFz[0] + P._tireFz[1], P._tireFz[2] + P._tireFz[3]]
  for (let s = 0; s < 10 * hz; s++) { stepPhysics(vs, P, 1 / hz, q, ctx); vs.wheelOmega.fill(0) }
  const rest = axles(), out = []
  vs.velocity.y += vy; vs.angularVelocity.x += wx
  // The kick is the BODY's: a hub keeps its own speed, so its strut takes the mount's change (z: front −, rear +).
  for (let i = 0; i < 4; i++) vs.strutCompVel[i] -= vy - wx * (i < 2 ? -P.wheelbase * P.weightRear : P.wheelbase * P.weightFront)
  for (let s = 0; s < T * hz; s++) { stepPhysics(vs, P, 1 / hz, q, ctx); out.push(axles()) }
  ctx.dispose()
  return { P, rest, out }
}

/** The reference: a sprung beam on two hubs on two tires. Deviations from rest, y up. */
function reference (P, { vy, wx, T, hz }) {
  const mc = [2 * P.carrierMassFront, 2 * P.carrierMassRear], mu = mc.map((m) => m + 2 * P.wheelMass)
  const z = [-P.wheelbase * P.weightRear, P.wheelbase * P.weightFront]
  // The sprung body: the lump less the carriers. Its mass matrix about the lump's own origin (heave, pitch):
  const M = P.mass - mc[0] - mc[1], S = mc[0] * z[0] + mc[1] * z[1], I = P.inertiaPitch - mc[0] * z[0] ** 2 - mc[1] * z[1] ** 2
  // A point at z rises −z·θ under pitch θ (about +x); taking the carriers out leaves the cross term S.
  const k = [2 * P.suspensionStiffnessFront, 2 * P.suspensionStiffnessRear], c = [2 * P.suspensionDampingFront, 2 * P.suspensionDampingRear]
  const kt = 2 * P.tireStiffness, ct = 2 * P.tireDamping, det = M * I - S * S
  const s = [0, 0, 0, 0, vy, wx, 0, 0]   // y, θ, hub f, hub r, and rates
  const load = () => [0, 1].map((a) => -kt * s[2 + a] - ct * s[6 + a])
  const n = 200, dt = 1 / hz / n, out = []
  for (let i = 0; i < T * hz; i++) {
    const mean = [0, 0]
    for (let j = 0; j < n; j++) {
      const F = load(); let Fy = 0, Tq = 0
      for (let a = 0; a < 2; a++) {
        mean[a] += F[a] / n
        const f = k[a] * (s[2 + a] - (s[0] - z[a] * s[1])) + c[a] * (s[6 + a] - (s[4] - z[a] * s[5]))
        Fy += f; Tq -= z[a] * f
        s[6 + a] += (F[a] - f) / mu[a] * dt
      }
      s[4] += (I * Fy - S * Tq) / det * dt; s[5] += (M * Tq - S * Fy) / det * dt
      for (let b = 0; b < 4; b++) s[b] += s[4 + b] * dt
    }
    out.push(mean)
  }
  return out
}

const stock = await ride({}), lump = await ride({ carrierMassFront: 0, carrierMassRear: 0 })
const kg = (r) => r.rest.map((f) => f / G)
const [a, b] = [kg(stock), kg(lump)]
const total = RANGER_PARAMS.mass + 4 * RANGER_PARAMS.wheelMass
check(Math.abs(a[0] + a[1] - total) < 2, `the tires carry mass + 4 × wheelMass: ${(a[0] + a[1]).toFixed(1)} of ${total} kg`)
check(Math.abs(a[0] - b[0]) < 3 && Math.abs(a[1] - b[1]) < 3, `axle loads as with no carrier mass: ${a.map((x) => x.toFixed(1))} vs ${b.map((x) => x.toFixed(1))} kg`)

for (const [name, kick] of [['heave', { vy: -0.25, wx: 0 }], ['pitch', { vy: 0, wx: 0.2 }]]) {
  const lim = 0.08, o = { ...kick, T: 1, hz: 60 }
  const errOf = (r, ref) => {
    let e = 0, n = 0
    r.out.forEach((f, i) => { for (let x = 0; x < 2; x++) { e += (f[x] - r.rest[x] - ref[i][x]) ** 2; n += ref[i][x] ** 2 } })
    return Math.sqrt(e / n)
  }
  const r = await ride({}, o), ref = reference(r.P, o), err = errOf(r, ref)
  // What the old light wheel would score against the same truth: the check must be able to see the mass at all.
  const light = errOf(await ride({ carrierMassFront: 0, carrierMassRear: 0 }, o), ref)
  check(err < lim && err < 0.7 * light, `${name}: axle loads within ${(err * 100).toFixed(1)} % rms of the separate-mass equations (< ${lim * 100}; an 18 kg wheel is ${(light * 100).toFixed(1)} % off)`)
}
process.exit(failed ? 1 : 0)
