// GATE (BUG-317, owner 2026-12-09: "a small freeze slash micro stutter when the truck interacts with a rigid body prop
// … even when the rigid body just touched the truck body directly, not even when it went through the wheel path"):
//
// The truck, speed held, drives at a SLEEPING knockable stood dead ahead on its centre line (the bumper hits it, no
// wheel does), exactly as main.js _updateOrnaments stands one. Per physics step it records the wall time of the whole
// step (debris pre-step, stepPhysics, rim strikes, damage) and the chassis' TRAVEL as a share of |v|·dt. The engine's
// swept collision parks a bullet at the moment of impact and KEEPS its velocity, so a park is invisible to every
// velocity check and shows only as lost travel: the truck stands still on screen.
//
// Each case runs twice, interleaved: OLD (the chassis swept at every speed, as before the fix) and NEW (shipped:
// swept only above physics.js CHASSIS_SWEEP_V). Measured 2026-12-09 (5 reps): OLD lost 1.1–3.3 steps of travel per
// hit at 5–30 m/s on every prop, the worst step travelling 2–9 % of its length; wall time stayed ≤ 1 ms at contact
// (median 0.1 ms) — the stutter is the park, not CPU.
//
//   §1 below the sweep speed (5 and 8 m/s): NEW loses ≤ 0.5 steps per hit and is pushed ahead at ≥ 0.75× the truck's
//      speed (no running into it); OLD is reported beside it.
//   §2 above it (20 and 30 m/s): NEW is OLD — the sweep still stops the truck running into a 100 kg drum or crate
//      (they leave at ≥ 1× the truck's speed; without the sweep a crate at 30 m/s left at 0.09×).
//   §3 wall time per step around the contact: REPORT ONLY (wall clock is flaky on a shared machine).
//
// Run: node test/prop-park.mjs

import fs from 'node:fs'
import * as THREE from 'three'

globalThis.ProgressEvent ??= class extends Event { constructor (t, o = {}) { super(t); Object.assign(this, o) } }
THREE.DefaultLoadingManager.setURLModifier(u => u.startsWith('data:') ? u
  : 'data:application/octet-stream;base64,' + fs.readFileSync(new URL('../' + u, import.meta.url)).toString('base64'))

const { PROP_MODELS } = await import('../data/prop-models.js')
const { RANGER_PARAMS } = await import('../data/ranger.js')
const { createPhysicsEngine, GROUP_TERRAIN } = await import('../src/physics-engine.js')
const { stepPhysics, createVehicleChassis, readRimStrikes, classifyImpactRegion } = await import('../src/physics.js')
const { makeVehicleState } = await import('../src/vehicle-state.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { RUNNING } = await import('../src/ignition.js')
const { DebrisSystem } = await import('../src/debris.js')
const { DamageModel } = await import('../src/damage.js')
const { knockMass } = await import('../src/poi.js')

const DT = 1 / 60
let fails = 0
const check = (label, ok) => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}`); if (!ok) fails++ }
for (const k of ['log', 'warn']) { const f = console[k]; console[k] = (...a) => { if (!String(a[0]).startsWith('Box3D: hull')) f(...a) } }   // the engine's hull-size note, on load

const spec = (key) => { const k = PROP_MODELS[key].knockable
  return { model: key, massKg: k.massKg ?? k.emptyKg, friction: 0.6, restitution: k.restitution ?? 0.3, crushN: k.crushN } }
const flat = (cx, cy, cz, r) => cy < r ? [{ normal: new THREE.Vector3(0, 1, 0), depth: r - cy, contactPoint: new THREE.Vector3(cx, 0, cz) }] : []
const fwd = new THREE.Vector3()
const fwdSpeed = (vs) => vs.velocity.dot(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion))

/** One hit: the truck at `speed` into `key` 12 m ahead. old = the chassis swept at every speed (before BUG-317). */
async function hit (key, speed, old) {
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 } })
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  const debris = new DebrisSystem(engine, new THREE.Scene())
  const P = structuredClone(RANGER_PARAMS)
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]; P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const vs = makeVehicleState(P, RUNNING), eq = computeStaticEquilibrium(P)
  vs.position.set(0, eq.bodyY, 0); vs.strutComp = [...eq.strutComp]
  vs.velocity.set(0, 0, -speed); vs.wheelOmega = [0, 1, 2, 3].map(() => speed / P.wheelRadius)
  const chassis = createVehicleChassis(engine, vs, P)
  if (old) { const set = engine.setBullet.bind(engine); engine.setBullet = (h, f) => set(h, h === chassis ? true : f) }
  const kind = `ornament:${key}`, still = { x: 0, y: 0, z: 0 }
  await debris.load(kind, spec(key))
  const half = debris.halfExtents(kind)
  const body = debris.spawn(kind, { x: 0, y: half.y + 0.01, z: -12 }, still, { spin: still, quaternion: { x: 0, y: 0, z: 0, w: 1 }, pinned: true })
  const md = knockMass({ key, x: 0, z: -12, variant: 0 }, half, 0.5)   // FEAT-268: a drum / crate at its median load
  if (md) engine.setMassData(body, md.massKg, md.inertia, md.center)
  engine.sleep(body)
  const dmg = new DamageModel({ params: P })
  const lin = new THREE.Vector3(), ang = new THREE.Vector3(), ms = [], travel = []
  let first = -1, launch = 0
  for (let s = 0; s < Math.round(60 * (13 / speed + 1)); s++) {
    const vNow = fwdSpeed(vs)
    vs.throttle = Math.max(0, Math.min(1, (speed - vNow) * 0.5)); vs.brake = Math.max(0, Math.min(1, (vNow - speed) * 0.5))
    const z0 = vs.position.z, v0 = vs.velocity.length(), t0 = performance.now()
    debris.beforeStep(chassis, null)
    stepPhysics(vs, P, DT, flat, { engine, chassis })
    const h = readRimStrikes(engine, chassis, vs.rimForce, DT, vs.rimHazard)
    dmg.step(vs, P, DT)
    dmg.feedContact(classifyImpactRegion(h.point, h.normal), h.impulse, P.mass, DT, vs.velocity)
    ms.push(performance.now() - t0)
    travel.push((z0 - vs.position.z) / (0.5 * (v0 + vs.velocity.length()) * DT))
    engine.getVelocity(body, lin, ang)
    const vh = Math.hypot(lin.x, lin.z)
    if (first < 0 && vh > 0.3) first = s
    launch = Math.max(launch, vh / speed)
  }
  engine.dispose()
  if (first < 0) return null
  const win = travel.slice(Math.max(0, first - 4), first + 20)   // the arrival, the push, the release
  return { lost: win.reduce((a, t) => a + Math.max(0, 1 - t), 0), worst: Math.min(...win), launch,
    ms: ms.slice(Math.max(0, first - 4), first + 4), msPre: ms.slice(Math.max(1, first - 34), first - 4) }
}

const REPS = 2
const run = async (key, speed) => {
  const r = { old: [], new: [] }
  for (let i = 0; i < REPS; i++) for (const m of (i % 2 ? ['new', 'old'] : ['old', 'new'])) r[m].push(await hit(key, speed, m === 'old'))
  return r
}
const agg = (rs) => ({ lost: Math.max(...rs.map(x => x.lost)), worst: Math.min(...rs.map(x => x.worst)), launch: Math.min(...rs.map(x => x.launch)),
  ms: rs.flatMap(x => x.ms), msPre: rs.flatMap(x => x.msPre) })
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))]
const row = (key, speed, m, a) => console.log(`    ${key.padEnd(11)} ${String(speed).padStart(2)} m/s ${m}  lost ${a.lost.toFixed(2)} steps  worst step travels ${(100 * a.worst).toFixed(0).padStart(3)} %  launch ${a.launch.toFixed(2)}×v`
  + `  | step ms: before contact p50 ${pct(a.msPre, 0.5).toFixed(2)} max ${Math.max(...a.msPre).toFixed(2)}, contact ±4 p50 ${pct(a.ms, 0.5).toFixed(2)} max ${Math.max(...a.ms).toFixed(2)}`)

console.log('§1 below the sweep speed: no park, still pushed')
for (const key of ['campChair', 'bbqGrill', 'gnome', 'drumClosed', 'largeCrate']) for (const speed of [5, 8]) {
  const r = await run(key, speed)
  if (r.new.includes(null) || r.old.includes(null)) { check(`${key} at ${speed} m/s: the truck reached it`, false); continue }
  const o = agg(r.old), n = agg(r.new)
  row(key, speed, 'OLD', o); row(key, speed, 'NEW', n)
  check(`${key} at ${speed} m/s: ≤ 0.5 steps of travel lost per hit (${n.lost.toFixed(2)}; before the fix ${o.lost.toFixed(2)})`, n.lost <= 0.5)
  check(`${key} at ${speed} m/s: pushed ahead at ≥ 0.75× the truck's speed (${n.launch.toFixed(2)})`, n.launch >= 0.75)
}

console.log('\n§2 above it: the sweep still stops the truck running into a drum or a crate')
for (const key of ['drumClosed', 'largeCrate']) for (const speed of [20, 30]) {
  const r = await run(key, speed)
  if (r.new.includes(null)) { check(`${key} at ${speed} m/s: the truck reached it`, false); continue }
  const o = agg(r.old), n = agg(r.new)
  row(key, speed, 'OLD', o); row(key, speed, 'NEW', n)
  check(`${key} at ${speed} m/s: leaves at ≥ 1× the truck's speed (${n.launch.toFixed(2)})`, n.launch >= 1)
}

console.log(fails ? `\n${fails} FAILED` : '\nall ok')
process.exit(fails ? 1 : 0)
