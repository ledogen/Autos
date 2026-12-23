// GATE: FEAT-96 freight — a load STRAPPED (welded) in the bed.
//
// The freight job hands its load over at accept, already welded to the chassis at strapPose()
// (src/debris.js). What must hold:
//   1. the data joins up — every freight thing names a load, every load a registered model, and
//      nothing is posted from a blank "from" (owner, 2026-10-10);
//   2. strapPose is deterministic and seats every load ON the deck (rib crests), or on the
//      wheelhouse tops only when its strap-free width really is wider than the gap;
//   3. the weld holds: a 400 kg load drifts < 5 mm in the bed over a rough road at 15 m/s;
//   4. mass is real: the rear struts squat the same welded as with the same body resting loose;
//   5. teardown: removing the body takes the weld with it — body and joint counts back to baseline;
//   7. BUG-161: a welded load is part of the truck — its own tire never presses on it, even where
//      the wheel's query sphere overlaps it with a normal the n.y filter lets through;
//   8. BUG-161: …and stays on its seat when the engine's swept collision parks the chassis mid-step.
//   9. BUG-161: the marble statue (its real mass and box) squats the truck by exactly its weight on the springs,
//      and rides its seat through a launch, a hard stop and a dip at speed, costing no speed beyond its mass.

import * as THREE from 'three'
import { PROP_MODELS } from '../data/prop-models.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'
import { THINGS, SOURCES } from '../data/offers.js'
import { FREIGHT } from '../data/freight.js'
import { jobBadge } from '../src/offer-board.js'
import { createPhysicsEngine, GROUP_TERRAIN, GROUP_DEBRIS } from '../src/physics-engine.js'
import { stepPhysics, createVehicleChassis } from '../src/physics.js'
import { makeVehicleState } from '../src/vehicle-state.js'
import { computeStaticEquilibrium, mountLocal } from '../src/suspension.js'
import { RUNNING } from '../src/ignition.js'
import { strapPose, DebrisSystem } from '../src/debris.js'
import { splitPayout, rankTable, ECONOMY_PARAMS } from '../src/economy.js'
import { amountGrade } from '../src/par.js'
import { FREIGHT_TIP_MULT } from '../data/offers.js'

const DT = 1 / 60
const BED = DEFAULT_VEHICLE_MODEL.bed
let fail = 0
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fail = 1 }

// ── 1. the data ──────────────────────────────────────────────────────────────────────────────
console.log('data:')
const freight = THINGS.filter(t => t.family === 'freight')
ok(freight.length > 0 && freight.every(t => FREIGHT[t.load]), `every freight thing (${freight.length}) names a load in data/freight.js`)
ok(Object.values(FREIGHT).every(r => PROP_MODELS[r.model]), 'every load is a registered model')
ok(freight.every(t => t.pools.length > 0 && t.pools.every(k => SOURCES[k]?.families.includes('freight'))),
  'every freight thing has a shipper, and each shipper posts freight')
ok(freight.every(t => t.massKg[0] > 0 && t.massKg[1] >= t.massKg[0]), 'every freight thing has a real mass range')
const badges = ['delivery', 'freight', 'fragile', 'haul'].map(f => jobBadge({ family: f, shape: 'courier' }))
  .concat(jobBadge({ family: 'delivery', shape: 'fetch' }))
ok(new Set(badges).size === badges.length && jobBadge({ family: 'papers' }) === 'P',
  `card badges are distinct (${badges.join(' ')}); Larry is P`)

// ── 1b. freight's pay curve: tips less, base untouched (owner, 2026-10-11); ranks on kg (FEAT-138) ─
console.log('pay:')
const lineSame = [0.5, 0.77, 1, 1.2, 2].every(r => JSON.stringify(splitPayout(180, r, 1)) === JSON.stringify(splitPayout(180, r, 1, 1, 1)))
ok(lineSame, 'tipMult 1 is the ordinary line, to the cent')
const fS = splitPayout(230, ECONOMY_PARAMS.RANK_TABLE.time[0].S, 1, 1, FREIGHT_TIP_MULT), cS = splitPayout(230, ECONOMY_PARAMS.RANK_TABLE.time[0].S, 1)
ok(fS.base === cS.base && Math.abs(fS.total - fS.base * (1 + FREIGHT_TIP_MULT)) < 0.011,
  `freight at S pace pays base × ${1 + FREIGHT_TIP_MULT} ($${fS.total}), courier/haul base × 2 ($${cS.total}) on the same par`)
// The letter is the kg DELIVERED (economy.js RANK_TABLE.freight, PROVISIONAL) — the clock never ranks it.
const F = rankTable('freight', 1), kgs = Object.values(FREIGHT).map(r => r.massKg)
// R-18 (2026-10-24): B is 300 kg (FEAT-69) and C is ZERO — every strapped load earns at least ½ a deed, none is D.
ok(amountGrade(785, F) === 'S' && amountGrade(670, F) === 'A' && amountGrade(455, F) === 'B'
  && amountGrade(330, F) === 'B' && amountGrade(80, F) === 'C',
  `freight letters by kg: cinder blocks 785 S · concrete 670 A · ties 455 B · plywood 330 B · propane 80 C (${kgs.filter(k => amountGrade(k, F) !== 'D').length}/${kgs.length} built loads clear C)`)

// ── 2. strapPose ─────────────────────────────────────────────────────────────────────────────
console.log('strapPose:')
const halfOf = (r) => { const [x, y, z] = PROP_MODELS[r.model].collision.size; return { x: x / 2, y: y / 2, z: z / 2 } }
let seated = true, onWh = []
for (const [k, r] of Object.entries(FREIGHT)) {
  const h = halfOf(r), p = strapPose(BED, h)
  const bottom = p.y - h.y, wide = h.x > BED.wheelhouseHalfW
  if (JSON.stringify(p) !== JSON.stringify(strapPose(BED, h))) seated = false
  if (Math.abs(bottom - (wide ? BED.wheelhouseY : BED.floorY)) > 1e-9) seated = false
  if (wide) onWh.push(k)
}
ok(seated, 'every load sits on the rib crests (or the wheelhouse tops if wider than the gap), same pose every call')
ok(onWh.length < Object.keys(FREIGHT).length / 2, `only genuinely wide loads ride the wheelhouses: ${onWh.join(', ')}`)
// The strap trap: a pallet's straps read 1.40 m wide on the mesh; judged on that it would ride 207 mm up.
const pal = halfOf(FREIGHT.pottingSoilPallet)
ok(Math.abs(strapPose(BED, { ...pal, x: 0.70 }, pal.x).y - pal.y - BED.floorY) < 1e-9, 'a 1.0 m pallet with 1.4 m straps still sits on the deck')

// ── 3–5. physics ─────────────────────────────────────────────────────────────────────────────
async function truck (bumpy, dip = null) {
  const P = { ...RANGER_PARAMS }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: dip ? -300 : -5, z: 0 } })   // a dip runs below y 0
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  const vs = makeVehicleState(P, RUNNING)
  const eq = computeStaticEquilibrium(P)
  vs.position.set(0, eq.bodyY, 1000)
  vs.strutComp = [...eq.strutComp]
  const chassis = createVehicleChassis(engine, vs, P, { bed: BED })
  // The wheels read an analytic road (the chassis box never touches it): ±4 cm of washboard + swell.
  const gy = (x, z) => bumpy ? 0.04 * Math.sin(z * 1.7) + 0.03 * Math.sin(z * 0.53 + x * 0.9) : 0
  const road = dip ? (cx, cy, cz, r) => {   // `dip` (z → ground y): the normal off its slope
    const n = new THREE.Vector3(0, 1, (dip(cz - 0.05) - dip(cz + 0.05)) / 0.1).normalize(), d = (dip(cz) + r - cy) * n.y
    return d > 0 ? [{ normal: n, depth: d, contactPoint: new THREE.Vector3(cx, dip(cz), cz) }] : []
  } : (cx, cy, cz, r) => {
    const d = gy(cx, cz) + r - cy
    return d > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: d, contactPoint: new THREE.Vector3(cx, gy(cx, cz), cz) }] : []
  }
  return { P, engine, vs, chassis, step: () => stepPhysics(vs, P, DT, road, { engine, chassis }) }
}
const LOAD = { x: 0.5, y: 0.3, z: 0.6 }, KG = 400
const LOCAL = strapPose(BED, LOAD)
function addLoad (t, lift = 0) {
  const p = new THREE.Vector3(LOCAL.x, LOCAL.y + lift, LOCAL.z).applyQuaternion(t.vs.quaternion).add(t.vs.position)
  const b = t.engine.createBody({ type: 'dynamic', position: p, quaternion: t.vs.quaternion })
  t.engine.addBox(b, LOAD, { density: KG / (8 * LOAD.x * LOAD.y * LOAD.z), friction: 0.6, group: GROUP_DEBRIS })
  return { b, p }
}
const rearComp = (t) => (t.vs.strutComp[2] + t.vs.strutComp[3]) / 2

console.log('physics:')
// 4. mass is real — welded vs the same box resting loose (2 cm drop onto the crests).
const tl = await truck(false), loose = addLoad(tl, 0.02)
for (let i = 0; i < 240; i++) tl.step()
const tw = await truck(false), base = tw.engine.counters()
const w = addLoad(tw)
tw.engine.createWeldJoint(tw.chassis, w.b, w.p)
const welded = tw.engine.counters()
for (let i = 0; i < 240; i++) tw.step()
const dl = rearComp(tl), dw = rearComp(tw)
ok(Math.abs(dl - dw) < 0.003, `rear struts squat the same welded as loose (${(dw * 1000).toFixed(1)} vs ${(dl * 1000).toFixed(1)} mm)`)
// 5. teardown.
ok(welded.joints === base.joints + 1 && welded.bodies === base.bodies + 1, 'strapping adds one body and one joint')
tw.engine.destroyBody(w.b)
const after = tw.engine.counters()
ok(after.bodies === base.bodies && after.joints === base.joints, `removing the load takes the weld with it (bodies ${after.bodies}/${base.bodies}, joints ${after.joints}/${base.joints})`)
tl.engine.dispose(); tw.engine.dispose()

// 3. the weld holds over a rough road at speed.
const tr = await truck(true)
const r = addLoad(tr)
tr.engine.createWeldJoint(tr.chassis, r.b, r.p)
tr.vs.velocity.set(0, 0, -15)
tr.vs.wheelOmega = [0, 1, 2, 3].map(() => 15 / tr.P.wheelRadius)
let drift = 0, finite = true
const bp = new THREE.Vector3(), bq = new THREE.Quaternion(), rel = new THREE.Vector3(), qi = new THREE.Quaternion()
for (let i = 0; i < 300; i++) {
  tr.vs.throttle = 0.35
  tr.step()
  tr.engine.getTransform(r.b, bp, bq)
  rel.copy(bp).sub(tr.vs.position).applyQuaternion(qi.copy(tr.vs.quaternion).invert())
  drift = Math.max(drift, rel.distanceTo(LOCAL))
  if (![bp.x, bp.y, bp.z, tr.vs.position.y].every(Number.isFinite)) finite = false
}
ok(finite, 'no NaN over 5 s of rough road')
ok(drift < 0.005, `400 kg welded drifts ${(drift * 1000).toFixed(2)} mm in the bed over a rough road at 15 m/s (< 5)`)
tr.engine.dispose()

// 6. BUG-101: drawn WITH the truck when a frame carries several steps (a loaded machine). main.js snapshots the
// truck's render pose (_prevRenderPos) and the debris' (DebrisSystem.beforeStep) on EVERY step, just before
// stepPhysics, and draws both at the same alpha (debrisSystem.update(_renderAlpha)). A snapshot taken once per
// frame instead would draw the load (k − 1) steps behind the bed. The truck side is main.js's formula, restated.
const td = await truck(true), d = addLoad(td)
td.engine.createWeldJoint(td.chassis, d.b, d.p)
td.vs.velocity.set(0, 0, -15)
td.vs.wheelOmega = [0, 1, 2, 3].map(() => 15 / td.P.wheelRadius)
const rec = { body: d.b, mesh: new THREE.Object3D(), prevP: new THREE.Vector3(), prevQ: new THREE.Quaternion(), cargo: false }
const deb = { _eng: td.engine, _live: [rec] }
const tPrev = new THREE.Vector3(), tPrevQ = new THREE.Quaternion(), tDrawn = new THREE.Vector3(), tDrawnQ = new THREE.Quaternion()
let lagMax = 0, onceMax = 0
for (let f = 0; f < 120; f++) {
  const k = 1 + (f % 4), alpha = [0, 0.3, 0.7, 0.99][Math.floor(f / 4) % 4]   // every k meets every alpha
  const frameStart = td.vs.position.clone()
  for (let s = 0; s < k; s++) {
    td.vs.throttle = 0.35
    tPrev.copy(td.vs.position); tPrevQ.copy(td.vs.quaternion)
    DebrisSystem.prototype.beforeStep.call(deb, td.chassis, BED)
    td.step()
  }
  tDrawn.copy(tPrev).lerp(td.vs.position, alpha); tDrawnQ.copy(tPrevQ).slerp(td.vs.quaternion, alpha)
  DebrisSystem.prototype.update.call(deb, alpha)
  rel.copy(rec.mesh.position).sub(tDrawn).applyQuaternion(qi.copy(tDrawnQ).invert())
  lagMax = Math.max(lagMax, rel.distanceTo(LOCAL))
  if (k === 4) onceMax = Math.max(onceMax, tDrawn.distanceTo(frameStart.lerp(td.vs.position, alpha)))   // what a per-frame snapshot would be off by
}
ok(lagMax < 0.008, `drawn load sits in the drawn bed at 1–4 steps a frame, 15 m/s: ${(lagMax * 1000).toFixed(2)} mm off its strap pose (< 8; a once-a-frame snapshot would be ${onceMax.toFixed(2)} m behind)`)
td.engine.dispose()

// 7. BUG-161 / BUG-165: a small block level with the RR hub, its center r + 3 cm off the hub. INBOARD (2 cm inside the
// wheel's query sphere, wholly inboard of the tread: the freight-strap setup BUG-161 used) the tire never presses it,
// loose or welded, at any ride height or at ±30° of roll — the query is cut to the tire's width (BUG-165). AHEAD of the
// tread (inside the width, normal horizontal so the n.y < −0.1 filter passes it) a loose block is pressed, the control
// that the query still sees debris at the tread, and the same block welded to the chassis is not (BUG-161).
const _zAxis = new THREE.Vector3(0, 0, 1)
async function tirePushes (weld, where, rollDeg = 0, comp = null) {
  const t = await truck(false)
  for (let i = 0; i < 60; i++) t.step()
  if (comp !== null) t.vs.strutComp[3] = comp
  t.vs.quaternion.setFromAxisAngle(_zAxis, rollDeg * Math.PI / 180)
  const m = mountLocal(3, t.P), half = { x: 0.05, y: 0.1, z: 0.1 }
  const inward = -Math.sign(m.x), off = t.P.wheelRadius - 0.02
  const hubY = m.y - (t.P.suspensionRestLengthRear - t.vs.strutComp[3])
  const local = where === 'inboard' ? new THREE.Vector3(m.x + inward * (off + half.x), hubY, m.z)
    : new THREE.Vector3(m.x, hubY, m.z - (off + half.z))
  const p = local.applyQuaternion(t.vs.quaternion).add(t.vs.position)
  const b = t.engine.createBody({ type: 'dynamic', position: p, quaternion: t.vs.quaternion })
  const pts = []; for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) pts.push(x * half.x, y * half.y, z * half.z)
  t.engine.addHull(b, new Float32Array(pts), { density: 5 / (8 * half.x * half.y * half.z), group: GROUP_DEBRIS })   // a hull: the wheel query has no box pair test
  if (weld) t.engine.createWeldJoint(t.chassis, b, p)
  let n = 0
  const ai = t.engine.applyImpulse.bind(t.engine)
  t.engine.applyImpulse = (h, j, pt) => { if (h === b) n++; return ai(h, j, pt) }
  t.step()
  t.engine.dispose()
  return n
}
const pushAhead = await tirePushes(false, 'ahead'), pushWelded = await tirePushes(true, 'ahead')
ok(pushAhead > 0 && pushWelded === 0, `BUG-161: the tire presses a loose block ahead of its tread (${pushAhead} pushes) and never the same block welded to the chassis (${pushWelded})`)
let inboardPushes = 0, inboardRuns = 0
for (const roll of [-30, -15, 0, 15, 30]) for (const comp of [0, 0.12, RANGER_PARAMS.suspensionTravelRear]) {
  inboardPushes += await tirePushes(false, 'inboard', roll, comp); inboardRuns++
}
ok(inboardPushes === 0, `BUG-165: a LOOSE block inboard of the tread, inside the query sphere, is never pressed: ${inboardPushes} pushes over ${inboardRuns} poses (roll ±30°, strut 0 → bump stop)`)

// 8. BUG-161: a hard body strike. The chassis is a bullet: its sweep meets a bank inside the step and the engine parks
// it at the moment of impact, speed kept, while the welded load (a bullet too, as DebrisSystem flags it in the bed, so
// the truck's sweep skips it) makes the whole step. The cargo soak's worst (seed 198355854, the truck sideways at
// 13 m/s, parked at 0.21 of its step) left the load 174 mm off its seat. The adapter puts it back (_projectWelds).
// Here: sideways at 13 m/s, the widest body point 0.10 m short of a wall, so the sweep stops near half a step.
const ts = await truck(false)
for (let i = 0; i < 60; i++) ts.step()
const sl = addLoad(ts)
ts.engine.createWeldJoint(ts.chassis, sl.b, sl.p)
ts.engine.setBullet(sl.b, true)
const V = 13, SLAB_HALF_W = 0.85
const wall = ts.engine.createBody({ type: 'static', position: { x: ts.vs.position.x + SLAB_HALF_W + 0.10 + 0.5, y: ts.vs.position.y, z: ts.vs.position.z } })
ts.engine.addBox(wall, { x: 0.5, y: 1, z: 4 }, { group: GROUP_TERRAIN })
ts.vs.velocity.set(V, 0, 0)
ts.engine.setVelocity(sl.b, { x: V, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
const sx0 = ts.vs.position.x
ts.step()
const sAdv = (ts.vs.position.x - sx0) / (V * DT)
ts.engine.getTransform(sl.b, bp, bq)
const sOff = rel.copy(bp).sub(ts.vs.position).applyQuaternion(qi.copy(ts.vs.quaternion).invert()).distanceTo(LOCAL)
ok(sAdv < 0.9, `the strike parks the chassis inside the step (advance ${sAdv.toFixed(2)} of its step, < 0.9) — the case below is live`)
ok(sOff < 0.012, `BUG-161: the welded load stays on its seat through the parked step: ${(sOff * 1000).toFixed(1)} mm (< 12; unprojected it is the step's shortfall)`)
ts.engine.dispose()

// 9. BUG-161: the owner saw the marble statue lag behind the truck, squat the rear and slow it. Laden vs unladen, the
// same inputs: the statue as main.js loads it (FREIGHT.sculptureB's mass, the registry box) at strapPose, welded.
// Static: its weight splits by the axle lever (seat at body z 1.025, axles at −1.282 / +1.568: 81 % rear, 874 N a rear
// corner), so the rear struts go down 874 N / 33 kN/m = 26.5 mm and the front 6.2 mm (measured 26.7 / 6.0). The 0.6 m,
// 20 m cosine dip at 20 m/s pulls v²·(depth/2)·(2π/L)² = 11.8 m/s² at its bottom, 2.2 g in all, so the laden truck
// may squat its static Δ × 2.2 there (measured 61 mm, 2.3×: it is in the bump stop).
const STATUE = FREIGHT.sculptureB, SZ = PROP_MODELS[STATUE.model].collision.size
const SH = { x: SZ[0] / 2, y: SZ[1] / 2, z: SZ[2] / 2 }, SSEAT = strapPose(BED, SH)
async function statueRun (laden, dip, drive, steps) {
  const t = await truck(false, dip)
  let b = null
  if (laden) {
    const p = new THREE.Vector3(SSEAT.x, SSEAT.y, SSEAT.z).applyQuaternion(t.vs.quaternion).add(t.vs.position)
    b = t.engine.createBody({ type: 'dynamic', position: p, quaternion: t.vs.quaternion })
    t.engine.addBox(b, SH, { density: STATUE.massKg / (8 * SH.x * SH.y * SH.z), friction: 0.6, restitution: 0.1, group: GROUP_DEBRIS })
    t.engine.createWeldJoint(t.chassis, b, p)
    t.engine.setBullet(b, true)   // as DebrisSystem flags it in the bed
  }
  t.vs.parked = false
  for (let i = 0; i < 180; i++) t.step()   // settle 3 s
  const out = []
  for (let i = 0; i < steps; i++) {
    drive(t.vs, i)
    if (i === 0 && b) t.engine.setVelocity(b, t.vs.velocity, t.vs.angularVelocity)
    t.step()
    const r = { rear: (t.vs.strutComp[2] + t.vs.strutComp[3]) / 2, front: (t.vs.strutComp[0] + t.vs.strutComp[1]) / 2, speed: -t.vs.velocity.z, off: 0 }
    if (b) { t.engine.getTransform(b, bp, bq); r.off = rel.copy(bp).sub(t.vs.position).applyQuaternion(qi.copy(t.vs.quaternion).invert()).distanceTo(SSEAT) }
    out.push(r)
  }
  t.engine.dispose()
  return out
}
const zF = mountLocal(0, RANGER_PARAMS).z, zR = mountLocal(2, RANGER_PARAMS).z, share = (SSEAT.z - zF) / (zR - zF)
const wantR = STATUE.massKg * 9.81 * share / 2 / RANGER_PARAMS.suspensionStiffnessRear
const wantF = STATUE.massKg * 9.81 * (1 - share) / 2 / RANGER_PARAMS.suspensionStiffnessFront
const [su, sl0] = [await statueRun(false, null, () => {}, 30), await statueRun(true, null, () => {}, 30)]
const gotR = sl0.at(-1).rear - su.at(-1).rear, gotF = sl0.at(-1).front - su.at(-1).front
ok(Math.abs(gotR - wantR) < 0.001 && Math.abs(gotF - wantF) < 0.001,
  `the ${STATUE.massKg} kg statue squats the rear struts ${(gotR * 1000).toFixed(1)} mm (its weight on the springs: ${(wantR * 1000).toFixed(1)}) and the front ${(gotF * 1000).toFixed(1)} (${(wantF * 1000).toFixed(1)}), each within 1 mm — its mass counted once`)
const ls = await statueRun(true, null, (vs, i) => { vs.throttle = i < 240 ? 1 : 0; vs.brake = i < 240 ? 0 : 1 }, 330)
ok(Math.max(...ls.map(r => r.off)) < 0.001, `it rides its seat through a full-throttle launch to ${ls[239].speed.toFixed(1)} m/s and a full stop: ${(Math.max(...ls.map(r => r.off)) * 1000).toFixed(2)} mm off (< 1)`)
const DV = 20, DD = 0.6, DL = 20, DZ0 = 970
const dipY = (z) => { const u = (DZ0 - z) / DL; return u > 0 && u < 1 ? -DD * 0.5 * (1 - Math.cos(2 * Math.PI * u)) : 0 }
const cruise = (vs, i) => { if (i === 0) { vs.velocity.set(0, 0, -DV); vs.wheelOmega = [0, 1, 2, 3].map(() => DV / RANGER_PARAMS.wheelRadius) } vs.throttle = 0.35 }
const [dipU, dipL] = [await statueRun(false, dipY, cruise, 240), await statueRun(true, dipY, cruise, 240)]
const dipG = 1 + DV * DV * DD / 2 * (2 * Math.PI / DL) ** 2 / 9.81
const dipSquat = Math.max(...dipL.map((r, i) => r.rear - dipU[i].rear)), dipOff = Math.max(...dipL.map(r => r.off))
ok(dipOff < 0.002, `through a ${DD} m dip at ${DV} m/s (${dipG.toFixed(1)} g at its bottom) it stays ${(dipOff * 1000).toFixed(2)} mm off its seat (< 2)`)
// DEC-845: 1.15 → 1.3. The hubs' mass is off the springs, so the laden rear peaks at 0.254 m of its 0.25 m travel instead of 0.263:
// the bump stop, which held the old figure down, barely acts. A separate-mass quarter car gives the same two peaks (0.255, 0.262).
ok(dipSquat < wantR * dipG * 1.3, `…squats the rear at most ${(dipSquat * 1000).toFixed(0)} mm more than unladen (its weight × ${dipG.toFixed(1)} g = ${(wantR * dipG * 1000).toFixed(0)}, + 30 %)`)
ok(dipU.at(-1).speed - dipL.at(-1).speed < 0.3, `…and leaves it at ${dipL.at(-1).speed.toFixed(2)} m/s against ${dipU.at(-1).speed.toFixed(2)} unladen on the same throttle (< 0.3 slower)`)

console.log(fail ? '\nFREIGHT-STRAP: FAILED' : '\nFREIGHT-STRAP: all checks passed')
process.exit(fail)
