---
id: FEAT-326
type: feature
status: closed
severity: major
opened: 2026-11-23
source: owner, 2026-11-23 — "Then we'll have to come up with a better boss fight."
---

# FEAT-326: The blasting run — one boss mission for the arc trial

## Next steps
- **Slice 15 built** (the owner's 11-28 drive, DEC-527..530, 533; Log 2026-11-28 slice 15): the start hour from par to 21:18, the
  boss HUD (road left at the top, Charges row, a Clock row from 90 s), the preparation card at any hour (3/4 tank, power vs the V6,
  HD or off-road suspension, energy frozen through the wait), emergency gas + all four packs at the camp, the way out arms the edge
  return (the barrier hole), boss lines in the run log. Owner drive on :3889; read the file with `node tools/run-log-summary.mjs`.
- Owner calls still open: par's tightness (DEC-527 "we can work on actual passing time later": the slice-15 Log has his two runs
  against the derived start), the placeholder words (`PREP_TEXT`, the HUD rows, the take/fail lines), card calls 3, 5, 8.
- Road smooth at slide sites: built (Log 2026-11-29, gate `boss-deck-smooth`); owner drive on :3889 + the 3 m dig call.
- The load (DEC-532, ASSET-94): built, strapped at the take (Log 2026-11-29 load); owner look on :3889.
- Not built, owner rulings waiting: charge juice (FEAT-341);
  tire strength (DEC-531, FEAT-340); the AT pops on rubble (BUG-281).
- Lever 3 (`land/feat-326-rock-rest-cost`) awaits landing; the prototype branch is built on it.

## Summary
One pass-or-fail mission replaces the 5-mission expedition camp ending in the arc trial (FEAT-325). The player
drives a fixed-par stretch of road closed by five rock slides, throws charges to break each slide, and threads the
truck through the gap before nightfall.

## Description
The owner's goal is a run in three parts: maintenance days, upgrade days, boss. The boss must make the upgrades
feel necessary, "otherwise players might just hoard the cash", yet "always feel possible to win".

Design as agreed so far (owner's answers, 2026-11-23):
- **Goal.** Reach a party of the expedition that is cut off past the slides. "Reach the cutoff party is a compelling
  goal. I do like that it justifies only a truck wide passage is necessary."
- **Premise.** The slope is still moving. What is cleared by day is buried overnight, so the run goes end to end in
  one day. Owner: "yes".
- **Clock.** Nightfall, the existing day clock.
- **Why the player.** "you earned your reputation as a driver and nobody in the camp is confident enough to drive
  this mission themselves." The gate stays 6 good deeds (DEC-120).
- **Retry.** Failing does not end the run. "this mission is pass or fail. it cant cost you anything but the mission
  attempt." The truck keeps the damage it took; the charges are issued again. A crash can still end the run.
- **Ends on arrival.** No return leg. "we can sell the idea that the crew helped clear the rest of the rubble."
  All rubble is deleted on completion.
- **Slides.** Five. "The more consistency we can find across runs, the better." Par is held constant: "a steeper
  mission is allowed to be shorter than a flatter one."
- **Length.** "2x-3x a normal mission / all day."
- **Charges.** "more like 12 and slides requiring more than one charge to clear." Out of charges, the player may ram
  through: "as long as you can drive through you get the point."
- **Rocks.** "model larger rocks and have ~7 different sizes. The explosive could also split large rocks into smaller
  rocks. Then if it hits a small rock directly it just deletes it."
- **Rock shape and scale** (owner, 2026-11-23). Today's slide rocks are "mere pebbles in the road. By design if a
  player slows down to 15 miles an hour there is little to no consequence to driving over them." "The current size
  of rockslide rocks should be the smallest or second smallest of all the eventual rockslide rocks." Being round,
  "they won't naturally settle well into a pile … it could be difficult to construct an actual road block". The
  blasting rocks are to be "more oblong rocks that are somewhat stackable in varying sizes. This keeps the rockslide
  more condensed." The round rocks STAY for the live slide: "I do want to keep these round ones for the live rock
  slide effect of it trying to nail the player. I don't want to drop that feature."
- **Prototype first.** "Let the agent build whatever the most accessible prototype is so that I can try it out and
  then plan to modify the rocks."
- **The loop.** "you throw the charges ahead of you and it breaks the rocks apart in a way that leaves a narrow gap
  … aim, throw, identify the opening, and maneuver the truck through it really quickly."
- **No fragile, no shock limit on the load.** "drop shock limit in favor of driving over rubble." The rubble tests
  the suspension and gives the lift kit a use.
- **Heavy load.** The standard suspension must manage it but struggle, so heavy-duty parts are the implicit
  recommendation.
- **Preparation card.** Before the mission, a card compares the truck's parts and condition, and the player's food
  and rest, against a recommended list. The player may go regardless. Wording is the owner's.
- **Explosions that push rigid bodies** are wanted beyond this mission.
- **The bypass guard.** More than 25 m from the road's edge for 5 s and the attempt is called off, after a warning.
  No teleport. Owner: "yes", "good". A reset to the road during the mission fails the attempt: "fail". Fixed rocks
  beside a slide are dressing only. The 25 m and 5 s are starting values to tune from the owner's first drive.
- Dropped: liquid cargo ("kill liquid"), the relief run, the gauntlet.

### Architecture v2 (owner, 2026-11-27, live in the terminal — not built)
The owner's frame, his words: "We changed the design of the world map so the crisp circle is not shown but instead a fog
of war enshrouds the edges of the map. Barriers are drawn at all but one road that leads out of the region. The
expedition camp is a couple kilometers up that road and also drawn on the map with that leg. Whenever the player drives
this leg, the engine throws the small live rock slide at them 3-5 times on the way to the camp. The player is allowed to
visit the camp without getting the six good deeds but there's no mission for them when they get there. The final mission
extends from a spur at the expedition camp which the location is chosen for its boss slide candidacy … the boss road is
not drawn on the map. Then we relax the slope requirements for boss slides such that we can generate a six to nine
kilometer final mission along which five slides are generated. The slides load in at a distance equal to the low quality
render distance. We budget four charges per slide."

Settled in three rounds of questions:
- **Map.** A fixed soft fog edge replaces the circle. The whole region is visible from the start. The camp leg and the
  camp are drawn through the fog. The boss road is never drawn; the GPS line still guides along it.
- **Open exit.** Every exit is scored by the ground beyond it; the one with the best run of slide ground opens.
- **Closed exits and the boss spur.** "use the existing soft barrier prop with reset teleport for all exit roads and the
  boss road." The spur's barrier stands until the mission is taken (6 good deeds, DEC-120).
- **Camp leg.** A ROUTED road, a couple of km, placed and shaped for live-slide candidates ("since we route the leg i
  expect there should be plenty of candidates. this should also allow the search to be speedy"). 3 to 5 small live
  slides (the round rocks) on every drive, both ways, from day one.
- **Boss road.** A NEW dead-end road, 6 to 9 km, from a spur at the camp to the cut-off party. Five sites are picked
  first; the road is routed through them.
- **Site rule.** No hillside needed: "its ok if the rocks just drop onto a road over a crest." What a site needs is a
  barrier to skipping: a slope of 1 (45 deg), up or down, on both sides, 3 m measured up the slope, inside the stretch
  the static shoulder rocks close. "if a player can organically wallride around the slide that's fine, we can adjust the
  static rock sizes to make that a skilled play."
- **Earthwork.** The boss road may dig itself in up to 3 m to make those banks ("we can dig the road down to create the
  slopes that contain the rock slide and prevent skipping"). Other roads keep their rules.
- **Charges.** 20, all issued at the start (was "more like 12").
- **Load-in.** A slide builds at the low-quality render distance (was 250 m).

Records (2026-11-27): DEC-507 (this architecture; replaces DEC-425), DEC-508 (story builds no roads INSIDE the region;
replaces DEC-055), DEC-509 (soft barrier, roads trimmed shortly past the edge; replaces DEC-013), DEC-510 (camp placement;
replaces DEC-424).

Second round, same day:
- **The end.** "cut off party is a model. two heavy duty 2wd work trucks and some tents. truck is beat up" (an asset ticket).
- **Length and clock.** 8 to 10 km, set by par. "steeper mission is allowed to be shorter" is retired. Then time is added
  for the slides: at each one, the time to stop, throw 3 charges and accelerate again.
- **Tutorial.** Same build on the tutorial seed; the tutorial never drives the leg, so no slide appears. Slides are a
  surprise: nothing names them to the player except the road signs.

Third round (DEC-511):
- **Clock.** A set start hour = nightfall minus (par time + five slide allowances). Taken earlier, the game timeskips
  to that hour. Nightfall ends the mission.
- **Fail.** Back at the camp at 22:00 the same night. The camp has a bed like mom's; cook, eat, sleep, go again next morning.
- **Camp shelf, open before the deeds.** Performance upgrades. Always: off-road tires, a lift, beans, coffee, potatoes.
  More often than elsewhere: hi-lift, compressor, power mods, backpacks, roof rack, light bar. The table is to be worked out.
- **First build.** Routing plus a drivable boss, as a prototype.

Open: taking the mission AFTER the start hour ([DEFAULT] refused until the next morning).
Still open: the drop-side leak and the 30 km/h ram from slice 3 (the new static-rock sizing may absorb both).

## Tracker
- [x] Rigid-body ceiling researched and measured (§ Research: rigid-body ceiling).
- [x] Lever 3 built: the wheel query asks the engine's broad phase, the pose cache and debris sync follow the engine's move events.
- [ ] Census: how much the route's bends and grade still vary at constant par, over random seeds.
- [ ] Seven rock sizes (asset tickets).
- [x] Prototype slice 1 (physics core): one 150-rock slide, 7 oblong sizes, 12-point hulls, 12 thrown charges, split/delete (branch `proto/feat-326-boss`).
- [ ] Charges: throw, blast impulse, split and delete rules — the owner's drive of the prototype settles the [DEFAULT]s.
- [x] Route pick prototype (slice 3): `bossSites` / `legToCamp` in `src/boss-slide.js`, the slide built on story go-live's pick.
- [x] Route pick settled (DEC-507..510): the boss drives its own routed road; five sites are picked first.
- [x] Slice 4: trim, open exit, camp leg and camp, boss road through five dug-in sites, 20 charges, slides at 96 m, rubble cleared at the end pad.
- [x] The way out is never reset (corridor test, driven sweep in the proof); the leg goes through the world's road sites; boss road hidden on the map.
- [x] Road quality: every join of the leg and the boss road is a world deg-2 join (connector fillet, camber blend, weld); 0 kinks, min radius ≥ the region's on 9 seeds.
- [ ] Boss road go-live cost: 16 s on seed 2971426336 (was 25 s; a piece with no corridor at all costs ~9 s to find out); 4–9 s on the rest (was 3–6 s).
- [ ] The 30 km/h ram through a fresh pile (10 of 360 drives, all on the deck lines) — the owner's call.
- [x] Slice 5: the camp is a place (PARK spot), the deed gate (6 deeds → the mission; 18 charges on taking it), the boss road's barricade row + reset, 3–5 live slides per leg drive both ways, ROCK SLIDE signs.
- [x] Slice 6: the clock (start hour = nightfall − par − five slide allowances, early take timeskips, late take refused), fail and
  retry (nightfall, a reset, the bypass guard → camp at 22:00, slides rebuilt, rubble gone, damage kept), the camp's bed and shelf.
- [x] Slice 7: the fog map (no region ring; the open exit, the leg and the camp drawn through the fog; the boss road never), a barricade row on every
  closed exit (FEAT-154's rows; the old camp's road keeps its own), exits must lead into the region.
- [x] Slice 8 (DEC-524): start 06:30 on every seed; the director's arrival time reads the truck's lane at its own station; a boss piece
  boring past the region's longest bore is re-routed through a world site; the region roads' bulges past the line are spared.
- [x] Slice 9: census of 49 random seeds (`test/boss-census.mjs`); a boss road on every one (rescue), knoll sites refused, long straights and hairpin joins re-routed.
- [x] Slice 10: no story piece crosses or runs onto another road, the leg leaves its cut on the exit's grade, straights give way, the
  camp's exact row, the camp on any leg piece, a seed with no boss road re-rolls.
- [ ] Slide placement of five, rubble removal (built in slices 4–6; the owner's drive settles them).
- [x] Preparation card (slice 11, prototype; the owner's wording and thresholds pending).
- [x] Cut-off party model at the end (slice 12, prototype): pad, model, colliders; reaching the end still completes.
- [x] Slice 15 (DEC-527..530, 533): derived start to 21:18, HUD rows, prep card at any hour + new rows, camp shelf, barrier always returns, boss run-log lines.

## Decisions
- DEC-425 limits story rock slides to three expedition missions. Owner, 2026-11-23: "we can change or remove
  dec-425". The change that builds the boss writes the record that supersedes it.
- No decision record is written yet. These are trial-design answers; records follow if the owner adopts the trial.

- 2026-11-24, owner (cards feat326-rock-count-pick, feat326-collider-pick; DEC-491): "Let's see if we can get away with 150 rocks. I'd like to keep the less powerful machines in mind." 12-point physics shape for boss rocks: yes. And: "Is it possible to reduce our custom physics cost? I'm thinking we don't have to check with tire collisions with rocks if the rocks are Beyond a certain radius. What tricks does Box3D use and can we reuse those to make our physics costs even lower?"

## Open questions
- **Rigid-body ceiling.** Owner: "I know there are a lot of optimizations that could bring our max rigid body count
  up. For example, in the slide area we can grid it off into sections and rocks only have to check collisions with
  rigid bodies that are in neighboring cells. When the agent that is responsible for building rock slides looks
  into it, they should do research on this topic to determine what the right max number of entities is."
- Instant heal items in the boss: already instant everywhere in FEAT-325.
- Prototype slice 1 picks, all [DEFAULT] (the ticket is silent; `src/boss-slide.js` `BOSS`), for the owner's drive:
  - [DEFAULT] Throw: the existing throw key, F (hold to aim through the reticle, release), throws a charge while a boss slide stands. No new key.
  - [DEFAULT] **Pad binding: none yet.** The pad's throw (RB tap) only works on a paper route. Which pad input throws a charge is the owner's call.
  - [DEFAULT] Fuse: impact — it goes off on its first touch (road, rock, anything) once 0.15 s out, or at 4 s.
  - [DEFAULT] Direct hit = a rock whose surface is within 1.2 m of the charge. "Small" = the two smallest sizes (today's slide-rock size and the next): a direct hit deletes them. A larger rock splits into two of the next size down, side by side along its long axis.
  - [DEFAULT] Push: every rock within 4 m (to its surface) takes an impulse K · πr² · (1 − d/4 m), K = 5000 N·s/m², away from the charge (pressure on its cross-section: at 1 m the 5.8 t rock takes ~3 m/s, the 44 kg one ~17 m/s).
  - [DEFAULT] Charge: 2.5 kg, a red 0.3 × 0.12 × 0.12 m box; a 0.3 s orange flash marks the blast. No sound yet.
  - [DEFAULT] Slide: near face 40 m up the road from the truck, 12 m across (the 10 m deck + 1 m each side), a drop heap ~1.5 m mean fill that settles in ~6 s. Rocks lie flat, random yaw. Boss rocks are `hazard` like every rock (a hard strike can pop a tyre).
  - [DEFAULT] Rocks are placeholder blobs (rockGeo at 2 : 1 : 1.3), one shape per size; the physics shape is the drawn rock's 12 most spread-out vertices (DEC-491), so the hull sits just inside the drawn rock (75–100 % of its volume); the mass is the drawn rock's, granite at 2650 kg/m³: 44, 106, 215, 474, 978, 2185 and 5828 kg.
- Slice 3 picks (the route pick: `src/boss-slide.js` `SITE`, `bossSites`, `legToCamp`), all [DEFAULT]:
  - [DEFAULT] **The leg.** No design text names the boss's road. Stand-in: the shortest road route from the region's centre
    (the spawn) to the expedition camp, then the camp's own run (FEAT-103's connector). Which road the boss drives is the owner's.
  - [DEFAULT] **No site on the leg: no slide.** The prototype logs it and builds nothing (the debug button still works). The fallback is the owner's.
  - [DEFAULT] No bypass = on both sides, from 15 m before the heap to 15 m past it, a wall or drop within 24 m of the centre line:
    1 m steps each ≥ 45°, 2 m of them in a row. The source = the live slide finder's face (35° over ≥ 4 m) beside the heap.
  - [DEFAULT] Staging: 100 m of the same run before the heap, the heap's near face seen from every 10 m of it (eye 1.3 m).
    Clear: no tunnel, no junction or POI pad within 10 m, no stream channel or bank, 40 m from the run's ends.
  - [DEFAULT] Best site = the narrowest open ground between asphalt and wall on its worse side, then the higher source face.
  - [DEFAULT] The slide is built when the truck comes within 250 m of the site and the ground collider is under it.

- Slice 4 picks (`src/boss-slide.js` `SITE`, `ROUTE`, `buildBossWorld`; `src/road.js` `storyTrim`, `addStoryRun`), all [DEFAULT]:
  - [DEFAULT] Trim radius = region + 100 m (2600 m); a run with one end inside is cut at its first point past it.
  - [DEFAULT] Exit score = sites found (of 5) along a 7 km straight axis from the exit, then the total dig they need.
  - [DEFAULT] "3 m up the slope" read as 3 m of slant length at ≥ 45°. A dug bank is a plane at slope 1.2 (50°) from the 8 m core edge.
  - [DEFAULT] A site needs raw grade ≤ 10 % along its 44 m straight and no water; the straight is flat across (no camber) and dug 0.45 m past need (≤ 3 m).
  - [DEFAULT] The boss road starts at the leg's end node (the camp sits beside it, 20–400 m back); not a separate spur.
  - [DEFAULT] Charges are issued within 40 m of the boss road's start; the end pad completes within 20 m. Placeholder end pad: an orange disc.
  - [DEFAULT] The old camp's barricades within 60 m and on the open exit are dropped.

- Slice 5 picks (`src/boss-slide.js` `GATE`, `LEG`; main.js `_campGateText`), all [DEFAULT] unless the owner's:
  - PLACEHOLDER words (the owner's to write): before six deeds "come back when you have made a name for yourself"; the offer
    "park to take the run past the slides"; once taken "the road past the camp is open".
  - [DEFAULT] Taking the mission = parking in the camp's PARK spot with 6 good deeds; no card yet (the preparation card goes there).
  - [DEFAULT] The boss road's barricade row stands 20 m up it from the camp's node; a truck pushed past is reset ~5 m on, to 8 m
    short of the row facing the camp. The row stays open after the boss is done. Taking the mission is not saved: a reload closes the row again.
  - [DEFAULT] Leg slides: each drive rolls 3–5 arm points (uniform 3–5), ≥ 150 m apart, from 60 m past where the drive starts to
    400 m short of the far end; passing one arms the free-roam slide director, which takes the next candidate slope ahead at
    the truck's own speed. A drive = coming onto the leg, or turning round on it faster than 3 m/s. Under 5 m/s (18 km/h) no slide is released (the director's own rule).
  - [DEFAULT] A leg with fewer candidate slopes than arm points: an armed director keeps looking ahead (400 m) along the leg; what
    it never finds before the leg ends is not fired. No fallback slope rule.
  - [DEFAULT] ROCK SLIDE sign (DEC-512's model, taken from `land/feat-72-road-signs`): 40 m in from each end, travel-right, 7 m from
    the centre line. A bare model, no collider (FEAT-72's knockable sign path is not on this branch).
  - With a boss road the camp never opens the five-line requisition (DEC-052's requisition; DEC-425's flagged lines are replaced by the leg's drives).

- Slice 6 picks (`src/boss-slide.js` `CLOCK`, `slideAllowS`, `bossClock`; main.js `_bossTake` / `_bossFail`; `data/shop-stock.js` `expeditionCamp`), all [DEFAULT]:
  - [DEFAULT] Nightfall = sunset, 20:18 (sky.js `SUNSET_H`); full dark is 21:18.
  - [DEFAULT] Slide allowance = par's own reference (PAR_REF): brake from the par profile's speed at the site at 7 m/s², stand 3 × 3 s
    (three throws, the third's 3 s to let its blast clear), accelerate back at 3 m/s² against par's drag. The time lost against driving
    through at that speed: 11.4 / 12.7 / 14.1 s at 10 / 15 / 20 m/s; 13.5–18.0 s at the built sites. Not multiplied by PAR_SLACK.
  - [DEFAULT] Taking it after the start hour: refused until the next morning (after midnight the hour is early again). On seed
    2780614362 the start hour is 06:59, a minute before a run's first morning (07:00), so day 1 is always too late there.
  - [DEFAULT] Taking the mission = the camp card's "take the run" button (was: parking, slice 5). Parking at the camp now always opens its
    card: mom's face (her sleep path, vibe 0.5) with the run, the shelf ("shop", the store screen) and the cook buttons (potato, beans).
  - [DEFAULT] No bed during a live attempt (a night would sleep through nightfall).
  - [DEFAULT] A fail: nightfall, R, a lost life on the boss road, or the bypass guard. The guard counts only past the region's line, and
    measures to the boss road or the camp leg (so the camp is "on the road"); its warning is the throw readout's line, once a second.
    While an attempt is live the wall and the edge fade spare 250 m from those roads, so no teleport lands inside the warning.
  - [DEFAULT] The fail puts the truck in the camp's PARK spot at 22:00 behind the edge fade; the clock skips as awake time (energy and
    hunger pay for it). Not handled: a tow mid-attempt (the attempt runs on; nightfall fails it).
  - PLACEHOLDER words (the owner's): "the crew needs a driver past the slides", "a cot in the crew tent, an average night's sleep",
    "take the run past the slides · wait to 6:30 am", "the run leaves by 6:30 am: come back in the morning" (DEC-524: the hour is 06:30), "back to the road: the run is
    off in 5", "the run is off (nightfall): back at the camp, 10 pm"; the camp prompt "park to take the run, shop or rest" / "park to shop or rest".
  - [DEFAULT] The camp shelf: every weight in `data/shop-stock.js` `expeditionCamp` (the owner's tiers: his "more frequent" list Often 10,
    the rest of the off-road kit Sometimes 4, sport parts Rarely 1); it rolls on its own scale (every fill lands on one of its lines),
    so it shows ~4.3 rotating items as the auto shop does. Turbo and supercharger stay S-rank rewards.

- Slice 7 picks (`src/map2d.js` `FOG_*`, `_drawFog`; `src/boss-slide.js` `leadsIn`; `src/poi.js` `_campWallRows`), all [DEFAULT]:
  - [DEFAULT] The fog: the margin's blank paper (COLLAR_CREAM), clear to 60 m inside the edge fade's line (2410 m), opaque from 140 m past it
    (2550 m, short of the 2600 m trim), a smoothstep-like ramp between. Drawn over the map's furniture, under the job line, the waypoint and the truck.
  - [DEFAULT] The closed-road mark: a 14 px bar across the road at its barricade row, in the old region ring's orange over black; rows within 100 m
    of the line only (the boss road's row is not marked). The ring's centre tick and "Region boundary · 2.4 km" label are gone with it.
  - [DEFAULT] Trim kept at region + 100 m. Barriers are FEAT-154's rows at the planners' wall (2400 m), the edge fade 10 m past them (unchanged).
  - [DEFAULT] Zoom unchanged (6000 m widest): centred on the region the camp (~4.5 km out) is off the sheet; panning reaches it. No pan limit exists.
  - Found: a region road that bulges past the line and back (both ends inside) has no row (FEAT-154: a planners' road never gets one) yet the
    edge fade returns a truck past 2410 m on it: on 3 of 7 seeds, 2–4 such crossings. The owner's call whether those get rows or are spared.
  - Fixed: the old camp's road lost its wall row when the camp moved (2780614362: one closed exit unbarred); an exit whose inner end does not lead
    into the region could open (2415355188: the open exit was unreachable by road).

- Slice 8 picks (DEC-524; `src/boss-slide.js` `CLOCK.startH`, `bossClock`, `vias`/`boreMax`, `bulge`; `src/rockslide.js` `_latToTruck`):
  - DEC-524: the start hour is 06:30 on every seed. [DEFAULT] Taken after 06:30: refused until the next morning (unchanged). Par + the five
    allowances stay as a reported par finish hour: 18:02–19:50 on 6 seeds (5 random + 3358738440), 28–136 min of slack to nightfall (20:18).
  - Leg slides: no new number. The director timed its release with the truck's offset across the road measured against the face's own
    station normal; a truck v·T back round a bend read up to ~10 m off its lane (d²κ/2), so a fast truck's slides came seconds late or early.
    It now reads the truck's offset at the truck's own station. The same director runs free roam, so free roam gets the fix too.
  - Long straights = long bores: a boss piece between two sites (~1.1–1.3 km, no via at twice the spacing) ran dead straight through a ridge.
    [DEFAULT] A boss piece whose bore is longer than the region's own longest bore is routed again through one world site (spaced no wider
    than half the piece); every other piece is unchanged. A via on every piece over 640 m was tried: ~25 % twistier than the region, new
    defects (R 5.7 m, 46 %/10 m grade steps), so not kept.
  - Region roads bulging past the line and back (both ends inside the planners' wall) are spared by the edge fade and the wall (25 m reach).
  - Found, not fixed: seed 2840007499's boss road does not route; 1117504956's boss road has a 56 %/10 m grade step and a 40° camber
    step (before and after); 3635579653: boss min radius 8.8 m (region 10.3) and one barricade row on the way out (before and after).

- Slice 9 picks (every seed a boss; `src/boss-slide.js` `ROUTE.rescue`/`endTurn`/`joinMax`/`siteGradeMax`, `straights`, `tooStraight`;
  `src/road.js` `addStoryRun` `joinMax`, `_storyFailAt`; census `test/boss-census.mjs`), all [DEFAULT]:
  - [DEFAULT] A boss road that does not route: the piece the bare node list failed on gives way. Its far node moves first, then its near
    one (never the camp): a site is re-picked in its own window past the spots tried, the end is turned about the camp by 8°, then −8°,
    16°, −16°. Up to 6 rounds; then the nodes as they stand with sharp joins allowed. If that also fails the seed has no boss road and
    the game does what it does today: the camp and leg stand, the mission is marked done (main.js `_buildBossWorld`). Open, the owner's:
    advance the seed instead, as story mode does for a condemned road ([DEFAULT] recommended; no census seed reaches it). Not built: trying the next-best exit (no census seed needed it).
  - [DEFAULT] A site's ground must climb no more than 24 % over every 8 m of its stretch (the profile solve's own cap), as well as ≤ 10 %
    end to end. A stretch's deck is the ground dug in by a constant, so a knoll under it became the deck (2715667106: +30 % / −55 %).
  - [DEFAULT] A boss piece on a straight longer than the region's longest straight is routed again like a long bore (slice 8), and a
    forced via is now the nearest world site at least 1/8 of the spacing off the chord (the nearest one lay on it and the road stayed
    straight). Tried and dropped: the same for the leg (its vias did not move; the farthest-off site bent it to R 7.1 m).
  - [DEFAULT] A story piece that leaves or meets a pinned node more than 110° off its heading counts as not routed (the router's unpinned
    rung had left 148–161° joins, R 4.8–5.7 m). Region roads' own joins reach 90–134°.
  - The census's "row on the way out" now means on the deck (within 8 m of the way's line); 3635579653's row was a closed exit's row
    20–25 m beside a rim road of the way, on its own road.

- Slice 10 picks (`src/road.js` `storyTrim`/`addStoryRun` `gA`·`avoid`/`_storyHits`, `src/corridor-router.js` `profileSolve` `gA`,
  `src/boss-slide.js` `legTry`/`moveNode`/forced vias, `src/poi.js` `moveCamp`, `src/story.js` `_goLive`), all [DEFAULT]:
  - Diagnosis: two of the three "exit cut" steps were not at the cut. The leg hooked round a via and came back across its own earlier
    piece 5–7 m higher or lower; the world's at-grade crossing blend took the difference up (3655922532 39 %, 2829222530 31 %).
  - [DEFAULT] A story piece may not come within a deck width (10 m centre to centre) of another road outside its two nodes' 12.5 m
    mouths: its own pieces and stretches, the other story road, and the world roads near the trim. That is a rung of its own, tried
    first; then slice 9's rules. A leg piece that fails it drops a via (far node first, never the camp or the cut).
  - [DEFAULT] The leg leaves the cut on the exit's own grade over its first 10 m station (it gives way if no profile solves from it).
  - [DEFAULT] A run whose outer end node is also the end of a run the trim left whole is not cut; it is listed at that node
    (878477069: the exit was cut 22 m short of its node, and the other road's end there sat on the leg's line, 4 m above it). That
    seed's open exit changed with it.
  - [DEFAULT] A boss gap the forced via left straight (or boring) gives way like the rescue: its far node moves (a site re-picked, the
    end turned), up to 6 rounds. A forced via with no world site off the chord is the flattest dry ground a quarter spacing off it.
  - moveCamp takes away only the old camp's own row (a 60 m radius also took a closed exit's row, 3752460204) and searches every leg
    piece from the end (1577578090: none of the last 471 m passed, the camp stayed in the region and a row stood on the way out).
  - [DEFAULT] Unroutable seed: a fresh run whose seed has no boss road is refused like an unplayable one (story.js `_goLive` →
    main.js `onSeedRejected`, the BUG-100 re-roll, up to 3, then the seed card). A resume and the tutorial keep the old answer
    (the mission marked done). No census seed reaches it.
- Slice 12 picks (the cut-off party: `src/poi.js` `addCutOffParty`, `PAD_KINDS.party`, `PARTY_SLOT`; `data/prop-models.js` `cutOffParty`; `src/boss-slide.js`
  `buildBossWorld` returns `party`; main.js keeps the orange disc only when no pad fits; proof line `PARTY pad` in `test/boss-slide-proof.mjs`).
  - Built as an ordinary POI of type `cutOffParty` (the same path as the expedition camp: pad carve, model, `PoiPhysics` colliders, drawn when its
    terrain chunk is), so MESH == PHYSICS comes free. Not on the map (`q.noMap`) and in no tag list: the boss road is not drawn there either.
  - [DEFAULT] The pad is 20 x 12 m (the model's), beside the road (never on the deck), the nearest to the road's end that passes the POI battery,
    searched 10 m at a time back from the end, up to 300 m. The model's -Z faces the road, as every POI faces its road; the arriving truck passes
    it side-on, it does not look down the road at the truck.
  - [DEFAULT] This pad's earthwork cap is 6 m (a lay-by's is 3) and its cross-slope limit 0.3 (a lay-by's 0.12): on seed 1128367080 the 0.12 test
    refused every site within 90 m of the end (a sidehill road). Distances from the road's end on the three proof seeds: 17 m each.
  - [DEFAULT] Solid: the pickup, the utility truck, the wall tent (3 boxes measured off the .glb; the trucks are yawed 12 and -6 degrees, so
    their boxes are the axis-aligned bound, a little fat). The small tents, fire, chairs and cans are soft. The wheels see these boxes only through
    the chassis body (the analytic wheel query is for the lay-by pads), as with every POI model.
  - Completion unchanged: within `BOSS_END_M` (20 m) of the road's end; the party's pad is about 17 m from it, so the truck is in sight of the model.
- Slice 11 picks (the preparation card: `src/boss-prep.js` `PREP`, `PREP_TEXT`, `prepLines`; main.js `_prepHtml`, the camp card's `prep` face;
  gate `test/boss-prep.mjs`). Owner spec: "Before the mission, a card compares the truck's parts and condition, and the player's food and
  rest, against a recommended list. The player may go regardless. Wording is the owner's."
  - Built as a face of the camp card (the card component, its Space/B back and pad focus; no new bindings): "take the run" on the camp
    card opens it; two buttons, go and not yet. A line is ticked or crossed from live state; the charges line is information only.
  - [DEFAULT] The list: heavy-duty springs and shocks on both axles (part family hd); the lift kit; all-terrain tires on all four corners;
    worst tire, engine, body (mean of the four armour panels) at or over 60 %; fuel; food; rest; the 18 charges.
  - [DEFAULT] Fuel = (2 x boss km + leg km) / 9 km per gal + 3 gal reserve (the dash's low-fuel lamp). The leg km is the 2 km straight-line
    leg (`ROUTE.legM`); the road is a little longer.
  - [DEFAULT] Food: 4 h or more of food left (the "full" word). Rest: energy at the start hour (waiting drains 1 h per hour) at or over
    the hours the run takes by par (the +sleepy margin would top the 16 h tank on a 12 h run).
  - [DEFAULT] The heavy-load and rubble lines are always on the list (the prototype carries no load of its own; the line stands for it).
  - PLACEHOLDER words (the owner's, all in `PREP_TEXT`): "before the run"; "the run leaves at {start} and nightfall ({night}) ends it. the
    crew's list, against your truck:"; "heavy-duty springs and shocks: the load is heavy"; "a lift kit: the rubble is rough"; "all-terrain
    tires, all four"; "tires / an engine / a body in good shape"; "fuel for {km} km out, back and the leg home"; "a full stomach"; "rest for
    the whole run"; "charges: the crew issues {n} when you take the run"; the notes (fitted, not fitted, stock suspension, {n} of 4 are
    not, the worst is at {pct}%, {gal} gal aboard, want {need}, fed, tired); the buttons "go" and "not yet".
  - Proof: `wip/feat-326/prep-card.png` (seed 1128367080, 6 deeds, 05:00, stock truck); `wip/feat-326/prep-shot.mjs` drives it.
- Slice 14 picks (the win: `src/main.js` `_bossComplete` -> `_endRun('win')`; smoke hook `window.__bossComplete`):
  - Reaching the party calls the existing win path and card unchanged (title, summary rows, endless "keep playing"; DEC-433 governs endless,
    DEC-507 makes the boss the final mission). No decision record conflicts; the card's "expedition grade" rows read the requisition lines, which
    no longer exist on this branch, so they simply do not show (a boss-run grade is the owner's call).
  - [DEFAULT] After "keep playing": the boss gate stays OPEN (shutting it would trap the truck on the far side of the barrier), the rubble is gone,
    `done` stops the run (no fail, no clock), the camp card reads `done`. The exits behave as before the win.
  - Smoke: win + endless-win restored through the dev handle `window.__bossComplete` (no driving loop). Demolition step: the camp-line half is replaced by
    driving the same site checks (FEAT-65, FEAT-187, FEAT-267, FEAT-320, BUG-212) on a BOARD demolition job; the offer exists on seed 6 at day 1 only.

## Links
FEAT-325 (the arc trial build) · FEAT-103 (the 5-mission expedition camp, kept on main) · DEC-120 · DEC-425 ·
`src/debris.js` (rock slides today)

## Log
- 2026-11-28 slice 12 (bd7cf53f): the cut-off party stands beside the boss road's end (pad 17 m from it on 3 proof seeds). boss-slide-proof RESULT x3, fingerprint-world ALL IDENTICAL, 19 POI/boss/model gates green; shot wip/feat-326/party-1128367080.png; _bossComplete fires with the model there, 0 console errors. Not run: the full 70-gate set, cdp-smoke, the proof's drive loop.
- 2026-11-23: design rounds with the owner; this ticket holds the state so far.
- 2026-11-24: rigid-body ceiling measured, `test/rigid-body-ceiling.mjs` (rainy-day). Node only, busy machine (load 3–5), 3 reps each.
  Not measured: GPU, browser timing, the unbuilt grid/move-event fixes.
- 2026-11-24, lever 3 built (branch land/feat-326-rock-rest-cost). `contactSphere(dynamicOnly)` takes candidates from the engine's broad phase (`b3World_OverlapAABB`, its dynamic AABB tree) in creation order; the pose cache and `DebrisSystem.beforeStep/update` skip bodies with no move event (`poseRev`).
  1600 rocks, ms/step, median of 3 (spread): at rest wheel walk 0.816 (0.709–0.927) → 0.019 (0.018–0.022), debris sync 0.906 (0.663–0.940) → 0.147 (0.130–0.178);
  driving through 0.952 → 0.126 and 1.012 → 0.199. 400: rest 0.182 → 0.012, 0.166 → 0.020. 150: rest 0.063 → 0.012, 0.050 → 0.005. Step totals are load noise (no-rock base 11–20 ms).
  Identity: fingerprint-physics identical; slide settle + blast + drive-through at 150 and 400 rocks bit-identical (truck, every rock pose, every wheel hit); the drawn rotation of a resting rock differs by ≤ 1.1e-16.
  Affected gates 47/47 green (serial; cdp-smoke and pad-e2e left to the orchestrator). Unverified: browser timing.
- 2026-11-24, prototype slice 1 (branch proto/feat-326-boss, not for main): `src/boss-slide.js`, debug button, F throws charges. `test/boss-slide-proof.mjs` (rainy-day), seed 1828043085, 3 reps, median (spread), slide ms/step = engine step + debris JS:
  rest 0.038 (0.038–0.043), 3 s after a charge 0.80 (0.59–0.89), p99 1.95; driving through 0.18 (0.17–0.43). Asleep after one charge: 5 s 0.99 (0.65–1.00), 15 s 1.00. Settle 6 s (4–6.5).
  The truck got through after four charges at 20 km/h in all 3 (0.7–29 m past the far end); in the browser it rammed through from a 40 m run-up with no gap.
  fingerprint-physics identical to main. Browser: one boot, button, 3 charges, drive through, no console error; shots in wip/feat-326/. In the browser a charge thrown at the paper throw's default aim lands ~10 m out.

- 2026-11-24, prototype slice 2 (DEC-496, proto/feat-326-boss): 8 static shoulder rocks a side (3.0 × 1.5 × 1.95 m, ×1.25 the largest
  loose rock; static mesh body + wheel triangles, tilted onto the ground), heap on the asphalt only, depthM 2.5, 3 s throw delay + readout,
  RB tap throws. `test/boss-slide-proof.mjs --sites=4` (4 random sites, seed 1828043085), before → after: widest corridor ≥ 8 → 0.2–1.0 m
  (truck 1.67), shoulder drive-arounds THROUGH at 3/3 sites → 48/48 drives held (12 and 30 km/h, c 0…±14 m), deck crest 0.62–0.75 → 0.30–0.81 m,
  settle 0.4–0.5 ms/step (p99 ≤ 1.3). Affected gates 16/16 green (browser two left to the orchestrator). Logs wip/feat-326/block-*.log.

- 2026-11-25: owner on slice 2: "Blocks now, feels right". Next slice: the route pick (a slide needs a hillside or a drop beside the road).
- 2026-11-26, prototype slice 3, the route pick (proto/feat-326-boss, main merged). `node test/boss-slide-proof.mjs --route=<seed>`, 6 random seeds
  (151902563 1935563664 2780614362 3737406792 382913398 3899682485). Leg spawn → camp 2.2–5.5 km: sites 0 0 2 1 1 2 (median 1, zero on 2 of 6),
  none on the connector; region 34–41 km of planner road: 15–23 sites (0.41–0.68 per km, zero on 0 of 6). Picks: open ground asphalt → wall 7–14 m
  on the worse side, walls/drops ≥ 2 m, source face 4.7–12.3 m. Drives at the 6 picks: 68 of 72 held; through: the 14 m line on the drop side
  at 2 sites, and the centre and 3.5 m lane at 30 km/h at one (seed 2780614362, flat approach). Corridor map 0.0–0.2 m at all 6. Affected gates 15/15 green.
  In-game pick = headless pick (3 seeds, sheet). Logs wip/feat-326/route-*.log.

- 2026-11-27, prototype slice 4, routing plus a drivable boss (DEC-507..511, proto/feat-326-boss). `node test/boss-slide-proof.mjs --boss=<seed>`,
  6 random seeds (828625760 4270238195 2238213026 1774187194 3720184970 2415355188): leg 1.85–2.77 km, boss road 8.52–10.21 km, sites found 5/5 on
  all 6, holding the barrier check as built 5/5 on 3 seeds and 4/5 on 3 (the failing site misses at 1 station-side), dig ≤ 3.0 m, steepest grade 24.4–32.4 %, open cut ≤ 20.6 m,
  pick + routing 2.3–5.5 s. Drives at every site (12 km/h × 9 lines, 30 km/h × 3): 350 of 360 held; all 10 leaks at 30 km/h on the deck lines
  (0 / ±3.5 m), 0–75 m past the far end; no shoulder line leaked. In-game (seed 2780614362, headless Chrome): boss world 3.4 s, 20 charges at camp,
  each slide built in reach, all rubble gone at the end pad, no console error. fingerprint-world main vs branch: ALL IDENTICAL. Affected gates 113/113 green.
  Owner drive: story, seed 2780614362, skip the tutorial; leave by the open exit at (1611, 2028); camp (3452, 3153); sites (4210, 4040) (5409, 4772)
  (5953, 5353) (6666, 6202) (7688, 7146); end pad (8994, 7566). Sheet wip/feat-326/boss-sheet.png, logs wip/feat-326/boss-drive-*-headless.log.

- 2026-11-27, slice 4 fix round (owner's drives). (1) The reset on the way to the camp: the wall and the edge fade spared a
  truck only when the NEAREST run was the exit, the leg or the boss road. Region roads that lead to the exit's inner end out past
  the 2410 m fade line (an exit run starting 2424–2593 m out, or a road skirting the edge into it) were never spared, and at a node
  the nearest run can be a closed stub. Driven sweep (every 5 m, 0/±4/±8 m across, every road into the exit, the exit, the leg),
  6 random seeds: old test returns the truck at 1828 / 344 / 0 / 381 / 411 / 58 poses; new test 0 on all 6. The new test is a
  corridor, `onWayOut` (within 25 m of the way out: those roads, the exit, the leg, the boss road), shared by main.js, story.js,
  poi.js's barricade filter and the proof. Also: no boss road no longer leaves the leg unspared, and a re-pick that does not route
  keeps the last boss road (it used to delete it). (2) The leg was straighter than the world's roads: one 2 km routed edge has no
  reason to turn; the world's roads join valley-snapped sites ~640 m apart. The leg now goes through those sites (same router, same
  cTurn/wGrade). Heading change °/km and bends/km, means over the seeds: region 336 / 5.45; leg before 256 / 4.07 (5 seeds), after
  315 / 4.79 (6; spread 113–448); boss road 325 / 5.25 (unchanged: its five sites already bend it; vias at 640 m made it 401 / 6.1).
  The boss road tries sites at 1280 m, then 640 m, then none; one seed in 12 (2971426336) needs the fallback and takes 30 s at go-live.
  (3) The boss road is hidden on the map (`mapHidden`, DEC-507); the leg and camp stay. fingerprint-world ALL IDENTICAL.

- 2026-11-27, owner's second drive: ramming is fine (damage prices it); charges 20 → 18 (done); the leg no longer straight (good);
  "more defects than is typical … sharp dips, camber transitions, bumps", one tear (capture wip/feat-326/autos-capture-1795836446287.json,
  seed 2780614362). Root cause: a story run is spliced from several routed pieces, and the router keeps a lattice step near a heading
  pin (or drops it), so the joins kink: leg 60.7° at the tear (minR 8.4 m), boss 15–60° at both ends of every site stretch. World
  runs have no internal joins (0 kinks over 37.7 km). Fix not built yet; options and numbers in lanes/b.handoff.md.
- 2026-11-27, road quality (proto/feat-326-boss @ e0ced6e0): each routed piece and each site stretch is its own run, so every join is a world
  deg-2 node (connector fillet, camber blend, weld); stretches get a reach for the connector at the window's chord grade; story pieces routed
  with FEAT-77's berth from the road's own lines; a draped piece is never shipped. 9 seeds (6 random + 3 named), measured on the driven surface:
  kinks 2 / 9–14 → 0 / 0, min radius 6.4–9.8 → ≥ 10.1 m (region 5.7–10.2), leg Δgrade max to 8–12 %/10 m (region 16–46); boss within the
  region's max on 8 of 9 (1577578090: 48.7 in a solved piece, unchanged). Proof checks kinks + min radius. Open cuts and grades: within the world's own.
- 2026-11-27, slice 5 (proto/feat-326-s5 → proto/feat-326-boss): the camp gets FEAT-318's shoulder PARK spot (moveCamp never set one: no way to
  park there); deed gate (`campOffer`), barricade row + reset on the boss road (`poi.bossGate`, `sparedOnWay`), take/complete in main.js
  `_bossTake`/`_bossComplete`; leg slides = 3–5 rolled arm points per drive arming the free-roam director (`LegSlides`); ROCK SLIDE signs.
  `boss-slide-proof.mjs --boss=<seed> --camp=1`, 7 seeds: candidate slopes ≥ 100 m apart 14–25 a way; 42/42 kinematic drives fire 3–5; 0 inside the region.
  In-game 2780614362 (AI): 1 and 3 slides before the rocks put the AI off the road / on its roof; gate, 18 charges, slide 1 built, no console error. fingerprint-world ALL IDENTICAL.
- 2026-11-28, slice 7 (proto/feat-326-boss 4a0004eb..): the fog map (`map2d._drawFog`), closed-exit bars from FEAT-154's rows, `leadsIn`,
  `_campWallRows`. `boss-slide-proof --boss=<seed> --drives=0`, 6 random seeds + the tutorial's: barriers = exits − 1 on all 7, every row on the
  deck at 2394–2403 m, none on the way out, every closed-exit pose past the fade returned inside its row; boss road mapHidden, only exit + leg
  mapOpen. In-game (fog-map.mjs, 3 seeds): 0 boss-road pixels off the fog paper at 3 framings (1029–1590 points). fingerprint-world ALL IDENTICAL.
- 2026-11-28, slice 8 (proto/feat-326-boss 93cd8c78..): main merged (one conflict, map2d `_fogR`: kept the fog). 06:30 start, `_latToTruck`,
  bore re-route, bulge sparing. `boss-slide-proof --lead=1` (3 seeds, 10–25 m/s, 21–27 slides a speed): first rock on the deck p50 1.44/1.59/
  1.26/2.08 s ahead → 1.38/1.47/1.22/1.31 s, p90 2.4–11.9 → 1.9–2.1 s, behind the truck 2/3/5/6 → 0/0/2/4. `--straight=1` (6 seeds): boss
  road longest straight 1110 → 365 m (3358738440, the owner's capture: a 657 m bore), 1320 → 555 m (1117504956); 4 seeds unchanged.
- 2026-11-28, slice 9 (proto/feat-326-boss 8b3d66a5..): census, `node test/boss-census.mjs --out=<f> --seeds=…` then `--table=<f>`, 44 random
  seeds (mulberry32 key 9) + 5 named. Before → after (story roads vs the same seed's region roads): no boss world 4/49 → 0/49; min radius
  under the region's 4/45 → 0/49; grade over the region's max 14/45 (worst 109.7 %) → 8/49 (worst 33.7 vs 25.2, the rest ≤ 3.6 points over);
  grade step 17/45 (worst 103 %/10 m) → 7/49 (worst 39.2, the leg's join at the exit cut on 3); camber step 12/45 (64°) → 4/49 (18.8°);
  straight 14/45 → 6/49; bore 7/45 → 5/49; build p50/p90/max 4.2/10.5/14.0 s → 3.4/5.9/8.1 s. Data: wip/feat-326/census-s9/ (before/after.jsonl, *-table.txt, seeds).

- 2026-11-28, slice 10 (proto/feat-326-boss 968ab343..): the same 49 seeds, slice 9 → 10 (story / region): grade step 7 → 3 (worst
  39.2 → 18.9 vs 17.0), straight 6 → 3, bore 5 → 3, join angle 2 → 1, camber step 4 → 5 (all ≤ 1.3° over), grade 8 → 8 (≤ 4.6 points
  over), site fails as built 2 → 2, proof FAIL lines 4 → 1; rows on the way out 1 → 0, closed exits without a row 1 → 0; build
  p50/p90/max 3.4/5.9/8.1 → 4.2/9.0/13.7 s. Data wip/feat-326/census-s10/. Affected gates 115/115 green; fingerprint-world vs main ALL IDENTICAL.
- 2026-11-29, load (proto/feat-326-boss 65b31041, 94ab8164): `_bossTake` straps `expeditionLoad` (ASSET-94, 300 kg, `BOSS_LOAD` in boss-prep.js)
  through the freight path: welded to the chassis, so the 300 kg is rigidly part of the truck (a freight job's load aboard is left alone).
  Gates green: boss-prep (pins 300 kg), freight-strap, load-verdict, fragile-cargo, model-palette, model-variant, dist-assets, tow-seat,
  demolition-site. Not run: the other ~67 affected gates (gates.mjs + main.js select 76), cdp-smoke. Unverified: in game (owner look on :3889).
- 2026-12-17: CLOSED by the owner ("close 325 and 326"). The blasting run is on main (src/boss-slide.js, slices 1–15; BUG-329 still tunes its sites). Unticked boxes NOT carried here: the par census, the rock-size assets, the charge DEFAULTs, the go-live cost, the 30 km/h ram call, slide placement; their live follow-ups stand on FEAT-340 (tire strength), FEAT-341 (charge juice) and BUG-281 (AT pops on rubble).

## Research: rigid-body ceiling
2026-11-23/24, branch `scratch/feat-326-rigid-body-ceiling`, nothing in `src/` changed. Harness: `test/rigid-body-ceiling.mjs`
(rainy-day script, not a gate). Raw runs: `wip/feat-326/{qa,qb,lever}.jsonl` (git-invisible), tables by `wip/feat-326/sum.mjs`.
Timing was taken in node on this M4 Air while other lanes ran (load average 3–5 of 10 cores), so each case ran 3 times and
the spread is printed in brackets. Wall-clock ms follow the core clock macOS picks; read the spreads, not the third decimal.

### Answer first
- **One slide: about 300 rocks; never more than 400 in the slide the player is working on.** With the oblong, seven-size mix,
  300 rocks is about 170 t. That fills roughly 10 m of road, 7 m wide and 1.5 m deep, which blocks it.
- **Five slides: about 1500 rocks in total, with at most one slide awake at a time.** The other four are asleep, or not yet
  created. Slides must sit apart (a gap of open road between them), so each one is its own island. An island is the group of
  bodies that touch each other, directly or through a chain; the engine wakes and sleeps a whole island at once.
- Assumptions: this M4 Air; node runs the engine's WebAssembly (WASM, the compiled C engine) at about Chrome's speed, since both
  use the same V8 JavaScript engine; 8 engine substeps unchanged; hull colliders as built today; the slide may add 4 ms per step
  steady and 8 ms for the 1–3 s after a charge (the budget below). A machine with half this Mac's single-core speed has half
  the allowance, so halve every N.

### 1. What the engine already does (from the vendored bindings, `vendor/box3d/dist/`)
- **Broad phase: yes.** The broad phase is the first pass that finds which bodies could touch. Box3D's is a dynamic AABB tree.
  An AABB (axis-aligned bounding box) is a box around each shape, and the tree is a hierarchy of those boxes, so a lookup is
  about log N deep rather than a walk over all N. The tree is `b3DynamicTree` (its functions are strings in `box3d.wasm`). It
  shows in `b3World_GetCounters` (`treeHeight`, `staticTreeHeight`) and in `b3World_GetProfile` (`pairs`, `refit`). Only
  bodies that moved query the tree.
- **Islands and sleeping: yes, and both are on.** `b3DefaultWorldDef()` reads `enableSleep true` and `enableContinuous true`.
  The profile has `splitIslands` and `sleepIslands`, and `b3BodyMoveEvent` carries `fellAsleep`. The adapter keeps the
  defaults: `src/physics-engine.js` sets only gravity, `workerCount 0` (single-threaded, for determinism) and
  `restitutionThreshold 1.0`. Bodies are `canSleep = true` unless a caller says otherwise. The sleep threshold is the engine
  default, 0.05 m/s (`b3DefaultBodyDef().sleepThreshold`).
- **Solver:** one engine step per 1/60 s game step (`main.js` `PHYSICS_DT`), with **8 substeps** (`physics.js`
  `ENGINE_SUBSTEPS`). The solver is Box2D-v3 style "soft step", so there are no separate velocity or position iteration
  counts: substeps are the knob. Contact softness is the default: `contactHertz 30`, damping ratio 10, `contactSpeed 3`.
- Also in the bindings, and unused: `b3World_Explode`, a radial impulse with radius and falloff. The FEAT-326 charge could use
  it through an adapter call.

### 2. Rock slides today
- `src/rockslide.js` + `src/debris.js`. A slide is 5–15 rocks (`SLIDE.rocksMin/Max`, DEC-400). There are 6 variants of the
  scatter's blob, radius 0.15–0.32 m. Each collider is a convex hull of the 80-face blob's 42 vertices (MESH == PHYSICS).
  The rocks are granite at 2650 kg/m³, measured 25–330 kg, with friction 0.7 and restitution 0.15.
- Rocks are created when the director releases the slide, timed so they arrive with the truck. They are spawned **pinned**
  through `DebrisSystem.spawn`, which puts them outside `DEBRIS_CAP` (12). They sleep by the engine's default rule.
- They are removed by `_cleanup`: once their ground chunk has unloaded **and** 1.5 game hours have passed (`keepH`). If the
  ground unloads sooner, they are frozen (`setEnabled(false)`). At most 4 slides are kept.

### 3. Measured: step cost of a pile of N rocks
Setup: seed 1828043085's real world (terrain heightfield, road trimesh, props) at a straight road stretch at (−752, 607). The
rocks are spawned through the real `DebrisSystem`, pinned. Each step runs what `main.js` runs: `debris.beforeStep`, then
`stepPhysics`, then `debris.update`. The truck is parked 40 m back.
- **Piles.** `today` = a grid pile (9 across, 4 layers, 0.75 m pitch) of today's six sizes. `seven` = a sphere-stacked heap,
  7 m wide and about 1.5 m mean depth, of seven sizes. The seven sizes are long semi-axes 0.25, 0.325, 0.42, 0.55, 0.71, 0.92
  and 1.2 m, drawn 30 : 24 : 18 : 12 : 8 : 5 : 3, so there are fewer big ones.
- **Shapes.** `round` = today's blob (axes 1.1 : 0.9 : 1.0). `oblong` = the same blob at 2 : 1 : 1.3 (long : tall : wide), the
  owner's "oblong, somewhat stackable".
- **Masses** (measured largest, the rest scaled by r³). Oblong seven sizes: ≈ 65, 145, 310, 700, 1500, 3200 and 7200 kg; the
  biggest is 2.4 × 1.2 × 1.6 m. Round seven sizes run up to 22 t. Oblong today sizes are 20–107 kg, a third of round at the
  same long axis.
- **"slide ms"** = engine step (`b3World_GetProfile().step`) + debris JS (beforeStep + update) + the wheel walk. These are
  the costs the rocks add. The truck's own step is not in it: in node it is ~9 ms, because the headless rig's ground query is
  uncached, which is not the game. Its browser cost is in the budget (§4).
- **Wheel walk** = `contactSphere`, the wheel-vs-debris query. It walks **every dynamic body** 20 times a step; the harness
  times those 20 calls at the truck's hub spots.
- **States.** *rest* = 300 steps after the pile settled. *blast* = every rock kicked 6 m/s out from the pile centre plus 3 m/s
  up (the whole pile, the worst case), first 2 s. *plough* = the pile re-settled after the blast, then the truck driven
  through it at 30 km/h for 8 s.
- **Engine split** is the profile's broad phase (`pairs`), narrow phase (`collide`, the exact shape-vs-shape tests) and
  `solve`, as p50 over the blast's first 2 s.
- **Awake share** = the share of rocks awake at 1/3/5/10/15 s after the blast.
- **"touch/rock"** = touching contacts per rock at rest, from the engine's own body contact data. A rock-on-rock contact counts
  at both rocks; the ground counts once.

| shape/mix | N | mass p50 / max / sum kg | settle s | touch/rock | asleep after rest | rest slide ms p50 / p99 | blast 0–2 s slide p50 / p99 | blast 0–2 s engine: pairs / collide / solve | blast 15 s awake share at 1/3/5/10/15 s | plough slide p50 / p99 | wheel walk ms rest / plough | debris JS ms rest |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| round/today | 50 | 191 / 327 / 8801 | 11.5–30 | 2.26–2.8 | 0.98–1 | 0.046 / 0.073 (0.041–0.053) | 0.233 / 0.486 (0.217–0.25) | 0.017 / 0.087 / 0.1 | 1 / 0.96 / 0.66 / 0.2 / 0.04 | 0.079 / 0.209 (0.072–0.106) | 0.016 / 0.018 | 0.011 |
| round/today | 100 | 191 / 327 / 16955 | 21–30 | 3.05–3.13 | 0.99–1 | 0.089 / 0.12 (0.067–0.094) | 0.461 / 1.441 (0.459–0.474) | 0.03 / 0.188 / 0.186 | 1 / 0.95 / 0.55 / 0.25 / 0.05 | 0.108 / 0.186 (0.102–0.11) | 0.034 / 0.034 | 0.027 |
| round/today | 200 | 124 / 327 / 33614 | 15.5–21.5 | 3.37–3.46 | 1–1 | 0.193 / 0.499 (0.166–0.195) | 1.49 / 4.759 (1.336–2.253) | 0.106 / 0.735 / 0.486 | 1 / 0.93 / 0.53 / 0.24 / 0.06 | 0.321 / 0.608 (0.247–0.328) | 0.076 / 0.089 | 0.076 |
| round/today | 400 | 191 / 327 / 67879 | 18.5–30 | 3.7–3.78 | 0.1–1 | 0.417 / 0.656 (0.335–1.709) | 3.311 / 10.647 (3.148–3.355) | 0.198 / 1.803 / 0.951 | 1 / 0.91 / 0.48 / 0.2 / 0.07 | 0.536 / 1.575 (0.485–0.665) | 0.154 / 0.217 | 0.16 |
| round/today | 800 | 191 / 327 / 139894 | 19–30 | 3.8–3.94 | 1–1 | 1.001 / 3.4 (0.789–1.066) | 9.645 / 23.999 (8.164–15.854) | 0.477 / 5.683 / 2.292 | 1 / 0.93 / 0.45 / 0.11 / 0.06 | 1.109 / 4.53 (1.017–1.155) | 0.403 / 0.423 | 0.515 |
| round/today | 1600 | 191 / 327 / 279834 | 30–30 | 3.82–3.85 | 1–1 | 1.889 / 8.07 (1.682–2.999) | 24.935 / 60.941 (19.028–42.683) | 1.123 / 15.83 / 5.444 | 1 / 0.95 / 0.63 / 0.06 / 0.03 | 2.334 / 6.233 (2.11–2.376) | 0.854 / 0.847 | 0.954 |
| round/seven | 50 | 441 / 7869 / 65668 | 18–23.5 | 1.66–1.76 | 1–1 | 0.079 / 0.139 (0.069–0.079) | 0.336 / 0.514 (0.295–0.345) | 0.022 / 0.146 / 0.121 | 1 / 0.88 / 0.52 / 0.1 / 0.06 | 0.147 / 0.345 (0.127–0.157) | 0.02 / 0.024 | 0.022 |
| round/seven | 100 | 441 / 21989 / 144530 | 22–29.5 | 2–2.1 | 1–1 | 0.145 / 0.67 (0.111–0.157) | 0.865 / 1.684 (0.831–0.881) | 0.042 / 0.457 / 0.293 | 1 / 0.93 / 0.46 / 0.08 / 0.02 | 0.152 / 0.319 (0.14–0.201) | 0.052 / 0.039 | 0.051 |
| round/seven | 200 | 441 / 21989 / 370912 | 17–30 | 2–2.1 | 0.99–1 | 0.133 / 0.189 (0.123–0.151) | 1.167 / 2.017 (1.145–1.171) | 0.043 / 0.61 / 0.41 | 1 / 0.88 / 0.45 / 0.05 / 0.02 | 0.167 / 0.305 (0.146–0.267) | 0.068 / 0.069 | 0.047 |
| round/seven | 400 | 441 / 21989 / 675903 | 28–30 | 1.9–2.07 | 1–1 | 0.272 / 0.433 (0.221–0.319) | 2.514 / 4.207 (2.41–2.68) | 0.102 / 1.386 / 0.882 | 0.98 / 0.83 / 0.37 / 0.07 / 0.01 | 0.298 / 0.548 (0.298–0.324) | 0.136 / 0.141 | 0.107 |
| round/seven | 800 partly¹ | 441 / 21989 / 1520828 | 30–30 | 1.57–1.64 | 0.83–0.84 | 0.628 / 0.911 (0.517–0.849) | 4.603 / 7.687 (4.546–5.121) | 0.252 / 2.419 / 1.497 | 0.99 / 0.86 / 0.45 / 0.22 / 0.2 | 0.835 / 1.121 (0.698–0.841) | 0.275 / 0.289 | 0.221 |
| round/seven | 1600 INVALID¹ | 441 / 21989 / 3216469 | 30–30 | 0.76–0.79 | 0.39–0.43 | 2.054 / 2.786 (1.783–2.435) | 6.513 / 8.431 (6.244–6.765) | 0.608 / 2.705 / 1.817 | 0.99 / 0.93 / 0.74 / 0.63 / 0.62 | 2.43 / 3.533 (2.3–2.713) | 0.619 / 0.638 | 0.661 |
| oblong/today | 50 | 63 / 107 / 2889 | 8–30 | 2.1–2.52 | 0.98–1 | 0.047 / 0.077 (0.045–0.05) | 0.212 / 0.486 (0.211–0.233) | 0.014 / 0.063 / 0.103 | 1 / 0.9 / 0.5 / 0.12 / 0 | 0.076 / 0.152 (0.075–0.079) | 0.018 / 0.018 | 0.012 |
| oblong/today | 100 | 63 / 107 / 5566 | 6–30 | 2.85–3.11 | 1–1 | 0.074 / 0.097 (0.067–0.096) | 0.522 / 1.529 (0.464–0.523) | 0.032 / 0.192 / 0.218 | 1 / 0.8 / 0.38 / 0.09 / 0.02 | 0.106 / 0.182 (0.105–0.118) | 0.033 / 0.034 | 0.023 |
| oblong/today | 200 | 41 / 107 / 11035 | 6–30 | 2.85–3.23 | 0.99–1 | 0.132 / 0.164 (0.119–0.184) | 0.979 / 3.212 (0.956–1.139) | 0.054 / 0.408 / 0.41 | 1 / 0.82 / 0.32 / 0.14 / 0.05 | 0.211 / 0.454 (0.183–0.235) | 0.068 / 0.075 | 0.044 |
| oblong/today | 400 | 63 / 107 / 22283 | 6–30 | 3.25–3.37 | 1–1 | 0.347 / 0.585 (0.336–0.521) | 2.953 / 8.201 (2.945–3.107) | 0.16 / 1.419 / 1.038 | 1 / 0.75 / 0.25 / 0.08 / 0.02 | 0.621 / 1.088 (0.606–0.678) | 0.154 / 0.213 | 0.167 |
| oblong/today | 800 | 63 / 107 / 45925 | 9.5–30 | 3.26–3.33 | 1–1 | 0.842 / 2.3 (0.674–0.869) | 7.364 / 20.24 (7.267–8.157) | 0.365 / 4.054 / 2.331 | 1 / 0.71 / 0.17 / 0.05 / 0.01 | 1.177 / 2.616 (0.986–1.595) | 0.351 / 0.413 | 0.435 |
| oblong/today | 1600 | 63 / 107 / 91865 | 30–30 | 3.26–3.34 | 0.21–1 | 2.081 / 8.235 (1.557–6.737) | 20.472 / 64.622 (16.923–30.159) | 0.789 / 11.545 / 5.493 | 1 / 0.74 / 0.17 / 0.03 / 0.01 | 2.665 / 10.918 (2.348–5.133) | 0.875 / 1.035 | 1.099 |
| oblong/seven | 50 | 145 / 2583 / 21558 | 11.5–30 | 1.6–2.24 | 0.98–1 | 0.082 / 0.189 (0.073–0.084) | 0.388 / 0.764 (0.32–0.492) | 0.028 / 0.141 / 0.161 | 1 / 0.8 / 0.32 / 0.04 / 0.02 | 0.137 / 0.377 (0.135–0.146) | 0.021 / 0.023 | 0.023 |
| oblong/seven | 100 | 145 / 7219 / 47447 | 18–23.5 | 2.13–2.35 | 1–1 | 0.125 / 0.332 (0.106–0.131) | 0.798 / 1.621 (0.764–0.921) | 0.036 / 0.388 / 0.298 | 1 / 0.65 / 0.18 / 0.06 / 0.02 | 0.208 / 0.643 (0.201–0.229) | 0.045 / 0.065 | 0.042 |
| oblong/seven | 200 | 145 / 7219 / 121764 | 30–30 | 2.21–2.34 | 0.99–0.99 | 0.182 / 0.474 (0.141–0.219) | 1.805 / 3.012 (1.142–2.239) | 0.069 / 0.951 / 0.605 | 1 / 0.65 / 0.16 / 0.04 / 0.02 | 0.269 / 0.568 (0.204–0.305) | 0.068 / 0.098 | 0.076 |
| oblong/seven | 400 | 145 / 7219 / 221887 | 19.5–30 | 2.25–2.42 | 0.99–1 | 0.269 / 0.498 (0.217–0.284) | 2.5 / 4.816 (2.457–2.602) | 0.073 / 1.285 / 0.944 | 1 / 0.64 / 0.19 / 0.03 / 0.01 | 0.311 / 0.593 (0.286–0.334) | 0.132 / 0.143 | 0.106 |
| oblong/seven | 800 | 145 / 7219 / 499262 | 30–30 | 2.04–2.22 | 1–1 | 0.522 / 0.744 (0.462–0.751) | 5.68 / 9.933 (5.317–6.45) | 0.208 / 2.95 / 2.093 | 1 / 0.66 / 0.19 / 0.04 / 0.02 | 0.72 / 1.114 (0.633–0.831) | 0.268 / 0.31 | 0.21 |
| oblong/seven | 1600 INVALID¹ | 145 / 7219 / 1055911 | 30–30 | 1.38–1.51 | 0.69–0.72 | 1.51 / 1.927 (1.467–1.701) | 9.332 / 15.037 (9.282–10.086) | 0.563 / 4.258 / 3.158 | 1 / 0.83 / 0.42 / 0.34 / 0.34 | 1.879 / 2.468 (1.784–2.012) | 0.591 / 0.624 | 0.53 |

¹ INVALID: the seven-size heap at 1600 rocks ran 120–190 m along the road, past the harness's streamed collider ring
(±1 chunk), so rocks fell off the ground (touch/rock 0.8–1.5, a third never sleeps). Round/seven 800 is borderline, at about 75–95 m.
A single slide is far smaller than either, so these rows only bound the five-slide total.

**Lever mode.** No truck (chassis disabled), `engine.step` alone, the grid pile of today's six sizes in each collider shape.
*blast 15 s total* is the engine time summed over the 15 s after the whole-pile blast: the honest cost of one blast.
*R 3 m* = a local charge (only rocks within 3 m, Δv falling to 0 at 3 m). *asleep / disabled / empty* = the engine step with
the pile asleep, with every rock `setEnabled(false)`, and with the rocks destroyed.


| lever case | settle s | contacts (pairs) | touch/rock | asleep after rest | rest ms p50 | blast ms p50 / p99 | blast 15 s total ms | awake 1/3/5/10/15 s | asleep / disabled / empty ms |
|---|---|---|---|---|---|---|---|---|---|
| hull42 (baseline) N 1600 | 25–30 | 16307 | 3.83 | 1–1 | 0.007 | 0.516 / 19.309 (0.506–0.532) | 3193 (3144–3328) | 1 / 0.95 / 0.69 / 0.05 / 0.03 | 0.007 / 0.006 / 0.006 |
| oblong hull42 (2:1:1.3) N 1600 | 30–30 | 11748 | 3.25 | 0.99–1 | 0.018 | 0.334 / 17.322 (0.276–0.914) | 2294 (2254–2542) | 1 / 0.71 / 0.14 / 0.04 / 0.02 | 0.059 / 0.006 / 0.006 |
| hull12 N 1600 | 7–9.5 | 14200 | 3.5 | 1–1 | 0.007 | 0.116 / 9.262 (0.103–0.128) | 1426 (1395–1498) | 1 / 0.72 / 0.05 / 0.01 / 0 | 0.006 / 0.006 / 0.006 |
| hull42 (baseline) N 400 | 23–30 | 3805 | 3.69 | 1–1 | 0.009 | 0.45 / 3.311 (0.422–0.478) | 742 (722–750) | 1 / 0.91 / 0.45 / 0.21 / 0.1 | 0.007 / 0.006 / 0.007 |
| oblong hull42 (2:1:1.3) N 400 | 30–30 | 2856 | 3.22 | 0.99–0.99 | 0.014 | 0.229 / 2.861 (0.215–0.261) | 520 (502–543) | 1 / 0.72 / 0.24 / 0.11 / 0.05 | 0.023 / 0.006 / 0.006 |
| hull12 N 400 | 4.5–5 | 3375 | 3.33 | 1–1 | 0.006 | 0.162 / 1.846 (0.117–0.174) | 339 (338–350) | 1 / 0.61 / 0.18 / 0.05 / 0.01 | 0.007 / 0.007 / 0.006 |
| sphere N 400 | 30–30 | 607 | 1.39 | 0.32–0.34 | 0.173 | 0.462 / 0.516 (0.457–0.463) | 394 (366–417) | 1 / 1 / 1 / 1 / 0.69 | 0.154 / 0.006 / 0.006 |
| box N 400 | 4–6 | 2418 | 3.31 | 1–1 | 0.006 | 0.058 / 1.374 (0.032–0.084) | 237 (233–244) | 1 / 0.42 / 0.06 / 0.01 / 0 | 0.006 / 0.006 / 0.006 |
| sphere N 1600 | 30–30 | 6867 | 3.25 | 0–0.72 | 3.223 | 3.306 / 3.799 (3.044–3.637) | 2997 (2769–3359) | 1 / 1 / 1 / 1 / 1 | 0.342 / 0.007 / 0.007 |
| hull42 substeps 4 N 400 | 18–30 | 3855 | 3.68 | 1–1 | 0.005 | 0.352 / 3.206 (0.318–0.386) | 615 (610–619) | 1 / 0.91 / 0.48 / 0.15 / 0.06 | 0.006 / 0.005 / 0.005 |
| hull42 sleep threshold 0.15 m/s N 400 | 20.5–26.5 | 3861 | 3.73 | 1–1 | 0.006 | 0.438 / 3.398 (0.433–0.51) | 727 (706–727) | 1 / 0.9 / 0.41 / 0.21 / 0.07 | 0.007 / 0.007 / 0.006 |
| hull42 sleep threshold 0.3 m/s N 400 | 24.5–30 | 3824 | 3.7 | 1–1 | 0.007 | 0.464 / 3.68 (0.427–0.491) | 743 (731–788) | 1 / 0.88 / 0.48 / 0.18 / 0.1 | 0.01 / 0.007 / 0.007 |
| hull42 charge R 3 m N 400 | 23–30 | 3844 | 3.68 | 1–1 | 0.008 | 0.01 / 3.354 (0.01–1.163) | 443 (409–936) | 0.9 / 0.9 / 0 / 0 / 0 | 0.008 / 0.007 / 0.006 |
| box N 1600 | 5–6 | 10542 | 3.69 | 1–1 | 0.006 | 0.033 / 5.806 (0.028–0.033) | 1189 (1184–1313) | 1 / 0.87 / 0.32 / 0 / 0 | 0.006 / 0.006 / 0.006 |
| hull42 substeps 4 N 1600 | 22–30 | 16119 | 3.79 | 1–1 | 0.006 | 0.479 / 16.397 (0.396–0.5) | 2434 (2428–2442) | 1 / 0.95 / 0.59 / 0.07 / 0.03 | 0.006 / 0.004 / 0.004 |
| hull42 sleep threshold 0.15 m/s N 1600 | 11.5–30 | 16232 | 3.79 | 1–1 | 0.006 | 1.054 / 17.496 (0.534–1.609) | 3015 (2968–3100) | 1 / 0.94 / 0.49 / 0.06 / 0.03 | 0.009 / 0.006 / 0.006 |
| hull42 sleep threshold 0.3 m/s N 1600 | 24.5–30 | 16236 | 3.78 | 1–1 | 0.008 | 0.561 / 17.198 (0.554–0.793) | 2928 (2834–3021) | 1 / 0.94 / 0.6 / 0.06 / 0.03 | 0.012 / 0.006 / 0.006 |
| hull42 charge R 3 m N 1600 | 21.5–30 | 16344 | 3.79 | 1–1 | 0.008 | 0.01 / 5.686 (0.006–0.01) | 1300 (985–1520) | 0.9 / 0.9 / 0 / 0 / 0 | 0.01 / 0.006 / 0.006 |

**What the numbers say**
- **Asleep rocks cost the engine nothing.** At 1600 rocks asleep the step is 0.007 ms, the same as an empty world (0.006).
  Disabled is the same. At rest, ~95 % of the pile's cost is **our own JavaScript**. At 1600 rocks: wheel walk 0.85–1.3 ms,
  debris sync 0.95–1.5 ms, engine 0.05–0.09 ms. Both are linear in N: about 0.5 µs per rock per step for the walk, and about
  0.6 µs for the sync.
- **Awake rocks** cost the engine about 7 µs each per step while they fly, up to 400. Past 400 a whole-pile blast is
  superlinear (it grows faster than N): 800 costs 2.5–3× what 400 does, and 1600 costs 17–40 ms. The narrow phase (`collide`)
  is 60–70 % of an awake step, and the broad phase (`pairs`) is 5–8 %.
- **Sleeping over time:** after a whole-pile blast, 30–50 % of rocks are still awake at 5 s and 2–10 % at 15 s. A pile is
  **one island**. A local 3 m charge still woke 90 % of a touching pile at 1 s. The upside is that the pile then fell asleep
  as a unit by 5 s. One creeping rock keeps its whole island awake, which is why settling often took 20–30 s.
- **Oblong stacks sleep and stay asleep.** After the 300-step rest window, 0.99–1.0 of the rocks were asleep in every valid
  oblong run but one: oblong/today 1600, rep 0.21. **Touching contacts per rock:** round 3.7–3.9 (grid pile), oblong
  3.25–3.35 (grid pile), oblong seven-size heap 2.0–2.4, round heap 1.9–2.1. So here the oblong rocks did **not** carry more
  contacts per body than the round ones; the size mix lowers it further. The per-contact manifold point count was not read.
- **The plough is cheap:** 0.3 ms p50 at 400 rocks. The truck wakes only the rocks it touches, because after a blast the
  rubble is many small islands. Caveat: the plough ran through post-blast rubble. A truck shoved into an intact,
  road-blocking heap was not measured.

### 4. The budget
- Fixed step: `PHYSICS_DT` = 1/60 s, one engine step of 8 substeps. If one step takes longer than 16.7 ms, the accumulator owes
  two steps the next frame. That is how a heavy pile turns into a frame-rate collapse rather than a single slow frame.
- **Truck alone, in the browser** (PERF-40 bench, main @ a7a241e8, 2026-11-21, this M4 Air): physics 57 ms/s driving, about
  **0.95 ms per step** median. The worst seconds reach 144 ms/s, about 2.4 ms per step. The whole main thread is 188 ms/s,
  about **3.1 ms per frame**, out of 16.7 ms.
- **Allowance for a slide: 4 ms per step steady, 8 ms for the 1–3 s after a charge.** That leaves at least 9 ms of the frame
  for the truck, render submission, streaming spikes and garbage collection (GC, the JavaScript runtime pausing to reclaim
  memory). It also leaves room for the 2–5× core-clock swing macOS applies. A weaker laptop has less: at half the single-core
  speed the allowance is 2 / 4 ms.
- **N awake at once** that fits (blast first 2 s, p50 ≤ 4 and p99 ≤ 8 ms): round/today **≈ 250**, oblong/today **≈ 300**,
  oblong/seven **≈ 400–500**.
- **N in total with most asleep:** 1600 resting rocks cost 1.5–2.1 ms today, all of it JavaScript, so **≈ 1500–2000**. With
  the two JavaScript fixes below the engine part is ~0, and the limit moves to memory and draw calls.

### 5. Levers, ranked by measured gain
| # | Lever | Measured | Verdict |
|---|---|---|---|
| 1 | Keep slides apart, and asleep or uncreated until approached | Asleep = disabled = empty: 0.006–0.007 ms at 1600. A local 3 m charge vs the whole pile: 742 → 443 ms per blast at N 400, 3193 → 1300 at 1600, and asleep at 5 s instead of 15. | The biggest lever. Slides need gaps so each is its own island, and one charge wakes its whole slide, so cap a slide at the awake budget (≤ 400). |
| 2 | Simpler collider | Engine ms per blast at N 400: hull42 742 · oblong hull42 520 · **hull12 339 (2.2×)** · **box 237 (3.1×)** · sphere 394. hull12 and box settle in 4–9 s vs 23–30. | A 12-vertex hull (the subdiv-0 blob) is the cheap win. **Spheres are the worst:** they roll on the road and never sleep (rest 3.2 ms at 1600 vs 0.007). A hull simpler than the drawn mesh breaks MESH == PHYSICS exactly, so that is an owner call. |
| 3 | Our own JavaScript: the wheel walk and the debris sync | 1.8–2.8 ms of the 1600-rock rest cost; scales linearly. | **This is where the owner's grid idea applies.** `contactSphere` walks every dynamic body 20× per step, and a grid of cells would cut that to the rocks near the wheels. Sync only the bodies in the engine's `b3BodyMoveEvent` list (it lists only bodies that moved). Est. gain ~1.8–2.8 ms → ~0 at 1600. **Built 2026-11-24** (Log): the engine's own AABB tree, not a grid. |
| 4 | Substeps 8 → 4 | Per blast: 742 → 615 ms (−17 %) at N 400, 3193 → 2434 (−24 %) at 1600 | World-wide: it changes the truck too (`physics.js` Step 3e explains the 8). Not recommended. |
| 5 | Sleep threshold 0.05 → 0.15 / 0.3 m/s | 742 → 727 / 743 ms at N 400; 3193 → 3015 / 2928 at 1600, within the spread | No gain. The island's time-to-sleep decides, not the threshold. |
| 6 | Split only on blast, delete small rocks | Spawn costs ≈ 0.05 ms a rock (1600 in 80–280 ms); cost ∝ N awake | Spawning fragments only when a charge hits is free until then. A split of 50 rocks costs ~2.5 ms in one frame: spread it over 2–3 frames. Deleting a small rock removes its share outright. |
| — | A grid for rock-vs-rock collision (the owner's idea, inside the engine) | `pairs` is 5–8 % of an awake step | **Already done** by the engine's AABB tree, so a grid would not beat it. The cost is the narrow phase, which lever 2 attacks. |

### 6. Rendering (not benchmarked)
`DebrisSystem.spawn` clones the template per body, which is **one Mesh, so one draw call, per rock**. A draw call is one
command the CPU (central processor) sends the GPU (graphics card) to draw one object. The geometry is shared per size and the
material per slide. Three.js frustum-culls each mesh, skipping it when it is outside the camera's view. Rocks receive shadows
and cast none, so there is no extra shadow pass. 1500 rocks in view would be 1500 draw calls. An `InstancedMesh` per size would
make it 7: an InstancedMesh draws many copies of one mesh in a single call.

### Not measured
GPU time and draw-call cost; browser timing (node only; the truck's browser cost comes from PERF-40); the two JavaScript fixes
(grid walk, move-event sync), which are not built; `b3World_Explode`; a truck stopped by an intact blocking heap; contact
manifold points; seven-size piles over ~800 rocks (they ran off the harness's collider).
- 2026-11-28, slice 6 (proto/feat-326-boss): `bossClock` / `slideAllowS` / `takeSkipH` / `failSkipH` / `BypassGuard` / `failRun` (boss-slide.js), main.js
  `_bossTake` (timeskip / refusal) + `_bossFail` (camp at 22:00 behind the edge fade), the camp card hub (run, shop, sleep, cook), `STOREFRONT.expeditionCamp`.
  `boss-slide-proof.mjs --boss=<seed> --clock=1`, 7 seeds: par 582–721 s over 8.98–10.77 km, allowances 13.5–18.0 s, start 06:59–09:20, length 11.0–13.3 game h.
  In-game 2780614362 (wip/feat-326/clock-drive.mjs): 10/10 checks, no console error. AI leg drives at ~par speed, 6 random seeds: 5/6 reach the camp (one flat tire after 3 of 5 slides).
  Affected gates 56/56 green after the shop-stock / inventory checks learnt the camp shelf; fingerprint-world ALL IDENTICAL.
- 2026-11-28 evening — OWNER DROVE slices 8-14 twice on :3889 (logs `~/Downloads/autos-run-1872706826-2026-11-29T01-48-46-585Z.jsonl` jalopy, `autos-run-563656175-2026-11-29T02-23-10-702Z.jsonl` upgraded; both won). His words, to become decision records at slice 15 (not built yet):
  - "it feels really good. I feel like a skilled player could beat this mission with the jalopy. It might be bordering on slightly too easy but I think I'd like to leave the difficulty how it is for now."
  - "We should add a check for the player to have the truck mostly fueled up, maybe three-quarter tank or more, add it to the list of checks that we run. We should also show the player those checks even if they can't start the mission because it's the wrong time of day. We should also be explicit about when the player can start the mission. It should say come back between midnight and 6:30."
  - "I did not feel time constrained. I thought we had a plan to synchronize the mission start time with the par time so that you would be racing against sunset but it feels like I had more than enough time." / "I never felt time pressure at all. It didn't seem like it was getting dark either. There was no visible timer, so I'm not sure how I would know."
  - "The expedition camp should also always sell emergency gas (the item)."
  - Card answers: 1 "21:18" · 2 "backpacks should be available at the camp" · 4 "feels good. Sometimes you have to stop quite abruptly but low players don't have the option of a further draw distance so I think it has to be this way. We can chalk it up to it being a dangerous road that maybe you should slow down on." · 6 "This feels good, but it should be visible even if the player can't start the mission. It's better to give them the recommendation up front and have it easy to read instead of forcing them to sleep before showing that info." "It seems like this card thinks I'm tired even though I'm rested. I see what's happening is if you take the mission early it forces you to wait which can run down your rest. Let's instead freeze the energy level where it's at instead of running it down by waiting." "It should accept the off-road suspension or the heavy-duty suspension." "Let's add a power recommendation. It should say at least as much power as the V6 engine provides. However, if they have a heavily upgraded i4, it will compare the actual horsepower value to that V6 target and to approve regardless." · 7 "leave it for now". Calls 3, 5 (see the clock), 8 not answered.
  - "The soft reset isn't working. I was able to just drive right past the roadblock and keep going."
  - "There's no load for the mission yet, I think we should build an asset which is a cluttered truck bed with a tarp stretched over the front half and various expedition supplies in crates near the tailgate."
  - "The road is really wobbly right where the first rock side appears. I think we can generate these rock side locations but keep it nice and smooth."
  - "I popped an all-terrain tire trying to bounce over the rock pile. ... I think all-terrain tires should be more robust to rock punctures than standard tires. Old tires should be the most vulnerable and sport and standard should be somewhere in the middle. The current level of resilience is well suited to standard tires. I popped a second AT tire and I felt like I wasn't moving very quickly or it was a weird collision so look into that one".
  - Orchestrator's read of the logs: boss drive 06:30 to 17:00 (9.72 km, 639 s real, 95 s stopped) and 06:30 to 16:16 (10.62 km, 593 s, 53 s stopped). Run 2 burned 7.2 gal one way (16.5 to 9.3); the prep card's fuel row assumes 9 km/gal. AT punctures: corner 1 at (-3381, -4316), 3.0 m/s, rim strike 124 kN vs 80 kN, strut 7.9 m/s; corner 0 at (-6802, -7184), 2.3 m/s, 245 kN vs 80 kN, strut 17.2 m/s, load -415 N (a strut closing at 17 m/s on a truck doing 2.3 m/s: suspect a height step under the single ground probe on the rubble). Run 2, day 1 08:51: four bump stops at 31 m/s at (-3372, -4321) and (-3405, -4329), the first slide site, 1.2 km up the boss road before the mission was taken (past the barrier), reseat 28 s later. The run log records no boss events (take, slide, charge, fail, win site): add them.
  - Later the same evening: "id like to add the extra clearance from the suspension mods helped a ton with getting over the smaller rocks left behind from the blasting. as intended". So the lift and the leftover rubble sizes stand as built; do not retune them.
- 2026-11-28, slice 15 (proto/feat-326-boss 4bb4a565..): DEC-527..530, 533, 536. Start = 21:18 − par − allowances (`bossClock`); the
  barrier hole was the teleport rule: the owner teleported to the camp (reseat day 1 07:00 at (-2397, -3595)), which disarms the edge
  return until the truck is back inside the line, and he never was; the way out now arms it (`_checkEdge`). His two runs against the
  derived clock (`boss-slide-proof --clock=1`): 1872706826 par 708 s + 75 s, start 08:15, his 10.51 game h → 18:45, 2.54 h (152 s) to spare;
  563656175 par 716 s + 79 s, start 08:03, his 9.78 h → 17:49, 3.48 h (209 s) to spare. Par not retuned. Also DEC-536: every win asks keep playing (full tank) / end run;
  the endless row removed. Affected gates 61/61 green (inventory learnt DEC-530), cdp-smoke PASS 43 steps, pad-e2e ALL OK, proof fails 0 x2.
  Unverified: an owner drive (the HUD rows' look, the prep card at a shut hour, the barrier after a teleport in play).
- 2026-11-29, road smooth at slide sites (d4cb4c75, 5e06635b): cause proven headless on both his seeds (wip/feat-326/wobble/probe.mjs): a site's straight was the raw ground
  less the dig, sample by sample (grade swinging 13 % per 4 m), and the routed piece met it with a 12–25 % grade break that the junction blend bent up to 1.33 m
  into the deck (563656175 site 0, where his bump stops were). Now the deck is one least-squares line (`siteDeck`), and each piece holds the stretch's grade
  for 20 m (gA/gB pins, those stations left alone by dequantize/crest rounding). Straight's 2 m grade-change rms 1.5–3.4 % → 0.07–1.3 % (region roads 0.85–0.97 median);
  bend ≤ 0.23 m; all 10 sites hold, same picks. Gate boss-deck-smooth (≤ 1.5× the road beside; main 1.7–3.9×). Unverified: his drive. Owner call: the cut reaches 3.9 m under bumps (DEC-507 "up to 3 m").
- 2026-11-29 (lane a, slide-hold bisect): the 30 km/h ram on the ±3.5 m lines already went THROUGH at e91c64f7 (before BUG-281):
  563656175 site 2 +3.5 (41.5 m past), 1872706826 site 2 +3.5 (1.5 m); head's THROUGHs are at site 4 / site 3. The heap is chaotic
  (a narrowed one-site run of 563656175 site 4 settles a different heap and HOLDS at both e91c64f7 and head), so one heap is one sample.
  Proof flags 760c9fe8 / 3f8e8c37 / 2aff4f10: --site, --ram, --variants=K, --opt=k:v, TRACE=1. Unverified: hold RATE head vs BUG-281
  reverted (not run), the depthM/rocks options (not run); DEC-523 allows ramming, so whether a 30 km/h THROUGH is a fail is the owner's.
- 2026-12-22 (audit A3 F5; owner: no restoring the attempt, "it prevents save scumming"): the save holds only that an attempt is live (`boss`); Continue ends it as a failed one, told to the player, at the camp at 22:00. Gate `run-lifecycle`; the smoke's expedition step reloads mid-attempt.
