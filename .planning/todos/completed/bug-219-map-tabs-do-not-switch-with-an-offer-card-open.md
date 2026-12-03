---
id: BUG-219
type: bug
status: closed
closed: 2026-12-03
resolution: "Owner look done 2026-12-03: good as built (DEC-587 behaviour stands)."
severity: minor
opened: 2026-11-18
source: owner, in chat, 2026-11-18 ("Tabs on map view are broken"); case found by the int-1118a agent
---
lane: free lane

# BUG-219: On the map, Q and pad X do not switch tabs while a mission offer card is open

## Next steps
Closed. The owner looked at the map at a giver and answered "Good as built" (2026-12-03). Nothing left.

## Summary
Parked at a giver with the map open and an offer card showing (state "offer"), Q and pad X cycle the offer cards (`map2d._hoverLocked`, src/main.js about line 2151) and never switch Missions / Shopping. Only a click on the tab header switches. Without an offer card all three inputs switch.

## Description
Owner: "Tabs on map view are broken". Not reproduced in free roam. Measured in a story run, seed 6, 12 mission rows and 13 shop rows. Also: after a pad-X swap with nothing highlighted, `_hoverPoi` keeps the old card.

## Tracker
- [x] Owner confirms the case and the wanted behaviour (DEC-587: "i dont know what i meant"; the pane goes instead)
- [x] Fix: pane display:none and legend in the sheet's top-right corner while `hoverLocked()` (map2d `_syncGiver`)
- [x] Smoke step `mapGiver` (test/cdp-smoke.mjs)
- [x] Landed on main

## Decisions
- DEC-587.

## Open questions
Answered 2026-12-03: good as built (card bug219-map-at-a-giver-look).

## Links

## Files
src/map2d.js (`_syncGiver`, `_controlRows`), index.html (`#map-legend.corner`), test/cdp-smoke.mjs (`mapGiver`)

## Log
- 2026-11-18 minted by the orchestrator.
- 2026-12-02 — owner ruling in chat, DEC-587. Card bug219-map-tabs-with-offer filed.
- 2026-12-02 — built. Keyed on `hoverLocked()` (mission state 'offer', the card up over the map); list-picked and hovered cards keep the lists. Q / E keep flipping offers there (orchestrator's default, the owner has been asked); pad X is already silent under a card (CARD_MAP_KEYS drops it). The side note (`_hoverPoi` after pad-X with nothing highlighted) is the pad cursor still sitting on the POI the list snapped to: by design, not changed.
- 2026-12-02: on main: landed on main (743f3b6a).
- 2026-12-03 — owner looked at the map at a giver: "Good as built". Closed.
