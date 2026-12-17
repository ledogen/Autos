---
id: DEC-726
status: superseded
decided: 2026-12-14
area: perf
governs: PERF-59, FEAT-188, src/terrain.js, far terrain, view distance, fog
supersedes:
---

# DEC-726: Far draw distance: build A (far ring to the haze), then C (ridge bands), then B (rings to 4 km), then D (far roads)

**Ruling.** Owner, card perf59-far-draw, 2026-12-14: "A, then C, then B, then D (recommended)". A: a coarse far ring from the same
height(), built in the worker and rebuilt cold every load, out to where today's haze closes (~450 m Normal, ~700 m High, ~990 m
Ultra), with trees, POIs and roads faded in at the built edge. C: FEAT-188's ridge bands to 12 km. B: nested rings to 4 km with a
distance-and-height fog. D: far roads as thin lines (story mode).

**Why.** A is expected to cost no GPU time (it covers fog and sky pixels) and its mesh becomes B's inner ring.

**Replaces.** FEAT-188's 11-08 note ("post-alpha, higher settings only") as to order; DEC-057 (cold generation) stands.

**Source.** Card perf59-far-draw (owner, 2026-12-14). Owner's pick; the options are the agent's wording.
