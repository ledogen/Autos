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
Owner: drive the branch `land/feat-353-orbit-camera` and judge the feel. Settings (main menu or pause → settings →
controller): **orbit re-centre time** (0–5 s in 0.25 s steps, then **never**), **orbit re-centre speed** (30–600 °/s,
default 120 ≈ the old swing), **camera flip when reversing** (on/off, default on). Try a look-back at speed and let go,
with 0 s and 120 °/s, then 600 °/s; drift a corner; back up with the flip off.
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
- [x] Camera always looks at the truck (no trailing orbit centre), at every speed and during a re-centre — test/camera-orbit.mjs (a): ≤ 0.001° (main 52.7° at 30 m/s)
- [x] Distance lag at speed kept — 6 + v/5 m, main's curve exactly (b)
- [x] Re-centre time 0 to 5 s, last stop "never" (c)
- [x] Re-centre speed slider (replaces the strength blend), default = the old feel (d)
- [x] Checkbox: flip the camera when reversing (e)
- [x] Terrain collision kept (camera never under ground or through a cut) (f) + boom gates
- [x] Gates + pad-e2e green; smoke red only at skipMenus ("clean: service left open"), the same failure feat-350's non-camera branch shows
- [ ] Owner feel

## Decisions
- DEC-583 (supersedes DEC-575).
- 2026-12-02, owner (card feat353-orbit-camera-drive, DEC-600): "land it. default is 1s 90deg/s".

## Open questions

## Links
- FEAT-337

## Files
- `src/camera-orbit.js` (new: the orbit, pure) · `src/camera.js` · `src/settings.js` · `src/gamepad.js` · `src/main.js` (rows) ·
  `src/debug.js` · `index.html` (settings rows) · `test/camera-orbit.mjs` (new gate) · `test/camera-follow-clock.mjs` · `test/pad-e2e.mjs`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's answer on card feat337-orbit-sliders.
- 2026-12-02 — camera lane: built on land/feat-353-orbit-camera. New pure src/camera-orbit.js; camera.js derives the pose and lookAt(truck)
  every frame. Gate test/camera-orbit.mjs (a–f) green; look-at error during the swing at 30 m/s 52.7° → ≤ 0.001°; trail 6 + v/5 m kept.
  RUN-ALL: all 19 gates green. pad-e2e ALL OK. cdp-smoke: camera steps green, then FAIL at skipMenus (not camera, also on feat-350);
  its newRun/pad steps did not run. Shots in main's wip/feat-353/. Unverified: the feel (owner).
- 2026-12-02: owner drove it: land it, defaults 1 s and 90 degrees per second (DEC-600; branch commit 75ecc91b). Not on main yet, so the ticket stays open.
