---
id: BUG-282
type: bug
status: closed
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: src/camera (chase cam), the frame loop in src/main.js
---
lane: unplaced

# BUG-282: The chase camera falls behind and catches up when the game lags

## Next steps
Closed 2026-12-07: the owner drove the fix on main (card bug-drives-1201, "done", none listed as failing).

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
- 2026-12-01 — reconciled against main: ba67f202 merged land/bug-282-chase-cam-lag on 2026-11-29. Cause kept from the old Next steps: the follow stepped toward the goal's end-of-frame position (e1 = a*(e0 + dg)), so the lag shrank with frame length. The step is now the exact first-order solution for a goal ramping across the frame (e1 = a*e0 + (1-a)/(k*dt)*dg), so the trail is v/k at any frame rate.
- 2026-12-07: owner drive on card bug-drives-1201: "done", nothing listed as still failing. Closed.
