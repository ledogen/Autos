/**
 * FEAT-353 (DEC-583) — the chase camera's orbit. Pure maths: no Three.js, no DOM, no engine.
 *
 * ONE state says where the camera sits relative to the truck: a yaw and an elevation about a pivot ON the truck, and
 * a distance. camera.js places the camera there and looks AT the truck every frame, so the truck is in the middle of
 * the view by construction, through a look-back, its re-centre swing and the reverse flip alike. (Before: the view
 * direction and a world-space position spring were driven separately, so after a look-back the camera swung round a
 * point ~v/5 m behind the truck and the view cut across its path: 52.7° off the truck at 30 m/s, 125.8° with
 * FEAT-337's ease.)
 *
 *   yaw       = floatYaw + yawOff. followYaw tracks "behind the truck" (FEAT-95 rate cap); floatYaw trails it at
 *               ORBIT_LAG_K (BUG-301: the old spring's heading float); yawOff is the player's look.
 *   elevation = ORBIT_PHI0 + pitchOff, tilted by the low-passed grade along the view (the old pitch-follow).
 *   distance  = ORBIT_DIST horizontally lengthened by the trail: the speed lag the owner keeps (DEC-583, DEC-256).
 *
 * The trail is the old follow spring's lag, kept as its own state: a point chasing the truck by x' = k(truck − x),
 * stepped EXACTLY for a truck moving steadily across the frame (BUG-282), so a steady speed v trails by v/k at any
 * frame length. Its HORIZONTAL LENGTH lengthens the boom (never a sideways offset: 6 + v/5 m, main's curve exactly);
 * its height lags the truck's (bumps are filtered as the old spring did); and in follow it leans followYaw toward the
 * path the truck actually took, as the old spring's position lag did — the FEAT-95 velocity lean the owner tuned to.
 */

export const ORBIT_DIST = Math.hypot(2.5, 6)   // m — the old CHASE_OFFSET_LOCAL (0, 2.5, 6): behind and above
export const ORBIT_PHI0 = Math.atan2(2.5, 6)   // rad ≈ 22.6° — its elevation
export const ORBIT_LAG_K = 5                   // s⁻¹ — the trail (was CHASE_STIFFNESS): v/5 m at speed v
const PHI_LIMIT = 1.2                          // rad — the look's elevation stops (the drag's old clamp)

// FEAT-95 crash-calm heading: followYaw turns no faster than YAW_MAX_RATE × horiz², horiz = the ground-plane length
// of the body's forward axis. A near-vertical truck (end-over-end, nose-first drop) has a heading that is noise and
// barely steers the camera. Normal driving tops out ~0.4 rad/s at speed, ~0.8 in a slow hairpin: on its wheels the
// cap never bites, only a spin or a crash meets it.
const YAW_MAX_RATE = 2.0                       // rad/s

// Pitch-follow: the camera tilts with the grade so the view leans into hills. Slow on purpose (≈0.67 s) so bumps are
// filtered and only sustained grades survive; clamped so a tumbling truck's ±90° cannot swing the camera underground.
const PITCH_FOLLOW = 0.6                       // fraction of the grade the camera adopts
const PITCH_STIFFNESS = 1.5                    // s⁻¹
const PITCH_CLAMP = 0.6                        // rad

// Reverse: traveling backward faster than REV_ENTER swings the camera round to the front; it swings back once the
// truck moves forward again. The gap is hysteresis (a stop mid three-point-turn leaves the view alone). DEC-583: the
// settings checkbox (flip) turns it off — the camera then stays behind the body while reversing.
const REV_ENTER = -1.8                         // m/s along body forward
const REV_EXIT = 0.5
const REV_SWING_RATE = 8                       // rad/s — the old swing (2 rad/s cap × 4 boost)
// A swing runs at its own rate only on a truck that is upright and not spinning; a crash that slides backward flips
// the view too and must stay on the crash-calm cap.
const SWING_UPRIGHT = 0.8                      // body-up · world-up above this (tilt < ~37°) …
const SWING_MAX_SPIN = 1.5                     // … and yaw rate below this, rad/s
// The swing (re-centre after a look, or the reverse flip) runs at its set speed, reached over SWING_EASE seconds and
// braked to a stop over the same: a trapezoid on the angle left, so it never jerks and never overshoots.
const SWING_EASE = 0.2                         // s

const _wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const _rampShare = (a, kdt) => (kdt > 1e-6 ? (1 - a) / kdt : 1)   // BUG-282: see the trail step

export function createOrbit () {
  return {
    followYaw: Math.PI, yawOff: 0, pitchOff: 0, // the camera's yaw (rad, world Y; 0 = camera on +Z) and its look offsets
    floatYaw: Math.PI,                          // followYaw, lagged (BUG-301)
    swingVel: 0, swingRate: 2,                  // the swing's current rate and its target rate (rad/s)
    reverse: false, pitch: 0,                   // reverse view; the low-passed grade along the view
    trail: { x: 0, y: 0, z: 0 },                // the lag (chaser − truck)
    prev: { x: 0, y: 0, z: 0 }, seated: false,  // last step's truck (none before the first step)
    pose: { x: 0, y: 0, z: 0 },                 // out: the camera position (before the boom)
  }
}

/** FEAT-420 (DEC-796): "parked" for the look hold = not being driven: ground speed < LOOK_HOLD_SPEED and no throttle
 * (> PEDAL_ON). While parked a dragged view stays where it was left (mouse and stick alike); the throttle, or rolling past
 * the speed, releases it. The brake is NOT a release: on the manual it is held at every stop, and the handbrake / park latch
 * are rest itself. The automatic's reverse (S / LT at rest) rolls past LOOK_HOLD_SPEED within ~0.2 s, and that releases it. */
export const LOOK_HOLD_SPEED = 0.5   // m/s
export const PEDAL_ON = 0.05
export function lookParked (vx, vz, throttle) {
  return Math.hypot(vx, vz) < LOOK_HOLD_SPEED && !(throttle > PEDAL_ON)
}

/** The player's look (drag, aim, right stick): turn the orbit by (dYaw, dPitch) rad. */
export function orbitLook (s, dYaw, dPitch) {
  s.yawOff += dYaw
  s.pitchOff = Math.max(-PHI_LIMIT - ORBIT_PHI0, Math.min(PHI_LIMIT - ORBIT_PHI0, s.pitchOff + dPitch))
}

/**
 * Advance the orbit `dt` seconds (the drawn truck's sim clock) and return the camera position.
 * @param {object} s — createOrbit()
 * @param {{pos, fwd, vel, spinY, upY, looking, snap, speed, flip}} i — truck position, body forward (unit), velocity,
 *   yaw rate, body-up·world-up; looking = the player is steering the view (no re-centre); snap = seat it now;
 *   speed = the re-centre speed after a look (rad/s); flip = the reverse-flip setting.
 */
export function stepOrbit (s, i, dt) {
  const { pos, fwd, vel } = i
  const horiz = Math.hypot(fwd.x, fwd.z)
  const behind = Math.atan2(-fwd.x, -fwd.z)

  // The trail: e₁ = a·e₀ − b·Δtruck, exact for a steady move across the frame (BUG-282). A seat, or a jump no frame can
  // drive (> 50 m: a teleport, a tow), resets it — a clamped 250 ms frame at 30 m/s is only 7.5 m.
  const t = s.trail
  const mx = pos.x - s.prev.x, my = pos.y - s.prev.y, mz = pos.z - s.prev.z
  if (i.snap || !s.seated || mx * mx + my * my + mz * mz > 2500) t.x = t.y = t.z = 0
  else {
    const kdt = ORBIT_LAG_K * dt, a = Math.exp(-kdt), b = _rampShare(a, kdt)
    t.x = a * t.x - b * mx; t.y = a * t.y - b * my; t.z = a * t.z - b * mz
  }
  s.prev.x = pos.x; s.prev.y = pos.y; s.prev.z = pos.z; s.seated = true

  // Reverse view, with hysteresis — only while the player is not looking. A flip moves the target half a turn and the
  // offset the other way, so the camera stays put and then swings round like any re-centre.
  if (i.snap) s.reverse = false
  else if (!i.looking && horiz > 1e-3) {
    const vFwd = (vel.x * fwd.x + vel.z * fwd.z) / horiz
    const want = i.flip && (s.reverse ? vFwd <= REV_EXIT : vFwd < REV_ENTER)
    if (want !== s.reverse) { s.reverse = want; s.followYaw += Math.PI; s.floatYaw += Math.PI; s.yawOff -= Math.PI; s.swingRate = REV_SWING_RATE }
  }

  // followYaw → behind the body (the front when reversing), leaned toward the trail (the truck's recent path) by the
  // trail's share of the boom: the old spring's camera sat at 6 m behind + the trail, so this is its bearing. Only a
  // trail on the camera's side leans it (backing up with the flip off, the trail is in front: no lean).
  const base = behind + (s.reverse ? Math.PI : 0), bx = Math.sin(base), bz = Math.cos(base)
  const tl = Math.hypot(t.x, t.z), w = tl > 1e-6 ? Math.max(0, (t.x * bx + t.z * bz) / tl) : 0
  const rh = ORBIT_DIST * Math.cos(ORBIT_PHI0)
  const target = Math.atan2(rh * bx + w * t.x, rh * bz + w * t.z)
  if (i.snap) s.floatYaw = s.followYaw = target
  else {
    const cap = YAW_MAX_RATE * horiz * horiz * dt
    const turn = Math.max(-cap, Math.min(cap, _wrap(target - s.followYaw)))
    s.followYaw += turn
    // BUG-301: the float. The old camera chased its goal in WORLD space at ORBIT_LAG_K, so a heading change reached the
    // view with a 0.2 s lag and a 2 Hz heading wobble arrived at ~37 %; FEAT-353 had followYaw drive the view directly
    // (1:1, "locked to the truck's heading"). floatYaw chases followYaw by the trail's exact step (BUG-282).
    const kdt = ORBIT_LAG_K * dt, a = Math.exp(-kdt)
    s.floatYaw = s.followYaw + a * _wrap(s.floatYaw - s.followYaw + turn) - _rampShare(a, kdt) * turn
  }

  // The swing: the look offsets run back to zero along a straight line in (yaw, pitch) at swingRate, eased.
  if (i.snap) { s.yawOff = s.pitchOff = s.swingVel = 0 }
  else if (i.looking) { s.swingVel = 0; s.swingRate = i.speed }
  else if (s.yawOff || s.pitchOff) {
    s.yawOff = _wrap(s.yawOff)
    const calm = i.upY > SWING_UPRIGHT && Math.abs(i.spinY) < SWING_MAX_SPIN
    const rate = calm ? s.swingRate : YAW_MAX_RATE * horiz * horiz, acc = rate / SWING_EASE
    const left = Math.hypot(s.yawOff, s.pitchOff)
    s.swingVel = Math.min(s.swingVel + acc * dt, rate, Math.sqrt(2 * acc * left))
    const k = Math.max(0, left - s.swingVel * dt) / left
    if (k * left < 1e-4) { s.yawOff = s.pitchOff = s.swingVel = 0 } else { s.yawOff *= k; s.pitchOff *= k }
  }

  // Pitch-follow: the body's grade along the view (behind: as is; in front, the reverse view: mirrored).
  const yaw = s.floatYaw + s.yawOff
  const grade = Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, Math.asin(Math.max(-1, Math.min(1, fwd.y))) * Math.cos(yaw - behind)))
  s.pitch = i.snap ? grade : s.pitch + (grade - s.pitch) * (1 - Math.exp(-PITCH_STIFFNESS * dt))
  const el = ORBIT_PHI0 + s.pitchOff - PITCH_FOLLOW * s.pitch

  const reach = ORBIT_DIST * Math.cos(el) + tl
  s.pose.x = pos.x + reach * Math.sin(yaw)
  s.pose.y = pos.y + ORBIT_DIST * Math.sin(el) + t.y
  s.pose.z = pos.z + reach * Math.cos(yaw)
  return s.pose
}
