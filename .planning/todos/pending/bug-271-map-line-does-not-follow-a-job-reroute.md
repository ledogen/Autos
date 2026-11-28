---
id: BUG-271
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, 2026-11-28 — "when taking the day 3 job box freight mission i diverged from the gps line to here. the chevrons were pointing me forward (away from the original gps line) while the map view line didnt diverge from its original shape at all"
relates: BUG-260, src/gps.js, src/map2d.js, src/main.js
---
lane: unplaced

# BUG-271: After a job reroute the map's line keeps its old shape

## Next steps
A lane agent reproduces it from the capture and fixes it at the source.

## Summary
BUG-260 made a running job's GPS re-plan from the truck when it strays 45 m off the line for 2 s. The owner strayed on a
freight job taken from the job box on day 3 (main, :8002, tutorial seed 1872706826, capture
`wip/bug-271/autos-capture-1795860612229.json`, mark at 19.3, 330.9). The chevrons on the road pointed forward along the
new way, but the line on the map kept its original shape. The two must show the same route.

## Tracker
- [ ] Reproduced headless from the capture's state
- [ ] One route feeds the chevrons, the map line and the "to go" distance
- [ ] A gate check that fails without the fix
- [ ] Owner looks

## Log
- 2026-11-28 — minted from the owner's chat report while testing card `bug260-reroute-drive`.
