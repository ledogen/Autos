// GATE (FEAT-48/FEAT-36): two-way wheel↔debris coupling through the translation layer.
//
// A barrel-sized dynamic hull lies in the truck's path on flat ground. The truck drives into
// it. Three things must be true, all through the REAL stepPhysics:
//   (1) the truck imparts motion — the barrel gets shoved (reaction force path);
//   (2) the truck feels it — the encounter disturbs the chassis (two-way, not a ghost). Measured against a
//       TWIN run with the barrel moved off the path: the chassis velocity must differ after the hit. (A bare
//       peak |vy| threshold was the drivetrain's own shift jolt — with the barrel off the path it read 0.006,
//       higher than the hit's 0.005 once FEAT-150 moved the 1→2 shift into the contact window.)
//   (3) nothing explodes — no NaN, truck still drivable and upright after the hit,
//       and the barrel eventually comes to rest instead of jittering forever.
// Deterministic: no Math.random anywhere in the setup; the engine is single-threaded.
//
// Run: node test/debris-coupling.mjs

import * as THREE from 'three'
import { RANGER_PARAMS } from '../data/ranger.js'
import { stepPhysics } from '../src/physics.js'
import { getWheelPosition, computeStaticEquilibrium } from '../src/suspension.js'
import { makeEngineCtx } from './lib/engine-ctx.mjs'
import { GROUP_DEBRIS } from '../src/physics-engine.js'

const DT = 1 / 60
let fail = 0
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fail = 1 }

function freshParams () {
  const P = { ...RANGER_PARAMS }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  return P
}

// The flat ground every scenario here drives on (the analytic plane y = 0).
const queryContacts = (cx, cy, cz, r) => {
  const gd = 0 + r - cy
  return gd > 0
    ? [{ normal: new THREE.Vector3(0, 1, 0), depth: gd, contactPoint: new THREE.Vector3(cx, 0, cz) }]
    : []
}

async function hit (barrelX) {
const P = freshParams()
const eq = computeStaticEquilibrium(P)

const vs = {
  position: new THREE.Vector3(0, eq.bodyY, 0), velocity: new THREE.Vector3(0, 0, -8),
  quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
  steerAngle: 0, throttle: 0.5, brake: 0, smoothThrottle: 0.5, smoothBrake: 0,
  wheelSteerAngles: [0, 0, 0, 0],
  wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
  wheelOmega: [0, 0, 0, 0].map(() => 8 / P.wheelRadius), slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
  strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
  drivetrain: { engineRPM: 1500, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
}

const ctx = await makeEngineCtx(vs, P, { groundFn: () => 0, extent: 256, cell: 4 })

// A barrel lying on its side in the truck's path, dead ahead of the LEFT front wheel
// (truck forward = −Z; left wheels sit at x ≈ −0.72). Cylinder hull, ~18 kg.
const barrel = ctx.engine.createBody({
  type: 'dynamic',
  position: { x: barrelX, y: 0.31, z: -12 },
  quaternion: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },   // axis horizontal — lies flat
  userData: { kind: 'debris' },
})
ctx.engine.addCylinder(barrel, 0.9, 0.3, { density: 70, friction: 0.5, restitution: 0.3, group: GROUP_DEBRIS }, 0, 12)

const bp = { x: 0, y: 0, z: 0 }, bq = { x: 0, y: 0, z: 0, w: 1 }
const bv = { x: 0, y: 0, z: 0 }, bw = { x: 0, y: 0, z: 0 }

let barrelPeakSpeed = 0
const chassisV = []   // the chassis velocity each step — compared against the barrel-free twin
let anyNaN = false
let contactStep = -1
for (let s = 1; s <= 600; s++) {
  vs.throttle = 0.5
  stepPhysics(vs, P, DT, queryContacts, ctx)
  ctx.engine.getVelocity(barrel, bv, bw)
  const bSpeed = Math.hypot(bv.x, bv.y, bv.z)
  if (bSpeed > barrelPeakSpeed) barrelPeakSpeed = bSpeed
  if (contactStep < 0 && bSpeed > 1.0) contactStep = s   // > 1 m/s: the HIT, not the initial cm of settle
  chassisV.push(vs.velocity.clone())
  if (![vs.position.x, vs.position.y, vs.position.z, bv.x, bv.y, bv.z].every(Number.isFinite)) anyNaN = true
}

ctx.engine.getTransform(barrel, bp, bq)
ctx.engine.getVelocity(barrel, bv, bw)
const barrelRestSpeed = Math.hypot(bv.x, bv.y, bv.z)
const up = new THREE.Vector3(0, 1, 0).applyQuaternion(vs.quaternion)

ctx.dispose()
return { contactStep, barrelPeakSpeed, anyNaN, bp, barrelRestSpeed, up, vs, chassisV }
}

const H = await hit(-0.7)          // dead ahead of the LEFT front wheel
const F = await hit(5)             // the twin: the barrel well off the path, everything else identical
const { contactStep, barrelPeakSpeed, anyNaN, bp, barrelRestSpeed, up, vs } = H
let chassisDisturbance = 0         // the largest chassis-velocity difference from the twin after contact
for (let s = Math.max(0, contactStep - 1); s < Math.min(H.chassisV.length, contactStep + 90); s++)
  chassisDisturbance = Math.max(chassisDisturbance, H.chassisV[s].distanceTo(F.chassisV[s]))
console.log(`contact at step ${contactStep}; barrel peak ${barrelPeakSpeed.toFixed(2)} m/s; ` +
  `final barrel pos (${bp.x.toFixed(1)}, ${bp.y.toFixed(2)}, ${bp.z.toFixed(1)}), |v| ${barrelRestSpeed.toFixed(3)}`)
console.log(`chassis: y=${vs.position.y.toFixed(2)}, up·Y=${up.y.toFixed(3)}, |v|=${vs.velocity.length().toFixed(1)}, velocity off the barrel-free twin ${chassisDisturbance.toFixed(3)} m/s`)

ok(contactStep > 0, `the truck reached and hit the barrel (first motion at step ${contactStep})`)
ok(barrelPeakSpeed > 1.0, `truck→barrel: the barrel was shoved (peak ${barrelPeakSpeed.toFixed(2)} m/s > 1.0)`)
ok(chassisDisturbance > 0.05, `barrel→truck: the chassis felt the encounter (velocity ${chassisDisturbance.toFixed(3)} m/s off its barrel-free twin > 0.05)`)
ok(!anyNaN, 'no NaN anywhere in 10 s of simulation')
ok(up.y > 0.9, `truck still upright after the hit (up·Y ${up.y.toFixed(3)} > 0.9)`)
ok(barrelRestSpeed < 0.8, `barrel settles instead of jittering (final |v| ${barrelRestSpeed.toFixed(3)} < 0.8 m/s)`)


// ── Fling regression (owner capture 1786690032648, 2026-08-14) ───────────────────────────────
// Coasting slowly over a SMALL rock used to feed a loop: the overlap depth spiked to ~0.15 m in
// one frame → ~10 kN tire Fz → the summed-Fz reaction flung the rock → the fleeing rock's
// velocity drove the relative-slip ω integrator to 60+ rad/s with ZERO throttle. Fixed by the
// DYN_CONTACT_DEPTH_CAP + contact-local reaction Fn (physics.js). This scenario locks it in:
// rolling over a rock at ~3 m/s coast must leave the rock nearby and slow, the wheels near
// rolling speed, and the tire loads bounded.
console.log('\nfling regression — coast over a small rock, no throttle:')
{
  const P2 = freshParams()
  const eq2 = computeStaticEquilibrium(P2)
  const v0 = 3
  const vs2 = {
    position: new THREE.Vector3(0, eq2.bodyY, 0), velocity: new THREE.Vector3(0, 0, -v0),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0,
    wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [0, 0, 0, 0].map(() => v0 / P2.wheelRadius), slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq2.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 750, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
  }
  const ctx2 = await makeEngineCtx(vs2, P2, { groundFn: () => 0, extent: 128, cell: 4 })
  // A ~85 kg ROUNDED cobble dead in the LEFT front wheel's track (x ≈ −0.72), 6 m ahead.
  // Round like the real test-rock hull — the wheel RAMPS up it; a sharp-rimmed shape would
  // demand an instant hub step no finite force can deliver and the sink metric would measure
  // geometry, not firmness.
  const ROCK_R = 0.2
  const rock = ctx2.engine.createBody({ type: 'dynamic', position: { x: -0.72, y: ROCK_R, z: -6 }, userData: { kind: 'debris' } })
  ctx2.engine.addSphere(rock, ROCK_R, { density: 2500, friction: 0.7, restitution: 0.15, group: GROUP_DEBRIS })

  const rv = { x: 0, y: 0, z: 0 }, rw = { x: 0, y: 0, z: 0 }
  const rp = { x: 0, y: 0, z: 0 }, rq = { x: 0, y: 0, z: 0, w: 1 }
  let rockPeak = 0, omegaPeak = 0, fzPeak = 0, maxSink = 0
  for (let s = 1; s <= 480; s++) {
    vs2.throttle = 0
    stepPhysics(vs2, P2, DT, queryContacts, ctx2)
    ctx2.engine.getVelocity(rock, rv, rw)
    rockPeak = Math.max(rockPeak, Math.hypot(rv.x, rv.y, rv.z))
    for (let i = 0; i < 4; i++) {
      // ω bound applies to GROUNDED wheels only: the debris hard core gives brief airborne
      // moments, and idle converter creep legitimately spins an unloaded driven wheel (that's
      // the drivetrain, not the debris chase this scenario guards against).
      // > 2 kN: a MEANINGFULLY loaded wheel. Below that, grip is too light to pin ω against
      // idle converter creep — brief light-load spin is drivetrain physics, not the debris chase.
      if (P2._tireFz[i] > 2000) omegaPeak = Math.max(omegaPeak, Math.abs(vs2.wheelOmega[i]))
      fzPeak = Math.max(fzPeak, P2._tireFz[i])
    }
    // Firmness (owner: "squishy on rocks", 2026-08-15): while the FL wheel is horizontally atop
    // the rock, its hub must ride ~rockTop + wheelRadius — sinking deep INTO the rock is the
    // hard-cap mushiness this scenario now forbids (depth continuity clamp, physics.js).
    ctx2.engine.getTransform(rock, rp, rq)
    const hub = getWheelPosition(0, vs2, P2)
    if (Math.hypot(hub.x - rp.x, hub.z - rp.z) < 0.12) {
      const rockTop = rp.y + ROCK_R
      maxSink = Math.max(maxSink, (rockTop + P2.wheelRadius) - hub.y)
    }
  }
  const omega0 = v0 / P2.wheelRadius
  console.log(`  rock peak |v| ${rockPeak.toFixed(2)} m/s; wheel |ω| peak ${omegaPeak.toFixed(1)} rad/s (rolling ${omega0.toFixed(1)}); tire Fz peak ${fzPeak.toFixed(0)} N; max sink atop rock ${maxSink.toFixed(3)} m`)
  // Bound = the two-body ELASTIC ceiling (2·m_truck/(m_truck+m_rock) ≈ 1.9× closing speed):
  // with exact manifolds + the rim core, a round rock takes an honest momentum kick; anything
  // past the elastic ceiling would be energy from nowhere. (The old 3.0 encoded the rate-clamp
  // era's artificially damped kick.)
  ok(rockPeak < 2.0 * v0, `rock kick within the elastic ceiling (peak ${rockPeak.toFixed(2)} m/s < ${(2 * v0).toFixed(1)} at a ${v0} m/s coast)`)
  ok(omegaPeak < 2.5 * omega0, `no phantom wheel spin-up (peak |ω| ${omegaPeak.toFixed(1)} < ${(2.5 * omega0).toFixed(1)} rad/s — was 60+ pre-fix)`)
  ok(fzPeak < 20000, `tire load bounded over the rock (peak Fz ${fzPeak.toFixed(0)} N < 20 kN — honest depth now allowed, spikes still clamped)`)
  ok(maxSink < 0.14, `tire rides the rock FIRMLY, not through it (max sink ${maxSink.toFixed(3)} m < 0.14 — the hard-cap squish regression)`)
  ctx2.dispose()
}

// ── Crawl-over-rock consistency (owner capture 1786777538787, 2026-08-15) ────────────────────
// Dead-slow crawl straight over the rounded rock. The deep-overlap fallback used to flip its
// normal downward once the hub sank past the rock's center — the contact then pushed the wheel
// THROUGH the rock (flickering Fz, no climb). The honest signature of riding OVER: the body
// visibly rises, contact stays finite, nothing launches.
console.log('\ncrawl-over-rock — the wheel climbs it, never passes through:')
{
  const P4 = freshParams()
  const eq4 = computeStaticEquilibrium(P4)
  const v0 = 1.2
  const vs4 = {
    position: new THREE.Vector3(0, eq4.bodyY, 0), velocity: new THREE.Vector3(0, 0, -v0),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0.25, brake: 0, smoothThrottle: 0.25, smoothBrake: 0,
    wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [0, 0, 0, 0].map(() => v0 / P4.wheelRadius), slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq4.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 900, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
  }
  const ctx4 = await makeEngineCtx(vs4, P4, { groundFn: () => 0, extent: 128, cell: 4 })
  // A SQUAT FLAT rock (cylinder hull, flat side down): a perfect sphere on flat ground is a
  // ball — it rolls away from any push and honestly cannot be climbed (the pre-manifold "climb"
  // was a weak-force artifact). Real rocks are lumpy and wedge; the flat shape represents that
  // and keeps the CLIMB path tested. It also exercises the hull pair-test branch.
  const R4 = 0.22
  const rock4 = ctx4.engine.createBody({ type: 'dynamic', position: { x: -0.72, y: 0.12, z: -4 }, userData: { kind: 'debris' } })
  ctx4.engine.addCylinder(rock4, 0.24, R4, { density: 2500, friction: 0.8, restitution: 0, group: GROUP_DEBRIS }, 0, 10)

  const rp4 = { x: 0, y: 0, z: 0 }, rq4 = { x: 0, y: 0, z: 0, w: 1 }
  let maxRise = 0, minVy = 0, maxAbsWy = 0, minSep = Infinity
  for (let s = 1; s <= 600; s++) {
    vs4.throttle = 0.25
    stepPhysics(vs4, P4, DT, queryContacts, ctx4)
    maxRise = Math.max(maxRise, vs4.position.y - eq4.bodyY)
    minVy = Math.min(minVy, vs4.velocity.y)
    maxAbsWy = Math.max(maxAbsWy, Math.abs(vs4.angularVelocity.y))
    ctx4.engine.getTransform(rock4, rp4, rq4)
    const hub = getWheelPosition(0, vs4, P4)
    const sep = Math.hypot(hub.x - rp4.x, hub.y - rp4.y, hub.z - rp4.z) - (P4.wheelRadius + R4)
    if (sep < minSep) minSep = sep
  }
  const rockPushed = Math.hypot(rp4.x - -0.72, rp4.z - -4)
  console.log(`  body rise ${maxRise.toFixed(3)} m; rock pushed ${rockPushed.toFixed(2)} m; min wheel–rock separation ${minSep.toFixed(3)} m; min vy ${minVy.toFixed(2)}; peak |yawRate| ${maxAbsWy.toFixed(2)}`)
  // A slow crawl legitimately BULLDOZES a loose round cobble instead of mounting it — either
  // outcome is honest. Occupying the same space is not: interpenetration stays within tire
  // squish, and the rock is never silently ghosted.
  ok(maxRise > 0.05 || rockPushed > 0.5,
    `the wheel CLIMBS or BULLDOZES — never ghosts (rise ${maxRise.toFixed(3)} m, pushed ${rockPushed.toFixed(2)} m)`)
  // Bound = WHEEL_SOFT_BAND (0.12) + core compliance headroom. Pass-through measured ≈ −0.43.
  ok(minSep > -0.20, `interpenetration bounded by the soft band (min separation ${minSep.toFixed(3)} m > −0.20 — pass-through was ≈ −0.4)`)
  ok(minVy > -1.5, `never driven downward through the rock (min vy ${minVy.toFixed(2)} > −1.5)`)
  ok(maxAbsWy < 1.0, `no yaw kick from a flickering contact (peak |yawRate| ${maxAbsWy.toFixed(2)} < 1.0)`)
  ctx4.dispose()
}

// ── Chassis-vs-tree rigid stop (owner-reported "squishy trees", 2026-08-15) ──────────────────
// Prop colliders used to be analytic-only (wheel path) — the engine chassis sailed through a
// trunk with nothing but suspension spring residue pushing back. With PropPhysics mirroring
// trunks as engine capsules, driving square into a tree is a HARD stop: big speed loss on
// impact, no pass-through, truck still upright.
console.log('\nchassis vs tree trunk — rigid stop, not a squish:')
{
  const P3 = freshParams()
  const eq3 = computeStaticEquilibrium(P3)
  const v0 = 10
  const vs3 = {
    position: new THREE.Vector3(0, eq3.bodyY, 0), velocity: new THREE.Vector3(0, 0, -v0),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0,
    wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [0, 0, 0, 0].map(() => v0 / P3.wheelRadius), slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq3.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 750, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
  }
  const ctx3 = await makeEngineCtx(vs3, P3, { groundFn: () => 0, extent: 128, cell: 4 })
  // A stout trunk dead ahead on the centerline — exactly what PropPhysics builds for a tree.
  const tree = ctx3.engine.createBody({ type: 'static', userData: { kind: 'prop' } })
  ctx3.engine.addCapsule(tree, { x: 0, y: 0, z: -15 }, { x: 0, y: 6, z: -15 }, 0.28, { friction: 0.8 })

  let minZ = 0
  for (let s = 1; s <= 300; s++) {
    vs3.throttle = 0
    stepPhysics(vs3, P3, DT, queryContacts, ctx3)
    minZ = Math.min(minZ, vs3.position.z)
  }
  const up3 = new THREE.Vector3(0, 1, 0).applyQuaternion(vs3.quaternion)
  const vEnd = vs3.velocity.length()
  console.log(`  deepest CG z ${minZ.toFixed(2)} (trunk at −15, nose reaches z ≈ CG − 2.13); final |v| ${vEnd.toFixed(2)}, up·Y ${up3.y.toFixed(3)}`)
  ok(minZ > -13.4, `truck STOPPED at the trunk, no pass-through (CG z ${minZ.toFixed(2)} > −13.4)`)
  ok(vEnd < 2.5, `impact killed the speed rigidly (final |v| ${vEnd.toFixed(2)} < 2.5 m/s from ${v0})`)
  ok(up3.y > 0.85, `truck still upright after the tree hit (up·Y ${up3.y.toFixed(3)})`)
  ctx3.dispose()
}

// ── QUAL-41 PHYS-01: one debris body under TWO wheels ─────────────────────────────────────────
// The BUG-99 proxy carries the body's in-step displacement D (and turn Th) so the next substep's gap
// sees it where it now is: ∫dv dt over the substeps BEFORE this one. It used to advance once per
// tire push, so with a pole across both front tires the second wheel asked saw the first wheel's
// push of the SAME substep (and every substep counted twice: 16–90 mm off). The sharp test: at
// substep 0 nothing has elapsed, so every gap must carry zero yield, whichever wheel asks second.
// The yield a gap used is read back through the engine (raw depth in, gap out): after − raw +
// look-ahead − u·t, with t = 0 here.
console.log('\nPHYS-01 — a pole across both front tires: no wheel sees another wheel\'s push of the same substep:')
{
  const P4 = freshParams()
  const eq4 = computeStaticEquilibrium(P4)
  const v0 = 6
  const vs4 = {
    position: new THREE.Vector3(0, eq4.bodyY, 0), velocity: new THREE.Vector3(0, 0, -v0),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0,
    wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [0, 0, 0, 0].map(() => v0 / P4.wheelRadius), slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq4.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 1500, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
  }
  const ctx4 = await makeEngineCtx(vs4, P4, { groundFn: () => 0, extent: 256, cell: 4 })
  const e = ctx4.engine
  const pole = e.createBody({ type: 'dynamic', position: { x: 0, y: 0.12, z: -10 },
    quaternion: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, userData: { kind: 'debris' } })
  e.addCylinder(pole, 2.0, 0.12, { density: 10 / (Math.PI * 0.12 * 0.12 * 2.0), friction: 0.5, restitution: 0.1, group: GROUP_DEBRIS }, -1.0, 12)
  // Substep 0 = a corner's first wheel query of the step (the slab carries the corner's axle).
  let asked = new Set(), worst = 0, both = 0, sides = null
  const cs = e.contactSphere.bind(e)
  e.contactSphere = (c, r, o) => {
    const list = cs(c, r, o)
    if (!o?.slab || asked.has(o.slab.axis)) return list
    asked.add(o.slab.axis)
    const ahead = o.slab.halfWidth - P4.wheelWidth / 2
    for (const h of list) {
      let d = h.depth; const raw = d
      sides.add(c.x < 0 ? 'L' : 'R')
      Object.defineProperty(h, 'depth', { get: () => d, set: (v) => { d = v; worst = Math.max(worst, Math.abs(v - raw + ahead)) } })
    }
    return list
  }
  for (let s = 1; s <= 120; s++) {
    asked = new Set(); sides = new Set()
    stepPhysics(vs4, P4, DT, queryContacts, ctx4)
    if (sides.size === 2) both++
  }
  ok(both >= 3, `both front tires met the pole at substep 0 in ${both} steps (≥ 3)`)
  ok(worst < 1e-9, `the gap at substep 0 carries no yield (worst ${(worst * 1000).toFixed(3)} mm < 1e-6 mm — was the other wheel's push, mm)`)
  ctx4.dispose()
}

console.log('\n' + '═'.repeat(56))
if (fail) { console.log('DEBRIS-COUPLING: FAIL'); process.exit(1) }
console.log('DEBRIS-COUPLING: PASS — wheel↔debris coupling is two-way, stable, and honest ✓')
