/**
 * FEAT-399 (DEC-724): the filming rigs' maths. Pure numbers, no imports, so a gate can pin it
 * (test/film-rigs.mjs). src/film-cam.js applies these to the real camera. Camera look angles are yaw/pitch
 * (the freecam convention: forward = (-sinY cosP, sinP, -cosY cosP)); body rotation is never touched here.
 */
const TAU = Math.PI * 2
const wrap = a => a - TAU * Math.round(a / TAU)

/** Exponential approach to `goal`: `tau` seconds is one time constant, 0 = raw (no smoothing). Frame-rate independent. */
export const dampTo = (cur, goal, tau, dt) => tau <= 0 ? goal : goal + (cur - goal) * Math.exp(-dt / tau)
/** dampTo for an angle: takes the short way round. */
export const dampAngle = (cur, goal, tau, dt) => cur + wrap(goal - cur) * (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau))

/** Yaw/pitch that point a camera at `from` towards `to`. */
export function aimAngles (from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
}
/** Forward unit vector of yaw/pitch. */
export const lookDir = (yaw, pitch) => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) })

/** Orbit rig: a point `radius` m from `c` horizontally, `height` m above it, at `ang` rad (0 = +Z of the target). */
export const orbitPoint = (c, radius, height, ang) => ({ x: c.x + radius * Math.sin(ang), y: c.y + height, z: c.z + radius * Math.cos(ang) })

/** Chase rig goal: `dist` behind the truck's heading (hx, hz = horizontal forward), `height` above, `side` to its right. */
export function chaseGoal (p, hx, hz, { dist, height, side }) {
  const l = Math.hypot(hx, hz) || 1, fx = hx / l, fz = hz / l
  return { x: p.x - fx * dist - fz * side, y: p.y + height, z: p.z - fz * dist + fx * side }
}

/** Slow-mo / pause: scales the accumulator's INPUT only; the physics step stays PHYSICS_DT. */
export const stepDt = (dt, scale) => dt * Math.max(0, scale)

/**
 * Free fly: advance state s {x,y,z,yaw,pitch,vx,vy,vz} by dt. inp: {fwd,right,up} in [-1,1] (m/s scale = speed),
 * {yawRate,pitchRate} in rad/s. Velocity eases to the stick target with `weight` seconds; look is direct.
 */
export function flyStep (s, inp, speed, weight, dt) {
  const f = lookDir(s.yaw, s.pitch), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw)
  s.vx = dampTo(s.vx, speed * (f.x * inp.fwd + rx * inp.right), weight, dt)
  s.vy = dampTo(s.vy, speed * (f.y * inp.fwd + inp.up), weight, dt)
  s.vz = dampTo(s.vz, speed * (f.z * inp.fwd + rz * inp.right), weight, dt)
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt
  s.yaw = wrap(s.yaw + inp.yawRate * dt)
  s.pitch = Math.max(-1.55, Math.min(1.55, s.pitch + inp.pitchRate * dt))
}

// ── FEAT-391: pose-recording replay (design 1). A take is a flat number array, TAKE_F numbers per drawn frame:
// t (s from the take's start, sim time), position 3, quaternion 4 (x y z w), velocity 3 (the lamps read it), wheel phase 4,
// front steer 2, strut compression 4, brake. Playback re-poses the visuals only; physics never steps.
export const TAKE_F = 22
const Z4 = [0, 0, 0, 0]
const r4 = v => Math.round(v * 1e4) / 1e4   // 0.1 mm / 0.1 mrad: invisible, and the JSON stays ~14 KB per second
/** One frame of state `s` at take time `t` (seconds). */
export function takeFrame (s, t) {
  const p = s.position, q = s.quaternion, v = s.velocity, ph = s.wheelPhase ?? Z4, st = s.wheelSteerAngles ?? Z4, sc = s.strutComp ?? Z4
  const f = [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, ph[0], ph[1], ph[2], ph[3], st[0], st[1], sc[0], sc[1], sc[2], sc[3], s.brake || 0].map(r4)
  return [Math.round(t * 1e6) / 1e6, ...f]   // time finer: 0.1 ms at 30 m/s is already 3 mm
}
/** Length of a take in seconds. */
export const takeDuration = fr => fr.length >= TAKE_F ? fr[fr.length - TAKE_F] : 0
/**
 * Pose `out` {position, quaternion, velocity, wheelPhase[4], wheelSteerAngles[4], strutComp[4], brake} at take time `t`
 * (clamped to the take), interpolated between the two frames around it. Returns out, or null for an empty take.
 * Wheel phase interpolates the short way round: right while a wheel turns < pi per frame (~110 m/s at 60 fps).
 */
export function sampleTake (fr, t, out) {
  const n = fr.length / TAKE_F
  if (n < 1) return null
  let lo = 0, hi = n - 1
  t = Math.max(0, Math.min(fr[hi * TAKE_F], t))
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (fr[m * TAKE_F] <= t) lo = m; else hi = m }
  const A = lo * TAKE_F, B = Math.min(lo + 1, n - 1) * TAKE_F, dt = fr[B] - fr[A], a = dt > 0 ? (t - fr[A]) / dt : 0
  const L = k => fr[A + k] + (fr[B + k] - fr[A + k]) * a
  out.position.x = L(1); out.position.y = L(2); out.position.z = L(3)
  const s = fr[A + 4] * fr[B + 4] + fr[A + 5] * fr[B + 5] + fr[A + 6] * fr[B + 6] + fr[A + 7] * fr[B + 7] < 0 ? -1 : 1   // same hemisphere
  const qx = fr[A + 4] + (s * fr[B + 4] - fr[A + 4]) * a, qy = fr[A + 5] + (s * fr[B + 5] - fr[A + 5]) * a
  const qz = fr[A + 6] + (s * fr[B + 6] - fr[A + 6]) * a, qw = fr[A + 7] + (s * fr[B + 7] - fr[A + 7]) * a, ql = Math.hypot(qx, qy, qz, qw) || 1
  out.quaternion.x = qx / ql; out.quaternion.y = qy / ql; out.quaternion.z = qz / ql; out.quaternion.w = qw / ql
  out.velocity.x = L(8); out.velocity.y = L(9); out.velocity.z = L(10)
  for (let i = 0; i < 4; i++) {
    const p0 = fr[A + 11 + i]
    out.wheelPhase[i] = p0 + wrap(fr[B + 11 + i] - p0) * a
    out.strutComp[i] = L(17 + i)
  }
  out.wheelSteerAngles[0] = L(15); out.wheelSteerAngles[1] = L(16); out.wheelSteerAngles[2] = out.wheelSteerAngles[3] = 0
  out.brake = L(21)
  return out
}
