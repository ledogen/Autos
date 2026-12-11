# QUAL-41 — world slice (WORLD-NN)

I covered the world slice, starting with today's seven commits. I traced each line by line against every caller and
every state it touches: 1a115f9d (terrain finishing stage held a frame), f24fb54a (the litter grid sliced into rows),
f7aa6408 (the shadow-fit marches moved into the scatter's slices), f2b66c70 (stream ribbons reused across window moves),
e468273c (the prop ring scan's dirty flag), 169fad42 (the cluster's quarter-pixel repaint gate) and c76bf9a7
(getActiveChunkKeys handing out the live chunk map).

Below that I read, at uneven depth:
- **In full:** terrain.js's streaming, re-carve, compose and colour paths; terrain-physics.js (terrain, road, prop and POI
  mirrors); terrain-bake.js; prop-shadow-bake.js; the PropSystem lifecycle; water-render.js; debris.js; rockslide.js;
  boss-slide.js (the clock, the leg slides, BossSlide); landing.js; world-contacts.js; demolition.js; clutter.js;
  world-items.js; world-presets.js; model-service.js; poi-night.js; shadow-fade.js; exposure.js; camp-gear.js;
  prop-collider.js; biome.js; terrain-height.js and the terrain worker.
- **The lifecycle parts only of poi.js** (build, moveCamp, addCutOffParty, bossGate, returnPoint, buildHouses, clear).
  The siting maths in poi.js was not audited.
- **Skimmed:** sky.js, clouds.js, moon.js, dust.js, smoke.js, dirt-spray.js and campfire.js.

I ran one headless repro, a node script against the shipped `WaterRenderer` and the pre-change copy from f2b66c70~1. One
finding is proven. Every other lead I could not prove is listed under "Checked and fine" below, so nobody re-hunts it.

### WORLD-01: A pad dug under a stream keeps the old water ribbon for the whole story run (f2b66c70 regression)
- severity: wrong result a player sees. This needs a camp bench or POI pad that changes which spans of a stream ribbon
  draw. How often a real seed does that was not measured.
- where: src/water-render.js:355-412 (`sync`, the window-signature reuse). The only surface key it gets is
  src/main.js:11749 (`roadSystem._networkRev`). The surface input that key misses: src/road.js:11454-11486
  (`setPoiPads` / `setCampPads` / `_syncPads`, which by design never bump `_networkRev`).
- what happens:
  - **What decides a ribbon.** The water ribbon and its cobble bed are suppressed span by span against `surfaceAt`, the
    composed ground (BUG-33). That ground includes the POI and camp pad carve.
  - **The old behaviour.** Before f2b66c70, every 64 m window move threw all ribbons away and rebuilt them. So a pad that
    landed without a revision bump was picked up at the next chunk crossing.
  - **The new behaviour.** Now a window move rebuilds only the streams whose in/out-of-window signature changed. A road
    revision still rebuilds everything, but pads never bump the revision (road.js says so on purpose: the route caches
    must survive).
  - **The result.** A stream lying wholly inside the water window (±192 m at Normal, ±320 m at Ultra) keeps the ribbon
    it was built with before the pad existed. Story mode freezes the road stream, so `_networkRev` does not move for the
    rest of the run. The stale ribbon therefore stays until that stream happens to cross the window edge.
  - **The triggers.** The POI and route-house pads are set at go-live (main.js:9909/9917, after the region network was
    adopted and synced). A camp bench is dug or removed (main.js:7816/7899, and 10780 on resume).
  - **What the player sees.** Water drawn over a pad cut below the stream's water line. Or, after a camp is broken, a
    gap left in the stream where the bench used to suppress it.
- evidence: `nice -n 19 node /private/tmp/claude-501/s/776535502374/scratchpad/qual41-world/pad-ribbon.mjs`. It sets up
  one straight stream wholly inside both windows. A pad cut to y = 96 sits over 30 m of it, below the ~98.6 m water.
  The script syncs at window A, turns the pad on with the road revision unchanged, moves the window 64 m, then compares
  the ribbon with a fresh build at window B:
  ```
  old (f2b66c70~1): ribbon rows before pad 29, after pad + 64 m move 22, a fresh build there 22
  new (main): ribbon rows before pad 29, after pad + 64 m move 29, a fresh build there 22
  ```
  The new code keeps all 29 rows, including the 7 over the pad, which a fresh build suppresses.
- fix sketch:
  - Give the pads a revision: road.js `_syncPads` bumps a `_padsRev`. main.js then passes `_networkRev` and `_padsRev`
    together as `surfaceRev`, so a pad change rebuilds the ribbons like a network change does.
  - No gameplay or feel change; ribbons simply follow the carve again.
  - This could also fix the pre-existing staleness while parked (camp dug, no window move), which the old code had too.
- decisions: DEC-069 (stream crossings are causeways; BUG-33 suppression is the mechanism). PERF-50 has no standing
  record that accepts stale ribbons. DEC-006 and DEC-452 (camping) checked: nothing bars a camp from a stream bank, and
  camp.js scores the bank as the best water.

## Checked and fine

- **1a115f9d, can a chunk be read before its finish runs?** No. The `_chunkMap` record, the collider
  (`_physicsHook.syncChunk`), `hasChunkAt` and the scene add are all written in stage 2, together. While the job is held,
  `_activeBuild` stays non-null, so `isRingSettled` returns false.
- **1a115f9d, other events while a carve is held.** Every restart site clears `carveData`: a road generation change in
  both paths, and `recarveInPlace`. A held build out of the keep ring is dropped by the `job0` check. A full regen nulls
  both jobs. A held re-carve whose chunk was evicted, or is no longer stale, is dropped by the `byKey` check. Burst
  (initial fill, or a teleport via `onStreamJump`) runs straight through, which keeps DEC-677. Stage 2 always runs the
  next frame: it is the loop's free first pass.
- **c76bf9a7, the live chunk map.** One caller (main.js:11694, `syncToChunkRing`). It only reads (`values()`, `has`,
  `size`) and holds nothing across frames. `ensureRoadTile` and `disposeRoadTile` never touch terrain. `terrainBake.update`
  already read `_chunkMap` directly. The getActiveChunkKeys JSDoc now sits above `hasChunkAt`; that is cosmetic.
- **e468273c, the prop ring scan's dirty flag.** Every path that opens a hole in the wanted square goes through
  `releaseChunk`, which resets `_scanKey`. That covers ring release, `releaseGround`, the intrusion sweep and main.js's pad
  releases. Queue and active drops happen only out of ring, which changes the centre and so the key. A pre-emption or a
  `releaseGround` restart re-queues with `_scatterSet` still held. `ensureChunk` commits what it dequeues. Nothing outside
  touches `_chunks` or `_scatterSet`, and `outer` (impostor ring) is in the key.
- **f24fb54a, the litter grid.** It makes the same queries in the same order. `gridG` is assigned before any `groundAt`
  read, and a job abandoned mid-fill leaves nothing behind. The yields are bare, so nothing reads them as pass markers.
- **f7aa6408, the shadow fits.**
  - The `shearK` index stays aligned with `placements`, including the skipped `!rec` entries.
  - A job that `ensureChunk` finishes runs its `_shearKGen` too. A pre-empted or restarted job builds a new `shearK`.
  - The sun is copied out of the shared scratch vector. With no sun, the result is k = 1 as before.
- **169fad42, the cluster.** The quantised angle × length pairs match the `_drawNeedle` calls (69 / 58 / 22 / 22). The
  odometer quantum is a quarter pixel of the 14 px drum per mile. `gaugeAngle` clamps, so pinned needles stay settled.
  `setRedline`, context restore and the hidden → visible switch all repaint correctly.
- **f2b66c70, whether the window reaches a ribbon only through the signature.** Yes. `classify` is the only bbox read,
  and overhang rows sample `surfaceAt` regardless of the window. Stream records are immutable once cached. A reseed
  rebuilds `WaterRenderer` together with `RoadSystem` (main.js:899/927). WORLD-01 is the one missed input.
- **terrain-bake.** Slots are distinct across the 12-chunk window. Freshness is keyed on mesh identity plus the sum of
  attribute versions, which covers pooled geometry, re-carves and recolours.
- **prop-shadow-bake.** `syncCenter` clears tiles whose owner leaves the window, and drawn chunks (prop ring ≤ 4) always
  sit inside the ±6 window. The `_inWindow` skip in `update` terminates.
- **TerrainPhysics, RoadPhysics, PropPhysics, PoiPhysics.**
  - **PropPhysics.** Its rotation matches `sphereVsMeshInstance`'s inverse.
  - **The bore lid.** Its world coordinates match the mesh centring.
  - **PoiPhysics.** It mirrors queryContact's boxes. BUG-315's `dyaw` turns only drop zones, never colliders.
- **landing.js.** The separating-axis tests, `truckRect` and the yaw conventions of `solidRects` and `propRects` agree
  with poi.js and PropPhysics. The `near` pre-filter radius covers the farthest slide plus the truck box.
- **world-contacts.js.** The BUG-185 cylinder correction is applied only to solid hits, after `extra`. The fallback
  sphere path is fine.
- **debris.js.**
  - **Hulls.** thinHull/bbox fallback guards NaN mass.
  - **The cap.** It skips pinned bodies.
  - **Spawn then blink in one tick.** It would tint the shared template materials, but no caller does it: both blink
    callers run in a later frame than the spawn.
- **rockslide.js / boss-slide.js.**
  - **The keep clock.** `clockH` is the run clock (`(day − 1) × 24 + hour`), so it never wraps.
  - **Arming.** Story arming clears once `fired` holds the line. `LegSlides` arming is per drive.
  - **Blasts and charges.** The pieces from a split carry their own positions.
  - **Clearing.** `clear()` paths destroy their own bodies, and `debrisSystem.clear()` is never called under a live boss
    slide.
- **demolition.js.** `walkBack` arc and direction, junction distances and `rolledCount` parity with `siteTargets`.
- **poi.js lifecycle.** `moveCamp` and `addCutOffParty` reset the pads to the roster only, before `buildHouses` adds the
  route-house pads (main.js:9909-9917 order), so no house pad is dropped. `clear()` resets everything `returnPoint` reads.
- **The rest.** camp-gear (generation guard on the async bed, `_made` disposed on hide); clutter (reset generation guards
  `openWhen`); world-items (index use is immediate); world-presets (absolute writes from load-time defaults); model-service
  (shared-material discipline); poi-night hours; exposure metering; shadow-fade patches; the moon phase mapping; biome
  ranges; terrain-height and the worker (vertex order matches the `PlaneGeometry` row order).

## Known (already ticketed)

- None in this slice. The pending bug tickets (BUG-169…308) are about UI, audio, camera and drive feel. BUG-261
  (ground steps at carve handovers) touches terrain carve but is a road-slice ticket; I did not re-hunt it.
