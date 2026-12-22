---
id: BUG-303
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# BUG-303: The heartbeat sound is gone; bring back the synthesized rank-transition break sound

## Next steps
A lane finds the cause and fixes it on a branch.

## Summary
Owner, 2026-12-03: "We lost the heartbeat sound and I realize I prefer the synthesized breaking sound we had on rank transition  before i changed it out for a sound effect"

## Description
**Rank break (fixed on land/bug-302-303-audio).** FEAT-87 (4273b443) made a synthesized side-window break, `playGlassBreak` in `src/glass-audio.js`, for the rank tile. FEAT-342 stage 3 (dd023daf) retired the tile and its call. FEAT-345 (a44bc4bc, then a02743a6 in `src/main.js`) deleted the synth and put the recorded mug take `money/rank-missed` on rank-missed (`_updateRankTimer`, now `src/run-hud.js`) and on a fragile load's glass hit of a third or more. Restored: `glass-audio.js` is the pre-a44bc4bc file with `playGlassBreak` exported; `run-hud.js` calls it once per rank missed; the cargo glass break goes back to the synth too (it shared the sample); `money/rank-missed` is out of the preload list. `assets/audio/money/rank-missed.flac` (+ its CREDITS.md line) is now unused: not deleted.

**Heartbeat (NOT changed; conflict).** The heartbeat was the FEAT-87 kick-drum pulse on the rank bar (a9f8e32e, d18a09e0, ed60cede). DEC-560 (standing, 2026-11-29, ruling 1, owner "approved" the plan as recommended) says "the letter tile, the live Deed and Item rows, the glow and the heartbeat go"; the Roamer rework (dd023daf, then 04ccdc7d) deleted it on purpose. Restoring it reverses DEC-560 for the sound: the owner's call.

## Tracker
- [x] Rank break: cause found (a44bc4bc / a02743a6), restored, gate asserts in test/rank-timer.mjs
- [x] Heartbeat: restored as it was, sound only (DEC-627): `src/heartbeat-audio.js` (the pre-dd023daf file, kick 150 → 45 Hz over 70 ms, 0.32 s body, 15 ms click, lub + dub 0.14 s later at 0.7, peak gain 0.6); `intensity`/`heavy`/`heartbeatStep` in `src/rank-timer.js`; `run-hud.js` plays it on whichever bar shows; gate section 7 in `test/rank-timer.mjs`
- [ ] Nobody has listened to the restored break or the heartbeat

## Decisions
To check by the lane.

## Open questions
- Does the owner want the heartbeat back despite DEC-560 (it went with the letter tile)? If yes: a new record superseding DEC-560 ruling 1 for the sound, and which cue (every pulse peak as FEAT-87, or only in the last band).

## Links
None yet.

## Files
To be found.

## Log
- 2026-12-04 — lane land/bug-303-heartbeat: DEC-627 ruled the heartbeat back. Removed by dd023daf (FEAT-342 stage 3, file deleted, driver gone from main.js). Cue as it was: one oscillator, 0.8 Hz (48 bpm) to 140 bpm ∝ intensity² over the last escalateS = 10 s before the next line, kick on each phase peak, level (0.35 + 0.65·intensity) × 1 heavy (bonus gate, C/D) or × 0.5. Not owner-heard.
- 2026-12-03 — lane land/bug-302-303-audio: rank break restored; heartbeat held on DEC-560.
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (26296efc rank break, b92767a7 heartbeat, DEC-627).
