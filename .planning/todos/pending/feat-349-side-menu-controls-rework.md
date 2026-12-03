---
id: FEAT-349
type: feature
status: open
severity: minor
opened: 2026-12-01
source: owner chat 2026-12-01 ("the B menu problem"); design study by a read-only Opus agent the same day
relates: BUG-293, FEAT-125, src/gamepad.js, src/hud-menu.js, src/menu-nav.js, src/main.js, index.html, DEC-062, DEC-553, DEC-568, DEC-570, DEC-573, DEC-467, DEC-337, DEC-368
---
lane: unplaced

# FEAT-349: Rework how the side menu (the B menu) is opened and where its screens appear

## Next steps
Owner: "We talked this out in chat." The scheme is settled by DEC-579, DEC-581, DEC-582 and DEC-588 (no new record). Remaining build is FEAT-351 and BUG-293.

## Summary
The owner's problem, in his words: several menus are needed while driving, and face buttons should stay free for
players to remap. The menu "is not super intuitive to navigate". B is on the right of the pad and the menu is now on
the left of the screen, where "it has to push out the mission information card … and we haven't quite got that right".
Inventory and the vehicle panel float, while camping and towing are still attached to the menu.

## Description
### What exists (read from the code, not run)
- While driving 15 of 16 pad buttons are bound. Only D-pad up is free. No face or shoulder button is left to remap.
  With the automatic gearbox A, X and LB do nothing, yet cannot be reassigned.
- The side menu is the only menu picked by RELEASING a button. Every other menu picks with A.
- While B is held the left stick both steers and walks the list.
- Six screens open in five places: in place (job details), screen centre (inventory, truck), a popover over the job
  panel (tow), a push-out to the right (camp search, DEC-573), bottom centre (camp card).
- Presses from driving, parked, with a job: job details 2, inventory 3, truck 4, tow 5, camp 6, map 1.
- BUG-293's likely cause: the tow card is absolutely positioned and has no make-room rule; the camp pop-out got one.
- Quick-slot item use (keys 1 to 4) is keyboard only.

### Other games (sources in the study; several marked unverified)
Held wheel on a shoulder button (on-foot games with no shifting); held View menu (fails here: View and D-pad share the
left thumb); View as a tabbed hub; one D-pad direction per menu; truck sims' dedicated buttons plus an LB shift layer
(LB is our clutch); racers put meta on the D-pad and the rest in pause; diegetic menus; context prompts. Driving games
keep the right thumb for driving and put menus on View, Start and the D-pad.

### Schemes
1. **Fix in place.** Bindings unchanged. Nothing attaches to the column: the tow card opens bottom centre like the camp
   card, the campsite readout becomes rows inside the job panel. Small (index.html, main.js, smoke). Frees no button.
2. **D-pad up opens the list (study's recommendation).** One press opens it, D-pad walks, A picks, B closes. B is freed
   for remapping (RB in Ventura Highway). Placement as scheme 1. Medium (about 6 files). Keyboard: up arrow opens,
   Enter picks, direct keys stay.
3. **One hub on View with LB/RB tabs** (Job, Map, Inventory, Truck, Tow), camp as a D-pad-up context prompt. Fastest
   (inventory 2 presses, tow 3). Large (about 10 files, new hub window, map card-flip moves off the shoulders).

Orchestrator's caution on scheme 2: with the left thumb on the D-pad the player cannot steer while walking the list.
Today the right thumb holds B and the left stick steers. Most rows are parked-only, but the camp search is used moving.

### Conflicts with standing records (each needs a new record if chosen)
DEC-062 (hold-B is the carrier), DEC-553 / 568 / 570 (hold B, release picks, Close menu default), DEC-467 (Ventura
Highway: RB held), DEC-573 (camp card pushes the mission card), DEC-368 draft (left stick walks the menu), DEC-337
(shoulders flip map cards; scheme 3 only). FEAT-125 2026-10-21: the owner rejected a D-pad quick-select that spent
three directions; scheme 2 spends the one unspent direction. Kept by all: DEC-557, DEC-574.

## Tracker
- [x] Study (what exists, other games, three schemes)
- [x] Owner pick (chat; DEC-579/581/582/588)
- [ ] Build + pad-e2e + smoke
- [ ] Owner hands-on

## Decisions
- 2026-12-02, owner (card feat349-b-menu-scheme): "We talked this out in chat." No new decision record: DEC-579, DEC-581, DEC-582 and DEC-588 cover it.

## Open questions
- None open on the scheme. Row order and start row are in FEAT-351.

## Links
- BUG-293 (tow card overlaps the side menu)

## Files
- `src/gamepad.js` · `src/hud-menu.js` · `src/menu-nav.js` · `src/main.js` · `index.html` · `test/pad-e2e.mjs` · `test/cdp-smoke.mjs`

## Log
- 2026-12-01 — minted by the orchestrator from the owner's chat message and the design study. Nothing run, no pictures.
- 2026-12-02: owner answered the scheme card "We talked this out in chat."; filed with no record.
