// FEAT-399 (DEC-724): the filming rigs' maths: tripod aim, orbit, chase goal, damping, fly, slow-mo dt scaling.
import { dampTo, dampAngle, aimAngles, lookDir, orbitPoint, chaseGoal, stepDt, flyStep, TAKE_F, takeFrame, takeDuration, sampleTake } from '../src/film-rigs.js'
let bad = 0
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m) } }
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e

// tripod aim: the look direction from the aim angles points at the target, for targets in every quadrant
for (const to of [{ x: 10, y: 3, z: -20 }, { x: -7, y: -2, z: 5 }, { x: 0, y: 5, z: 12 }, { x: -9, y: 0, z: -9 }]) {
  const from = { x: 1, y: 2, z: 3 }, a = aimAngles(from, to), d = lookDir(a.yaw, a.pitch)
  const v = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, l = Math.hypot(v.x, v.y, v.z)
  ok(near(d.x, v.x / l) && near(d.y, v.y / l) && near(d.z, v.z / l), `aim at ${JSON.stringify(to)}`)
}
// angle damping takes the short way round the wrap (3.1 -> -3.1 is 0.083 rad apart, not 6.2)
ok(dampAngle(3.1, -3.1, 0.2, 0.2) > 3.1 || dampAngle(3.1, -3.1, 0.2, 0.2) < -3, 'dampAngle wraps')
ok(dampAngle(1, 2, 0, 0.016) === 2 && dampTo(1, 2, 0, 0.016) === 2, 'weight 0 is raw')
ok(near(dampTo(0, 1, 0.5, 0.5), 1 - Math.exp(-1)), 'one time constant')
ok(near(dampTo(0, 1, 0.3, 0.1) , 1 - Math.exp(-0.1 / 0.3)) && near(dampTo(dampTo(0, 1, 0.3, 0.05), 1, 0.3, 0.05), dampTo(0, 1, 0.3, 0.1)), 'frame-rate independent')

// orbit: constant horizontal radius, height offset, quarter turn lands on +X
const c = { x: 5, y: 1, z: -4 }
for (let i = 0; i < 12; i++) { const p = orbitPoint(c, 9, 2.5, i * 0.5); ok(near(Math.hypot(p.x - c.x, p.z - c.z), 9) && near(p.y, 3.5), `orbit radius at ${i}`) }
const q = orbitPoint(c, 9, 0, Math.PI / 2); ok(near(q.x, 14) && near(q.z, -4), 'orbit quarter turn')

// chase goal: behind the heading, up, right is the truck's right (heading -Z => right is +X)
const g = chaseGoal({ x: 0, y: 0, z: 0 }, 0, -1, { dist: 7, height: 2.5, side: 2 })
ok(near(g.x, 2) && near(g.y, 2.5) && near(g.z, 7), 'chase goal behind and to the right')

// slow-mo: the accumulator input scales; the step stays fixed. 2 s of wall time at 0.25 -> 0.5 s of physics = 60 steps of 1/120
const STEP = 1 / 120
for (const [s, want] of [[1, 240], [0.25, 60], [0, 0], [-1, 0]]) {
  let acc = 0, steps = 0
  for (let i = 0; i < 120; i++) { acc += stepDt(1 / 60, s); while (acc >= STEP - 1e-12) { acc -= STEP; steps++ } }
  ok(steps === want, `scale ${s}: ${steps} steps, want ${want}`)
}

// fly: stick forward moves along the look direction; stop input decays; weight 0 is instant
const s = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 }
flyStep(s, { fwd: 1, right: 0, up: 0, yawRate: 0, pitchRate: 0 }, 20, 0, 1)
ok(near(s.z, -20) && near(s.x, 0), 'fly forward at yaw 0 is -Z')
flyStep(s, { fwd: 0, right: 1, up: 0, yawRate: 0, pitchRate: 0 }, 20, 0, 1)
ok(near(s.x, 20), 'fly right at yaw 0 is +X')
const e = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 }
flyStep(e, { fwd: 1, right: 0, up: 0, yawRate: 0, pitchRate: 9 }, 20, 0.3, 1)
ok(e.pitch <= 1.55 && e.vz > -20, 'pitch clamped, velocity eased')
// FEAT-391 take: record a synthetic drive (straight line at 20 m/s, yaw turning, wheels spinning through the 2 pi wrap),
// then sample between frames and check every channel lands where the motion puts it.
const W = 0.37, state = t => {
  const yaw = 0.3 * t, ph = ((20 / W) * t) % (Math.PI * 2)
  return { position: { x: 20 * t, y: 1, z: -3 * t }, quaternion: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    velocity: { x: 20, y: 0, z: -3 }, wheelPhase: [ph, ph, ph, ph], wheelSteerAngles: [0.1 * t, 0.12 * t, 0, 0], strutComp: [0.01 * t, 0, 0, 0], brake: t > 1 ? 1 : 0 }
}
const fr = []
for (let i = 0; i <= 120; i++) fr.push(...takeFrame(state(i / 60), i / 60))
ok(fr.length === 121 * TAKE_F && near(takeDuration(fr), 2), 'take: 121 frames, 2 s')
const out = { position: {}, quaternion: {}, velocity: {}, wheelPhase: [], wheelSteerAngles: [], strutComp: [] }
for (const t of [0, 0.25 / 60, 0.5, 1.0137, 1.99]) {
  sampleTake(fr, t, out); const w = state(t)
  ok(Math.abs(out.position.x - w.position.x) < 2e-4 && Math.abs(out.position.z - w.position.z) < 2e-4, `take pos at ${t}`)
  ok(Math.abs(out.quaternion.y - w.quaternion.y) < 1e-3 && near(Math.hypot(out.quaternion.x, out.quaternion.y, out.quaternion.z, out.quaternion.w), 1), `take quat at ${t}`)
  const dph = Math.abs(((out.wheelPhase[0] - w.wheelPhase[0]) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI)
  ok(dph < 1e-3, `take wheel phase at ${t} (short way round the wrap): off ${dph}`)
  ok(Math.abs(out.wheelSteerAngles[1] - w.wheelSteerAngles[1]) < 2e-4 && Math.abs(out.strutComp[0] - w.strutComp[0]) < 2e-4, `take steer + strut at ${t}`)
}
sampleTake(fr, 9, out); ok(near(out.position.x, 40, 1e-3) && out.brake === 1, 'take clamps past the end')
sampleTake(fr, -1, out); ok(near(out.position.x, 0), 'take clamps before the start')
// a quaternion sign flip between frames (q and -q are the same pose) must not swing the truck through 360 deg
const flip = [...takeFrame(state(0), 0), ...takeFrame(state(0), 1)]
for (let k = 4; k < 8; k++) flip[TAKE_F + k] = -flip[TAKE_F + k]
sampleTake(flip, 0.5, out); ok(near(Math.abs(out.quaternion.w), 1, 1e-6), 'take quat hemisphere')
ok(sampleTake([], 0, out) === null && takeDuration([]) === 0, 'empty take')
ok(JSON.stringify(fr).length / 2 < 16000, `take JSON ${(JSON.stringify(fr).length / 2 / 1000).toFixed(1)} KB per second at 60 fps`)

console.log(bad ? `film-rigs: ${bad} FAIL` : 'film-rigs: PASS')
process.exit(bad ? 1 : 0)
