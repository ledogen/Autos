---
id: BUG-329
type: bug
status: open
severity: major
opened: 2026-12-11
source: owner capture 2026-12-12T07:33Z (wip/captures/autos-capture-1797060826513.json), seed 4081516520, story, the final mission
relates: src/boss-slide.js (buildBossWorld, addStoryRun legs), src/road.js (addStoryRun), FEAT-326
---

# BUG-329: the final mission's road loops back on itself into the first slide site and climbs out of it at 27.5 % in a 17 m cut

## Next steps
- Opus lane (world-gen): find why the boss road reaches the first site from the far end (a 300 m loop), and why the leg out
  is held at 27.5 % inside a 12–17 m cut; propose the cure with before/after sheets of this seed and a random-seed census.

## Summary
Owner, verbatim: "Started driving the final mission on the Seed and found really messed up road generation here. The road is
basically climbing a vertical face. It also loops around back on itself."

## Description
Headless rebuild of seed 4081516520's boss world (region centre (−133, −66)). The capture's mark (−4710, 2050) is on the first
slide site's 84 m straight (boss1, (−4679, 2066) → (−4759, 2041), −0.9 %). Either side of it:
- **The loop (boss0, 1312 m, net turn −297°).** Its last 300 m passes (−4783, 2057) heading NE, levels at 92.6 m, swings east
  then south and back west (heading 74° → 137° → 177° → −144° → −106°) and drops into the site at −24 % in a cut 10–15.6 m deep
  ((−4639, 2121) → (−4650, 2076)). The site's west end is 29 m from where boss0 already passed.
- **The climb out (boss2, 1738 m).** From the site's west end it climbs 27.5 % for ~100 m ((−4783, 2044) → (−4877, 2065)), in a
  cut 11.9–17.4 m deep: the deck runs between near-vertical cut walls. Further on it holds 27.5 % twice more
  ((−5346, 2086), 6.4–10.8 m cut; (−6015, 1621)).
27.5 % is under DEC-047's 38 % cap, so nothing flags it; the cut depth and the loop are the defects. Not yet reproduced on
other seeds.

## Tracker
- [ ] cause found (site straight orientation vs the arriving leg; the grade/cut the leg is held to)
- [ ] fix, with this seed's before/after sheet
- [ ] census of ≥ 10 random seeds' boss roads: loops (net turn ≥ 270° within 600 m that re-pass within 50 m), grades ≥ 25 % in
      cuts ≥ 10 m

## Decisions

## Open questions

## Links
- FEAT-326 (boss slide), DEC-047 (38 % cap)

## Files
- src/boss-slide.js, src/road.js

## Log
- 2026-12-11: minted from the owner's capture; profile from a headless buildBossWorld (scratchpad boss408.mjs).
