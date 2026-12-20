---
id: FEAT-403
type: feature
status: open
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "This ties into tutorial work ... I think this will fall out as we restructure the tutorial ... Added to the tutorial rework debt ... tut burden"
relates: FEAT-184, FEAT-229, FEAT-395, FEAT-396, FEAT-400, FEAT-404, FEAT-416, DEC-713
---
lane: A (tutorial lane), Sonnet text; folds into the FEAT-184/229 restructure

# FEAT-403: Tutorial rework debt: the playtest rows the owner tagged for the restructure

## Next steps
Re-planned by lane t403 (2026-12-19) to the owner's answers in the deep dive (DEC-775..783). Order is the owner's: get the
player driving first, deliver information during play, pause only at objectives and natural stops. One lane agent per
slice. After the last slice the orchestrator re-runs a playtest capture (FEAT-404's next step).

1. **Loading-screen hints** (FEAT-395 row, DEC-746). DONE (ts1, on main).
2. **The first drive** (DEC-775). BUILT on `land/feat-403-rework` (lane t403): the firing, the play / skip card (DEC-147), then
   no card: the key's System prompt (#ignition-hint, held up while the engine is off), the pedals' prompt once it runs
   (#drive-hint, [DEFAULT] words), and 40 m from the joint (TUT_PARAMS.callM [DEFAULT]) Billy is on the phone to mom: a
   `live: true` call (src/dialogue.js: holds neither the sim nor the keys, turns itself after liveS = 1 s + 3 words/s,
   3 s floor [DEFAULT], on _playedS so a pause stops it). Her greeting is gone (he just told her); "he what", "come by the
   house", the map; `answered` (no ring), ends on a live <click>. 'tut-drive' and the key card retired. Gate: tut-gate.mjs
   §6. Waits on: the smoke's opening and pad steps (rewritten, BROWSER JOB).
3. **Gas stop first, Mom's gas money with her call** (DEC-776, DEC-777). The station is the first stop (on the way to her
   house): her gas call (tut-gas) plays live on the drive there, and `TUT_PARAMS.gasCash` ($3) goes into the wallet while
   she talks; her door then gives only the peanut money. The $3 fill-up (DEC-719) and fuel-off (DEC-151) stand. Files:
   src/main.js (_momCash, _planEvePump, _dayStop, the stop order), data/dialogue.js (tut-gas wording to the new place:
   owner's words). Gate: tutorial-seed.mjs (`--only`, heavy: the legs change), tut-gate.mjs. Owner: the snack stop's place
   (Decisions, conflict 3) before this starts.
4. **Information on the move** (owner's direction; see Open questions A). The cards that play while driving become live
   cards; a held card is kept only where the truck is stopped at an objective or a natural stop. Waits on proposal A.
5. **The job lesson before the clock** (DEC-780, DEC-779). Her job is a POI job: it stages inside the 25 m start circle
   round her marker (src/mission.js START_ZONE_R) and its clock starts only when the truck leaves it, so the circle IS the
   first-metres trigger the owner asked about. Build: tut-abandon, tut-details and the rank hint play inside the circle
   (staging), before the clock starts; the job pays its real rate (TUT_JOB.pay); economy start cash $20; the last
   cash-giver tops every run up to $20 (who: Decisions, conflict 4). Gate: offer-board.mjs, hints.mjs, run-lifecycle.
6. **Time skips run fast** (DEC-778). Each TUT_STAMPS lift runs the clock at a fast rate up to its hour instead of jumping;
   no card mentions it. Files: src/main.js (_stampClock). Gate: tutorial-seed.mjs (`--only`), tut-gate.mjs.
7. **The pump lesson says one thing** (FEAT-404 row 3, old slice 6, unchanged): pd-hint states the $3 rule; Esc at the
   tutorial pump does nothing (DEC-443). Owner: approve the hint line ([DEFAULT] draft, System voice).
8. **Cards clear of what they teach** (FEAT-404 row 5, old slice 3, unchanged). BROWSER JOB: screenshots at 100 % / 160 %.
9. **The flat is swapped from the condition screen** (DEC-781). tut-damage unlocks and rings the "Swap it on" row; the
   Esc → Tab inventory step (tut-diagback, DEC-422's route) goes. Files: data/dialogue.js, src/main.js. Gate: tut-gate.mjs.
10. **Every page gets a mention** (DEC-782). List which strip pages (V, Tab, hold B, Z, X, N, J) the tutorial names; for
    each one it does not, a mention in an existing card (owner's words); drop the first-time hints (data/hints.js) for the
    pages the tutorial teaches. No key labels (the old slice 8 is dropped). Gate: hints.mjs, tut-gate.mjs.
11. **The second act** (DEC-783, FEAT-396): Katie's card in tut-katie, Larry's in LARRY_CALL and RUN_INTRO. Needs the
    owner's two lines, or his answer to proposal B (Larry alone + optional goals), which would replace this slice.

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
- [ ] The first drive: no card before the first control, Mom's call live while driving (slice 2; built, smoke pending)
- [ ] Fuel lamp answered at once: the gas stop first, her gas money with her call (slice 3)
- [ ] Information delivered on the move, held cards only at stops (slice 4)
- [ ] Job lessons inside the start circle before the clock; real pay; every run starts on $20 (slice 5)
- [ ] Time skips run fast, unmentioned (slice 6)
- [ ] FEAT-404's five rows (slices 2, 5, 7, 8, 9)
- [ ] Every strip page mentioned in the tutorial, no key labels (slice 10)
- [x] FEAT-395: loading-screen hints replace the loading note (slice 1)
- [ ] FEAT-396: second act (slice 11)

## Decisions
The owner's answers are DEC-775 (first drive), DEC-776 (gas stop before Larry's), DEC-777 (her gas money with her call;
supersedes DEC-306), DEC-778 (fast time skips), DEC-779 ($20 start, last giver tops up; supersedes DEC-721), DEC-780 (job
clock on the first drive), DEC-781 (flat from the condition screen), DEC-782 (every page mentioned, no labels), DEC-783
(second act placed as planned). His floated ideas are proposals (Open questions), not records.

Conflicts between standing records and the answers, open for the owner (lane t403, not resolved):
1. DEC-147 (the intro ends on a play / skip card) vs DEC-775's "a your fired card - then immediately prompt to start the
   truck". Built: the card is kept between the firing and the prompt.
2. DEC-348 (the firing is Katie's call wrapping up, then the boss: two cards) vs "a your fired card". Built: both kept.
3. DEC-345 / DEC-355 / DEC-323 / DEC-363 (Katie's call at Larry's sends you to the station for the peanuts; the pumps shut
   for the snack, then the pump; Mom's gas call at that station) vs DEC-776 (the gas stop before Larry's). Where does the
   snack go: the same station after Larry's with the pumps shut (rec.), or bought at the early gas stop?
4. DEC-436 / DEC-150 (the last paycheck is a fixed $10.00 count-up, and the last cash a played run gets) and DEC-713 (Mom
   gives the difference) vs DEC-779 ("whichever character gives you cash last" tops up to $20). Rec.: Mom's breakfast
   top-up brings a played run to $10, then the fixed $10 paycheck: $20 for every run, the count-up unchanged.
5. DEC-692 (first-time hints when a feature first matters) vs DEC-782 (no hints for pages the tutorial teaches). DEC-782
   records the owner's newer word (DEC-124: the newest tutorial note wins); listed so the hints owner sees it.

## Open questions
All on the owner's page as deep dive .planning/dives/FEAT-403-round-2.html (conflicts 1-5 in Decisions, A, B, the slice-2 defaults).
Two of the owner's ideas from the dive, as ONE proposal (lane t403, 2026-12-19), each with a recommendation:

**A. Dialogue while driving** ("consider if we should or should not require a button press to skip dialogue ... a player
doesn't end up arriving at the destination without having read all the dialogue ... poor taste to require a player to
read something while driving"). Recommendation: no press is ever required. A live card turns on its own reading time
(built: 1 s + 3 words a second, 3 s floor, paused with the game), and an optional press turns it early for a fast reader
(pad B / keyboard Enter, which drives nothing). Arrival is protected two ways: (1) a call starts early in its leg (Mom's
~19 s call ends ~300 m after the joint on a ~4 min drive), and (2) a stop's own cards queue behind a call still playing,
so nobody reaches a lesson mid-call (already true: _pumpTut waits for no card). A leg too short for its lines moves them
to the stop as a held card, never squeezes them.

**B. Larry as the only item recommender, plus optional goals** ("making Larry the only recommender of items and really
condensing down his dialogue to be a couple lines ... optional tasks "Buy something to eat" "Get better camping gear" "Get
better tires" And "Upgrade the truck"" under the main goal). Recommendation: yes to both. Larry's call says it in one or
two lines (tires, truck upgrades, food, camping gear: the owner's words), Katie's camp-gear line (slice 11) is dropped,
and the goal line (DEC-750) shows the four as quiet optional lines under "get 6 good deeds", each ticked off when done,
never a popup (so DEC-442's no-tips rule holds). This replaces slice 11; the goal list is its own small UI slice.

## Links
- .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)
- .planning/dives/FEAT-403-tutorial-rework.html (the owner's calls for this plan)
- .planning/dives/FEAT-403-round-2.html (round 2: the five conflicts, proposals A and B, the slice-2 defaults)

## Files
data/dialogue.js · data/tutorial.js · data/hints.js · src/main.js (_eveningBeats, TUT_STAMPS, _momCash, pd-hint,
LOAD_HINT_STORY) · src/dialogue.js · src/dialogue-view.js · src/hints.js · src/hud-menu.js · index.html

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 tp1217: plan written (9 slices in Next steps) + deep dive FEAT-403-tutorial-rework (9 calls). Planning only.
- 2026-12-17 ts1: slice 1 built: LOAD_HINT_STORY deleted; loading screen shows a random non-anchored data/hints.js line (device-aware, never the same twice running); hints.mjs checks it. 16 gates green.
- 2026-12-19 t403: dive answers recorded (DEC-775..783; DEC-306, DEC-721 superseded); plan re-ordered (11 slices); slice 2 built on land/feat-403-rework (live cards, the first drive); smoke opening + pad steps rewritten, not run (browser job). Proposal A/B in Open questions.
