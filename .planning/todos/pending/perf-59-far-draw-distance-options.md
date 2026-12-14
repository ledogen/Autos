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
- Orchestrator: run the BROWSER JOB below (today's GPU price of draw distance), then put card `perf59-far-pick` to the owner.
- Owner: pick an option on the card. The pick is built next, then benched with PERF-40.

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

### BROWSER JOB (today's price of draw distance)
`node test/perf59-view-cost.mjs --seeds=2654449719,1172941705 --reps=2 --out=/Users/ledogen/CodeShit/CarGame/wip/perf-59/view-cost`
(own Vite, about 6 min, wants a quiet machine).

It reads GPU active cycles, draw calls, triangles and a screenshot at the chase and 45 m vista views for three
configs:
- Normal;
- Normal with Ultra's ring forced and Normal's fog edge kept: the price of far land at the full shader, wholly
  behind fog;
- Ultra.

## Tracker
- [x] today's view distance and its cost per quality level, read off the code (§1; the GPU half is the BROWSER JOB)
- [ ] BROWSER JOB run: today's GPU price of draw distance
- [ ] the options card answered by the owner (`perf59-far-pick`)
- [ ] the pick built and benched (PERF-40 bench)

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
- `test/perf59-view-cost.mjs` — the BROWSER JOB.

## Log
- 2026-12-14: minted from the owner's inbox note.
- 2026-12-14 (lane p59): research and options written. Probes 1c7db4bf. Nothing built. GPU half unmeasured (BROWSER JOB).
