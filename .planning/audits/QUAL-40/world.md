# QUAL-40 audit — slice `world`

Scope: 44 files, 20,173 lines (terrain*, water*, props/*, sky/clouds/moon/exposure, poi*, the particle systems,
debris, slides, camp, the small world helpers). Read-only audit, 2026-12-10, main at dd6f0865.

**Overall shape.** This slice is already lean. An export sweep found 64 exports with no importer in shipped code;
every one is either used inside its own file or by a gate in `test/`, so nothing is dead. The streaming code has
been through PERF-02/05/13/19/26/33/34 and S-38/S-49/S-64, and most per-frame allocations are already gone. What is
left is small: about 110 lines of true duplication, and four places where work is still done in one piece on the frame
a chunk border is crossed, or every frame when nothing changed. **The three biggest wins are all hitch levers, not
line counts:** (1) the stream water ribbons are thrown away and rebuilt, all of them, on every chunk crossing
(WORLD-01); (2) the last stage of a terrain chunk build runs to completion after the carve has already spent the
frame's budget (WORLD-02); (3) the road-ribbon sync is handed a freshly built Set of every chunk key every frame and
re-parses each key from its string (WORLD-03). None of the three is measured here: the audit could not run Chrome.
Each names the existing `perfAdd` bucket that would measure it.

Findings: 9. Net if all taken: about −110 lines, 0 dependencies.

---

### WORLD-01: Stream ribbons rebuild wholesale on every chunk crossing
- kind: perf
- where: src/water-render.js:339-357 (the `winKey` wipe), 368-384 (the rebuild); builders at 80-140 and 142-300
- what: `sync()` keys the stream meshes on the view window quantized to the 64 m chunk grid. When that key changes
  (every chunk crossing, in x or z) it disposes EVERY stream ribbon and EVERY cobble bed in the window and rebuilds
  them in the same frame. The rebuild is outside the PERF-33 stream budget and is not sliced. Each stream point inside
  the window costs 3 `surfaceAt` samples for the water (`computeStreamSpans`) plus 2 more for the bed's outer columns;
  `surfaceAt` is the full carved height (noise + stream carve + road carve). But the mesh only depends on the window
  through which points are in or out of it (`OUT_WINDOW` in `classify`, line ~95). Replace the blanket wipe with a
  per-stream signature: a cheap pass over the stream's points that records in/out of the bbox (no `surfaceAt` call),
  stored on `mesh.userData.water`. Rebuild a stream only when its signature or `surfaceRev` changed. A stream wholly
  inside the window (the common case near the truck) is then never rebuilt while driving.
- saves: +~12 lines. Perf, unmeasured: streams step 8 m (`streamStep`, water.js:72), the window is
  (ring+1)·64 m each way (main.js:252), so 384 m across on Normal and 640 m on Ultra. One stream crossing the window
  is 50–80 points × 5 samples = 250–400 carved-height samples per crossing, per stream; at an assumed 5–10 µs each
  that is 1–4 ms per stream on the crossing frame, and it scales with the number of streams in view. The bucket that
  measures it already exists: `frame.water.sync` (main.js:11742). PERF-19 recorded 0.7 ms/frame for the cheaper
  enumerate-only path before its keyed skip.
- risk: low. The signature must cover exactly what `classify` reads from the bbox (the `pad`-grown box). A stream that
  leaves and re-enters the window needs the whole in/out pattern, not just first/last index.
- gameplay/feel: no (same meshes; fewer rebuilt). Possibly a smaller hitch at chunk borders near water.
- decisions: grep `water-render`, `BUG-32`, `ribbon` in .planning/decisions → no record governs the clip window. No conflict.
- evidence: read of water-render.js:300-398 and 80-300; `grep -n "waterRender.*sync\|\.sync(" src/main.js` → 11737;
  `grep -n streamStep src/water.js` → 72; `grep -rn "frame.water.sync" .planning/todos` → perf-19, perf-16.

### WORLD-02: A chunk's finishing stage ignores the frame deadline
- kind: perf
- where: src/terrain.js:2137-2245 (`_flushPendingQueue` stage 2), and the same shape in the re-carve at 1278-1306
- what: PERF-26 sliced the carve table into 4-row slices under a 3 ms budget. The loop at 2139-2140 keeps taking
  slices until the deadline, so the slice that finishes the carve usually lands AT the deadline. Stage 2 then runs
  in full on the same frame: the stream table (65² `sampleAt` calls when a stream is near, line 1391-1401), the Y
  write, `computeBoundingSphere`, grid normals (260 full `analyticHeight` calls for the border rows, line 2051), the
  local-mean grid (361 noise evaluations and four fresh typed arrays, 1715-1764), vertex colors (65² vertices), and
  the engine heightfield build (`syncChunk`, terrain-physics.js:75, which copies 4225 heights and creates a static
  body). The comment calls this "~1 ms"; that number predates the stream table, BUG-75's analytic borders and FEAT-48's
  collider. Simplest fix: after the carve finishes, if `performance.now() >= deadline`, keep `job.carveData` and
  `return`; start the next call at stage 2 when `job.carveData !== undefined`. The chunk commits one frame later and
  the carve's last slice no longer stacks on top of stage 2. Same for the re-carve job.
- saves: +~6 lines. Perf, unmeasured: removes up to one full budget (3 ms) of stacking from every chunk-commit frame.
  The size of stage 2 itself is readable today from the existing buckets `flush.buildStreamTable`,
  `flush.gridNormals`, `flush.writeVertexColors` under `?hitch` / `?prof=1`; if they sum well past 1 ms the next lever
  is slicing stage 2 itself.
- risk: low. One more frame before a chunk appears (16 ms). The burst path (initial fill, 16 ms budget) should keep
  running straight through, so guard on `!burst`.
- gameplay/feel: no.
- decisions: grep `terrain.js`, `chunk`, `PERF-26`, `PERF-33`, `hitch` → DEC-113 (workers import shared code),
  DEC-135 (POI draws where terrain is built), DEC-234 (terrain bake). None governs build scheduling. No conflict.
- evidence: read of terrain.js:2076-2246 and 1198-1310; terrain-physics.js:75-135.

### WORLD-03: Ring sync gets a new Set of every chunk key, every frame
- kind: perf
- where: src/terrain.js:663-665 (`getActiveChunkKeys`); its one caller src/main.js:11686; consumer
  src/road-mesh.js:682-695 (other slice)
- what: `getActiveChunkKeys()` returns `new Set(this._chunkMap.keys())`. main.js calls it once per frame and passes
  it to `RoadMeshSystem.syncToChunkRing`, which, for each key, does `key.split(',').map(Number)` (two arrays) and then
  rebuilds the same key string inside `ensureRoadTile`. S-38 already stores `cx, cz` on every chunk record so the
  ring passes need not re-parse keys; this path was missed. Replace with an iterator over the records
  (`this._chunkMap.values()`) plus the count, and have the consumer read `chunk.cx, chunk.cz`. Also the JSDoc block at
  terrain.js:651-657 describes `getActiveChunkKeys` but sits above `hasChunkAt`; move it down.
- saves: ~0 lines. Perf, unmeasured: the live chunk count is (2·(ring+warm+keep)+1)², so 81 on Normal, 225 on High,
  361 on Ultra. Per frame that is one Set insert, two short arrays and one or two strings per chunk: roughly 400
  (Normal) to 1,800 (Ultra) short-lived allocations per frame, at any speed, parked included. Bucket: `frame.ribbon.sync`.
- risk: low. Touches road-mesh.js, which is another slice's file; no gate calls `syncToChunkRing` or
  `getActiveChunkKeys` directly.
- gameplay/feel: no.
- decisions: same grep as WORLD-02. No conflict.
- evidence: `grep -rnw getActiveChunkKeys src data index.html test tools` → terrain.js:663, main.js:11686 only;
  read of road-mesh.js:682-740; ring presets at main.js:2701-2704.

### WORLD-04: Three particle systems carry the same pool code three times
- kind: dedupe
- where: src/dust.js:320-330, 461-470, 481-485, 539-560 · src/smoke.js:168-176, 248-257, 264-268, 320-335 ·
  src/dirt-spray.js:217-225, 373-382, 391-395, 469-482
- what: `DustSystem`, `TireSmokeSystem` and `DirtSpraySystem` already share the mesh builder
  (`makeBillboardMesh`), the shader chunk and `rotateByQuat` from dust.js. Four more pieces are still copied
  verbatim in all three: `_alloc()` (round-robin pool slot, 9 lines), `setLight()` (5 lines + a 6-line comment),
  the upload tail of `_pack()` (the "hidden → no upload" block, 10 lines), and the wheel-corner geometry at the top of
  the emit loop (track/wheelbase offsets → `rotateByQuat` → world point, ~12 lines). Move them into dust.js beside the
  helpers already exported there: `allocSlot(pool, state)`, `uploadPacked(mesh, attrs, n)`, `setParticleLight(mesh, c, a)`,
  and `wheelPoint(i, params, state)`. No base class needed. (`tire-audio.js:420-478`, outside this slice, keeps a
  fourth copy of `rotateByQuat` and the wheel geometry; its comment says so.)
- saves: ~70 lines
- risk: low. Pure moves; `POOL_SIZE` differs per file (180 / 200 / 300) so it must be a parameter.
- gameplay/feel: no.
- decisions: DEC-404 (dead-fire smoke look) governs smoke.js numbers only. No conflict.
- evidence: `sed -n` of the three `_alloc` / `_pack` / `setLight` blocks side by side (identical text);
  `grep -n "wheelbase\|rotateByQuat" src/smoke.js src/dirt-spray.js src/tire-audio.js`.

### WORLD-05: The gauge cluster repaints its whole canvas every frame while driving
- kind: perf
- where: src/cluster.js:345-377
- what: `update()` skips the repaint only when every drawn input is EXACTLY equal to the last painted one. The
  odometer adds distance every frame and the needles ease exponentially toward a moving target, so while the truck
  moves the test never passes: every frame clears the 2D canvas, blits the static face and redraws the odometer,
  four needles, seven lamps and the key. Compare the values the drawing actually resolves instead: needle angle
  rounded to about a quarter of a pixel of tip travel, the odometer to the smallest drum step it draws. At a steady
  cruise the canvas would then repaint a few times a second rather than 60.
- saves: ~0 lines. Perf, unmeasured: one full 2D-canvas repaint plus the browser's re-upload of that canvas to the
  compositor per frame. Likely 0.1–0.4 ms/frame on the main thread; it also shows in GPU active cycles, which is
  what the playtest bench compares.
- risk: low. The comment at 345-347 chose exact equality on purpose so a skipped frame is pixel-identical; a
  quarter-pixel quantum keeps that true to within anti-aliasing.
- gameplay/feel: no, if the quantum stays sub-pixel. A coarse quantum would make needles step: YES in that case.
- decisions: DEC-267, 268, 283, 284, 285, 331, 350, 391 (cluster layout and look). None governs repaint cadence. No conflict.
- evidence: read of cluster.js:318-377.

### WORLD-06: Prop ring scan rebuilds every key string every frame
- kind: perf
- where: src/props/prop-system.js:942-950
- what: `update()` walks the whole wanted square each frame, builds `cx + ',' + cz` for every cell and does two hash
  lookups to find chunks not yet queued. Terrain has the S-38 guard for exactly this loop (terrain.js:1320-1324: skip
  the scan until the centre chunk, the radius or the epoch changes). Add the same guard here, plus a dirty flag set
  by `releaseChunk` / `releaseGround` (they open holes without the centre moving).
- saves: +~4 lines. Perf, unmeasured and small: the square is (2·bbRing+1)², so 49 cells on Normal, 169 on High,
  289 on Ultra; about 289 string builds and 300–600 lookups per frame at Ultra, perhaps 20–40 µs plus garbage.
- risk: low–medium. A missed invalidation leaves a hole in the prop ring until the next chunk crossing; that is why
  the dirty flag matters.
- gameplay/feel: no.
- decisions: DEC-223 (far-ring pebbles dropped) governs props content, not the scan. No conflict.
- evidence: read of prop-system.js:931-1045; bbRing values at main.js:2701-2704.

### WORLD-07: The re-carve pass allocates and sorts when nothing is stale
- kind: perf
- where: src/terrain.js:1243-1257
- what: every frame with a road system, `_updateChunkRing` builds a `stale` array, sorts it, and builds
  `new Map(stale.map(...))`, then enters the `while` loop, even on the (normal) frame where `stale` is empty and no
  re-carve is in flight. Add `if (!stale.length && !this._activeRecarve)` to skip straight to the burst-disarm line.
- saves: +1 line; two allocations and a sort per frame. Negligible time; it is listed because it is one line.
- risk: none.
- gameplay/feel: no.
- decisions: as WORLD-02. No conflict.
- evidence: read of terrain.js:1224-1310.

### WORLD-08: Two separating-axis rectangle tests
- kind: dedupe
- where: src/poi.js:456-462 (`_rectsOverlap`, rects as `{x, z, hw, hd, sn, cs}`) and src/landing.js:27-39
  (`rectsOverlap`, rects as `{x, z, hx, hz, yaw}`)
- what: the same test (do two rotated rectangles overlap, by projecting onto each one's two axes) written twice
  with different field names. landing.js already imports from poi.js, so keep one in poi.js, export it, and have
  landing.js import it. The two poi.js call sites (1281, 1501) already hold `yaw`-style data or can pass
  `Math.atan2(sn, cs)`; simpler is to keep the `{sn, cs}` form as the one implementation and have landing.js's
  `truckRect` / `solidRects` emit `sn, cs` (they compute them anyway at landing.js:53).
- saves: ~10 lines
- risk: low. `test/` imports `rectsOverlap` from landing.js in one file; keep the export name.
- gameplay/feel: no.
- decisions: grep `landing.js` → none; DEC-577 (night landing) is about the clock. No conflict.
- evidence: `grep -n "_rectsOverlap\|rectsOverlap" src/*.js src/props/*.js` → landing.js:27,108; poi.js:456,1281,1501.

### WORLD-09: Prop scatter bookkeeping written out several times
- kind: simplify
- where: src/props/prop-system.js:964, 970, 1025, 1066, 1072 · 1023-1028 vs 1062-1069 · 1245-1254
- what: three small repeats. (a) The scatter-set key `job.litter ? job.ck + '#L' : job.ck` is spelled five times;
  one `const jobKey = (j) => ...`. (b) "finish a job" (clear active, delete the key, `_commitLitter` or
  `_commitChunk`) is written in `update()` and again in `drainScatter()`; one `_finishScatter(job, value)`. A past bug
  at 980-982 came from exactly this kind of hand-copied `litter` handling. (c) In `queryProps` the `'capsule'` and
  `'logCapsule'` branches are the same two lines; merge the condition.
- saves: ~15 lines
- risk: none. `drainScatter` is gate-only (test/props.mjs) and stays.
- gameplay/feel: no.
- decisions: as WORLD-06. No conflict.
- evidence: `grep -n "litter ? .*'#L'" src/props/prop-system.js` → 5 hits; read of 1000-1080 and 1240-1273.

---

## Conflicts

- **Collapse `_pickCoverage`'s exhaustive pair search into the greedy path** (src/poi.js:1874-1900, ~25 lines).
  The greedy + swap code at 1902-1950 handles n = 2 as well, so the n = 2 branch is a second algorithm for one
  roster slot (the two auto shops). Dropped: the branch is the owner's 2026-08-05 coverage ruling as written in the
  comment ("n = 2 is EXHAUSTIVE … the true optimum"), and removing it re-picks the auto shops on every seed.
  DEC-673 allows re-picks for a generator win; a line-count saving is not one.

## Not worth it

- `perfAdd` / `perfEvent` calls and the `performance.now()` pairs around them (terrain.js ×19, prop-system.js ×11):
  the `?hitch` / `?prof` buckets, one boolean test when off (src/perf.js:49). They are how WORLD-01/02/03 get measured.
- The 64 exports with no shipped importer (`buildPondMesh`, `meadowMask`, `sightNeedM`, `spreadField`, `wallAt`,
  `digNeed`, `legPlan`, `BUNDLE_KINDS`, …): each is used in its own file or by a gate. Removing the `export` keyword
  saves nothing.
- Gate-only methods: `PropSystem.drainScatter / liveCount / collidableCount`, `WaterSystem.basinsInBBox / saddlesInBBox`,
  `TerrainSystem._buildCarveTable` (12 files in test/ call it through the prototype), `RockSlides.candidatesNear`
  (cdp-smoke), `DebrisSystem.awakeCount` (bench-barrels).
- Analytic prop / POI contact (`prop-collider.js`, `PoiSystem.queryContact`, `world-contacts.js`) alongside the
  Box3D colliders (`terrain-physics.js`): not a duplicate. The wheels are our own struts and read the analytic
  surfaces; the chassis and debris read the engine. That is the "vehicle model stays ours" rule.
- `demolition-count.js` (12 lines) and `birds-fade.js` (20 lines), one export each: both exist to keep a heavy
  import out of a light consumer (INFRA-19) or to be a pure gate target.
- `clutter.js` linear nearest scan: already carries its own `ponytail:` ceiling note (fine below ~2000 items).
- `DebrisSystem.meshOf` linear scan: same, debug wireframes only.
- `stone-texture.js` vs `terrain-texture.js`: both bake tileable textures but share only a 1-line `smooth`; one writes
  a canvas, the other a DataTexture, for the premultiplied-alpha reason in terrain-texture.js:14-17.
- `sky.js:55-56` `clamp01` / `smooth` duplicate `seed.js:111-114`: 2 lines.
- `prop-geometry.js` hand-written geometry merge: three's `mergeGeometries` rejects mixed-attribute inputs; the header says so.
- `world-presets.js`, `world-items.js`, `landing.js`, `exposure.js`, `moon.js`, `clouds.js`, `sky.js update()`,
  `debris.js update()`, `rockslide.js update()`: read, nothing to cut. `sky.update` re-bakes the fog cube only when
  exposure moves 0.1 %; `debris.update` skips bodies whose pose revision has not changed.
- Dust / smoke / spray ground sampling: already one shared 4-point per-frame cache (S-64, `_frameCache4` in main.js:583-584).
- `_localMeanGrid` re-sampling 361 raw heights per chunk when neighbours share most of them (terrain.js:1715): a
  node cache would cut the noise calls ~5×, but it is part of stage 2 and WORLD-02 should be measured first.

## Not read in full

Honest limit: `boss-slide.js`, `rockslide.js` (beyond `update`), `campfire.js`, `camp-gear.js`, `demolition.js`,
`prop-scatter.js`, `prop-impostor.js`, `prop-shadow-bake.js`, `water.js` (detection), `poi.js` siting (1078-1700,
2178-2636), `terrain.js` shader block (86-560) and `cluster.js` face painting were covered by the export sweep,
the method-caller sweep and outline reads, not line by line. No finding above depends on them.
