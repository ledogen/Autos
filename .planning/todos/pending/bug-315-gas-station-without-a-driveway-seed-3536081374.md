---
id: BUG-315
type: bug
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "the large station that also sells food, has a really messed up driveway. I wish that POI was set back from the road and had a driveway connecting it in because it's really hard to use that gas pump, especially if you're coming in from the uphill side. I almost flipped my truck. That's the main type of bug that driveways are supposed to fix."
relates: FEAT-302, DEC-440, DEC-474, DEC-517, src/poi.js, test/poi-driveway.mjs
---
lane: unplaced

# BUG-315: The big gas station on seed 3536081374 sits on the road with no driveway

## Next steps
An Opus lane agent (world-gen, DEC-193).

## Summary
On the owner's run (seed 3536081374, world settings terrain 100 / POI 100 / roads 180) the gas station is not set back with a
driveway; its pump is hard to reach, and from the uphill side the truck nearly rolls. FEAT-302's set-back falls back to the old
pad when a site fails its checks; find why this one did and fix the cause, not the one site.

## Description
World: `?seed=3536081374` with the run's world (worldTerrain 100, worldPoi 100, worldRoads 180: see how settings map to world
params in main.js / the runStart record). Find every gasStation; report which have a driveway and which fell back, and why
(the fallback reason). The owner's fuel stops in the log were at (-918, 122), a farm POI with a pump; the gas station itself
is for the lane to find. Then fix the fallback's cause so this station gets its set-back and driveway, holding
test/poi-driveway.mjs's checks (reachability, grade, cross slope, stalls, water) on its seeds plus this one.

## Tracker
- [ ] The station found; why it fell back, in the Log
- [ ] The cause fixed; this station set back with a driveway
- [ ] poi-driveway green on its seeds and this one; fingerprint diff explained

## Files
`src/poi.js` · `test/poi-driveway.mjs`

## Log
- 2026-12-09: minted.
