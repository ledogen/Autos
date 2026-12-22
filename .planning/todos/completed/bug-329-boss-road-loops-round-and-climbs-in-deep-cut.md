---
id: BUG-329
type: bug
status: closed
severity: major
opened: 2026-12-11
source: owner capture 2026-12-12T07:33Z (wip/captures/autos-capture-1797060826513.json), seed 4081516520, story, the final mission
relates: src/boss-slide.js (buildBossWorld, addStoryRun legs), src/road.js (addStoryRun), FEAT-326
---

# BUG-329: the final mission's road loops back on itself into the first slide site and climbs out of it at 27.5 % in a 17 m cut

## Next steps
- Land `land/bug-329-boss-loop` (src/boss-slide.js only; boss-deck-smooth + scenario-route green).
- Owner look (BROWSER, optional): this seed's new first site is entered by a 30–32 % ramp on fill (no cut), legal under
  DEC-047's 38 %; three short steep-in-cut stretches remain in the census (8, 32, 48 m).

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
- [x] cause found: the first site is a PIT. The site rule (digNeed) checks only the ±22 m window, and a pit (walls both sides,
      no dig needed) ranks best; past both ends the raw ground climbs 28–58 % along the axis for 120 m. No rung or fallback
      is at fault: the router reached the pinned east mouth over the rim (the loop, −24 % in a 15 m cut), the piece out was
      pinned to the site's grade for STORY_PIN_M and then solved at the relief rung (27.5 %) in the world's ordinary
      cut vocabulary (cutMax 25 m). Flipping the site does not help (both ends rimmed); the cure is the pick.
- [x] fix: bestSite ranks a site the road can get in and out of first (leaveExcess ≤ digMax: along a heading within ±30°
      past each end, the ground within siteGradeMax·u for 80 m), else the old pick; this seed before/after in the Log
- [x] census of 13 seeds (12 fresh random + this one): loops 1 → 0, steep-in-cut 6 stretches / 308 m → 3 / 88 m

## Decisions
- As a hard reject the rule emptied a window on 6 of 13 seeds (DEC-507: five slides), so it ranks. With 0 m slack it also
  moved seed 2549792254's first site (0.2 m past reach) and broke the crest-to-valley trial (FEAT-381, DEC-670); the
  digMax slack keeps it (the defective sites were 6.0–8.1 m past). Any later boss-site change can move that trial's road.

## Open questions

## Links
- FEAT-326 (boss slide), DEC-047 (38 % cap)

## Files
- src/boss-slide.js, src/road.js

## Log
- 2026-12-11: minted from the owner's capture; profile from a headless buildBossWorld (scratchpad boss408.mjs).
- 2026-12-12 (lane): cause = pit site (Tracker). Fix 5787032e..HEAD in src/boss-slide.js (leaveExcess, bestSite rank).
  Seed 4081516520 before → after: boss0 1312 m, net turn −297°, −24 % in 15.6 m cut → site 1 moved to (−5422, 2010), no loop;
  boss2 27.5 % for 100 m in 17.4 m cut → gone; this seed steep-in-cut 4 stretches / 168 m → 0, worst grade 27.5 → 32.4 %
  (a ramp on fill into the new site). Census 13 seeds (wip/bug-329/census-*.jsonl): 5 sites on all, seeds with a failing
  site 5 → 5, worst |grade| 37.4 → 32.4 %. Gates: boss-deck-smooth, scenario-route green. road.js untouched (no fingerprint).
- 2026-12-12 CLOSED: merged 87229acd; main-check: gates 2/2, smoke PASS 49 steps, pad ALL OK. Left for later if the owner wants: 3 short steep-in-cut stretches in the census (8, 32, 48 m); this seed's new first site is entered by a 30–32 % ramp on fill.
