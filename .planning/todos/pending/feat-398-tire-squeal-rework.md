---
id: FEAT-398
type: feature
status: open
severity: minor
opened: 2026-12-13
source: owner, 2026-12-13 — "We need to find a smarter approach to tire squeal. It doesn't sound very good. Either we pick some sounds from a free library, which Sonus might have some examples, or we do better synthesis or look up some papers on how to generate that sound."
relates: FEAT-120, src/tire-audio.js, DEC-209
---

# FEAT-398: a better tire squeal (library takes, better synthesis, or the literature)

## Next steps
- A lane compares three routes and brings takes for the owner's ear: (1) Sonniss library takes
  (`python3 -I wip/sonniss/sort.py find squeal` / `tire` / `skid`, DEC-209), driven by the slip the tires already report;
  (2) better synthesis from the literature on stick-slip tire noise; (3) the current `src/tire-audio.js` screech, as the control.

## Summary
The asphalt screech in `src/tire-audio.js` (stick-slip oscillation built from f0 + 2·f0 + 3·f0 with a wandering pitch) does
not sound good to the owner.

## Tracker
- [ ] takes for each route in wip/audio/tyre-screech/ (the Sounds tab row "Tyre screech"), playable on the dashboard Sounds tab
- [ ] the owner's pick
- [ ] the pick in game, driven by slip ratio and slip angle, at a level matched to the mix

## Decisions
- DEC-209 (the Sonniss library)

## Links
- FEAT-120 (the sound effects pass)

## Files
- src/tire-audio.js

## Log
- 2026-12-13: minted from the owner's inbox note.
- 2026-12-13: owner's ear on round 1 (DEC-712): synth-a and synth-b rejected; today's is 'an opera lead voice'. Wanted: tearing, chirp-catch-chirp at low-speed breakaway, a broadband slide, not a pure mid tone; research how games synthesize it.
