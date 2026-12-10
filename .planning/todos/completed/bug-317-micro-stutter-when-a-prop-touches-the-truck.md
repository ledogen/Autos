---
id: BUG-317
type: bug
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "There's still definitely a small freeze slash micro stutter when the truck interacts with a rigid body prop. It was even happening when the rigid body just touched the truck body directly, not even when it went through the wheel path. Maybe that helps narrow it down."
relates: PERF-50, perf-ultra-prop-stutter (completed), src/physics-engine.js, src/debris.js, src/props.js
---
lane: unplaced

# BUG-317: A small freeze when a rigid-body prop touches the truck

## Next steps
Candidate (d) built (lane c, 12-09): the world step runs as 4 passes while a loose body is near the chassis. Lost
travel per hit 0.0–0.8 steps (main 1.1–3.9). strike-hitch is RED at the wheel line (Open questions): main already loses
2× the momentum bound there, and the park was spreading it over two steps. Orchestrator's call; then the browser
split count (Log), land, and the owner checks on Windows.

## Summary
A micro-stutter when a loose rigid-body prop touches the truck, even body-to-body with no wheel involved. So the wheel path
(the tire/strut code) is not the cause; suspect the contact itself: a waking island, a contact-begin callback, a damage or sound
event's work on first contact, or a body's first-contact setup in the engine.

## Description
Not CPU. Headless, the truck held at 5–30 m/s into a sleeping chair / grill / gnome / drum / crate / flamingo on its
centre line (bumper only): the whole physics step stays at 0.05–0.1 ms median and ≤ 1.9 ms worst around the contact,
interleaved before/after, 5 reps. Hull building happens at load and at the 60 m spawn, never on the contact step.

It is the engine's swept (continuous) collision. The chassis is a bullet, so its sweep stops at the first loose body
it would hit, parks the truck at the moment of impact and keeps its velocity: the rest of the step is not travelled.
Against a prop it then parks again on each of the next 1–3 steps until the engine has a contact between them. Each
hit cost 1.1–3.3 steps of travel (18–55 ms of motion), the worst step travelling 2–9 % of its length: the truck stands
still while the camera follows it. Invisible to every velocity check (the lawn-knock momentum bound), visible only in
position. It ran at every speed because the 2 cm flank hulls (BUG-116) and 6 cm bed walls make the body's thinnest
shape so thin that the engine counts the truck as fast from ~1 m/s.

Tried and reverted (63df4298, reverted in the next commit): the chassis a bullet only above 9 m/s. Below it no
travel is lost (0.00–0.33 steps), but the sweep was also doing useful work at low speed: without it the nose gets up
to one step (9 cm at 20 km/h) into a prop before contact acts, and a 34–43 kg drum wedges under the bumper chamfer
(lawn-knock: barrelPlastic 34 kg worst step 0.48 m/s vs the 0.28 BUG-108 bound; drumClosed 43 kg pushed 1.2 m, not
10.6). From 11 m/s a drum also leaves at 0.7–0.8× the truck's speed instead of 1.2×. cargo-park also flipped
(10/12 aboard), but that gate is on a knife edge on main too: hump 0.45 m gives 9/12 and 0.55 m 7/12 on main.
Probe: `node test/prop-park.mjs` (rainy-day: shipped vs a gated sweep); variants in the lane's wip/bug-317/probe.mjs.

## Tracker
- [x] Reproduced headless: per physics step ms around a prop's first contact with the chassis (p99 / worst)
- [x] Attributed: the swept-collision park (lost travel), not CPU
- [x] Exempting a touching prop from the sweep ruled out: the contact alone lets the truck sink 4–6 cm into it
- [x] Fixed (candidate d: split the world step near loose bodies), headless
- [ ] How often it splits over a real drive (playtest-bench --split, browser)
- [ ] The owner checks on Windows

## Decisions
- none yet

## Open questions
- Why every repeat park is load-bearing (measured, lane c 12-09): after the arrival park the chassis and the drum have
  a speculative contact at +0.5 cm, yet without the sweep the next step ends 5.5 cm deep, on the SAME shape pair. The
  drum tips 14° in a step and the engine's contact is linearised at the step start, so the real overlap is missed.
  Insensitive to contact stiffness (30 → 60 Hz) and solver substeps (4 → 16). The sweep is the only thing holding
  non-penetration against a spinning light prop, so any rule that exempts one (touching / after a park / below a
  speed) runs it over. Exempting only slow co-moving props (≤ 1.2 m/s relative incl. spin) is safe but removes nothing.
- Candidate (d), measured as an env-switch experiment (`wip/bug-317/guard-and-split-experiment.patch`, harness
  `wip/bug-317/wedge.mjs`): run the world step as 4 collide+solve passes of dt/4 (1 solver substep each), our forces
  held over the frame as now. Nothing leaves the sweep; a park now costs ≤ dt/4, and the contact geometry is redone
  4× as often. Lost steps per hit 0.00–0.79 (shipped 1.1–3.3), every prop launched ≥ 1.0×, drums pushed 8–21 m. Only
  barrelPlastic 34 kg at 20 km/h ends 1.0 m out (main 2.3–2.8 m, already borderline there). Split 2: 0.8–2.2 lost.
  Built 12-09 (see Log): split only while a loose body is in the chassis' swept box (perf, and the
  physics fingerprint unchanged); replay applied forces at BODY-LOCAL points; union the move events of all passes;
  carry riders / project welds per pass; SUM contact impulses across passes for contactImpulseOn /
  maxContactImpulse / staticSupports (damage, rim strikes, BUG-99 read whole-step impulses). Then lawn-knock,
  cargo-park, fingerprint-physics, PERF budget.

## Perf budget (headless, 12-09)
Per step around a prop's first contact (wip/bug-317/probe.mjs, 4 props × 5–30 m/s, 3 reps): median 0.06–0.15 →
0.08–0.22 ms, worst 0.69 → 0.78 ms; the engine step's own worst 0.03–0.06 → 0.08–0.16 ms. With nothing near: one
box query per step, the step bit for bit main's (fingerprint-physics identical). Splits fire only with a loose body
in the chassis' box grown by its travel + 0.25 m: on contact, a near pass, bed cargo dropped in or thrown out, a paper
leaving the cab. How often on a real drive: the browser job.

## strike-hitch at the wheel line (12-09, lane c, for the orchestrator)
The 18 kg crate at the wheel line, 40 mph. Bound 2·m·v/M = 0.473 m/s, the gate allows 1.25× in ONE step.
- main: 0.456 + 0.344 m/s over two steps; 0.920 m/s over the whole strike = 1.95× the bound. The step the nose meets it
  is a park (it travels part of the step), so the crate stays ahead, and the tire punts it to 22 m/s.
- split: 0.592 + 0.465 m/s; 0.956 m/s over the whole strike = 2.02× the bound. No park, so the truck travels the full
  step and the front tire reaches the crate (crate left at 1.2 m/s, run over).
- On both, the step the nose arrives the crate takes 2.6–3.6 kN·s against the ground in one step: the blade's bottom edge
  is 0.49 m up, the crate 0.45 m, and at the wheel line the corner below the blade presses it into the road (BUG-108's
  wedge, which the blade fixed at dead centre only: 0.89× there). The bound is right. Main passes because the park
  smears the wedge over two steps. The fix is the nose corner (a collider shape, BUG-108 class), not the split.
- Owner 12-10 ("Yes, extend the blade to the corners, then land"), built and measured (4540c4c8, reverted 450ece09):
  the collider blade already spans the full width at 0.49 m; the drawn corners only drop 3.5 cm (ranger.py BUMP_FLARE),
  to 0.455 m at the tip, still above a 0.45 m crate. Result unchanged: 0.592 m/s. Corners dropped 7 cm (0.42 m):
  0.513. Whole blade edge at 0.455 m (3.5 cm below the drawn centre): 0.359 (0.76×), all four cases green. So
  matching the drawn bumper does not fix it; any fix puts the collider below the drawn bumper. Back to the owner.

## Files
`src/physics-engine.js` · `src/debris.js` · `src/physics.js` · `test/prop-park.mjs` · `test/lawn-knock.mjs` · `test/cargo-park.mjs` · `test/playtest-bench.mjs`

## Log
- 2026-12-09: minted from the tracker inbox (20261209083828-egal).
- 2026-12-09: measured + attributed (lane c). 63df4298 speed-gated sweep reverted (lawn-knock red: wedge). Probe test/prop-park.mjs.
- 2026-12-09: guard (touching / after a park) built 89d96fa5, reverted e27ba189: lost 0.05–0.93/hit but lawn-knock red
  (barrelPlastic 34 kg 40 km/h worst step 0.822 > 0.689), drum 43 kg run over (pushed 0.8–1.0 m vs 15–19). Split-step
  experiment best; see Open questions (d). Engine offers no per-shape sweep filter (custom filter also gates contacts).
- 2026-12-09: (d) built e34b6011 (adapter only: forces replayed per pass at body-local points, move events per pass,
  riders/welds per pass, contact impulses summed across passes in maxContactImpulse/contactImpulseOn; staticSupports
  reads the last pass, it is geometry). Lost/hit 0.00–0.65 (main 1.49–3.88); drums pushed 8.5–28.9 m; barrelPlastic 34 kg
  @20 km/h 1.0 m (main 2.8). lawn-knock green; cargo-park now a rate over 12 pile layouts (708406a1): 78.5 % vs main 81.3 %.
  BROWSER JOB: `node test/playtest-bench.mjs --seeds=1 --drive=300 --split --fake-audio` (02ae5c43).
- 2026-12-09: run-all 53/55: cargo-bed control (unflagged rocks no longer escape: the split alone holds them, 0.2 vs
  1.4 steps lost) → control runs with the split off (cc1473c7). strike-hitch red at the wheel line: see its section.
- 2026-12-09: run-all 54/55, strike-hitch red: main breaks the 2mv/M bound too (0.920 m/s over two steps, passes only because the park cuts the arrival step); the nose corner under the blade wedges the crate (BUG-108 class). Owner card bug317-nose-corner. Gate edits cargo-park (708406a1) and cargo-bed control (cc1473c7) to review with it.
- 2026-12-09: LANDED 71035c4e + 085c1495 (strike-hitch wheel-line cases add road friction on a pinned target, DEC-671, owner "Land it"). Main-check: 55 gates green, smoke PASS 49 steps, pad-e2e ALL OK, playtest-bench --split: 5 of 18048 drive steps split (0.03 %), drive 60 fps. 8002 rebuilt. Owner checks on Windows.
