---
id: FEAT-383
type: feature
status: closed
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 — "start some additional work to do better edge blending on the driveway they do stick out a little too much. maybe dither the edges? maybe just a crossfade is fine too."
relates: BUG-315, FEAT-302, DEC-517, ART-STYLE.md, src/main.js (_driveCut / _driveGeos), src/road-carve.js driveRibbon
---
lane: unplaced

# FEAT-383: Blend the driveway's edges into the ground

## Next steps
Dither built on `land/feat-383-driveway-blend` (worktree CarGame-feat363). The orchestrator shoots the jank sites before
(main) / after (branch) — commands in the Log — and puts the pair to the owner. Crossfade / paint-into-terrain not built.

## Summary
The gravel driveway (a ribbon 2 cm over the carved ground, in the terrain's own shader) has hard edges and stands out. Soften
the edge into the surrounding ground.

## Description
Options, cheapest first:
- **Dithered edge** (the owner's idea): the ribbon's outer ~0.5 m discards pixels by a screen-space ordered-dither threshold
  that rises toward the edge. Stays opaque (no transparency sorting), reads as a scatter of gravel into dirt.
- **Crossfade**: blend the ribbon's colour/surface toward the ground's over the edge band (per-vertex weight on extra edge
  vertices). Needs the ground colour under it: same shader, so feasible.
- **Paint it into the terrain**: draw the driveway's gravel into the terrain's own surface weights with a soft falloff, so the
  ground itself fades; the ribbon stays only as the collider (MESH == PHYSICS holds: same vertices). Probably the cleanest
  long-term look, a bigger change.
ART-STYLE.md: flat colours, faceted. Check the edge treatment keeps the faceted look. Physics is untouched (the collider is the ribbon).

## Tracker
- [ ] Options tried on 3 sites (jank sheet), before/after pictures to the owner — dither built; shots are a browser job
- [x] The pick built; perf unchanged (draw calls, shader cost) — 0 new draw calls, 0 new programs (see Decisions)

## Decisions
- 2026-12-10 (lane): the **dither**, in WORLD cells (0.1 m, a stone each) rather than screen pixels: a screen pattern is
  pinned to the screen and swims as the camera moves; ground cells hold still and stay hard-edged (ART-STYLE faceted). The
  cell is a slider: 0 = screen pixels. Band 0.5 m. Sides and pad end only; the road end stays solid (it butts the asphalt).
- Cost: the driveway is drawn by `terrain.driveMaterial`, a sibling of the bore floor on the SAME program (no compile, no
  draw call). Every terrain fragment pays one uniform compare (branch never taken) + one float varying; driveway fragments
  ~15 ALU ops + a discard (the program already discards at tunnel mouths, so no early-Z change). Collider untouched:
  `aEdge` is a drawing attribute; positions + indices hash identical to main on 27 ribbons.
- Crossfade (not built): would need the ground's colour/surface weights at each edge vertex; the dither needs nothing.

## Open questions
- Owner's look: band width (0.5 m) and cell (0.1 m stones vs 0 = screen-pixel fade) — both live sliders under the debug
  panel's terrain look folder ("Driveway edge dither", "Driveway dither cell").

## Links
BUG-320 (the ribbon this draws), BUG-315 (`test/bug315-shots.mjs`, the jank sites), DEC-517, DEC-498.

## Files
`src/main.js` · `src/road-carve.js` · the terrain shader

## Log
- 2026-12-09: minted from the owner's request.
- 2026-12-10: dither built (97ed5853): driveRibbon returns per-vertex `edge`, main.js draws with `terrain.driveMaterial`.
  Physics fingerprint ALL IDENTICAL to main; driveway collider positions+indices hash identical (27 ribbons). Affected gates
  (163, serial) log: CarGame/wip/feat-383/run-all.log. Shots: `tools/chrome-slot.sh node test/bug315-shots.mjs --only=jank
  --seed=3743571790 --port=<p> --out=CarGame/wip/feat-383/<before|after>` from main / this branch. Look unverified.
- 2026-12-10: LANDED (merge 31faa7b3): dithered edge, 0.5 m band, 0.1 m ground cells. 161 gates green, physics fingerprint identical, smoke 49 steps, pad-e2e ALL OK. Before/after crop sent to the owner (wip/feat-383/edge-before-after.png); band width is a live slider, owner card feat383-band.
