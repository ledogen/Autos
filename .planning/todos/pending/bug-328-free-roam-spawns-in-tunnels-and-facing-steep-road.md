---
id: BUG-328
type: bug
status: open
severity: major
opened: 2026-12-11
source: owner chat 2026-12-11 ("I want to make sure no player ever spawns facing up a super steep hill because it's not fun and hard to get going I also don't like spawning in tunnels … We should limit grade on free roam spawns by moving them to lower grade areas and prevent tunnel spawning.")
relates: src/road.js (freeRoamSeat), src/main.js (the free-roam seat), BUG-141
---

# BUG-328: free roam spawns inside tunnels and facing steep road

## Next steps
- Rework `RoadSystem.freeRoamSeat` (Opus lane, land/bug-328-spawn-seat): grade the road AHEAD of the nose too, never seat in
  or near a bore, and look past the one run when that run has no good spot.

## Summary
The free-roam seat (BUG-141) checks only ±4 m of deck under the truck against 20 %, searches only the run it landed on,
keeps the gentlest spot when none passes, and never checks for a bore. Census of 12 random seeds: 4 seat inside a tunnel;
one faces a 24 % pitch 8 m ahead of a 15 % seat; one seats at 19.8 % next to 20.1 %.

## Description
Census (scratchpad script, 12 random seeds, 2026-12-11): the free-roam seat's own grade, the road at the nose (8 m chord),
the steepest 8 m chord in the 60 m ahead, and whether it is in a bore.

| seed | seat | nose | steepest 60 m | bore |
|---|---|---|---|---|
| 108691252 | 15.1 % | −18.0 % | −24.0 % | |
| 455381061 | 0.9 % | −1.1 % | −1.3 % | IN BORE (span 40–348 m, seat 202 m) |
| 783469983 | 15.0 % | 15.0 % | 15.0 % | |
| 467963214 | 14.7 % | 14.8 % | 14.9 % | |
| 230296260 | 10.0 % | 10.0 % | 10.0 % | |
| 922943552 | 7.1 % | −6.5 % | 8.8 % | |
| 331369406 | 5.0 % | −5.0 % | −5.0 % | |
| 744087083 | 7.2 % | 7.5 % | 9.8 % | IN BORE (422–653, 563) |
| 64659595 | 7.4 % | 11.2 % | 23.8 % | |
| 321221343 | 19.8 % | −19.9 % | −20.1 % | IN BORE (897–976, 974) |
| 152422220 | 3.7 % | 3.7 % | 5.0 % | IN BORE (403–738, 545) |
| 804438396 | 2.1 % | 2.4 % | −4.9 % | |

The story start (the burger joint's parking spot) is out of scope here: its pad is graded near level and its driveway is
held to 15 % (25 % surface cap), but nothing limits the road in front. The same census: the road at the joint's nose runs
−24 % to +20 % (20.1 % uphill on 321221343, 14.8 % on 744087083). Whether the joint's siting should prefer a flatter road is
the owner's call (owed card bug328-joint-grade).

## Tracker
- [ ] the seat and the first 50 m ahead of the nose under SEAT_GOOD_GRADE (10 %), else under SEAT_MAX_GRADE (20 %, the owner's
      BUG-141 number); both are constants at the top of road.js
- [ ] never in a bore, nor within 40 m of a portal (tunnelSpanAt / boreSpanAt)
- [ ] when the run has no spot that passes, the search moves to other runs, nearest first, within the streamed network
- [ ] the BUG-141 rules kept: ≥ 150 m from a dead end, facing the long way
- [ ] a headless census of ≥ 20 random seeds: 0 in a bore, 0 over 20 % in the 50 m ahead; before/after table in the Log
- [ ] the BUG-141 gate(s) still green; story mode untouched (it never calls freeRoamSeat, BUG-121)

## Decisions
- BUG-141 (owner 2026-11-07): "relatively level is like under a 20% grade". Kept as the ceiling; 10 % is the preferred tier.

## Open questions
- The burger joint's road grade (owed card bug328-joint-grade).

## Links
- BUG-141 (completed), BUG-121 (story's region centre is the unrefined spawn)

## Files
- src/road.js (freeRoamSeat, SEAT_* constants), src/main.js (the free-roam seat call)

## Log
- 2026-12-11: minted from the owner's chat; census above.
