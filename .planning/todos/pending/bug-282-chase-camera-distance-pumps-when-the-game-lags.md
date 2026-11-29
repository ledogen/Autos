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
Find what the chase camera's trail distance is integrated against. Suspect: the camera eases toward the truck once per rendered frame with a per-frame factor (or a clamped frame time), while the truck advances by several physics steps in a long frame, so the gap grows with frame length. Make the trail a function of the truck's state (speed) and real elapsed time, so a long frame lands the camera where a run of short ones would. Reproduce headless by stepping the camera at 60, 20 and 8 fps over the same drive and comparing the trail distance.

## Summary
Owner: "When the Mac is under super heavy load and starts lagging, the camera proximity to the truck is affected by the lag. It feels like it gets left behind and catches up to the truck, then gets left behind, catches up, and so on. However, we're handling the camera position, chase camera position relative to the truck, seems to be influenced by the game clock or the physics clock somehow. I don't think it should have to be that way. I think whatever the current truck velocity is can determine the camera distance and it doesn't have to vary the trail distance when the game is lagging, if that makes sense. It just really adds to the nausea factor because the camera is stuttering so hard. To be clear, this is only when the Mac is otherwise under very heavy load and the game is struggling to run."

## Tracker
- [ ] Trail distance vs frame rate measured (60 / 20 / 8 fps)
- [ ] Trail distance independent of frame rate
- [ ] Owner feel under load

## Log
- 2026-11-28 — minted by the orchestrator at intake.
