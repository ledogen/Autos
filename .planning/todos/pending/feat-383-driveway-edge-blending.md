---
id: FEAT-383
type: feature
status: open
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 — "start some additional work to do better edge blending on the driveway they do stick out a little too much. maybe dither the edges? maybe just a crossfade is fine too."
relates: BUG-315, FEAT-302, DEC-517, ART-STYLE.md, src/main.js (_driveCut / _driveGeos), src/road-carve.js driveRibbon
---
lane: unplaced

# FEAT-383: Blend the driveway's edges into the ground

## Next steps
After BUG-320 (same code). A lane tries the options on the jank sites and puts before/after pictures to the owner.

## Summary
The gravel driveway (a ribbon 2 cm over the carved ground, in the terrain's own shader) has hard edges and stands out. Soften
the edge into the surrounding ground.

## Description
Options, cheapest first:
- **Dithered edge** (the owner's idea): the ribbon's outer ~0.5 m discards pixels by a screen-space ordered-dither threshold
  that rises toward the edge. Stays opaque (no transparency sorting), reads as a scatter of gravel into dirt.
- **Crossfade**: blend the ribbon's colour/surface toward the ground's over the edge band (per-vertex weight on extra edge
  vertices). Needs the ground colour under it: same shader, so feasible.
- **Paint it into the terrain**: draw the driveway's gravel into the terrain's own surface weights with a soft falloff, so the
  ground itself fades; the ribbon stays only as the collider (MESH == PHYSICS holds: same vertices). Probably the cleanest
  long-term look, a bigger change.
ART-STYLE.md: flat colours, faceted. Check the edge treatment keeps the faceted look. Physics is untouched (the collider is the ribbon).

## Tracker
- [ ] Options tried on 3 sites (jank sheet), before/after pictures to the owner
- [ ] The pick built; perf unchanged (draw calls, shader cost)

## Files
`src/main.js` · `src/road-carve.js` · the terrain shader

## Log
- 2026-12-09: minted from the owner's request.
