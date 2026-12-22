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
Reopened in place 2026-12-22 for the brake fix; closed again once it lands (DEC-810: built and green is done).

## Summary
The right stick already held its look while parked (2026-10-20); the mouse drag did not, it swung back on release. Now both hold while parked and release when you start driving.

## Description
"Parked" = ground speed < 0.5 m/s and throttle <= 0.05 (`lookParked`, camera-orbit.js). The brake, handbrake and park latch do not count as driving. Parked, the chase `looking` flag stays on, so the re-centre swing never starts and the reverse flip stays frozen. "Starts driving" = the throttle (> 0.05) or rolling at >= 0.5 m/s (the automatic's reverse, S / LT at rest, rolls past it in ~0.2 s); then the existing re-centre speed (DEC-583) swings the view straight at once. Moving, a released mouse drag behaves as before. No new setting; mouse and stick identical. The hood cam's drag-look holds the same way (2026-12-22).

## Tracker
- [x] Hold while parked, mouse and stick
- [x] Pure gate case (test/camera-orbit.mjs h)
- [x] Real-updateCamera drag cases (test/camera-orbit.mjs h: brake held, handbrake + latch, no pedal, hood)
- [ ] cdp-smoke and pad-e2e green
- [ ] Owner drives it

## Decisions
- 2026-12-20, owner: DEC-796.
- 2026-12-22, agent (DEC-810): the brake no longer releases the hold, only the throttle or > 0.5 m/s; the hood look holds too.

## Open questions
- Conflicts: none found. DEC-583 (re-centre time/speed) and DEC-256 (trail keeps updating) are unchanged by this.

## Files
`src/camera.js` · `src/camera-orbit.js` · `test/camera-orbit.mjs` · `test/look-hold-cdp.mjs` (rainy-day repro)

## Log
- 2026-12-21 — closed under ship mode (DEC-810): the parked look hold merged (land/free-look-hold, 168aad1c, DEC-796).
- 2026-12-22: owner, second report: the view still returns at rest. Real game via `test/look-hold-cdp.mjs`: the automatic at rest
  (spawn latch, or a stop with the pedals off) held 85.9° for 5 s in free roam and story. The M5OD-R1 manual with the brake held at
  rest (brake 1.00, 0.000 m/s) swung back 85.8° → 0.0° in 1.0 s: `lookParked` counted the brake as a pedal, and on the manual the
  brake is what you hold at every stop. Fix: the brake left out of `lookParked`; the stick's linger lets go on the parked → driving
  edge; the hood look holds while parked. Same run after: 85.9° held through 5 s. Also: origin/main is 12-11, so the public
  Pages build has no FEAT-420 at all until the next push.
