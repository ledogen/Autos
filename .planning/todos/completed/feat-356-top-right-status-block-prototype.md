---
id: FEAT-356
type: feature
status: done
severity: minor
opened: 2026-12-03
source: owner in chat 2026-12-03
relates: FEAT-351, FEAT-336, DEC-568, DEC-573, index.html
---
lane: unplaced

# FEAT-356: Everything in the top right: one status block, side menu under it (prototype)

## Next steps
Owner picked this layout (DEC-629, "top right, with changes: go back to the old hold b prompt in the middle"). BUILT for real on `land/feat-356-top-right-block`: the `?hudtr` switch and the old side-column / one-row dock rules are deleted, the hold-B prompt is a row in the menu again. Pictures in main's `wip/feat-356/final/`. RESOLVED: landed on main at 6979ba63 (2026-12-04), main-check green. Unverified: the 4K-at-60 % picture (the screenshot script fails on a full 3840×2160 capture).

## Summary
Owner, 2026-12-03, after seeing the FEAT-336 shots where the side menu sits beside the wallet: "Hold on to the revised build
with the b menu at the bottom left which the cleanest version we have of that so far. However, I am intrigued by putting
everything in the top right. I'd like to see the wallet deeds and date and time merged with the energy and hunger bars. Pain
from top left to bottom right. It should read deeds then wallet second line, date and time, third line energy, fourth line
hunger. I like the relative sizes of the wallet and readout. the master plan is we put the B menu just underneath this mega
block of information. Items still open to the left of the B menu."

## Description
Orchestrator's reading (not the owner's words): one block at the top right, read top-left to bottom-right. Line 1: good deeds,
then the wallet. Line 2: date and time. Line 3: energy bar. Line 4: hunger bar. The wallet and the readouts keep today's
relative sizes. The side (B) menu sits directly under the block. The items panel still opens to the left of the side menu.
"Pain" is read as "paint" or "reading order". Not said: where the job card goes. The prototype leaves it where main has it.
`land/feat-351-side-menu` (aac6f2c6, side menu above the job card at the bottom left) is HELD as the best version of that
layout: do not land it, do not delete it.

## Tracker
- [x] Prototype on a branch, look link for the owner
- [x] Owner's call: this layout, with the old hold-B row (DEC-629)
- [x] Built as the only layout, old layout deleted, six known faults fixed (see Log)
- [ ] Landed on main

## Decisions
DEC-568 and DEC-573 govern the side menu and job block today.

## Open questions
- Where the job card sits in this layout (owner).

## Links
- FEAT-351 (held), FEAT-336

## Files
- `index.html` (HUD dock, wallet card, side menu), `src/main.js`

## Log
- 2026-12-03 — minted from the owner's chat message.
- 2026-12-03 — prototype: CSS in index.html (block "FEAT-356 PROTOTYPE", before the map window rules) + three small main.js edits (`_hudTr` flag, `_mountRoamerHud` leaves #hud-icons in the dock, `--dock-b` clears only the status block). Side menu column hugs the right edge under the block, its list opens LEFT; job block unchanged bottom left (flush to the screen edge now that the column left it). Conflicts with DEC-568, DEC-573, DEC-552/553 (job block owns the side column), DEC-579/614 (menu above job card). Gates and pictures: see the lane report.
- 2026-12-04 — owner, inbox note, verbatim: "The B menu hold B prompt should be a little bump out to suggest that B opens all the menus." Built behind `?hudtr=1`: the hold-B prompt is a tab hung from the menu's bottom edge (outside the item rows), "hold (B)" closed, "(B) Close menu" / "Back" open; the keyboard B glyph and the pad's round B are the same two nodes as before.
- 2026-12-04 — pictures in main's wip/feat-356/ (off-* vs on-*, 1600 and 1280big); RUN-ALL all 12 green, pad-e2e ALL OK. Known: map and diagnostics windows cover part of the block; big held list with a job overlaps the gauge cluster.
- 2026-12-04 — owner picked it (DEC-629: "go back to the old hold b prompt in the middle"). Built as the ONLY layout on `land/feat-356-top-right-block`: `?hudtr` and the old side-column / one-row dock rules deleted, bump-out tab deleted (hold-B is a row again). Faults: (a) Big UI zoom ladder for the dock (1.4 from 883 px high, 1.2 from 800, 1.0 below) so block + list stop above the Big cluster; (b) cursor highlight shows (measured: 2 px outline + 9 % tint on the Close menu row); (c) inventory and diagnostics centre in what is left of the block on narrow screens (padding-right); (d) the map hides the block, the menu stays above the map for Back; (e) the menu is out of the dock's flow, `--dock-b` = the block's bottom divided by the Big zoom (it was double-zoomed, toasts sat 1.4x low), so toasts clear the block and never meet the menu; (f) follows from (e): the dock box is the block alone, no overlap with the ignition hint. Camp and tow cards grow UP from their row. Pictures: main's `wip/feat-356/final/`.
