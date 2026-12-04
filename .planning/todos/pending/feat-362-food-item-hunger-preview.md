---
id: FEAT-362
type: feature
status: open
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# FEAT-362: A food item shows how much hunger it restores before you buy it

## Next steps
A lane builds it on a branch; the owner looks.

## Summary
Owner, 2026-12-04: "When ordering a dinner meal at the food vendor, it doesn't preview how much hunger it's going to give you. This is new because it interacts with the purchasing menu. I think we could just show it when you hover the food item, how much hunger it's going to give you back."

## Description
The inventory's eat hover already had the preview (FEAT-283's green box, replaced by DEC-438's post-meal strip level in FEAT-301:
`_previewEat` in `src/run-hud.js`, `DaySystem.leftAfterMeal`). Nothing dropped it: the shop screen (`src/service-screen.js`) never
called it, because a shelf row is bought into the cart, not eaten. Built: `ServiceScreen` takes `eatPreview` (main.js hands it
`_previewEat`) and calls it with the `data-item` of the row under the pointer or pad highlight (on change only); `close()` clears it.
Every food with a satiety previews at every storefront (the dock, hunger strip included, stays there: FEAT-300); other rows and raw
foods without a satiety show nothing. A meal that would overfill shows the capped level (the strip is the post-meal state, the cap
included), not the raw hours, per DEC-438. Auto shops hide the dock and sell no food.

## Tracker
- [x] Today's behaviour measured (levels, what drives them)
- [x] Built and proven in numbers (test/meal-waste.mjs, every food, with and without the kit)
- [ ] Owner listens

## Decisions
To check by the lane.

## Open questions
None yet.

## Links
None yet.

## Files
To be found.

## Log
- 2026-12-03 — minted from the owner's inbox note.
