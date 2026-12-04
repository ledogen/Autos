---
id: FEAT-360
type: feature
status: open
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# FEAT-360: Birds fade out between 10 and 20 mph, and fade back in after a 5 s delay

## Next steps
An audio lane builds it on a branch; the owner listens.

## Summary
Owner, 2026-12-03: "The birds should fade out above 10 miles per hour, up to about 20. This is to help sell the sense of speed once wind noise is louder than the birds. Additionally, when you slow down, it should fade in from 20 to 10 but only after a 5 second delay (as if it takes a second to parse the soundscape after the wind noise chills"

## Description
Not yet read in code.

## Tracker
- [x] Today's behaviour measured: `_stepAmbienceBeds` in src/main.js, birds-1/birds-2 beds at 0.1 x daylight (1 - nightWeight), tau 0.6 s; speed played no part.
- [x] Built and proven in numbers (test/reverse-whine.mjs: 0 to 30 to 0 trace, birds return 5.0 s after passing 20 mph; a 30-15-30 dip brings none)
- [ ] Owner listens

## Decisions
To check by the lane.

## Open questions
Built reading: the 5 s is counted from the speed last dropping below 20 mph. Other reading: 5 s after dropping below 10 mph. Which?

## Links
None yet.

## Files
`src/birds-fade.js` (pure), `src/main.js` (_stepAmbienceBeds), `data/audio.js` (BIRDS_FADE).

## Log
- 2026-12-03 — minted from the owner's inbox note.
