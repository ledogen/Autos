---
id: FEAT-379
type: feature
status: open
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "We should definitely add a sound effect for rock slides probably multiple one for the boss rock slide and one for a regular one"
relates: FEAT-120 (§ Rock slide), FEAT-26, FEAT-27, FEAT-326, DEC-209
---
lane: unplaced

# FEAT-379: Rock slide sounds, one for the boss's slides and one for a regular slide

## Next steps
Built and wired (land/feat-379-rock-slide). Owner listens to the two takes in the Sounds tab (Rock slide card); browser: cdp-smoke's rockslide step.

## Summary
FEAT-120's "Rock slide" row is still todo. Two sounds: the boss run's blasting slides (bigger, a blast then the fall) and the
regular roadside slide.

## Description
Library (`python3 -I wip/sonniss/sort.py find rock`): best source "Soundrangers - Foley Elements Rocks, Dirt And Stone" in
"Sonniss.com - GDC 2018 - Game Audio Bundle Part 5of8.zip" (deleted, re-download). On disk only one-shots
(`Rock_Impact_Slide_Various_Garbage_MONO_09.wav`, `PM_RI_Source_53 Rocks Impact Hit Single Stone.wav`). Layer a rumble bed with
the per-rock impacts (the slide's bodies already exist: an impact per rock contact, capped).

## Tracker
- [x] Takes in wip/audio/rock-slide-boss and wip/audio/rock-slide (the Sounds tab plays them)
- [x] Wired: boss slides vs regular slides, distance-attenuated, a cap on per-rock voices
- [ ] Owner's ear

## Files
`src/rockslide-audio.js` · `src/sample-audio.js` · `src/main.js` · `assets/audio/rockslide/` · `test/rockslide-audio.mjs`

## Log
- 2026-12-09: minted from the tracker inbox (20261209084210-x4lc).
- 2026-12-14: built on land/feat-379-rock-slide. Sources all on disk (Soundrangers Foley Rocks + Thunder, Antisample Rocks and Stones); 944 KB added. Blast layers UNDER the cartoon blast (DEC-496 "the blast feels good"), which stays.
