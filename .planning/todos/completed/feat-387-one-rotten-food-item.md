---
id: FEAT-387
type: feature
status: done
severity: minor
opened: 2026-12-10
source: owner inbox 20261211051424-12ry
relates: FEAT-306, DEC-680, DEC-448, data/items.js, src/inventory.js
---

# FEAT-387: every spoiled food becomes the one stackable item "Rotten food"

## Next steps
- Orchestrator: run the smoke's freshBar step (`SMOKE_STEPS=boot,story,inventory,freshBar node test/cdp-smoke.mjs`), then land.
- Owner (Items tab): a thumbnail for Rotten food; it borrows `groceries.png` until then.

## Summary
DEC-680: all rot turns into one item, "Rotten food", that stacks in one slot. It stays in the bag (not deleted), has no use yet.

## Description
Today (FEAT-306 / DEC-448) each food has a twin `rotten<Id>` with its own thumbnail, mass and stack.

## Tracker
- [x] one `rottenFood` item; spoiling any food yields it
- [x] saves and run logs that hold old `rotten<Id>` items load as rotten food
- [x] gates and smoke updated (smoke edited, not yet run)

## Decisions
- DEC-680 (supersedes DEC-448).

## Open questions
- ~~Mass per unit~~ answered in the Log: one fixed 0.3 kg.

## Links
- FEAT-306

## Files
- data/items.js, src/inventory.js, src/world-items.js, tools/save-from-log.mjs, test/inventory.mjs, test/world-items.mjs, test/cdp-smoke.mjs

## Log
- 2026-12-10: minted from the owner's inbox.
- 2026-12-10 d1943c58: `ITEMS.rottenFood` (no use, no freshH, no stack cap = one slot). Every food with a freshH has `rotten: 'rottenFood'`; ice has none and still just goes.
  Mass: one fixed 0.3 kg a unit, the foods' median (0.1 to 0.9 kg; the 2 kg groceries bag is the outlier, 1.7 kg off on a ~1.7 t truck).
  Migration: `itemIdNow()` maps any `rotten<Id>` to rottenFood in inventory restore (merged into one entry), world drops, and save-from-log's base; run-log-summary's /^rotten/ already reads both.
  Thumbnail: borrows `groceries.png` (dist-assets wants a file). Gates: inventory + world-items carry new checks; smoke freshBar edited, not run (DEC-630).

## Resolution
2026-12-11: landed on main 1bf47a09 (merge of land/feat-387-rotten-food); the bin-bag model and thumbnail wired c7230669. Main-check: 75 gates green, pad ALL OK; smoke's only failure is BUG-325 (pre-existing).
