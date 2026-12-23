/**
 * src/suspension.js — the strut model: four quarter-car spring-dampers on a rigid body.
 *
 * Each corner is a hub that slides along the body's own up/down axis (the strut). Its state is
 * strutComp / strutCompVel (compression in meters, positive = compressed). Per physics step,
 * stepSuspensionSubsteps integrates the four hubs at dt/4 against the tire spring (which reads the
 * ground through queryContacts) and publishes three per-corner results for physics.js to apply:
 *   params._tireFz[i]         strut-axis tire load      → the Pacejka normal force
 *   params._suspForceAccum[i] spring + damper + ARB     → body force along the strut
 *   params._hubNormalXZ[i]    off-axis contact residual → body force (what slides a truck downhill)
 *
 * Pure math, no Three.js import (testable in node). The body rotation arrives as
 * params._rotateVector, injected by physics.js each step; without it the body is taken as upright.
 * Positions are plain {x, y, z}.
 *
 * Conventions: see docs/GLOSSARY.md. Wheel index: 0=FL, 1=FR, 2=RL, 3=RR.
 */

/**
 * A corner's strut MOUNT point in body space (forward = −Z): the hub's rest offset from the CG,
 * (cgHeight − wheelRadius) below it, plus the ride-height body offset (D-08). BUG-05: every site
 * that needs the mount — getWheelPosition, stepSuspensionSubsteps, physics.js's Step 3 torque arm
 * and its rim cores — reads it here, so they cannot disagree. Returns a fresh object.
 */
export function mountLocal (corner, params) {
  const isFront = corner < 2
  const isLeft  = corner === 0 || corner === 2
  return {
    x: isLeft
      ? -(isFront ? params.trackFront : params.trackRear) / 2
      :  (isFront ? params.trackFront : params.trackRear) / 2,
    y: -(params.cgHeight - params.wheelRadius) +
      (isFront ? (params.suspensionBodyOffsetFront || 0) : params.suspensionBodyOffsetRear),
    z: isFront
      ? -(params.wheelbase * params.weightRear)
      :  (params.wheelbase * params.weightFront),
  }
}

/**
 * World-space position of one wheel's hub CENTRE (not the contact patch — physics.js hands the
 * hub and the wheel radius to queryContacts, which finds the patch on slopes and walls alike).
 *
 * hubWorld = mountWorld + strutLen * body_down, where strutLen = L_S - strutComp[i] (D-02).
 *
 * @param {number} corner - Wheel index 0-3 (0=FL, 1=FR, 2=RL, 3=RR per GLOSSARY.md §Wheel Index).
 * @param {object} vehicleState - Full vehicleState; uses .position, .quaternion, .strutComp.
 * @param {object} params - RANGER_PARAMS; uses wheelbase, trackFront, trackRear, cgHeight,
 *   wheelRadius, weightFront, weightRear, suspensionRestLengthFront/Rear.
 *   Also uses params._rotateVector (function) — injected by physics.js before calling.
 * @returns {{x:number, y:number, z:number}} World-space position of wheel hub center.
 */
export function getWheelPosition (corner, vehicleState, params) {
  const isFront = corner === 0 || corner === 1

  // Mount point in body space. MUST include suspensionBodyOffset like every other mount site
  // (mountLocal). Without it the Pacejka contact query places the hub at the wrong height when ride
  // height is tuned, so queryContacts finds no ground contact while the suspension is loaded —
  // wheels report Fn=0/SA=0 and the truck slides frictionlessly even though the strut is bearing
  // weight (BUG-05 real cause).
  const local = mountLocal(corner, params)

  // Rotate local offset into world space using the injected helper.
  const rot = typeof params._rotateVector === 'function' ? params._rotateVector : null
  const rotated = rot ? rot(local) : local

  // Phase 4.1 (D-02): derive hub world position from strutComp along body_down axis.
  // strutLen = L_S - strutComp[i]; hubWorld = mountWorld + strutLen * body_down.
  const L_S_corner = isFront
    ? params.suspensionRestLengthFront
    : params.suspensionRestLengthRear
  const strutComp_corner = (vehicleState.strutComp && typeof vehicleState.strutComp[corner] === 'number')
    ? vehicleState.strutComp[corner]
    : 0
  const strutLen_corner = L_S_corner - strutComp_corner

  // body_down: rotate (0,-1,0) by body quaternion. Falls back to world-down if helper absent.
  const body_down_g = rot ? rot({ x: 0, y: -1, z: 0 }) : { x: 0, y: -1, z: 0 }

  return {
    x: vehicleState.position.x + rotated.x + strutLen_corner * body_down_g.x,
    y: vehicleState.position.y + rotated.y + strutLen_corner * body_down_g.y,
    z: vehicleState.position.z + rotated.z + strutLen_corner * body_down_g.z
  }
}

/*
 * ── Out-of-round tires (SM-3) ───────────────────────────────────────────────────────────────────
 *
 * `params.wheelRunout` is the PEAK-TO-PEAK radius variation in meters (0 = perfectly round), so the
 * amplitude about the nominal radius is half of it: a 0.02 m runout means +/-0.01 m.
 *
 * The SHAPE is set by RUNOUT_HARMONIC — how many high spots there are around the carcass, which is
 * the whole character of the defect:
 *
 *   n = 1  ECCENTRIC. One high spot. r(theta) = R + A*sin(theta + phi), which to first order is a
 *          round tire whose center is offset from the axle — a bent rim, a flat spot, a tire mounted
 *          with its high point off the valve. ONE hop per revolution, at wheel frequency.
 *   n = 2  OVAL. Two high spots, 180 deg apart, so the carcass is squashed across one diameter and
 *          stretched across the other. Uneven wear, a pinched rim, a heat-set carcass. TWO hops per
 *          revolution, at twice wheel frequency — the same runout therefore shakes at half the road
 *          speed an eccentric tire would, and reads unmistakably as a wheel that is not round.
 *
 * n = 2 is the shipped model: "out of round" means OVAL here (owner, 2026-08-20). Changing this one
 * number changes both the physics and the mesh together — carcassRadialOffset() below is derived
 * for general n, and test/wheel-runout-mesh.mjs re-checks the agreement at whatever n is set.
 *
 * Either way the vertical force gets a sinusoid at n * (omega / 2*pi) Hz — the classic wheel hop /
 * steering-wheel shimmy that grows with speed.
 *
 * Each corner carries a fixed phase offset so the four wheels do not hop in lockstep (a real set of
 * tires is never phase-matched, and in-phase hop would read as pure heave).
 *
 * The hub CENTER is unaffected — runout is tire-carcass geometry, not axle position — so only the
 * contact-query radius uses this, never getWheelPosition(). An oval tire on a straight axle is
 * exactly that: the axle runs true, the rubber around it does not.
 */

/**
 * Soft band between the wheel's rigid core and the visual tire radius — the depth range the
 * analytic tire spring owns. Past it there is no rubber left and the rim is bearing directly.
 * (0.15 m, raised from 0.07 on 2026-08-15: a thicker band gives the suspension more travel-time to
 * absorb fast hits before the rigid core engages — high-speed rock hits felt chassis-hard.)
 */
export const WHEEL_SOFT_BAND = 0.15

/** Suspension substeps per physics step (D-10). physics.js reads it to re-play a debris overlap
 *  across the same substeps (BUG-99). */
export const SUSPENSION_SUBSTEPS = 4

export const TIRE_DAMP_ENGAGE = 0.04   // m — debris contacts: full tire damper by one static deflection of depth (see stepSuspensionSubsteps)
const TIRE_STOP_RAMP = 0.01            // m — BUG-140: the on-stop tire damping fades in over this much bump-stop overshoot

/**
 * THE tire contact law — the normal force [N] one contact of depth `depth` [m] produces, for a
 * tire whose air carries `rate` (1 = inflated, →0 flat) of its stiffness. Evaluated once, by the
 * suspension: the force it puts on the hub from a debris contact is the force handed back to that
 * body through the contact's `onForce` (physics.js, BUG-99), so the two sides are the same number by
 * construction (Newton's third law), not two evaluations of one law.
 *
 * Three pieces, each explained where it was derived:
 *   · OBSTACLE ENGAGEMENT `env` (sizeR given ⇒ a debris body): the carcass wraps an object smaller
 *     than its own patch, so the engaged fraction is the indenter's contact area over the tire's
 *     nominal patch area — min(1, 2π·sizeR·depth / tireContactAreaM2), progressive from first touch.
 *     Terrain and static props envelope GEOMETRICALLY in the analytic query instead (sizeR absent).
 *   · PROGRESSIVE CARCASS `carcass − 1`: the rate climbs as the sidewall is used up,
 *     1 / (1 − (depth/sidewall)²), clamped at 0.94 of the sidewall (≈8.6×) — deeper is the rim's
 *     and the failsafe's problem, not this spring's. Scaled by NOTHING: a flat tire still stacks up
 *     against its rim, which is what stops the wheel sinking through the road.
 *     Its rate is `tireCarcassStiffness`, NOT the air rate `tireStiffness` (2026-10-03). Past the
 *     soft band this term IS the rim contact, so tying it to the air rate made a harder-pumped tire
 *     a harder RIM: at 200 kN/m every hit big enough to bottom the tire anyway (an angled rock, the
 *     foot of a steep dip) met a rim twice as stiff and peaked ~√2 higher. test/rim-angle-lab.mjs.
 *   · AIR SPRING and DAMPER, both × `rate`: a puncture lets the air out; what is left is the carcass.
 *   · RIM-STRIKE LOSS: past half the soft band the damper ramps up to RIM_DAMP_MULT× (smoothstep to
 *     the full band) — a rim driving into the ground is inelastic, where the carcass spring alone
 *     would hand a hard landing's energy straight back (measured: a 5.7 m/s landing rebounding at
 *     4.5 m/s). Zero effect at ordinary deflections (≤ 7.5 cm).
 *
 * Returned in two parts — `spring` [N] (air + carcass, engagement applied) and `damp` [N·s/m] (the
 * damper coefficient, engagement and rim-strike multiplier applied), so the caller can integrate the
 * damper IMPLICITLY by folding `damp` into its denominator. F = max(0, spring + damp · compressionVel).
 *
 * @param {number} depth          penetration [m], ≥ 0 meaningful
 * @param {number|undefined} sizeR obstacle size for the engagement factor; undefined = ground
 * @param {number} rate           params._tireRateScale[i] (1 when no damage model runs)
 * @param {object} params         RANGER_PARAMS (tireStiffness, tireDamping, wheelRadius, rimRadius, tireContactAreaM2)
 * @param {number} [corner]       0-3: its fitted tire's sidewall (wheelRadiusOf); absent = the stock size
 */
export function tireContactTerms (depth, sizeR, rate, params, corner) {
  const env = (sizeR !== undefined)
    ? Math.min(1, 2 * Math.PI * sizeR * Math.max(0, depth) / params.tireContactAreaM2)
    : 1
  const sidewall = (wheelRadiusOf(corner, params) || 0.368) - params.rimRadius
  const dNorm = Math.min(0.94, Math.max(0, depth) / sidewall)
  const carcass = 1 / (1 - dNorm * dNorm)
  const airTerm    = params.tireStiffness * rate * depth
  const bottomTerm = carcassStiffness(params) * depth * (carcass - 1)
  const tRim = Math.max(0, Math.min(1, (depth - 0.5 * WHEEL_SOFT_BAND) / (0.5 * WHEEL_SOFT_BAND)))
  const dampMult = 1 + (RIM_DAMP_MULT - 1) * tRim * tRim * (3 - 2 * tRim)
  _terms.spring = (airTerm + bottomTerm) * env
  _terms.damp = params.tireDamping * rate * dampMult * env
  return _terms
}
const _terms = { spring: 0, damp: 0 }   // scratch — consumed immediately by every caller

/** Rate of the progressive carcass / bottoming term [N/m]; the air rate where a preset has none. */
export function carcassStiffness (params) {
  return params.tireCarcassStiffness ?? params.tireStiffness
}
const RIM_DAMP_MULT = 8     // the damper is integrated implicitly on the hub, so this is a modeling choice, not a stability bound

const RUNOUT_PHASE = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]
export const RUNOUT_HARMONIC = 2   // 1 = eccentric (one high spot), 2 = oval (two)

/**
 * Peak-to-peak radial runout in effect on one corner, in meters.
 *
 * `params.wheelRunout` is the manual slider (a whole-vehicle test value); `params._wheelRunout[i]`
 * is the per-wheel value the SM-3 damage model publishes from that wheel's condition, in the same
 * `params._` scratch convention as every other damage effect. Undefined means no damage model is
 * running — headless gates, damage off — and the slider alone applies. Defaults to 0 both ways, so
 * a stock truck rolls on perfectly round wheels and the whole path short-circuits.
 *
 * This is the ONE place slider and damage are resolved; everything else asks here.
 */
export function wheelRunoutOf (corner, params) {
  return params._wheelRunout ? params._wheelRunout[corner] : (params.wheelRunout || 0)
}

/** FEAT-330: this corner's tire radius [m] — the fitted tire's (src/parts.js publishes params._wheelRadius, null = stock
 *  size), else params.wheelRadius. params.wheelRadius itself stays the CHASSIS geometry (the strut mount sits
 *  cgHeight − wheelRadius below the CG): a taller tire on the same mount lifts the truck, as a real one does. */
export function wheelRadiusOf (corner, params) {
  return params._wheelRadius?.[corner] ?? params.wheelRadius
}

/** This corner's whole unsprung mass [kg], what rides on the tire and hops: the fitted tire and wheel (FEAT-333:
 *  src/parts.js publishes params._wheelMass, null = the stock pair, else params.wheelMass) plus the hub, brake and axle
 *  share behind them (carrierMassOf, DEC-845). */
export function wheelMassOf (corner, params) {
  return (params._wheelMass?.[corner] ?? params.wheelMass) + carrierMassOf(corner, params)
}

/** DEC-845: the part of a corner's unsprung mass [kg] that params.mass already contains (hub, brake, arms; the rear's
 *  share of the live axle). It moves with the hub, not with the body: see stepSuspensionSubsteps. */
export function carrierMassOf (corner, params) {
  return (corner < 2 ? params.carrierMassFront : params.carrierMassRear) || 0
}

/** FEAT-333: this corner's wheel spin inertia [kg·m²] (params._wheelInertia from src/parts.js, null = the stock pair),
 *  else params.wheelInertia. The driveline's share (params._drivenInertia) is the caller's to add. */
export function wheelInertiaOf (corner, params) {
  return params._wheelInertia?.[corner] ?? params.wheelInertia
}

/**
 * Effective (rolling-surface) tire radius for one corner at its current spin angle.
 *
 * Phase comes from vehicleState.wheelPhase — integrated by physics.js at the FIXED physics step,
 * never at the render rate, or the ride becomes framerate-dependent (INFRA-03 determinism). It is
 * also the angle vehicle-model.js spins the wheel MESH by, whose tire has the same runout baked
 * into its geometry, so the visible high spot is the one being contacted here.
 *
 * @param {number} corner - 0-3 (FL, FR, RL, RR).
 * @param {object} vehicleState - uses .wheelPhase[corner] (rad, integrated in physics.js).
 * @param {object} params - uses wheelRadius, plus wheelRunout / _wheelRunout via wheelRunoutOf().
 * @returns {number} radius in meters.
 */
export function effectiveWheelRadius (corner, vehicleState, params) {
  const collapsed = params._wheelCollapseR?.[corner]   // FEAT-162: the folded rim, no runout to speak of
  if (collapsed) return collapsed
  return wheelRadiusOf(corner, params) + runoutAtContact(corner, vehicleState, params)
}

/**
 * The out-of-round carcass's radial offset where it meets the road, at this corner's spin angle [m]:
 * 0 on a round wheel. effectiveWheelRadius() is wheelRadius plus this; vehicle-model.js sits a collapsed
 * wheel's bare rim on the road with it (FEAT-186), the rim carrying the same offset as the tread.
 */
export function runoutAtContact (corner, vehicleState, params) {
  const runout = wheelRunoutOf(corner, params)   // slider + this wheel's damage-driven runout
  if (runout === 0) return 0
  const theta = (vehicleState.wheelPhase && vehicleState.wheelPhase[corner]) || 0
  return 0.5 * runout * Math.sin(RUNOUT_HARMONIC * theta + RUNOUT_PHASE[corner])
}

/**
 * Radial offset of the out-of-round tire CARCASS at build-frame carcass angle `psi`, for one corner.
 *
 * The mesh half of effectiveWheelRadius(): vehicle-model.js displaces its tread vertices by this so
 * the tire you can SEE is the tire the contact query is rolling on. It lives here, next to the
 * radius it must agree with, because the two are one model — edit one, edit both.
 *
 * Derivation. The wheel geometry is built with its spin axis along +X, so a vertex sits at carcass
 * angle psi = atan2(z, y). syncMeshesToState spins the wheel group about +X by −phase, and the
 * LEFT-side assembly is pre-flipped by rotation.y = PI. Pushing a vertex through that chain and
 * asking which one lands at the contact patch (angle PI) at spin phase `a` gives
 *
 *     psi = PI + a   (right side)        psi = PI − a   (left side)
 *
 * so requiring the offset there to equal effectiveWheelRadius's A*sin(n*a + phi) — substitute
 * a = psi − PI on the right, a = PI − psi on the left — gives the two branches below directly, for
 * any harmonic n. (test/wheel-runout-mesh.mjs walks that chain numerically and checks it holds.)
 *
 * @param {number} corner - 0-3 (FL, FR, RL, RR). 0 and 2 are the left, mirrored side.
 * @param {number} psi - carcass angle in the build frame [rad].
 * @param {number} runout - params.wheelRunout, PEAK-TO-PEAK [m].
 * @returns {number} signed radial offset [m], amplitude runout/2.
 */
export function carcassRadialOffset (corner, psi, runout) {
  const A = 0.5 * (runout || 0)
  if (A === 0) return 0
  const phi = RUNOUT_PHASE[corner]
  const n   = RUNOUT_HARMONIC
  return (corner === 0 || corner === 2)
    ? A * Math.sin(n * (Math.PI - psi) + phi)
    : A * Math.sin(n * (psi - Math.PI) + phi)
}

/**
 * Quarter-car suspension sub-step loop. Integrates strut compression state (strutComp, strutCompVel)
 * at dt/N for stability, computes tire-spring and suspension-spring forces, applies ARB coupling.
 *
 * The model (Phase 4.1 decisions, still binding):
 *   - Hub world position derived from strutComp along body_down axis (D-02)
 *   - Spring/damper/ARB act along strut axis; body sees reaction along body_up (D-04)
 *   - The hub's weight along the strut is m_u * (g + its mount's own acceleration) (D-05, DEC-845)
 *   - The unsprung mass that params.mass contains rides the hub, not the springs (DEC-845)
 *   - Contact normal split: strut-axis component -> tireFz (hub ODE); X/Z residual -> _hubNormalXZ (D-06)
 *   - Bump and droop stops as linear penalty springs (D-08, D-09)
 *   - The body moves under the mounts within the step, pushed by each substep's strut forces (BUG-140)
 *
 * Called once per outer physics step by physics.js BEFORE the per-wheel Pacejka contacts loop.
 * Mutates vehicleState.strutComp[i] and vehicleState.strutCompVel[i] in place.
 * Writes params._tireFz[i] (averaged across N substeps) — the Pacejka normal force physics.js
 * Step 3 reads (D-03).
 * Writes params._suspForceAccum[i] (averaged across N substeps) — applied as body force along
 * body_up in physics.js Step 3 totalForce accumulation.
 * Writes params._hubNormalXZ[i] (averaged across N substeps) — X/Z residual contact normal force
 * applied as direct body force + torque in physics.js Step 2.6.
 *
 * Pure-math module contract: no Three.js import. Uses params._rotateVector injected by physics.js
 * (fallback to identity if absent, e.g., in unit tests).
 *
 * @param {object} vehicleState - Mutable vehicle state. Reads: position, velocity, quaternion,
 *   angularVelocity, strutComp[4], strutCompVel[4]. Mutates: strutComp[4], strutCompVel[4].
 * @param {object} params - RANGER_PARAMS (augmented with underscore transients by physics.js).
 *   Reads: wheelMass, carrierMass{Front,Rear}, suspensionStiffness{Front,Rear}, suspensionDamping{Front,Rear},
 *     suspensionRestLength{Front,Rear}, suspensionTravel{Front,Rear}, suspensionBodyOffset{Front,Rear},
 *     bumpStopStiffness, DROOP_STOP_STIFFNESS, arbStiffness{Front,Rear},
 *     tireStiffness, tireDamping, tireStopDampingRatio, wheelRadius, trackFront, trackRear, wheelbase,
 *     weightFront, weightRear, cgHeight, mass, stowedKg, fittedKg, inertia{Pitch,Yaw,Roll}, _rotateVector (injected function),
 *     _hubNormalXZ[4] (initialized by main.js), _bodyOther (physics.js, last step's non-strut force/torque),
 *     _bodyExt (physics.js, what the engine pushed on the body last step), _mountG[4] (own carry, last substep's felt gravity at each mount).
 *   Writes: _tireFz[4], _suspForceAccum[4], _hubNormalXZ[4], _bodyStrutF/_bodyStrutT (the body copy's step-mean strut push).
 * @param {number} dt - Outer physics step in seconds (== PHYSICS_DT from main.js).
 * @param {function} queryContacts - (cx, cy, cz, r, footprint, corner) → Array<{normal, depth, contactPoint}>.
 *   physics.js passes its qcPlus (analytic ground ∪ engine debris); gives the tire compression
 *   depth per hub. Debris contacts also carry surfaceVel, sizeR, hazard and onForce. `corner` lets the caller reuse
 *   one ground answer per wheel per step; a plain query ignores it.
 * @returns {void}
 */
// Scratch for stepSuspensionSubsteps (one truck steps at a time; nothing here outlives a call).
const _mountX = [0, 0, 0, 0], _mountY = [0, 0, 0, 0], _mountZ = [0, 0, 0, 0]
const _mountVX = [0, 0, 0, 0], _mountVY = [0, 0, 0, 0], _mountVZ = [0, 0, 0, 0]
const _rMX = [0, 0, 0, 0], _rMY = [0, 0, 0, 0], _rMZ = [0, 0, 0, 0]   // mount arms from the CG, world axes (BUG-140)
const _armP = [0, 0, 0, 0], _armR = [0, 0, 0, 0]   // each mount's lever about the body's pitch and roll axes, for a force along the strut (DEC-845)
const _arbF = [0, 0, 0, 0]
const _hub = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }   // the hub handed to a debris contact's onForce (FEAT-158)
// Per-contact scratch for the two passes over one wheel's contacts (a wheel rarely has more than 3).
const _cSpring = new Float64Array(32), _cDamp = new Float64Array(32), _cCvE = new Float64Array(32), _cCvV = new Float64Array(32), _cBUp = new Float64Array(32), _cRate = new Float64Array(32), _cEng = new Float64Array(32)

export function stepSuspensionSubsteps (vehicleState, params, dt, queryContacts) {
  // SM-3: reset the per-step peak bump-stop force before the substep loop accumulates this step's.
  vehicleState.bumpForce?.fill(0)
  // SM-3: peak RIM contact force per corner this step [N]. Reset here and written below whenever
  // the tire is squashed clean through its soft band; physics.js then folds the engine's own
  // hard-core contacts (debris) in on top with a max. Two paths, ONE signal — a rim does not care
  // whether it was the road or a rock that reached it, and the cores collide with debris only.
  vehicleState.rimForce?.fill(0)
  vehicleState.rimForceRoad?.fill(0)
  vehicleState.rimHazardSoft?.fill(0)
  vehicleState.rimHazardWork?.fill(0)
  // Paranoid guard (Phase 4.1 D-01): if strutComp/strutCompVel not initialized, skip.
  if (!vehicleState.strutComp || vehicleState.strutComp.length !== 4) return
  if (!vehicleState.strutCompVel || vehicleState.strutCompVel.length !== 4) return

  // Stability check — runs once (RESEARCH §Pitfall 2, D-10).
  // Two constraints with explicit Euler:
  //   tire spring: sdt < 2/omega_n_tire (oscillator stability)
  //   suspension damping: c_S·sdt/m_u < 2 (damper explicit-Euler stability)
  // N=4 gives sdt=4.17ms at 60Hz: c_S·sdt/m_u = 0.32 front / 0.26 rear (3500 / 4000 N·s/m on 45 / 65 kg;
  // 0.81 / 0.93 on the 18 kg wheel before DEC-845) — safe. The bump stop and the tire damper need no check: both are integrated
  // implicitly (see below), so neither the stop's progressive rate (up to 8 × 330 kN/m) nor BUG-140's
  // ~5.8 kN·s/m tire damping on it can destabilize the step.
  if (!params._suspStabChecked) {
    const sdt_check    = dt / SUSPENSION_SUBSTEPS
    const m_min        = Math.min(wheelMassOf(0, params), wheelMassOf(2, params))
    const omega_n_tire = Math.sqrt(params.tireStiffness / m_min)
    if (sdt_check > 1.5 / omega_n_tire) {
      console.warn('[suspension] Sub-step too large for tire stiffness — potential instability.',
        'sdt=', sdt_check.toFixed(5), 'critical=', (1.5 / omega_n_tire).toFixed(5))
    }
    const c_max = Math.max(params.suspensionDampingFront, params.suspensionDampingRear)
    const alpha = c_max * sdt_check / m_min
    if (alpha > 2) {
      console.warn('[suspension] Damping too high for explicit Euler — raise N.',
        'alpha=', alpha.toFixed(2), 'limit=2.0')
    }
    params._suspStabChecked = true
  }

  // N=4 substeps with explicit Euler on the damper.
  const N   = SUSPENSION_SUBSTEPS
  const sdt = dt / N

  // Zero accumulator arrays for this outer step (Phase 4.1: add _hubNormalXZ)
  params._tireFz[0] = params._tireFz[1] = params._tireFz[2] = params._tireFz[3] = 0
  params._suspForceAccum[0] = params._suspForceAccum[1] = params._suspForceAccum[2] = params._suspForceAccum[3] = 0
  // Zero _hubNormalXZ per corner (plain objects, NOT THREE.Vector3 — pure-math contract)
  if (params._hubNormalXZ) for (const n of params._hubNormalXZ) n.x = n.y = n.z = 0

  // Body axes — derived once per outer step (quaternion doesn't change within the substep loop).
  // body_down: (0,-1,0) rotated by body quaternion = world direction of strut axis pointing away from body.
  // body_up:   (0, 1,0) rotated by body quaternion = world direction toward body.
  const rot = typeof params._rotateVector === 'function' ? params._rotateVector : null
  const body_down = rot ? rot({ x: 0, y: -1, z: 0 }) : { x: 0, y: -1, z: 0 }
  const body_up = rot ? rot({ x: 0, y: 1, z: 0 }) : { x: 0, y: 1, z: 0 }

  // ── The heavy hub (DEC-845) ────────────────────────────────────────────────────────────────────
  // strutComp is measured from the MOUNT, which accelerates with the body, so along the strut a hub feels
  //   G = g·body_up.y + (its mount's acceleration)
  // and weighs m_u·G: its plain weight at rest (D-05; it tapers to 0 on a truck on its side), nothing in
  // free fall. At 18 kg the acceleration was dropped; at 45–65 kg it is a tenth of the corner's load per g.
  //
  // The engine's chassis body is one rigid lump of params.mass, and that lump CONTAINS the hubs,
  // brakes and axle (carrierMassOf, m_c). Rigid is right across the strut (the arms carry them), not
  // along it: there m_c moves with the hub and weighs on the tire, not on the spring. So the body
  // gets m_c·G back at each mount, which takes m_c out of the lump along the strut exactly — its
  // weight, its inertia, and its share of the pitch and roll inertia — while the truck's total mass,
  // axle loads, braking and cornering inertia stay what they were.
  // Each G depends on all four pushes, a small coupling (Σm_c/mass ≈ 0.11): three sweeps from the last
  // substep's answer settle it (section 3). What the engine itself pushes on the body (cargo, the ground
  // under a slammed frame) comes in as params._bodyExt, measured by physics.js: one step late, the one approximation.
  const G = params._mountG || (params._mountG = [null, null, null, null])
  for (let i = 0; i < 4; i++) G[i] ??= 9.81 * body_up.y   // null = a fresh seat (physics.js resetStepCarry): at rest

  // ── Per-corner mount arm, and the BODY moving under the mounts (BUG-140) ─────────────────────
  // Local mount: the hub's rest offset from the CG, (cgHeight − wheelRadius) below it, plus the
  // ride-height body offset (D-08), rotated into the world once (the body axes are held at the
  // step's start, as they always were).
  // BUG-140 (owner pick A, 2026-11-08): the body MOVES within the step as the strut forces act on
  // it. Until then the mounts stood at the step's start pose for all N substeps (moving only in the
  // damper, at the step's start velocity) and the body took the substeps' mean force from the
  // engine once per 1/60 s. A force that lags the motion pushes too little on the way in and too
  // much on the way out: on the bump stop (1–2.6 MN/m on a ~340 kg corner, ω·dt ≈ 0.9–1.5 at
  // 60 Hz) a 5 m drop returned 81 % of its height, against 26 % with the whole step at 240 Hz and
  // the physics unchanged. So each substep now moves a copy of the body — the mass and tuned
  // inertia physics.js gives the engine (syncChassisMass: x pitch, y yaw, z roll) — by that
  // substep's strut forces, gravity, and LAST step's other forces (tires, drag, sidewalls:
  // params._bodyOther, physics.js), and the next substep's mounts ride it. The engine still steps
  // the body once on the same mean force, so this copy only says where the mounts are inside the
  // step. Small-angle (a step turns the body a degree or two); no gyroscopic term within a step.
  for (let i = 0; i < 4; i++) {
    const local = mountLocal(i, params)
    const rMount = rot ? rot(local) : local
    _rMX[i] = rMount.x; _rMY[i] = rMount.y; _rMZ[i] = rMount.z
    _armP[i] = -local.z; _armR[i] = local.x   // (local × up)·x and ·z, body axes
  }
  const pos = vehicleState.position
  let bvx = vehicleState.velocity.x, bvy = vehicleState.velocity.y, bvz = vehicleState.velocity.z
  let bwx = vehicleState.angularVelocity.x, bwy = vehicleState.angularVelocity.y, bwz = vehicleState.angularVelocity.z
  let Dx = 0, Dy = 0, Dz = 0, Tx = 0, Ty = 0, Tz = 0   // the body's displacement and small rotation so far this step
  const invM = 1 / (params.mass + (params.stowedKg || 0) + (params.fittedKg || 0))   // FEAT-204: fitted bolt-ons, as physics.js syncChassisMass
  const ex = rot ? rot(_EX) : _EX, ez = rot ? rot(_EZ) : _EZ   // body x (pitch axis) and z (roll axis); body_up is y (yaw)
  const iPitch = 1 / params.inertiaPitch, iYaw = 1 / params.inertiaYaw, iRoll = 1 / params.inertiaRoll
  const o = params._bodyOther
  const oFx = o ? o.fx : 0, oFy = o ? o.fy : 0, oFz = o ? o.fz : 0, oTx = o ? o.tx : 0, oTy = o ? o.ty : 0, oTz = o ? o.tz : 0
  const xt = params._bodyExt   // DEC-845: the engine's own pushes last step, as accelerations
  // The step-mean force and torque (about the CG) the copy took from the struts — physics.js takes
  // it off the step's total to leave next step's _bodyOther.
  const SF = params._bodyStrutF || (params._bodyStrutF = { x: 0, y: 0, z: 0 })
  const ST = params._bodyStrutT || (params._bodyStrutT = { x: 0, y: 0, z: 0 })
  SF.x = SF.y = SF.z = ST.x = ST.y = ST.z = 0

  const sc = vehicleState.strutComp, scv = vehicleState.strutCompVel
  // FEAT-158: rock-face grip along each strut [N], carried substep to substep (and across steps).
  const gripUp = params._rockGripUp || (params._rockGripUp = [0, 0, 0, 0])

  for (let s = 0; s < N; s++) {
    // ── 0. The mounts where the body copy has carried them (BUG-140; at s = 0, the step's start).
    // Mount velocity: v_body + ω × rMount. The hub rides this plus its strut motion, and the tire
    // damper below needs the HUB's true closing speed on the ground (see compressionVel).
    for (let i = 0; i < 4; i++) {
      const rx = _rMX[i], ry = _rMY[i], rz = _rMZ[i]
      _mountX[i] = pos.x + rx + Dx + (Ty * rz - Tz * ry)
      _mountY[i] = pos.y + ry + Dy + (Tz * rx - Tx * rz)
      _mountZ[i] = pos.z + rz + Dz + (Tx * ry - Ty * rx)
      _mountVX[i] = bvx + (bwy * rz - bwz * ry)
      _mountVY[i] = bvy + (bwz * rx - bwx * rz)
      _mountVZ[i] = bvz + (bwx * ry - bwy * rx)
    }
    let Fx = 0, Fy = 0, Fz = 0, Qx = 0, Qy = 0, Qz = 0   // this substep's strut force and torque on the body

    // ── 1. ARB pass — from every corner's compression BEFORE any corner integrates ────────────
    // (RESEARCH §Anti-Pattern: "Computing ARB after the suspension force is already applied to hub")
    // Convention: F_arb = k_ARB * (strutComp[left] - strutComp[right]) per axle.
    //   arbForce[left]  = -F_arb  (positive arbForce = pushes hub away from body, reduces compression)
    //   arbForce[right] = +F_arb
    // Pure heave (both sides compress equally): delta=0 → F_arb=0 ✓
    const arbF = _arbF
    {
      const dF = params.arbStiffnessFront * (sc[0] - sc[1])
      arbF[0] = -dF
      arbF[1] = +dF
      const dR = params.arbStiffnessRear  * (sc[2] - sc[3])
      arbF[2] = -dR
      arbF[3] = +dR
    }

    // ── 2. Force + strut integration pass ────────────────────────────────────────
    // Corner i reads only its OWN strut state, which nothing has integrated yet this substep, so
    // these are the pre-step values the explicit-Euler force equation wants.
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2
      const m_u = wheelMassOf(i, params)   // FEAT-333: this corner's own tire and wheel
      const strutCompI    = sc[i]
      const strutCompVelI = scv[i]
      // D-02: hub world position = mount + strut length along body_down (compressed ⇒ shorter).
      const strutLen  = (isFront ? params.suspensionRestLengthFront : params.suspensionRestLengthRear) - strutCompI
      const hubWorldX = _mountX[i] + strutLen * body_down.x
      const hubWorldY = _mountY[i] + strutLen * body_down.y
      const hubWorldZ = _mountZ[i] + strutLen * body_down.z
      // SM-3: sagged springs and dead dampers. params._springScale{Front,Rear} and
      // params._damperScale{Front,Rear} are published by src/damage.js; absent (headless gates,
      // damage off) they read as 1 and the suspension is exactly the stock one.
      const k_S = (isFront ? params.suspensionStiffnessFront : params.suspensionStiffnessRear)
                * (isFront ? (params._springScaleFront ?? 1) : (params._springScaleRear ?? 1))
      const c_S = (isFront ? params.suspensionDampingFront   : params.suspensionDampingRear)
                * (isFront ? (params._damperScaleFront ?? 1) : (params._damperScaleRear ?? 1))

      // Suspension spring: D-15 no-tension clamp on spring term (no tension when strut extended).
      // FEAT-331: it pushes from its free length s0 (0 = full droop on the factory spring; data/ranger.js).
      const s0 = (isFront ? params.suspensionSpringFreeFront : params.suspensionSpringFreeRear) || 0
      const springTerm = strutCompI > s0 ? k_S * (strutCompI - s0) : 0

      // Phase 4.1 D-06: Contact normal split into strut-axis component (tireFz) and X/Z residual (_hubNormalXZ).
      // Out-of-round tires: the contact query uses the radius AT THIS SPIN ANGLE, so the high
      // spot digs deeper into the surface (bigger depth -> bigger tire force) once per revolution.
      const hubContacts = queryContacts(hubWorldX, hubWorldY, hubWorldZ,
        effectiveWheelRadius(i, vehicleState, params), true, i)   // `i`: physics.js reuses the step's ground answer per corner
      // Hub velocity in world: the mount's plus the strut's (strutLen shrinks as strutComp grows,
      // so compressing moves the hub along body_up). The tire's closing speed on a surface is the
      // hub speed INTO that surface, −(hubVel · n).
      const hubVX = _mountVX[i] + strutCompVelI * body_up.x
      const hubVY = _mountVY[i] + strutCompVelI * body_up.y
      const hubVZ = _mountVZ[i] + strutCompVelI * body_up.z
      // Pass 1 over the contacts: the parts of each tire force that do not depend on the NEW strut
      // velocity, and the damper coefficient that does. The damper is integrated implicitly (its
      // force is evaluated at v_new, see the hub ODE), which is what lets a rim strike be as lossy
      // as it should be without the explicit hub step blowing up.
      const nC = hubContacts.length
      let tireFzExplicit = 0, cTire = 0
      // BUG-140 (owner pick 2, 2026-11-08): ON ITS BUMP STOP the strut is all but rigid, so this corner
      // of the body (~340 kg) rides the tire's air spring with only the carcass damper — tuned as
      // ζ ≈ 0.56 for the 18 kg wheel, which for the body is ζ ≈ 0.13 (critical 2·√(k·m) ≈ 11.7 kN·s/m),
      // and a hard drop's rebound grew with its height. On the stop the tire's damper is raised to
      // tireStopDampingRatio of the body-on-tire critical (0.5 ⇒ ≈ 5.8 kN·s/m), every contact by the
      // same factor (a rock keeps its own lower rate's proportion); off the stop the road ride's
      // tireDamping is untouched. Faded in over the stop's first TIRE_STOP_RAMP of overshoot.
      const travel = isFront ? params.suspensionTravelFront : params.suspensionTravelRear
      const onStop = Math.min(1, Math.max(0, (strutCompI - travel) / TIRE_STOP_RAMP))
      let stopMult = 1
      if (onStop > 0) {
        const mCorner = params.mass * (isFront ? params.weightFront : params.weightRear) / 2
        const cStop = params.tireStopDampingRatio * 2 * Math.sqrt(params.tireStiffness * mCorner)
        stopMult = 1 + onStop * Math.max(0, cStop / params.tireDamping - 1)
      }
      for (let ci = 0; ci < nC; ci++) {
        const c = hubContacts[ci]
        // SM-3 flat tire: params._tireRateScale[i] collapses the air spring when the air is gone.
        const rate = params._tireRateScale ? params._tireRateScale[i] : 1
        const t = tireContactTerms(c.depth, c.sizeR, rate, params, i)
        t.damp *= stopMult
        // bodyUpDot = dot(c.normal, body_up): the fraction of this contact's force along the strut axis (D-06)
        const bUp = c.normal.x * body_up.x + c.normal.y * body_up.y + c.normal.z * body_up.z
        // compressionVel: positive = hub approaching the surface = tire compressing.
        // Damper: the hub's closing speed on the contact normal, RELATIVE to the surface. A debris
        // contact carries the body's own velocity at the contact point (c.surfaceVel, physics.js —
        // including what this step's tire pushes have already given it), so a rock that is already
        // running away is not still being hit at the speed it was hit last step (BUG-99: the old
        // backward difference of depth was last step's approach, and over-punted light rocks ~2.5×).
        // Hit hard → high force, roll on slow → low force. For debris, HUNT–CROSSLEY engagement
        // scaling (min(1, depth/ENGAGE)): a
        // constant damper is DISCONTINUOUS at first touch (force jumps from 0 to c·v the
        // instant contact begins), which punted crawled-into rocks like a kicked ball; scaling
        // the damper with penetration makes contact force continuous from zero — the standard
        // contact-mechanics form. A fast hit reaches full engagement within its first frame
        // (depth ≈ v·dt ≥ ENGAGE), so high-speed response is undiminished, with no speed terms.
        // Terrain contacts use the hub's own closing speed on the contact normal. Until 2026-10-03
        // this was −strutCompVel, which is only right for a body at rest: on a landing the whole
        // body is falling, the tire compresses WHILE the strut compresses, and that sign read the
        // tire as decompressing — the damper pushed the wrong way and fed the bounce (owner capture
        // 1791092005752: a 5.7 m/s landing rebounding at 4.5 m/s once the stop held). Split as
        // (the mount's closing speed, explicit) − v_new · bUp (implicit).
        let cvE, cvV, eng = 1
        const sv = c.surfaceVel
        if (sv) {
          // A debris contact damps at its own rate (params.tireDampingDebris, BUG-99): the road's
          // is a ride tune, and against a free rock it decides whether the carcass ever bottoms.
          eng = Math.min(1, c.depth / TIRE_DAMP_ENGAGE) * params.tireDampingDebris / params.tireDamping
          cvE = -((_mountVX[i] - sv.x) * c.normal.x + (_mountVY[i] - sv.y) * c.normal.y + (_mountVZ[i] - sv.z) * c.normal.z) * eng
          cvV = bUp * eng
        } else { cvE = -(_mountVX[i] * c.normal.x + _mountVY[i] * c.normal.y + _mountVZ[i] * c.normal.z); cvV = bUp }
        if (c.yield > 0) {
          // FEAT-158: IMPLICIT in the body's yield. A debris body moves under this force within the
          // substep (c.yield: its velocity change along −n per unit impulse, with its ground holding
          // it — physics.js), so the force is evaluated where the contact will be at the substep's
          // end:  F = S(d + sdt·(cv − y·F·sdt)) + c·(cv − y·F·sdt)  ⇒  F·(1 + (k·sdt + c)·sdt·y) =
          // S + c·cv, k = dS/dd. Explicit, a rock held at its base by the road pivots (≈1 kg at
          // the tire), a stiff oscillator past the substep's stability (√(k·y)·sdt > 2): 30 mph
          // threw a 9 kg rock at 73 m/s. A body that cannot yield (y = 0) is exactly the old law.
          const s1 = t.spring, d1 = t.damp
          const k = (tireContactTerms(c.depth + 1e-4, c.sizeR, rate, params, i).spring - s1) * 1e4   // overwrites the shared t
          const a = 1 / (1 + (k * sdt + d1 * eng) * sdt * c.yield)
          t.spring = s1 * a; t.damp = d1 * a
        }
        _cSpring[ci] = t.spring; _cDamp[ci] = t.damp; _cCvE[ci] = cvE; _cCvV[ci] = cvV; _cBUp[ci] = bUp; _cRate[ci] = rate; _cEng[ci] = eng
        tireFzExplicit += (t.spring + t.damp * cvE) * bUp
        cTire += t.damp * cvV * bUp
      }

      // Phase 4.1 D-08/D-09: bump and droop stops. The droop stop is a linear penalty spring.
      const DROOP_K       = params.DROOP_STOP_STIFFNESS
      // BUMP STOP (2026-10-03, owner capture 1791092005752). Three things changed at once:
      //   · PROGRESSIVE: real stop rubber stiffens as it packs — rate × (1 + (x/x0)²), x0 =
      //     bumpStopProgressiveM, capped at 8×. The old linear 330 kN/m let a loaded truck landing at
      //     −4 m/s run 14 cm past its travel, and at full bump plus a flattened tire the undercarriage
      //     slab is on the ground by construction (0.37 m up at rest = 0.25 travel + 0.15 tire band).
      //     The frame then hit the hill at 150 km/h and the engine's response read as a launch.
      //   · DAMPED on compression only (bumpStopDamping): rubber absorbs, it does not spring back.
      //   · INTEGRATED IMPLICITLY: the stop's force is evaluated at the NEW hub velocity, so a rate of
      //     megannewtons per meter cannot blow the explicit hub step up (the spring and damper below
      //     stay explicit, as calibrated). Implicit Euler is also lossy, which for a stop is right.
      //   The stop's reaction now reaches the BODY too (see suspForce) — it never did before, which is
      //   why the body could keep sinking through the stop.
      const bumpOvershoot = strutCompI - travel
      let kBump = 0, cBump = 0
      if (bumpOvershoot > 0) {
        const u = bumpOvershoot / params.bumpStopProgressiveM
        kBump = params.bumpStopStiffness * Math.min(8, 1 + u * u)
        cBump = strutCompVelI > 0 ? params.bumpStopDamping : 0
      }
      // Droop stop: engages when strut extends past rest (strutComp < 0); pulls hub back toward body (positive)
      const droopOvershoot = -strutCompI  // positive when strutComp < 0
      const droopForce     = droopOvershoot > 0 ? DROOP_K * droopOvershoot : 0

      // Strut-axis hub ODE (D-04/D-05):
      //   m_u * d(strutCompVel)/dt = tireFz - springTerm - c_S * strutCompVel + arbF
      //                              - m_u * G + bumpForce + droopForce
      // Sign convention (Pitfall 4):
      //   tireFz positive: pushes hub toward body (compresses strut) — positive contribution
      //   springTerm positive: resists compression — negative contribution
      //   c_S * strutCompVelI: resists current compression velocity — negative contribution
      //   weight term: m_u*G (gravity and the mount's own acceleration, DEC-845) pulls hub away from body — negative contribution
      //   bumpForce negative (when engaged): resists over-compression — implicit in v_new, see above
      //   droopForce positive (when engaged): resists over-extension — positive contribution
      const F_explicit = tireFzExplicit - springTerm - c_S * strutCompVelI + arbF[i]
                       - m_u * G[i]
                       + droopForce
                       + gripUp[i]   // FEAT-158: the last substep's rock-face grip on the tire, along the strut
      // Explicit Euler on everything above (D-10: N=4 substeps); the stop and the tire damper
      // implicit:  v_new = (v + (F_explicit − kBump·x)·sdt/m) / (1 + (kBump·sdt² + (cBump + cTire)·sdt)/m)
      const newStrutCompVel = (strutCompVelI + (F_explicit - kBump * bumpOvershoot) / m_u * sdt)
                            / (1 + (kBump * sdt * sdt + (cBump + cTire) * sdt) / m_u)
      // The stop force actually applied this substep (≤ 0: a stop pushes, it never pulls).
      const bumpForce = kBump ? Math.min(0, -kBump * (bumpOvershoot + newStrutCompVel * sdt) - cBump * newStrutCompVel) : 0
      // SM-3 honest wear signal: peak bump-stop force this step, per corner. src/damage.js reads it
      // for the spring track. Peak (not mean) across substeps — a hard hit inside one substep is
      // exactly the severity this track is supposed to notice.
      if (vehicleState.bumpForce) {
        const bfMag = Math.abs(bumpForce)
        if (bfMag > vehicleState.bumpForce[i]) vehicleState.bumpForce[i] = bfMag
      }
      scv[i] = newStrutCompVel
      sc[i] += newStrutCompVel * sdt

      // Pass 2 over the contacts: the tire forces at v_new (clamped — a tire pushes, never pulls),
      // the strut-axis sum the Pacejka feed reads, the X/Z residual (D-06) and the rim-load signal.
      let tireFz = 0, pinch = 0, pinchW = 0
      _hub.x = hubWorldX; _hub.y = hubWorldY; _hub.z = hubWorldZ
      _hub.vx = _mountVX[i] + newStrutCompVel * body_up.x
      _hub.vy = _mountVY[i] + newStrutCompVel * body_up.y
      _hub.vz = _mountVZ[i] + newStrutCompVel * body_up.z
      gripUp[i] = 0
      let xzx = 0, xzy = 0, xzz = 0   // this substep's X/Z residual on the body (D-06), contacts + rock grip
      for (let ci = 0; ci < nC; ci++) {
        const c = hubContacts[ci], bUp = _cBUp[ci], rate = _cRate[ci]
        // FEAT-268: a debris body that yields under load (a flamingo's shell, crushN) carries no more than its
        // strength; past it the tire sinks through it instead of loading it, both sides of the pair alike.
        const tireFnAtContact = Math.min(c.crushN ?? Infinity, Math.max(0, _cSpring[ci] + _cDamp[ci] * (_cCvE[ci] - newStrutCompVel * _cCvV[ci])))
        tireFz += tireFnAtContact * bUp
        // BUG-99: a debris contact carries an injected callback (physics.js) that hands this exact
        // force, for this substep, back to the body as its equal and opposite. A callback, so this
        // module stays pure maths and never sees an engine type. FEAT-158: it returns the rock
        // face's GRIP on the tire [N] (null when there is none), split as a normal force is — the
        // strut-axis part onto the hub (next substep: it is solved after this one's integration),
        // the rest to the body.
        const g = c.onForce ? c.onForce(tireFnAtContact, sdt, _hub) : null
        if (g) {
          const gUp = g.x * body_up.x + g.y * body_up.y + g.z * body_up.z
          gripUp[i] += gUp
          xzx += g.x - gUp * body_up.x; xzy += g.y - gUp * body_up.y; xzz += g.z - gUp * body_up.z
        }
        xzx += tireFnAtContact * (c.normal.x - bUp * body_up.x)
        xzy += tireFnAtContact * (c.normal.y - bUp * body_up.y)
        xzz += tireFnAtContact * (c.normal.z - bUp * body_up.z)
        // RIM CONTACT from the analytic path. Depth is measured from the tire's OUTER radius, so
        // once it exceeds the soft band the contact has reached the rim. A hard enough landing over
        // a shoulder step really does kiss the rim, and the engine's hard cores can never report it
        // because they collide with debris only, by construction.
        //
        // What is published is the RESIDUAL — the load beyond what the carcass alone carries when
        // fully compressed — not the whole contact force. That matters: the debris path reports
        // what the rigid core exchanges with a rock, which is already a residual, and the two must
        // be the same quantity or one yield threshold cannot serve both.
        //
        // It is NOT the same quantity, and measurement settled that rather than argument: a 2 m
        // drop reads 349 kN here against 0.3-5 kN for a rock strike on the core. Same name, two
        // different measurements — the core exchanges only what a rigid pinch transmits, this is
        // the whole squashed-carcass load past full compression. So they are published separately
        // and carry their own yield thresholds (rimYieldMult vs rimYieldRoadMult in damage.js).
        //
        // The reference is THIS tire's, not a healthy one — `rate` belongs in its AIR term. A flat
        // tire's air carries almost nothing, so the load past the band that the carcass cannot
        // take goes straight into the rim, which is the point of a flat. Subtracting a HEALTHY
        // tire's reference from a flat tire's force made the residual deeply negative and
        // reported no rim load at all, so a flat rim was SAFER than an inflated one — exactly
        // backwards (owner, 2026-08-23). The carcass term is NOT scaled by `rate` (review-2 R-07):
        // the sidewall structure carries the same load flat or inflated, as in tireContactTerms.
        if (vehicleState.rimForceRoad && c.depth > WHEEL_SOFT_BAND) {
          const sidewall = (wheelRadiusOf(i, params) || 0.368) - params.rimRadius
          const bandNorm = Math.min(0.98, WHEEL_SOFT_BAND / sidewall)
          // The reference is what this tire carries at full compression: its AIR at this tire's rate
          // (almost nothing for a flat) plus its carcass at full rate — the same split
          // tireContactTerms makes.
          const atBand = WHEEL_SOFT_BAND *
            (params.tireStiffness * rate + carcassStiffness(params) * (1 / (1 - bandNorm * bandNorm) - 1))
          const residual = tireFnAtContact - atBand
          if (residual > vehicleState.rimForceRoad[i]) vehicleState.rimForceRoad[i] = residual
          if (c.hazard && residual > 0) {
            if (residual > pinch) pinch = residual
            // The WORK that residual does on the carcass this substep: residual × the closing speed
            // on the normal (loading only). (cvE − v·cvV)/eng undoes the debris damper's scaling —
            // eng is 1 past the soft band's depth, so only the damping ratio comes off.
            const closing = (_cCvE[ci] - newStrutCompVel * _cCvV[ci]) / _cEng[ci]
            if (closing > 0) pinchW += residual * closing * sdt
          }
        }
      }

      // Body reaction accumulator (Newton's 3rd law on everything that acts BETWEEN hub and body:
      // the strut spring and damper, the anti-roll bar, and the bump and droop stops — every one of
      // them pushes the body as hard as it pushes the hub). Positive = body pushed up along the strut.
      // Uses pre-step strutCompVelI for consistency with explicit Euler (Pitfall 4).
      //
      // The stops were MISSING here until 2026-10-03 (owner capture 1791092005752): the bump stop
      // pushed the hub down but never the body up, so a loaded truck landing at −4 m/s kept sinking
      // through 14 cm of "stop" until the undercarriage slab met the hill at 150 km/h — the launch.
      // bumpForce is negative on the hub, droopForce positive; the reactions are the negatives.
      const suspForce = springTerm + c_S * strutCompVelI - bumpForce - droopForce

      // Accumulate for outer step (average force across substeps, /N pattern)
      params._tireFz[i]         += tireFz                / N  // average tire-spring Fz for Pacejka feed (D-06b)
      // BUG-99: a HAZARD rock squashing the carcass onto the rim is a pinch — the same residual, from
      // hazard contacts only, kept apart so src/damage.js can split the tire on it (c.hazard, set by
      // physics.js). The STEP MEAN, like the engine's core force (whole-step impulse ÷ dt): the two
      // are read against thresholds of the same kind, and one substep's spike — the coupled step
      // finding a tumbling rock deeper than it predicted — is not a cut tire.
      if (vehicleState.rimHazardSoft) vehicleState.rimHazardSoft[i] += pinch / N
      if (vehicleState.rimHazardWork) vehicleState.rimHazardWork[i] += pinchW
      params._suspForceAccum[i] += (suspForce - arbF[i]) / N  // body force along strut: spring+damper+stops + ARB reaction
      if (params._hubNormalXZ) {
        params._hubNormalXZ[i].x += xzx / N; params._hubNormalXZ[i].y += xzy / N; params._hubNormalXZ[i].z += xzz / N
      }
      // BUG-140: what this corner did to the body copy this substep — the strut along body_up at the
      // mount, the X/Z residual at the hub (physics.js Step 2.6's arm, before its tilted-tire shift).
      const fs = suspForce - arbF[i], rx = _rMX[i], ry = _rMY[i], rz = _rMZ[i]
      const sx = fs * body_up.x + xzx, sy = fs * body_up.y + xzy, sz = fs * body_up.z + xzz
      const hx = hubWorldX - pos.x - Dx, hy = hubWorldY - pos.y - Dy, hz = hubWorldZ - pos.z - Dz
      Fx += sx; Fy += sy; Fz += sz
      Qx += fs * (ry * body_up.z - rz * body_up.y) + hy * xzz - hz * xzy
      Qy += fs * (rz * body_up.x - rx * body_up.z) + hz * xzx - hx * xzz
      Qz += fs * (rx * body_up.y - ry * body_up.x) + hx * xzy - hy * xzx
    }

    // ── 3. The body copy takes this substep's push (BUG-140): symplectic Euler, as the engine steps.
    // DEC-845: first the push m_c·G at each mount. G is the mount's acceleration along the strut plus gravity's share,
    // i.e. every force on the body but gravity: H heave [m/s²], P pitch and R roll [rad/s²] from the forces so far, then
    // with the pushes themselves added, swept to agreement.
    {
      const ux = body_up.x, uy = body_up.y, uz = body_up.z
      const H0 = ((Fx + oFx) * ux + (Fy + oFy) * uy + (Fz + oFz) * uz) * invM + (xt ? xt.ax * ux + xt.ay * uy + xt.az * uz : 0)
      const P0 = (ex.x * (Qx + oTx) + ex.y * (Qy + oTy) + ex.z * (Qz + oTz)) * iPitch + (xt ? xt.pitch : 0)
      const R0 = (ez.x * (Qx + oTx) + ez.y * (Qy + oTy) + ez.z * (Qz + oTz)) * iRoll + (xt ? xt.roll : 0)
      for (let k = 0; k < 3; k++) {
        let H = H0, P = P0, R = R0
        for (let i = 0; i < 4; i++) {
          const c = carrierMassOf(i, params) * G[i]
          H += c * invM; P += c * _armP[i] * iPitch; R += c * _armR[i] * iRoll
        }
        for (let i = 0; i < 4; i++) G[i] = H + _armP[i] * P + _armR[i] * R
      }
      for (let i = 0; i < 4; i++) {
        const c = carrierMassOf(i, params) * G[i]
        params._suspForceAccum[i] += c / N
        Fx += c * ux; Fy += c * uy; Fz += c * uz
        Qx += c * (_rMY[i] * uz - _rMZ[i] * uy); Qy += c * (_rMZ[i] * ux - _rMX[i] * uz); Qz += c * (_rMX[i] * uy - _rMY[i] * ux)
      }
    }
    SF.x += Fx / N; SF.y += Fy / N; SF.z += Fz / N
    ST.x += Qx / N; ST.y += Qy / N; ST.z += Qz / N
    bvx += (Fx + oFx) * invM * sdt
    bvy += ((Fy + oFy) * invM - 9.81) * sdt
    bvz += (Fz + oFz) * invM * sdt
    const qx = Qx + oTx, qy = Qy + oTy, qz = Qz + oTz   // world torque → I⁻¹ through the body axes
    const ap = (ex.x * qx + ex.y * qy + ex.z * qz) * iPitch
    const ay = (body_up.x * qx + body_up.y * qy + body_up.z * qz) * iYaw
    const ar = (ez.x * qx + ez.y * qy + ez.z * qz) * iRoll
    bwx += (ex.x * ap + body_up.x * ay + ez.x * ar) * sdt
    bwy += (ex.y * ap + body_up.y * ay + ez.y * ar) * sdt
    bwz += (ex.z * ap + body_up.z * ay + ez.z * ar) * sdt
    Dx += bvx * sdt; Dy += bvy * sdt; Dz += bvz * sdt
    Tx += bwx * sdt; Ty += bwy * sdt; Tz += bwz * sdt
  }
}
const _EX = { x: 1, y: 0, z: 0 }, _EZ = { x: 0, y: 0, z: 1 }

// ── Static equilibrium at startup (RESEARCH §Pattern 4, Phase 4.1 D-11) ─────────────────────────────────────
// Pre-compute strutComp and body Y so the car spawns pre-settled with no visible drop.
// Phase 4.1 D-11 formula: strutComp[i] = m_sprung_corner * g / k_S_i
//   m_sprung_corner = mass * weight_i / 2 − the hub, brake and axle share inside it (carrierMassOf, DEC-845)
// Body Y derivation (via series-spring geometry):
//   tireComp  = cornerMass * g / k_T   (full corner mass including wheel)
//   hubY      = wheelRadius - tireComp  (hub sits above ground by tireComp)
//   bodyY[i]  = hubY + (L_S - strutComp[i]) + (cgHeight - wheelRadius)
//   vehicleState.position.y = average of front bodyY values (body is rigid; one CG)
export function computeStaticEquilibrium (p) {
  const g          = 9.81
  const strutComp  = [0, 0, 0, 0]
  const bodyYCorner = [0, 0, 0, 0]
  for (let i = 0; i < 4; i++) {
    const isFront    = i < 2
    const cornerMass = p.mass * (isFront ? p.weightFront : p.weightRear) / 2 + wheelMassOf(i, p) - carrierMassOf(i, p)   // all of it on the tire: the chassis' share plus the tire and wheel
    const k_T = p.tireStiffness
    const k_S = isFront ? p.suspensionStiffnessFront : p.suspensionStiffnessRear
    const L_S = isFront ? p.suspensionRestLengthFront : p.suspensionRestLengthRear
    const sprung    = p.mass * (isFront ? p.weightFront : p.weightRear) / 2 - carrierMassOf(i, p)  // D-11: sprung only
    strutComp[i]    = sprung * g / k_S
                    + ((isFront ? p.suspensionSpringFreeFront : p.suspensionSpringFreeRear) || 0)   // FEAT-331: its free length
    // Derive bodyY from strutComp (D-11 geometry):
    //   hubY = wheelRadius - tireComp (where tireComp uses full corner mass incl wheel)
    //   bodyY = hubY + (L_S - strutComp[i]) + (cgHeight - wheelRadius)
    const tireComp   = cornerMass * g / k_T
    const hubY       = wheelRadiusOf(i, p) - tireComp   // FEAT-330: this corner's tire; the mount below stays the chassis'
    // Subtract suspensionBodyOffset to invert getWheelPosition's mount-Y (which now includes it,
    // BUG-05) — keeps the spawn height exact at any ride-height tuning instead of settling a frame.
    const bodyOffset = isFront ? (p.suspensionBodyOffsetFront || 0) : p.suspensionBodyOffsetRear
    bodyYCorner[i]   = hubY + (L_S - strutComp[i]) + (p.cgHeight - p.wheelRadius) - bodyOffset
  }
  // Use average of front-pair bodyY for initial CG height (front/rear should be nearly equal
  // with balanced tuning; minor front-rear offset settles within a frame via hub dynamics).
  const bodyY = (bodyYCorner[0] + bodyYCorner[1]) / 2
  return { bodyY, strutComp }
}
