---
id: FEAT-420
type: feature
status: closed
severity: minor
opened: 2026-12-20
source: owner, 2026-12-20 — "When you're stationary you should be able to drag your view and it should stay where you leave it. It should only snap back straight when you start driving."
relates: DEC-796, DEC-583, DEC-256, src/camera.js, src/camera-orbit.js
---
lane: fl

# FEAT-420: Parked, the dragged chase view holds until you drive

## Next steps
Orchestrator: run the BROWSER JOB lines (cdp-smoke, pad-e2e), then the owner drives it and signs off. Branch `land/free-look-hold`.

## Summary
The right stick already held its look while parked (2026-10-20); the mouse drag did not, it swung back on release. Now both hold while parked and release when you start driving.

## Description
"Parked" = ground speed < 0.5 m/s and throttle and brake both <= 0.05 (`lookParked`, camera-orbit.js). Parked, the chase `looking` flag stays on, so the re-centre swing never starts and the reverse flip stays frozen. "Starts driving" = a pedal press (> 0.05) or rolling at >= 0.5 m/s; then the existing re-centre speed (DEC-583) swings the view straight at once. Moving, a released mouse drag behaves as before. No new setting; mouse and stick identical. The hood cam's own drag-look is untouched.

## Tracker
- [x] Hold while parked, mouse and stick
- [x] Pure gate case (test/camera-orbit.mjs h)
- [ ] cdp-smoke and pad-e2e green
- [ ] Owner drives it

## Decisions
- 2026-12-20, owner: DEC-796.

## Open questions
- Conflicts: none found. DEC-583 (re-centre time/speed) and DEC-256 (trail keeps updating) are unchanged by this.

## Files
`src/camera.js` · `src/camera-orbit.js` · `test/camera-orbit.mjs`

## Log
- 2026-12-21 — closed under ship mode (DEC-810): the parked look hold merged (land/free-look-hold, 168aad1c, DEC-796).
