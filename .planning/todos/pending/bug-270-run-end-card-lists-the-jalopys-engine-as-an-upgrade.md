---
id: BUG-270
type: bug
status: open
severity: minor
opened: 2026-11-27
source: owner, 2026-11-27 (tracker intake) — "If you lose the game with the jalopy it lists your engine as an upgrade because it still thinks the v6 engine is the default"
---
lane: unplaced

# BUG-270: The run-end card lists the jalopy's engine as an upgrade

## Next steps
A lane agent finds what the run-end card compares against and fixes it at the source.

## Summary
The run-end summary lists parts that differ from stock as upgrades. It still treats the V6 as the default engine, so a jalopy's own engine shows as an upgrade. The default is whatever the run started with (the I4 is the default engine since FEAT-190).

## Tracker
- [ ] Built and gated
- [ ] Owner looks

## Log
- 2026-11-27 — minted from the owner's intake note.
