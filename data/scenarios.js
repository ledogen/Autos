// data/scenarios.js — FEAT-62: authored scenarios, data only (the data/dialogue.js pattern).
//
// A scenario is a pinned world, a pinned start, a line of gates and a finish. THE SEED IS THE WHOLE
// WORLD (FEAT-62, measured by test/world-determinism.mjs): roads, terrain and props are pure
// functions of it, so the poses below are plain world coordinates and need no stored centre.
//
// The poses were extracted from the REAL routed road headless (seed + current params), not eyeballed:
// each is a centreline point with the road's forward tangent as `heading` (the body convention —
// forward is (-sin h, 0, -cos h), the same one _seatOnGroundPlane and resolveSpawn use).
// test/scenario-route.mjs re-checks that every pose still sits on the road centreline and faces down
// it, so a router/param change that moves the road fails the gate instead of silently leaving the
// gates standing in a field. If it fails, re-extract the poses; do not loosen the gate.
//
// Fields:
//   kind              — 'trial' (default: the gates below) or 'paper' (the paper route at Larry's: no poses,
//                       the world's own POIs place it; main.js _startPaperScenario)
//   id, name, blurb   — menu text; id is also the leaderboard key, so never rename a shipped one
//   seed              — world seed STRING, exactly what the seed prompt would take
//   spawn             — truck pose at load / restart {x, z, heading}
//   start             — the white start columns (decoration: the clock starts on the countdown's GO)
//   gates             — cyan checkpoints, crossed in any order; all are required for a valid time
//   finish            — the red finish columns; crossing them ends the run
//   gateHalfWidth     — m from the centreline to each column (road half-width 5 + most of the 2.5 m
//                       shoulder). The crossing test is gateHalfWidth + GATE_SLACK_M (src/scenario.js).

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
    finish: { x: -1609.35, z:    63.98, heading:  2.0154 },
  },
  {
    // FEAT-347 (owner 2026-12-01, capture autos-capture-1796118172100.json: "from the auto shop to this capture,
    // headed south from the auto shop just to the north"). Starts on the road at the north auto shop's frontage
    // (story mode's shop at 78.5, -639.1; a trial runs in free roam, which has no POIs, so only the road is there)
    // and ends at the mark. 916 m, 80 m of drop (6 m of climb), a −20 % pitch at 200–260 m, a 3-way junction
    // at 325 m (gate 2 shows the way), and a tight right-hander 20 m before the finish. Poses extracted headless.
    id: 'auto-shop-run',
    name: 'the shop run',
    blurb: '0.6 mi south from the auto shop, 260 ft of drop, five gates',
    seed: '3536081374',
    gateHalfWidth: 7,
    spawn:  { x:   70.23, z: -630.29, heading: -2.2992 },
    start:  { x:   77.31, z: -623.29, heading: -2.3562 },
    gates: [
      { x:  246.37, z: -454.23, heading: -2.3562 },   // foot of the −20 % pitch
      { x:  325.68, z: -391.88, heading: -2.3104 },   // just past the junction
      { x:  464.32, z: -294.29, heading: -2.1588 },   // into the long right-hander
      { x:  530.97, z: -147.18, heading:  3.1397 },   // out of the dip
      { x:  483.39, z:  -18.49, heading:  2.5536 },   // before the closing flick
    ],
    finish: { x:  460.78, z:   55.20, heading:  2.1899 },   // the capture mark, on the centreline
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
