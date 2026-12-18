---
id: BUG-337
type: bug
status: done
severity: minor
opened: 2026-12-18
source: orchestrator, FEAT-411 shop pictures 2026-12-18
relates: FEAT-411
---

# BUG-337: orange vertical streaks drawn over the truck on the shop lift

## Next steps
Proof shot: `node test/feat411-shots.mjs --out=<homedir>/CodeShit/CarGame/wip/bug-337` and look at maint-engine-row.png.

## Summary
In every FEAT-411 shop picture, orange vertical streaks (flame-like) cross the truck on the lift.

## Description
Seen in `wip/FEAT-411/shop-name-scroll-1s.png`, `maint-engine-row.png` and lane f411b's earlier `truck-100-lift.png`, so it predates
FEAT-411 items 3–4 (which touched only DOM, CSS and `src/dyno.js`). A grep of `src/` for flame / ember / heat / smoke emitters near the
lift found none. Guesses, not confirmed: the baked garage-interior model, or the dust / dirt-spray sheets (`src/dust.js`, `src/dirt-spray.js`).

## Tracker
- [x] Source found: the POI's orange park-box curtain (src/main.js _updateMissionRings, FEAT-415 strand look) round the lift, camera inside it
- [ ] Fixed, shop picture clean (fix in: ring hidden while the service screen is open; proof shot pending)

## Decisions

## Open questions

## Links
FEAT-411

## Files

## Log
- 2026-12-18: lane b337 wrote test/bug337-shop.mjs (+ `window.__scene` dev handle in main.js); awaiting the browser run. Not the exhaust IR (audio). Suspects read: dirt-spray sparks (needs speed > 6.7 m/s, so unlikely parked), campfire flames (hidden unless a camp is up).
- 2026-12-18: cause = poi-markers group's park-box curtain (patchCurtain strands) drawn while the truck is parked inside it. Fix: hidden while serviceScreen.isOpen. Probe script and dev handle removed.
- 2026-12-18: filed from the FEAT-411 pictures.
- 2026-12-18 (orchestrator): proof shot clean (wip/bug-337/maint-engine-row.png), smoke + pad green; landed.
