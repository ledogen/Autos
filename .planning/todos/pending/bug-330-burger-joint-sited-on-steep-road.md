---
id: BUG-330
type: bug
status: open
severity: minor
opened: 2026-12-12
source: owner card bug328-joint-grade 2026-12-11 (DEC-689)
relates: src/poi.js (siting, foodVendor), BUG-328, story start
---

# BUG-330: the burger joint (the story start) is sited on roads up to 24 %

## Next steps
- Opus lane (world-gen): the joint's siting prefers a road under 15 % within 50 m either way of its mouth, up to 20 % when no
  such site exists (DEC-689).

## Summary
A story run starts in the joint's lot facing along the road; nothing limits that road's grade. 12-seed census (BUG-328):
−24 % to +20.1 % at the nose, 3 of 12 steeper than 14 %.

## Description
See BUG-328's Description for the census. The joint is placed by PoiSystem's roster (`foodVendor`, siting 'any').

## Tracker
- [ ] siting rule per DEC-689 (15 % preferred, 20 % fallback, measured over 50 m either way of the mouth)
- [ ] census of ≥ 20 random seeds: the road grade at the joint before/after; how many POIs re-pick
- [ ] the tutorial seed (DEC-676, 3260616168) still plays: its joint and the tutorial's stops re-checked
- [ ] story-start-clear and the POI gates green

## Decisions
- DEC-689

## Open questions

## Links
- BUG-328

## Files
- src/poi.js

## Log
- 2026-12-12: minted from the owner's card answer.
