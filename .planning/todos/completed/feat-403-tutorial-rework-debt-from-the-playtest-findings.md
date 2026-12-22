---
id: FEAT-403
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "This ties into tutorial work ... I think this will fall out as we restructure the tutorial ... Added to the tutorial rework debt ... tut burden"
relates: FEAT-184, FEAT-229, FEAT-395, FEAT-396, FEAT-400, FEAT-404, FEAT-416, DEC-713
---
lane: A (tutorial lane), Sonnet text; folds into the FEAT-184/229 restructure

# FEAT-403: Tutorial rework debt: the playtest rows the owner tagged for the restructure

## Next steps
Re-planned by lane t403 (2026-12-19) to the owner's answers (DEC-775..783), then round 2 (DEC-799..805, 2026-12-20). Order
is the owner's: get the player driving first, deliver information during play, pause only at objectives and natural stops.
Everything below is on `land/feat-403-rework` (lane t403) unless marked DONE. **Next: the orchestrator's browser jobs**
(cdp-smoke full run + pad-e2e; neither has run on this branch), then slice 8 (screenshots). Slice 12 (the goals list) is built on `land/feat-403-goals`, smoke pending.

1. **Loading-screen hints** (DEC-746). DONE (ts1, on main).
2. **The first drive** (DEC-775, DEC-799, DEC-800). BUILT. The firing is the manager's line alone (DEC-800: Katie speaks
   in the tutorial only; her wrap-up card is retired), then the play / skip card (DEC-799), then no card: the key's prompt
   (#ignition-hint), the pedals' prompt (#drive-hint, [DEFAULT] words), and 40 m out (TUT_PARAMS.callM [DEFAULT]) Billy's
   live call to mom (MOM_CALL). Live cards (src/dialogue.js): hold neither sim nor keys, turn after liveS = 1 s + 3 words/s,
   3 s floor, on the played-time clock. Gate: tut-gate §6.
3. **Gas stop first** (DEC-776, DEC-777, DEC-801). BUILT. The station nearest the joint is the first stop; her gas call
   (tut-gas, live) plays on the drive there and its second card puts the $3 in; her door gives only the peanut money. The
   snack stays at Katie's station after Larry's with its pumps shut (DEC-801). _gasShop / _dayStop 'pump' / _pumpsShut.
   Gate: tutorial-seed.mjs (the legs), tut-gate.
4. **Information on the move** (DEC-804). BUILT. The night drive's advice and the hunt's vibe cards are live; Enter (the
   pad's B, sent as Enter by gamepad.js over a live card) turns one early, every other key drives on; the early pump stays
   shut until her $3 card. Gate: tut-gate.
5. **The job lesson before the clock; the cash** (DEC-780, DEC-802). BUILT. Already true: tut-abandon plays on accept and
   the rank is in tut-joboffer, both before the clock (her job stages inside START_ZONE_R 25 m; the clock starts on leaving
   it). tut-details stays a running-job card: it teaches bringing the folded details back, and they only fold when the
   circle is left. Cash: TUT_TOPUP $10 (Mom at breakfast), then the fixed $10 paycheck: $20 every run; a skip starts on the
   same. Her job pays TUT_JOB.base $1 + a $1 (D) .. $5 (S) tip, so no rank reads a zero tip. Gate: offer-board, tut-gate.
6. **Time skips run fast** (DEC-778). BUILT. _stampClock sets a target; _stampRun runs the clock up at
   TUT_PARAMS.skipHPerS = 2 game h a real second ([DEFAULT]) through DaySystem.update (energy drains as hours do).
7. **The pump lesson says one thing** (FEAT-404 row 3). BUILT. pd-hint: "mom's $3 of gas · hold F till the sale reads
   $3.00" ([DEFAULT], System voice); Esc at mom's pump does nothing while she makes you fill.
8. **Cards clear of what they teach** (FEAT-404 row 5). NOT BUILT: needs screenshots at 100 % / 160 % (browser job).
9. **The flat from the condition screen** (DEC-781). BUILT. The condition screen has its own "Fit the spare" (Wheels
   tab, while a mounted spare is carried; the item's own use, so the flat-spare trap is unchanged). tut-damage is one card:
   ring the flat corner and the button, then the corner. The Esc → Tab inventory step (DEC-422's route) is gone.
10. **Every page named, no repeated hints** (DEC-782, DEC-803). BUILT. Strip pages: Job details (N), Truck (V), Inventory
    (Tab, now named in tut-breakfast since slice 9 removed it), Camp (Z), Tow (X), abandon (J), and the map (M; the pad's
    ◂ Back added to MOM_CALL). Hints dropped for every player: vibe, rank, padMap, padDrive, holdB, advance, and with them
    the `taught` mechanism (hintsTaught). Kept: hints for what the tutorial does not teach (due, rate, camp, quick, ...).
11. **The second act** (DEC-805, replaces DEC-783's placement). BUILT (words [DEFAULT]). One voice per purpose: Katie =
    the camp and the deeds, Larry = work and what money buys. Played run: Katie in person (tut-katie, unchanged), Larry's
    call after the paycheck (LARRY_CALL, now map + paper route + "something to eat, better camping gear, better tires,
    upgrades for the truck"). Skip and no-opening runs: RUN_INTRO = Katie's short call (camp, deeds) then the same
    LARRY_CALL, after the manager's check — so the firing still opens every run (DEC-800) and Katie is not before it (the
    owner was "not crazy about" that). _frame now rings and hangs up each caller. Gate: tut-gate.
12. **The optional goals** (DEC-805). DONE (on main c0125493, smoke + pad green). Under the run readout,
    while the deed beat is the goal and the tutorial is over, four dim lines (main.js GOALS / _goalsHtml): "buy something to
    eat", "get better camping gear", "get better tires", "upgrade the truck"; a done one reads ✓ and struck, never a popup.
    Ticks: service.js goalOf() classifies each cart line at queue, checkout() hands each paid line's goal to the `goal` dep,
    which sets runEconomy.goals (saved with the run; reset by EconomySystem.start). Gate: service.mjs; smoke: the store step.
## Summary
One home for the findings the owner tagged as tutorial burden, so they are not separate tickets, and the build plan
that also carries FEAT-404's five rows, FEAT-395's loading-screen hints and FEAT-396's second act. Each slice is one
lane agent; the owner's calls are in one deep dive.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets).

Rows:
1. [moms-five-dollars] The wallet goes $0 to $5 at Mom's with no line, and the clock jumps 7 am to 8 am. Owner: "Mom should explain she's topping you off after you get back from Larry's issue." FEAT-395 already tracks her top-up (DEC-713); this row is the spoken line, and the clock jump.
2. [fuel-lamp] Needle on E with the lamp lit for 14 min before Mom says "plumb outta gas" (14:58, after the shop). Owner: "I think this will fall out as we restructure the tutorial but yeah I guess this is a problem."
3. [first-job-tip] The tutorial job reads Base pay $1.00 / Speed tip $0.00 / off the books after a D: the first thing earned is nothing. Owner: "Added to the tutorial rework debt."
4. [key-strip] The side strip of keys (V, Tab, hold B, Z, X, N, J) is never introduced; V, X and hold B are not taught in the first hour. Owner: "tut burden". The how-to page (FEAT-395) may carry part of it.

### Where each row comes from in the code (main @ 7861a653)
- $5: `_momCash()` = the peanuts' shelf price (rounded up, $2 today) + `TUT_PARAMS.gasCash` ($3), topped up from the
  hand-over on (`_eveningBeats`, the `addSpot` line). The 08:00 jump: `TUT_STAMPS.pack`.
- Lamp: `_planEvePump` sets the tank to `TUT_PARAMS.lowTankFrac` (0.125) at the start; burn is off (DEC-151).
- $0 tip: `TUT_JOB.pay` D:1 is the base, the rest is the tip (data/tutorial.js).
- Rank late: the `rank` hint fires when the tape first shows (src/run-hud.js); tut-details is an `until` card, so the
  job clock runs under it (DEC-359: such cards do not freeze).
- Pump: pd-hint's tutorial line still says "fill it up … till the money's gone" (wording from before DEC-719).
- Flat: tut-damage locks the condition screen's swap and sends you through the inventory (DEC-422).

## Tracker
- [x] Owner answered the deep dive FEAT-403-tutorial-rework (DEC-775..783)
- [x] Owner answered round 2, FEAT-403-round-2 (DEC-799..805)
- [x] FEAT-395: loading-screen hints replace the loading note (slice 1)
- [ ] The first drive: no card before the first control, Mom's call live while driving (slice 2; built, smoke pending)
- [ ] Fuel lamp answered at once: the gas stop first, her gas money with her call (slice 3; built, smoke pending)
- [ ] Information delivered on the move, held cards only at stops (slice 4; built, smoke pending)
- [ ] Job lessons before the clock; real pay; every run starts on $20 (slice 5; built, smoke pending)
- [ ] Time skips run fast, unmentioned (slice 6; built, smoke pending)
- [ ] FEAT-404's five rows (slices 2, 5, 7, 9 built; 8 needs screenshots)
- [ ] Every strip page mentioned in the tutorial, no repeated hints (slice 10; built)
- [ ] FEAT-396 / DEC-805: Katie's and Larry's purposes (slice 11; built) and the optional goals (slice 12; built, smoke pending)

## Decisions
Round 1: DEC-775 (first drive), DEC-776 (gas stop before Larry's), DEC-777 (her gas money with her call; supersedes
DEC-306), DEC-778 (fast time skips), DEC-779 ($20 start; superseded by DEC-802), DEC-780 (job clock on the first drive),
DEC-781 (flat from the condition screen), DEC-782 (every page mentioned, no labels), DEC-783 (second act; superseded by
DEC-805).
Round 2 resolves the five conflicts and both proposals: DEC-799 (keep the play / skip card), DEC-800 (every run opens on
the manager's line; Katie's dialogue in the tutorial only), DEC-801 (the snack after Larry's, pumps shut), DEC-802 (Mom
tops up to $10, then the $10 paycheck; supersedes DEC-779), DEC-803 (no hint for what the tutorial teaches, for every
player), DEC-804 (live cards turn themselves, an optional press turns them early; the slice-2 defaults approved), DEC-805
(Larry recommends, Katie points at the camp, four optional goals; supersedes DEC-783).

Slice 12's open choices, taken by lane t403c (the simplest that satisfies DEC-805):
- "Better" = a part whose family is not 'oem' or 'old' (data/parts.js), fitted: bought onto the truck or fitted from the
  inventory (exchange). A tire ticks "better tires", any other part "upgrade the truck". A part only carried, a repair, or a
  like-for-like replacement ticks nothing. Food = an item of kind 'food' (carried or eaten at the counter); camping gear = any
  item of kind 'camp'.
- The tutorial's own purchases (the peanuts, mom's tire) tick nothing, and the list stays hidden until the tutorial is over
  (`_tutDrive()`): Larry's call is what names the four.
- The list sits at the foot of the run readout (after the clock), not between the goal line and the clock, so DEC-629's
  line order stands.

## Open questions
For the owner, from lane t403's round-2 build (none blocks the next slice; each has a built default):
1. **The words marked [DEFAULT]**: KATIE_CALL and LARRY_CALL (data/dialogue.js, condensed from his own DEC-236 / tut-katie
   lines; the camp left Larry's call), the pump line, the "Fit the spare" button and its card's second sentence, the
   breakfast card's inventory key, #drive-hint. tut-gas lost "You're right there, honey. Back out of that spot," (the
   station is no longer the spot she means).
2. **The skip's two calls** (DEC-805): built as Katie's call then Larry's, after the manager's check. The other reading
   of his note (Katie's call before the firing) he was "not crazy about", so it is not built.
3. **The pad's side menu over a live card**: B over a live card turns the card (DEC-804), so the B-hold menu waits for
   the card to turn (a few seconds). Acceptable, or should a hold still open the menu?
4. **tut-details** stays on the running job (see slice 5): the details only fold away once the circle is left, so
   "bring them back" cannot be taught before. Fine as is?
5. **Slice 12's three readings** (Decisions above): "better" = not stock family; nothing ticks in the tutorial; the list at
   the readout's foot, under the clock. Recommendation: keep all three; if he wants the list straight under "get 6 good
   deeds" (above the clock), it is a CSS row move.

## Links
- .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)
- .planning/dives/FEAT-403-tutorial-rework.html (the owner's calls for this plan)
- .planning/dives/FEAT-403-round-2.html (round 2: the five conflicts, proposals A and B, the slice-2 defaults)

## Files
data/dialogue.js · data/tutorial.js · data/hints.js · src/main.js (_eveningBeats, TUT_STAMPS, _momCash, pd-hint,
LOAD_HINT_STORY, _stampRun, _frame) · src/dialogue.js · src/dialogue-view.js · src/hints.js · src/hud-menu.js · src/damage-screen.js · src/gamepad.js · src/run-hud.js · src/service.js (goalOf) · src/economy.js (runEconomy.goals) · index.html · test/tut-gate.mjs · test/tutorial-seed.mjs · test/service.mjs · test/cdp-smoke.mjs

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 tp1217: plan written (9 slices in Next steps) + deep dive FEAT-403-tutorial-rework (9 calls). Planning only.
- 2026-12-17 ts1: slice 1 built: LOAD_HINT_STORY deleted; loading screen shows a random non-anchored data/hints.js line (device-aware, never the same twice running); hints.mjs checks it. 16 gates green.
- 2026-12-19 t403: dive answers recorded (DEC-775..783; DEC-306, DEC-721 superseded); plan re-ordered (11 slices); slice 2 built on land/feat-403-rework (live cards, the first drive); smoke opening + pad steps rewritten, not run (browser job). Proposal A/B in Open questions.
- 2026-12-20 t403: round-2 answers recorded (DEC-799..805; DEC-779, DEC-783 superseded). Built slices 3, 4, 5, 6, 7, 9, 10, 11 on land/feat-403-rework; slice 8 (screenshots) and slice 12 (the goals list, designed above) remain. cdp-smoke rewritten to the new flow, not run (browser job).
- 2026-12-20 t403c: slice 12 built on land/feat-403-goals (goalOf + checkout ticks in runEconomy.goals, HUD list); service.mjs
  covers the classifier and checkout-only ticks; smoke store step checks the camp tick + the four lines (browser job, not run).
- 2026-12-21 — closed under ship mode (DEC-810): slices built and on main (c0125493 slice 12, c1d35c70 slice 8); the owner's look is post-alpha feedback.
