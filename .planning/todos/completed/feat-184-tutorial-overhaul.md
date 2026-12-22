---
id: FEAT-184
type: feature
status: closed
severity: major
opened: 2026-11-07
source: owner, 2026-11-07 tracker inbox
relates: DEC-146..154, DEC-111, DEC-058, FEAT-170 (today's tutorial evening at mom's), FEAT-147 (opening), FEAT-104 (stores: food is buyable),
  FEAT-93/94 (punctures, flats), FEAT-50 (fuel), FEAT-162 (wear and damage)
---
lane: A

# FEAT-184: the tutorial overhaul — alpha

## Next steps
Round 3 (owner's 2026-11-17 play-test) is built on `land/tut-round3` (DEC-359..363); owner: re-drive via the `tutorial-test-drives` card. Not in it: the tutorial seed re-search (gentler Larry's to station grade) and FEAT-254's menu defaults.
Slice 4 landed (5efe7acb, land/tutorial-1116); the tutorial was then rebuilt to the morning-start order under FEAT-229
(122a606f, DEC-304..308) and the owner's dialogue pass (1bf41b62, DEC-320..326). The tutorial's open items now live in
FEAT-229. Owner: look cards `tut-dialogue-look` (the lines) and `tutorial-test-drives` (the whole-tutorial playtest, open
until you sign off). Still owed: the intro expanded to 15 s - 1 min; words for `tut-snack`, `tut-snackcamp` and the
peanuts' price ($3 [DEFAULT]).

## Summary
The tutorial becomes the first part of every run: intro (the firing) → a card asking whether to play the tutorial →
the tutorial (mom's worst day, 24 in-game hours, ending back at the burger joint for the last paycheck) → free will.
Skipping always lands in free will where the intro ends. The first playthrough ever is on a fixed tutorial seed, and
the tutorial traps the player so a new player can never break it.

## Description

### The plan (from the owner's 2026-11-14 dive answers; the Decisions below quote them)

**The flow.** Intro → card → tutorial → free will (DEC-147).
- The intro is the firing at the burger joint, staged in the world (DEC-040, DEC-011). The owner offered to help
  expand it to 15 s – 1 min.
- At its end a card asks whether to play the tutorial. It is a System prompt (the game asking), not a character's
  line, so DEC-038's "no dialogue choices" holds.
- Before the card, the hold-M skip reads "hold M to skip tutorial". Once the player chose the tutorial, or on the
  first playthrough ever, a completed hold asks "are you sure you want to skip the tutorial" first (DEC-148).
- Skipping always lands in free will, outside the burger place, when the intro ends. The boss hands over the last
  check ("and just so you have no excuse to come back here's your last check"), and the burger joint offers no job for
  ~18 h (DEC-152, DEC-150).
- No setting, no "always skip", no tutorial flag (DEC-148).

**The tutorial.** Mom is its voice: she tells the camp and the good deeds first, and Larry reminds you once (DEC-146).
It is today's worst day (the firing, mom's call, the key, the pump, the flat, the flat spare, the tow, the shop, the
night drive, the night at hers, breakfast, her job). Then the last act is the burger joint for the final paycheck,
24 in-game hours after the firing (DEC-152). Mom's job is unpaid; the run's money is the last paycheck, paid at the
end; until then you have pocket change (DEC-150). Whether her casserole to Larry's stays before the paycheck is open
(DEC-153).

**The traps** (DEC-151), on the evening leg:
- fuel burns nothing and damage and wear are off;
- off the road, the truck is put back on it;
- at the evening's pump, mom makes you fill until the pocket change is gone: the handbrake will not let go while
  there is money and room in the tank;
- the shop's mounted tire is on mom (the tow already was).

**The world** (DEC-149, DEC-111). The tutorial is on one fixed seed. The first playthrough ever is on it too, intro
included, so a first-timer has one load whatever they pick. Later runs are random as before (DEC-058).

**Not now.** The optional per-mission lessons: after alpha (DEC-154).

### The landings
1. **Landing 1 — built (Lane A, 2026-11-14):** no setting, the skip prompt and its confirmation, the first-playthrough
   mark, the traps, pocket change with the paycheck at the tutorial's end. Nothing here depends on the open questions.
2. **Landing 2 — after the follow-up dive:** the card, the skip landing at the burger place, the burger shop as the
   last act, the 24 h, the menu's "tutorial" button retired and the tutorial saving as part of the run.
3. **Landing 3 — after the seed pick:** the census over candidate seeds, the owner's pick from screenshot sheets, a
   gate pinning its beats, the first playthrough on it.

### History: the plans before the 2026-11-14 dive (superseded where the Decisions below disagree)

Owner, verbatim: "The tutorial could probably be expanded It doesn't tell you how to change a tire, it doesn't tell
you how to eat food from your inventory, it doesn't tell you how to refuel at a fuel station It doesn't tell you about
wear and damage mechanics, etc. I think we expand it to be a bit longer Maybe you suffer a flat tire and have to change
it Maybe you have to go purchase a new spare or something And I'm not sure all of this will even make sense to happen
in the randomly generated world Maybe we should freeze a seed for this purpose or custom build a world to put all the
points of interest closer together So it's more manageable or something In general, tutorial needs and overhaul I'd
like to mark it to do before alpha"

Listed in MILESTONES.md § Release cuts → Alpha (owner: "before alpha").

#### The plan — three choices for the owner (Lane A, 2026-11-07)

**What today's tutorial teaches.** The firing at the burger joint, then mom's call. The evening drive home is the
"safe leg": the clock holds and nothing wears. On that drive it teaches the gas, brake and steering, the damage screen
(V) halfway, and parking with the handbrake near hers. Then the night at mom's, breakfast, her job card and the map,
the casserole to Larry's, and Larry's welcome (the deeds, the camp). First-use cards cover the rest the first time it
happens: the pump, the auto shop, sleepiness and camp, the rank bar. Nothing teaches a flat, the spare, eating from
the inventory, a refuel as an action, or what wear does.

**What is cheap to build.** A flat on cue is one flag on one corner (`damageModel.flat`), so a scripted puncture costs
almost nothing in any world. The routes to "the nearest gas station / auto shop" use the planner every job already
uses.

##### Choice 1 — the lessons, in order

Recommended order. **New** marks a lesson that doesn't exist today.

*The evening, on the safe leg (no clock, no wear):*
1. **New: the ignition.** Hold I to start (today the first card is the pedals).
2. The pedals, steering and the GPS line (today's).
3. **New: refuel.** The tank starts low and the way home passes the nearest gas station: park at a pump, fill, pay.
4. **New: the flat.** Halfway home a tire goes flat on cue. Pull over and park, open the damage screen (V), read the
   flat corner, fit the spare. This replaces today's halfway card, and it teaches **wear and damage** on the same
   screen: the bars, their colours, what wears and what breaks.
5. Park at mom's and sleep (today's).

*The morning, on the real clock:*
6. **New: eat from the inventory.** Breakfast becomes an action: open the inventory (Tab) and eat one of mom's packed
   lunches, or press its quick key. Today the breakfast is automatic.
7. Mom's card and the map (today's).
8. **New: buy a spare.** You are riding on your spare. Her card sends you by the nearest auto shop on the way to
   Larry's: park in the bay, buy a mounted tire (the shop card already explains the shop).
9. The casserole to Larry's, and his welcome (today's).

The first-use cards stay for everything after: the job board, the rank bar, a store, camp, the camp's requisition.

*Alternatives:* put the flat on the morning drive instead (real stakes, real clock); drop the spare purchase and leave
it to the shop's first-use card (shorter); add a store stop for food (FEAT-104 made food buyable).

##### Choice 2 — the world

| | **(a) The run's own world** (recommended) | **(b) A pinned tutorial seed** | **(c) A hand-built tutorial world** |
|---|---|---|---|
| What it is | The tutorial plays in the random world the run uses. Its stops are whatever is nearest: the nearest pump, the nearest auto shop. | One fixed seed, chosen because its stops sit close together. Every tutorial player gets that world. | An authored little map: its roads, ground and places laid by hand. |
| The player learns | Their own home: mom's, Larry's, the roads they will drive all run. | A world they leave. The run is a different world, so mom's and Larry's move. Or the tutorial world *is* the run, and every player who takes the tutorial plays the same world. | A world they leave, the same as (b). |
| Cost | Moderate. The scripted flat; routes via the nearest stops; the new cards; a census and a gate (like the casserole's) that every stop plans within a distance budget on random seeds. | Moderate. Pick and pin a seed, plus a gate on its distances. The story opening has to choose: it plays twice, or only in the tutorial world. | Large. The world is procedural end to end (roads routed, ground carved, places sited on pads). An authored world needs its own roads, ground and placement, a loader, and upkeep every time the world systems change. Weeks, not days. |
| Risk | The distances vary by seed. Some seeds may put the pump or the shop far off. The census measures it; past a budget, that lesson falls back to its first-use card. | Every world-generation change reshuffles it. BUG-121 moved every region once today, and BUG-131 moved houses. The gate catches it, and then a new seed has to be picked. | Highest. A second world to keep working. |
| The no-default-seed rule | Kept. | Your exception. | Your exception. |

**Recommendation: (a).** It teaches the world the run is played in, keeps one world, and needs no new world pipeline.
The scripted flat and the "nearest stop" routes make it manageable on any seed. Before building, I'd measure on random
seeds how far mom's is from her nearest pump and auto shop, so the distance budget is set from numbers.

##### Choice 3 — its length

Today's tutorial is roughly 10–15 minutes played, an estimate, not timed.
- **(a) +5 min:** add the ignition, the flat, the refuel and eating (lessons 1, 3, 4, 6). No shop errand.
- **(b) +10 min (recommended):** all nine lessons, the spare purchase included. The refuel and the shop are stops on
  drives the tutorial already makes.
- **(c) A full first day:** (b) plus a store stop and a night at camp.

The hold-M skip stays (owner, 2026-11-06). The words on every new card are the owner's (FEAT-148); placeholders until then.

#### Owner, 2026-11-07 (feat184-plan + inbox)

feat184-plan, verbatim: "I like the suggestions. I think we should try to make the tutorial a humorous story about the
main character having the worst day ever. I think it could be comedic that you get fired from your job, start driving
home, get a flat tire, Change it yourself, but the spare is also flat Then have to use the recovery menu to call a tow
truck Since so much time passes you have to drive home in the middle of the night, and it's dark and dark, etc.
Definitely still work in those lessons that you had in there i.e. Starting the engine GPS getting gas Damage screen
Buying a new spare Etc"

Inbox, verbatim: "Additional thoughts on the tutorial. Skipping the tutorial should completely clear it. For example, I
thought it was really slick that the first time a rank timer appears, we explain what it is, but it appeared after I
had already skipped the tutorial by canceling mom's first mission. And it's unacceptable to show it to a player who's
seen it before, who intentionally wanted to skip the tutorial. This ties into my thoughts about making the tutorial a
self-contained session. I think we might also allow players to check an option in settings to always skip the
tutorial. Or even after the first time you see the tutorial to enable permanent skipping of the tutorial unless you go
into the settings and press something specifically to be able to see the tutorial again. It should only really be
needed once And to supplement it, we'll have a help section that explains the mechanics to the players, but that's a
distant goal"

#### The beat sheet — the worst day ever (Lane A, 2026-11-07, from the owner's answer)

The run's own world (choice 2a) and about +10 minutes (choice 3b), per the owner. Every card's words are
**PLACEHOLDER**: the words are the owner's (FEAT-148). Each beat names its lesson, its trigger and what it leaves
behind. "Today" marks a beat that exists and stays; **NEW** marks one to build.

| # | Beat (the story) | Lesson | Trigger |
|---|---|---|---|
| 1 | Fired at the burger joint, 6 pm, day 0. *Today.* | — | a new run |
| 2 | Mom calls: come home. *Today.* | — | the firing's cards end |
| 3 | **NEW** The truck won't start until you turn the key. | **The ignition**: hold I | mom's call ends; the engine is off |
| 4 | The road home, the GPS line on it. *Today's driving card.* | **Driving, steering, the GPS line** | the engine catches |
| 5 | **NEW** The gauge is on E, of course. The line runs by the nearest gas station first. | **Refuelling**: park at a pump, hold to pump, pay | the run starts with a nearly empty tank; the evening's GPS goes via the nearest station; the pump's card plays there |
| 6 | **NEW** Halfway home, a tire goes flat. | **The damage screen (V)**: the flat corner, the wear bars and their colours, what wears and what breaks. Then **fit the spare** from there | scripted: a flat on one corner once the truck is past half the drive from the station to mom's |
| 7 | **NEW** The spare is flat too. | **The recovery menu (X)**: call a tow | fitting the spare reveals it (the spare starts flat this run) |
| 8 | **NEW** Towed to the nearest auto shop. Hours go by. | **The shop**: buy a mounted tire and fit it (the service screen). *Buying a new spare.* | the tow lands at the shop; the screen opens on the Parts Shop with a tire on the shelf |
| 9 | **NEW** It's the middle of the night now, and dark. Drive home. | **Headlights** (L), and the GPS in the dark | leaving the shop; the tow and the shop moved the clock to ~midnight |
| 10 | Park at mom's and sleep. *Today.* | **Parking, the handbrake, sleep** | near hers |
| 11 | **NEW** Morning: eat something. | **Eating from the inventory**: Tab, or a quick key, a packed lunch | waking at hers; breakfast is no longer automatic |
| 12 | Mom's card and the map. *Today.* | **The job card, the map** | breakfast eaten |
| 13 | The casserole to Larry's. *Today.* | **The rank bar** (its first-use card) | the job starts |
| 14 | Larry's welcome and the camp. *Today.* | **Deeds, the expedition camp** | the casserole's result card |

**The evening stays safe**: the clock holds while you drive, nothing wears. Beats 7 and 8 move the clock on purpose
(the tow and the shop), which is what makes beat 9 night.

**Defaults for the owner** (`[DEFAULT]` until answered):
- **The tow is free** (mom's friend drives the tow truck). **The tire is paid** from your last paycheck: one real
  purchase in the tutorial.
- **The flat is on the front-left corner**, and the spare is the jalopy's own, flat.
- **The tank starts at an eighth**: enough to reach the nearest station, not mom's.
- **If the nearest station or shop is far** past a distance budget (set by the census in stage 2), that beat is
  skipped and its lesson is left to the first-use card. The story still reads, because the flat and the tow still
  happen.

##### Skip, and the setting (the owner's inbox note)

- **Skipping clears the whole tutorial for the run**: every lesson card and every first-use card (the rank bar, the
  pump, the shop, sleep, camp). This is already true in a run (`_tut` checks the skipped mark, and the save carries it).
  The owner's rank-bar card came from cancelling mom's job, which BUG-117 removed.
- **NEW: Settings → "always skip the tutorial"**. When it is on, a new run starts where a skip lands (below), with no
  tutorial cards. It switches **on by itself** after the first tutorial is finished or skipped, and stays in this
  browser. Turning it off in Settings plays the tutorial on the next new run.
- **Where a skip lands — owner, 2026-11-07 22:51Z (tracker inbox, verbatim):** "Skipping the tutorial should actually
  land you at Larry's house with the mission complete I hate having a bunch of extra button clicks and typically I just
  teleport there anyway." **Built (Lane A, 2026-11-08):** a skip (the M / View hold, or the setting) sleeps the night at
  mom's as before (07:00 day 1, fed, her three lunches), then posts the casserole and **completes it on the board**
  (`_deliverFirstJob`: take + complete, no drive, no result card; BUG-117 left it no pay and no deed, so nothing
  settles). The truck is seated on the road in front of **Larry's** (startSeat, BUG-135). It replaced "mom's door, the
  casserole in hand". `[DEFAULT]`s: the clock stays at 07:00 (no drive time spent); **Larry's welcome + the run intro
  still play** — they carry the run's rules and the camp's direction for this seed, and the owner already saw them
  after every casserole. If those cards should go too on a skip, say so: it is one line.

##### Stages (each lands on its own)

1. **Skip and the setting**: "always skip the tutorial", on after the first finished or skipped tutorial.
2. **The census**: on random seeds, the distances joint → nearest pump → mom's, and the nearest auto shop from the
   route home. Sets the beat 5 and beat 8 budgets.
3. **Beats 3 and 5**: the ignition card; the low tank; the GPS via the station; the pump lesson in sequence.
4. **Beats 6–8**: the scripted flat; the damage-screen lesson; the flat spare; the recovery menu; the tow to the shop;
   the shop lesson.
5. **Beats 9 and 11**: the night drive (headlights) and breakfast from the inventory.
6. **The smoke's opening step** rewritten for the whole sequence, timed against the +10 minutes.

##### Stage 2 — the census (Lane A, 2026-11-07; `wip/feat184/census.mjs`, 12 random seeds, story regions)

| | min | median | max |
|---|---|---|---|
| the drive home, joint → mom's | 0.74 km | 2.85 km | 4.65 km |
| joint → the nearest gas station | 1.03 km | 4.03 km | 7.06 km |
| the detour via that station, over the drive home | 1.06 km | 5.80 km | 7.79 km |
| halfway home (the flat) → the nearest auto shop | 0.79 km | 1.91 km | 2.67 km |
| that shop → mom's | 0.35 km | 1.83 km | 3.21 km |

- **The tow to a shop always fits.** The nearest auto shop is within 2.7 km of the flat on every seed.
- **The station often doesn't fit.** Its detour is longer than the drive home itself on most seeds. With the budget at
  **4 km** `[DEFAULT]` (≈ 3–4 minutes of real driving; the evening holds the clock), 6 of 12 seeds get the refuel beat.
  The rest leave refuelling to the pump's first-use card. Raising the budget to 8 km would bring every seed in, at up
  to ~8 km of extra driving.

#### Owner, 2026-11-08 18:27Z (tracker `feat184-look`: "changes") — the tutorial splits off from the run

Relayed by the orchestrator (cargame-c8). Verbatim:

> "My biggest immediate pain for me right now is having to skip the tutorial to go and assess other meaningful feature
> tweaks and updates I think what's in our best interest is to split the tutorial into its own menu option and leave it
> simply as an option for now so I can go and voluntarily test it Then build an intro that plays every single game that
> is easily skippable. Pretty much the intro cinematic plays where Billy gets fired then you drive to moms and sleep. once
> you wake up the player is in the game with free will. For alpha, we'll We have the tutorial play first thing And then
> it will appear as a main menu option thereafter We should enforce the player to play through the basic tutorial To
> clear the tutorial flag This will include all the main functions We should have a map, inventory, recovery screen
> campaign, food, tiredness, shopping, how to change a spare, etc. The goal is that it takes less than 10 minutes for a
> new player. Then we'll give the player the option of going to the main menu and starting their first game However,
> there should be optional content that essentially explains eachmission type and lets you drive through it as it
> gives tips. All of this tutorial content should happen on a fixed seed so we know the exact beats And can make sure
> no objective is too far away and that it plays smoothly. So to reiterate, the flow is brand new player drops into
> the game plays through the mandatory tutorial. This clears the tutorial flag and they have the option of Going back
> to the menu to start a new career game or continuing on with the optional tutorial content to help them better
> understand all of the systems. When they start a new game, there's always an intro cinematic and then a short scene
> setting drive to mom's house she feeds you and sets up the story. and then the player is on their own with free
> will faced with the run. For now, for testing, set the tutorial flag to complete so that I'm not faced with a
> tutorial every time I reload or clear the browser cache. Once you set this up, then I'll be ready to properly review
> the tutorial."

##### Built at once — the immediate pain (bd5a6a95, desk edit, NOT YET RUN: low-power hold)

- **A "tutorial" button on the main menu** (`#mm-tutorial`, between "new game" and "settings"). It starts a run that
  plays today's opening, whatever the tutorial flag says.
- **The tutorial never touches the career save** (`_tutorialRun` in main.js):
  - starting it does not delete the saved run;
  - it never autosaves;
  - its pause menu has no "save & exit": its ways out are "main menu" and the towel;
  - if it ends (a fatal crash, the towel), nothing is deleted.
  So the owner can try it and press "continue" on the career run afterwards.
- **Its world** is the URL's `?seed=` when one is pinned (the harnesses use `?seed=6`), else random. The fixed tutorial
  seed waits for the plan below.
- **The tutorial flag starts complete.** The flag is the settings key `skipTutorial`, and its default is now `true`.
  A reload or a cleared cache gives a new game that starts where a skip lands, with no tutorial cards.
  - A stored "no" from the settings page still wins.
  - The owner's browser already has it on, since the first skip turned it on.
- cdp-smoke: the `opening` step now plays from the new button, with the flag left complete, on `?seed=6`. It checks
  that a planted career save comes back untouched and that `__autosave()` refuses. The `story` step turns the flag
  off before it tests the hold-M skip.

##### Checked against DESIGN.md, opening.md and the earlier rulings — FLAGGED, not resolved

1. **Mom sets up the story; DESIGN.md and opening.md give that job to the uncle.**
   - DESIGN.md's 2026-10-23 pass, item (5): "the alpha story is three beats: the firing, the uncle (the tutorial's
     voice), the expedition camp".
   - opening.md: the uncle "is the way out after the firing", "the first person who gives the player a reason to drive".
   - Today the uncle is Uncle Larry (data/dialogue.js). His welcome after the casserole carries the run's rules and the
     camp's direction (`LARRY_WELCOME` + `RUN_INTRO`).
   - The note's intro ends at mom's wake with free will, and mom "sets up the story". Larry's beat is not in it.
   - Open: does mom now set up the story? Is the uncle still the way out? Where does the run's goal (the deeds, the
     expedition camp) get told?
2. **Every run's first paid job is the casserole to Larry** (FEAT-170, owner 2026-11-05: "every playthrough starts the
   first paid job as a delivery to larry's"; its acceptance line says the same). The note says free will from the wake.
   Does the casserole stay as the first job (offered, not forced), or go?
3. **Where a skipped intro lands.** 2026-11-07: "Skipping the tutorial should actually land you at Larry's house with
   the mission complete". The new intro ends at mom's at the wake. Does a skip land there (07:00 day 1, fed), or still at
   Larry's?
4. **The skip in the mandatory tutorial.** 2026-11-06: "the hold-M skip stays". 2026-11-07: "Skipping the tutorial
   should completely clear it". The note says "enforce the player to play through the basic tutorial to clear the
   tutorial flag". Read as: the hold-M skip moves to the career intro, and the mandatory tutorial has no skip. Confirm.
5. **The "skip the tutorial" setting** (2026-11-07 inbox: "allow players to check an option in settings to always skip
   the tutorial"). Once the career never plays the tutorial, the setting means nothing. Retire it, or make it "always
   skip the intro"?
6. **A fixed seed.**
   - CLAUDE.md: "there is no default seed"; "every world the player did not pick is random" (owner, 2026-11-05/06).
   - FEAT-184 choice 2 was answered (a), the run's own world, on 2026-11-07. The note reverses that to (b).
   - There is a precedent: FEAT-62's scenarios already pin whole worlds by seed (data/scenarios.js "THE SEED IS THE
     WHOLE WORLD"), behind a gate.
   - So this reads as the owner's own exception: the tutorial is not a game. CLAUDE.md wants a line naming it once
     ruled.
   - Risk: every world-generation change can move the tutorial's places (BUG-121 moved every region once). It needs a
     gate that pins its beats, and a re-pick when that gate fails.
7. **SM-INV-11's constraint (1):** authored beats are "staged in the world, not an abstract cutscene layer". The "intro
   cinematic" stays the in-world camera orbit the firing already uses. Confirm that no cutscene layer is meant.
8. **The release cut of the optional per-mission content.** DESIGN.md's 2026-10-23 pass, item (8): "the alpha is a
   polished demo: little content, but complete". Is a tour of every mission type alpha, or later?
9. **The worst-day story** (2026-11-07: fired → flat → the spare is flat too → tow → the shop → the night drive). It was
   the career opening's. Does it become the mandatory tutorial's story? Read as yes: the lessons it carries (spare,
   recovery, shop) are on the note's list.
- Not conflicts, recorded: the player character is named **Billy** (was "Jay" in the first record; renamed by DEC-343; for FEAT-148's words). "recovery screen
  campaign" is read as "the recovery screen, camping". "She feeds you" matches items.md ("the tutorial's night end fed,
  played or skipped, … three packed lunches (mom's)").

##### Plan for the rest — to the orchestrator before anything is built (2026-11-08)

Each stage lands on its own. Stage 1 waits on answers 1–3; stages 3–4 on answer 4 and the seed.

1. **The career intro, every new game, skippable.**
   - The firing (today's in-world orbit) → mom's call → the drive to hers → the evening at hers: she feeds you and sets
     up the story → sleep → 07:00 day 1, free will.
   - The drive stays the safe leg: the clock holds and nothing wears. It carries no lessons.
   - The worst-day beats and the lesson cards leave the career path. They move to stage 3.
   - Hold M skips from the firing to the wake (where it lands is answer 3).
   - Most of this exists (FEAT-170 stages 1–4, FEAT-184 stage 3/4's beats). The work is trimming and re-pointing, plus
     the story cards (placeholders for FEAT-148).
2. **The tutorial seed.**
   - A census over candidate seeds, like stage 2's census, for: a short joint → mom's drive, a pump, an auto shop and a
     store close by, and every POI type the optional content needs within a short drive.
   - The pick is pinned as data (`data/tutorial.js`), with a headless gate on its distances and roster, the same
     pattern as scenario-route.
   - The owner picks from a short list with screenshots (the world-gen rule).
3. **The mandatory tutorial (< 10 minutes) on that seed.** The worst-day story carries the lessons, in about this
   order:
   - the ignition, the pedals and the GPS;
   - the map;
   - the refuel (now always close: the seed guarantees it);
   - the flat and the damage screen;
   - the spare (changing a tire);
   - the spare is flat too → the recovery screen (the tow);
   - the shop (buy a spare);
   - the inventory and eating;
   - tiredness and camping (the night);
   - the morning.
   It ends on a card: **main menu** or **more lessons**. Finishing it, and only finishing it, clears the flag. The
   smoke times the whole run against the 10 minutes.
4. **First launch.** While the flag is not complete, booting drops straight into the tutorial with no menu. After
   that, the menu button. The flag's default flips back to "not complete" only when the owner says so; today it stays
   complete per the note.
5. **The optional lessons, one per mission type** (if answer 8 says alpha). They live on the tutorial seed, one entry
   each, on the FEAT-62 scenario list's pattern (a pinned world, a start, a job handed over), with tip cards as you
   drive: courier, haul, freight / fragile, papers, the requisition, demolition, the expedition. About a day each,
   after stage 3.

## Tracker
- [x] The plan, answered by the owner (the tutorial dive, submitted 2026-11-14)
- [x] Decision records DEC-146..154 (DEC-109 and DEC-110 superseded)
- [x] The follow-up dive answered (`FEAT-184-tutorial-flow.html`): DEC-153 settled, DEC-155..160
- Landing 1:
  - [x] No setting and no "always skip": the `skipTutorial` row and its auto-on are gone; the first playthrough ever is one stored mark
  - [x] The prompt reads "hold M to skip tutorial"; the confirmation when the player chose the tutorial or on the first playthrough ever
  - [x] Traps: no fuel burn on the evening, no damage (already), off the road puts you back on it, the pump until broke, the shop's tire on mom
  - [x] Pocket change through the tutorial; the last paycheck paid at its end
- Landing 2 (waits on the follow-up dive):
  - [x] The card at the end of the intro: play the tutorial, or skip
  - [x] The skip lands outside the burger place, with the boss's check, then Larry's call (placeholder words); no burger job until 07:00 day 1
  - [x] The played tutorial on day −1 → day 0 (DEC-159); the second load at the card, the random world back at the end (DEC-157/158)
  - [x] The last act: back to the burger joint for the paycheck, 24 in-game hours after the firing
  - [x] The main menu's "tutorial" button retired; the tutorial saves as part of the run
- Landing 3 (waits on the seed):
  - [x] No damage for the whole tutorial (DEC-151): no wear and no impact (armor, components, bends, a fatal crash) from the
    firing to Larry's welcome; free will unchanged (`DamageModel.held`, gate damage-contact-wiring §6)
  - [x] The census: 135 random seeds, 43 pass (`wip/feat184/seed-census.mjs`, `seed-score.mjs`, `seed-shot.mjs`, `seed-dive.mjs`)
  - [x] The owner's pick from the sheets: 822480141
  - [x] The pick pinned (`data/tutorial.js`); the menu's tutorial plays on it
  - [x] A gate pinning its beats (`test/tutorial-seed.mjs`)
  - [x] The first playthrough ever on it, intro included (a blank seed while `playedBefore` is unset)
  - [ ] The intro expanded to 15 s – 1 min (the owner's words)
- Slice 3 (the tutorial-slice2 card, 2026-11-15):
  - [x] Decision records DEC-236..239
  - [x] Larry's call: the owner's four cards, {dir} and {deeds} from the game (DEC-236); LARRY_CALL deleted
  - [x] Mom's errand: the pack by her steps (`data/tutorial.js` PACK_TOSS), the pick-up lesson, Larry's hand-over (DEC-238);
    a skip puts the pack back; gate `tutorial-seed` holds the toss in reach of her road and mom's → Larry's → the joint
  - [x] The snack at the gas station, eaten at a camping area (DEC-239): mom's few dollars pay (DEC-276), slice 4
  - [ ] The owner's words for mom's errand and Larry's hand-over (the paycheck's are in: DEC-277)
- Slice 4 (the tutorial-errand and tutorial-gates cards, 2026-11-15/16):
  - [x] Decision records DEC-276, DEC-277, DEC-281 (supersedes DEC-219), DEC-282
  - [x] The paycheck card is the manager's line, character for character (DEC-277)
  - [x] Mom's few dollars; peanuts at the station nearest Larry's (now on every gas station's shelf, $3 [DEFAULT]); eaten
    parked in the camping area nearest that station; then the joint (DEC-276)
  - [x] The reset's grace around places 20 m (DEC-281); mom's door shut while the pump is due, and no camp or truck sleep
    in the evening (DEC-282)
  - [ ] The owner's playtest of the whole tutorial (the "test drives" card, open until the owner signs off)
  - [ ] The owner's words for `tut-snack`, `tut-snackcamp`, and the peanuts' price
- [x] The smoke's opening step plays the whole sequence
- [x] Round 3 built on land/tut-round3 (DEC-359..363); smoke is the orchestrator's at landing
- [ ] Owner re-drive of round 3 (card `tutorial-test-drives`)

## Decisions
- 2026-11-15, owner (card tutorial-slice2, "changes"): Larry's four cards (DEC-236); "2. correct" (DEC-237); "3. lets have
  mom send you on a an errand to larry's - return his old pack. ... on the way to get their paycheck maybe the player needs
  to stop by the gas station or store to buy a snack and stops at a camping area to eat it. seems like enough." (DEC-238,
  DEC-239). Full words in the records.
- 2026-11-07 / 2026-11-08, owner: the earlier rulings are quoted verbatim in the history above (the worst day, skip
  clears everything, the skip lands at Larry's, the tutorial split off as a menu option). Where they disagree with the
  2026-11-14 answers below, the later answers win.
- 2026-11-14, owner (dive, story): "mom is the true tutorial. she tells you about the camp and good deeds first.
  the tutorial ends with you arriving at larry's. he reminds you about the camp and how to access their missions and
  beat the game which is an appropriate level of hand holding for a roguelike and not too intrusive" (DEC-146).
- 2026-11-14, owner (dive, first-job: "stays forced, free will after it"): "tutorial contains the casserole mission.
  free will happens after the tutorial. you begin every run with the same starting money (last paycheck) and mom's job
  is unpaid." (DEC-147, DEC-150; the casserole: DEC-153, open)
- 2026-11-14, owner (dive, skip): "chronological order is intro > tutorial > free will. at the end of the intro there
  is a card that asks if you want to play the tutorial. prior to the card, skipping is the same hold to skip we built
  but make sure it says "to skip tutorial". If you enter the tutorial or its the first playthrough ever it will have an
  additional confirmation "are you sure you want to skip the tutorial" since the player is new or intentionally chose
  the tutorial we need to safeguard from accidental skipping. skipping always lands you at free will (i.e. larry's)
  optimal load arrangment is load up the story seed before (or during if we can get away with it) the intro. if the
  player chooses tutorial, we then load the tutorial world. if they skip they're instantly at larry's. On first ever
  load we can load the tutorial seed so whether choosing to play the tutorial or skip it there is never a 2nd load
  screen (its ok that all players have the same first playthrough seed. we can also get rid of the menu option for
  always skipping the tutorial. i can help expand the intro to be about 15s-1m." (DEC-147, DEC-148, DEC-149)
- 2026-11-14, owner (dive, skip, "additional ticket/piece"): "instead of free will beginning at larry's it should
  start spatially and temporally wherever the intro ends (simplest is outside the burger place) this way whether you
  play the tutorial or not the cutscene drops you right into the world (instead of a jarring teleport to larry's with
  no context how you got there). my proposal: if you choose tutorial you end up going back to pick up your last
  paycheck from the burger joint, which replaces the casserole mission. if you dont play the tutorial your boss says
  "and just so you have no excuse to come back here's your last check". slight difference is no mission should be
  offered at burgers for ~18 hrs (till early next day)" (DEC-152, DEC-150; the casserole: DEC-153)
- 2026-11-14, owner (dive, lessons): "after alpha" (DEC-154).
- 2026-11-14, owner (tutorial-flow dive): loads "accept the second load" (DEC-157) · tutorial-world "load the random world
  at the end" (DEC-158) · day-count "same day number for both" (DEC-159) · burger-quiet "until 07:00 the next morning"
  (DEC-156) · casserole "the paycheck replaces it (Larry's reminder moves elsewhere)", note "larry calls you after you pick
  up your last paycheck (so right after you get free will). he offers you a side gig delivering papers. he reminds you of
  the expedition camp and good deeds." (DEC-153, DEC-155) · skip-goal "Larry calls after the boss's line" (DEC-155) ·
  menu-button "retire both with the card" (DEC-160) · exact-24h, no choice, note "ideally we fill it with a couple more
  lessons but tbh having trouble thinking of many. paycheck can set the clock if need be but maybe we can fit an actual
  camping lesson in here, talk about upgrades and assist items, load some cargo or something im missing to give the
  impression of a full day going by." · seed pick "822480141" (DEC-149).
- 2026-11-14, owner (dive, 5a skip moves): "change. first playthrough ever can skip the tutorial and there is no more
  flag. the skip text: "hold m to skip tutorial" is enough to suggest how to access the tutorial (wait)" (DEC-148).
- 2026-11-14, owner (dive, 5b setting): "no setting" (DEC-148).
- 2026-11-14, owner (dive, 5c fixed seed): "yes fixed seed" (DEC-111, DEC-149).
- 2026-11-14, owner (dive, 5d no cutscene layer: "as written"): "first boot intro cinematic is on the tutorial seed so
  its truly seamless on first play." (DEC-149; the in-world intro is DEC-040 / DEC-011)
- 2026-11-14, owner (dive, 5e worst-day story: "as written"): "this is already mostly built! lets change it so
  instead of the last act being going to larry's its to go back to the burger shop for your final paycheck. the
  tutorial should be exactly 24h ingame so whether you take the tutorial or skip it, its a seamless setting transition
  to free will / my feedback on current tutorial:its pretty good already. we need to disable fuel consumption on the
  way to the gas station so the player cant run out and get stranded. mom should force you to fill it up till you're
  broke. you shouldnt get your last paycheck until the end of the tutorial so you'll have pocket change and will run
  out of cash half tank. we need to do a good job of trapping the player in the tutorial so you drive off the road >
  reset. damage disabled so you cant break the truck. fuel disabled. fueling up you cant leave the pump until you spend
  every last dollar, etc. i got soft locked at the service station bc i had no money to buy a spare. that should also
  be "on mom"" (DEC-151, DEC-152, DEC-150)
- 2026-11-15/16, owner (cards tutorial-errand, tutorial-gates): "mom hands you a few dollars and you buy it" (DEC-276);
  the manager's line (DEC-277); "shrink the offroad reset grace area around POIs to 20m … otherwise keep it" (DEC-281);
  "both" gates (DEC-282).
- 2026-11-17, owner (card tutorial-test-drives, round 3), verbatim:
  > It shouldn't freeze the game during dialogues. We tell the player what to press but the game is frozen so they need to click through and then they're supposed to remember what they were supposed to press. I think we should gate any card that tells the player what to do should require them to do that action to clear the card. We need to adjust mom's control hint for parking brake to mention that the player needs to be at a stop before they can pull the parking brake.
  > The opening shot and proximity in the tutorial world are awesome. Unfortunately, the grade is a little bit too steep between Larry's house and the gas station. Expand the search and look for other great candidates
  > It should be mom giving you the gas tip instead of uncle Larry
  > Mom should remind you that you can check your gas in the gauge on the dashboard
  > Katie's advice about camping and how the vibe is composed is not very useful when the camping menu isn't open. If the player presses B and the truck is moving too quickly all they see is slow down to look for a campsite they don't see the camping bar not to mention that it could also be an not flat spot where they happen to open the menu in which case they're just gonna see the spot not flat enough warning
  > Some menus don't have a selection by default, for example, in the camping menu First nothing is highlighted until the player presses the d-pad. Do an audit of all UI menus and make sure that a button is always selected at default except for the main menu. Warn me if you think some things should default to nothing
  > When the player is reset in the tutorial they should always be facing the direction of the GPS
  > It's possible for the player to change their tire before checking it, which breaks the tutorial flow. Remember we have to lock players into all lessons with guardrails.
  > Reminder, we need to force the player to pick a specific amount of sleep at mom's in the tutorial. 
  > I think it would be better if the tutorial started in day zero and finished in day one and all runs started on day one. Base one is more familiar to people especially for a day counter in a video game. That fits in naturally with the gameplay loop and the tutorial can be day zero and I think it will Makes sense mentally
  > Larry should say the grease beard line from the intro On the first day when you drive to his house. In general, six cards for the player to click through is way too long in the beginning of the run so it should just be something brief from Larry like It's too bad you got fired. I have some work if you need it. Remember to check out the expedition camp. Like two cards at most.
  (DEC-359, DEC-360, DEC-361, DEC-362, DEC-363; the seed re-search and the menu-default audit are other tickets.)
- 2026-11-17, owner (card tut-dialogue-look): "Holding B you shouldn't reset you. Keep dpedray and R. We'll keep these for the tutorial because it is possible to get stuck without triggering the auto reset. " Inbox: "When the truck is reset in the tutorial it should be running. The player shouldn't have to start it again." (DEC-362)

## Open questions
- **The snack (DEC-239):** the evening's pump takes every last dollar (DEC-151), so the morning has no money for a snack.
  Rec: the snack is "on mom" like the tire (the shop's food line free on the morning leg), then the camp lesson: make camp at
  the nearest camping area and eat it there.
- **exact-24h** (no ruling): the owner allows "paycheck can set the clock if need be" and would like more lessons to fill
  the day ("an actual camping lesson … talk about upgrades and assist items, load some cargo"). Built default: the paycheck
  sets 19:30 (slice 2). A lesson proposal is on the orchestrator's owed line; nothing built.
- **Lines owed (FEAT-148):** Larry's call (`LARRY_CALL`, brief: the paper-route side gig, the camp, the good deeds); the
  paycheck card at the joint (slice 2).
- Lane B: once FEAT-212's cart lands, the tutorial's on-mom tire needs "check out" before leaving the shop. Not built against.

### Before the follow-up dive (answered 2026-11-14)
The owner asked for issues with the skip flow ("lemme know if there are issues with it in the next round"). Checked
against the code; the linked ones are written up as the follow-up dive `.planning/dives/FEAT-184-tutorial-flow.html`.
Each has a recommendation there.
1. **One world at a time.** The game holds one world (one road network, one terrain, one physics world), and the
   intro is staged in it, so the intro's world must be built before the intro. "During the intro" cannot happen.
   A returning player who picks the tutorial gets a second load at the card. *Rec: accept it; first-timers never see it.*
2. **Which world a played tutorial continues in.** It ends at the tutorial seed's burger joint; a returning player's
   run was a random world. *Rec: a run that plays the tutorial is played on the tutorial seed (as the first one is).*
3. **The day counter.** (Round 3, DEC-360/364: renumbered for the player's eyes only; every economy reader counts `econDayOf(day) = day - 1`, so nothing moved.) Costs ride the day (DEC-025: dayTier = 1.065^(day − 1), day 0 counts as day 1). A skip enters
   free will on day 0 at 19:30, a played tutorial on day 1 at 19:30. The tutorial player's first working morning is
   day 2 (1.065×) against the skipper's day 1 (1.00×), and stays one step up for the whole run. *Rec: both enter free will on the same day number;
   the tutorial's 24 h are the day before.*
4. **"Exactly 24 h".** The morning runs on the real clock, so the burger joint is reached at whatever hour.
   *Rec: the paycheck card sets the clock to the firing's hour (19:30), the way sleep sets 07:00.* The firing is at
   19:30, not 18:00 (FEAT-180), so "~18 h" without a burger job ends at 13:30, not "early next day".
   *Rec: say which: 18 h, or until 07:00.*
5. **The casserole (DEC-153).** "tutorial contains the casserole mission" vs the paycheck "replaces the casserole
   mission". *Rec: keep it (mom's unpaid job, Larry's one reminder), then the paycheck as the last act.*
6. **Who tells a skipper the goal.** Today a skip still hears Larry's welcome and the run intro: the one card that says
   what the run is for (the map shows the camp, nothing says why). A skip outside the burger joint meets neither mom nor Larry.
   *Rec: the run intro plays after the boss's line, as Larry's phone call (words yours).*
7. **The menu's "tutorial" button and the no-save rule** (2026-11-08). Once the card offers the tutorial in every run
   and the tutorial flows into free will, both are redundant. *Rec: retire both in landing 2.*

## Links
- The dive this ticket was planned from: `.planning/dives/FEAT-184-tutorial-rework.html` (answers in the owner's repo).
- The follow-up dive: `.planning/dives/FEAT-184-tutorial-flow.html`.
- Decision records: DEC-146 … DEC-154, DEC-111, DEC-058, DEC-040, DEC-038.

## Files
`src/main.js` (the opening, `_eveningLeg`, the skip, the pump, the traps) · `src/settings.js` · `src/service.js` ·
`src/economy.js` · `data/dialogue.js` · `test/cdp-smoke.mjs` (the story / opening steps) · `test/run-soak.mjs`

## Log
- 2026-11-16: DEC-343 names the main character Billy; the earlier working name "Jay" in this ticket is replaced. Docs only.
- 2026-11-07 / 11-08: the plan, the beat sheet, the census, stages 1–5 and the menu split (see the history above;
  hashes there).
- 2026-11-14: landing 1 built on feature/run-shape (Lane A): 115cf26b (ServiceCenter onMom / useMom: one tire on mom,
  the part once and its fitting once) · 913d0be2 (main.js: the `skipTutorial` setting and its auto-on removed,
  `playedBefore` in settings.js is the first-playthrough mark; the prompt "hold M to skip tutorial"; a completed hold
  arms "are you sure you want to skip the tutorial" for 5 s on a first playthrough or a menu-chosen tutorial, and a
  second hold skips; the evening burns no fuel; off the road and unparked outside a place's ring for 4 s of play, the
  truck goes back on the road; at the evening's pump the park lock holds the brake while pocket change and tank room
  are left (her "tut-fillup" card); a played opening runs on $3 of pocket change (economy.js withholdPaycheck), the
  $10 paycheck lands at Larry's welcome or on a skip (payPaycheck; Earned subtracts the pocket change)). Gates:
  service + economy gained FEAT-184 checks. cdp-smoke's story / opening / pad steps and run-soak's skip rewritten for
  the confirmation, the fill-up, the off-road reset and the tire on mom; NOT run on the branch.
  [DEFAULT]s: $3 pocket change, 4 s off-road, 5 s confirmation window, fuel off for the whole evening (not only to the
  station). [interim] The paycheck lands at Larry's until landing 2 moves the last act to the burger joint.
  Affected gates 38/38 green (`node test/run-all.mjs --serial`, wip/feat184/gates.log; cdp-smoke not run on the branch).
- 2026-11-14: landing 3 part 1 (Lane A): the tutorial's damage trap. Lane B found (BUG-168) that the evening skipped wear
  but not impact damage, so a crash on the safe drive still cost armor and could end the run. Now `DamageModel.held`
  (src/damage.js) holds the truck: `step()` wears nothing (the engine temperature and the effect multipliers still run)
  and `feedContact` tracks a burst but never lands it (no armor, no component, no bend, no `fatalImpact`). main.js sets it
  each step from `_inTutorial()`: a played opening (the firing heard, not skipped) until Larry's welcome, so the morning's
  casserole drive is covered too; after it (free will) nothing changes. The scripted lessons still work: the flat is set
  straight on `damageModel.flat` and the spare is an inventory flag, neither goes through wear or impacts; the damage screen
  (V) shows the jalopy's rolled wear. Side effect, on purpose: the evening used to skip `step()` whole, so the scripted flat
  never reached the physics (`publish`); held still publishes, so the flat corner now drives like a flat. The gear grind's
  damage-screen alert is off while held. Gate: damage-contact-wiring §6 (a 100 mph head-on held: nothing lands, nothing
  wears; released, the same hit kills). cdp-smoke's story step checks `__worstDay().held` on the evening (not run on the
  branch).
- 2026-11-14: landing 3 part 2 (Lane A): the tutorial-seed census. Per seed, headless, with the game's own planner
  (`MissionSystem.planOffer`, the calls `_planEvePump` and the tow make): joint → nearest station by road → mom's (the flat
  at the leg's halfway point) · the tow to the crow-nearest auto shop · shop → mom's · mom's → Larry's · Larry's → joint
  (landing 2's last act). Per driven leg: km, steepest pitch (% over 20 m), metres steeper than 15 %, tightest bend,
  junctions (deg ≥ 3), tunnels. Hard rule: the station's detour over driving straight home ≤ 2 km (the median is 3.3 km);
  then a penalty ranking. 300 seeds planned; the orchestrator paused the run at 135 (main's smoke needed the box), 43
  pass. Finding: nearly every seed's route has a 20–25 % pitch somewhere (42 of 43): the network's character, so the
  ranking counts the metres of it. The shortlist (4, map sheets with the legs drawn in the page by the same planner) is the
  dive `FEAT-184-tutorial-seed.html`; rec 822480141 (steepest 16.8 %, 155 m over 15 %, one road, 7 km). Scripts in
  `wip/feat184/` (seed-census / seed-score / seed-shot / seed-dive). Also: cdp-smoke's off-road wait 12 → 45 s (the reset
  counts play time, `_playedS`, which a loaded box accrues slower than the wall clock).
- 2026-11-14: the tutorial dive folded in (Lane A): DEC-146..154; DEC-109 / DEC-110 superseded; the issues checked
  against the code (Open questions; the follow-up dive).
- 2026-11-14: landing 2 slice 1 (Lane A, 34f2e8dc): `data/tutorial.js` pins 822480141; a blank seed on the first playthrough
  ever and the menu's tutorial (no `?seed=`) play on it. The skip lands outside the burger joint on the clock it was skipped
  at (no night at mom's), the board's first slot closed silently, then the manager's last check (BOSS_CHECK, the owner's
  line), Larry's call (LARRY_CALL, PLACEHOLDER) and RUN_INTRO. The joint's park trigger offers no job before 07:00 on day 1
  (its offers still show on the map). cdp-smoke's story step rewritten for it (not run on the branch). INFRA-15's WIP
  reverted (075d241d). Interim: a played tutorial still ends with the casserole and Larry's welcome until slice 2.
- 2026-11-14: landing 2 slice 2 (Lane A, b0e069a1..): the intro's card (#tut-card; its skip asks once more on a first
  playthrough); the firing on day −1, the morning leg to the joint, the paycheck card (PLACEHOLDER) sets 19:30 day 0 (a skip
  floors there too); a non-tutorial seed's "play" loads 822480141 and its end loads the run's world back (`returnSeed` in the
  save); #mm-tutorial / `_tutorialRun` / LARRY_WELCOME / the board's f0 slot deleted; `_jointQuiet` on every board reader.
  Gate `tutorial-seed` added. Gates: wip/feat184/gates-l2s2.log. cdp-smoke steps rewritten, not run on the branch.
- 2026-11-15: slice 3 (Lane A, 749a5a3f..): RUN_INTRO is Larry's four cards (DEC-236), LARRY_CALL gone; the starting pack
  leaves the truck at "play" and mom's toss puts it by her steps (`_tossPack`, idempotent on the poll); stops pack → Larry's
  → joint (`_errandStop`); a skip restores the pack. Gates in the landing request; cdp-smoke's morning rewritten, not run.
- 2026-11-16: slice 4 (lane S, land/tutorial-1116, 532cd33b..): PAYCHECK = the owner's line; `safeNearPoiM` 20; the gates in
  `_atMomsHouse` / `_campPromptState`; stops pack → Larry's → snack → camp → joint (`_errandStop`; `tut-morning` marks the
  snack done), mom's cash a wallet top-up to the bag's price until bought; `bagOfPeanuts` in data/items.js and the gas
  station's shelf. cdp-smoke's morning buys and eats the snack. Gates 30/30 (wip/tut-1116/gates.log); cdp-smoke boot,opening PASS (wip/tut-1116/smoke6.log).
- 2026-11-15: (lane U, land/clock-1116, 31389939) DEC-290: the flat's HUD line reads "pull over and check your tire with" +
  the damage screen's keycap (V / pad B, park-badge.js keycap). BUG-181 (f26b0d77): X in the evening plays tut-tow first and
  the recovery menu opens as it ends. cdp-smoke boot,opening PASS with the new tow-card assertion.
2026-11-16 (bookkeeping sweep): box "smoke opening step plays the whole sequence" ticked: 03fe4c37 / 122a606f walk the rebuilt order; full smoke PASS 33 steps incl. `opening` (wip/orch/smoke-1116-fresh2.log). Slice 4 merged 5efe7acb.
- 2026-11-17 lane a: round 3 built on land/tut-round3 (action cards `until`, tire lock, reset, day 0/1, Larry's two cards, View hold). Affected gates run; cdp-smoke steps updated for the day numbers and waiting cards, not run.
- 2026-11-17 lane a (land/tut-round3): the renumbering moves NO economy number (DEC-364, draft). Everything keyed on the day number reads `econDayOf(day) = day - 1` (economy.js): dayTier + terms via main.js getDay, expeditionGrade (run-end), stationPriceFactor (fuel jitter), the moon phase; offer-board's minDay gate reads `floor(bornH/24)` (was +1, clockH is 24 h higher now). Also found and unaffected: runLog's day stamps (new numbers only), the midnight overlay (relative), the HUD clock/offer deadlines (display). Main vs branch, same elapsed time since free will opened (grades B,B; minDay 3 gate at 12:00):
  | run-day | main day | branch day | tier main | tier branch | grade m/b | minDay 3 m/b |
  | 1 | 0 | 1 | 1.00 | 1.00 | S/S | no/no |
  | 2 | 1 | 2 | 1.00 | 1.00 | S/S | no/no |
  | 3 | 2 | 3 | 1.07 | 1.07 | S/S | no/no |
  | 4 | 3 | 4 | 1.13 | 1.13 | S/S | yes/yes |
  | 5 | 4 | 5 | 1.21 | 1.21 | S/S | yes/yes |
  | 6 | 5 | 6 | 1.29 | 1.29 | S/S | yes/yes |
  | 7 | 6 | 7 | 1.37 | 1.37 | S/S | yes/yes |
  | 8 | 7 | 8 | 1.46 | 1.46 | A/A | yes/yes |
  | tutorial | -1 | 0 | 1.00 | 1.00 | S/S | n/a |
  Pinned in test/economy.mjs (DEC-364 check) and test/offer-board.mjs (LSD early/late split now at bornH 72, 4-day window). tools/run-log-summary.mjs labels day 0 "(tutorial)"; its hour maths was day-offset-free. OLD SAVES: a pre-round-3 free-will save (day 0+) loads with the day counter one lower than a new run's and costs one tier lower per day (econDay = day - 1 on the old number); an old mid-tutorial save (day -1) stays in the tutorial and ends it at the new free-will clock. No migration written (dev saves, no player has one; a few lines would not cover offers' bornH and fedUntilH).
- 2026-11-17 lane a: cdp-smoke fixed for round 3 (the key, V, the spare try, L, park, breakfast, skipMenus' key); full smoke result in the lane report. pad-e2e's two View-hold resets now hold D-pad right.
- 2026-11-20 lane a: DEC-470 — LARRY_PACK is five in-person cards (owner's greasebeard line, three [DEFAULT] cards awaiting the owner's edit, the DEC-322 pack line); no expedition-camp mention. Nothing keys on the card count: the pack stop ends when `larry-pack` is seen (main.js 4790), as before. Proof owed (held for the demo): tut-gate.
- 2026-12-21 — closed under ship mode (DEC-810): tutorial built and on main; the remaining tutorial work was superseded by FEAT-403 (slices on main c0125493, c1d35c70).
