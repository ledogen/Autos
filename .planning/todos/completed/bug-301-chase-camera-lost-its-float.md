---
id: BUG-301
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
---
lane: unplaced

# BUG-301: The chase camera is locked to the truck's heading; it lost its float

## Next steps
The owner drives `land/bug-301-camera-float` (Vite on :3921) and says whether the float is back. Then land it.

## Summary
Owner, 2026-12-03: "the camera is locked to the truck's heading. It used to have a little bit of float which made it less bouncy and twitchy. I'd prefer if we got that float back."

## Description
Cause: the FEAT-353 orbit redesign (ebe3ecfc, `src/camera-orbit.js` stepOrbit, `const yaw = s.followYaw + s.yawOff`).
Before it, the chase camera chased its goal point in world space at 5 s⁻¹ (time constant 0.2 s, exact per-frame step,
frame-rate independent), so a heading change reached the view late and softened. FEAT-353 drove the camera's yaw
straight from `followYaw`, whose only filter is the 2 rad/s crash-calm rate cap, which normal driving never reaches.

Fix: `floatYaw` trails `followYaw` at ORBIT_LAG_K (5 s⁻¹) with the trail's exact step (BUG-282), and the camera sits on
`floatYaw + yawOff`. The look offset, re-centre swing, "never", reverse flip and the always-look-at-the-truck rule are
unchanged (camera-orbit gate a–f green).

Camera bearing round the truck (60 fps; identical at 30 fps):

| | 30° step, 63 % | 95 % | 2 Hz ±3° wobble, camera/heading |
|---|---|---|---|
| Before FEAT-353 (ebe3ecfc^), parked | 0.333 s | 0.733 s | 0.368 |
| main (FEAT-353), parked | 0.150 s | 0.233 s | 0.995 |
| this fix, parked | 0.333 s | 0.733 s | 0.368 |
| before / main / fix at 15 m/s | 0.333 / 0.100 / 0.283 s | 0.733 / 0.167 / 0.683 s | 0.245 / 0.663 / 0.245 |

At 15 m/s the step settles 1° differently (20.1° before, 21.1° on main and the fix): FEAT-353's velocity lean, not this bug.

## Tracker
- [x] Cause found (file:line, and the commit that changed it)
- [x] Fixed and proven (camera-orbit gate g)
- [ ] Owner drive

## Decisions
DEC-583 (always facing the truck, lag kept), DEC-600 (re-centre 1 s, 90°/s), DEC-256 (trail updates while orbiting): no conflict.

## Open questions
None.

## Links
FEAT-353, DEC-583, DEC-600, BUG-282.

## Files
src/camera-orbit.js, test/camera-orbit.mjs

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-03 — fixed on land/bug-301-camera-float (3150b2ac). camera-orbit gate g pins the float; affected gates 4/4 green. Not driven.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (782340b2, land/bug-301-camera-float).
