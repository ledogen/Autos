---
id: FEAT-386
type: feature
status: closed
severity: minor
opened: 2026-12-10
source: owner chat 2026-12-10 ("Fun side task … improve the autopilot. Eventually I'd like to implement drivers in the game that have a variety of skill levels (good, normal and bad drivers) and dispositions (careful, normal and reckless)")
relates: src/autopilot.js, FEAT-293, DEC-084, DEC-428
---

# FEAT-386: driver profiles for the autopilot — skill (good / normal / bad) × disposition (careful / normal / reckless)

## Next steps
- Owner: watch the profiles in the debug panel (Driving AI → Skill / Disposition) and rule on the levels and on the
  default's lane fixes (Open questions). Branch land/feat-386-driver-profiles, ready to land.

## Summary
Two independent axes. SKILL is how well the driver executes what it intends (reaction, precision, judgement of speed and
braking points). DISPOSITION is what it intends (how near the grip limit it plans corners and braking, how much margin it
keeps). The default profile is today's driver, unchanged, so the bench and the gates read the same.

## Description
Future consumer: in-game AI cars (DEC-084). Today's consumers: the bench, the drive-ai gates, the debug Driving AI (DEC-428).

### The first cut (lane, 2026-12-10)
`createAutopilot({ …, skill, disposition, seed })` in `src/autopilot.js` (tables `SKILL`, `DISPOSITION`). Pass either and the
other defaults to normal. Pass neither and it is **today's driver, bit for bit** (the bench, the gates, rumble-cruise). The
owner reads today's driver as roughly normal skill × careful, so the levels sit around that: careful = today's budgets,
normal and reckless plan faster. Every profile drops today's two lane habits (below). The randomness is the profile's own
seeded generator, so a run repeats exactly.

**Skill** (how well it does what it means to):

| Parameter | good | normal | bad | What it does |
|---|---|---|---|---|
| look | 0.8 s | 0.8 s | 1.0 s | Steering look-ahead, in seconds of travel (today's is 0.8 s). Longer is a lazy, late correction that cuts the inside. (0.65 s for good was tried: it turned in later and ran 3 m wider at a junction hairpin.) |
| react | 0 s | 0.08 s | 0.4 s | Delay between what it sees and what its hands and feet do (steer and target speed delayed together). Late braking, overshoot out of a bend. |
| wander | 0 | 0.003 rad | 0.012 rad | Slow drift of its hands off the line it means (a random walk at the road wheel, 1.5 s memory). Wobble inside the lane. |
| judge | ±0 | ±5 % | ±15 % | How far it misjudges the grip of each 40 m stretch, for corner speed and braking point (a fresh guess per stretch). |
| bias | 1.00 | 1.00 | 1.08 | The grip it believes in over the grip it has. Bad thinks the truck grips 8 % better than it does: in too fast, brakes late. |

**Disposition** (what it means to do). The budgets multiply the caller's (default kLat 0.42, kBrake 0.38 of μ·g, cruise 24 m/s):

| Parameter | careful | normal | reckless | What it does |
|---|---|---|---|---|
| corner budget | 0.42 (×1) | 0.55 (×1.3) | 0.69 (×1.65) | Share of the tire's μ·g it plans each bend's speed with: v = √(a·R). |
| braking budget | 0.38 (×1) | 0.48 (×1.25) | 0.57 (×1.5) | Share of μ·g it plans its braking points with: higher brakes later and harder. |
| cruise | 86 km/h | 99 km/h | 112 km/h | Top speed on a straight, open road. |
| sight | 90 m | 75 m | 55 m | It plans to stop inside this on what it cannot see yet. Shorter = carries more speed over crests and down steep grades. |
| foot | 1.5 /s | 2.2 /s | 3.0 /s | How fast the throttle comes up (full pedal in 0.7, 0.45, 0.33 s). |
| cut | 24 m | 24 m | 80 m | Line choice: in a bend tighter than this it eases from its lane to the centre (fully at a third of it). 24 m is a switchback it cannot turn in its lane, so it swings wide as a driver would; reckless straightens any bend under 80 m. Today's driver: 60 m. |

**The lane fixes** (owner, 2026-12-10, "splitting the lanes for tunnels and drifting out of their lane for turns").
Three causes, all in today's driver:
1. In a bore it drives the centreline on purpose (`off = bore ? 0`). Measured: 2.6 m from its lane centre, median, in bores.
2. In a bend under 60 m it slides from its lane to the centreline on purpose (a taper, so it would not cut the inside).
   That taper is also the swerve it makes at a junction: the lane offset moves 2.5 m in a few metres.
3. Its speed loop brakes on the speed error alone (brake = 0.18 × error, full pedal only at 5.5 m/s over). So through a
   braking zone it trails its own plan by 2–5 m/s and reaches a junction hairpin too fast: on seed 1385724447 it met a
   97° junction at 10 m/s against a plan of 5 and left the deck every lap (33.6 s off the deck in 6 km).
Every profile keeps its lane in a bore, keeps it in bends down to 24 m (a switchback is tighter in its lane than the
Ranger's 6.5 m turning circle at a crawl, so there it swings wide; reckless cuts from 80 m), and brakes by
feed-forward: from the braking point on, the pedal is set for the deceleration the plan needs to make each station's speed
half a second early, (v² − v_station²) / 2d, less what the climb gives (g·sinθ), over full pedal's deceleration (the four
service brakes' torque at the tire over the mass, 7.7 m/s² on the Ranger). Today's no-profile driver keeps both habits so the bench and the gates do not move;
switching the default too is an owner call (Open questions).

### Measured: the nine profiles on the real physics (2026-12-10)
`node test/drive-ai-soak.mjs --profiles --km=3`: seeds 909892992 (the drive-ai gate's) and 1385724447, 3 km each, the
same route for every profile, the automatic. Lane error is from the lane CENTRE (a cut bend counts against it); "bend" is
road under 60 m radius. Trouble = interventions (the driver gave up) / spins (> 30° slip) / rejoins (drove back onto the
deck) / reverse-outs (stuck). Only 6 km per row: a difference of one or two trouble events is noise.

| profile | mean / max km/h | lane error in bends p50 / p99 m | in bores p50 / p99 m | off the deck s | trouble | lateral g p99 |
|---|---|---|---|---|---|---|
| today (no profile) | 50.1 / 87 | 1.57 / 3.92 | 2.63 / 3.05 | 33.6 | 0 / 0 / 2 / 1 | 0.65 |
| good / careful | 48.9 / 87 | 0.54 / 3.20 | 0.14 / 0.45 | 17.6 | 0 / 0 / 2 / 1 | 0.46 |
| good / normal | 50.1 / 93 | 0.61 / 3.17 | 0.15 / 1.22 | 42.3 | 0 / 0 / 2 / 1 | 0.58 |
| good / reckless | 54.2 / 89 | 1.88 / 3.84 | 0.15 / 2.89 | 53.4 | 0 / 0 / 4 / 1 | 0.70 |
| normal / careful | 48.6 / 87 | 0.49 / 3.17 | 0.10 / 0.41 | 11.9 | 0 / 0 / 2 / 0 | 0.50 |
| normal / normal | 52.5 / 93 | 0.59 / 3.13 | 0.10 / 0.94 | 17.9 | 0 / 0 / 2 / 0 | 0.61 |
| normal / reckless | 48.2 / 89 | 2.03 / 3.51 | 0.10 / 1.21 | 75.9 | 4 / 2 / 6 / 0 (one on its roof) | 0.69 |
| bad / careful | 44.3 / 81 | 1.03 / 4.69 | 0.88 / 3.33 | 56.3 | 1 / 0 / 4 / 0 | 0.80 |
| bad / normal | 40.1 / 86 | 1.62 / 10.74 | 0.85 / 2.94 | 171.5 | 5 / 4 / 15 / 7 | 1.05 |
| bad / reckless | 42.5 / 84 | 2.03 / 5.66 | 0.28 / 1.02 | 157.3 | 2 / 3 / 7 / 3 | 1.04 |

Reading it: every profile holds its lane in bores (0.1–0.15 m against today's 2.6 m) and, unless it cuts, in bends
(about 0.5 m against today's 1.6 m). Disposition moves the grip used (lateral g p99 0.46 → 0.58 → 0.70 for good) and the
pace. Reckless cuts bends (2 m off its lane centre there, by design). Bad wanders (0.9 m off its lane even in a straight
bore) and gets into trouble; its mean speed is low because the trouble costs time. A good reckless driver is the fastest
and clean; a normal or bad reckless one goes off and flips. Bad / careful is slow and wobbly with some trouble, more than
"rarely". One tuning step was taken from this table: normal skill was 0.15 s / 0.004 rad / ±6 %, which put normal /
normal off the road 3 times (once on its side); the levels above are the re-tuned ones and the normal rows were re-run.

### Measured again with the pad-crossing line (BUG-323 option 1, 2026-12-10)
Profiled routes now cross a junction pad mouth to mouth on the widest arc the deck holds (makeRoute `onDeck`). Off the deck
now means off the pavement, junction pads included (`deckOf`, the pad query the physics' road top uses), for every row;
the default's driving is unchanged (soak JSON identical to main 9286b972 apart from that number). The second figure in
brackets is the off-deck time within 30 m of BUG-323's junction at (296, −101).

| profile | mean / max km/h | lane error in bends p50 / p99 m | in bores p50 / p99 m | off the deck s (at the junction) | trouble | lateral g p99 |
|---|---|---|---|---|---|---|
| today (no profile) | 50.1 / 87 | 1.57 / 3.92 | 2.63 / 3.05 | 33.6 (33.6) | 0 / 0 / 2 / 1 | 0.65 |
| good / careful | 51.5 / 87 | 0.31 / 2.59 | 0.14 / 0.45 | 0 (0) | 0 / 0 / 0 / 0 | 0.48 |
| good / normal | 55.7 / 93 | 0.39 / 2.52 | 0.15 / 1.22 | 0 (0) | 0 / 0 / 0 / 0 | 0.60 |
| good / reckless | 57.1 / 89 | 1.65 / 3.92 | 0.15 / 2.89 | 3.5 (0) | 0 / 0 / 0 / 0 | 0.72 |
| normal / careful | 51.2 / 87 | 0.32 / 2.45 | 0.10 / 0.41 | 0 (0) | 0 / 0 / 0 / 0 | 0.48 |
| normal / normal | 55.4 / 93 | 0.45 / 2.44 | 0.10 / 0.94 | 0 (0) | 0 / 0 / 0 / 0 | 0.61 |
| normal / reckless | 56.8 / 89 | 1.73 / 3.93 | 0.10 / 1.21 | 2.5 (0) | 0 / 0 / 0 / 0 | 0.71 |
| bad / careful | 47.1 / 77 | 0.91 / 3.87 | 0.88 / 3.33 | 22.2 (0) | 0 / 0 / 0 / 0 | 0.86 |
| bad / normal | 48.8 / 83 | 1.23 / 18.92 | 0.85 / 2.94 | 66.8 (0) | 1 / 0 / 5 / 2 | 1.03 |
| bad / reckless | 44.0 / 85 | 1.70 / 5.56 | 0.28 / 1.02 | 182.7 (0.7) | 5 / 4 / 13 / 6 (one on its roof) | 1.09 |

Most of the earlier trouble was the junction: every profile now takes it with no time off the deck, and the good and
normal drivers have no trouble at all in 6 km. Speed now orders by disposition (51 → 55 → 57 km/h for good and normal).
Lane error orders by skill (bores: 0.1 good/normal → 0.9 bad). Reckless cuts bends (1.7 m). Bad wanders and is the only
skill that gets into trouble: bad / reckless overcooks bends and flips, bad / careful is slow and wobbly with none.

### The default driver gets the fixes (DEC-678, e3ffddd8)
No profile is now good × careful: the old driver's numbers with the lane fixes and the pad arc (its row in the second table
is good / careful's, the same driver). The bench and the soak pass the deck (`deckOf`). Old → new, for reading bench history
across the change:

| measure | old default (≤ c5ca9d93) | new default (e3ffddd8) |
|---|---|---|
| drive-ai gate (seed 909892992, 0.6 km) lateral p99 / worst | 2.86 / 2.92 m | 2.48 / 2.50 m |
| drive-ai-manual, seed 220671609, 2 km auto / manual | 146 s, 50.1 / 50.6 km/h | 143 s, 50.3 / 50.7 km/h |
| drive-ai-manual-2, seed 1385724447, 2 km auto / manual | 186 s, 44.0 / 44.3 km/h | 153 s, 47.0 / 47.4 km/h |
| soak, 2 seeds × 3 km: mean km/h, off the deck, trouble | 50.1, 33.6 s, 0/0/2/1 | 51.5, 0 s, 0/0/0/0 |
| lane error in bores p50 (soak) | 2.63 m | 0.14 m |

## Tracker
- [x] skill and disposition parameters in src/autopilot.js; default = today's behaviour bit for bit
- [x] headless proof: the nine profiles on the same stretches, measured (speed, lateral error, trouble, braking margin)
- [x] debug panel: pick skill and disposition for the Driving AI
- [x] lane fixes (bore, bend, brake feed-forward) in every profile
- [x] BUG-323 option 1: profiled routes cross junction pads on an arc; the soak's off-deck test reads the real deck
- [ ] owner watches and tunes

## Decisions
- DEC-084 (pure, per-instance), DEC-428 (debug AI drives the player's truck), DEC-563 (dev tooling ships until beta).
- Owner, 2026-12-10: "I would rank today's driver's vibe as slow and careful. It does weird stuff like splitting the lanes
  for tunnels and drifting out of their lane for turns, too." So today's driver ≈ normal skill × careful, and every profile
  holds its lane in bores and bends; lane-holding error belongs to SKILL, line choice (cutting a bend) to DISPOSITION.

## Open questions
- Do these read right when you watch them? Debug panel (backtick) → Driving AI (FEAT-293) → Skill / Disposition. The
  tables are in the Description; the owner rules on the levels.
- (Answered, DEC-678: yes, the default gets the lane fixes. Done in e3ffddd8, see the Description.)

- (Done as BUG-323 option 1, see the second table.) Follow-up (not a profile fault, today's driver has it too): on seed 1385724447 two junction turns (97° and 146°, corner
  radius about 5–8 m) are tighter than the truck can turn even from the centre at full lock, and every driver runs off the
  deck there. makeRoute allows junction exits up to 150°. Fix in the route, not the driver: a wide entry or a three-point
  turn for a switchback exit, or a lower MAX_TURN. Recommendation: its own ticket.

## Links
- FEAT-293 (the driving AI)

## Files
- src/autopilot.js, src/debug.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted from the owner's chat; lane started.
- 2026-12-10: owner feedback on today's driver (quoted in Decisions): recalibrated the levels around it, lane fixes in every profile.
- 2026-12-10: built on land/feat-386-driver-profiles. No profile = today bit for bit (soak JSON identical to main, 2 seeds ×
  2 km). Affected gates green (wip/feat-386/gates-final.log). Not yet seen in the browser (cdp-smoke is the orchestrator's).
- 2026-12-10: BUG-323 option 1 built (bbbdabfa, a336d40b); main 9286b972 merged, default still identical. Nine-profile
  table re-run (second table): no time off the deck at (296, −101) for any profile. Gates: wip/feat-386/gates-final2.log.
- 2026-12-10: DEC-678 — the default is good × careful with the fixes (e3ffddd8); bench + soak pass the deck. Gates 5/5 green,
  drive-ai p99 2.86 → 2.48 m (wip/feat-386/gates-default.log). The bench is unrun (Chrome): BROWSER JOB in the report.
- 2026-12-10: LANDED on main (merge after 7478c0d7; main-check 5/5 gates, smoke, pad). Default = good/careful with the lane fixes (DEC-678). Owed: the owner watches the profiles (card feat386-watch).
