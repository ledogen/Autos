---
id: FEAT-379
type: feature
status: closed
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "We should definitely add a sound effect for rock slides probably multiple one for the boss rock slide and one for a regular one"
relates: FEAT-120 (§ Rock slide), FEAT-26, FEAT-27, FEAT-326, DEC-209
---
lane: unplaced

# FEAT-379: Rock slide sounds, one for the boss's slides and one for a regular slide

## Next steps
Owner's ear on round 2 (DEC-763): Sounds tab rows "Rock slide" (`r2-regular-30m` / `r2-regular-120m`, the same slide at two distances) and "Rock slide boss" (`r2-boss`; the row shows once this branch lands, the takes are already in wip/audio/), or in game on the branch. Lands with land/feat-397-distortion (merged in).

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
- 2026-12-18 owner, card feat379-rock-slide-listen (DEC-763): workable; positional, heavy low-pass, no boss row on the Sounds tab.
- 2026-12-18 (lane au1218): branch merged into land/feat-397-distortion. Bed level = bedLevel × min(1, moving mass / bedFull) × the mass-mean of min(1, ref/d) (was: attenuate, sum, saturate, so a 30-rock slide at 60 m played full), StereoPanner at the slide's loudness-weighted centre; bed, impacts and blast through one 500 Hz biquad low-pass (−24 dB at 2 kHz); FAR_M 140 → 200. Gate rockslide-audio + a bed-distance check. Takes r2-*. Unverified: in game.
- 2026-12-21 — closed under ship mode (DEC-810): rock-slide sounds landed with FEAT-397, e43ddf58 (DEC-763).
