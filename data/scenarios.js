// data/scenarios.js — FEAT-62: authored scenarios, data only (the data/dialogue.js pattern).
//
// A scenario is a pinned world, a pinned start, a line of gates and a finish. THE SEED IS THE WHOLE
// WORLD (FEAT-62, measured by test/world-determinism.mjs): roads, terrain and props are pure
// functions of it, so the poses below are plain world coordinates and need no stored center.
//
// The poses were extracted from the REAL routed road headless (seed + current params), not eyeballed:
// each is a centerline point with the road's forward tangent as `heading` (the body convention —
// forward is (-sin h, 0, -cos h), the same one _seatOnGroundPlane and resolveSpawn use).
// test/scenario-route.mjs re-checks that every pose still sits on the road centerline and faces down
// it, so a router/param change that moves the road fails the gate instead of silently leaving the
// gates standing in a field. If it fails, re-extract the poses; do not loosen the gate.
//
// Fields:
//   kind              — 'trial' (default: the gates below), 'paper' (the paper route at Larry's: no poses,
//                       the world's own POIs place it; main.js _startPaperScenario) or 'circuit' (FEAT-363: laps of a
//                       closed loop, the rules in src/scenario.js)
//   id, name, blurb   — menu text; id is also the leaderboard key, so never rename a shipped one
//   seed              — world seed STRING, exactly what the seed prompt would take
//   spawn             — truck pose at load / restart {x, z, heading}
//   start             — the white start columns (decoration: the clock starts on the countdown's GO)
//   gates             — cyan checkpoints, crossed in any order; all are required for a valid time
//   finish            — the red finish columns; crossing them ends the run
//   storyRoads        — FEAT-381: the road is one only story mode builds (the boss road), so the trial builds it from the seed:
//                       the story region at the seed's spawn + buildBossWorld, roads only (main.js _holdStoryRoads)
//   gateHalfWidth     — m from the centerline to each column (road half-width 5 + most of the 2.5 m
//                       shoulder). The crossing test is gateHalfWidth + GATE_SLACK_M (src/scenario.js).
// A circuit has no start or finish: gates[0] IS the start/finish line, the gates run in order round the loop and
// the last leads back to gates[0]. Every heading faces the FORWARD lap direction; reverse is derived (heading + π,
// gates driven backwards). `spawn` is the forward grid, `spawnReverse` the reverse one: each just behind the line
// on its own side, facing its own lap direction. The lap count is picked on the menu (CIRCUIT_LAPS).

export const SCENARIOS = [
  {
    // Owner's first scenario (2026-10-02, capture autos-capture-1791011156662.json — the mark sits
    // at gate 5). Starts on the crest 57 m above the node where the descent's run begins and ends
    // 25 m short of the junction at the bottom: 1.49 km of road, 163 m of drop (~11 % mean grade).
    id: 'ranger-descent',
    name: 'the descent',
    blurb: '0.9 mi downhill, 525 ft of drop, five gates',
    seed: '381142870',
    gateHalfWidth: 7,
    spawn:  { x:    8.43, z:  148.63, heading: -3.0750 },
    start:  { x:    9.09, z:  158.61, heading: -3.0750 },
    gates: [
      { x:   45.82, z:  387.45, heading:  2.7788 },
      { x:   38.89, z:  614.88, heading:  2.6488 },
      { x: -101.39, z:  804.29, heading:  2.2143 },
      { x:   25.58, z:  932.05, heading: -2.3562 },
      { x:  -41.64, z: 1044.55, heading:  1.1499 },   // BUG-258 B2 re-extract (was -36.57, 1033.83: the road moved 11.9 m)
    ],
    finish: { x: -251.99, z:  927.96, heading:  1.0685 },   // BUG-258 B2 re-extract (was -251.24, 926.53)
  },
  {
    // Owner's second scenario (2026-10-25, captures autos-capture-1792861006788.json → …118377.json:
    // "new scenarios mission from here to here"). One road, no junctions: 1.54 km that falls 107 m
    // in its first 900 m (~12 % mean grade) into a hollow, then climbs 25 m out and eases down to the
    // finish. Poses extracted headless from the routed road; named by the owner 2026-10-26.
    id: 'ranger-descent-2',
    name: 'descent 2',
    blurb: '0.9 mi, 360 ft down into the hollow and out, five gates',
    seed: '477662008',
    gateHalfWidth: 7,
    spawn:  { x:  -517.58, z:   605.99, heading:  1.3878 },
    start:  { x:  -529.43, z:   604.33, heading:  1.5859 },
    gates: [
      { x:  -703.76, z:   746.44, heading:  1.3136 },
      { x:  -884.82, z:   569.00, heading:  0.5712 },   // BUG-258 B2 re-extract (was -879.95, 565.84: 5.8 m)
      { x:  -956.58, z:   320.65, heading:  0.1983 },   // BUG-258 B2 re-extract (was -952.83, 319.95: 3.8 m)
      { x: -1144.93, z:   234.01, heading:  1.1177 },
      { x: -1371.94, z:   139.46, heading:  0.8483 },
    ],
    finish: { x: -1625.49, z:    34.71, heading:  1.4469 },   // BUG-326 re-extract: its T moved 39 m (DEC-688); 11.6 m short of it as before (was -1609.35, 63.98)
  },
  {
    // FEAT-347 (owner 2026-12-01, capture autos-capture-1796118172100.json: "from the auto shop to this capture, headed
    // south"; extended 2026-12-02: "started at the farm ended at the tackle shop and drive it clockwise"). Story mode's
    // west farm (-180.5, -252.7) -> the north auto shop (78.5, -639.1) -> the capture mark (457.6, 50.8) -> the tackle
    // shop (224.1, 130.9): clockwise on the map, north up. A trial runs in free roam, which has no POIs, so only the
    // road is there. 1722 m: 544 farm to shop, 916 shop to mark (a -20 % pitch, a 3-way junction at 869 m on the route),
    // 262 mark to tackle shop. Poses extracted headless from the routed road.
    id: 'farm-to-tackle-run',
    name: 'the farm to tackle run',
    blurb: '1.1 mi from the farm past the auto shop to the tackle shop, 8 gates',
    seed: '3536081374',
    gateHalfWidth: 7,
    spawn:  { x: -194.10, z: -254.43, heading: -0.1244 },
    start:  { x: -192.87, z: -264.33, heading: -0.1244 },
    gates: [
      { x: -140.18, z: -514.82, heading: -0.4825 },   // on the climb from the farm
      { x:  246.37, z: -454.23, heading: -2.3562 },   // foot of the -20 % pitch
      { x:  325.68, z: -391.88, heading: -2.3104 },   // just past the junction
      { x:  464.32, z: -294.29, heading: -2.1588 },   // into the long right-hander
      { x:  530.97, z: -147.18, heading:  3.1397 },   // out of the dip
      { x:  483.39, z:  -18.49, heading:  2.5536 },   // before the closing flick
      { x:  460.78, z:   55.20, heading:  2.1899 },   // the capture mark, on the centerline
      { x:  347.83, z:  136.59, heading:  1.7805 },   // the run in to the tackle shop
    ],
    finish: { x:  229.92, z:  120.28, heading:  1.0549 },   // the tackle shop's frontage
  },
  {
    // FEAT-381 (owner 2026-12-09, capture aaed4123-autos-capture-1796805208089.json: "start the run at the top of the hill. It
    // should be a long downhill left-hand corner"; DEC-670: "End at the valley: 1.8 km, 156 m of drop, the tight left in the
    // middle"). The FINAL MISSION's boss road (FEAT-326), which free roam never builds, so `storyRoads` builds it from the seed
    // (main.js _holdStoryRoads: the story region + buildBossWorld, roads only). Crest (S 472 from the camp, y 186) to the
    // valley (y 30): 1760 m on one boss run, the tight left (R 42 m) at 1050 m. Poses extracted headless from the boss road.
    storyRoads: true,
    id: 'crest-to-valley',   // owner 2026-12-10 (card feat381-name); the board key, permanent from here
    name: 'crest to valley',
    blurb: '1.1 mi downhill, 510 ft of drop, a tight left in the middle, six gates',
    seed: '2549792254',
    gateHalfWidth: 7,
    spawn:  { x: -2361.04, z: 4446.33, heading:  1.9732 },
    start:  { x: -2368.30, z: 4449.68, heading:  2.0132 },   // the crest
    gates: [
      { x: -2635.19, z: 4549.87, heading:  1.0568 },
      { x: -2922.00, z: 4475.82, heading:  1.2158 },
      { x: -3190.93, z: 4351.85, heading:  1.4464 },
      { x: -3333.29, z: 4354.15, heading:  2.4175 },   // the tight left, R 42 m
      { x: -3332.92, z: 4600.21, heading: -2.7359 },
      { x: -3168.52, z: 4835.44, heading:  2.6412 },
    ],
    finish: { x: -3154.88, z: 4964.69, heading: -2.4032 },   // the valley floor
  },
  {
    // FEAT-363 (owner 2026-12-04) put this circuit on seed 3536081374: a 338 m loop round (1324, -570) through two Ts 32 m
    // apart. DEC-688's router fix no longer builds those Ts (the shortest loop there is now 3.4 km), and DEC-693 re-seats it.
    // Lane b326's census (wip/b326/loop-census.mjs, 80 random seeds, the network round (0, 0)) found no loop under 1.6 km;
    // the shortest, here: 1899 m round, five graph edges, five 3-way junctions, 105 m of climb a lap, ~100 m of tunnel,
    // two stream crossings on the west side. Forward runs clockwise on the map. The line sits on the south side, 80 m from
    // the nearest junction, and every point of the loop lies within 480 m of it: the GPS plans inside the network band
    // round the spawn (640 m less the 100 m margin, mission.js _planRegion), so a line on the loop's far side left gates
    // past the band and their legs did not plan. The gates are about a fifth of a lap apart, each >= 40 m off a junction
    // and out of the tunnel. Poses extracted headless from the routed road (wip/b326/loop.mjs 731 469 831439433).
    kind: 'circuit',
    id: 'hillside-short-circuit',   // DEC-645 (owner 2026-12-06): renamed before landing; permanent from here (the board key)
    name: 'hillside short circuit',
    blurb: '1.2 mi round, 345 ft of climb a lap, 3, 5 or 7 laps, either way round',
    seed: '831439433',
    gateHalfWidth: 7,
    spawn:        { x: 639.04, z: 678.25, heading:  1.5708 },   // 12 m behind the line, clockwise
    spawnReverse: { x: 615.04, z: 678.25, heading: -1.5708 },   // 12 m behind the line, anticlockwise
    gates: [
      { x: 627.04, z: 678.25, heading:  1.5708 },   // the start/finish line, the south side
      { x: 464.95, z: 424.00, heading: -0.1911 },   // the west side
      { x: 663.53, z: 318.03, heading: -2.3562 },   // the north side
      { x: 911.83, z: 470.57, heading: -2.0458 },   // the east side
      { x: 988.95, z: 735.00, heading:  1.9192 },   // the south-east corner, back towards the line
    ],
  },
  {
    // FEAT-62's drafted first scenario, the paper route (FEAT-61) on the owner's seed-90 world. Owner 2026-11-06:
    // start at Larry's, a briefing on the paper controls only, every rung of the ladder open, story par. The board
    // keeps one list per rung (`paper-90:<customers>`).
    kind: 'paper',
    id: 'paper-90',
    name: 'the paper route',
    blurb: 'Larry\'s papers: 4, 9, 12 or 15 customers against story par',
    seed: '90',
  },
]
