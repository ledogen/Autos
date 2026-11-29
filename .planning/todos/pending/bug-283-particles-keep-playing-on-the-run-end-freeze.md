---
id: BUG-283
type: bug
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: particle systems (dust, smoke, debris), _endRun in src/main.js
---
lane: unplaced

# BUG-283: Particles keep playing while the game is frozen for the end of a run

## Next steps
Freeze every particle system while the run-end card holds the game: stop their updates (keeping what is on screen still) or hide them; pick the one that reads as a freeze.

## Summary
Owner: "Whenever the game pauses for the end of a run, the particle effects keep playing, which looks weird. We should just turn them off During the freeze."

## Tracker
- [ ] No particle motion during the run-end freeze

## Log
- 2026-11-28 — minted by the orchestrator at intake.
