---
id: FEAT-387
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner inbox 20261211051424-12ry
relates: FEAT-306, DEC-680, DEC-448, data/items.js, src/inventory.js
---

# FEAT-387: every spoiled food becomes the one stackable item "Rotten food"

## Next steps
- Lane (Opus, CarGame-feat365, land/feat-387-rotten-food): replace the per-food rotten twins with one item.

## Summary
DEC-680: all rot turns into one item, "Rotten food", that stacks in one slot. It stays in the bag (not deleted), has no use yet.

## Description
Today (FEAT-306 / DEC-448) each food has a twin `rotten<Id>` with its own thumbnail, mass and stack.

## Tracker
- [ ] one `rottenFood` item; spoiling any food yields it
- [ ] saves and run logs that hold old `rotten<Id>` items load as rotten food
- [ ] gates and smoke updated

## Decisions
- DEC-680 (supersedes DEC-448).

## Open questions
- Mass per unit: one fixed mass, or the spoiled food's mass carried per unit? (lane proposes; simplest is one mass)

## Links
- FEAT-306

## Files
- data/items.js, src/inventory.js

## Log
- 2026-12-10: minted from the owner's inbox.
