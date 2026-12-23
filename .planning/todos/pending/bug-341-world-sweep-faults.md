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
- All five lanes are built. Left: the few roads the router builds too short for their height (Description § Lane 4), post-alpha unless a drive meets one.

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

### Lane 4: short roads between two junctions
17 seeds passed 40 %; 5 passed 46 % (2824932107 58 %, 4170796221 59 %, 3606730637 80 %, 4242626296 89 %, 213470898 114 %, steepest
10 m read every meter). Measured, the five are three causes, not one:
- **The recovery window was too short** (most of the 17, 3606730637). `_recoverFromHold` may bend the road only to 45 % of its length
  from the node, hold included. On 3606730637 the hold took 45 of 69 m and 18 m of height was made up in 24 m, with 70 m of road free
  behind it.
- **A twin was held by the far junction's overlap** (4242626296). `_legPartingReach` took the last overlap with a sibling. A second
  road between the same two nodes meets its sibling again at the other node, so the hold ran to 45 % of the road and stepped 8 m in the middle.
- **Two holds and no room** (213470898, the write-up's cause): 13.9 m of height in 54 m, 38 m of it held.

**Built** (`src/road.js`):
- `_legPartingReach`: a twin (`_sameEnds`) is done with at its first parting.
- `_applyJunctionBlend`: a run that ships past 40 % and steeper than it was solved is done again. First its recovery may run to the other
  end's hold. Only if it is still past 46 % do the holds shrink, a quarter at a time, no lower than `junctionCutbackDist()`; never on
  a road the 45 % cap already cut while its asphalt was still shared. The gentlest try ships.

**Why shrinking comes last.** Shrinking at the write-up's 24 % (or at 40 %) made steps on shared asphalt: 1.2 m on 3606730637, 2.0 m
on 2824932107. The longer recovery makes none. Two roads shrink at all: 213470898 and 4170796221 (by 0.3 m of hold).

| Seed | Before | After | | Seed | Before | After |
|---|---|---|---|---|---|---|
| 213470898 | 113.6 | 41.2 | | 714129174 | 42.2 | 38.1 |
| 4242626296 | 88.8 | 37.9 | | 220814516 | 43.0 | 43.0 |
| 3606730637 | 80.4 | 39.6 | | 3324434899 | 42.5 | 38.9 |
| 4170796221 | 59.2 | 38.4 | | 2063347051 | 43.4 | 41.9 |
| 2824932107 | 57.7 | 49.8 | | 981398322 | 45.1 | 39.1 |
| 3107875823 | 42.1 | 36.6 | | 320629857 | 41.2 | 38.5 |
| 3630835613 | 46.0 | 46.0 | | 4085333562 | 44.7 | 38.2 |
| 806681397 | 40.2 | 38.6 | | 2570694944 | 42.7 | 38.2 |
| 1138000476 | 40.9 | 38.7 | | | | |

Of 3028 roads 16 changed; over 40 %: 18 to 6; over 30 %: 61 to 59; none got steeper.

**Still over 40 %, and what each needs from the router (not built):**
- 213470898, 41 %: 54 m of road, 22 m of it on the T's own asphalt, for 13.9 m of height. It needs its T further along the trunk. Its deck now
  drops off the trunk's edge there: the trunk is level out to 4 m from its center line and banks down to the side road in its last meter.
- 2824932107, 50 % and 45 %: a road and its twin on the same asphalt over their whole 68 m, for 14.3 m of height.
- 3630835613, 46 %: 47 m between two Ts for 11.8 m of height.
- 2063347051, 42 %: 99 m for 30 m of height, 30 % on average with 38.5 % solved.
- 220814516, 43 %: the road is solved that steep mid-way, no junction near.

**Seen, not touched.** 4170796221's twin has a 2 m wall across its lane 14 to 20 m from the T at (840, −1896): a third road's bank. It was there before.

## Tracker
- [x] Lane 1: the opened exit joins the main roads (`boss-exit`, and the five seeds in the sweep).
- [x] Lane 2: the too-strict checks ask what the game asks.
- [x] Lane 3: driveway ramps and the water test (`poi-driveway`: 384370086, 1799637907).
- [x] Lane 4: short roads between two junctions: no pitch over 50 %, 1 seed of the 17 over 46 % (was 5).
- [ ] The roads the router should not build so short (§ Lane 4, still over 40 %).
- [x] Lane 5: no pad on its own road (`poi-driveway`: 1510380470).

## Files
`src/road.js` · `src/boss-slide.js` · `src/poi.js` · `src/main.js` · `test/junction-recovery-grade.mjs` · `test/boss-exit.mjs` · `test/poi-driveway.mjs` · `test/expedition-camp.mjs` · `test/world-sweep.mjs` · `test/run-lifecycle.mjs`

## Log
- 2026-12-23: lanes 1, 2, 3 and 5 built. World fingerprint identical to the base; the tutorial's layout and exit identical.
- 2026-12-23: the 78 seeds that failed a touched check: 0 still fail one (3 keep a grade fault, lane 4). 20 fresh random seeds
  clean. 67 affected gates green. The first 300-seed sweep has not been rerun whole; `cdp-smoke` not run.
- 2026-12-23: lane 4 built. 115 affected gates green, and the 13 named ones. World fingerprint: one hash of six windows moved (seed 11's
  profiles: one 80 m road at (−1753, −306), 38.7 to 27.7 %); networks and POIs identical. 20 fresh seeds: 1 road of 3530 changed (40.0
  to 38.2 %). Tutorial seed: all 168 roads identical; par reads the routed height, not this blend, so no par moves. Not driven, no browser run.
