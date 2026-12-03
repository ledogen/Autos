---
id: BUG-292
type: bug
status: closed
severity: minor
opened: 2026-12-01
source: BUG-277 census (lane agent, 2026-12-01)
relates: BUG-277, src/road.js, test/bank-reversal-census.mjs
---
lane: unplaced

# BUG-292: The off-centre deck steps at each centre-line vertex on a graded road

## Next steps
**Measured 2026-12-02: the step is not in the deck. It is in the census's sampling frame.** Owner's pick (orchestrator relays):
1. Close BUG-292 as an instrument artifact; keep the two census fixes on `land/bug-292-vertex-steps` (test-only, recommended).
2. Or keep it open: there is nothing in `src/` to cure, so no prototype was built (a cure would move nothing the wheel rides).
Two real, separate finds the census surfaced, each worth its own ticket if the owner wants them (see Description):
a 15 cm deck drop at 28 points (= roadClearanceMargin), and centre-line grade breaks up to ~19 % inside 8 m (DEC-065 / DEC-409 ground).
Sheet: `/Users/ledogen/CodeShit/CarGame/wip/bug-292-sheets/bug292-wheel-trace.png` (+ .svg).

## Summary
The claimed step (2·l·tan(φ/2)·grade at each centre-line vertex) does not exist in the deck the wheels ride, nor in the
ribbon mesh or the collider. Every surface reader resolves a point onto the run's ANALYTIC centre line (`_refineFrame`,
`src/road.js:8954`; the ribbon frames its sections on the same tangent, `runFrameAt` `src/road.js:13930`, BUG-153), and that
curve has no vertices. The step lives in `test/bank-reversal-census.mjs:78-79` (before this branch): it placed each wheel
point on the POLYLINE with the normal of a ±0.25 m chord, which swings by φ across a vertex, so the off-centre point jumped
2·l·tan(φ/2) along the road (backwards on the inside of the bend). The closed form describes that frame exactly (ratio
1.09 median), and on the wheel path that holds its lane the step is 0.0 cm.

## Description
### Census, 2026-12-02 (`node test/vertex-step-census.mjs`, ~3 min)
BUG-277's 12 random seeds (1125229830, 3171546449, 2464351733, 4271510899, 992939583, 2124104682, 2736698254, 3154372469,
3901925821, 2567370235, 1603405461, 3167574237), alpha region, plain road (≥ 30 m from run ends, no tunnel, every point
resolving onto its own run): 123 270 vertices, 492.6 km. Step J = the jump across the vertex left after removing the local
slope (δ 0.3 m), worst of ±l. "chord" = the old census frame; "analytic" = a wheel on the analytic centre line.

| frame, l | median | p90 | p99 | worst | per km > 2 / 5 / 10 cm |
|---|---|---|---|---|---|
| chord 0.7 m | 0.0 | 0.5 | 3.5 | 9.7 | 5.08 / 0.98 / 0.00 |
| chord 1.8 m | 0.1 | 1.3 | 9.8 | 27.6 | 13.96 / 5.47 / 2.41 |
| chord 3.215 m | 0.2 | 2.3 | 19.6 | 57.9 | 29.69 / 9.85 / 5.12 |
| analytic 0.7 / 1.8 / 3.215 m | 0.0 | 0.0 | 0.1 | 15.0 | 0.04–0.07 / 0.04–0.06 / 0.01–0.02 |

Chord-frame step / closed form at l 3.215 (|φ| ≥ 3°, |grade| ≥ 3 %, n 12 348): median 1.087, p10–p90 1.03–1.37. The big
chord steps are sharp vertices on steep road (|φ| median 9.5°, |grade| median 19.6 %; worst 57.9 cm at φ 19°, grade 38 %,
seed 992939583) and the analytic step at those same vertices is 0.0 cm. Site check (seed 3872516096, v124/v125): on a 2 cm
grid of fixed world points the in-lane deck's worst neighbour difference is 0.7 cm (= its 33 % combined slope × 2 cm).

**Effect on BUG-277's numbers** (bank census rerun with the analytic frame, this branch): reversal, in lane, whole track,
built: 5.3 / 9.5 / 29.2 cm → 4.5 / 7.7 / 29.2 cm, > 0.3 g 42 % → 27 %. The 29 cm worst does NOT move: it is not a vertex step.
The all-plain-road worst (35–37 cm) is the same at 0.7 m and 3.2 m, so it is the centre line's own profile.

### Two real finds, not this bug
- **15 cm deck drop, 28 points in 492 km** (the analytic-frame steps ≥ 5 cm are all 14.9–15.1 cm = roadClearanceMargin).
  One checked: seed 3167574237, run g:-698084,-2036553,-1:-1,-3,2 at 40.6 m, l −3.215: `analyticHeight` reads
  `sampleRoadTopY` − 0.15 for 1 m, then equals it — the wheel deck dips to the dirt grade near a junction apron. Others
  mid-run (seed 1603405461 run g:2,1,1:1831365,1513527,-1 at 651.6 / 671.5 m). Unexplained; needs its own ticket.
- **Centre-line grade breaks**: worst in-lane 8 m bump 42.6 cm, seed 2464351733 run g:2,1,0:1722947,897314,-1 at 394.5 m,
  a straight where the grade goes 6 → 13 → 25 % within ±4 m. Profile ground: DEC-065 (no smoother), DEC-409 (recovery).

## Tracker
- [x] Mechanism checked: NOT in `src/` (mesh, collider, wheel deck all on the analytic centre line); it was the census's chord frame
- [x] Census over 12 random seeds, both frames (`test/vertex-step-census.mjs`); bank census moved to the analytic frame
- [ ] Owner: close as instrument artifact (recommended), or keep open
- [ ] Owner: open tickets for the 15 cm drop and the grade breaks?

## Decisions
- DEC-065: never re-add a longitudinal grade smoother. A fix here must not be one.

## Open questions

## Links
- BUG-277 (bank slew corners, the other half of the same wheel-track census)

## Files
- `src/road.js` (read only) · `test/bank-reversal-census.mjs` · `test/vertex-step-census.mjs` (new, rainy-day)

## Log
- 2026-12-01 — minted by the orchestrator from the BUG-277 lane report.
- 2026-12-02 — lane agent, branch `land/bug-292-vertex-steps`: no step in the deck; artifact of the census frame. New census +
  bank census frame fix (test only, no src change). Gates: none cover the two scripts; ribbon-frame (MESH == PHYSICS) green.
  Unverified: the 15 cm drop's cause (one site looked at); no Chrome captures (nothing to show: the mesh is the deck).
