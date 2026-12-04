---
id: FEAT-359
type: feature
status: open
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
relates: src/offer-board.js, src/map2d.js, UI-STYLE
---
lane: unplaced

# FEAT-359: The map's mission card: new line order, one colour

## Next steps
A Sonnet lane builds it on a branch with before/after pictures; owner look before landing.

## Summary
Owner, 2026-12-03: "I'm looking at a mission card on the map. It should keep its title, it should still say haul, it should
still have the profile picture and the flavor text. The first thing it should say is x.x mi, newline xx bundles. cost: $.$$,
profit $.$$-$.$$ newline new stock: xxh xxm mission timer: xxh xxm newline deed 18+: 1 18-14: 1/2 Than the optional item
extra card. The colors also make no sense. I know we were trying to color them by deed and line, but I think they should all
just be the same. Maybe the mileage can be slightly bigger than everything else."

## Description
Orchestrator's reading (not the owner's words). Keep: title, the job kind word ("haul"), the picture, the flavour text. Then:
line 1 distance in miles, slightly larger. Line 2 the bundle count, the cost, the profit range. Line 3 "new stock" and
"mission timer" side by side. Line 4 the deed thresholds. Then the optional item card. All text one colour.
The example is a haul card; whether every job kind gets the same order is for the lane to propose.

## Tracker
- [x] Today's card rows listed per job kind (map hover card, canvas, `map2d.js _drawOfferCard`): pay line (green) · terms line (grey: distance, tier, kg or "N bundles available") · times line (grey) · deed line (story blue) · verdict (amber/red) · traits (grey) · optional-item card (gold)
- [x] New layout built (branch land/feat-359-map-mission-card), both UI sizes (the card scales with the map's k)
- [ ] Before / after pictures, owner look (pictures in main's wip/feat-359/)

## Decisions
Built per the owner's note, which wins over: DEC-119/R-20 ("Pay $B – $M based on speed": haul says "profit:", others "pays:"), DEC-554 (both clocks kept, but renamed "new stock" / "mission timer"; the DOM Roamer card still says "Time limit"), R-21 (deed blue dropped from the card body, the title stays Story blue). DEC-413/421 family colours stay on the diamond and left bar. DEC-254 / DEC-519 respected.

## Open questions
- PROPOSAL (not the owner's words), other kinds, same order: line 1 distance; line 2 "[tier ·] N kg · pays: $a-$b" (demolition "N targets"; fragile adds a line "damage docks the base"; papers "planning the route…" until planned); line 3 "available for: X · mission timer: X" (a haul's board clock is "new stock"); line 4 the deed in today's words. Requisition line: "<cargo> · unpaid", "mission timer: none", deed as today.
- Haul cost / profit are PER BUNDLE (the load is picked at the yard); he may mean the whole load.
- Haul deed reads "deed 18+: 1 · 17-14: 1/2" (non-overlapping), where he wrote "18-14".
- Kept the load verdict (Warning / Overload) in amber / red: a warning, not decoration. His "all the same" was read as the deed and line colouring. One ink `#1a1a1a` for everything else (kind word, rows, optional item text); the POI title stays story blue.

## Links
- FEAT-113, FEAT-272

## Files
- `src/offer-board.js` (~1090-1203), `src/map2d.js` (~3100)

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-03 — built on land/feat-359-map-mission-card; `test/offer-board.mjs` asserts moved to `dist` / `facts` / `times` (card `pay` and `terms` fields removed). Look: http://100.111.133.99:3920.
