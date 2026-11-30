---
id: BUG-286
type: bug
status: open
severity: minor
opened: 2026-11-30
source: owner inbox note, 2026-11-30
relates: src/main.js (spawn, tow reset, teleports), src/debris.js, prop placement
---
lane: unplaced

# BUG-286: A prop can sit inside the truck at spawn, a tow reset or a teleport

## Next steps
Find every place the truck is put down (story spawn, tow reset, set-spawn reset, debug and map teleports, the edge
reset when driving off the map, boss retries) and route them through ONE "clear the landing spot" step. Decide the
mechanism from the code: move the landing point to a clear spot, or remove/knock loose the props inside the truck's box.

## Summary
The owner spawned into story mode with a road sign clipping through the bed. The sign clung to the truck. It did not
disturb the driving (the prop force cap held, which the owner praised). The owner wants the landing spot cleared for
the spawn, all tow resets and every other teleport, so the player never clips through props when put down.

## Tracker
- [ ] Every put-down path listed, with the one shared clearing step
- [ ] A headless gate: N random seeds, every put-down kind, no prop collider overlapping the truck's box
- [ ] Owner drive

## Decisions
- Owner 2026-11-30: clear the spawn area, all tow resets and any other teleports (his words in the inbox note).

## Open questions
- Seed and place of the sighting are not known (no run log attached).

## Log
- 2026-11-30 — minted by the orchestrator from the owner's inbox note.
