# SHIP — the road to the public alpha (DEC-810)

The one live list while ship mode is in force. If it is not on this page, it is not alpha work.
Ship mode ends when the alpha is public; then this file is archived and post-alpha roadmapping starts.

## Where we are (2026-12-21)

Triage of 79 open tickets found the game **built**: the complete run (start → tutorial → work → camp win or death →
summary) is on main, and the 12-20 PC autoplay run cleared the tutorial on its own. No playtest finding hard-locks a run.
What was left open was waiting on owner looks, which DEC-810 removes as a gate.

## 1. Last builds (agent lanes, parallel)

| Lane | Item | Status |
|---|---|---|
| A | Story run is closed to debug cheats and map teleport (FEAT-43, FEAT-407 row 9, FEAT-41) | ✅ landed a7d87666; `?debug=1` lifts both (DEC-045) |
| B | Parked on a POI pad, engine off: the prompt says how to start and drive off (playtest soft-lock loop) | ✅ landed |
| C | Phone calls' `<click>` card draws as a sound cue, not a spoken line | ✅ landed |
| D | Menu loads straight into nature: no void, no truck drop (owner 12-21; PERF-58) | ✅ landed 7cac8d30 |
| E | Hero truck: grille gaps closed, body-coloured strip under the front bumper trimmed (owner inbox 12-22) | ✅ landed 6fc62a50 |
| G | The dragged view holds while parked, recenters only when driving (FEAT-420 redo; owner 12-22) | ✅ landed |
| H | Cockpit camera at the driver's eye, steering wheel turns, live cluster on the dash if cheap (owner 12-22) | ✅ landed; interior fixed in P5 69665fd5 |
| — | FEAT-397 exhaust ladder + FEAT-379 rock-slide sounds | ✅ landed e43ddf58 |
| — | FEAT-402 contact shadow, no sky probe (DEC-811) | ✅ landed 44f158e8 |
| F | Tracker bookkeeping: 60 built tickets closed, 17 cut to Later in MILESTONES.md | ✅ landed |
| — | FEAT-167 the shop descriptions cut to two lines; FEAT-148 the empty giver lines | ✅ landed df11ba49 |

## 1b. Visual polish (owner 12-22: tokens to spend before the 12-24 reset; CPU is the limit)

- A visual audit captures ~50 frames on 3 random seeds and ranks the top ~15 issues by player exposure × ugliness → polish lanes on disjoint files.
- Testing for polish: look-only changes check by screenshots, not heavy gates (DEC-097). ONE full smoke per landing batch, not per lane.
  Heavy suites go to the Windows PC (DEC-761) in its window.
- The audit's best frames feed the trailer and the Steam capsule.

Polish lanes running (Opus 5.6, the `lane` agent type), from the audit in `wip/visual-audit/2026-12-22/`:
Landed 12-22 (night): P2 ground (lime patches gone, ground maps softened) 56c8e317 · P3 stream water 029fb3a7 · P4 place
dressing + aspens · P5 cockpit reads as a cab, brake pool fades by day, zone strands fade near the camera 69665fd5 · P6 the
drive-off prompt restyled c93ee559 · the owner's 12-22 notes (DEC-816): pad steering 4.8 → 2.0 rad/s, screech from 2.5 m/s of
slip, BUG-339 D-pad on the Shop / Jobs chooser 7dc71890.
P1 the built edge fades by alpha, not dots, and FEAT-421 the road drawn out to the fog (454-490 m, was ~175 m) ec2e32eb · P7 FEAT-422
far billboards for rocks and bushes out to 450 m 49782757. Every polish lane has landed.
Lane W landed: 33 shop descriptions cut to two lines (FEAT-167 closed); the job givers' lines filled, the owner's kept word for word (FEAT-148).
Checks on the final build, 12-22 05:00: PC full suite 233/233 green (6dd18ca0); pad-e2e ALL OK and cdp-smoke on a quiet Mac.
The lift rock is back under the menu truck's camera-side front tire (owner inbox 12-22; DEC-817) ed498843.
Owner's 12-22 try-out: parked view good, truck front good, pad prompt loved; the menu still shows cream for a while on a
loaded PC (re-evaluate; if the cream is long on a quiet machine, shorten the shader warm-up or bake the terrain ring). Left alone by owner ruling: the empty portrait box (DEC-745), the
far fog (DEC-807), the menu spot (DEC-711).

## 1c. The 12-22 playtest follow-up (owner reopened wording, grading and the bot; DEC-821)

All on main, checked by gates; the full smoke and pad test passed at a04a3318 (before the last two rows).
- BUG-340 black screen at Mom's door, and the parked prompt at small windows: fixed (d1f1d704, 70a7d1a7).
- Piano has its own damage sound (DEC-820, fd812559).
- Wording polish from the review (01105779): worn-tire toast with a number, priced goals, the handbrake in the first hint, seed line, result buttons.
- A teaching phone call on each of the tutorial's three silent drives (a04a3318). The lines are drafts for the owner to edit, in `data/dialogue.js` under the DEC-821 comment.
- The 13 test-bot fixes (cd544250). None proven live: the proof is the next PC playtest.
- A fragile job ranks on time, damage docks the pay 10 % per condition line, deed pips on the bar (DEC-822, DEC-823; 96050789). Shots in `wip/polish/grade/`.
- A Total line on the job-done card and unclipped deed pips (07713f4e).
- Checks on 07713f4e, 12-22 13:15 to 14:10: PC full suite 234/234 green; `cdp-smoke` PASS, 51 steps, zero console errors;
  `pad-e2e` failed two checks on the first run (manual gearbox, assist off: RB without the clutch was not rejected) and was
  ALL OK on an immediate re-run on a quiet Mac. Read as a timing flake in that step; if it repeats, it is a bug to chase.
- PC playtest 1 on 07713f4e (13:31 to 14:32): the tutorial was SKIPPED at 1536 s, so no review (DEC-728). Cause: the bot, not the game.
  It arrived at the campsite already parked and never pulled the handbrake again; a player is not stuck there. Fixed in 8df53994,
  with four step matches moved from wording to state. Free roam in that run was clean: 0 errors, 35.3 km, 0 tows, 6 of 7 jobs delivered.
- PC playtest 2 on 8df53994 (15:00 to 16:00): the tutorial ended on its own at 1406 s; all three phone calls showed (359.6 s,
  630.4 s, 1177 s); 0 errors, 59.8 fps, p99 24 ms. Free play then broke on the bot: a flat tire on the first job, two tows
  ($24.00 down to $3.40), then a loop of 387 reseats to the end. Package `wip/playtest/pc-2026-12-22T23-00-38/`. The blind review
  runs on a copy cut at 1716 s (`trimmed-to-1716s/`). Lane H3 teaches the bot to handle a flat and to stop a loop, and answers
  whether a player with a flat and no tire money is hard-locked.
- Lane H3 landed (6fad2451, test/ only): on a flat the bot fits a spare, uses a plug kit, calls the tire service with a job aboard,
  else limps at 29 km/h and has the shop patch it; no tow for a flat alone and never two without 100 m driven; 5 troubles in a row
  with under 100 m between them end the capture with a named stall. Proven by two live runs with forced flats (`wip/playtest/lane-h3/`),
  not yet under `--playtest`. Its game answers: the flat was a 98.9 kN hit on the road bank against an 80 kN pinch limit at 50 % tire;
  a tow is sold 19 m from the shop's own ground for about $9 (no minimum distance in `_towQuote`); a player with a flat and $3.40 is
  NOT hard-locked (a flat still drives, a patch is $4.50, and a run with nothing left ends itself with "You broke down").
- Lane H4 landed (a4d7567f, test/ only): the bot drives to the objective's own pump (the wrong pump came from 79dd5980's distance
  read), holds a card 0.25 s a word (1.5 to 8 s), starts the pack job on the road, takes the best flat campsite within 300 m, and
  repairs a dead tire mid-job when it can pay. One live tutorial run: ended on its own at 1687 s (`wip/playtest/lane-h4/`).
- Lane W3 landed (55fe8041), the review's text and screen errors; 38 affected gates green on main. The tutorial's spare reads flat
  from the start; "Orange is the view"; "Say, I hear"; the live job line no longer clips; an open shop card's wallet and clock stay
  live; the demolition offer reads "+ base per target" / "+ + speed: one clock, drive and targets" (placeholder words); a lost bonus
  is one plain line for 3 s, "Bonus lost, job still pays" / "Too slow, job still pays"; the optional item's hover says who pays;
  no wrong-way toast over a phone call; the gas objective flips on Mom's "Pull up at a pump" card. Shots in `wip/polish/w3/`.
  Left alone by standing records: "want's" / "dont" (DEC-277), "break camp" (DEC-747), the rank line (DEC-567), the two M prompts
  (DEC-148, DEC-782), the wallet topped up TO $10 (DEC-802), a tip at D (DEC-572).
- `cdp-smoke` and `pad-e2e` on 55fe8041, 12-22 18:22: PASS, 51 steps, zero console errors; pad test ALL OK.
- Running 12-22 18:25 to 19:30: a 60-minute playtest of 55fe8041 from the Mac's spare checkout (`../CarGame-play/wip/playtest/`); its log is `playtest-55fe.log` in the session scratchpad.
- Katie's two lines that said fragile cargo in one piece "is all that matters" now say damage comes out of the pay (5656dfde; a draft for the owner to edit).
- `cdp-smoke` and `pad-e2e` on 8df53994, 12-22 16:50: PASS, 51 steps, zero console errors; pad test ALL OK on the first run.
- Post-alpha by the owner's call: animals, traffic (DEC-821).

## 1d. The token burn before the 12-24 reset (DEC-825)

Four read-only audits ran 12-22 evening; reports in `wip/audit/` (git-ignored): `a1-jobs.md` (0 hard locks, 2 soft, 3 money,
3 leaks; worst: a shop's Jobs button replaces the job in hand), `a2-truck-money.md` (worst: the shop's quick keys give gas and
food free over an unpaid cart; a stuck truck on a POI's ground gets no tow chip), `a3-save-day-camp.md` (4 hard locks: two in
the tutorial after quit and continue, at the camp lesson and at the scripted flat; the game does not boot with site data
blocked), `t1-text-truth.md` (6 wrong, 12 half true, 4 stale names; pad players are told to press J).
All five lanes landed 12-22 evening, one at a time: S1 the world sweep (51f65786, `test/world-sweep.mjs`; 12 of 14 trial seeds
clean, one real 57 % grade on seed 3948174484), FX2 truck and money (f24c645f), FX4 save and resume (afa3e523), FX3 text
(76748841), FX1 jobs (ec729419). The jobs and save lanes met in `_saveBlock`; only a test stand-in needed a fix (ee380036).
On ee380036: `cdp-smoke` PASS, 51 steps, zero console errors; `pad-e2e` ALL OK (21:43). 111 affected gates green on 76748841.
Not seen in a browser: the free-goods fix, the full-truck queue, two tabs, a bad save, the new dialogue cards.
- New player-facing words from these lanes are drafts: "you will have $X left", "· no fuel there", "this run is open in another
  tab", "continue (this save could not be loaded)", "choose your reward to save", the pad wording of the end-of-job lines, and
  the reworded Katie, Mom, worn-tire, fuel and off-road-tire lines (FX3's report lists each).
- Left open by the lanes: dry at a gas station's store with can money but no delivery money still ends the run; the shop never
  says the truck is full; a player who drives on from a result card has no autosave until they answer it; `_settlePump`
  ignores a refused payment (its one known route is closed).
- The Mac's clean full hour on 55fe8041, reviewed by four readers (page: local-links key `playtest-run-1222c`): sim fan up
  "just", the other three down. Free play scores under the opening: empty roads, no calls after the tutorial, a clock that is
  the only judge, nothing asking for a better truck, a drum job whose B needs about 41 mph. Lane H5 (5c1ca0f4, test/ only)
  fixed the bot's share: a fast first plain job (the first B on film), a part bought with $20 kept, headlights on the toast.
- Lane D1 (5ddebfe1): a knocked-over drum held the truck up by its frame for good (49 of 99 headless runs with two drums at
  2 to 4.5 m/s). An empty drum now folds above 4 kN of squeeze, hull and mesh together (`src/debris.js`, the constant is an
  estimate). 0 of 176 after. The farm yard's drums (18 to 198 kg) are still rigid. The PC run's popped tire is not explained.
- Queued, small, from the review's section 8: "16 s off a B" on the result card; a line for a fragile load at 100 %; one
  wording for the lost prize; "get better tires" unticked after new tires.
For the owner: R is a free tow (DEC-321); the frozen lines the text audit flags (the pad paper-throw hint names the wrong
stick, DEC-704; the sport tire's "Worse off road"; three lines under DEC-236 and DEC-713; the typos); a reload during the final
mission drops the attempt (FEAT-326); the drum clock (start it at the first drum?); a phone call or two in free play; the
three tutorial cuts.
The PC's night (02:00 to 17:45 on 12-23): the old PC session was lost; the owner started a new one and said the night is fine
after 02:00. A catch-up file and a build went to the PC by Taildrop at 20:35 (`ROAMER-PC-PLAN-1223.md`). Plan: the full gate
suite, the 300-seed sweep, then playtests back to back. A one-shot check-in at 01:42 sends the final build. Reviews of that
batch may carry four readers (`tools/extra-readers.mjs` in the session scratchpad adds a racing fan and a casual player).

## 1e. The playtest loop's branch (DEC-834), 12-23 (state at 23:50)

Since the night of 12-22 every playtest fix lands on the branch `loop/playtest-fixes` (its own checkout, a sibling folder
`CarGame-loop`), NOT on main. The PC plays that branch. The owner is shown its diff, finding by finding, before main takes it.
Rulings behind it, all on main: DEC-826 story beats back in the alpha, DEC-827 the drum clock starts at the first drum,
DEC-828 the pad paper-throw hint names the right stick, DEC-829 a tow is sold anywhere, DEC-830 a new stock tire ticks
"get better tires", DEC-831 a reload during the final mission ends the attempt aloud, DEC-832 portraits, DEC-833 shorter card
runs and tutorial, DEC-835 the tutorial's target is 20 minutes, DEC-836 static low-poly people, DEC-837 more knockable
things, DEC-838 road surfaces. On main since 1d: W4 the result card's "28 s off a B" and its wording (7b543bc5), DEC-828's
hint (54ac9782), DEC-830's goal tick (d8d0b28d, 3b59b406).
On the branch, in order:
- 13 more job-giver openers (ef6855c0, `[DEFAULT]`, the agent's words in the game's voice).
- B1 story beats (f50b90d0): `src/story-beats.js`, `BEATS` in `data/dialogue.js`. Larry on the first job, Katie on the second
  morning, the sixth deed and the road up, the foreman at the camp, shopkeeper lines. 14 lines are drafts.
- R1 the final mission and a reload (f8d7b502): save field `boss`; Continue ends the attempt with a toast.
- P1 portraits (fe17b1fb, 2052df61): `assets/models/src/portraits.py`, 26 PNGs, `src/portraits.js`. The foreman wears a pool
  face. A second pass is open: long necks, dark faces under hats, one pose.
- W5 the drum clock (2d7c78a1): the rank clock runs from the first cluster to the last with a halt priced at each; the
  playtest's site reads S 70 s, A 76 s, B 85 s, C 107 s; a finished demolition D keeps its 25 % tip. Every other timed job
  still loses the tip past ratio 1.348, which DEC-572's words do not say: open.
- TC the tutorial's lose-nothing cuts (f58c11f8, DEC-839): 1719 s to 1538 s on the bot's clock.
- A1 fifteen knockable props (3c35bbd7, ASSET-97..108) and A2 their placement (0b150cd7): eight join the yard pools;
  `src/roadside.js` stands cones and delineators outside tight bends, a road-work stand on worn asphalt, tires and hay at farm
  pads. Sheets `wip/polish/a1/`, `wip/polish/a2/`.
- PE1 forty-nine figures of the cast (b8073c03, ASSET-109..114, `data/people.js`). Not placed in the world yet: lane PE2.
- RS1 road surfaces, slices 1 to 3 (2f789126, FEAT-423, FEAT-106 rewritten): asphalt that shows its age; gravel and dirt on
  20 % of the network under a 20 % grade limit, must-reach places paved; grip, rolling drag, tire-by-surface, par. OPEN FAULT:
  `pad-e2e` on 2f789126 fails two manual-gearbox checks (a shift with the clutch up goes in, assist off); it passed on
  eeb25e9e; lane RS1 is on it.
- H6 the test bot (23b4144d, `test/` only): the fast driver takes impatient jobs, result cards are filmed, a second part, the
  spare patched, three cameras, a paper route. A first playthrough always gets the tutorial's world, by design.
- TB the tutorial's Step B (e059f685, DEC-840): ends at Mom's breakfast, one gas-station stop, Larry teaches the map;
  1538 s to 1097 s (18:17) on the bot's clock. Every new line is a draft.
- BW the condition alert (be0faac5, BUG-342): speaks once, and again only 10 points lower; no false "wheel is bent".
- PE2 the people placed (9d076a08): givers stand at their places and wave only for an offer that can be taken (9d6368ae).
- CB the care bonus (b94d2de7, DEC-841): +10 % on a fragile load at or above its top condition line.
- WS2 the sweep's world faults (ff10aa08, BUG-341): the camp exit joins the main network, driveway ramps as wide as the
  truck, a pad never on its own road; new gate `boss-exit`.
- Q1 eight free-play quick wins (676a7860); the to-do lines carry no price (6f0fccb2, DEC-842).
- The cockpit view's glass at 8 % (f5f662fc, owner 12-23); the tutorial's morning holds 06:30 through Mom's breakfast
  (23c6e242); Mom's porch light (a8f99d3d, DEC-844, FEAT-419).
- Two test fixes: the smoke pins the card slides on, because the PC's Windows asks for reduced motion (fe562d47); `pad-e2e`
  no longer stalls the engine before its clutchless checks (416aed5d). That closes RS1's "open fault" above: the game was right.
- Q2 ten fixes from review C (2f0a3f77): spring buttons named, parts compared with what is on the truck, Katie above her
  card, the stranded driver on the shoulder, the turn arrow fades, Larry's waypoint leads to the ranch, the paper route's
  camera, the clock row from the start on papers, freight and haul, two more calls. Its new lines are drafts.
- SG steep short roads (46fc28e1): roads over 40 % went 18 to 6 across 17 seeds; six left need the router; one new steep
  pad on seed 213470898.
- WM the real unsprung mass (abea559e, DEC-845): 45 kg front, 65 kg rear a corner; `rimPinchRoadMult` 24 to 36 holds the
  tire-pop rate (DEC-847, DRAFT, the owner's call against DEC-169). Dampers not retuned: wants the owner's drive.
- DR care moves the deed one step on a fragile job (349ac506, DEC-848, inside DEC-843). The rank bar's pips follow it
  since lane Q3.
- TS the tutorial's sleep stall (d9ad65c3): Space freed the brake under Mom's card, so breakfast never fired; the camp
  card now hides under the sleep's black. PC playtests 8 and 9 (416aed5d, before the fix) both stalled there; playtest 10
  (d9ad65c3) ended on its own.
- Q3 a third batch from review D (0baf83ff): a line at the barricade, the deed pips, Larry's call on why prices rise, the
  hand-over message before a shop opens, "game time" on the deadline, the freight "Deed:" line. New lines are drafts.
- MF the map's one-frame rebuild (e318a846): a resize keeps the old sheet while the new one builds in slices; 185 ms to
  11 ms at a job giver on the Mac. The PC's 1768 ms is ten times the Mac's, not explained; rechecked on PC playtest 12, which
  has the fix: no hitch of 100 ms or more at the first job giver.
- PH potholes (db332b2a, DEC-846): two kinds stamped locally on worn asphalt, old roads about one per 21 m, none on the
  tutorial's drives; felt only, no tire pop from 30 to 120 km/h; tile build 0.26 to 0.34 ms mean.
- Checks: full `cdp-smoke` PASS, 51 steps, on a8f99d3d and on 349ac506 (the Mac; fe562d47 ran only boot and opening: a
  filtered run still prints "51 steps", the size of the list); the PC's first full smoke
  and pad pass was on 416aed5d. Since then full smoke and pad PASS on 0baf83ff and on db332b2a (the Mac) and on d9ad65c3
  (the PC); e318a846 ran the map steps only. At 16:30 the tip was db332b2a; later tips are below.
- The PC's 300-seed sweep on 2052df61: 208 clean, 92 failed; triage `wip/audit/ws1-sweep-triage.md`. WS2 and SG took the
  real ones they could; a rerun of the sweep is owed after the PC's playtests.
- Playtests (FEAT-400 log; page keys in `local-links.md`): PC hours 1 to 5 on eeb25e9e and 0b150cd7 (tutorial about
  1570 s); 6 on 9d076a08 (916 s); 7 on a8f99d3d (912 s); 8 on 416aed5d STALLED at Mom's sleep card and was skipped; 9 on
  416aed5d stalled the same way; 10 and 11 on d9ad65c3 (10: 924 s, ended on its own). Reviewed, four readers each:
  `playtest-run-1223a` (hour 1), `-1223b` (the Mac's hour), `-1223c` (hour 6), `-1223d` (hour 7), `-1223e` (hour 10).
  A: 2 up (sim and sandbox), 2 down. B to D: 1 up (the sim fan, "just") and 3 down. E: 2 up (sim and sandbox), 2 down; the marble statue, a whole deed for
  care on a C time, is the most praised job. The readers are subagents of this repo and see its instruction file: blind
  to what changed, not to what the game is; a cleaner setup runs them from an empty folder. Since Step B all
  four readers call the first fifteen minutes good; the people, the porch light and the cockpit are noticed. Standing top
  findings: nothing happens on the road; speed is the only thing a job rewards (the care bonus alone did not move it, hence
  DEC-848); the truck jobs do not use the truck (freight pays about $3.50 a mile against takeout's $4.90); the goal is a
  number. Money (lane EC, hours 1 to 5): +$26.83 a free-play hour on necessary costs, tires and damage 43 % of income.
- Empty roads: traffic and animals are post-alpha by the owner's word (DEC-821, DEC-043: traffic, if ever, is simulated);
  a traffic lane started on 12-23 in error and was stopped before any code. Inside the alpha: calls on drives, a line at
  the barricade, a reason to stop at roadside scenes.
- Landed on the branch after 16:30, in order (each: clean merge, build, affected gates serial and green unless said):
  `7fd77f63c` Q4 (wrong-way alert needs 15 m against the line and is off at a demolition site; praise and the wear
  alert skip a worn part; "You're falling asleep. Find a place to camp."; rest hours on the camp card). `e183aecfc` Q5
  (deed mark only under its own band; cart and full-inventory wording; a `feel` line per part in `data/parts.js`,
  drafts; the camp score's four parts). `6f4026731` DL (a line at the door on the result card and the next-stop
  message, the passenger's three lines, small loads drawn in the bed; 71 draft lines in `wip/polish/dl/LINES.md`).
  `8de9a97a1` WW (test only: the bot's paper-route line no longer runs past the next porch). `e7e1edb48` Q6 (a toast
  and a result line for a hard knock to a load; the re-park prompt; a call waits under an open card). `4c3a8209f` Q7
  (an offered camp site holds within 1.5 m of where it was graded; a call card shown in full is not shown again;
  Larry's price call without the pay clause; no door line twice in a run; the bot films say-toasts). `de26994e4` SV
  (BUG-286: a resumed truck stays where it was saved beside a standing sign, it slid up to 1.9 m since 12-01; a
  dropped item with no model lies as a bag or crate, not a pink cube). `604363e6c` EX (the crew's list on every camp
  visit as advice, kept in the corner box after the sixth deed, a tag on what is on it, "You have this." in the shop,
  sleep and camp only at rest). Skipped on a standing record: a deed line on every offer (DEC-822), seconds beside the
  rank strip (DEC-567), calls on free-play drives (DEC-826), Mom at her door (DEC-714), a figure in the passenger
  seat (DEC-716), "break camp" before a camp exists (DEC-747).
- Checks after 16:30: the PC on `7fd77f63` smoke 51 steps and pad green; the PC on `e7e1edb4` smoke RED at step "save"
  (resumed 0.91 m off; BUG-286 above, older than every merge of the day) and pad green; the Mac on `604363e6c` pad
  green, smoke RED at the REWRITTEN save step (the test set the truck's pose by hand and threw it off the road); with the
  step using the game's own teleport, `0bf3a7515`: full smoke PASS 51 steps, zero console errors, resumed at 0.00 m;
  39 affected gates green. The owner's play copy moved to `0bf3a7515` at 23:49; that bundle is queued for the PC.
- Reviews after E (four readers each; keys `playtest-run-1223f` to `-1223i`): F 2 up 2 down; G 1 up 3 down (three
  stopped at a paper route the bot broke); H 1 up 3 down (first run to reach the camp with six deeds: "the goal is hidden, then
  moved, then taken away", hence EX); I 1 up 3 down on `e7e1edb4` (door lines are listed as delights; the small
  loads in the bed are on film but no reader noticed them, the praise was for the vase and the drum, drawn before;
  six C grades in a row). Ten reviews, one pattern: batches of small fixes do not move a verdict; the two
  standing complaints are that a job is a clock and that nothing happens on the road. PC playtests 12 to 14 ended
  their tutorials at 921 to 924 s; the sleep fix held 5 of 5; 14 had 0 tows and 0 reseats.
- Hardware from 19:00 on 12-23 (owner): the Mac mostly to the other project's session, CarGame at two lanes with
  serial gates and one Chrome; the PC ran smoke, pad and playtests back to back until 21:46.
- The owner's page for this branch (DEC-834): key `playtest-branch-changes` in `local-links.md`, built at tip
  `0bf3a7515`: 13 big changes, 41 small rows, 253 draft lines of text, the open questions. A trial merge into main
  conflicts in one file, the FEAT-400 ticket's log, and in no code. Main takes the branch after the owner's look.
- Waiting on the owner, none of it blocking: DEC-847's 36; freight pay (recommended: at least takeout's rate a mile);
  whether a pothole may cost a tire; steer on roadside calls and stops; the damper retune; the cast's style (reference
  sheet, key `cast-reference-sheet`).
- The PC session is named "Win Test". On each new bundle it runs `cdp-smoke` and `pad-e2e` once (the owner's instruction in
  its window), then one-hour playtests back to back until 17:30.
- At the batch's end: ONE page of the branch's diff, finding by finding, for the owner; then main takes the branch.

### 1e, the night of 12-23 to 12-24 (state at 09:30 on 12-24)

The owner played the tutorial and story by hand from the PC (the play copy: a production build on port 3951), filed about
35 notes and went to bed at 02:05, leaving both machines. Tip `c2dc61c5a`; nothing on main but ticket notes; nothing pushed.

- Merged after `0bf3a7515`, in order: N1's soft-lock fix and 18 tutorial and menu notes (DEC-849..859, 870..873; BUG-342);
  the quality row on the settings screen; N2's screech onset, cockpit head spring, gear with the truck off, throttle assist
  slip 0.35 to 0.42, tunnel plug and dash glow (DEC-860..864); the throw camera's tilt removed; gravel grip (DEC-880);
  AN's people (DEC-890, FEAT-427); the skip lands at Mom's (DEC-874); RV's moving-window road keep (BUG-341); GV's
  gravel edge, rock texture and softened fragile time (DEC-881 to 883); HX's light states compiled at load (BUG-344,
  DEC-895 draft); CW's graded bank inside tight bends (BUG-343, DEC-900); the roll-off narrowed to the outer quarter
  (DEC-901 supersedes DEC-881); the road shader's single return.
- NOT merged: `n2-door-line` (DEC-865), waiting on the owner (he removed the door seam himself on 09-29).
- PERF-60 on the owner's PC (RTX 4070 SUPER, 2560x1440, Normal, uncapped, `--lows`, 76 of 76 minutes each): tutorial worst
  frame 3821 to 92 ms, 1 % low 35.2 to 60.4 fps, frames over 1 s 3 to 0. Cost: about +18 s of load. Free play unchanged
  to worse (10 to 30 frames over 100 ms a run): cargo materials built in play, and low-cpu bursts not yet explained.
  Lane HX is on the bounded sweep, cargo and the bursts.
- Later the same morning (state at 11:45): HX round 2 merged (`ad8d6ae97`: at most 1 shader program a frame on the menu and
  in play, 16 behind a loading screen; cargo, parcels and the terrain's materials compiled at load; the driver's campsite
  search booked to the harness) and CW's DEC-902 (`4219f55cc`, supersedes DEC-900: the full suite on c2dc61c5a was 244 of
  245, `road-carve-walls` red on a 47 degree face inside one bend). Tip `e1738dc0e` = 4219f55cc + the smoke printing its
  console warnings' count.
- Checks on `4219f55cc`: full suite 245 of 245; smoke PASS (51 steps, zero console errors) and pad ALL OK on BOTH the Mac
  and the PC (the PC's pad: 70 FAILED on a095732c3, 14 on c2dc61c5a, 0 here: one run). The play copy on port 3951 serves it.
  The PC runs `--lows` 6 to 9 on it until 16:38.
- State at 22:05 on 12-24. Loop tip `f1682eaf4` = 4219f55cc + SH's auto shop fixes (BUG-345/346/347) + MP's rank bar flat
  fills (PERF-61) + JN's junction and bend steps (BUG-350: junctions with a step 91 to 19 of 505) + FR's map fix (the story
  map copied play's network twice on a wide-ring offer: a 60.9 ms timer task, gone; a map-open frame is now the player's;
  `--lows --roam-only --trace` exists) + LX's TWO LIGHT STATES (DEC-895 rewritten, still a draft: nothing lit, or all eight
  with off lights skipped in the shader; `LIGHT_SET` in `src/light-set.js`, fallback `['isSpotLight']`; 150 programs
  against 1,238; PC cold load 65.9 to 44.9 s page to play; GPU 0 by day and about +1 % at night on the Mac, no measurable
  difference on the PC over 35 rounds). Last full suite + smoke + pad: bcd5bc618 (245 of 245, both machines). Since then
  only the gates on changed lines (DEC-930, owner 12-24: test less; full suite once per landing on main).
  PC runs: 7 on bcd5bc618 (free play 1 player frame over 100 ms, 0 programs in play), 8 on c15f212cf (free play 0 over
  100 ms, worst 44 ms; six free-roam frames up to 594 ms that coincide with Windows maintenance, the game's thread idle:
  PERF-62). The PC session now takes the orchestrator's word as the owner's on what to run and which rules apply (his
  instruction in its window, 12-24). The play copy on port 3951 serves c15f212cf; a built copy of the tip sits in the
  orchestrator's scratch folder for the owner's next "swap".
  NOT merged: `n2-door-line` (DEC-865), the owner's call. Decision records are now amended in place and may be combined
  (DEC-102 as amended 12-24); the condensing pass waits for the branch to land.
- Known and open: run 5's map stall (55 ms blocks everywhere, once, not reproduced); the tutorial's first map open 121 ms
  with the game's thread idle; bends over a tunnel bore still get a 10 m wall (BUG-350, needs a design); a hard launch
  on gravel yaws the starting truck 11 to 15 degrees in 5 s in lane, and spins it on the rolled edge (DEC-901's table);
  BUG-343's four leftover leads; FEAT-426 not started.
- The owner's page: key `morning-1224` in `local-links.md`. Owed cards: `morning-1224-page`, `door-line`,
  `player-character-look`. The 12-23 page (`playtest-branch-changes`) is stale.

## 2. Release (after the builds land)

| Step | Who | Status |
|---|---|---|
| Game name | **owner** | ✅ **The Roamer** (DEC-812, 2026-12-22); the title screen already reads it |
| Steamworks account, app fee, tax/bank forms | **owner** | NOT started (owner 12-22). The one step with a wait nobody can shorten |
| Domain + social accounts | **owner** | after the name |
| Full gate suite + smoke + one autoplay run on the release build | agent | ✅ gates 233/233 on the PC (7e2029c2), `cdp-smoke` 51 steps and `pad-e2e` green on a quiet Mac (6dd18ca0, and again at d1f1d704 after the two playtest fixes). The one playtest capture ran on the PC at 7e2029c2 (60 min): the tutorial ended on its own after 1652 s, 0 console errors, 38.6 km, 0 tows, 59.4 fps, p99 24 ms. Package `wip/playtest/pc-2026-12-22T13-45-48/`; the blind review is filed on FEAT-400 (sim fan thumbs up with reservations, sandbox fan thumbs down "not yet"). Its two defects are fixed on main: BUG-340, a black screen at Mom's door for as long as her cards were up (the tired blink froze shut), and the parked prompt wrapping one word a line at small windows. Everything else in it is design feedback, cut to Later |
| Trailer rough cut (replay cameras + autopilot + ffmpeg) | agent; owner picks music and approves the cut | rough cut v3 built (469fb9b8) to the owner's notes (DEC-824): `wip/trailer/roamer-rough-v3.mp4`, 57 s, 1080p60, game sound only, the owner's eight banners (DEC-818). Every driving shot on a road, one continuous skid before the black with its own sound, 25 bundles spilling on their own, the piano's red flash, menus shown tight and under 1.5 s. Weak shots left: the roadside piano pass is dim, the camp reads as low sun not dusk, the card and map shots are near silent, the spill's knocks do not match each visible bundle. v2 is kept beside it. Kit: `test/trailer-film.mjs`, `test/trailer-shots.mjs`, `test/trailer-cut.mjs`; shot list `wip/trailer/SHOTS.md`. Waits on the owner: music, the wording of the banners, the final cut |
| Store copy draft | agent; owner approves | drafted: `.planning/release/steam-store-draft.md` (3 open points for the owner: how the alpha reaches players, Early Access, price) |
| Steam capsule art (in-game shots) | agent; owner approves | first pass built from the trailer's 1080p stills, in `wip/capsule/`: `roamer-header.png` 920×430, `roamer-main.png` 1232×706, `roamer-small.png` 462×174, `roamer-vertical.png` 748×896, `roamer-library.png` 600×900. Layout is `wip/capsule/capsule.html`, re-rendered by `wip/capsule/shoot.sh`. Not made: the 3840×1240 library hero (needs a 4K shot). Sizes are from memory: check them against Steamworks at upload |
| Windows desktop wrapper for Steam (DEC-819) | agent builds; owner tests pads | built and on main (371eace8): `desktop/`, our own 0.2 MB window around WebView2 (the Chromium that ships with Windows); depot folder 43.6 MB, zip 30.2 MB, built from the Mac by `node desktop/build.mjs` into `wip/desktop/`. Proven only under an emulator: page, WASM, workers, sound, saves across a restart, quit. NOT proven: any picture, frame rate, pads, fullscreen, launch through Steam. The zip, `check.mjs` and `TEST-WINDOWS.md` are on the PC; its automatic check waits for the owner's yes in the PC session, pads are the owner's by hand. Biggest risk: pads when launched through Steam |
| Repo rename + web address move | agent, at the owner's command (push) | after the domain |
| Go/no-go drive | **owner** | last |

## 3. Cut to Later (DEC-810 rule 5)

FEAT-136 (Safari/Firefox pads), FEAT-188 (ridge silhouettes), FEAT-396 (second-act beats), FEAT-120's 13 todo rows,
FEAT-382/412/413/415/417, FEAT-388/393/416 (autoplay tooling), BUG-169 (Windows 144 Hz), BUG-285 (night stall, not
reproduced in 12 sessions — reopen if autoplay hits it), BUG-308, BUG-325/338 (UI scale ≥ 130 % at 720p), BUG-333,
the scrape recording (FEAT-120 card), ground bands (FEAT-418), FEAT-69 freight lists, the FEAT-400 dive's polish findings.

## Rules of the road

- Built + green (gates, smoke, autoplay) = closed. Owner looks are post-alpha feedback, not gates.
- Every `[DEFAULT]` is final. Agent calls go on one line in the ticket, no new record, no card.
- Owner-only: the name, anything public, money and accounts, the go/no-go drive.
