/**
 * src/head-cam.js — the driver's head in the cockpit view (FEAT-425, DEC-861). Pure maths: no three.js, no DOM.
 *
 * The eye is a mass held in the seat by a spring and a damper, and the only thing that moves it is the cab moving under it.
 * In the cab's frame (x right, y up, z back), with a = the cab's acceleration at the eye:
 *     x'' = −a − 2ω·x' − ω²·x          (critically damped: it comes back without a swing)
 * so it settles a/ω² off centre, and a jolt much shorter than 1/ω leaves the head where it was in the world: the cab jerks,
 * the view does not. On top of that:
 *   · CREEP: the neck gives. A second offset follows the held lean, `creep` m per g, on a 3 s time constant while the load
 *     lasts and 0.6 s once it lets up, so a long corner keeps drifting out and the head is back in about a second.
 *   · LAG: the view's pitch and roll follow the cab's through a low-pass (`lagMs`); yaw takes 0.3 of that, because a lag there
 *     would point the eye out of the corner and argue with the steering.
 *   · Every output goes through a soft limit (LIM), so a crash or a rollover moves the eye a few cm and a few degrees at most.
 *
 * NUMBERS. A seated, belted driver's head sways sideways at roughly 1.5–3 Hz at 0.3–0.6 of critical damping, 3–8 cm per held
 * g, and the seat bounces at 4–5 Hz (ballpark ranges, not measured here). 2.8 Hz is the braced end: 3.2 cm per g, true size
 * (motion 1 = no scaling). APPROXIMATIONS: damping is critical rather than ~0.4, which on a screen reads as wobble; gravity's
 * own pull across a tilted cab is left out (the neck holds it), so the eye is exactly centred at rest on any slope.
 *
 * Stepped on the physics step (stepHead) with the exact solution for a constant acceleration over the step, so it does not
 * depend on the frame rate; the frame draws between the last two steps (headPose alpha), like the truck.
 */
export const HEAD_PARAMS = {
  motion: 1,        // × everything (0 = the eye bolted to the cab)
  hz: 2.8,          // Hz — the head on the neck, sideways and fore-aft; the lean per held g is g / (2π·hz)²
  creep: 0.025,     // m per g — how much further it drifts through a long corner
  lagMs: 90,        // ms — the view's pitch and roll behind the cab's
  backYaw: 150,     // deg — reversing (FEAT-436): how far round over the right shoulder the head turns
  backLean: 0.16,   // m — and how far the shoulders lean to the middle of the cab for it
  turnHz: 1,        // Hz — the turn's spring, critically damped: 95 % round in 0.75 s
}
const G = 9.81
const SEAT_HZ_RATIO = 1.6                // vertical: × hz = 4.5 Hz, the seat's own bounce
const CREEP_IN = 3, CREEP_OUT = 0.6      // s
const YAW_LAG = 0.3                      // of lagMs
const LIM = [0.06, 0.035, 0.05]          // m, soft: right, up, forward …
const LIM_BACK = 0.02                    // m … but only this far back: the seat top is 80 mm behind the eye (camera.js COCKPIT_NEAR)
const LIM_ROT = 0.06                     // rad (3.4°), soft, per axis

const KEYS = ['x', 'v', 'c', 'th', 'now', 'was', 'rot', 'rotWas']
/** x, v: the lean and its rate · c: the creep · th: the view's lag · now / was, rot / rotWas: the last two steps' outputs. */
export function createHead () { const h = { vel: null }; for (const k of KEYS) h[k] = [0, 0, 0]; return h }
export function resetHead (h) { for (const k of KEYS) h[k].fill(0); h.vel = null }

const soft = (x, lim) => x / Math.sqrt(1 + (x / lim) * (x / lim))
/** World vector (x, y, z) into the frame of unit quaternion q (the inverse rotation). */
function toCab (out, x, y, z, q) {
  const tx = 2 * (q.z * y - q.y * z), ty = 2 * (q.x * z - q.z * x), tz = 2 * (q.y * x - q.x * y)
  out[0] = x + q.w * tx + q.z * ty - q.y * tz
  out[1] = y + q.w * ty + q.x * tz - q.z * tx
  out[2] = z + q.w * tz + q.y * tx - q.x * ty
}
const _a = [0, 0, 0], _w = [0, 0, 0], _ve = [0, 0, 0]

/**
 * One physics step. `cab` = { velocity, angularVelocity (world), quaternion } after the step; `eye` = the eye's place from the
 * truck's origin in the cab frame ({x, y, z}, m). The first step after a reset only takes the velocity.
 */
export function stepHead (h, cab, eye, dt, p = HEAD_PARAMS) {
  const v = cab.velocity, w = cab.angularVelocity
  toCab(_w, w.x, w.y, w.z, cab.quaternion)
  toCab(_ve, v.x, v.y, v.z, cab.quaternion)   // the eye's velocity, in the cab's frame: the truck's plus ω × eye
  _ve[0] += _w[1] * eye.z - _w[2] * eye.y
  _ve[1] += _w[2] * eye.x - _w[0] * eye.z
  _ve[2] += _w[0] * eye.y - _w[1] * eye.x
  if (!h.vel) { h.vel = [..._ve]; return }
  // its acceleration, on the cab's axes: the change of those components plus ω × v (the axes turn)
  const u = h.vel
  _a[0] = (_ve[0] - u[0]) / dt + _w[1] * _ve[2] - _w[2] * _ve[1]
  _a[1] = (_ve[1] - u[1]) / dt + _w[2] * _ve[0] - _w[0] * _ve[2]
  _a[2] = (_ve[2] - u[2]) / dt + _w[0] * _ve[1] - _w[1] * _ve[0]
  u[0] = _ve[0]; u[1] = _ve[1]; u[2] = _ve[2]
  for (let i = 0; i < 3; i++) {
    h.was[i] = h.now[i]; h.rotWas[i] = h.rot[i]
    const om = 2 * Math.PI * p.hz * (i === 1 ? SEAT_HZ_RATIO : 1), rest = -_a[i] / (om * om), e = Math.exp(-om * dt)
    const y = h.x[i] - rest, k = h.v[i] + om * y
    h.x[i] = rest + (y + k * dt) * e
    h.v[i] = (h.v[i] - om * k * dt) * e
    if (i !== 1) {
      const to = p.creep * h.x[i] * om * om / G, grows = to * h.c[i] >= 0 && Math.abs(to) > Math.abs(h.c[i])
      h.c[i] += (to - h.c[i]) * (1 - Math.exp(-dt / (grows ? CREEP_IN : CREEP_OUT)))
    }
    const raw = h.x[i] + h.c[i]
    h.now[i] = p.motion * soft(raw, i === 2 && raw > 0 ? LIM_BACK : LIM[i])
    // the view behind the cab: θ' = −ω − θ/τ, exact over the step
    const tau = Math.max(1e-4, p.lagMs / 1000 * (i === 1 ? YAW_LAG : 1)), d = Math.exp(-dt / tau)
    h.th[i] = h.th[i] * d - _w[i] * tau * (1 - d)
    h.rot[i] = p.motion * soft(h.th[i], LIM_ROT)
  }
}

/** The drawn head between the last two steps: `pos` (m) and `rot` (a rotation vector, rad), both in the cab's frame. */
export function headPose (h, alpha, pos, rot) {
  for (let i = 0; i < 3; i++) {
    pos[i] = h.was[i] + (h.now[i] - h.was[i]) * alpha
    rot[i] = h.rotWas[i] + (h.rot[i] - h.rotWas[i]) * alpha
  }
}

/**
 * FEAT-436: the head turning back to the way it rests: one exact step of the same critically damped spring, slower. `x` = the
 * angle still to go (rad), `s[k]` its rate. Returns the new angle; both end at exactly 0.
 */
export function stepTurn (s, k, x, dt, p = HEAD_PARAMS) {
  const om = 2 * Math.PI * p.turnHz, e = Math.exp(-om * dt), c = s[k] + om * x, y = (x + c * dt) * e
  s[k] = (s[k] - om * c * dt) * e
  if (Math.abs(y) < 1e-3 && Math.abs(s[k]) < 1e-2) return s[k] = 0
  return y
}
/** How far (m, right) the shoulders have leaned in for a look over the right shoulder: none to 90° round, all of it at backYaw. */
export function shoulderLean (yaw, p = HEAD_PARAMS) {
  const f = Math.max(0, Math.min(1, (-yaw - Math.PI / 2) / (p.backYaw * Math.PI / 180 - Math.PI / 2)))
  return p.backLean * f * f * (3 - 2 * f)
}
