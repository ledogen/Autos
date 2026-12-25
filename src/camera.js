/**
 * Camera module for AUTOS. Chase mode (an orbit about the truck that always looks at it — src/camera-orbit.js,
 * FEAT-353), fixed-offset hood cam, the driver's-eye cockpit cam, and free-fly dev mode. C key cycles
 * chase → hood → cockpit; Shift+C enters/exits freecam.
 * Does NOT parent camera to car mesh — parenting propagates jitter. See GLOSSARY.md §Named Vectors
 * for quaternion-derived forward direction.
 */

import * as THREE from 'three'
import { pad, PAD_PARAMS } from './gamepad.js'
import { createOrbit, orbitLook, stepOrbit, lookParked, ORBIT_DIST, ORBIT_PHI0, ORBIT_LAG_K } from './camera-orbit.js'
import { ORBIT_HOLD_NEVER } from './settings.js'
import { HEAD_PARAMS, createHead, resetHead, stepHead, headPose, stepTurn, shoulderLean } from './head-cam.js'

// ── Module-level camera state ──────────────────────────────────────────────────
let cameraMode = 'chase'  // 'chase' | 'hood' | 'cockpit' | 'freecam'
// The C key's (and the pad's right-stick click's) cycle. Hood and cockpit are BODY views: body-locked, one shared look.
export const VIEW_CYCLE = ['chase', 'hood', 'cockpit']
const _bodyView = () => cameraMode === 'hood' || cameraMode === 'cockpit'

// FEAT-353 (DEC-583): the chase camera is an orbit about the truck (src/camera-orbit.js: yaw, elevation, distance,
// the speed trail, the reverse flip, the re-centre swing) and always looks AT the truck. It runs every frame whatever
// is drawn (hood, freecam, a focus), so the chase resumes already settled behind the truck's current heading.
const _orbit = createOrbit()
const _fwd     = new THREE.Vector3()
// Per-frame scratch for updateCamera (one set per role, so no two live values ever alias).
const _right   = new THREE.Vector3()
const _goalPos = new THREE.Vector3()
const _offset  = new THREE.Vector3()
const _lookAt  = new THREE.Vector3()
const _lookQ   = new THREE.Quaternion()
const _euler   = new THREE.Euler()
// Hood cam mount, body space — see the hood branch of updateCamera.
const HOOD_OFFSET_LOCAL = new THREE.Vector3(0, 0.75, -1.0)
// Cockpit eye, body space (owner 2026-12-22: "i like driving in first person"). From ranger.py's interior, mapped as
// vehicle-models.js `bed` does (body x = x, body y = Z − 0.651, body z = −Y): the driver's centreline SEAT_X −0.355;
// Z 1.40 = 0.545 above the cushion (Z_CUSHION 0.855), low enough that the sun visors sit above the road; 156 mm under the
// headliner (Z_HEADLINER 1.556); Y −0.32, 0.58 m behind the wheel hub (SW_AT Y 0.261). Its sight line to the cluster passes
// through the wheel's upper opening. Hood and cockpit share the drag/stick look below (same clamps, same re-centre).
const COCKPIT_EYE_LOCAL = new THREE.Vector3(-0.355, 0.749, 0.32)
// Resting gaze 4.6° below the body's horizontal. Level, the 60° frame's bottom edge is 30° down and the cluster (its bottom
// edge 33° down from this eye) falls out of it; at 4.6° the frame runs to 34.6° down: the whole cluster is in, and no more dash.
const COCKPIT_PITCH = -0.08
// FEAT-425 (DEC-861): the driver's head on that eye: it leans, drifts and lags with the cab (head-cam.js). Cockpit only.
const _head = createHead(), _headPos = [0, 0, 0], _headRot = [0, 0, 0], _headQ = new THREE.Quaternion()
/** main.js calls this after every physics step, with the physics pose. */
export function stepCockpitHead (vehicleState, dt) {
  if (cameraMode === 'cockpit') stepHead(_head, vehicleState, COCKPIT_EYE_LOCAL, dt)
  else if (_head.vel) resetHead(_head)
}
// Near plane: main.js builds the camera at 0.1. The seat back's top is ~80 mm behind and just under the eye, so at 0.1 a
// look back and down cuts into it; at 0.05 the near plane's farthest corner is 58 mm out and never does. Only while the
// cockpit is drawn, so the other views keep the depth precision they had.
const NEAR = 0.1, COCKPIT_NEAR = 0.05
// Hand-off into the chase from another view (hood, freecam, camp / service / firing focus): the camera starts where
// that view left it, looking where it looked, and both offsets die away at ORBIT_LAG_K (the old spring's glide,
// ~0.6 s), while the camera still looks at (truck + _handLook). A snapCamera() cuts instead.
const _handPos = new THREE.Vector3(), _handLook = new THREE.Vector3()
let _viewWas = null        // last frame's view: 'chase' | 'hood' | 'cockpit' | 'freecam' | 'focus' (null before the first)

// ── Look state ─────────────────────────────────────────────────────────────────
// The mouse drag, FEAT-61 aim mode (hold F: the orbit goes live with NO mouse button held, so the view can be steered
// onto a porch) and the right stick all turn the SAME orbit: one set of angles, one clamp, one place the camera can
// be. In the chase that is the orbit's look offset (camera-orbit.js orbitLook); at a focus, orbitTheta/orbitPhi below.
const DRAG_SENSITIVITY = 0.005   // rad/px
let isDragging   = false
let aimMode      = false
let dragLastX    = 0
let dragLastY    = 0
// The focus orbit (FEAT-45 camp, the service screen, the firing): spherical angles about the focus point.
// orbitTheta = yaw (rad about Y, 0 = camera on +Z), orbitPhi = elevation above the XZ plane.
let orbitTheta   = Math.PI
let orbitPhi     = 0.38
/** Turn whichever orbit is live — the focus's, or the chase's look offset. Same signs for the mouse and the stick. */
function _orbitBy (dYaw, dPitch) {
  if (focusTarget) { orbitTheta += dYaw; orbitPhi = Math.max(-1.2, Math.min(1.2, orbitPhi + dPitch)) }
  else orbitLook(_orbit, dYaw, dPitch)
}
// FEAT-125 right-stick look: the stick drives the same orbit (chase, camp focus) and the same hood look offset, as a
// RATE. While padLookT > 0 the view counts as looked-at; it is re-armed to the re-centre time by any deflection and
// runs down once the stick is centered, so the chase re-centre (or hood recenter) starts that long after the last touch.
// DEC-583: the settings slider "orbit re-centre time" (PAD_PARAMS.orbitHold), 0–5 s, or never (ORBIT_HOLD_NEVER).
let padLookT     = 0
let _stickLook   = false   // the right stick is deflected this frame
// Owner, 2026-10-20: with the truck PARKED (camera-orbit.js lookParked: no throttle, under 0.5 m/s) the look
// lingers — the countdown holds — and the moment the truck is driven (throttle, or rolling: the automatic's reverse)
// the view goes straight back to the chase cam (which swings round the right way, the reverse view). Moving,
// orbitHold applies as before, so aiming a paper throw while driving is untouched.
// FEAT-420 (DEC-796): the same "parked" holds a MOUSE drag too, and the hood cam's drag-look. A held brake,
// handbrake or park latch is still parked (the manual's foot brake at a stop broke the hold, owner 2026-12-22).
let _parkedWas   = false

// ── Hood-cam drag-look state ─────────────────────────────────────────────────────
// Yaw/pitch offset (radians) layered on top of the body-locked hood orientation. Dragging
// accumulates it (mousemove); releasing eases it back to 0 so the view re-centers on the
// body's forward direction — the hood-cam analog of the chase cam's snap-back-behind.
let hoodLookYaw   = 0
let hoodLookPitch = 0
const HOOD_LOOK_YAW_CLAMP     = 2.5  // rad — how far around (±) the view can be dragged
const HOOD_LOOK_PITCH_CLAMP   = 1.0  // rad — up/down look limit (±)
const HOOD_RECENTER_STIFFNESS = 5    // s⁻¹ exp-decay back to forward on release (matches chase feel)
// FEAT-436 (DEC-583): reversing turns the cockpit's head to look out the back. WHEN is the chase's own rule: _orbit.reverse,
// stepped every frame in every view (setting, REV_ENTER / REV_EXIT). The look above is measured from _restYaw, the way the head
// rests: 0, or over the right shoulder (HEAD_PARAMS.backYaw). When _restYaw moves the look takes the other side of the step, as
// the orbit's flip does, so the view stays put and then turns; a steered look is therefore kept, and let go toward _restYaw.
let _restYaw = 0
const _turn = { yaw: 0, pitch: 0 }   // rad/s — the head's own turn rate, as the spring carries it (stepTurn)
/** Turn the hood / cockpit look by (dYaw, dPitch) rad, within what the neck and shoulders reach. */
function _bodyLook (dYaw, dPitch) {
  const yaw = _restYaw + hoodLookYaw   // backYaw is past the clamp: from out there the look only comes in, it never jumps to it
  hoodLookYaw   = Math.max(Math.min(-HOOD_LOOK_YAW_CLAMP, yaw), Math.min(HOOD_LOOK_YAW_CLAMP, yaw + dYaw)) - _restYaw
  hoodLookPitch = Math.max(-HOOD_LOOK_PITCH_CLAMP, Math.min(HOOD_LOOK_PITCH_CLAMP, hoodLookPitch + dPitch))
}

// ── Free-cam state ─────────────────────────────────────────────────────────────
// Pointer-lock FPS mouse-look state for free-fly mode. freecamPos is the camera world
// position; freecamYaw/Pitch are Euler angles (YXZ order — no FPS roll). freecamKeys
// tracks WASD + vertical + boost keys internally so main.js only needs getCameraMode().
const MOUSESENSE    = 0.002   // rad/px
const FREECAM_SPEED = 20      // m/s base fly speed (Claude's discretion per RESEARCH)
const FREECAM_BOOST = 100     // m/s boosted fly speed with Shift held

let isPointerLocked = false
let freecamPos      = new THREE.Vector3()
let freecamYaw      = 0       // radians, Y-axis (world yaw)
let freecamPitch    = 0       // radians, X-axis, clamped to ±(PI/2 - 0.01)
const freecamKeys   = { w: false, a: false, s: false, d: false, space: false, ctrl: false, shift: false }

// Stores the most recent vehicleState so the C-key handler (registered at module load,
// before any vehicleState is available) can read the truck position for freecam entry.
let _lastVehicleState = null

// One-shot: place the camera exactly at its goal on the NEXT updateCamera instead of easing in.
// The chase camera trails, swings and glides in from the last view, which is right while driving and wrong
// the instant the world is handed to the player — it would visibly slide onto the truck. main.js fires this
// when a mode goes live (FEAT-41): a fresh seat behind the truck, facing forward, no trail, no look, no swing.
let _snapNext = false
export function snapCamera () { _snapNext = true }

// FEAT-246: the chase boom's blocker. main.js hands a (pivot, desired) → free fraction function (terrain height
// + one wall ray, see camera-boom.js). The orbit's own pose stays unclamped (FEAT-353: it is derived every frame);
// only the DRAWN position is pulled in along the boom toward the truck — so it still looks at the truck — instantly
// (never see through a wall) and eased back out with BOOM_EASE_TAU (critically damped first-order: 95 % back in
// 3·tau = 0.36 s).
const BOOM_EASE_TAU = 0.12
let _boomProbe = null, _boomS = 1
export function setCameraBoomProbe (fn) { _boomProbe = fn }
function _applyBoom (camera, pivot, dt, snap) {
  if (!_boomProbe) return
  const s = _boomProbe(pivot, camera.position)
  _boomS = snap || s < _boomS ? s : s - (s - _boomS) * Math.exp(-dt / BOOM_EASE_TAU)
  if (_boomS < 1) camera.position.sub(pivot).multiplyScalar(_boomS).add(pivot)
}

// ── Focus override (FEAT-45: camp) ─────────────────────────────────────────────
// A world point the camera orbits instead of the truck. Set while camp is established so the view
// is ON the pad — you made camp, you should be looking at it, not at the back of your own tailgate.
// Deliberately the SMALLEST possible seam: the mouse drag and the right stick steer its own orbit angles
// (orbitTheta/orbitPhi), and clearing it hands straight back to the chase, which glides in from where the view
// was (FEAT-353 _handPos / _handLook — no snap).
// Freecam still wins outright: it is the dev tool and must never be trapped by a game state.
let focusTarget    = null              // THREE.Vector3 or null
const FOCUS_RADIUS = 5                 // m — the fire fills the frame (owner, 2026-10-01: 10 → 7 → 5)
// FEAT-220: a LOCKED focus (the service center) has a fixed list of viewpoints instead of a free orbit: drag and the
// right stick do nothing, and C (the pad's right-stick click) snaps to the next one. null = unlocked.
let focusViews     = null              // [{ p, theta, phi, radius }] or null
let focusViewIdx   = 0
let focusRadius    = FOCUS_RADIUS      // the live focus's radius (the service screen frames the whole truck)
const FOCUS_PHI    = 0.45              // rad — a gentle look-down set on entry; drag from there
// FEAT-288 P6: the opening's orbit also turns on a RIGHT-button drag (its left click turns the card). Only on a focus that
// asks for it (setCameraFocus rightDrag), so camp and the chase keep the left drag alone and the browser's right click.
let focusRightDrag = false

// ── Input listeners ────────────────────────────────────────────────────────────
document.addEventListener('mousedown', e => {
  // ONLY ON THE RENDER CANVAS. This used to exclude just .lil-gui, which was survivable while a
  // drag was free: clicking a panel started a look-drag nobody noticed. It stopped being survivable
  // once the drag took a POINTER LOCK — clicking the pause menu hid the cursor and ate the click, so
  // the menu could not be used at all (owner, 2026-08-07). An allow-list of the one element a look
  // may start on covers every overlay in the app and cannot miss the next one somebody adds.
  //
  // Identified as the FIRST canvas, which is what requestPointerLock already targets in this file —
  // #map2d and #cluster are canvases too, and a look-drag must not start on either.
  //
  // NOT while the menu stage owns the screen (body.stage-on). On a load the menu overlay is gone, so
  // the click DID land on the canvas: this took the pointer lock, which freezes clientX/Y, and the
  // stage's own drag-orbit (src/stage.js, client deltas) died for the whole load (owner, 2026-10-05).
  if ((e.button === 0 || (e.button === 2 && focusTarget && focusRightDrag)) && !focusViews && (cameraMode === 'chase' || _bodyView())
      && e.target === document.querySelector('canvas')
      && !document.body.classList.contains('stage-on')) {
    isDragging = true
    dragLastX  = e.clientX
    dragLastY  = e.clientY
    _capturePointer()
  }
})

/**
 * Take the pointer for a look-drag or an aim (owner, 2026-08-05: running out of trackpad at the edge
 * of a laptop screen was cutting throws short).
 *
 * Locked, the cursor has no position to run out of and we read movementX/Y instead of client deltas,
 * so a look can rotate forever. Freecam already owns the lock in its own mode and is untouched here.
 * The request is fired from a real user gesture (mousedown / keydown) as the API demands, and its
 * rejection is swallowed — the browser refuses during the post-exit cooldown, which is routine when
 * a player taps F twice quickly and not something to log.
 */
function _capturePointer () {
    if (isPointerLocked) return
    document.querySelector('canvas')?.requestPointerLock()?.catch(() => {})
}

/** Give it back — but never steal it from freecam, which holds the lock as its normal state. */
function _releasePointer () {
    if (isDragging || aimMode) return          // the other one is still using it
    if (cameraMode === 'freecam') return
    if (document.pointerLockElement) document.exitPointerLock()
}

document.addEventListener('mousemove', e => {
  // Chase drag-orbit — only when dragging in chase mode (not freecam). FEAT-61: aim mode counts as
  // dragging, which is the whole seam. dragLastX/Y are seeded by setAimMode so the first mousemove
  // after F goes down cannot fling the view by the distance the cursor happened to sit from its
  // last drag.
  if ((isDragging || aimMode) && cameraMode === 'chase') {
    // Locked → movementX/Y (no cursor, no screen edge to hit). Unlocked → client deltas, which is
    // the path that still runs while the lock request is in flight or was refused.
    const dx = isPointerLocked ? e.movementX : e.clientX - dragLastX
    const dy = isPointerLocked ? e.movementY : e.clientY - dragLastY
    _orbitBy(-dx * DRAG_SENSITIVITY, dy * DRAG_SENSITIVITY)
    dragLastX   = e.clientX
    dragLastY   = e.clientY
  }

  // Hood / cockpit drag-look — accumulate a yaw/pitch offset around the body forward. Drag right → look
  // right, drag down → look down (signs chosen so the view follows the cursor). Clamped; eased
  // back to forward on release in updateCamera. BUG-354: aiming a throw (hold F) turns it too, as it does the chase orbit.
  if ((isDragging || aimMode) && _bodyView()) {
    const dx = isPointerLocked ? e.movementX : e.clientX - dragLastX
    const dy = isPointerLocked ? e.movementY : e.clientY - dragLastY
    _bodyLook(-dx * DRAG_SENSITIVITY, -dy * DRAG_SENSITIVITY)
    dragLastX     = e.clientX
    dragLastY     = e.clientY
  }

  // Freecam pointer-lock FPS look — only when pointer is locked and in freecam mode.
  // Gated separately so freecam mouse deltas never reach orbit state.
  if (isPointerLocked && cameraMode === 'freecam') {
    freecamYaw   -= e.movementX * MOUSESENSE
    freecamPitch -= e.movementY * MOUSESENSE
    freecamPitch  = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, freecamPitch))
  }
})

document.addEventListener('mouseup', () => { isDragging = false; _releasePointer() })
// FEAT-288 P6: no browser menu over a right drag of the opening's orbit (fires on the press on macOS, the release on Windows).
document.addEventListener('contextmenu', e => { if (focusTarget && focusRightDrag && e.target === document.querySelector('canvas')) e.preventDefault() })
document.addEventListener('mouseleave', () => { isDragging = false; _releasePointer() })

// Pointer lock state — driven by browser event only (T-07-01-PL: never set speculatively).
document.addEventListener('pointerlockchange', () => {
  isPointerLocked = !!document.pointerLockElement
})

// Canvas click re-captures pointer lock when in freecam but pointer was released by Esc.
// Deferred to document.addEventListener('DOMContentLoaded') would fail here (module scripts
// run after parse) so we use a lazy querySelector at listener fire time.
document.addEventListener('click', e => {
  const canvas = document.querySelector('canvas')
  if (canvas && e.target === canvas && cameraMode === 'freecam' && !isPointerLocked) {
    // Swallow the rejection: requestPointerLock rejects (and logs "Uncaught (in promise)")
    // during the browser's post-exitPointerLock cooldown. Optional chaining guards older
    // browsers that return undefined instead of a promise (WR-02).
    canvas.requestPointerLock()?.catch(() => {})
  }
})

// Freecam WASD + vertical + boost key state (module-private).
// Maps: W/A/S/D, Space→space, Control→ctrl, Shift→shift.
// These listeners only mutate freecamKeys; they do not interfere with truck WASD
// (vehicle.js has its own independent listeners on the same keys).
document.addEventListener('keydown', e => {
  switch (e.key) {
    case 'w': case 'W': freecamKeys.w     = true; break
    case 's': case 'S': freecamKeys.s     = true; break
    case 'a': case 'A': freecamKeys.a     = true; break
    case 'd': case 'D': freecamKeys.d     = true; break
    case ' ':           freecamKeys.space = true; break
    case 'Control':     freecamKeys.ctrl  = true; break
    case 'Shift':       freecamKeys.shift = true; break
  }
})
// Capture phase: key RELEASES must land even when focus sits inside the lil-gui panel (its root
// stops propagation of key events, which would otherwise leave a fly key stuck on) — see the
// matching listener in vehicle.js.
document.addEventListener('keyup', e => {
  switch (e.key) {
    case 'w': case 'W': freecamKeys.w     = false; break
    case 's': case 'S': freecamKeys.s     = false; break
    case 'a': case 'A': freecamKeys.a     = false; break
    case 'd': case 'D': freecamKeys.d     = false; break
    case ' ':           freecamKeys.space = false; break
    case 'Control':     freecamKeys.ctrl  = false; break
    case 'Shift':       freecamKeys.shift = false; break
  }
}, true)

// C-key listener — upgraded from the original single-mode toggle.
// D-01: Shift+C enters/exits freecam. C alone cycles VIEW_CYCLE when not in freecam,
//       or exits freecam when in it.
document.addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'c') return
  if (e.shiftKey) {
    if (cameraMode !== 'freecam') {
      _enterFreecam()
    } else {
      _exitFreecam()
    }
  } else if (focusViews && cameraMode !== 'freecam') {
    _seatView((focusViewIdx + 1) % focusViews.length)
  } else {
    if (cameraMode !== 'freecam') {
      cameraMode = VIEW_CYCLE[(VIEW_CYCLE.indexOf(cameraMode) + 1) % VIEW_CYCLE.length]
    } else {
      _exitFreecam()  // C alone also exits freecam per D-01
    }
  }
})

// ── Freecam helpers ────────────────────────────────────────────────────────────

// Zero all held-key state. Called on freecam entry AND exit so a Shift held for the
// Shift+C toggle (or any key still down at mode switch) can't leak into the next
// freecam session — otherwise the camera silently re-enters at boost speed (WR-03).
function _resetFreecamKeys () {
  for (const k in freecamKeys) freecamKeys[k] = false
}

function _enterFreecam () {
  if (!_lastVehicleState) return  // guard against call before first updateCamera frame
  _resetFreecamKeys()
  // Spawn behind + above the truck, mirroring the chase-cam offset (D-04), so the truck
  // is immediately in view on entry. The chase's resting offset is body-space (behind +Z, above +Y);
  // rotate by yaw only so the spawn tracks heading without inheriting car pitch/roll.
  const euler  = new THREE.Euler().setFromQuaternion(_lastVehicleState.quaternion, 'YXZ')
  const yawQ   = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), euler.y)
  const offset = new THREE.Vector3(0, ORBIT_DIST * Math.sin(ORBIT_PHI0), ORBIT_DIST * Math.cos(ORBIT_PHI0)).applyQuaternion(yawQ)
  freecamPos.copy(_lastVehicleState.position).add(offset)
  // Orient to look AT the truck so it's framed on entry (fixes prior reversed-facing spawn).
  // Solve yaw/pitch for the YXZ forward convention used in updateCamera:
  //   forward = (-cosθ·sinψ, sinθ, -cosθ·cosψ)  ⇒  ψ = atan2(-dx,-dz), θ = asin(dy)
  const dir = _lastVehicleState.position.clone().sub(freecamPos).normalize()
  freecamYaw   = Math.atan2(-dir.x, -dir.z)
  freecamPitch = Math.asin(Math.max(-1, Math.min(1, dir.y)))
  cameraMode   = 'freecam'
  const canvas = document.querySelector('canvas')
  if (canvas) canvas.requestPointerLock()?.catch(() => {})  // swallow cooldown rejection (WR-02)
}

function _exitFreecam () {
  _resetFreecamKeys()  // clear boost/move keys so the next entry starts at base speed (WR-03)
  cameraMode = 'chase'
  document.exitPointerLock()
  // No position snap needed: the chase's hand-off glide (FEAT-353 _handPos, ORBIT_LAG_K) absorbs the jump from
  // freecam → chase (CAM-03 no-snap). The heading needs no glide: the orbit kept running under freecam, so the
  // chase resumes already behind the truck.
}

/**
 * Update camera position and orientation each render frame.
 * Called after syncMeshesToState in the render loop.
 *
 * @param {THREE.PerspectiveCamera} camera — Three.js camera; mutated in-place (position and quaternion/lookAt)
 * @param {object} vehicleState — {position: THREE.Vector3, quaternion: THREE.Quaternion, velocity: THREE.Vector3}
 * @param {number} dt — frame delta time in seconds (wall clock: input, freecam, the look timers)
 * @param {number} [followDt] — BUG-102: how far the DRAWN truck advanced in sim time this frame. The chase
 *   orbit (its trail, pitch low-pass, rate caps and swing) runs on it, so the trail is the same in meters at any load.
 *   It equals `dt` at a healthy frame rate; it falls behind only when the sim does (PERF-32's catch-up budget
 *   runs it in slow motion, a hold stops it). On the wall clock the spring then pulled in tight around a
 *   slow-motion truck and dropped back behind it the moment the frame rate recovered.
 * @param {number} [alpha] — how far the drawn truck is between the last two physics steps (the cockpit's head is drawn there too).
 * @returns {void}
 */
export function updateCamera (camera, vehicleState, dt, followDt = dt, alpha = 1) {
  // Store latest vehicleState reference so the C-key listener can read truck position.
  _lastVehicleState = vehicleState
  const snap = _snapNext   // consumed here, whichever branch below runs
  _snapNext = false

  if (snap) { padLookT = 0; resetHead(_head) }
  const parked = lookParked(vehicleState.velocity.x, vehicleState.velocity.z, vehicleState.throttle)
  if (_parkedWas && !parked) padLookT = 0   // started driving: the stick's look lets go at once, as the mouse's does
  _parkedWas = parked
  // FEAT-133: not while the map is open — there the right stick pans the map.
  _stickLook = cameraMode !== 'freecam' && !focusViews && !pad.mapActive() && !!(pad.lookX || pad.lookY)
  if (_stickLook) {
    padLookT = PAD_PARAMS.orbitHold >= ORBIT_HOLD_NEVER ? Infinity : PAD_PARAMS.orbitHold   // DEC-583: "never" = no re-centre
    const r = PAD_PARAMS.orbitRate * dt
    if (_bodyView()) _bodyLook(-pad.lookX * r, -pad.lookY * r)   // stick right / up = look right / up
    else _orbitBy(-pad.lookX * r, pad.lookY * r)   // same signs as a mouse drag in the stick's direction
  } else if (!parked) padLookT = Math.max(0, padLookT - dt)
  const padLook = padLookT > 0 || _stickLook   // FEAT-337: with a 0 s re-centre time a deflected stick counts on its own

  // FEAT-353: the orbit steps every frame, on the drawn truck's sim clock (BUG-102), whatever is drawn below.
  const q = vehicleState.quaternion
  _fwd.set(0, 0, -1).applyQuaternion(q)
  const view = cameraMode === 'freecam' ? 'freecam' : focusTarget ? 'focus' : cameraMode
  const pose = stepOrbit(_orbit, {
    pos: vehicleState.position, fwd: _fwd, vel: vehicleState.velocity,
    spinY: vehicleState.angularVelocity?.y ?? 0, upY: 1 - 2 * (q.x * q.x + q.z * q.z),   // world-Y of body up
    looking: view === 'chase' && (isDragging || aimMode || padLook || parked), snap,
    speed: PAD_PARAMS.orbitReturnSpeed * Math.PI / 180, flip: PAD_PARAMS.reverseFlip,
  }, followDt)
  const viewWas = _viewWas
  _viewWas = view
  const near = view === 'cockpit' ? COCKPIT_NEAR : NEAR
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix() }

  if (cameraMode === 'freecam') {
    // ── Freecam branch: WASD fly along look direction, Space/Ctrl vertical, Shift boost ──
    // Forward vector derived from freecamPitch + freecamYaw in YXZ Euler order (D-03).
    const forward = _fwd.set(0, 0, -1).applyEuler(_euler.set(freecamPitch, freecamYaw, 0, 'YXZ'))
    const right   = _right.set(1, 0, 0).applyEuler(_euler.set(0, freecamYaw, 0, 'YXZ'))
    const speed   = freecamKeys.shift ? FREECAM_BOOST : FREECAM_SPEED
    if (freecamKeys.w) freecamPos.addScaledVector(forward,  speed * dt)
    if (freecamKeys.s) freecamPos.addScaledVector(forward, -speed * dt)
    if (freecamKeys.a) freecamPos.addScaledVector(right,   -speed * dt)
    if (freecamKeys.d) freecamPos.addScaledVector(right,    speed * dt)
    if (freecamKeys.space) freecamPos.y += speed * dt
    if (freecamKeys.ctrl)  freecamPos.y -= speed * dt

    camera.position.copy(freecamPos)
    // 'YXZ' Euler order: yaw applied first in world space, then pitch in local space.
    // This is the FPS-camera convention that prevents roll at zenith (RESEARCH §Pitfall 8).
    camera.rotation.set(freecamPitch, freecamYaw, 0, 'YXZ')
    return  // Do not fall through to chase/hood branches
  }

  if (focusTarget) {
    // ── Camp focus: orbit a fixed world point ────────────────────────────────
    const cosP   = Math.cos(orbitPhi)
    const goalPos = _goalPos.set(
      focusTarget.x + focusRadius * cosP * Math.sin(orbitTheta),
      focusTarget.y + focusRadius * Math.sin(orbitPhi),
      focusTarget.z + focusRadius * cosP * Math.cos(orbitTheta)
    )
    camera.position.lerp(goalPos, snap ? 1 : 1 - Math.exp(-ORBIT_LAG_K * dt))
    camera.lookAt(focusTarget)
    return
  }

  if (cameraMode === 'chase') {
    // ── Chase: the orbit's pose, looking AT the truck (FEAT-353) ─────────────────
    // Arriving from another view, start where it left the camera and where it looked; both offsets die away.
    if (snap || !viewWas) { _handPos.set(0, 0, 0); _handLook.set(0, 0, 0) }
    else if (viewWas !== 'chase') {
      _handPos.set(camera.position.x - pose.x, camera.position.y - pose.y, camera.position.z - pose.z)
      _handLook.set(0, 0, -1).applyQuaternion(camera.quaternion)
        .multiplyScalar(camera.position.distanceTo(vehicleState.position)).add(camera.position).sub(vehicleState.position)
    } else {
      const a = Math.exp(-ORBIT_LAG_K * dt)
      _handPos.multiplyScalar(a); _handLook.multiplyScalar(a)
    }
    camera.position.set(pose.x, pose.y, pose.z).add(_handPos)
    _applyBoom(camera, vehicleState.position, dt, snap)
    camera.lookAt(_lookAt.copy(vehicleState.position).add(_handLook))
  } else {
    // Hood cam (the cockpit is this branch at COCKPIT_EYE_LOCAL): fixed offset at the rear edge of the hood, just outside the windshield
    // (body space → world space). Body -Z is forward; the hood spans z∈[-2.2,-0.95] with its
    // top surface at y≈0.21, and the windshield/cab front face is at z≈-0.95. Placing the camera
    // at z=-1.0 (a hair ahead of the glass) and y=0.75 (~0.54 above the hood) gives a clean
    // forward view over the hood with no body interior clipping into frame.
    const cockpit = cameraMode === 'cockpit'
    const rest = cockpit && _orbit.reverse ? -HEAD_PARAMS.backYaw * Math.PI / 180 : 0
    if (cockpit && viewWas === 'cockpit' && !snap) hoodLookYaw += _restYaw - rest   // else a cut: already looking that way
    _restYaw = rest

    // Drag-look re-center: when not actively dragging, ease the look offset back to forward so
    // releasing the mouse snaps the view back over the hood (chase-cam-style snap-back behind).
    const looking = isDragging || aimMode || padLook   // BUG-354: an aimed throw holds the look too, through the throw
    if (looking || !cockpit) _turn.yaw = _turn.pitch = 0
    if (cockpit) {   // the head turns back on its spring; a turn under way when the truck stops is finished, not left half round
      if (!looking && (!parked || _turn.yaw || _turn.pitch)) {
        hoodLookYaw = stepTurn(_turn, 'yaw', hoodLookYaw, dt); hoodLookPitch = stepTurn(_turn, 'pitch', hoodLookPitch, dt)
      }
    } else if (!looking && !parked) {   // FEAT-420: parked, the hood look holds too
      const decay = Math.exp(-HOOD_RECENTER_STIFFNESS * dt)
      hoodLookYaw   *= decay
      hoodLookPitch *= decay
      if (Math.abs(hoodLookYaw)   < 1e-3) hoodLookYaw   = 0
      if (Math.abs(hoodLookPitch) < 1e-3) hoodLookPitch = 0
    }
    const lookYaw = _restYaw + hoodLookYaw

    const hoodOffset = _offset.copy(cockpit ? COCKPIT_EYE_LOCAL : HOOD_OFFSET_LOCAL)
    if (cockpit) {
      headPose(_head, alpha, _headPos, _headRot)
      hoodOffset.x += _headPos[0] + shoulderLean(lookYaw); hoodOffset.y += _headPos[1]; hoodOffset.z += _headPos[2]
    }
    hoodOffset.applyQuaternion(vehicleState.quaternion)
    camera.position.copy(vehicleState.position).add(hoodOffset)

    // Lock orientation to the body — no horizon stabilization — then layer the drag-look offset
    // on top. A Three.js camera looks down its local -Z with local +Y up, which matches body
    // forward/up, so the body quaternion makes the view roll/pitch 1:1 with the truck; the YXZ
    // offset (yaw about local up, then pitch about local right) lets you glance around without
    // introducing roll, relative to the body frame.
    const lookOffset = _lookQ.setFromEuler(_euler.set(hoodLookPitch + (cockpit ? COCKPIT_PITCH : 0), lookYaw, 0, 'YXZ'))
    camera.quaternion.copy(vehicleState.quaternion)
    if (cockpit) camera.quaternion.multiply(_headQ.set(_headRot[0] / 2, _headRot[1] / 2, _headRot[2] / 2, 1).normalize())   // small angles
    camera.quaternion.multiply(lookOffset)
  }
}

/**
 * FEAT-61 — hold-to-aim. Turns the live view's look on without a mouse button (the chase orbit; BUG-354: the hood's and
 * the cockpit's look as well, so a throw keeps the view the player chose), and seeds the drag
 * origin from the cursor's CURRENT position so the first mousemove is a delta of zero rather than
 * however far the pointer drifted since the last real drag.
 *
 * Freecam has its own look and is left alone. Idempotent
 * — main.js calls it on every keydown, and keydown repeats.
 */
export function setAimMode (on, cursorX = dragLastX, cursorY = dragLastY) {
    if (on === aimMode) return
    aimMode = on
    if (on) { dragLastX = cursorX; dragLastY = cursorY; _capturePointer() }
    else _releasePointer()
}

/** True while hold-to-aim is engaged. */
export function isAiming () { return aimMode }

/** FEAT-288 P6: the orbit's angles (rad) — main.js reads whether the player turned the opening's orbit since it set them. */
export function getOrbitAngles () { return { theta: orbitTheta, phi: orbitPhi } }

/** FEAT-133: true while the right stick is steering the view (moved, or within orbitHold of it). */
export function isPadLooking () { return padLookT > 0 || _stickLook }

/**
 * Point the camera at a world spot instead of the truck (FEAT-45: the camp pad), or pass null to
 * hand it back to chase/hood. No-op on the freecam path — the dev camera outranks game states.
 * SM-3's service screen frames the parked truck through the same seam: `theta` seats the orbit's
 * bearing on entry (the front three-quarter) and `radius` backs off far enough to hold the truck.
 *
 * FEAT-178: `phi` seats the look-down too (the service station's fixed corner).
 * FEAT-288 P6: `rightDrag` lets a right-button drag turn the orbit too (the opening, whose left click turns its card).
 *
 * @param {{x:number,y:number,z:number}|null} p
 * @param {{theta?:number, phi?:number, radius?:number, rightDrag?:boolean}} [o]
 */
export function setCameraFocus (p, { theta = null, phi = null, radius = FOCUS_RADIUS, rightDrag = false } = {}) {
  focusRightDrag = !!p && rightDrag
  if (!p) { focusTarget = null; focusViews = null; return }
  if (!focusTarget) orbitPhi = FOCUS_PHI   // seat the look-down once, on entry; drag owns it after
  if (phi !== null) orbitPhi = phi
  if (theta !== null) orbitTheta = theta
  focusRadius = radius
  focusTarget = new THREE.Vector3(p.x, p.y, p.z)
}

/** FEAT-220: lock the camera to `views` (the first is seated now) until setCameraFocus(null) clears the focus. */
export function setCameraViews (views) {
  focusViews = views
  _seatView(0)
}

function _seatView (i) {
  focusViewIdx = i
  const v = focusViews[i]
  setCameraFocus(v.p, v)
  snapCamera()   // a viewpoint is a cut, never a glide through the wall
}

/**
 * Returns the current camera mode string.
 *
 * @returns {'chase'|'hood'|'cockpit'|'freecam'}
 */
export function getCameraMode () {
  return cameraMode
}

/** What the last updateCamera drew: a camera mode, or 'focus' while a focus (camp, service) holds the view. */
export function getDrawnView () {
  return _viewWas
}

/**
 * Returns a COPY of the freecam position Vector3.
 * Used by main.js to pass the camera position to terrainSystem.update() when in freecam
 * so the terrain chunk ring streams around the camera rather than the truck (D-21).
 * Returns a clone (not the live internal instance) so callers cannot alias or mutate
 * module-private camera state across the boundary (WR-05). Allocation is negligible and
 * only occurs while in free-cam.
 *
 * @returns {THREE.Vector3} a fresh copy of the freecam world position
 */
export function getFreecamPosition () {
  return freecamPos.clone()
}

/**
 * Returns the freecam yaw (radians, world-Y rotation). Used by the freecam "teleport here"
 * feature so the truck faces the direction the camera was looking. YXZ forward at pitch 0 is
 * (-sinψ, 0, -cosψ), which matches the truck's setFromAxisAngle(Y, heading) forward exactly —
 * so heading = freecamYaw with no conversion.
 *
 * @returns {number} freecam yaw in radians
 */
export function getFreecamYaw () {
  return freecamYaw
}

/**
 * Exit free-cam back to chase (no-op if not in free-cam). Used by the free-cam "teleport here"
 * action so the player is dropped straight behind the truck at the new spot.
 */
export function exitFreecam () {
  if (cameraMode === 'freecam') _exitFreecam()
}

// Dev handle: place the freecam programmatically (world pos + yaw/pitch, radians). Exposed on
// `window.__view` in main.js — used by the headless screenshot tool (test/screenshot.mjs) and the browser
// console to jump to a spot for visual troubleshooting. Mirrors the window.terrain / window.sky handles.
export function placeFreecam (x, y, z, yaw, pitch) {
  freecamPos.set(x, y, z); freecamYaw = yaw; freecamPitch = pitch; cameraMode = 'freecam'
}
