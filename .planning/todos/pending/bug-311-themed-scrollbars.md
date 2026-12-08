---
id: BUG-311
type: bug
status: open
severity: minor
opened: 2026-12-08
source: owner, 2026-12-08 — "Can we wrap the UI scroll bar for example in the auto shop parts list? Nicely."
relates: src/service-screen.js, src/menu-nav.js, index.html, src/gamepad.js
---
lane: unplaced

# BUG-311: Scrollbars match the UI

## Next steps
Orchestrator: browser check (steps in Description), then land branch land/bug-311-312-shop-list-scroll.

## Summary
One shared rule in index.html styles every scrolling panel's bar: thin ink thumb on a rule-coloured track, inset 2 px, tokens only.

## Description
Reaches every overflow:auto element: shop/service list, damage-screen lists and picker, map list, main-menu pages, pause settings, damage HUD, debug panel. Chromium via ::-webkit-scrollbar, others via scrollbar-color. Browser check: open the store (smoke step 'store'), the bar sits inside the card edge in ink/rule colours.

## Tracker
- [x] Built on branch land/bug-311-312-shop-list-scroll
- [ ] Browser-checked (orchestrator)

## Files
index.html
