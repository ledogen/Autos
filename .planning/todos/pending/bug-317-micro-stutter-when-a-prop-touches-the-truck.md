---
id: BUG-317
type: bug
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "There's still definitely a small freeze slash micro stutter when the truck interacts with a rigid body prop. It was even happening when the rigid body just touched the truck body directly, not even when it went through the wheel path. Maybe that helps narrow it down."
relates: PERF-50, perf-ultra-prop-stutter (completed), src/physics-engine.js, src/debris.js, src/props.js
---
lane: unplaced

# BUG-317: A small freeze when a rigid-body prop touches the truck

## Next steps
Measured and attributed; NOT fixed. The speed-gated sweep (63df4298) was reverted: it removed the freeze below 9 m/s
but lets a mid-weight drum wedge under the bumper at 20 km/h (lawn-knock red). Next: an adapter guard (Open questions).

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
- [ ] Fixed (the speed gate alone wedges drums, reverted)
- [ ] The owner checks on Windows

## Decisions
- none yet

## Open questions
- The fix that keeps the sweep for the ARRIVAL (no wedge, no running-into) and drops only the repeat parks: in
  `physics-engine.js`, exempt a debris body from the chassis' sweep (bullet flag, as debris.js does for bed cargo)
  while it touches the chassis or on the step after the chassis parked, and wake props in the truck's path so the
  contact forms at once. Measured in the probe (awake + guard): 0.2–0.9 steps lost per hit at 5–30 m/s (shipped
  1.1–3.3), launch ≥ 1.0× (no running-into). The arrival step's own loss (up to 1 step) stays: Box3D does not resume a
  parked step. Not yet run against lawn-knock. A lane can build it; no owner call needed unless the residual matters.

## Files
`src/physics-engine.js` · `src/debris.js` · `src/physics.js` · `test/prop-park.mjs` · `test/lawn-knock.mjs`

## Log
- 2026-12-09: minted from the tracker inbox (20261209083828-egal).
- 2026-12-09: measured + attributed (lane c). 63df4298 speed-gated sweep reverted (lawn-knock red: wedge). Probe test/prop-park.mjs.
