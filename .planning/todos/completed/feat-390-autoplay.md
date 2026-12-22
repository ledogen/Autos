---
id: FEAT-390
type: feature
status: closed
severity: major
opened: 2026-12-10
source: owner chat 2026-12-10 (DEC-682)
relates: PERF-40, FEAT-386, FEAT-388, FEAT-242, DEC-682, DEC-630
---

# FEAT-390: autoplay — the game drives itself for hours and records what a driver experiences

## Next steps
- Lane (Opus, CarGame-autoplay, land/feat-390-autoplay): round 2 built (recorders 4 and 7, pace redefined); the
  orchestrator runs the pace A/B (--pace=1 vs 1.25 on one world) and the 240 s bench check; then set --pace's default
  from the A/B and run the 5-world baseline. Owner: autoplay runs wait until after midnight. Windows: test/AUTOPLAY.md (untested
  there).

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
- [ ] recorders 1–6 (all built; 4 and 7 untried in Chrome)
- [ ] summary tool and the incident art board (7) (built)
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
- 2026-12-11 round 2 (9ca1b298): trial-1 ran (8.1 km, 52.8 km/h, pace ×1.25 on the budgets bought ~2.5 %). --pace now
  scales speed: vMax × K, corner/brake budgets × K²; summary `pace` = what held the speed. Rates in sim time; hitches at
  their own time; a brake application needs 0.3 s off first; recorder 4 (page-side sight lines) and 7 (shots, artboard.html).
- 2026-12-11 (35b901b6): Windows support (owner: "a windows harness, then i can leave that on too"): Chrome discovery +
  --chrome, d3d11, PowerShell solo check, load average marked off; a dropped world (sleep, renderer crash) reboots with 30 s
  backoff and a Vite check; test/AUTOPLAY.md. Untested on Windows; cdp-smoke/pad-e2e affected by lib/cdp.mjs (browser job).
- 2026-12-11 round 2 results: pace 1 → 47.9 km/h, 1.25 → 57.5 (+20 %, same world, shared); bench 240 s valid. --pace
  default 1.3. Surprise: 'blind' (seen < reaction + 5 m) flagged apart, never unfair; 4 of 8 / 5 of 9 unfair survive.
  Overnight baseline: one session, 5 worlds (owner).
- 2026-12-12: WINDOWS PASSED (Remote Control session; land/feat-390-autoplay @ c6c44f62, Node 22.20, Chrome found unaided, d3d11,
  PowerShell). Trial 10.08 km 59.8 fps; overnight 8 h: 6 worlds, 416.6 km at 56 km/h, 59.9 fps (vsync-capped: read p99 22 ms and
  1.3 hitches ≥ 100 ms/h), tows 0.19 and reseats 0.53 per 10 km. Crash-restart proven by accident: a 26 s PC sleep hung the page
  (no disconnect) → CDP timeout 120 s → bootFailed → boot 2 driving ~5.5 min after wake. Folder on the PC:
  perf-runs\autoplay-2026-12-12T08-01-42 (~45 MB; owner copies it to the Mac). Findings for the loop's logging audit: (1) on Windows
  every perf.jsonl line has chrome/node null, so the per-poll process check does not run there and `solo` rests on the start check;
  (2) the solo check does not count the owner's own Chrome (18 idle processes all night).
- 2026-12-12 night: the Windows overnight folder is on the Mac (perf-runs/windows-2026-12-12/, git-ignored). It predates FEAT-393's
  par recorder (no time/par) and FEAT-388's steering (default driver at pace 1.3). Against the Mac cycle-1 default run (new
  steering, pace 0.4, 89 km): tightExit 0.62 → 0, trouble 0.77 → 0.11, tows 0.19 → 0, reseats 0.53 → 0.11 per 10 km, at 56 vs
  45 km/h on different worlds — read as direction, not a measurement.
- 2026-12-21 — closed under ship mode (DEC-810): the harness on main produced full runs 12-20 (b10c7e0d, 6d0e95b3); the leftover harness commits on land/feat-390-autoplay are tooling, not alpha.
