---
id: FEAT-371
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "perhaps certain items must come up once in three days or something. So maybe all-terrain tires, off-road suspension, lift kit, V6 engine."
relates: DEC-655, DEC-302, DEC-375, DEC-653, src/shop-stock.js, data/shop-stock.js
---
lane: unplaced

# FEAT-371: Guaranteed rotation for the run-ending items

## Next steps
Built on land/feat-371-rotation (CarGame-feat363); awaiting landing. Open for the owner: the V6 (see Log). The owner will add more on the balance later.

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
- [x] `ROTATION` / `ROTATION_DAYS` data; the rotation in shop-stock.js
- [x] A pure-node check: over many seeds, every listed item is on some auto shop's shelf in every 3-day window, and never on
      one fixed shop every day
- [x] Census before and after, in the Log

## Decisions
- 2026-12-09, owner: DEC-655.

## Open questions
- Which power mods join the list (the owner: "maybe some of the power mods").

## Files
`src/shop-stock.js` · `data/shop-stock.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209073401-4xgm).
- 2026-12-08: built (6880d0af + gate tweaks). `ROTATION` = tireOffroad, springsOffroad, dampersOffroad, liftKit; `ROTATION_DAYS` 3.
  Shelves build lazily, so the shop is the FIRST auto shop looked at once the item's seeded hour (first day of the aligned
  3-day window) has come; it sits LIFE_H from that visit. Another seed or route gives another shop. The ordinary fill and the
  reward pick are untouched. test/shop-stock.mjs check 9: 200 seeds x 9 days, all four in every window, never on one shop at every sample.
  Census (200 seeds x 4 shops x 9 days, every 6 h, wip/stock-371/census.mjs): share of shelf-samples 2.5-2.8% before, 16.0-16.3% after
  per item; items on some shelf in a 3-day window 23-26% before, 100% after. V6 (engineStock) NOT listed: it is an ALWAYS row (FEAT-325),
  on every shelf at all times, which DEC-655 ("not always in the auto shop") contradicts: owner call whether to move it out of ALWAYS.
  A shop that rotates in four items holds them ~37 h each, so a single-shop player sees ~2 extra items on average.
- 2026-12-09: landed with the main-check (smoke 48 steps + pad-e2e green). The V6 is on the always-stocked list (FEAT-325) and stays out of the rotation until the owner answers card feat371-v6-always-or-rotation. Closed.
