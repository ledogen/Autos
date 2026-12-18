---
id: FEAT-418
type: feature
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "pull the grass towards other foliage a tiny bit. i still like the saturated look its more "fun" ... this is an area where a smart agent could really cook and I could evaluate from a couple options"
relates: ART-STYLE.md, FEAT-400, FEAT-402
---
lane: Opus (world render)

# FEAT-418: Nature look: pull the grass toward the foliage greens, ground speckle options (direction D)

## Next steps
Built on `land/feat-418-nature` (lane f418). Orchestrator runs the browser job (`node test/feat418-shots.mjs`, see Log), then the
owner picks one ground look from the sheet. The pick becomes the default (`terrainGroundLook`) and the other options are deleted.

## Summary
Lime grass is the most saturated colour on screen; ground speckle reads like a noise texture. Owner wants the grass nudged only, and wants options for the ground.

## Description
Source: the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k (direction D).

Owner: "pull the grass towards other foliage a tiny bit. i still like the saturated look its more 'fun'. i think id also like the way color bands feel. I'm slightly worried that color bands would clash with the bump maps we have. I'm actually a fan of the gravel texture in bump map. It reads nicely at mid distances but not very well up close because you can see the pixelation. Maybe we can trade this for more prop scatter but I fear that would be too expensive. Especially if they're collidable then low quality needs to receive them as well."
Options to produce: (a) grass nudge only; (b) colour bands on the ground, checked against the bump map; (c) bump map kept for mid distance, faded close up; (d) prop scatter instead, with the cost measured and low quality getting colliders (collidable props must exist in low quality too). Cost numbers, not guesses.

## Tracker
- [x] Grass nudged toward bush/canopy greens, still saturated (0xbfc219 → 0x99b217)
- [ ] Options sheet: bands vs bump vs scatter, with cost (built; screenshots are the browser job)
- [ ] Owner picks one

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

## Open questions
- Which ground option?

## Links
the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k

## Files
src/terrain*.js · src/materials*.js · ART-STYLE.md

## Log
- 2026-12-17: lane f418 built the grass nudge + the five-way ground-look switch (commits 19dffc54..). Fingerprint
  identical to main. BROWSER JOB: `node test/feat418-shots.mjs --out=/Users/ledogen/CodeShit/CarGame/wip/feat-418/branch`
  and `node test/feat418-shots.mjs --root=/Users/ledogen/CodeShit/CarGame --looks=0 --out=/Users/ledogen/CodeShit/CarGame/wip/feat-418/main`
  (grass before). Unverified: the GLSL compiles (no browser on a lane); GPU ms not measured (stats.json has calls/tris).
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
