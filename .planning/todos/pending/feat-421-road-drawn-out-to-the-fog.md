---
id: FEAT-421
type: feature
status: open
severity: major
opened: 2026-12-22
source: owner, 2026-12-22 — "the road doesn't draw out as far as the terrain. I can see it dithering in up ahead. It needs to go all the way to the fog."
relates: DEC-816, src/road-mesh.js
---
lane: polish P1

# FEAT-421: The road is drawn out to the fog

## Next steps
Polish lane P1 has it (it already had road-mesh.js and the content-edge dissolve open). Lands when green.

## Summary
The road ribbon appears later than the terrain under it, so the driver sees it dither in ahead. It must be visible out to
where the fog hides the terrain. Draw-only: no colliders change (MESH == PHYSICS untouched).

## Tracker
- [ ] On a straight, the road is visible to the fog distance (3 random seeds, truck on the road).
- [ ] Frame cost and draw calls measured before and after (medians and worst).
