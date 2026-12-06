---
id: FEAT-336
type: feature
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: vehicle diagnostics menu, spare tire flow, UI-STYLE.md, feedback: controller button budget
---
lane: unplaced

# FEAT-336: Spare tire in fewer presses; diagnostics menu cursor predictable

## Next steps
Owner look at the landed Systems tabs (DEC-623) on branch `land/feat-336-systems-tabs` (Vite :3917), paper and dark looks, Small and Big UI; then land. Open owner call: yellow (worn) vs orange (damaged) on paper is still a near-lightness pair at full opacity (see the 2026-12-03 Log entry), so a second step (colour or stroke) is his.

## Summary
Owner: "Changing a spare tire takes too many button clicks and when you select the tire the confirmation button is hard to navigate to because of the density of the vehicle diagnostics menu. I think we should clean up the vehicle diagnostics menu and make the cursor movement more predictable. I also think when you're applying a spare it should limit you to just choosing the four tires. You shouldn't be able to select anything else, so it's easier to get that done."

## Description
### Navigation redesign: three prototypes (DEC-612, owner 2026-12-03: "redesign this ui element to be navigable and useful. I'll choose from 3 options")

**What the window is for.** Parked, the player decides: can I keep driving on this, and what do I do about it now (swap a worn tire to another corner, fit the spare, plug, patch) or at the next shop. What serves that: the worst-first ranking with its symptom lines ("Punctures easily under 25%", "49 mph impact is fatal"), the description pane (what the damage does), the drawing (WHICH corner, for the swap and spare picks) and Swap two wheels. Looking up one named part ("it pulls left: alignment?") is the second use; for a healthy truck the window is a reference (what each part does).

**Today (main 66ce2189), measured** with a fake pad in headless Chrome (BFS over the real `menu-nav.js` steps, each path replayed; driver `wip/feat-336/nav/probe.mjs`). Damaged truck: tire FL 18 %, rear dampers 30 %, left side 35 %, engine 40 %, tire RR 42 %, front springs 55 %, front brakes 62 %, wheel FR 70 %. Shortest paths a person would have to discover; the first open starts on the front bumper.

| Goal | 1600x900 | Big UI 1280x720 |
|---|---|---|
| Read the worst part (tire FL) | 5: ◂ headlight L, ◂ front spring, ◂ left side, ▴ front brake, ◂ tire FL | 5, same |
| Read tire RL | 5: ◂ ◂ ◂ to the left side, ▾ rear brake, ◂ tire RL | 5, same |
| Swap FL with RR | 12: ◂ ◂ ◂ ▾ rear brake ▾ rear bumper ▾ BACK ▴ Swap, A, A (FL), ▾ ▾, A | 11: same to the rear bumper, ▾ Swap, then the 5 |
| Leave | 1: B | 1: B |

Hops nobody would predict (the full step tables are in `wip/feat-336/nav/probe-0.json`):
- ▾ from the drawing never reaches the list at 1600: ▾ ×8 from the bumper goes radiator, filter, engine, oil, left side, rear brake, rear bumper, BACK, then wraps to the bumper.
- The four alignment readouts are cursor stops while EMPTY (an aligned truck draws no text): the cursor vanishes onto them. ▴ from the bumper lands on the invisible alignment FL; ▴ again jumps to the list's first row on the far right (the shortest path to the worst part, 2 presses, runs through that invisible stop).
- ▸ from wheel FR lands on the THIRD list row; ▸ from wheel RR lands on Swap; ▸ from any list row goes to BACK; ◂ from the first list row goes to headlight R.
- ▾ from Swap goes back into the drawing (wheel RR) at 1600; at Big UI ▾ from the rear bumper goes to Swap.
- The open position is not fixed: an SVG shape has no `offsetParent`, so menu-nav's `sync()` never drops a highlight left on the drawing, and V reopens wherever the cursor was last left (a list row or button is dropped, so those reopen on the bumper).
- The swap picker itself is predictable (a column, ▴▾, ◂▸ stay put), but ▴ on the first corner wraps to the last action, and at Big UI it scrolls: the corners scroll away above the actions, and its pane reads "Point at a part" while the cursor is on an action.

**The three prototypes** (`?diagnav=N`, `src/damage-screen.js` only; main's behaviour is the default and untouched; they use the existing `navStep` hook, so `menu-nav.js` is unchanged). Shared by all three: the cursor OPENS on the worst part (ties broken by a fixed part order, by the % shown, so a healthy truck opens on tire FL); the ends hold (the side menu's rule, DEC-579): a press with nowhere to go leaves the cursor visibly where it is; B leaves from anywhere; A on Swap opens the picker; a one-line key hint sits left of BACK; the picker's ▴ no longer wraps; the job's own line ("Each tire and wheel moves with its wear...", the spare's condition) moves into the description pane, which today reads "Point at a part" while the cursor is on an action; at Big UI the picker takes the column's full height, so the corners and the three actions show at once with no scrolling; the picked corner reads bold; Style B, tokens, 12 px floor and the legend under the drawing on the left (DEC-598) stay; the mouse hovers parts and rows as before.

1. **One list** (`?diagnav=1`). The right column lists EVERY part: the damaged ones worst first, then a "Sound" divider and the rest in a fixed order (tires, wheels, alignment, brakes, springs, dampers, engine bay, body, lights). ▴▾ only; Swap is the row above the first part; the drawing is a pure indicator (the listed part wears the cursor ring there too). Cost: a named sound part sits below every damaged one (9 presses for tire RL on this truck, 2 on a healthy one; up to ~29); a healthy truck shows a column of 100 % rows.
2. **Round the truck** (`?diagnav=2`). The cursor lives on the drawing. ◂▸ walk a fixed clockwise ring of 24 stops (28 with bent alignments; one stop per part, an axle's pair lit together), drawn as a dashed loop with arrowheads round the truck; ▾ from any part is Swap, now under the drawing, and ▴ returns to the part you left. The worst-parts list stays as the at-a-glance summary (mouse only). Cost: ▸ means "clockwise", so on the right side it moves DOWN and on the rear it moves LEFT; the farthest part is 12 presses away; the list is not reachable by the pad.
3. **Systems** (`?diagnav=3`). Four tabs over the list: Wheels (tires, wheels, alignment), Chassis (brakes, springs, dampers), Engine (engine, oil, filter, radiator, gearbox, diff), Body (bumpers, sides, lights). Each tab's bottom edge takes its worst part's band colour, so trouble shows per system at a glance. ◂▸ change tab (landing on its first part), ▴▾ walk the parts in a fixed order; Swap heads the Wheels tab. The drawing dims every part outside the open tab. Cost: one more idea (tabs); a part in another tab costs the tab presses first; the Wheels tab is 12 rows long (alignment RR is 11 below tire FL).

| Goal (same damaged truck) | Today 1600 / Big | 1 One list 1600 / Big | 2 Round the truck 1600 / Big | 3 Systems 1600 / Big |
|---|---|---|---|---|
| Read the worst part | 5 / 5 | 0 / 0 (opens on it) | 0 / 0 | 0 / 0 |
| Read tire RL | 5 / 5 | 9 / 9 (▾ ×9) | 3 / 3 (◂ left side, ◂ wheel RL, ◂ tire RL) | 2 / 2 (▾ ▾) |
| Swap FL with RR | 12 / 11 | 6 / 6 (▴, A, A, ▾ ▾, A) | 6 / 6 (▾, A, A, ▾ ▾, A) | 6 / 6 (▴, A, A, ▾ ▾, A) |
| Leave | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 |
| A named part, in general | unpredictable | its row in the list | its ring distance from the worst part, ≤ 12 | tab distance + its row in the tab |

Pictures (damaged truck, cursor on tire RL; the swap picker open with the cursor on "rear right"; a healthy truck), all in `wip/feat-336/nav/`: `opt<N>-1600x900-part.jpg`, `opt<N>-big-1280x720-part.jpg`, `opt<N>-1600x900-swap.jpg`, `opt<N>-big-1280x720-swap.jpg`, `opt<N>-healthy-1600x900.jpg`; `opt0-*` is today. Step tables per option: `probe-<N>.json`.

**Recommendation: 3, Systems.** It is the only one where every goal stays short on a badly damaged truck AND on a healthy one, the tab colours answer "where is the trouble" before a press, and its two axes mean one thing each everywhere (◂▸ system, ▴▾ part). 1 is the simplest idea and matches the side menu, but the long list buries a named part behind the damage. 2 keeps today's look and is great for "which corner", but "▸ = clockwise" fights the D-pad on two sides of the truck.

### Built (DEC-623, 2026-12-03, `land/feat-336-systems-tabs`)
Option 3 is the only navigation; options 1 and 2, the `?diagnav` switch and the old FEAT-196 axle walk are deleted. Beyond the prototype:
- The tabs sit in their own grid row (across both columns at Big UI) and are not cursor stops (`div role="tab"`): ◂ ▸ change them, a click on a tab opens it, a click on a part of the drawing opens that part's tab. Hover shows on tabs, rows and parts; the cursor ring shows on the row and on the part in the drawing.
- Swap sits under the tabs, heading the Wheels tab (▴ from tire FL).
- The stale start is fixed at the root: menu-nav's `sync()` now drops a highlight on a hidden SVG shape (it has no offsetParent), so every open starts on the worst part, in its tab.
- Big UI (140 %, 1280x720): list rows are one line (their symptom lines read in the pane right under the list, for the cursor's part), the pane's name and % share a line, and the pane is fixed at the tallest description, so the card fits the screen and never resizes as the cursor moves.
- Parts outside the open tab dim to opacity 0.75 (was 0.3; owner note 2026-12-03).

## Tracker
- [x] Three navigation prototypes behind `?diagnav=1|2|3`, press counts measured at 1600x900 and Big UI 1280x720 (DEC-612)
- [x] Owner picks one of the three (DEC-612): Systems tabs (DEC-623)
- [x] Systems tabs are THE navigation: options 1 and 2, `?diagnav` and the FEAT-196 axle walk deleted; stale start fixed in menu-nav's `sync()`; pad-e2e walks the tabs
- [x] Parts outside the open tab dimmed less (owner note 2026-12-03): opacity 0.3 to 0.75
- [x] Applying a spare: only the four tires are selectable
- [x] Fewer presses from "use spare" to done (count before/after)
- [x] Cursor movement in the diagnostics menu is predictable (pad e2e)
- [ ] Owner look

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-29 — 43497ca8: in pick mode menu-nav reaches only `.ds-pick` buttons; the confirm is data-primary (wake lands on it when a target is preset; after a pick the highlight jumps to it). Presses after the card opens: pick + confirm = 2 (before: walk the dense pictogram to the side column, then pick, then walk to confirm). tut-gate green (source checks); pad-e2e/cursor predictability and look not run.
- 2026-12-02 d3d4adba (land/feat-336-281-checks): test/pad-e2e.mjs now walks the diagnostics cursor in all four D-pad directions (cursor moves, description pane follows, screen stays open) and the swap-two-wheels picker at Small UI and Big UI 1280x720: D-pad to Swap, A opens, pick FL, walk to each of the three action buttons, assert each is fully inside the scrolling picker, A runs each (screen closes), B leaves the picker. All pass; no fault found in damage-screen.js. Observation (not changed, the nearest-item rule lives in menu-nav.js): at Small UI, D-pad DOWN from the drawing cycles the drawing and the Back button and never reaches the list or Swap; right out of the drawing's row, then down, does. At Big UI down reaches Swap directly. Owner call whether down should reach the right column at Small.
- 2026-12-03 (DEC-612) proto/feat-336-diag-nav: three navigation prototypes behind `?diagnav=1|2|3` in `src/damage-screen.js` only (the existing `navStep` hook; menu-nav.js untouched). Measured with `wip/feat-336/nav/probe.mjs` (fake pad, BFS over the real steps, each path replayed): table in the Description; pictures and step tables in `wip/feat-336/nav/`. Switch absent = main's behaviour. Not verified: a real controller.
- 2026-12-03 (DEC-623) land/feat-336-systems-tabs: Systems tabs made the navigation, the rest deleted (see Built). Pad presses (worst / tire RL / swap FL-RR / leave) 0 / 2 / 6 / 1 on a damaged and a healthy truck, 1600x900 and Big UI 1280x720 (`wip/feat-336/final/probe.mjs`, BFS then replayed on the fake pad). Fit: nothing outside or clipped, card on screen, all tabs + picker, paper and dark. Owner note (dimming): `.ds-part.ds-off` opacity 0.3 to 0.75, picked from shots at 0.3 / 0.6 / 0.75 / 0.9. Paper worn #A8862A and damaged #B5622A are 2.92:1 and 3.75:1 on paper #F4ECD6 but only 1.29:1 against each other (hue, not lightness, tells them apart), so thin strokes stay the hard case. Gates: affected + tut-gate green, pad-e2e ALL OK, full cdp-smoke PASS 48 steps. Not verified: a real controller.
