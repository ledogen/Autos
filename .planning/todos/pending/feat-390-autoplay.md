---
id: FEAT-390
type: feature
status: open
severity: major
opened: 2026-12-10
source: owner chat 2026-12-10 (DEC-682)
relates: PERF-40, FEAT-386, FEAT-388, FEAT-242, DEC-682, DEC-630
---

# FEAT-390: autoplay — the game drives itself for hours and records what a driver experiences

## Next steps
- Lane (Opus, CarGame-autoplay, land/feat-390-autoplay): v1 built (round 1); the orchestrator runs the 10-min trial
  (`node test/autoplay.mjs --minutes=10 --fake-audio --out=…`), the lane fixes what it shows and measures the pace (aim
  63–67 km/h). Then recorders 4 and 7.

## Summary
Story mode, one baseline driver, infinite hunger and energy, no shopping or parts. Drive a random story world for hours,
reseed every ~2 h (or when the region's roads are covered), and record. Several sessions may run in parallel for event
data; perf numbers are valid only from a session running alone.

## Description
Builds on what exists: test/playtest-bench.mjs (headless Chrome, story mode, the autopilot, perf/hitch/heap sampling),
src/autopilot.js (the driver), src/run-log.js (FEAT-242: damage with force/speed/threshold, tows, resets, alerts, a 1 s
route sample), tools/run-log-summary.mjs, the place capture read by test/replay.mjs, and art boards
(.planning/dives/TEMPLATE-artboard.html).
Driver: today's default (DEC-678) at about +25 % pace (mean ~63–67 km/h against today's 51.5), precise; it becomes the FEAT-388
"baseline" preset when that lands.
Recorders (v1), each event with time, seed, world position, speed, and a place capture:
1. Performance: frame time, hitches with attribution, streaming, heap (flag the session solo or shared).
2. Damage, by where: on pavement / off / on a junction pad; cause (rock, prop, landing, rollover, slide). Damage on the
   pavement without a driver error is the world-bug signal.
3. Undrivable: stuck (throttle, no progress), a climb it cannot make (wheelspin, speed falling on grade), a descent it cannot
   hold at full brake, a junction exit tighter than full lock, leaving the pavement to follow the road.
4. Unfair surprises: per hazard (bend, crest, hairpin, slide), the deceleration it needs against the distance at which it
   became visible, at the speed the road before it invites; > ~0.5 g counts as unfair. Rate per 10 km.
5. Grade exposure: time per km above 8 / 12 / 15 %, the steepest sustained 200 m.
6. Driver workload: steering reversals per km, brake applications, time near the grip limit, lateral g distribution.
7. An incident art board per night: a screenshot per flagged event, worst first.
Output: one folder per session (JSONL events + a summary JSON); a summary tool that merges sessions into per-world and
per-10-km rates.

## Tracker
- [ ] v1 harness: story, baseline driver, infinite needs, reseed, tow on disable, runs for hours unattended (built, untried in Chrome)
- [ ] recorders 1–6 (1, 2, 3, 5, 6 built; 4 next)
- [ ] summary tool and the incident art board (7)
- [ ] the baseline: events per world, over at least 5 worlds

## Decisions
- DEC-682, DEC-630 (lanes never run Chrome), DEC-681 (driver sliders).

## Open questions

## Links
- PERF-40, FEAT-386, FEAT-388, FEAT-242

## Files
- test/autoplay.mjs, test/lib/autoplay-rec.mjs, test/lib/story-boot.mjs (shared with the bench), tools/autoplay-summary.mjs

## Log
- 2026-12-10: minted.
- 2026-12-10 round 1 (7c7d0605): harness + recorders (self-check PASS) + summary tool; the bench's boot moved to
  test/lib/story-boot.mjs. Driver = the game's Driving AI with the default profile's budgets × 1.25. Infinite fuel and
  wallet too (no shopping). Unverified in Chrome.
