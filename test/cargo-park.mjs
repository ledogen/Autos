// GATE: BUG-279 — a loose load stays in the bed when the chassis strikes the ground at speed, and through a
// frame stall.
//
// Owner: "it looked like the car momentarily froze but the firewood in the bed kept moving then when the game
// caught up the firewood was outside of the truck and it exploded all over the place which cost me the mission."
//
// The cause: the chassis is a Box3D bullet, and the engine's swept (continuous) collision PARKS a fast body at
// its moment of impact inside a step, velocity kept, and drops the rest of the step. Every other body travels the
// whole step. A static strike (a belly on a crest, a bumper on a ditch lip) parks the chassis step after step
// while the firewood, touching nothing static, flies on at road speed: out over the cab, where the truck then
// drives into it. The fix (physics-engine.js _carryRiders, debris.js beforeStep's ride()): the cargo in the bed
// rides the chassis, and a rider loses the time its carrier's park takes.
//
// The strike is a static box across the road that only the CHASSIS meets (the tires ride the analytic flat
// ground, as they ride the analytic terrain in the game, so the hump is a belly/bumper strike, not a ramp).
//
// Checks:
//   (1) CONTROL — riders off and the BUG-317 split step off: the parks freeze the truck for many steps and the
//       load leaves the bed. (With the split on, a park costs a quarter step and riders off keeps 70 % aboard.)
//   (2) FIX — the same strike over LOAD_SEEDS pile layouts: the load stays in the bed (≥ 75 % of the bundles, all
//       layouts), and at most 2 layouts kick a bundle faster than the truck's launch speed (the control's truck
//       drives into its own load: 31 m/s bundles). A RATE, because one layout is a knife edge (BUG-317, measured):
//       main keeps 6–12 of 12 by layout at this strike, 81 % over 12 layouts with 1 fast bundle; the split step 78 %
//       with 2. A 27 m/s bumper strike on a 0.5 m wall stops the truck dead, and that alone throws bundles.
//   (3) STALL — main.js's accumulator through a 0.25 s, 1 s and 3 s frame (a hidden tab is the 3 s case: the
//       clamp makes them one): the catch-up steps are the same fixed steps, so the run ends in the IDENTICAL
//       state as one with no stall, at the same step count, with the load in the bed. A stall alone cannot part
//       the truck from its load.
//
// Run: node test/cargo-park.mjs
import fs from 'node:fs'
import * as THREE from 'three'
import { BED, truck, useGameHulls, load } from './lib/haul-rig.mjs'
import { stepPhysics } from '../src/physics.js'
import { DebrisSystem, inBedWell } from '../src/debris.js'
import { GROUP_TERRAIN } from '../src/physics-engine.js'

// main.js's loop constants, read from its source (main.js cannot be imported headless).
const MAIN = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
const PHYSICS_DT = 1 / +MAIN.match(/const PHYSICS_DT = 1 \/ (\d+)/)[1]
const MAX_FRAME_TIME = +MAIN.match(/const MAX_FRAME_TIME = ([\d.]+)/)[1]

let fail = 0
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fail = 1 }
const SPEED = 27   // m/s, 60 mph
const N = 12       // the stock's small end (HAUL_STOCK)

await useGameHulls()

/** A loaded truck launched at SPEED with its load, `hump` m of static box across the road 30 m ahead. */
async function rig (hump, riders = true, seed = 6) {
  const t = await truck()
  if (!riders) { t.engine.ride = () => {}; t.engine._looseNearSweeper = () => false }
  load(t, N, `haul:${seed}:gate:${N}`)
  if (hump) {
    const h = t.engine.createBody({ type: 'static', position: { x: 0, y: hump / 2, z: t.vs.position.z - 30 } })
    t.engine.addBox(h, { x: 3, y: hump / 2, z: 0.3 }, { friction: 0.6, group: GROUP_TERRAIN })
  }
  t.vs.handbrake = false
  t.vs.velocity.set(0, 0, -SPEED); t.vs.wheelOmega = [0, 1, 2, 3].map(() => SPEED / t.P.wheelRadius)
  for (const r of t.live) t.engine.setVelocity(r.body, { x: 0, y: 0, z: -SPEED }, { x: 0, y: 0, z: 0 })
  return t
}

const _d = new THREE.Vector3(), _bv = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _v = { x: 0, y: 0, z: 0 }, _w = { x: 0, y: 0, z: 0 }
/** Bundles in the well now, and the fastest one's speed relative to the bed under it. */
function bed (t) {
  const inv = t.vs.quaternion.clone().invert()
  let n = 0, rel = 0
  for (const r of t.live) {
    t.engine.getTransform(r.body, _p, _q)
    _d.copy(_p).sub(t.vs.position)
    if (!inBedWell(_p.copy(_d).applyQuaternion(inv), BED)) continue
    n++
    t.engine.getVelocity(r.body, _v, _w)
    _bv.copy(t.vs.angularVelocity).cross(_d).add(t.vs.velocity)   // the bed's own velocity under the bundle
    rel = Math.max(rel, Math.hypot(_v.x - _bv.x, _v.y - _bv.y, _v.z - _bv.z))
  }
  return { n, rel }
}

/** One fixed step, as main.js runs it (debris pre-step, then the physics step). Returns the chassis' advance
 *  as a fraction of the distance its velocity covers over the step (< 0.5 = parked). */
function step (t) {
  t.vs.throttle = 0.45
  const p0 = t.vs.position.clone(), v0 = t.vs.velocity.length()
  DebrisSystem.prototype.beforeStep.call(t.debris, t.chassis, BED)
  stepPhysics(t.vs, t.P, PHYSICS_DT, t.flat, t.ctx)
  const vexp = 0.5 * (v0 + t.vs.velocity.length()) * PHYSICS_DT
  return vexp > 0.1 ? t.vs.position.distanceTo(p0) / vexp : 1
}

async function strike (riders, seed, hump = 0.5) {
  const t = await rig(hump, riders, seed)
  let parked = 0, rel = 0, top = 0
  for (let s = 0; s < 4 * 60; s++) {
    if (step(t) < 0.5) parked++
    rel = Math.max(rel, bed(t).rel)
    for (const r of t.live) { t.engine.getVelocity(r.body, _v, _w); top = Math.max(top, Math.hypot(_v.x, _v.y, _v.z)) }
  }
  const out = { parked, aboard: bed(t).n, rel, top, v: t.vs.velocity.length() }
  t.engine.dispose()
  return out
}

console.log(`(1) control — riders off, ${N} bundles at ${SPEED} m/s over a 0.45 m belly strike:`)
{
  // DEC-845: 0.5 → 0.45 m. Parking is a knife edge in the hump's height; with the lighter sprung body 0.5 m glances (0 parks),
  // 0.45 m parks 23 steps (14 before). The fix below still meets the 0.5 m hump.
  const r = await strike(false, undefined, 0.45)
  ok(r.parked >= 8 && r.aboard <= N / 2,
    `the truck parks ${r.parked} steps and the load leaves the bed: ${r.aboard}/${N} aboard, fastest in the bed ${r.rel.toFixed(2)} m/s, fastest anywhere ${r.top.toFixed(1)} m/s (the gate sees the bug)`)
}
const LOAD_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
console.log(`(2) fix — the same strike, riders on, ${LOAD_SEEDS.length} pile layouts:`)
{
  let kept = 0, fast = 0, parked = 0, top = 0
  for (const seed of LOAD_SEEDS) {
    const r = await strike(true, seed)
    kept += r.aboard; parked = Math.max(parked, r.parked); top = Math.max(top, r.top)
    if (r.top >= SPEED + 1.5) fast++
  }
  const rate = kept / (N * LOAD_SEEDS.length)
  ok(rate >= 0.75, `${(100 * rate).toFixed(1)} % of the bundles in the bed after the strike (≥ 75 %; parked at most ${parked} steps)`)
  ok(fast <= 2, `${fast}/${LOAD_SEEDS.length} layouts kick a bundle faster than the truck was going (≤ 2; fastest ${top.toFixed(1)} m/s vs ${SPEED + 1.5})`)
}
console.log(`(3) stall — main.js's accumulator (PHYSICS_DT 1/${Math.round(1 / PHYSICS_DT)}, clamp ${MAX_FRAME_TIME} s):`)
{
  /** Drive 3 s of 60 Hz frames with one `stall`-second frame at 1.5 s; returns the step count and a state hash. */
  async function run (stall) {
    const t = await rig(0)
    let acc = 0, steps = 0
    for (let f = 0; f < 180; f++) {
      let ft = f === 90 ? stall : 1 / 60
      if (ft > MAX_FRAME_TIME) ft = MAX_FRAME_TIME
      acc += ft
      while (acc >= PHYSICS_DT) { step(t); steps++; acc -= PHYSICS_DT }
    }
    const h = [t.vs.position, t.vs.velocity].flatMap(v => [v.x, v.y, v.z])
    for (const r of t.live) { t.engine.getTransform(r.body, _p, _q); h.push(_p.x, _p.y, _p.z) }
    const out = { steps, aboard: bed(t).n, t }
    out.hash = h.map(x => x.toFixed(9)).join(',')
    return out
  }
  /** The no-stall reference, run to exactly `steps` steps. */
  async function ref (steps) {
    const t = await rig(0)
    for (let s = 0; s < steps; s++) step(t)
    const h = [t.vs.position, t.vs.velocity].flatMap(v => [v.x, v.y, v.z])
    for (const r of t.live) { t.engine.getTransform(r.body, _p, _q); h.push(_p.x, _p.y, _p.z) }
    t.engine.dispose()
    return h.map(x => x.toFixed(9)).join(',')
  }
  for (const stall of [0.25, 1, 3]) {
    const r = await run(stall)
    r.t.engine.dispose()
    ok(r.hash === await ref(r.steps) && r.aboard === N,
      `a ${stall} s frame: ${r.steps} steps, the same end state as ${r.steps} unstalled steps, ${r.aboard}/${N} aboard`)
  }
}
console.log(fail ? 'CARGO-PARK: FAIL' : 'CARGO-PARK: PASS')
process.exit(fail)
