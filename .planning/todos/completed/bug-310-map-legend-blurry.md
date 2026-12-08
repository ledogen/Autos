---
id: BUG-310
type: bug
status: closed
severity: minor
opened: 2026-12-08
source: owner, 2026-12-08 — "The map legend looks a little bit blurry. I'm noticing this particularly while camping and viewing the map. In case it matters."
relates: src/map2d.js, index.html, FEAT-118
---
lane: unplaced

# BUG-310: Map legend canvas blurry

## Next steps
Orchestrator: look at it in the browser (steps in Description); owner signs off.

## Summary
The legend canvas backing store was clientWidth x a cached dpr, not the device pixels it covers.

## Description
_paintLegend sized the bitmap from the integer clientWidth and this._dpr (unset until _resize, which runs after _syncGiver's first paint). Any mismatch with the rendered rect (UI-size zoom, fractional layout or dpr) makes the browser resample it. Now sized from getBoundingClientRect x live devicePixelRatio with a matching context scale. NOT proven camp-specific from code; no camp rule touches the legend. Camp-only part may have been the camp card over the map (BUG-309). Check: at camp and in free roam, legend el.width === round(rect.width * devicePixelRatio).

## Tracker
- [x] Fix on branch land/bug-309-310-camp-map
- [ ] Browser check by the orchestrator
- [ ] Owner sign-off

## Files
src/map2d.js (_paintLegend)
- 2026-12-08: landed 67a1e47c; checked in the browser (test/bug309-shots.mjs: camp panel none under the map, back on close; legend bitmap 658 = 658 device px at 120 % UI size, was 548); main-check green (4 gates, smoke 48, pad). Closed.
