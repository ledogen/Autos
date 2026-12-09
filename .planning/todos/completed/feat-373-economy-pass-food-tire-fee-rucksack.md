---
id: FEAT-373
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — inbox "food should be 20% cheaper"; chat after a long run (seed 3536081374, days 6-9)
relates: DEC-656, DEC-657, DEC-658, DEC-662, DEC-487, FEAT-69, data/shop-stock.js, data/parts.js, src/service.js
---
lane: unplaced

# FEAT-373: Economy pass: food 20 % cheaper, a $2 tire install, the rucksack $15

## Next steps
A lane agent in CarGame-feat363 (:3924).

## Summary
Three of the owner's calls after a long run that leaned to catch-up: food × 0.8 (DEC-656), tire install labor $2 all told before
the day tier (DEC-657), the rucksack $20 → $15 (DEC-658, the number awaits the owner).

## Description
The owner's day-9 run log (wip copy: the orchestrator's scratchpad) spent $72 at one shop visit and ~$6 a burger against
~$4-5 a game hour of pay. Tire labor today: a loose tire onto a corner is 2 HUB + 2 BEAD (+ REPAIR_SETUP if it applies;
src/service.js says) — make the total exactly $2 before the tier. Keep the corner swap at the owner's "$1" (2 HUB) if the
numbers allow; say what moved. Food: every kind:'food' price × 0.8, rounded to the cent, the band test in test/inventory.mjs
moved with it (its order kept).

## Tracker
- [x] Food x 0.8, band test moved ($0.196-0.56 an hour, order kept)
- [x] A loose tire onto a corner costs $2 of service fees before the tier (BEAD $1 -> $0.50; HUB stays $0.50, corner swap stays $1)
- [x] Rucksack $15 (DEC-658, now standing)
- [x] Every price 10 % lower (DEC-662): PRICE_LEVEL 0.9 inside economy.js dayTierCurve; job pay untouched
- [x] Oil change $4 -> $3 and the air filter part x 0.75 ($2.50 -> $1.875), before the tier (DEC-664)
- [x] Affected gates green (see Log for the final RUN-ALL line)

## Files
`data/shop-stock.js` · `data/parts.js` · `src/service.js` · `test/inventory.mjs`

## Log
- 2026-12-09: minted.
- 2026-12-09 (lane agent): built on land/feat-373-economy-pass. Tire actions before -> after, before the tier: loose tire onto a
  corner $3 -> $2 (2 HUB + 2 BEAD); corner swap / mounted tire on $1 -> $1; mount or split $1 -> $0.50. Pay readers: only
  economy.js terms() (dayTier rides along but payTier = regionTier), so pay is untouched.
  Prices that do NOT ride the tier and so miss the 10 % cut: the haul stock price (offer-board stockPrice, scales with pay), job pay
  itself (intended), the start cash. Test pins moved only where the pin was the price or the tier: inventory (food, band, rucksack),
  shop-stock (chili dog 4.64), service (dinner meal $3.20), difficulty and economy (tier 0.9 at day 1, 1.31 at day 7, 1.80 at day 12,
  2.98 at day 20; pay checks stopped multiplying by dayTier, which is a pay number).
  Worked example, before -> after (tier old 1.00 day 1, 1.65 day 9; new 0.90 day 1, 1.49 day 9):
  burger $4.40 -> $3.17 (day 1), $7.26 -> $5.24 (day 9) · standard tire ($8) fitted on a corner $11.00 -> $9.00, $18.15 -> $14.90 ·
  oil change $4.00 -> $2.70, $6.60 -> $4.47 · air filter $2.50 -> $1.69, $4.13 -> $2.79 · rucksack $20.00 -> $13.50, $33.00 -> $22.35 ·
  a gallon of gas ($0.50 base, before the station factor) $0.50 -> $0.45, $0.83 -> $0.75.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
