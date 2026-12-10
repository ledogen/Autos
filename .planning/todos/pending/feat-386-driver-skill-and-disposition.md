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

## Tracker
- [ ] skill and disposition parameters in src/autopilot.js; default = today's behaviour bit for bit
- [ ] headless proof: the nine profiles on the same stretches, measured (speed, lateral error, trouble, braking margin)
- [ ] debug panel: pick skill and disposition for the Driving AI
- [ ] owner watches and tunes

## Decisions
- DEC-084 (pure, per-instance), DEC-428 (debug AI drives the player's truck), DEC-563 (dev tooling ships until beta).

## Open questions
- What "bad" and "reckless" mean to the owner beyond the first cut: the lane proposes a parameter table; the owner rules.

## Links
- FEAT-293 (the driving AI)

## Files
- src/autopilot.js, src/debug.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted from the owner's chat; lane started.
