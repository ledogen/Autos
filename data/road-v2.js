// data/road-v2.js — FEAT-68 corridor router (v2) price list.
// The router buys elevation with MONEY, never with length, so every entry is a price expressed in
// METRES OF FLAT ROAD (cRoadM = 1 is the numéraire: "a metre of bore costs the same as N metres of
// road"). This replaced v1's ~15 interacting abstract weights with ~5 physically-meaningful ones.
//
// The game reads it as RANGER_PARAMS.roadV2 (data/ranger.js holds THIS object, not a copy), rather
// than as a module constant in corridor-router.js, for two reasons: the debug sliders bind the same
// object every other road knob binds (so a live edit is never aliased away by a hot-module reload
// swapping the algorithm module underneath the panel), and RoadSystem hands this object to each
// route job — which is what makes a Worker, a separate module instance, price exactly what the main
// thread prices. It has its own module so road.js can default to it (a headless RoadSystem built
// without roadV2) without importing the vehicle file, which would put every road gate under every
// vehicle-tune edit. QUAL-37: it replaced corridor-router.js V2_COSTS, a second copy of 17 of these.
export const ROAD_V2 = {
  cRoadM: 1.0,      // on-grade road, per m — the unit everything else is quoted in
  // Grade discomfort: cost/m factor is 1 + wGrade·g². Climbing H m at grade g costs about
  // H·(1/g + wGrade·g), minimised at g* = 1/√wGrade — so this sets the grade the router WANTS to
  // climb at. 40 put g* at 16% and the solver just took steep straights (owner: "no switchbacks");
  // 120 puts g* near 9%, forest-road grade, so length wins against sustained steepness.
  // Owner review 2026-08-20: 120 → 180 alongside cTurn 30 → 55 — "this forces a little more
  // turning without it being free and everywhere". g* = 1/√180 ≈ 7.5%.
  wGrade: 180,
  cCutM: 0.15,      // cut, per m of length per m of depth (linear haul term)
  // Quadratic cut term (owner 2026-08-18: "no visual difference in the mountaintop above a tunnel —
  // just carve a clean hole"): real cuttings go superlinear past ~8 m (rock walls, stabilisation),
  // and without it the solver trenched to the 20 m class boundary before conceding a portal
  // (measured: ~60 m × 19 m exit trench on the canonical bore).
  // Cut ≈ bore at ~9 m. The solver can't act on that (a bore only exists past cutMax), so
  // extendBorePortals slides each existing bore's portals out to where it holds.
  cCut2: 0.12,
  cFillM: 0.12,     // fill, per m of length per m of height
  cBoreM: 12.0,     // bore, per m (owner 2026-08-18: "too happy to tunnel" — raised 8 → 12)
  cPortal: 250,     // fixed, per bore portal (also raised — kills pop-through mini-bores)
  // Direction-change cost, per RADIAN — the hairpin dial. The corridor search is heading-free, so
  // without this a ladder of twenty micro-zigzags prices identically to two long traverses and the
  // search has no reason to prefer the buildable shape (v1's roadWTurn lesson as a physical knob).
  // Measured on the eval trio: 15 → 20/38/32 hairpins, 30 → 17/21/24, 60 → 17/15/11, with grade
  // compliance identical at all three — it trades hairpin density against sweep, nothing else.
  // Owner review 2026-08-21 (set from the live sliders): 55 -> 45. Evaluated greedily against the
  // parent step's direction, not part of the search state: exact turn accounting would 8× the state
  // space for a tie-shaping term.
  cTurn: 45,
  // Owner review 2026-09-07: 20 -> 25. Short bores were NOT price-sensitive — a 20 m bore under
  // 30 m of rock survived cPortal 1000 — because above cutMax there is no cut state to buy, so the
  // router was not choosing a tunnel over a cutting, it had no cutting to choose. 25 gives the
  // 25-30 m pinches an open-cutting answer instead of a portal pair as long as they are tall.
  // Rock over the tube crown at a portal: a portal needs deck ≥ tunnelBoreRadius + portalCover
  // below ground (extendBorePortals). BUG-81 item 4 (owner, 2026-11-01: "burying the portal deeper
  // in the wall like an actual road tunnel"): 2 → 6. At 2 the portal sat at the ~9 m cut = bore
  // crossover and 6 of 44 portals (4 seed windows) had the arch out of the hill, 29 under 2 m of
  // rock across its width; at 6 every portal has ≥ 2 m of real rock across the whole arch (the one
  // exception is BUG-77's mislocated span). Bores 5 % shorter, approach cuts ~4 m deeper; the deck,
  // the routes and par are untouched — the pass only re-classes stations.
  portalCover: 6,
  cutMax: 25,       // m below ground where a cut becomes a BORE — a 12–25 m trench is an open rock
                    // cutting at road grade cap, not a tunnel; at 12 the bore's 18% cap
                    // rate-limited legitimate cliff descents through deep-cut pockets (seed 67,
                    // a 31.7 %-mean drop)
  // QUAL-27: the fill CEILING — above it there is no buildable state and the price is Infinity, so
  // the corridor must find another way. Bridges were de-scoped by the owner 2026-08-18 (real forest
  // bridges are short, same-elevation water crossings, not grade machines, and valley-spanning
  // decks raise "why is there no road down there"); their machinery is now deleted rather than
  // parked. The way back is a post-router conversion of stream/water crossings only.
  fillMax: 8,       // m above ground beyond which a deck is unbuildable
  // Vertical corner-rounding window in METRES (0 = off). The solved profile is defined at ~10 m
  // stations and lerped onto the 4 m polyline, so grade is constant within a station and changes
  // INSTANTANEOUSLY at each one — a corner every 10 m, which reads as a periodic tick through the
  // suspension however small the grade step (owner 2026-08-20: "lots of tiny microcrests and
  // troughs"). This low-passes the shipped samples so each corner becomes a short vertical curve.
  //
  // MEASURED, and the curve is not monotone — more is NOT smoother. Vertical jolt (v²·dg/ds at
  // 20 m/s, p99 over seeds 20/11): 0 m → 0.51/0.46 g · 15 m → 0.24/0.24 g · 30 m → 0.48/0.45 g.
  // Past ~2 stations the ±0.25 m displacement bound starts clipping, and clipping puts corners
  // back. 15 m ≈ 1.5 stations is the floor of that curve, which is why the slider stops at 25.
  // Crest airtime survives (strongest crest 0.31 → 0.25 g) because a real crest spans many
  // stations; the bound is half the solver's own elevation quantum, so the shipped road never
  // departs from the priced one by more than the solver could resolve in the first place.
  vSmoothM: 15,
  // FEAT-81 (owner 2026-09-08): CREST RATE keyed to the corner speed par allows there. At the
  // design speed v (par's curvature envelope with its accel/brake passes, capped at the 28 m/s
  // flat terminal speed) a crest must keep crestHold·g on the wheels — R_crest ≥ v²/(g·crestHold)
  // — and a sag may add at most sagLoad·g. 0.5 means: at par you keep half your weight; at 1.41×
  // par you are weightless; beyond that you fly. At 28 m/s that is R ≥ 160 m; at a 15 m/s
  // corner, 46 m. Applied as a re-priced post-pass on the solved profile (corridor-router.js
  // roundCrests). 0 = off = the old "crest airtime is a feature" behaviour.
  crestHold: 0.5,
  sagLoad: 1.0,
  onTol: 0.75,      // m — |deck − ground| within this counts as on-grade
  // Owner review 2026-08-21 (set from the live sliders): 0.35 -> 0.24. The ladder's relief rung
  // then solves refusals at min(0.38, 0.27), and the ceiling rung still guards the 0.38 contract.
  gMaxRoad: 0.24,   // hard vocabulary cap for surface states (the sustained ceiling is 0.40)
  gMaxBore: 0.18,   // bores are gentler by construction (FEAT-40 lineage)
  // BUG-56 C (owner, 2026-08-27): the ladder's CEILING rung = gMaxRoad + gradeTol, so it tracks
  // the cap rather than being a second free-floating number (0.14 keeps the historical 38 %).
  // Lenient on purpose — a grade failure is cheaper than a connectivity violation, and a road
  // solved at the ceiling is legal by fiat. Beyond it the edge is RE-ROUTED, then CONDEMNED.
  gradeTol: 0.14,
  // BUG-53 merge (phase 2, owner ruling 2026-08-22): "evaluate where these come within some
  // proximity of one another, then merge and share one run until they diverge again or hit a
  // node". Two runs leaving the same node CONFLICT while their centres are within mergeProxM;
  // the loser adopts the winner's course from the node out to the last conflict, then tapers
  // back onto its own. 18 m is the shared-earthworks distance — halfWidth 5 + shoulder 2.5 each
  // side + 3 m carve extra — i.e. the separation below which the two roads write their cut/fill
  // stencils into the same terrain vertices. Owner-set 2026-08-22.
  mergeProxM: 18,
  sibConeDeg: 25,        // R5: demoted-rung departure within this cone of a sibling's bearing pays extra
  wSibDepart: 3,         // R5: the surcharge, cost per metre while inside the cone near the node
  sibReachM: 120,        // R5: how far from the node the surcharge reaches
  mergePinDeclineMaxM: 80,   // R6: a pinned loser declines its merge when overlap is under this and crossing-free
  // A merged pair may swing apart and come back — that FLARE is a bulge in one road, not two
  // roads going different places, so the merge bridges it and the bulge disappears. Both bounds
  // are measured off the owner's seed-3 captures, whose flares run 35 m (1598/5875), 44 m
  // (-105/2418) and 49 m (1044/7423, which also crosses itself inside its flare — the reason no
  // separate crossing rule is needed: two polylines that meet are already in conflict). Wider or
  // longer than these and the legs are genuinely going somewhere different: the merge stops at
  // the first divergence and the flare is counted.
  mergeFlareM: 60,   // m — widest the pair may swing apart inside a merge
  mergeGapM: 200,    // m — longest flare the merge may bridge, measured along the run
  // MID-SPAN merges (legs that part at the node and only run together far out). ON since
  // BUG-55 phase 3.
  mergeMidSpan: true,
  // BUG-57: the SHOVE rung's post-deflection separation floor. A nick-crossed pair (a leg
  // that pokes across a partner and comes back) keeps BOTH connections: the longer member
  // registers deflected laterally until the pair stays this far apart over the contact —
  // above the census's 9 m tear floor, below mergeProxM. Deflection declines (fold floor,
  // transit, >30 m) fall through to the delete rung.
  // clearEdgeM (FEAT-77, owner ruling 2026-09-07): two adjacent roads keep at least this much
  // DAYLIGHT between their pavement edges, AND neither road's earthwork may reach the other. The
  // taper is not a knob of its own — it is the carve's own apron (roadFillSlope / roadCutSlope,
  // capped at carveHalfWidth + roadMaxEmbankmentToe), read from the same params the carve reads,
  // so the rule and the earthwork can never disagree (RoadSystem._v2ClearReq). A pair inside the
  // rule is a CONFLICT, and conflicts resolve through the merge planner into a T. Photo site:
  // seed 1517161527 near (-162,-458), two legs 21 m apart with 14 m of height between them.
  clearEdgeM: 12,
  // clearThroatM: inside this distance of a node the two roads SHARE, the clearance rule is not
  // owed — they leave one pad, the deck hold and the junction plane own that ground, and two legs
  // at 60° are inside 22 m of each other for the first 22 m out by geometry. There the planner
  // keeps its old proximity (mergeProxM).
  clearThroatM: 30,
  // wClear (FEAT-77): the router's surcharge, in metres of road, on each metre driven inside another
  // road's clearance, graded × (1 − distance / owed clearance). A cost, never a gate (corridorSearch).
  wClear: 12,
  // refitRadiusFloorM (BUG-274, seed 6 (6325, −1003)): the BUG-274 re-search (corridor-router.js, `occupied.refit`)
  // refuses a line whose minimum radius is tighter than the original's (DEC-576). Set, a re-search may tighten it
  // down to this floor instead. Measured: the seed-6 loser's re-search clears the rule at 26.8 m against the
  // original's 29.8 m and is refused only by that bar; the median route's minimum radius is ~30 m and a quarter of
  // routes ship a 12 m hairpin. null = off (the strict bar; worlds identical to DEC-576). Candidate: 15, the
  // roadMinTurnRadius floor the carve and junction band already use. Turning it on is an owner call.
  refitRadiusFloorM: null,
  shoveClearM: 12,
  // BUG-55 pair census: an edge is a CANDIDATE conflict partner of a registering edge when its
  // node-to-node CHORD comes within this of the registering edge's ROUTE polyline. Chord-to-
  // chord was measured useless (blue-noise keeps chords >= 407 m apart while routes wander up
  // to 657 m off their chords and land 0.3 m from each other — the seed-6 (3328,-27) tear);
  // chord-to-ROUTE catches a conflict whenever the partner's own wander is under this bound,
  // measured 0-4 fresh partner routes per window at 300. A pair BOTH of whose members wander
  // beyond this is blind to the census — identically so in every window (the test is a pure fn
  // of one route + one chord), so it is a counted coverage bound, never a tear risk.
  // overlap-census reports each real conflict's best-direction chord-to-route distance so this
  // stays measurably above the max.
  censusChordM: 300,
}
