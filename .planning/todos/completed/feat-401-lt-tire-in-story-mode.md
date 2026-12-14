---
id: FEAT-401
type: feature
status: done
severity: minor
opened: 2026-12-14
source: owner inbox, 2026-12-14 — "We should put the LT tire ins tory mode. It should also be about as expensive as the at tire. It should have the same amount of grip as stock. Maybe it could be a little heavier, but it should have the longest life and obviously highest load capacity. at lifespan should be between lt and normal. if the numbers dont look right suggest a balancing pass"
relates: data/parts.js (TIRE_STRENGTH hd, LT_LOAD), FEAT-112, FEAT-168, FEAT-340, DEC-531
---

# FEAT-401: the LT (load-range E) tire on sale in story mode

## Next steps
- Lane: put the LT tire on the story shelf. Price about the all-terrain's; grip the same as stock; a little heavier; the
  longest tread life; the highest load rating. The all-terrain's life sits between LT and stock. Show the before → after
  table of price, grip, mass, life and load for every tire, and propose a balancing pass if the numbers do not sit right.

## Summary
The LT tire exists in data/parts.js but is not sold in story mode.

## Tracker
- [x] LT is a mission reward at A and S like the all-terrain (DEC-725, data/offers.js)
- [x] LT on the story shelf with the owner's targets (it was already an auto-shop T1 row; price 10 -> 15, grip 0.95 -> 1)
- [x] the AT life between LT and stock (already: LT 2, AT 1.2, stock 0.9)
- [x] the tire table shown to the owner (card feat401-lt-reward; no balancing pass needed)

## Log
- 2026-12-14: lane f401b. DEC-725: data/offers.js reward row `tireLT` (gates A, S, cat tires), beside tireOffroad. No item/thumb row exists for the AT in ledorepo items beyond its own `offroadtires` setup card; the LT has none (no art invented).
- 2026-12-14: lane f401. LT was already on the auto shop's shelf (data/shop-stock.js tireLT T1, weight 1) and the camp's tiers; no record keeps it off; it is not a mission reward (data/offers.js has no row). Set price 15, grip 1, desc. Mass 15 kg and life 2 kept.
- 2026-12-14: minted from the owner's inbox note.
- 2026-12-14: CLOSED. Price 10 → 15 and grip 0.95 → 1.0 (e2854b1a; 101 gates, smoke PASS); the A/S reward row (DEC-725, 63 gates)
  landed; 8002 rebuilt. Open for the owner: an LT setup card and thumbnail in the Items tab (the AT has one).
