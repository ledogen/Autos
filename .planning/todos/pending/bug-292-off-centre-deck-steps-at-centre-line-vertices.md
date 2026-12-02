---
id: BUG-292
type: bug
status: open
severity: minor
opened: 2026-12-01
source: BUG-277 census (lane agent, 2026-12-01)
relates: BUG-277, src/road.js, test/bank-reversal-census.mjs
---
lane: unplaced

# BUG-292: The off-centre deck steps at each centre-line vertex on a graded road

## Next steps
Unassigned (engine & world lane). First: confirm the mechanism in `src/road.js` (how the deck's cross-section is swept
across a centre-line vertex) and a census of step height over random seeds. Then propose the upstream fix.

## Summary
The BUG-277 census found a second, separate bump. At each vertex of the road's centre line, the deck away from the
centre steps in height by 2·l·tan(φ/2)·grade, where l is the lateral offset, φ the vertex's deflection angle and grade
the road's slope there. Measured 13 cm at the inner lane wheel (φ 15.5°, grade 15.4 %); the closed form gives 13.5 cm.
It sets the 29 cm worst whole-track bump in that census, and no bank cure moves it.

## Description
Reading of the closed form: the cross-section is laid perpendicular to each centre-line segment, so across a vertex the
inner track's station jumps by 2·l·tan(φ/2), and on a grade a jump in station is a jump in height. Not yet confirmed in
the code. One reading only (one site quoted); the census in `test/bank-reversal-census.mjs` holds the whole-track
numbers (in lane 9.2 / 15.2 / 19.0 / 29.3 cm median / p90 / p99 / worst over 477 km, 12 random seeds).

## Tracker
- [ ] Mechanism confirmed in `src/road.js`
- [ ] Census of the step over random seeds, separated from the bank part
- [ ] Fix proposed (owner call if it changes road shape)

## Decisions
- DEC-065: never re-add a longitudinal grade smoother. A fix here must not be one.

## Open questions

## Links
- BUG-277 (bank slew corners, the other half of the same wheel-track census)

## Files
- `src/road.js` · `test/bank-reversal-census.mjs`

## Log
- 2026-12-01 — minted by the orchestrator from the BUG-277 lane report.
