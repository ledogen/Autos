/**
 * src/drivetrain.js — FEAT-23 Phase 1: engine → torque-converter → automatic gearbox → final drive.
 *
 * Replaces the flat-torque stub (throttle × maxDriveTorque) that could not climb steep grades
 * (only ~2170 N tractive vs ~2610 N needed at 20%) and pulled unrealistically hard at speed.
 * A gear reduction multiplies engine torque by gearRatio × finalDrive (≈9–15× in 1st) for real
 * hill-climbing grunt, while high gears drop wheel torque as road speed rises so acceleration
 * tapers realistically. The torque converter multiplies torque at low speed ratio and lets the
 * engine hold RPM while the wheels are nearly stopped — curing the stall-and-roll-back oscillation.
 *
 * SIMPLIFIED / quasi-static converter (no separate engine-inertia integration or K-factor table):
 *   engineRPM = max(idle, stallRPM(pedal), turbineRPM / couplingSR)
 * so at low wheel speed the engine sits at its pedal-dependent stall speed (high slip → high torque
 * ratio), and once the turbine outruns the stall speed the engine is coupled to it (SR → couplingSR,
 * TR → 1). Rock-solid stable, cheap, and tunable — matches the project's hand-rolled-physics constraint.
 *
 * RWD open diff (Phase 1): axle torque splits equally across the two rear wheels (indices 2,3).
 * Later FEAT-23 phases add LSD/locked diffs, 4WD, and a manual transmission.
 *
 * Pure math — no Three.js import (matches module conventions). Called once per physics step from
 * stepPhysics BEFORE the per-wheel loop; writes params._driveTorque[4], which physics.js's ω solve reads.
 *
 * State lives on vehicleState.drivetrain = { engineRPM, gear, shiftTimer, activeGear }
 * (persists across steps for shift hysteresis + HUD). gear: 0 = reverse, 1..N = forward gear index.
 * A shift in flight (both boxes): shifting / shiftT [s left] / shiftTo — beginShift / tickShift below.
 */

import { TRANSMISSIONS } from '../data/transmissions.js'
import { seized } from './ignition.js'
import { wheelInertiaOf, wheelRadiusOf } from './suspension.js'

const SEIZE_SLIP_W = 1   // rad/s of clutch slip over which a seized engine's clutch drag builds to its capacity

const RPM_PER_RAD = 60 / (2 * Math.PI)   // rad/s → rev/min
const SHIFT_MATCH_W = 100 / RPM_PER_RAD   // rad/s (100 rpm) — input-vs-target shaft mismatch a clutch-in shift tolerates without grinding (BUG-218)

/** BUG-218: |input shaft − target gear's speed| [rad/s] for a shift with the clutch in — the input shaft rides the
 * flywheel (engineOmega), the target gear's teeth turn with the output (axle × that gear's ratio; N = 0). */
function clutchInMismatch (st, axleOmega, target, gears, finalDrive, params) {
  const tr = target > 0 ? gears[target - 1] : target < 0 ? -params.reverseRatio : 0
  return Math.abs(st.engineOmega - axleOmega * tr * finalDrive)
}

/**
 * Fit gearbox `key` (a data/transmissions.js entry) to the vehicle: its ratios spread over the params,
 * and a manual lands in N, clutch unlocked, no shift in flight (FEAT-126). The one path behind the
 * debug Transmission selector and the run setting (FEAT-41).
 */
export function fitTransmission (params, vehicleState, key) {
  Object.assign(params, TRANSMISSIONS[key])
  params.transmission = key
  const d = vehicleState?.drivetrain
  if (d) { d.mGear = 0; d.shiftT = 0; d.shifting = false; d.locked = false }
  params._drivenInertia = 0
}

/**
 * A shift in flight, the ONE mechanism both boxes use: nothing drives through the box for `time` [s], then
 * st.shiftTo lands. The manual sits in N for the synchro time (manualShiftTime × _transShiftScale: a worn box
 * shifts slower, src/damage.js — a manual-only track); the automatic cuts drive torque for its clutch-to-clutch
 * time (autoShiftTime; owner 2026-11-20: "the shifts are too instantaneous").
 * ponytail: a hard cut, not a real box's torque-phase overlap and inertia-phase rpm drop (the tach falls at the land).
 */
function beginShift (st, to, time) { st.shiftTo = to; st.shiftT = time; st.shifting = time > 0 }
/** Tick the shift in flight; true on the step it lands (the caller sets its own gear to st.shiftTo). */
function tickShift (st, dt) {
  let landed = false
  if (st.shiftT > 0) { st.shiftT -= dt; if (st.shiftT <= 0) { st.shiftT = 0; landed = true } }
  st.shifting = st.shiftT > 0
  return landed
}

// Input-routing threshold, shared with physics.js's brake routing: reverse engages only when clearly
// stopped/rolling back.
export const REV_THRESHOLD = 2 / 3.6     // +0.556 m/s — S drives reverse below this, brakes above it

/** The automatic's reverse rule: S drives reverse when no throttle is down and the truck is at or below
 * REV_THRESHOLD. Shared with physics.js, which hands the traction assists the same drive pedal (FEAT-159). */
export const autoReverse = (vehicleState, vForward) =>
  (vehicleState.throttle || 0) <= 0 && (vehicleState.brake || 0) > 0 && vForward <= REV_THRESHOLD

/** The rev limiter: the share of torque left at `rpm`, cut linearly to nothing over the 200 rpm above `redline`. Every
 *  reader of the limiter goes through this one (both gearboxes here, the shop's dyno curve: FEAT-189). */
export const revLimiterCut = (rpm, redline) => rpm > redline ? Math.max(0, 1 - (rpm - redline) / 200) : 1

/**
 * Interpolate the engine torque curve (piecewise-linear lookup) at a given RPM.
 * curve is an ascending array of [rpm, torqueNm] control points; clamps outside the table range.
 * @returns {number} engine torque [N·m] at wide-open throttle before scale/limiter.
 */
export function engineTorqueAt (rpm, curve) {
  const n = curve.length
  if (n === 0) return 0
  if (rpm <= curve[0][0]) return curve[0][1]
  if (rpm >= curve[n - 1][0]) return curve[n - 1][1]
  for (let i = 1; i < n; i++) {
    if (rpm <= curve[i][0]) {
      const [r0, t0] = curve[i - 1]
      const [r1, t1] = curve[i]
      const f = (rpm - r0) / (r1 - r0)
      return t0 + f * (t1 - t0)
    }
  }
  return curve[n - 1][1]
}

// ── Engine losses (FEAT-50 fuel model's terms; FEAT-126 reads them as engine braking) ──────────────
export const P_ATM = 101.325   // kPa
/** m³ of swept volume → N·m per Pa of mean effective pressure (four-stroke: Vd / 4π). */
export const mepToNm = (engine) => engine.displacementL * 1e-3 / (4 * Math.PI)
/** Friction torque [N·m] — the Barnes-Moss friction MEP (a + b·N + c·N², N in krpm) over the swept volume. */
export const frictionNm = (engine, rpm) => { const Nk = rpm / 1000; return (engine.fmepA + engine.fmepB * Nk + engine.fmepC * Nk * Nk) * 1e3 * mepToNm(engine) }
/**
 * Closed-throttle engine DRAG [N·m]: friction + pumping against the idle vacuum (manifold at mapFloor)
 * + accessories — the losses the fuel map makes the fuel pay for, turned around into engine braking.
 * Only the manual gearbox reads it: the converter path has no engine braking.
 */
export const engineDragNm = (engine, rpm) =>
  frictionNm(engine, rpm) + engine.pumpingK * P_ATM * 1e3 * (1 - engine.mapFloor) * mepToNm(engine) + engine.accessoryNm

// Rear differential (FEAT-23): open = equal split, wheels free. LSD/locked add an internal coupling
// torque ∝ the rear wheels' speed difference that shuttles torque from the faster (spinning) wheel to
// the slower (gripping) one — clamped/viscous for the helical LSD, stiff for locked, and stiff up to the
// packs' capacity for the clutch type (FEAT-166). Total axle torque is preserved
// (couple is added to one wheel and subtracted from the other). Uses start-of-step wheel ω (operator-
// split, like the rest of stepDrivetrain). diffLockCoupling is kept ≤ ~36 so this explicit term is stable.
function splitRearAxle (T, axleTorque, vehicleState, params) {
  const perWheel = axleTorque / 2
  const mode = params.rearDiffMode
  let couple = 0, dOm = 0
  if (mode !== 'open') {
    dOm = (vehicleState.wheelOmega?.[2] ?? 0) - (vehicleState.wheelOmega?.[3] ?? 0)
    if (mode === 'locked') {
      couple = params.diffLockCoupling * dOm
    } else if (mode === 'clutch') {
      // FEAT-166: a clutch-pack LSD (the Ranger's factory type) — friction packs that hold until the
      // torque across them passes their capacity: spring preload plus a share of the input torque (the
      // side gears' separating force loads the packs). Worn packs (params._diffClutchScale, damage.js)
      // carry less; at 0 it is an open diff. Below capacity it locks on the welded diff's coupling.
      const cap = (params.diffClutchPreload + params.diffClutchRamp * Math.abs(axleTorque)) * (params._diffClutchScale ?? 1)
      couple = Math.max(-cap, Math.min(cap, params.diffLockCoupling * dOm))
    } else { // limited-slip (helical)
      const cap = params.diffLsdMaxTorque
      couple = Math.max(-cap, Math.min(cap, params.diffLsdCoupling * dOm))
    }
  }
  T[2] = perWheel - couple   // faster rear wheel (higher ω) sheds torque to the slower one
  T[3] = perWheel + couple
  // FEAT-166: the heat the clutch packs slip [W] — what wears them (damage.js). Written only by a
  // clutch diff (and zeroed after one), so no other truck's state grows a field.
  const st = vehicleState.drivetrain
  if (mode === 'clutch') st.diffSlipW = Math.abs(couple * dOm)
  else if (st.diffSlipW) st.diffSlipW = 0
}

/**
 * The idle the controller holds [rpm]: cold fast idle at idleColdC easing linearly to engineIdleRPM by
 * idleWarmC. vehicleState.engineTempC is published by the FEAT-51 heat model (damage.js); ABSENT reads
 * as warm, so every headless gate keeps today's flat idle.
 */
export function idleTargetRPM (vehicleState, params) {
  const warm = params.engineIdleRPM
  const T = vehicleState.engineTempC
  if (T == null) return warm
  const c0 = params.idleColdC, c1 = params.idleWarmC
  const cold = Math.max(0, Math.min(1, (c1 - T) / (c1 - c0)))
  return warm + cold * (params.idleColdRPM - warm)
}

// ── FEAT-120: the start transient — key-on to settled idle, as a lag and a flare curve ───────────
//
// Cranking: the starter pulls the engine toward ignitionCrankRPM through a first-order lag
// (ignitionCrankRpmLag). After the catch the engine follows a flare target through the same lag:
//   target = idle + (peak − idle) · a(t),   a(t) = x·e^(1−x),  x = t / engineStartFlareRiseS
// a(t) rises from 0, peaks at 1 when t = rise and is down to ~0.09 by 5× rise. `peak` runs from
// engineStartFlareRPM (warm) to engineColdFlareRPM (stone cold) on the same cold fraction as the fast
// idle, and `idle` is idleTargetRPM, so a cold engine settles onto its fast idle.
// The owner chose this over the crank integrator it replaced (2026-10-19, "I like the simplicity"):
// that model's emergent flare (1261 warm / 1435 cold) and engine-sim's start takes set the targets.
// It hands back to the quasi-static model once the flare has decayed (x > START_HANDBACK_X). Absent
// ignition ⇒ never runs. The manual (stepManual) feeds the same target to its idle valve instead.
const START_HANDBACK_X = 6

/** The flare's rpm target `t` s after the catch, settling onto `idleTarget` (the curve above). */
function startFlareRPM (t, idleTarget, params) {
  const x = t / params.engineStartFlareRiseS
  const warmIdle = params.engineIdleRPM
  const cold = Math.max(0, Math.min(1, (idleTarget - warmIdle) / Math.max(1, params.idleColdRPM - warmIdle)))
  const warmPeak = params.engineStartFlareRPM
  const peak = warmPeak + cold * (params.engineColdFlareRPM - warmPeak)
  return idleTarget + Math.max(0, peak - idleTarget) * x * Math.exp(1 - x)
}

function stepStart (st, vehicleState, params, dt, idleTarget) {
  const running = vehicleState.ignition.state === 'running'
  if (!st.starting) { st.starting = true; st.startT = 0 }
  st.startT = running ? st.startT + dt : 0
  const x = st.startT / params.engineStartFlareRiseS
  const target = running ? startFlareRPM(st.startT, idleTarget, params) : params.ignitionCrankRPM
  st.engineRPM += (target - st.engineRPM) * (1 - Math.exp(-dt / params.ignitionCrankRpmLag))
  st.fuelPowerW = running ? params.engineIdlePowerW : 0
  return !(running && x > START_HANDBACK_X)
}

/**
 * Step the drivetrain one fixed timestep and write per-wheel drive torque into params._driveTorque.
 *
 * @param {object} vehicleState - uses .throttle, .brake (reverse pedal), .wheelOmega[2,3], .drivetrain.
 * @param {object} params - RANGER_PARAMS (drivetrain fields below); mutates params._driveTorque[4].
 * @param {number} dt - fixed timestep [s].
 * @param {number} vForward - vehicle CG longitudinal speed [m/s] (velocity · forward); signed.
 */
export function stepDrivetrain (vehicleState, params, dt, vForward) {
  // Ensure scratch + state exist.
  const T = params._driveTorque || (params._driveTorque = [0, 0, 0, 0])
  T[0] = 0; T[1] = 0; T[2] = 0; T[3] = 0
  const st = vehicleState.drivetrain || (vehicleState.drivetrain = { engineRPM: params.engineIdleRPM, gear: 1, shiftTimer: 0 })

  const gears      = params.gearRatios
  const nGears     = gears.length
  const finalDrive = params.finalDrive
  const idle       = idleTargetRPM(vehicleState, params)   // FEAT-120: cold fast idle
  const redline    = params.engineRedlineRPM
  const couplingSR = params.converterCouplingSR
  const stallTR    = params.converterStallTorqueRatio
  const stallRPMwot = params.converterStallRPM
  const curve      = params.engineTorqueCurve

  const throttle = vehicleState.throttle || 0
  const brake    = vehicleState.brake || 0

  // ── Mode: reverse only when the S-pedal is down, no throttle, and stopped/rolling back ──────────
  const reverse = autoReverse(vehicleState, vForward)
  st.shiftTimer = Math.max(0, (st.shiftTimer || 0) - dt)
  if (st.upDwell) st.upDwell = Math.max(0, st.upDwell - dt)   // BUG-244, see the downshift below
  if (st.kickDwell) st.kickDwell = Math.max(0, st.kickDwell - dt)   // FEAT-388, see the downshift below

  // Clamp forward gear index into range.
  if (st.gear < 1) st.gear = 1
  if (st.gear > nGears) st.gear = nGears

  const dir   = reverse ? -1 : 1
  const ratio = reverse ? params.reverseRatio : gears[st.gear - 1]
  // S is the reverse throttle. FEAT-159: the traction assists' cap (src/traction.js) trims it — the most
  // pedal the engine may have; absent (headless gates) or both assists off, it is 1.
  const pedal = Math.min(reverse ? brake : throttle, vehicleState.traction?.cap ?? 1)
  const totalRatio = ratio * finalDrive

  // ── Turbine speed from the driven (rear) axle through the rigid gearbox ─────────────────────────
  const axleOmega  = 0.5 * ((vehicleState.wheelOmega?.[2] ?? 0) + (vehicleState.wheelOmega?.[3] ?? 0))
  const turbineRPM = Math.abs(axleOmega * totalRatio) * RPM_PER_RAD

  // ── Wheelspin monitor (FEAT-23): driven-axle surface speed vs actual ground speed ───────────────
  // On an open-diff RWD burnout the rear wheels spin far faster than the truck moves, so the coupled RPM
  // (derived from rear ω) rockets past the upshift point and the box hunts through gears mid-slide. We
  // compare the driven (rear) surface speed to a ground-speed reference — the undriven FRONT wheels (a
  // wheel-speed sensor a real system would read), floored by the CG longitudinal speed so a lifted or
  // locked front axle can't fake a low reference. The excess is wheelspin. Deliberately just a signal +
  // a shift-lock; the traction assists (src/traction.js, FEAT-159) read the wheels per side. The threshold sits ABOVE
  // the normal slip of hard grip (measured p90 ~6.7 m/s) but below burnout slip (~10–20 m/s), so it locks
  // shifts only during genuine wheelspin — NOT during a hard, gripping corner exit.
  const R = (i) => wheelRadiusOf(i, params) || 0.368   // FEAT-330: each corner's fitted tire
  const wheelR    = 0.5 * (R(2) + R(3))                    // the driven axle's
  // Written as (|ω0| + |ω1|·R1/R0)·R0 so a matched pair is the old expression to the bit (fingerprint-physics).
  const frontSurf = 0.5 * (Math.abs(vehicleState.wheelOmega?.[0] ?? 0) + Math.abs(vehicleState.wheelOmega?.[1] ?? 0) * (R(1) / R(0))) * R(0)
  const rearSurf  = Math.abs(axleOmega) * wheelR
  const wheelspin = rearSurf - Math.max(frontSurf, Math.abs(vForward))
  st.wheelspin = wheelspin
  const spinLock = params.wheelspinShiftLock !== false && wheelspin > params.wheelspinThreshold

  // FEAT-126: the manual gearbox is its own model (no converter, an analog clutch, engine inertia).
  // Everything above is shared and pure; branching here leaves the automatic path untouched.
  params._drivenInertia = 0   // only a locked manual clutch couples the engine's inertia to the wheels
  if (params.transmissionType === 'manual') { stepManual(vehicleState, params, dt, vForward, st, T, axleOmega, curve); return }
  if (tickShift(st, dt)) st.gear = st.shiftTo   // st.gear (and the HUD's D-gear) is the old gear until the shift lands

  // ── FEAT-33 ignition gate: OFF / CRANKING short-circuit before any combustion happens ───────────
  // vehicleState.ignition ABSENT ⇒ RUNNING. That default is load-bearing: every headless gate builds
  // a vehicleState by hand with no ignition field, so they keep seeing exactly today's drivetrain and
  // never have to crank the truck before driving it.
  const ignState = vehicleState.ignition ? vehicleState.ignition.state : 'running'
  const dead = seized(vehicleState)   // FEAT-162: a seized engine is off, and the starter can't turn it either
  // Cranking and the catch-to-idle settle are the start transient (stepStart above). They make
  // NO drive torque — T stays all zero — so cranking on a slope cannot creep the truck. A touch of pedal,
  // or a driveline already turning the engine faster, ends the transient early.
  if (!dead && (ignState === 'cranking' || (ignState === 'running' && st.starting && pedal <= 0.02 && turbineRPM / couplingSR <= st.engineRPM))) {
    if (stepStart(st, vehicleState, params, dt, idle)) {
      st.pedal = 0
      st.activeGear = reverse ? 0 : st.gear
      st.coupledRPM = turbineRPM / couplingSR
      return
    }
  }
  if (st.starting) st.starting = false   // only ever written by a start: an uncranked truck's state stays byte-identical
  if (ignState !== 'running' || dead) {
    // Ignition OFF. A dead engine in an automatic left in gear does NOT freewheel: above the
    // converter's coupling speed the turbine drags the impeller — and the whole engine — around, so
    // the truck coasts down on the engine's pumping and friction losses (MORE retardation than
    // idle engine braking, not less). Below that speed the fluid slips and the drag fades out,
    // which is why a key-off coast rolls freely once you are nearly stopped.
    // `couple` ∈ [0,1] is that fade; drag torque rises with the speed the dead engine is turned at.
    const couple = Math.min(1, turbineRPM / params.engineOffCouplingRPM)
    const target = (turbineRPM / couplingSR) * couple
    const dragNm = params.engineOffDrag * (target / 1000) * couple
    const axleDrag = -Math.sign(axleOmega) * dragNm * totalRatio
    T[2] = axleDrag / 2
    T[3] = axleDrag / 2
    // Own RPM lag, NOT engineRpmLag (which defaults to 0 = instant and would snap the tach needle
    // from idle to zero in one step). A dying engine coasts down slowly on its own inertia, which is
    // the whole sound and look of shutting a truck off.
    st.engineRPM += (target - st.engineRPM) * (1 - Math.exp(-dt / params.engineOffRpmLag))
    // FEAT-162: a seized engine doesn't turn. Its converter still churns: ponytail — the drag above is the
    // dead engine's curve, standing in for a stalled impeller's fluid brake (stronger at speed, if modeled).
    if (st.engineRPM < 1 || dead) st.engineRPM = 0
    st.activeGear = reverse ? 0 : st.gear
    st.coupledRPM = turbineRPM / couplingSR
    st.fuelPowerW = 0   // no combustion while off: no fuel burned, no heat made
    return
  }

  // ── Engine RPM (quasi-static converter) ─────────────────────────────────────────────────────────
  // Idle-throttle floor lets the engine make a little torque for creep when engineIdleThrottle > 0
  // (default 0 = no creep, so BUG-20 static-slope hold is untouched at zero input).
  const pedalEff  = Math.max(pedal, params.engineIdleThrottle || 0)
  st.pedal = pedalEff   // FEAT-50: the load the fuel map reads (src/fuel.js) — the same number the torque uses
  const stallRPM  = idle + pedalEff * (stallRPMwot - idle)
  // FEAT-388 (DEC-749): converter LOCK-UP. In 2nd and up, once the converter is past its multiplication phase (the
  // turbine at or above the stall speed: the engine would sit at turbine / couplingSR with TR = 1, 14 % of its power lost
  // in slip) and above lockupRPM, the lock-up clutch applies over lockupTime and the engine turns with the turbine. It
  // drops the moment the turbine falls below the stall speed (a tip-in at low speed gets the converter's multiplication
  // back) or lockupRPM. st.lock ∈ [0, 1] is the applied share: the slip ratio runs couplingSR → 1.
  // ponytail: held through a shift, where a real TCC releases: the hard-cut shift keeps the old gear's ratio until it lands
  // (beginShift), so a release would flare the engine 16 % over the WOT point mid-shift instead of pulling it down.
  const lockable  = !reverse && st.gear >= 2 && params.lockupRPM > 0 && turbineRPM >= Math.max(stallRPM, params.lockupRPM)
  st.lock = lockable ? Math.min(1, (st.lock || 0) + dt / params.lockupTime) : 0
  const slip      = couplingSR + st.lock * (1 - couplingSR)
  const coupled   = turbineRPM / slip
  let engineTarget = Math.max(idle, stallRPM, coupled)
  if (engineTarget > redline + 200) engineTarget = redline + 200   // rev-limiter ceiling

  const tau = params.engineRpmLag || 0
  st.engineRPM = tau > 0
    ? st.engineRPM + (engineTarget - st.engineRPM) * Math.min(1, dt / tau)
    : engineTarget
  if (st.engineRPM < idle) st.engineRPM = idle
  const engineRPM = st.engineRPM

  // ── Torque converter: speed ratio → torque ratio (stall multiplication → 1:1 coupling) ──────────
  const SR = engineRPM > 1 ? Math.min(1, turbineRPM / engineRPM) : 0
  const TR = 1 + (stallTR - 1) * Math.max(0, 1 - SR / couplingSR)

  // ── Engine torque (curve × throttle × scale), with a rev-limiter cut above redline ──────────────
  // SM-3: engine wear/overheat/impact damage scales output torque at every rpm. Published by
  // src/damage.js as params._engineDamageScale; absent → 1. Kept apart from the engineTorqueScale
  // tuning slider (a param) because it is run state.
  const tune = params.engineTorqueScale
  // Fuel ignores the limiter cut: a real limiter cuts fuel in brief bursts, so an engine bouncing off
  // it still burns near full throttle. Cutting heat here made a wheelspinning WOT climb — rpm pinned
  // at redline+200 — read as idle and never overheat (owner, 2026-10-17).
  const Tair = pedalEff * engineTorqueAt(engineRPM, curve) * tune
  // FEAT-50: the low-fuel sputter — a stumble takes torque for a fraction of a second (src/fuel.js
  // stepSputter publishes it; absent fuel state → 1, which every headless gate relies on).
  const engineOut = (rpm, p = pedalEff) => {
    const t = p * engineTorqueAt(rpm, curve) * (tune * (params._engineDamageScale ?? 1.0)) * (vehicleState.fuel?.torqueScale ?? 1)
    return t * revLimiterCut(rpm, redline)
  }
  const Teng = engineOut(engineRPM)

  // FEAT-51: the power the FUEL is paying for [W] — the ENGINE HEAT signal (damage.js _stepTemp). The
  // fuel TANK does not read it: it burns off the rpm × pedal fuel map (src/fuel.js, FEAT-50), which
  // carries the friction, pumping and decel-cut-off terms this brake-power proxy cannot (owner
  // 2026-10-17: tank on the map, heat stays here as signed off). It is the torque the air charge supports, BEFORE damage: a worn or overheating engine burns
  // the same fuel for less work, so damage must not cool it (the fix for an overheat is lifting off).
  // engineIdlePowerW is the idle burn, which no throttle position can go below while running.
  st.fuelPowerW = Math.max(params.engineIdlePowerW, Tair * engineRPM / RPM_PER_RAD)

  // ── Converter output → gearbox → final drive → axle → rear wheels ───────────────────────────────
  const axleTorque = st.shifting && !reverse ? 0 : TR * Teng * totalRatio   // no drive while a shift is in flight
  splitRearAxle(T, dir * axleTorque, vehicleState, params)

  // ── Automatic shift schedule (forward only), keyed on the ROAD-SPEED proxy `coupled` ─────────────
  // CRITICAL: shifts key off `coupled` (= turbineRPM / couplingSR, the locked/no-slip engine speed for
  // this gear = a pure function of road speed), NOT the actual engineRPM. Under throttle the converter
  // FLOORS engineRPM at the stall speed (converterStallRPM ~2400), which sits ABOVE the downshift point —
  // so keying downshifts off engineRPM let the box lug in top gear on a climb (the converter just slipped
  // instead of kicking down). `coupled` tracks how slow the wheels really are, so a grade that bogs the
  // truck now triggers a real downshift. shiftDownEff scales the downshift point UP with throttle
  // (kickdown): a light-throttle cruise downshifts late (shiftDownRPM), but flooring it raises the point
  // toward kickdownRPM so the box drops a gear into the power band instead of lugging the converter.
  // spinLock: hold the gear while the driven wheels are spinning (see wheelspin monitor above) — a
  // wheelspin-inflated coupled RPM is not real road speed, so shifting on it just hunts mid-slide.
  // FEAT-124 (one schedule, no modes): BOTH shift points read a time-weighted throttle average, so a
  // light foot upshifts early, a floored one revs out exactly as before, and a keyboard driver
  // feathering W shifts like a pad held at the same average. The instantaneous pedal is read only for
  // KICKDOWN, and only once it has been held at the floor for kickdownDelay. A feathered W tap is
  // momentarily a floored pedal, and reading it raw kicked the box down on every tap, then the
  // release let it straight back up (2-3-2-3 hunting).
  // FEAT-388 (DEC-749): the schedule reads the driver's DEMAND, vehicleState.throttleDemand, when a driver sets one: the
  // pedal it asks for before its own traction trim (the AI holds the delivered pedal to what the rear tires carry, ~0.75
  // off a launch, and the box read that as part load and shifted 1→2 at ~4060 rpm instead of 5400). Absent (the player,
  // the gates), it is the throttle: traction.js already trims only the delivered pedal, so the player's box reads demand.
  const demand = vehicleState.throttleDemand ?? throttle
  const tauAvg = params.shiftThrottleTau
  st.throttleAvg = st.throttleAvg === undefined ? demand : st.throttleAvg + (demand - st.throttleAvg) * (1 - Math.exp(-dt / tauAvg))
  st.floorTime = demand >= 0.95 ? (st.floorTime || 0) + dt : 0
  // BUG-244: a held floor (kickdown) holds off the upshift for the lookahead after the pedal leaves it, as a
  // part-pedal downshift does (below). A keyboard feathering W at 70 % — the floor held 0.7 s of every second —
  // kicked down on every press and shifted back on every release: a reversal every 0.6 s, 34 a minute.
  const lookahead = params.shiftLookahead
  if (st.floorTime >= params.kickdownDelay) st.upDwell = lookahead
  // FEAT-150: the road's acceleration, as the axle's angular acceleration (gear-independent, so a shift
  // never spikes it), smoothed. The upshift test projects the NEXT gear forward with it.
  // BUG-244: the box reads ROAD speed: the driven axle, but never faster than the ground under the truck (the
  // wheelspin monitor's reference above). A keyboard tap at 20 km/h in 1st spun the rears 2.9 m/s — under the
  // spin lock — and the spin read as 2169 rpm against a real 1540: 1→2, then 2→1 on the re-grip 0.6 s later,
  // every press. A TCM that cross-reads the ABS wheel speeds; the engine still turns with the real axle.
  const axleAbs = Math.min(Math.abs(axleOmega), Math.max(frontSurf, Math.abs(vForward)) / wheelR)
  const roadCoupled = axleAbs * totalRatio * RPM_PER_RAD / couplingSR
  const kAcc = 1 - Math.exp(-dt / params.shiftAccelTau)
  if (st.prevAxle !== undefined && dt > 0)
    st.axleAcc = (st.axleAcc ?? 0) + ((axleAbs - st.prevAxle) / dt - (st.axleAcc ?? 0)) * kAcc
  st.prevAxle = axleAbs
  st.axleTq = (st.axleTq ?? axleTorque) + (axleTorque - (st.axleTq ?? axleTorque)) * kAcc   // BUG-244: smoothed as the acceleration is
  if (!reverse && st.shiftTimer <= 0 && !spinLock) {
    const shiftUpWot    = params.shiftUpRPM
    const shiftUpLight  = params.shiftUpLightRPM
    // FEAT-150: a held floor (kickdown) reads the FLOORED schedule at once — the downshift point below has
    // always done so, and the upshift point and band must agree with it or the box kicks down on the
    // floored point, then shifts straight back up on the still-lagging average (3-2-3).
    const kick          = st.floorTime >= params.kickdownDelay
    const load          = kick ? 1 : st.throttleAvg ** params.shiftThrottleCurve   // 0 light … 1 floored
    const shiftUp       = shiftUpLight + load * (shiftUpWot - shiftUpLight)
    const shiftDownBase = params.shiftDownRPM
    const kickdown      = params.kickdownRPM
    const downLoad      = kick ? 1 : st.throttleAvg
    const shiftDownEff  = shiftDownBase + downLoad * (kickdown - shiftDownBase)
    const holdTime      = params.shiftHoldTime
    const hystWot       = params.shiftHysteresis
    const hysteresis    = params.shiftHysteresisLight + load * (hystWot - params.shiftHysteresisLight)
    // BUG-244: where a gear is GOING is judged by Newton, not by carrying today's acceleration over. The road's
    // load is what the axle torque we make does not turn into acceleration: T_load = T_now − m_eff·r²·α (both
    // smoothed over shiftAccelTau). In gear g at the averaged pedal the schedule reads (FEAT-124: a keyboard's W
    // pulses and a pad held at their mean shift alike) the engine sits at g's coupled rpm or the converter's stall
    // speed, the converter multiplies by g's speed ratio, and α_g = (T_g − T_load) / (m_eff · r²). The old projection scaled today's acceleration by the ratio
    // step — it never paid the road load, so on a 15 % grade at half pedal it saw 2nd "accelerating" and took it,
    // then 2nd fell back to 1st 4 s later, for ever (a 7.3 s 1-2-1 cycle, 30 ↔ 36 km/h).
    // ponytail: rigid tyres (no slip change across the shift), a steady converter (no engineRpmLag), driveline
    // inertia ahead of the wheels ignored (the converter decouples the engine's), stowed kit's mass included.
    const toCoupled = RPM_PER_RAD / couplingSR
    const mEffR2    = (params.mass + (params.stowedKg || 0) + (params.fittedKg || 0)) * wheelR * wheelR
                    + ((wheelInertiaOf(0, params) + wheelInertiaOf(1, params)) + (wheelInertiaOf(2, params) + wheelInertiaOf(3, params)))   // FEAT-333 (paired: stock = 4·I bit for bit)
    // The coupled rpm gear ratio g gains over the lookahead, at today's speed and road load.
    const pAvg  = Math.max(st.throttleAvg, params.engineIdleThrottle || 0)
    const tLoad = st.axleTq - mEffR2 * (st.axleAcc ?? 0)
    const gain  = (g) => {
      const turb = axleAbs * g * finalDrive * RPM_PER_RAD
      const eng  = Math.min(redline + 200, Math.max(idle, idle + pAvg * (stallRPMwot - idle), turb / couplingSR))
      const trG  = 1 + (stallTR - 1) * Math.max(0, 1 - Math.min(1, turb / eng) / couplingSR)
      return (trG * engineOut(eng, pAvg) * g * finalDrive - tLoad) / mEffR2 * g * finalDrive * toCoupled * lookahead
    }
    // At the WOT upshift point the ENGINE is out of rpm, spinning or not: those tests read the driven axle.
    // FEAT-388 (DEC-749): `coupled` is the engine's own speed in gear, locked up or not. A held floor (kick) upshifts on it
    // alone: the schedule's points are road speed (rpm through the slipping converter), and a locked 2nd or 3rd reached
    // the 5400 point with the engine at 4640.
    const outOfRpm = coupled >= shiftUpWot
    if (st.gear < nGears && ((!kick && roadCoupled > shiftUp) || outOfRpm) && (!st.upDwell || outOfRpm)) {
      // Anti-hunt (the key hysteresis lever): only upshift if the higher gear can HOLD — its coupled rpm
      // must stay a `hysteresis` band above the point where it would shift back down. FEAT-150: judged on
      // where the next gear is GOING, not where it lands: its rpm projected `shiftLookahead` s ahead at
      // the acceleration that gear would make against today's road load (BUG-244, `gain` above).
      // Accelerating on the flat it clears at once; on a grade the next gear cannot pull, it does not,
      // and the box stays down — the case the band exists for. Judged on the landing rpm alone,
      // the band written for the 2→3 and 3→4 steps (×0.68, ×0.71) held 1st to ~4400 rpm at 70 % pedal
      // on the flat, because the 1→2 step (×0.595) lands lowest (owner 2026-10-25: "struggles to get out
      // of first").
      const step        = gears[st.gear] / gears[st.gear - 1]
      const nextRatio   = gears[st.gear] * finalDrive
      const nextCoupled = axleAbs * nextRatio * toCoupled
      // At the redline the projection is waived with the band (see `band` below).
      const nextProj    = outOfRpm ? nextCoupled : nextCoupled + gain(gears[st.gear])
      // The next gear's effective downshift point: the rule below never drops into a gear that would
      // land within the band of the upshift point, so from the next gear back into this one that is
      // min(shiftDownEff, (shiftUp − band) · step).
      const downNext    = Math.min(shiftDownEff, (shiftUp - hysteresis) * step)
      // At the redline the band is waived: pinned on the limiter the road's acceleration reads ~0 whatever
      // the next gear could do, and staying on the limiter is never the answer — the next gear only has
      // to land above its own downshift point (the old rule's floored bar, 2400 + 800, was no stricter).
      const band        = outOfRpm ? 0 : hysteresis
      // The hold counts from the LANDING (st.shiftT): the anti-hunt dwell is what it was with instant shifts.
      if (nextProj > downNext + band) { beginShift(st, st.gear + 1, params.autoShiftTime); st.shiftTimer = holdTime + st.shiftT; st.kickDwell = lookahead + st.shiftT }
    } else if (st.gear > 1 && roadCoupled < shiftDownEff
               && roadCoupled * gears[st.gear - 2] / gears[st.gear - 1] < shiftUp - hysteresis
               && ((kick && !st.kickDwell) || roadCoupled * gears[st.gear - 2] / gears[st.gear - 1] + gain(gears[st.gear - 2]) < shiftUpWot)) {
      // FEAT-150: the mirror of the upshift rule — never drop into a gear that would land within the band
      // of its own upshift point (it would only shift straight back). That makes the kickdown point
      // per-gear: floored in 3rd the box drops to 2nd below kickdownRPM, while 2nd → 1st waits until 1st
      // has room to pull. BUG-244: a drop holds off the upshift back for the lookahead
      // (st.upDwell): at a steady half pedal on 12 % the lower gear is the one that can pull, so it reaches its
      // upshift point fast — 1st was back at it 3.1 s after the drop, a 2-1-2 every 17.7 s. A real TCM's
      // "time since downshift" inhibit; a calibration, not physics. The rev-out is exempt (the upshift test
      // above): at the WOT upshift point the engine is out of rpm. Every drop sets it, a coasting one too: a
      // keyboard's W pulses drop the gear between presses, and the box shifts on their average (FEAT-124).
      // Nor does the box drop into a gear Newton puts on the limiter within the lookahead: W feathered at 70 %
      // at 58 km/h on 15 % kicked 2→1 on every press (1st lands at 4480 rpm and pulls ~360 rpm/s), revved out
      // 0.7 s later and kicked again, a 2-1-2 every 3 s. FEAT-388 (DEC-749): a held floor (kick) waives that projection,
      // the real box's WOT kickdown: it refused 2→1 on a floored hairpin exit with 1st in the band (29 % of the AI's WOT time
      // in 2nd), and revving 1st out to the WOT point is the floored schedule anyway. The landing band still holds, and an
      // upshift holds the waiver off for the lookahead (st.kickDwell, a TCM's time-since-upshift inhibit): floored on 15 %
      // 1st revved out, 2nd bogged under the kickdown point a second later and it kicked back, a 1-2-1 every 2 s.
      beginShift(st, st.gear - 1, params.autoShiftTime)
      st.shiftTimer = holdTime + st.shiftT
      st.upDwell = lookahead + st.shiftT   // from the landing too
    }
  }

  // Expose the gear the model is actually delivering (0 = reverse) for HUD/log without losing the
  // persisted forward gear (st.gear stays the forward index so we resume in-gear after reversing).
  st.activeGear = reverse ? 0 : st.gear
  // The road-speed-in-gear proxy the shift schedule keys off (logged for tuning), as the engine turns it through the converter
  // as it is now (DEC-749: × couplingSR / slip, so a locked gear reads the engine's rpm and the gates' "shifted at" stays rpm).
  st.coupledRPM = roadCoupled * couplingSR / slip
}

/**
 * FEAT-126 — the MANUAL gearbox: engine → clutch → sequential R-N-1..N box → final drive. No torque
 * converter, so the engine gets its own speed STATE (st.engineOmega, inertia params.engineInertia):
 * a slipping clutch, a dumped clutch and a stall all need the flywheel's stored energy.
 *
 * THE CLUTCH IS ANALOG HERE (owner, 2026-10-19). This model reads one number, vehicleState.clutch ∈
 * [0,1] (1 = fully engaged), and knows nothing about who sets it: a binary pad button today, an analog
 * axis later, the clutch assistant (src/clutch-assist.js) in between. Capacity Tcap = clutch ×
 * clutchMaxTorque.
 *   Slipping: the clutch passes Tcap in the slip direction; the engine integrates
 *             Je·dωe/dt = Teng − Tclutch. When the slip changes sign inside a step with enough
 *             capacity to hold the engine's torque, it LOCKS.
 *   Locked:   ωe = clutch-disc speed (quasi-static — the same simplification the converter path makes)
 *             and the engine's whole net torque goes through, until it exceeds Tcap or the clutch opens.
 * Engine net torque = pedal·WOT curve (net brake torque, as the fuel model has it) on the gas, and the
 * fuel model's own losses (engineDragNm) as ENGINE BRAKING as the throttle closes. An idle governor (an idle-air-valve stand-in) adds
 * air below idle, on top of the driver's, so the engine idles in neutral and recovers a dip.
 *
 * Shifts are synchro physics only: vehicleState.shiftRequest (±1, consumed here) is accepted while the
 * clutch is out (< clutchShiftMax), the box sits in N for manualShiftTime × _transShiftScale (a worn
 * box shifts slower — src/damage.js) and lands. A request during a shift steps its target on and
 * restarts that time (FEAT-185). With the clutch in it is REJECTED, flagged
 * st.missShift for the damage model (−2 % transmission), unless the input shaft (riding the flywheel) already
 * turns at the target gear's speed (BUG-218: a dead engine on a parked truck shifts freely). R only from N, at walking pace or below.
 * STALL: engaged in gear below stallRPM kills the engine (the fuel-empty kill pattern, src/fuel.js).
 *
 * st.mGear: −1 R, 0 N, 1..N. activeGear mirrors it (0 while a shift is in flight).
 */
function stepManual (vehicleState, params, dt, vForward, st, T, axleOmega, curve) {
  const gears      = params.gearRatios
  const nGears     = gears.length
  const finalDrive = params.finalDrive
  const idle       = idleTargetRPM(vehicleState, params)   // FEAT-120: cold fast idle
  const redline    = params.engineRedlineRPM
  const J          = params.engineInertia
  const ign        = vehicleState.ignition
  const ignState   = ign ? ign.state : 'running'
  const clutch     = Math.max(0, Math.min(1, vehicleState.clutch ?? 1))
  if (st.mGear === undefined) st.mGear = 0
  if (st.engineOmega === undefined) st.engineOmega = (st.engineRPM ?? idle) / RPM_PER_RAD

  // ── Shifts (synchro): accept with the clutch out, sit in N for the shift time, land ───────────────
  const req = vehicleState.shiftRequest | 0
  vehicleState.shiftRequest = 0
  st.missShift = false
  st.stalled   = false
  // FEAT-185 (owner, 2026-11-07: "button mash any gear … the shift timer will still be enforced before the gear
  // lands"): a press during a shift moves its TARGET on from the one already chosen and restarts the timer, so
  // the shift time is spent once, after the last press — 4th → N is four presses and one shift time.
  if (req) {
    const from   = st.shiftT > 0 ? st.shiftTo : st.mGear
    const target = Math.max(-1, Math.min(nGears, from + Math.sign(req)))
    if (target === from) { /* already at the end of the gate */ }
    else if (clutch > params.clutchShiftMax && clutchInMismatch(st, axleOmega, target, gears, finalDrive, params) > SHIFT_MATCH_W) {
      // Clutch in (engaged): the gearbox input shaft rides the flywheel, so the synchro would have to drag the whole
      // engine to the target gear's speed. It can't: a speed mismatch across the dog teeth GRINDS and is rejected
      // (BUG-218). No mismatch, no grind: a dead engine on a parked truck selects any gear cleanly, and a clutchless
      // shift rev-matched within SHIFT_MATCH_W goes through. Rolling with the engine dead it still grinds: in N the
      // stopped input shaft meets a turning output, in gear the wheels are motoring the engine at the old ratio.
      // ponytail: N has no teeth to mesh, but a shift TO N with the clutch in is judged by the same mismatch (it
      // grinds unless the input shaft is stopped), as it did before; a load-locked pull-out is not modeled.
      st.missShift = true
    }
    // R is refused rolling FORWARDS only (BUG-196): rolling backwards, R is the direction the truck already moves, and
    // the old |v| test made 1st → R impossible on a hill start gone wrong. ponytail: the synchro takes R at any backward
    // speed; the real M5OD's reverse is unsynchronized and grinds unless near rest either way (owner's call, 2026-11-17).
    else if (target === -1 && vForward > REV_THRESHOLD) { /* R refused while rolling forwards */ }
    else {
      beginShift(st, target, params.manualShiftTime * (params._transShiftScale ?? 1))
      st.mGear = 0
    }
  }
  if (tickShift(st, dt)) st.mGear = st.shiftTo

  const g      = st.mGear
  const ratio  = g > 0 ? gears[Math.min(g, nGears) - 1] : g < 0 ? -params.reverseRatio : 0
  const total  = ratio * finalDrive                 // signed: R turns the disc backwards
  let omegaC   = axleOmega * total                  // clutch-disc (gearbox input) speed [rad/s]
  const inGear = g !== 0
  st.coupledRPM = Math.abs(omegaC) * RPM_PER_RAD
  st.activeGear = g

  // ── Engine off / cranking: no combustion ────────────────────────────────────────────────────────
  if (ignState !== 'running' || seized(vehicleState)) {
    let wE = st.engineOmega
    if (seized(vehicleState)) {
      // FEAT-162: a seized flywheel can't turn. A clutch biting in gear slips against it at its capacity,
      // so it brakes the rear axle that hard (in the low gears the rears lock — dip the clutch). Coulomb
      // friction, regularized over SEIZE_SLIP_W so it holds a stopped truck without chattering.
      wE = 0
      if (inGear) {
        const s = Math.max(-1, Math.min(1, omegaC / SEIZE_SLIP_W))
        splitRearAxle(T, -s * clutch * params.clutchMaxTorque * total, vehicleState, params)
      }
    } else if (ignState === 'cranking') {
      wE += (params.ignitionCrankRPM / RPM_PER_RAD - wE) * (1 - Math.exp(-dt / params.ignitionCrankRpmLag))
    } else if (inGear && clutch > 0.5) {
      // Dead engine in gear, clutch in: the wheels turn it over, and its compression and friction drag them.
      wE = Math.abs(omegaC)
      // Coulomb friction that can at most STOP the rear axle this step, never reverse it (BUG-218): the drag is
      // non-zero at 0 rpm, and applied whole it flipped sign every step on a parked truck — the rears chattered at
      // ±1.2 rad/s with the dead engine "turning" ~150 rpm, which also read as a shaft mismatch to the clutch-in
      // shift rule. ponytail: the stop limit counts only the rears' own inertia (not the engine's, not the tires').
      const drag = engineDragNm(params, wE * RPM_PER_RAD) * clutch * Math.abs(total)
      const stop = Math.abs(axleOmega) * (wheelInertiaOf(2, params) + wheelInertiaOf(3, params)) / dt
      splitRearAxle(T, -Math.sign(omegaC) * Math.min(drag, stop) * Math.sign(total), vehicleState, params)
    } else {
      wE *= Math.exp(-dt / params.engineOffRpmLag)
    }
    st.engineOmega = wE < 1 / RPM_PER_RAD ? 0 : wE
    st.engineRPM   = st.engineOmega * RPM_PER_RAD
    st.locked      = false
    st.fuelPowerW  = 0
    st.pedal       = 0
    return
  }
  if (ign?.event === 'catch') {   // it caught: idling, and the idle valve opens for the start flare
    st.engineOmega = Math.max(st.engineOmega, idle / RPM_PER_RAD)
    st.starting = true
    st.startT = 0
  }
  // FEAT-120: during the flare the idle valve chases the start-flare target (the curve at stepStart)
  // rather than the idle. The flywheel and clutch stay physical, so a launch mid-flare still bites.
  let idleSet = idle
  if (st.starting) {
    st.startT += dt
    if (st.startT / params.engineStartFlareRiseS > START_HANDBACK_X) st.starting = false
    else idleSet = startFlareRPM(st.startT, idle, params)
  }

  // ── Engine torque at the current speed ──────────────────────────────────────────────────────────
  let wE  = st.engineOmega
  const rpm = wE * RPM_PER_RAD
  const gov = Math.max(0, Math.min(1, (idleSet + 50 - rpm) / 200)) * params.idleGovernorMax
  // The idle valve bypasses the throttle plate, so its air ADDS to the driver's: it also catches an rpm
  // dip under load (a lugging launch), not just a closed-throttle idle.
  const thr = Math.max(Math.min(vehicleState.throttle || 0, vehicleState.traction?.cap ?? 1), params.engineIdleThrottle || 0)
  const pedalEff = thr + gov * (1 - thr)
  st.pedal = pedalEff
  const tune = params.engineTorqueScale
  const Twot = engineTorqueAt(rpm, curve) * tune
  let Tdrive = pedalEff * Twot * (params._engineDamageScale ?? 1.0) * (vehicleState.fuel?.torqueScale ?? 1)
  Tdrive *= revLimiterCut(rpm, redline)                                               // rev limiter
  // pedal × WOT is already NET brake torque (the fuel model's convention: its losses are paid out of
  // indicated torque). The losses show up on their own only as the throttle closes — engine braking —
  // faded in over the first engineBrakeFade of pedal so the torque has no step at zero.
  const Tnet = Tdrive - Math.max(0, 1 - pedalEff / params.engineBrakeFade) * engineDragNm(params, rpm)
  st.fuelPowerW = Math.max(params.engineIdlePowerW, pedalEff * Twot * rpm / RPM_PER_RAD)

  // ── Clutch: slip or lock ────────────────────────────────────────────────────────────────────────
  const Tcap = inGear ? clutch * params.clutchMaxTorque : 0
  let Tcl = 0
  // The DISC crossed the flywheel during the last step. Slipping, the clutch pushes the rear wheels at
  // full capacity (~3.1 kN·m each in 1st) and a 1.22 kg·m² wheel can overshoot the engine's speed in ONE
  // step; stepped as plain Coulomb friction the next step then pushes back at full capacity, and so on —
  // a 20 Hz chatter (±42 rad/s at the wheel) that only ended once the engine bogged down to the disc
  // (~2 s; capture autos-capture-1792409679576, a clutch dump at 2200 rpm, assist off). The engine-side
  // check below cannot see a crossing the WHEELS made. So lock here, at the common speed that conserves
  // momentum (the wheels' own inertia reflected to the disc vs the flywheel's), and let the locked path
  // hand the engine's inertia to the wheel solver, which resolves the tire implicitly.
  if (!st.locked && Tcap > 0 && st.slipSign && Math.sign(wE - omegaC) === -st.slipSign && Math.abs(Tnet) <= Tcap) {
    const Jr = (wheelInertiaOf(2, params) + wheelInertiaOf(3, params)) / (total * total)   // both rears, reflected to the disc
    const wC = (J * wE + Jr * omegaC) / (J + Jr)
    const dAxle = (wC - omegaC) / total
    vehicleState.wheelOmega[2] += dAxle
    vehicleState.wheelOmega[3] += dAxle
    omegaC = wC
    st.coupledRPM = Math.abs(omegaC) * RPM_PER_RAD
    st.locked = true
  }
  st.slipSign = 0
  if (st.locked && (Tcap <= 0 || Math.abs(Tnet) > Tcap)) st.locked = false
  if (st.locked) {
    wE  = omegaC
    Tcl = Tnet
  } else {
    const slip = wE - omegaC
    if (Tcap > 0) st.slipSign = Math.sign(slip)   // for the next step's disc-crossing check above
    Tcl = Tcap > 0 ? Tcap * Math.sign(slip) : 0
    const wNext = wE + dt / J * (Tnet - Tcl)
    if (Tcap > 0 && Math.sign(wNext - omegaC) !== Math.sign(slip)) {
      // The slip crossed zero this step: the disc caught the flywheel.
      wE = omegaC
      if (Math.abs(Tnet) <= Tcap) { st.locked = true; Tcl = Tnet }
    } else wE = wNext
  }
  if (wE < 0) wE = 0                                  // an engine does not run backwards
  // Locked, the flywheel turns WITH the wheels: its inertia, reflected through the gearbox, joins the
  // rear wheels' in the wheel solver (src/physics.js). Without it a locked engine would follow every
  // tire-force jolt of a 1.22 kg·m² wheel — snapping rpm around, stalling on a launch.
  params._drivenInertia = st.locked ? J * total * total / 2 : 0
  st.engineOmega = wE
  st.engineRPM   = wE * RPM_PER_RAD

  // ── Stall: dragged below stallRPM with the clutch biting in gear ────────────────────────────────
  if (ign && inGear && clutch > 0.5 && st.engineRPM < params.stallRPM) {
    ign.state = 'off'
    ign.event = 'shutoff'
    st.locked = false
    st.stalled = true
  }

  splitRearAxle(T, Tcl * total, vehicleState, params)
}
