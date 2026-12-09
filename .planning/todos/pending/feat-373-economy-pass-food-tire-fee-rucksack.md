---
id: FEAT-373
type: feature
status: open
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
- [ ] Food × 0.8, band test moved
- [ ] A loose tire onto a corner costs $2 of service fees before the tier; a worked example in the Log
- [ ] Rucksack $15
- [ ] Every price 10 % lower (DEC-662): ONE price level, 0.9, applied in economy.js dayTierCurve (every difficulty's curve), not
      per price; job pay untouched. A worked example in the Log: day 1 and day 9, a burger, a standard tire fitted, an oil change
- [ ] Affected gates green

## Files
`data/shop-stock.js` · `data/parts.js` · `src/service.js` · `test/inventory.mjs`

## Log
- 2026-12-09: minted.
