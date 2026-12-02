// test/abs-rumble.mjs — BUG-92 gate: a full-pedal ABS stop commands a non-zero pad rumble.
// Real stepPhysics (as abs-stop.mjs) -> abs.pulse -> the vehicle.js hook (`if (abs.pulse) padHit('abs')`, asserted on the
// source below) -> the real pad-rumble driver -> a fake pad's playEffect. Also: master 0 (settings "off") stays silent.
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
let simMs = 0
globalThis.performance.now = () => simMs
const sent = []
const pad = { vibrationActuator: { effects: ['dual-rumble'], playEffect: (t, p) => { sent.push(p); return Promise.resolve() }, reset: () => Promise.resolve() } }
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true })
const { stepPhysics } = await import('../src/physics.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { makeAbs } = await import('../src/abs.js')
const { RANGER_PARAMS } = await import('../data/ranger.js')
const { makeEngineCtx } = await import('./lib/engine-ctx.mjs')
const R = await import('../src/pad-rumble.js')

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
ok(/abs\?\.pulse\) padHit\('abs'\)/.test(readFileSync(new URL('../src/vehicle.js', import.meta.url), 'utf8')), "vehicle.js calls padHit('abs') on abs.pulse")

const DT = 1 / 60
const queryContacts = (cx, cy, cz, r) => r - cy > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: r - cy, contactPoint: new THREE.Vector3(cx, 0, cz) }] : []
async function run (master) {
  R.RUMBLE_PARAMS.vibration = master; sent.length = 0
  const P = { ...RANGER_PARAMS, abs: true, frictionCoeff: 0.8 }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const eq = computeStaticEquilibrium(P), w = 25 / P.wheelRadius
  const vs = {
    position: new THREE.Vector3(0, eq.bodyY, 0), velocity: new THREE.Vector3(0, 0, -25),
    quaternion: new THREE.Quaternion(), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0, wheelSteerAngles: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    wheelOmega: [w, w, w, w], wheelPhase: [0, 0, 0, 0], slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0], handbrake: false,
    drivetrain: { engineRPM: 750, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 }, abs: makeAbs(),
  }
  const ctx = await makeEngineCtx(vs, P, { groundFn: () => 0, extent: 256, cell: 4 })
  for (let s = 0; s < 30; s++) stepPhysics(vs, P, DT, queryContacts, ctx)
  vs.brake = vs.smoothBrake = 1
  let pulses = 0
  for (let s = 0; s < 240; s++) {
    if (vs.abs.pulse) { R.padHit('abs'); pulses++ }   // = vehicle.js line
    stepPhysics(vs, P, DT, queryContacts, ctx)
    simMs += DT * 1000
    R.flushPadRumble(true)
  }
  ctx.dispose()
  return { pulses, peak: Math.max(0, ...sent.map(p => Math.max(p.strongMagnitude, p.weakMagnitude))) }
}
const on = await run(1)
ok(on.pulses > 5 && on.peak > 0.2, `ABS stop: ${on.pulses} pulses, peak playEffect magnitude ${on.peak.toFixed(2)}`)
const off = await run(0)
ok(off.pulses > 5 && off.peak === 0, `vibration off: ${off.pulses} pulses, peak ${off.peak}`)
const hi = await run(0.5)
ok(hi.peak > 0 && hi.peak < on.peak, `vibration low scales it down (${hi.peak.toFixed(2)} < ${on.peak.toFixed(2)})`)
console.log(fail ? '\nFAIL' : '\nPASS')
process.exit(fail)
