// test/damage-hazard-puncture.mjs — FEAT-93 gate: a hard rock hit pops a tire at ANY condition.
//
// Below 50% a tire pops on a bump-stop force (damage-filter-puncture.mjs); above it nothing on the
// road can pop it. This is the second, condition-independent path: the RIM taking a HAZARD rock —
// read two ways, each against its own threshold (BUG-99): the engine's force on the wheel's sprung
// hard core, and the soft path's carcass load past full squash (the tire pinched between rock and
// rim). Filtered to hazard bodies only (DEBRIS_TYPES `hazard`), so cargo, barrels, road and
// potholes can never reach it. A threshold on a force, not a roll (SM-INV-12), and no speed term:
// how often a rock reaches the rim at a given speed is the physics' answer, not this file's.
//
// §1 is the damage model alone; §2 drives the real truck (engine, chassis, struts) into a resting
// rock at a HELD speed and prints both measurements. The full picture is the census,
// test/census-rock-strike.mjs --big (≈3000 hits).
//
// Run: node test/damage-hazard-puncture.mjs

import fs from 'node:fs'
import * as THREE from 'three'
import { RANGER_PARAMS } from '../data/ranger.js'
import { createPhysicsEngine, GROUP_TERRAIN, GROUP_DEBRIS } from '../src/physics-engine.js'
import { stepPhysics, createVehicleChassis, readRimStrikes } from '../src/physics.js'
import { makeVehicleState } from '../src/vehicle-state.js'
import { computeStaticEquilibrium, getWheelPosition } from '../src/suspension.js'
import { RUNNING } from '../src/ignition.js'
import { DEBRIS_TYPES } from '../src/debris.js'
import { DamageModel, DAMAGE_PARAMS as D } from '../src/damage.js'
import { TIRE_STRENGTH, PARTS } from '../data/parts.js'
import { PartsSystem } from '../src/parts.js'

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const DT = 1 / 60
const POP_N = D.hazardPunctureMult * DamageModel.staticWheelLoad(RANGER_PARAMS)

const PINCH_J = D.hazardPinchEnergyJ

console.log(`§1 the thresholds (${(POP_N / 1000).toFixed(1)} kN on the core, ${PINCH_J} J of pinch work), on fresh rubber`)
{
  const hitWith = (field, n) => {
    const d = new DamageModel({ params: RANGER_PARAMS })
    const vs = { rimForce: [0, 0, 0, 0], rimHazard: [0, 0, 0, 0], rimHazardSoft: [0, 0, 0, 0], rimHazardWork: [0, 0, 0, 0] }
    vs[field][1] = n
    d.step(vs, RANGER_PARAMS, DT)
    return d
  }
  const pop = hitWith('rimHazard', POP_N * 1.01)
  ok(pop.flat[1] && pop.get('tireFR') === 1, 'just over it pops a 100% tire — condition does not protect it')
  ok(!pop.flat[0] && !pop.flat[2] && !pop.flat[3], '...and only the corner that struck')
  ok(!hitWith('rimHazard', POP_N * 0.99).flat[1], 'just under it does nothing')
  ok(!hitWith('rimForce', POP_N * 3).flat[1], 'three times it from NON-hazard debris (cargo, barrels) does nothing')
  ok(hitWith('rimHazardWork', PINCH_J * 1.01).flat[1], 'pinch work just over its own threshold pops it too')
  ok(!hitWith('rimHazardWork', PINCH_J * 0.99).flat[1], '...and just under does nothing')
  {
    // Rate, not total: the same pinch energy pressed in slowly (a tenth of it per step, for 5 s) never pops.
    const d = new DamageModel({ params: RANGER_PARAMS })
    const vs = { rimForce: [0, 0, 0, 0], rimHazard: [0, 0, 0, 0], rimHazardSoft: [0, 0, 0, 0], rimHazardWork: [0, PINCH_J * 0.1, 0, 0] }
    for (let k = 0; k < 300; k++) d.step(vs, RANGER_PARAMS, DT)
    ok(!d.flat[1], `${PINCH_J * 0.1 / DT / 1000} kW pressed in for 5 s (${PINCH_J * 30} J in all) does not pop it — the work leaks out`)
    const e = new DamageModel({ params: RANGER_PARAMS })
    vs.rimHazardWork[1] = PINCH_J * 0.6
    e.step(vs, RANGER_PARAMS, DT); e.step(vs, RANGER_PARAMS, DT)
    ok(e.flat[1], '...while two quick steps of 0.6× it in a row do')
  }
}

/** The GLB's vertices, centered on their bbox — what debris.js _extractHull hands the engine. */
function glbPoints (rel) {
  const buf = fs.readFileSync(new URL(rel, import.meta.url))
  const jl = buf.readUInt32LE(12)
  const js = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'))
  const binOff = 20 + jl + 8
  const pts = []
  for (const n of js.nodes) {
    if (n.mesh == null) continue
    for (const pr of js.meshes[n.mesh].primitives) {
      const a = js.accessors[pr.attributes.POSITION], bv = js.bufferViews[a.bufferView]
      const off = buf.byteOffset + binOff + (bv.byteOffset || 0) + (a.byteOffset || 0)
      const f = new Float32Array(buf.buffer.slice(off, off + a.count * 12))
      for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3(f[3 * i], f[3 * i + 1], f[3 * i + 2]))
    }
  }
  const c = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3())
  return Float32Array.from(pts.flatMap(v => [v.x - c.x, v.y - c.y, v.z - c.z]))
}
const ROCK = DEBRIS_TYPES.rock
const HULL = glbPoints('../assets/models/test-rock.glb')
let halfY = 0; for (let i = 1; i < HULL.length; i += 3) halfY = Math.max(halfY, Math.abs(HULL[i]))

/**
 * Drive the truck at `mph` into a rock resting 12 m ahead of the front-left wheel, offset `lat` m
 * sideways. Returns the peak hazard core force (any corner) and which tires the damage model popped.
 */
async function drive (mph, lat, hazard = true) {
  const speed = mph * 0.44704
  // A DEEP copy: a DamageModel publishes its _tireMuScale/_tireRateScale/_wheelRunout arrays onto the
  // params it was handed and mutates them in place, so a shallow copy carries one scenario's flat
  // tire into the next.
  const P = structuredClone(RANGER_PARAMS)
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 } })
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  const vs = makeVehicleState(P, RUNNING)
  const eq = computeStaticEquilibrium(P)
  vs.position.set(0, eq.bodyY, 0)
  vs.strutComp = [...eq.strutComp]
  vs.velocity.set(0, 0, -speed)
  vs.wheelOmega = [0, 1, 2, 3].map(() => speed / P.wheelRadius)
  const chassis = createVehicleChassis(engine, vs, P)
  const fl = getWheelPosition(0, vs, P)
  // The flag rides userData exactly as DebrisSystem.spawn puts it there.
  const rock = engine.createBody({ type: 'dynamic', position: { x: fl.x + lat, y: halfY + 0.005, z: -12 },
    userData: { kind: 'debris', debrisType: 'rock', hazard } })
  engine.addHull(rock, HULL, { density: ROCK.density, friction: ROCK.friction, restitution: ROCK.restitution, group: GROUP_DEBRIS })
  const flat = (cx, cy, cz, r) => { const d = r - cy; return d > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: d, contactPoint: new THREE.Vector3(cx, 0, cz) }] : [] }
  const ctx = { engine, chassis }
  const dmg = new DamageModel({ params: P })
  let peak = 0, pinch = 0
  const fwd = new THREE.Vector3()
  for (let s = 0; s < 4 * 60; s++) {
    // Hold the labeled speed, so the label is the speed the rock is met at.
    const v = vs.velocity.dot(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion))
    vs.throttle = Math.max(0, Math.min(1, (speed - v) * 0.5)); vs.brake = Math.max(0, Math.min(1, (v - speed) * 0.5))
    stepPhysics(vs, P, DT, flat, ctx)
    readRimStrikes(engine, chassis, vs.rimForce, DT, vs.rimHazard)
    for (let i = 0; i < 4; i++) { peak = Math.max(peak, vs.rimHazard[i]); pinch = Math.max(pinch, vs.rimHazardSoft[i]) }
    dmg.step(vs, P, DT)
  }
  engine.dispose()
  return { peak, pinch, popped: dmg.flat.some(Boolean) }
}

console.log('\n§2 the real truck into a resting rock at a held speed — core force / pinch [kN] by lateral offset [m]')
{
  const lats = [-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15]
  console.log('    mph' + lats.map(l => String(l).padStart(10)).join('') + '   popped')
  const rows = {}
  for (const mph of [5, 10, 15, 20, 25, 30, 40, 50]) {
    const r = []
    for (const lat of lats) r.push(await drive(mph, lat))
    rows[mph] = r
    console.log(String(mph).padStart(7) + r.map(x => `${(x.peak / 1000).toFixed(0)}/${(x.pinch / 1000).toFixed(0)}`.padStart(10)).join('') +
      `   ${r.filter(x => x.popped).length}/${lats.length}`)
  }
  const pops = (ms) => ms.reduce((n, m) => n + rows[m].filter(x => x.popped).length, 0)
  ok(pops([5, 10]) === 0, 'at 5-10 mph no line onto the rock pops a tire — crawling over it is not an incident')
  // Pop on pinch ENERGY (2026-10-31): below ~40 mph a hit is rarely enough work to split a tire.
  ok(pops([20, 25, 30]) <= 3, `at 20-30 mph few lines do (${pops([20, 25, 30])} of 21) — slowing down mostly saves the tire`)
  ok(pops([40, 50]) >= 4, `at 40-50 mph several do (${pops([40, 50])} of 14) — nailing a rock splits a fresh tire`)
  const hit = rows[50].find(x => x.popped), lat = lats[rows[50].indexOf(hit)]
  const again = await drive(50, lat)
  ok(again.peak === hit.peak && again.pinch === hit.pinch && again.popped,
    `the same hit replays to the same forces (${(hit.peak / 1000).toFixed(3)} / ${(hit.pinch / 1000).toFixed(3)} kN) and the same puncture`)
  const plain = await drive(50, lat, false)
  ok(!plain.popped && plain.peak === 0 && plain.pinch === 0, 'the same hit on the same rock WITHOUT the hazard flag pops nothing — the flag gates the path')
}

console.log('\n§3 DEC-531 (FEAT-340): each tire family scales today\'s pop thresholds — rock hits by `rock`, shock loads by `shock`')
{
  const STATIC = DamageModel.staticWheelLoad(RANGER_PARAMS)
  const withFamily = (fam) => { const P = structuredClone(RANGER_PARAMS); P._tireStrength = [null, TIRE_STRENGTH[fam], null, null]; return P }
  const vsOf = () => ({ rimForce: [0, 0, 0, 0], rimForceRoad: [0, 0, 0, 0], rimHazard: [0, 0, 0, 0], rimHazardSoft: [0, 0, 0, 0], rimHazardWork: [0, 0, 0, 0] })
  /** One step of `field` = n on corner 1 (then, for a rim strike, one quiet step so the event banks). */
  const hit = (P, set, cond = 1) => {
    const d = new DamageModel({ params: P }); d.set('tireFR', cond)
    const vs = vsOf(); set(vs); d.step(vs, P, DT)
    d.step(vsOf(), P, DT)
    return d.flat[1]
  }
  const edge = (P, f, set, cond) => !hit(P, vs => set(vs, f * 0.99), cond) && hit(P, vs => set(vs, f * 1.01), cond)
  const PINCH_N = D.rimPinchRoadMult * STATIC
  for (const [fam, { rock, shock }] of Object.entries(TIRE_STRENGTH)) {
    const P = withFamily(fam)
    ok(edge(P, POP_N * rock, (vs, n) => { vs.rimHazard[1] = n }), `${fam}: the rock core force pops at ${rock} × today (${(POP_N * rock / 1000).toFixed(0)} kN)`)
    ok(edge(P, PINCH_J * rock, (vs, n) => { vs.rimHazardWork[1] = n }), `${fam}: the rock pinch work pops at ${rock} × today (${PINCH_J * rock} J)`)
    ok(edge(P, PINCH_N * rock, (vs, n) => { vs.rimForceRoad[1] = n; vs.rimHazardSoft[1] = 1 }), `${fam}: a rim pinch on a ROCK pops at ${rock} × today (${(PINCH_N * rock / 1000).toFixed(0)} kN)`)
    ok(edge(P, PINCH_N * shock, (vs, n) => { vs.rimForceRoad[1] = n }), `${fam}: a rim pinch on the GROUND pops at ${shock} × today (${(PINCH_N * shock / 1000).toFixed(0)} kN)`)
    const d = new DamageModel({ params: P }), bumpAt40 = d.punctureThreshold(0.4) * shock
    const bump = (n) => { const m = new DamageModel({ params: P }); m.set('tireFR', 0.4); m._landBumpStop(1, n, P); return m.flat[1] }
    ok(!bump(bumpAt40 * 0.99) && bump(bumpAt40 * 1.01), `${fam}: a 40% tire's bump-stop pop at ${shock} × today (${(bumpAt40 / 1000).toFixed(1)} kN)`)
  }
  // The fitted tire publishes its family: src/parts.js _corner → params._tireStrength.
  const P = structuredClone(RANGER_PARAMS), ps = new PartsSystem({ params: P, damage: new DamageModel({ params: P }) })
  ps.start(); ps.fit('tireOffroad', 1, 'tireRL'); ps.fit('tireOld', 1, 'tireFL')
  ok(P._tireStrength[2] === TIRE_STRENGTH.offroad && P._tireStrength[0] === TIRE_STRENGTH.old && P._tireStrength[1] === TIRE_STRENGTH[PARTS[ps.fitted('tireFR')].family],
    'fitting a tire publishes its family\'s strength on its own corner only')
}

console.log(fail ? '\nFAIL — hazard punctures have drifted' : '\nPASS — a hard rock hit pops any tire; a crawl, or anything but a hazard, does not')
process.exit(fail)
