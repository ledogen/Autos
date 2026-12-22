---
id: FEAT-404
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "make it work ... let the player drive while they read them"
relates: FEAT-184, FEAT-229, FEAT-403, FEAT-339, FEAT-400, FEAT-416
---
lane: A (tutorial lane), Sonnet, UI/text

# FEAT-404: Tutorial lessons: rank rules, flat tire fix, pump three dollars, first drive, cards on top

## Next steps
Built through FEAT-403's plan (slices 2, 3, 4, 6, 7 there; owner calls in .planning/dives/FEAT-403-tutorial-rework.html); then the orchestrator re-runs a playtest capture (after FEAT-416 fixes the capture UI scale: several cover-ups may vanish at a sane scale).

## Summary
Five tutorial teaching problems from the playtest runs that the owner said to fix and did not tag as tutorial burden (so they are not FEAT-403 rows).

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets).

1. [rules-after-score] The meter lesson ("These are the times to beat") arrives at ~9 min with the rank already C; a card about N covers the job panel after the clock started. Teach the rank before it is spent. Owner: make it work.
2. [flat-tire-fix] The condition screen shows the flat and hides the fix: Mom's card covers half the screen, "Swap it on" sits under it, nothing says how a flat is fixed. Owner: make it work.
3. [pump-three-dollars] The pump says "fill it up, hold F till the money's gone" while Mom wants three dollars; nothing shows how much is in; Esc opens the pause menu over the pump. Owner: make it work.
4. [first-drive-quiet] Ten dialogue cards, then a ~4 min first drive with no clock, no talk, nothing to do. Owner (on the fence): "It's a game about driving, but what we could do is drop the live cards in and let the player drive while they read them." So: cards appear WHILE driving, not before it.
5. [cards-cover] Mom's card covers Accept and the condition screen; the rank lesson stacks three panels; "check the fuel gauge" is drawn over the gauge; camp card under Katie's. Owner: make it work. Part of this is the capture running at an oversized UI scale (FEAT-416).

## Tracker
- [ ] Rank/times lesson comes before the first scored job
- [ ] Flat tire: the swap step is visible and named
- [ ] Pump lesson says one thing and shows the amount in
- [ ] Live cards play over the first drive
- [ ] No lesson card sits on the thing it teaches

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
data/dialogue.js · src/tutorial*.js

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-21 — closed under ship mode (DEC-810): built through FEAT-403's slices, on main (c0125493, c1d35c70).
