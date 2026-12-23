---
id: FEAT-423
type: feature
status: open
severity: major
opened: 2026-12-23
source: owner, 2026-12-23 — "add visual cracks, cracks that are hot asphalt filled, the potholes with geometry, gravel roads and dirt roads. Gravel and dirt should be full stretches from node to node. ~20% of total network if they exist. Can't be too steep"
relates: FEAT-106, FEAT-38, src/road-surface.js, src/road-mesh.js, src/road-quality.js, src/tire.js, src/physics.js, src/par.js, src/autopilot.js
---
lane: RS1

# FEAT-423: Road surfaces: asphalt that shows its age, gravel and dirt roads

## Next steps
Lane: slice 4, the basic bumps. Slices 5 and 6 come after the alpha.

## Summary
Asphalt shows its age, about a fifth of the story region's roads are gravel or dirt, and those roads grip less, roll heavier and
are priced into par. DEC-838.

## Description
The build plan is the scoping report's (RS0, 2026-12-23): six slices, ordered by value per risk.

1. Asphalt you can read: tone, cracks, tar lines, patches. Look only.
2. Gravel and dirt roads exist: whole roads, node to node, picked from the seed.
3. They grip less and roll heavier; par, the speed signs and the bots know.
4. The basic bumps: one roughness per surface; rows every 1 m on loose roads.
5. Washboard and ruts.
6. Potholes with geometry (FEAT-106).

## Tracker
- [x] Slice 1: asphalt you can read.
- [ ] Slice 2: gravel and dirt roads exist.
- [ ] Slice 3: loose roads grip less, and par knows.
- [ ] Slice 4: the basic bumps.
- [ ] Slice 5: washboard and ruts.
- [ ] Slice 6: potholes with geometry (FEAT-106).

## Decisions
- 2026-12-23, owner (DEC-838): "~20% of total network if they exist. Can't be too steep some roads are already hard enough to get
  up"; "Par will also be affected"; "I'll leave it up to you how much to build".

## Files
`src/road-surface.js` · `data/road-surface.js` · `src/road-mesh.js` · `src/road-quality.js` · `src/road.js`

## Log
- 2026-12-23: slice 1 built.
