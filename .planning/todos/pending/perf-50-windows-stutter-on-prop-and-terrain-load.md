---
id: PERF-50
type: perf
status: open
severity: minor
opened: 2026-11-14
source: owner, 2026-11-14 inbox — "I'm getting this light stutter on the windows machine with frame rate set to display rate It's specifically when props or terrain load in or…"
relates: BUG-169, PERF-48, PERF-45
---
lane: Perf

# PERF-50: Light stutter on Windows when props or terrain load in, or props change LOD

## Next steps
Bench the stack (`perf/50-stream-slices`, CarGame-feat366, three slicing fixes on top of the four QUAL-40 fixes) against `perf/50-hitch-suspects` (CarGame-feat363 @ 30636212), from the main checkout:
`node test/playtest-bench.mjs '--a=../CarGame-feat363?hitch=33' '--b=../CarGame-feat366?hitch=33' --vmax=33 --reps=2 --fake-audio`
Read the per-frame `flush.buildCarveTable`, `props.commit.build` and `sampler.heightAt` in NON-fill frames (the burst frames after a re-seat are the FILL budget, see Log 2026-12-10 b). Then the Windows check (frame rate on display rate; the readout still shows 60, BUG-169).

## Summary
A light stutter on the owner's Windows machine, only at the moments props or terrain load in or props change level of detail.

## Description
Inbox j6to:
> I'm getting this light stutter on the windows machine with frame rate set to display rate It's specifically when props or terrain load in or when props LOD themselves. As I mentioned in another message The frame rate is locked to 60 regardless at least according to the debug readout

## Tracker
- [ ] Reproduce and attribute the stutter (load-in vs LOD switch), per-second spikes not averages
- [ ] A fix or a spread of the work across frames, checked on the Windows machine

## Files
`src/props.js` · `src/terrain.js`

## Log
- 2026-11-14: minted from the owner's inbox by the scribe. Nothing built.
- 2026-12-10 (perf/50-hitch-suspects, base 58065451): the QUAL-40 suspects, one commit each. World fingerprint ALL IDENTICAL to main (54/54, after `0a86f6e9` ignores the new `crossings` export field).
  - ROAD-01 `90e13cad`: adopt re-ran the crossing scan the worker had just run. Now shipped in exportNetwork. Node, seed 6, R 2800: adopt median 17.1 → 6.4 ms. New `road.adopt` bucket + tag.
  - GAME-02 `cab2fc98`: every flush re-read the whole stored log from IndexedDB for a debug label. Now running counters, recount only at bind / saveNow / prune. Log content unchanged (run-log gate + counter check). Tag `runlog.flush`. Unmeasured (IndexedDB is browser-only).
  - WORLD-01 `f2b66c70`: stream ribbons now rebuild only when their in/out-of-window signature changes. Identity: stream-bed-drape DRIVE-REUSE (byte-equal to the old wipe-every-crossing renderer over a 760 m drive). Small: builds 62 → 50 at Normal, 82 → 46 at Ultra, ~1 ms per crossing either way. Tag `water.ribbon`. Drop it if the bench shows nothing.
  - WORLD-02 `1a115f9d`: a chunk's finishing stage (and a re-carve's) waits a frame when the carve slice ended at the deadline. Identity: `wip/perf-50/chunk-sched.mjs` drives the real scheduler headless, same 63-chunk hash on main and branch. Stage 2 is ~1 ms in node (no water carve or collider there); frames > 4 ms were too noisy under load to call. Next lever seen there: one 20–23 ms single carve slice per run (`flush.buildCarveTable`), cause not yet split.
- 2026-12-10 b (perf/50-stream-slices, on 30636212). The browser hitch frames (p58-base-v33: carve 12–15 ms + props 13–26 ms) are ALL the FILL burst after a teleport (bench 'route jump' re-seat at 252 s, 'home' re-seat at 936/940 s): terrain is capped at 16 ms and 2–4 chunks commit per frame, props spend the rest of FILL_MS = 30. No single carve slice is 12–15 ms. Real atomic units, measured headless on seeds 6 / 48213 / 90517 (`wip/perf-50/carve-slices.mjs`, `props-units.mjs`):
  - `f24fb54a` litter ground grid (361 `heightAt` in one slice, the page's 12–13 ms `sampler.heightAt`): now one row per slice. Worst litter slice 44 / 41 / 103 → 15 / 9 / 10 ms (first chunk, cold), placements hash identical.
  - `d5686509` carve slices 4 → 2 rows: warm worst 2.6 / 2.2 / 3.2 → 1.5 / 1.2 / 1.5 ms, table hash identical.
  - `f7aa6408` the PERF-07 shadow-fit marches (229 heightAt per commit median, 509 worst) moved out of the atomic commit into the scatter's slices: commit 21.1 → 0.74 ms median, 43.8 → 3.9 worst (seed 6, 30° sun), every k equal.
  - Left: `_buildPadSurface` (junction pad thin-plate spline, rebuilt for every pad after each network adopt, paid by the first consumer: carve, road tile or physics step) 2–6 ms warm, 11–17 cold, atomic. Not touched.

- 2026-12-10 c (perf/50-pad-surface, on 914d22e3). Cause: every junction pad's thin-plate-spline surface was rebuilt after each adopt; the dense solve is ~90 % of it (seed 6 warm: 13.7 of 15.0 ms, sampling 1.2). Fix `3245d192`: `_buildPadSurface` still takes its samples, then reuses the last surface at that node key when every sample (x, z, height), the centre, r1, through and cutback are bit-identical (the output is a pure function of exactly those); cache pruned to live nodes in `_detectNodeJunctions`. Gate `fbc961cb` pad-surface-reuse: unchanged adopt reuses all, reuse == fresh build at probes, a leg moved 0.5 m rebuilds its pad, untouched pads reused.
  - Pad ms per adopt, 3 km drive, 14 adopts (`wip/perf-50/paddrive.mjs`): seed 6 14.0 → 4.6, 48213 15.9 → 5.2, 90517 13.8 → 5.4; reused 74/89, 107/127, 106/128. Worst single pad unchanged (~3–4 ms, a genuinely new pad).
  - Identity: fingerprint-world base vs branch and the junction/pad gates were running detached at handback: `wip/perf-50/chain.sh` → `fp-branch.log`, `gates.log` (ends CHAIN-DONE). Unverified until read.

- 2026-12-10 d (perf/50-shader-warm, on 2409d2a1). Shader programs compiled mid-drive. three r184 compiles a program for each new key: material parameters, a few geometry facts (normals, colour item size, tangents, morphs), object kind, light COUNTS, fog, tone mapping. Light counts stay closed: every lamp, the campfire and the POI light toggle `visible`, and PERF-21/BUG-175/BUG-186 precompile all 15 count states plus a late sweep. Shadow depth materials do not recompile on a side change. What stayed open: materials whose first mesh arrives mid-play. The measured `prog 2` frames (44–53 ms, all three with `ribbon.tunnel`) are the bore lining and portal ring, built lazily per RoadMeshSystem and disposed on every reseed.
  - `bbec7fd6`: both are page singletons that are never disposed. main.js puts them, plus the rock-slide fade (before: one light state), into the boot light prewarm as zero-scaled meshes. Gate `boot-warm-keys`: three's real program key for the warm mesh equals the key of all 67 tubes and 129 rings on two seeds; it fails when the warm geometry differs. 28/28 affected gates green.
  - Unverified: glb models (POIs, props) load on first spawn and the hidden-at-boot objects (GPS arrows, rings, camp marker); compile uses traverseVisible, so these may still compile on first show. Browser check `test/shader-warm-check.mjs` (`b96e2d34`) names any program compiled after the warm-up.
- 2026-12-10 e. The orchestrator ran the browser check on fa28e2bb: 759313244 PASS. 1768572700 and 17535907 compiled the same 10 programs at the first junction tile. Those 10 were the junction pad material: a clone of the ribbon's that carried the hook but not `customProgramCacheKey`, so three keyed it on the hook's source text. Fix `87333406`: it shares the ribbon's key, and boot-warm-keys pins that. Main merged first (d71dece3).
  - Reseed audit. A reseed disposes and rebuilds the road ribbon + pad materials, the water + stream-bed materials and PropSystem's. Their programs die and recompile under the story load, and the late sweep covers the other light states. In the check, none of them compiled after the warm-up on any seed, so they are unchanged.
- 2026-12-10 f (perf/50-ribbon-pads, on afad208f). `ribbon.pads` 8–12 ms (bench p58-ab-stack t 64/175 s) is one pad mesh per tile, mostly deg-2 connectors: per vertex one `sampleRoadTopY` (the geometry, mesh == collision) plus `boreShadeAt`, a SECOND full road resolve (carveHint's 5 cm memo never hits) for the bore darkening, 3–7 ms a pad. Pad surfaces and rebuild-in-place are not it (fresh tiles; rebuilds are already region-scoped). Fix `d00ec893`: `boreShadeAt` returns 1 without resolving when no run with a bore span is sliced within the 3×3 tiles round the point (the resolver's own candidate set), exact. Gate `1fc0ef12` (tunnel-x-junction 13): skip == forced-off at 315k points × 4 seeds, 0 differ.
  - Pad ms per tile, headless (`wip/perf-50/padflush.mjs --nowrap`, min of 5 warm passes, machine load ~45): seed 6 median 4.0 → 4.0, worst 8.4 → 6.8; 1768572700 3.9 → 1.8, 6.9 → 4.0; 17535907 4.1 → 2.9, 10.5 → 8.2. What is left in a connector: resolve ~3, connector overlay ~2, `_carveDirtY` ~1 ms (the surface itself).
  - fingerprint-world main vs branch ALL IDENTICAL; 15 road/junction/pad/weld/bore gates green (incl. road-battery-gates' road-pad-fill weld, boot-warm-keys). Unverified: the in-browser `ribbon.pads` (bench).
