---
id: BUG-315
type: bug
status: closed
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "the large station that also sells food, has a really messed up driveway. I wish that POI was set back from the road and had a driveway connecting it in because it's really hard to use that gas pump, especially if you're coming in from the uphill side. I almost flipped my truck. That's the main type of bug that driveways are supposed to fix."
relates: FEAT-302, DEC-440, DEC-474, DEC-517, src/poi.js, test/poi-driveway.mjs
---
lane: unplaced

# BUG-315: The big gas station on seed 3536081374 sits on the road with no driveway

## Next steps
Closed 2026-12-10: the owner took the 4 m earthwork cap (DEC-675) and the tutorial seed 3260616168 (DEC-676); both on
land/bug-315-cap4-seed, the seed re-walked at 4 m and still playing. Browser left: the smoke's opening and tutorial steps.

## Summary
On the owner's run (seed 3536081374, world settings terrain 100 / POI 100 / roads 180) the gas station is not set back with a
driveway; its pump is hard to reach, and from the uphill side the truck nearly rolls. FEAT-302's set-back falls back to the old
pad when a site fails its checks; find why this one did and fix the cause, not the one site.

## Description
World: `?seed=3536081374` with the run's world (worldTerrain 100, worldPoi 100, worldRoads 180: see how settings map to world
params in main.js / the runStart record). Find every gasStation; report which have a driveway and which fell back, and why
(the fallback reason). The owner's fuel stops in the log were at (-918, 122), a farm POI with a pump; the gas station itself
is for the lane to find. Then fix the fallback's cause so this station gets its set-back and driveway, holding
test/poi-driveway.mjs's checks (reachability, grade, cross slope, stalls, water) on its seeds plus this one.

## Tracker
- [x] The station found; why it fell back, in the Log
- [x] Set-back as a siting option everywhere, with the local search and angled pads (DEC-673)
- [x] Census of fallback reasons and caps (owner 2026-12-09); census3 (search vs before) + jank top 8
- [x] The owner's earthwork cap pick: 4 m (DEC-675)
- [x] Tutorial seed 3086786342 PROVISIONAL (DEC-674 draft); data/tutorial.js + tutorial-seed's census pins re-baselined
- [x] The owner's tutorial seed: 3260616168 (DEC-676), re-walked at 4 m, plays; gate pins re-baselined
- [x] poi-driveway green on its seeds and this one

## Open questions
- The earthwork cap: answered 4 m (DEC-675). Lay-bys 155 → 91 of 312 on 12 seeds (coverage 38 → 16 of 72).
- Perf: the search makes the POI build ~4.5x dearer (median 372 → 1661 ms per region, headless). Dropping the slide or the
  angle halves it (see the Log); the owner's call whether the yield is worth it.

## Files
`src/poi.js` · `test/poi-driveway.mjs`

## Log
- 2026-12-09: minted.
- 2026-12-09 (lane c): the station is the farm-pad gasStation at (-917.5, 117.2), road (-927, 127), on a 13.6 % grade (7 % at
  -11 m, 17 % at +11 m): a lay-by. Its set-back tier fails the 3 m earthwork cap (3.46 m; 8.91 m on the other side): on a road
  steeper than 2 x 0.45 m / 24 m the pad's height is pinned to the road's mean, and the ground falls 3.3 m under the downhill end.
  CAUSE of its being there: `_pickStable` drew by hash alone, so the lay-by fallback ranked equal with set-back pads (19 of 26 POIs
  lay-bys, 30 set-back pads free). Fix 8cd90849 + db49a20c (test 9aeb540e): set-back pads first; the near-spawn ring (mom's, Larry's) keeps the
  hash pick (moving Larry 1.3 km broke paper-scenario's 11-house round on seed 90). Lay-bys on poi-driveway's 3 seeds + this one:
  70 of 104 before, 27 after (20 coverage-sited pumps / shops, 6 near-spawn houses); every gas station sets back. This seed's
  station now at (1594.2, 479.4), lot driveway, grade 7.5 %, tilt 16.1 % beside a 16.1 % road. story-poi: its shoulder-edge probes
  moved 1 cm inside the edge (a bend resolved one 1.4 mm past it, into a lay-by's feather: 0.6 µm). fingerprint-world: poi / surface
  / carve differ in the 2 story windows only; network, profiles, junctions, tiles, water, props and every play window identical.
- 2026-12-09 (lane c): RUN-ALL (affected, serial) 41/43: multi-drop-tour fixed after (bdbaafab: a tour that leaves the wall keeps the
  greedy order, mission.js _tourOf guard 2, and has no points to brute-force; green alone), tutorial-seed red (Next steps).
- 2026-12-09 (lane c, owner's new direction): ranking dropped, 9f02a0af (src/poi.js = main). Census (test/bug315-setback-census.mjs,
  12 seeds: 3 poi-driveway + 3536081374 + 8 random; Classic 100/100/180 IS the default world): 207 lay-bys of 312 POIs. Reasons:
  156 GRADE PIN (a pad at a free height needs <= 3 m, but it must sit within padRise = poiPadSetback x poiDriveGrade = 0.45 m of the
  road's top at its middle AND both ends, so beside a graded road it is pinned to the road's mean), 50 earthwork even at a free height,
  1 water; junction/other road 0; cross slope and tunnels never (shared with the lay-by tier). Converted at cap 3.5/4/5/6: 26/47/79/74
  real (36/79/161/197 predicted; the gap is the reshuffle). Results: wip/bug-315/census.{log,json}.
- 2026-12-09 (lane c): RUN-ALL (affected by src/poi.js, serial): all 43 gates green, tutorial-seed included.
- 2026-12-09 (lane c): upgrade-in-place 56baba30 (DEC-672): SITE_SETBACK pins the pool's set-back; _upgradeSetback re-sites the
  picked pads after the roster and camp picks, and they are re-dressed. fingerprint-world vs main 039c73ab: ALL IDENTICAL. census2
  (wip/bug-315/census2.{log,json}): 0 POIs moved under every setting; conversions in Open questions. Shots: 556e49c2.
- 2026-12-09 (lane c): RUN-ALL (affected by src/poi.js, serial) after 56baba30: all 43 gates green.

- 2026-12-09 (lane c, DEC-673): 3ad3ae09 search + angled pad frame (driveway edges, shoulder strip `dyaw`, start seat on the
  road frame); SITE_SETBACK / _upgradeSetback dropped. census3 (12 seeds, wip/bug-315/census3.{log,json}): lay-bys 207 → 155 of
  312, pool 928 → 1025 sites (std 676 → 714, farm 252 → 311), 53 pads angled, 9 stations / stores kept on a flat road. Build
  372 → 1661 ms median. 3 seeds by dimension (lay-bys 56, pool 233, 351 ms): distance only 51 / 238 / 689 ms; + slide 45 / 247 /
  843; + angle 49 / 248 / 957; all 43 / 256 / 1537.
- 2026-12-09 (lane c): RUN-ALL (src/poi.js, src/main.js, the two bug315 tools; serial): 49/50 gates green — FAILED: tutorial-seed.mjs
  (the intended re-pick: the station moved, mom's pad set back so the pack lands 18.2 m off the road). story-poi, paper-scenario,
  story-region-gates (poi-driveway, poi-headroom), poi-yard, story-start-clear green unchanged. Tutorial seed search
  (`node test/tutorial-seed.mjs --seed=<s> --free`, 120 random seeds, wip/bug-315/tutseed/ranking.txt): 73 play; candidates
  3086786342 (7.06 km day, longest leg 2.53 km, 870 hard m, climb 23.6 %), 3260616168 (12.69 km, 3.14 km, 560 hard m, 121 m
  mean height), 3887975896 (10.37 km, 2.26 km, 1590 hard m). The owner picks; then data/tutorial.js and the gate's census pins.
- 2026-12-09 (lane c, orchestrator: land provisionally): f637925d tutorial seed 3086786342 (DEC-674 draft), tutorial-seed gate
  re-baselined (AT / KM / CROW from its --free walk; PASS). Its joint is set back 8 m and angled -30°, Larry's 4.67 m / -30°:
  bee5ccea the firing smoke checks the truck is IN the joint's strip (was: within 8 m of the pad's centre). Browser unrun.
- 2026-12-09 (lane c): RUN-ALL (everything vs main, serial): all 50 gates green ✓. Browser (smoke + pad-e2e) unrun: the orchestrator's.
- 2026-12-09: LANDED c1496b59 (DEC-673: set-backs as a siting option everywhere, POIs re-pick; local search over set-back 3-8 m, slide ±4 m, pad yaw 0/±15/±30°; lay-by kept on roads under 3.5 % grade; cap 3 m). Lay-bys 207 → 155 of 312 (12 seeds), pool 928 → 1025, 53 pads angled; POI build 0.37 → 1.66 s per region at story entry. Tutorial seed provisionally 3086786342 (DEC-674 draft, owner drives it). Main-check: 50 gates green, smoke PASS 49 steps (after 8b425012, a runlog race), pad-e2e ALL OK. 8002 rebuilt.
- 2026-12-10 (lane f363, DEC-675 + DEC-676): eec2cf1b cap 3 → 4 m; d104b843 seed 3260616168, tutorial-seed pins re-walked at
  4 m: PLAYS. Row vs the dive (3 m): mean 121 m, green 21 % / 21 %, 106 trees/km, day 12.70 km (12.69), longest 3.14 km,
  560 hard m, climb 23.8 %, sun behind a ridge at both (mom's skyline 16.4 → 15.4°); mom's pad 4 m further back (pack 8.2 →
  11.7 m off the road, ≤ 15), Larry's 5 m. 4 m exposed a BUG-320 hole: seed 2468999461's store lot mouth (13.6 m, 14 % road)
  stood in no shape; 1944ef27 dresses each set-back pick on a copy and re-picks one whose driveway is 'none'. story-poi: each
  pad held to its own cap (set-back 4 m, lay-by 3 m).
- 2026-12-10 (lane f363): a57a05aa the check takes build's road + junctions (gates that hand _assignRoster a pool of their own
  are not checked). RUN-ALL (affected, serial, runall2 @ 1944ef27): 41/44, then story-poi, casserole-plans, poi-yard green after
  a57a05aa, tutorial-seed re-run PASS; poi-driveway --census 12 seeds, 225 driveways, green. Browser (smoke opening + tutorial) unrun.
