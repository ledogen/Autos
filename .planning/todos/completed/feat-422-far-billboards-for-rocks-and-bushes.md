---
id: FEAT-422
type: feature
status: closed
severity: minor
opened: 2026-12-22
source: owner, 2026-12-22 — "we have billboards for trees. Can you look into getting them for rocks and bushes as well? Doesn't necessarily have to be to the border. Just something."
relates: DEC-816, src/props/prop-impostor.js, src/props/prop-system.js
---
lane: polish P7

# FEAT-422: Far billboards for rocks and bushes

## Next steps
Built on lane P7, waiting to land. Close when it is on main.

## Summary
Trees have far billboards; rocks and bushes do not, so they appear near the truck while the hills beyond stay bare. Extend
the same system to them. It does not have to reach the far border.

## Tracker
- [x] Rocks and bushes above a size floor have a billboard band beyond their real-mesh radius.
- [x] The far end dissolves; the mesh → billboard swap is the trees' own whole-chunk swap (no cross-fade), at 128 m or more; cost measured before and after (medians and worst).

## Decisions
- Band (DEC-810, agent): 3D to the prop ring (Normal 128–192 m), billboards from there to 450 m on Normal, High and Ultra, dissolved over
  the last 50 m (`FAR_BLOB_REACH`, prop-system.js). Before, Normal dissolved them between 120 and 184 m. Low keeps its old 56–120 m dissolve.
- Size floor: 2 m drawn width (`FAR_BLOB_MIN`) in the far set. No far pebbles, medium rocks, grass or logs.
- Boulders stay 3D all the way out (the owner's 2026-07-18 call: a boulder reads badly as an upright quad).
- Rocks and bushes are baked from 25° above: baked level, only their dark flanks showed and far slopes read as black discs.
- The zone rocks (the litter pass, ~4 in 5 of the rocks on a slope) are in the far set too, or the far slopes would fill in on approach.

## Links
DEC-732, DEC-733, DEC-807, PERF-59 (the far forest this extends), PERF-21 (the billboards).

## Files
src/props/prop-system.js, src/props/prop-impostor.js, src/terrain-far.js (`farTreesOfChunk`), src/main.js (3 lines), test/far-forest.mjs

## Log
- 2026-12-22 (lane P7): A/B story drives on Normal, seed 1768572700, 260 s, after vs before (median / p95 / worst second): draw calls
  150/205/211 vs 137/183/200; triangles 870/914/924 k vs 863/906/921 k; main-thread loop 4.3/10.6/13.6 vs 4.7/10.3/11.4 ms a frame; prop update
  0.05/2.07/2.77 vs 0.05/1.91/2.54 ms; 60 fps both. n = 1, and the bench marks both sessions INVALID (1.9 and 2.0 km, under its 2.17 km floor).
  Far instances at nine spots: 1.0–2.0 k before, 4.2–6.4 k after. Worker: +0.6 ms per far chunk (0.12 → ~0.7), nothing on the main thread's scatter.
