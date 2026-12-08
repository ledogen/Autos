---
id: BUG-312
type: bug
status: closed
severity: minor
opened: 2026-12-08
source: owner, 2026-12-08 — "Going to the top of the auto shop parts list didn't show me the header again. When you get to the top item in the parts list it should just snap to the top or maybe it should scroll before it even gets to the top of the list that way you can see what the next item is."
relates: src/service-screen.js, src/menu-nav.js, index.html, src/gamepad.js
---
lane: unplaced

# BUG-312: Pad list scroll keeps one row of lookahead, first item shows the header

## Next steps
Orchestrator: browser check (steps in Description), then land branch land/bug-311-312-shop-list-scroll.

## Summary
menu-nav.js highlight() now uses scrollToItem: the nearest scrolling ancestor keeps one row (the item's height) visible beyond the selection on the side it moves toward; the first item scrolls to scrollTop 0, the last to the bottom. Header is inside .sv-body, not sticky.

## Description
Callers: every menu-nav highlight with scroll (pad/keyboard): shop/service list, inventory, damage screen rows, mission/camp/paper cards, menus. map2d.js:1148 and damage-screen.js:583 keep their own nearest scrollIntoView. Browser: store step, hold D-pad down then up; read .sv-body scrollTop (0 at first item) and selected row rect vs .sv-body rect (>= one row gap to the edge it moves toward).

## Tracker
- [x] Built on branch land/bug-311-312-shop-list-scroll
- [ ] Browser-checked (orchestrator)

## Files
src/menu-nav.js
- 2026-12-08: landed 6023a20a; checked in the browser (test/bug312-shots.mjs: one spare row past the selection both ways, first item scrollTop 0, last at max, right stick scrolls 0→164 with the selection held); main-check green (10 gates, pad; smoke on rerun, the menuRace hang a one-off). Closed.
