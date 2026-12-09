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
Below 9 m/s fixed on `land/bug-317-prop-contact-stutter` (gate `test/prop-park.mjs`). The owner bumps a yard prop on
the Windows machine and says whether the freeze is gone. Above 9 m/s the truck still loses ~2 steps per hit: the open
question below.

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

Fix: the chassis is a bullet only above 9 m/s (`physics.js` CHASSIS_SWEEP_V). Without the sweep, ordinary contact
stops every yard prop up to 10 m/s, a full 216 kg drum included; from 11 m/s a drum leaves at 0.7–0.8× the truck's
speed instead of 1.2× (the truck runs into it), and a crate at 30 m/s at 0.09×. Gate on the CG speed only: counting
the spin at the nose put the sweep back on mid-push (a crate hit spins the truck 1.4 rad/s).

## Tracker
- [x] Reproduced headless: per physics step ms around a prop's first contact with the chassis (p99 / worst)
- [x] Attributed: the swept-collision park (lost travel), not CPU
- [x] Fixed below 9 m/s: 0.00–0.33 steps lost per hit (was 1.1–3.3); above, unchanged
- [ ] The owner checks on Windows

## Decisions
- none yet (CHASSIS_SWEEP_V 9 m/s is measured, not ruled)

## Open questions
- Above 9 m/s a hit still loses ~2 steps. A full cure needs the sweep to skip a body already touching the truck and
  the prop awake before arrival; measured that cuts the loss to ~0.3–0.9 steps with no running-into, at the cost of
  an adapter-side guard. Worth it, or is a 70 km/h hit's hitch acceptable?

## Files
`src/physics.js` · `src/debris.js` · `test/prop-park.mjs`

## Log
- 2026-12-09: minted from the tracker inbox (20261209083828-egal).
- 2026-12-09: 63df4298 measured + fixed below 9 m/s; gate `prop-park.mjs`; physics fingerprint identical to main.
