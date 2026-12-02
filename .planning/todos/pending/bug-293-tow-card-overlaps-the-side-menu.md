---
id: BUG-293
type: bug
status: open
severity: minor
opened: 2026-12-01
source: owner chat and inbox note, 2026-12-01
relates: FEAT-50 (recovery card), src/main.js (recovery card render, about line 6771), index.html (#recovery-card), the side menu
---
lane: unplaced

# BUG-293: The towing card overlaps the side menu (the B menu)

## Next steps
Unassigned (UI lane, Sonnet). Capture the tow card open over the side menu on main, with and without a job held, and
measure the overlap in the page. Fix where the card is placed. The owner's wider B-menu rethink (design study running
2026-12-01) may replace this layout: check its outcome before building more than a placement fix.

## Summary
Owner, 2026-12-01: "Towing menu overlaps the B menu." In chat the same day: since the side menu moved to the left of
the screen it has to push the mission block aside, "and we haven't quite got that right. It still clips through on
main on the tow screen (check them all)".

## Description
The recovery card was built to open "to the left of its chip like the camp card" (FEAT-50 comment in `index.html`),
which dates from when the menu sat on the right. Not reproduced or measured yet. The camp card shares the placement
rule and should be checked with it. The inventory and the vehicle panel are floating windows and are not affected in
the same way.

## Tracker
- [ ] Reproduced with a picture and measured overlap (tow card, camp card, with and without a job)
- [ ] Fix
- [ ] Owner look

## Decisions

## Open questions

## Links
- The B-menu design study (orchestrator, 2026-12-01)

## Files
- `index.html` · `src/main.js`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's chat message and inbox note.
- 2026-12-01 — owner, design canvas, on two round-four tiles ("Hold B with Job details open: reads Back", "Armed abandon button, keyboard"): "overlapping windows." The orchestrator opened both shots (`wip/canvas-now7/holdB-back-job-details.jpg`, `abandon-armed-keyboard.jpg`): the open list's rows cover the left half of the job card. So the overlap is wider than the tow card: the open list itself overlaps the job block (that was the approved DEC-570 behaviour, "the words should appear to the side"; he now reads it as a fault).
- 2026-12-01 — owner, same canvas, on "Camp prompt with a job in hand": "This looks pretty good. What if we added a margin to the left side of the job card and put the side menu above the job card so that the submenus could open without bumping it to the side? Does that work for all of our cards? Is that worth doing?" Orchestrator's reading: the column sits vertically ABOVE the job card at the left edge, so the open list and the pop-outs (camp readout, tow) grow rightward into empty screen and never share horizontal space with the card. To be built on the FEAT-351 branch and shown in pictures before landing.
