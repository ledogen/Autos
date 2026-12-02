---
id: FEAT-350
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner inbox note and chat, 2026-12-01 (DEC-578)
relates: FEAT-349, DEC-578, src/inventory-screen.js, src/inventory.js, src/hud-menu.js, src/gamepad.js
---
lane: unplaced

# FEAT-350: Open the inventory and eat while driving

## Next steps
A UI lane builds it (2026-12-01).

## Summary
Owner (DEC-578): the inventory screen opens while the truck moves, and food can be eaten while moving. Eating takes no
game time. "More fun to add that chaos if a player is willing to engage with it."

## Description
Today `src/inventory-screen.js` is parked only: Tab, the icon and the side list's row hint at the PARK badge while
moving, and the side list greys the row in motion (DEC-570: "all icons should go grey in motion except the camping
one"). The screen is a centred window over a dimmed view. With it open the pad keeps gas, brake and steering, and the
D-pad and A drive the window.

## Tracker
- [ ] The inventory opens while moving (keyboard Tab, the icon, the side list row; the row is inked in motion)
- [ ] Eating works while moving; other item uses keep their gates
- [ ] Eating advances no game time (checked, and fixed if it did)
- [ ] Gates + pad-e2e + smoke
- [ ] Owner drive

## Decisions
- DEC-578.

## Open questions

## Links
- FEAT-349 (the side menu rework)

## Files
- `src/inventory-screen.js` · `src/inventory.js` · `src/hud-menu.js`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's inbox note and chat.
