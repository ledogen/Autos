---
id: BUG-346
type: bug
status: open
severity: minor
opened: 2026-12-24
source: owner, 2026-12-24 — "When buying a tire from the auto shop, the fit on the truck options should be d-pad right and left instead they're d-pad up and down."
relates: FEAT-212, FEAT-424, DEC-246, DEC-856, src/service-screen.js, src/menu-nav.js
---
lane: SH

# BUG-346: The shop's FL FR RL RR buttons walk with left and right

## Next steps
Orchestrator: land.

## Summary
The four corner buttons stand side by side, but D-pad down stepped through them one at a time. Up and down now treat a row of buttons
as one line; left and right move along it. The keyboard arrows go through the same code.

## Description
Left and right already worked: the shared mover (`menu-nav.js nearest`) handles every sideways step. The shop has its own up / down
step (the list walk of DEC-246), and it counted every button as a line. The fix is there (`lineStep`), so it also covers springs' front /
rear, and check out / discard: down from a cart line lands on check out, right goes to discard.

From the row above, down lands on FL. From "Into the inventory", up lands on RR, the button right above it. No hint in the shop
printed a direction for these buttons, so no text changed.

DEC-246 ("linearly scrolls up one item at a time") stands: a line is still one step, and the ends still hold.

## Tracker
- [x] Up / down pass the row, left / right walk it (gate `menu-nav`, and the real page on a fake pad)

## Files
`src/service-screen.js` · `test/menu-nav.mjs`

## Log
- 2026-12-24: fixed; checked on the real page with a fake pad.
