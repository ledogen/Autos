---
id: BUG-298
type: bug
status: open
severity: minor
opened: 2026-12-02
source: BUG-292 census (lane agent, 2026-12-02)
relates: BUG-292, src/road.js, test/vertex-step-census.mjs
---
lane: unplaced

# BUG-298: The wheel deck reads 15 cm low for about 1 m near a junction apron

## Next steps
Unassigned (engine & world lane). First: find the cause at the one checked site, then say whether mesh and collider drop too.

## Summary
The corrected census (`node test/vertex-step-census.mjs`) found 28 points in 492.6 km over 12 random seeds where the
wheel deck drops by 14.9 to 15.1 cm, which equals `roadClearanceMargin`. One site checked: seed 3167574237, run
`g:-698084,-2036553,-1:-1,-3,2` at 40.6 m, lateral offset -3.215 m, near a junction apron. There the deck reads the
road top minus 0.15 m for about 1 m. Cause unverified.

## Description
Unknown whether the visible mesh and the collider drop too (MESH == PHYSICS), or only the height query does.

## Tracker
- [ ] Cause found (file:line)
- [ ] Mesh, collider and height query compared at the site
- [ ] Fix upstream, census reads 0 such points

## Decisions
None.

## Open questions
None yet.

## Links
- BUG-292 (closed: its step was a measurement fault; this find came from its census)

## Files
- `src/road.js` · `test/vertex-step-census.mjs`

## Log
- 2026-12-02 — minted by the orchestrator from the BUG-292 lane report.
