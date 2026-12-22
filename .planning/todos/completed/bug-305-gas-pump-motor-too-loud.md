---
id: BUG-305
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# BUG-305: The gas pump motor is too loud

## Next steps
An audio lane builds it on a branch; the owner listens.

## Summary
Owner, 2026-12-03: "Lower the sound of the gas pump motor". Default: the motor only, down 6 dB.

## Description
Not yet read in code.

## Tracker
- [x] Today's behaviour measured: the recorded motor bed (spin-up, loop, wind-down) at gain 0.6 in src/pump-audio.js. Gain ratios: +2.5 dB over the click one-shots (0.45), -2.5 dB under the glug (0.8), +11.6 dB over the synth flow layer (0.45 x 0.35), +26 dB over engine idle gain (0.029; gains only, the samples' own loudness is unknown).
- [x] Built: 0.6 to 0.3 (-6 dB), `PUMP_MOTOR_LEVEL` in data/audio.js; nothing else in the pump touched
- [ ] Owner listens

## Decisions
To check by the lane.

## Open questions
None yet.

## Links
None yet.

## Files
To be found.

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (0b36c45b, pump motor bed -6 dB).
