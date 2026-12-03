---
id: BUG-299
type: bug
status: open
severity: minor
opened: 2026-12-03
source: BUG-261 lane report (2026-12-03)
relates: BUG-261, src/road.js, test/bug261-step-census.mjs
---
lane: unplaced

# BUG-299: Ground step at a tunnel portal whose approach road rides on fill

## Next steps
An Opus lane confirms the cause, counts it on random seeds, and fixes it upstream if the fix is small.

## Summary
BUG-261's census found a 7.7 m ground step on a portal line, 16 m off the road, at seed 170475908 (-920, -1954). The
approach road rides on fill there. Inside the tunnel span the bore funnel's floor sits above the raw hill, so the funnel
falls back to the raw hill and the ground drops by the fill height at the portal line. BUG-261's fix (DEC-603) does not
touch it. One site, cause read from the agent's report, not yet confirmed in code.

## Description
Unknown: how common it is, and whether mesh, collider and height query agree there (MESH == PHYSICS).

## Tracker
- [ ] Cause confirmed (file:line)
- [ ] Count on random seeds
- [ ] Fix upstream, census reads 0 of this cause

## Decisions
None. DEC-603 (the funnel joins the neighbouring road's earthwork) and DEC-604 (a portal's mound face is designed) bind nearby code.

## Open questions
None yet.

## Links
- BUG-261 (landed 2026-12-03)

## Files
- `src/road.js` (`_boreNotchCS`, `_boreSkinCS`) · `test/bug261-step-census.mjs`

## Log
- 2026-12-03 — minted by the orchestrator from the BUG-261 lane report.
