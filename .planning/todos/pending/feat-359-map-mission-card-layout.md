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
- [ ] Today's card rows listed per job kind
- [ ] New layout built, both UI sizes
- [ ] Before / after pictures, owner look

## Decisions
To check: records on the offer card's rows and colours.

## Open questions
- Other job kinds (delivery, fragile, freight, demolition, papers): same order?

## Links
- FEAT-113, FEAT-272

## Files
- `src/offer-board.js` (~1090-1203), `src/map2d.js` (~3100)

## Log
- 2026-12-03 — minted from the owner's inbox note.
