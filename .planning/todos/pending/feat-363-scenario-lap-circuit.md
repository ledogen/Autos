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
Built on `land/feat-363-lap-circuit`: the owner drives `little-loop` (new game → mode: scenarios → the little loop; pick
laps and layout on the two rows under it), and confirms the id/name/blurb and the leaderboard split.

## Summary
Owner, 2026-12-04: "Build me a scenario that goes around the tiny circuit on a 3536081374 that encircles the point 1324 - 570.
Include a reverse layout switch put the start/finish line at a reasonably fat spot allow us to set the circuit to 3, 5, or 7 laps"

## Description
Orchestrator's reading: seed 3536081374, the smallest closed road loop that encloses the point x 1324, z -570 (read "1324 - 570"
as x and z; confirm the loop encloses it, and try z +570 if nothing does). Scenarios today are point to point (FEAT-62): a
pinned start, a line of gates, a finish. New: a closed circuit, a lap count of 3, 5 or 7 chosen before the start, a switch
that runs it the other way round, and a start/finish line on a wide part of the loop.

## Tracker
- [x] Loop found headless: its nodes, length, widths, junctions on it, picture of it on the map
- [x] Start/finish placed at a wide, straight spot (width and sight line stated)
- [x] Laps (3 / 5 / 7) and reverse in the scenario system and its menu
- [x] `test/scenario-route.mjs` covers both directions
- [ ] Owner drive

## Decisions
None yet.

## Open questions
- Leaderboard: one board per lap count and direction? (built that way: six boards, `little-loop:<laps>:forward|reverse`)
- The id `little-loop` is permanent once shipped (the board key); name "the little loop" and the blurb await the owner.

## Links
- FEAT-62, FEAT-347

## Files
- `data/scenarios.js`, `src/scenario.js`, `src/scenario-view.js`, `src/main.js`, `src/leaderboard.js`

## Log
- 2026-12-04 — minted from the owner's chat message.
- 2026-12-04 (lane): (1324, -570) worked as read. Smallest enclosing loop (free roam = story here): 338 m, 3 edges,
  3-way junctions at (1316, -543) and (1345, -529), 32 m apart; min R 13 m, 23 m climb a lap, a stream bank on the east
  side, no tunnel. Line mid-way on the west side's 50 m straight, 102 m from the junctions, 21 m deck + level runoff.
  `kind: 'circuit'` in src/scenario.js (gates in order, a lap counts only with all of them; reverse derived), rows under
  the button in the scenario list. Scripts + picture: main's `wip/feat-363/` (loop.svg). scenario-route green.
