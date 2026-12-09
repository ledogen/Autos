---
id: BUG-315
type: bug
status: open
severity: major
opened: 2026-12-09
source: owner, 2026-12-09 — "the large station that also sells food, has a really messed up driveway. I wish that POI was set back from the road and had a driveway connecting it in because it's really hard to use that gas pump, especially if you're coming in from the uphill side. I almost flipped my truck. That's the main type of bug that driveways are supposed to fix."
relates: FEAT-302, DEC-440, DEC-474, DEC-517, src/poi.js, test/poi-driveway.mjs
---
lane: unplaced

# BUG-315: The big gas station on seed 3536081374 sits on the road with no driveway

## Next steps
Fixed on `land/bug-315-station-driveway` (CarGame-feat365): the roster takes set-back pads before lay-bys (not the near-spawn ring). **Landing BLOCKED on the
owner: `tutorial-seed` is red** (the burger joint on the pinned tutorial seed 2557780911, DEC-526, moves from (-807, -188) by mom's
to (1023, -1816), 4.1 km). The gate says re-pick the seed, never loosen it (Open questions). Then the orchestrator's before/after
pictures (old site (-918, 122), new site (1594, 479)). Open: the coverage-sited gas pumps and auto shops
still take lay-bys (see Open questions).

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
- [x] The cause fixed; this seed's gas station set back with a driveway (it moved to a set-back site)
- [x] poi-driveway green on its seeds and this one; fingerprint diff explained

## Open questions
- tutorial-seed (DEC-526): with set-back pads first, the tutorial seed's joint leaves mom's side. Re-pick the tutorial seed under
  the new rule (the census tools, wip/feat184/), or hold BUG-315? Recommendation: re-pick; the rule moves 'any' POIs on every seed.
- The coverage-sited slots (4 gas pumps, 2 auto shops) still pick by position alone, so 15 of the 20 remaining lay-bys on the 4
  seeds are theirs (a pump on this seed sits on a 9.7 % road, no driveway). Auto shops have BUG-243's bay driveway. Prefer set-back
  pads there too, at some cost to coverage (owner ruling 2026-08-05: "never too far from a station")? Owner's call.
- This site itself cannot set back under the 3 m earthwork cap (3.46 m). Raising `poiSetbackMaxCutFill` is FEAT-302's open
  question, and DEC-602 keeps the cap for every pad but the lay-by auto shop; not touched.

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
