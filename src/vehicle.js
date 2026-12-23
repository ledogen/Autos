/**
 * Vehicle input and control module. Owns the driving keys (and consumes gamepad.js's analog pad —
 * FEAT-125: triggers as pedals, stick as position steering), the throttle/brake ramps, steer
 * accumulation + Ackermann geometry, the handbrake/park latch, and the ignition key step.
 * updateVehicle returns true when R was pressed; main.js does the actual respawn.
 * Does NOT perform physics integration — that is physics.js.
 * Does NOT import Three.js. Pure math + DOM event listeners.
 *
 * Conventions: see docs/GLOSSARY.md
 * Sign convention: positive steerAngle = steer left (counter-clockwise viewed from above, Y-up right-hand system).
 *
 * Import note: camera.js is imported here to gate truck WASD when free-cam is active (CAM-02 / D-05).
 * camera.js does not import vehicle.js — no import cycle.
 */

import { getCameraMode } from './camera.js'
import { stepIgnition, seized } from './ignition.js'
import { pad, PAD_PARAMS } from './gamepad.js'
import { dozeRollStep } from './day-params.js'
import { padHit } from './pad-rumble.js'   // FEAT-247
import { makeClutchAssist, stepClutchAssist } from './clutch-assist.js'
import { REV_THRESHOLD } from './drivetrain.js'
import { optimalSlipAngle, tireOn, turnForceStick } from './tire.js'          // FEAT-338: pure functions only — no engine, no Three.js
import { oversteering } from './traction.js'
import { stepParkBrake } from './park-brake.js'

// ── Keyboard input state (module-private) ────────────────────────────────────
// shift / e / q: the FEAT-126 manual gearbox's clutch pedal (held) and up / down shifts (rising edges).
const keys = { w: false, s: false, a: false, d: false, r: false, i: false, ' ': false, shift: false, e: false, q: false }
let _prevHandKey = false   // Space state last frame — rising-edge (tap) detection for the parking-brake toggle
let _prevUp = false, _prevDown = false   // E / Q last step — rising edges are the shift requests
let _prevShifting = false   // the manual's synchro was mid-shift last step — its end is a gear landing (FEAT-194)
const _clutchAssist = makeClutchAssist()

// Register listeners at module load (module scripts run after parse — no DOMContentLoaded needed).
// Shift+R is the "set spawn point here" control (handled in main.js) — it must NOT trigger the
// R-key respawn, so swallow it before it can set keys.r. Plain R still respawns.
// keyUP is registered in the CAPTURE phase: lil-gui's root stops propagation of key events once
// focus is inside the panel, and a bubble-phase keyup that never arrives leaves a driving key
// STUCK ON (hold W, click a slider, release W → full throttle with no key down). Releases must
// always land; presses stay bubble-phase so genuine text fields can still swallow them.
// Ctrl+I / Cmd+I is main.js's initial-condition file picker (FEAT-33 chose I for the ignition), so a
// modified I must NOT also reach for the starter. Plain I is the key.
document.addEventListener('keydown', e => { if (e.shiftKey && e.key.toLowerCase() === 'r') return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') return; const k = e.key === ' ' ? ' ' : e.key.toLowerCase(); if (k in keys) keys[k] = true })
document.addEventListener('keyup',   e => { const k = e.key === ' ' ? ' ' : e.key.toLowerCase(); if (k in keys) keys[k] = false }, true)
// BUG-189: a key let go while the page had no focus (another window, a system dialog, Cmd held on macOS) sends its keyup
// elsewhere, and W stayed held "until I tapped the accelerator". Focus lost, every driving key is up.
globalThis.addEventListener?.('blur', () => { for (const k in keys) keys[k] = false })

// ── Launch hold (story-mode countdown) ───────────────────────────────────────
// While set, the handbrake is forced ON regardless of driver input — the truck sits at the start
// during the mission 3-2-1 while the driver is free to rev against it; main.js clears it at zero
// and the launch is instant. This is a dedicated flag, NOT the `parked` latch: updateVehicle
// computes handbrake AFTER the parked latch clears on driver input, so main.js re-latching
// `parked` later in the frame arrived one step too late and the countdown never actually held
// (the truck could simply drive off mid-count).
let _launchHold = false
export function setLaunchHold (on) { _launchHold = on }

// ── Park lock (FEAT-194 part 2) ──────────────────────────────────────────────
// While set, a menu that needs the truck parked is up: the handbrake is on, and the throttle or a gear
// cannot release the latch (src/park-brake.js). Unlike the launch hold, revving against it does not
// drop the latch underneath — the countdown's release at zero IS the launch, a closed card's is not.
// main.js sets it before each step, like the launch hold.
let _parkLock = false
export function setParkLock (on) { _parkLock = on }

// ── Throttle cut (FEAT-217, DEC-272) ─────────────────────────────────────────
// While set, the accelerator (W / RT) gives nothing: the brake, the steering and S's reverse crawl stay. main.js sets it
// only for the tutorial's flat, until the tire is fixed — regular play never cuts the throttle. Default off ⇒ inert.
let _throttleCut = false
export function setThrottleCut (on) { _throttleCut = on }

// ── Control attenuation (FEAT-47 story-mode doze) ────────────────────────────
// Scales the DRIVER'S inputs — throttle, brake, and the steer-key integration — by a factor in
// [0, 1]. main.js drives it from DaySystem.attenuation(): 1 normally, 0 for the length of a doze.
// INPUTS DROP, THEY NEVER INVERT (SM-INV-1): a doze is the driver's hands going slack, so throttle
// and brake release along their own ramps and the steer angle decays toward center through the
// UNTOUCHED decay path below. The physics decides what happens next; nothing here forces a crash.
// Same module-flag shape as _launchHold above. Default 1 ⇒ provably inert: every use below is a
// multiply by 1, so headless gates (which never construct DaySystem) see identical vehicle input.
let _controlAtten = 1
// FEAT-374 (DEC-660): the throttle alone follows the attenuation down over DAY_PARAMS.dozeRollS (dozeRollStep), 1 when no doze.
let _throttleAtten = 1
export function setControlAttenuation (f) { _controlAtten = Math.max(0, Math.min(1, Number(f) || 0)) }
// Drowsy steering (owner 2026-10-21): from the sleepy band down, the wheel turns slower — the key
// accumulation rate and the pad slew both scale by this. Unlike _controlAtten it never drops an
// input, it only slows it. main.js drives it from DaySystem.steerRateScale(); default 1 ⇒ inert.
let _steerRateScale = 1
export function setSteerRateScale (f) { _steerRateScale = Math.max(0, Math.min(1, Number(f) || 0)) }
// Driving AI (FEAT-293, DEC-428): while set, the controls come from this object instead of the keys and the pad —
// { throttle, brake ∈ [0,1], steer (road-wheel rad, + left), hand, key (ignition held), clutch (pedal ∈ [0,1]), shift
// (−1|0|+1) } — through the SAME path below: the pad's unramped pedals and slewed position steering inside the speed
// envelope, the ignition, the park latch, the clutch assistant, the doze attenuation. src/auto-drive.js sets it (and
// takes it away the moment the player touches a driving control). Free-cam does not gate it: you can fly round and watch.
let _auto = null
export function setAutoDriver (c) { _auto = c }

/**
 * FEAT-338: the front axle's travel in the body frame. v_f = v + ω × (a·forward), a = wheelbase·weightRear (CG to the
 * front axle, as suspension.js places it). theta = atan2(v_f·left, v_f·forward) [rad, + left]: the front slip angle is
 * then α_f = δ − theta. vLong = v_f·forward, speed = its ground-plane magnitude [m/s], yaw = ω·up [rad/s, + left].
 */
export function frontAxleTravel (vs, params) {
  const { x, y, z, w } = vs.quaternion, v = vs.velocity, o = vs.angularVelocity
  const fx = -2 * (x * z + w * y), fy = -2 * (y * z - w * x), fz = -(1 - 2 * (x * x + y * y))   // forward = −Z
  const lx = -(1 - 2 * (y * y + z * z)), ly = -2 * (x * y + w * z), lz = -2 * (x * z - w * y)   // left = −X
  const a = params.wheelbase * params.weightRear
  const vx = v.x + a * (o.y * fz - o.z * fy), vy = v.y + a * (o.z * fx - o.x * fz), vz = v.z + a * (o.x * fy - o.y * fx)
  const vLong = vx * fx + vy * fy + vz * fz, vLat = vx * lx + vy * ly + vz * lz
  return { theta: Math.atan2(vLat, vLong), vLong, speed: Math.hypot(vLat, vLong),
    yaw: o.x * 2 * (x * y - w * z) + o.y * (1 - 2 * (x * x + z * z)) + o.z * 2 * (y * z + w * x) }
}

/**
 * FEAT-338 (DEC-537): the slip window a human's steering lives in while either assist is on — { lo, hi, center } [rad].
 * θ_f (low-passed, steerSlipTau) and α* = steerSlipFrac·optimalSlipAngle; w blends 0 → 1 over steerSlipVLo…VHi of
 * front-axle speed (0 in reverse), and at w = 0 the window is plain full lock either side of straight.
 *   Steering assist alone: center 0, each side capped at clamp(±θ_f + α*, 0, full lock) — full stick puts the front at α*
 *     on turn-in, and steering INTO a spin past α* gets nothing. Oversteer assist: center G·θ_f (G = oversteerGain), each
 *     edge the nearer of G·θ_f ± α* and θ_f ± α* (in full lock): at G = 1 the stick commands the front slip angle and hands
 *     off the wheels follow the front axle's travel; DEC-585 runs G = 0.5, half that self-countersteer, and the edges
 *     still never put the front past α*.
 *   With the steering assist on (alone or with the other), while the truck oversteers (traction.js's ESC test) the
 *     countersteer side opens to full lock, so a slide can be caught at once. Both on = the oversteer assist's window
 *     plus that unlock; its turn-in edge is never past the steering assist's cap.
 */
function slipSteerWindow (vs, params, dt) {
  const P = PAD_PARAMS, full = params.maxSteerAngle
  const { theta, vLong, speed, yaw } = frontAxleTravel(vs, params)
  vs.steerSlipTheta = vs.steerSlipTheta == null ? theta : vs.steerSlipTheta + (theta - vs.steerSlipTheta) * Math.min(1, dt / P.steerSlipTau)
  const th = vs.steerSlipTheta
  // The blend reads the front axle's SPEED, not its forward part: deep in a spin v_long falls while the truck is still fast.
  const w = vLong <= 0 ? 0 : Math.max(0, Math.min(1, (speed - P.steerSlipVLo) / (P.steerSlipVHi - P.steerSlipVLo)))
  const aStar = P.steerSlipFrac * optimalSlipAngle(tireOn(params, vs.wheelSurface?.[0]))   // FEAT-423: a loose road's peak is further out
  const clampF = (v) => Math.max(-full, Math.min(full, v))
  let lo, hi, centre
  if (P.oversteerAssist) {
    // DEC-585: center G·θ_f, half the self-countersteer. Each edge is the nearer of G·θ_f ± α* and θ_f ± α*, so the stick
    // never asks the front for more slip than α*: past it there is no more turning force, only scrub.
    const c1 = th * w, span = full + (aStar - full) * w
    centre = clampF(P.oversteerGain * c1)
    hi = Math.min(full, Math.min(centre, c1) + span); lo = Math.max(-full, Math.max(centre, c1) - span)
  } else {
    centre = 0
    hi = full + (Math.max(0, Math.min(full, th + aStar)) - full) * w
    lo = -(full + (Math.max(0, Math.min(full, -th + aStar)) - full) * w)
  }
  let open = 0   // the side the unlock opened (+1 left / hi, −1 right / lo)
  if (P.steerAssist && w > 0 && oversteering(vLong, vs.steerAngle, yaw, params)) { if (yaw > 0) { lo = -full; open = -1 } else { hi = full; open = 1 } }
  return { lo, hi, centre, aStar, w, open }
}

/**
 * Update vehicle input state for one fixed physics step.
 * Called once per step inside the game loop fixed accumulator, BEFORE stepPhysics.
 *
 * @param {object} vehicleState - Mutable vehicleState shape from main.js; mutated in-place.
 *   Must have: velocity ({x,y,z}), quaternion ({x,y,z,w}), steerAngle (number),
 *              throttle (number), brake (number),
 *              wheelSteerAngles (number[4]).
 * @param {object} params - RANGER_PARAMS (may have debug-slider overrides).
 *   Uses: maxSteerAngle, steerRate, steerDecayRate, speedSteerRef, wheelbase,
 *         trackFront, wheelRadius.
 * @param {number} dt - Fixed timestep in seconds (1/60).
 * @returns {boolean} true if R-key reset was requested this step (main.js handles the copy).
 */
export function updateVehicle (vehicleState, params, dt) {
  // ── 0. Free-cam WASD gate (CAM-02, D-05) ───────────────────────────────────
  // While free-cam is active, the camera module consumes WASD for flight.
  // Zero truck driver input so the truck idles with physics still running (NOT frozen).
  // The smooth accumulators decay to zero naturally via the ramp logic below.
  // C/Shift+C (camera mode toggle) and R (reset) are NOT blocked here.
  const freecamActive = getCameraMode() === 'freecam'

  // ── 0.5 Ignition key (FEAT-33) ─────────────────────────────────────────────
  // Stepped here because this module owns driver input. Gated by the same two things that gate
  // throttle: free-cam (you are not in the truck) and the doze attenuation — during a doze the
  // driver's hands go slack, so they cannot reach the key, and the engine stays RUNNING (SM-INV-1:
  // inputs drop, they never invert; a doze must never shut the truck off).
  stepIgnition(vehicleState, params, dt, _controlAtten > 0.5 && (_auto ? _auto.key : !freecamActive && keys.i))

  // ── 1. Throttle / Brake (M1-05, FEAT-01) ──────────────────────────────────
  // Ramp smoothed accumulators toward raw input; fast release, slow press.
  // _controlAtten is 1 except during a story-mode doze, when it is 0 (see setControlAttenuation).
  // FEAT-125: while the pad drives (gamepad.js, last-moved wins) the triggers ARE the pedals.
  const ai          = _auto
  _throttleAtten = dozeRollStep(_throttleAtten, _controlAtten, dt)
  const padDrives   = !ai && !freecamActive && pad.active
  const rawThrottle = _throttleCut ? 0 : (ai ? ai.throttle : padDrives ? pad.throttle : (!freecamActive && keys.w) ? 1 : 0) * _throttleAtten
  const rawBrake    = (ai ? ai.brake : padDrives ? pad.brake    : (!freecamActive && keys.s) ? 1 : 0) * _controlAtten
  // FEAT-33: asking for throttle on a dead engine raises a one-shot the HUD turns into "hold I to
  // start the truck" (story mode seats you in a dead truck; free roam hands you a running one, so
  // this only ever fires where the ritual applies). Set here because this module owns driver input;
  // main.js consumes and clears it, the same split as ignition.event. CRANKING is deliberately NOT
  // hinted — the driver is already doing the right thing and just has not held it long enough.
  if (rawThrottle > 0 && vehicleState.ignition && vehicleState.ignition.state === 'off')
    vehicleState.ignitionHint = true
  if (padDrives || ai) {
    // A real pedal is not ramped — the keyboard ramps below are a stand-in for one. Writing the
    // smoothed accumulators too means a switch back to the keyboard ramps on from where the pad left.
    vehicleState.smoothThrottle = rawThrottle
    vehicleState.smoothBrake    = rawBrake
  } else {
    if (rawThrottle > vehicleState.smoothThrottle)
      vehicleState.smoothThrottle = Math.min(vehicleState.smoothThrottle + params.throttleRampRate * dt, rawThrottle)
    else
      vehicleState.smoothThrottle = Math.max(vehicleState.smoothThrottle - params.releaseRampRate * dt, rawThrottle)
    if (rawBrake > vehicleState.smoothBrake)
      vehicleState.smoothBrake = Math.min(vehicleState.smoothBrake + params.brakeRampRate * dt, rawBrake)
    else
      vehicleState.smoothBrake = Math.max(vehicleState.smoothBrake - params.releaseRampRate * dt, rawBrake)
  }
  vehicleState.throttle  = vehicleState.smoothThrottle
  // FEAT-388 (DEC-749): the AI's asked pedal, ahead of its own traction trim; the automatic schedules on it. Absent for a
  // human (their traction assist trims inside the drivetrain, so the box reads their pedal as the demand already).
  vehicleState.throttleDemand = ai && rawThrottle > 0 ? Math.max(rawThrottle, (ai.throttleDemand ?? 0) * _throttleAtten) : undefined
  // S key: brake above walking pace, reverse below it (drivetrain.js decides which; REV_THRESHOLD).
  vehicleState.brake     = vehicleState.smoothBrake
  // ABS dumped a cylinder last step: the pedal kicks back — on a pad, felt in the trigger.
  if (vehicleState.abs?.pulse) padHit('abs')   // FEAT-247: felt in the pad's mixer (src/pad-rumble.js)

  // ── 1.5 Manual gearbox controls (FEAT-126): input → clutch assistant → sim ─────────────────────
  // This module owns the raw controls (clutch pedal, shift edges); src/clutch-assist.js turns them into
  // the ONE analog clutch engagement and the shift request the sim reads. The automatic ignores both.
  if (params.transmissionType === 'manual') {
    const up = !freecamActive && keys.e, down = !freecamActive && keys.q
    const out = stepClutchAssist(_clutchAssist, {
      pedal: ai ? ai.clutch : (!freecamActive && keys.shift) ? 1 : 0,
      shift: ai ? ai.shift : (up && !_prevUp ? 1 : 0) - (down && !_prevDown ? 1 : 0),
      throttle: vehicleState.throttle,
    }, { rpm: vehicleState.drivetrain?.engineRPM ?? 0, shifting: !!vehicleState.drivetrain?.shifting }, params, dt)
    vehicleState.clutch = out.clutch
    if (out.shiftRequest) vehicleState.shiftRequest = out.shiftRequest
    _prevUp = up; _prevDown = down
  }
  // ── Handbrake / parking-brake state machine (feature/teleport; rules in src/park-brake.js) ─────
  // Moving (>5 km/h): the handbrake is momentary — rear torque only while Space is held.
  // Near rest: a Space TAP latches vehicleState.parked ON (the same held state a spawn/teleport starts
  // in — see _reseatTruckAtSpawn). Latched, a Space tap, the throttle (W / RT) or — manual — a shift
  // landing in a gear lets it go; the brake pedal never does (FEAT-194). Steering does NOT release it.
  // BUG-249 (owner 2026-11-20: "gate the automatic brake release on an action that actually moves the truck"):
  // the pedal releases it only when it can drive — the engine running and, on the manual, a gear in (not N, not
  // mid-shift) with the clutch biting (out past clutchShiftMax, the shift rule's "clutch in" line). Engine off,
  // neither the pedal nor a shift does: only the handbrake button (DEC-435).
  // Held through free-cam so the truck stays put while you fly.
  const handKey = ai ? ai.hand : !freecamActive && keys[' ']
  const shifting = !!vehicleState.drivetrain?.shifting
  const manual = params.transmissionType === 'manual'
  const running = (vehicleState.ignition?.state ?? 'running') === 'running' && !seized(vehicleState)
  const gearIn = running && manual && _prevShifting && !shifting && (vehicleState.drivetrain?.mGear ?? 0) !== 0
  _prevShifting = shifting
  const drives = running && (!manual || ((vehicleState.drivetrain?.mGear ?? 0) !== 0 && !shifting
    && (vehicleState.clutch ?? 1) > params.clutchShiftMax))
  // DEC-255: on the AUTOMATIC, S / LT at rest IS the reverse pedal (drivetrain.js autoReverse), so it is gas, not brake, and
  // releases the latch. On the manual it is only a brake and never does. ponytail: speed magnitude stands in for forward
  // speed — the latch only holds near rest, so the two agree where it matters.
  const autoReverse = !manual && rawBrake > 0 && rawThrottle <= 0
    && Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z) <= REV_THRESHOLD
  vehicleState.parked = stepParkBrake(!!vehicleState.parked, {
    tap: handKey && !_prevHandKey,                                // rising edge (press this frame)
    throttle: drives && ((!freecamActive && !_throttleCut && keys.w) || rawThrottle > 0 || autoReverse),
    gearIn,
    speed: Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z),
    lock: _parkLock,
  })
  // _launchHold (mission countdown) forces the handbrake regardless of the latch — revving against
  // it is allowed and expected; the hold clears at zero and the brake releases the same step.
  // _parkLock (a parked menu is up) forces it too, and keeps the latch from letting go (above).
  vehicleState.handbrake = handKey || vehicleState.parked || _launchHold || _parkLock
  _prevHandKey = handKey

  // ── 2. Speed-scaled steer limit (M1-08) ────────────────────────────────────
  // Compute current horizontal speed in m/s (ignore vertical for steering math).
  const speed = Math.sqrt(vehicleState.velocity.x ** 2 + vehicleState.velocity.z ** 2)

  // M1-08: at speed=speedSteerRef (15 m/s ≈ 54 km/h) max steer is halved.
  // Denominator grows linearly with speed.
  const dynamicMaxSteer = params.maxSteerAngle / (1 + speed / params.speedSteerRef)
  // Both FEAT-338 assists off: the pad's full stick is full lock at any speed (the stick IS the wheel); the keyboard and the
  // AI keep the speed-scaled envelope. The AI always does, whatever the settings (the PERF-40 bench drive stays comparable).
  const steerLimit = padDrives ? params.maxSteerAngle : dynamicMaxSteer
  // FEAT-338 (DEC-537): either assist on, a human driver steers inside the slip window [lo, hi] about `centre`.
  const win = !ai && (PAD_PARAMS.steerAssist || PAD_PARAMS.oversteerAssist) ? slipSteerWindow(vehicleState, params, dt) : null

  // ── 3. Steer accumulation (M1-07) ──────────────────────────────────────────
  // Attenuated the same way as throttle/brake: during a doze the steer keys stop feeding the
  // integration, but the decay branch below is deliberately left alone so the wheels drift back to
  // center on their own rather than freezing at whatever lock they were at.
  const slew = PAD_PARAMS.steerSlewRate * _steerRateScale * dt
  if (padDrives || ai) {
    // POSITION steering: the stick deflection is the wheel angle as a fraction of the limit (stick
    // left = −x = positive steerAngle), slewed at steerSlewRate. A doze (attenuation 0) aims at
    // center, so the wheels return through the same slew rather than snapping. In the slip window the stick runs from
    // the center to the side's edge. DEC-585: with the steering assist on, that run is the turning-force map (tire.js
    // turnForceStick: equal stick travel, equal steps of force, full stick = the force peak), blended in with the window's
    // speed weight w (a crawl stays linear to full lock); the side the slide unlock opened stays linear (a fraction of lock).
    const stick = -pad.steer * _controlAtten, x = Math.abs(stick), side = stick >= 0 ? 1 : -1
    const xs = win && PAD_PARAMS.steerAssist && side !== win.open ? x + (turnForceStick(tireOn(params, vehicleState.wheelSurface?.[0]), x, win.aStar) - x) * win.w : x
    const target = ai ? ai.steer * _controlAtten
      : win ? win.centre + xs * ((side > 0 ? win.hi : win.lo) - win.centre)
      : (-pad.steer * steerLimit) * _controlAtten
    vehicleState.steerAngle += Math.max(-slew, Math.min(slew, target - vehicleState.steerAngle))
  } else {
    if (!freecamActive && keys.a) vehicleState.steerAngle += params.steerRate * _steerRateScale * dt * _controlAtten
    if (!freecamActive && keys.d) vehicleState.steerAngle -= params.steerRate * _steerRateScale * dt * _controlAtten
  }

  if (!padDrives && !ai && (freecamActive || (!keys.a && !keys.d))) {
    // Decay toward the center at steerDecayRate (rad/s): straight ahead, or the front axle's travel (oversteer assist).
    const centre = win ? win.centre : 0
    const decay = params.steerDecayRate * dt
    if (Math.abs(vehicleState.steerAngle - centre) <= decay) {
      vehicleState.steerAngle = centre
    } else {
      vehicleState.steerAngle -= Math.sign(vehicleState.steerAngle - centre) * decay
    }
  }

  // T-03-01: clamp to dynamic max — prevents unbounded accumulation even if
  // steerRate is increased via debug slider. FEAT-338: the slip window moves, so the keys are pulled back into it at the
  // stick's slew rate, never stepped (the pad's target is always inside it, and its slew does the same).
  if (!win) vehicleState.steerAngle = Math.max(-steerLimit, Math.min(steerLimit, vehicleState.steerAngle))
  else if (!padDrives) {
    const into = Math.max(win.lo, Math.min(win.hi, vehicleState.steerAngle)) - vehicleState.steerAngle
    vehicleState.steerAngle += Math.max(-slew, Math.min(slew, into))
  }

  // ── 4. Ackermann per-wheel steer angles (M1-06) ────────────────────────────
  // RESEARCH §Pattern 5 formula (cited: raw.org/book/kinematics/ackerman-steering/).
  // L = wheelbase (2.85m), T = trackFront (1.43m), phi = reference steer angle.
  // Sign convention: positive phi = steer left →
  //   left wheel is inner (sharper angle), right wheel is outer.
  // Written IN PLACE (read by physics.js stepPhysics for lateral force decomposition) — this runs
  // every step, so a fresh array each time was pure garbage.
  const phi = vehicleState.steerAngle
  const wheelSteerAngles = vehicleState.wheelSteerAngles ?? (vehicleState.wheelSteerAngles = [0, 0, 0, 0])

  if (Math.abs(phi) < 1e-6) {
    wheelSteerAngles[0] = wheelSteerAngles[1] = wheelSteerAngles[2] = wheelSteerAngles[3] = 0
  } else {
    const sinPhi = Math.sin(phi)
    const cosPhi = Math.cos(phi)
    const twoL   = 2 * params.wheelbase

    // phiLeft  = inner wheel when steering left (sharper turn)
    // phiRight = outer wheel when steering left (gentler turn)
    const phiLeft  = Math.atan(twoL * sinPhi / (twoL * cosPhi - params.trackFront * sinPhi))
    const phiRight = Math.atan(twoL * sinPhi / (twoL * cosPhi + params.trackFront * sinPhi))

    // Wheel index: 0=FL (left), 1=FR (right); rear wheels 2,3 always 0.
    wheelSteerAngles[0] = phiLeft
    wheelSteerAngles[1] = phiRight
    wheelSteerAngles[2] = wheelSteerAngles[3] = 0
  }

  // ── 6. Reset check (M1-12) ─────────────────────────────────────────────────
  if (keys.r) {
    keys.r = false
    return true
  }

  return false
}
