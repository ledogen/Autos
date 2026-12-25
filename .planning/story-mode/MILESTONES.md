# Story Mode — Milestones

Companion to [DESIGN.md](DESIGN.md) (intent + invariants — read it first). This file maps the design
onto buildable milestones so tickets can be minted and burned down. Each milestone is a **playable
slice** — the game is better at the end of each one even if story mode never finishes.

**The main character is Billy (DEC-343).** "The player" means the person at the controls; "Billy" the character in the story.

**Rebuilt 2026-07-29** around *prerequisites* rather than list order, so the ordering is checkable
instead of remembered. What changed: a **Where we are** section that records real build state, an
explicit **free lane** of order-independent work, and a `Requires:` line on every milestone.

## The rule

> **Don't open a milestone whose `Requires:` aren't met. Anything in the free lane is always fair
> game.** That's the whole discipline — everything else is detail.

Most apparent "order violations" are one of two harmless things: building free-lane work (always
fine), or finishing a *harness* for a later milestone (also fine — see FEAT-29 below). A real
violation is starting a milestone whose prerequisites are missing, and the `Requires:` lines make
that visible before you start rather than after.

## Release cuts [owner, 2026-10-23]

**Alpha = one region**, playable end to end and mostly bug-free. **The bar: a polished demo** (owner,
2026-10-23) — "it'll be missing a lot of content but the things that are there should be complete."
So an alpha ticket closes on its whole acceptance, not a stub, and anything the player sees in the
alpha is real: no placeholder models. **The region is today's 2500 m story circle** (owner,
2026-10-23); the story world's R1 sector is beta (DEC-053). **Beta = three or five regions**,
plus shortcuts, dirt roads and spirits. **Later** = everything else. Provenance:
[design-amendments-2026-10-23-release-cuts.md](design-amendments-2026-10-23-release-cuts.md).

How the cut works:
- **These tables are the only place a release is set.** The dashboard reads them like the lane
  tables (first cell naming a ticket) and shows a **release** chip.
- **Nothing is deleted.** A ticket no table lists is **later**, except open **bugs**, which default
  to **alpha**. To move a bug out, list it under Later.
- **Releases cut across lanes.** A lane says what a ticket needs first. A release says when it ships.
  An alpha ticket whose only blocker is beta work (FEAT-28, region unlocks) is unblocked for its
  alpha slice. The row says what that slice is.
- **Design text past the alpha keeps its wording** under a one-line banner saying which release it
  belongs to.

### Alpha

**The alpha's release steps** (owner, 2026-12-04, DEC-636). The alpha is the free build and stays free (DEC-634, DEC-635). Nobody outside friends and family plays it yet, because it has never been advertised. Releasing it means, in this order:
1. A Steam page for the paid game is live first, so a player who enjoys the alpha can wishlist at once.
2. The game moves to its official web address (the name is card `brand-story-game-name`; the repo is renamed to match).
3. It is marketed on social media.

The owner's shape for it (2026-12-10): Steam page first, then Reddit, then the Discord; short videos alongside, probably
less than once a week. No Next Fest with the alpha. A development break before the alpha launches and another after it.
The Discord is meant to be the place to plan and bugfix with players for a year or two.

| Ticket | Alpha slice |
|---|---|
| FEAT-146 | the run ends: camp (win), death, or throw in the towel — then a summary |
| FEAT-147 | tutorial + opening: the firing, the uncle, the first day |
| FEAT-184 | the tutorial overhaul: the lessons a run needs (a flat and the spare, eating, refuelling, wear and damage), on a world that fits them (owner, 2026-11-07: "mark it to do before alpha") — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-217 | tutorial fixes from the 11-14 playtest: reset countdown and shoulder rules, give-up reset, the flat, dialogue order, soft locks, pad focus (owner, 2026-11-14) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-229 | the tutorial starts the run in the morning: the story beats re-ordered so free will opens on a fresh day, every lesson kept (owner, 2026-11-15) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-103 | the expedition camp is the win. No unlock and no FEAT-28: the camp sits on the story circle's edge, at the end of an existing road cut at the wall. The road leading to it stays ordinary for the alpha; its perilous upfit comes after (owner, 2026-10-26) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-43 | story region — only the slices one region needs; "confinement becomes the unlocked set" is beta |
| FEAT-114 | haul quantity — built on `feature/mission-recut`, merge it |
| FEAT-104, FEAT-137 | shop + rotating shelf — built on `feature/parts`, lands with it — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-122 | inventory — ✅ closed 2026-10-23, on main |
| FEAT-91 | haul yards — the R1 splitting yard only; sawmill and quarry are beta — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-89 | courier, three shapes — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-67 | the offer board |
| FEAT-69 | the economy re-cut, for one region — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-41 | menus — whatever the alpha's screens need |
| FEAT-129 | favicon |
| FEAT-77 | road clearance — in progress; its gate is a known red, fix it — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-125, FEAT-133, FEAT-136 | controller support, pad on the map, cross-browser pads — FEAT-125, FEAT-133 ✅ closed 2026-12-21 (DEC-810); FEAT-136 cut to Later |
| FEAT-34 | instrument cluster |
| FEAT-120 | sound-effects pass — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-109 | engine stall — ✅ closed 2026-10-23, shipped with FEAT-126's gearbox |
| FEAT-128 | truck shuts off at camp |
| FEAT-93, FEAT-94 | hazard punctures, driving on a flat |
| FEAT-26 | rock slides: the ambush only, no spirit ties; visible approach, steep side slopes, timed to hit the truck (owner, 2026-11-17, DEC-400). In story mode only during the expedition camp's missions: three of the five requisition lines are flagged per run by the seed, one slide each, about three a run (owner, 2026-11-18, DEC-425); free roam keeps about one per 20 km driven. FEAT-27, the static slide, stays later — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-166 | the clutch-type LSD (Traction-Lok): open → clutch LSD that wears back to open, rebuildable → helical (owner, 2026-11-04) |
| FEAT-66 | camp gear slots |
| FEAT-42 | saves — suspend and resume — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-132 | the stranded motorist posts a haul fetch |
| ASSET-71 | the job site model — the expedition camp is a real model, not a placeholder |
| ASSET-69, ASSET-70, ASSET-73 | office, doctor's office, school — they replace placeholders the alpha shows |
| ASSET-32 | the uncle's van — the uncle is in the alpha |
| FEAT-188 | **optional** — far ridge silhouettes from the real terrain, after FEAT-180's fog tune (owner, 2026-11-08: "optional pre-alpha") — cut to Later 2026-12-21 (DEC-810) |
| FEAT-210, FEAT-211 | the map: one symbol language and a legend; the map as a window over the live game (owner's map spec, 2026-11-13); its Missions / Shopping lists went in FEAT-428, the arrows and the D-pad step from place to place |
| FEAT-212, FEAT-213 | the auto shop menu: nested Maintenance tree, Shop list, cart and checkout; the component info texts (owner's menu spec, 2026-11-13) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-204 | visual mods: light bar, bed toolbox, roof rack, bull bar (owner, 2026-11-13: "before alpha. doesnt have to be a ton") — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-207 | rear-axle ratios as parts, the part renamed "final drive" (owner, 2026-11-14: "alpha") |
| FEAT-205 | a win saves the truck configuration; free roam can load the winning truck (owner, 2026-11-13: "alpha feature … not urgent") — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-65 | demolition missions, the expedition camp requisition's fifth line (owner, 2026-10-31: "build demolition before the alpha"; DEC-107) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-116 | cargo protection: bubble wrap, furniture pad, heavy-duty pad (owner, 2026-11-25: "build it", DEC-504) |
| FEAT-189 | the ten power mods (owner, 2026-11-25: "build power mods", DEC-504) — ✅ closed 2026-12-21 (DEC-810) |
| FEAT-148 | the owner-authored lines: giver flavor, the sleep reminder, the intro (owner, 2026-10-31: "write them BEFORE the alpha"; DEC-108) — ✅ closed 2026-12-21 (DEC-810) |

**Branches landed 2026-10-24:** `feature/mission-recut` (FEAT-138/114/139), `feature/game-feel` (the
mission-feel review R-01..R-34) and `feature/parts` are on main and deleted; one checkout from here on.
`feature/sleepy-steer` merged the same day. Lanes now run as worktrees `CarGame-run-shape` / `-machine` / `-content` / `-spare`; main is the integration branch.
The alpha build order and lanes: `.planning/handoffs/HANDOFF-2026-10-24-consolidation-and-alpha-lanes.md`.

**Bugs:** every open bug is alpha by default (see above), including both known red gates: BUG-77
(tunnels) and FEAT-77 (road clearance, listed above).

### Beta

| Ticket | Why beta |
|---|---|
| FEAT-28 | region unlocks — the regions north to south, the walls, the unlock load (DEC-053) |
| FEAT-52 | the off-network generator — shortcuts, spurs, cuts |
| FEAT-38 | dirt roads |
| FEAT-32 | logged forest — sited by FEAT-52 |

Spirits have no ticket yet. Their design ([spirits-and-pacts.md](spirits-and-pacts.md), the
Highway/Shortcut pair) is beta, and their tickets get minted at entry.

### Later

Unlisted features are later already. List a ticket here only to move it out of a default — for
example a bug that won't block the alpha.

| Ticket | Why later |
|---|---|
| FEAT-240 | cargo of different sizes — what fits which cargo area; absorbs the roof rack's storage-versus-long-cargo conflict (owner, 2026-11-16: "a post-alpha feature") |
| BUG-64 | walls between close roads: the class-A part left would move routes; owner, 2026-11-07: "dont take the bug64 fix. its not bothering me" |
| FEAT-206 | brake heating: fade and runaway on a long descent with an overweight load (owner, 2026-11-13: "post alpha") |
| FEAT-208 | phone calls: pay time or battery to learn what a place has (owner, 2026-11-13: "post alpha idea") |
| PERF-51 | clustered or deferred lighting, so a light costs only where it reaches (owner, 2026-11-16: "post alpha") |
| FEAT-115 | bed upgrades as parts — roof rack, flatbed, stake bed, extended bed; the light bar is struck, already built (owner, 2026-11-25: "everything else is post alpha", DEC-504) |
| FEAT-190 | engine swaps and the bigger fuel tank (owner, 2026-11-25: "bigger tank is post alpha", "everything else is post alpha", DEC-504) |
| FEAT-37 | fishing minigame (owner, 2026-11-25: "fishing is post alpha", DEC-504) |
| FEAT-269 | rigid bodies on the small props of POI models: the expedition camp, the fishing-store canoe (owner, 2026-11-17: "Post Alpha Ticket", DEC-410) |
| FEAT-136 | Safari/Firefox pads; Chrome and the keyboard work (DEC-810 rule 5, 2026-12-21) |
| FEAT-188 | far ridge silhouettes, optional (DEC-810 rule 5, 2026-12-21) |
| FEAT-396 | second-act flavour beats; a complete run does not need them (DEC-810 rule 5, 2026-12-21) |
| FEAT-382 | post-alpha polish: destructible props (DEC-810 rule 5, 2026-12-21) |
| FEAT-412 | post-alpha polish: dialogue portraits (DEC-810 rule 5, 2026-12-21) |
| FEAT-413 | post-alpha polish: the delivery finish at the POI (DEC-810 rule 5, 2026-12-21) |
| FEAT-415 | post-alpha polish: parking and zone marks (DEC-810 rule 5, 2026-12-21) |
| FEAT-417 | post-alpha polish: the card family, colour on live values (DEC-810 rule 5, 2026-12-21) |
| FEAT-388 | autoplay tooling, not the game: AI skill by pace (DEC-810 rule 5, 2026-12-21) |
| FEAT-393 | autoplay tooling, not the game: the autoplay loop and story play (DEC-810 rule 5, 2026-12-21) |
| FEAT-416 | autoplay tooling, not the game: the capture UI scale (DEC-810 rule 5, 2026-12-21) |
| FEAT-69 (freight lists) | leftover of a ticket closed 2026-12-21; the built economy is the alpha (DEC-810 rule 5) |
| FEAT-120 (13 todo rows) | leftover of a ticket closed 2026-12-21; the shipped sound set is the alpha (DEC-810 rule 5) |
| FEAT-410 (rows 1-2) | leftover of a ticket closed 2026-12-21: the camp tent/fire/Katie visible and the camp lesson (DEC-810 rule 5) |
| BUG-169 | Windows 144 Hz frame cap only (DEC-810 rule 5, 2026-12-21) |
| BUG-285 | night stall, not reproduced in 12 sessions; reopen if autoplay hits it (DEC-810 rule 5, 2026-12-21) |
| BUG-308 | a 2 % gearbox tick on resume (DEC-810 rule 5, 2026-12-21) |
| BUG-325 | the offer panel at UI scale at or above 130 % at 720p only (DEC-810 rule 5, 2026-12-21) |
| BUG-338 | the shop panel at UI scale at or above 130 % at 720p only (DEC-810 rule 5, 2026-12-21) |
| BUG-333 | look-only: billboards lit a little unlike the 3D trees (DEC-810 rule 5, 2026-12-21) |

The GPS unit and the shovels (items, no ticket) are post alpha and the log-drag chain is cut with the log-drag mission (owner, 2026-11-25, DEC-504).

Tickets get minted into `.planning/todos/pending/` **at milestone entry, not all up front** — the
design has open questions (DESIGN.md §Open questions) and minting everything now would freeze answers
we haven't earned.

---

## Where we are — build state 2026-08-03

**2026-12-21: ship mode (DEC-810).** The live ship list is [.planning/SHIP.md](../SHIP.md); what follows in this section is older history.

Keep this honest; it is the thing that makes the rule checkable.

**Update 2026-11-16 (bookkeeping sweep after the 11-15/16 landings).** On main since 11-15: the tutorial rebuilt to the
morning-start order (FEAT-229, DEC-304..308; dialogue pass DEC-320..326; FEAT-184 / FEAT-217 built, waiting on the owner's
playtest), the economy's food spine (FEAT-230 potato, kit, groceries, the fresh clock with coolers and ice; FEAT-232 snacks;
the camp-gear shelf and bedliner, FEAT-231), damage alerts that persist (FEAT-216, DEC-327/330), the live pump face (FEAT-233),
the shadows on the truck (FEAT-223), antenna drag and night GPS chevrons (FEAT-236, FEAT-238), the map's legend and waypoint keys
(FEAT-234) and the pad's card switching (FEAT-239). Closed: BUG-184..188, FEAT-232, FEAT-234, FEAT-237, FEAT-239, PERF-52.
Held for the owner's look, not landed: `land/feat-235` (cluster redesign, FEAT-235), `land/bug-171`, `land/bug-179`. Open and
not on main: FEAT-204's four models (in `wip/`), FEAT-69 (the budget dive), BUG-161 (not reproducible; owner drive), BUG-169
(Windows). Every owed look is a card in the owner's `owed/` folder; the tickets' Next steps name each one.

**Update 2026-10-14: the next build is listed in SM-3 § "Next up".** The 2026-10-14 planning pass
(design-amendments-2026-10-14.md) minted FEAT-112..118 and put them in build order there.

**Update 2026-10-12: SM-1 shipped, SM-2 closed, SM-3 IS OPEN.** SM-3 now carries two halves —
The Machine (wear, breakdown, the jalopy) and Places and Missions (POI classes, the job budget, the
mission types). Each half has its own ticket table at the end of the SM-3 section. The dated
history below is retained as written.

**Shipped:**
- **SM-1 — THE DAY IS IN** (FEAT-47 + FEAT-45, both closed 2026-07-30; the owner ratified the
  concrete mechanics in-session — the closed tickets carry the full spec):
  - `src/day.js` — the 24-min day on a quantized sky-push ladder; `runState = { day }` (the
    SM-INV-12 run-layer object, introduced here); **energy** (18 h tank, 1 h/h drain) with the
    sleepy/tired/exhausted ladder at 14/16/18 h awake; eyelid blinks escalating into 200–600 /
    400–1000 ms control-loss dozes (flag-gated off by default — the `day-clock.mjs` gate proves
    inertness); coffee +5 h now / −2 h at wake (net positive; −3 until 2026-10-20).
  - `src/camp.js` — dispersed-camping zones (~20% global density, ~1 km discs, window-invariant,
    `camp-zones.mjs` gate) rendered as BLM-style yellow road casings on the map, camping tethered
    to ≤ 20 m of the road edge; park-to-make-camp on the FEAT-46 brake-latch edge; the **vibe**
    bar (flat 50 / shade 30 / water 20); a 30-min make-camp that digs a 6 m pad through the
    unified pad carve; sleep = energy meter + integer-hour timer, `r(vibe)` avg-full-in-8-h /
    best 2× worst; mom's house at the spawn (fixed average vibe). **Superseded 2026-08-05 (FEAT-60):
    mom's house is a POI on a lay-by pad from the region roster, not a point at the spawn, and it is
    not a camp — it borrows camp.js's sleep path only.**
  - Deliberately unbuilt: doze *content* (the Roamer — SM-5, owner-gated), coffee as an item
    (SM-2/3), tent/campfire visuals (deferred), wear coupling (SM-3).
  - **Re-shaped 2026-08-02** to the ratified 20-day run: **FEAT-54** (`3fadbea`, ticket open for its
    remainder) applied the mechanical deltas — 16 h tank, ladder onsets at 12/14/16 h awake, sleep
    rates 4/3 & 8/3, `rankTightenDays` 8 → 20, `dayTierTable` extended to 30 entries on the ~5×
    asymptote. **FEAT-55** (closed) added **sleep debt** — energy runs to a −8 floor and the night
    repays it — plus the RoR2-style energy ticker with hour ticks and stage colours.
- **FEAT-29 par oracle** (`src/par.js`) — built early **by design**: pure math, order-independent,
  and it de-risks the most load-bearing `[DEFAULT]` in the economy (physics-honest par). Its
  `gradeRun()` already computes the **D/C/B/A/S ranks** the 2026-08-01 performance model adopted as
  par's player-facing surface. *(No longer "the only completed story-mode ticket" — FEAT-45 and
  FEAT-47 closed 2026-07-30.)*
- **Beta mission harness** (`src/mission.js`) — point-to-point missions with accept/regenerate,
  scored against par. **This is a test rig for FEAT-29, not SM-2 delivery** — DESIGN.md
  (2026-07-20 b) calls it *"a testing harness for the par economy, not final gameplay"*, and
  regenerate is explicitly a testing affordance: **real story mode has no do-overs.**
- **Story sandbox** (`src/story.js`, FEAT-43) — routing-frozen bounded region, debug lockout seam.
  Ticket still open; the region-confinement half is in.
- **POI substrate** — `src/poi.js`, FEAT-46 lay-by pads (merged; **ticket closed 2026-08-02**).
  Extended the same day (`dd5bcb5`): a POI job **stages** rather than counting down — a 25 m start
  threshold with orange↔green rings, the ratified *"a job stages; it does not count down"* rule.
- **Cab instrumentation** — `src/cluster.js` (**FEAT-49 gauge cluster — ticket closed 2026-08-03**;
  the merge was `54cc10d`, the ticket had simply been left in `pending/`). Two open tickets hang
  off it that are really **SM-3 wear-model work arriving early**: **FEAT-51 coolant temp** (the
  radiator/overheat → power-loss → head-gasket chain DESIGN.md already specifies) and **FEAT-50 fuel**
  (**ratified 2026-08-01** — fuel and gas stations are in; see the note under SM-3).

**SM-2 CLOSED 2026-10-04** (see the SM-2 section). *History:* **the economy spine went in** [2026-08-01]. **FEAT-53** (ticket in `todos/pending/`,
phases A–C built the same day the milestone opened) implements the ratified performance model on the
existing point-to-point missions: `src/economy.js` (payout line, dayTier, day-tightened rank
thresholds, `runEconomy` wallet + mission points — displayed as **"good deeds"**, owner theming),
terms frozen at accept (tier AND thresholds — owner ruled lock both), settle-once on arrival, the
**single-offer rule** (one cached job per POI per day; accept consumes it), the do-over lockout
(regenerate/retry inert on paid jobs, alive on the unpaid Quick Job rig), result-card rank colours +
payout, the `#run-hud` wallet, and gates (`economy.mjs`, story-poi §7–8). Phases A–C are **owner-verified**
by a live drive-through.

**Phase D landed as the par re-anchor; FEAT-53 CLOSED 2026-08-18.** Item 1 (`k`) was re-derived
twice — 0.35 → 0.30 against the recalibrated par scale, then 0.30 → 0.24 when break-even moved to
the B/C boundary, then ×0.1 → **0.024** on the owner's currency rescale. Item 2 arrived as a change
of *meaning* rather than a tuning pass: par became the C/D boundary (the slowest passing drive),
thresholds were re-cut and fitted to owner-labelled drives, `rankDayLate` softened 7% → 3% to stop
rank S going mathematically extinct mid-run, and a **per-region payout multiplier** was added as the
progression dial — because `dayTier` rises with maintenance and so nets to nothing on its own.
`dayTierTable` itself was deliberately NOT touched: it has to balance against SM-3's repair costs,
which still do not exist. That, plus the 27-point recount SM-INV-14's shifted economics forces, is
**FEAT-69**.

**The paper route is planned and ticketed, not built** [2026-08-04]. **FEAT-61**
(`todos/pending/feat-paper-route.md`) is SM-2's first real mission type; the approved plan is
`.planning/handoffs/HANDOFF-2026-08-04-paper-route.md`. It carries **two amendments to ratified
docs** that land before any code (Phase A): the paper route gets a **par-derived, diegetic deadline**
(striking §2's "not a timer, it's an inventory and a sunset" in `missions.md`), and **accuracy becomes
a fifth scoring axis**. Coverage, accuracy and time collapse into one *effective ratio* through the
unmodified FEAT-53 payout line, so SM-INV-3/4 hold by construction and no economy constant moves.
Progression is voiced by Uncle Larry (4 → 9 → 12 → 15 houses), on the run layer. Nothing is
implemented — the worktree `feature/paper-route` is untouched.

**The elevation question under the economy is SETTLED: BUG-41 closed WONTFIX** [owner,
2026-08-03 — *"par feels good as is"*]. Par prices grade off the *routed* polyline, not the
`runProfile().gradeY` the world is carved to, and it stays that way. Measured directly, the two
series agree to **centimetres through every run's interior** and diverge only in the junction end
bands (median 36 m wide, peak up to 30 m) — where par has already clamped the reference truck to a
junction speed cap, which is why re-pricing moves par only 0.61% median. Par has no
vertical-curvature term, so the finer series carries nothing par can express; and FEAT-30 fitted
`PAR_REF` through this same sampler, so the basis is calibrated, not approximate. A **drift alarm**
(`test/mission-network.mjs` §7) now pins that shape, so the ruling fails loudly if a future carve
stage widens those bands into the interior. **Phase D item 2 is therefore unblocked** — it waits
only on SM-3 costs.

**Road-feel work landed alongside** and is why the drive under all of this is smoother: BUG-40
(deg-2 connector hump — the hidden launch ramp at tight kinks) and **QUAL-24** (deg-2 chain merge —
a deg-2 join now *is* one road, one centerline object, rather than two roads plus an overlay; the
connector overlay survives only as the frontier fallback). Both closed.

*(Prerequisite audit, retained: SM-1 ✓ shipped 2026-07-30; POI anchors ✓ via FEAT-46, which
supersedes FEAT-21's core — FEAT-21 retains only the variety pass and never blocked SM-2. The
2026-08-01 performance model settled payout/progression/rank before implementation began, exactly as
intended.)*

**Consequence worth stating:** the day now exists for the par economy to press against — the SM-1
"gap in the build" note from 2026-07-29 is resolved. What money buys and costs is still SM-2's to
answer; the feel targets (dozing terrifying, site-hunting real) are the owner's drive to judge.

---

## The free lane — always safe to build

Order-independent work. **Building any of this is never out of order**, and none of it needs
story-mode go-ahead. Listed so that picking one up never feels like a detour.

| Ticket | Story-mode role |
|---|---|
| **FEAT-28** region-gated connectivity | THE progression primitive. Connectivity gate == region unlock == trail-closed barrier (SM-INV-13). SM-4 wires **mission points**/story beats to its unlock trigger. **Its recurring-load problem is RESOLVED** [2026-08-01]: unlocks are run-layer (Open Q3) so validation recurs ~6× per run, and the fix is to **hide it, not budget it** — warm the next region on the worker the moment the player **accepts the region-unlock main mission**. See the ticket's "The unlock load is HIDDEN, not budgeted". |
| **FEAT-26 / FEAT-27** rockslides (ambush/static) | Risk content — the procedural dressing that makes "drive at the limit" a bet. FEAT-26's flag-gated-nondeterminism pattern is the template for SM-INV-12. Its "what does a hit do" question resolves in SM-3's wear model. |
| **FEAT-23** drivetrain architecture P2–P5 | Parts-as-cars substrate (SM-INV-10). The parts-selector phase becomes the jalopy generator's roll-space in SM-3. |
| **FEAT-04a** visual vehicle swap | Jalopy variety reads visually — and, post-2026-07-29, the garage's roster is *starting vehicles*, so this carries more weight than it used to. |
| **FEAT-52** off-network generator | ONE generator for spurs, cuts, camping areas, logging sites and POI candidates (DESIGN.md "The off-network layer"). Absorbs FEAT-38 mode B and FEAT-32's siting. Substrate for the deferred Highway/Shortcut pair. **Two passes as of 2026-08-02** — inherent difficulty (free), then discrete **carved** hazards that the Shortcut's esteem clears; hazard *placement* stays worldgen, *removal* is run-layer. Also owes #05 the **intentional-non-shortcut-skip detector** (>~200 m of road distance saved off-network, penalty scaled by magnitude). |
| **FEAT-109** engine stall | ✅ closed 2026-10-23 — shipped with the FEAT-126 gearbox. Waits on FEAT-23's manual transmission (owner, 2026-08-22: no stall behind a torque converter). A stall is a breakdown predicament, never a death (SM-INV-1). |
| **FEAT-38 / FEAT-32** dirt roads; logged and clearcut forest | Their siting is absorbed by FEAT-52 (above). Dirt roads add a second surface class and the dispersed-camping spurs. |
| **FEAT-41** game menus + UI | The shell every player-facing feature docks into, including the mode split SM-1 needs. |

*(This table was formerly "SM-0 — Enablers". Same content, named for what it is. `SM-0` remains a
valid cite for it.)*

---

## SM-1 — The Day (sleep is the clock) ✅ **SHIPPED 2026-07-30**

**Requires:** nothing.
**Tickets:** FEAT-47 (day clock, sleepiness, doze) · FEAT-45 (dispersed camping areas) — **both
closed**; see `todos/completed/` for the as-built spec, and "Where we are" above for the summary.
The scope below is the plan as written; where it and the closed tickets differ, **the tickets are
what exists.**

**Goal:** the work → read your eyelids → break off → hunt a site → arrive loop is *felt*, with no
economy attached. The last leg of the day is the game (SM-INV-6).

- **Game-mode shell** (ratified 2026-07-16): main menu selecting Free Roam / Story Mode (/ one-off
  scenarios later). Story mode boots region-limited with **debug tooling behind a cheat or debug mode** (DEC-045) and sliders
  fixed. Extend the existing `window.__setGameMode` seam — do not invent a second mode mechanism.
  Free Roam remains exactly the game built to date. *(FEAT-41 is the fuller version of this.)*
- Run clock: **24-minute in-game day** [RATIFIED 2026-07-29] mapped onto sky time-of-day
  (`SKY_CYCLE` in `src/sky.js` already exists); day counter. **16 waking hours + 8 hours' sleep**, and
  the clock **pauses in shops, service stations and camp** → a day costs **~18 real minutes** →
  **20 days per run** [RATIFIED 2026-08-02; the 24-min cycle itself is unchanged. Successively
  corrected from 10–15 (divided by the sky cycle) and 7–8 (charged travel as off-clock overhead)].
  **Shipped `day.js` needs `fullEnergyH` 18 → 16** and its sleep-rate mean 2.25 → 2.0; see
  `run-shape.md` → "Code deltas".
- Sleepiness state: accrues over the waking day; coffee = loan (alert now, sleepier tomorrow).
- **Doze**: eyes-close overlay + control attenuation, periods lengthen with sleepiness. Not a fail
  state (SM-INV-1). Flag-gated for headless gates (SM-INV-12).
- **Camping**: seeded, window-invariant campable-ground detection from worldgen (flat ground,
  lake/stream adjacency, meadows — water + flat-ground data all exist). Camping is a **button gated
  by campable ground** (SM-INV-6 as reversed 2026-07-19), with a worldgen-scored quality preview.
  Site-quality stub (good/bad night) is enough to close the milestone; full dimensions are an open
  question. **FEAT-45** is the ticket; if **FEAT-38** dispersed-camping spurs exist by then, their
  scored clearings are ready-made candidates — share one "good ground" score.
- **Exit:** a player naturally plans their day around getting somewhere sleepable; dozing on a
  mountain road is terrifying; no HUD countdown anywhere (SM-INV-3).

## SM-2 — The Wager (par, missions, payout) ✅ **CLOSED 2026-10-04**

> **Closed by the owner 2026-10-04, with the 2026-09-30 payout re-cut signed off** (`f163e6c`, the
> last SM-INV-4 amendment in DESIGN.md: completion pays a guaranteed Base pay of half the max, the
> clock earns the rest as a tip on ONE continuous line, break-even is a day of ~1.5 base pays, no
> time limits). The scope below is the plan as written; the closed tickets are what exists.
> **Carried forward, not blocking:** FEAT-69 (`dayTierTable` + the SM-3 repair prices, owed a
> re-price against the ~$7.50 day — SM-3 work now) and the delivery content (FEAT-88 Haul,
> FEAT-89 Courier shapes, FEAT-91 haul yards, FEAT-96 Freight, FEAT-97 Fragile, FEAT-67's remainder).
> **All of it is tracked under SM-3 since 2026-10-12** — see SM-3 "Places and Missions".

**Requires:** SM-1 (the day is the budget every mission type spends) — **MET 2026-07-30**;
POI anchors — **MET** by FEAT-46 (shipped), which superseded FEAT-21's core.
**Already in hand:** FEAT-29 par oracle; `gradeRun()` already computes the D/C/B/A/S ranks; the beta
mission harness to test against.

**Goal:** money exists and the arithmetic says: lazy day nets negative, brave day nets positive —
which the performance model makes true **by construction** (a day at the **B/C boundary** is
break-even — re-anchored 2026-08-16, was "a day at par").

**The performance model is RATIFIED and specified** (DESIGN.md "The performance model",
`missions.md` "Performance, points and payout") — this milestone implements it, it does not design it.
**Re-anchored 2026-08-16** (DESIGN.md "Ratification pass 2026-08-16"): par became the C/D boundary.
This rebalance IS Phase D item 2, plus a re-do of item 1 (`k` 0.30 → 0.24, then ×0.1 → 0.024):

```
par    = referenceTime × PAR_SLACK   PAR_SLACK 1.15 — the standard; PAR_REF stays the physics
ratio  = elapsed / par               payout = parBase × dayTier × clamp((1.15 − ratio)/0.30, 0, cap)
                                     break-even 0.85 · par 1.0 pays half · zero at 1.15 · k 0.0255
```
- **`parBase = k × par`** — base scales with the road (stops tiny-job farming). `k` is the one
  economy tunable: maintenance cost per second of par-driving.
- **`dayTier`** — step function of run day, **locked at mission accept**; rising payouts track
  escalating maintenance. The 1 a.m. accept buying tomorrow's rate is a **feature**.
- **Rank thresholds tighten with run day** — the brake on the rising tier. **Par never moves**
  (SM-INV-2 as amended 2026-08-01). Since 2026-08-16 only **S/A/B** tighten: **C is pinned at 1.0**
  on every day, because par IS the pass line and a drifting C would make a drive at par start failing.
  Thresholds **S 0.77 · A 0.81 · B 0.85 · C 1.00** *(re-cut 2026-09-07 on router-v2 roads — the
  v1-fitted S 0.72 had never once been cleared by an honest drive)*; day-20 S must stay reachable
  (gated, against the best HONEST drive on record).
- **Rank is display only, result-card only, never live** (SM-INV-3 as amended).
- **Progress = mission points**, not XP: 1 at B+, ½ at C, 0 at D; authored per-region counts
  `6·6·6·4·3·2` = **27 points** over **six regions**, against a day budget of `4·4·4·3·3·2` = 20 days
  (SM-INV-14 as rewritten; `run-shape.md`). **Superseded 2026-10-12: three regions, ~12–14 days —
  counts owed a re-cut (DESIGN.md open question 2).** **Superseded again 2026-10-14: three regions of
  about a week, provisionally 7 / 6 / 5 days; the re-cut is FEAT-69.** **The ramp is mission *length*, not count** — ~5–7 h par in
  region 1, ~12 h (a whole day) in region 6.

- Mission board at POIs: hand-authored types × procedural dressing. **The taxonomy lives in
  [missions.md](missions.md)** — four scoring axes (margin / coverage / restraint / clearance), three
  delivery types (point-to-point / fragile / freight).
- **First real type: the paper route** (coverage) — the uncle's job (see [opening.md](opening.md)).
  Its budget is *a day-fraction, not a clock*: the route ends when the light goes. Needs SM-1.
- Payout = **continuous** margin against par (SM-INV-4 as ratified 2026-08-01); par surfaces only as
  payout and a rank letter, never as a clock (SM-INV-3).
- **Mission points are run-layer** (SM-INV-14) and gate *when a region's main mission becomes
  available*; money buys parts. **Points buy access, money buys parts.**
- **Bonus objectives** — a giver offering *"a little extra if you finish with an A"*, paying in an
  unnamed **item** (spare tire, cooking kit). The one legal pre-drive target: a standard with no clock.
- Currency + running costs (consumables priced so lazy-day-negative holds; real wear costs are SM-3).
- At least one non-par type early (eggs unbroken / don't spook the horses) so par-scoring doesn't eat
  the tone (DESIGN.md §Failure modes). Fragile (§3b) is that type.
- Hard-timer types allowed (SM-INV-3 as amended) — but the default mission has no clock.
- Camping mid-mission is **job-dependent** (2026-07-19): short/perishable jobs die overnight, longer
  hauls permit next-day delivery. The mission's fiction says which.

## SM-3 — The Machine + Places and Missions

**Requires:** SM-2 (money must exist before a repair economy means anything) — **MET 2026-08-18**
(FEAT-53 closed; the payout line, wallet and dayTier all exist).

**Goal:** the second death condition exists, every run starts in a different bad truck, and the
region is full of places that post and receive real jobs.

**Two halves [owner, 2026-10-12].** *The Machine* (wear, breakdown, the jalopy) is everything from
here down to "Places and Missions". *Places and Missions* (POI classes, the job budget, the
delivery types) was its own push from 2026-10-07 and is folded in here so the open story work sits
under one milestone. The halves do not block each other.

> **The component model below is RATIFIED** [owner, 2026-08-19] and **RECONCILED WITH THE BUILD**
> [owner, 2026-08-23: *"current implementation is source of truth"*]. Where this table once
> described an intent that the build then improved on, the table has been corrected rather than the
> code — the damage sources marked below changed because driving them showed the original signal was
> the wrong quantity, and each is argued in `design-amendments-2026-08-23-sm3.md`.
>
> It supersedes the shape sketched in DESIGN.md "Damage, wear & repair" wherever the two differ — specifically: suspension splits into
> **springs and dampers** as separate tracks; **armor**, **headlights**, **alignment** and **wheels**
> are new classes DESIGN.md does not have; and wheels are separate from tires. Everything DESIGN.md
> ratified earlier still stands: one framework, per-component 0–100% condition, honest physics
> signals only, out of the hot loop, per-run state (SM-INV-8), time+intensity never distance
> (SM-INV-5).

### Build decisions [owner, 2026-08-19]

- **Alignment gets REAL static geometry**, not damage-only offsets. Toe and camber become genuine
  vehicle parameters with stock 2002 Ranger values, and damage perturbs them from there. This
  **shifts the handling baseline of every vehicle and rebaselines every physics gate** — accepted
  knowingly, because a truck that has never had alignment is a truck that cannot lose it.
  Implementation reference: the `feature/out-of-round` worktree, where the owner is building the
  toe/camber geometry alongside the runout work. **Port that, do not invent a second one.**
- **FEAT-51 (coolant temp) is folded into this milestone.** The radiator's only damage source is
  impact and its only effect is temperature, so the thermal model is not a dependency to wait on —
  it is part of the radiator track.
- **Death is in scope.** Both SM-INV-1 fail states land here: the fatal-crash impact threshold and
  the unrecoverable-breakdown run-end. **The fatal threshold is 80 mph of Δv, measured off the
  vehicle** — the same speed the armor curve saturates at, so total armor loss and death are the
  same impact (owner restored that coincidence 2026-08-23 after the armor re-anchor briefly split
  them). Severity comes from the truck's own velocity change across the collision, NOT from the
  engine's accumulated contact impulse, which is not net momentum transfer. This pulls SM-4 run-lifecycle work forward far enough that
  a dead run needs somewhere to go.
- **Ships in three slices**, each merged and driven before the next starts:
  1. the condition spine + debug tooling + per-tire μ + its wiring gate + every wear track that
     needs no new physics (brakes, tires, engine, springs, dampers);
  2. impacts + armor + wheels (out-of-round);
  3. thermal + headlights + alignment + the damage GUI + the death conditions.

### The component tracks

**Twenty-seven tracks in nine classes** (the air filter joined 2026-08-23). Left/right is deliberately NOT separable on suspension or
brakes — the player should not be asked to manage eight independent corners.

| Class | Tracks | Damaged by | Effect when worn |
|---|---|---|---|
| **Armor** | front bumper · left side · right side · rear bumper | impact | absorbs impact energy destined for the components behind it; absorbs *less* as it degrades |
| **Tires** | ×4 independent (FL/FR/RL/RR) | slip velocity × time (dominant) + cornering force × time (minor). **Puncture** on bump-stop force against a worn tire — 84 kN at 50% condition falling to 30 kN at 10%, and fresh rubber cannot pop at all | per-tire friction coefficient falls **flat-then-cliff** — a half-worn tire keeps 97% of its grip and the loss arrives in the last third, because a real tire at 50% tread grips very nearly like a new one. A FLAT drops grip 30% and collapses the carcass rate to 5% of stock (not zero — a flat tire still stacks up against its rim) |
| **Wheels** | ×4 independent (FL/FR/RL/RR) | **rim contact** — the tire squashed clean through its soft band onto the road, or the rigid wheel core striking debris — plus impact through the armor. Past a YIELD force only: below it the rim springs back | radial runout — the wheel goes out of round, ≤ 0.04 m peak-to-peak |
| **Suspension springs** | front pair · rear pair | bump-stop PEAK force, per event (never integrated over time) + side impacts | spring rate falls, non-linearly (most of it in the last 30%) — bottoming out at **50% of stock, never zero** |
| **Suspension dampers** | front pair · rear pair | high suspension displacement rate + side impacts | damping rate falls, non-linearly (most of it in the last 30%) |
| **Brakes** | front pair · rear pair | ∫(brake torque × **wheel speed** × time) — the friction ENERGY the pads dissipate; **never** impact | max brake torque falls, non-linearly (most of it in the last 30%) |
| **Engine** | one | front impact + engine temp above 110 °C + slow f(rpm, torque, load), **multiplied by up to 20× on a blocked air filter** | available torque falls at all rpm (curve below) |
| **Air filter** | one | the air the engine breathes — the same rpm × load the engine track integrates, since airflow is what carries the dust in | **nothing at all above 20%**, then engine wear multiplies hard. ~30 min of hard driving to replace. Cheap consumable; the asymmetry IS the mechanic |
| **Radiator** | one | **impact only** | available cooling rate falls → engine temperature climbs |
| **Headlights** | left · right | front impact, much worse when the front bumper is compromised | flicker below 50%, permanently dark at 0% |
| **Alignment** | ×4 per wheel | impact (front bumper protects front, rear bumper rear, each side protects its own) + **really hard bump-stop hits**, on a floor far above the spring track's so ordinary landings never touch it | random toe + camber offsets applied to the affected wheels, bounded |

### Armor — the mechanism that ties impacts together

The four armor tracks are not components the player repairs for their own sake; they are a **damage
budget standing in front of everything else in their region**. An impact in a region is first
absorbed by that region's armor. What gets through to the components behind it scales with how
badly that armor is already crushed: fresh armor passes almost nothing, destroyed armor passes
almost everything.

**What each piece protects:**

| Armor | Protects |
|---|---|
| **Front bumper** | radiator · engine · headlights · front wheels · front alignment · front suspension (springs + dampers) |
| **Left side** | FL + RL wheels · suspension · left-side contribution to alignment |
| **Right side** | FR + RR wheels · suspension · right-side contribution to alignment |
| **Rear bumper** | rear wheels · rear alignment |

The consequence the design wants: a truck with a mangled front end is not merely ugly, it is one
more front-end tap away from a punctured radiator and a dead engine. Armor is the thing that makes
the *order* of your crashes matter.

### The impact calibration [owner, 2026-08-19]

**Impacts are priced on contact IMPULSE, not on Δv.** The engine reports the manifold's normal
impulse in N·s; a glancing clip transfers almost none of it while a square hit transfers the lot, so
the severity of the *contact* drives the damage rather than the speed you happened to be doing. The
mph figures below are the calibration language, converted through the reference square, dead-stop
collision: **`v_eq = J / mass`** — the speed a hit would have shed had it stopped the truck dead.

Two points per component define a power law, `damage = d10·(v/10mph)^n` with `n = ln(d60/d10)/ln 6`:

| Component (UNPROTECTED) | 10 mph | 60 mph | n |
|---|---|---|---|
| Armor itself | 10% | 100% | 1.285 |
| Headlight | 10% | 100% | 1.285 |
| Radiator | 5% | 50% | 1.285 |
| Engine | 1% | 20% | 1.672 |

**Worth stating plainly:** `n = 1` would mean damage proportional to *impulse*, `n = 2` proportional
to *kinetic energy*. The ratified anchors sit between the two, so this is a fitted curve rather than
either textbook law — it is what the owner's two points say, not an appeal to physics.

**Armor absorption**: 90% absorbed at full health, 10% absorbed at 10% health. Straight
proportionality (`absorbed = 0.9 × condition`) reproduces both anchors, so the simple form *is* the
ratified curve. Consequence, and the point of the whole mechanism: the same 30 mph tap costs the
radiator 2% behind a fresh bumper and **20% behind a crushed one** — ten times worse.

**Alignment** does nothing below **30 mph** and saturates at **80 mph** at roughly **±2° camber** and
**±0.5° toe**, randomly signed and randomly split. The randomness is real but **seeded**, so a run
replays identically (INFRA-03, FEAT-26's flag-gated-nondeterminism pattern).

**60 mph is the fatal-crash threshold** — the same impact that writes off the armor. Armor does not
save you from it: the deceleration is what kills, and the bumper only decides what breaks on the truck.

### The wear calibration [owner, 2026-08-19]

- **Tires: 70 h of hard driving costs 20%.**
- **Brakes: 120 h of hard driving costs 20%** (front axle — the rears share the constant and get
  there at ~347 h, because fronts really do wear about twice as fast).

Neither can be turned into a constant without saying what *hard driving* is, because the model
integrates slip velocity and brake torque rather than hours. The duty cycle is therefore stated out
loud and lives in `test/calibrate-wear.mjs`: **25% of the hour at the grip limit, 15% on the brakes
at 60% pedal**. That script measures what the honest signals actually read under real `stepPhysics`,
mixes them by that duty cycle, and solves the durability constants. **Argue with the duty cycle, not
with the constants** — and re-run the script rather than hand-editing them.

Springs, dampers and wheels have **no owner-set rate**: there is no conversion from game feel to
bump-stop force or wheel rate, so they start at chosen values and get tuned by driving.

### Durability — per-component, and a parts lever

Components do **not** share a damage scale. Heavy-duty suspension survives far more bump-stop
abuse than stock. Implementation is free to express this either as more health or as less damage
per insult — the two are algebraically the same and no invariant cares which. Whichever is chosen
must be **one** mechanism used consistently across all tracks.

This is the seam parts upgrades dock into (SM-INV-10 — parts are *described, never scored*): a
heavy-duty spring is not "+10 suspension", it is a spring that takes longer to sag.

### Per-track detail (the ratified numbers)

**Tires.** Wear = slip velocity × time (**dominant**) + cornering force × time (minor). Effect is a
straight reduction of that tire's friction coefficient, which requires **per-tire μ** — the physics
today reads one global `frictionCoeff` (`src/tire.js`), so the per-wheel scale chain has to be
introduced. The friction loss is **larger on dirt than on pavement** (DEC-880, 2026-12-24: the other way round on gravel and dirt roads). Punctures become possible
below ~30–50% condition and are triggered by the **same high suspension displacement rate signal
the dampers read** — one signal, two consumers. Existing DESIGN.md rules on puncture probability
and roadside self-change are unchanged.

**Wheels.** Separate from tires, separate criteria, separate effect. Damage makes the wheel
**out of round** — the mechanism already prototyped on the `feature/out-of-round` worktree, where
`params.wheelRunout` modulates the contact-query radius once per wheel revolution. **0.04 m
peak-to-peak is the ratified upper limit** at zero condition. Damaged by high suspension
accelerations (same family as the damper signal) and by impact, especially where armor is missing.
The prototype's single global runout becomes **per-wheel**, driven by wheel condition.

**Suspension springs** — front pair and rear pair. Damaged by **bump-stop force** (the honest
signal `src/suspension.js` already computes as `bumpForce`) and by impacts to the corresponding
side. Effect: spring rate falls, **non-linearly, with most of the reduction in the last 30% of
health**. Verification: hit a big dip hard enough to properly engage the bump stops.

**Suspension dampers** — front pair and rear pair. Damaged by **high suspension displacement
rates** and by side impacts. Effect: damping rate falls, non-linearly, most of it in the last 30%.
Verification: washboard road at speed. **Open risk, stated by the owner:** we may not have enough
fidelity in the wheel-rate signal to decide honestly when a damper should take damage. If the
signal turns out to be too noisy, that is a finding, not a failure — say so rather than inventing a
proxy.

**Brakes** — front pair and rear pair. Wear = ∫(brake torque × time). **Impacts never damage
brakes.** Effect: max available brake torque falls, non-linearly, most of it in the last 30%.

**Radiator.** **Impact only** — no wear track at all. Very sensitive once the front bumper is
compromised. The radiator supplies a **cooling rate** to the engine; if that rate cannot carry the
heat the engine is making at its current rpm and load, engine temperature rises.

**RE-RULED 2026-10-16 (owner, FEAT-51 — supersedes the 30/90/104/105 °C sketch and its boil-off):**
no coolant level at all; radiator condition is the cooling capacity directly.

- **100 °C** operating (thermostat, gauge mid). Gauge C = 90 °C, H = 110 °C.
- **110 °C** — engine damage (0.1%/s per °C over) and temporary power loss (3%/°C) begin.
- **50%** radiator holds the stock engine at full load just under the mark (109 °C); below it, it
  cannot. **0%** holds idle at 109 °C and overheats under any real load.
- Heat follows fuel (`fuelPowerW`, shared with FEAT-50); engine off soaks back to ambient overnight.
- Warm-up/cool-off on game time (~24 s real from cold), overheat on real time (~30 s, 0% at full
  load, 100 → 110 °C). Hood steam over 110 °C.

This is **FEAT-51 (coolant temp)** arriving as part of this milestone rather than before it: build
the honest temp signal and the FEAT-49 gauge needle together with the condition consequences.

**Engine.** Damaged by front impact (much worse with a compromised front bumper), by sustained
operation **above 105 °C**, and — **very slowly** — by f(rpm, torque, load). Effect is a single
correction factor on engine output torque at all rpm:

```
condition 100% → 20% :  torque × 1.00 → 0.90   (linear)
condition  20% →  0% :  torque × 0.90 → 0.40   (linear)
```

The air-filter sub-track from DESIGN.md is unchanged and still owed.

**Headlights.** Damaged by front-end collisions, disproportionately once the front bumper is gone.
Below **50%** they **flicker**; at **0%** they are permanently dark. Flicker driven by vehicle
**g-force** if that can be made to read well — a jolt makes a dying headlight stutter, which is
both diegetic and free information about how bad the damage is.

**Alignment** — front and rear. Impact applies **random toe and camber offsets to the affected
wheels**, bounded. **This wiring does not exist yet**: the vehicle currently has no toe or camber
in its wheel geometry at all, so alignment is not a damage track bolted onto existing physics — the
underlying geometry has to be introduced first.

### Tooling this milestone must ship

- **Damage indicator GUI** *(BUILT — FEAT-90, `src/damage-screen.js`)* — a simple **top-down schematic** of the truck. Each component reads
  **green at full health through to red at zero**, gradient between. (Owner has a reference image
  available on request.)
- **Debug: disable damage** — a checkbox. Disabling does **not** freeze components where they are;
  it restores or degrades every track to **75%** and locks it there. 75% is the nominal condition
  of a used vehicle in this game.
- **Debug: component poke** — a selectable component list with **−25% / −5% / +5% / +25%** buttons,
  so any condition state can be reached in seconds without driving to it.
- **Per-tire μ wiring check** — a real test, not an eyeball: hold a steady-state corner, change one
  tire's friction coefficient, and confirm the cornering force moves the way that corner predicts.
  Getting FL/FR/RL/RR mapped wrong is silent and would poison every tire-wear conclusion after it.

### Still owed from the original SM-3 scope (unchanged)

- **BUILT 2026-10-20 on `feature/parts`** (owner rulings that day): the parts system (`data/parts.js`,
  `src/parts.js` — a part is one tire (any corner) or one axle's pair, matching the damage tracks; families
  now and brands later, rarity tints gray/green/blue/orange), the
  **service center at every auto shop** (`src/service.js` — repair vs buy are separate, the part that comes off
  is sold at half price × condition or kept with its wear, an inventory part is repaired as its own item,
  browsing holds the clock, work adds labour hours), and the **Recovery card in full** (`src/recovery.js` —
  the tows only, distance and cost, to the gas station or the service center; end run when stuck and broke.
  The gas can, the spare (90 min) and the tire plug kit are inventory uses — a plug is the whole stop: 2 h by
  hand, 30 min with a compressor, owner 2026-10-21). Part thumbnails: the items session. Prices/hours are placeholders for FEAT-69.
- **Repair, tow & death**: roadside self-service vs. town station, both cost time + money. **Tow** =
  fast-travel to nearest town, priced near-prohibitively; can't-afford-tow ends the run. Two deaths
  only (SM-INV-1): fatal crash impact or unrecoverable breakdown.
- **Diagnostic screen** (FEAT-34 instrument cluster): every track, air-filter warning critical. The
  damage GUI above is the debug/authoring surface; the diagnostic screen is the player-facing one.
- **Jalopy generator**: seeded roll over FEAT-23's parts space + starting wear. Every roll
  technically run-winning (SM-INV-7).
- Parts as found/bought items, **described never scored** (SM-INV-10). Catalog: [items.md](items.md).
- **No in-run vehicle purchase** (SM-INV-15) — parts yes, vehicles no.

> **Fuel is RATIFIED** [owner, 2026-08-01: *"there should 100% be fuel in the game and gas
> stations"*]. This resolves the contradiction between **FEAT-50** and `items.md`'s old *"Fuel? NOT
> DESIGNED"* row, in favour of fuel — the row is struck and DESIGN.md gains a **"Fuel and gas
> stations"** section as the design of record. What it means for this milestone:
>
> - **Fuel is the distance axis SM-INV-5 deliberately omits.** Wear prices how hard and how long you
>   drove; fuel prices how far. Neither has to lie about the other.
> - **Running dry is NOT a new fail state** — it is the existing breakdown *predicament* (SM-INV-1):
>   immobilised, fix it with a jerry can or pay for recovery. Only the existing can't-continue-and-
>   can't-afford rule ends the run.
> - **Gas stations are a POI type** and a cheap, common service venue — the counterweight to the
>   rare, expensive town service station, and the early game's one non-punishing place to spend money.
> - **Fuel price is the most legible carrier for Q9A cost escalation** there is.
>
> Build order: FEAT-50's tank + burn is **free-lane** (an honest needle for the shipped FEAT-49
> gauge). The *station economy* is SM-2/SM-3 work.

### The Machine — open tickets (2026-10-12)

Built: the condition spine and wear tracks, impacts + armor + wheels, alignment (BUG-79), and the
player damage screen (FEAT-90). Open:

| Ticket | What |
|---|---|
| FEAT-69 | `dayTierTable` + repair prices, re-priced against the ~$7.50 day |
| FEAT-93 / FEAT-94 | hazard punctures; driving on a flat |
| FEAT-70 | the wheel's disc contact, solved rather than sampled |
| FEAT-106 | road damage — potholes and cracks |
| FEAT-50 / FEAT-51 | fuel; coolant temp (the radiator track) |
| FEAT-34 | instrument cluster — the player-facing diagnostic screen |
| FEAT-235 | the cluster redesigned to the 2002 Ranger reference — round 1 built on `land/feat-235`, held for the owner's look (owner, 2026-11-16) |
| FEAT-216 | damage alerts — persistent criticals, re-report each 10 % (DEC-327, DEC-330); built, owner's look pending |
| FEAT-57 | ABS + traction control as parts |
| FEAT-83 | world-placed debris that `causesDamage` — a damage source |
| FEAT-202 | oil changes — an oil track that wears with load and rpm and scales engine wear; auto shop only (owner, 2026-11-13) |
| FEAT-203 | tire iron + floor jack — the spare change is 2 h bare, 30 min with both (owner, 2026-11-13) |
| FEAT-207 | rear-axle gear ratios as findable parts, shorter ratios rarer (owner, 2026-11-13) |
| FEAT-209 | dynamic gas prices — each station within ±5 % of the day's price (owner, 2026-11-13) |
| FEAT-230 | cooking at camp — the potato, groceries, and the cooking kit's job |
| FEAT-231 | bed friction — the rubber mat (μ 0.30) and the bedliner (μ 0.60) |
| FEAT-233 | the pump's own face shows the sale, live, in rolling drums |
| FEAT-244 | every repair menu level is coloured by its worst component — ✅ closed |
| FEAT-250 | hunger is a satiety counter that foods stack into; six new foods |
| FEAT-258 | bump start — already turning above 300 rpm, the key press starts the engine |
| FEAT-259 | standard tires turn up more often; new stock arrives faster |
| FEAT-262 | maintenance names the tire fitted on each corner |
| FEAT-263 | open the vehicle diagnostics from the maintenance menu |
| FEAT-264 | the campfire is dead after a long sleep |
| FEAT-283 | food items say Eat; hovering it previews the hunger recovered (owner, 2026-11-17, DEC-417) |
| FEAT-284 | all tires last 20 % longer (owner, 2026-11-17, DEC-418) |
| FEAT-285 | the initial spring and damper repair costs $4 (owner, 2026-11-17, DEC-419) |
| FEAT-286 | a Light campfire button in the camp menu |

### Places and Missions — POI classes, the job budget, delivery [OWNER, 2026-10-07]

**The design lives in [pois.md](pois.md) § "Places and Missions"** (roster, job supply, the lock
rule, names, the job site, pad supply). This is the tracking table. "Places and Missions" is the
owner's name for it.

| Step | Ticket | State |
|---|---|---|
| 0. Measure the pad supply | FEAT-105 | ✅ closed |
| 1. Classes, tags and the key rename | FEAT-98 | ✅ closed |
| 2. Class name forms | FEAT-99 | ✅ closed |
| 3. To-tags: destinations filtered by class | FEAT-100 | ✅ closed |
| 4. Job supply: always-on sources, the budget, the lock rule | FEAT-101 | ✅ closed |
| 5. Stranded motorist (+ the first slice of fetch) | FEAT-102 | ✅ closed |
| 6. Expedition camp (R1 boss, on the wall) | FEAT-103 | **design ruled** (owner, 2026-10-19): a five-line requisition behind 6 good deeds, roads trimmed at the wall, the camp on the one trail; waits on FEAT-28 — do not build. **Alpha slice unblocked 2026-10-23** (§ Release cuts): the camp is the win, no unlock |
| 7. Minimal shop at the required classes | FEAT-104 | open |
| Inventory — what the player owns this run; the one grant path for shop, rewards and finds | FEAT-122 | built on `feature/feat-122`, all four questions answered (2026-10-16); merge pending |
| Camp gear slots — what the shop sells renders at camp (items.md visible-kit rule) | FEAT-66 | open |
| POI model pools — register the built models | FEAT-74 | open — produce stall is its own farm POI (2026-10-16) |
| Placeholder-replacing models: office, doctor's office, job site, school | ASSET-69, ASSET-70, ASSET-71, ASSET-73 | ✅ closed — 71 shipped 89c519d5, 69/70/73 shipped 10ff0f8f (owner approved 2026-10-31) |
| Lawn furniture gets knocked flying; only the fire pit is solid | FEAT-251 | open |
| Shops: a Jobs button at the top replaces the Map button | FEAT-252 | open |
| An inventory button at mom's house | FEAT-245 | ✅ closed |

**Mission types** (the delivery content carried forward from SM-2, plus demolition):

| Type | Ticket | State |
|---|---|---|
| The offer board on the story map | FEAT-67 | open — built families live, remainder rides on each type |
| Haul — loose cargo in the bed | FEAT-88 | ✅ closed 2026-10-16 — haul is firewood, lumber, rock; the per-load data moved to FEAT-91 |
| Courier — small items in the cab (point-to-point, multi-drop, fetch) | FEAT-89 | open — fetch's first slice shipped in FEAT-102 |
| Haul yards — splitting yard R1, sawmill R2, quarry R3 | FEAT-91 | open — carries the per-load data (from FEAT-88); rates hand-set per yard tier (2026-10-16). Ruled 2026-10-12: sawmill haul is loose boards, sawmill + quarry get a big pad |
| Freight — strapped durable cargo | FEAT-96 | ✅ closed 2026-10-15 — the par-per-kg constant kept as a guess (owner) |
| Fragile — strapped shock-sensitive cargo | FEAT-97 | **done** 2026-10-15 |
| Demolition missions | FEAT-65 | open |
| Paper route — throw and impact audio | FEAT-64 | open |
| ~~Ratchet straps as an item for loose haul loads~~ | FEAT-110 | ✅ closed — cancelled 2026-10-14: straps are not an item |
| Load verdicts — fits / warning / overload for the truck as configured | FEAT-112 | **done** 2026-10-16 |
| Delivery deadlines for every job; the mission clock on world time | FEAT-113 | **done** 2026-10-16 |
| Haul — the player picks the load from the giver's stock; count bonus gates | FEAT-114 | open — **re-scoped 2026-10-21**: stock-capped, rate bonus retired; needs FEAT-138. **2026-10-22: haul only** — freight is posted, not picked (amendment §2b) |
| Every type ranks on its own axis; speed is the tip; thresholds step by region | FEAT-138 | open — the scoring core of the 2026-10-21 amendment |
| The HUD strip shows each type's rank axis and the live letter (+ fragile health and combined-g bars) | FEAT-139 | open — needs FEAT-138 |
| ~~Freight is a unit and a count; the bed fills visibly; light-freight roster pass~~ | FEAT-140 | ✅ closed — **cancelled 2026-10-22** (owner): freight is posted, every load as-built; the roster becomes "design heavy freight loads", owner-owned in cargo.md (amendment §2b) |
| Papers — any N customers against a deadline from the shortest route | FEAT-141 | open — needs FEAT-138 |
| Giver traits — 0–2 per offer on the card | FEAT-142 | open — needs FEAT-138 |
| Cargo protection — bubble wrap, furniture pad, heavy-duty pad | FEAT-116 | open — needs FEAT-97, FEAT-104; **alpha** (owner 2026-11-25, DEC-504) |
| Pay grows with regional reputation, not the day | FEAT-117 | open — numbers from FEAT-69 |
| The camp is a planning pause | FEAT-118 | **done** 2026-10-15 (c89995b) |
| Demolition offers name the count in the sentence | FEAT-256 | open |
| Paper-route recipients get the GPS turn arrow | FEAT-257 | open |
| Post-alpha: the player positions loads in the bed; bed accessories block cargo | FEAT-253 | open |
| Stock timers off the POI icons; firewood says "new stock in" (DEC-412) | FEAT-271, FEAT-272 | open |
| Larry yellow, firewood purple, letters on the diamonds; the diamond on the in-person offer (DEC-413) | FEAT-273, FEAT-274 | open |
| Paper-route juice: three small houses, mailboxes in Larry's pool, the green bullseye halo (DEC-414), thrown-paper physics | ASSET-91, FEAT-275, FEAT-276, FEAT-277 | open |
| Paper accuracy as bad / ok / great / bullseye with colours (DEC-416) | FEAT-282 | open |

### Next up — build order [2026-10-24, the alpha]

Supersedes the 2026-10-14 table below it. Items 5, 6 and 6b landed on 2026-10-24; item 7 (FEAT-115,
FEAT-116) is not in the alpha table and drops to later (since 2026-11-25, DEC-504: FEAT-116 is alpha, FEAT-115 stays later). The alpha's critical path is the run's SHAPE
— today a run starts and never ends — so it goes first, in one lane, while two parallel lanes take
the machine and the content. Lanes and resume prompts:
`.planning/handoffs/HANDOFF-2026-10-24-consolidation-and-alpha-lanes.md`.

| Lane | Order | Owns |
|---|---|---|
| A — the run has a shape | FEAT-103 alpha camp → FEAT-146 endings + summary → FEAT-147 opening + tutorial (FEAT-148 lines) → FEAT-128, FEAT-66 | story.js, camp.js, dialogue, the camp POI type |
| B — the machine bites back | FEAT-93 → FEAT-94 → FEAT-132 → FEAT-138 (owner numbers) → BUG-89/54/92 | damage, tire, recovery, parts, physics gates |
| C — content and polish | ASSET-71, ASSET-32 → ASSET-69/70/73 → FEAT-120 sound pass → FEAT-344 recorded takes in game → FEAT-345 sound pass round two (code) → items rulings live, FEAT-129 | assets/, audio, items rows |
| Spare | owner's front of mind; BUG-90, BUG-77 + FEAT-77 (red gates), FEAT-133/136, FEAT-141 papers deadline, FEAT-142 giver traits, FEAT-42; FEAT-69 once a run can finish | — |

### Build order [2026-10-14] — superseded, kept for the record

Take the first item that is not blocked. Each one is a ticket with its own acceptance list.

| # | Ticket | Why here | Blocked on |
|---|---|---|---|
| 1 | ~~**FEAT-97** fragile~~ | done 2026-10-15 | — |
| 2 | ~~**FEAT-118** camp pause~~ | done 2026-10-15 | — |
| 3 | ~~**FEAT-113** deadlines + world-time clock~~ | done 2026-10-16 | — |
| 4 | ~~**FEAT-112** load verdicts~~ | done 2026-10-16 | — |
| 5 | **FEAT-138** per-type rank axes | the 2026-10-21 scoring core; everything below builds on it | — |
| 5a | **FEAT-114** stock + load picker + count gates | first user of the verdict limits; haul only (2026-10-22) | FEAT-138 |
| 5b | **FEAT-139** HUD strip, **FEAT-141** papers, **FEAT-142** giver traits | independent of each other | FEAT-138 |
| 5c | ~~**FEAT-140** freight units~~ | cancelled 2026-10-22: loads stay as-built (§2b) | — |
| 6 | **FEAT-122** inventory | where purchases and FEAT-67's stubbed reward grants land; parallel to 4–5 (owner, 2026-10-16) | — built on `feature/feat-122`, merge pending |
| 6b | **FEAT-104** minimal shop | the venue for every part and consumable | FEAT-122 |
| 7 | **FEAT-115** bed upgrades, **FEAT-116** cargo protection | parts and consumables to sell | FEAT-104, FEAT-112 / FEAT-97 |
| 8 | **FEAT-69** + **FEAT-117** economy re-cut and reputation | balance once the costs and the 7 / 6 / 5 shape are real | multi-day run data |

**Behind SM-4, deliberately unticketed** (tickets are minted at milestone entry): the region
bosses (~~R1 log drag, R2 bridge meter~~ **R1 the expedition camp (DEC-052); the log drag is a toy/scenario, 2026-10-12**), region modifiers, motorist relocation, and POI/job counts
scaled to region size. The candidate classes (ranger station, campground, …) are liked, not
adopted — do not build them unprompted.

## SM-4 — The Run (death, persistence, regions)

**Requires:** SM-3 (breakdown must exist for a run to end), FEAT-28 (the unlock primitive).

**Goal:** the roguelike shell — runs end, and the *player* is what carries forward.

> **Rewritten 2026-07-29.** *Was: "runs end, the world doesn't reset."* The world now **does** reset:
> the run layer resets completely on death, and what survives is literacy plus the garage
> (SM-INV-8 as narrowed, SM-INV-12 as rewritten).

- Run lifecycle: death → run summary → new run in a fresh jalopy.
- **Mission points**/story beats trigger **FEAT-28 region unlocks** (the brief validation load is the level-up moment
  — diegetic barrier lifts). Story frame: the barriers are the **Roamer's old trails**, and expansion
  is **gated by authored main missions**; points are the pacing floor, not the gate itself. Authoring the
  main missions is SM-5; SM-4 wires the trigger.
- **Two state objects** (SM-INV-12 as rewritten — meta no longer feeds worldgen):
  - **`runState`**: run age + progress, input to run-layer world state
    `(worldSeed, runState, coords)`. Advances at day/sleep/mission boundaries. **Resets on death.**
    Gates pin a default `runState` (the object they used to pin as `metaState`).
  - **`metaState`**: versioned persistent profile (localStorage), holding **unlocked starting
    vehicles and story keys only**. **Never touches generation.**
- What persists: **literacy + the garage**. What doesn't: car, parts, money, **mission points, region/trail
  clearance, and world parameter states** (SM-INV-8 narrowed, SM-INV-14).
- **The garage** — meta-progression is unlocked *starting vehicles*, lateral never upward.
- **Saving is one rolling autosave**: one slot per profile, overwritten about once a second while a run is live, deleted on death; loading does not delete it (DEC-056).
  Cheap precisely because worldgen is meta-free — the world is never serialized. (FEAT-42.)
- Run shape target: ~~**6 regions** (chapters — the play space is cumulative, later missions may span
  regions, and **regions grow with depth on a sparser grid**), **20 days**~~ **three regions laid
  out north to south, ~12–14 days [2026-10-12] (DEC-053)**, **6 h** to beat, ~~**27 points**~~ points owed a re-cut. The full trail chain must fit in **one run** (SM-INV-7) — that bounds region count.
  See [run-shape.md](run-shape.md).

### Tickets (minted so far — the rest are minted at entry)

| Ticket | What |
|---|---|
| FEAT-42 | the two save stores — durable `metaState` + the single-slot `runSave` |
| FEAT-43 | story region, remaining slices — confinement becomes the unlocked set, the diegetic boundary, closing the sandbox flags |
| FEAT-146 | the run ends — camp, death or the towel — and a summary (alpha: no FEAT-28 needed) |

FEAT-28 (the unlock primitive, now also carrying the per-region radius ladder) is in the free lane.
FEAT-103 is the R1 boss, the expedition camp (owner, 2026-10-16/19): gated by good deeds, so it lands
here rather than as an ordinary SM-3 place.

## SM-5 — The World Turns (story delivery, horror)

**Requires:** SM-4 (the run must end for meta-progression to mean anything), SM-3 (wear gives the
"car is your horse" keystone its stakes).

**Goal:** the game is *about* something — **The Roamer** (DESIGN.md "The Roamer — the story spine"):
a spirit of your own past self who once roamed these lands on horseback. This milestone builds the
channels that deliver it. Q1's residual (motives + concrete endgame beat) plus Q4/Q6 must be answered
before it can close.

- **The Roamer is the thing delivered**; everything below is a *channel*. "Car is your horse" is the
  keystone — SM-3's wear/breakdown work is what gives this its stakes (breakdown = the horse dying
  under you).
- Story **parameter states**: staged generator params (leaning trees, moon, dark-at-noon, absence)
  keyed off **run progress** (`runState`; SM-INV-11 re-keyed 2026-07-29) — the **ambient** channel,
  still emergent. Escalation happens within a run and resets with it.
- **Doze as delivery vehicle**: the ~400 ms eyes-closed frames show *something*. This is where the
  Roamer visits.
- **Authored in-world beats** (SM-INV-11 relaxed 2026-07-20): staged in real world-space, not a
  bolted-on cutscene layer. The **main missions** gating region unlocks are the primary carriers.
  ~~**The log drag** is the candidate main mission (`missions.md`)~~ **The log drag was demoted to a
  free-roam toy / scenario on 2026-10-12; the expedition camp is the R1 boss (DEC-052)** — and note the **beat/labor split**:
  the staged scene is once per profile (a story key on `metaState`), the chaining and clearing is
  run-layer and re-driven every run. **The bridge site** (owner, 2026-09-30) is the second shape:
  "deliver x of y" — workers by courier, lumber and stone by haul — the career lines pointed at the
  region wall; same split, same run-state tally.
- **Spirits + classes — DEFERRED 2026-07-29** (DESIGN.md "The garage"): meta-progression is unlocked
  starting vehicles now, and under the narrowed SM-INV-8 spirits can no longer be permanent *world*
  additions. Not deleted; needs a pass reconciling them with the garage before any unlock plumbing.
  **The cast lives in [spirits-and-pacts.md](spirits-and-pacts.md)** (Pact/Warden classes, domains,
  disposition tracks, ledger shapes; The Night Owl / The Host / The Verge / The Confluence) —
  read its header first, it carries four flagged conflicts with rules ratified after it was written.
- **The Roamer's economy of gifts:** knowledge, unlocks and story keys **only — never resources or
  run-layer power** (SM-INV-8/9). Build the "where to look" hint surface as literacy transfer, not a
  loot faucet.
- Camp quality full dimensions; fishing (FEAT-37); bad-night spiral tuning.
- **Endgame** — residual of Q1. Direction is set (completing the Roamer's arc); the concrete final
  beat and the Roamer's motives are **owner-only, escalate**. The dead-horse ending is the current
  spine terminus (IDEAS.md).

### Tickets (minted so far — the rest are minted at entry)

| Ticket | What |
|---|---|
| FEAT-37 | fishing minigame — a reason to stop at water |
| FEAT-147 | tutorial + opening — the firing and the uncle (alpha: needs nothing from SM-4) |

---

## Engine & world — not on the story path

Features that make the game better but that no milestone needs. Bugs, perf, quality and infra
tickets land in this lane automatically and need no row; only features are listed.

| Ticket | What |
|---|---|
| FEAT-35 | multi-vehicle + AI traffic |
| FEAT-39 | driver assists / difficulty modifiers |
| FEAT-44 | visible culvert pipe where a road crosses a stream |
| FEAT-56 | distant terrain — the world ends at 160 m |
| FEAT-58 | player music |
| FEAT-62 | scenarios — curated one-offs from the main menu (a separate content track) |
| FEAT-72 | road-furniture placement from the routed centerline |
| FEAT-75 | cockpit camera |
| FEAT-86 | lichen on boulders and stones |
| FEAT-107 | rain |
| FEAT-108 | hydroplaning — puddles at the road's low points |
| FEAT-223 | shadows on the truck itself (shade, tunnels) |
| FEAT-236 | the whip antenna leans back with speed |
| FEAT-238 | GPS chevrons dimmer at night |
| FEAT-239 | pad: switching mission cards is the same control on the map and at a POI — ✅ closed |
| FEAT-241 | each run's truck gets a random factory colour |
| FEAT-242 | opt-in run logger that auto-downloads a JSON log (DEC-358) — ✅ closed |
| FEAT-243 | wheel dust and smoke take the shade of the ground under them |
| FEAT-246 | the chase camera cannot pass through walls or terrain |
| FEAT-247 | controller vibration for everything, not only ABS |
| FEAT-248 | UI scale setting: Small (today) and Big (TV) |
| FEAT-249 | mountain shade does not stop at the edge of the shadow map |
| FEAT-254 | pad menus: something is always selected, and the B menu takes the left stick |
| FEAT-255 | pad mode: a resting mouse is ignored until it moves |
| FEAT-270 | the pause menu drops Main menu and keeps Save and quit (DEC-411) |
| FEAT-278 | world clutter, added after the loading screen and streamed in slowly |
| FEAT-279 | a proposal for making the road-sign system functional (owner's call on it first) |
| FEAT-280 | random mailboxes around the world, through the clutter system |
| FEAT-281 | main menu: camera up a little, the AUTOS title 60 % bigger (DEC-415) |

---

## Dependency map

```
free lane (any time) ── FEAT-28 · FEAT-26/27 · FEAT-23 · FEAT-04a · FEAT-52 · FEAT-41 (menus)

SM-1 The Day ──▶ SM-2 The Wager ──▶ SM-3 The Machine ──▶ SM-4 The Run ──▶ SM-5 The World Turns
   │                  ▲                    ▲                   ▲
   └ SHIPPED          └ CLOSED             └ OPEN ← HERE       └ needs FEAT-28
     2026-07-30           2026-10-04           Machine + Places
                                               and Missions
```

**Already banked, out of the critical path:** FEAT-29 par oracle (sanctioned early), the beta mission
harness (a test rig for it), FEAT-43 story sandbox, FEAT-46 POI pads.

## Working notes

- **SM-1 shipped 2026-07-30.** Retained below because the reasoning still governs how SM-2 is built.
- **SM-1 before SM-2** for two independent reasons: sleep pressure is testable and *fun-provable*
  without an economy, and **the day is the budget** several SM-2 mission types spend (the paper
  route's "until the light goes", the cost of a slow fragile run). Campable-ground detection also
  decides POI/campsite siting that SM-2 missions reuse.
- **Harnesses don't count as milestone entry.** FEAT-29 and `src/mission.js` were built ahead of SM-2
  deliberately — pure math plus a rig to exercise it. Building a test harness for a later milestone
  is always in order; shipping that milestone's *player-facing* systems is not.
- **Each milestone entry:** plan mode, mint tickets citing DESIGN.md invariants by `SM-INV-N`, and
  re-check the open-questions list — some answers gate scope.
- **One-off scenarios** (Dodge the Rocks, Escape the Police, …) are a separate content track, not
  story milestones — they hang off the same game-mode shell and reuse whatever systems exist when
  each is authored. Ticket them individually as ideas firm up.
- **Lanes: every open feature is listed in exactly one ticket table** — the free lane, or a
  milestone's table (SM-3 has one per half). The dashboard reads a ticket's lane from these tables
  only (first cell naming a ticket), and its **unplaced** chip lists open features no table names.
  Bugs/perf/quality/infra default to `engine & world` and assets to `asset`, so they need no row. When you
  mint a feature, give it a row here or leave it unplaced on purpose.
- **When something lands, update "Where we are."** That section is what makes the rule checkable; a
  stale build state turns the rule back into memory.
- **Cab/vehicle tickets keep arriving ahead of their milestone**, and that is fine — FEAT-49
  (cluster, shipped), FEAT-51 (coolant temp) and FEAT-50 (fuel) are all *instrumentation* the player
  can enjoy in free roam today. The rule that matters: **the gauge is free-lane, the consequence is
  not.** A needle reading an honest signal is always in order; making that signal end a run is SM-3.
  For fuel that question is now **answered** (ratified 2026-08-01): running dry is the existing
  breakdown predicament, never a direct kill — see the note under SM-3 and DESIGN.md "Fuel and gas
  stations".
