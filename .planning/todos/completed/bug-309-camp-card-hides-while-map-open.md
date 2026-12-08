---
id: BUG-309
type: bug
status: closed
severity: minor
opened: 2026-12-08
source: owner, 2026-12-08 — "When at camp inside a map we should hide the camp ui and just show the map ui. Exiting the map should bring back the campy pie."
relates: src/map2d.js, index.html, FEAT-118
---
lane: unplaced

# BUG-309: Camp card shows over the open map

## Next steps
Orchestrator: look at it in the browser (steps in Description); owner signs off.

## Summary
The camp card (z 95) sat over the map (z 90). Now body.map-open hides it (CSS, !important over _renderCampUI's inline display); closing the map shows it again as it was.

## Description
Rule: index.html `body.map-open #camp-panel { display:none !important }` (the body class main.js already toggles, any entry: key, pad, button). Hidden buttons have offsetParent null, so _cardBackButton skips them: Esc / B / Space close the map, not the hidden camp card. Check: make camp, press M, only the map shows; M or Esc, the camp card is back on the same face.

## Tracker
- [x] Fix on branch land/bug-309-310-camp-map
- [ ] Browser check by the orchestrator
- [ ] Owner sign-off

## Files
index.html, src/main.js (_cardBackButton)
- 2026-12-08: landed 67a1e47c; checked in the browser (test/bug309-shots.mjs: camp panel none under the map, back on close; legend bitmap 658 = 658 device px at 120 % UI size, was 548); main-check green (4 gates, smoke 48, pad). Closed.
