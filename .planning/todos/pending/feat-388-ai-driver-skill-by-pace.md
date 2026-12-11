---
id: FEAT-388
type: feature
status: open
severity: minor
opened: 2026-12-10
source: owner chat 2026-12-10 (DEC-681)
relates: FEAT-386, BUG-324, DEC-681, src/autopilot.js
---

# FEAT-388: AI drivers as two sliders, skill × pace, with four named presets

## Next steps
- Touge is not yet faster than drunk (58.1 vs 57.6 km/h): pure pursuit cannot hold its line past ~0.45 g (it drifts wide by
  the tires' slip), so a skilled driver's corner budget is capped at 0.55 μ. A lateral controller that compensates slip
  (an integral trim was tried: it rolled the truck) is the next step before touge can corner at the limit.
- "could not turn round" at a dead end for both fast presets (pace ≥ 0.8): look at the stop-short at speed.
- Owner watches the four presets (Debug → Driving AI).

## Summary
DEC-681: skill (precise ↔ sloppy, 0–1) × pace (slow ↔ fast, 0–1) replace FEAT-386's 3×3 steps. Presets: grandma (low skill,
low pace), drunk (low skill, high pace), touge opponent (high skill, high pace), law-abiding (high skill, moderate pace).

## Description
Owner rulings (DEC-681):
- Lane violations emerge, in about this order of how much: drunk > touge > grandma. Law-abiding keeps its lane.
- Every driver tries to keep the proper lane on straights.
- Touge should countersteer, but only as it falls out of pace optimization (driving at the grip limit); do not script it.
- good/careful (86 km/h, 0.42 μg) is not fast enough to race the owner: touge must be. Calibrate the top end against the
  truck's real limit (cornering near the friction circle, braking near full pedal), not against today's reckless numbers.
- bad/careful accelerates too fast and brakes too hard for a grandma: grandma's pace sets gentle throttle rise, low braking
  and cornering budgets, and a low cruise.
- The default (no profile: the bench, the gates) stays the DEC-678 driver, expressed as a point on the sliders.
- Debug → Driving AI: two sliders plus the four preset buttons.

## Tracker
- [x] skill and pace continuous; FEAT-386's named levels map onto them (driverOf in src/autopilot.js)
- [ ] four presets; the owner watches each
- [x] drive-ai soak table per preset (speed, lane error on straights and bends, off-pavement, spins), lane violations in the
      ruled order
- [ ] touge measured against the truck's limit (lateral g used, braking g used, lap time on a fixed stretch)

## Decisions
- DEC-681 (supersedes DEC-678).

## Open questions

## Links
- FEAT-386, BUG-324

## Files
- src/autopilot.js, src/debug.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted.
- 2026-12-11: built on land/feat-388-skill-pace: driverOf(skill, pace), K = 0.7 + 0.75·pace (cruise ×K, kLat/kBrake/foot ×K²,
  cut 24→78 m above K 1), PRESETS, debug sliders + 4 buttons, soak columns (straight lane, brake g, countersteer s).
  drive-ai gate PASS unchanged (p99 2.48, worst 2.5: default = skill 1, pace 0.4 = DEC-678). Preset soak was mid-run at stop.
- 2026-12-11: soak round 1: touge 25.5 s off-deck, on its side, 1.05 g p99 (kLat 0.88 μ). Fixes: corner budget capped by skill
  (latMax 1.3 precise … 1.69 sloppy), cut stops at 60 m, throttle travel ≤ K², brake pedal ≤ 1.5·K² × budget. Round 2: touge
  2.9 s off, grandma brake g p99 0.26. Affected gates 5/5 green (cdp-smoke, pad-e2e need --browser).
