---
id: BUG-333
type: bug
status: open
severity: minor
opened: 2026-12-16
source: owner, 2026-12-16 (PERF-59 LOD dive, misses) — "i like the way the 3d trees look and the 2d billboards are almost right i feel like they dont get lit quite the same way as the 3d trees so look into that. its particularly noticeable at pop in"
relates: PERF-59, PERF-21, BUG-96, src/props/prop-impostor.js, src/props/prop-system.js
---
lane: unplaced

# BUG-333: Tree billboards are lit a little differently from the 3D trees; it shows at the swap

## Next steps
A lane measures the billboard vs 3D shade of the same tree at the swap distance (sun at several hours), finds which lighting term differs, and fixes it in the impostor shader.

## Summary
The PERF-21 billboards rebuild normals from a baked atlas and light them live (BUG-96), but they still don't match the 3D trees.
The difference is clearest at the 3D↔billboard swap, which PERF-59's thinner fog now leaves in plain view.

## Tracker
- [ ] Headless or browser measurement: the same tree's mean colour as 3D vs billboard at the swap, several sun angles
- [ ] The differing term(s) named (sun, hemisphere/ambient, shadow, tint, fog, tone mapping)
- [ ] Fixed; the shots show no step at the swap

## Links
- Dive `.planning/dives/PERF-59-lod-strategy.html` (misses answer); DEC-733.

## Log
- 2026-12-16: filed from the owner's dive note.
