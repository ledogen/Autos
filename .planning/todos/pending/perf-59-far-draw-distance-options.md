---
id: PERF-59
type: perf
status: open
severity: major
opened: 2026-12-14
source: owner inbox, 2026-12-14 — "There must be more tricks we can use to render further without any added performance cost. Lots of games have extremely far draw distances, we just need to create more LODs and potentially derez terrain generation. Send me a card with options and proposals."
relates: FEAT-188 (ridge silhouettes), FEAT-180, PERF-41, src/terrain.js
---

# PERF-59: render much further at no added cost (options for the owner)

## Next steps
- Lane (research, no build): measure today's view distance and its cost per quality level. Survey how long-draw games do
  it: terrain LOD rings or clipmaps, coarse far heightfields, impostors and billboards for trees and props, merged far
  meshes, horizon cards, fog and atmosphere tricks. Then write one owner card of options, each with its expected cost
  in ms and draw calls and its visual limits.

## Summary
The world ends about 160 m out on Normal (FEAT-188's survey). The owner wants a far horizon without a performance cost.

## Tracker
- [ ] today's view distance and cost measured per quality level
- [ ] the options card answered by the owner
- [ ] the pick built and benched (PERF-40 bench)

## Links
- FEAT-188 (ridge silhouettes, the far-terrain idea), FEAT-180 (fog)

## Log
- 2026-12-14: minted from the owner's inbox note.
