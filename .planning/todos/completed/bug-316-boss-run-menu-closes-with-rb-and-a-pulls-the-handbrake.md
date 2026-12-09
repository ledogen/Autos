---
id: BUG-316
type: bug
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 inbox — "If you select the run past the slides but it's not within the time window that you can start the run and ask you to close that menu with RB which is not the right button, then if you go over to shop and click A it pulls the handbrake on the truck and it starts rolling away. Going back after not being able to do the run should either be B or A. It seems like we're capturing the handbrake pull and it gets triggered on the next input which is a bug"
relates: FEAT-326, DEC-511, src/main.js, src/gamepad.js
---
lane: unplaced

# BUG-316: The boss run's "not now" card closes on RB, and the next A pulls the handbrake

## Next steps
Done on land/bug-316-camp-card-buttons; owner runs `node test/pad-e2e.mjs` (step 'BUG-316 Professor plain card').

## Summary
At the expedition camp, choosing the run past the slides outside its start window shows a card that asks for RB to close it.
It should close on B (back) or A. After it, pressing A on "shop" pulls the handbrake and the truck rolls: a handbrake press is
captured and fires on the next input.

## Tracker
- [x] The card closes on B or A (the general back / confirm), prompt says so
- [x] No handbrake latch leaks from the card to the next input; the truck does not roll
- [x] pad-e2e (owner runs it) step for it

## Files
`src/main.js` · `src/gamepad.js`

## Log
- 2026-12-09: minted from the tracker inbox (20261209081256-r82s).
- 2026-12-09: ROOT CAUSE: Professor's CARD_KEYS sent RB as Space on any card. Space is the card's back AND, via keydown, vehicle.js's park-brake tap edge, so closing a card with RB un-latched the park brake (truck rolled). Fix: RB is silent on a plain card in every layout (gamepad.js CARD_KEYS); card prompts say B. A=Enter / B=Escape already close the prep card. Removed dead padRbBrakes. Conflict flagged: DEC-465 'Professor unchanged' (RB = Space back on cards). Keyboard Space back (BUG-95) untouched.
- 2026-12-09: LANDED on main (8002 rebuilt at eb0752f4). Main-check: gates green, pad-e2e ALL OK, smoke all steps but skipMenus after menuWin (BUG-319, separate).
