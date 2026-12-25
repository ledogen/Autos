---
id: FEAT-428
type: feature
status: completed
severity: major
opened: 2026-12-24
closed: 2026-12-24
source: owner, 2026-12-24 — "Thoughts on removing shopping mode versus mission mode? I feel like it'd be nice to reclaim that map space and I don't really use those modes, I just hover the shops and give those that I want to see."
relates: FEAT-211, FEAT-239, FEAT-133, FEAT-137, FEAT-288, FEAT-400, BUG-219, src/map2d.js, src/gamepad.js
---
lane: MX

# FEAT-428: The map loses its side list; the D-pad steps from place to place

## Next steps
None. Built; lands with `loop/playtest-fixes`.

## Summary
The map's right-hand pane (the Missions and Shopping lists) is gone and the sheet fills the window. The D-pad, or the
keyboard's arrows, steps from place to place on the map itself. A place's card says everything the lists said.

## Description
### The step
First press, any direction: the place nearest the truck. After that: the nearest place in the pressed direction, meaning
within 45° of the arrow from the place you stand on. None there: stay. A place is anything with a card: a giver, with work
or without, a shop, a pump, and the tutorial's next stop. The map centers on it, and the ringed cursor marks it on the
keyboard too. B or Esc lets go of it; a pan or a mouse move does as well.

### The card
Every shop lists its shelf (only the auto shop did): name, condition bar, price, how long it stays, and "new stock in".
A pump shows its gas price. A shelf too long to read in one column runs in two.

### Keys
| | Pad | Keyboard |
|---|---|---|
| step | D-pad | arrows |
| flip offers | LB / RB | Q / E |
| waypoint | Y | N, click |
| spare | X | |

Q / E flip on the keyboard because all four arrows step now. The arrows had the flip only while Q / E were the tabs.

## Tracker
- [x] The pane, both lists, the tabs and their keys are deleted; the sheet fills the window; the legend is in the corner
- [x] The D-pad and the arrows step from place to place
- [x] The card shows pump price, new-stock timer, and each item's name, price, condition and stay
- [x] The tutorial's map lesson teaches a shop's shelf in place of the Shopping page
- [x] The unattended driver reads the map without the lists
- [x] Records amended

## Decisions
- 2026-12-24, owner: "Players who wonder if there's any nearby work need only to look at the backgrounds of the icons on the map. They might not know that at first, but it's very quick to learn. For the map. Deep Head Stepping approved." (D-pad stepping; DEC-337)
- 2026-12-24, orchestrator's default: the map grows into the freed space.
- 2026-12-24, lane's defaults: Q / E flip offers on the keyboard; the run's clock, which sat on the pane's head, is on the legend's band.

## Links
DEC-337 (absorbs DEC-132, DEC-175, DEC-587), DEC-492

## Files
`src/map2d.js` · `src/main.js` · `src/gamepad.js` · `index.html` · `data/dialogue.js` · `data/hints.js` · `test/cdp-smoke.mjs` · `test/pad-e2e.mjs` · `test/tut-gate.mjs` · `test/map-bg-slice.mjs` · `test/autoplay.mjs` · `test/lib/playtest.mjs`

## Log
- 2026-12-24: built. The items' flavor text and each place's distance, which the lists also showed, are not on the card.
- 2026-12-25, lane FX (review): B on the pad now really drops the card (it came back off the pad cursor, which stands on the same place), and the mouse on the legend no longer points at the place under it. Checks in map-bg-slice.
