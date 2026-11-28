---
id: FEAT-330
type: feature
status: closed
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 — "Offroad tires soul is be slightly larger dia"
relates: DEC-506, FEAT-38, data/parts.js, data/ranger.js, src/physics.js
---
lane: unplaced

# FEAT-330: The all-terrain tire is larger in diameter

## Next steps
Built on `land/feat-330-at-tire-size`: the orchestrator lands it (smoke at landing), then the owner drives it.

## Summary
The all-terrain tire (`tireOffroad`) becomes physically taller than the stock tire, per corner: more ground
clearance, taller effective gearing, and it looks bigger. Today a tire part changes grip and durability only,
because `wheelRadius` is one number fixed after load.

## Description
- Size: items.md §3g names 31×10.5R15. Stock is P235/75R15, radius 0.368 m. A 31 in tire is 0.394 m
  (+26 mm, +7 %). [DEFAULT] 0.394 m; width unchanged unless it comes free.
- A tire is ONE part on ONE corner, so the radius is per wheel. Mixed sizes are allowed and their effects
  (open diff working, the truck sitting uneven) are emergent, never special-cased.
- Everything that reads the radius follows the fitted tire: strut contact, the wheel's hard core collider,
  slip and wheel speed, drive torque to force, the drawn wheel, the speedometer if it reads wheel speed.
- Stock trucks must be bit-identical: `test/fingerprint-physics.mjs` PASS against main.

## Tracker
- [x] Per-wheel radius in the physics, driven by the fitted tire part
- [x] The wheel's collider and the drawn wheel follow it, live on a tire swap
- [x] Physics fingerprint identical for a stock truck
- [x] A gate: an all-terrain corner rides 26 mm higher and turns 7 % slower at the same road speed
- [ ] Owner drives it

## Files
data/parts.js (`radius` on tireOffroad) · src/parts.js (publishes params._wheelRadius) · src/suspension.js (wheelRadiusOf) ·
src/physics.js · src/drivetrain.js · src/traction.js · src/abs.js · src/autopilot.js · src/vehicle-model.js ·
src/tire-audio.js · src/pad-rumble.js · src/dust.js · src/smoke.js · src/dirt-spray.js · test/tire-size.mjs

## Log
- 2026-11-27 — minted from the owner's chat line (DEC-506).
- 2026-11-27 — built (lane agent). params.wheelRadius stays the chassis geometry (strut mount); each corner's tire
  radius is `wheelRadiusOf(i, params)` = params._wheelRadius[i] ?? wheelRadius. Fingerprint-physics IDENTICAL to main;
  new gate tire-size: +25.7 mm at rest after a live swap, fronts 6.60 % slower at 15 m/s, mixed fit finite.
  Not following the tire: wheelMass / wheelInertia (fixed after load, ponytail note in data/parts.js).
  run-all --serial affected: 96/96 green (cdp-smoke, pad-e2e skipped: browser, at landing).

## Resolution
2026-11-27 — landed on main with land/batch-1127 (gates 103/103 on the combined tree, smoke 43 steps green, pad-e2e green). Not pushed.
