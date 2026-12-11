# QUAL-41 — physics slice (PHYS-NN)

I covered the physics slice and checked it as physics: units, signs, frames of reference, energy from nowhere, the point
of application, and timestep dependence.

**What I read, at what depth:**
- **Line by line:** src/physics.js, suspension.js, tire.js, tire-contact.js, drivetrain.js, abs.js, traction.js,
  clutch-assist.js, park-brake.js, vehicle.js, vehicle-state.js, alignment.js, autopilot.js and auto-drive.js.
  - In physics.js that covered: the BUG-99 rock proxy and its ground and yield solves, rock grip (FEAT-158), the Newton ω
    solve and its brake clamp, the body copy (BUG-140), the sidewall cap, rolling resistance and aero drag.
- **The mesh sync only** in vehicle-model.js.
- **Partially** physics-engine.js: the step, split passes, force replay, contactSphere and the shape spans. Without the
  vendor source I could not check where Box3D puts its manifold anchors.
- **The filter and formula code** of camera.js, camera-boom.js, camera-orbit.js, pad-rumble.js, exhaust-ir.js, dyno.js
  and the *-audio.js files.
- **Params and units** in data/ranger.js, engines.js, transmissions.js and parts.js.

**Repros.** I ran four headless node repros from the scratchpad, one at a time under `nice -n 19`:
- The real `stepPhysics` with an instrumented copy of physics.js.
- The two autopilot repros.
- The pad-arc kinematic check.

Three findings are proven. The pad-arc lead did not reproduce, so it sits under "Checked and fine".

**Feel.** Every fix sketch below changes game feel. I propose no retunes, only corrections of the bookkeeping.

### PHYS-01: The rock proxy's displacement advances once per tire push, not once per substep, when two wheels touch one debris body
- severity: wrong result a player sees. This is a feel issue: the force a straddled piece of debris puts into the tires
  is wrong. It needs ONE debris body under two wheels in the same substep, for example a pole or board across both
  front tires. The FEAT-154 road barrier is the in-game candidate. How often that happens in a run was not measured.
- where:
  - src/physics.js:859-860, the `p.D += p.dv·dts` and `p.Th += p.dw·dts` lines inside `h.onForce`.
  - It is called from src/suspension.js:695, once per contact, per corner, per substep.
  - The proxy is shared per body (src/physics.js:767, `proxies.get(h.body)`).
  - The result is read at src/physics.js:841, the gap `h.depth − ahead + u·t + (D + Th×r)·n`.
- what happens:
  - **What D is for.** The BUG-99 proxy tracks how far the debris body has moved inside the 1/60 s step, so the
    next substep's gap sees the rock where it now is. That displacement is D, plus a small rotation Th. Its exact
    value is ∫dv dt over the substeps already elapsed.
  - **The bug.** The code adds `dv·sdt` each time a wheel pushes on the body. With one wheel that is one push per
    substep, which is correct. With two wheels on the same body, each substep adds `2·dv·sdt`.
  - **Effect.** The gap the next wheel sees is out by the extra `dv·sdt` along the normal. Over the 4 substeps that
    reaches tens of millimetres. The struts and tires read that as penetration that is not there, or a gap that is
    not there, so the contact force spikes or drops.
- evidence:
  - **Method.** I logged, at every debris gap evaluation, the displacement along n that the code used (nCode) against
    the integral of the proxy's own dv over the elapsed substeps (nTrue).
  - **Setup.** Shipped `stepPhysics`, flat ground. A 2.0 m × 0.12 m pole, centred across the path, so both front
    tires meet it.
  - **Command.** Instrumented copy:
    `nice -n 19 node /private/tmp/claude-501/s/776535502374/scratchpad/qual41-physics/tree/repro-proxy.mjs log <v> <kg>`.
    ```
    log  6 m/s, 10 kg: substeps with >1 push on the same body: 27; off by > 2 mm: 47 of 185; worst −31.9 mm (code −48.0, true −16.2)
    log 10 m/s, 120 kg: substeps with >1 push: 47; off by > 2 mm: 42 of 156; worst −27.4 mm (code −49.0, true −21.7)
    log 15 m/s, 30 kg: substeps with >1 push: 13; off by > 2 mm: 29 of 211; worst −88.0 mm (code −159.6, true −71.6)
    ```
  - **Controls.** Single-wheel hits come out exact: 0.0 mm worst error. That covers the pole off-centre, the
    debris-coupling barrel at 8 and 15 m/s, and a 0.2 m rock at 5, 12 and 20 m/s.
  - **Outcome A/B.** Same pole, shipped tree against a copy that integrates D once per elapsed substep.
    Command: `node outcome.mjs <v> <kg>` in the `orig/` and `fix/` folders next to it.
    ```
    15 m/s, 30 kg  shipped: peak tire Fz 30.8 kN, road-rim residual 37.2 kN, end speed 11.66 m/s
                   per-substep D: peak tire Fz 50.4 kN, road-rim residual 90.3 kN, end speed 12.63 m/s
    10 m/s, 80 kg  shipped: peak tire Fz 23.7 kN, end speed 5.72 m/s
                   per-substep D: peak tire Fz 19.5 kN, end speed 7.42 m/s
    ```
    The hit's outcome moves by kilonewtons and by 1–2 m/s of the truck's exit speed.
- fix sketch:
  - **Derivation.** D(t) = Σ over elapsed substeps of dv_k·sdt, a function of time and not of push count. So
    integrate D and Th once per substep: advance them to the substep time `t` (already computed at physics.js:802)
    at the top of the gap evaluation, carrying a `tInt` on the proxy. Then drop the per-push increment at 859-860.
  - **Feel.** This changes feel: tire loads and exit speed over straddled debris.
  - **No change for one wheel.** Single-wheel hits are bit-identical, as the controls show.
- decisions: DEC-076, DEC-400, DEC-405, DEC-491 (debris). None governs the proxy integration. There is no record for
  BUG-99 or FEAT-158.

### PHYS-02: The autopilot's reaction buffer replays the decision made before a re-seat (`seen` survives reset)
- severity: wrong result only tests/tools see. The bench (PERF-40) and the debug panel's Driving AI see it, and it
  becomes player-visible once FEAT-386 grows into AI cars.
- where:
  - The buffer is declared at src/autopilot.js:282 (`const seen = []`) and used at 564-567.
  - `reset()` never empties it. Nothing that calls reset() does either: `locate` (402), `resume` (404-410), or the
    turn, reverse and rejoin state changes.
- what happens:
  - **What the buffer does.** A driver with `react > 0` acts on the decision it made `react` seconds ago. That is
    0.08 s for 'normal' and 0.4 s for 'bad'.
  - **The bug.** After a re-seat or teleport (`resume()` when stuck, as auto-drive.js and the bench do) or a
    `locate()`, the buffer still holds decisions from the old position. For the first `react` seconds at the new seat,
    the driver steers and targets speed for the place it just left.
- evidence:
  - **Command.** `nice -n 19 node /private/tmp/claude-501/s/776535502374/scratchpad/qual41-physics/seen.mjs`.
  - **Setup.** The self-check ring road, skill 'bad', disposition 'careful'. The truck is jammed 60° off the road
    until the autopilot reports 'stuck', then `resume(40)`. A fresh autopilot is placed at the same seat for comparison.
    ```
    after 13.3 s: trouble 'stuck'
    t+0.00 s  re-seated driver steer 0.508 vT 3.00  |  fresh driver steer -0.422 vT 18.37
    t+0.30 s  re-seated driver steer 0.508 vT 3.00  |  fresh driver steer -0.422 vT 18.37
    t+0.40 s  re-seated driver steer -0.410 vT 18.37  |  fresh driver steer -0.422 vT 18.37
    ```
  - **Result.** For 0.4 s the re-seated driver holds full opposite lock (0.508 against −0.422 rad) and a 3 m/s target
    on a straight that wants 18 m/s.
- fix sketch: `seen.length = 0` inside `reset()`. A reaction delay is "the driver's past at this seat", so it starts
  empty when the seat is new. This touches the autopilot only, not the player's car, and it never changes the
  steady-state driving.
- decisions: DEC-678 (FEAT-386 / BUG-323), DEC-428, DEC-563, DEC-084. None conflicts.

### PHYS-03: The autopilot driver's random stream is the route's random stream
- severity: latent. The driver's "randomness" is correlated with the route's junction picks, so the seeded profiles
  are not independent of the route.
- where:
  - src/auto-drive.js:43-51. The route rng is an LCG on `st`, and `createAutopilot({…, seed: st})` gets its state
    after makeRoute's draws.
  - src/autopilot.js:270-273 runs the SAME LCG from that seed: `let rs = seed`, and the salt is drawn from it.
  - The route keeps drawing from its own copy of `st` in `extend()`, at src/autopilot.js:215 and 225.
- what happens:
  - **The bug.** Both generators start from the same state with the same recurrence, so they emit the same numbers.
    The driver's draw k equals the route's next draw k: the judge salt (273), the wander noise (563) and the
    junction choices.
  - **Result.** A 'bad' driver's misjudge salt is the number that picks the route's next junction exit, so two
    supposedly independent random axes of the bench move together.
- evidence:
  - **Command.** `nice -n 19 node /private/tmp/claude-501/s/776535502374/scratchpad/qual41-physics/seed.mjs`.
    It uses the exact recurrence and hand-off from the two files.
    ```
    driver draws  0.543156 0.634904 0.910030 0.112462 0.495889
    route draws   0.543156 0.634904 0.910030 0.112462 0.495889
    identical: true
    ```
- fix sketch: hand the autopilot a seed derived from, not equal to, the route state. One option is `seed: rng() * 2**32
  ^ 0x85ebca6b`. Another is to scramble `rs` once in createAutopilot (one round of an integer hash). Both decorrelate
  the streams. This changes which numbers a given seed's driver draws, so a recorded bench seed's driver behaves
  differently afterwards. It does not touch the player's car.
- decisions: DEC-678, DEC-084, DEC-428, DEC-563. None pins the driver seed.

## Checked and fine
- Tire force signs and frames (Pacejka Fx/Fy in the wheel frame, rotated by steer, applied at the contact point): correct.
- Wheel ω: the implicit Newton solve, its fallback and the brake clamp (no sign flip through zero): correct. Brake torque front/rear 1430/495 N·m is consistent with data.
- Camber thrust and toe signs (alignment.js), and the mesh sync using the same camberLean/toeOffset: consistent.
- Ackermann (vehicle.js), the speed steer envelope maxSteer/(1+v/15), and the frontAxleTravel quaternion columns: correct.
- ABS decel sensor `dv/dt·fwd + 9.81·fwd.y`: correct specific force along the body axis (cancels grade).
- Traction control, throttle assist, clutch assist, park brake: no wrong sign or unit found.
- Drivetrain:
  - The automatic's quasi-static converter: fine.
  - The Newton-projected shift schedule: fine.
  - The manual's engine ω, analog clutch and lock on disc crossing (momentum conserved): fine.
  - The open, LSD, clutch and locked diff splits: fine.
  - Engine-off drag, and FMEP in kPa in engines.js: fine.
- Suspension:
  - The hub ODE (explicit spring and damper, implicit stop and tire damper): fine.
  - The four substeps: fine.
- Suspension ARB: the comment "positive arbForce = pushes hub away from body" reads opposite to the ODE sign, but the
  applied force is the correct anti-roll direction (comment only).
- computeStaticEquilibrium ignores stowedKg/fittedKg, but it only seeds the start pose. The dynamics use the summed
  mass (suspension.js:461, physics.js syncChassisMass).
- Rolling resistance deadband 0.05 m/s against a per-step Δv of about 0.0025 m/s: no limit cycle. Aero drag is
  horizontal at the CG: intentional and consistent.
- Body copy inside the step (BUG-140) with `_bodyOther`: no double counting.
- Step 3e NaN guard, and the wheel hard-core impulse split: fine.
- Engine split-pass replay: it replays forces, not impulses, which is correct. Per-engine rim WeakMap and stage params
  are separate.
- proxyYield calls proxyGround, which reuses the jn/jt/sr scratch arrays: each call refills them first, so this is safe.
- Rock proxy with ONE wheel on a body: the displacement is exact to 0.0 mm (PHYS-01 control).
- tire-contact.js tilt blend and the sidewall cap point (BUG-176): fine.
- tire.js gripLoad, optimalSlipAngle and turnForceStick: fine. The curve cache key covers the shape params.
- cornerMassInertia (parts.js): I = κ²·m·r² + the wheel remainder scaled by mass; the stock pair returns null, so
  the stock truck is bit-identical.
- Autopilot padArc (BUG-323): tangent points, centre side, sweep direction and the Cramer solve are correct.
- Autopilot minimum arc radius against the driver's real turning circle:
  - Arcs as tight as R = 6 m are chosen (minR 5).
  - The driver's reachable circle is about 6.1–6.4 m, from the steer envelope and the 3 m/s floor.
  - Kinematic repro (scratchpad arc.mjs): tightest circle actually driven 6.38 m, 0.00 m off deck on 146° pads.
  - Not proven wrong, because the 1 m deck margin absorbs it.
- Autopilot memo key `round(4x)·1e6 + round(4z)`: it only collides beyond |z| ≈ 125 km. aPedal = 2(Tf+Tr)/(r·m) is
  correct.
- camera.js: its exponential lags are frame-rate independent (`exp(−k·dt)`).
- camera-orbit: the trail's exact discrete step b = (1−a)/(k·dt) is correct.
- camera-boom: the ease is correct.
- pad-rumble: the high-pass filter is a correct one-pole.
- exhaust-ir.js: the shelf δ + G(δ − LP), the quarter-wave modes, the 0.6r end correction, the πf/Q decay and the
  tunnel RT60 are correct.
- Engine audio f0 = rpm/60 · cyl/2: correct for a four-stroke.
- dyno.js, vehicle-state.js: fine.
- data/ranger.js, transmissions.js: consistent units (wheelbase 2.85 m, track 1.43 m, tire stiffness 100 kN, relaxation L 0.135 m).

## Known (already ticketed)
- known: BUG-308. A missed shift 0.1 s after a resume (drivetrain.js stepManual plus the resume input path). It was not
  re-traced here.
- known: BUG-301 (the chase camera lost its float), BUG-304 (reverse whine too loud), BUG-305 (gas pump motor too
  loud), BUG-302 (the homestead plays auto-shop sounds) and BUG-303 (heartbeat synth). These are audio and camera
  tuning or wiring, not formula errors, and I did not re-trace them.
