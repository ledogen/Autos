---
id: FEAT-348
type: feature
status: closed
severity: minor
opened: 2026-12-01
source: orchestrator, 2026-12-01: the FEAT-121 table "Ratified and not fully shipped" marked three rows "buildable now"
relates: FEAT-121, FEAT-232, FEAT-230, FEAT-168, DEC-377
---
lane: unplaced

# FEAT-348: Ratified item rows (packed lunch, peanuts, bed gear shelf)

## Next steps
Closed: nothing to build. The table was stale; every row already ships. Pinned in `test/shop-stock.mjs`.

## Summary
The FEAT-121 audit table listed the packed lunch and peanuts reward rows, the peanuts stack cap and the five bed items' general-store shelf as buildable. Checked on main: all are built.

## Description
- Packed lunch: `data/offers.js:363` REWARDS row gates B-A; value 2.8 (DEC-377, `REWARD_VALUE`). Shipped by FEAT-232 (49d5f3fc).
- Bag of peanuts: REWARDS row C-B (`offers.js:358`); stack cap exists (`ITEMS.bagOfPeanuts.stack: 3`, `src/inventory.js:46` `_cap`). Shipped by FEAT-232.
- Blanket, Air mattress, Sleeping pad, Sleeping bag: `STOREFRONT.generalStore.always`; Deluxe sleeping pad: weight 0.25 roll (`data/shop-stock.js:96-98`); prices in `ITEM_PRICE` (blanket 4, mattress 5, pad 8, bag 10, deluxe 15 = `REWARD_VALUE`). Shipped by FEAT-121 (9b81847c).
No decision record conflicts found (the DECs naming these items govern the tutorial and the fresh clock).

## Tracker
- [x] Packed lunch reward row (already shipped)
- [x] Peanuts reward row and stack 3 (already shipped)
- [x] Bed gear on the general-store shelf (already shipped)
- [x] Gate assertions added in `test/shop-stock.mjs`
- [x] FEAT-121 table rows marked built

## Open questions
None. The prices are the `REWARD_VALUE` [DEFAULT] values FEAT-121 set; the owner has not ruled otherwise.

## Files
`test/shop-stock.mjs` · `.planning/todos/pending/feat-121-item-tracker.md`

## Log
- 2026-12-01: audit only; three assertions added to shop-stock gate.
