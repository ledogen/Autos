---
id: BUG-337
type: bug
status: open
severity: minor
opened: 2026-12-18
source: orchestrator, FEAT-411 shop pictures 2026-12-18
relates: FEAT-411
---

# BUG-337: orange vertical streaks drawn over the truck on the shop lift

## Next steps
Shoot the shop once with the truck hidden, then once with dust / dirt spray off, to find which system draws them.

## Summary
In every FEAT-411 shop picture, orange vertical streaks (flame-like) cross the truck on the lift.

## Description
Seen in `wip/FEAT-411/shop-name-scroll-1s.png`, `maint-engine-row.png` and lane f411b's earlier `truck-100-lift.png`, so it predates
FEAT-411 items 3–4 (which touched only DOM, CSS and `src/dyno.js`). A grep of `src/` for flame / ember / heat / smoke emitters near the
lift found none. Guesses, not confirmed: the baked garage-interior model, or the dust / dirt-spray sheets (`src/dust.js`, `src/dirt-spray.js`).

## Tracker
- [ ] Source found
- [ ] Fixed, shop picture clean

## Decisions

## Open questions

## Links
FEAT-411

## Files

## Log
- 2026-12-18: filed from the FEAT-411 pictures.
