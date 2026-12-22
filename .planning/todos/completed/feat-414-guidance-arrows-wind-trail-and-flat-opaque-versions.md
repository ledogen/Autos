---
id: FEAT-414
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "make them like "currents in the wind. swoopy magical trails" ... Build this and the opaque version and ask me to choose."
relates: FEAT-415, FEAT-400, FEAT-402, ART-STYLE.md, src/guidance*.js
---
lane: Opus (render/shader)

# FEAT-414: Guidance arrows: build BOTH a wind-trail version and a flat opaque version; owner chooses

## Next steps
Built on `land/feat-414-arrows`. Orchestrator runs the browser job (`node test/feat414-shots.mjs --out=~/CodeShit/CarGame/wip/feat-414/shots`) and puts the choice on an owed card. On the owner's pick: delete the other look (GUIDE_LOOKS row, its geometry, and `wind-trail.js` if flat wins; the GUI row goes either way).

## Summary
The chevrons, turn arrows and wrong-way arrows are translucent, speckled, and flood the screen cyan from inside (art fixes 1, 2; direction A; the dive's [arrow-slab] check: "a white and pale-blue slab fills a third of the frame"). Build two replacements and let the owner pick.

## Description
Sources: the art-pass artifact [link removed] and owed card artpass-5k; .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [arrow-slab].

Version 1, owner: "make them like 'currents in the wind. swoopy magical trails' of an effect we can later use for spirit interactions in the world. should be either translucent white or slightly earthy. see if you can devise a simple cheap shader for this maybe? or maybe just animate some line art for each type of arrow?" Keep it reusable (spirits).
Version 2, owner: the flat opaque version (art direction A: one flat faceted colour, no noise).
Both: "it can still fade out when the camera is near (3m?)". A 3 m fade also ends the cyan flood (fix 1) and the slab.
The same treatment may carry to zone marking: FEAT-415.
Open: which arrow types (turn, chevron, wrong-way, destination) each version covers; budget (fill rate, draw calls).

## Tracker
- [x] Wind-trail version (cheap shader or animated line art), translucent white or earthy
- [x] Flat opaque version
- [x] Both fade out within ~3 m of the camera
- [x] Switch to flip between them (debug menu: GPS (FEAT-39) → Arrow + zone look); screenshot script for the owner (sheet itself: browser job)
- [ ] Owner picks one; the other is deleted (no dead code)

## Decisions
- 2026-12-17, owner: Build both and ask the owner to choose (art-pass note 2 and A).

## Open questions
- Wind-trail vs flat opaque: owner chooses after the sheet.

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/guidance*.js · src/road-arrows*.js · ART-STYLE.md

## Log
- 2026-12-17 lane f414: both looks behind `GpsSystem.setLook` (flat · wind · wind-earthy), every glyph type (chevron, junction board, start arrow, ring, objective marker). Wind = `src/wind-trail.js` ribbons + comet shader, no texture, reusable. Near fade per fragment, gone inside 1.5 m, full past 3 m. Switch is a uniform: no recompile (gate wind-trail). Draw calls unchanged. Pictures unverified (browser job).
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — closed under ship mode (DEC-810): wind-white arrows merged (cc1fad95, DEC-753); the default look stands.
