---
id: BUG-283
type: bug
status: closed
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: particle systems (dust, smoke, debris), _endRun in src/main.js
---
lane: unplaced

# BUG-283: Particles keep playing while the game is frozen for the end of a run

## Next steps
Closed 2026-12-07: the owner drove the fix on main (card bug-drives-1201, "done", none listed as failing).

## Summary
Owner: "Whenever the game pauses for the end of a run, the particle effects keep playing, which looks weird. We should just turn them off During the freeze."

## Tracker
- [x] No particle motion during the run-end freeze (code; main.js only, no pure check; owner look pending)

## Log
- 2026-11-28 — minted by the orchestrator at intake.
- 2026-11-28 — lane u: the card's hold (_heldPause) stops physics, but the render-side particle pools (dust, tire smoke, dirt spray; the three particle systems in src/) were stepped every frame by main.js. They are now skipped while _runEndOpen, so the frame holds still; ends when keep-playing / the menu clears the flag. The campfire flame (campfire.update) is left running — not a particle pool; say if it should freeze too.
- 2026-12-01 — reconciled against main: 34b363b6 is on main.
- 2026-12-07: owner drive on card bug-drives-1201: "done", nothing listed as still failing. Closed.
