---
id: BUG-323
type: bug
status: open
severity: minor
opened: 2026-12-10
source: FEAT-386 lane (driver profiles), seed 1385724447
relates: FEAT-386, src/road.js (junction exits)
---

# BUG-323: junction exits up to 150° make switchbacks tighter than the Ranger can turn

## Next steps
- Measure on seed 1385724447 and a census of random seeds: how many junction exits turn sharper than the Ranger's minimum
  turning radius allows at the deck width, and where. Then decide (owner): cap the exit angle, widen the pad, or accept.

## Summary
Junction exits of up to 150° produce 97° and 146° switchbacks tighter than the truck can turn. Every autopilot profile,
today's default included, leaves the deck there.

## Description
Found while measuring FEAT-386's nine driver profiles headless on the real physics.

## Tracker
- [ ] census: count and worst cases
- [ ] owner call on the fix

## Decisions
- Junction pads weld to ribbons (DEC-068); read the junction records before changing exits.

## Open questions

## Links
- FEAT-386

## Files
- src/road.js

## Log
- 2026-12-10: minted from the FEAT-386 lane's report.
