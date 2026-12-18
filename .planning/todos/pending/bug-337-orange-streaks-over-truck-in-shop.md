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
BROWSER JOB: `node test/bug337-shop.mjs --fake-audio` (writes `wip/bug-337/`: scene.json, base.png, one shot per hidden suspect); the picture that loses the streaks names the system.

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
- 2026-12-18: lane b337 wrote test/bug337-shop.mjs (+ `window.__scene` dev handle in main.js); awaiting the browser run. Not the exhaust IR (audio). Suspects read: dirt-spray sparks (needs speed > 6.7 m/s, so unlikely parked), campfire flames (hidden unless a camp is up).
- 2026-12-18: filed from the FEAT-411 pictures.
