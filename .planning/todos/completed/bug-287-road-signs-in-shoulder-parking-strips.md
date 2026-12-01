---
id: BUG-287
type: bug
status: closed
severity: minor
opened: 2026-11-30
source: BUG-286 agent finding, 2026-11-30
relates: BUG-286, FEAT-318, src/road-signs.js
---
lane: unplaced

# BUG-287: Road signs are placed inside shoulder parking strips

## Next steps
Built on `fix/bug-287-signs-off-strips` (worktree `../CarGame-bug287`): orchestrator lands it. Close on landing.

## Summary
Signs avoid POI pads but not the parking strips beside them. That is how a grade sign ended up in the truck's parking spot at mom's on seed 3434494790 (the owner's BUG-286 sighting). BUG-286 moves the truck off such a sign; this removes the sign from the spot.

## Tracker
- [x] Signs excluded from parking strips
- [x] Gate covers it

## Files
`src/road-signs.js` · `test/road-signs.mjs`

## Log
- 2026-11-30 — minted by the orchestrator from the BUG-286 agent's report.
- 2026-12-01 — CLOSED. Merged into main e247d910; cdp-smoke and pad-e2e green after it.
