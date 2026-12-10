---
id: FEAT-385
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner inbox 20261210082432-p74h
relates: FEAT-349, FEAT-342, DEC-062, DEC-553, src/hud-menu.js, index.html
---
lane: unplaced

# FEAT-385: The "hold B" row grows an arrowhead pointing left, out of the menu

## Next steps
Build on a lane branch; a shot for the owner before landing.

## Summary
Owner, 2026-12-10: "The Hold B button should grow an arrowhead that points out to the left of the menu. The arrowhead should
be set left of the vertical row of buttons and keep the existing Hold B button as the tail of the arrowhead. That way it's
more clear what holding B does."

## Description
The existing "hold B" row in the top-right icon column becomes the shaft (tail). An arrowhead sits to the LEFT of the column
of buttons, pointing left: toward where the side menu opens. Drawn in UI-STYLE.md tokens (no new hex), crisp at every UI size.

## Tracker
- [ ] Arrowhead left of the button column, the hold-B row as its tail
- [ ] UI-STYLE tokens only; correct at 100 % and the big UI size; keyboard-only and pad both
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
