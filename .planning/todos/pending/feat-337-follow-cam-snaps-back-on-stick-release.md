---
id: FEAT-337
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/camera (follow cam), right stick look
---
lane: unplaced

# FEAT-337: Follow cam returns behind the vehicle as soon as the stick is released

## Next steps
Read the decision records that govern the camera first. Then: on right-stick release the camera returns to following the vehicle heading at once (a short ease, [DEFAULT] 0.25 s, slider).

## Summary
Owner: "Let's modify the follow cam control to snap back to following the direction of the vehicle as soon as the player lets go of the stick."

## Tracker
- [x] Camera returns to the vehicle heading on stick release (code + test/camera-follow-clock.mjs; slider PAD_PARAMS.orbitReturn)
- [ ] Owner feel

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — lane u: read the camera decision records first: only DEC-256 (speed trail keeps updating while orbiting) governs camera.js; no conflict, the trail code is untouched. Change: orbitHold default 2.0 -> 0 (the wait before swing-back), new PAD_PARAMS.orbitReturn [DEFAULT] 0.25 s (debug slider 'Chase return ease on release') closes the yaw error uncapped for that window after the stick centres (src/camera.js). Side effect to judge: the 2026-10-20 'look lingers while stopped' rule (no DEC) is gone for the stick, since a released stick now returns even at a stop; a paper-aim by stick while stopped returns on release. Gate camera-follow-clock green (pure node); the rest NOT RUN (bench).
