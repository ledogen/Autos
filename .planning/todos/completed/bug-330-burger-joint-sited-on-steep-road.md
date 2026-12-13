---
id: BUG-330
type: bug
status: closed
severity: minor
opened: 2026-12-12
source: owner card bug328-joint-grade 2026-12-11 (DEC-689)
relates: src/poi.js (siting, foodVendor), BUG-328, story start
---

# BUG-330: the burger joint (the story start) is sited on roads up to 24 %

## Next steps
- Land `land/bug-330-joint-grade` (all four boxes done, see Log); then close.

## Summary
A story run starts in the joint's lot facing along the road; nothing limits that road's grade. 12-seed census (BUG-328):
−24 % to +20.1 % at the nose, 3 of 12 steeper than 14 %.

## Description
See BUG-328's Description for the census. The joint is placed by PoiSystem's roster (`foodVendor`, siting 'any').

## Tracker
- [x] siting rule per DEC-689 (15 % preferred, 20 % fallback, measured over 50 m either way of the mouth)
- [x] census of ≥ 20 random seeds: the road grade at the joint before/after; how many POIs re-pick
- [x] the tutorial seed (DEC-676, 3260616168) still plays: its joint and the tutorial's stops re-checked
- [x] story-start-clear and the POI gates green

## Decisions
- DEC-689

## Open questions

## Links
- BUG-328

## Files
- src/poi.js (mouthGrade, the foodVendor slot's `mouthGrades`, _assignRoster's tiered pick)
- test/story-start-clear.mjs (check 5), test/joint-grade-census.mjs (the census)

## Log
- 2026-12-12: minted from the owner's card answer.
- 2026-12-12 (lane b330, c5c91bc2..): `mouthGrade` = steepest 8 m chord of the run's design profile ±50 m of the pad's arc;
  the joint's slot picks under 15 %, else 20 %, else any. Census, 25 seeds (22 random + 321221343, 744087083, the tutorial
  3260616168; `test/joint-grade-census.mjs`, BEFORE=1 strips the rule): before max 27.4 %, 10 over 15 %, 5 over 20 %; after
  max 14.99 %, 0 over 15 %. Joints moved on 10/25; 15 POIs re-picked over those 10 (1–3 a seed). Tutorial seed: unmoved
  (10.0 %), 0 re-picks. Gate: story-start-clear check 5 (under 15 % pinned seeds, 20 % random).
- 2026-12-12 (lane b330, ruler): the 0.0 % joints are real. mouthGrade vs the built road top (sampleRoadTopY) on the same
  8 m chords: 533207219 0.00 / 0.00 % (flat at 83.67 m over 100 m), 1492465257 0.02 / 0.00 %, 47019160 10.02 / 10.02 %;
  the design profile sits 5 cm under the top, slope identical. Merged main (d9581285, disjoint: autopilot/BUG-327).
- 2026-12-12 (lane b330, gates): `run-all --serial --changed=src/poi.js,test/story-start-clear.mjs,test/joint-grade-census.mjs`
  on d9581285: 50/50 green (cdp-smoke, pad-e2e not run: browser). No re-pins. Decision records: no conflict.
- 2026-12-12 21:2x: LANDED on main (merge 67009c23; tree identical to the lane's gated c531d584, 50/50): cdp-smoke PASS 49 steps, pad-e2e ALL OK; 8002 rebuilt. Closed.
