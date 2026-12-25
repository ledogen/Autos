---
id: FEAT-430
type: feature
status: closed
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24, typed while playing
relates: FEAT-394, DEC-700, DEC-444, src/service-screen.js
---
lane: PM

# FEAT-430: the Shop / Jobs chooser sits in the middle of the screen

## Next steps
None: built. It lands with `loop/playtest-fixes`.

## Summary
Parking at a place that has both a shop and work opens two buttons, Shop and Jobs. They stood at the right edge; they now stand in the
middle of the screen. Order, focus and Back are unchanged. The two
buttons are now the big ones DEC-700 asked for: their size rule had lost to the plain button's since 12-12.

## Description
CSS only, on the existing `#svc-screen` while its card is the chooser (`.choose`). The screen's box shrinks to the card, because
`tut-gate.js` `placeCard` reads that box to keep a lesson card off it. A place with no offers skips the chooser as before (DEC-700),
and the shop it opens keeps its place at the right.

## Tracker
- [x] the chooser centred at every window and UI size
- [x] the shop's card unmoved
- [x] nothing on screen covered by it, the tutorial's shop lesson included

## Decisions
- 2026-12-24, owner: "It might be worth putting the jobs vs. ops buttons menu in the middle of the screen instead of off to the side. There's nothing else the player needs to address when that screen is up. Like if they just opted a POI and popped the handbrake up, they would see two options. You know, "Why are you here?" That could be front and center I feel like." (DEC-700, amended)

## Files
`src/service-screen.js`

## Log
- 2026-12-24 PM: built (3d5f6b1e1 place, 20b964ad8 button size, then slimmer buttons on windows up to 760 px tall). Smoke steps boot, story, uiscale (the chooser's own checks and arrow walk) and the
  four gates the diff names. Measured at 1920x1080 and 1000x700 (100 %), 1280x720 and 1920x1080 (140 %), at a shop and in the
  tutorial's peanut lesson. Not run: pad test, full smoke (DEC-930).
