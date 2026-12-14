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
