---
id: BUG-321
type: bug
status: open
severity: minor
opened: 2026-12-10
source: BUG-320 lane finding (seed 4194356868, service station @ 52,1219)
relates: BUG-320, src/road.js
---
lane: unplaced

# BUG-321: road.queryNearest sticks to one centreline vertex, then steps back ~6 cm

## Next steps
Reproduce headless at the site below, fix the projection in road.js, check the gates that read queryNearest.

## Summary
Over about 0.5 m of travel, `road.queryNearest` (the nearest-point-on-road lookup in src/road.js) keeps returning one
centreline vertex, then jumps back by about 6 cm. A true distance to a polyline is continuous, so its 5 m distance contour
cannot jump like that.

## Description
Found by BUG-320's driveway-gap check, which read a false 0.16 m gap at the service station @ 52,1219 on seed 4194356868. The
driveway builder's own edge samples sit within 1 mm of the asphalt edge; the extra came from the check's re-measurement with
queryNearest. BUG-320's check now measures from the builder's samples, so nothing is blocked. Anything else that measures
distance-to-road with queryNearest near a vertex (prop clearance, POI siting, the GPS?) may carry the same few-cm error.

## Tracker
- [ ] Headless repro: the distance-5 m contour near 52,1219 (seed 4194356868) jumps 6 cm
- [ ] Fix: project onto both segments at a vertex and keep the nearer, or whatever the cause turns out to be
- [ ] Affected gates green; the fingerprint moves only if callers read a different nearest point (generator fix, not a refactor)

## Decisions

## Open questions

## Links
BUG-320 ticket Log.

## Files
src/road.js

## Log
- 2026-12-10: minted from BUG-320's lane report.
