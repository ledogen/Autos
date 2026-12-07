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
Built on `land/feat-363-lap-circuit`: renamed (DEC-645) and the GPS now guides to the next gate and the one after (DEC-648,
branch `land/feat-363-gps-two-gates`, headless proof in test/scenario-route.mjs). Next: the browser chain
(cdp-smoke + pad-e2e + `test/feat363-shots.mjs`, chevrons at the junctions both ways), then the owner drives
`hillside-short-circuit` (new game → mode: scenarios → hillside short circuit; laps and layout on the rows under it).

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
- [x] Renamed: id `hillside-short-circuit`, name "hillside short circuit" (DEC-645)
- [x] GPS (chevrons + map line) guides to the next gate, re-planned as each is passed; every gate scenario (trials too)
- [x] Gate: the guide target is the next gate after each pass, and the planned line runs forward to it, both layouts
- [ ] Browser chain: cdp-smoke + pad-e2e, junction pictures (`test/feat363-shots.mjs`)
- [ ] Owner drive

## Decisions
- 2026-12-06, owner (card feat363-little-loop-drive-and-name, "Good, but rename it"): "call it hillside short circuit. We
  need GPS that guides you to the next marker. It's not clear what turn you should take at the intersection. All you have
  to look for are the vertical posts marking the waypoints. GPS chevrons would make it totally clear." — DEC-645 (the name,
  and the id renamed with it before landing).

## Open questions
- Leaderboard: one board per lap count and direction? (built that way: six boards, `hillside-short-circuit:<laps>:forward|reverse`)

## Links
- FEAT-62, FEAT-347

## Files
- `data/scenarios.js`, `src/scenario.js`, `src/scenario-view.js`, `src/main.js`, `src/leaderboard.js`, `src/mission.js` (nearerEnd tail), `test/scenario-route.mjs`, `test/feat363-shots.mjs`

## Log
- 2026-12-06 (lane): owner "land it. lets get the chevrons to go through the next 2 gates" → DEC-648. `ScenarioSystem.nextGates(2)`;
  main.js `_scnPlan` joins truck→gate1 and gate1→gate2 (`joinLegs`), also used by the stray re-plan; map pin stays on gate 1.
  scenario-route.mjs checks both layouts (two legs, no gap) + the trial/final-lap ends. Browser job: test/feat363-shots.mjs (now also checks the route end).
- 2026-12-04 — minted from the owner's chat message.
- 2026-12-04 (lane): (1324, -570) worked as read. Smallest enclosing loop (free roam = story here): 338 m, 3 edges,
  3-way junctions at (1316, -543) and (1345, -529), 32 m apart; min R 13 m, 23 m climb a lap, a stream bank on the east
  side, no tunnel. Line mid-way on the west side's 50 m straight, 102 m from the junctions, 21 m deck + level runoff.
  `kind: 'circuit'` in src/scenario.js (gates in order, a lap counts only with all of them; reverse derived), rows under
  the button in the scenario list. Scripts + picture: main's `wip/feat-363/` (loop.svg). scenario-route green.
- 2026-12-06 (lane): DEC-645 rename (3675182e). GPS (938bcc7c): ScenarioSystem.nextGate() → main.js plans the waypoint's
  one-stop line from the truck to it (gps.js chevrons + map line, no ring, stray re-plan); trials guided gate by gate too.
  The gate caught the planner sending gate 3 → 4 the long way (245 m vs 93 m): `nearest` ignored the drive out to and in
  from the road ends; _planFromTruck now passes `nearerEnd`, which counts both (mission.js tailM). Shots script f9683743.
  Affected gates 57/57 green (serial, two halves). Unverified: anything in the browser (the chain + the pictures).
- 2026-12-06 (lane f363): shots script made honest. Each shot now waits for a GPS route to the expected gate, chevrons placed (new read-only window.__gpsChevrons), the spawn toast gone and the timer running; the map shot waits for streaming done and the GPS line. Any miss throws (non-zero exit) and prints route length / next gate / chevron count. Unverified in browser (DEC-630).
