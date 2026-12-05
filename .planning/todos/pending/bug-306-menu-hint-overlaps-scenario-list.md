---
id: BUG-306
type: bug
status: open
severity: minor
opened: 2026-12-04
source: orchestrator, seen in the FEAT-363 menu picture 2026-12-04
---
lane: unplaced

# BUG-306: The new-game menu control hint overlaps the scenario list

## Next steps
A lane fixes it on a branch.

## Summary
Seen in wip/feat-363/menu.png: in scenarios mode the list is longer than the window, and the fixed control hint ("up/down + enter/esc · dpad + a/b") is drawn over the paper route's blurb at the bottom. FEAT-363 will add one more entry.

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
