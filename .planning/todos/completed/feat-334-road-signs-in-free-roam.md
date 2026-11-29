---
id: FEAT-334
type: feature
status: closed
severity: minor
opened: 2026-11-27
source: orchestrator, 2026-11-27 — found at the FEAT-72 landing
relates: FEAT-72, src/road-signs.js, src/main.js
---
lane: unplaced

# FEAT-334: Road signs in free roam

## Next steps
Owner call first: should free roam have road signs at all? If yes, a lane agent places them as the world streams.

## Summary
Road signs are placed once at a story run's go-live, inside the region. Free roam places none (`_roadSigns = []` in
main.js): its world is unbounded and streams in, so signs would have to be placed per streamed patch.

## Tracker
- [ ] Owner: signs in free roam, yes or no
- [ ] Placement that follows the streamed world

## Log
- 2026-11-27 — minted at the FEAT-72 round 2 landing.
- 2026-11-28 — CLOSED. Owner, card feat334-free-roam-signs-pick: "No: story mode only, close FEAT-334" (DEC-535).
