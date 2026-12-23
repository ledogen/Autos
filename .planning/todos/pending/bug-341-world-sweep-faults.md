---
id: BUG-341
type: bug
status: open
severity: major
opened: 2026-12-23
source: 300-seed world sweep (test/world-sweep.mjs, commit 2052df619d) and its triage, 2026-12-23
relates: FEAT-400, FEAT-326, BUG-320, BUG-315, DEC-409, DEC-540, DEC-589, src/boss-slide.js, src/poi.js, src/road.js
---

# BUG-341: the faults a 300-seed sweep found in random worlds

## Next steps
- Next lane: fix lane 4, short roads between two junctions (`src/road.js`, once the road-surface lane has landed). The function, the rule and the check are in Description § Lane 4.

## Summary
92 of 300 random seeds failed a check. 24 carried a fault a player could meet: 5 could not be won by road, 14 had a bad driveway,
5 had a pitch over 46 %. The other 68 failed checks that asked for more than the game's own rules do.

## Description
### Lane 1: the camp's exit (5 seeds, unwinnable)
`leadsIn` (`src/boss-slide.js`) accepted an exit whose road reached within 2200 m of the center. A pocket of road cut off by the
wall passes that. It now asks that the exit join the main piece (`mainNodes`) over roads past that line, which are the ones the
way out frees from the edge fade. The dev trial of the final mission (FEAT-381) opens the same exit.

### Lane 2: checks that were too strict (tests only)
- Edge fade: on the row's own road, its nearest spot, however far (DEC-540). Where the own road has no point 10 m inside the wall,
  the nearest spot of any road: nothing nearer exists. DEC-540 leaves "the 40 m rule" standing off the own road, and that case cannot meet it.
- An offer with no route is hidden by the game (`run-lifecycle` holds that); the sweep fails only over 5 % of offers.
- Every job family within 15 days, not 5 (demolition: about 3.2 jobs in five days, so 1 seed in 25 has none by chance).
- "6.02 m short": the gap is measured along the ramp, not straight in.
- A lay-by shop's driveway mouth on the road's own shoulder is on the road's causeway, not on water (DEC-069).

### Lane 3: driveways
- A home's ramp must be as wide as the truck (1.7 m) square across its run. On a 30° pad the near ramp ran 75° off straight-in and
  was 1 m wide; it now falls to the half slant (60 % across became 5.6 %).
- The water test also runs in an angled pad's own frame.

### Lane 5: a pad on its own road
`_onRoad` refuses a pad with asphalt under it, or with its own road's shoulder edge under it past the stretch it faces.

### Lane 4 (open): short roads between two junctions
17 seeds pass 38 %; 5 pass 46 % (2824932107 56 %, 4170796221 59 %, 3606730637 79 %, 4242626296 86 %, 213470898 110 %).
- **Where.** `_applyJunctionBlend` in `src/road.js`: `hS` / `hE`, the deck hold at each end, are each capped at 45 % of the run and
  never against each other or against the height to be made up. On 213470898's 53 m road the holds leave 15 to 20 m for 13.5 m of
  rise. `_recoverFromHold` then finds no legal curve on any rung and its last step, `ceilingPass`, ships the best miss with no cap.
- **Rule to add**, right after `hS` / `hE`: when both ends are junctions, take the deck height at the end of each hold
  (`target(j, i, d)`) and the grade between them, `|yE − yS| / (span − hS − hE)`. If it is over the design maximum (`gMaxRoad`,
  24 %), scale both holds down by one factor until it is not, no lower than the pad's own cutback (`junctionCutbackDist()`).
  `part` (passed to `_recoverFromHold`) must take the same factor. A run under the limit keeps its holds, so other worlds stay identical.
- **Risk.** The hold ends where a leg's pavement has parted from its siblings', so a shorter one can leave a step on shared asphalt.
  The junction gates (stitch, overlap) must run.
- **Check.** `test/junction-recovery-grade.mjs`: seeds 213470898 at (579, −540) and 4242626296 at (1699, −1729), steepest 10 m at
  most 38 %. Not a grade smoother (DEC-065), refuses nothing (DEC-697).

## Tracker
- [x] Lane 1: the opened exit joins the main roads (`boss-exit`, and the five seeds in the sweep).
- [x] Lane 2: the too-strict checks ask what the game asks.
- [x] Lane 3: driveway ramps and the water test (`poi-driveway`: 384370086, 1799637907).
- [ ] Lane 4: short roads between two junctions stay under the 38 % ceiling.
- [x] Lane 5: no pad on its own road (`poi-driveway`: 1510380470).

## Files
`src/boss-slide.js` · `src/poi.js` · `src/main.js` · `test/boss-exit.mjs` · `test/poi-driveway.mjs` · `test/expedition-camp.mjs` · `test/world-sweep.mjs` · `test/run-lifecycle.mjs`

## Log
- 2026-12-23: lanes 1, 2, 3 and 5 built. World fingerprint identical to the base; the tutorial's layout and exit identical.
- 2026-12-23: the 78 seeds that failed a touched check: 0 still fail one (3 keep a grade fault, lane 4). 20 fresh random seeds
  clean. 67 affected gates green. The first 300-seed sweep has not been rerun whole; `cdp-smoke` not run.
