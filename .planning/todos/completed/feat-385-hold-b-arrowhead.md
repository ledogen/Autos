---
id: FEAT-385
type: feature
status: closed
severity: minor
opened: 2026-12-10
source: owner inbox 20261210082432-p74h
relates: FEAT-349, FEAT-342, DEC-062, DEC-553, src/hud-menu.js, index.html
---
lane: unplaced

# FEAT-385: The "hold B" row grows an arrowhead pointing left, out of the menu

## Next steps
Built (index.html ::before). Owner: run the BROWSER JOB (test/feat385-shots.mjs), look at wip/feat-385/arrow-ui*.png, then land.

## Summary
Owner, 2026-12-10: "The Hold B button should grow an arrowhead that points out to the left of the menu. The arrowhead should
be set left of the vertical row of buttons and keep the existing Hold B button as the tail of the arrowhead. That way it's
more clear what holding B does."

## Description
The existing "hold B" row in the top-right icon column becomes the shaft (tail). An arrowhead sits to the LEFT of the column
of buttons, pointing left: toward where the side menu opens. Drawn in UI-STYLE.md tokens (no new hex), crisp at every UI size.

## Tracker
- [x] Arrowhead left of the button column, the hold-B row as its tail
- [x] UI-STYLE tokens only (--r-ink); px units so it scales with the UI zoom; story run (keys) and pad-on both (shot unverified)
- [ ] Shot for the owner; smoke green

## Decisions
DEC-062 / DEC-553 (hold B carries the side menu) stand; this only draws it.

## Open questions

## Links
Inbox 20261210082432-p74h. FEAT-349 (the side-menu rework).

## Files
src/hud-menu.js, index.html (styles)

## Log
- 2026-12-10: minted from the owner's inbox.
- 2026-12-10: lane: ink head via #hud-b-hint::before (clip-path triangle 14x28, right of the row's left edge, shut menu only); test/feat385-shots.mjs written, not run (DEC-630).
- 2026-12-10: coordinator fix: the ink-only head vanished on dark ground (no ancestor clips: no overflow/contain on #hud-dock, #hud-icons or the rows). Redrawn as an ink triangle (::before, 44 tall) behind a paper triangle (::after, 40 tall) that covers the column border; the shots script now compares the head's box against a head-hidden shot (pixel diff) and the 140 % crop takes the whole column. Not run (DEC-630).
- 2026-12-10: LANDED (merge c3dccc09). Browser: the head shows at 100 % and 140 % (pixel diff 596 / 1081 px). Main: gates green, smoke, pad-e2e ALL OK.
