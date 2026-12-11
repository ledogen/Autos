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
- Read the soak table (`/private/tmp/claude-501/s/776535502374/scratchpad/f388/prof1.log`, or re-run
  `nice node test/drive-ai-soak.mjs --profiles --km=3`, ~50 min); check lane order drunk > touge > grandma and touge's g; tune PRESETS.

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
- [ ] drive-ai soak table per preset (speed, lane error on straights and bends, off-pavement, spins), lane violations in the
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
