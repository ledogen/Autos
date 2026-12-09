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
An Opus lane (physics) measures it headlessly first: a prop body against the chassis, per-step ms, spikes not averages.

## Summary
A micro-stutter when a loose rigid-body prop touches the truck, even body-to-body with no wheel involved. So the wheel path
(the tire/strut code) is not the cause; suspect the contact itself: a waking island, a contact-begin callback, a damage or sound
event's work on first contact, or a body's first-contact setup in the engine.

## Tracker
- [ ] Reproduced headless: per physics step ms around a prop's first contact with the chassis (p99 / worst)
- [ ] Attributed (engine solve, a callback, damage/sound/run-log work, allocation/GC)
- [ ] Fixed; worst step back under budget; the owner checks on Windows

## Files
`src/physics-engine.js` · `src/debris.js` · `src/props.js` · `src/physics.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209083828-egal).
