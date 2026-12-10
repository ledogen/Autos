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
- Lane (Opus, CarGame-feat365, land/feat-386-driver-profiles): build the two axes into src/autopilot.js, prove them headless
  on the real physics, expose them in the debug panel's Driving AI folder; the owner tunes by watching.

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
| look | 0.65 s | 0.8 s (today) | 1.0 s | Steering look-ahead, in seconds of travel. Shorter tracks the line tighter; longer is a lazy, late correction that cuts the inside. |
| react | 0 s | 0.15 s | 0.4 s | Delay between what it sees and what its hands and feet do (steer and target speed delayed together). Late braking, overshoot out of a bend. |
| wander | 0 | 0.004 rad | 0.012 rad | Slow drift of its hands off the line it means (a random walk at the road wheel, 1.5 s memory). Wobble inside the lane. |
| judge | ±0 | ±6 % | ±15 % | How far it misjudges the grip of each 40 m stretch, for corner speed and braking point (a fresh guess per stretch). |
| bias | 1.00 | 1.00 | 1.08 | The grip it believes in over the grip it has. Bad thinks the truck grips 8 % better than it does: in too fast, brakes late. |

**Disposition** (what it means to do). The budgets multiply the caller's (default kLat 0.42, kBrake 0.38 of μ·g, cruise 24 m/s):

| Parameter | careful | normal | reckless | What it does |
|---|---|---|---|---|
| corner budget | 0.42 (×1) | 0.55 (×1.3) | 0.69 (×1.65) | Share of the tire's μ·g it plans each bend's speed with: v = √(a·R). |
| braking budget | 0.38 (×1) | 0.48 (×1.25) | 0.57 (×1.5) | Share of μ·g it plans its braking points with: higher brakes later and harder. |
| cruise | 86 km/h | 99 km/h | 112 km/h | Top speed on a straight, open road. |
| sight | 90 m | 75 m | 55 m | It plans to stop inside this on what it cannot see yet. Shorter = carries more speed over crests and down steep grades. |
| foot | 1.5 /s | 2.2 /s | 3.0 /s | How fast the throttle comes up (full pedal in 0.7, 0.45, 0.33 s). |
| cut | never | never | R < 80 m | Line choice: in a bend tighter than this it leaves its lane for the centre to straighten the bend (today's driver does this below 60 m). |

**The two lane fixes** (owner, 2026-12-10, "splitting the lanes for tunnels and drifting out of their lane for turns"):
today's driver drives the centreline through a bore, and in a bend under 60 m it slides from its lane to the centreline
(a deliberate taper, so it would not cut the inside). Every profile keeps its lane in a bore, and keeps it in bends unless
its disposition cuts (reckless only). Today's no-profile driver keeps both habits so the bench and the gates do not move;
switching the default too is an owner call (Open questions).

## Tracker
- [ ] skill and disposition parameters in src/autopilot.js; default = today's behaviour bit for bit
- [ ] headless proof: the nine profiles on the same stretches, measured (speed, lateral error, trouble, braking margin)
- [ ] debug panel: pick skill and disposition for the Driving AI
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

## Links
- FEAT-293 (the driving AI)

## Files
- src/autopilot.js, src/debug.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted from the owner's chat; lane started.
- 2026-12-10: owner feedback on today's driver (quoted in Decisions): recalibrated the levels around it, lane fixes in every profile.
