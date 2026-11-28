---
id: BUG-271
type: bug
status: closed
severity: major
opened: 2026-11-28
source: owner, 2026-11-28 — "when taking the day 3 job box freight mission i diverged from the gps line to here. the chevrons were pointing me forward (away from the original gps line) while the map view line didnt diverge from its original shape at all"
relates: BUG-260, src/gps.js, src/map2d.js, src/main.js
---
lane: unplaced

# BUG-271: After a job reroute the map's line keeps its old shape

## Next steps
Owner looks: stray from a job line, open the map, the line and the chevrons agree and "to go" counts along the new line.

## Summary
BUG-260 made a running job's GPS re-plan from the truck when it strays 45 m off the line for 2 s. The owner strayed on a
freight job taken from the job box on day 3 (main, :8002, tutorial seed 1872706826, capture
`wip/bug-271/autos-capture-1795860612229.json`, mark at 19.3, 330.9). The chevrons on the road pointed forward along the
new way, but the line on the map kept its original shape. The two must show the same route.

## Tracker
- [x] Reproduced headless from the capture's state
- [x] One route feeds the chevrons, the map line and the "to go" distance
- [x] A gate check that fails without the fix
- [ ] Owner looks

## Log
- 2026-11-28 — minted from the owner's chat report while testing card `bug260-reroute-drive`.
- 2026-11-28 — land/bug-271-map-line. Cause: the re-plan fired (StrayGuide) but only gps.js's getRoute read it; map2d's line came from missionSystem.markers() (the job's accept-time poly) and "to go" from routeRemaining() (same poly). Fix: MissionSystem takes getDetour (main.js _jobDetour = the StrayGuide's line for a running job); markers() and routeRemaining() read it. Gate gps-job-reroute: 3 checks fail without src, pass with. Gate reproduces a point-to-point job (the capture's exact state not replayed). Not covered: a fetch's leg routes carry no poly, so StrayGuide never re-plans them (pre-existing); multi-drop/demolition keep their own tour guides.

## Resolution
2026-11-28 — landed on main (affected gates green, smoke 43 steps green, pad-e2e green). Not pushed.
