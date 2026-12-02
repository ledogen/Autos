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
On main since 2026-11-29 (35e57e70). Left: the owner drive: stray off a fetch job's leg and expect the GPS line to re-plan. Multi-drop (any-order) and demolition jobs already re-plan through TourGuide.

## Summary
Owner, card bug271-job-legs-pick: "i dont recall but fix it for all jobs." Card bug260-reroute-drive: "works. make sure it also works for multi destination missions".

## Tracker
- [x] List of job types and how each stores its route (point-to-point: `mission.poly`; fetch / ordered multi-stop: `_legRoutes`, now with poly; any-order multi-drop + demolition: TourGuide's tour)
- [x] Every type re-plans GPS and map line when the truck strays (headless; not driven in game)
- [x] Gate (test/gps-job-reroute.mjs, fetch case)

## Log
- 2026-11-28 — minted by the orchestrator at intake.
- 2026-11-29 — cause: `_legRoutes` had no poly, so StrayGuide.tick returned at its poly check. Fix: slice m.poly per leg in guideRoute (mission.js); gate fetch case added. Affected gates run (see report). Not driven in game.
- 2026-12-01 — reconciled against main: 35e57e70 merged land/bug-284-multistop-replan on 2026-11-29.
