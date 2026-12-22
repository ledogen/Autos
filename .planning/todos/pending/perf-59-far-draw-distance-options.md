---
id: PERF-59
type: perf
status: open
severity: major
opened: 2026-12-14
source: owner inbox, 2026-12-14 — "There must be more tricks we can use to render further without any added performance cost. Lots of games have extremely far draw distances, we just need to create more LODs and potentially derez terrain generation. Send me a card with options and proposals."
relates: FEAT-188 (ridge silhouettes), FEAT-180, PERF-41, PERF-48, src/terrain.js, src/sky.js, src/main.js
---
lane: unplaced

# PERF-59: render much further at no added cost (options for the owner)

## Next steps
- Orchestrator: BROWSER JOBS (Log 2026-12-20, fog2, branch land/perf-59-fog-2): fog before/after shots at 13:00 / golden hour / dusk / night, cdp-smoke, pad-e2e → owner look on the thinner far-ring fog and the Fog folder sliders (DEC-807); the free-cam-backwards pop check on High. Then bench with PERF-40 and land. Then C → B → D (DEC-732/734).

## Summary
Today the world ends at 184 m on Normal: a fog edge closes there, because that is where the built terrain ends.
The owner wants a far horizon without a performance cost. Below: what sets the distance today, what long-draw games
do, and four options priced against today. The research says the far land can be cheap, because it can skip
everything that makes near terrain expensive. The hard part is the near content (trees, POIs, roads), which would
then pop in on visible land instead of inside fog.

## Description

### 1. Today: what sets the view distance

**Terrain chunks.** Chunks are 64 m squares with a 65 × 65 vertex grid, 1 m spacing, so 8,192 triangles each
(`src/terrain-height.js:24-25`). The tier sets the visible ring and the extra warm ring that is built and drawn
beyond it (`src/main.js:2722-2727`, applied at `src/main.js:2770`, `src/terrain.js:648`).

**The fog edge.** The fog has two terms (`src/sky.js:565-574`):
- an exp² haze by tier, `1 − exp(−(ρ·d)²)`;
- an edge term that ramps from 0.4 r to fully opaque at r, with r = (ring + warm) · 64 − 8 m (`src/main.js:2752-2754`,
  `src/sky.js:774-779`).

The edge term ends the world, not the haze. On Normal the haze alone is only 42 % at 184 m.

**The far plane** is 1000 m on every tier (`src/main.js:2136`).

**Props** (`src/main.js:2706-2716`, applied at `:2803-2809`):
- full 3D trees inside `lodRing`;
- camera-facing billboard trees (`src/props/prop-impostor.js`, 2 triangles each, relit live) out to `bbRing`, which is
  the built terrain's edge;
- rocks and bushes out to `propRing`.

Props use one global instanced mesh per variant, about 62 draw calls in total, whatever the ring size.

**Road tiles** follow the built chunks (`syncToChunkRing`, `src/main.js:11700`). The road network radius is
(ring + 0.5) · 128 m (`src/main.js:2777`). In story mode the region network covers the whole 2,500 m region.

**POIs** draw exactly where their terrain is built (DEC-135, `TerrainSystem.hasChunkAt`).

**The terrain sun shadow** (`sunFar`) covers ±256 m (`src/main.js:2216`).

| tier | ring + warm | built chunks | terrain tris | fog opaque at | haze 90 % / 98 % at | 3D trees / billboards to | Worker ms to fill the ring (1 core) |
|---|---|---|---|---|---|---|---|
| Low | 1 + 1 | 25 (5×5) | 205 k | 120 m | 190 / 247 m | 32 / 160 m | ~40–50 |
| Normal | 2 + 1 | 49 (7×7) | 401 k | **184 m** | 379 / 494 m | 96 / 224 m | ~75–95 |
| High | 3 + 3 | 169 (13×13) | 1,384 k | 376 m | 562 / 732 m | 160 / 416 m | ~260–330 |
| Ultra | 4 + 4 | 289 (17×17) | 2,367 k | 504 m | 759 / 988 m | 160 / 544 m | ~445–565 |

The "haze at" column says where the haze alone, with no edge term, would hide the land. It shows how far each tier
could see before any fog retune. Distances are half-widths of the built square. Worker ms is `height()` at
0.36–0.46 µs a call (node, this Mac, `test/perf59-far-lod-probe.mjs`) × 4,225 vertices × chunks, spread over the
worker pool.

**What the far terrain costs today, and where.**
- **GPU.** Terrain cost is per pixel, not per triangle. PERF-41 measured it: hiding 400 k+ prop triangles saved less
  than the terrain fragment shader did. The chunks between the fog-opaque radius and the built edge (Normal: 184 to
  224 m, corners to 316 m) still run the full terrain shader on pixels that are 100 % fog. From 70 m out that shader
  is the baked material (DEC-207), which is still a full lit, shadowed and fogged material.
- **Main thread.** Each chunk is built after its Worker answers: road carve, vertex colours, normals, and the physics
  heightfield sync. This is budgeted at 3 ms a frame and one chunk a frame (`src/terrain.js:55-56`). It is the reason
  big rings are expensive, not the Worker.
- **Worker.** About 1.7 ms of `height()` per chunk.
- **Not yet measured** (BROWSER JOB below): the GPU price of drawn-but-fogged chunks, draw calls and triangles per tier.

**What the owner's "more LODs, derez generation" buys.** Generation runs in the Worker and costs about 1.7 ms a
chunk, so derezzing it on near chunks saves little. Fewer triangles on near chunks saves little GPU too (see PERF-41
above). The win is a *separate* far mesh that skips everything expensive: carve, physics, surface maps, detail shader,
shadows, props. Derez the far, not the near.

**How coarse the far mesh can be** (`test/perf59-far-lod-probe.mjs`, 5 random seeds). Vertical error of a grid at
spacing s against the 1 m mesh, and that error in screen pixels on Normal (60° over 1,200 lines) when spacing s is
used from radius s · k:

| spacing | p50 err | p95 err | max | p95 px at k = 16 | k = 32 | k = 64 |
|---|---|---|---|---|---|---|
| 8 m | 0.10 m | 0.48 m | 6.8 m | 4.3 | 2.2 | 1.1 |
| 16 m | 0.32 | 1.41 | 6.1 | 6.3 | 3.2 | 1.6 |
| 32 m | 1.20 | 4.40 | 16.3 | 9.9 | 4.9 | 2.5 |
| 64 m | 3.40 | 10.9 | 47.7 | 12.2 | 6.1 | 3.1 |

The relief is dominated by the coarse layer's 2 km to 250 m wavelengths (`data/ranger.js:520-524`). The fine layer is
0.5 m at 20 m and invisible far off. So spacing = radius / 32 holds 2 to 5 px of error, which reads as facets in our
faceted art style. A nested far ring out to 4 km at that spacing, starting at Normal's built edge, comes to:
- 40 k vertices and 77 k triangles;
- 5 ring levels;
- about 15 ms of Worker time for a full rebuild.

At radius / 16 it is 19 k triangles and 4 ms.

### 2. How long-draw games do it, and what fits this engine

Sources read for this survey:
- GPU Gems 2 ch. 2, Asirvatham & Hoppe, "Terrain Rendering Using GPU-Based Geometry Clipmaps":
  https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-2-terrain-rendering-using-gpu-based-geometry
- the tschie/terrain-cdlod README (a WebGL CDLOD demo): https://github.com/tschie/terrain-cdlod
- the Godot octahedral impostors README: https://github.com/SIsilicon/Godot-Octahedral-Impostors
- the takram three-atmosphere package: https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/atmosphere
- runevision, "Notes on atmospheric perspective": https://blog.runevision.com/2025/06/notes-on-atmospheric-perspective-and.html
- Íñigo Quílez, "Better fog": https://iquilezles.org/articles/fog/
- the Distant Horizons project page: https://gitlab.com/distant-horizons-team/distant-horizons

Strugar's CDLOD paper could not be read (its PDF text is not extractable), and Firewatch's art talk has no readable
transcript. Neither is cited for any number below.

**Geometry clipmaps / nested LOD rings with geomorphing.**
- *Clipmaps* (Hoppe): nested square rings around the viewer, each ring twice as coarse as the one inside it.
  Each ring is n × n vertices with n = 2^k − 1 (255 in their examples, about 5 px triangles at 1024 × 768).
  - The rings move toroidally, so a step only rewrites an L-shaped strip. Toroidal means wrap-around addressing,
    like the existing prop-shadow and terrain-bake atlases.
  - Each ring has a transition band of width n/10. There the vertex shader blends the height toward the coarser
    ring's, so nothing pops and the rings join without cracks.
  - They report 130 fps for 11 levels on a 2005 GPU, about 6L + 5 draw calls.
- *CDLOD* (the tschie README): a quadtree of fixed grids. Every vertex morphs toward the coarser level by its own
  distance from the camera.
- **Fit: good, as the shape, not the GPU mechanism.** Hoppe reads heights from a vertex texture. We have no stored
  heightfield, and our `height()` is cheap enough to build each ring as a plain mesh in the terrain Worker. Each ring
  snaps to its own spacing (so vertices never swim), is rebuilt only when the camera crosses that spacing, and carries
  a morph band. This is options B and A below.

**A coarse far heightfield sampled sparsely from the same `height()`.**
- Distant Horizons (Minecraft) renders "simplified chunks outside of the normal render distance". It stores them,
  which is the caching the owner rejected on 2026-11-08 and DEC-057 forbids.
- **Fit: exact, without the cache.** The probe above shows the whole far set to 4 km costs about 15 ms of Worker time,
  so it is regenerated cold, never stored.
- What it lacks, because those are main-thread blends that never enter the Worker:
  - road cuts and stream carves;
  - ponds, which would show as dry hollows under 100 m wide unless their discs are drawn flat.

**Tree and prop impostors.**
- Ours are cylindrical billboards relit live from a normal atlas (BUG-96).
- Octahedral impostors (Godot README) capture a grid of views over a hemi-octahedron ("16 is recommended", so
  16 × 16 frames) and blend between frames. They pay off when the camera looks down on a tree.
- **Fit: poor for far land.** At 1 km a 15 m tree is about 17 px tall on Normal, and 1.7 px at 10 km. Far forests
  read as colour.
- **Proposed instead:** a forest tint in the far mesh's vertex colours, from the same biome rule the scatter uses.
  It costs nothing per pixel.
- Billboards stay on the near ring as today. They could gain a dissolve over their last chunk so they fade in rather
  than pop.

**Merged far meshes and horizon silhouette cards (FEAT-188).**
- One far mesh per ring level is already "merged": one draw call each.
- FEAT-188's bands are already priced (Spare, 11-08): about 58 k `height()` calls per rebuild (about 23 ms at the
  measured 0.4 µs), 6 k triangles, one draw call, and ridges out to 12 km.
- **Fit: good.** It is the layer behind any far mesh.

**Aerial perspective and atmosphere instead of hard fog.**
- runevision: distant land should fade toward the colour of the air in its own direction, never paler than the sky
  behind it, and a single fog colour is the compromise.
- **We already have the right inscatter colour.** The fog cube (DEC-286) is the graded sky per view direction, so
  fogged land already fades into the sky behind it.
- What is missing is the curve with distance:
  - Today's exp² haze plus the edge term is a wall at the ring.
  - Quílez gives Beer–Lambert extinction (`exp(−d·b)`, per colour channel if wanted) and an analytic height fog
    (`(a/b)·e^(−ro.y·b)·(1 − e^(−t·rd.y·b))/rd.y`), which makes valleys hazier than peaks. Either is a few ALU per
    fogged pixel.
- The takram package (Bruneton precomputed scattering for three) needs the `postprocessing` library, a normal buffer
  and unlit materials. That is too much for this renderer.
- **Fit: the cheap curve swap fits.** A full scattering model does not.

**Far roads as lines or decals.**
- No source read. This is reasoned from our own numbers.
- A road is 7 m wide: about 8 px at 1 km and 4 px at 2 km on Normal. So far roads read as lines.
- A thin ribbon draped on the far heights, one draw call with a depth offset, is the cheap form. Painting roads into
  vertex colours at 16 to 32 m spacing would blur them away.
- The catch is the network:
  - In story mode the region network already covers 2,500 m, so the roads are free.
  - In free roam the network radius is tied to the ring, and growing it costs road-Worker time (PERF-37 history:
    125–217 % of a core when the map churns).

### 3. Options

All options build from `height()` in the terrain Worker at load and store nothing (DEC-057 holds). The far mesh never
casts shadows, has no physics and no carve, and uses a cheap material: vertex colour (biome palette plus forest tint),
the two sun lights, and the fog cube tap. None of the surface maps, detail noise, bake or tunnel cut.

**A. Far ring to the haze (S, about 2 to 3 days).** One coarse ring (8 m spacing, 16 m past 512 m) from the built edge
out to where today's haze is about 96–98 % opaque. The edge term moves out to it.
- *What the player sees:*
  - land to about 450 m on Normal (today 184), about 700 m on High, about 990 m on Ultra (the far plane);
  - the haze look is unchanged where it already is;
  - faceted land with forest tint and no trees;
  - roads, POIs and billboards still end at today's ring.
- *Cost:*
  - about 19 k triangles on Normal, 18 k on High, 21 k on Ultra (5 to 10 % of today's terrain triangles);
  - +1 draw call;
  - Worker about 4–5 ms per rebuild;
  - main thread is only the buffer upload (under 1 MB).
- *GPU (expected, to measure):* the pixels it covers are today fog-coloured land at the full shader or the sky
  shader. A cheap material there should be about cost-neutral, and it could be cheaper on Normal if the warm ring's
  fully fogged chunks are hidden behind it.
- *Risks:*
  - **near content now pops on visible land at 184 m.** Needs a dissolve on billboards, road tiles and POIs over
    their last chunk. This conflicts with DEC-135 (see Open questions);
  - a seam where the far ring meets the carved near edge (underlap plus a skirt);
  - ring re-centre pops (snap to 2× spacing, swap atomically);
  - no shade from mountains past ±256 m.

**B. Nested far rings to 4 km, with an aerial-perspective fog (M, about 1 to 1.5 weeks).** A's mesh grown to 5
clipmap-style ring levels at spacing = radius / 32, with a morph band per ring. It needs three more things:
- the far plane raised from 1 km to about 6 km. three r184's `reversedDepthBuffer` keeps the depth precision, or
  there is a two-pass split (far scene, clear depth, near scene);
- the exp² haze swapped for distance and height fog, with the fog cube as its colour;
- a fog retune at every hour (FEAT-180).

Details:
- *What the player sees:* the real mountains of the seed out to 4 km, hazing into the sky by distance and altitude,
  faceted, forest-tinted, still unshadowed past 256 m. Roads, POIs and trees end as in A.
- *Cost:*
  - Normal about 40 k vertices and 77 k triangles;
  - +1 to 5 draw calls;
  - Worker about 15 ms for a full rebuild. The rings rebuild only when crossing their own spacing, so the outer
    ring rebuilds about every 250 m;
  - GPU as A, plus a few ALU per fogged pixel.
- *Memory:* about 2 MB of vertex buffers.
- *Risks:*
  - everything in A;
  - the fog look changes (DEC-196 keeps the rebuild's look), so the owner has to look at every hour;
  - far valleys lit at low sun where they should be in shade (fixable later with a per-vertex horizon shadow in the
    Worker);
  - the owner's 11-08 note put far terrain "after alpha … maybe only on higher quality settings".

**C. FEAT-188 ridge bands only (S–M, 1 to 2 days, already specced and picked 11-08).**
- *What the player sees:* the world still ends at 184 m, but behind it sit flat, banded ridge silhouettes out to
  12 km. The nearest band is fog-coloured and the farthest is the horizon colour.
- *Cost:* 6 k triangles, +1 draw call, about 23 ms of Worker time per 250 m. GPU expected about neutral: it covers
  sky pixels.
- *Risks:* no parallax inside a band. There is a gap between the 184 m edge and the first band, filled by fog, so the
  "floating" read is softened, not gone.

**D. Far roads as lines (S, on top of A or B; story mode only).** The region network's polylines draped on the far
heights as one thin ribbon (one draw call), beyond the near road tiles.
- *What the player sees:* the road you will drive, snaking across the far hills.
- *Cost:* about 2 k triangles per km of road, +1 draw call, no new routing in story mode.
- *Risks:* free roam has no far network (growing it costs road-Worker time). The line must sit on the far mesh, not
  the carved road, so it floats or sinks up to the far mesh's error (p95 0.5 m at 8 m spacing).

**Not proposed:**
- *Derezzing the near chunks:* it saves little. Triangles are cheap and the cost is per pixel (PERF-41).
- *Octahedral far trees:* about 2 px at the distances that matter.
- *A full scattering atmosphere:* it needs post-processing and unlit materials.

### 4. Recommendation

**A, then C, then B (on High and Ultra first if the bench says so), with D after B.**
- A is the smallest build that proves the three unknowns all the others share: the far material's real GPU cost, the
  near/far seam, and the near-content pop.
- A's mesh is B's innermost ring, so nothing is thrown away.
- C fills the horizon behind A at once and is already the owner's pick.
- B is then A grown outward plus the fog curve: the owner's look call, made on a build that exists.

### 5. Option A as built (lane p59a, 2026-12-14)

**What is built.**
- `src/terrain-far.js` (pure, Worker and gate import it): one grid at 8 m (Low, Normal) or 16 m (High, Ultra),
  sampled from THE `height()`, raw (no road or stream carve), with a square hole over the near built square
  (ring + warm chunks) and a skirt. Cells past the reach circle are dropped. Colour is the near chunks'
  vertex-colour rule without the carve (dirt → fertile/meadow → rock by its coverage share^γ), plus a forest tint
  where `biomeAt` (the tree scatter's rule) says forest: `terrainFarForest` 0.5 toward `terrainFarCanopyColor`
  (both new in `data/ranger.js`, DEFAULT, owner look). Material: Lambert, vertex colour, flat-shaded, no shadows,
  no physics, fogged as land.
- `src/terrain-worker.js` builds it (`type: 'far'`); `src/terrain.js` requests and swaps it (`_updateFar`).
- `src/sky.js` + `src/main.js _syncFogEdge`: the fog's edge term now closes at the haze's 98 % radius
  (Low 247, Normal 494, High 733, Ultra 989 m), so the far ring shows. Content ends at the built edge.

**The seam.** The hole's edge lies on the near chunks' outer edge lines (the spacing divides 64 m). A skirt
hangs 40 m down from the ring's inner edge, facing the hole. Where the near edge sits above the ring edge it hides
the gap behind itself; where it sits below, the skirt fills the gap. The ring edge sits at most 0.4 m (8 m grid)
or 1.1 m (16 m grid) over the raw ground on the gate seeds.

**The re-centre, with no hitch.** The ring is requested only when every chunk of the square around the current
stream chunk is built. The old ring stays up meanwhile: its square is still built, because kept chunks reach one
chunk further out. The new row draws over the old ring; a polygon offset puts the ring behind it. After the swap,
the kept band behind the truck is hidden (`mesh.visible`), so it never overlaps the ring. A stream jump, a new
seed or a new ring size drops the ring at once; the chunks then draw alone until the next one lands. The main
thread does a few hundred map lookups while it waits, plus one buffer upload per swap (every 64 m driven).

**The fade.** Everything standing on the chunks dissolves over the last 64 m inside the built edge
((ring + warm) · 64 − 8 m: Low 60–120, Normal 120–184, High 312–376, Ultra 440–504 m). That covers trees, POIs,
road tiles and water. It is a screen-door dissolve: interleaved-gradient noise against a smoothstep of the
horizontal camera distance, in sky.js's shared `fog_fragment`. Materials defined `FOG_LAND` (the chunks, the far
ring) skip it. Anything past the built edge was 100 % fogged before, so it hides nothing that used to show. The baked prop shadows'
fade (QUAL-18) is clamped to the same band, so no tree shadow is left on bare ground.

**Numbers per tier** (node, one core, `test/perf59-far-lod-probe.mjs` § 5, median of 3 seeds; +1 draw call each):

| tier | land to (today) | spacing | vertices | triangles | Worker ms per rebuild |
|---|---|---|---|---|---|
| Low | 247 m (120) | 8 m | 3.7 k | 6.6 k | 2.9 |
| Normal | 494 m (184) | 8 m | 13.0 k | 24.8 k | 6.5 |
| High | 733 m (376) | 16 m | 5.8 k | 10.6 k | 2.9 |
| Ultra | 989 m (504) | 16 m | 9.9 k | 18.5 k | 4.7 |

`height()` alone is 4.6 ms of Normal's 6.5 (20 k calls). The rest is the local mean, the biome lattice and the
mesh. That is 1 to 6 % of today's terrain triangles. The GPU price is the BROWSER JOB below.

**Known limits.**
- Boulders, bushes and logs end at the prop ring (Normal 128–192 m, inside the dissolve band), and they share one
  material with the 3D trees. So they still pop, partly dissolved. Fix: a cloned material with a prop-ring band.
- The colour follows the Low tier's look (vertex rule plus rock). The textured tiers' local colouring and albedo
  are not in it, so the shots decide `terrainFarForest` and the canopy colour.
- Ponds past the built edge read as dry hollows. There is no terrain shade past ±256 m.

### BROWSER JOBS (option A)
Run from the worktree root, one at a time, on a quiet machine (each starts its own two Vites):
- `node test/perf59-view-cost.mjs --b=~/CodeShit/CarGame --reps=2 --out=~/CodeShit/CarGame/wip/perf-59/view-cost`
  (GPU active cycles, draw calls and triangles per tier, far ring A vs main B, alternated; about 15 min).
- `node test/perf59-shots.mjs --b=~/CodeShit/CarGame --out=~/CodeShit/CarGame/wip/perf-59/shots`
  (3 random seeds × Normal, Ultra × road, vista; before/after pairs in `index.html`).
- `node test/cdp-smoke.mjs`.

## Tracker
- [x] today's view distance and its cost per quality level, read off the code (§1; the GPU half is the BROWSER JOB)
- [ ] BROWSER JOB run: today's GPU price of draw distance
- [ ] the options card answered by the owner (`perf59-far-pick`)
- [x] the pick built: option A, far ring to the haze (§ 5), gate `terrain-far`
- [ ] BROWSER JOBS run: GPU A/B per tier, before/after shots, cdp-smoke
- [ ] owner look on the shots (colour, forest tint, facets, the fade)
- [x] option F built (DEC-732): far-forest billboards past the billboard ring to 0.9 × the far ring's reach, trees out of the content dissolve, gate `far-forest`
- [x] canopy shell past the far billboards; Low shell-only (DEC-733)
- [ ] BROWSER JOBS run for F: GPU per tier vs main and per reach, shots, cdp-smoke
- [ ] reaches set from the numbers: High ≤ +5 % on the Air, Normal nearer Low than High (DEC-733)
- [x] owner look on F's shots (trees to the haze, no seam at the built edge): "Looks right: bench and land it" (12-17)
- [x] the far-ring pop on a fast run fixed (old ring + hole kept until the new square is built), gate `terrain-far`
- [x] fog thin near the player, ramping from the far ring (DEC-759), `fogNear` per tier
- [ ] BROWSER JOBS: fog shots + owner look; free-cam-backwards pop check on High
- [x] far-ring fog thinned + Fog folder sliders: near / far density, linearity, max opacity (≤ 0.95), tint (DEC-807)
- [ ] BROWSER JOBS for DEC-807: fog shots (13:00, golden hour, dusk, night), cdp-smoke, pad-e2e; owner look
- [ ] benched (PERF-40) and landed

## Decisions
- DEC-726: A, then C, then B, then D. Far land does NOT count as built for DEC-135: POIs, trees and road tiles end
  at the built edge and dissolve there. DEC-057 holds: the ring is rebuilt cold from `height()`, never stored.
- DEC-732/733/734: the far forest (F) to the haze, canopy shell past it; then B → C → D.
- DEC-759: fog thin near the player, ramping up fast from where the far ring starts.
- DEC-807: thin the far-ring fog too; Fog sliders (near/far density, linearity, max opacity, tint). Replaces DEC-759's far half.

## Open questions
- Which option, and in what order (card `perf59-far-pick`).
- DEC-135 says a POI draws exactly where its terrain is built. With a far mesh, does far land count as "built"?
  Recommended: POIs stay on the full-detail ring and gain a dissolve over its last chunk.
- The 2026-07-17 call (trees to full draw distance, "bare distant mountainsides read wrong"): is a forest tint
  acceptable past the billboard ring?
- FEAT-188's 11-08 note put real far terrain after alpha and on higher settings only. Does that still hold, given
  about 15 ms of Worker time and no cache?

## Links
- FEAT-188 (ridge silhouettes, the far-terrain survey of 11-08), FEAT-180 (fog look), PERF-41 (dead ends: distance
  fade of surface detail, the resolution cap), PERF-48 / DEC-207 (bake from 70 m).
- Prior art on an unmerged branch: `land/feat-180` 37c9608e, the FEAT-180 piece 6 "shade skirt". Raw ground on a
  32 m grid to 1,152 m, casting into the far shadow map only. Never landed, never browser-tested.

## Files
- `test/perf59-far-lod-probe.mjs` — pure node: `height()` cost, per-tier counts, coarse-grid error, far-ring cost.
- `test/perf59-view-cost.mjs` — BROWSER JOB: GPU cycles, calls and triangles per tier, A (this build) vs B (`--b`).
- `test/perf59-shots.mjs` — BROWSER JOB: before/after shots, 3 random seeds × Normal and Ultra, one pose.
- `src/terrain-far.js`, `src/terrain-worker.js`, `src/terrain.js`, `src/sky.js`, `src/main.js`, `data/ranger.js`.
- `test/terrain-far.mjs` — the gate: heights, seam, never in the built square, the swap rule.
- F: `src/terrain-far.js` (farTreesOfChunk), `src/terrain-worker.js` ('farTrees'), `src/terrain.js` (requestFarTrees), `src/props/prop-system.js` (the far set), `src/props/prop-impostor.js` + `prop-palette.js` (trees skip the dissolve), `src/main.js` (farTrees per tier, `__farTrees`); gate `test/far-forest.mjs`.

## Log
- 2026-12-14: minted from the owner's inbox note.
- 2026-12-14: options card perf59-far-draw answered: A → C → B → D (DEC-726). A built on land/perf-59-far-draw (CarGame-content): far ring to the haze (Normal 494 m, Ultra 989 m), trees/POIs/roads fade over the last 64 m, +6–7 % GPU on Normal, +2–3 % High/Ultra, −8 % Low, one draw call; boulders, bushes and logs still pop. Waiting on card perf59-far-ring-look (shots page in the card).
- 2026-12-15: owner refined the request (chat): "I'm hoping for better perf, to be able to see further and for better billboards and terrain lods". So the goal is three things, not only distance: a lower frame cost, a further horizon, and better far trees/props (billboards) and terrain LODs. A–D cover the horizon only; billboards and near/mid terrain LOD for perf are not yet options.
- 2026-12-15: card perf59-far-ring-look answered "Not right yet": "Seems like there's a weird terrain stripe out by the ring most visible on the seed 194162654 normal quality setting". Lane: find and fix the stripe on land/perf-59-far-draw, then new shots for the owner.
- 2026-12-15: OWNER BRIEF (chat), the research ask in the owner's words: "when we originally implemented billboards, it was just a means to an end to get the world to look less empty without destroying frame rate. We still only have one version of the billboard and it's a simple 2D. I know there are more advanced techniques where they do, like eight different views and blend them together. … I want to take our simple LOD system that keeps the game playable and is the bare minimum for visual fidelity and turn it into an actual strategic guided LOD system to maximize visual fidelity as well as performance. I'm looking for an investigation on the performance cost of multiple different billboards for different distances: for one terrain ring out at the far reaches versus multiple terrain rings. … maximize view distance … clever modern graphics tricks to make it extremely performant in the browser. If the takeaway ends up being our current system is fine, that's okay. … my main priority right now is getting a bigger view distance on normal and low. I think the fog is fine but it is obvious what it's doing. The game looks a lot more beautiful if you can see distant landscapes instead of just a bunch of teal fog."
- 2026-12-15: measured on the Air after e9bbbf74 (dive § 0): A vs main Low −5 to −10 %, Normal +3.8 %, High ±1 %, Ultra +1 to +3 % (was +6.5 % on Normal before the fix). GPU split: near terrain chunks 28–57 %, cover 6–15 %, props 4–11 %, 3D trees + billboards < ~5 %, far ring 0–5 %. Grass discard: inside the noise (< ~4 %).
- 2026-12-15: A′ part 1 c646b80a (land/perf-59-far-draw): NO_EDGE_DISSOLVE on the cover and litter materials (they end below the band on every tier: Normal 110 vs 120 m, High 150 vs 312, Ultra 190 vs 440; Low has no cover); roadside-cover gate section 6 holds the invariant (extraDeps main.js). 16 gates green, fingerprint identical. Not benched yet.
- 2026-12-14 (lane p59): research and options written. Probes 1c7db4bf. Nothing built. GPU half unmeasured (BROWSER JOB).
- 2026-12-15 (lane, stripe): owner's "terrain stripe" (seed 194162654, Normal) = the far ring's 40 m SKIRT bared. terrain-bake.js's material clones dropped `defines` (Material.clone() never copies them), so baked chunks lost FOG_LAND and took the content dissolve over the built edge's last 64 m (152–216 m on Normal; every edge chunk is in the bake window there, half of High's, none of Ultra's). Headless ray-cast with the land present: skirt shows ≤ 0.02 m. Fix: clones keep `live.defines`; terrain-bake-slots now asserts FOG_LAND. Fingerprint identical to main. After-shots: BROWSER JOB.
- 2026-12-16 (lane p59f): option F built on land/perf-59-far-draw. Worker runs the near tree pass on raw height() (0.05 ms/chunk, ~0.7 ms per 64 m step on Normal); main thread commits 3 chunks/frame with the road/pad/pond/stream/tunnel keep-outs; trees go into the PERF-21 pools (cap ×2), hidden per chunk while the near system holds it; past 300 m ±16 one in two at ×1.2. Reach 0.9 × far ring: Low 222, Normal 445, High 659, Ultra 890 m (~1.6–2.4 k far trees on Normal before thinning). 3D trees and billboards skip the content dissolve. Gate far-forest green (mutation-checked). Known limit: in a chunk a road/water touches, the far layout differs from the near one (rng shift), so those trees re-shuffle at the hand-off (≥ 160 m). GPU unmeasured: BROWSER JOBS
  `node test/perf59-view-cost.mjs --b=~/CodeShit/CarGame --tiers=Low,Normal,Normal-noF,High,Ultra --reps=2 --out=~/CodeShit/CarGame/wip/perf-59/view-cost-f`
  `node test/perf59-shots.mjs --b=~/CodeShit/CarGame --tiers=Normal,High --out=~/CodeShit/CarGame/wip/perf-59/shots-f`
- 2026-12-16 (lane p59f, DEC-733 folded in, f7078123): far billboards to the dive's table (`farTrees` m: Low 0, Normal 450, High 700, Ultra 1000, capped at the far ring), CANOPY SHELL beyond on the far ring (terrain-far.js: forest share × 10 ± 2 m rise + canopy colour, risen in the vertex shader over the billboards' last 50 m; kept down inside the current built square so the new row stays under). Trees (3D + billboards) take their own dissolve TREE_EDGE (sky.js setTreeEdge) at the billboards' reach. Low: no far billboards; near trees run to the built square (no earlier dissolve than before) and the shell takes over at its edge. Gates far-forest (+ shell attribute) and terrain-far green; fingerprint identical. BUG-333 (billboard lighting) left alone. BROWSER JOBS:
  `node test/perf59-view-cost.mjs --b=~/CodeShit/CarGame --tiers=Low,Normal,Normal@300,Normal@0,High,High@550,Ultra --reps=2 --out=~/CodeShit/CarGame/wip/perf-59/view-cost-f`
  `node test/perf59-shots.mjs --b=~/CodeShit/CarGame --tiers=Low,Normal,High --out=~/CodeShit/CarGame/wip/perf-59/shots-f`
  `node test/cdp-smoke.mjs`
- 2026-12-17 owner, card perf59-far-forest-look: "Looks right: bench and land it" — note: "maybe we experiment with lowering the fog and allowing the edge to be seen. Maybe just distributing the fog more densely near the edges and more sparsely near the player would give me what I want. I do think fog helps sell the canopy shell in the far ring, and I think it hides the transition from canopy shell to billboard quite well. I just think it adds an ugly tint and desaturation to everything that should be eye candy to the player. So I'd like for it to be pushed as far out as is not distracting, or rather thin near the player out until about where the far ring starts, and then it ramps up in fogginess out there a little bit more quickly. the fog just uglies up everything. I'm also noticing on high when freecaming, especially freecaming backwards, it looks like we lose the entire far ring occasionally and then it pops back in after a second. I think it might have to do with the way that the near ring border is drawn. maybe Sometimes maybe we don't have the near ring last tiles and so the far ring doesn't know how to connect to the world so it just completely vanishes and pops back in. Other than that distracting fact, this works exceptionally well. I particularly like the way that the trees pop in. I think the distant thinning and 1.2x scale is working really well. the fog helps sell the far ring canopy shell but uglies up the landscape nearby"
- 2026-12-17 owner, card perf59-stripe-look: "Looks right: bench and land it"
- 2026-12-17 orchestrator: 4-rep view-cost F vs main (wip/perf-59/view-cost-f4b.log, 0/192 invalid): High +2.5 % near / -5.1 % vista, Normal +3.8/+2.7, Low -5.0/-9.7; High@550 +10/+12 is main's own swing. Reaches stay 450/700/1000 (DEC-733 met). Card perf59-far-forest-look (sheet (private page link: .planning/local-links.md)).
- 2026-12-17 (lane p59g): POP root cause: `_updateFar` dropped the far ring once the stream ran 2 chunks past its hole, and a new one waited for the whole square + the Worker (~1 s at free-cam speed, the leading row builds last). Fix 3419f368: drop only past k chunks (a jump); `_updateChunkRing` keeps the live ring's hole; a late reply swaps in if its hole is whole. Gate terrain-far reproduces it (fails on the old code).
- 2026-12-17 (lane p59g): FOG (DEC-759) f3f91d6d: haze drawn at fogDensity × fogNear (Low 0.7, others 0.5; the reach stays FAR_HAZE_K / fogDensity), edge term smoothstep from the far ring's inner edge to the far trees' end (else the reach), was 0.4 r → r. Fog %, old → new:
  Low    100 m 47→27 · 300 m 100→100 · far ring 120 m 60→36 · shell 150 m 76→51 · haze 247 m 100→100
  Normal 100 m 15→4 · 300 m 76→40 · far ring 184 m 42→13 · billboard→shell 400 m 92→91, 450 m 96→100 · haze 494 m 100
  High   100 m 7→2 · 300 m 48→15 · far ring 376 m 64→23 · billboard→shell 650 m 95→94, 700 m 98→100 · haze 733 m 100
  Ultra  100 m 4→1 · 300 m 30→9 · far ring 504 m 64→22 · billboard→shell 939 m 98→97 · haze 989 m 100
  No shader program change (uniform values only). Free-cam pop BROWSER job: test/perf59-freecam-pop.mjs (3319197e).
  Gates: affected set of main.js/sky.js/terrain.js --serial, RUN-ALL all 80 green (wip/perf-59/gates-p59g.log).
- 2026-12-18 (lane p59g): pop job FAILED on 3419f368 at 100 m/s High (absent up to 20.8 s): streaming cannot hold the square at Shift-boost speed (MAX_BUILDS_PER_FRAME 1, a 13-chunk row every 0.64 s), so the k-chunk drop fired and no new square ever completed. 80a20ae4: no distance drop at all (only seed / ring size), the new ring centres on the nearest built square back along the run (follows the build front), pending hole kept built. Gate terrain-far extended (fails on 3419f368). Pop job now runs 20 and 100 m/s and logs square-built % + hole lag.
- 2026-12-20 (lane fog2, DEC-807): sky.js THE CURVE replaces the exp² haze + far edge ramp: τ = d·(near + (far − near)·u^p/(p+1)), u = d / reach, opacity max·(1 − e^−τ), + a rim closing the reach's last 10 %. FOG_PARAMS defaults near 0, far 2 (τ per reach), p 1, max 0.85, tint white; tiers scale τ by (fogNear/0.5)² (Low ×1.96). Tint baked into the fog cube (re-bake on change); uniforms only. Fog %, before → after:
  Low    100 m 27→23 · far ring inner 120 m 36→31 · mid 184 m 65→56 · 0.9 R 223 m 90→68 · reach 247 m 100
  Normal 100 m 4→3 · inner 184 m 13→11 · mid 339 m 62→32 · 0.9 R 445 m 100→47 · reach 494 m 100
  High   100 m 2→2 · inner 376 m 23→20 · mid 554 m 57→37 · 0.9 R 659 m 96→47 · reach 733 m 100
  Ultra  100 m 1→1 · inner 504 m 22→19 · mid 746 m 50→37 · 0.9 R 890 m 89→47 · reach 989 m 100
- 2026-12-22 (polish lane P1, decided under DEC-810): the dots on boulders, road and far trees were the built-edge / tree-edge dissolve's 1-pixel screen door (`sky.js` fog_fragment), not QUAL-18. The bands are unchanged (64 m, 50 m); the ramp now goes through alpha: transparent materials blend, props + road + stream bed + GLB models + billboards carry `alphaToCoverage` (the MSAA keeps that share of the pixel's 4 samples), snapped to 1/4 steps because Apple's hardware dots between them. Other opaque materials keep the screen door.
- 2026-12-22 (polish lane P1, owner: "the road doesn't draw out as far as the terrain ... It needs to go all the way to the fog"; option D's road half, brought forward): the road stopped because road tiles follow the built chunks and dissolved over the last 64 m before the built edge (184 m on Normal), and the far ring carried no road. Now the far ring's Worker job also builds a road ribbon (`terrain-far.js` farRoadRibbon: flat deck at the run profile's grade, dirt shoulders, a section every ~8 m, tunnels skipped, same material and lane paint as the tiles, one mesh = one draw call) out to the ring's edge, and benches the far land 0.5 m under it so no cut buries it. Road tiles no longer dissolve. Lane paint thinner than a pixel now fades to its true share. Draw only: no collider, no change to carve or physics. Farthest road seen ahead, Normal, chase view, seeds 2728710297 / 1193926225 / 3235915338: 170 / 176 / 176 m before, 486 / 490 / 454 m after. Limit: free roam's network reaches 320 m + the runs crossing that line on Normal, so out there a road can still end before the fog; story mode holds the whole region. Gate: `terrain-far` part 3.
