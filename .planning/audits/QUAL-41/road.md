# QUAL-41 bug hunt — slice `road`

Covered: every change of 2026-12-09/10 to the slice, read line by line against all of its inputs, then put through a
headless check against a fresh instance. Those changes are 3245d192 (pad-surface reuse cache), 90e13cad (crossings shipped
in the export), c9fdab07 (adopt keeps the export's typed arrays), d00ec893 (the boreShadeAt skip), d6b912ae (BUG-321's
queryNearest seam refine), 87333406 + bbec7fd6 (shared pad shader key, the bore-material singletons) and c76bf9a7 (ring
sync on the live chunk map). Read in full: road-network-client.js, road-network-worker.js, road-worker.js,
road-route-worker.js, road-graph.js, road-quality.js, alignment.js, seed.js, stream-budget.js, stream-priority.js,
gen-hold.js, world-validate.js and road-carve.js. Read in part: centerline.js (Centerline, CenterlineCurve) and
road-signs.js (the hazard readings). In road.js I read these sections: exportNetwork/adoptNetwork, storyTrim/
addStoryRun/storyRoadsDone, _detectJunctions, _detectNodeJunctions, _sliceNetwork, _resolveCellCands, _resolveRoadSurface
(candidate gathering), carveHint, the bore-shade chain, _junctionPadCarve, the solved pad (_nodeSurfaceTop →
_buildPadSurface), queryNearest's refine, invalidateCache/_invalidateProto, and the rev-keyed memo inventory. Not covered:
corridor-router.js internals, most of road-mesh.js geometry, and the v2 plan layer (road.js ~3300–7900).

**Result: no proven bug.** Every cache key added today was checked against every input of what it caches, and
two headless repros found no case where the cached answer and a fresh one differ (below). Nothing found elsewhere
reached the evidence bar. The candidates I traced and dropped are listed under "Checked and fine" so nobody re-hunts them.

## Findings

None.

## Repro evidence for today's changes

Scripts: `/private/tmp/claude-501/s/776535502374/scratchpad/qual41-road/padcache.mjs` and `boreskip.mjs`. Both are
pure node, built on the same RoadSystem + WaterSystem + terrain-headless wiring as test/adopt-reconcile.mjs.

- `padcache.mjs <seed> [x z]`. A builder walks 13 windows at R = 640 m. Each new export is adopted into ONE warm
  instance, so the pad cache carries across adopts, and also into a FRESH instance (cold cache). For every ringed node of
  ≥ 3 legs the script compares `_nodeSurfaceTop` and `boreShadeAt` at 96 points (radii 2/6/11/16 m, 24 bearings) between
  the two. It also compares the shipped `_crossingsByRun` against a re-scan (`_detectJunctions`) on the fresh instance.
  - seed 6: `11 adopts; pad samples 7008, differing 0; pads reused from cache 51; boreShade 7008 compared, 0 differ; crossing index mismatches 0`
  - seed 515997046 @ (2918, 400): `12 adopts; pad samples 7008, differing 0; pads reused from cache 54; …; crossing index mismatches 0`
  - The cache really was exercised: 51 and 54 pads came back as the same `ps` object across adopts, and every one is
    bit-identical (`===`) to a cold build.
- `boreskip.mjs 515997046 2918 517` (R = 1200 m, 12 bored runs). Every 7 m on a grid covering each bored run's bbox
  ± 80 m (wider than the one-tile margin the skip relies on), `boreShadeAt` with the skip is compared against
  `_nearBoreRun` forced to `true`: `82329 points, 4531 shaded (unskipped), 0 differ`.

## Checked and fine

- **`_buildPadSurface` reuse cache (3245d192).** The solve reads only xs/zs/ys, cx/cz, r1, through and cut; n, M, W and
  anyThrough derive from those, and all of them are in the key. Read time takes ps.cut/ps.through (both in the key) and the
  LIVE node legs. Because the samples ARE the key, a changed param, a moved leg, a regraded run or a temporarily swapped
  `_network` all force a rebuild. Prune keys match the node-map keys (`round(x),round(z)`). The lazy `grid` fill is
  shared between node records of one surface, which is safe because it is a pure function of `sol`.
- **Crossings shipped in the export (90e13cad).** `_junctionsRev` is −1 after adopt, so `crossingList()` (its only reader)
  rescans lazily, and `_crossingList`'s leftover records never escape. `_profileKeepSnapshot` holds the old Map by
  reference before the reassignment, the same as before the change. The arrays are shared between play and map
  (map2d adopts play.exportNetwork() with no clone), but nothing mutates them: only `_detectJunctions` pushes, and it
  pushes into a NEW Map. storyRoadsDone re-detects after the story edits, so an export after story edits carries a
  current index.
- **adoptNetwork keeps the export's polyCum/clArc (c9fdab07).** exportNetwork makes fresh `Float64Array.from` copies on
  every call. No src code writes into a run's polyCum or clArc in place (every `polyCum[i] =` writes into a freshly
  allocated array). Adopting the same export twice (adopt-reconcile) shares arrays between the two entries, which is
  harmless.
- **boreShadeAt skip (d00ec893).** `_resolveRoadSurface` takes candidates only from the 3×3 sliced tiles (the cell-cands
  path and the full-scan path both), and slices lie inside the run's point bbox, so bbox ± 1 tile is an exact superset.
  `boreSpanAt` reads only `e.tunnelSpans`. The memo is keyed on rev + the `_network` object, which covers the
  temporary network swap in the T-fork probe (road.js ~5642). The in-place `tunnelSpans` rewrites
  (`_clipTunnelSpansAtCrossings`, `_boreOpenLegsAtUndergroundNodes`) run inside a build, before anything calls the shade.
- **BUG-321 seam refine (d6b912ae).** refine() keeps u inside [uPrev, uNext] ⊂ [0, 1], so dropping the clamp is safe.
  When the best spline is switched mid-loop, re-meeting the original slice cannot win, because its d² equals the starting
  keepD2.
- **Shared pad program key (87333406), bore-material singletons (bbec7fd6).** No road-mesh path disposes a tile's
  material. dispose() no longer touches the singletons. A disposed-then-reused texture would re-upload anyway.
- **Ring sync on the live chunk map (c76bf9a7).** syncToChunkRing is the only caller of getActiveChunkKeys. It reads
  `.values()`, `.has(key)` and `.size`; every `_chunkMap` record carries cx/cz; nothing mutates the map during the loop.
- **road-network-client.** Coalescing a queued 'move' onto a new center would re-target a buildNow waiter. Every
  buildNow('play') caller parks the per-frame update (`_spawnWarmActive`, `_scnRoadsHeld`, story's
  isRoadStreamSuspended), and the map client is not wired to the dispatcher, so this cannot happen today. A late reply
  after onerror is blocked by S-16 plus the pool's `preventDefault`. `dispose()` leaves the active entry's waiters unresolved, but it is never
  called.
- **road-network-worker.** psig covers params (map2d resets its epoch on a rebuild); the pond store only grows and the
  no-go closures see it live (`store.discs` is held by reference); pool re-init per seed:epoch:psig is cost, not a fault.
- **world-validate.** Path halving in regionPieces' union-find is correct; the grid branch uses coreHalf (coreR is 0 there
  by design); the grade walk clamps its ends.
- **road-quality.** The negative-arc wrap is continuous into stretch 0; the runKey-hash memo needs no seed in its key.
- **road-graph.** The Urquhart apex pick is the vertex off the removed edge; the Delaunay cavity edges cancel pairwise.
- **road-signs hazards.** The grade sign's sign convention holds both ways (−dir·gr); par speeds are indexed in travel
  order for dir < 0.
- **centerline.** `_startIdx`'s hint falls through to the binary search when a primitive has zero length.
- **seed / gen-hold / stream-budget / stream-priority.** parseWorldSeed wraps all-digit strings mod 2³² (documented);
  the hold cooldown applies only on a timeout; a teleport resets velocity.

## Known (already ticketed)

- BUG-261: ground steps at carve handovers.
- BUG-277: bank-reversal bump on plain road.
- BUG-243: the service-station pad is hard to drive into.
- invalidateCache's deferred path clears `_proto.graph` / `nodeInc` while the old network keeps serving. This is an
  accepted transient, documented in road.js (~1738, "Transient caveat, accepted"), so it is not a new bug.
