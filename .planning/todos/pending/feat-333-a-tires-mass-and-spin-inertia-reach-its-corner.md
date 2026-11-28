---
id: FEAT-333
type: feature
status: open
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 — card `feat330-at-tire-size`: "Good, and make the heavier tire weigh on its corner too (follow-up)"
relates: FEAT-330, DEC-521, DEC-506, data/parts.js, src/physics.js
---
lane: unplaced

# FEAT-333: A tire's mass and spin inertia reach its corner

## Next steps
A lane agent builds it on a branch off main once FEAT-330 has landed; the owner then drives it.

## Summary
FEAT-330 made the radius per corner. The unsprung mass (`wheelMass`, 18 kg) and the wheel's spin inertia
(`wheelInertia`, 1.22) are still one number fixed at load, so a 14.4 kg all-terrain weighs only in the inventory.
Each corner's mass and inertia follow the tire (and wheel) fitted there. For the all-terrain the inertia rises
about 14.6 % from the radius alone; the +2.4 kg is the smaller effect.

## Tracker
- [ ] Per-corner unsprung mass and spin inertia from the fitted tire and wheel
- [ ] Physics fingerprint identical for a stock truck
- [ ] A gate with the expected numbers
- [ ] Owner drives it

## Log
- 2026-11-27 — minted from the owner's card answer (DEC-521).
