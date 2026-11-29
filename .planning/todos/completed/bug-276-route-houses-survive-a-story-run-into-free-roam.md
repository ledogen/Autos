---
id: BUG-276
type: bug
status: closed
severity: major
opened: 2026-11-28
source: owner, 2026-11-28 — "there's a floating house here" (capture autos-capture-1795897165170.json, free roam, seed 3711023174)
relates: FEAT-295, src/poi.js, test/route-houses.mjs
---
lane: engine & world

# BUG-276: Paper-route houses survive a story run into free roam, floating or buried

## Summary
`PoiSystem.clear()` emptied every per-run list except `_routeHouses`, while the same exit removed the house pads from
the road carve. Free roam (any seed) kept drawing every route house of the last story run, with colliders, over
ground no longer levelled for it: on the owner's seed up to +8.9 m in the air or 1 m sunk; on another seed +46 m to
−121 m. Not the ridge rounding (0 of 201 / 0 of 203 houses off their pads over 21 seeds, rounding on / off).

## Tracker
- [x] `clear()` empties `_routeHouses`
- [x] `test/route-houses.mjs`: `clear()` leaves no route house standing

## Resolution
2026-11-28 — fixed on main; the route-houses gate green. Diagnosed by a lane agent on the rounded-ridge worktree
(probes in its `wip/bug258b-float/`). Not pushed.
