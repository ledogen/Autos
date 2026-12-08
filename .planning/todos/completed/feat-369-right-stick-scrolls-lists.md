---
id: FEAT-369
type: feature
status: closed
severity: minor
opened: 2026-12-08
source: owner, 2026-12-08 — "I also instinctively reach for right stick to try to scroll the list. It would be nice if that worked too"
relates: src/service-screen.js, src/menu-nav.js, index.html, src/gamepad.js
---
lane: unplaced

# FEAT-369: Right stick scrolls open menu and card lists

## Next steps
Orchestrator: browser check (steps in Description), then land branch land/bug-311-312-shop-list-scroll.

## Summary
With a menu or card open, right stick Y scrolls the panel under the pad's focus (else the panel's own scroller) at PAD_PARAMS.scrollRate (600 px/s), view only, selection unmoved.

## Description
gamepad.js poll sets pad.scrollY from the right stick (stick deadzone) when a menu/card is open and menu-nav's pad.scrollBox() finds a scroller; it then zeroes lookX/Y so the camera does not orbit. menu-nav.js applies scrollBy per animation frame. Map open: untouched (right stick = zoom). Menus never held the right stick otherwise (look only), no button spent. Shown in the binding chart and a debug slider. Conflict to flag: a card with a scroller used to let the right stick orbit the camera behind it; that orbit now yields while a list can scroll. Browser: store step, push right stick down (CDP gamepad mock) and read .sv-body scrollTop rising ~600/s.

## Tracker
- [x] Built on branch land/bug-311-312-shop-list-scroll
- [ ] Browser-checked (orchestrator)

## Files
src/gamepad.js, src/menu-nav.js, src/debug.js
- 2026-12-08: landed 6023a20a; checked in the browser (test/bug312-shots.mjs: one spare row past the selection both ways, first item scrollTop 0, last at max, right stick scrolls 0→164 with the selection held); main-check green (10 gates, pad; smoke on rerun, the menuRace hang a one-off). Closed.
