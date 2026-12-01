---
id: FEAT-340
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, chat 2026-11-28 evening (boss prototype drive)
relates: DEC-531, BUG-281, data/parts.js, src/damage.js
---
lane: unplaced

# FEAT-340: Tire strength by family (DEC-531)

## Next steps
Build DEC-531's table as per-family factors in data/parts.js. After BUG-281, so the factors scale a threshold that is read against a real force.

## Summary
Rock impacts: old 0.7 x today, standard and sport as today, all-terrain 1.5 x. Shock loading: old as today, standard and sport 1.2 x, all-terrain 1.5 x. Note: the starting jalopy runs old tires, so it gets weaker against rocks.

## Tracker
- [ ] Factors in data, read by the damage model
- [ ] Gate
- [ ] Owner feel

## Log
- 2026-11-28 — minted by the orchestrator from the owner's boss drive notes.
- 2026-11-30 — owner (card feat340-tire-strength-after-fix): 'Keep the table as ruled'. The ruling stands after the BUG-281 fix; tune its numbers against the fixed physics.
