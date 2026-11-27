---
id: FEAT-330
type: feature
status: open
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 — "Offroad tires soul is be slightly larger dia"
relates: DEC-506, FEAT-38, data/parts.js, data/ranger.js, src/physics.js
---
lane: unplaced

# FEAT-330: The all-terrain tire is larger in diameter

## Next steps
A lane agent builds it on `land/feat-330-at-tire-size`; the owner then drives it.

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
- [ ] Per-wheel radius in the physics, driven by the fitted tire part
- [ ] The wheel's collider and the drawn wheel follow it, live on a tire swap
- [ ] Physics fingerprint identical for a stock truck
- [ ] A gate: an all-terrain corner rides 26 mm higher and turns 7 % slower at the same road speed
- [ ] Owner drives it

## Log
- 2026-11-27 — minted from the owner's chat line (DEC-506).
