---
id: BUG-313
type: bug
status: open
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
- [ ] The held state found and named (file:line), in the Log
- [ ] Arriving mid-job opens the place exactly as an arrival with no job does; the job is untouched
- [ ] A check that fails on the old behaviour (a pure-node gate if the state is headless; else a smoke step the orchestrator runs)

## Files
`src/main.js` · `src/map2d.js` · `src/poi.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209072624-nqre).
