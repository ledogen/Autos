---
id: FEAT-421
type: feature
status: completed
severity: major
opened: 2026-12-22
source: owner, 2026-12-22 — "the road doesn't draw out as far as the terrain. I can see it dithering in up ahead. It needs to go all the way to the fog."
relates: DEC-816, src/road-mesh.js
---
lane: polish P1

# FEAT-421: The road is drawn out to the fog

## Next steps
None.

## Summary
The road ribbon appears later than the terrain under it, so the driver sees it dither in ahead. It must be visible out to
where the fog hides the terrain. Draw-only: no colliders change (MESH == PHYSICS untouched).

## Tracker
- [x] On a straight, the road is visible to the fog distance (3 random seeds, truck on the road).
- [x] Frame cost and draw calls measured before and after (medians and worst).

## Files
`src/terrain-far.js` (farRoadRibbon), `src/terrain.js` (_farRoads), `src/road-mesh.js`, gate `test/terrain-far.mjs` part 3.

## Log
- 2026-12-22 (polish lane P1): RESOLVED. How it works is in PERF-59's log. Normal, chase view, truck on the road, seeds
  2728710297 / 1193926225 / 3235915338. Farthest road seen: 170 / 176 / 176 m before, 486 / 490 / 454 m after (fog closes at 494 m).
  Draw calls: median 96 / 100 / 109 → 99 / 101 / 110, worst 148 / 123 / 159 → 150 / 124 / 160. Terrain main-thread ms a frame flying
  30 m/s: median 0.1 or less in both, p99 6.2 / 5.5 / 4.4 → 4.4 / 4.0 / 3.7, worst 8.6 / 7.5 / 10.9 → 5.8 / 5.8 / 9.9 (no added cost
  above the run-to-run noise). GPU −0.4 % near, −0.7 % vista (4 reps, seed 1193926225): no measurable change.
