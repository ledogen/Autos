---
id: FEAT-386
type: feature
status: open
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

## Tracker
- [x] skill and disposition parameters in src/autopilot.js; default = today's behaviour bit for bit
- [x] headless proof: the nine profiles on the same stretches, measured (speed, lateral error, trouble, braking margin)
- [x] debug panel: pick skill and disposition for the Driving AI
- [x] lane fixes (bore, bend, brake feed-forward) in every profile
- [ ] owner watches and tunes

## Decisions
- DEC-084 (pure, per-instance), DEC-428 (debug AI drives the player's truck), DEC-563 (dev tooling ships until beta).
- Owner, 2026-12-10: "I would rank today's driver's vibe as slow and careful. It does weird stuff like splitting the lanes
  for tunnels and drifting out of their lane for turns, too." So today's driver ≈ normal skill × careful, and every profile
  holds its lane in bores and bends; lane-holding error belongs to SKILL, line choice (cutting a bend) to DISPOSITION.

## Open questions
- Do these read right when you watch them? Debug panel (backtick) → Driving AI (FEAT-293) → Skill / Disposition. The
  tables are in the Description; the owner rules on the levels.
- Should today's no-profile driver (the bench, the drive-ai gates) also drop its two lane habits (centreline in a bore,
  drift to the centre in a bend)? It moves the drive-ai gate's numbers and the bench's drive. Recommendation: yes, as its
  own change after the owner has watched the profiles, so the gate's re-baseline is one deliberate step.

- Follow-up (not a profile fault, today's driver has it too): on seed 1385724447 two junction turns (97° and 146°, corner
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
