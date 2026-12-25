---
id: BUG-351
type: bug
status: completed
severity: major
opened: 2026-12-24
source: owner, 2026-12-24 — "some areas of gravel roads have an almost shimmery graphical glitchy kind of texture to them."
relates: FEAT-423, src/road-mesh.js, test/gravel-shimmer.mjs
---
lane: GS

# BUG-351: Gravel roads shimmer in places

## Next steps
None for a lane. The owner's own screen is the last word: the numbers below are from a Mac, not from Direct3D on his card.

## Summary
Three faults in the loose road's shader, all measured, all in `src/road-mesh.js`, all fixed there. On a high fill single pixels
were drawn as dark asphalt; the wheel paths and the ragged edge had outlines with no smoothing; the rock maps were read so sharply
that chips a pixel wide crawled, worst under a low sun. No height, mesh or collider changed.

## Description
### The three causes
1. **A pixel read as asphalt.** `aMark.z` carries 2 x the surface kind plus how far the verge is cut rock (0 to 1). Where the road
   stands about 2 m or more over the land that share is exactly 0, so gravel is exactly 2.0. The GPU interpolates it and now and then
   returns a hair under 2, and `floor(z / 2)` then says asphalt (on a dirt road: gravel). Dark dots, dotted along the mesh's seams on
   a Mac, that come and go with the camera. Only on fills, which fits "some areas". How often it rounds down is up to the GPU.
2. **Bare `step()` outlines** on the wheel paths, the ragged edge, and the dirt road's grass and mottle; its half-meter noise also
   ran on past the distance where it is finer than a pixel.
3. **Rock maps at one texel a pixel.** Their relief turns into strong light and dark under a low sun. Now read two pixels wide.

Which of the three the owner saw is inferred, not proven. The first is the likeliest ("glitchy", "some areas").

### The measure
`test/gravel-shimmer.mjs`: the frozen view drawn 16 times, shifted by quarter pixels; a pixel's standard deviation is its flicker, in
8-bit steps. 2560x1440, scale 1, seeds 6, 2718281 and 31415927. Share of road pixels that flicker by more than 8 steps, before -> after:

| View | 12-40 m | 40-120 m | past 120 m |
|---|---|---|---|
| gravel on a fill, day, chase, seed 6 | 1.5 -> 0.02 % | 1.3 -> 0 % | |
| gravel on a fill, day, cockpit, seed 2718281 | 1.5 -> 0.01 % | 8.6 -> 0 % | |
| gravel on a fill, day, cockpit, seed 31415927 | 1.7 -> 0 % | 2.7 -> 0 % | 9.8 -> 0 % |
| gravel on a fill, dusk, chase, seed 6 | 13.5 -> 1.1 % | 0.9 -> 0 % | |
| gravel on a fill, dusk, cockpit, seed 2718281 | 10.5 -> 0.5 % | 0.2 -> 0.04 % | |
| gravel crest, day, chase, seed 2718281 | 1.6 -> 0.04 % | 1.7 -> 0 % | 3.1 -> 0.05 % |
| dirt on a fill, day, cockpit, seed 6 | 6.3 -> 0 % | 15.4 -> 0.04 % | |

Pixels read as the wrong surface: 13 to 220 a frame on fills -> 0 in every view. By step: the outlines took the far road and all of
dirt; the wider map read took the dusk flicker (13.4 -> 1.1 % where the outlines alone left 13.4).

### Ruled out
- Depth fighting at the rolled-off edge: the outer quarter flickers no more than the middle of the road.
- Asphalt: unchanged (within 0.1 point in every band). Its painted edge line does flicker past 40 m on one seed (13 to 16 %), an
  older matter, left alone.

## Tracker
- [x] The cause found with numbers
- [x] Each fix measured before and after, on three seeds, chase and cockpit, day and dusk
- [x] Asphalt unchanged
- [ ] Seen on the owner's PC

## Files
`src/road-mesh.js` · `test/gravel-shimmer.mjs`

## Log
- 2026-12-24: built (lane GS). `road-surface` and `privacy-scrub` green; the other gates the diff selects were not run (DEC-930).
  Not measured before/after: the junction pads' own gravel/asphalt outline (still a hard edge; 0.9 to 2.9 % of its pixels flicker on seed 2718281).
