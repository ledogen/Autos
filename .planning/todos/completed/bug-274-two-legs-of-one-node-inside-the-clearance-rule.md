---
id: BUG-274
type: bug
status: closed
closed: 2026-12-03
resolution: "Owner 2026-12-03 (DEC-605): refitRadiusFloorM on at 15 m; merged to main 66ce2189. Two T-node pairs seen on random seeds are a different mechanism, not ticketed."
severity: minor
opened: 2026-11-28
source: BUG-258 red-gate triage, 2026-11-28 (class exists on main's terrain; rounded ridges moved an instance onto a pinned site)
relates: BUG-258, test/road-clearance.mjs
---
lane: engine & world

# BUG-274: Two legs of one node run closer than the clearance rule

## Next steps
Nothing left once main's check is green. `refitRadiusFloorM: 15` is on and merged to main (66ce2189, DEC-605).

## Summary
Pairs of legs from one node miss the 1 m / 20 m near-miss rule: 1.9 m and 4.5 m short on the pinned site with rounded ridges; on main's terrain 2 such pairs in 10 random seeds.

## Tracker
- [x] Diagnosis per site, with numbers (Description 3–4)
- [x] Census: 17 windows (15 random + the two gate windows), candidates C2, C3, C2+C3, C2+C3 half-cell (wip/bug-274/cen-*.json)
- [x] Owner call on the reach: the narrow fix, seed 6 stays a known red (DEC-576)
- [x] Cost on the road-building path measured (Log 2026-12-01)
- [x] Narrow fix landed, full gates green but road-clearance's seed 6 pair (DEC-576; main 160ea291)
- [x] Seed 6 pair diagnosed: the C4 re-search clears it but is refused by the radius bar alone (Log 2026-12-02)
- [x] Census of that class on 12 random seeds: 0 pairs (Log 2026-12-02)
- [x] Cure behind a default-off knob, `refitRadiusFloorM` (fingerprint off: ALL IDENTICAL to main)
- [x] Owner: turn it on (15) (DEC-605); merged to main 2026-12-03 (66ce2189)

## Description
Where legs are separated: `_v2ClearPartners` (road.js ~3794), pass 2. A shared-node pair is judged past the FIXED 30 m
throat; any sample inside mergeProxM (18 m) there sets `merges` and DEFERS the pair to the T machinery, which takes it
back only if it GRAZES (centres under the 22 m floor) past the GEOMETRIC throat (where centres first reach 22 m).
1. seed3 origin (630, −721), g:0,-2,2:… × g:1,-2,2:…: the legs hug 17.2–18 m apart from 28 m to 108 m out (one climbs,
   one falls: 16 m of height). `merges` is true, the geometric throat ends at 108 m, and past it they sit 23–28 m apart
   (banks-only, need 28.5). No graze, so the BUG-105 ownership check is never asked, no T takes the pair: nobody owns it.
2. seed6 gate window (6325, −1003), g:8,-2,1:9,-2,1 × g:9,-3,2:9,-2,1: no hug (22.6 m at 28 m out). Shipped 26.5 m apart
   with 7.0 m of height at 36 m, need 28.5. Candidate: the planner prices the SOLVED heights, and the junction hold and
   recovery (DEC-409) change the deck heights within ~40 m of the node, raising the height-aware need. Not proven.

3. ROOT CAUSE, both sites (lane b, 2026-11-29): the berth is priced on the router's LATTICE, not on the road. The
   pass-2 loser's clearance cost (corridor-router.js, wClear) is read at cell centres 32 m apart, then RDP (32–44 m
   tolerance) and the fillet fitter move the shipped line by most of a cell. A loser whose cells clear 28.5 m can ship
   17 m away. Measured on the seed-3 loser re-routed alone: no price, wClear 12, wClear 1000, or a 16 m wider band all
   give the IDENTICAL line (17.4 m at its worst point); only a 32 m wider band moves it (71.5 m clear, 754 m vs 854 m).
4. Per site. Seed 3 (630, −721): node 0,−1,2's legs to 0,−2,2 and 1,−2,2 hug, the planned T is RESIDUAL (no fork
   clears: deck gap 0.52 m, the side's decks part by 16 m), it ships the 73 m fork, and the pair counts as T-owned, so
   the second pass never re-routes it (fix C2: a residual T does not own its pair). Seed 6 (6325, −1003): node 9,−2,1's
   T is infeasible, pass 2 does re-route the longer leg 8,−2,1|9,−2,1 against 9,−2,1|9,−3,2, and the lattice price
   leaves it 1.9 m short just past the 30 m exempt disc (fix C3: judge the FITTED line, re-search with the band 16 m
   then 32 m wider, keep the first that clears).

## Decisions
- 2026-12-01, owner: the narrow fix (C4); the seed 6 pair stays a known red; check the perf impact (DEC-576).
- 2026-11-28, owner (card bug258-three-limits item 6): "all else approved": its own task, with a count of how many roads move (DEC-543).

## Open questions
- (1) is the 2026-11-06 tier split: banks-only contact "reported, not chased" in the planner, while DEC-071 forbids
  earthwork contact and the battery leg gates it. [DEFAULT] chase banks-only for a deferred shared-node pair no T owns;
  it re-routes legs, so the orchestrator should run it as its own task with a fingerprint count.
- (2) [DEFAULT] measure the planner's solved-height need vs the shipped one at that pair before any change.
- (3) OWNER: the reach. Census, 17 windows, 1042 runs; "moved" = some point > 1 m from every road of the other network.
  | option | runs moved | median / max move | violating pairs | junctions | components |
  |---|---|---|---|---|---|
  | main | 0 | — | 8 (1 graze) | 411 | 23 |
  | C2 alone | 8 (0.8 %) | 18 / 143 m | 8 | 411 | 23 |
  | C3 alone | 76 (7.3 %) | 28 / 667 m | 4 (0 graze) | 414 | 23 |
  | C2 + C3 (on the branch) | 88 (8.4 %), 16 of 17 windows | 28 / 667 m | 3 (0 graze) | 416 | 23 |
  | C2 + C3, 16 m band only | 59 (5.7 %) | 25 / 667 m | 6; seed 3 stays red | 415 | 23 |
  | C4 narrow (`land/bug-274-narrow`) | 15 (1.4 %), 5 of 17 windows | 19 / 169 m | 6 (0 graze); seed 3 fixed, seed 6 stays red | 411 | 23 |
  fingerprint-world: 3 of 6 windows differ (seed6 origin, seed11 origin, seed6 fork). The fix is broad because
  pass-2 losers' fitted lines break the rule against the winners' pass-1 lines often (14–18 re-searches per window),
  and most of those the final T plan resolves today. [DEFAULT, lane b] C2 + C3 after a before/after screenshot sheet of
  the biggest movers and a tutorial-seed (1872706826) check, with seed6 fork's new pair fixed first. A narrower
  variant (judge the pass-2 line in the planner, after Ts, bores and blends are known) is unbuilt and unmeasured.

## Log
- 2026-11-28 — minted by the orchestrator from the BUG-258 triage.
- 2026-11-28 (lane c): diagnosis above (probe wip/bug-258/d/rc-where.mjs "<window>" <ka> <kb>); no src change.
- 2026-11-29 (lane b): root cause = berth priced on the 32 m lattice, not the fitted line (Description 3–4). Candidate
  C2+C3 @ 3b84f993: both named pairs clear, seed6 fork -3,1,1 turns red; 88 of 1042 runs move (8.4 %), junctions
  411 → 416, components 23 → 23. Stopped at the owner's bar. Census tools wip/bug-274/{census,compare}.mjs.
- 2026-11-29 (lane b): owner sheet, 8 cases before/after, wip/bug-274/sheet/contact.png + case-1..8.png (tools dump/render.mjs
  there). Seen: case 4's "667 m move" is a 1.6 km spur no longer built in that window (place still reached when centred
  on it); cases 2, 3, 5 get uglier (hook, zig-zag, acute V corners). tutorial-seed PASS on the branch, all 7 legs
  identical to main (0.00 m); the 2557780911 census window moves 3 runs by ≤ 16 m, off the route.
- 2026-11-29 (lane b): C4 @ land/bug-274-narrow: re-search a loser only if its fitted pass-2 line is still short past the geometric
  throats, bores and pass-1 T cessions; refuse a re-search that costs > 1.25x, tightens min radius, loses feasibility, or crosses a
  partner. 15 of 1042 runs move (1.4 %), pairs 8 → 6, junctions/components unchanged, 0 places lose a road. road-clearance: seed 3
  ok, seed 6 red (radius bar), seed6 fork green; tutorial-seed PASS, 7 legs identical. Sheet wip/bug-274/sheet/case3-*.png.
- 2026-12-01 (lane b274): merged main (04c491fd, clean); ceded stretches asked only at a short sample (2afb37d3: asked up front they
  demanded ~3 routes per window the build never used); tallies stripped (75284914). Cost, 13 windows × 6 builds, A/B in one process,
  ABBA order: sum of medians +3.1 % wall, +1.7 % CPU; worst window median +7 % (rand 176859070, one leg re-routed), spread per pair
  0.7–1.47 (noise). Work: extra routes 0–5 + re-searches 0–6 per build of 144–207 routes (seed 3: 11/171 = 6 %). run-all --all
  208/209, only road-clearance red at seed 6 (6325,−1003) (main: also seed 3 (630,−721)). fingerprint-world: only seed11 origin
  differs (network…water, all road-derived; props same). Tutorial and 3536081374 regions: 0 of 169 / 197 runs differ.
- 2026-12-01 — orchestrator: narrow fix landed on main 160ea291; open for the seed 6 pair only.
- 2026-12-02 (lane, land/bug-274-seed6-pair): seed 6 pair = leg 8,-2,1|9,-2,1 vs 9,-3,2|9,-2,1 at (6325,−1003), 26.6 m vs 28.5 over 8 m,
  36 m from node 9,-2,1. The C4 re-search (+16 m band) brings it to 34.1 m but is refused ONLY by the radius bar (corridor-router.js
  ~1319: min radius 26.8 < 29.8 m; cost 1.007x, feasible). +32 m gives the same line. Same root as seed 3 (berth priced on the lattice);
  only the blocker differs (seed 3: T ownership, C2; seed 6: the radius bar).
  Census, 12 random seeds (mulberry32 0xB274C6C6, wip/bug-274/census6.mjs): 0 pairs of this class; 2 other shared-node pairs, both at
  promoted T nodes (1329132406 (−1501,286) 3.0 m/8 m; 645923166 (362,−1109) 1.6 m/4 m), not reached by the knob. Knob 15: seed 6 cured,
  1329132406's leg 1,-4,2|0,-3,0 re-routed (41.4 → 22.2 m radius, up to 188 m; its 18 m T stub collapses into the node; no pair before or
  after), nothing else moves; junctions and components unchanged in all 13 windows; fingerprint-world ALL IDENTICAL on too.
  Build cost, ABBA×3, 13 windows: −0.3 % sum of medians (range 0.977–1.039; seed 6 +3.9 %, its leg longer).
  run-all --changed=data/road-v2.js,src/corridor-router.js --serial: off "RUN-ALL: 152/153 gates green — FAILED: road-battery-gates.mjs"
  (only road-clearance, seed 6); on (15, temp branch) "RUN-ALL: all 153 gates green ✓". Pictures read: seed 6's leg trades a straight
  climb for an S-bend round a spur; 1329132406's leg is 224 m shorter with a small kink. Census/perf/sheet tools in wip/bug-274/.
- 2026-12-03 — owner turned it on at 15 m (DEC-605; amends DEC-576's radius bar); orchestrator merged it to main (66ce2189). Closed. The two T-node pairs found on random seeds are a different mechanism and are not ticketed.
