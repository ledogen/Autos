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
Opus lane produces 2-3 options with a screenshot sheet (browser job); the owner picks.

## Summary
Lime grass is the most saturated colour on screen; ground speckle reads like a noise texture. Owner wants the grass nudged only, and wants options for the ground.

## Description
Source: the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k (direction D).

Owner: "pull the grass towards other foliage a tiny bit. i still like the saturated look its more 'fun'. i think id also like the way color bands feel. I'm slightly worried that color bands would clash with the bump maps we have. I'm actually a fan of the gravel texture in bump map. It reads nicely at mid distances but not very well up close because you can see the pixelation. Maybe we can trade this for more prop scatter but I fear that would be too expensive. Especially if they're collidable then low quality needs to receive them as well."
Options to produce: (a) grass nudge only; (b) colour bands on the ground, checked against the bump map; (c) bump map kept for mid distance, faded close up; (d) prop scatter instead, with the cost measured and low quality getting colliders (collidable props must exist in low quality too). Cost numbers, not guesses.

## Tracker
- [ ] Grass nudged toward bush/canopy greens, still saturated
- [ ] Options sheet: bands vs bump vs scatter, with cost
- [ ] Owner picks one

## Open questions
- Which ground option?

## Links
the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k

## Files
src/terrain*.js · src/materials*.js · ART-STYLE.md

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
