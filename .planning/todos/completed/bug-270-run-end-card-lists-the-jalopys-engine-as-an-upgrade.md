---
id: BUG-270
type: bug
status: closed
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 (tracker intake) — "If you lose the game with the jalopy it lists your engine as an upgrade because it still thinks the v6 engine is the default"
---
lane: unplaced

# BUG-270: The run-end card lists the jalopy's engine as an upgrade

## Next steps
Built; owner looks at a lost jalopy run's card.

## Summary
The run-end summary lists parts that differ from stock as upgrades. It still treats the V6 as the default engine, so a jalopy's own engine shows as an upgrade. The default is whatever the run started with (the I4 is the default engine since FEAT-190).

## Tracker
- [x] Built and gated
- [ ] Owner looks

## Log
- 2026-11-27 — minted from the owner's intake note.
- 2026-11-27 — root cause: `_upgradeRows` (main.js) read the catalogue's `stock` flag (the V6) as baseline. Now `jalopyStart(socket)` (jalopy.js) = the run's start fit. Gate: test/jalopy.mjs 4b.

## Resolution
2026-11-27 — landed on main with land/batch-1127 (gates 103/103 on the combined tree, smoke 43 steps green, pad-e2e green). Not pushed.
