---
id: FEAT-353
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner, card feat337-orbit-sliders, 2026-12-01 (DEC-583)
relates: FEAT-337, DEC-583, src/camera.js, src/camera-boom.js, src/settings.js, src/gamepad.js, src/main.js
---
lane: unplaced

# FEAT-353: Redesign the orbit (chase) camera as simply as possible

## Next steps
Owner approved 2026-12-02 (DEC-600): land it, defaults re-centre time 1 s and re-centre speed 90 degrees per second. The branch `land/feat-353-orbit-camera` (commit 75ecc91b sets the defaults) is not on main yet. Land it; the ticket closes then.

## Summary
DEC-583. The camera always faces the truck. It still trails further behind at speed. Two settings: re-centre time
(0 to 5 s, then "never" past the right end) and re-centre speed (how fast the view turns to meet the heading once the
timer runs out). A checkbox for the camera flip when reversing. The terrain collision checks stay.

## Description
Today (`src/camera.js`): the view direction and the camera position are driven separately. The direction swings to
the heading fast while the position follows its target softly (about 5 per second), so after a look-back the orbit
centre trails the truck by roughly speed / 5 metres and the view cuts across the truck's path. The "orbit re-centre
strength" slider (DEC-575, now superseded) blends two swing shapes and has no felt effect.

## Tracker
- [ ] Camera always looks at the truck (no trailing orbit centre), at every speed and during a re-centre
- [ ] Distance lag at speed kept
- [ ] Re-centre time 0 to 5 s, last stop "never"
- [ ] Re-centre speed slider (replaces the strength blend), default = the old feel
- [ ] Checkbox: flip the camera when reversing
- [ ] Terrain collision kept (camera never under ground or through a cut)
- [ ] Gates + smoke + pad-e2e
- [ ] Owner feel

## Decisions
- DEC-583 (supersedes DEC-575).
- 2026-12-02, owner (card feat353-orbit-camera-drive, DEC-600): "land it. default is 1s 90deg/s".

## Open questions

## Links
- FEAT-337

## Files
- `src/camera.js` · `src/camera-boom.js` · `src/settings.js` · `src/gamepad.js` · `src/main.js` · `src/debug.js`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's answer on card feat337-orbit-sliders.
- 2026-12-02: owner drove it: land it, defaults 1 s and 90 degrees per second (DEC-600; branch commit 75ecc91b). Not on main yet, so the ticket stays open.
