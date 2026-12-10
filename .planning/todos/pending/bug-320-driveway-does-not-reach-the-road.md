---
id: BUG-320
type: bug
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "this one the driveway doesnt connect to the roads" (wip/bug-315/shots/jank/jank6-3743571790-high.png)
relates: BUG-315, DEC-673, FEAT-302, src/poi.js, src/road-carve.js
---
lane: unplaced

# BUG-320: An angled, far-set-back pad's driveway stops short of the road

## Next steps
Lane: find why, fix in the set-back search (BUG-315) so every set-back driveway meets the road's edge.

## Summary
On seed 3743571790 a residence (winnebago) at (-924.7, -110.8) is set back 8 m with the pad at yaw 30°, beside a road bend of
4.1° ("parallel" join). Its gravel driveway ends in the dirt short of the asphalt. Found in BUG-315's jank census (rank 6).

## Description
census3 row: set-back 8 m, yaw 30°, cut 2.21 m, bank 42.6°, grade 0.5 %, tilt 16.8 %, bend 4.1°, join "parallel". Likely suspects:
the driveway's road end is placed from the unslid / unyawed frame, or from the pad front at 3 m, while the pad sits 8 m back; or
the join on a bend uses the chord, not the road edge. Check every set-back pad: the driveway's road end lies on the road's edge
(within a few cm) and its ribbon covers the gap. MESH == PHYSICS: the ribbon is also the collider.

## Tracker
- [ ] Cause found on jank6
- [ ] Fixed in the search/driveway builder
- [ ] A headless check over the census seeds: every set-back driveway touches the road edge (max gap printed)
- [ ] poi-driveway and the affected gates green

## Files
`src/poi.js` · `src/road-carve.js` · `src/road.js` · `test/poi-driveway.mjs`

## Log
- 2026-12-09: minted from the owner's look at the jank sheet.
