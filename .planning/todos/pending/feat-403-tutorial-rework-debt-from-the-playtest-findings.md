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
Plan written (lane tp1217, 2026-12-17): nine slices below, one lane agent each, in this order. Owner: the deep dive
`.planning/dives/FEAT-403-tutorial-rework.html` (9 calls). Slices 1 and 3 need none of them and can start now.
After the last slice the orchestrator re-runs a playtest capture (FEAT-404's next step).

1. **Loading-screen hints** (FEAT-395 row, DEC-746). Delete `LOAD_HINT_STORY` (src/main.js) and show a line from
   data/hints.js on the loading screen, device-aware, a different one each load. No new words. Rows for FEAT-409 (rate
   arrows, Camp Vibe) wait on FEAT-409. Files: src/main.js, src/hints.js. Gate: hints.mjs (+ a check that the note
   string is gone). Owner: none.
2. **Live cards + the first drive** (FEAT-404 row 4; also FEAT-403 row 2 if dive `fuel-lamp` = a). A `live: true` card
   in src/dialogue.js: never holds the sim, moves on by itself after a reading time ([DEFAULT] ~1 s per 12 words, 3 s
   floor) or on the advance key, drawn bottom-middle (DEC-695); phone framing unchanged (DEC-354). Mom's call splits:
   ring, greeting and key card before the first control; the rest plays live once the engine runs. FEAT-396's beats
   reuse the flag. Files: src/dialogue.js, src/dialogue-view.js, data/dialogue.js (MOM_CALL, tut-drive), src/main.js
   (_tut), index.html. Gate: a new pure-node check in test/ (a live card does not hold, it advances on time) +
   tut-gate.mjs; BROWSER JOB: cdp-smoke tutorial walk. Owner: dive `live-split`, `fuel-lamp` (the line).
3. **Cards clear of what they teach** (FEAT-404 row 5). After FEAT-416's capture recheck. One placement rule in
   src/dialogue-view.js: a card with `hi` targets, or over an open screen (condition, offer, camp, pump), docks to the
   side or edge away from those rects; the camp card and Katie's card never stack. Gate: a pure-node placement check
   (rects in, side out); BROWSER JOB: a screenshot set at 100 % and 160 % under wip/FEAT-403/. Owner: a look only.
4. **The job lesson before the score** (FEAT-404 row 1, FEAT-403 row 3). The tutorial job's clock holds while a
   tutorial card is up (or starts on the first metre: dive `job-clock`); at accept the `rank` hint shows by the tape,
   then tut-abandon and tut-details, then the clock runs. TUT_JOB.pay per dive `first-tip`; the top-up to $15
   (DEC-721) is unchanged. Files: src/main.js (or the src/mission.js tick), data/tutorial.js. Gate: offer-board.mjs,
   hints.mjs, a new check (the clock stands still while a card is up on a noFail job). Owner: `job-clock`, `first-tip`.
5. **Mom's money and the clock** (FEAT-403 row 1). Per dive `moms-money` (rec: the peanut money at her door, the $3 gas
   money with her gas call after Larry's) and `clock-jumps` (rec: drop TUT_STAMPS pack/larry/snack/pump/camp; keep
   home 17, bed and joint). Files: src/main.js (_momCash, TUT_STAMPS, the addSpot line in _eveningBeats),
   data/dialogue.js if a line changes. Gate: tutorial-seed.mjs (heavy, `--only`), tut-gate.mjs; BROWSER JOB: cdp-smoke
   walk. Owner: `moms-money`, `clock-jumps`.
6. **The pump lesson says one thing** (FEAT-404 row 3). The tutorial pump's hint (pd-hint, `_momMakesYouFill`) states
   the $3 rule and reads the sale against $3.00; Esc at the tutorial pump does nothing (DEC-443) instead of opening
   pause over it. Files: src/main.js. Gate: tut-gate.mjs; BROWSER JOB: cdp-smoke walk. Owner: approve the hint line
   (System voice, button-forward per DEC-704; the agent drafts it as [DEFAULT]).
7. **The flat shows its fix** (FEAT-404 row 2). Per dive `flat-fix` (rec: unlock and ring the condition screen's
   "Swap it on" row; tut-damage's allow/hi change and the Esc → Tab step goes). Needs slice 3. Files: data/dialogue.js
   (tut-damage), src/main.js. Gate: tut-gate.mjs; BROWSER JOB: cdp-smoke walk. Owner: `flat-fix` (+ a line if b).
8. **Key strip labels** (FEAT-403 row 4). Per dive `key-labels` (rec: a one-word label beside each key, always).
   Files: index.html, src/hud-menu.js. Gate: none pure-node; BROWSER JOB: a screenshot. Owner: `key-labels`, then a look.
9. **The second act lines** (FEAT-396 row). Katie: one card in `tut-katie`; Larry: one card in LARRY_CALL and the
   same card in RUN_INTRO. Data only; the words are the owner's. Files: data/dialogue.js. Gate: tut-gate.mjs.
   Owner: `second-act` (placement + both lines).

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
- [ ] Mom says where the $5 comes from, and the clock jump is explained or removed (slice 5)
- [ ] Fuel lamp / low tank is spoken to before the 14-minute silence (slice 2)
- [ ] First job pays something the player can see (pay and tip not both nil) (slice 4)
- [ ] Key strip keys introduced (V, X, hold B at least) or labelled (slice 8)
- [ ] FEAT-404's five rows (slices 2, 3, 4, 6, 7)
- [ ] FEAT-395: loading-screen hints replace the loading note (slice 1)
- [ ] FEAT-396: second act, Katie's camping supplies and Larry's truck upgrades (slice 9)
- [ ] Owner answered the deep dive FEAT-403-tutorial-rework

## Decisions
Conflicts the plan's recommendations raise with standing records (flagged for the owner, not resolved; each one is a
question in the dive):
- DEC-306 (Mom does not mention the gas money): dive `moms-money` (a) and (b) both have her speak of it.
- DEC-720 (the job's timer keeps running while parked): slice 4 holds the tutorial job's clock while a card is up,
  parked at her door. Tutorial-only.
- DEC-422 ("force them out of the diagnostics menu and into the inventory"): dive `flat-fix` (a) swaps from the
  condition screen instead.
- DEC-151 (fuel disabled in the tutorial): only dive `fuel-lamp` (b) would turn burn on. Not recommended.
- DEC-304 (the day's order): only dive `fuel-lamp` (c) would move the gas stop. Not recommended.
- DEC-442 (no tutorial tips in the actual game): slice 9's Larry line plays after the tutorial; it must stay a story
  line (DEC-692/695 beats), never an instruction. Slice 1 is the owner's own later ruling (DEC-746), so no conflict.
- No conflict: DEC-359 (`until` cards do not freeze) and DEC-695 (beats autoplay or skip while driving) are what the
  live card builds; DEC-354's phone framing is kept; DEC-713/721 leave the run's starting money unchanged.

## Open questions
All in the deep dive (.planning/dives/FEAT-403-tutorial-rework.html): live-split, fuel-lamp, moms-money, clock-jumps,
first-tip, job-clock, flat-fix, key-labels, second-act.

## Links
- .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)
- .planning/dives/FEAT-403-tutorial-rework.html (the owner's calls for this plan)

## Files
data/dialogue.js · data/tutorial.js · data/hints.js · src/main.js (_eveningBeats, TUT_STAMPS, _momCash, pd-hint,
LOAD_HINT_STORY) · src/dialogue.js · src/dialogue-view.js · src/hints.js · src/hud-menu.js · index.html

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17 tp1217: plan written (9 slices in Next steps) + deep dive FEAT-403-tutorial-rework (9 calls). Planning only.
- 2026-12-17 ts1: slice 1 built: LOAD_HINT_STORY deleted; loading screen shows a random non-anchored data/hints.js line (device-aware, never the same twice running); hints.mjs checks it. 16 gates green.
