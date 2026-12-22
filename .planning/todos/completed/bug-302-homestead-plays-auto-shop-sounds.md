---
id: BUG-302
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# BUG-302: A homestead plays the auto shop sounds; and they play too often

## Next steps
A lane finds the cause and fixes it on a branch.

## Summary
Owner, 2026-12-03: "A homestead is playing the auto shop sounds. Only the auto shop should play those sounds. Also reduce the frequency of the sounds by like 1/3"

## Description
Cause: `src/main.js` (frame loop, FEAT-344 ff91dba8) drove `stepShopAmbience` from `serviceScreen.isOpen` alone. That one screen opens for EVERY `SHOP_TYPES` POI (`_openShop`): autoShop, generalStore, gasStation, foodVendor, tackleShop, farm (the produce stall and the barns that sell: the "homestead") and the expedition camp. So all of them played the lift's impact driver, air ratchet, saw. Fix: the gate also asks `shopAmbienceAt(_servicePoi?.type)` (`src/sample-audio.js`), true for `autoShop` only.

Types playing before: autoShop, generalStore, gasStation, foodVendor, tackleShop, farm, expeditionCamp. After: autoShop.

Frequency: wait between tools was 1.5 + U(0, 3.5) s, mean 3.25 s; now 2.25 + U(0, 5.25) s, mean 4.875 s (x1.5, one third fewer sounds).

## Tracker
- [x] Cause found (main.js stepShopAmbience call, ff91dba8)
- [x] Fixed and proven (test/shop-stock.mjs)
- [ ] Nobody has listened

## Decisions
To check by the lane.

## Open questions
- "Reduce by like 1/3" was read as one third FEWER (interval x1.5). If the owner meant DOWN TO one third, the interval is x3 (mean 9.75 s): change `SHOP_WAIT_S` in `src/sample-audio.js` to [4.5, 10.5].

## Links
None yet.

## Files
To be found.

## Log
- 2026-12-03 — lane land/bug-302-303-audio: fixed, interval x1.5.
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (26296efc, land/bug-302-303-audio).
