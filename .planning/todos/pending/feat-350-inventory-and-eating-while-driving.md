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
On main since 2026-12-02 (98afc60e). Left: the owner drive (inventory and eating while moving, DEC-578).

## Summary
Owner (DEC-578): the inventory screen opens while the truck moves, and food can be eaten while moving. Eating takes no
game time. "More fun to add that chaos if a player is willing to engage with it."

## Description
Today `src/inventory-screen.js` is parked only: Tab, the icon and the side list's row hint at the PARK badge while
moving, and the side list greys the row in motion (DEC-570: "all icons should go grey in motion except the camping
one"). The screen is a centred window over a dimmed view. With it open the pad keeps gas, brake and steering, and the
D-pad and A drive the window.

## Tracker
- [x] The inventory opens while moving (keyboard Tab, the icon, the side list row; the row is inked in motion)
- [x] Eating works while moving; other item uses keep their gates
- [x] Eating advances no game time (checked, and fixed if it did)
- [x] Gates + pad-e2e + smoke
- [ ] Owner drive

## Decisions
- DEC-578.

## Open questions

## Links
- FEAT-349 (the side menu rework)

## Files
- `src/inventory-screen.js` · `src/hud-menu.js` · `index.html` (park-zone lock CSS) · `test/tut-gate.mjs` · `test/pad-e2e.mjs`

## Log
- 2026-12-01 — built. Gate lived in `inventory-screen.js` `_locked()`/`request()` (parked test + PARK hint) and the park zone's `.locked`
  CSS / `hud-menu.js usable()` (zone lock greyed and skipped the row). Now `_locked()` is the POI/cart block only; the Inventory row
  opts out of the zone lock (index.html, hud-menu.js) and is inked rolling. Moving, `_canAct` allows only eating; tool actions, hi-lift,
  roadside fits, drop, pack, equip, unpack and ground pick-up read disabled and are refused in `_onClick`. Eating never cost time:
  `day.js eat()` only sets `_fedUntilH` (no advanceMinutes). Quick keys 1-4 already ran moving (header comment) and are unchanged.
  Known: the legacy (non-Roamer) HUD's PARK stencil still overlays the zone while moving.
- 2026-12-01 — minted by the orchestrator from the owner's inbox note and chat.
- 2026-12-02: on main: landed on main (98afc60e).
