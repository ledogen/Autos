---
id: BUG-299
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: BUG-261 lane report (2026-12-03)
relates: BUG-261, src/road.js, test/bug261-step-census.mjs
---
lane: unplaced

# BUG-299: Ground step at a tunnel portal whose approach road rides on fill

## Next steps
Built on `land/bug-299-portal-fill-step`; landing review by the orchestrator. Then close. Owner look (optional): the
before/after pair in `wip/bug-299/` (main checkout).

## Summary
BUG-261's census found a 7.7 m ground step on a portal line, 16 m off the road, at seed 170475908 (-920, -1954). The
approach road rides on fill there. Inside the tunnel span the bore funnel's floor sits above the raw hill, so the funnel
falls back to the raw hill and the ground drops by the fill height at the portal line. BUG-261's fix (DEC-603) does not
touch it. One site, cause read from the agent's report, not yet confirmed in code.

## Description
**Cause (confirmed 2026-12-03).** `src/road.js` `_boreNotchCS`: the funnel lifts the open cut's floor by dIn·1.2 and
returns raw once the lifted floor is at or above raw. Where the approach rides on FILL (design above raw: the downhill side
of a sidehill portal) that test is true at dIn = 0, so the ground went raw AT the portal line and dropped by the fill
height. Real terrain, not a census artifact: the mesh draws it (mesh == height query at the site).
**Second fault, same place (MESH ≠ PHYSICS).** `_sampleCarve`'s bore ownership (`queryY < topY`) took every probe below the
crown at ANY lateral, so a wheel resting on the visible ground beside the tube read the open cut's full fill: an invisible
bank up to 8.5 m above the mesh and the engine heightfield, all along the span (6,871 of 176,000 grid points beside tubes
on 13 worlds, worst 12.6 m). The bored-rival rule in `_carveCrossSectionBlended` had the same hole.
**Count (13 worlds: the find + 12 random, every surface portal, 80 m window):** 11 portal-fill steps (8 on the 12 random
worlds, 0.67 per world), median 1.96 m, worst 7.72 m, 16–30 m off the road centreline.

## Tracker
- [x] Cause confirmed (file:line) — `_boreNotchCS` fill test; plus the bore ownership at every lateral (MESH ≠ PHYSICS)
- [x] Count on random seeds — 11 on 13 worlds, median 1.96 m, worst 7.72 m
- [x] Fix upstream, census reads 0 of this cause — 11 → 0; mesh vs wheel contact beside the tube 6,871 → 0 points
- [ ] Landed on main

## Decisions
Lane, 2026-12-03 (no owner call needed, no param): the fill runs on into the span and ends at its own fill slope
(`roadFillSlope`, 3:1), the same slope the FEAT-10 bank uses; a probe below the crown is the tube's only within the tube +
its mound (`tunnelBoreRadius + BORE_MOUND_M`, 9.5 m), the line the mound, the union's deck and the census already use. DEC-603 (the funnel joins the neighbouring road's earthwork) and DEC-604 (a portal's mound face is designed) bind nearby code.

## Open questions
None.

## Links
- BUG-261 (landed 2026-12-03)

## Files
- `src/road.js` (`_boreNotchCS`, `_boreSkinCS`) · `test/bug261-step-census.mjs`

## Log
- 2026-12-03 — minted by the orchestrator from the BUG-261 lane report.
- 2026-12-03 — fixed on `land/bug-299-portal-fill-step` (38382ae0, a07cba85; census cause `portalFill` d01467d5). Portal census
  (`wip/bug-299/portal-census.mjs`) portalFill 11 → 0, every other cause unchanged; step census 25 → 21/world (portalFill
  4.1 → 0). fingerprint-world: surface + carve differ on 2 windows, rest identical; physics identical. Unverified: no drive.
- 2026-12-03 — landed on main 47aef38c; combined check green (102 gates, smoke 48 steps, pad ALL OK). Closed. Not driven by anyone.
