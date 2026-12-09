---
id: FEAT-371
type: feature
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "perhaps certain items must come up once in three days or something. So maybe all-terrain tires, off-road suspension, lift kit, V6 engine."
relates: DEC-655, DEC-302, DEC-375, DEC-653, src/shop-stock.js, data/shop-stock.js
---
lane: unplaced

# FEAT-371: Guaranteed rotation for the run-ending items

## Next steps
A lane agent builds it in CarGame-feat363 (:3924). The owner will add more on the balance later.

## Summary
A short list of run-ending items must each come up for sale at some auto shop at least once every 3 days. It is never
always on one shelf (DEC-655). The list starts as the all-terrain tire, the off-road suspension, the lift kit and the V6.

## Description
Today a shelf's rotating stock is a weighted random fill (src/shop-stock.js; data/shop-stock.js `P_FILL`, `LIFE_H`, the
stock weights). The owner saw no off-road suspension and no all-terrain tire by day 9.

The rotation [DEFAULTS, numbers the owner can move]:
- A data list `ROTATION` (ids) and `ROTATION_DAYS` = 3 in data/shop-stock.js.
- Each item in the list is on some auto shop's shelf for at least one stretch in every `ROTATION_DAYS` window. When an
  item is due, it goes onto one auto shop's shelf for a normal `LIFE_H` span. Pick the shop by the run's seeded rand, so a
  shop is never fixed.
- It is deterministic per seed, the same way the rest of the stock is. The items keep their stock weights for the ordinary
  fill and the reward pick.
- Power mods: not in the list yet ("maybe", the owner). Adding one is one id. The turbo and supercharger never go in (DEC-653).

Measure it with the stock census (wip/machine-1117/stock-census.mjs in the main checkout, or a copy): over random seeds × 9
days, how often each listed item is on a shelf, before and after.

## Tracker
- [ ] `ROTATION` / `ROTATION_DAYS` data; the rotation in shop-stock.js
- [ ] A pure-node check: over many seeds, every listed item is on some auto shop's shelf in every 3-day window, and never on
      one fixed shop every day
- [ ] Census before and after, in the Log

## Decisions
- 2026-12-09, owner: DEC-655.

## Open questions
- Which power mods join the list (the owner: "maybe some of the power mods").

## Files
`src/shop-stock.js` · `data/shop-stock.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209073401-4xgm).
