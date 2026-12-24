---
id: BUG-347
type: bug
status: open
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "There's no way to tell what tire is mounted on a mounted tire for sale in the auto shop"
relates: FEAT-137, FEAT-262, DEC-384, src/service-screen.js
---
lane: SH

# BUG-347: A mounted tire for sale says which tire it is

## Next steps
Orchestrator: land.

## Summary
The shop's row said "Mounted tire" with two percentages. It now names the tire beside it ("Standard"), and the open row lists the tire
and the wheel, each with its wear, the same two lines My items already showed.

## Description
The name is dim after the item's name, as the maintenance tab's corner lines do (DEC-384), without the word "tire" again so it fits the
row unclipped. My items' closed rows and "Swap with inventory" said only "Mounted tire" too, and use the same label now.

Every mounted tire the shop sells today is a standard tire on a steel wheel (`data/parts.js spareTire`); a carried one can hold any tire.

## Tracker
- [x] The shelf's closed row names the tire, its open row the tire and the wheel (gate `service`)
- [x] My items and "Swap with inventory" name it too

## Files
`src/service-screen.js` · `test/service.mjs`

## Log
- 2026-12-24: fixed; pictures taken before and after.
