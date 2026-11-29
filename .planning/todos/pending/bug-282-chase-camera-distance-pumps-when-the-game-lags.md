---
id: BUG-282
type: bug
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/camera (chase cam), the frame loop in src/main.js
---
lane: unplaced

# BUG-282: The chase camera falls behind and catches up when the game lags

## Next steps
Fixed on `land/bug-282-chase-cam-lag`, waiting to land. Then the owner drives it under heavy load (the last box). Cause: the follow stepped toward the goal's END-of-frame position (e₁ = a·(e₀ + Δg)). That makes the lag shrink with frame length, so uneven frames pumped the trail. The step is now the exact first-order solution for a goal ramping across the frame (e₁ = a·e₀ + (1−a)/(k·dt)·Δg). The trail is v/k at any frame rate.

## Summary
Owner: "When the Mac is under super heavy load and starts lagging, the camera proximity to the truck is affected by the lag. It feels like it gets left behind and catches up to the truck, then gets left behind, catches up, and so on. However, we're handling the camera position, chase camera position relative to the truck, seems to be influenced by the game clock or the physics clock somehow. I don't think it should have to be that way. I think whatever the current truck velocity is can determine the camera distance and it doesn't have to vary the trail distance when the game is lagging, if that makes sense. It just really adds to the nausea factor because the camera is stuttering so hard. To be clear, this is only when the Mac is otherwise under very heavy load and the game is struggling to run."

## Tracker
- [x] Trail distance vs frame rate measured (60 / 20 / 8 fps): 25 m/s, before 10.79 / 10.40 / 9.60 m; 250 ms frame dips to 9.12 m
- [x] Trail distance independent of frame rate: 11.00 m at every schedule in test/camera-follow-clock.mjs
- [ ] Owner feel under load

## Log
- 2026-11-28 — minted by the orchestrator at intake.
- 2026-11-29 — lane s: 3391249e test (red on main), 57091742 fix (src/camera.js follow + DEC-256 orbit trail). Gates camera-follow-clock + park-brake green.
  Side effect: the 60 fps trail is 0.21 m longer at 25 m/s (exact v/k = 5.00 m of lag vs 4.79). Not verified in a real lagging game.
