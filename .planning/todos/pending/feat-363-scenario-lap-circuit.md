---
id: FEAT-363
type: feature
status: open
severity: minor
opened: 2026-12-04
source: owner in chat 2026-12-04
relates: FEAT-62, FEAT-347, data/scenarios.js, src/scenario.js, test/scenario-route.mjs
---
lane: unplaced

# FEAT-363: Scenario: a lap circuit on seed 3536081374, with laps and a reverse layout

## Next steps
An Opus lane finds the loop, builds laps and the reverse switch into the scenario system, and adds the scenario.

## Summary
Owner, 2026-12-04: "Build me a scenario that goes around the tiny circuit on a 3536081374 that encircles the point 1324 - 570.
Include a reverse layout switch put the start/finish line at a reasonably fat spot allow us to set the circuit to 3, 5, or 7 laps"

## Description
Orchestrator's reading: seed 3536081374, the smallest closed road loop that encloses the point x 1324, z -570 (read "1324 - 570"
as x and z; confirm the loop encloses it, and try z +570 if nothing does). Scenarios today are point to point (FEAT-62): a
pinned start, a line of gates, a finish. New: a closed circuit, a lap count of 3, 5 or 7 chosen before the start, a switch
that runs it the other way round, and a start/finish line on a wide part of the loop.

## Tracker
- [ ] Loop found headless: its nodes, length, widths, junctions on it, picture of it on the map
- [ ] Start/finish placed at a wide, straight spot (width and sight line stated)
- [ ] Laps (3 / 5 / 7) and reverse in the scenario system and its menu
- [ ] `test/scenario-route.mjs` covers both directions
- [ ] Owner drive

## Decisions
None yet.

## Open questions
- Leaderboard: one board per lap count and direction? (default: yes, six boards)

## Links
- FEAT-62, FEAT-347

## Files
- `data/scenarios.js`, `src/scenario.js`, `src/scenario-view.js`, `src/main.js`, `src/leaderboard.js`

## Log
- 2026-12-04 — minted from the owner's chat message.
