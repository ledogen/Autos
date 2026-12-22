---
id: FEAT-418
type: feature
status: closed
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "pull the grass towards other foliage a tiny bit. i still like the saturated look its more "fun" ... this is an area where a smart agent could really cook and I could evaluate from a couple options"
relates: ART-STYLE.md, FEAT-400, FEAT-402
---
lane: Opus (world render)

# FEAT-418: Nature look: pull the grass toward the foliage greens, ground speckle options (direction D)

## Next steps
Owner 12-18 (DEC-769): sharp maps if truly free, else sharper only near the camera; bands + grass judged on a meadow, an open
field and a mountain. Two browser jobs (Log 12-18): `test/feat418-cost.mjs` (is look 3 free?), then `test/feat418-shots.mjs`
(the three views, two random seeds, every look + grass BEFORE/AFTER). Then the owner picks bands yes/no and the grass.

## Summary
Lime grass is the most saturated colour on screen; ground speckle reads like a noise texture. Owner wants the grass nudged only, and wants options for the ground.

## Description
Source: the art-pass artifact [link removed] and owed card artpass-5k (direction D).

Owner: "pull the grass towards other foliage a tiny bit. i still like the saturated look its more 'fun'. i think id also like the way color bands feel. I'm slightly worried that color bands would clash with the bump maps we have. I'm actually a fan of the gravel texture in bump map. It reads nicely at mid distances but not very well up close because you can see the pixelation. Maybe we can trade this for more prop scatter but I fear that would be too expensive. Especially if they're collidable then low quality needs to receive them as well."
Options to produce: (a) grass nudge only; (b) colour bands on the ground, checked against the bump map; (c) bump map kept for mid distance, faded close up; (d) prop scatter instead, with the cost measured and low quality getting colliders (collidable props must exist in low quality too). Cost numbers, not guesses.

## Tracker
- [x] Grass nudged toward bush/canopy greens, still saturated (0xbfc219 → 0x99b217)
- [ ] Options sheet: bands vs bump vs scatter, with cost (built; screenshots are the browser job)
- [ ] Look 3 frame cost measured (GPU active cycles, High + Low, near ground) and the boot delta
- [ ] Owner sheet: meadow, open field, mountain into the sky; two random seeds; every look; grass BEFORE/AFTER pairs
- [ ] Owner picks one (DEC-769: sharp maps if free; bands + grass after the new sheet)

## Decisions
- Grass, linear HSV (terrain colours are linear): hue 61° → 70°, value 0.76 → 0.70, saturation 0.87 kept. Foliage for
  reference: bush 77°, aspen canopy 80°, grass tufts 100°, pine 108°. The meadow colour is untouched.
- The close-up "pixelation" is texel magnification of the 256 px surface maps: the rock map is 8 m / 256 = 31 mm per
  texel, about 3–4 screen pixels at the chase cam's nearest ground; cut/fill faces carry that map's albedo at full
  strength, which is the "blocky camouflage" of frame 0162. The dirt map is 9.4 mm per texel.
- One switch, Terrain Look → Ground look (`terrainGroundLook`, `?groundLook=N`), uniforms only (no recompile):
  0 Current · 1 Bands (fine mottle → 4 flat bands from a 3× coarser noise tap; relief kept, to judge the clash) ·
  2 Fade near (relief + albedo maps flat inside 3 m, full from 10 m; sliders) · 3 Sharp maps (dirt + rock maps at
  512 px) · 4 Fade near + gravel (option 2 plus 2400 extra small-rock candidates per chunk, non-collidable).
- Costs: Bands +1 texture tap and ~4 ALU per live terrain pixel (inside 55–70 m; the far bake absorbs it), 0 draw
  calls. Fade near ~6 ALU, 0 draw calls. Sharp +4.2 MB VRAM and +~0.2 s once at boot (measured 140 → 305–343 ms on a
  loaded machine), same taps. Gravel: small rocks per chunk 302 → 2172 (seed 6) and 231 → 2167 (seed 31337), +~37k
  triangles per litter chunk, scatter +4–5 ms per chunk on the main thread (test/bench-scatter.mjs), 0 draw calls
  (the 3 existing instanced meshes). Visual only, so the Low-tier collider concern does not apply.
- World fingerprint identical to main with the default look (gravel = 0 is byte-unchanged output).
- DEC-769 (owner 12-18): sharp maps if truly free, else higher res within ~5 m of the camera. Note for that fallback: the maps
  are trilinear-mipmapped, so the GPU already reads the 512 map's top level only where the 256 map would be magnified
  (rock: texel 15.6 mm, so within ~10-16 m at the owner's canvas; dirt: 4.7 mm, within ~5 m). A hand-built 5 m blend would
  sample both maps (two more taps) to get what the mip chain does for free; it can save neither the 4.2 MB nor the boot bake.
- Spots (test/feat418-spots.mjs, pure node): seeds 1896405408 + 3494015367 (crypto random). Grass only grows below the 60 m
  treeline, i.e. in valleys, and the fine layer rolls ±5-10 m per 60 m there, so no "flat field" exists: the open field is
  the longest line of sight from 3 m (700-920 m) over a grass foreground; the mountain is the steepest skyline 600 m+ out
  standing 200+ m above the eye (19-21°). Candidates per seed are in the finder's stdout and the shot run's spots.json.

- 2026-12-22, polish lane P2 (ship mode, DEC-810): the shards stay sharp (DEC-769, DEC-809) but go quiet. Dirt + rock normal maps carry one flat
  tilt per shard (they drew a dark saw-toothed outline round each), rock tint ±25 % → ±12 %. Dirt map stays 256, bands off, grass colour untouched.
- 2026-12-22, polish lane P2: ground near a cut or fill bank loses its grass by the bank's extra slope (terrain.js `_bankSlopeGrid`); flat meadow keeps it.

## Open questions
- Which ground option?

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/terrain*.js · src/materials*.js · ART-STYLE.md

## Log
- 2026-12-22, polish lane P2: camo shoulders, blurry slope smudges and lime patches fixed. Same texture taps, sizes and VRAM; ~1.4 ms CPU once per chunk
  that a road touches. The far bake now centres on the free camera while it flies, and its pebble coverage is averaged, not cut.
- 2026-12-18: cost run, look 3 vs 0: High +2.2 % / +2.0 % GPU (chase / ground, drift ≤ 1.1 %), Low +0.3 % / −0.9 %:
  not free on High. Added look 5 Sharp rock (rock only at 512) to price; 35c534cc. Shots fixed (__world is ?prof=1 only).
- 2026-12-18: lane gl1218: DEC-769; test/feat418-cost.mjs (look 0 vs 3, A-B-A-B, active cycles, High + Low, boot bake);
  test/feat418-spots.mjs + shots rewritten for meadow / field / mountain on two random seeds. BROWSER JOBS from the worktree:
  `node test/feat418-cost.mjs --out=$HOME/CodeShit/CarGame/wip/feat-418/cost` then
  `node test/feat418-shots.mjs --out=$HOME/CodeShit/CarGame/wip/feat-418/views`. Unverified: both need the browser.
- 2026-12-17: lane f418 built the grass nudge + the five-way ground-look switch (commits 19dffc54..). Fingerprint
  identical to main. Browser job: test/feat418-shots.mjs (the old roadside/rock/grass framing, since replaced). Unverified: the GLSL compiles (no browser on a lane); GPU ms not measured (stats.json has calls/tris).
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-18 (orchestrator): quiet-machine cost rerun, GPU active cycles vs look 0 — High chase look 3 +2.0 %, look 5 +1.1 %; High ground look 3 +2.5 %, look 5 +0.2 %; drift 0.0 / -0.8 %; Low all within drift. Out: wip/feat-418/cost-rock2. Owner card feat418-views-look.
- 2026-12-21 — closed under ship mode (DEC-810): nature options merged (6a3ce86d, DEC-809), default unchanged; the ground bands pick is post-alpha (Later).
