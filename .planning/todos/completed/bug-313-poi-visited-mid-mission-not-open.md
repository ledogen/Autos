---
id: BUG-313
type: bug
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "Visiting a POI mid-mission should immediately render that place open so the player can shop while they're there."
relates: DEC-051, src/main.js, src/map2d.js, src/poi.js
---
lane: unplaced

# BUG-313: A place visited mid-mission does not open for shopping

## Next steps
A lane agent finds what holds a place shut when the player arrives holding a job, and fixes it (CarGame-feat366, :3887).

## Summary
Arriving at a POI while on a job does not make the place open to shop the way an arrival with no job does. DEC-051 says
holding a job never gates pumps, shops or camp: "holding a job changes what the player is doing, not what the world offers".

## Description
The owner's words name the symptom: the place is not "rendered open" right away. Which state is held is the first finding.
It may be the map's record of the place (its shop list or marker), the arrival card, or the shop/menu prompt.
Find every gate on `missionSystem.isOnJob()` / `missionSystem.state` that touches a POI arrival, a shop, or the map's
record of a visit. Leave alone any gate that belongs to the job's own destination (loading, delivery).

## Tracker
- [x] The held state found and named (file:line), in the Log
- [x] Arriving mid-job opens the place exactly as an arrival with no job does; the job is untouched
- [x] A check that fails on the old behaviour (a pure-node gate if the state is headless; else a smoke step the orchestrator runs)

## Files
`src/main.js` · `src/map2d.js` · `src/poi.js`

## Log
- 2026-12-09 (lane agent): NO gate on `isOnJob()` / `missionSystem.state` keeps a shop, pump or the map's record shut. Traced: `_serviceInReach`
  (main.js:4487) refuses only generating/offer/done; `_pumpInReach` (6512) has no job test; `_updateParkTriggers` (7043) runs pump, then shop
  BEFORE the giver branch, so a held job never reaches `_poiInReach`'s `!held` filter (6221-6233, BUG-291, giver cards only); the map's
  Shopping rows (`_boardView.shop` 5923, map2d `_refreshList` 1092) and diamonds (`_drawPois` 2951) read no job state; there is no
  "visited" or "open" state anywhere in src/ (grep). Camp/mom's door gates (6472, 7008) let a job in hand through (FEAT-113).
  Only residual: a POI that is also the job's own pickup (`_updateFetchPrompt` 6311, `_updateLinePrompt` 6261) spends the brake pull on
  the hand-over and returns true, so a shop at that stop opens only on the next pull. That is the job's destination logic: left alone,
  owner's call. Nothing changed in src/. Needs the owner's exact repro (which place, which job, what showed).
- 2026-12-09: minted from the tracker inbox (20261209072624-nqre).
- 2026-12-09: fix ec6c434a (main.js): `_shopAfterHand` set when `_updateFetchPrompt` hands over on the pull; `_updateParkTriggers` then lets the
  pump/shop branches answer (opening on the flag) and the pickup prompt / 4 s message step aside while a pump or shop is open or owed. Job logic
  untouched. run-all --changed=src/main.js --serial: all 12 gates green. Smoke step (orchestrator, not yet in cdp-smoke): story run, take a
  fetch/pickup job whose pickup POI is a store or gas station, park in its spot; assert mission acquired (item held, state running) AND
  `serviceScreen.isOpen` (or `fuelStop.isOpen` at a pump) with no second brake pull.
- 2026-12-09: orchestrator: the 'next stop' message no longer holds the brake where a pump or shop answers (ece96c28); smoke check (8cee2ff0) fails on the old main.js, passes on the fix. Landed with the main-check (smoke 48 steps + pad-e2e green). Closed.
