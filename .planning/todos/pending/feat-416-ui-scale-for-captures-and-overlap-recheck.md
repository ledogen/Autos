---
id: FEAT-416
type: feature
status: open
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "I feel like the UI is enormous ... Make sure to fix this silly UI size on all of the data that gets sent to test agents. It's not a faithful impression of what the game should be like."
relates: FEAT-248, FEAT-400, FEAT-404, FEAT-406, FEAT-390, test/autoplay.mjs, DEC-463, DEC-743
---
lane: Spare, Sonnet, UI/text (harness + a layout pass)

# FEAT-416: UI scale: fix the capture scale first, then re-check the bottom-of-screen overlaps (direction B)

## Next steps
FIRST (done, unverified): the capture now renders a 1440x900 viewport and shrinks frames to 960 px (land/feat-390-autoplay 6df9b9a5); confirm on the next capture that frames are 960x600 and the HUD reads at laptop proportion. THEN the orchestrator re-runs a capture and an art pass; only then do the overlap rows below get fixed.

## Summary
The AI playtest and art-pass frames are 960x600 at UI scale 100. The owner calls the UI enormous: the capture is not the real game. Fix it, and make the default scale a sane proportion of screen real estate. Many overlap findings may vanish.

## Description
Sources: the art-pass artifact [link removed] and owed card artpass-5k (6, 26, B); .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) [dash-covers], [title-cut].

Owner: "First, adjust the UI size to be a reasonable proportion of screen real estate. Then evaluate this. I agree that some things overlap that probably don't have to." And: "Like many of these things, this probably actually isn't a problem at reasonable UI scales."

Rows to re-evaluate AFTER the scale fix: art fixes 3 (dialogue card over objective), 4 (quick-slot hint over objective), 6 (tire screen cut at left), 7/8 (map legend over offers/list, not picked by the owner), 9 (prompts stack), 26 ("park Space to shop" over gauges); [dash-covers] "the dash covers the lower right quarter"; [title-cut] "HICLE CONDITION" cut at the left; direction B: fixed HUD slots (the top left is empty in every driving frame; UI-STYLE 8 reserves it for a minimap, so moving dialogue there needs a decision).
Setting: the harness may pass a window of 1920x1080 or set uiScale to match; the in-game default (settings.js uiScale 100, DEC-355/463 history) may need to depend on viewport height.

## Tracker
- [ ] Playtest and art-pass captures run at a faithful scale (window and uiScale set)
- [ ] Default UI scale is a reasonable share of the screen
- [ ] Re-run a capture; list the overlaps that remain
- [ ] Fix remaining overlaps with fixed slots (direction B); decide the minimap-slot question

## Decisions
- 2026-12-17, owner: Fix the UI scale first, then re-evaluate overlaps; all data sent to test agents must be faithful (art-pass notes 6, 26, B).

## Open questions
- If dialogue moves to the empty top left, what happens to the minimap plan?

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
test/autoplay.mjs · src/settings.js · src/main.js _applyUiScale · src/hud.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 orchestrator: harness fix 6df9b9a5 on land/feat-390-autoplay (FRAME_CLIP; viewport 1440x900, frame width 960 kept for the readers). A viewport-relative default scale is NOT built: judge after one capture whether 100 % at a laptop viewport is already sane.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): autoplay tooling (the capture scale), not the game.
