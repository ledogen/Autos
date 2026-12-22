---
id: BUG-308
type: bug
status: open
severity: minor
opened: 2026-12-07
source: orchestrator, from the owner's run log autos-run-3536081374-2026-12-07T08-10-01-168Z.jsonl (2026-12-07)
relates: FEAT-126, BUG-218, src/drivetrain.js, src/main.js, src/damage.js
---
lane: unplaced

# BUG-308: A missed shift (-2 % transmission) 0.1 s after resuming a run

## Next steps
Unassigned. First question for whoever takes it: can the press that resumes the run from the menu (Enter / pad A) reach the
gearbox as a shift request on the first frames of the drive?

## Summary
In the owner's run log, a `missShift` damage event fired at play 1755.1 s, 0.1 s after the `runStart` (how: resume) at 1755.0 s.
The truck was standing (0.02 m/s) in 1st at 761 rpm, manual box, clutch assist off. It cost 2 % transmission (84.76 -> 82.76 %).
A missed shift needs a shift request with the clutch engaged and a speed mismatch (src/drivetrain.js stepManual). Nothing the
player chose should shift in the first tenth of a second.

## Description
Event: `{"e":"missShift","play":1755.1,"day":2,"hr":15.284,"spd":0.02,"gear":1,"rpm":761,"dmg":{"transmission":[0.8476,0.8276]}}`.
The run's other two missed shifts (6.6 and 14.0 m/s) look like real play. Hypotheses: the menu's confirm press bleeds into the
drive (keyboard or pad edge carried across the menu close); or the resume restores gear and clutch in an order that turns a
restore into a shift request. Check that the owner was not shifting on purpose.

## Tracker
- [ ] Cause found (reproduce: resume a manual-box run with the pad and with the keyboard)
- [ ] Fixed at the root; a gate or smoke check proves no shift request reaches the sim in the first frames after a resume

## Files
`src/main.js` (resume path, input edges), `src/drivetrain.js` stepManual, `src/damage.js` (missShift)

## Log
- 2026-12-07: minted by the orchestrator from the owner's run log.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): a 2 % gearbox tick on resume; minor, autoplay has not hit it.
