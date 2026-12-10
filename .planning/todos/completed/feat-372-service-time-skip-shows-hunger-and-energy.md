---
id: FEAT-372
type: feature
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "When performing a longer auto service it's very easy for the player to just not notice that they're going to time skip 10 hours and then be insanely hungry and tired … I don't know how to highlight this because when you're checking out there's already an overwhelming amount of information"
relates: src/main.js, index.html, DEC-165
---
lane: unplaced

# FEAT-372: A long service shows where hunger and energy will land

## Next steps
Queued after BUG-313 (both touch main.js). Then a lane agent builds the default below and the orchestrator takes pictures.

## Summary
An auto-service checkout can skip 10 hours, and the player does not see that they will come out starving and exhausted.
The checkout already carries a lot of text, so the default adds almost none.

## Description
The default [the orchestrator's proposal; the owner asked for ideas]:
1. **Ghost pointers on the bars the player already reads.** While the checkout is open, the run HUD's ENERGY and HUNGER
   bars show a second, hollow ▽ pointer where each will be after the job's hours. Nothing new to read on the checkout itself.
2. **One line, only when it matters.** If either lands in its worst two bands, the checkout's time line gains the result in
   the bad colour, e.g. "10 h — you'll come out starving and exhausted". Otherwise the line is unchanged.
The projection uses the same day/hunger code the clock runs (no copy of the rates).

## Tracker
- [x] Food that will spoil during the job's hours is named on the same warning line ("your 2 burgers will spoil") — the owner,
      2026-12-09: "2/3 burgers rotted while i was in the repair station. i didnt notice theyd expire (which is another
      challenging thing to show)"
- [x] Ghost pointers on ENERGY and HUNGER while a service checkout is open, from the real rates
- [x] The warning line only in the worst two bands
- [ ] Pictures: a short job (no warning) and a 10 h job (the warning)

## Open questions
- Is the default the right shape? (The owner asked for ideas; this is one.)

## Files
`src/main.js` · `index.html`

## Log
- 2026-12-09: minted from the tracker inbox (20261209072718-90y4).
- 2026-12-09: the owner's day-9 run: a 15.7 h shop visit left energy -8 h and 25 h hungry, two of three burgers rotted inside it, and the run ended in a crash an hour later. Spoilage added to the scope.
- 2026-12-09: built on land/feat-372-service-preview. day.js outlookAfter(h) (advanceMinutes' own path, pure), inventory.js spoilingIn(h) (tick's rule, read-only), service-screen.js outlookLine (words [DEFAULT]: starving/hungry/tired/exhausted, worst two bands) + run-hud.js hollow ▽ ghosts on both scrollers. Gates: day-clock §11, inventory, new outlook-line. Pictures owed (browser job). A meal in the same cart is not in the projection.
- 2026-12-09: LANDED 3c8c66d8 (64b6a52b). Main-check green (27 gates, smoke 48 steps, pad-e2e ALL OK); 8002 rebuilt. Open for the owner: a meal in the same cart is not projected (eaten after the hours); 'worst two bands' read as tired+exhausted / peckish+hungry.
