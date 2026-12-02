---
id: FEAT-347
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner, chat, 2026-12-01, with capture autos-capture-1796118172100.json
relates: FEAT-62, data/scenarios.js, src/scenario.js, test/scenario-route.mjs
---
lane: unplaced

# FEAT-347: Scenario: from the auto shop south to the owner's capture mark

## Next steps
Owner answered 2026-12-02 (DEC-599): extend the route to start at the farm, end at the tackle shop, driven clockwise as in the proposal. Find the farm and the tackle shop on seed 3536081374 headless, re-extract the route, redo the gates, then land `land/feat-347-scenario`. Name and blurb to follow the new route.

## Summary
The owner drove a road he liked on a random seed and captured the place. He wants it as a scenario (main menu →
scenarios): start at the auto shop to the north, drive south, end at the capture.

## Description
- Seed: `3536081374` (story mode at capture).
- Capture mark (the finish): x 457.63, z 50.77. Truck there at 4 m/s on the road.
- Start: the auto shop POI "just to the north" of the mark, truck headed south. Find it from the world's POIs
  (smaller z is north only if the map says so: confirm the axis from the map code, do not assume).
- Capture copy: `wip/captures/autos-capture-1796118172100.json` (git-invisible); original in the owner's Downloads.

## Tracker
- [ ] Auto shop found and named; route start → mark extracted headless, length and drop reported
- [ ] `data/scenarios.js` entry (id never renamed after it ships)
- [ ] `test/scenario-route.mjs` green with the new poses
- [ ] Owner drive

## Decisions
- Owner 2026-12-01: "build a scenarios mission that goes from the auto shop to this capture. Should be headed south
  from the auto shop just to the north."
- 2026-12-02, owner (card feat347-scenario-pick, DEC-599): "Close let's extend it a bit started at the farm ended at the tackles shop and drive it clockwise as you did".

## Open questions
- Which farm and which tackle shop on seed 3536081374 (name them to the owner once found); the new name, blurb and gate count follow the route.

## Links
- FEAT-62 (the scenario frame).

## Files
- data/scenarios.js, test/scenario-route.mjs

## Log
- 2026-12-01: minted by the orchestrator from the owner's chat request. Build waits for the quiet hold to lift.
- 2026-12-02: owner asked for the route to be extended (DEC-599). Not built.
