// GATE (BUG-318): the menu show (main.js _menuShow) with the boss's expedition load welded in the bed.
// Replays the show headless on flat ground: truck dropped SHOW.dropH, parked, engine off, the lift rock under the
// front-left wheel, the kit strapped as _loadFreight straps it, and the bed rocks on the show's clock.
// What must hold: the parked truck holds dead still over 30..60 s with the kit alone and with the rocks alone. Rocks ON the kit
// (what BUG-318 saw: it crept and rocked forever) is reported, not asserted: main.js no longer drops them there.
import fs from 'node:fs'
import * as THREE from 'three'
globalThis.ProgressEvent ??= class extends Event { constructor (t, o = {}) { super(t); Object.assign(this, o) } }
THREE.DefaultLoadingManager.setURLModifier(u => u.startsWith('data:') ? u
  : 'data:application/octet-stream;base64,' + fs.readFileSync(new URL('../' + u, import.meta.url)).toString('base64'))

const { RANGER_PARAMS } = await import('../data/ranger.js')
const { DEFAULT_VEHICLE_MODEL } = await import('../data/vehicle-models.js')
const { PROP_MODELS } = await import('../data/prop-models.js')
const { FREIGHT } = await import('../data/freight.js')
const { createPhysicsEngine, GROUP_TERRAIN, GROUP_STATIC } = await import('../src/physics-engine.js')
const { stepPhysics, createVehicleChassis } = await import('../src/physics.js')
const { makeVehicleState } = await import('../src/vehicle-state.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { OFF } = await import('../src/ignition.js')
const { DebrisSystem, strapPose } = await import('../src/debris.js')
const { menuCamLocal } = await import('../data/menu-places.js')
const { buildLiftRock, dropBedRock, SHOW } = await import('../src/stage.js')

const DT = 1 / 60, BED = DEFAULT_VEHICLE_MODEL.bed
let fail = 0
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fail = 1 }

async function show (KIT, ROCKS) {
  const P = { ...RANGER_PARAMS }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]; P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 } })
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  const eq = computeStaticEquilibrium(P)
  const vs = makeVehicleState(P, OFF)
  vs.position.set(0, eq.bodyY, 0); vs.strutComp = [...eq.strutComp]
  const chassis = createVehicleChassis(engine, vs, P, { bed: BED })
  const debris = new DebrisSystem(engine, new THREE.Scene())
  await debris.load('rock')

  // The kit, as _loadFreight straps it (floorSeated → width 0).
  if (KIT) {
    const row = FREIGHT.expeditionLoad, kind = 'freight:expeditionLoad'
    await debris.load(kind, { model: row.model, massKg: row.massKg, friction: 0.6, restitution: 0.1, box: true })
    const pose = strapPose(BED, debris.halfExtents(kind), PROP_MODELS[row.model].floorSeated ? 0 : undefined)
    const at = new THREE.Vector3(pose.x, pose.y, pose.z).applyQuaternion(vs.quaternion).add(vs.position)
    const body = debris.spawn(kind, at, { x: 0, y: 0, z: 0 }, { spin: { x: 0, y: 0, z: 0 }, quaternion: vs.quaternion,
      pinned: true, noDamage: true, massKg: row.massKg })
    engine.createWeldJoint(chassis, body, at)
  }
  // The show's first frame: the lift rock under the front-left wheel, the truck raised dropH, parked.
  const tgt = menuCamLocal(RANGER_PARAMS).target   // main.js: the rock sits under the shot's target, on the ground
  const rock = buildLiftRock(engine, new THREE.Scene(), tgt.x, 0, tgt.z)
  vs.position.y += SHOW.dropH
  vs.handbrake = true; vs.parked = true; vs.throttle = 0; vs.brake = 0; vs.steerAngle = 0
  const contacts = (cx, cy, cz, r) => {
    const hits = []
    const d = r - cy
    if (d > 0) hits.push({ normal: new THREE.Vector3(0, 1, 0), depth: d, contactPoint: new THREE.Vector3(cx, 0, cz) })
    for (const h of engine.contactSphere({ x: cx, y: cy, z: cz }, r, { collidesWith: GROUP_STATIC })) {
      if (h.body === rock.body) hits.push({ normal: h.normal, depth: h.depth, contactPoint: h.contactPoint, sizeR: h.sizeR })
    }
    return hits
  }
  const ctx = { engine, chassis }
  const rocks = []
  const e = new THREE.Euler()
  let t = 0
  const rows = []
  for (let i = 0; i < 60 / DT; i++) {
    debris.beforeStep(chassis, BED)
    stepPhysics(vs, P, DT, contacts, ctx)
    t += DT
    const n = rocks.length
    if (ROCKS && n < SHOW.rockN && t >= SHOW.rocksAt + n * SHOW.rockGap) { const b = dropBedRock(debris, vs, n); if (b) rocks.push(b) }
    e.setFromQuaternion(vs.quaternion, 'YXZ')
    rows.push({ t, z: vs.position.z, pitch: e.x * 180 / Math.PI, v: vs.velocity.z })
  }
  engine.dispose()
  // Late window (30..60 s): the truck should be dead still.
  const late = rows.filter(r => r.t >= 30)
  const span = (k) => Math.max(...late.map(r => r[k])) - Math.min(...late.map(r => r[k]))
  return { travelMm: span('z') * 1000, pitchDeg: span('pitch'), vMaxMms: Math.max(...late.map(r => Math.abs(r.v))) * 1000 }
}
const fmt = (r) => `travel ${r.travelMm.toFixed(1)} mm, pitch ${r.pitchDeg.toFixed(3)}°, |v| max ${r.vMaxMms.toFixed(2)} mm/s over 30..60 s`
const still = (r) => r.travelMm < 1 && r.pitchDeg < 0.01

const kit = await show(true, false), rocks = await show(false, true), both = await show(true, true)
ok(still(kit), `the kit alone (what main.js shows after a win): ${fmt(kit)}`)
ok(still(rocks), `the show's rocks alone (every other menu): ${fmt(rocks)}`)
console.log(`  · report: rocks dropped onto the kit (the BUG-318 menu, now refused in main.js): ${fmt(both)}`)
process.exit(fail)
