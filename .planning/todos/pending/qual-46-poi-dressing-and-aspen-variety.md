---
id: QUAL-46
type: quality
status: open
severity: minor
opened: 2026-12-21
source: visual audit 2026-12-22 (POIs on bare cut slopes; aspens look stamped out)
relates: FEAT-46, FEAT-71, FEAT-85, FEAT-06, src/props/prop-scatter.js, src/props/prop-palette.js, data/flora.js
---
lane: polish P4

# QUAL-46: POI pads get a backdrop; aspens stop looking stamped out

## Next steps
Orchestrator: land the branch when its gates are green, then move this to `completed/`.

## Summary
The pad grading left a raw cut and the scatter kept 9 m clear of it, so the places the player parks at most were the
barest in the world. Aspen trunks each carried one big black band and every canopy was the same egg.

## Description
- `scatter.poiDress` (`data/flora.js`): behind and beside every POI pad and route-house pad, a ring of the region's own
  trees (aspen / pine by the chunk scatter's rule), bushes, and sage / rye / grass on the cut itself, up to slope 0.42.
  Drawn per pad from its own seeded streams, kept by the chunk each piece lands in. Every other placement is unchanged.
- Never on a pad or its 2 m rim, never within 9 m of a road centerline (so not in the shoulder parking strip), nothing on
  the pad's road side. Trees and bushes (the only pieces with contact) stay 9 m off the pad and its driveway.
- Aspens: small two-triangle scars in place of whole-facet black patches, a five-sided uncapped trunk pays for them, and
  each of the four variants has its own crown shape. Triangles per trunk unchanged (12 n + 6).

## Tracker
- [x] Every POI has a backdrop and ground cover on its cut
- [x] 3 to 4 small trunk marks from any side, four crown shapes, no added triangles
- [ ] On main

## Decisions
- 2026-12-21, lane P4 (DEC-810): trees keep the scatter's 9 m pad clearance instead of standing right at the pad's back
  edge, because the road-intrusion sweep drops any chunk with a solid inside it.
- 2026-12-21, lane P4 (DEC-810): no new yard furniture. Residences and farms already have theirs (FEAT-71); no shipped
  pool is tagged for shops, and re-tagging an asset to make it appear is ruled out.

## Files
`data/flora.js` · `src/props/prop-scatter.js` · `src/props/prop-palette.js` · `src/props/prop-geometry.js` · `src/main.js` · `test/props.mjs`

## Log
- 2026-12-21: cost over the 27 POIs of seed 2728710297: +198 instances and +13.6 k triangles a POI on average (worst
  +17.5 k), on 45 to 134 k in the four chunks round it.
