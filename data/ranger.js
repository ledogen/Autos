/**
 * 2002 Ford Ranger XLT 2WD parameters.
 * Values sourced from .planning/PROJECT.md; inertia tensor values are estimates
 * (box model) and are intended to be tuned via the debug menu.
 *
 * Do NOT Object.freeze() this object — Plan 03 mutates fields live via lil-gui sliders.
 */
import { ENGINES } from './engines.js'
import { TRANSMISSIONS } from './transmissions.js'

export const RANGER_PARAMS = {

  // ── Geometry ──────────────────────────────────────────────────────────────
  wheelbase:    2.85,   // m — center of front axle to center of rear axle
  trackFront:   1.43,   // m — center-to-center wheel spacing at front axle (1.46 → 1.43 2026-10-09: tire sidewalls clipped the fenders at full bump)
  trackRear:    1.43,   // m — center-to-center wheel spacing at rear axle (same fender-clip inset)
  cgHeight:     0.55,   // m — center of gravity above ground (estimate, laden)
  wheelRadius:  0.368,  // m — stock 2002 Ranger P235/75R15 (367 mm rolling radius)
  wheelWidth:   0.235,  // m — P235 section width. Sets the WIDTH of the wheel hard core
                        // (src/physics.js wheelCorePoints), which is a disk, not a sphere.
  rimRadius:    0.1905, // m — 15 in steel rim (0.381 m diameter). wheelRadius − rimRadius is the
                        // SIDEWALL height, 178 mm, and that is a real dimension off the tire rather
                        // than a tuning constant: it is how far the carcass can deflect before the
                        // rim flange is taking the load. src/damage.js thresholds rim damage on it.
  wheelRunout:  0.000,  // m — PEAK-TO-PEAK radial runout (out-of-round tire). 0 = perfectly round
                        // and the whole path short-circuits; the Tires debug slider dials it in.
                        // RESET to 0 on the damage branch (was 0.020 while the visual was being
                        // built): here runout is DRIVEN BY WHEEL CONDITION and this value ADDS on
                        // top, so a non-zero default ships every truck permanently out of round,
                        // brand new. Use the slider or damage a wheel to see it.
                        // Modulates the contact radius once per wheel revolution
                        // (src/suspension.js effectiveWheelRadius), so it hops at wheel frequency.

  // ── Wheel alignment (degrees — an alignment sheet reads in degrees, so the params do too) ──
  // Sign conventions and the per-side mirroring live in src/alignment.js:
  //   toe    > 0 = TOE-IN      (leading edges converge ahead of the axle)
  //   camber < 0 = NEGATIVE    (tops lean toward the centerline, patches splay out)
  toeFront:     +0.10,  // deg — mild toe-in for straight-line stability
  toeRear:       0.00,  // deg — solid rear axle, no toe adjustment
  camberFront:  -0.50,  // deg
  camberRear:   -0.30,  // deg
  // Camber stiffness as a multiple of Fn per radian of lean (camber thrust = coeff·Fn·lean).
  // Radial tires run ≈0.5-1.5, roughly a tenth of cornering stiffness. 0 disables camber thrust
  // (the geometric lean of the lateral axis stays).
  camberThrustCoeff: 0.9,
  bodyLength:   4.705,  // m — approximate exterior length (2002 Ford Ranger).  Documentation
                        // only; nothing reads it.  The model's real length is set in
                        // assets/models/src/ranger.py and mirrored by targetLength in
                        // data/vehicle-models.js, which IS read.  Keep all three in step.
  bodyWidth:    1.66,   // m — original track(1.46) + wheel width(0.25) - 0.05 margin so wheels visible from side
  bodyHeight:   1.60,   // m — approximate exterior height (2002 Ford Ranger)

  // ── Mass & Inertia ────────────────────────────────────────────────────────
  // Box model formula: I = (1/12) * mass * (a² + b²) where a,b are the two
  // body dimensions perpendicular to the rotation axis. In this game's body frame (forward = −Z,
  // up = +Y) roll is about the longitudinal z axis, pitch about the lateral x axis, yaw about y —
  // physics.js createVehicleChassis hands them to the engine as {x: pitch, y: yaw, z: roll}.
  //   inertiaRoll : width² + height²  → (1/12)*1360*(1.85²+1.60²) =  678 kg·m²
  //   inertiaPitch: length² + height² → (1/12)*1360*(4.61²+1.60²) = 2699 kg·m²
  //   inertiaYaw  : length² + width²  → (1/12)*1360*(4.61²+1.85²) = 2796 kg·m²
  mass:         1360,   // kg — curb weight estimate
  inertiaRoll:  (1 / 12) * 1360 * (1.85 ** 2 + 1.60 ** 2),  // kg·m² — roll,   678
  inertiaPitch: (1 / 12) * 1360 * (4.61 ** 2 + 1.60 ** 2),  // kg·m² — pitch, 2699
  inertiaYaw:   (1 / 12) * 1360 * (4.61 ** 2 + 1.85 ** 2),  // kg·m² — yaw,   2796
  // FEAT-122: inventory slots on the stock truck (owner, 2026-10-16). Bed parts (FEAT-115) raise it.
  // (The stowed kit's mass rides as `stowedKg`, set at runtime by main.js — see syncChassisMass.)
  inventorySlots: 8,
  // FEAT-204: the light bar's boost on the two head spots (src/vehicle-model.js): intensity × gain, range × reach.
  // 1 / 1 = no light bar (data/parts.js lightBarNone).
  headlightGain:  1,
  headlightReach: 1,

  // ── Drivetrain (FEAT-23 Phase 1: engine → torque converter → automatic gearbox → final drive) ──
  // Replaces the old flat maxDriveTorque/maxReverseTorque stub. The chain lives in src/drivetrain.js,
  // stepped once per physics step; getDriveTorque reads the per-wheel result. All fields are debug-
  // tunable (Drivetrain & Brakes folder). Numbers picked for a 2002 Ranger 3.0L V6 + 4R44E 4-speed
  // auto so the climbing/taper behavior EMERGES from the model (not injected).
  //
  // FEAT-50: the ENGINE lives in data/engines.js — torque curve (ascending [rpm, N·m] points,
  // piecewise-linear in drivetrain.js), idle, redline, and the fuel model's inputs. Spread here so
  // drivetrain.js and the sliders keep reading flat params.engineTorqueCurve etc. Another engine or
  // an upgrade is another (or a patched) entry; see that file's header.
  engine: 'vulcan30',
  ...ENGINES.vulcan30,
  engineTorqueScale:  1.0,   // [-] global multiplier over the torque curve (slider)
  engineIdleThrottle:  0.0,  // [-] idle-throttle floor for creep torque; 0 = no creep (keeps BUG-20 slope-hold at zero input). Raise (~0.04) for authentic automatic idle-creep.
  // FEAT-51 engine heat. Heat follows fuel (drivetrain fuelPowerW); the radiator carries it away.
  // radiatorRatedW = the fuel power a HALF-condition radiator holds right at tempHoldC (109 °C), set
  // to this engine's peak (117 kW @ 5200): above 50% the stock truck survives full load, below it it
  // does not. radiatorDeadFrac = what a 0% radiator still carries, as a fraction of rated — set to
  // the idle burn (7 kW / 117 kW) so a wrecked radiator holds idle at 109 °C and nothing more.
  // Capacity is linear in condition through those two anchors, so a new radiator carries ~2x rated.
  engineIdlePowerW:   7000,    // W — fuel power at idle (the floor while running)
  // Two masses, two clocks (owner 2026-10-16, see DamageModel._stepTemp). Warm mass runs on the 60x game
  // clock: cold → 100 °C in ~24 s real at idle (24 game-minutes; 12 s felt too quick, owner 2026-10-17). Thermal mass runs on real time and is
  // a leniency knob (~3x a real block): 0% radiator at full load, 100 → 110 °C in ~30 s (was 45 s at 500k;
  // owner 2026-10-17: back-to-back WOT climbs on a 10% radiator survived — now it cooks on the first).
  engineWarmMass:    140000,   // J/°C — thermostat closed: block + its own coolant, radiator cut out
  engineThermalMass: 335000,   // J/°C — thermostat open, real time
  radiatorRatedW:    117000,   // W — see above
  radiatorDeadFrac:    0.06,   // [-] — see above
  engineRpmLag:        0.0,  // s — first-order lag on engine RPM (0 = instant; ~0.1 adds rev-flare feel)

  // ── Fuel (FEAT-50) — USER-OWNED ───────────────────────────────────────────────────────────────
  // The burn TABLE is the engine's (data/engines.js → src/fuel.js); these are the truck's side of it.
  fuelTankGal:          16.5,  // gal — 2002 Ranger regular cab, short bed (service manual)
  fuelBurnScale:        7,     // [-] GAMEPLAY multiplier over the honest table (owner 2026-10-16): WOT empties the tank in ~10–18 real min
  fuelPricePerGal:      0.50,  // $ — the day-1 price; the pump multiplies by the day tier (FEAT-168)
  fuelStartFrac:        0.62,  // [-] story start: the truck was handed over "with some gas in it"
  fuelFillGalPerS:      1.65,  // gal/s — a full 16.5 gal tank in 10 s of held F (owner 2026-10-16)
  fuelFreeRoamFloorFrac: 0.05, // [-] free roam's no-consequence floor: the tank stops here and never runs dry
  emergencyGasGal:      2,
  fuelLowLightGal:      3,     // gal — the dash's low-fuel lamp (src/cluster.js) lights at or below this; 3 gal (~18 %) so it always leads the sputter, which at WOT starts with ~2.7 gal left
  // Low-fuel sputter (src/fuel.js stepSputter, owner 2026-10-16): ~2 real minutes of warning, a
  // stumble every 20 s at first tightening to every 6 s at empty (~10 s average), each deeper and
  // longer than the last. Times are REAL seconds.
  sputterWarnS:          120,   // s of fuel left (at the average burn) when it starts
  sputterAvgS:           20,    // s — time constant of that average burn
  sputterIntervalStartS: 20,    // s — mean gap between stumbles at the first warning
  sputterIntervalEndS:   6,     // s — …and at empty
  sputterDurStartS:      0.25,  // s — a stumble's length at the first warning
  sputterDurEndS:        0.6,   // s — …and at empty
  sputterDepthStart:     0.5,   // [-] torque it takes at its worst, first warning
  sputterDepthEnd:       0.95,  // [-] …and at empty     // gal — what the Emergency gas can (data/items.js) pours in: a 2 gal RotoPax

  // ── Ignition + starter (FEAT-33) ────────────────────────────────────────────────────────────────
  // The key has three positions (OFF / ON / START); see src/ignition.js. Catch time is what the
  // player feels: a healthy engine fires in a quarter second, a worn one grinds for seconds. The
  // interpolation runs on vehicleState.engineHealth (absent ⇒ 1 ⇒ ignitionCatchTime flat), which
  // the SM-3 damage model's engine track writes every step — NOT a per-vehicle scripted timer.
  ignitionCatchTime:     0.25,  // s — crank time before the engine catches at full engine health
  ignitionCatchTimeWorn: 2.0,   // s — crank time as engine health approaches zero (owner 2026-09-05: raised 1.0→2.0, the decay was not significant enough at 1 s; linear 0.25→2.0; a worn engine always starts, owner 2026-10-22 — see ignition.js catchTime)
  // FEAT-120 start transient (src/drivetrain.js stepStart): a lag to the crank speed, then a flare curve.
  ignitionBumpStartRPM:  300,   // rpm — FEAT-258 (owner 2026-11-17): engine already turning faster than this at the key press → it starts at once (ignition.js)
  ignitionCrankRPM:      450,   // rpm — cranking speed (owner 2026-10-22: 200 sounded like the starter was barely turning over)
  ignitionCrankRpmLag:   0.12,  // s — lag on the cranking speed and on the flare after the catch
  engineStartFlareRPM:   1325,  // rpm — flare curve's peak after the catch, warm engine. The lag shaves the excursion
                                //   ~12%, so the tach actually peaks ~1260 (the replaced crank model's emergent 1261)
  engineColdFlareRPM:    1490,  // rpm — same, stone-cold engine (idleColdC): actual peak ~1435
  engineStartFlareRiseS: 0.3,   // s — time to the flare peak; settled by ~6× this
  starterFreeRPM:        280,   // rpm at the crank — the starter's no-load speed; past it the overrunning clutch
                                //   freewheels, so grinding a running engine plays the starter recording no faster (main.js)
  idleColdRPM:           1100,  // rpm — cold fast idle at idleColdC…
  idleColdC:             25,    // °C — …(ambient: a truck left overnight)…
  idleWarmC:             90,    // °C — …easing linearly to engineIdleRPM by here (FEAT-51 engine temperature)
  // Key OFF but still in gear: the driveline drags the dead engine round through the converter, so
  // the truck coasts down on pumping/friction losses instead of freewheeling. engineOffDrag is that
  // drag at 1000 rpm of dragged engine speed; the effect fades below engineOffCouplingRPM as the
  // fluid coupling slips, so a key-off roll frees up as you slow toward a stop.
  engineOffDrag:         90,    // N·m per 1000 rpm — dead-engine drag torque at the crankshaft
  engineOffCouplingRPM:  1100,  // rpm(turbine) — above this the converter drags the engine fully
  engineOffRpmLag:       0.15,  // s — RPM lag as a killed engine coasts down. 0.15 stops it from idle in ~0.45 s, matching
                                //   engine-sim's Vulcan shutoff (0.47 s; owner 2026-10-19 — was 0.7, a ~2.4 s coast)

  // Torque converter (simplified quasi-static slip model): torque ratio = converterStallTorqueRatio
  // at zero speed ratio, falling to 1.0 at converterCouplingSR. converterStallRPM is the WOT stall
  // speed the engine holds against a locked turbine (the low-speed torque multiplication that launches
  // the truck off a steep grade).
  converterStallTorqueRatio: 2.0,   // [-] torque multiplication at stall (SR=0)
  converterCouplingSR:       0.86,  // [-] speed ratio at/above which the converter couples 1:1 (TR=1)
  converterStallRPM:         2400,  // rpm — WOT stall speed (turbine held, foot flat)

  // Automatic gearbox + final drive. The box's ratios (gearRatios[0] is 1st, reverseRatio) live in
  // data/transmissions.js and are spread here; wheel/axle torque = turbineTorque × gearRatio ×
  // finalDrive, split open-diff across the two rear wheels (RWD Phase 1). S-pedal is reverse throttle.
  transmission: '4r44e',
  ...TRANSMISSIONS['4r44e'],
  finalDrive:   3.73,   // [-] axle final-drive ratio

  // Automatic shift schedule. Thresholds are in COUPLED (locked/no-slip) engine RPM = road-speed-in-gear,
  // NOT the converter-slipping engineRPM — see drivetrain.js (else the box lugs in top gear on a climb
  // because the stall speed floors engineRPM above the downshift point). Hysteresis: an upshift is blocked
  // if it would immediately fall below (shiftDownEff + 200); shiftHoldTime is the min dwell after any shift.
  // shiftUpRPM is the ENGINE's (data/engines.js) — it follows the redline.
  shiftDownRPM:  1300,  // rpm(coupled) — light-throttle/cruise downshift floor
  // kickdownRPM: WOT downshift point. The downshift threshold scales with throttle from shiftDownRPM (lift)
  // up to kickdownRPM (floored), so flooring it on a grade drops a gear into the power band. FEAT-150: 2400 →
  // 3200 (owner 2026-10-25: "prefers to lug 3rd … even if there is rpm headroom"). It cannot cause a hunt
  // any more: a downshift never lands within shiftHysteresis of the upshift point (drivetrain.js), so the
  // kickdown is per-gear — 3rd → 2nd below 3200, 2nd → 1st only once 1st has room to pull.
  kickdownRPM:   3200,  // rpm(coupled) — downshift point at wide-open throttle (kickdown)
  // shiftHysteresis: the PRIMARY anti-hunt lever. An upshift only fires if the NEXT gear's coupled RPM
  // would sit this far ABOVE the current downshift point — so the box only upshifts into a gear it can
  // actually hold. Bigger = firmer, hunts less (holds lower gears longer on grades); too big delays
  // upshifts on the flat. rpm(coupled).
  shiftHysteresis: 800, // rpm(coupled) — headroom the higher gear must clear before upshifting
  shiftHoldTime: 0.6,   // s — minimum dwell between shifts (anti-hunt timer), counted from the landing
  autoShiftTime: 0.35,  // s — a shift's duration, drive torque cut throughout; 4R44E-era boxes take 0.3–0.5 s
  // FEAT-124 (owner 2026-10-19: ONE schedule, no modes): the upshift point and the anti-hunt band both
  // slide with a time-weighted throttle average — exponential, time constant shiftThrottleTau — from
  // their light-load ends (the ENGINE's shiftUpLightRPM; shiftHysteresisLight here) at average 0 up to
  // today's shiftUpRPM / shiftHysteresis at average 1, shaped by shiftThrottleCurve. Averaged, not instantaneous, so a keyboard driver
  // feathering W to ~40 % and a pad held at 40 % get the same shifts. Floored = today's rev-out.
  shiftThrottleTau:     1.5,  // s — throttle-average time constant
  shiftHysteresisLight: 300,  // rpm(coupled) — anti-hunt headroom at a light foot
  kickdownDelay:        0.4,  // s — pedal held ≥ 95 % this long = kickdown (a feathered tap is not one)
  // FEAT-150 / BUG-244: the box's minimum stay in a gear at a steady pedal. The upshift test projects the next
  // gear this far ahead at the acceleration Newton gives it against today's road load (drivetrain.js `gain`;
  // the road's acceleration smoothed over shiftAccelTau): accelerating, the higher gear clears the band at
  // once; on a grade it cannot pull, it does not. A part-pedal downshift holds off the upshift back as long.
  // A calibration (a TCM's shift-busyness window), not physics: 1 s let 2nd fall back to 1st 3.3 s later.
  shiftLookahead:       4.0,  // s
  shiftAccelTau:        0.25, // s
  // FEAT-126 manual gearbox (only read when the fitted box is transmissionType 'manual').
  clutchAssist:    true,   // the clutch assistant (src/clutch-assist.js) stands between input and sim
  clutchShiftMax:  0.15,   // [-] clutch engagement above which a shift is rejected (the clutch is "in")
  clutchMaxTorque: 450,    // N·m — clutch capacity, ~1.8× the Vulcan's peak: holds any engine torque once in
  engineBrakeFade: 0.1,    // [-] pedal over which closed-throttle engine braking fades out
  manualShiftTime: 0.25,   // s — synchro time in N per shift (× _transShiftScale when the box is worn)
  idleGovernorMax: 0.5,    // [-] most pedal the idle governor adds below idle (keeps a neutral engine alive)
  // The clutch assistant (src/clutch-assist.js): engagement follows engine speed like a centrifugal
  // clutch — 0 at idle + assistEngageRPM, 1 at assistLaunchRPM + assistLaunchThrottleRPM × throttle.
  assistEngageRPM:         100,   // rpm above idle where it starts to bite
  assistLaunchRPM:         1400,  // rpm where it is fully in, at zero throttle
  assistLaunchThrottleRPM: 1200,  // rpm added at full throttle (a floored launch slips up to ~2600)
  assistReengageRate:      5,     // 1/s — fastest the clutch comes back in after a shift (~0.2 s)
  shiftThrottleCurve:   2,    // [-] exponent on the average: 2 keeps part throttle near the light end
                              //     (35 % → 12 % of the way to WOT), 1 = linear

  // Wheelspin shift-lock (FEAT-23): on an open-diff RWD burnout the rear wheels spin faster than the
  // truck moves, inflating the coupled RPM past the upshift point → the box hunts mid-slide. When the
  // driven-axle surface speed exceeds the ground reference (front wheels / CG speed) by more than
  // wheelspinThreshold [m/s], shifts are held. Measured normal grip slip p90 ≈ 6.7 m/s, burnout ≈
  // 10–20 m/s, so 7.5 locks only genuine wheelspin (not a gripping corner exit). Hook for a future
  // traction-control system (reads the same signal, exposed as vehicleState.drivetrain.wheelspin).
  wheelspinShiftLock: true, // master toggle for the wheelspin shift-lock
  wheelspinThreshold: 7.5,  // m/s — driven-vs-ground surface-speed excess above which shifts are held

  // Service brake, split front/rear (front-biased like a real car — more clamp up front where weight
  // transfers under braking). Consumed per-wheel by getBrakeTorque (front = wheels 0/1, rear = 2/3).
  maxBrakeTorqueFront: 1430,  // N·m — front axle service-brake torque per wheel-pair path (+10 % 2026-10-21, FEAT-135: reaches ABS on dry)
  maxBrakeTorqueRear:   495,  // N·m — rear axle service-brake torque (reduced to curb rear lockup; +10 % with the front)
  maxHandbrakeTorque: 4000, // N·m — rear-only handbrake; doubled from 2000 to actually lock rears; exposed as slider (D-16)
  // Anti-lock brakes (src/abs.js): a period 4-channel controller — wheel sensors, a reference speed,
  // and a build/hold/dump valve per wheel. Pressures are fractions of full line pressure.
  abs:            true,   // driver assist, on by default (settings page)
  absRefDecel:    11.8,   // m/s² — fastest the reference speed may fall (1.2 g; no truck stops harder)
  absRefMargin:   1.0,    // m/s² — reference falls this much faster than the decel sensor reads
  absAccelTau:    0.1,    // s — decel-sensor low-pass time constant
  // absSlipDump is calibrated to OUR tire, as a real ECU is to its: this Pacejka crests at 40–50 %
  // slip (s = slip × tireRelaxationLength) where a road tire crests at 10–15 %. 0.2 dragged the
  // wheel down the steep side (+6 % dry stop, +14 % loose); 0.3 sits just under the crest (+1.4 %
  // dry, +9 % loose) and still steers (test/abs-stop.mjs).
  absSlipDump:    0.30,   // [-] wheel slip vs reference above which the valve dumps
  absDecelHold:   15.7,   // m/s² — wheel deceleration (1.6 g) above which the valve holds
  absAccelHold:   10,     // m/s² — wheel re-acceleration (1 g) above which the valve holds (recovery)
  absDumpRate:    15,     // 1/s — pressure vented per second while dumping (full → 0 in 67 ms)
  absBuildRate:   15,     // 1/s — fast re-apply after a dump, up to absReapplyFrac of the lock pressure
  absReapplyFrac: 0.8,    // [-] fraction of the last lock pressure the fast re-apply restores
  absReapplyRate: 3,      // 1/s — stepped re-apply above that (0 → full in 0.33 s)
  absMinSpeed:    2.2,    // m/s — reference speed below which ABS stands down (8 km/h)
  // Traction assists (src/traction.js, FEAT-159). Both OFF here — the honest baseline every physics gate
  // assumes; the player's defaults (throttle assist on, TC off — owner 2026-11-02) live in src/settings.js.
  throttleAssist:   false,  // the skilled foot: trims the pedal so the rears sit just under peak grip
  tractionControl:  false,  // the automotive system: brakes the faster rear, cuts torque on spin / oversteer
  // taSlip is calibrated to OUR tire, as absSlipDump is: this Pacejka crests near 45 % slip ratio and the
  // break-away clamp holds a spinning tire there, so spin costs no drive here — only tread (wear ∝ slip
  // speed) and lateral grip. test/traction.mjs, 0–30 mph keyboard / pad (off 3.48 s 27.6 m / 3.40 s 56.5 m):
  //   0.30 → 3.57 s 16.8 m / 3.55 s 17.7 m · 0.35 → 3.52 s 19.7 m / 3.50 s 20.7 m · 0.40 → 3.50 s 22.0 m / 3.42 s 22.9 m
  // (m = rear tread slide, damage.js's wear integrand). Reverse 0–5 m/s: 52 m off → 3.6 m at 0.35.
  taSlip:           0.35,   // [-] rear slip ratio the throttle assist holds the faster rear under [DEFAULT]
  taMaxSpeed:       15,     // m/s — above this the throttle assist steps aside (34 mph; owner 2026-11-02: "at low speeds")
  // TC's torque cut. Owner 2026-11-02: 0.15 was "too conservative" (a dry launch to 30 mph took 4.62 s vs
  // 3.48 off); at 0.35 it matches the throttle assist (3.52 s). Above it the rear brake alone (495 N·m)
  // cannot hold a split-grip spin, so the faster rear past tcSlipHi cuts too (gap 34 → 12.6 m/s).
  tcSlip:           0.35,   // [-] TC cuts torque when the SLOWER rear passes this (both spinning)
  tcSlipHi:         0.6,    // [-] … or the FASTER rear passes this (one wheel spinning past what the brake holds)
  tcSplit:          1.0,    // m/s — TC brakes the faster rear once it out-turns the other by more than this
  tcBrakeGain:      2,      // 1/s per m/s over tcSplit — TC brake-pressure build rate
  tracYawMargin:    0.1,    // rad/s — yaw past the steering's kinematic rate that counts as oversteer (TC cuts, the assist steps aside)
  tracGain:         10,     // 1/s per unit slip error — the pedal cap's integral gain
  tracDumpRate:     15,     // 1/s — oversteer cut, step-aside ramp and TC pressure vent (full → 0 in 67 ms, as absDumpRate)

  // ── Rear differential (FEAT-23 Phase 2 seed) ──────────────────────────────────────────────────
  // rearDiffMode: 'open' | 'clutch' (FEAT-166) | 'lsd' (helical) | 'locked'. Selected in the debug panel (Vehicle → Differentials →
  // Rear Differential). Open = equal torque split, wheels spin independently. LSD/locked add an internal
  // coupling torque ∝ the rear wheels' speed difference that shuttles torque from the faster (spinning)
  // wheel to the slower (gripping) one — a CLAMPED viscous coupling for LSD, a stiff one for locked.
  // Total axle torque is preserved (coupling only redistributes). Front diff + a per-axle final-drive
  // slider come later; kept intentionally minimal for now.
  rearDiffMode: 'open',
  diffLsdCoupling:  25,   // N·m per rad/s — LSD viscous coupling (torque per unit rear speed difference)
  diffLsdMaxTorque: 400,  // N·m — LSD coupling clamp (the "limited" in limited-slip; bias cap)
  diffLockCoupling: 30,   // N·m per rad/s — locked-diff coupling (stiff; ≤ ~36 keeps the explicit step stable)
  // FEAT-166 clutch-pack LSD (rearDiffMode 'clutch'): capacity = preload + ramp × |axle torque|, × the
  // packs' condition (damage.js 'diff'). [DEFAULT]s — a new Ranger Traction-Lok breaks away at ~100–200
  // N·m; the ramp keeps it under the helical's 400 N·m cap at full first-gear torque (~4 kN·m).
  diffClutchPreload: 140,  // N·m — the packs' spring preload
  diffClutchRamp:    0.05, // [-] share of the axle torque the side gears' separating force adds

  // Aerodynamic drag (FEAT-23): lumped Cd·A [m²]; F = ½·ρ·CdA·v² opposing horizontal velocity (ρ≈1.225).
  // Without it the geared drivetrain would accelerate to an unrealistic top speed; ~1.2 m² (Cd≈0.45 ×
  // ~2.7 m² frontal for a compact truck) settles top-gear cruise near ~150 km/h. 0 disables. Slider.
  aeroDragArea: 1.2,   // m² — lumped drag area Cd·A

  // Engine audio (FEAT-23, src/engine-audio.js): a simple WebAudio oscillator drone whose pitch tracks
  // engine RPM. Starts on the first keypress (browser autoplay gate). Placeholder sound — revisit later.
  engineAudioEnabled: true,  // master toggle for engine sound
  engineAudioVolume:  0.5,   // 0..1 volume
  engineAudioDynamics: 0.55, // FEAT-120 (owner 2026-10-19: 0.5 → 0.55, idle a touch louder): 0 = the bake's true ~55 dB idle-to-WOT range, 1 = every loop equally loud
  engineChaseBrightDb: 15,   // FEAT-120: dB — outside cameras' high shelf above 800 Hz (gives back what the body strips)
  engineChaseBoomDb:  -12,   // FEAT-120: dB — outside cameras' low shelf below 120 Hz (no cabin boom outdoors)
  starterAudioLevel:  0.35,  // FEAT-120: starter-motor recording level (0..1, before Engine Volume)
  engineAudioCompRatio: 2,   // FEAT-120: engine compressor ratio above −14 dB (1 = off; owner 2026-10-19: "a mild compressor")

  // Tire-slip audio (src/tire-audio.js): procedural squeal on pavement / noise tear on dirt, gated by
  // per-wheel slip velocity (silent < 4 m/s, full at 12 m/s). Shares the engine's AudioContext.
  tireAudioEnabled:   true,  // master toggle for tire-slip sound
  tireScreechVolume:  0.7,   // 0..1 — pavement squeal (0.5 -> 0.7, owner: wanted it louder on tarmac)
  tireDirtVolume:     0.3,   // 0..1 — loose-surface roar
  // Rolling road noise (no slip required, per-wheel surface): blacktop hum+hiss and a quieter
  // rendering of the dirt roar. Rides the tireAudioEnabled toggle — it is tyre noise.
  tireRoadVolume:     0.4,   // 0..1 — rolling road noise, both surfaces

  // Wind noise (src/wind-audio.js): airspeed-driven aero roar + hiss, independent of the ground.
  windAudioEnabled:   true,  // master toggle for wind sound
  windVolume:         0.4,   // 0..1 volume

  // FEAT-120 contact one-shots (src/contact-audio.js): bump-stop clunk, landing thud.
  contactAudioEnabled: true, // master toggle for both
  contactVolume:      0.6,   // 0..1 — bump stop and landing
  // FEAT-120 ambience (src/ambient-audio.js): night crickets (parked or crawling only) and grass swish.
  ambientAudioEnabled: true, // master toggle for both
  cricketVolume:      0.5,   // 0..1
  grassVolume:        0.5,   // 0..1
  // FEAT-120 / FEAT-131 P1 (src/result-audio.js): the result card's payout coin and grade stinger.
  resultAudioEnabled: true,
  resultAudioVolume:  0.6,   // 0..1
  // FEAT-163: the tunnel reverb on the world mix while the camera is in a bore (engine-audio.js).
  tunnelReverbEnabled: true,
  tunnelReverbLevel:  0.9,   // 0..1 — the wet send

  // ── Tire Spring-Damper ───────────────────────────────────────────────────
  // tireStiffness: radial spring constant. At rest, each corner compresses ~38mm (mg/4 / k).
  // tireDamping: ζ≈0.56 relative to critical (2·√(k·m)=2683 N·s/m). Kept below critical so
  // the wheel returns to ground quickly but doesn't prematurely unload — overdamped tire
  // damping causes tireFz to hit zero while hub is still 2 cm in ground (hubVy drives damping
  // term negative, triggering spurious airborne flag at high hub velocities).
  // Nominal flat-ground contact patch AREA. Sets how fast the tire stiffens against a rigid
  // obstacle: the engaged fraction is the obstacle's growing contact area over this (see
  // src/suspension.js). 245-section tire at ~35 psi carrying a quarter of the truck:
  // 3.3 kN / 241 kPa = 0.0139 m2; 0.0166 leaves a little margin for a laden corner.
  tireContactAreaM2: 0.0166,  // m^2
  tireStiffness: 100000,  // N/m — the AIR spring (what tire pressure changes)
  // The progressive carcass that takes over as the sidewall runs out, and past the 0.15 m soft band
  // the rubber pinched against the rim. Its own rate so pumping the tire up does not stiffen the rim
  // contact with it (src/suspension.js tireContactTerms). 100 kN/m = the value it always had.
  tireCarcassStiffness: 100000,  // N/m
  tireDamping:     1500,  // N·s/m — ζ≈0.56; reduced from 4000 to prevent premature wheel lift-off
  // The same carcass damper against a DEBRIS body (a rock), BUG-99. The road value is a ride tune
  // (ζ≈0.56 on the 18 kg wheel, with the rim-strike ×8 past half the band); against a free rock at
  // speed it bats the rock away before the carcass can bottom, so no pinch flat ever happens where
  // the energy says it must (½·40 kg·(22 m/s)² ≈ 9.7 kJ vs ≈2 kJ of carcass). Owner, 2026-10-29: a
  // separate damper for rocks, so the road keeps its tune.
  tireDampingDebris: 150,   // N·s/m — owner + census 2026-10-29 (test/census-rock-strike.mjs --big, ≈3000 hits per value, 75–1500 swept)
  // BUG-140 (owner, 2026-11-08): while a strut is ON ITS BUMP STOP the body rides the tire, and the
  // tire's damper is raised to this fraction of the body-on-tire critical, 2·√(tireStiffness · the
  // corner's sprung mass) ≈ 11.7 kN·s/m here (src/suspension.js). 0 = the road value everywhere.
  tireStopDampingRatio: 0.5,

  // ── Friction ─────────────────────────────────────────────────────────────
  frictionCoeff:      0.8,       // peak tire-road friction coefficient; caps Flat and Flong at μ·gripLoad(Fn) (FEAT-80)

  // ── Body Contact (collision against walls/ramp faces — an engine material, see physics.js) ──
  // Rebound on a frame/undercarriage slam: the body leaves at this fraction of its approach speed.
  // 0 = fully plastic (the old BUG-27 thud — all impact energy absorbed, no bounce); 1 = perfectly
  // elastic. Only applies above the engine's 1 m/s restitutionThreshold (physics-engine.js), so
  // resting contact is untouched.
  // Tunable now that the solver uses a sampled-once bias (see BODY_RESTITUTION_DEFAULT) — the value
  // no longer compounds with probe/pass count the way BUG-27's did.
  bodyRestitution:        0.21,  // slight bounce — a 10 m drop rebounds instead of dead-stopping
  // FEAT-193 (owner, 2026-11-08): the body's side (the slab's flank, BUG-116) grips by what it slides on — dirt and every
  // off-road solid, or the road deck. Pair μ; the engine material is derived in physics.js. Cab (0.3) and slab (0.1) unchanged.
  bodyGripOffroad:        1.0,
  bodyGripRoad:           0.5,

  // ── Phase 3 Pacejka Tire Model (D-07) ────────────────────────────────────
  // Combined-slip Pacejka in SLIP-VELOCITY space (m/s). One isotropic curve, evaluated at
  // |s| = √(s_long² + s_lat²) where s is the relaxation-length-filtered slip displacement.
  // Peak force per wheel = frictionCoeff × pacejkaD × gripLoad(Fn) (FEAT-80, below). Hard-clamped at C=[1.0,1.99] in tire.js.
  pacejkaB:  10.0,   // stiffness factor — initial slope of force curve
  pacejkaC:   1.9,   // shape factor — C<2 required; hard-clamped in computeTireForces
  pacejkaD:   1.0,   // peak factor — peak force = frictionCoeff × D × gripLoad(Fn)
  pacejkaE:  0.97,   // curvature — near 1.0 produces realistic post-peak falloff

  // FEAT-80 — tire LOAD SENSITIVITY (owner ruling 2026-09-08; see tire.js gripLoad). Peak force is
  // frictionCoeff × pacejkaD × gripLoad(Fn), NOT × Fn. Two effects:
  //   · linear falloff: μ loses tireLoadSensitivity of itself per tireNominalLoad of extra load
  //     (Pacejka pDy2 ≈ −0.1…−0.2 for a passenger tire). Weight transfer now COSTS an axle grip.
  //   · hard knee at tireRatedLoad (P235/75R15: 2028 lbf = 9.0 kN at 35 psi): past it every extra
  //     newton removes tireOverloadDrop newtons of grip load, floored at 15 % of the rated load.
  // With these defaults: static 3.4 kN → Fg 3.4 kN (unchanged); 6.8 kN (full transfer) → 5.96 kN;
  // 9.0 kN (rated) → 6.9 kN, the peak; 12 kN → 6.5 kN; 18 kN (a measured landing spike) → 3.3 kN.
  // tireLoadSensitivity 0 + tireOverloadDrop 0 = the pre-FEAT-80 linear model, bit-for-bit.
  tireNominalLoad:      3400,  // N — static per-wheel load (1360 kg / 4); the λ = 1 reference
  tireLoadSensitivity:  0.12,  // fraction of μ lost per tireNominalLoad of extra load (pDy2-like)
  tireRatedLoad:        9000,  // N — carcass rated load; the knee (2028 lbf OE tire at 35 psi)
  tireOverloadDrop:     0.60,  // N of grip load removed per N of load past the knee

  // Slip-velocity tire model parameters (added with combined-slip rewrite).
  // BUG-20: the steady-state grip curve depends only on the RATIO tireRelaxationLength/tireSlipVelRef
  // (= Pacejka(κ·L/vRef)), while the stored carcass displacement — and hence the slide-to-stop slosh
  // energy — scales with L alone. So L and vRef were shrunk together from the old 0.3/1.0 (ratio 0.3):
  // ~1/3 the carcass displacement → the slosh is gone and force builds snappier. The shipped pair
  // has since been tuned to ratio 0.135/0.3333 = 0.405 (a firmer initial grip slope than the
  // original 0.3). Tune these via the coupled "Carcass Length / Slosh" + "Relax:VRef Ratio"
  // sliders (debug.js), NOT independently — moving one alone silently rescales grip.
  tireRelaxationLength: 0.135,     // m — carcass length / "sloshiness" (× vRef sets grip via the ratio)
  tireSlipVelRef:       0.3333,  // m/s — slip velocity ref; L/vRef = 0.405 is the shipped grip curve
  tireStiffnessLong:    1.0,   // anisotropy hook — scale longitudinal slip component (default 1.0 isotropic)
  tireStiffnessLat:     1.0,   // anisotropy hook — scale lateral slip component (real tires ≈ 0.7×Long)
  tireBreakawaySlip:    0.18,  // BUG-20: friction-circle break-away, in Pacejka-ARGUMENT space (x =
                               // slip/vRef), so it pins to a fixed point on the grip curve (≈ the peak,
                               // x≈0.18 for B/C/E above) and its displacement limit auto-scales with
                               // vRef as the slosh/ratio sliders retune. Lower = lets go before peak;
                               // higher pushes past the peak into the unstable post-peak region.
  // BUG-167: the carcass's own damping, F = k·s + c·ṡ (physics.js carcassDamping), as a damping ratio of the
  // carcass spring against its corner's load, faded out linearly to 0 at tireCarcassDampV. At rest the relaxation
  // term (ds/dt = v_slip − s·|v|/L) no longer bleeds the deflection, so this is what settles the parked truck.
  tireCarcassDampRatio: 0.3,
  tireCarcassDampV:     0.1,   // m/s — rolling speed where the carcass damper has faded out (0.36 km/h)

  // Wheel angular dynamics (D-02)
  // I = 0.5 × mass_wheel × r²; mass_wheel ≈ 18 kg (245/75R16 truck tire+wheel assembly)
  // → I = 0.5 × 18 × 0.368² ≈ 1.22 kg·m²
  wheelInertia: 1.22,  // kg·m² — 0.5 × 18 kg × 0.368² (D-02)
  rollingResistanceCoeff: 0.015,  // [-] horizontal drag = Cr · Σ Fn; 0.015 ≈ tire on dry pavement (~0.15 m/s² coast decel)

  // ── Steering ─────────────────────────────────────────────────────────────
  maxSteerAngle:  0.52,  // rad (~30°) — max steer angle at low speed
  steerRate:      0.96,  // rad/s (1.2 → 0.96, owner 2026-10-21: −20 %) — accumulation rate while steering key is held
  steerDecayRate: 2.0,   // rad/s — return-to-zero rate when key is released
  speedSteerRef:  15,    // m/s — reference speed at which max steer is halved (M1-08)

  // ── Weight Distribution ───────────────────────────────────────────────────
  weightFront:  0.55,   // fraction — 55% of weight on front axle (estimate)
  weightRear:   0.45,   // fraction — 45% of weight on rear axle (estimate)

  // ── Suspension Spring-Damper (Phase 4 — D-04) ────────────────────────────
  // Quarter-car per corner: hub↔body spring in series with the tire spring above.
  // Natural frequency target: ~1.5 Hz body bounce → f_n = (1/2π)√(k/m)
  //   Sprung mass per corner (front): mass·weightFront/2 ≈ 1360·0.55/2 ≈ 374 kg → k = (2π·1.5)²·374 ≈ 33 000 N/m
  //   Sprung mass per corner (rear):  mass·weightRear /2 ≈ 1360·0.45/2 ≈ 27 000 N/m
  // Damping ratio target: ζ ≈ 0.64 → c = 2ζ√(k·m) = 1.28·√(k·m)
  //   c_critical_front = 2·√(33000·374) ≈ 7026 N·s/m → ζ=0.64: c ≈ 4500
  //   c_critical_rear  = 2·√(27000·306) ≈ 5749 N·s/m → ζ=0.64: c ≈ 3700
  //   Raised from ζ=0.40 (2800/2300) — at ζ=0.40 the pitch mode amplitude was large enough
  //   to lift front wheels off ground on every upswing (half-wave oscillation at 3 Hz).
  // restLength: allowance for suspension travel (room for bump + droop from static equilibrium)
  // Owner retune 2026-08-15: matched to the CORRECTED inertia axes (x=pitch, z=roll — FEAT-48
  // final fix). Stiffer/more-damped rear + softer front ARB + shorter carcass + μ 0.8 rebalance
  // roll/pitch response around the honest tensor. frictionCoeff 0.9→0.8 is deliberate
  // COMPENSATION, not a grip nerf: the old swapped-high roll inertia lifted inside wheels and
  // peeled drive torque away through the open diff; planted wheels at μ 0.8 pace the same —
  // owner verified par calibration stays close (no re-cal needed).
  suspensionStiffnessFront:  33000,   // N/m — 1.5 Hz body bounce at front sprung corner mass
  suspensionStiffnessRear:   33000,   // N/m — 1.5 Hz body bounce at rear sprung corner mass
  suspensionDampingFront:     3500,   // N·s/m
  suspensionDampingRear:      4000,   // N·s/m
  suspensionRestLengthFront:  0.20,   // m — travel allowance front axle (typical road truck)
  suspensionRestLengthRear:   0.22,   // m — slightly more rear travel (lighter unloaded rear)
  // wheelMass: unsprung mass per corner (tire + wheel + stub axle).
  // I = 0.5 × wheelMass × r²; wheelMass ≈ 18 kg matches wheelInertia derivation above.
  wheelMass:                    18,   // kg — per-corner unsprung mass (D-02)

  // wheelFootprint: the wheel's ground contact solved for the tire CYLINDER it is (src/tire-contact.js,
  // FEAT-70) — the surface point closest to the axle across three lines of the tread, so the tire
  // feels an edge ahead of the hub, not ground beside it. Set false for the legacy single-column probe
  // under the hub (A/B comparison; also cheaper on very weak CPUs).
  wheelFootprint:             true,   // tire-cylinder ground contact (false = one probe under the hub)

  // ── Anti-Roll Bars (Phase 4 — D-06) ──────────────────────────────────────
  // Bilinear-spring approximation: ARB force shares the same lever arm as the main spring (D-07).
  // F_arb = arbStiffness · (suspComp[left] − suspComp[right]) per axle.
  // Front ARB stiffer than rear → promotes understeer balance for a Ranger.
  // At 0.5g lateral: target ≈5° body roll total; front+rear ARBs together provide this.
  arbStiffnessFront:   4500,   // N/m — front anti-roll bar stiffness (D-06)
  arbStiffnessRear:       0,   // N/m — rear ARB (D-06)

  // ── Suspension Travel + Stops (Phase 4.1 — D-08) ──────────────────────────────────────────
  // suspensionTravel: total strut compression before bump stop engages (bump side only).
  // Typical road truck: ~100 mm bump + ~100 mm droop from static = ~200 mm total travel.
  suspensionTravelFront:       0.25,   // m — strut travel before bump stop (D-08)
  suspensionTravelRear:        0.25,   // m — strut travel before bump stop (D-08)

  // suspensionBodyOffset: Y shift of mount point in body space (ride-height control).
  // 0 = mount at -(cgHeight - wheelRadius) body-Y. The offset is ADDED to that, so positive moves
  // the mount UP in the body and the body sits LOWER on its wheels (computeStaticEquilibrium
  // subtracts it from the spawn height).
  suspensionBodyOffsetFront:   0.0,    // m — positive = mount higher in body space (LOWERS ride height) (D-08)
  suspensionBodyOffsetRear:    0.035,  // m — (D-08)

  // suspensionSpringFree: the strut compression at which the spring is at its free length (FEAT-331). 0 = the
  // factory spring, which just reaches its free length at full droop. Negative = a longer spring, still compressed
  // (preloaded) at full droop; positive = a longer-travel shock lets the axle drop past the spring, which then
  // hangs slack (unseated) for that last part of the droop. Written by src/parts.js _rideHeight, never patched.
  suspensionSpringFreeFront:   0,      // m
  suspensionSpringFreeRear:    0,      // m

  // bumpStopStiffness: penalty spring engaging at strutComp >= suspensionTravel.
  // ~10× the front spring, progressive up to 8× that (bumpStopProgressiveM). Integrated implicitly
  // in suspension.js, so no explicit-step stability bound applies.
  bumpStopStiffness:         330000,   // N/m — ~10× front spring; exposed as slider (D-08, D-14)
  // The stop packs: its rate is × (1 + (overshoot / bumpStopProgressiveM)²), capped at 8×. 0.05 m
  // ⇒ the rate has doubled 5 cm past the travel and is 5× at 10 cm (see suspension.js).
  bumpStopProgressiveM:      0.05,     // m — overshoot at which the bump-stop rate has doubled
  bumpStopDamping:           4000,     // N·s/m — stop rubber absorbs on compression only (never springs back)

  // DROOP_STOP_STIFFNESS: fixed constant; engages at strutComp <= 0 (fully extended).
  // Sized so static hub weight (~18 kg) deflects < 10 mm: k > 18*9.81/0.010 = 17 658 N/m.
  // 20 000 N/m gives ~8.8 mm deflection at hub weight → meets the <10 mm target.
  DROOP_STOP_STIFFNESS:        20000,  // N/m — not a slider; fixed constant (D-08)

  // ── Phase 6/7 Terrain (TERR-06 / TERR-01–04) ─────────────────────────────
  // Phase 7: Three-layer seeded height function parameters (TERR-01/02/03).
  // Calibration starting values from RESEARCH.md §Calibration — interactive tuning via debug sliders.
  // See terrain.js coarseHeight / fineHeight / regionalModulator for the formulas.
  //
  // Coarse ridged-multifractal layer (TERR-01: Eastern-Sierra escarpments + flat valleys)
  coarseAmplitude: 150,    // m — full-scale range of coarse layer (P7-3 calibrated lock)
  coarseFreq:      0.0005, // 1/m — base frequency (1/2000 m = 2 km wavelength)
  coarseOctaves:   4,      // octave count; each halves wavelength, gain 0.5 per octave
  ridgeSharpness:  1.6,    // pow() exponent; 1=linear ridges, 2.5=moderate peaks, 4=knife-edge
  ridgeRoundM:     4,      // m — each octave's ridge crest is rounded over about this width (BUG-258 (B), DEC-502); 0 = knife

  // Fine FBM layer (TERR-02: suspension texture)
  fineAmplitude:   0.5,    // m — slope perturbation at 20 m wavelength (P7-3 calibrated lock)
  fineFreq:        0.05,   // 1/m — 20 m base wavelength

  // Regional-roughness modulator (TERR-03: scales fine amplitude across map)
  regionalStrength: 1,     // 0=uniform, 1=full modulation (valley vs hillside roughness)
  regionalScale:    500,   // m — modulator wavelength

  // ── Water features (FEAT-22 / FEAT-17 ponds / FEAT-18 streams / FEAT-24 meanders) ──
  // Consumed by src/water.js (WaterSystem); wired into terrain carve + render via main.js.
  // USER-OWNED tunable set (mirrors WATER_DEFAULTS in water.js — keep in sync).
  // Detection reads RAW terrain height only (carve-free); every knob feeds a
  // bounded, window-invariant computation (streamKeepFraction is a DETERMINISTIC
  // per-saddle hash, not a runtime dice roll).
  water: {
    // Ponds (FEAT-17, Plan-B rim fill):
    minBasinDepth:    12,   // m — RARITY DIAL: rim-above-floor closure depth to qualify a basin
    pondMaxRadius:    50,   // m — footprint cap (~100 m diameter; ponds, not lakes)
    pondSearchRadius: 64,   // m — rim ray-cast reach (≥ pondMaxRadius)
    pondRimSamples:   24,   // rays cast to find the rim (lowest ring peak = spill proxy)
    pondFreeboard:    1.5,  // m — waterLevel = rimHeight − freeboard (never overflows)
    pondSkirtWidth:   10,   // m — shoreline buffer: no road gen + scatter ground (FEAT-06)
    // Streams (FEAT-18, saddle-sourced gradient-descent trace):
    saddleMinDrop:    22,   // m — min traced descent to keep a stream (prominence/rarity dial)
    streamMinLength:  160,  // m — drop shorter trickles
    streamKeepFraction: 0.55, // FEAT-24 spawn-rate dial: deterministic per-saddle thinning (0..1)
    streamStep:       8,    // m — descent step length
    streamMaxLength:  1400, // m — hard cap on a trace (bounds the stream query margin)
    streamWidth:      3,    // m — channel bed half-width baseline (slope-scaled per point)
    streamDepth:      2.5,  // m — bed cut below surrounding terrain
    streamBankWidth:  5,    // m — bank ramp width (each side)
    streamWaterDepth: 0.6,  // m — water surface above the bed (render ribbon)
    // Meander / width character (FEAT-24 — Kennedy-Meadows meadow streams):
    meanderSlopeRef:  0.32, // VALLEY slope below which the meander engages (rework 2026-07-08:
                            //   alpine "flat" floors measure 12–30% at the 64 m scale — 0.10 meant
                            //   windiness almost never engaged; full meadow mode now below ~16%)
    meanderStrength:  1.5,  // 0..2 — master windiness dial (deviation amplitude scale)
    meanderWavelength: 90,  // m — meander bend spacing (rework 2026-07-08: 60 m lobes were barely
                            //   wider than the ~15 m flat-ground channel — telephone-cord read; 90 m
                            //   gives lazy loops at the same angular amplitude/sinuosity)
    meanderAmplitude: 1.35, // rad — limit-cycle deviation amplitude at full meadow factor
    meanderForce:     0.001,// rad/m² — fine-terrain phase coupling (keep small)
    meanderFineEps:   3,    // m — fine-gradient sample offset (senses the ripple layer)
    climbTolerance:   0.6,  // m — max micro-bump the trace may flow over (≈ ripple amplitude)
    stallSteps:       40,   // accepted steps without a new low ⇒ trace settles (generous: flats)
    widthFlatScale:   2.6,  // × streamWidth at zero slope (wide lazy meadow channel)
    widthSteepScale:  0.65, // × streamWidth at/above widthSlopeRef (narrow chute)
    widthSlopeRef:    0.10, // slope at which the width reaches the steep end
    widthSmooth:      0.25, // per-point EMA along the trace (width flicker damping)
  },

  // rampEnabled: when false, ramp triangles are skipped in queryContacts + queryVertexContacts,
  // and rampMesh.visible is set false via the setRampVisible callback in debug.js.
  rampEnabled: true,       // ramp collision + visibility toggle (FEAT-31 testing lab only)

  // FEAT-36/FEAT-48: what the throw key launches. 'paper' = the scoring newspaper (FEAT-61);
  // 'barrel' / 'rock' spawn dynamic engine debris (src/debris.js) — physics test projectiles,
  // selected from the debug panel. Debris throws never touch paper-route scoring or inventory.
  throwProjectile: 'paper',

  // ── Input Ramp Rates (FEAT-01) ───────────────────────────────────────────
  // Smoothed throttle/brake accumulators in vehicle.js ramp at these rates (1/s).
  // throttleRampRate: 4/s → full range in 250 ms
  // brakeRampRate:    8/s → full range in 125 ms
  // releaseRampRate: 20/s → release in ~50 ms (fast but not instant)
  throttleRampRate: 4,    // /s — drive/reverse input ramp (250 ms to full)
  brakeRampRate:    8,    // /s — brake input ramp (125 ms to full)
  releaseRampRate: 20,    // /s — release decay rate for both axes


  // roadMergeBand: how close an edge's two endpoints count as the "same node" — a DEGENERATE (collapsed)
  //   edge whose endpoints coincide within this band is skipped at graph assembly. m.
  roadMergeBand: 24,


  // roadJunctionFootprints: render the flat pad mesh at AT_GRADE crossings (FEAT-07 Step 2). Now ON: the
  // pad sits coplanar with the two strands the mid-span flatten eased to node.nodeY, so the crossing reads
  // as one paved intersection (mesh == the flattened collision surface). The old 296 ms stall is gone —
  // _detectJunctions() is the bounded, once-per-build, identity-cached crossing classifier (warmed by
  // _streamNetwork), so the per-tile build is a cache hit. Only AT_GRADE nodes get a pad (NEAR_PARALLEL =
  // glancing graze — no pad). Set false to hide the pads.
  roadJunctionFootprints: true,

  // QUAL-10/11 "cut-back-and-weld" junctions (buildJunctionFootprint + _detectNodeJunctions): the swept
  // ribbons are TRIMMED back from each graph node and a GRADED pad drops into the cleared room. QUAL-11:
  // the pad boundary is welded to each leg's real ribbon end cross-section and adjacent legs join with
  // tangent-arc fillets (roadFilletRadius) — no flare hiding the seam any more (roadJunctionFlare
  // removed; the QUAL-10 circle pad survives only as the self-intersection fallback). The fill rides the
  // real asphalt-top surface (road.sampleRoadTopY, FEAT-19 grade line) and draws with a stronger
  // polygonOffset (road-mesh.js _getJunctionMaterial) so it overlaps the trimmed ribbon ends seamlessly.
  // roadJunctionApronLift is an optional hair of Y over the ribbon (0 = coplanar; raise only if a pad
  // z-fights).
  roadJunctionApronLift: 0.0,
  // roadJunctionCutback: how many metres the swept ribbons are cut back from each junction node so the
  // pad has clean room (the pad mouths overlap the trimmed ribbon ends by halfWidth/2). The single
  // "intersection size" knob. Bigger = more open intersection; too big eats short links node↔node.
  roadJunctionCutback: 10,
  // roadJunctionCarveRadius: near a junction the terrain carve holds the road grade FLAT out to
  // (carve core + this radius) and eases crown/camber to flat, so terrain is dug/filled to the plaza
  // instead of clipping up through the pad. Keep ≈ the pad extent (≈ cutback) to avoid a bare-dirt ring
  // around the pad. 0 = off (no junction carve).
  roadJunctionCarveRadius: 7,
  // roadJunctionKinkDeg (QUAL-16): degree-2 graph nodes are a road CONTINUING through the node, but
  // each edge is routed independently so the two arrival tangents meet at a heading KINK. Above this
  // threshold (°) the node becomes a mini-junction — ribbons cut back, QUAL-11 weld/fillet pad fills
  // the corner (n=2: mouth → inside fillet → mouth → outside join) — so the driven surface is wide
  // and continuous through the kink. Below it (and for straight pass-throughs) ribbons stay
  // untouched: no pad spam. 0 = off. Kinks > 75° are never padded (degenerate strands).
  roadJunctionKinkDeg: 9,

  tunnelBoreRadius: 8,      // m — half-tube lining radius; also the physics bore-apex clearance

  // ── Crossing classifier (FEAT-07/11/13 foundation) ──────────────────────────────────────────────
  // road.js _detectJunctions() finds every inter-run / self-run XZ crossing and CLASSIFIES each by
  // crossing angle. Every crossing merges FLAT (at grade) — dynamic overpasses were descoped (roads in
  // the woods meet at grade, never float one over another). The class drives the pad style:
  //   NEAR_PARALLEL (angle < roadCrossAngleMin) — a glancing/duplicate graze, NOT a junction (no pad).
  //   AT_GRADE      (otherwise)                 — flatten both strands to one shared pad (FEAT-07).
  roadCrossAngleMin: 12,   // deg — crossings shallower than this are near-parallel grazes, not junctions.

  // roadGraphMaxDegree: cap on junction connectivity (2026-07-17/18 user preference: FEWER
  // 4-ways, not none — β-lune thinning was a no-op here because the blue-noise field makes
  // Urquhart ≈ RNG already). Nodes above this degree lose incident edges longest-chord-first,
  // each drop connectivity-safe (drop-aware detour, evaluated live). 0 = off. Pair with
  // roadGraphDegreeDetourHops to control HOW redundant an edge must be to qualify.
  roadGraphMaxDegree: 3,
  // roadGraphDegreeDetourHops: the degree pass may only drop an edge whose endpoints reconnect
  // within this many hops — the partial-thinning dial. Measured, seed-6 landmark window at
  // cap 3: hops 2 = no-op (no 4-way there is a trivial triangle diagonal), hops 3 = 4-ways
  // 6→3 (half thin, half survive load-bearing), hops 8 = all gone (the reverted hard cap).
  roadGraphDegreeDetourHops: 4,
  // ── FEAT-13 v2 blue-noise anchor + Urquhart knobs (graph mode only) ──
  // roadSiteSpacing: the PRIMARY density knob — cell size (m) the blue-noise anchor sites are seeded over
  // (≈ one site per cell after Poisson thinning), DECOUPLED from the 256 m macro-grid. 640 m ≈ a sparse
  // remote forest-service network: ~4 nodes/km², ~670 m between junctions, ~45% dead-end spurs. Smaller =
  // denser (256 = the old tight grid). Pair roadSiteMinDist ≈ 0.65× this.
  roadSiteSpacing: 640,
  // ── FEAT-68 corridor router (v2) price list ──────────────────────────────────────────────────
  // The router buys elevation with MONEY, never with length, so every entry is a price expressed in
  // METRES OF FLAT ROAD (cRoadM = 1 is the numéraire: "a metre of bore costs the same as N metres of
  // road"). This replaced v1's ~15 interacting abstract weights with ~5 physically-meaningful ones.
  //
  // It lives HERE, in RANGER_PARAMS, rather than as a module constant in corridor-router.js, for two
  // reasons: the debug sliders bind the same object every other road knob binds (so a live edit is
  // never aliased away by a hot-module reload swapping the algorithm module underneath the panel),
  // and RoadSystem hands this object to each route job — which is what makes a Worker, a separate
  // module instance with its own defaults, price exactly what the main thread prices.
  roadV2: {
    cRoadM: 1.0,      // on-grade road, per m — the unit everything else is quoted in
    // Grade discomfort: cost/m factor is 1 + wGrade·g². Climbing H m at grade g costs about
    // H·(1/g + wGrade·g), minimised at g* = 1/√wGrade — so this sets the grade the router WANTS to
    // climb at. 40 put g* at 16% and the solver just took steep straights (owner: "no switchbacks");
    // 120 puts g* near 9%, forest-road grade, so length wins against sustained steepness.
    // Owner review 2026-08-20: 120 → 180 alongside cTurn 30 → 55 — "this forces a little more
    // turning without it being free and everywhere". g* = 1/√180 ≈ 7.5%.
    wGrade: 180,
    cCutM: 0.15,      // cut, per m of length per m of depth (linear haul term)
    // Quadratic cut term (owner 2026-08-18: "no visual difference in the mountaintop above a tunnel —
    // just carve a clean hole"): real cuttings go superlinear past ~8 m (rock walls, stabilisation),
    // and without it the solver trenched to the 20 m class boundary before conceding a portal.
    // Cut ≈ bore at ~9 m. The solver can't act on that (a bore only exists past cutMax), so
    // extendBorePortals slides each existing bore's portals out to where it holds.
    cCut2: 0.12,
    cFillM: 0.12,     // fill, per m of length per m of height
    cBoreM: 12.0,     // bore, per m (owner 2026-08-18: "too happy to tunnel" — raised 8 → 12)
    cPortal: 250,     // fixed, per bore portal (also raised — kills pop-through mini-bores)
    // Direction-change cost, per RADIAN — the hairpin dial. The corridor search is heading-free, so
    // without this a ladder of twenty micro-zigzags prices identically to two long traverses and the
    // search has no reason to prefer the buildable shape (v1's roadWTurn lesson as a physical knob).
    // Measured on the eval trio: 15 → 20/38/32 hairpins, 30 → 17/21/24, 60 → 17/15/11, with grade
    // compliance identical at all three — it trades hairpin density against sweep, nothing else.
    // Owner review 2026-08-21 (set from the live sliders): 55 -> 45.
    cTurn: 45,
    // Owner review 2026-09-07: 20 -> 25. Short bores were NOT price-sensitive — a 20 m bore under
    // 30 m of rock survived cPortal 1000 — because above cutMax there is no cut state to buy, so the
    // router was not choosing a tunnel over a cutting, it had no cutting to choose. 25 gives the
    // 25-30 m pinches an open-cutting answer instead of a portal pair as long as they are tall.
    // Rock over the tube crown at a portal: a portal needs deck ≥ tunnelBoreRadius + portalCover
    // below ground (extendBorePortals). BUG-81 item 4 (owner, 2026-11-01: "burying the portal deeper
    // in the wall like an actual road tunnel"): 2 → 6. At 2 the portal sat at the ~9 m cut = bore
    // crossover and 6 of 44 portals (4 seed windows) had the arch out of the hill, 29 under 2 m of
    // rock across its width; at 6 every portal has ≥ 2 m of real rock across the whole arch (the one
    // exception is BUG-77's mislocated span). Bores 5 % shorter, approach cuts ~4 m deeper; the deck,
    // the routes and par are untouched — the pass only re-classes stations.
    portalCover: 6,
    cutMax: 25,       // m below ground where a cut becomes a BORE — a 12–25 m trench is an open rock
                      // cutting at road grade cap, not a tunnel; at 12 the bore's 18% cap
                      // rate-limited legitimate cliff descents through deep-cut pockets
    // QUAL-27: the fill CEILING — above it there is no buildable state and the price is Infinity, so
    // the corridor must find another way. Bridges were de-scoped by the owner 2026-08-18 (real forest
    // bridges are short, same-elevation water crossings, not grade machines, and valley-spanning
    // decks raise "why is there no road down there"); their machinery is now deleted rather than
    // parked. The way back is a post-router conversion of stream/water crossings only.
    fillMax: 8,       // m above ground beyond which a deck is unbuildable
    // Vertical corner-rounding window in METRES (0 = off). The solved profile is defined at ~10 m
    // stations and lerped onto the 4 m polyline, so grade is constant within a station and changes
    // INSTANTANEOUSLY at each one — a corner every 10 m, which reads as a periodic tick through the
    // suspension however small the grade step (owner 2026-08-20: "lots of tiny microcrests and
    // troughs"). This low-passes the shipped samples so each corner becomes a short vertical curve.
    //
    // MEASURED, and the curve is not monotone — more is NOT smoother. Vertical jolt (v²·dg/ds at
    // 20 m/s, p99 over seeds 20/11): 0 m → 0.51/0.46 g · 15 m → 0.24/0.24 g · 30 m → 0.48/0.45 g.
    // Past ~2 stations the ±0.25 m displacement bound starts clipping, and clipping puts corners
    // back. 15 m ≈ 1.5 stations is the floor of that curve, which is why the slider stops at 25.
    // Crest airtime survives (strongest crest 0.31 → 0.25 g) because a real crest spans many
    // stations; the bound is half the solver's own elevation quantum, so the shipped road never
    // departs from the priced one by more than the solver could resolve in the first place.
    vSmoothM: 15,
    // FEAT-81 (owner 2026-09-08): CREST RATE keyed to the corner speed par allows there. At the
    // design speed v (par's curvature envelope with its accel/brake passes, capped at the 28 m/s
    // flat terminal speed) a crest must keep crestHold·g on the wheels — R_crest ≥ v²/(g·crestHold)
    // — and a sag may add at most sagLoad·g. 0.5 means: at par you keep half your weight; at 1.41×
    // par you are weightless; beyond that you fly. At 28 m/s that is R ≥ 160 m; at a 15 m/s
    // corner, 46 m. Applied as a re-priced post-pass on the solved profile (corridor-router.js
    // roundCrests). 0 = off = the old "crest airtime is a feature" behaviour.
    crestHold: 0.5,
    sagLoad: 1.0,
    onTol: 0.75,      // m — |deck − ground| within this counts as on-grade
    // Owner review 2026-08-21 (set from the live sliders): 0.35 -> 0.24. The ladder's relief rung
    // then solves refusals at min(0.38, 0.27), and the ceiling rung still guards the 0.38 contract.
    gMaxRoad: 0.24,   // hard vocabulary cap for surface states (the sustained ceiling is 0.40)
    gMaxBore: 0.18,   // bores are gentler by construction (FEAT-40 lineage)
    // BUG-56 C (owner, 2026-08-27): the ladder's CEILING rung = gMaxRoad + gradeTol, so it tracks
    // the cap rather than being a second free-floating number (0.14 keeps the historical 38 %).
    // Lenient on purpose — a grade failure is cheaper than a connectivity violation, and a road
    // solved at the ceiling is legal by fiat. Beyond it the edge is RE-ROUTED, then CONDEMNED.
    gradeTol: 0.14,
    // BUG-53 merge (phase 2, owner ruling 2026-08-22): "evaluate where these come within some
    // proximity of one another, then merge and share one run until they diverge again or hit a
    // node". Two runs leaving the same node CONFLICT while their centres are within mergeProxM;
    // the loser adopts the winner's course from the node out to the last conflict, then tapers
    // back onto its own. 18 m is the shared-earthworks distance — halfWidth 5 + shoulder 2.5 each
    // side + 3 m carve extra — i.e. the separation below which the two roads write their cut/fill
    // stencils into the same terrain vertices. Owner-set 2026-08-22.
    mergeProxM: 18,
    sibConeDeg: 25,        // R5: demoted-rung departure within this cone of a sibling's bearing pays extra
    wSibDepart: 3,         // R5: the surcharge, cost per metre while inside the cone near the node
    sibReachM: 120,        // R5: how far from the node the surcharge reaches
    mergePinDeclineMaxM: 80,   // R6: a pinned loser declines its merge when overlap is under this and crossing-free
    // A merged pair may swing apart and come back — that FLARE is a bulge in one road, not two
    // roads going different places, so the merge bridges it and the bulge disappears. Both bounds
    // are measured off the owner's seed-3 captures, whose flares run 35 m (1598/5875), 44 m
    // (-105/2418) and 49 m (1044/7423, which also crosses itself inside its flare — the reason no
    // separate crossing rule is needed: two polylines that meet are already in conflict). Wider or
    // longer than these and the legs are genuinely going somewhere different: the merge stops at
    // the first divergence and the flare is counted.
    mergeFlareM: 60,   // m — widest the pair may swing apart inside a merge
    mergeGapM: 200,    // m — longest flare the merge may bridge, measured along the run
    // MID-SPAN merges (legs that part at the node and only run together far out). ON since
    // BUG-55 phase 3.
    mergeMidSpan: true,
    // BUG-57: the SHOVE rung's post-deflection separation floor. A nick-crossed pair (a leg
    // that pokes across a partner and comes back) keeps BOTH connections: the longer member
    // registers deflected laterally until the pair stays this far apart over the contact —
    // above the census's 9 m tear floor, below mergeProxM. Deflection declines (fold floor,
    // transit, >30 m) fall through to the delete rung.
    // clearEdgeM (FEAT-77, owner ruling 2026-09-07): two adjacent roads keep at least this much
    // DAYLIGHT between their pavement edges, AND neither road's earthwork may reach the other. The
    // taper is not a knob of its own — it is the carve's own apron (roadFillSlope / roadCutSlope,
    // capped at carveHalfWidth + roadMaxEmbankmentToe), read from the same params the carve reads,
    // so the rule and the earthwork can never disagree (RoadSystem._v2ClearReq). A pair inside the
    // rule is a CONFLICT, and conflicts resolve through the merge planner into a T. Photo site:
    // seed 1517161527 near (-162,-458), two legs 21 m apart with 14 m of height between them.
    clearEdgeM: 12,
    // clearThroatM: inside this distance of a node the two roads SHARE, the clearance rule is not
    // owed — they leave one pad, the deck hold and the junction plane own that ground, and two legs
    // at 60° are inside 22 m of each other for the first 22 m out by geometry. There the planner
    // keeps its old proximity (mergeProxM).
    clearThroatM: 30,
    shoveClearM: 12,
    // BUG-55 pair census: an edge is a CANDIDATE conflict partner of a registering edge when its
    // node-to-node CHORD comes within this of the registering edge's ROUTE polyline. Chord-to-
    // chord was measured useless (blue-noise keeps chords >= 407 m apart while routes wander up
    // to 657 m off their chords and land 0.3 m from each other — the seed-6 (3328,-27) tear);
    // chord-to-ROUTE catches a conflict whenever the partner's own wander is under this bound,
    // measured 0-4 fresh partner routes per window at 300. A pair BOTH of whose members wander
    // beyond this is blind to the census — identically so in every window (the test is a pure fn
    // of one route + one chord), so it is a counted coverage bound, never a tear risk.
    // overlap-census reports each real conflict's best-direction chord-to-route distance so this
    // stays measurably above the max.
    censusChordM: 300,
  },

  // roadSiteCandidates: seeded candidate sites PER cell before Poisson-disk thinning. >1 breaks the
  // residual grid regularity (one-per-cell still reads as rows); 2–3 gives an organic blue-noise field.
  roadSiteCandidates: 3,
  // roadSiteMinDist: Poisson-disk minimum spacing (m) between accepted anchor sites — thins WITHIN the
  // cell grid for an even, row-free field. Keep ≈ 0.65× roadSiteSpacing. Lower = denser/closer anchors.
  roadSiteMinDist: 420,
  // roadSiteValleySnap: gradient-descend each site onto the local valley floor (like the rows anchors) so
  // roads still favour valleys. false = sites stay at their seeded jitter position (more even, less natural).
  roadSiteValleySnap: false,
  // roadGraphMargin: cells of padding around the stream band over which the Urquhart graph is computed, so
  // an interior edge's membership is independent of the stream center (window-invariance). 3 is ample for
  // blue-noise spacing; raise only if the invariance gate reports center-dependent interior edges.
  roadGraphMargin: 3,

  // roadMinTurnRadius: D0 — minimum turn radius (m) for road centerlines. _filletMinRadius inserts a
  // circular arc of this radius wherever the implied corner radius is tighter, rounding (not excising)
  // hairpin corners. Higher = wider hairpins (arms further apart); lower = tighter corners.
  // FLOOR CONSTRAINT (D0): minRadius must be ≥ roadHalfWidth + roadClearanceMargin so the ribbon's
  // inner edge (at ±roadHalfWidth from centerline) cannot fold onto itself. With roadHalfWidth=5 and
  // roadClearanceMargin=0.5, the floor is ~5.5 m. The DEFAULT 12 m is "a little wider than the road"
  // (user intent): comfortably above the fold floor (so hairpins never self-overlap) while keeping
  // switchbacks looking like switchbacks. filletMinRadius (src/road-carve.js) rounds any turn tighter
  // than this to radius ≈ minRadius via curvature-clamp relaxation, so 12 m means a radius-12 U-turn
  // at hairpins (arms separate by ~2×12 = 24 m). Much larger values flatten tight switchbacks toward
  // straight caps; the fold floor is the hard lower bound, 12 m is the smooth-but-tight default.
  // Floor enforced in src/road.js _refreshParams (Math.max clamp) and slider lower bound in debug.js.
  // Live-tunable via the "Min Turn Radius (m)" debug slider (src/debug.js Roads folder).
  roadMinTurnRadius: 15,   // m — arc-fillet min turn radius (D0); safety floor ≥ roadHalfWidth + clearance (~5.5 m). 15 m = user's "15–20 m" feel pick (2026-06-16); live-tunable via "Min Turn Radius (m)" slider.


  // ── Phase 9 Road Surface — D-04/D-05/D-07/D-08 carve params ──────────────
  // These params drive the cut-and-fill terrain carve (SURF-05) and the ribbon geometry (SURF-01).
  // Live-tunable via the Roads folder debug sliders (debug.js onRoadSurfaceChange).
  // All distances in metres, slopes as H:V ratios.

  // roadWidth: total paved ribbon width. Two driving lanes at 5 m each = 10 m default.
  // D-04 — road width drives halfWidth, crown, and camber geometry.
  roadWidth: 10,            // m — total paved width (D-04)

  // roadHalfWidth: half of roadWidth — ribbon extends ±roadHalfWidth from centerline.
  // DERIVED: keep in sync with roadWidth manually (roadHalfWidth = roadWidth / 2).
  // Stored separately to avoid repeated division in hot paths.
  roadHalfWidth: 5,         // m — half roadWidth (derived; keep in sync with roadWidth)

  // roadShoulderWidth: blend/shoulder zone width beyond the ribbon edge.
  // Within this zone the terrain blends smoothly from ribbon grade back to raw terrain.
  // 2.5 m gives a 1:2 blend fade for a standard paved shoulder width. D-05.
  roadShoulderWidth: 2.5,   // m — shoulder blend zone width beyond ribbon edge (D-05)

  // roadCutSlope: H:V ratio for the cut face (terrain higher than design grade).
  // 1.0 = 45° — moderate rocky cut slope. Range: 0.5:1 (steep) to 2:1 (gentle). D-08.
  roadCutSlope: 1.0,        // H:V ratio — cut face slope ~45° (D-08)

  // roadFillSlope: H:V ratio for the fill embankment (design grade higher than terrain).
  // 3.0 = 18.4° — standard dirt embankment slope (3 m horizontal per 1 m vertical). D-08.
  roadFillSlope: 3.0,       // H:V ratio — fill embankment slope, 3:1 dirt standard (D-08)

  // roadMaxEmbankmentToe: FEAT-10 — hard cap on how far the fill/cut embankment apron may extend
  // BEYOND the carve core (carveHalfWidth). Without it, a tall fill on a steep road ramps at its full
  // slope for tens of metres; at a tight turn the two arms' giant aprons OVERLAP and fight (different
  // target Ys) → fan-shaped terrain shards radiating from the turn. Capping the apron keeps each arm's
  // embankment within the D3 max-floor guard's reach so overlaps resolve cleanly. Trade-off: a very
  // tall fill gets a slightly steeper (never vertical) bank once its natural toe exceeds this. Live
  // slider: lower = tighter banks, fewer shards; higher = gentler banks, more overlap risk. 10 m keeps
  // the fill-support gate green (slope stays < 1.5 for the strongest fills) while killing the shards.
  roadMaxEmbankmentToe: 10, // m — max embankment apron width beyond the carve core (FEAT-10 shard cap)

  // crownHeight: height of the centerline crown above the ribbon edges (metres).
  // The crown is a parabolic cross-section: peak at centerline, tapers to 0 at ribbon edge.
  // Default 0.05 m = 5 cm (1% cross-slope on a 5 m half-width) — subtle water-shedding
  // profile that is physically meaningful without being noticeable at driving speed.
  // Exposed via debug slider (D-04). Range: 0–0.2 m.
  crownHeight: 0.05,       // m — centerline crown above ribbon edge (D-04 / A12)

  // Camber (road banking) — SATURATING superelevation model (src/road.js camberFromCurvature):
  //   camber(κ) = camberMaxAngleDeg · |κ| / (|κ| + 1/camberKneeRadiusM)   (sign from κ).
  // Replaces the old linear `camberStrength·κ` (unbounded, hard-clamped, over-banked hairpins the
  // instant gentle curves got any bank). The saturating form self-bounds at camberMaxAngleDeg and its
  // effective gain DECREASES with curvature → more bank per unit curvature on sweepers/long curves,
  // less on hairpins. Defaults hit ~4/10/15 effective "strength" at a hairpin / 50 m sweeper / long
  // curve, i.e. ~16° at R=15 m, ~11° at R=50 m, ~5.7° at R=150 m. Both exposed via debug sliders.
  camberMaxAngleDeg:  20,   // asymptotic max bank (deg) tight hairpins approach; also the effective cap
  camberKneeRadiusM:  60,   // radius (m) that gets HALF of max bank — raise to push strong banking
                            // out to gentler curves, lower to concentrate it on tight ones

  // roadCamberRate: maximum rate of camber change along the road centerline (degrees per metre).
  // D2 (plan 09-21): the camberProfile(arcS) slew-rate limiter forward-marches along the
  // CONTINUOUS canonical run, clamping |dCamber/ds| ≤ roadCamberRate (°/m). This is what
  // eases banking across tile-seam boundaries and through curvature zero-crossings — killing
  // the clamp-flip spike (bug #4). Must be ≤ MAX_DCAMBER_DEG_PER_M=2.0 (harness gate).
  // Default 1.5 °/m: eases banking smoothly; tight corners ramp up over ~4 m instead of spiking.
  roadCamberRate: 1.5,     // °/m — max camber slew rate along run arc-length (D2)

  // ── Phase 9 Road Surface — Plan 04 junction params (SURF-07 / D-12–D-15) ────
  // roadJunctionBlendLength: how far before a junction node each road's design grade
  // blends toward the shared nodeY elevation (D-14 / A8).
  // approach_Y(s) = lerp(designGradeY(s), nodeY, max(0, 1 - dist_to_node / blendLength))
  // 30 m default — enough to smooth the grade ramp without extending far into approach lanes.
  roadJunctionBlendLength: 30,  // m — grade-blend reach toward junction node (D-14 / A8)

  // ── QUAL-13: sloped junction pads ────────────────────────────────────────────
  // A ≥3-way junction pad is a PLANE, not a level disc. Its grade vector is least-squares fit
  // from the incident roads' arrival slopes (the pad "splits the difference" of what the roads
  // are already doing), clamped to roadJunctionPadMaxGrade. 0 = flat pads (pre-QUAL-13).
  roadJunctionPadMaxGrade: 0.07,   // rise/run — max pad plane grade (~7%, drivable intersection)
  // The pad's elevation may shift from the mean approach-Y toward the terrain median over the pad
  // disc (L1 fit) by at most this many metres — shrinks uphill cut walls without letting the pad
  // chase a gully/ridge far from every approach road. 0 = off (elevation = mean approach Y).
  // FEAT-82 (owner 2026-09-08): 3.0 → 0. The owner's diagnosis — "the pad resembles the road
  // surface being painted onto the terrain … you drop 50 cm off the road into the intersection and
  // climb back out" — measured: at 6 of 15 three-leg nodes on seeds 6/7 every leg agreed with its
  // siblings and every one was bent by exactly 3.00 m (this cap) onto a plane the terrain median
  // had pulled off the roads' consensus height. The node height already comes from the terrain
  // neighbourhood (_v2NodeHeight) when the roads are solved, so the bias double-counted the ground
  // and left the roads to absorb it in a 30 m ramp. 0 = the pad plane passes through the roads'
  // shared node height; the terrain is carved to the roads, not the roads bent to the terrain.
  roadJunctionPadTerrainBias: 0.0, // m — cap on terrain-seeking pad elevation shift (0 = off)
  // Adaptive approach-blend reach: when a run's own graded endpoint sits far above/below the pad
  // plane, easing it over the fixed roadJunctionBlendLength would create a 60–130% artificial
  // grade spike (the QUAL-13 junction grade artifact). The grade blend stretches so the
  // correction itself never exceeds this grade (camber blend keeps the fixed reach).
  roadJunctionBlendMaxGrade: 0.12, // rise/run — max artificial grade the junction blend may add

  // FEAT-10: roadJoinWeldLength — how far from a run's endpoints the ribbon cross-section tangent
  // blends toward the mitre (bisector) of the two built tangents at a DEGREE-2 join, so both runs build
  // the SAME endpoint cross-section and their ribbon edges line up (seals the outside-of-bend wedge at
  // run joins). m. 0 = off (endpoint tangent = local last-segment direction, the un-sealed default).
  roadJoinWeldLength: 6,

  // roadFilletRadius: junction pad corner fillet radius (QUAL-11). The tangent arc joining two
  // adjacent legs' facing ribbon-edge lines — how rounded the pad corners are. Shrunk automatically
  // where a corner is too tight to fit (and ×0.5 once more if the boundary self-intersects).
  roadFilletRadius: 5,          // m — junction pad corner fillet radius (QUAL-11)


  // ── Phase 9 Plan 05 — Cliff Shading (D-11) ────────────────────────────────
  // roadCliffSlopeLo: slope threshold where cliff color begins to blend in.
  // slope = 1 - vertexNormal.y. At slope=0.3 (~17° from vertical) cliff grey starts mixing.
  roadCliffSlopeLo: 0.3,       // [-] slope lower threshold for cliff blend onset (D-11 / A10)

  // roadCliffSlopeHi: slope threshold where terrain is fully cliff-colored.
  // At slope=0.6 (~54° from vertical) terrain reads fully as weathered cliff rock.
  roadCliffSlopeHi: 0.6,       // [-] slope upper threshold for full cliff color (D-11 / A10)

  // BUG-74 (cut): inside a road's carve zone, rock (the ballast bench + cut face) is keyed on
  // excavation depth through a fade CENTRED on the cut/fill crossover — half rock where the
  // grade meets the raw hill, full rock this many metres into it, shoulder dirt this many metres
  // up on fill. Replaces the sign test that drew a hard tan-vs-rock line along the flat bench.
  roadCutRockFade: 2.0,        // m — half-width of the rock↔dirt fade, in metres of cut/fill depth
  roadFillRockBury: 2.5,       // m — BUG-74: fill this thick buries the natural rock; thinner, the tallest fragments show

  // ── Phase 9 Plan 06 — Pothole / Crack Micro-Noise (SURF-06 / D-03) ──────────
  // potholeEnabled: master toggle. When false, potholeNoise always returns 0 and the
  // road surface is perfectly smooth (crown + camber only). Allows A/B comparison.
  // SURF-06 (stretch goal). D-03 severity tied to per-stretch roadQuality hook.
  potholeEnabled: true,         // bool — master on/off for pothole perturbation (D-03 / SURF-06)

  // potholeAmplitude: maximum signed Y perturbation at roadQuality=0 (low quality).
  // ~4 cm is felt as a light jolt at walking pace; imperceptible at highway speed.
  // Range: 0–0.1 m. Exposed as a debug slider in the Roads folder.
  potholeAmplitude: 0.04,       // m — peak perturbation depth at lowest quality (D-03 / SURF-06)

  // potholeFrequency: spatial frequency of the noise lattice (bumps per metre).
  // 0.3/m = one lattice cell per ~3.3 m → realistic pothole spacing on rural roads.
  // Range: 0.1–1.0/m. Higher = more frequent, smaller bumps.
  potholeFrequency: 0.3,        // /m — noise lattice frequency (D-03 / SURF-06)

  // ── Phase 9 Plan 10 — Decal Ribbon Depth-Bias + Edge Skirts ──────────────────
  // roadSkirtDepth: vertical distance the edge apron drops below the ribbon edge vertex.
  // 0.4 m ensures the skirt face extends below the terrain surface when the road
  // sits above the surrounding ground, closing the see-through gap at ribbon edges.
  // Range: 0–1.5 m. Exposed as a Road Surface debug slider.
  roadSkirtDepth: 0.4,          // m — vertical apron depth below ribbon edge (Plan 09-10)

  // roadPolygonOffsetFactor: WebGL polygon-offset factor applied to the ribbon material.
  // Negative value pulls the ribbon toward the camera in depth, ensuring it renders
  // over coplanar terrain without z-fighting. Paired with roadPolygonOffsetUnits.
  // Range: -4–0. Exposed as a Road Surface debug slider (live material update, no rebuild).
  roadPolygonOffsetFactor: -1,  // [-] polygon-offset factor (negative = toward camera) (Plan 09-10)

  // roadPolygonOffsetUnits: WebGL polygon-offset units bias paired with the factor.
  // Negative units further bias the ribbon toward the camera. Together with a negative
  // factor the ribbon reliably wins depth over terrain at all viewing angles.
  // Range: -8–0. Exposed as a Road Surface debug slider (live material update, no rebuild).
  roadPolygonOffsetUnits: -1,   // [-] polygon-offset units bias (Plan 09-10)

  // ── Phase 9 Plan 11 + Plan 22 — Terrain Carve (SURF-04 / SURF-05 / D3) ────
  // roadClearanceMargin: the terrain-mesh carve target sits this many metres BELOW the
  // ribbon surface so the terrain can never poke through the decal ribbon + skirt.
  // D3 (plan 09-22): carve trough tilts WITH the ribbon (crown + camber), so clearance
  // is now uniform on banked turns — inside-edge clip and outside-edge gap are eliminated.
  // Also the ROAD-EDGE DROPOFF height: physics rides the road on-ribbon and drops to the carved dirt
  // (this far below) off the ribbon edge, so clipping the edge is punishing (BUG-15). 0.15 m = a
  // gentle edge that settles the car on shoulder↔road transitions (was 0.25 m — a taller, jolting lip)
  // while still keeping enough dropoff that the decal never clips terrain on banked turns.
  // Range: 0–1.5 m. Exposed as a Road Surface debug slider ("Clearance Margin (m)").
  roadClearanceMargin: 0.15,    // m — terrain (and physics shoulder) sits this far BELOW the ribbon (Plan 09-11 / D3)

  // roadCarveExtraWidth: extra lateral width beyond roadHalfWidth + roadShoulderWidth
  // that the terrain carve footprint covers. Ensures the carved depression is wider than
  // the ribbon + its edge skirts so the skirt apron always sits on carved-down terrain.
  // Default 3 m; increase if skirt edges are still sitting above terrain.
  // D3 COUPLING (plan 09-22): the effective carve footprint is bounded to min(halfWidth +
  // carveExtraWidth, roadMinTurnRadius). Adjacent switchback arms separate by ~2*minRadius
  // (D0), so the footprint cap ensures each arm's trough stays within its ½ of the gap.
  // To widen the footprint further, widen roadMinTurnRadius alongside carveExtraWidth.
  // Range: 0–8 m. Exposed as a Road Surface debug slider.
  roadCarveExtraWidth: 3.0,     // m — extra carve footprint beyond ribbon + shoulder (Plan 09-11 / D3)

  // roadTileKeepMargin: D5 ring hysteresis (plan 09-20).
  // Ribbon tiles are KEPT for this many extra tiles beyond the terrain active ring before
  // being disposed. When crossing a tile edge, the terrain ring shrinks by one tile on one
  // side and expands on the other; without hysteresis the ribbon tile that just left the
  // ring is disposed and immediately re-enqueued → visible thrash (bug #2).
  // A margin of 1 tile means keep-radius = build-radius + 1, so the departing tile is held
  // for ~1 extra frame-cycle before disposal. Units: tiles. Range: 0–3.
  roadTileKeepMargin: 1,        // tiles — keep-radius = build-radius + this margin (D5 / 09-20)

  // ── Phase 9 Plan 24 — Dirt-colour edge skirts (SURF-05 / D-08) ───────────────
  // roadDirtColor: hex colour applied to the ribbon's downward edge aprons (skirt verts).
  // Visually distinguishes the engineered dirt shoulder from the paved asphalt surface.
  // Muted brown (~0x6b5a3e) matches exposed earth/gravel typical of rural road construction.
  // D-01 discipline: procedural vertex colour only — no texture or image asset.
  // SURF-05: cut/fill shoulders read as dirt, not asphalt.
  // D-08: material intent — shoulder face is unpaved earth.
  // Units: hex RGB int (0xRRGGBB). Exposed as a colour picker in the Road Surface folder.
  roadDirtColor: 0x6b5a3e,     // hex RGB — dirt-brown skirt vertex colour (SURF-05 / D-08 / Plan 09-24)

  // ── Wheel dust trails (src/dust.js — visual polish) ──────────────────────────
  // Stylized sprite puffs kicked up behind the wheels, tinted to the dirt we drive on.
  // dustEnabled: master toggle. dustColor: puff tint — a light warm tan that, decoded
  // from sRGB, lands near the terrain general-ground colour (terrain warm-brown
  // 0.72/0.60/0.47 linear) so airborne dust reads as the same earth, a touch lighter.
  // dustAmount: density multiplier (0 = off-ish, 1 = default, >1 = heavier). Units: hex / scalar.
  dustEnabled: true,
  dustColor: 0xc9b79a,         // hex RGB — dust puff tint (dirt we're driving on)
  dustAmount: 1.0,             // [-] emission density multiplier
  // dustPavedFactor: how much dust survives on the paved asphalt ribbon (vs full dirt dust
  // off-road). Tyres on tarmac barely scuff dust, so this is low; it ramps smoothly up to 1
  // across the ribbon edge into the dirt shoulder. 0 = none on asphalt, 1 = same as dirt.
  dustPavedFactor: 0.1,        // [-] on-asphalt dust multiplier

  // ── Tire smoke (src/smoke.js — visual polish) ─────────────────────────────────
  // Grey burnout/wheelspin smoke, structurally reused from dust.js's puff pool but with its
  // own emission model: quantity needs slip velocity AND normal force together (a loaded,
  // slipping tyre), not either alone — see smoke.js header. BUG-38: it also fades OFF the paved
  // ribbon — the inverse of dust — down to smokeOffRoadFloor rather than to zero.
  smokeEnabled: true,
  smokeColor: 0xcfcfcf,        // hex RGB — light grey smoke tint
  smokeAmount: 1.0,            // [-] emission density multiplier
  smokeOffRoadFloor: 0.15,     // BUG-38 — [-] emission multiplier off the paved ribbon (1 = on it).
                               // 0 kills dirt burnouts entirely; 0.15 leaves the thin haze real
                               // rubber gives on dirt while letting dirt-spray.js carry that surface.

  // ── Dirt spray (src/dirt-spray.js — visual polish) ────────────────────────────
  // The loose-surface counterpart to tire smoke: a slipping tyre on dirt throws a dense stream of
  // dark clods backwards out of the contact patch, and those clods shed slow, draggy dust motes
  // that hang in the air. Gated by combined contact-patch slip (vLong/vLat) AND the loose-surface
  // factor, so it is effectively absent on the paved ribbon (where smoke takes over instead).
  // dirtSprayColor: base tint — clods darken it, floaters lighten it. Defaults to dustColor when
  // unset so the palettes stay in family.
  dirtSprayEnabled: true,
  dirtSprayAmount: 1.0,        // [-] emission density multiplier
  dirtSprayColor: 0x8a7350,    // hex RGB — thrown-earth tint (between dustColor and roadDirtColor)

  // ── FEAT-05 — Alpine terrain look (procedural biome colour + fbm detail) ─────
  // Palette (hex RGB; decoded as LINEAR /255 in terrain.js _writeChunkVertexColors — these
  // ARE the linear vertex-colour values, NOT sRGB, so a colour picker round-trips exactly).
  // Tuned for high-altitude Eastern Sierra / Lone Pine: granite-grey rock, decomposed-granite
  // soil, muted sage-meadow green. Replaces the old desert warm-brown palette.
  terrainRockColor:  0x58534b, // owner 2026-11-28, was 0x59544f. warm granite grey (owner 2026-09-28; was 0x5a5b5e) — steep faces AND high (above-treeline) terrain. Was 0x72604b, a
                               // warm BROWN despite this comment: the source of "brown dirt turning into brown
                               // rocks" (owner 2026-09-25) once the shader painted rock by the share it wins.
  terrainDirtColor:  0xc26b24, // owner 2026-11-28, was 0x7c6346. alpine soil/decomposed-granite — moderate slopes (the "general" mid); owner 2026-09-28 (was 0x69481b)
  terrainGrassColor: 0xbfc219, // owner 2026-11-28, was 0x426917. muted sage — FERTILE/forest flats (above the basin floors; trees go here)
  terrainMeadowColor: 0x034502, // owner 2026-11-28, was 0x1c270c. lush green — MEADOW basins (local lows where water collects)
  terrainCutoutColor: 0x757066,
  terrainFillColor:   0x6b5740, // dirt fill embankment / road foundation

  // Biome split (slope + altitude). slope = 1 - vertexNormal.y. Altitude = raw terrain world Y.
  terrainGrassSlopeMax: 0.16,  // [-] above this slope, no grass (too steep to hold meadow)
  terrainTreelineLo:    60,    // m — below this altitude grass is full; rock-alt term is 0
  terrainTreelineHi:    200,   // m — above this altitude terrain trends to bare granite (treeline)

  // Meadow (relative elevation). rel = rawHeight - localMean(radius). Negative = local basin
  // where water collects → lush meadow; rel ≈ 0 (flat bench) → fertile/forest green.
  terrainRelRadius:    40,     // m — neighbourhood radius for the local-mean low-pass (valley scale)
  terrainMeadowRelLo:  -12,    // m — rel at/below this (deep basin) reads full meadow
  terrainMeadowRelHi:  -2,     // m — rel at/above this (flat bench) reads fertile, not meadow
  // FEAT-84 knolls: ground standing this far ABOVE its neighbourhood picks up rock share (the
  // fragment texture pokes through the grass on local maxima). Capped by terrainKnollRock so the
  // vertex stays a mix and the height contest decides texel by texel.
  terrainKnollRelLo:    1.5,   // m — rel where the knoll rock begins
  terrainKnollRelHi:    6,     // m — rel where it reaches terrainKnollRock
  terrainKnollRock:     0.55,  // [-] max rock share a knoll adds (0 = off)

  // Procedural fbm detail (shared shader in terrain-detail.js — terrain + road shoulder).
  // terrainDetailScale is the master multiplier AND a perf kill-switch: 0 disables the
  // per-pixel noise entirely (escape hatch for weak GPUs — PERF-05 coordination).
  terrainDetailScale:    1.0,  // [-] master 0..1 (0 = no fbm mottle/bump at all)
  terrainNoiseScale:     0.3,  // 1/m — fbm spatial frequency (~3.3 m period; 0.15 → 0.3, owner 2026-09-25)
  terrainMottleStrength: 0.6,  // [-] albedo mottle depth (multiplies biome colour) — 0.22 → 0.6, owner 2026-09-25 ("how it makes the rocks and dirt look")
  terrainBumpStrength:   0.7,  // [-] normal-perturbation strength on rocky/high terrain
  roadShoulderBump:      0.5,  // [-] gravel bump strength on the dirt road shoulder only

  // FEAT-84: per-zone surface detail maps (terrain-texture.js — procedural grass / dirt / rock,
  // blended by the vertex biome weights, height-weighted at the interfaces). All behind the
  // terrainDetailScale kill-switch. Tile sizes are metres per texture repeat.
  // QUAL-32 sun shine. Phong specular colour (grey level) + shininess. Terrain is matte: soil and
  // rock in this style have no sheen, and a low sun over the relief normals painted a broad band
  // across every dirt skirt. The road keeps a faint asphalt sheen. Slider: Terrain Look → Sun shine.
  terrainSpecular:      0x000000,
  terrainShininess:     4,
  roadSpecular:         0x0a0a0a,
  roadShininess:        20,
  terrainTexEnabled:    true,  // A/B lever: false = the FEAT-05 flat look (no taps, no blend, no splotches)
  terrainTexNormal:     0.8,   // [-] strength of the per-zone normal (relief) maps (0 = off)
  // Albedo (colour) modulation per zone. Owner 2026-09-25: ON for rock (and always on engineered
  // cut/fill faces), OFF for grass and dirt — on the soft zones it read as gravel wallpaper
  // against the flat palette; relief alone carries them.
  terrainTexAlbedoGrass: 0,
  terrainTexAlbedoDirt:  0,
  terrainTexAlbedoRock:  0.55,
  // Rock coverage curve: a vertex with rock share s shows rock on s^γ of the tile, tallest
  // fragments first (owner 2026-09-25: "taper the sparsity, not the strength"). 1 = linear.
  // 2026-09-28: the shader now ranks texels by a TRUE quantile (terrain-texture.js _rankOf), so
  // s^γ is the fraction of the tile it says. With the old min–max height the effective curve was a
  // cliff (0.4 % at s 0.5, 13 % at 0.7, 60 % at 0.8); γ 6 reproduces the approved look
  // (1.6 / 12 / 26 %) without the cliff, and makes the floor and pebble dials below mean something.
  terrainRockSparsity:  6.0,   // γ — 1 = linear; higher = sparser at the soft end
  terrainDirtRockFloor: 0.03,  // fraction of the tile the ROCK MAP may cover on pure dirt (a basin's rim); grass gets none.
                               // Owner 2026-09-28: dirt always has a few plates poking through, in patches (the shader
                               // modulates this floor by the biome-dither field, 0–2×); the rock share amplifies from
                               // there via s^γ. Now an honest 3 %; the grey pebbles below carry most of the baseline.
  // A pebble is a rock and rocks are grey (owner 2026-09-25): this share of the dirt map's own
  // pebbles (tallest first) takes the rock colour on pure dirt; all of them by rock share ~1/3.
  terrainDirtPebbleGrey: 0.35,
  // THE key for "rock with foliage underneath": wherever rock is present, the ground between
  // the rocks — on grass, on dirt, and in the rock zone's own joints — pulls toward this colour
  // (owner 2026-09-25: one base key for every biome, not the albedo). Live uniform, no re-bake.
  terrainRockGapGreen:  0x57602f,  // owner 2026-11-28 (was 0x2d372a)
  terrainUnderRockGreen: 0.8,  // [-] how far the ground between rocks goes to the key (0 = off)
  // Biome dither (owner 2026-09-27: "the clearly defined thresholds bother me"): the rock share
  // is perturbed per texel by a ~8 m + ~2 m noise field before the coverage rule, weighted by
  // s·(1−s), so a dirt↔rock boundary is a wide ragged band, not a line. Pure ends stay pure.
  terrainBiomeDither:     0.5,  // [-] amplitude (0 = the raw ramp) — owner 2026-09-27
  terrainBiomeDitherFreq: 0.3,  // 1/m — coarse octave (~3 m); a fine one rides at 3.7× — owner 2026-09-27
  // …only on low-inclination rock (owner 2026-09-25: steep faces slide, nothing grows in the
  // joints): the joint green fades to bare grey as slope (1 − normal.y) passes Lo → Hi.
  // Engineered cut faces keep their stripes.
  terrainRockGreenSlopeLo: 0.25,
  terrainRockGreenSlopeHi: 0.5, // the foliage green between the rock fragments (the dark stripes in the joints) — darker/richer, owner 2026-09-25
  terrainTexBlendDepth: 0.22,  // [-] interface softness: 0 = hard height contest, 1 = plain crossfade
  terrainTexTileGrass:  2.0,   // m — tuft field repeat (1.6 was unreadable a few metres from the truck)
  terrainTexTileDirt:   2.4,   // m — clod/pebble field repeat
  terrainTexTileRock:   8.0,   // m — fractured-plate field repeat (~1.5–2 m plates; 5 m read as cobbles)
  // Owner 2026-09-24: the green under the dirt should be more vibrant on FLAT dirt (fine on the
  // hills). Extra green saturation in the dirt hollows, scaled by flatness (0 = off).
};
