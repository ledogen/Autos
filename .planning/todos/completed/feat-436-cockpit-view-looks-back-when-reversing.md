---
id: FEAT-436
type: feature
status: closed
severity: major
opened: 2026-12-24
closed: 2026-12-24
source: owner, 2026-12-24 — "When you're reversing cockpit camera, the camera should flip around and look backwards. Right now it snaps back forwards even if you're reversing, which makes it really hard to look where you're going."
relates: FEAT-353, FEAT-425, src/camera.js, src/head-cam.js
---
lane: unplaced

# FEAT-436: The cockpit view looks out the back while reversing

## Next steps
None: built and green (DEC-810).

## Summary
With "camera flip when reversing" on, backing up in the cockpit view turns the driver's head over the right shoulder to look out
the rear window, and driving forward turns it back. Before, the setting reached only the chase camera.

## Description
Before (real page, seed 6, a pad): the view stayed at 0 degrees backward at 1.9 to 20 m/s with the setting on. A look steered with
the right stick was held for the re-centre time (1 s) and then went back to 0, forward, still reversing. So the flip was never
applied in the cockpit; nothing cancelled it.

Now the cockpit reads the chase orbit's own reverse state (`camera-orbit.js`: starts faster than 1.8 m/s backward, ends at
0.5 m/s forward), so there is one rule. The head's resting direction moves and the look is measured from it: the view stays where
it is and turns to the new rest on a 1 Hz critically damped spring. The same spring now carries every re-centre in the cockpit
(it was an exponential that started at full speed). The eye leans 20 cm to the middle of the cab past 90 degrees round, which
clears the seat back. Angle, lean and speed are in the debug menu (Cockpit head).

## Tracker
- [x] Reversing with the setting on turns the cockpit view to the back; off, nothing turns
- [x] Same start and end rule as the chase, not a second copy
- [x] A steered look is kept, and let go toward the back while reversing
- [x] Gate and pictures

## Decisions
- 2026-12-24, owner: the note above; DEC-583 amended.

## Files
`src/camera.js` · `src/head-cam.js` · `src/debug.js` · `test/head-cam.mjs`

## Log
- 2026-12-24: built. Gates head-cam, camera-orbit, camera-follow-clock, privacy-scrub. The full suite, smoke and pad test were not run (DEC-930).
