---
id: FEAT-407
type: feature
status: open
severity: minor
opened: 2026-12-17
source: owner, 2026-12-17 — "kill the button ... "break camp" instead ... Contrast is definitely too low on the nighttime screen ... I don't even know what this is"
relates: FEAT-400, DEC-739, DEC-740, DEC-742, DEC-747
---
lane: Spare, Sonnet, UI/text

# FEAT-407: Menu and text pass: new-game page, wip buttons, shop list, night-screen contrast, warning triangle, break camp, teleport off

## Next steps
Several one-liners the orchestrator can do on main (wip button, break camp label, night-screen contrast); the rest is one Sonnet pass.

## Summary
Small text and menu fixes from the playtest findings and the art pass, one ticket.

## Description
Sources: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) and the art-pass artifact https://claude.ai/artifact/RDEuAjPiZ9g4byjTN8XRRV and owed card artpass-5k.

1. [new-game-page] "POI spacing / terrain relief / road climbs / world code / free tows" before the first second. Owner: "we should rename these to fit casual/sim audience."
2. [wip-text] + art fix 14. Owner: "kill the button"; "Get rid of spirits, change fish to 'fish (coming soon)'." So: the 'talk to the spirits (wip)' button goes; 'fish (wip)' becomes 'fish (coming soon)'. ONE-LINER.
3. [space-abandon] "Space abandon" on the camp card reads as abandoning the job. Owner: "'break camp' instead" (DEC-747). ONE-LINER.
4. [shop-list-duplicates] "The gas station 1.0 mi" and "Gas 1.0 mi" at a different price; a plain "Work" row. Owner: make it work.
5. [supplies-drying-up] The price-rise notice is dark grey on black. Owner: "Contrast is definitely too low on the nighttime screen." Pay is not supposed to rise (DEC-742): this is contrast only, do not touch pay. ONE-LINER (contrast).
6. [warning-triangle] A yellow triangle on the energy bar even at 14.7 h. Owner: "I don't even know what this is" - find what it is (code), then label it or remove it.
7. [typos] Done: DEC-739 / commit 35feb494 fixed the three. Close this row.
8. [prices-no-year] Blank answer ("i dont get this"). No work until re-asked.
9. [spawn-point-set], [double-click-teleport]: owner marked not a problem because teleport is disabled before alpha (DEC-740). Row: actually disable the teleport (the double-click map teleport and its map hint) before the alpha cut.
10. Art fix 15: the empty portrait box on dialogue cards stays (DEC-745); no change.

## Tracker
- [ ] New-game page renamed for casual/sim players
- [x] "talk to the spirits (wip)" button removed; "fish (coming soon)"
- [x] Camp card button reads "break camp"
- [ ] Shop list: no duplicate place, no stray "Work" row
- [x] Night price-rise notice readable
- [ ] Energy-bar triangle identified and labelled or removed
- [ ] Teleport disabled before the alpha cut (DEC-740)

## Open questions
- prices-no-year: the owner did not get the question; see the lane report for the plain re-ask.

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/menu*.js · src/hud.js · src/shop*.js · src/map2d.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 orchestrator: on main — spirits button gone, "fish (coming soon)", confirm card's Space reads "break camp" (DEC-747).
- 2026-12-17 lane tx1217: night notice colour --text-bright (dark ink since the Roamer palette) -> --r-paper. Triangle: not found in code (the only triangles are the scroller arrow --r-ink and a hollow ghost; .energy-bar CSS is dead) — needs a screenshot. New-game renames need the owner's words. Shop-list and teleport rows untouched.
