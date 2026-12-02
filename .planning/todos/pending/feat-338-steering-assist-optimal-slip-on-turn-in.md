---
id: FEAT-338
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: FEAT-125, FEAT-159, DEC-489, src/vehicle.js, src/tire.js, src/gamepad.js, src/traction.js
---
lane: unplaced

# FEAT-338: Steering assist: cap turn-in at the peak-grip slip angle, full lock when catching a slide

## Next steps
Owner approved both on 2026-12-02 (DEC-596): the oversteer assist at half strength and the stick-to-turning-force map. Land `land/feat-338-steering-assist` (branch, not on main yet); then the ticket can close.
What the owner drove (round two, DEC-585) on m4air:3892:
(1) oversteer assist: a slide caught in one swing, no tank slapper, but the slide now grows deeper before it is caught
(30 m/s: 46° of body slip instead of 25°); (2) steering assist: the stick is now even steps of turning force, so the
first half of the stick is gentle (half stick = 3.8° of front slip, ≈ 0.42 g at 15 m/s) and the last tenth swings the
front from 9.7° to the peak 17.3°; (3) centre softening only shows, and only acts, with the steering assist off. Then land.

## Summary
Owner: "We should revise the steering assist so that on turn in it chooses the optimal angle before understeer starts
occurring. However, when you're catching a slide it needs to allow you to go to full lock. The intention would be that
this is for more novice driving game players who are not used to an analog stick unlocking the full range of motion of
the steering." Reference: BeamNG.drive. Research and the proposal are below; nothing is built yet.

## Description

### 1. What BeamNG.drive actually does
BeamNG's vehicle input code (`lua/vehicle/input.lua`) ships as readable Lua with the game, so community copies of it
exist. **Fact** = BeamNG's own patch notes. **Code** = read from a community copy of input.lua (a fork, so treat details
as likely, not certain). **Forum** = player posts.

- **Fact (v0.26 notes, Sep 2022):** added an *Understeer Assistant* "which limits excessive steering input in order to
  maximize cornering grip. Specially useful for people driving with a keyboard, or who are used to applying full
  steering with their gamepad." Same release: the high-speed assistant "will no longer cap the steering angle, but
  instead it will reduce the steering speed."
- **Fact (v0.26.1):** the old *Limit steering at high speed* cap came back as an option, off by default. So BeamNG
  ships four separate toggles: understeer reduction, oversteer reduction, slower steering at high speed, limit steering
  at high speed.
- **Code: understeer reduction is radius-based, not slip-angle based.** Best radius = v² / (μ_static · g · downforce
  factor). Requested radius = the front wheels' kinematic turn radius. The stick is scaled by
  `1 − ratio · conversion`, where `conversion` is an empirical fit in speed (the comment says it came from "hundreds of
  tests (car/speed/surface combinations)"). Two smoothers filter it. An oversteer gate (the angle between heading and
  travel, √(1 − v̂·forward)) switches it OFF while the car slides. It only acts on hard surfaces: gravel is excluded,
  "since understeer helps there".
- **Code: limit steering at high speed** is a linear speed fade of the steering range, but it is not applied while
  oversteering (`limitMult = clamp(5·|oversteer|, 0, 1)`, comment "don't apply while oversteering"). So in BeamNG the
  countersteer range opens with the slide. This is the half the owner asked for.
- **Code: oversteer reduction** adds a countersteer bias proportional to the body's lateral velocity, fading near full
  lock. It is an active countersteer, not a limit.
- **Forum:** players and the *Advanced Steering* mod's author agree the built-in assists help but feel indirect. The mod
  limits steering to "an optimal slip angle that results in the highest grip for the front wheels", always measured
  "relative to the direction of travel", and adds a caster-like self-steer. Its README does not publish the maths.
- **Contrast:** Forza's *Normal* steering (vs *Simulation*) is, by player reports, mostly a countersteer aid; Turn 10
  publishes no numbers. Neither sharpens the design beyond "measure against the direction of travel, open the limit
  when sliding".

### 2. What exists here
- `src/vehicle.js` § 2 is the whole assist today: `dynamicMaxSteer = maxSteerAngle / (1 + v / speedSteerRef)`
  (Ranger: 30° at rest, 15° at 15 m/s, 10° at 30 m/s). With `PAD_PARAMS.steerAssist` on, full stick reaches that limit.
  Off, full stick is full lock (and `steerShape` softens the centre, DEC-489). The keyboard always gets the limit. The
  AI driver (`src/autopilot.js:286`) computes the same envelope for itself.
- It knows nothing about the tires. It ignores body slip, so it caps countersteer exactly as hard as turn-in: at 20 m/s
  a slide with 30° of body slip can only be met with 13° of lock.
- `PAD_PARAMS.steerSlewRate` (4.8 rad/s) slews the wheel toward the stick target. It stays.

### 3. Where our tire peaks (from `src/tire.js` + `data/ranger.js`, analytic)
Our Pacejka runs in slip-velocity space. In steady state the lateral slip displacement is s = L·tan α (L = relaxation
length 0.135 m), so the Pacejka argument is x = (L / v_ref)·tan α = 0.405·tan α. Consequences:
- **The peak slip angle does not depend on load or speed.** Load (FEAT-80 `gripLoad`), surface μ and tire wear scale the
  curve's height only. Its position is set by B, C, E and L / v_ref alone. So "the peak at the current front load" is
  one number per tire, computed from params.
- **The Pacejka crest is at α ≈ 24°** (x = 0.180, the same point `tireBreakawaySlip` pins). Lateral force in the wheel
  frame: 87 % at 10°, 97 % at 15°, 100 % at 24°, 99.5 % at 30°. A real road tire crests at 6–10°.
- **Past the crest the force does not drop**: the break-away clamp holds the slip state at the crest (the same finding
  as `abs-stop.mjs` and `traction.js`). So overdriving the front costs no wheel-frame force.
- **But the force acts at 90° to the wheel, not to the path.** The part that turns the truck is F·cos α, and the
  part that scrubs speed is F·sin α. Path-normal force peaks at **α ≈ 17.3° (0.942 of crest)**. At 24° it is 0.914 and
  the drag is 0.41 of the force. At 30° it is 0.862 with drag 0.50. So understeer in our sim is real: past ~17° every
  extra degree turns the truck less and slows it more. Tread wear (`damage.js`, proportional to slip speed) climbs too.
- So the target is α_opt = argmax[Pacejka(0.405·tan α)·cos α] ≈ 17°, computed from params, not the 24° crest.

### 4. The control law (recommended, option 1)
Front-axle travel angle θ_f: the angle of the front axle's velocity in the body frame, from quantities `vehicle.js`
already reads (`velocity`, `quaternion`, `angularVelocity`) and the axle's lever arm a = wheelbase · weightRear
(1.28 m, the same offset `suspension.js` uses): v_f = v_body + ω × (a·forward), θ_f = atan2(v_f,lat, v_f,long). The
front slip angle is then α_f = δ − θ_f.

Per stick direction s = sign(stick):
- **Turn-in cap:** δ_max = clamp(s·θ_f + k·α_opt, 0, full lock). Full stick puts the front at k·α_opt, just short of the
  path optimum, whatever the body is doing. Half stick is half of that cap. Centre stick is straight wheels, as now.
- **Slide unlock:** when the truck oversteers, the cap on the countersteer side is full lock. "Oversteers" is the test
  `traction.js` already uses (ESC's: yaw rate above the steering's kinematic rate v·tanδ / L by more than
  `tracYawMargin`, or yawing against the countersteer). Even without the unlock, the cap opens by itself in a slide,
  because θ_f swings toward the slide (30° body slip gives a countersteer cap of 30° + 17°, so full lock). The unlock
  makes it immediate, including the first tenth of a second before θ_f has grown.
- **Steering into a spin** gets δ_max = 0 once θ_f exceeds k·α_opt the other way. The stick then does nothing that way.
  This is the novice-saving half. It is also the one place a skilled driver could feel the assist.
- **Low speed and reverse:** below `steerSlipVLo` the cap is full lock, blended linearly to the slip law by
  `steerSlipVHi`. In reverse (v_long < 0) the cap is full lock. Full lock cannot saturate the front below ~6 m/s
  anyway (R 4.9 m at 30°: 5 m/s gives 0.52 g), and θ_f is noise at a crawl.
- θ_f is low-passed with time constant `steerSlipTau` so suspension chatter and bumps do not jitter the cap.

### 5. State, seams, tunables
- **State:** all already computed or published. θ_f from vehicleState (velocity, quaternion, angularVelocity) and
  params. α_opt from params: one exported pure function in `tire.js` (`optimalSlipAngle(params)`, a short 1-D search on
  the curve, cheap enough per step, so a live debug-slider retune just works). The oversteer test: extract the one
  line in `traction.js` into an exported helper both call, so there is one copy.
- **Seams:** `vehicle.js` gains an import of a pure function from `tire.js` (the same direction `debug.js` already
  imports `gripLoad`). No engine types. `physics.js` is untouched. `tire.js` stays pure.
- **Tunables** (PAD_PARAMS next to `steerAssist`, debug panel *Vehicle → Controller*):
  `steerSlipFrac` k, fraction of α_opt at full stick (default 0.9 → 15.6°, 99.6 % of the path-normal peak, ~10 % less
  scrub than at the optimum); `steerSlipVLo` / `steerSlipVHi` (4 / 8 m/s); `steerSlipTau` (0.05 s);
  `steerSlipUnlock` (on: the oversteer test opens the countersteer side at once).
- **Assist off:** unchanged. Full stick is full lock, `steerShape` applies (DEC-489).
- **Keyboard:** gets the same law. It always has the assist, and A/D held is "full stick".
- **AI / autopilot:** keeps the old envelope, which keeps the PERF-40 bench drive comparable. Moving the AI over is a
  separate call. `maxSteerAngle / (1 + v / speedSteerRef)` then stays for the AI only.

### 6. Test plan (headless, a new gate `test/steer-assist.mjs`)
Real `updateVehicle` + `stepPhysics` on flat ground at μ 0.8. A scripted pad drives the stick.
1. **Turn-in sweep:** 15, 20, 25, 30 m/s, full stick step held 3 s, throttle holding speed. Read peak and steady
   lateral g, front slip angle, speed lost. Run assist on (new), assist on (old envelope), assist off. Expect: lateral g
   new ≥ old at every speed; new front α within ±1.5° of k·α_opt; speed lost new < off. The headline is not more g
   than full lock: our tire holds its crest, so the win is speed carried and tread. Report all three honestly.
2. **Slide catch:** 20 m/s, a handbrake flick to ~30° body slip, then full countersteer. Expect the road-wheel angle
   reaches full lock (30°) within the slew time (0.11 s at 4.8 rad/s). The old envelope stops at 12.8°.
3. **Steering into the spin** does not add lock past the cap.
4. **High-speed step:** 40 m/s full stick. Peak body slip stays bounded and the truck does not spin. As yaw builds, θ_f
   moves and the cap shrinks by itself; this test proves that.
5. **Assist off** and **AI path:** bit-identical to main (`fingerprint-physics` + a steer trace).

### 7. Options where the design forks (the card)
1. **Slip cap on turn-in, open on the slide** (§ 4). The stick is a fraction of a cap. Smallest change, one function in
   `vehicle.js`, and the centre and hands-off feel stay as they are. Recommended.
2. **The stick commands the front slip angle** (Advanced Steering's idea): δ = θ_f + stick·k·α_opt. Centre stick means
   the wheels follow the front axle's travel, so letting go in a slide countersteers by itself, like caster. Strongest
   help for a novice. But it changes the hands-off feel everywhere: let go mid-corner and the wheels point slightly
   outward.
3. **BeamNG's shipped understeer reduction:** compare the radius the wheels ask for with the best radius v²/(μg), and
   scale the stick down. It needs a μ guess (surface, wear, tire part) and an empirical speed fit (BeamNG's came from
   "hundreds of tests"). It is indirect. Our tire's slip angle is exact and costs nothing, so this buys nothing here.

Not proposed: an active countersteer push (BeamNG's oversteer reduction). The owner asked for a limit that opens, not a
second driver.

### Sources
- BeamNG v0.26 patch notes: https://beamng.com/game/news/patch/beamng-drive-v0-26
- BeamNG v0.26.1 hotfix notes: https://www.beamng.com/game/news/patch/beamng-drive-v0-26-1/
- input.lua, community fork at v0.34.1 (understeer, limit, stabilization blocks): https://gist.github.com/GettingWhiter/38d585e1517e38845053f199f47493be
- input.lua, community fork at v0.23.5 (gamepad filter rates, travel-direction correction): https://gist.github.com/ikt32/207027cc29f1869a43f6ccef054e3845
- Advanced Steering mod (README + Explanation.md): https://github.com/adam10603/BeamNG-Advanced-Steering
- Forza Normal vs Simulation steering (forum only): https://forums.forza.net/t/steering-normal-or-simulation/98148

## Tracker
- [x] Research note on the reference implementation
- [x] Proposal card answered by the owner (DEC-537: option 1 = steering assist, option 2 = oversteer assist, both)
- [x] Build + headless gate (§ 6)
- [x] DEC-585 round two: oversteer assist at half strength, stick = turning-force map, centre softening assist-off only
- [x] Owner feel (DEC-596, 2026-12-02)

## Decisions
- 2026-12-02, owner (cards feat338-oversteer-half and feat338-stick-force-map, DEC-596): "Good at half strength: keep it" and "Good: land it".
- 2026-11-29, owner (DEC-537): "Steering assist is 1. And oversteer assist is 2. Build both as separate options".
- 2026-11-29, lane b defaults (owner may overturn): both on = the oversteer assist's window plus the steering assist's
  slide unlock; the keyboard gets the same laws (assist off it keeps the old speed-scaled envelope); the AI ignores both.
- 2026-11-28, owner: the reference is BeamNG.drive (card feat338-steering-assist-reference).

## Open questions
- DEC-585: the tank slapper is half phase lag: the 0.05 s low-pass on the front axle's travel angle. Shortening it
  (instead of, or as well as, the halved strength) is the owner's call; measured below.
- Which option (card `feat338-steering-assist-plan`). Defaults unless he says otherwise: the keyboard gets it, the AI
  does not, `steerSlipFrac` 0.9.

## Files
`src/vehicle.js` · `src/tire.js` · `src/traction.js` · `src/gamepad.js` · `src/debug.js` · `test/steer-assist.mjs` (new)

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — owner named the reference: "BeamNG. Drive".
- 2026-11-28 — lane s: research + proposal (§ 1–7), analytic only, no runs. Our tire's path-normal optimum is ~17°
  (crest 24°, load-independent). Governing DECs read (029, 046, 062, 489, 490, pad layouts): no conflict.
- 2026-11-29 — lane b: built both (vehicle.js slipSteerWindow, tire.js optimalSlipAngle = 17.32°, cap 15.59°, traction.js
  `oversteering` shared). Gate steer-assist.mjs green; both-off pad/keys/AI traces bit-identical, fingerprint-physics
  identical. Finding: this truck oversteers at the limit (40 m/s step spins with or without the assist, |β| 48–58°).
  Unverified: no drive, pad-e2e not run (Chrome).
- 2026-12-01 — DEC-585 round (3f505ece, af87dc37, 9d0e642c). Oversteer assist δ = G·θ_f + stick·α*, G = `oversteerGain`
  0.5, each edge clamped so the front never passes α*. 30 m/s hands-off slide (β 20°, 0.8 rad/s): G 1 swings
  25 → −24 → 21 → −17 → 11° (half-cycle ratios 0.95/0.88/0.78/0.67); G 0.5 46 → −2° (0.05); G 0.25 66°, no overshoot,
  slower. Lag: θ_f filter off at G 1 gives ratios ~0.5; slew limit irrelevant. Steering assist: stick → slip
  α = g⁻¹(x), g = turning force / peak (tire.js `turnForceStick`), `steerSlipFrac` 0.9 → 1. Centre softening already
  gated at the root (gamepad.js) and hidden with the assist on: pinned, no code change. pad-e2e fixed (ad83ae62: the force
  map; the walk now steps past the oversteer row) ALL OK; run-all --changed 50/50 green; fingerprint-physics identical.
  Unverified: feel.
- 2026-12-02: owner drove the branch and approved both (DEC-596). Not on main yet, so the ticket stays open until it lands.
