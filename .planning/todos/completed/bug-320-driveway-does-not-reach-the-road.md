---
id: BUG-320
type: bug
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "this one the driveway doesnt connect to the roads" (wip/bug-315/shots/jank/jank6-3743571790-high.png)
relates: BUG-315, DEC-673, FEAT-302, src/poi.js, src/road-carve.js
---
lane: unplaced

# BUG-320: An angled, far-set-back pad's driveway stops short of the road

## Next steps
Fixed on land/bug-320-driveway-reach; awaiting the orchestrator's shots (jank6 + the two trailer homes) and landing.

## Summary
On seed 3743571790 a residence (winnebago) at (-924.7, -110.8) is set back 8 m with the pad at yaw 30°, beside a road bend of
4.1° ("parallel" join). Its gravel driveway ends in the dirt short of the asphalt. Found in BUG-315's jank census (rank 6).

## Description
census3 row: set-back 8 m, yaw 30°, cut 2.21 m, bank 42.6°, grade 0.5 %, tilt 16.8 %, bend 4.1°, join "parallel". Likely suspects:
the driveway's road end is placed from the unslid / unyawed frame, or from the pad front at 3 m, while the pad sits 8 m back; or
the join on a bend uses the chord, not the road edge. Check every set-back pad: the driveway's road end lies on the road's edge
(within a few cm) and its ribbon covers the gap. MESH == PHYSICS: the ribbon is also the collider.

## Tracker
- [x] Cause found on jank6: driveRibbon laid every row from the edge at the mouth's MIDDLE; on a 30° pad the edge runs diagonally, so one side stopped (hw + flare)·tan 30° = 2.1 m short and the other's flare pinched
- [x] Fixed: ribbon columns start at their own edge (road-carve.js); edge search takes a Newton step (poi.js _driveEdges); every shape must land ≥ 1 m off the pad front and keep grade 25 % (ramps 15 %) / cross slope 15 % (or road + 2.5 %), else the next shape; _siteAt rejects a candidate whose middle mouth fails
- [x] Headless check (poi-driveway 6): road end on the edge, gap from it, no uncovered footprint; `--census` = the 12-seed sweep
- [x] poi-driveway and the affected gates green (census PASS; RUN-ALL: all 103 gates green)

## Files
`src/poi.js` · `src/road-carve.js` · `src/road.js` · `test/poi-driveway.mjs`

## Log
- 2026-12-09: minted from the owner's look at the jank sheet.
- 2026-12-10: 9fe40386 ribbon per-column edge + Newton edge step; 75bcd878 shape-loop limits + search rejection; gate 731f6642/0b0b7e1f.
  `--census` (166 driveways, 12 seeds): gap before ≥ 2.1 m (flare tips never reached: 6.02 cap) → 0.08 m; uncovered 0.00 m²; grade 34.9 → 19.5 %,
  cross slope 58.1 → 20.9 % (beside a 20.8 % road). Fit labels unchanged; both trailer homes (3382025844 @ 288,619; 3268461744 @ -1860,655) fell to a
  gentler parallel variant; one barn re-sited 2 m. jank6's U is the designed straight-across parallel shape, not a hole.
- 2026-12-10: LANDED (merge 32f9308a). Main: 105 gates green, smoke 49 steps, pad-e2e ALL OK. jank6 shot: both legs reach the asphalt.
