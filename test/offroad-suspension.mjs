// test/offroad-suspension.mjs — FEAT-331 measurement: the off-road springs and shocks, alone, together and with the
// lift kit, against stock. Rainy-day script, NOT a gate (no assertions: it prints the table the numbers were chosen on).
//
// The truck is fitted through the real PartsSystem (so src/parts.js _rideHeight lays the geometry), then driven
// straight on test/fingerprint-physics.mjs's bumpy ground — cross-axle bumps at 4–9 m wavelengths, scaled by A —
// in four scenes: A=1 at 14 m/s, A=1.6 at 10 m/s, a crawl over A=2.2 at 5 m/s, and a 0.6 m drop onto A=1 at 10 m/s. Unladen, and with a
// 300 kg bed load (mass + CG shift onto the rear axle; the inertia and CG height stay the empty truck's — an
// approximation). Per config it reports, summed or maxed over the four scenes:
//   peak / RMS body vertical acceleration (g), bump and droop used against what is there at rest (mm),
//   bottoming (strut onto its bump stop) and topping (onto its droop stop) events, tire-load variation
//   (std / mean of Fz over the four corners) and the share of corner-steps with the tire unloaded (Fz < 100 N).
//
//   node test/offroad-suspension.mjs [--k=28000] [--free=0.02,0.016] [--droop=0.05] [--c=3200,3700]
//   (overrides the off-road parts' rate, spring free length front,rear, shock droop and valving, for tuning)
import * as THREE from 'three'
import { stepPhysics } from '../src/physics.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { PARTS } from '../data/parts.js'
import { PartsSystem } from '../src/parts.js'
import { DamageModel } from '../src/damage.js'
import { makeEngineCtx } from './lib/engine-ctx.mjs'

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1]
const pair = (s) => s && s.split(',').map(Number)
if (arg('k')) PARTS.springsOffroad.patch.suspensionStiffnessFront = PARTS.springsOffroad.patch.suspensionStiffnessRear = +arg('k')
if (arg('free')) { const [f, r = f] = pair(arg('free')); PARTS.springsOffroad.freeLength = { Front: f, Rear: r } }
if (arg('droop')) { const [f, r = f] = pair(arg('droop')); PARTS.dampersOffroad.droop = { Front: f, Rear: r } }
if (arg('c')) { const [f, r = f] = pair(arg('c')); Object.assign(PARTS.dampersOffroad.patch, { suspensionDampingFront: f, suspensionDampingRear: r }) }

const DT = 1 / 60, G = 9.81
const CONFIGS = {
  'stock':                [],
  'off-road springs':     ['springsOffroad'],
  'off-road shocks':      ['dampersOffroad'],
  'off-road pair':        ['springsOffroad', 'dampersOffroad'],
  'lift kit':             ['liftKit'],
  'pair + lift':          ['springsOffroad', 'dampersOffroad', 'liftKit'],
}
const SCENES = [{ A: 1, v: 14, drop: 0 }, { A: 1.6, v: 10, drop: 0 }, { A: 2.2, v: 5, drop: 0 }, { A: 1, v: 10, drop: 0.6 }]

function params (ids, loadKg) {
  const P = { ...RANGER_PARAMS }
  const parts = new PartsSystem({ params: P, damage: new DamageModel({ params: P }) })
  parts.start()
  for (const id of ids) for (const s of PARTS[id].slot === 'springs' || PARTS[id].slot === 'dampers'
    ? [PARTS[id].slot + 'Front', PARTS[id].slot + 'Rear'] : [PARTS[id].slot]) parts.fit(id, null, s)
  if (loadKg) {   // bed centre 1.52 m behind the CG, rear axle 1.5675 m: 98 % of it on the rear axle
    const front = P.mass * P.weightFront + loadKg * (1 - (1.52 + P.wheelbase * P.weightRear) / P.wheelbase)
    P.mass += loadKg; P.weightFront = front / P.mass; P.weightRear = 1 - P.weightFront
  }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  return P
}

async function scene (P, { A, v, drop }) {
  const ground = (x, z) => A * (0.12 * Math.sin(0.9 * x) * Math.cos(0.7 * z) + 0.06 * Math.sin(2.3 * x + 1.1 * z)) + 0.02 * x
  const groundNormal = (x, z) => {
    const dx = A * (0.108 * Math.cos(0.9 * x) * Math.cos(0.7 * z) + 0.138 * Math.cos(2.3 * x + 1.1 * z)) + 0.02
    const dz = A * (-0.084 * Math.sin(0.9 * x) * Math.sin(0.7 * z) + 0.066 * Math.cos(2.3 * x + 1.1 * z))
    return new THREE.Vector3(-dx, 1, -dz).normalize()
  }
  const queryContacts = (cx, cy, cz, r) => {
    const h = ground(cx, cz), gd = h + r - cy
    return gd > 0 ? [{ normal: groundNormal(cx, cz), depth: gd, contactPoint: new THREE.Vector3(cx, h, cz) }] : []
  }
  const eq = computeStaticEquilibrium(P)
  const vs = {
    position: new THREE.Vector3(0, eq.bodyY + ground(0, 0) + 0.05 + drop, 0), velocity: new THREE.Vector3(0, 0, -v),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0, wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [0, 1, 2, 3].map(() => v / P.wheelRadius), wheelPhase: [0, 0, 0, 0], slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 2500, gear: 2, shiftTimer: 0, activeGear: 2, SR: 0, TR: 1 },
  }
  const ctx = await makeEngineCtx(vs, P, { groundFn: ground, extent: 256, cell: 1 })
  const rest = eq.strutComp, travel = [0, 1, 2, 3].map(i => P['suspensionTravel' + (i < 2 ? 'Front' : 'Rear')])
  const m = { aPk: 0, aSq: 0, n: 0, bump: [0, 0], droop: [0, 0], bottom: 0, top: 0, fz: [], unloaded: 0 }
  const onBump = [false, false, false, false], onDroop = [false, false, false, false]
  const fwd = new THREE.Vector3()
  let vyPrev = vs.velocity.y
  for (let s = 1; s <= 600; s++) {
    fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
    const speed = -vs.velocity.z
    const st = Math.max(-0.2, Math.min(0.2, 0.6 * fwd.x + 0.08 * vs.position.x))   // hold the line x = 0
    vs.throttle = vs.smoothThrottle = Math.max(0, Math.min(1, 0.5 * (v - speed)))
    vs.brake = vs.smoothBrake = speed > v + 1 ? 0.3 : 0
    vs.steerAngle = st; vs.wheelSteerAngles = [st, st, 0, 0]
    stepPhysics(vs, P, DT, queryContacts, ctx)
    const a = (vs.velocity.y - vyPrev) / DT + G; vyPrev = vs.velocity.y
    if (s < 6) continue   // the first 0.1 s: the spawn settling (it spawns at its static equilibrium)
    m.aPk = Math.max(m.aPk, Math.abs(a - G)); m.aSq += (a - G) ** 2; m.n++
    for (let i = 0; i < 4; i++) {
      const ax = i < 2 ? 0 : 1, sc = vs.strutComp[i]
      m.bump[ax] = Math.max(m.bump[ax], sc - rest[i]); m.droop[ax] = Math.max(m.droop[ax], rest[i] - sc)
      if (sc > travel[i] && !onBump[i]) m.bottom++
      if (sc < 0 && !onDroop[i]) m.top++
      onBump[i] = sc > travel[i]; onDroop[i] = sc < 0
      m.fz.push(P._tireFz[i]); if (P._tireFz[i] < 100) m.unloaded++
    }
  }
  ctx.dispose()
  if (Math.abs(vs.position.x) > 3) console.warn(`  (drifted off the line: x ${vs.position.x.toFixed(1)} m)`)
  return { m, avail: { bump: [travel[0] - rest[0], travel[2] - rest[2]], droop: [rest[0], rest[2]] } }
}

const mm = (x) => Math.round(x * 1000)
for (const loadKg of [0, 300]) {
  console.log(`\n── ${loadKg ? `${loadKg} kg in the bed` : 'unladen'} ──  (bump/droop: used of available at rest, mm, F | R)`)
  console.log('config               a peak g  a rms g  bump F    bump R    droop F   droop R   bottom  top  Fz cv  unloaded')
  for (const [name, ids] of Object.entries(CONFIGS)) {
    const P = params(ids, loadKg)
    let aPk = 0, aSq = 0, n = 0, bottom = 0, top = 0, unl = 0, avail
    const bump = [0, 0], droop = [0, 0], fz = []
    for (const sc of SCENES) {
      const r = await scene(P, sc); avail = r.avail
      aPk = Math.max(aPk, r.m.aPk); aSq += r.m.aSq; n += r.m.n; bottom += r.m.bottom; top += r.m.top; unl += r.m.unloaded
      for (const ax of [0, 1]) { bump[ax] = Math.max(bump[ax], r.m.bump[ax]); droop[ax] = Math.max(droop[ax], r.m.droop[ax]) }
      fz.push(...r.m.fz)
    }
    const mean = fz.reduce((s, x) => s + x, 0) / fz.length
    const cv = Math.sqrt(fz.reduce((s, x) => s + (x - mean) ** 2, 0) / fz.length) / mean
    const ud = (u, a) => `${mm(u)}/${mm(a)}`.padEnd(10)
    console.log(`${name.padEnd(20)} ${(aPk / G).toFixed(2).padStart(8)} ${(Math.sqrt(aSq / n) / G).toFixed(3).padStart(8)}  `
      + ud(bump[0], avail.bump[0]) + ud(bump[1], avail.bump[1]) + ud(droop[0], avail.droop[0]) + ud(droop[1], avail.droop[1])
      + `${String(bottom).padStart(6)} ${String(top).padStart(4)}  ${cv.toFixed(3)}  ${(100 * unl / fz.length).toFixed(1)} %`)
  }
}
