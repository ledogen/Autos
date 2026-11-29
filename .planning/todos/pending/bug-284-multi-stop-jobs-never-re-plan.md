---
id: BUG-284
type: bug
status: open
severity: major
opened: 2026-11-28
source: owner, cards bug271-job-legs-pick and bug260-reroute-drive, 2026-11-28
relates: BUG-260, BUG-271, src/mission.js, src/paper-route.js, StrayGuide
---
lane: unplaced

# BUG-284: Jobs with several stops never re-plan their GPS line or map line

## Next steps
BUG-260 and BUG-271 made a one-stop job re-plan from the truck when it strays, on the GPS and on the map. Fetch-type jobs keep their route as `_legRoutes` with no `poly`, and are never re-planned. Give every job type the same re-plan (one shared path, not a second copy), with a gate that strays on a fetch job and a multi-drop job.

## Summary
Owner, card bug271-job-legs-pick: "i dont recall but fix it for all jobs." Card bug260-reroute-drive: "works. make sure it also works for multi destination missions".

## Tracker
- [ ] List of job types and how each stores its route
- [ ] Every type re-plans GPS and map line when the truck strays
- [ ] Gate

## Log
- 2026-11-28 — minted by the orchestrator at intake.
