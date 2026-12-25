---
id: BUG-350
type: bug
status: open
severity: minor
opened: 2026-12-24
source: lane JN, the leads BUG-343 left open
relates: BUG-343, DEC-902, DEC-069, DEC-494, src/road.js, src/terrain.js, test/bank-steps.mjs, test/bug343-wall-census.mjs
---
lane: unplaced

# BUG-350: walls in the carved ground left round junctions and beside tunnel mouths

## Next steps
The junction walls are fixed (see Log). What is open is the hill beside a tunnel mouth on a hairpin, below: a lane that owns the portals.

## Summary
BUG-343 graded the inside of bends. The walls that were left stood round junctions and beside tunnels. The junction ones had
eight separate causes, all of one kind: something that shapes the ground came in or went out at full weight. Six random seeds,
story and free roam, before to after: 106 of 600 junctions with a step over 0.3 m in 0.1 m, now 24; the worst 92.7 m/m, now 14.5.

## Description
### Fixed, with the place that showed each
1. The blend between a junction's legs stopped dead 70 m of road away from the node. On a leg that loops back it was still whole there: 9.2 m, seed 1768572700 (-1219.55, -694.16); 3.5 m, 2148063619 story (-1629.83, 1279.26). It eases out over the last 20 m.
2. A road's second pass counted only while that road was the nearest one: 5.7 m, 2148063619 (-1607.86, 1288.03). Every pass of every road in reach counts now, faded by distance.
3. A road shorter than 140 m swapped from one node's blend to the other's at its middle: 2 m, 2148063619 (-3025.9, 1467.2).
4. The end of a trimmed road was read off its untrimmed line, 5.7 m farther on: 1.0 m, 661407489 (1303.06, 1432.97).
5. Two overlapping banks were summed differently from either side: 1.5 m, 2148063619 (2052.6, 900.8).
6. A pass outside a leg's 40 m window lent its height to another branch of that leg: 3.8 m, 1768572700 story (-2714.2, 924.0).
7. The pad's share of the dirt read the ribbon edge of the nearest road only: 0.55 m beside a pad's rim, 9 of 246 junctions.
8. A bend connector stopped at full width: 0.5 m, 2690267488 (-3089.05, 94.09).

A bend with a tunnel beside its circle but clear of the tube now gets its graded face too: 1.0 m to 0.1 m at 623798013 story (-958.33, 3168.71).

### Open: a hairpin whose arm goes into a tunnel inside the circle
Six circles in the road battery (seeds 6, 11, 20), 3.5 to 19.7 m/m. The worst: seed 20 (-2056.2, -921.9), where the hill stands at
125.2 m on one side of a line and the cut for the open road at 115.0 m on the other. Cause: over a bore the carve leaves that road out
WHOLE, its open approach with it, so the approach's cut bank ends where the two are equally near. Smallest design: leave out the bored
pass only, and ease the approach's bank out toward the tube (nothing within tube radius + mound, 9.5 m, whole some 8 m past that). It changes
the hill at every portal, so it needs a look and the portal gates (`portal-clear`, `road-tunnel`, `tunnel-x-junction`).

### Left as they are
- 661407489 (1364.2, -310.3), 1.5 m, and 623798013 (1276.7, -81.9), 0.35 m: the center of a bend that belongs to a road's joined-on end, which has no arc of its own in the centerline, so no face is built.
- 661407489 story (-1762.9, -768.2), 0.9 m: two roads 15 m apart and 2 m apart in height, shoulders almost touching. No bank fits.
- BUG-343's lead (d) is not a carve step: at 5.00 m off center the pavement ends 0.158 m above the dirt, and a point within rounding of that line falls on either side. Seed 2726108900, 12 deck points of 181 000, same before and after.

## Tracker
- [x] Junction walls: causes found and fixed, census before and after on 6 random seeds
- [x] A gate holds it: `bank-steps` walks 55 junctions on 3 seeds and allows no step over 0.5 m
- [ ] The hill beside a tunnel mouth on a hairpin has no wall
- [ ] Faces for bends on a road's joined-on end

## Files
`src/road.js` · `src/terrain.js` · `test/bank-steps.mjs` · `test/bug343-wall-census.mjs`

## Log
- 2026-12-24 (lane JN): census seeds 2690267488, 661407489, 623798013, 2726108900, 2148063619, 1768572700. Junctions with a step: story 91 to 19 of 505, free roam 15 to 5 of 95. Bends: story 38 to 19 of 341, free roam 12 to 6 of 77. Steps touching a shoulder: unchanged (9 + 1).
- Deck and pad: 0 points moved, story and free roam. Shoulder: 56 of 149 609 points on 1768572700 story moved, worst 0.33 m, each where ANOTHER road's bank lies over it and that bank was corrected.
- World fingerprint: network, profiles, junctions, POIs and road tiles identical; surface and carve differ, and with them the stream beds' drawn mesh in 3 of 6 windows and the props in 1, which stand on that ground. Physics fingerprint identical. Cost per wheel and per terrain sample: no change beyond noise in 3 alternating pairs.
- 2026-12-24 (17:55, lane JN stopped early, the machine was on battery): the code is complete; the gate run is not. Green on the final code: `road-battery-gates` whole (all 11), `bank-steps`, `hint-reuse`, `shoulder-lateral-continuity`, `carve-mesh-smoothness`, `road-window-keep`, `road-surface`, `road-band-coverage`, `road-fill-support` and the rest of what `run-all --list` names, no failure. NOT RUN on it: the 20 in the command below, and the two browser gates (`cdp-smoke`, `pad-e2e`). Next command:
  `node test/run-all.mjs --only=camp-sides,expedition-camp,gps-job-reroute,landing-clear,multi-drop-tour,offer-census,paper-reroute,paper-scenario,paper-tour,pond-route-around,region-pieces,road-signs,route-houses,rumble-cruise,seed-reroll,shop-stock,story-poi,stream-bed-drape,stream-carve,water-invariance`
- Also unverified: shoulders moved on 2690267488 story too (16 of 125 217 points, worst 51 mm); the other four seeds' story regions were not compared point by point. The six tunnel-mouth circles were not re-measured after the change (it leaves them as they were by construction).
