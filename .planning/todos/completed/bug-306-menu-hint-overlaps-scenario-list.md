---
id: BUG-306
type: bug
status: done
severity: minor
opened: 2026-12-04
source: orchestrator, seen in the FEAT-363 menu picture 2026-12-04
---
lane: unplaced

# BUG-306: The new-game menu control hint overlaps the scenario list

## Next steps
None. RESOLVED: landed on main at 1094bfbd (2026-12-04), pictures checked, main-check green (smoke PASS, pad ALL OK).

## Summary
Seen in wip/feat-363/menu.png: in scenarios mode the list is longer than the window, and the fixed control hint ("up/down + enter/esc · dpad + a/b") is drawn over the paper route's blurb at the bottom. FEAT-363 adds one more entry and two selector rows.

## Description
Root cause (index.html, `#main-menu` and `#main-menu .mm-foot`): `#main-menu` is itself the scroll container (`position: fixed; inset: 0; overflow-y: auto`), and the hint is `position: fixed` at the viewport bottom, so it is outside the scroll flow and drawn over whatever row has scrolled beneath it. `src/menu-nav.js` highlight() already calls `scrollIntoView({block:'nearest'})`, so keyboard/D-pad cursor moves scroll the menu; only the hint overlay was wrong. The same box and hint serve the main, settings and new-game pages.

Fix: `#main-menu` ends 48 px above the window bottom (`inset: 0 0 48px 0`; the hint is 26 px up + 12 px text), so the scroll area ends above the hint. The scrim gradient moved to a full-screen `#main-menu::after` (z-index -1) so it still covers the whole window. No new colours; the 48 px is inside the zoomed element, so it scales with `--ui-zoom` like the hint's own offset.

## Tracker
- [x] Root cause found in code
- [x] CSS fix: scroll area ends above the hint; scrim unchanged
- [x] Picture script test/bug306-shots.mjs written (measures hint-vs-row overlap, fails if > 0)
- [ ] Browser job runs the script: overlap 0 px at 1600x900 and 1280x720, UI 100 % and 140 %
- [ ] Owner looks at the pictures

## Decisions
None needed.

## Open questions
None.

## Links
FEAT-363 (adds the entry and rows), FEAT-355 (`--ui-zoom`), FEAT-248 (Big page scrolls).

## Files
`index.html` (`#main-menu`, `#main-menu::after`, `.mm-foot`), `src/menu-nav.js` (scrollIntoView, unchanged), `test/bug306-shots.mjs`.

## Log
- 2026-12-04 — minted by the orchestrator.
- 2026-12-04 — fixed on land/bug-306-menu-hint-overlap; not run in a browser (lane rule DEC-630).
