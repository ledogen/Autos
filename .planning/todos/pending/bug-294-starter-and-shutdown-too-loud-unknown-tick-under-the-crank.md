---
id: BUG-294
type: bug
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "On the new sounds: the starter motor is too loud. The shutdown is way too loud. While cranking there's another ticking sound that I can still hear behind the Tacoma crank audio. I don't know what that is."
relates: FEAT-345, FEAT-344, FEAT-346, FEAT-120, src/engine-audio.js
---
lane: unplaced

# BUG-294: Starter and shutdown sounds too loud, and an unknown tick under the crank

## Next steps
A sound lane finds the three levels (starter, shutdown, the tick) and fixes them. Identify the tick first: list every voice that plays during cranking and mute one at a time.

## Summary
After the sound pass the starter motor and the shutdown are too loud. During cranking a second ticking sound plays behind the Tacoma crank take, and the owner does not know what it is.

## Description
The owner's words are in the source line. Three separate items: starter level, shutdown level (the owner says "way too loud"), and an unidentified tick during the crank. The tick may be an old synthesised voice still playing under the recorded take. FEAT-346 (engine sim driven start and stop) is post alpha and separate.

## Tracker
- [ ] The tick identified and removed or explained
- [ ] Starter level lowered
- [ ] Shutdown level lowered
- [ ] Owner listen

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. No code touched.
