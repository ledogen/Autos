---
id: BUG-304
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# BUG-304: The reverse whine is far too loud; fade it in with rear axle torque and speed

## Next steps
An audio lane builds it on a branch; the owner listens.

## Summary
Owner, 2026-12-03: "The reverse whine is way too loud. Faded in with the amount of torque seen by the rear axle and by speed."

## Description
Not yet read in code.

## Tracker
- [x] Today's behaviour measured: gain = 0.1 x engineAudioVolume x min(1, shaft rpm/600) x (0.35 + 0.65 x pedal x clutch); pitch = shaft rpm (wheels x 3.73 x reverse ratio) x 25 x 0.68 / 60. Peak 0.05, and 0.035 at coast (-9 dB re peak) with the clutch out; engine idle is 0.029, so the whine ran at -4.4 dB re engine idle even coasting.
- [x] Built and proven in numbers (test/reverse-whine.mjs prints the table)
- [ ] Owner listens

## Decisions
To check by the lane.

## Open questions
None yet.

## Links
None yet.

## Files
`src/gearbox-audio.js` (reverseWhineDrive), `src/main.js` (call site, rear `_driveTorque[2]+[3]`), `data/audio.js` (REVERSE_WHINE), `test/reverse-whine.mjs`.

## Log
- 2026-12-03 — built: gain = REV_LEVEL x 0.25 (-12 dB) x smoothstep(|axle Nm|/600) x smoothstep(|speed|/6 m/s); 0 at rest or no torque. dB re old peak: 5 mph coast -38, 5 mph 800 Nm -22, 15 mph coast -24, 15 mph loaded -12. Unheard.
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (ffb1460b, land/bug-304-feat-360-audio).
