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
Owner looks at `land/feat-335-clouds` on :3891 (debug panel → *Clouds (FEAT-335)* to tune), then the orchestrator lands it.

## Summary
Owner: "id like to add clouds. they should be cumulus style, opaque, low poly almost cartoonish. The look I desire has them as an actual model in the world and is repeated forever until the horizon, but there should be a trick we can use to get them in the game with very little performance overhead. Ideally, there is no obvious pattern. They should occur in a relatively narrow altitude band"

## Description
### How it works (`src/clouds.js`)
Six cloud shapes are built per seed (overlapping lumpy icosphere blobs, flat base, faceted, buried faces dropped), each ONE
instanced mesh: 6 draw calls for the whole sky. Every 700 m grid cell (in a frame drifting with one seeded wind vector)
holds at most one cloud, placed by a hash of (seed, cell): position jittered over the whole cell, size, yaw, height in
the band, squash and shape. A low-frequency noise thins the cover into clumps and gaps. The list is rewritten only when
the camera crosses a cell (0.09 ms). Clouds reach 9 km, fading to the sky's own fog cube from 2.7 km; past 9 km they are
discarded, so cells swap unseen. The far plane (1000 m) is beaten by rewriting depth in the vertex shader (log of
distance spread over the depth-buffer band behind all terrain); the moon is pinned to the far plane like the sky box so
clouds cover it. Lit by the scene's own sun/hemisphere lights with wrapped diffuse and sky-coloured fill: sun-coloured at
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
- [ ] Owner look

## Open questions
- Every slider default is an agent [DEFAULT]: base altitude 1200 m, band 250 m, cover 0.4, size 300–900 m, drift 4 m/s.
- Dusk look: facing the sun, cloud bases read dark with orange flanks (the key light is held ≥ 3° up). Keep, or light the bases at sunset?

## Files
`src/clouds.js` · `src/main.js` (construct, update, seed, Quality presets, debug folder) · `src/moon.js` (pinned to the far plane)

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-29 — built on land/feat-335-clouds (lane s); cost above; screenshots wip/feat-335/feat335-{noon,dusk,high-horizon}.png.
  Unverified: driving with it (cell swaps at speed), live-exposure metering with big clouds in the centre, a real laptop GPU.
