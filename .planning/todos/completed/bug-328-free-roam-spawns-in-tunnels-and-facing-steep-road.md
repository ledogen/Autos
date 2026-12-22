---
id: BUG-328
type: bug
status: closed
severity: major
opened: 2026-12-11
source: owner chat 2026-12-11 ("I want to make sure no player ever spawns facing up a super steep hill because it's not fun and hard to get going I also don't like spawning in tunnels … We should limit grade on free roam spawns by moving them to lower grade areas and prevent tunnel spawning.")
relates: src/road.js (freeRoamSeat), src/main.js (the free-roam seat), BUG-141
---

# BUG-328: free roam spawns inside tunnels and facing steep road

## Next steps
- Built on land/bug-328-spawn-seat (Log 12-11): land it, then one free-roam look in a browser (the seat now moves up to
  ~340 m and can change runs; terrain/props at the new spot are untested in the real app).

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
- [x] the seat and the first 50 m ahead of the nose under SEAT_GOOD_GRADE (10 %), else under SEAT_MAX_GRADE (20 %, the owner's
      BUG-141 number); both are constants at the top of road.js
- [x] never in a bore, nor within 40 m of a portal (tunnelSpanAt / boreSpanAt)
- [x] when the run has no spot that passes, the search moves to other runs, nearest first, within the streamed network
- [x] the BUG-141 rules kept: ≥ 150 m from a dead end, facing the long way
- [x] a headless census of ≥ 20 random seeds: 0 in a bore, 0 over 20 % in the 50 m ahead; before/after table in the Log
- [x] the BUG-141 gate(s) still green; story mode untouched (it never calls freeRoamSeat, BUG-121)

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
- 2026-12-11 (lane, 310747cb): `freeRoamSeat` grades the seat + every 8 m chord 50 m ahead of the nose (10 % tier, else
  20 %, else gentlest out of a bore), skips bores ±40 m, keeps 50 m off a run's ends, searches the landed run then other
  runs nearest first within 600 m. free-roam-seat gate: +3 seeds (2 bore, 1 pitch-ahead), new clean seed; fails 5 checks on
  main's seat. Affected gates (src/road.js + the two tests): 105/105 green, 3964 s serial. Census, 24 seeds (the 12 above + 12 fresh): bores 9 → 0, >20 % ahead 6 → 0, >10 % 12 → 0, max move 72 → 316 m.
| seed | before: seat / steepest 50 m ahead / bore / moved | after: seat / steepest 50 m ahead / portal / moved |
|---|---|---|
| 108691252 | 15.1% / -24.0% / portal 60 m / 64 m | 9.9% / -9.4% / portal 196 m / 197 m |
| 455381061 | 0.9% / -1.3% / IN BORE / 0 m | 4.5% / 7.5% / portal 165 m / 293 m |
| 783469983 | 15.0% / 15.0% / portal 64 m / 0 m | 9.8% / -9.4% / portal 48 m / 316 m |
| 467963214 | 14.7% / 14.9% / - / 0 m | 2.3% / 8.0% / - / 88 m |
| 230296260 | 10.0% / 10.0% / portal 122 m / 0 m | 10.0% / 10.0% / portal 210 m / 88 m |
| 922943552 | 7.1% / -6.7% / - / 0 m | 7.1% / -6.7% / - / 0 m |
| 331369406 | 5.0% / -5.0% / - / 0 m | 5.0% / -5.0% / - / 0 m |
| 744087083 | 7.2% / 9.6% / IN BORE / 0 m | 1.8% / 4.8% / portal 43 m / 180 m |
| 64659595 | 7.4% / 23.8% / - / 0 m | 8.6% / 8.7% / - / 214 m |
| 321221343 | 19.8% / -20.1% / IN BORE / 48 m | 9.5% / -6.4% / portal 131 m / 152 m |
| 152422220 | 3.7% / 5.0% / IN BORE / 0 m | 9.8% / 8.9% / portal 178 m / 292 m |
| 804438396 | 2.1% / 3.3% / - / 0 m | 2.1% / 3.3% / - / 0 m |
| 860798213 | 15.7% / 13.5% / - / 38 m | 9.6% / 8.6% / - / 54 m |
| 806204551 | 16.7% / 25.4% / - / 23 m | 8.5% / 7.1% / - / 109 m |
| 131458825 | 5.0% / -5.0% / - / 0 m | 5.0% / -5.0% / - / 0 m |
| 51428713 | 0.0% / 0.0% / IN BORE / 0 m | 3.5% / -7.9% / portal 62 m / 214 m |
| 530158902 | 16.7% / 20.0% / - / 0 m | 8.4% / 7.6% / - / 133 m |
| 1429187475 | 7.6% / 10.0% / IN BORE / 0 m | 2.5% / -8.5% / portal 49 m / 236 m |
| 766940366 | 19.1% / -17.2% / - / 24 m | 10.0% / 9.7% / - / 80 m |
| 947746177 | 4.6% / 4.5% / IN BORE / 0 m | 5.5% / 5.8% / portal 43 m / 119 m |
| 1153758626 | 3.8% / -3.4% / IN BORE / 0 m | 5.8% / 9.1% / portal 135 m / 270 m |
| 406164425 | 10.0% / -10.0% / IN BORE / 0 m | 9.6% / -7.0% / portal 139 m / 243 m |
| 265850022 | 19.2% / 24.0% / - / 72 m | 6.5% / -8.6% / - / 256 m (other run) |
| 1544186519 | 8.8% / -9.0% / - / 0 m | 8.8% / -9.0% / - / 0 m |
- 2026-12-12 CLOSED: merged 88770621; smoke boreCam now seats the truck in seed 6's bore itself and restores the spawn (d8f93a7e, 44becc72). Browser look, free roam, seeds 455381061 / 265850022 / 783469983: truck settled on the road (≤ 0.17 m off the line), out of a bore. Main-check after BUG-329: smoke PASS 49 steps, pad ALL OK. The burger joint's road is BUG-330 (DEC-689).
