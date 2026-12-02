---
id: FEAT-281
type: feature
status: open
severity: minor
opened: 2026-11-17
source: owner, 2026-11-17 (inbox) — "Slide the main menu camera up a little bit (and, second message, inbox 20261118024140-6xz5:) main menu increase autos font size by 60%"
relates: FEAT-41, FEAT-248, src/main.js
---
lane: Free lane (menus)

# FEAT-281: Main menu: camera slides up a little; AUTOS title 60 % bigger

## Next steps
Built and measured (2026-12-02). Left: owner look.

## Summary
Two look changes on the main menu: the scene camera moves up a little, and the AUTOS title font is 60 % bigger.

## Description
Owner's words, verbatim (inbox 20261118023958-g9fw and 20261118024140-6xz5):

> Slide the main menu camera up a little bit
> (and, second message, inbox 20261118024140-6xz5:)
> main menu increase autos font size by 60%

## Tracker
- [x] The main menu camera sits a little higher
- [x] The AUTOS title is 60 % larger than today
- [x] Both read correctly at both UI scales (FEAT-248)

## Decisions

## Open questions
- "A little bit" for the camera has no number: a lane shows a before/after.

## Links
FEAT-41, FEAT-248, src/main.js

## Files
src/main.js (main-menu scene) · index.html / CSS (title)

## Log
- 2026-11-17 minted by the scribe from the owner's inbox (20261118023958-g9fw and 20261118024140-6xz5).
- 2026-11-17 ui-1117b: camera look-at +0.35 m (CAM_RISE_M in stage.js); title 30 -> 48 px, spacing 9 -> 14. UI-scale check (FEAT-248) not done. Look pending.
- 2026-12-02 measured in the page (Chrome, own Vite, 1600x900 and 1280x720, Small and Big): the title computes 48 px / 14 px spacing at both scales (30 x 1.6 = 48, exact); its box is 214 px wide at Small, 300 px at Big (x1.40 = the Big zoom), top-left at 68 / 95 px, inside the viewport, 28 / 39 px above the first button (no overlap), the menu column does not scroll at either size. Camera: the rig rises 0.35 m with the look-at, view direction unchanged, so the truck sits 0.35 / (2 x 6.82 m x tan 19 deg = 4.70 m) = 7.5 % of the frame height lower, the same share at every viewport and UI scale (the 3D layer is not zoomed). Meets the ticket; only the owner's look is left.
