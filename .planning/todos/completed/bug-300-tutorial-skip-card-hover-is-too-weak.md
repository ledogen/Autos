---
id: BUG-300
type: bug
status: closed
severity: minor
opened: 2026-12-03
source: owner inbox note 2026-12-03
relates: FEAT-184, FEAT-289, index.html
---
lane: unplaced

# BUG-300: The hover on the tutorial skip card is too weak to see

## Next steps
A Sonnet lane fixes it; tutorial fixes land on main when green.

## Summary
Owner, 2026-12-03: "The hover on the tutorial skip box is really weak and hard to see." The card is `#tut-card`
(`index.html` ~1751: buttons `#tc-skip`, `#tc-play`).

## Description
Not yet measured: the contrast between a button at rest, under the mouse, and selected by keyboard or controller.

## Tracker
- [x] Measure the three states' contrast
- [x] Hover clearly visible, using only UI-STYLE palette tokens
- [x] Before and after pictures (wip/bug-300/ in the main checkout)

## Decisions
None.

## Open questions
None.

## Links
- FEAT-184, FEAT-289

## Files
- `index.html`

## Log
- 2026-12-03 — minted from the owner's inbox note.
- 2026-12-03 (lane) — root: `index.html` hover rule (~l.139) and `.nav-focus` rule (~l.376) are the same white 8 % fill; under `body.roamer` (paper `#F4ECD6`, text ink `#2B2620` at rest AND on hover) that moved only the border (ink to olive), contrast of the fill vs rest about 1.01:1. Fix: one `body.roamer :is(#pause-menu, #towel-card, #tut-card, #story-seed-modal) button:is(:hover,.nav-focus)` rule: ink fill, paper text (about 12.7:1). Same four cards change in story runs; the dark non-roamer look (free roam) was looked at and reads fine (border and text brighten), left alone. A real mouse move over a button moves the pad highlight onto it (`menu-nav.js` pointerover), so one button is marked at a time and Enter activates it.
- 2026-12-21 — closed under ship mode (DEC-810): fixed on main (738b2bd3, land/bug-300-skip-hover).
