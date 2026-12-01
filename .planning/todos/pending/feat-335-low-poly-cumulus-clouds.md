---
id: FEAT-335
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/clouds.js, src/sky.js, src/moon.js, ART-STYLE.md
---
lane: unplaced

# FEAT-335: Low-poly cumulus clouds

## Next steps
Owner look 3 at the cloud undersides on :3891 (branch `land/feat-335-clouds`, on top of main): before/after shots in
`wip/feat-335/bottoms/`. Then the orchestrator lands the follow-up (cdp-smoke on main after the merge).

## Summary
Owner: "id like to add clouds. they should be cumulus style, opaque, low poly almost cartoonish. The look I desire has them as an actual model in the world and is repeated forever until the horizon, but there should be a trick we can use to get them in the game with very little performance overhead. Ideally, there is no obvious pattern. They should occur in a relatively narrow altitude band"

## Description
### How it works (`src/clouds.js`)
Six cloud shapes are built per seed (overlapping lumpy icosphere blobs, faceted, buried faces dropped, everything below the base plane squashed to 0.3 of its depth: a shallow lumpy underside), each ONE
instanced mesh: 6 draw calls for the whole sky. Every 700 m grid cell (in a frame drifting with one seeded wind vector)
holds at most one cloud, placed by a hash of (seed, cell): position jittered over the whole cell, size, yaw, height in
the band, squash and shape. A low-frequency noise thins the cover into clumps and gaps. The list is rewritten only when
the camera crosses a cell (0.09 ms). Clouds fade to the sky's own fog cube between 0.3 × and 1 × `fadeEnd` (per preset:
Normal 6 km, High 7.5 km, Ultra 9 km) and are discarded past it, so cells swap unseen. Depth: the clouds draw first in the
opaque pass with a perspective depth of their own (near 100 m, far 12 km, the whole 24-bit buffer), then one full-screen
depth-only quad flattens every cloud pixel to just short of 1.0: behind all terrain, in front of the sky box and the moon. Lit by the scene's own sun/hemisphere lights with wrapped diffuse and sky-coloured fill: sun-coloured at
dusk, dark slate at night. Off on the Low preset (like every other non-gameplay GPU cost); the map occluder hides them.

### Cost (seed 6, Normal, headless, 1400×900, GPU timer queries on the full world pass, 8 interleaved pairs)
+6 draw calls, +112 k triangles (274 clouds, ~410 tris each; frame 335 k → 447 k). GPU time median 7.9 → 5.2 ms looking
at the sky and 7.8 → 5.5 ms at a road pitch: the clouds hide pixels the sky shader (fbm texture + stars) would shade, which
costs more than the clouds. Not run in the playtest bench (another agent held the machine).

### Cloud shadows on the ground: not built
Would take a top-down cloud-mask texture (render the clouds into ~512² on each cell change) sampled by the terrain, road
and prop shaders: one extra fetch per ground fragment. The far shadow cascade cannot cover kilometres at a usable texel.

## Tracker
- [x] Clouds as real geometry out to the horizon, in a narrow altitude band, no visible repeat
- [x] Cost measured (draw calls, triangles, frame time) — headless GPU timer A/B, not the playtest bench
- [x] Owner look 1 (11-29): "Not right": z-fighting jitter, too clear at distance → both fixed (Log)
- [x] Owner look 2 (11-30): good enough to land (merged b77b99fb); flat bottoms → squashed-dome undersides (Log)
- [ ] Owner look 3: the undersides

## Decisions
- Owner, 11-29 look: "Not right. There's some z fighting on the clouds. They're jittering between two different layers ... Also,
  bring the fog in a little bit closer, at least on normal distance. The clouds are more clear than they should be at distance."

## Open questions
- Haze distance `fadeEnd` is an agent [DEFAULT]: Normal 6000 m, High 7500, Ultra 9000 (all were 9000; the fade starts at 0.3 ×).
- Every slider default is an agent [DEFAULT]: base altitude 1200 m, band 250 m, cover 0.4, size 300–900 m, drift 4 m/s.
- Underside depth `BASE_SQUASH` 0.3 is an agent [DEFAULT] (no slider: it rebuilds the shapes).
- Dusk look: facing the sun, cloud bases read dark with orange flanks (the key light is held ≥ 3° up). Keep, or light the bases at sunset?

## Files
`src/clouds.js` · `src/main.js` (construct, update, seed, Quality presets, debug folder) · `src/moon.js` (pinned to the far plane)

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-30 — bottoms (lane c2, 4af2dcdf): cause = buildShape snapped every vertex below y 0.02 to the base plane, one flat
  polygon, one shade. Now the whole blob union is built, buried test run, then y < 0 scaled by 0.3 (not a mirror: the blobs sit
  above the base). Tris/shape 366–448 → 369–446 (+0.5 %), draw calls 7 → 7. Flicker 0.02–0.04 (was 0.05–0.07). Shots before/after
  ×{up,below,side} seeds 52823/210666/50408 in wip/feat-335/bottoms/. Affected non-browser gates: none; vite build ok. Unverified: dusk.
- 2026-11-30 — owner (second look): 'good enough to land. the bottoms of the clouds are flat though, probably a modeling artifact... you could possibly flip the models if theyre vertically symmetrical otherwise just finish modeling the bottoms'. Land, then fix the bottoms.
- 2026-11-29 — built on land/feat-335-clouds (lane s); cost above; screenshots wip/feat-335/feat335-{noon,dusk,high-horizon}.png.
  Unverified: driving with it (cell swaps at speed), live-exposure metering with big clouds in the centre, a real laptop GPU.
- 2026-11-29 — owner look 1 acted on (lane c2, 6da543ff): jitter = depth precision, the clouds' log-remapped band behind the terrain
  was ~2100 steps of the 24-bit buffer (2 m at 1.5 km, 11 m at 9 km), so crossing blobs z-fought as the wind moved them. Fix: own
  depth first, flattened by a quad. wip/feat-335/flicker.mjs, A→B→A pixels per 1000 cloud px per frame: 24–34 → 0.05–0.07.
  Haze `fadeEnd` per preset + slider (Normal 9000 → 6000). 17/17 affected gates green. GPU at a road pitch in the noise
  (on−off −2.3 → −1.0 ms, another lane on the GPU). Unverified: night/moon behind clouds, the map-open frame, a real laptop.
