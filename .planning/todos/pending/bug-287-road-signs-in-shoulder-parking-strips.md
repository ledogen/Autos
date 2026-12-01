---
id: BUG-287
type: bug
status: open
severity: minor
opened: 2026-11-30
source: BUG-286 agent finding, 2026-11-30
relates: BUG-286, FEAT-318, src/road-signs.js
---
lane: unplaced

# BUG-287: Road signs are placed inside shoulder parking strips

## Next steps
In `src/road-signs.js`, keep signs out of FEAT-318's shoulder parking strips the same way they are kept out of POI pads. Add the strip case to the sign placement gate.

## Summary
Signs avoid POI pads but not the parking strips beside them. That is how a grade sign ended up in the truck's parking spot at mom's on seed 3434494790 (the owner's BUG-286 sighting). BUG-286 moves the truck off such a sign; this removes the sign from the spot.

## Tracker
- [ ] Signs excluded from parking strips
- [ ] Gate covers it

## Log
- 2026-11-30 — minted by the orchestrator from the BUG-286 agent's report.
