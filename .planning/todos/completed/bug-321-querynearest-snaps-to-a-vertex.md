---
id: BUG-321
type: bug
status: closed
severity: minor
opened: 2026-12-10
source: BUG-320 lane finding (seed 4194356868, service station @ 52,1219)
relates: BUG-320, src/road.js
---
lane: unplaced

# BUG-321: road.queryNearest sticks to one centreline vertex, then steps back ~6 cm

## Next steps
Fixed on land/bug-321-querynearest; land it, then close.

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
- [x] Headless repro: the distance-5 m contour near 52,1219 (seed 4194356868) jumps 6 cm (`test/bug321-nearest-repro.mjs`: −0.093 m)
- [x] Fix: at a slice's end sample, also refine the run's adjoining slice and keep the nearer projection
- [x] Gate: `test/query-nearest.mjs` walks every slice seam (fails on the old code, 0.193 m kink)
- [x] Affected gates green (RUN-ALL: all 103 gates green, 105/219 affected, browser gates skipped); the fingerprint moves only if callers read a different nearest point (generator fix, not a refactor)

## Decisions

## Open questions

## Links
BUG-320 ticket Log.

## Files
src/road.js

## Log
- 2026-12-10: minted from BUG-320's lane report.
- 2026-12-10: CAUSE: runs are sliced per tile; the refine projected only within the winning slice, so at its END sample the
  forward segment collapsed and the answer stuck to the shared end point (here the x=64 tile seam, arcS 346.68). FIX d6b912ae:
  refine the adjoining slice too. Repro worst 5 cm step −0.093 → −0.0013 m. Gate 8965bb66 seam walk. Fingerprint: poi + carve
  moved on the seed-6 and seed-11 story windows; network/profiles/junctions/surface/tiles/water/props identical.
  RUN-ALL --serial: all 103 gates green (tutorial-seed gate included).
- 2026-12-10: LANDED on main ae316df9 + c9730eff. Main-check: 103 affected gates green, pad-e2e green. The smoke's one error (story: the truck is not at the seed's spawn, pad step, seed 2196035950) reproduces on main BEFORE the merge too, so it is not this change: BUG-322.
