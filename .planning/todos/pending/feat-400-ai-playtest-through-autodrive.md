---
id: FEAT-400
type: feature
status: open
severity: major
opened: 2026-12-13
source: owner, 2026-12-13 — "i would like for a fresh fable agent to "experience the game through the autodrive". I'd like to get as close as possible to having the AI play test it. They should have no preconceptions other than it's a game that has a truck driving around on the store page. Also give me the perspective of a racing game fan and a sim game fan and a GTA fan. Open world games, perhaps. I want to know where the major blind spots in the player experience are feel free to build on this idea as well maybe scheme up what would be the most valuable analysis that could be provided from a generic agent"
relates: FEAT-393, FEAT-390, test/autoplay.mjs, FEAT-399
---

# FEAT-400: AI playtest: fresh agents experience the first hour through autodrive

## Next steps
- Orchestrator: the 5 min smoke capture on the Mac (`node test/autoplay.mjs --playtest --minutes=5 --fake-audio`, from the
  CarGame-autoplay worktree); read wip/playtest/<stamp>/timeline.jsonl for stuck spans and hiddenKnowledge lines, then the lane fixes
  what the walk could not drive. The harness is built (land/feat-390-autoplay), unrun.
- Owner's word on the push (they chose the Windows PC for the capture, 2026-12-13), then the PC runs one first-hour capture.
- Then the persona agents (fresh, model fable) read only the capture package, and one synthesis agent ranks the blind spots.

## Summary
Get as close as possible to an AI playtest: a capture of a new player's first hour (title screen, tutorial, free roam with
jobs, fuel, food, camping) through the game's own UI, read by fresh agents with no knowledge of the project beyond "a game
with a truck driving around".

## Description
### The capture (the harness plays like a new player)
- From the title screen: New game, the whole tutorial, then about 35 to 40 min of free roam with --needs --jobs. That is about 60 min in all.
- **Prompt-following only.** At each step the harness acts on what the screen says: the visible prompt, card or hint. Where it
  needs knowledge that is not on screen to go on (a hotkey never shown, a place never pointed at), it does the thing anyway and
  logs a `hiddenKnowledge` event naming what it had to know. Those events are findings in their own right.
- **Package:** wip/playtest/<run>/
  - frames/NNNN.jpg: 960 px wide, one every 15 s, plus one at every card, dialogue line, menu, prompt, toast, damage event
    and load screen.
  - timeline.jsonl, one line per frame or event: game time and real time; the frame; the player's input as a person would put
    it ("held B, picked Camp"); every on-screen string visible (HUD, cards, hints, dialogue, toasts); the sounds that played,
    by name (the readers cannot hear); speed and the driver's state; load and wait spans.
  - store.md: one line, "A game where you drive a truck around." Nothing else about the project.
  - The run log (src/run-log.js) and the autoplay summary, held back from the personas and given only to the synthesis agent.
- The readers watch someone else play: they judge clarity, pacing and promise, not handling feel or audio. The report must say so.

### The readers (fresh agents, model fable, nothing but the package)
1. A blank player: only the store line.
2. A racing-game fan (Forza Horizon, Gran Turismo).
3. A driving-sim fan (BeamNG.drive, Euro Truck Simulator, My Summer Car).
4. An open-world fan (GTA, Red Dead, Far Cry).
Each one writes:
- a minute-by-minute journal with frame references;
- interest from 1 to 10 at 1, 5, 15, 30 and 60 min;
- "what is this game about, and what am I meant to do" at 5 min and again at 60;
- a confusion log, each entry with its frame;
- delight moments;
- dead stretches;
- the frame where they would quit, if any, and why;
- a Steam review, thumbs up or down plus text;
- their top 5 blind spots.

### The synthesis (one fresh agent: the four reports plus the run log and summary)
- Ranked blind spots: how many personas hit each, how severe, the frame evidence, and the likely cause in plain terms.
- The onboarding funnel: time to first control, to first understood goal, to first reward, to first "I chose this".
- Time by activity, per minute: driving, menus, dialogue, waiting or loading, stuck. Shown as a strip.
- A text audit: every on-screen string, flagged for clarity, undefined terms, tone (DEC-714) and repetition.
- The hiddenKnowledge list: what the game never told the player.
- The promise gap: what the menu and the first 5 minutes promise against what the hour delivers.
- Trailer candidates: the 10 best-looking frames (feeds FEAT-399).
- Quick wins, each one a line under a day of work.

## Tracker
- [x] capture harness (`--playtest`), with prompt-following and hiddenKnowledge events (built, not yet run in Chrome)
- [ ] the 5 min smoke capture on the Mac, its fixes
- [ ] one first-hour capture on the Windows PC
- [ ] four persona reports
- [ ] the synthesis, as a published page for the owner
- [x] the review as one command (DEC-727): skill `playtest-review`, prompts in test/playtest-review/, `tools/playtest-review-prep.mjs`
- [ ] blind spots dispositioned by the owner (tickets)

## Decisions
- DEC-691 (the autoplay loop), DEC-711..717 (what the tutorial and the menu now are)

## Links
- FEAT-393 (autoplay plays the story), FEAT-399 (trailer shots)

## Log
- 2026-12-13: minted from the owner's chat. Capture on the Windows PC, the first hour (owner's picks).
- 2026-12-14: first full capture (PC, 60 min, b7d71358: tutorial ended free at 504 s, 334 frames, 41 km, 11 hiddenKnowledge);
  4 Fable reviews all thumbs down (quit frames 0158, 0171, 0214, 0214); synthesis running. DEC-727 (owner): EVERY autoplay
  session closes with a review, so the loop runs on its own: the orchestrator, when a session's package lands, runs the
  readers + synthesis and files GAME findings as tickets/cards and HARNESS findings as harness fixes. Next step: make that
  a script/skill so it is one command (personas fixed, prompts in the repo, outputs under wip/playtest/<run>/review/).
- 2026-12-13: harness built (lane f400, no Chrome run, DEC-630): `--playtest` on test/autoplay.mjs, pure parts in test/lib/playtest.mjs
  (extractor, keyPlan, decide, timeline writer; self-check PASS). A key no keycap names, a place never pointed at, an unshown need
  = hiddenKnowledge; moves the AI cannot make (GPS line, parking box, pump lane, campsite) = assist. Unproven: every tutorial step live.
- 2026-12-14: DEC-727 (every autoplay session closes with a review) made one command: skill `.claude/skills/playtest-review/SKILL.md`, the first run's prompts as files in `test/playtest-review/`, helper `tools/playtest-review-prep.mjs` (self-check PASS). Documented in test/AUTOPLAY.md. Lane f400e.
- 2026-12-14: RUN 2 reviewed through the new `playtest-review` skill (first use). Package wip/feat-400/pc-60min-2/2026-12-14T18-00-51/
  (harness 1d9f84aa, seed 3260616168, same as run 1), synthesis SYNTHESIS.md beside it; page [link removed]
  (run 1 page K8oM3cstgrW6PVFa1m8h9F). Four thumbs down again, interest 5.5 → 3.0. Harness fixes worked (jobs 4/8 → 7/9 delivered, expired
  3 → 1, deeds 0 → 2 halves, jobless 13.7 → 10.6 min, Bonnie loop gone, garage on film); the GAME findings came back unchanged (result card
  letter/target, false deed line on off-the-books, sleep vs due, the time scale). New: 24 % climbs at 13 km/h (is par grade-aware?), refused
  job variety now visible, the result card DOES show pay (run 1's "no pay" was a capture fault). Mom's stall (70 ft) is now every reader's
  first quit point. 20 harness fixes listed (§ 11). GAME findings not yet filed as cards: held for the owner's thoughts on the pages.
- 2026-12-14: RUN 3 reviewed (harness 675c3af9, same seed). Package wip/feat-400/pc-60min-3/2026-12-14T20-03-03/, SYNTHESIS.md beside it;
  page [link removed]. Four thumbs down, interest 5.25 → 3.25; two readers quit INSIDE the tutorial
  (23–24 min, camp card), two at the demolition "Expired 0 / 11" (37:43). First run to film the tutorial (26.6 min: Mom's, pack, first
  job, Larry's, map, shop, pump, camp hunt). First full deeds (A on --fastjob touge, B on a fragile statue). Dead time 29.5 min: HARNESS
  ~12.5 (buyFood .sort inside a comment → 0 purchases; pump fill reads the constant digit wheels; GPS rule shadows the camp helper; 6 s
  reseat uses a stale pose → 12 reseats into one hairpin), BOTH ~16.5 (campsite with no "good enough" signal; demolition noRing, no
  drums visible, "Wrong way" ×9; the hairpin x −1047 z −585, 19.5 m radius past 24 %, cargo 90 → 0 % with no damage event). 27 quick
  wins, 19 harness fixes (§ 10, § 11). GAME cards held for the owner's thoughts on the pages.
- 2026-12-14: RUN 4 reviewed (harness a3b0bf34; BUG-332 in the build). Package wip/feat-400/pc-60min-4/2026-12-14T21-24-19/; page
  [link removed]. Four thumbs down, three "for now"; interest at minute 60 3.25 → 5.25 and three
  readers would keep playing from minute 30. All four quit inside the tutorial (17:44–27:09) on four stalls (Larry's, shop, pump, camp;
  11.3 min), all three harness faults (handbrake off before the line answers; keyOpened closing the shop; the `tried` map never clearing).
  BUG-332's off-the-books line confirmed fixed (0059). New GAME: deliveries complete on a drive-through with no place or person; "+1 deed"
  adds 1.5; cargo destroyed with the statue still whole and no key named; the crest at x 335, z −1418 (all four bump stops at 116 km/h,
  two runs). 28 quick wins, 17 harness fixes. GAME cards still held for the owner's thoughts on the pages.
- 2026-12-14 night: **run 5 / 5a.** Run 5 (harness e242fd50) looped at the tutorial pump 12+ min (F → Space → line-drive ×114; the pump face reopens on the handbrake, and run 4's forgetSig never ran out of tries); stopped at ~1805 s, package wip/feat-400/pc-60min-5-stopped/, not reviewed. Fix 45e95704 (lane f400i): fuel only while a card/objective asks; Esc the face; a general loop guard (same action ≥ 6 in 90 s, no progress → stall path). Its rerun (**5a**, 45e95704) false-tripped the guard on dialogue cards at 50 s and skipped the tutorial; fixed in df3c55af (guard after the reading wait; a turning card is progress). 5a free play reviewed (DEC-727): four thumbs down, interest 5.25 / 5.75 / 5.75 / 4.0 / 3.25, nobody quits before 37:49; 10 of 13 jobs, S2 B2 C2 D4, 5.5 / 6 deeds. Top finding HARNESS: the start seat, eat halt and reseat teleports drop the truck and break the cargo (milk 47 of 49 points, glass 37 of 37 on teleports). Then: a 14 h truck sleep through a deadline (BOTH, no warning), 545 s crawling at 0.64 throttle on 22–28 % ramps (driver lane). Page [link removed]; synthesis wip/feat-400/pc-60min-5a/2026-12-14T23-18-06/SYNTHESIS.md (17 harness fixes in § 11). "Sleeps at dawn" in runs 2–4 was wrong: sleep lines are stamped on waking. Rerun at df3c55af running on the PC.
- 2026-12-14 night: **run 5 at df3c55af (live report)** got furthest yet: the pump (loop guard cleared a reopen in ~15 s) and the camp, then stalled at Katie's "eat the peanuts", skipped at 1187.7. Harness 0a26736c (run-5a fixes, lane f400j: drop-0 seats, halt by braking, eat/fuel between jobs, jobs must fit energy + light, sleep to 13 h, camp fade + Z disarm, loop trip not backdated) and 8cb75d6f (lane f400k: pump closed by Space; the drive release reads parked live; with the bag open, click the ringed slot, then Use; a failed reseat retries before the skip). Both pushed, browser-unproven. GAME finding, held with the others for the owner: Esc on a finished pump opens the pause menu (no pump entry in `_topWindowClose`, src/main.js:7376); only the handbrake closes it.
- 2026-12-15 early: **run 5b reviewed** (df3c55af; package wip/feat-400/pc-60min-5b/2026-12-15T00-19-24). Four thumbs down; interest 5.5 / 5.25 / 4.25 / 5.75 / 3.75 (best at minute 30, where the goal is told); two quit in the tutorial (11:07 Larry's, 19:43 peanuts), two late. 7 of 9 jobs, S1 B1 C2 D3, no expiries. 15 findings fixed since (0a26736c / 8cb75d6f / fa34686f), unproven; 12 open, top: the 120 s wait at the line's end outside Larry's, the camp hunt armed after a skip, plain deliveries only, no wear chore, no camping. GAME (held): Larry's pays 25 m short of his spot with "30 ft Take the pack" left up and no park prompt; "+1 deed" card vs +1.5 on the counter (a ½ paid on a clock D: check by hand); "Expedition 2.8 mi" on the map list ties to nothing. Page [link removed]. Next run: fa34686f on the PC now.
- 2026-12-15: **run 5c reviewed** (fa34686f; package wip/feat-400/pc-60min-5c/2026-12-15T01-20-11). Four thumbs down (three "for now"); interest 5.0 / 4.75 / 4.5 / 5.5 / 3.5. The 5a/5b fixes are PROVEN: fragile cargo 99 / 100 / 99 %, 186 s under 20 km/h with a job (545 in 5a; 66 s on the first six board jobs), 0 D on board jobs, 0 jolts at 36 seats, no hairpin reseat, 5 of 6 deeds. New HARNESS fault from 5a fix 1: `halt` holds the handbrake at road speed with the Driving AI off, so the truck went down a 36 m bank (45:12) and spun with the table (50:38); the restart heading then came from the truck, so the job was driven backward 4.6 min and expired. Lane f400m is fixing it; the PC holds its next run. Fixed in 3e3143db (by hand): peanuts (a card-named "inventory" button outside the open bag beat "eat"; mutation-checked) and the pump lane (seat 40 m on). GAME (held): no goal picture and nothing to buy ($54.74 unspent); "Wrong way" on the line's own ≥ 130° junction turns, 4× (likely, needs one human drive at x −1292, z −1542); survival penalties before warnings. Page [link removed].
- 2026-12-15: **run 5d reviewed** (e806131d; package wip/feat-400/pc-60min-5d/2026-12-15T02-21-03). FIRST THUMBS UP of the series (sim fan, "barely": the garage and parts on film, because the bot now answers wear toasts); three down. Interest 5.5 / 4.75 / 4.75 / 6.0 / 3.75 (minute 30 the highest yet). 5 of 6 jobs, S2 C3 D0, 0 reseats, 94 s crawling, both nights at a camp. Holes: the peanuts (fixed 3e3143db) and 9 job-less minutes after a 3 am wake (dark-refused givers, bread one loaf per stop, roaming). Lane f400n is fixing bread, the tire-fit misread, the 3 am wake, the camp disarm, the 600 m search freeze and stuckS. GAME (held): "Cargo condition 100%" beside "docked for damage"; wear toasts and shelf parts tell nothing; "Wrong way" at the same junctions as 5c. Page [link removed]. PC running 1aa39020.
- 2026-12-15: **run 5e reviewed** (1aa39020; package wip/feat-400/pc-60min-5e/2026-12-15T03-22-07). The tutorial passed pump, camp and peanuts with no M for the first time (peanuts + pump fixes PROVEN); minute-15 interest 6.0, the best yet. Then a HARNESS crash at the tire check, 3 boots: the condition screen's parts are SVG, with no .click() → fixed e143e722 (dispatched click, source-pinned). Four thumbs down, all at 0113. GAME (held): the picnic skips 279 min and leaves you hungrier (energy 10.65 → 6 h, food 1 h); the goal told by Katie at 17:32, one card, a typo; the flat is scripted (x 1441, z 272, always FL, 4.5 s after a "Wrong way" in the same turn), and in two passes not the tire marked "vulnerable"; the condition screen is the run's best-liked, but Mom's card covers half of it, no spare or fix is named, and "Grip down to 69% of new" is printed on a flat. Lane f400o is fixing: named key before a display ring, a boot-failure timeline line, camp seat facing the route, tutorial-only summary, the Press-N stop and the shop "Esc back" stall. Page [link removed]. PC running e143e722.
- 2026-12-15: **run 5f stopped** (e143e722; package wip/feat-400/pc-60min-5f-stopped, not reviewed: 30 min, all tutorial, one stall). It looped 11 min at Katie's shelf card ("↑ ↓ to the row, Enter to open it") with the truck not parked: "park Space to shop" was on the HUD and no shop was open, and the walker takes a card's keys before HUD prompts. The loop guard missed it, because the rotation (↑ ↓ Enter, ~20 s a round) never put 6 of one action inside 90 s. Fixed by hand in ddf8cf72: a menu-keys card with no screen open and a "park … to" prompt parks first; the guard adds a 120 s no-progress timer (tested at the run's real spacing, mutation-checked). Lesson for me: 5b2c91d6 went out with its new check failing (I read the tail line as PASS); the timer replaced it within the hour. Branch 43624449 (lane f400o: named key before a display ring, boot-failure line, camp seat along the route, tutorial-only summary, typing-card stop, button-label signature) sits under it.
- 2026-12-15: **run 5g reviewed** (9669eb1f; package wip/feat-400/pc-60min-5g/2026-12-15T05-03-32, SYNTHESIS.md + reports/; page [link removed]). First full hour of free play on film since 5d: 3 thumbs down, 1 up (sim, barely); interest 4.0–5.5. 7 of 8 jobs delivered, every courier C (0.89–0.91 of par, B needs 0.794). Game top three: the goal is late (minute 17) and has no picture; the road is empty; the result card hides the letter. Harness made the hour look worse: the peanuts toggle loop + skip (fixed since c59efa5a, unproven), 43 loaves (fixed since 108b3cc2, unproven), and a reverse-off-a-bank crash + unfilmed $13.20 tow (footBrake on a truck rolling backward). New GAME findings held for the owner: "+1 deed" when 1.5 was awarded (0171), "docked for damage" on a 100 % delivery (0221), fragile speed tip with no clock, camp vibe sets the rest rate silently, a closed road with no sign (0316). Section 11's 22 open harness items → lane f400p. In-run fixes, same night: shop park-first + 120 s no-progress guard (ddf8cf72), distance-left as progress (9669eb1f), eat before the rings (c59efa5a), food stacks by n (108b3cc2).
- 2026-12-15: **run 5h in** (c59efa5a; wip/feat-400/pc-60min-5h/2026-12-15T06-04-32, review running). Peanuts fixed in the run (inventory → "2" → eat, 4 s). The tutorial then skipped at the spare fit: the bag stayed in S.screens under the condition screen's picking mode, so the bag's use beat the ringed Front-left row (×6, 4 reseats, skip 1238 s). The flat spare is the tutorial's own worst day (_flatSpare), not a bug. 6 of 6 jobs, $15 → $22.46. 178 hitches ≥ 100 ms from 06:45 UTC on: VOID, a game the owner started on the PC at 06:45:46 shared the CPU (physics cost per window doubled at steady 60 fps; scene, heap and chunks unchanged). The 108b3cc2 run shares it the whole way, so its perf numbers are void too. Lane f400p (16b807a8..480c8938, pushed): spare pick, handbrake on a truck rolling back, result/tow cards framed, no restore after a tow, wear shop row fix, Press N pressed, seat cut lines, no roaming AI with no job, sleep from 16:00 to dawn, first dinner accepted, the service line names the part. Not started: 5g §11 items 9–11, 13–15, 17–22.
- 2026-12-15: **run 5h reviewed** (wip/feat-400/pc-60min-5h/2026-12-15T06-04-32/SYNTHESIS.md; page [link removed]). 4 thumbs down, 5/6 deeds. The tutorial reached the Vehicle condition screen (the best-liked) and lost all four readers on the flat-spare fit, the harness loop (fixed since fa80bf92, unproven). New GAME finding under it, held for the owner: the fit screen says "Plug it before it goes on" to a player with no plug and no hint that picking the row leads on. Reverse off the same bank as 5g (pre-16b807a8). Perf counted 22:13–41:00 only (60 fps median, 7 frames > 100 ms). To check game-side: no visible headlight beam at night (0348–0350), a white shape filling the view (0327), an amber dash light with no alert (0160).
- 2026-12-15: lane f400q pushed (480c8938..a66f6a22): Z / Esc / retry before a skip, true money.start + fragile grades split, eat at peckish (preJobFedH 7 → 2), best camp vibe of 6 + made-camp frame, offer cards framed + one modifier opened, the fast drive on a plain courier, frame waits (toast 300 ms, seat 2.5 s, typing card), everNamed, the first card after an arrival framed, no reseat on a menu stall. Skipped: non-delivery jobs (pickup park / aiming the harness cannot do), stuckS over-count (no cause found), 5h fixes 2, 3, 11, 16. PC told to run a66f6a22 after 108b3cc2.
- 2026-12-15: **run 5i reviewed** (108b3cc2; wip/feat-400/pc-60min-5i/2026-12-15T07-05-35/SYNTHESIS.md + cpuperf-108b3cc2.csv; page [link removed]). 5h again with the bread fix PROVEN: 10 loaves in 2 stops ($11.15), money adds up to $54.46 at the end. 4 thumbs down, all quit points on the spare loop (fixed since fa80bf92). Readers missed a 200 m reverse run at 80 km/h into a roadside object after the last delivery (0332, rear impact 49 mph against the 61.7 mph fatal line; fixed since 16b807a8 + 4090dfc2, unproven). Open harness items, new: chSleepIn seated by the tackle shop with its menu open, so no tent icon (48:43); the timeline calls every job drive "no destination"; a board read and left with no reason. New GAME findings held for the owner: "take Duffel + $0.00" ($10 item on a $9.04 job, no word on what a duffel is), "docked for damage" with nothing docked (0271), the job clock leaves the panel once S is lost, a stranded-motorist prompt on a bare shoulder (0152, to check). Perf void before 44:05 (another program on the PC; no throttling, 113–119 % performance); in the valid 16 min, 17 of 25 frames over 100 ms fall inside the camp search at a near standstill (n=1, noted, not filed).
- 2026-12-15: **run 5j reviewed** (a66f6a22; wip/feat-400/pc-60min-5j/2026-12-15T08-06-44/SYNTHESIS.md + cpuperf-a66f6a22.csv; page [link removed]). CUT at ~38 min: the owner put the PC to sleep (08:44 UTC), frames end 32:35, minute-60 void. 3 thumbs down, 1 up (sim, barely); interest 5.5 / 4.25 / 5.75 / 5.75. PROVEN: no roaming with no job (0 vs 11.4 min), menu stall costs no reseats (46 s vs 150 s), first dinner, result cards and offers framed whole. Did not hold: phone card over the drive (47 s), the fast drive on a plain courier, eat at peckish (ate at 0.04 h fed, mid-job). The tutorial still skipped at the spare (bot clicked slot "1" ×20 under "Swap it on": 31394859, unproven). PERF VALID (Marathon closed): 59.7 fps, p99 20 ms, 2 frames > 100 ms; 141 of 150 frames > 33 ms fall in the 5 s after a harness seat. New GAME finding held for the owner: "Swap it on" sits under Mom's dialogue card at 960 × 600. Harness items → lane f400s. No cards filed (DEC-727).
- 2026-12-15: lane f400s pushed (21dd32aa..12a23a83, 12 commits, test/ only): lost-socket and machine-sleep wording, playtest ends on a wall-clock jump (30 s) or a failed boot after frames, run log saved every 90 s, eat at 2 h with a job in hand (jobFedLeftH 0 → 2), driveS counts moving time, N's screen closed after its card, each modifier framed open, 3 s tent wait after the tutorial, perf rows within 10 s of a seat tallied apart (summary.perf.postSeat), no seat at a giver whose offers the rules skip, tutorialS/tutorialSeats/tutorialReseats, camp hunt disarmed without waiting for the map. Open: 5j item 10 (36 s idle after the seat at Larry's; needs a live look), eat after a hard impact (undefined). PC runs 21dd32aa now, 12a23a83 next.
- 2026-12-17: dive FEAT-400-playtest-game-findings answered; lane t1217 ticketed it. Tickets: FEAT-403 (tutorial rework debt rows), FEAT-404, FEAT-405, BUG-334, BUG-335, FEAT-406..FEAT-413, QUAL-42; rows added to FEAT-395 (loading hints) and FEAT-396 (second act). Art-pass card artpass-5k: FEAT-414..FEAT-419. Owner marked NOT A PROBLEM (no ticket): handbrake-key ("Driving releases the handbrake automatically though? Teaching a player how to set it is enough"), skip-wipes-day, no-picture-good-run, spawn-point-set and double-click-teleport (teleport disabled before alpha, DEC-740), repeat-damage-spots, wear-toasts. Typos: already done (DEC-739). Blank, no ticket until re-asked: prices-no-year ("i dont get this"). Art-pass fixes the owner did not pick (7, 8, 19, 21, 23) and the delivered 10, fade-in 12, kept 25, exposure 28 are not ticketed.
- 2026-12-17 orchestrator: PC run 4d297314 (package wip\playtest\2026-12-17T10-05-35, zip feat400-playtest-2026-12-17T10-05-35.zip sha256 c5a433ca… sent to the Mac): the tutorial reached its end with no skip (1661 s, 6 seats, 1 reseat at Mom's after a Space-leave click). Jobs 5/6 delivered, $38.07 over 14.45 km, median time/par 0.92; money $15 -> $38.52; 2 sleeps found the tent; 1 service fail (nothing affordable for tireRR); 36.9 km, 0 tows. Perf VALID 59.8 fps, p99 24 ms, 9 hitches >= 100 ms, heap 227 -> 329 -> 224 MB. NOT reviewed: captured at the old 960x600 viewport (owner 12-17: test-agent data must use a sane UI size; FEAT-416 fix 6df9b9a5 postdates it). Next review on a capture with the fix.
- 2026-12-18 lane us1218: prices-period row closed: DEC-766, prices stay as they are, no hint.
- 2026-12-20 lane pt1220 (land/feat-400-round2-walk): the harness walks the FEAT-403 round-2 tutorial. Run 6's waypoint stall: the covered check hid the station's ringed row; rows now walk covered or not, or to the row the objective names (else the other tab). Also: live cards ask nothing and never stop the line, a card's key is not pressed over its own open screen (breakfast's Tab), no reseat under a card's screen, SVG parts click, mom's morning "leave", seat at once at a line's end with nothing asked (Larry's, 2 min), loop guard (20 same inputs with no progress → banned). `node test/lib/playtest.mjs` PASS; browser run pending.
- 2026-12-20 lane pt1220 round 3 (land/feat-400-round2-walk-3, 7152afa6): run 19-37-51, harness only. The map walk had landed on the station (its id ends `:farm@0`); the shop stalled because the covered check dropped the peanuts row (below the fold, under Katie's card) and the blind ↑ ↓ Enter pressed Back. Covered controls on cards menu-nav walks are walked to now, and every walk reads the real selection (map2d `_listId`, `.nav-focus`). N on the picked row still dropped no pin once (the click did): unproven.
- 2026-12-20 lane pt1220 round 4 (land/feat-400-round2-walk-4, 83c0cad2): the PC's world 500433158 stalled at breakfast. Round 3 walked any covered ring on a card (#cp-item under the open inventory, never reachable) and never pressed what it walked to. It now walks only the card menu-nav walks, presses Enter at the end, and walks to a covered named control ("eat") too. Harness only.
- 2026-12-20 lane pt1220 bookkeeping: **run 1220 reviewed** (~/CodeShit/CarGame-land-pt1220/wip/playtest/2026-12-20T23-16-57/SYNTHESIS.md; page: the run-1220 review page). Seed 3260616168, the first round-2 run whose tutorial ended on its own (2002 s). Both readers thumbs down "for now"; both would have quit at about 27:00 inside the harness's menu loop (HARNESS, brief written separately). Game: the unreadable clock (frozen through five drives, 4.6 h picnic jump), 33 min on rails, the self-contradicting screen. Filed into the findings dive: 10 new entries, 15 bumped (answered ones keep their answers, marked "seen again in run 1220"). Owed card playtest-game-findings-1220. No tickets minted.
