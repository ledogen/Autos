// ── FEAT-46: Story-mode points of interest on lay-by pads ──────────────────────────────────
//
// POIs are the "walk up and get a job" interaction (FEAT-43 slice 1) — an orange placeholder cube
// standing on its own flattened pull-off beside the road, dispersed along the network.
//
// THE DETERMINISM RULE THIS MODULE EXISTS TO HONOR (owner, 2026-07-28): POIs must not influence
// routing. The same seed opened in free roam and in story mode must produce identical centerlines,
// identical road surface and identical par — you just don't see the pads in free roam. So:
//   • Placement runs strictly DOWNSTREAM of routing. It reads the already-routed network
//     (networkGraph + edgeParData) and writes nothing back. Nothing here reaches RANGER_PARAMS,
//     the abstract graph or the router cost model.
//   • The pad carve (RoadSystem._poiPadCarve) is gated to zero authority inside the road's own
//     cross-section, so the ribbon the truck drives is bit-identical with or without a pad beside it.
//   • Free roam never calls build(), so it never sets a pad and pays nothing.
//
// Placement is keyed off the ABSTRACT GRAPH EDGE (the two site ids), never the streamed runKey:
// post-BUG-25 the window-bounded crossing cull can flip whole edges on a re-stream, so a
// runKey-derived roll would not be window-invariant. Site ids are `[cellX, cellZ, index]` triples —
// a pure function of (seed, params), stable from any stream center.
//
// DESIGN.md "Where missions and POIs live" [RATIFIED 2026-07-20]: a POI is an arbitrary
// (edge, arcS) point, NEVER snapped to a graph node. Nodes are a routing artifact ~640 m apart and
// mostly junctions; a place is no likelier at a T than halfway down a road.

import { PROP_MODELS, modelsTagged } from '../data/prop-models.js'   // FEAT-59/60: authored collision metadata
import { REGION_MARGIN, buildGraphAdj, graphDijkstra, edgeLeaves, MissionSystem } from './mission.js'   // FEAT-61: the wall a customer must sit inside; FEAT-103: the camp's road; BUG-128: a road that leaves it; FEAT-292: the planner that measures the requisition
import { requisitionTotal } from './requisition.js'   // FEAT-292 (DEC-424): the requisition's loaded total, as the board plans it
import { houseRungs, roadDistFromLarry, idKey } from './paper-route.js'   // FEAT-61: the ladder placement serves, in road meters
import { SOURCES } from '../data/offers.js'           // FEAT-67: which types post offers (→ `jobs`)
import { hash32, mulberry32 } from './seed.js'        // per-edge / per-POI PRNG keys (byte-stable)
import { padSd, driveAt, PAD_RIM_HOLD } from './road-carve.js'   // FEAT-71: the pad's own shape, for the yard clip; FEAT-295: a house pad's gap
import { RANGER_PARAMS } from '../data/ranger.js'      // FEAT-318: the truck's real length and width size the shoulder strip

/** Tunables. Geometry + siting only — none of this may ever enter RANGER_PARAMS. */
export const POI_PARAMS = {
    poiCandidates:    6,      // arcS candidates tried per carrying edge, PER PAD KIND
    // FEAT-105: every candidate that passes is kept if it is at least this far along the edge from
    // the last one kept, so a long edge can offer several pads (it used to stop at the first). The
    // owner asked for "what we need + margin", not a flood: a full 20 m scan was measured at
    // 145–188 pads and 6–8 s per build against today's 41–54 and 0.9 s, so the tries stay random
    // and few. The margin that was actually missing is farm-size pads, which get tries of their own.
    poiPadSpacing:    250,    // m — owner, 2026-10-08: the closest two POIs may sit on one road
    // FEAT-60 SITING KNOBS. These bound the roster's *preferences*, never its count — see the
    // relax-the-distance-not-the-count rule on POI_ROSTER.
    poiNearSpawnR:    1000,   // m — 'nearSpawn' slots (mom's, Larry's) want to be inside this
    poiNearSpawnStep: 500,    // m — how far the near-spawn radius grows per relax step
    poiStationMinSep: 2000,   // m — anti-clustering floor between the two members of a 'coverage'
                              // pair. NOT the coverage guarantee itself (that is the objective
                              // below) — just a stop on both stations landing on the same corner.
                              // Owner asked for 3500 (2026-08-05); measured down to 2000 because a
                              // 2500 m region only ever offers ~4.7 km of spread and 3500 forced
                              // both stations onto opposite rims, leaving spawn in a station-free
                              // band. See the coverage note on _pickCoverage.
    poiPumpMinSep:    1000,   // m — FEAT-50: the same anti-clustering floor for the FOUR gas pumps.
                              // Four in a ~3 km region cannot each keep 2 km apart; 1 km still stops
                              // two pumps sharing a junction.
    poiPadHalfLen:    7.0,    // m — half length of the lay-by, along the road
    poiPadHalfWid:    4.0,    // m — half width, across the road
    poiPadGap:        0.6,    // m — gap from the shoulder edge to the pad's near side
    // FEAT-302 (DEC-440, owner 2026-11-19): "move the pad back a little bit, increase its size a little bit, and then
    // actually build a driveway". The SET-BACK moves every lay-by pad (each kind) this much further from the road, past
    // poiPadGap. The GROWTH adds to every kind's full length (along the road) and depth (across it). The pad's height is
    // then free within ± poiDriveGrade × set-back of the road's shoulder edge, so the bench sits where the ground is
    // instead of at the road's height; the DRIVEWAY (road-carve.js driveAt) ramps between the two. Set B, the owner's 3 m
    // (DEC-517). BUG-315 (DEC-673): the set-back is a siting OPTION at every candidate site, found by a local SEARCH
    // (PoiSystem._siteAt): set-back poiPadSetback..poiPadSetbackMax, a slide of 0 / ± poiPadSlide along the road, the pad
    // angled 0 / ± half / ± poiPadYawMax off square. A site where only a set-back fits joins the pool.
    poiPadSetback:    3.0,    // m — the shortest set-back the search tries (0: no set-back, every pad a lay-by)
    poiPadSetbackMax: 8.0,    // m — the longest (four steps, evenly spaced)
    poiPadSlide:      4.0,    // m — the slide along the road either way
    poiPadYawMax:     30,     // deg — the most a pad is angled off square to its road
    // The road grade at or under which a gas station or general store keeps its lay-by (owner 2026-12-09: lay-bys are
    // fine for those when the road is flat and level), measured over the pad's length at the shoulder edge.
    poiLaybyFlatGrade: 0.035,
    poiPadGrowLen:    2.0,    // m added to every pad kind's length
    poiPadGrowWid:    1.0,    // m added to every pad kind's depth
    poiDriveGrade:    0.15,   // the steepest the driveway may climb or fall (15 %, 8.5°)
    poiDriveW:        4.0,    // m — a driveway's width, unless the POI's parking spots or pumps span more of the road
    poiDriveFlare:    2.0,    // m — the mouth widens this much each side at the road, like a junction's fillet (owner 2026-11-24)
    poiRampGrade:     0.15,   // a residence's ramp may climb or fall this steeply at most (smoothstep's peak), else the middle mouth
    poiDriveRunW:     3.0,    // m — a residence's parallel driveway: its depth along the pad's front edge (DEC-498)
    poiSetbackMaxCutFill: 4.0, // m — the earthwork cap (poiMaxCutFill) a SET-BACK pad is held to; past it the site keeps today's lay-by (DEC-675: 3 → 4 m)
    // FEAT-71: corner radius of the carved pad (src/road-carve.js padSd). It was a stadium — round
    // ends of radius poiPadHalfWid — which left no room behind a 12 m trailer's corners, so a
    // building could only stand dead center with its yard split front and back. Square-ish corners
    // let a model's `seat` push it against the back edge and give the road side a real yard (owner,
    // 2026-10-07). Free in pads: _footprint has always tested the full rectangle. Deepening the pad
    // instead was measured and refused: 10 m deep cost ~35% of viable pads and 5 of 8 census seeds
    // their full roster; 9 m still left 2 short.
    poiPadCornerR:    1.5,    // m
    // EARTHWORK CAP — the "flat open ground" test, and the most consequential number here.
    // Measured against the ROAD-CARVED surface, not raw terrain: raw would charge the pad for the
    // road's own cut/fill (median 10 m of it on seed 6 — the road can sit deep in a bench), which
    // is not the pad's scar and rejected essentially everything. Against the carved surface the
    // best-of-two-sides distribution on seed 6 runs p25 2.7 m / p50 3.5 m, so 3.0 admits roughly a
    // third of candidates — a couple of meters of bench, which is what a real forest-service
    // pullout looks like, and far short of a gouge.
    poiMaxCutFill:    3.0,    // m
    // Reject a lay-by hung off a superelevated sweeper (it reads wrong and drains into the road).
    // Seed-6 cross-slope runs p50 0.067 / p75 0.142, so 0.12 (≈7°) keeps the obviously-banked
    // corners out without rejecting the ordinary crowned straight.
    poiMaxCrossSlope: 0.12,
    poiEndClearM:     55,     // m — keep clear of both edge ends (junction pads live there)
    poiCubeSize:      1.6,    // m — the placeholder marker cube's edge length

    // ── FEAT-61: newspaper customers ────────────────────────────────────────────────────────
    // A CUSTOMER IS NOT A LAY-BY. You never park at one, never open an offer, never interact —
    // you throw at it from the road. So a house takes none of the pad machinery above: no bench,
    // no earthwork, no entry in setPoiPads, and therefore ZERO contact with the carve or with
    // FEAT-46's routing-determinism guarantee. That is the main reason this shape was chosen.
    //
    // It is also the only shape that fits. Measured on seed 6: 43 viable PADS region-wide but
    // only 8 inside 1 km, two of which the roster spends on mom and Larry. Fifteen house pads in
    // a 1 km ring is geometrically impossible; fifteen roadside targets is easy, because an edge
    // is ~640 m long and can carry several.
    // THE COUNT AND THE DISTANCE BOTH COME FROM THE LADDER — PAPER_PARAMS.tiers and .tierRoadM,
    // read through houseRungs(). There is no poiHouseCount and no poiHouseR: a single count in a
    // single radius cannot serve a ladder, so buildHouses() fills the pool band by band, innermost
    // first, in ROAD meters from Larry's door (owner, 2026-10-15 — this replaced straight-line
    // rings round the region center, which left Larry on the first ring's edge).
    //
    // COUNT IS HARD, DISTANCE RELAXES — but only as far as it must: a band too sparse to fill its
    // quota borrows the nearest-by-road sites just past its edge, never past the outer band (owner,
    // 2026-10-15; the 2026-08-11 rings were hard, and on a sparse seed left rung one a one-stop
    // route). The outer band and the region wall clamp everything, because past them there is no
    // route — or none inside the ~14 km driving budget.
    poiHouseSpacing:  15,     // m of arc between CANDIDATE sites on one edge. This is how often the
                              // walk LOOKS, not how far apart houses end up — poiHouseMinSep below
                              // owns that, and conflating the two is what starved this pool.
                              // Measured 2026-08-07 at the live 2500 m region radius: at 90 m the
                              // region yielded 6 / 11 / 4 viable customers on seeds 6 / 11 / 42 and
                              // the count could never be met; at 30 m all three place 15 — but only
                              // by letting the ring grow to ~1.7 km. Re-measured 2026-08-11 against
                              // the HARD rings: the FIRST rung's kilometer holds only 5 / 7 / 9 at
                              // 30 m and 9-15 at 15 m, and the first rung is the one that starves.
                              // The step halved because the rings stopped relaxing — the same
                              // supply now has to come out of a third the area. ~230 ms per region,
                              // up from ~110. The reject battery is severe — a target circle needs
                              // naturally flat ground, because unlike a lay-by pad nothing carves it
                              // — so the pool has to be sampled finely to find the flat spots that
                              // do exist. Paid once per region, behind the loading screen, against
                              // a ~15 s cold load.
    poiHouseMinSep:   10,     // m — min spacing between CHOSEN customers, and THE knob that decides
                              // whether a street reads as rural neighbors or as a terrace. Relaxes
                              // (halves) only if the network cannot supply the count at this spacing.
                              // 80 → 10 (owner, 2026-08-11): with hard rings the separation is what
                              // has to give, and 10 m is the owner's floor. In practice it is rarely
                              // reached — the reject battery scatters the viable sites far more
                              // widely than this — so it reads as a backstop, not as a terrace.
    poiHouseLat:      13,     // m from centerline to the target center. Past the shoulder edge
                              // (7.5) by more than the target radius, so the circle never overlaps
                              // road surface — a paper that lands on the tarmac must not score.
                              // Moved out with the radius below (12 → 13): at 12 a 5 m circle would
                              // have reached lat 7, back onto the shoulder, and that invariant is
                              // the reason the offset exists at all.
    poiHouseTargetR:  5,      // m — the delivery circle (owner: 3 → 5 on 2026-08-07)
    poiMailboxInset:  0.5,    // m — FEAT-275 (DEC-429): a residence's mailbox post stands on the shoulder, this far inside its outer edge
    // FEAT-295: a route stop's HOUSE (_routeHouse) stands on a pad like a residence's (DEC-429: "residence models with
    // pads"): the yard from poiPadGap past the shoulder to the house's back, flat at the shoulder's height. Measured
    // before the pad: natural ground under a 9 x 7 m footprint spreads 0.6-5.7 m, so 1 stop in 30 could take one.
    poiRouteHouseMargin: 0.5, // m round the collision boxes: the eaves and the steps, kept 0.5 m off every road's shoulder
    poiRouteHouseSideYard: 1.0, // m of pad past each gable end
    poiHouseMaxDrop:  1.5,    // m — max height spread across the target circle's rim. A circle
                              // draped over a cliff edge reads as broken, and you could not land a
                              // paper in it anyway. The light stand-in for the pad's earthwork cap.
    // FEAT-103 alpha: the expedition camp — see _campCrossings. Measured by test/camp-edge-census.mjs.
    poiCampBandM:     400,    // m of road before the wall cut the camp pad may sit in
    poiCampMinRunM:   300,    // m of road from the last junction to the cut: room for the connector
    poiCampBarrierGap: 4,     // m from the pad's far end to the barrier across the deck
    // FEAT-292 (DEC-424, owner 2026-11-18): the camp's crossing evens the requisition — see _evenRequisition.
    poiCampReqTargetM: 22000, // m — the requisition's loaded total the camp's crossing aims at
    poiCampReqBand:    0.15,  // the share of that target today's crossing may be off before the camp moves
    // FEAT-154: the barricade rows — the camp's and one at every road crossing of the planners' wall.
    poiStubRowM:       1.5,   // m back from a stub's end its barricade row stands (FEAT-392; a barricade is 1.15 m deep)
    poiRowBarricades:  3,     // barricades in a row, spread across the paved road (owner, 2026-10-29)
    poiRowNodeClearM:  20,    // m a crossing's row keeps from either end of its edge (a junction mouth)
    poiRowFitM:        0.04,  // m a barricade's footprint may miss its deck plane before the row moves (the gate allows 8 cm) [DEFAULT]
    poiRowSlideM:      20,    // m a row may move from its wall crossing to find that plane (FEAT-154, 2026-11-07) [DEFAULT]
    poiEdgeFadeM:      10,    // m past the planners' wall where the edge fade starts (owner, 2026-10-31)
    poiEdgeReturnM:    10,    // m inside the planners' wall: the edge fade's return spots (returnPoint)
}

/**
 * THE REGION-1 POI ROSTER (owner, ratified 2026-08-05).
 *
 * FEAT-46 shipped POIs as a per-edge coin flip: every marker was interchangeable and the region's
 * population was whatever the dice gave (10 on seed 6, unknown elsewhere). Story mode cannot be
 * built on that — "there is a gas station" has to be true on EVERY seed. So placement is now a
 * SELECTION, not a roll: gather every viable pad in the region, then fill this roster from the
 * pool. The pool is deep enough for it — seed 6 offers 46 viable pads over a 2500 m region.
 *
 * THE RULE WHEN A SEED CANNOT COMPLY (owner, 2026-08-05): **the count is hard, the distances
 * relax.** A region always gets its full roster; the siting radii widen in steps until a placement
 * exists. No seed ever ships without its fourth gas pump. The only thing that can shorten the
 * roster is a pool with fewer pads than slots, which the region radius makes impossible in play
 * (it happens in the small-window gates, and they assert the priority order instead).
 *
 * ORDER IS PRIORITY. Slots are filled top-down and each takes its pads out of the pool, so the
 * constrained sitings must come first — an 'any' slot that grabbed the last near-spawn pad would
 * push mom's house across the region. Do not reorder without re-reading that sentence.
 *
 * Sitings:
 *   'nearSpawn' — inside poiNearSpawnR of the region centre (which IS the spawn).
 *   'coverage'  — the set that minimizes the worst drive from any pad to its nearest member.
 *   'any'       — anywhere in the pool.
 *
 * `jobs` is WHETHER PARKING HERE OPENS AN OFFER, and it is DERIVED, not hand-set (FEAT-67): a
 * type posts offers iff it has a row in data/offers.js SOURCES (the mission board's source table).
 * Mom's house has none — she only receives — so she answers no offer's park trigger; she still has a parking spot
 * (FEAT-288, DEC-422), because parking in it knocks on her door (camp.js atMoms). A marker that wears a spot but answers
 * nothing is the same lie as a prompt drawn wider than its trigger, which this module already
 * refuses to tell; deriving the flag from the one table that decides who posts work is what makes
 * that impossible to get out of step.
 *
 * TAGS vs TYPE (FEAT-61, owner 2026-08-05). `type` is the roster slot — one identity, the thing
 * the POI IS. `tags` is everything it also PARTICIPATES IN, and a POI can carry several: mom's
 * house is a roster landmark AND a newspaper customer AND somewhere you can sleep, and no single
 * enum can say that. Systems ask by tag ("who receives papers", "where can I sleep") so a new
 * mechanic adds a tag instead of re-cutting the type list. Larry deliberately carries no
 * 'newsCustomer' — he is where the route STARTS, and delivering to the man who handed you the
 * papers is nonsense.
 */
export const POI_ROSTER = [
    // ── Fixtures (R1) ──────────────────────────────────────────────────────────────────────────
    // Exactly one of each per world, and both houses are a short drive from where you wake up.
    // `variant` pins the palette colour (BUG-43): mom's is the authored cyan, Larry's yellow.
    // Both are of the `residence` CLASS (Places and Missions, 2026-10-07) — that tag is what lets a
    // residence-bound delivery end at mom's — and each carries its own fixture tag besides.
    { type: 'momsHouse',    count: 1, model: 'trailerHomeA', siting: 'nearSpawn', variant: 0,
      tags: ['residence', 'mom', 'newsCustomer', 'sleepable'] },
    // Larry hands out the paper route (FEAT-61 Phase E2). He posts offers like any other source,
    // but the brake at his place opens the PaperRouteSystem rather than a point-to-point errand —
    // main.js branches on the type, because he is the only POI whose offer is a different mission.
    //
    // ASSET-32: his van stands outside (owner, 2026-10-29). `parked` is a vehicle on the pad, in the
    // MODEL's frame (withStanding). It fits the plain 14 x 8 lay-by, no bigger pad: the trailer is
    // seated 1.7 m back, which leaves a 3.65 m road-side strip, split by the door path (x 0.25..1.85)
    // into 7.15 m and 5.05 m. The van, parallel to the road, takes the long strip — nose to the pad's
    // -X end, open doors toward Larry's door (x -6.01..-0.31 bumper to doors), body 0.98 m off the
    // trailer wall and 1.03 m off the pad's road edge (z -4.68..-2.73). The short strip keeps the lawn
    // furniture and is where you park; the 10 m interaction radius covers the whole pad. On the pad,
    // not the bare ground beside it: the carve's bench is flat, the cut/fill bank past it is not.
    // BUG-124: `offEdgeOf` — never on mom's EDGE. Born for mom's casserole to Larry's (retired by FEAT-184, DEC-153); it
    // stays because dropping it would re-site Larry, and with him every seed's places — the tutorial seed's (DEC-149) too.
    { type: 'larrysHouse',  count: 1, model: 'trailerHomeA', siting: 'nearSpawn', variant: 1, offEdgeOf: 'momsHouse',
      tags: ['residence', 'larry'], parked: [{ key: 'uncleVan', x: -3.5, z: -3.7, yaw: Math.PI * 0.5 }] },

    // ── Required classes (10) ──────────────────────────────────────────────────────────────────
    // "Never too far from a station" — the reason the pump and auto-shop slots exist and the reason
    // they are sited by coverage rather than by a spacing rule. Gas and the auto shop are solved
    // INDEPENDENTLY: no constraint was ratified between them, and an auto shop sharing a corner with
    // a pump reads fine.
    //
    // FEAT-50 (owner, 2026-10-16): the PUMP and the STATION are two places. A gas pump is the lone
    // roadside island (ASSET-14) — no storefront, so it only sells fuel: plentiful, because the
    // player fills up often, and it posts nothing (no SOURCES row) and receives nothing
    // (NOT_A_DESTINATION). The gas station IS the convenience store — a general-store variant with
    // its own stock and missions, pump islands plus a storefront lot. ASSET-13 is its model, on a FARM
    // pad (it is 15.8 x 12.4 m — a lay-by cannot hold it). NAMED, not pooled: slotPadKind reads only
    // `slot.model`, so a pool would put it on a 14 x 8 lay-by. No farm pad in the region → the cube on
    // a lay-by (fallbackModel null, the general store's rule). The pump zones and the storefront park
    // box come off the model; the shop's stock waits on FEAT-121.
    { type: 'gasPump',      count: 4, modelPool: 'gasPump', siting: 'coverage', sepParam: 'poiPumpMinSep' },
    { type: 'gasStation',   count: 1, model: 'gasStation', fallbackModel: null, siting: 'any' },
    // FEAT-178: ASSET-82, the two-bay service station on a lay-by. Its PARK box is bay A's flush lift: the brake there
    // opens the service screen, and the screen's camera snaps to the model's `camera` corner (main.js).
    { type: 'autoShop',     count: 2, model: 'serviceStation', siting: 'coverage' },
    // ANY FOOD VENDOR (FEAT-67 ruling, 2026-09-26; opening.md amended): the player delivers
    // ready-made meals from it as an independent gig contractor, not as staff, so the opening's
    // "never work there again" still holds. Sited anywhere. ASSET-80, the burger joint, on a lay-by:
    // the opening's firing scene frames it (FEAT-147). BUG-330 (DEC-689): a story run starts in its lot, so it prefers a
    // road under 15 % within 50 m either way of its mouth, else under 20 %, else any (the count is hard): `mouthGrades`.
    { type: 'foodVendor',   count: 1, model: 'burgerJoint', siting: 'any', mouthGrades: [0.15, 0.20] },
    // ASSET-74: the country store, on the FARM pad (owner, 2026-10-08) — its paved lot of five
    // nose-in stalls fills the road side, and you park in a stall to be offered work (the model's
    // `park` box, not the round ring). No farm pad free: a lay-by and the placeholder cube, so the
    // roster is never short a store (fallbackModel null = the cube, same ruling).
    { type: 'generalStore', count: 1, model: 'generalStore', fallbackModel: null, siting: 'any' },
    // The type exists so the roster is whole; fishing and The Confluence stay deferred. Do not
    // build its systems off the back of this line. ASSET-84, the bait-and-tackle shack, on a lay-by.
    { type: 'tackleShop',   count: 1, model: 'tackleShop', siting: 'any' },
    // FEAT-88/91: the firewood yard — the region-1 haul yard. REGION 1 ONLY by design (FEAT-91
    // ruling 2): story mode has one region today, so there is nothing to window yet — the `regions`
    // field lands with region 2. It fits the standard 14 x 8 m lay-by pad (owner, 2026-10-04); the
    // sawmill and quarry will need a bigger pad, also deferred to FEAT-91.
    //
    // `drop` is the DROP ZONE (owner, 2026-10-05): a bed-sized rectangle on the ground, model-local
    // (+X along the road, -Z toward it — the marker's own frame), long axis along X. It replaces
    // the orange ring: park with your bed over it and the yard's offers open; accept and the load
    // drops one piece at a time at FIXED points over the rectangle, not over wherever your truck
    // is. Parking is the skill — a bed half off the zone catches half a load. On the firewood yard
    // it sits in the lane between the bundle row and the pile of splits (ASSET-36). Data, not a
    // model empty, so physics never waits on a fetch.
    { type: 'firewoodYard', count: 1, model: 'splittingYard', siting: 'any',
      drop: { x: -4.0, z: -1.2, halfX: 0.92, halfZ: 0.70 } },
    // The job site, an ordinary client sited anywhere (the boss on the region wall is FEAT-103's
    // expedition camp, its own type since 2026-10-24). ASSET-83, the construction site, on a lay-by:
    // you park in its `park` box, alongside the road in front of the slab.
    { type: 'workSite',     count: 1, model: 'constructionSite', siting: 'any' },

    // ── Additional classes (12) ────────────────────────────────────────────────────────────────
    // Job givers and receivers only, for now. They sit BELOW every required class on purpose: a
    // short pad pool takes its shortfall from here, never from a gas station.
    //
    // MODEL POOL, not one model (owner, 2026-08-15). `modelPool` names a data/prop-models.js TAG
    // and each residence draws from every asset carrying it, keyed to the pad's own identity so the
    // choice is a pure function of the seed. Widening the pool is therefore a one-line edit to the
    // registry — and the owner has ruled that widening it MAY reshuffle which marker wears what on
    // an existing seed. That is the license this design is built on; do not add a stability
    // guarantee here without re-reading that sentence.
    { type: 'residence',    count: 5, modelPool: 'residence', siting: 'any' },
    // Office, school and doctor each stand on their own model (ASSET-69/73/70, owner 2026-10-31).
    // A farm is a residence too (owner, 2026-10-07), so anything bound for a residence may end at one.
    // FEAT-105: the farm stands on the ASSET-66 barn, doors to the road, on its own 22 x 11.2 m farm
    // pad with a clutter yard beside it. A region with no spot for that pad falls back to a lay-by
    // and the broadside barn, no yard (owner, 2026-10-08). The farm composite (ASSET-65..67)
    // replaces the lone barn later.
    { type: 'farm',         count: 2, model: 'barn', fallbackModel: 'barnBroadside', siting: 'any',
      tags: ['residence'] },
    // FEAT-74 (owner, 2026-10-16): the third farm is the produce stall, its own farm POI on a lay-by —
    // the farmhouse is imagined just off the road. Same class, same jobs, no yard.
    { type: 'farm',         count: 1, model: 'produceStall', siting: 'any', tags: ['residence'] },
    { type: 'office',       count: 1, model: 'office', siting: 'any' },
    { type: 'school',       count: 1, model: 'school', siting: 'any' },
    { type: 'doctor',       count: 1, model: 'doctorsOffice', siting: 'any' },
    // The pad is permanent (worldgen); the broken-down car shows ONLY while the motorist has a job
    // open (FEAT-102, `showWhileJob` — main.js _updatePoiPresence). Idle, it is an empty lay-by.
    // FEAT-400: `layByFirst` — a site on the shoulder before a set-back one. A dead car is pulled off the road, not up a
    // driveway: on a set-back, angled pad it and its driver stood 15 m to the side of the parked truck, out of every frame.
    { type: 'strandedMotorist', count: 1, model: 'brokenCar', siting: 'any', showWhileJob: true, layByFirst: true },
]

/**
 * FEAT-103: the expedition camp — the run's goal, on the circle's edge at the end of a road. NOT a
 * roster slot: the pool skips every edge with a node past the wall, and the camp's road is exactly
 * such an edge, cut there. _campCrossings offers its pads, _assignRoster dresses the first like a slot, and
 * _evenRequisition (FEAT-292) may swap in another crossing's.
 * The ASSET-71 camp model. It posts nothing (no SOURCES row) and no ordinary job ends there
 * (NOT_A_DESTINATION): the requisition is its only business.
 */
/** FEAT-326 slice 12: the boss road's end — not a roster slot (addCutOffParty places it). */
const PARTY_SLOT = { type: 'cutOffParty', model: 'cutOffParty', jobs: false }
export const CAMP_SLOT = { type: 'expeditionCamp', count: 1, model: 'expeditionCamp', siting: 'camp', jobs: true }

/**
 * FEAT-88: POI `q`'s drop zone in world space — its center and the yaw of the marker frame it is
 * authored in (the zone's long axis is that frame's +X). Null for a POI with no drop zone.
 * Same mapping as the mesh: model (x, z) → world (x·cos + z·sin, −x·sin + z·cos).
 * `box` defaults to the drop zone; ASSET-74 passes the model's park box (`q.park`) — same frame.
 */
export function dropZoneWorld (q, box = q?.drop) {
    const b = box
    if (!b) return null
    const yaw = q.modelYaw ?? q.yaw ?? 0
    const cs = Math.cos(yaw), sn = Math.sin(yaw)
    const ox = q.modelX ?? q.x, oz = q.modelZ ?? q.z
    // BUG-315: a box may turn off the model frame by `dyaw` (an angled pad's shoulder strip lies along the road)
    return { x: ox + b.x * cs + b.z * sn, y: q.y, z: oz - b.x * sn + b.z * cs, yaw: yaw + (b.dyaw ?? 0), halfX: b.halfX, halfZ: b.halfZ }
}

/**
 * BUG-114: where a tow leaves the truck at POI `q` — { x, z, heading } for main.js's ground seat. Never
 * on the marker: the shop tow used to seat at the pad center, inside the placeholder cube, and the truck
 * climbed onto it (1.1 m up, perched on its belly) and came off it upside down.
 *   • A pump island: its first pump zone, nose along the island. Model +X in world is (cos yaw, −sin yaw)
 *     and the truck's forward is (−sin h, −cos h), so h = yaw − π/2 lays the truck alongside.
 *   • A PARK box (FEAT-178: the service station's bay A lift): its center, nose along the box's long side —
 *     into the bay (model +Z, h = yaw + π) for a box deeper than wide, alongside (model +X) otherwise.
 *   • Anything else is a KEYLESS marker (a cube): the road-side strip of the pad, centered between the cube's
 *     face and the pad's edge (2.4 m off the center on a 4 m half-width), heading along the road. A 1.9 m truck
 *     clears both by ~0.6 m.
 */
export function towSeat (q) {
    if (q.pumpZones) {
        const z = dropZoneWorld(q, q.pumpZones[0])
        return { x: z.x, z: z.z, heading: z.yaw - Math.PI / 2 }
    }
    if (q.park) {
        const b = dropZoneWorld(q, q.park)
        return { x: b.x, z: b.z, heading: b.halfZ >= b.halfX ? b.yaw + Math.PI : b.yaw - Math.PI / 2 }
    }
    const lat = (POI_PARAMS.poiCubeSize / 2 + (q.halfWid ?? POI_PARAMS.poiPadHalfWid)) / 2
    return { x: q.x - q.nx * lat, z: q.z - q.nz * lat, heading: Math.atan2(-q.tx, -q.tz) }
}

const SEAT_STRIP_M = 2.8   // m — a plain pad's start seat off its center toward the road: the 14 x 8 lay-by's road-side strip

// FEAT-318 (DEC-474, owner 2026-11-20): no round interaction regions. A POI's parking spot is its model's PARK box (a
// driveway, a stall, a lift), else a SHOULDER STRIP in front of its pad: "at least two and a half car lengths and two
// car widths, so it's easy to just fly in and park". The Ranger is 4.705 x 1.66 m (data/ranger.js bodyLength /
// bodyWidth): 11.76 x 3.32 m, rounded up to the half meter. Always the Ranger's, never the selected vehicle's: the
// strip is world geometry, a pure function of the seed.
const SPOT_LEN = Math.ceil(2.5 * RANGER_PARAMS.bodyLength * 2) / 2   // 12.0 m along the road
const SPOT_DEPTH = Math.ceil(2 * RANGER_PARAMS.bodyWidth * 2) / 2   // 3.5 m across
const SAT_SPOT_CLEAR = 0.3   // m — a yard piece or mailbox keeps this far outside a strip, past its own half-footprint
// BUG-243 (DEC-589): an auto shop on a lay-by pad (FEAT-302's fallback tier, no set-back). Auto shops only: the owner's
// ruling names the bay; every other lay-by POI keeps its pad at the road's height at its middle and no driveway.
const layByBay = q => q.type === 'autoShop' && !(q.setback > 0) && !!q.park
const SOLID_SPOT_CLEAR = 0.3   // m — and the marker's own boxes (a building, Larry's van)
const SPOT_CLEAR = 0.1   // m from the paved edge (the lane's edge line) to the strip: it never overlaps the travel lane

/** FEAT-318: a yard piece's plan reach from its center, m: its collision's radius or half-diagonal, or its `stack`'s if
 *  that is wider (a bird bath's bowl). */
export const satReach = (key) => {
    const c = PROP_MODELS[key]?.collision
    return Math.max(c ? c.radius ?? Math.hypot(c.size[0], c.size[2]) / 2 : 0.5, ...(PROP_MODELS[key]?.stack ?? []).filter(p => p.key !== key).map(p => satReach(p.key)))
}

/** FEAT-318: is (x, z) on POI `q`'s ground — its pad, or its parking spot grown by `slack`? What "at a POI" means
 *  wherever no single spot is meant (the camp prompt and the tow stand down there; main.js _atPoi). Pure. */
export function onPoiGround (q, x, z, slack = 0) {
    const dx = x - q.x, dz = z - q.z
    if (q.halfLen && Math.abs(dx * q.tx + dz * q.tz) <= q.halfLen && Math.abs(dx * q.nx + dz * q.nz) <= q.halfWid) return true
    return overDropZone(q, x, z, slack, q.park)
}

/**
 * Where a run (or the paper scenario) parks the truck at POI `q`: the burger joint at a new run, mom's on a skipped
 * opening, Larry's for the paper scenario. Pure: main.js seats the truck here, test/story-start-clear.mjs checks it.
 * BUG-135 (owner, 2026-11-07: "found my truck parked over the cinder block fire pit … completely immobilized"): a POI
 * whose model has a YARD (a residence's lawn furniture; Larry's van) never takes the truck on its pad. The truck
 * parks in the road's near lane in front, at the mission start point (q.roadX/Z). Any other pad keeps its road-side
 * strip. Either way it faces along the road: forward (−sin h, −cos h) is q.tx/tz.
 */
export function startSeat (q, roadWidth) {
    const heading = Math.atan2(-(q.rtx ?? q.tx), -(q.rtz ?? q.tz))   // BUG-315: along the ROAD, even beside an angled pad
    if (q.park) { const b = dropZoneWorld(q, q.park); return { x: b.x, z: b.z, heading } }   // FEAT-318: its parking spot
    if (PROP_MODELS[q.modelKey]?.yard) {
        const lane = roadWidth / 4   // the near lane's centre: a quarter of the paved width off the centerline
        return { x: q.roadX + (q.rnx ?? q.nx) * lane, z: q.roadZ + (q.rnz ?? q.nz) * lane, heading }
    }
    return { x: q.x - q.nx * SEAT_STRIP_M, z: q.z - q.nz * SEAT_STRIP_M, heading }
}

/**
 * FEAT-88: is the world point (x, z) over POI `q`'s drop zone, grown by `slack` meters on every
 * side? Pure. The point is taken into the marker's own frame the way queryContact does (undo
 * modelYaw about Y) and tested against the rectangle. False for a POI with no drop zone.
 * `box` defaults to the drop zone; ASSET-74 passes the model's park box (`q.park`) — same frame.
 */
export function overDropZone (q, x, z, slack = 0, box = q?.drop) {
    const b = box
    if (!b) return false
    const yaw = q.modelYaw ?? q.yaw ?? 0
    const cs = Math.cos(yaw), sn = Math.sin(yaw)
    const wx = x - (q.modelX ?? q.x), wz = z - (q.modelZ ?? q.z)
    let dx = cs * wx - sn * wz - b.x, dz = sn * wx + cs * wz - b.z
    if (b.dyaw) { const c = Math.cos(b.dyaw), s = Math.sin(b.dyaw); [dx, dz] = [c * dx - s * dz, s * dx + c * dz] }   // BUG-315: a turned box
    return Math.abs(dx) <= b.halfX + slack && Math.abs(dz) <= b.halfZ + slack
}

/**
 * FEAT-275 (DEC-429): every residence but an RV has a mailbox, and it stands OUT AT THE ROAD, on the shoulder
 * where the pad meets it, not beside the house. The flavor is a pure function of (seed, POI id), drawn from the
 * 'mailbox' pool of data/prop-models.js (ASSET-22's eleven). Not 'lawnFurniture': the yard scatter must not draw
 * eleven of them. Placed by PoiSystem._residenceMailbox from the road geometry, cold from the seed, never saved.
 */
export const MAILBOX_POOL = 'mailbox'
const MAILBOX_BASE_TOL = 0.045   // m — the shoulder under a mailbox's base may fall at most this within 15 cm of its post
/** FEAT-295: the data/prop-models.js tag a paper-route stop draws its house from (each names its `porch` box). */
export const ROUTE_HOUSE_POOL = 'routeHouse'

/** FEAT-295: do two yawed rectangles ({ x, z, hw, hd, sn, cs }, local +X = (cs, −sn)) overlap? Separating axes. */
/** Plan rectangle `{ x, z, hw, hd, sn, cs }` (half extents along its local x, z; local x → (cs, −sn), local z →
 *  (sn, cs), cs/sn = cos/sin of its yaw). Do two overlap? Separating axes. Also landing.js's test. */
export function rectsOverlap (a, b) {
    for (const r of [a, b]) for (const [ux, uz] of [[r.cs, -r.sn], [r.sn, r.cs]]) {
        const proj = (q) => Math.abs(q.hw * (q.cs * ux - q.sn * uz)) + Math.abs(q.hd * (q.sn * ux + q.cs * uz))
        if (Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz) > proj(a) + proj(b)) return false
    }
    return true
}
export function mailboxKey (seed, id) {
    const pool = modelsTagged(MAILBOX_POOL)
    return pool[hash32(`poi-mailbox:${seed}:${id}`) % pool.length]
}

/**
 * FEAT-71: which satellite pool (a data/prop-models.js tag) dresses a POI of each CLASS. Asked by
 * tag, so mom's and Larry's houses — `residence` among their tags — are dressed like any other.
 * A class missing here gets no yard at all: nothing spawns without an anchor that reads as owning
 * it (a flamingo on bare dirt is litter, not habitation).
 */
export const YARD_POOLS = { residence: 'lawnFurniture', farm: 'yardClutter' }

const YARD_GAP = 0.05    // m — clearance between two satellites; a cluster stands nearly touching
const YARD_SOLID_GAP = 0.15   // m — clearance from the POI model's own collision boxes

/**
 * FEAT-149: a yard satellite's SOLID record — the fields a marker carries (modelX/Z, baseY, modelYaw,
 * collision), so queryContact's box test (the wheels) and PoiPhysics (the chassis) take it unchanged.
 * Null for a knockable ornament (data/prop-models.js `knockable` — main.js makes it a body near the
 * truck) and for a model with no collision. "Others should have collision but not budge (brick
 * firepit)" — owner, 2026-10-25; before this a satellite was a mesh only and the truck drove through.
 * FEAT-251 (owner, 2026-11-17): of the lawn furniture only the fire pit is solid now. FEAT-268 (DEC-405): the
 * farm's drums and crates are knockable too; its pallets are still solid.
 */
export function satSolid (sat) {
    if (sat._solid !== undefined) return sat._solid
    const spec = PROP_MODELS[sat.key], col = spec?.collision
    return (sat._solid = !col?.size || col.shape === 'none' || spec.knockable ? null
        : { id: `sat:${sat.key}@${sat.x.toFixed(2)},${sat.z.toFixed(2)}`, modelX: sat.x, modelZ: sat.z,
            baseY: sat.y - (sat.lift ?? 0), modelYaw: sat.yaw, collision: { size: col.size } })
}

/**
 * FEAT-268 (DEC-405): the load of a knockable whose row gives a range (`emptyKg`..`fullKg`, the farm's drums and
 * crates), drawn per placement and deterministic in the seed: the satellite's own position and variant come from
 * (seed, POI id), so nothing is saved and a revisit finds the same drum as heavy. The fill fraction is u³: most
 * nearly empty, a few full (median 12.5 %, 21 % past half, 3.5 % past 90 %).
 *
 * Mass properties as a SHELL of the empty mass (thin-walled cylinder or box over the collider's extents) plus
 * the CONTENTS as a solid filling the bottom of it to the fill fraction, so a full drum is heavier, lower-centered
 * and differently stiff in roll than an empty one, not a light one with a number changed. Inertia is about the
 * combined center of mass, body frame (the collider's bbox center, y up). `half` = debris.js halfExtents.
 * Null for a fixed-mass knockable (the lawn furniture: density over its hull, as before). `fill` overrides the draw
 * (test/lawn-knock.mjs's empty / median / full rows).
 * @returns {{massKg:number, fill:number, inertia:{x,y,z}, center:{x,y,z}}|null}
 */
export function knockMass (sat, half, fill = null) {
    const k = PROP_MODELS[sat.key]?.knockable
    if (!k?.fullKg) return null
    fill ??= mulberry32(hash32(`yard-mass:${sat.key}@${sat.x.toFixed(2)},${sat.z.toFixed(2)}:${sat.variant}`))() ** 3
    const ms = k.emptyKg, mc = fill * (k.fullKg - k.emptyKg)
    const hx = half.x, h = 2 * half.y, hz = half.z, hc = fill * h
    const yc = -half.y + hc / 2, yStar = mc * yc / (ms + mc)
    let Ixx, Iyy, Izz
    if (k.shell === 'cylinder') {
        const r = (hx + hz) / 2, mSide = ms * h / (h + r), mCaps = ms - mSide
        Iyy = mSide * r * r + mCaps * r * r / 2 + mc * r * r / 2
        Ixx = Izz = mSide * (r * r / 2 + h * h / 12) + mCaps * (r * r / 4 + h * h / 4) + ms * yStar * yStar
            + mc * (r * r / 4 + hc * hc / 12) + mc * (yc - yStar) ** 2
    } else {
        const a = 2 * hx, b = h, c = 2 * hz, A = b * c + a * c + a * b
        const mx = ms * b * c / A, my = ms * a * c / A, mz = ms * a * b / A   // each pair of faces
        Ixx = mx * (b * b + c * c) / 12 + my * (c * c / 12 + b * b / 4) + mz * (b * b / 12 + c * c / 4) + ms * yStar * yStar
            + mc * (hc * hc + c * c) / 12 + mc * (yc - yStar) ** 2
        Iyy = mx * (c * c / 12 + a * a / 4) + my * (a * a + c * c) / 12 + mz * (a * a / 12 + c * c / 4) + mc * (a * a + c * c) / 12
        Izz = mx * (b * b / 12 + a * a / 4) + my * (a * a / 12 + b * b / 4) + mz * (a * a + b * b) / 12 + ms * yStar * yStar
            + mc * (a * a + hc * hc) / 12 + mc * (yc - yStar) ** 2
    }
    return { massKg: ms + mc, fill, inertia: { x: Ixx, y: Iyy, z: Izz }, center: { x: 0, y: yStar, z: 0 } }
}

/**
 * FEAT-71: place lawn furniture / yard clutter in POI `q`'s yard. Pure, and deterministic in
 * (seed, q.id) — the same discipline as the model pick — so a re-stream of the region rebuilds the
 * identical yard. Returns [{ key, x, y, z, yaw, variant, lift }] in world space; [] for a POI whose
 * class has no pool or that has no yard.
 *
 * `yard` is rectangles in the MODEL's frame (prop-models.js `yard`). 3–6 props, in GROUPS: an asset
 * comes with 1..n of its own kind (its `yardGroup`), the first on a random point of the yard and
 * each next one nearly touching the last at a random bearing, so drums stand in twos and threes
 * instead of evenly sprinkled. A candidate is a CIRCLE enclosing the asset's footprint at any yaw,
 * and it is kept only if it lies wholly inside a yard rectangle AND the carved pad (padSd — so on
 * graded ground, never off the edge onto raw hillside, and the pad already keeps clear of the road),
 * clear of every model collision box, and clear of every satellite already placed.
 *
 * Placement only. What a satellite does on contact is decided elsewhere: satSolid (FEAT-149, solid)
 * or the prop's `knockable` (FEAT-251/268, a body near the truck).
 */
export function dressYard (q, seed, yard) {
    const tag = q.tags?.find(t => YARD_POOLS[t])
    if (!tag || !yard?.length) return []
    const pool = modelsTagged(YARD_POOLS[tag])
    if (!pool.length) return []
    const rnd = mulberry32(hash32(`poi-yard:${seed}:${q.id}`))
    // 3–6 props, unless the model's yard is bigger and says so (`yardCount` — the farm's is 5–9).
    const [cMin, cMax] = PROP_MODELS[q.modelKey]?.yardCount ?? [3, 6]
    const want = cMin + Math.floor(rnd() * (cMax - cMin + 1))
    const yaw = q.modelYaw ?? q.yaw
    const cs = Math.cos(yaw), sn = Math.sin(yaw)
    const ox = q.modelX ?? q.x, oz = q.modelZ ?? q.z
    // Model-frame (x, z) → world, the mapping the mesh uses.
    const wx = (x, z) => ox + x * cs + z * sn
    const wz = (x, z) => oz - x * sn + z * cs
    // The model's solid footprint in its own frame; a keyless marker is the placeholder cube.
    const c = q.collision
    const cube = POI_PARAMS.poiCubeSize
    const solids = (c?.boxes ?? [{ c: null, s: c?.size ?? [cube, cube, cube] }])
        .map(b => ({ x: b.c ? b.c[0] : 0, z: b.c ? b.c[2] : 0, hx: b.s[0] * 0.5, hz: b.s[2] * 0.5 }))
    const areas = yard.map(b => b.halfX * b.halfZ)
    const areaSum = areas.reduce((a, b) => a + b, 0)

    const placed = []   // { x, z, r } in the model frame
    const fits = (x, z, r) => {
        if (!yard.some(b => Math.abs(x - b.x) + r <= b.halfX && Math.abs(z - b.z) + r <= b.halfZ)) return false
        if (padSd(q, wx(x, z) - q.x, wz(x, z) - q.z) + r > 0) return false
        for (const b of solids) {
            const ex = Math.max(Math.abs(x - b.x) - b.hx, 0), ez = Math.max(Math.abs(z - b.z) - b.hz, 0)
            if (Math.hypot(ex, ez) < r + YARD_SOLID_GAP) return false
        }
        return placed.every(p => Math.hypot(x - p.x, z - p.z) >= r + p.r + YARD_GAP)
    }
    const randomPoint = () => {
        let k = rnd() * areaSum, i = 0
        while (i < yard.length - 1 && k > areas[i]) k -= areas[i++]
        const b = yard[i]
        return [b.x + (rnd() * 2 - 1) * b.halfX, b.z + (rnd() * 2 - 1) * b.halfZ]
    }

    const out = []
    for (let groupTry = 0; out.length < want && groupTry < 24; groupTry++) {
        const key = pool[Math.floor(rnd() * pool.length)]
        const spec = PROP_MODELS[key]
        // FEAT-290: `yardMax` caps how many of one asset a single yard holds, over all its groups.
        const have = out.reduce((n, o) => n + (o.key === key), 0)
        if (spec.yardMax != null && have >= spec.yardMax) continue
        const col = spec.collision
        const r = satReach(key)
        // A sphere's origin is its centre (the beach ball), so it stands on its radius.
        const lift = col.shape === 'sphere' ? col.radius : 0
        const [gMin, gMax] = spec.yardGroup ?? [1, 1]
        const group = Math.min(want - out.length, (spec.yardMax ?? Infinity) - have, gMin + Math.floor(rnd() * (gMax - gMin + 1)))
        let last = null
        for (let k = 0; k < group; k++) {
            let at = null
            for (let t = 0; t < 8 && !at; t++) {
                let x, z
                if (last) {
                    const a = rnd() * Math.PI * 2, d = 2 * r + YARD_GAP + rnd() * 0.15
                    x = last[0] + Math.cos(a) * d; z = last[1] + Math.sin(a) * d
                } else [x, z] = randomPoint()
                if (fits(x, z, r)) at = [x, z]
            }
            if (!at) break   // the group stops where the yard runs out; the next group tries elsewhere
            placed.push({ x: at[0], z: at[1], r })
            last = at
            out.push({
                key,
                x: wx(at[0], at[1]),
                // Provisional: build() re-stands it on the carved ground once the pads exist.
                y: q.y + lift,
                lift,
                z: wz(at[0], at[1]),
                // -Z faces the road (q.yaw, the PAD's yaw — not the model's, a broadside Winnebago
                // must not turn the chairs with it), jittered by the asset's own yardYaw.
                yaw: q.yaw + (rnd() * 2 - 1) * (spec.yardYaw ?? Math.PI),
                variant: Math.floor(rnd() * 0x7fffffff),
            })
        }
    }
    return out
}

/**
 * FEAT-297: world Y of the top of marker `q`'s solid — its tallest collision box on the carved ground it stands on
 * (the same boxes queryContact tests), or the placeholder cube. The route-end arrow hovers just over it.
 */
export function poiTopY (q) {
    const c = q.collision, cube = POI_PARAMS.poiCubeSize
    const boxes = c?.boxes ?? [{ c: null, s: c?.size ?? [cube, cube, cube] }]
    return (q.baseY ?? q.y) + Math.max(...boxes.map(b => (b.c ? b.c[1] : b.s[1] * 0.5) + b.s[1] * 0.5))
}

/**
 * ASSET-32: a model's collision plus what stands on its pad (`placed`, each { key, x, y?, z, yaw } in the model's frame, its
 * boxes in `table`): the vehicles its roster slot parks, and its people (DEC-836, src/people.js). A collider box carries no
 * yaw of its own, so each is boxed at the nearest quarter turn to the model: its boxes then stay axis-aligned, x and z
 * swapped. `col` null = the placeholder cube.
 */
export function withStanding (col, placed, table = PROP_MODELS) {
    const boxesOf = c => c.boxes ?? [{ c: [0, c.size[1] * 0.5, 0], s: c.size }], cube = POI_PARAMS.poiCubeSize
    col ??= { shape: 'box', size: [cube, cube, cube] }
    const boxes = [...boxesOf(col)]
    for (const v of placed) {
        const q = Math.round(v.yaw / (Math.PI / 2)) * Math.PI / 2, cs = Math.round(Math.cos(q)), sn = Math.round(Math.sin(q))
        for (const b of boxesOf(table[v.key].collision)) {
            boxes.push({ c: [v.x + cs * b.c[0] + sn * b.c[2], (v.y ?? 0) + b.c[1], v.z - sn * b.c[0] + cs * b.c[2]],
                         s: sn ? [b.s[2], b.s[1], b.s[0]] : b.s })
        }
    }
    return { ...col, boxes }
}

/**
 * FEAT-105: the BIG pad kinds, by name. A registry model asks for one with `pad: '<name>'`, and every
 * model naming the same kind draws from ONE pool of those pads — the barn and the general store
 * (ASSET-74) share the farm pad. Named, not sized per model, so two models can never drift onto
 * separate kinds by a typo in their dims. The name is part of each pad's hash and id (`:farm@n`), so
 * renaming a kind reshuffles where its pads land.
 */
export const PAD_KINDS = {
    farm: { halfLen: 11, halfWid: 5.6 },   // 22 m along the road x 11.2 m deep
    party: { halfLen: 10, halfWid: 6, maxCutFill: 6, maxCrossSlope: 0.3 },    // FEAT-326: the cut-off party (ASSET-93), 20 x 12 m, earthwork cap 6 m and cross-slope 0.3 [DEFAULTs] (a mountain road's end: on seed 1128367080 the cross-slope test 0.12 refused every pad within 90 m); sited by addCutOffParty, never by the roster
}

/**
 * FEAT-105: the pad KINDS pass 1 sites. 'std' is the 14 x 8 lay-by every slot used to share; a roster
 * slot whose model names a registry `pad` draws only from pads of that kind. Derived from the roster,
 * so a big-pad kind is sited only while some slot needs it.
 */
export function padKinds (P) {
    const kinds = [{ key: 'std', halfLen: P.poiPadHalfLen, halfWid: P.poiPadHalfWid }]
    for (const slot of POI_ROSTER) {
        const key = slotPadKind(slot)
        if (!kinds.some(k => k.key === key)) kinds.push({ key, ...PAD_KINDS[key] })
    }
    return kinds
}

/**
 * BUG-330 (DEC-689): the steepest grade of pad `q`'s road within MOUTH_REACH_M either way of its mouth (its arc q.s), read
 * on every MOUTH_CHORD_M chord of the run's design profile (edgeParData's gradeAt), the chord freeRoamSeat reads. Infinity
 * when the run has no profile. ponytail: clamped to the run's own arc, so the road past a node is not read (a pad stands
 * poiEndClearM, 55 m, from both ends of its edge; a merged run is longer still).
 */
const MOUTH_REACH_M = 50, MOUTH_CHORD_M = 8
export function mouthGrade (road, q) {
    const ed = road.edgeParData(q.aId, q.bId)
    if (!ed?.gradeAt) return Infinity
    const lo = Math.max(0, q.s - MOUTH_REACH_M), hi = Math.min(ed.centerline.length, q.s + MOUTH_REACH_M)
    let g = 0
    for (let u = lo; u < hi - 1e-6; u += MOUTH_CHORD_M) {
        const v = Math.min(hi, u + MOUTH_CHORD_M)
        g = Math.max(g, Math.abs(ed.gradeAt(v) - ed.gradeAt(u)) / (v - u))
    }
    return g
}

/** The pad kind a roster slot needs: its model's named kind, else the standard lay-by. */
const slotPadKind = slot => (slot.model && PROP_MODELS[slot.model]?.pad) || 'std'

/**
 * FEAT-105: two candidate pads that cannot BOTH be taken — the same edge, closer than poiPadSpacing
 * along it. Pads of one kind are already that far apart (the scan jumps), so this only ever bites
 * between kinds: a farm pad and a lay-by sited independently on the same stretch. Pads on different
 * edges never clash — _otherRoadNear keeps every pad clear of every other road.
 */
const padsClash = (a, b, spacing) => a.edge === b.edge && Math.abs(a.s - b.s) < spacing

/** Region population (23 in R1), derived from the roster so the two can never drift apart. */
export const POI_COUNT = POI_ROSTER.reduce((n, s) => n + s.count, 0)

// BUG-315 (DEC-673): the POI types that keep a lay-by where the road is flat (poiLaybyFlatGrade): the pad's `layBy`.
const LAYBY_TYPES = new Set(['gasStation', 'generalStore', 'strandedMotorist'])
// BUG-315: _siteAt skips a side's slides and angles when its square pads all need more than this x the earthwork cap.
const SEARCH_HOPE = 1.5
// BUG-320: a driveway shape stands only where every mouth's road end is this far off the pad front, its surface no steeper
// than DRIVE_GRADE_MAX (test/poi-driveway.mjs: the drivetrain-climb gate has the truck climb 30 % from a stop) and no
// cross slope over DRIVE_TILT_MAX (or the road's own grade + 2.5 %).
const DRIVE_END_MIN = 1.0, DRIVE_GRADE_MAX = 0.25, DRIVE_TILT_MAX = 0.15, DRIVE_RAMP_W = 1.7   // the last: m, BUG-341, the truck's width

// Footprint sampling for the earthwork test: a 3 × 5 lattice over the pad, plus the center.
const CUTFILL_NU = 5, CUTFILL_NV = 3

// The graph's edges as {ka, kb, a, b} (ka < kb), sorted by canonical key — a stable order for ids.
function _canonEdges (g) {
    const canon = []
    for (const [a, b] of g.edges) {
        const ka = idKey(a), kb = idKey(b)
        canon.push(ka < kb ? { ka, kb, a, b } : { ka: kb, kb: ka, a: b, b: a })
    }
    return canon.sort((u, v) => (u.ka === v.ka ? (u.kb < v.kb ? -1 : 1) : (u.ka < v.ka ? -1 : 1)))
}

/**
 * The POI layer. Owns placement, the pad records the road carve consumes, and the
 * nearest-POI query the interaction prompt reads. Holds no THREE and no worldgen of its own —
 * everything comes through the `deps` adapter, the same isolation discipline src/story.js uses.
 */
export class PoiSystem {
    /**
     * @param {object} deps
     *   getRoad()      — the play RoadSystem (a getter: main.js swaps instances on reseed)
     *   getWater()     — WaterSystem, for the on-water reject (may return null)
     *   getTerrain()   — TerrainSystem, for rawHeightWorld (the earthwork test)
     *   getSeed()      — numeric worldSeed
     *   getParams()    — the live params object (pad geometry knobs live alongside road params)
     */
    constructor (deps) {
        this._d = deps
        this._list = []
        this._pool = []         // every viable pad the last build saw; see pool()
        this._houses = []       // FEAT-61 newspaper customers; see houses()
        this._mailboxes = []    // FEAT-275 the paper-route houses' mailboxes; see mailboxes()
        this._routeHouses = []  // FEAT-295 the houses standing at route stops; see routeHouses()
        this._built = null      // {x,z,r,seed} the current list was built for
    }

    /**
     * Every placed POI. Read-only to callers.
     *
     * FEAT-61: newspaper customers are NOT in here — see houses(). That is deliberate and it is the
     * whole enforcement of the owner's "most missions must not go to houses": there are 15 of them
     * against a 23-slot roster, so anything picking a destination out of this list would end up
     * delivering to a stranger's porch most of the time. Keeping them in a separate list means the
     * mission planner cannot reach them by accident, with no weighting hack to tune or forget.
     */
    list () { return this._list }

    /** FEAT-154: every barricade's base pose { x, y, z, yaw } — the camp's row, then the roads out. */
    barricades () { return this._barricades ?? [] }

    /**
     * FEAT-326 PROTOTYPE (DEC-510): the expedition camp moves to the end of the story's camp leg, run aId → bId (road.js
     * addStoryRun): the pad nearest the leg's end that passes the ordinary battery (_evaluate), dressed as build()
     * dresses it. The old camp's barricade row and every row on the way out (`onWay(x, z)`, boss-slide.js onWayOut) go. Hands the pads over
     * again. `pieces` = the leg's runs [[aId, bId], …] from its end back: slice 10 (1577578090: no pad passed on the last 471 m,
     * so the camp stayed in the region and a row stood on the way out) searches each in turn, up to 400 m back along each.
     * False (camp unchanged, the rows on the way out still go) when no pad fits on any.
     */
    moveCamp (pieces, onWay) {
        const road = this._d.getRoad(), P = { ...POI_PARAMS, ...this._d.getParams() }, seed = this._d.getSeed()
        const i = this._list?.findIndex(q => q.type === CAMP_SLOT.type) ?? -1
        // Slice 10 (3752460204): only the old camp's own row goes; a 60 m radius about the camp also took a closed exit's row.
        const unrow = () => { this._barricades = this.barricades().filter(b => !onWay(b.x, b.z)) }
        if (i < 0) { unrow(); return false }
        const lat = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5) + P.poiPadGap + P.poiPadHalfWid
        for (const [aId, bId] of pieces) {
            const ed = road.edgeParData(aId, bId)
            if (!ed) continue
            const L = ed.centerline.length
            for (let t = P.poiPadHalfLen + 20; t <= Math.min(400, L - P.poiPadHalfLen); t += 15) {
                const s = L - t
                let best = null
                for (const side of [1, -1]) { const c = this._evaluate(road, ed, s, side, lat, P); if (c && (!best || c.cut < best.cut)) best = c }
                if (!best) continue
                const old = this._list[i], key = ed.key
                const rec = { id: `camp:${key}`, index: old.index, aId, bId, edge: key, padKind: 'std', s, runKey: key, ...best, roadM: 0, rowS: s }
                const q = this._list[i] = this._dress(rec, CAMP_SLOT, slotPadKind(CAMP_SLOT), null, seed, P)
                q.index = old.index
                // FEAT-318 (DEC-474), as build() does: the camp brings no PARK box, so it parks on the shoulder in front of it.
                q.park = this._shoulderStrip(road, q)
                q.satellites = q.satellites.filter(sat => !overDropZone(q, sat.x, sat.z, SAT_SPOT_CLEAR + satReach(sat.key), q.park))
                this._barricades = [...this.barricades().filter(b => !this._campRow?.includes(b)), ...(this._campWallRows ?? [])]
                this._rowsOf?.set(old.edge, this._campWallRows ?? [])   // DEC-540: the old camp's road is now known by its wall rows
                unrow()
                road.setPoiPads(this._list)
                return true
            }
        }
        unrow()
        return false
    }

    /**
     * FEAT-326 PROTOTYPE (slice 12, DEC-507 "the end is a model"): the cut-off party's pad beside the boss road's last piece
     * (run aId → bId, its far end the road's end): a 20 x 12 m bench (PAD_KINDS.party) through the ordinary battery
     * (_evaluate), the nearest to the end first, dressed as a POI of type 'cutOffParty' (model, colliders, carve all by the
     * POI path). Not on the map and in no tag list: the boss road is not drawn there either. Returns the pad record, or null
     * when no pad fits within 300 m of the end.
     */
    addCutOffParty (aId, bId) {
        const road = this._d.getRoad(), seed = this._d.getSeed(), ed = road.edgeParData(aId, bId)
        if (!ed?.centerline) return null
        const P = { ...POI_PARAMS, ...this._d.getParams(), poiPadHalfLen: PAD_KINDS.party.halfLen, poiPadHalfWid: PAD_KINDS.party.halfWid, poiMaxCutFill: PAD_KINDS.party.maxCutFill, poiMaxCrossSlope: PAD_KINDS.party.maxCrossSlope }
        const L = ed.centerline.length, lat = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5) + POI_PARAMS.poiPadGap + P.poiPadHalfWid
        for (let t = P.poiPadHalfLen; t <= Math.min(300, L - P.poiPadHalfLen); t += 10) {
            let best = null
            for (const side of [1, -1]) { const c = this._evaluate(road, ed, L - t, side, lat, P); if (c && (!best || c.cut < best.cut)) best = c }
            if (!best) continue
            const rec = { id: `party:${ed.key}`, index: this._list.length, aId, bId, edge: ed.key, padKind: 'party', s: L - t, runKey: ed.key, ...best }
            const q = this._dress(rec, PARTY_SLOT, 'party', null, seed, P)
            q.tags = []; q.noMap = true
            this._list.push(q)
            road.setPoiPads(this._list)
            return q
        }
        return null
    }

    /**
     * FEAT-326 PROTOTYPE (DEC-509): the boss road's soft barrier — a barricade row across run aId → bId `atM` along it from
     * its end nearest (x, z) (the camp's node), its stripes toward the camp, and a return spot `backM` short of it for the
     * edge fade. Returns the row's poses (openBossGate takes them away), or null.
     */
    bossGate (aId, bId, x, z, atM, backM) {
        const road = this._d.getRoad(), P = { ...POI_PARAMS, ...this._d.getParams() }, ed = road.edgeParData(aId, bId)
        if (!ed?.centerline) return null
        const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length, a = ed.centerline.pointAt(off), b = ed.centerline.pointAt(off + L)
        const inward = Math.hypot(a.x - x, a.z - z) <= Math.hypot(b.x - x, b.z - z) ? -1 : 1   // along the arc, back toward the camp
        const s = inward < 0 ? off + atM : off + L - atM
        const row = this._rowOnPlane(road, ed, s, s - 5, s + 5, inward, P)
        this._barricades = [...this.barricades(), ...row]
        this._rowsOf?.set(ed.key, [...(this._rowsOf.get(ed.key) ?? []), ...row])   // DEC-540: returnPoint finds this road through its row
        const sb = s + inward * backM, p = ed.centerline.pointAt(sb), t = ed.centerline.tangentAt(sb), tl = Math.hypot(t.x, t.z) || 1
        this._returns = [...(this._returns ?? []), { x: p.x, z: p.z, tx: t.x / tl, tz: t.z / tl, ek: ed.key }]
        return row
    }

    /** FEAT-326 PROTOTYPE: the boss mission is taken; its barricade row goes (main.js re-places the rows). */
    openBossGate (row) { this._barricades = this.barricades().filter(b => !row?.includes(b)) }
    /** FEAT-326 PROTOTYPE (DEC-511): a failed attempt; the row stands again until the mission is taken again. */
    closeBossGate (row) { this._barricades = [...this.barricades().filter(b => !row?.includes(b)), ...(row ?? [])] }

    /**
     * FEAT-154: where the edge fade puts the truck back — headed along its road the way that leads inward:
     * { x, z, heading } (the truck's forward is (−sin h, −cos h)), or null before a build.
     *
     * DEC-540 (BUG-258): back on the row's OWN road, at its spot nearest (x, z) — the first one 10 m inside the wall.
     * The row is the one whose barricade stands nearest (x, z), within the 60 m a row reaches sideways (_returnSpots);
     * past no row, or on a road with no spot, it is the nearest spot of any road. Nearest-of-any alone put the truck on
     * a sibling leg joining its road 51-55 m from the row while its own road had a spot 37 m in (seed 2611481022).
     */
    returnPoint (x, z) {
        let own = null, rd = 60 ** 2
        for (const [ek, bars] of this._rowsOf ?? []) for (const b of bars) {
            const d = (b.x - x) ** 2 + (b.z - z) ** 2
            if (d < rd) { rd = d; own = ek }
        }
        const nearest = (spots) => {
            let best = null, bd = Infinity
            for (const p of spots) {
                const d = (p.x - x) ** 2 + (p.z - z) ** 2
                if (d < bd) { bd = d; best = p }
            }
            return best
        }
        const all = this._returns ?? []
        const best = (own != null && nearest(all.filter(p => p.ek === own))) || nearest(all)
        if (!best) return null
        const c = this._built, sg = (best.x - c.x) * best.tx + (best.z - c.z) * best.tz > 0 ? -1 : 1
        return { x: best.x, z: best.z, heading: Math.atan2(-sg * best.tx, -sg * best.tz) }
    }

    /**
     * The FEAT-61 newspaper customers. Read-only. Empty until buildHouses() runs.
     *
     * Mom is a customer too but lives in list(), not here — she is a roster POI that also carries
     * the 'newsCustomer' tag. The paper route's customer pool is therefore
     * `houses().concat(list().filter(hasTag('newsCustomer')))`, which is what customers() returns.
     */
    houses () { return this._houses }

    /** FEAT-275 (DEC-429): the paper-route houses' mailboxes, on the shoulder: satellite records plus `id` (the house), built with the houses. */
    mailboxes () { return this._mailboxes }

    /**
     * FEAT-295: the houses at route stops, built with them: { id (the stop), key, modelX, modelZ, baseY, modelYaw,
     * collision, floorY (the porch floor's top, where the halo stands), pad (its carve record, handed to the road with
     * the roster's), rect (the pad's rectangle) } — a PoiPhysics record, and the stop carries the same object as
     * `house`. A stop with none keeps its bare target (and its mailbox).
     */
    routeHouses () { return this._routeHouses }


    /** Every POI or house carrying `tag`. The tag-driven query systems ask instead of type-matching. */
    tagged (tag) {
        const out = this._list.filter(q => q.tags?.includes(tag))
        for (const h of this._houses) if (h.tags?.includes(tag)) out.push(h)
        return out
    }

    /**
     * Everyone who receives a newspaper: the houses, plus any roster POI tagged as a customer.
     * With `maxTier`, only those on that paper-route rung's route — stamped at or below it by
     * buildHouses. A customer past the outer band carries no stamp and is on no route.
     */
    customers (maxTier = null) {
        const all = this.tagged('newsCustomer')
        return maxTier == null ? all : all.filter(c => (c.paperTier ?? Infinity) <= maxTier)
    }

    /**
     * Every VIABLE pad the last build considered, before the roster picked from it. Read-only.
     *
     * This is where the window-invariance guarantee now lives (FEAT-60). A pad's position is still
     * a pure function of (seed, edge), so the pool is identical from any stream center — but WHICH
     * pads become POIs, and what type they are, is necessarily region-scoped: you cannot promise a
     * region two gas stations from decisions each edge makes alone. build() runs once per region on
     * the spawn, so selection is stable in play; the invariant that survives is this one.
     */
    pool () { return this._pool }

    /**
     * Place POIs across the routed network inside a circle, and hand the pads to the RoadSystem so
     * the terrain carve flattens them. Idempotent for the same (center, radius, seed).
     *
     * Cost: one pass over the region's graph edges, a handful of terrain/water samples per
     * candidate. Runs ONCE at story-mode entry (behind the loading screen), never in the frame loop.
     *
     * @param {Set<string>|null} [nodes] BUG-85: the main piece's node keys (world-validate.js
     *        `mainNodes`). An edge with a node outside it is on a STRANDED piece and hosts no POI.
     */
    build (center, radius, nodes = null) {
        const road = this._d.getRoad()
        if (!road || !center) return this._list
        const seed = this._d.getSeed()
        if (this._built && this._built.seed === seed
            && this._built.r === radius
            && Math.hypot(this._built.x - center.x, this._built.z - center.z) < 1e-6) return this._list

        // CLEAR THE PREVIOUS BUILD'S PADS FIRST. _evaluate's junction reject reads padReachNodes(),
        // which lists POI pads alongside junction pads — so a REBUILD (a new seed, a re-anchored
        // region) would site against the pads of the region it is replacing and produce a different,
        // history-dependent layout. Within one build there is no self-interference: pads are handed
        // over once at the end. Determinism means the answer depends on (seed, params, network) and
        // nothing else, including what this system did a minute ago.
        road.setPoiPads(null)

        const g = road.networkGraph()
        const p = this._d.getParams()
        const P = { ...POI_PARAMS, ...p }

        // Deterministic edge ORDER: the network Map's insertion order is a streaming artifact, so
        // sort by the canonical edge key. Placement is per-edge independent, but sorting keeps the
        // ids stable, which the map icons and the mission anchor both key off.
        const canon = _canonEdges(g)

        // PASS 1 — THE POOL. Every edge offers every pad it can seat, of every kind (FEAT-105: the
        // 14 x 8 lay-by, plus each bigger pad a roster model asks for), spaced poiPadSpacing apart
        // along it; nothing is rolled away. Each pad is a pure function of (seed, edge, kind), and
        // the population is not the tail of a coin flip (FEAT-60): pass 2 selects from this pool,
        // which is how a region can be guaranteed a gas station.
        const pool = []
        const seen = new Set()
        const wall = radius - REGION_MARGIN
        const edgeInWall = (id) => { const q = g.pos(id); return Math.hypot(q.x - center.x, q.z - center.z) <= wall }
        const inWall = (q) => Math.hypot(q.x - center.x, q.z - center.z) <= wall
        const offWall = new Set()           // BUG-128: pool pads on a road that leaves the wall (no POI stands on one)
        for (const e of canon) {
            const ek = `${e.ka}|${e.kb}`
            if (seen.has(ek)) continue      // networkGraph can list an edge twice (both run keys)
            seen.add(ek)
            let leaves = null               // BUG-128, below: once per edge, and only for an edge that has a pad
            for (const kind of padKinds(P)) for (const poi of this._padsOnEdge(road, e, P, seed, kind)) {
            // THE REGION CLIP IS A POST-FILTER, NEVER A REJECT TEST. Applied inside candidate
            // selection it would make WHICH arc position wins depend on the region center — and a
            // POI 400 m inside the wall then moved when the window moved. Window-invariance means
            // the edge decides where its POI goes; the region only decides whether it is kept.
            if (Math.hypot(poi.x - center.x, poi.z - center.z) > radius - poi.halfLen - 20) continue
            // FEAT-67: …and its EDGE must be one the mission planner can use. The planner drops any
            // edge with a node past the wall less REGION_MARGIN (mission.js buildGraphAdj), so a POI
            // standing on one posts offers no route can serve — owner-reported, seed 2987375593: a
            // general store 2403 m out on a 2500 m region showed cards with no route and no pay.
            // The newspaper customers already obey this exact rule (buildHouses); POIs now match.
            // Still a post-filter on (edge, region), so placement stays window-invariant.
            if (!edgeInWall(e.a) || !edgeInWall(e.b)) continue
            // BUG-128: …and its ROAD must stay inside the wall, not only its nodes, or no POI stands on it. The planner
            // drops an edge whose road bows out (mission.js edgeLeaves, the same 10 m test), so a POI on one could only
            // send a job out past the wall: 3873008110's one gas station stood on such a road and its fuel line never
            // planned (SM-INV-7). The radius bound above dates from before the wall; it let pads stand past the 2410 m
            // fade (a pump at 2443 m). The pad stays IN the pool, set aside: it is still a place the player drives, so
            // coverage siting keeps it in its sample (_assignRoster), and the pad record itself is unchanged.
            if ((leaves ??= edgeLeaves(road, e.a, e.b, inWall))) offWall.add(poi)
            // BUG-85: …and it must be on the MAIN piece. A stranded piece is inside the wall but no
            // road joins it to the spawn, so a POI there is a customer nobody can drive to.
            if (nodes && (!nodes.has(e.ka) || !nodes.has(e.kb))) continue
            pool.push(poi)
            }
        }

        // PASS 2 — THE ROSTER. Fill the ratified slots from the pool and discard the rest. The camp
        // rides at the end, off its own edge (FEAT-103), so no roster POI moves for it.
        const r = (q) => Math.hypot(q.x - center.x, q.z - center.z)
        const { posOf, adj } = buildGraphAdj(g, (q) => r(q) <= wall, nodes)
        const crossings = this._campCrossings(road, canon, r, wall, posOf, adj, P)
        const first = crossings.next().value ?? null
        // padReachNodes() BEFORE the pads are handed over: the junction ground _evaluate sited against, not these pads.
        const junctions = road.padReachNodes()
        const out = this._assignRoster(pool, center, seed, P, first, offWall, { road, junctions })
        const camp = first && this._evenRequisition(out, crossings, { x: center.x, z: center.z, r: radius, nodes }, seed, P)
        out.forEach((q, i) => { q.index = i })
        // FEAT-154: the barricade rows (the camp's at its pad, then one at every road out) and the
        // edge fade's return spots. Deterministic in (seed, network, center), like the camp.
        const campRow = camp ? this._barrierRow(road, road.edgeParData(camp.aId, camp.bId), camp.rowS, Math.sign(camp.s - camp.rowS), P) : []
        const rowsOf = new Map(camp ? [[camp.edge, campRow]] : [])   // road key → the barricades standing on that road
        this._barricades = [...campRow, ...this._edgeRows(road, canon, r, wall, adj, camp?.edge, P, rowsOf), ...this._stubRows(road, r, wall, P)]
        this._campRow = campRow   // FEAT-326 PROTOTYPE: moveCamp takes exactly these away
        this._returns = this._returnSpots(road, canon, r, wall - P.poiEdgeReturnM, adj, rowsOf, P)
        this._rowsOf = rowsOf   // DEC-540: returnPoint finds the row's own road through it
        // FEAT-326 PROTOTYPE (DEC-509): the camp's road's own rows at the wall, which its pad's row stands in for; moveCamp
        // puts them back when the camp leaves that road (a closed exit must not lose its barrier with the camp).
        this._campWallRows = camp ? this._edgeRows(road, canon, r, wall, adj, null, P, new Map(), camp.edge) : []

        this._list = out
        this._pool = pool
        this._built = { x: center.x, z: center.z, r: radius, seed }
        // FEAT-275 (DEC-429): each residence's mailbox, out on the shoulder, against `junctions` (above); the shoulder's
        // height is the road's and no pad reaches inside the shoulder edge (road.js POI_ROAD_FEATHER).
        for (const q of out) {
            // BUG-243 (DEC-589): a lay-by auto shop's pad is leveled with the road at its bay, then gets a driveway too.
            if (layByBay(q)) this._levelBay(road, q, P)
            // FEAT-302 (DEC-440): the driveway from the shoulder to the set-back pad. Nothing of the yard stands on it.
            q.drive = this._driveway(road, q, P, junctions)
            if (q.drive) q.satellites = q.satellites.filter(sat => {   // a trailer's level run only has to stay clear, not spaced
                const dr = driveAt(q, sat.x - q.x, sat.z - q.z)
                return !(dr.sd <= (dr.run ? 0 : SAT_SPOT_CLEAR) + satReach(sat.key))
            })
            // FEAT-318 (DEC-474): every POI that answers the brake and brings no PARK box of its own (nor a drop zone)
            // parks on the shoulder in front of it. Nothing of its yard stands in the strip.
            if (!q.park && !q.drop && (q.jobs || q.type === 'momsHouse')) {
                q.park = this._shoulderStrip(road, q)
                q.satellites = q.satellites.filter(sat => !overDropZone(q, sat.x, sat.z, SAT_SPOT_CLEAR + satReach(sat.key), q.park))
            }
            const mb = this._residenceMailbox(road, q, P, seed, junctions)
            if (mb) q.satellites.push(mb)
        }
        road.setPoiPads(out)
        // FEAT-71: stand the yard on the CARVED ground, which only exists now the pads are handed
        // over. It is not q.y: the bench sits roadClearanceMargin under the pad's design top, and
        // the road-side strip blends with the shoulder by a few cm.
        const ground = this._d.getTerrain?.()
        if (ground?.analyticHeight) {
            for (const q of out) for (const sat of q.satellites) if (!sat.onRoad) sat.y = ground.analyticHeight(sat.x, sat.z) + sat.lift
        }
        return out
    }

    /**
     * BUG-243 (DEC-589, "level the pad with the road at the bay"): _evaluate set the lay-by pad at the road's top at the
     * shoulder edge level with the pad's MIDDLE; the service bay stands 3.45 m along, so on a 14.6 % road the pad missed
     * the road there by 0.5 m. Re-pin q.y to the road's top level with the bay's center. NOT held to poiMaxCutFill: that
     * cap chose the site, at the old height; clamped to it, 5 of 38 lay-by shops kept a 0.1-0.4 m miss and the lip the
     * owner ruled out (2026-12-02 measurement), so the bench may run up to road grade x 3.45 m past it.
     * Runs after the type is drawn and before setPoiPads, on the same window-free inputs as _evaluate.
     */
    _levelBay (road, q, P) {
        const b = dropZoneWorld(q, q.park), u = (b.x - q.x) * q.tx + (b.z - q.z) * q.tz, e = P.roadHalfWidth + P.roadShoulderWidth
        const y = road.sampleRoadTopY(q.roadX + q.tx * u + q.nx * e, q.roadZ + q.tz * u + q.nz * e)
        if (y == null || !isFinite(y)) return
        q.baseY += y - q.y
        q.y = y
    }

    /**
     * FEAT-302 (DEC-440, DEC-498): lay-by POI `q`'s driveway record for road-carve.js driveAt, or null (no set-back and not a lay-by auto shop, or the
     * camp, whose pad keeps the road's height). Three shapes, each a sentence of the owner's:
     *   RESIDENCE ("for a lone trailer home it should just be a parallel driveway thats level with the home but the ends
     *     should slope to meet the road"): a RUN poiDriveRunW deep along the pad's straight front edge, level with the
     *     home (it straddles the edge: the 1.6 m in front of a pad is graded level too, PAD_RIM_HOLD), and two RAMPS
     *     from its ends down (or up) to the road, crossing the set-back at 45° outward (27°, or straight across, on a
     *     steeper road), so the truck turns in at one end, runs along the front of the home and leaves at the other.
     *   LOT ("we also need the driveway to meet up with the poi parking lot if it has one"): the model's `lot` gets a
     *     driveway as wide as the lot, park boxes and pump zones together, running from the asphalt edge onto the pad to
     *     the lot's road-side edge when the lot is `paved` (the gas station's slab), or over the whole lot when it is bare
     *     pad (the general store's stalls: the driveway IS the lot), so every stall opens straight onto it.
     *   Any other POI: one poiDriveW mouth at the pad's middle (or across its park box and pump zones).
     * Every mouth flares by poiDriveFlare at the road. A residence whose ramps would land on a junction, another road or
     * no road, or climb steeper than poiRampGrade (a level home beside a steep road), falls back to the middle mouth. BUG-320:
     * every shape must also land DRIVE_END_MIN off the pad front and keep DRIVE_GRADE_MAX / DRIVE_TILT_MAX. `fit` says which
     * shape stood; 'none' when not even the last did (the set-back search, _siteAt, rejects such a candidate, so only a
     * junction the search did not see leaves one, and test/poi-driveway.mjs fails on it).
     */
    _driveway (road, q, P, junctions = []) {
        const setback = q.setback ?? 0
        if (!(setback > 0) && !layByBay(q)) return null   // BUG-243 (DEC-589): a lay-by auto shop's mouth spans its bay
        const spec = PROP_MODELS[q.modelKey]
        const yaw = q.modelYaw ?? q.yaw ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw)
        const along = Math.abs(q.tx * cs - q.tz * sn) >= Math.SQRT1_2   // the model's X runs along the road
        const ox = (q.modelX ?? q.x) - q.x, oz = (q.modelZ ?? q.z) - q.z
        const box = b => {   // a model-frame box → its span along the road (lo, hi) and its road-side edge (v)
            const cx = ox + b.x * cs + b.z * sn, cz = oz - b.x * sn + b.z * cs, u = cx * q.tx + cz * q.tz, v = cx * q.nx + cz * q.nz
            const hu = along ? b.halfX : b.halfZ, hv = along ? b.halfZ : b.halfX
            return { lo: u - hu, hi: u + hu, v: v - hv, far: v + hv }
        }
        const w = P.poiDriveW / 2, flare = P.poiDriveFlare ?? 0, v1 = -q.halfWid
        const D = v1 - this._edgeV(q, P, 0)   // the pad's near side to the asphalt edge, at its middle
        const middle = () => {
            let lo = Infinity, hi = -Infinity, vEnd = v1
            for (const b of [q.park, ...(q.pumpZones ?? []), spec?.lot]) if (b) { const s = box(b); lo = Math.min(lo, s.lo); hi = Math.max(hi, s.hi) }
            if (spec?.lot) { const b = box(spec.lot); vEnd = Math.max(v1, spec.lot.paved ? b.v : b.far) }
            let u = 0, hw = w
            if (hi > lo) { u = (lo + hi) / 2; hw = Math.max(w, (hi - lo) / 2) }
            hw = Math.min(hw, q.halfLen)
            u = Math.max(-q.halfLen + hw, Math.min(q.halfLen - hw, u))
            return [{ u, hw, flare, shear: 0, vEnd }]
        }
        const shapes = []
        if (spec?.tags?.includes('residence')) {
            // The run straddles the pad's front edge, half on the pad and half on the PAD_RIM_HOLD band the carve keeps
            // level in front of it, so the home keeps most of its front yard. The ramps land on that edge. 45° first; a steep road makes the far mouth climb more
            // than the longer ramp gains, so then 27°, then straight across (a squared U), before giving up on the run.
            const L = q.halfLen - (P.poiPadCornerR ?? 0), c = L - w, run = { run: true, u0: -L, u1: L, v0: v1 - 1.5, v1: v1 - 1.5 + (P.poiDriveRunW ?? 3) }
            for (const sh of [D, D / 2, 0]) shapes.push(['parallel', [run,
                { u: -c - sh, hw: w, flare, shear: sh, vEnd: v1 }, { u: c + sh, hw: w, flare, shear: -sh, vEnd: v1 }]])
        }
        shapes.push([spec?.lot ? 'lot' : 'middle', middle()])
        for (const [fit, parts] of shapes) {
            const d = this._driveEdges(road, q, P, parts, junctions)
            const t = { ...q, drive: { ...d, parts } }
            const edgeAt = u => d.vs[Math.max(0, Math.min(d.vs.length - 1, Math.round((u - d.us[0]) / ((d.us.at(-1) - d.us[0]) || 1) * (d.vs.length - 1))))]
            for (const p of parts) {
                if (p.run || !d.ok) continue
                // BUG-320: the mouth's road end stands DRIVE_END_MIN off the pad front across its whole width. On an angled
                // pad the edge swings toward the pad at one end: a ramp sized from the middle's set-back landed on a sliver
                // there (0.1 m deep), its gravel short of the asphalt and its surface 35 % steep, 58 % across.
                for (let u = p.u - p.hw - p.flare; u <= p.u + p.hw + p.flare + 1e-6 && d.ok; u += 0.5) if (v1 - edgeAt(u) < DRIVE_END_MIN) d.ok = false
                // The design surface (driveAt, the carve) along the mouth's centerline: a 1/16 step no steeper than the
                // shape's grade (a residence's ramp poiRampGrade: smoothstep's steepest is 1.5x its mean; any other mouth
                // DRIVE_GRADE_MAX), and no cross slope over DRIVE_TILT_MAX or the road's own grade at the mouth + 2.5 %
                // (test/poi-driveway.mjs reads the same limits on the carved ground).
                const v0 = edgeAt(p.u), L = Math.hypot(v1 - v0, p.shear), ex = p.shear / L, ev = (v1 - v0) / L
                // BUG-341: the ramp is as wide as the truck, square across its run. D is the depth at the pad's MIDDLE; at the near
                // end of a 30° pad the road is a third as far, and the same slant ran the ramp 75° off straight-in: a 1 m strip
                // on the side of its own fill (60 % across on the ground, which this design surface does not show). Then D / 2.
                if (2 * p.hw * ev < DRIVE_RAMP_W) d.ok = false
                const y = (u, v) => { const dr = driveAt(t, q.tx * u + q.nx * v, q.tz * u + q.nz * v, false); return dr.y - P.roadClearanceMargin * dr.s }
                const gMax = fit === 'parallel' ? (P.poiRampGrade ?? 0.15) : DRIVE_GRADE_MAX
                const roadG = Math.abs(d.ys.at(-1) - d.ys[0]) / ((d.us.at(-1) - d.us[0]) || 1)
                let prev = null
                for (let i = 0; i <= 16 && d.ok; i++) {
                    const f = i / 16, u = p.u + p.shear * f, v = v0 + (v1 - v0) * f, h = y(u, v)
                    if (prev != null && Math.abs(h - prev) / (L / 16) > gMax) d.ok = false
                    if (Math.abs(y(u + ev, v - ex) - y(u - ev, v + ex)) / 2 > Math.max(DRIVE_TILT_MAX, roadG + 0.025)) d.ok = false
                    prev = h
                }
            }
            if (fit === 'parallel' && d.ok) {
                // Its ramps reach past the band _evaluate keeps dry (DEC-069): a wet ramp, the next shape.
                const water = this._d.getWater?.()
                for (let a = -d.reach; a <= d.reach && d.ok && water; a += 0.5) for (let b = -d.reach; b <= 0 && d.ok; b += 0.5) {
                    const x = q.x + q.tx * a + q.nx * b, z = q.z + q.tz * a + q.nz * b
                    if (driveAt(t, x - q.x, z - q.z).sd <= 0 && (water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel)) d.ok = false
                }
            }
            // BUG-320: a shape that fails is never kept; the last one failing too is 'none' (the set-back search,
            // _siteAt, tries the middle mouth on every candidate, so a sited pad does not reach it).
            if (d.ok) return { ...d, parts, fit }
            if (fit !== 'parallel') return { ...d, parts, fit: 'none' }
        }
    }

    /**
     * FEAT-302: the road end of `parts`, sampled every meter over every mouth (u0 − hw − flare … u0 + shear + hw + flare):
     * from the nominal ribbon edge, step to where the nearest road's ribbon edge really is (twice: a bend's edge is not
     * straight across a lot-wide mouth). There, the asphalt's top and its cross slope over the last half meter (the
     * road's normal: crown + camber). `ok` when every sample's nearest road is the pad's own, inside the asphalt's
     * reach, clear of junction ground. `reach`: the farthest driveway point from the pad centre (road.js bounds).
     */
    _driveEdges (road, q, P, parts, junctions) {
        const halfW = P.roadHalfWidth ?? 5, vN = u => this._edgeV(q, P, u)
        const own = road.queryNearest(q.roadX ?? q.x, q.roadZ ?? q.z, halfW + 2)?.runKey
        let lo = Infinity, hi = -Infinity, reach = 0, ok = true
        for (const p of parts) {
            if (p.run) { reach = Math.max(reach, Math.hypot(Math.max(-p.u0, p.u1), p.v1)); continue }
            const a = Math.min(p.u, p.u + p.shear) - p.hw - p.flare, b = Math.max(p.u, p.u + p.shear) + p.hw + p.flare
            lo = Math.min(lo, a); hi = Math.max(hi, b); reach = Math.max(reach, Math.hypot(Math.max(-a, b), Math.min(vN(a), vN(b))))
        }
        const n = Math.max(2, Math.ceil(hi - lo)), us = [], vs = [], ys = [], gs = []
        for (let i = 0; i <= n; i++) {
            const uu = lo + (hi - lo) * i / n
            const v0 = vN(uu)
            let v = v0, nr = null
            for (let it = 0; it < 2; it++) {
                const x = q.x + q.tx * uu + q.nx * v, z = q.z + q.tz * uu + q.nz * v
                nr = road.queryNearest(x, z, halfW + q.setback + 8)
                if (!nr?.point) continue
                // BUG-320: a step along the PAD's normal moves off the road by cos(its angle to the road's normal): on a 30°
                // pad, divide by it (a Newton step), or two steps leave the edge up to 0.12 m short (a 30° pad on a bend).
                const ex = x - nr.point.x, ez = z - nr.point.z, dist = Math.hypot(ex, ez)
                v += (halfW - dist) / Math.max(0.5, (q.nx * ex + q.nz * ez) / Math.max(dist, 1e-6))
            }
            const at = vv => road.sampleRoadTopY(q.x + q.tx * uu + q.nx * vv, q.z + q.tz * uu + q.nz * vv)
            const y = at(v), yIn = at(v - 0.5), good = y != null && isFinite(y)
            const x = q.x + q.tx * uu + q.nx * v, z = q.z + q.tz * uu + q.nz * v
            if (!good || !nr?.point || (own && nr.runKey !== own) || Math.abs(v - v0) > 3
                || junctions.some(nd => Math.hypot(nd.x - x, nd.z - z) <= nd.reach)) ok = false
            us.push(uu); vs.push(v); ys.push(good ? y : q.roadY); gs.push(good && yIn != null && isFinite(yIn) ? (y - yIn) / 0.5 : 0)
        }
        return { us, vs, ys, gs, reach, ok }
    }

    /**
     * BUG-315 (DEC-673): where the pad-normal line at pad coordinate `u` meets the asphalt edge, as a v in the pad's frame,
     * taking the road straight at the pad (_driveEdges then steps to the real edge). An angled pad's edge runs diagonally
     * across its frame; a square one's is v1 − (poiPadGap + set-back + shoulder) at every u.
     */
    _edgeV (q, P, u) {
        const rnx = q.rnx ?? q.nx, rnz = q.rnz ?? q.nz
        const lat = (q.x - (q.roadX ?? q.x)) * rnx + (q.z - (q.roadZ ?? q.z)) * rnz
        return ((P.roadHalfWidth ?? 5) - lat - u * (q.tx * rnx + q.tz * rnz)) / (q.nx * rnx + q.nz * rnz)
    }

    /**
     * FEAT-275 (DEC-429): a residence's mailbox, on the road SHOULDER at one end of its pad, where the pad meets the
     * road: "bring larrys and mom's boxes out to the road ... It's okay if they don't sit on the pad, just align them
     * to the earthwork ... they should be on the shoulder. Every residence that is not an RV". At the pad end the
     * seed picks; a blocked end tries the other, then slides along the road. Null for an RV (the model's `rv`
     * flag), a non-residence, or no viable spot. `junctions`: padReachNodes() before the POI pads are handed over.
     */
    /**
     * FEAT-318 (DEC-474): POI `q`'s shoulder strip, SPOT_LEN along the road by SPOT_DEPTH across, its inner edge
     * SPOT_CLEAR off the paved edge, in front of the pad. It is straight along the road's tangent at the pad, so on a bend its inner
     * corners swing toward the lane: it steps out by however far the nearest road comes inside that edge. The shoulder
     * is 3.1 m to the pad's near edge, so the strip reaches ~0.5 m onto the pad; where the model stands on that edge
     * (a barn on its farm pad), the strip slides along the road, 0.5 m at a time, to the first place clear of it.
     * Returned in the MODEL frame, as an authored PARK box is, so dropZoneWorld, overDropZone, towSeat and the curtain
     * read it as one.
     */
    _shoulderStrip (road, q) {
        const edge = (RANGER_PARAMS.roadHalfWidth ?? 5) + SPOT_CLEAR, hl = SPOT_LEN / 2, hd = SPOT_DEPTH / 2
        const yaw = q.modelYaw ?? q.yaw ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw)
        // BUG-315 (DEC-673): the strip lies along the ROAD (rtx..), which an angled pad's model does not: it then carries
        // `dyaw`, its turn off the model frame (dropZoneWorld / overDropZone read it), and is tested as a turned box.
        const tx = q.rtx ?? q.tx, tz = q.rtz ?? q.tz, nx = q.rnx ?? q.nx, nz = q.rnz ?? q.nz
        const dyaw = q.padYaw ? Math.atan2(-tz, tx) - yaw : 0
        const along = Math.abs(tx * cs - tz * sn) >= Math.SQRT1_2   // the road runs along the model's X
        const c = q.collision, cube = POI_PARAMS.poiCubeSize
        const solids = c?.boxes ?? [{ c: null, s: c?.size ?? [cube, cube, cube] }]
        // The slide may carry the strip past the pad's end, onto plain shoulder, but always keeps it beside the pad (a
        // 0.5 m overlap): a broadside barn (12.1 m) fills its whole 14 m lay-by front, so its strip clears at 12.35 m of
        // the 12.5 m slide — a coarser step than 0.5 m missed it and left the strip in the barn.
        const slide = (q.halfLen ?? hl) + hl - 0.5
        let first = null
        for (let k = 0; k <= 2 * Math.floor(slide / 0.5); k++) {
            const a = (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.5   // 0, 0.5, −0.5, 1, −1 …
            let lat = edge + hd
            for (let k = 0; k < 3; k++) {
                let need = 0
                for (const u of [a - hl, a, a + hl]) {
                    const x = q.roadX + tx * u + nx * (lat - hd), z = q.roadZ + tz * u + nz * (lat - hd)
                    const nr = road.queryNearest(x, z, edge + 1)
                    if (nr?.point) need = Math.max(need, edge - Math.hypot(nr.point.x - x, nr.point.z - z))
                }
                if (need <= 0.01) break
                lat += need + 0.05
            }
            // world center → the model frame: local x along (cos y, −sin y), local z along (sin y, cos y)
            const wx = q.roadX + tx * a + nx * lat - (q.modelX ?? q.x), wz = q.roadZ + tz * a + nz * lat - (q.modelZ ?? q.z)
            const box = dyaw ? { x: wx * cs - wz * sn, z: wx * sn + wz * cs, halfX: hl, halfZ: hd, dyaw, strip: true }
                : { x: wx * cs - wz * sn, z: wx * sn + wz * cs, halfX: along ? hl : hd, halfZ: along ? hd : hl, strip: true }
            first ??= box
            const hits = dyaw
                ? solids.some(b => rectsOverlap({ x: box.x, z: box.z, hw: hl, hd, cs: Math.cos(dyaw), sn: Math.sin(dyaw) },
                    { x: b.c?.[0] ?? 0, z: b.c?.[2] ?? 0, hw: b.s[0] / 2 + SOLID_SPOT_CLEAR, hd: b.s[2] / 2 + SOLID_SPOT_CLEAR, cs: 1, sn: 0 }))
                : solids.some(b => Math.abs((b.c?.[0] ?? 0) - box.x) < b.s[0] / 2 + box.halfX + SOLID_SPOT_CLEAR
                                && Math.abs((b.c?.[2] ?? 0) - box.z) < b.s[2] / 2 + box.halfZ + SOLID_SPOT_CLEAR)
            if (!hits) return box
        }
        return first   // nowhere clear along the pad: test/story-start-clear.mjs names it
    }

    _residenceMailbox (road, q, P, seed, junctions) {
        if (!q.tags?.includes('residence') || !q.halfLen || PROP_MODELS[q.modelKey]?.rv) return null
        const end = hash32(`poi-mailbox-end:${seed}:${q.id}`) & 1 ? 1 : -1
        const arcs = [0, 1.5, 3, -1.5, 4.5, -3].flatMap(du => [end, -end].map(sg => q.s + sg * (q.halfLen + du)))
        return this._shoulderMailbox(road, q, arcs, P, seed, junctions)
    }

    /**
     * FEAT-275 (DEC-429): a mailbox on the road SHOULDER beside `site` ({ id, aId, bId, side }), at the first arc of
     * `arcs` that passes. The post stands poiMailboxInset inside the shoulder's outer edge (7.0 m off the centerline;
     * the lane ends at 5.0), door (-Z) to the road. Rejected: a bore, junction ground (`junctions`), any road nearer
     * than this offset (another road, or a hairpin of its own), water. Its height is sampleRoadTopY: inside the road footprint that IS the surface the
     * truck drives on (main.js _groundSampleY), so the base sits on it (`onRoad`: the yard's analyticHeight
     * re-seat, the carved dirt 0.25 m under it, leaves it alone). A knockable satellite like the lawn furniture:
     * knocked, it lies where it fell until its terrain chunk streams out (FEAT-317, DEC-473), then stands again; nothing is saved.
     */
    _shoulderMailbox (road, site, arcs, P, seed, junctions) {
        const ed = site.aId != null && road.edgeParData(site.aId, site.bId)
        if (!ed?.centerline) return null
        const cl = ed.centerline, water = this._d.getWater?.()
        const lat = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5) - P.poiMailboxInset
        for (const s of arcs) {
            if (road.tunnelSpanAt?.(ed.key, s)) continue
            const cp = cl.pointAt(s), ct = cl.tangentAt(s)
            const tl = Math.hypot(ct.x, ct.z) || 1
            const nx = ct.z / tl * site.side, nz = -ct.x / tl * site.side
            const x = cp.x + nx * lat, z = cp.z + nz * lat
            if (junctions.some(nd => Math.hypot(nd.x - x, nd.z - z) <= nd.reach)) continue
            if (overDropZone(site, x, z, SAT_SPOT_CLEAR + satReach(mailboxKey(seed, site.id)), site.park)) continue   // FEAT-318: never in the POI's parking strip
            if (site.drive && driveAt(site, x - site.x, z - site.z).sd <= SAT_SPOT_CLEAR + satReach(mailboxKey(seed, site.id))) continue   // FEAT-302: never in the driveway's mouth
            // The nearest road must be THIS one at THIS offset: another road, or the own run doubling back (a
            // hairpin shares the run key, so _otherRoadNear passes it), would put the box on that road's lane.
            const nr = road.queryNearest(x, z, lat + 2.5)
            if (!nr?.point || Math.abs(Math.hypot(nr.point.x - x, nr.point.z - z) - lat) > 0.5) continue
            if (water && (water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel)) continue
            const y = road.sampleRoadTopY(x, z)
            if (y == null || !isFinite(y)) continue
            // BUG-277: the base is flat on the ground only where the shoulder is: on a steep grade under a bank the
            // ground 15 cm from the post can sit 6–7 cm off its base (test/mailbox-census.mjs's 5 cm rule), so slide on.
            if ([[0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]].some(([ox, oz]) => !(Math.abs(road.sampleRoadTopY(x + ox, z + oz) - y) <= MAILBOX_BASE_TOL))) continue
            return { key: mailboxKey(seed, site.id), x, y, z, lift: 0, yaw: Math.atan2(nx, nz), onRoad: true,
                     variant: hash32(`poi-mailbox-paint:${seed}:${site.id}`) & 0x7fffffff }
        }
        return null
    }

    // ── newspaper customers (FEAT-61) ───────────────────────────────────────────────────────
    /**
     * Place the region's newspaper customers: roadside delivery targets in road-distance bands
     * around Larry's house, each stamped with the paper-route rung it serves (`paperTier`). Call
     * AFTER build() — Larry is where the bands are measured from, and mom (a roster POI) is a
     * customer too.
     *
     * Deliberately NOT the pad path. A customer is a thing you throw at from the road: no bench is
     * carved, no earthwork is billed, and nothing here reaches setPoiPads(). The whole FEAT-46
     * determinism guarantee — that a seed's road surface is identical with and without story mode —
     * is untouched by this feature because it never writes to the carve at all.
     */
    buildHouses (center, radius, nodes = null) {
        const road = this._d.getRoad()
        if (!road || !center) return this._houses
        const P = { ...POI_PARAMS, ...this._d.getParams() }
        // FEAT-295: every site is judged on the ground with the roster's pads alone (the last build's house pads off),
        // so a rebuild sees what the first build saw.
        road.setPoiPads(this._list)

        // Same canonical edge order as build(), for the same reason: the Map's order is a streaming
        // artifact, and ids have to be stable across windows.
        const g = road.networkGraph()
        const canon = _canonEdges(g)

        // THE WALL (FEAT-61 Phase E2). A customer's edge must lie WHOLLY inside the region, because
        // the route is routed on the same region-filtered graph the missions are: an edge with one
        // node past the wall is dropped from that graph, so a house on it is a person the tour can
        // never reach — the paper route would simply skip them, silently and forever. Measured on
        // seed 6, three of the sixteen customers were exactly this.
        //
        // This is the one place the ratified "count is hard, distance relaxes" rule has to yield.
        // The distance cannot relax past the wall, because past the wall there is no route.
        const wall = radius - REGION_MARGIN
        const nodeInside = (id) => {
            const p = g.pos(id)
            return Math.hypot(p.x - center.x, p.z - center.z) <= wall
        }

        // Every viable site on every edge, in canonical order. Window-invariant for the same reason
        // pads are: a site's position is a pure function of (seed, edge, step index), and the band
        // below is a POST-FILTER, never a reject test.
        const cands = []
        const seen = new Set()
        for (const e of canon) {
            const ek = `${e.ka}|${e.kb}`
            if (seen.has(ek)) continue
            seen.add(ek)
            if (!nodeInside(e.a) || !nodeInside(e.b)) continue
            if (nodes && (!nodes.has(e.ka) || !nodes.has(e.kb))) continue   // BUG-85: main piece only
            this._placeHousesOnEdge(road, e, P, cands)
        }

        // FILL THE LADDER, INNERMOST BAND FIRST — in ROAD meters from Larry's door (owner,
        // 2026-10-15; replaced the 2026-08-11 straight-line rings round the region center, which put
        // Larry on the first ring's edge on seed 1097699782 and drew a 7.1 km four-house route).
        //
        // The bands are cumulative (distance, count) quotas — 4 within 1 km of road, 9 within 2 km,
        // 12 within 3 km, 15 within 5 km — and each pass TOPS UP the previous one rather than
        // re-picking. A band the network cannot fill BORROWS the nearest sites past its edge (below).
        // Each house is STAMPED with the rung it was added for (`paperTier`), and a rung's route is
        // everyone stamped at or below it: who is on a route is decided HERE, once,
        // and the planner only orders them. SM-INV-12's nesting is therefore true by construction —
        // the route grows, it never moves. Every house is placed, always; the tier only decides
        // who is on today's route. Only when even the outer band runs dry does a rung stay short.
        //
        // Distance is measured on the planner's own split graph (roadDistFromLarry), so "1 km from
        // Larry" here is the same drive the route will price. No Larry, no route, no houses.
        const larry = this._list.find(q => q.type === 'larrysHouse')
        // Roster POIs that also take a paper (mom). They are stamped like a house and count toward
        // the band they fall in; a stamp from a previous build is cleared first.
        const roster = this._list.filter(q => q.tags?.includes('newsCustomer'))
        for (const q of roster) delete q.paperTier
        const dist = larry ? roadDistFromLarry(road, larry, [...cands, ...roster],
            { x: center.x, z: center.z, r: radius, nodes }, REGION_MARGIN) : null
        if (!dist) { this._houses = []; this._mailboxes = []; this._routeHouses = []; return this._houses }
        let picked = []
        for (const rung of houseRungs()) {
            const inBand = (q) => (dist.get(q.id) ?? Infinity) <= rung.d
            for (const q of roster) if (q.paperTier == null && inBand(q)) q.paperTier = rung.tier
            const own = roster.filter(q => q.paperTier != null).length
            const had = new Set(picked.map(q => q.id))
            let band = cands.filter(inBand)
            // A SHORT BAND BORROWS (owner, 2026-10-15): the count holds and the distance relaxes as
            // little as it can — the nearest-by-road sites just past the band's edge, never past the
            // outer band. Measured on seed 6 (@4500,600) the 1 km band held ONE viable site; hard,
            // rung one was a one-stop route; borrowing makes it four houses out to 1.93 km.
            const short = rung.n - own - picked.length - band.filter(q => !had.has(q.id)).length
            if (short > 0) {
                const outer = houseRungs().at(-1).d
                const past = cands.filter(q => !had.has(q.id) && !inBand(q) && (dist.get(q.id) ?? Infinity) <= outer)
                    .sort((a, b) => dist.get(a.id) - dist.get(b.id))
                band = band.concat(past.slice(0, short))
            }
            picked = this._pickSpread(band, Math.max(0, rung.n - own), P.poiHouseMinSep, picked)
            for (const q of picked) if (!had.has(q.id)) q.paperTier = rung.tier
            if (picked.length + own < rung.n) {
                console.warn(`[poi] the ${rung.d | 0} m road band holds only ${band.length} viable house`
                    + ` sites (${cands.length} region-wide) — placed ${picked.length + own}/${rung.n} customers`)
            }
        }

        picked.forEach((q, i) => { q.index = i; q.type = 'house'; q.tags = ['newsCustomer'] })
        this._houses = picked
        // FEAT-275 (DEC-429, the orchestrator's reading of "About 30% can remain just boxes"): every route house keeps
        // a box, on the shoulder in front of its target, like a residence's. Junction ground only: the POI pads are
        // in padReachNodes() by now, and a route house is not one of them.
        const story = road.storyPadReach()
        const junctions = road.padReachNodes().filter(nd => !story.some(p => p.x === nd.x && p.z === nd.z))
        const seed = this._d.getSeed()
        this._mailboxes = []
        for (const h of picked) {
            const mb = this._shoulderMailbox(road, h, [0, 1.5, -1.5, 3, -3].map(d => h.s + d), P, seed, junctions)
            if (mb) this._mailboxes.push({ ...mb, id: h.id })   // id: the house it serves
        }
        // FEAT-295: a house at each stop, on its own pad, in stop order (the first to claim ground keeps it). The stop
        // does not move.
        const rosterPads = this._list.filter(q => q.halfLen)
        this._routeHouses = []
        for (const h of picked) {
            h.house = this._routeHouse(road, h, P, seed, junctions, rosterPads)
            if (h.house) this._routeHouses.push(h.house)
        }
        road.setPoiPads([...this._list, ...this._routeHouses.map(r => r.pad)])
        return picked
    }

    /**
     * FEAT-295: a house for route stop `h`, its porch to the road and the porch floor's center ON the stop's target
     * (h.x, h.z, poiHouseLat off the centerline), so the scored point does not move and a paper resting on the porch
     * scores best. The model is drawn from ROUTE_HOUSE_POOL by (seed, stop); one that does not fit gives way to the
     * next in the pool. Null when none fits: the stop keeps its bare target and its mailbox.
     *
     * Its PAD is a residence's: from poiPadGap past the shoulder back to the house's back eave, poiRouteHouseSideYard
     * past each gable, flat at the road's top at the shoulder edge (the carve sinks it roadClearanceMargin, which is
     * where the house stands: BUG-91's rule). It must stay inside poiMaxCutFill of the ground, off junction aprons,
     * roster pads (a rim hold and a meter apart), water, other roads, and other route houses' pads; the house itself
     * (its boxes + poiRouteHouseMargin) keeps off every road's shoulder.
     */
    _routeHouse (road, h, P, seed, junctions, rosterPads) {
        const pool = modelsTagged(ROUTE_HOUSE_POOL)
        const terrain = this._d.getTerrain?.(), water = this._d.getWater?.()
        if (!pool.length || h.yaw == null || !terrain?.analyticHeight) return null
        const edgeLat = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5), lat = P.poiHouseLat
        const topY = road.sampleRoadTopY(h.x - h.nx * (lat - edgeLat), h.z - h.nz * (lat - edgeLat))
        if (topY == null || !isFinite(topY)) return null
        const m = P.poiRouteHouseMargin, sn = Math.sin(h.yaw), cs = Math.cos(h.yaw)
        const k0 = hash32(`poi-route-house:${seed}:${h.id}`) % pool.length
        for (let i = 0; i < pool.length; i++) {
            const key = pool[(k0 + i) % pool.length]
            const col = PROP_MODELS[key].collision, pc = col.boxes[PROP_MODELS[key].porch]
            // the origin that puts the porch center on the target (model −Z to the road: yaw = atan2(nx, nz))
            const X0 = h.x - (pc.c[0] * cs + pc.c[2] * sn), Z0 = h.z - (-pc.c[0] * sn + pc.c[2] * cs)
            const world = (lx, lz) => [X0 + lx * cs + lz * sn, Z0 - lx * sn + lz * cs]
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
            for (const b of col.boxes) {
                x0 = Math.min(x0, b.c[0] - b.s[0] / 2 - m); x1 = Math.max(x1, b.c[0] + b.s[0] / 2 + m)
                z0 = Math.min(z0, b.c[2] - b.s[2] / 2 - m); z1 = Math.max(z1, b.c[2] + b.s[2] / 2 + m)
            }
            // the pad, in the model's frame: near edge poiPadGap past the shoulder, far edge the house's back
            const pz0 = pc.c[2] - (lat - edgeLat - P.poiPadGap)
            const px0 = x0 - P.poiRouteHouseSideYard, px1 = x1 + P.poiRouteHouseSideYard
            const [cx, cz] = world((px0 + px1) / 2, (pz0 + z1) / 2)
            const pad = { x: cx, z: cz, y: topY, tx: cs, tz: -sn, halfLen: (px1 - px0) / 2, halfWid: (z1 - pz0) / 2, cornerR: P.poiPadCornerR }
            const rect = { x: cx, z: cz, hw: pad.halfLen, hd: pad.halfWid, sn, cs }
            if (this._routeHouses.some(o => rectsOverlap(o.rect, { ...rect, hw: rect.hw + 1, hd: rect.hd + 1 }))) continue
            const nu = Math.ceil((px1 - px0) / 1.5), nv = Math.ceil((z1 - pz0) / 1.5)
            let ok = true
            for (let a = 0; a <= nu && ok; a++) for (let b = 0; b <= nv; b++) {
                const lx = px0 + (px1 - px0) * a / nu, lz = pz0 + (z1 - pz0) * b / nv
                const [x, z] = world(lx, lz)
                const y = terrain.analyticHeight(x, z)
                const inHouse = lx >= x0 && lx <= x1 && lz >= z0
                const nr = road.queryNearest(x, z, inHouse ? edgeLat + m : edgeLat)
                if (!isFinite(y) || Math.abs(y - topY) > P.poiMaxCutFill
                    || (nr && (inHouse || nr.runKey !== h.runKey))
                    || junctions.some(nd => Math.hypot(nd.x - x, nd.z - z) <= nd.reach)
                    || rosterPads.some(q => padSd(q, x - q.x, z - q.z) <= PAD_RIM_HOLD + 1)
                    || (water && (water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel))) { ok = false; break }
            }
            if (!ok) continue
            const baseY = topY - P.roadClearanceMargin
            return { id: h.id, key, variant: hash32(`poi-route-house-paint:${seed}:${h.id}`) & 0x7fffffff, modelX: X0, modelZ: Z0, baseY, modelYaw: h.yaw, collision: col,
                     floorY: baseY + pc.c[1] + pc.s[1] / 2, pad, rect }
        }
        return null
    }

    /**
     * Walk one edge at poiHouseSpacing and push every viable customer site onto `out`.
     *
     * Several per edge is the point — an edge is ~640 m, and one target per edge is both too few
     * (15 customers inside 1 km is unreachable) and wrong-looking (a road where every house is
     * exactly one house apart). The per-edge PRNG jitters each step so the spacing does not read as
     * a ruler, and the stream is keyed to the edge alone, so the sites are identical from any window.
     *
     * THIS IS THE POOL, NOT THE ROSTER — the same shape build() uses for pads (gather every viable
     * site, then select). So the walk should be GENEROUS: a rejected step is a step the selection
     * never gets to consider, and _evaluateHouse rejects most of them (a target circle needs
     * naturally flat ground, because unlike a pad nothing carves it flat for you). See the
     * measurement on poiHouseSpacing for what the step size is actually worth.
     */
    _placeHousesOnEdge (road, e, P, out) {
        const ed = road.edgeParData(e.a, e.b)
        if (!ed || !ed.centerline) return
        const off = ed.arcOffset ?? 0
        const L = ed.arcLength ?? ed.centerline.length
        const clear = P.poiEndClearM
        if (!(L > 2 * clear + P.poiHouseSpacing)) return

        const rnd = mulberry32(hash32(`poi-house:${this._d.getSeed()}:${e.ka}|${e.kb}`))
        const span = L - 2 * clear
        const steps = Math.floor(span / P.poiHouseSpacing)
        for (let k = 0; k < steps; k++) {
            // Jitter inside the step, never across it, so two neighbors can never collapse together.
            const s = off + clear + (k + 0.15 + rnd() * 0.7) * P.poiHouseSpacing
            // Side is a coin flip here, not a terrain choice: both sides of the road have houses on
            // them, and there is no bench to make cheap. Evaluate the chosen side only — if it fails
            // (water, a junction, a cliff) that is simply a gap in the street, which is honest.
            const side = rnd() < 0.5 ? 1 : -1
            const h = this._evaluateHouse(road, ed, s, side, P)
            if (h) out.push({ id: `house:${e.ka}|${e.kb}:${k}`, index: -1, aId: e.a, bId: e.b, s, runKey: ed.key, ...h })
        }
    }

    /**
     * THE OTHER-ROAD KEEP-OUT (owner, 2026-09-07). A site is evaluated against ITS edge: `lat`
     * meters off that centerline, past its shoulder. Nothing checked the OTHER roads. Two legs of
     * a junction leave it a road width and a half apart, and a house target 13 m off one of them
     * landed 2.6 m from the other's centerline — the first customer of seed 1517161527's paper
     * route sat on the neighboring road's asphalt. So: the road nearest the site must be the
     * site's own, and nothing else may pass inside the same `lat` the site keeps from its own road.
     * One query, no routing change — a router-side keep-out would move roads for a placement
     * problem.
     *
     * BUG-131: the query reaches 2.5 m PAST `lat`. The site sits `lat` from its own road, so at a
     * radius of exactly `lat` the own road's nearest 2 m spline sample often fell just outside it,
     * queryNearest fell back to the raw polyline (runKey '', its contract for "unknown"), and the
     * site was rejected for its own road — 39 of 43 rejections on two random seeds. A sample
     * 2.5 m out still answers with its run key; the `< lat` test below is the rule.
     */
    _otherRoadNear (road, ownKey, cx, cz, lat) {
        if (!road.queryNearest) return false
        const hit = road.queryNearest(cx, cz, lat + 2.5)
        if (!hit || !hit.point) return false
        if (hit.runKey === ownKey) return false
        return Math.hypot(hit.point.x - cx, hit.point.z - cz) < lat
    }

    /**
     * The customer reject tests. Much lighter than _evaluate's: with no bench to carve there is no
     * earthwork to cap and no cross-slope to keep water off a pullout. What remains is "is there
     * real road here, and is the target on believable ground".
     */
    _evaluateHouse (road, ed, s, side, P) {
        const cl = ed.centerline
        const cp = cl.pointAt(s)
        const ct = cl.tangentAt(s)
        const tl = Math.hypot(ct.x, ct.z) || 1
        const tx = ct.x / tl, tz = ct.z / tl
        const nx = tz * side, nz = -tx * side
        const lat = P.poiHouseLat
        const cx = cp.x + nx * lat, cz = cp.z + nz * lat

        // 1. Tunnels own their ground — and there is no roadside inside a bore to throw at.
        if (road.tunnelSpanAt?.(ed.key, s)) return null

        // 2. Junction pads: a target in the middle of an intersection apron is not a front yard.
        for (const nd of road.padReachNodes()) {
            if (Math.hypot(nd.x - cx, nd.z - cz) <= nd.reach) return null
        }
        // 2b. OTHER roads (owner, 2026-09-07): see _otherRoadNear.
        if (this._otherRoadNear(road, ed.key, cx, cz, lat)) return null

        // 3. There must actually be road to throw FROM. Null means the resolver found none here.
        const edgeLat = P.roadHalfWidth + P.roadShoulderWidth
        if (road.sampleRoadTopY(cp.x + nx * edgeLat, cp.z + nz * edgeLat) == null) return null

        // 4. Never on water. A paper in a pond is a lost paper, not a delivery.
        const water = this._d.getWater?.()
        if (water) {
            if (water.isRoadNoGo(cx, cz)) return null
            if (water.streamChannelAt?.(cx, cz)?.inChannel) return null
        }

        // 5. The circle has to lie on ground you could land a paper on: sample the rim and reject a
        //    target draped over a cliff edge or a ditch. This is the light stand-in for the pad's
        //    earthwork cap — it bounds what the ring LOOKS like, which is the thing that reads wrong.
        const terrain = this._d.getTerrain?.()
        const groundAt = terrain?.analyticHeight ? ((x, z) => terrain.analyticHeight(x, z))
            : terrain?.rawHeightWorld ? ((x, z) => terrain.rawHeightWorld(x, z)) : null
        let y = 0
        if (groundAt) {
            y = groundAt(cx, cz)
            if (!isFinite(y)) return null
            const R = P.poiHouseTargetR
            let lo = y, hi = y
            for (const [ox, oz] of [[R, 0], [-R, 0], [0, R], [0, -R]]) {
                const gy = groundAt(cx + ox, cz + oz)
                if (!isFinite(gy)) return null
                if (gy < lo) lo = gy
                if (gy > hi) hi = gy
            }
            if (hi - lo > P.poiHouseMaxDrop) return null
        }

        // yaw matches the pad convention (model −Z faces the road) so a modeled house can drop
        // straight in when FEAT-60 gets around to one.
        return { x: cx, y, z: cz, tx, tz, nx, nz, side, yaw: Math.atan2(nx, nz) }
    }

    /**
     * Take up to `n` sites spread across the network: shuffle deterministically, then accept a site
     * only if it is at least `minSep` from every site already accepted. If that cannot fill the
     * count, halve the separation and try again — the count-hard/distance-relaxes rule, in the same
     * shape _pickCoverage uses for the stations.
     *
     * Spread rather than nearest-first on purpose: nearest-first would pack every customer onto the
     * two streets by the spawn and make the route a lap of the block instead of a proper round trip.
     *
     * `pre` is a set already chosen by an inner rung: it is kept whole, counts toward `n`, and is
     * what every candidate must clear `minSep` against. Keeping it whole even as the separation
     * relaxes is what makes the rungs nest — see buildHouses().
     */
    _pickSpread (cands, n, minSep, pre = []) {
        const have = new Set(pre.map(q => q.id))
        cands = cands.filter(q => !have.has(q.id))
        if (pre.length + cands.length <= n) return [...pre, ...cands]
        // Ordered by a STABLE PER-SITE KEY, not shuffled (BUG-45). A Fisher-Yates consumes one
        // draw per element, so a ring holding one more candidate re-orders the WHOLE list and
        // picks fifteen different customers — and the ring's contents move whenever the region
        // center does. See _pickStable for the mechanism and why the center is not stable.
        const seed = this._d.getSeed()
        const order = cands
            .map(q => ({ q, k: hash32(`poi-spread:${seed}:${q.id}`) }))
            .sort((a, b) => (a.k - b.k) || (a.q.id < b.q.id ? -1 : 1))
            .map(e => e.q)
        for (let sep = minSep; ; sep *= 0.5) {
            const out = pre.slice()
            for (const q of order) {
                if (out.length >= n) break
                if (out.every(p => Math.hypot(p.x - q.x, p.z - q.z) >= sep)) out.push(q)
            }
            if (out.length >= n || sep < 1) return out
        }
    }

    // ── the roster (FEAT-60) ────────────────────────────────────────────────────────────────
    /**
     * Fill POI_ROSTER from the candidate pool and return the typed POIs, in roster order.
     *
     * Deterministic in (seed, pool) alone: the pool arrives in canonical edge order and every
     * arbitrary choice comes off one region PRNG seeded from the world seed. No wall clock, no
     * insertion order, no dependence on what a previous build did.
     *
     * Slots are filled top-down and each removes its pads from `free` — see the ORDER IS PRIORITY
     * note on POI_ROSTER. A slot that cannot be filled because the pool ran dry is skipped, not
     * substituted; the roster above it is already placed, which is what makes the order a priority
     * order and not just a listing.
     */
    _assignRoster (pool, center, seed, P, camp = null, offWall = null, drive = null) {
        let free = offWall?.size ? pool.filter(q => !offWall.has(q)) : pool.slice()   // BUG-128: no POI on a road that leaves the wall
        const out = []
        // The coverage objective's sample of "where the player will be": the lay-bys alone, so adding a
        // big-pad kind does not re-weight where the gas stations go.
        const stdPool = pool.filter(q => (q.padKind ?? 'std') === 'std')
        const pickAny = (cands, n, salt, slot) =>
            slot.siting === 'camp'      ? [camp]
          : slot.siting === 'nearSpawn' ? this._pickNearSpawn(cands, center, n, salt, P)
          : slot.siting === 'coverage'  ? this._pickCoverage(cands, stdPool, n, P[slot.sepParam ?? 'poiStationMinSep'])
          :                               this._pickStable(cands, n, salt)
        // BUG-315 (DEC-675): the set-back search (_siteAt) proves only the plain middle mouth, before any model is drawn; a
        // store's lot-wide mouth may not stand there (seed 2468999461 at the 4 m cap: 13.6 m wide on a 14 % road, it left
        // its road's reach). So a set-back pick is dressed on a copy first, and one whose driveway stands in no shape
        // (_driveway's 'none') is passed over for this slot and the slot re-picked; the pad stays free for the next one.
        // `drive` ({ road, junctions }, build's own) is the ground the driveways are built against; without it (a gate
        // handing in a pool of its own) no pick is checked.
        // BUG-330 (DEC-689): a slot with `mouthGrades` picks from the pads whose mouthGrade is under its first tier, then
        // under the next, and takes the whole list only when no tier fills it.
        const pick = (cands, n, salt, slot) => {
            if (drive && slot.mouthGrades) {
                const g = new Map(cands.map(q => [q, mouthGrade(drive.road, q)]))
                for (const max of slot.mouthGrades) {
                    const picks = pickChecked(cands.filter(q => g.get(q) < max), n, salt, slot)
                    if (picks.length >= n) return picks
                }
            }
            if (slot.layByFirst) {
                const picks = pickChecked(cands.filter(q => q.layBy || !(q.setback > 0)), n, salt, slot)
                if (picks.length >= n) return picks
            }
            return pickChecked(cands, n, salt, slot)
        }
        const pickChecked = (cands, n, salt, slot) => {
            if (slot.siting === 'camp' || !drive) return pickAny(cands, n, salt, slot)
            const kind = slotPadKind(slot), models = slot.modelPool ? modelsTagged(slot.modelPool) : null
            for (;;) {
                const picks = pickAny(cands, n, salt, slot)
                const bad = picks.filter(q => (q.setback ?? 0) > 0
                    && this._driveway(drive.road, this._dress({ ...q }, slot, kind, models, seed, P), P, drive.junctions)?.fit === 'none')
                if (!bad.length) return picks
                cands = cands.filter(q => !bad.includes(q))
            }
        }
        for (const slot of camp ? [...POI_ROSTER, CAMP_SLOT] : POI_ROSTER) {
            // FEAT-105: a slot draws only from pads of its own kind. A big-pad slot that comes up short
            // (a region with no spot for a farm pad) falls back to lay-bys wearing its fallbackModel —
            // the roster is never short a farm for want of a big pad (owner, 2026-10-08).
            const kind = slotPadKind(slot)
            // BUG-124: a slot `offEdgeOf` a placed type takes no pad on that type's edges (see larrysHouse).
            const apart = slot.offEdgeOf ? new Set(out.filter(p => p.type === slot.offEdgeOf).map(p => p.edge)) : null
            const avail = apart ? free.filter(q => !apart.has(q.edge)) : free
            const picks = pick(avail.filter(q => (q.padKind ?? 'std') === kind), slot.count, slot.type, slot)
            // `'fallbackModel' in slot`, not its truthiness: null is a real fallback — the cube.
            if (picks.length < slot.count && kind !== 'std' && 'fallbackModel' in slot) {
                const lay = avail.filter(q => (q.padKind ?? 'std') === 'std' && !picks.some(p => padsClash(p, q, P.poiPadSpacing)))
                picks.push(...pick(lay, slot.count - picks.length, `${slot.type}:fallback`, slot))
            }
            // NOTE `pool` is already this method's pad pool — the model pool needs its own name.
            const models = slot.modelPool ? modelsTagged(slot.modelPool) : null
            for (const q of picks) {
                this._dress(q, slot, kind, models, seed, P)
                // Taken: out of the pool, and so is every pad of another kind it would overlap.
                free = free.filter(o => o !== q && !padsClash(o, q, P.poiPadSpacing))
                out.push(q)
            }
        }
        if (out.length < POI_COUNT) {
            console.warn(`[poi] region supplied only ${pool.length} viable pads — roster filled ${out.length}/${POI_COUNT}`)
        }
        return out
    }

    /** Dress pad `q` as a POI of roster `slot` (pads of `kind`; `models` its model pool, or null): type, tags, model,
     *  collision, seat, yard. In place; returns q. _assignRoster's per-pick step, and the camp's (_evenRequisition). */
    _dress (q, slot, kind, models, seed, P) {
        // BUG-315 (DEC-673): a gas station or store on a flat road takes the lay-by its site also offers, not the set-back.
        if (q.layBy && LAYBY_TYPES.has(slot.type)) Object.assign(q, q.layBy)
        delete q.layBy
        q.type = slot.type
        // FEAT-61 — see the TAGS note above. The type leads the list, so every POI carries
        // its own class tag (Places and Missions); a fixture adds its class (mom's is a
        // `residence`) through `slot.tags`.
        q.tags = [slot.type, ...(slot.tags ?? [])]
        q.jobs = slot.jobs ?? !!SOURCES[slot.type]   // FEAT-67 — see the `jobs` note above; FEAT-103: the camp posts the requisition
        q.modelKey = models?.length
            // Keyed to the pad's own id, the same discipline as _pickStable and for the
            // same reason: the choice must depend on WHICH pad this is, never on how many
            // pads happened to be streamed when the pool was gathered.
            ? models[hash32(`poi-model:${seed}:${q.id}`) % models.length]
            : (q.padKind ?? 'std') === kind ? (slot.model ?? null) : slot.fallbackModel
        // Stamp the authored collision box NOW, off the registry, not when the GLB
        // resolves: physics must not wait on a fetch, or a marker would be driveable-
        // through for the first seconds of a region and solid afterwards.
        const spec = q.modelKey ? PROP_MODELS[q.modelKey] : null
        q.collision = spec?.collision || null
        // ASSET-32: a vehicle the slot parks on the pad (Larry's van). Its boxes join the model's,
        // so the wheels (queryContact), the chassis (PoiPhysics) and the yard solver all see it.
        q.parked = spec ? slot.parked ?? null : null
        if (q.parked) q.collision = withStanding(q.collision, q.parked)
        // The yaw the MODEL stands at, as opposed to q.yaw's "this pad faces the road".
        // Assets whose length runs down their own -Z (vehicles) are quarter-turned so the
        // long axis lies along the pad's 14 m rather than across its 8 m — see yawOffset
        // in data/prop-models.js. Both the mesh and the oriented contact box read THIS.
        q.modelYaw = q.yaw + (spec?.yawOffset ?? 0)
        // FEAT-71: where the MODEL stands, as opposed to q.x/q.z, the pad centre (which the
        // carve, the ring and the park trigger keep using). `seat` slides it that many meters
        // away from the road so its yard is the road side. Mesh, contact box, drop zone and
        // yard all read THIS origin.
        // FEAT-105: `seatAlong` slides it along its OWN +X as well — the barn stands at one end
        // of its long farm pad with the yard beside it. The model's +X in world is
        // (cos modelYaw, −sin modelYaw), the same mapping the mesh uses.
        const seat = spec?.seat ?? 0, along = spec?.seatAlong ?? 0
        q.modelX = q.x + q.nx * seat + Math.cos(q.modelYaw) * along
        q.modelZ = q.z + q.nz * seat - Math.sin(q.modelYaw) * along
        // BUG-91: the height the model, its colliders and the cube stand on — the CARVED
        // GROUND, not q.y. q.y is the pad's design top; _poiPadCarve grades the bench to
        // q.y − roadClearanceMargin (same default) and physics rides that dirt, so a model
        // base-seated at q.y floated 15 cm over its own pad. The camp seat (main.js) already
        // corrects for the same gap. q.y stays the pad's record: the carve keys off it.
        q.baseY = q.y - P.roadClearanceMargin
        // BUG-43: which color from the model's curated palette. A slot may pin it (the
        // two story houses must never match); otherwise a raw hash off the pad id, which
        // spawnModel takes modulo the palette length. Ignored by a model with no palette.
        q.modelVariant = slot.variant ?? hash32(`poi-variant:${seed}:${q.id}`)
        q.drop = slot.drop ?? null   // FEAT-88 drop zone — see the firewoodYard slot
        q.showWhileJob = !!slot.showWhileJob   // FEAT-102 — main.js sets q.hidden from the board
        // ASSET-74: the model's PARK box — park inside it to be offered work. Off the model,
        // not the slot: it is the painted stalls, so a fallback cube has none.
        q.park = spec?.park ?? null
        q.cameraViews = spec?.cameraViews ?? null   // FEAT-220
        q.camera = spec?.camera ?? null   // FEAT-178: a fixed view while parked in the box (the service station)
        // FEAT-50: the model's PUMP ZONES — pull alongside and pull the handbrake to use the pump.
        // Off the model, like the park box: a pump island has them, a cube does not.
        q.pumpZones = spec?.pumpZones ?? null
        // FEAT-71: the lawn furniture / yard clutter standing in this POI's yard — the
        // model's authored yard, else the slot's (none today; FEAT-105's farm pad will want one).
        q.satellites = dressYard(q, seed, spec?.yard ?? slot.yard)
        return q
    }

    /**
     * Take `n` pads, chosen by a STABLE PER-PAD KEY rather than by drawing indices out of a list.
     *
     * BUG-45, and the reason this is not a shuffle. The old version did
     * `avail.splice(floor(rnd() * avail.length), 1)` — an index into a list whose LENGTH is a
     * function of the region center and of whatever happened to be streamed when the pool was
     * gathered. Both of those move: the spawn probe (`_reseatTruckAtSpawn`) resolves against the
     * network that is streamed at the time, so re-entering story mode on an already-loaded seed
     * can land the truck tens of meters from where the cold entry did. One pad entering or leaving
     * the ring then shifted every index after it, and mom and Larry swapped houses.
     *
     * Keying the choice to the pad's own identity makes the selection depend on WHICH pads exist,
     * not on HOW MANY. A pad that is not near the boundary keeps its slot no matter what churns at
     * the rim. It is the same discipline the pad's own position already follows — keyed off the
     * abstract graph edge, never the streamed runKey (see the header).
     *
     * `salt` is the roster slot, so two slots drawing from the same pool do not both want the same
     * pad. Ties break on the id, so equal hashes are still an order and not an accident.
     */
    _pickStable (cands, n, salt) {
        if (!(n > 0) || !cands.length) return []
        const seed = this._d.getSeed()
        return cands
            .map(q => ({ q, k: hash32(`poi-pick:${seed}:${salt}:${q.id}`) }))
            .sort((a, b) => (a.k - b.k) || (a.q.id < b.q.id ? -1 : 1))
            .slice(0, n)
            .map(e => e.q)
    }

    /**
     * Take `n` pads within poiNearSpawnR of the region center — which IS the spawn, so this is
     * "a short drive from where you wake up" (mom's and Larry's).
     *
     * THE COUNT IS HARD, THE DISTANCE RELAXES (owner, 2026-08-05): if the ring holds too few pads
     * it grows by poiNearSpawnStep until it does. On seed 6 it never has to — 11 of the 46 pads
     * sit inside the first kilometer — but a seed whose spawn is on a bare stretch must still get
     * both houses, further out rather than not at all.
     */
    _pickNearSpawn (free, center, n, salt, P) {
        for (let r = P.poiNearSpawnR; ; r += P.poiNearSpawnStep) {
            const ring = free.filter(q => Math.hypot(q.x - center.x, q.z - center.z) <= r)
            if (ring.length >= n) return this._pickStable(ring, n, salt)
            if (ring.length === free.length) return this._pickStable(free, n, salt)  // ring is the pool
        }
    }

    /**
     * Take the `n` pads that best COVER the region: the set minimizing the worst distance from any
     * pad in the pool to its nearest member. Subject to a poiStationMinSep floor between members,
     * relaxed (halved) until a valid set exists.
     *
     * WHY COVERAGE AND NOT A SPACING RULE (owner ruling, 2026-08-05). The ask was "you're never too
     * far from a gas station", first expressed as a 3.5 km minimum separation. Measured, that
     * backfires: a 2500 m region only offers ~4.7 km of spread between its furthest pads, so a
     * 3.5 km floor admits almost nothing and drives both stations onto opposite rims — leaving a
     * 3.5 km band through the middle, spawn included, with no station in it. Min-separation is an
     * anti-clustering proxy, not a coverage guarantee; at this region size the two pull opposite
     * ways. So the floor stays only as anti-clustering (poiStationMinSep) and the objective states
     * the actual requirement. The pool doubles as the sample of "where the player will be" — every
     * pad is on a road, and they are spread over the region by construction.
     *
     * n = 2 (the auto shops) is EXHAUSTIVE over pairs: the pool is tens, so ~10^3 distance
     * evaluations, and the result is the true optimum. n > 2 (FEAT-50's four gas pumps) is GREEDY
     * farthest-point: the first pick is the pad that alone covers the pool best, and each next pick
     * is the free pad farthest from every pick so far (subject to the same halving floor), then a
     * swap pass improves it. Greedy k-center is within 2× of the optimal worst-case distance before
     * the swaps, and the whole search is a few passes instead of C(pool, n) subsets.
     *
     * @param {number} minSep — the slot's anti-clustering floor (poiStationMinSep / poiPumpMinSep).
     */
    _pickCoverage (free, pool, n, minSep) {
        if (free.length <= n) return free.slice()
        if (n > 2) return this._pickCoverageGreedy(free, pool, n, minSep)
        // Worst-case distance from any pad in the pool to the nearer of (a, b).
        const worst = (a, b) => {
            let w = 0
            for (const q of pool) {
                const d = Math.min(Math.hypot(q.x - a.x, q.z - a.z), Math.hypot(q.x - b.x, q.z - b.z))
                if (d > w) w = d
            }
            return w
        }
        for (let sep = minSep; ; sep *= 0.5) {
            let best = null, bestW = Infinity
            for (let i = 0; i < free.length; i++) {
                for (let j = i + 1; j < free.length; j++) {
                    const a = free[i], b = free[j]
                    if (Math.hypot(a.x - b.x, a.z - b.z) < sep) continue
                    const w = worst(a, b)
                    if (w < bestW) { bestW = w; best = [a, b] }   // strict <: first pair wins ties
                }
            }
            if (best) return best
            if (sep < 1) return free.slice(0, 2)                  // pathological pool — take any two
        }
    }

    /** Greedy farthest-point coverage for n > 2 — see _pickCoverage. Ties go to the earlier pad. */
    _pickCoverageGreedy (free, pool, n, minSep) {
        // Order-independent: the swap pass below is a LOCAL search, so the order it visits pads in
        // can pick which local optimum it settles on. Sorting by pad id makes the answer a function of
        // the SET of pads alone — the same region filtered by its main piece or not (region-pieces).
        const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        free = free.slice().sort(byId)
        const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
        let first = null, firstW = Infinity
        for (const a of free) {
            let w = 0
            for (const q of pool) w = Math.max(w, d(q, a))
            if (w < firstW) { firstW = w; first = a }
        }
        const picks = [first]
        while (picks.length < n) {
            const nearest = q => Math.min(...picks.map(p => d(q, p)))
            let next = null
            for (let sep = minSep; !next; sep *= 0.5) {
                let far = -1
                for (const q of free) {
                    if (picks.includes(q)) continue
                    const m = nearest(q)
                    if ((m >= sep || sep < 1) && m > far) { far = m; next = q }
                }
            }
            picks.push(next)
        }
        // Greedy farthest-point leans on the rim (each pick is the worst-covered pad, which is an
        // outlier by construction). One SWAP pass pulls it back: replace any pick with any free pad
        // that lowers the worst-case distance and keeps the floor, until no swap helps. n × pool ×
        // pool per round — a few ×10^4 distance evaluations for four pumps.
        const worst = set => {
            let w = 0
            for (const q of pool) { let m = Infinity; for (const p of set) m = Math.min(m, d(q, p)); if (m > w) w = m }
            return w
        }
        const sepOk = (set, i, c) => set.every((p, k) => k === i || d(p, c) >= minSep)
        let w = worst(picks)
        for (let improved = true; improved;) {
            improved = false
            for (let i = 0; i < picks.length; i++) for (const c of free) {
                if (picks.includes(c) || !sepOk(picks, i, c)) continue
                const trial = picks.slice(); trial[i] = c
                const tw = worst(trial)
                if (tw < w - 1e-9) { picks[i] = c; w = tw; improved = true }
            }
        }
        return picks
    }

    /** Drop every POI and release the pads (leaving story mode). */
    clear () {
        this._list = []
        this._pool = []
        this._houses = []
        this._mailboxes = []
        this._routeHouses = []  // BUG-276: left behind, free roam drew them (and their colliders) over uncarved ground
        this._barricades = []   // FEAT-154
        this._returns = []
        this._rowsOf = null
        this._built = null
        const road = this._d.getRoad()
        if (road) road.setPoiPads(null)
    }

    /**
     * The POI the player may interact with from (x,z), or null. Radius test only — the prompt is a
     * proximity affordance, not a trigger volume.
     *
     * `jobsOnly` restricts the answer to markers that actually open an offer (see `jobs` on
     * POI_ROSTER). Without it, parking at mom's house would win the park trigger and answer with
     * "park to begin mission" — mom does not hand out freight.
     * `type` restricts it the same way (FEAT-345: the job-site ambience bed asks for the nearest 'workSite', not the
     * nearest POI of any type — a nearer shop must not silence it).
     */
    nearest (x, z, maxR, jobsOnly = false, type = null) {
        let best = null, bestD = maxR
        for (const q of this._list) {
            if (q.hidden) continue                    // FEAT-102: an absent motorist answers nothing
            if (jobsOnly && !q.jobs) continue
            if (type && q.type !== type) continue
            const d = Math.hypot(q.x - x, q.z - z)
            if (d < bestD) { bestD = d; best = q }
        }
        return best
    }

    /**
     * Hard contact against the markers, for the physics contact pipeline. The marker is SOLID,
     * because one you drive through reads as scenery and this project's whole premise is that the
     * physics is honest. Returns the prop-collider convention ({nx,ny,nz,depth}, normal points OUT
     * of the solid) so main.js's queryContacts splice is identical to the prop one. THREE-free.
     *
     * FEAT-60: the box is now per-POI. A modeled marker uses the registry's AUTHORED collision
     * dims, rotated to the marker's modelYaw (an ORIENTED box — a 12 m trailer standing at 40° to the
     * world axes has a world AABB half again its size, and you would bounce off thin air two meters
     * from the wall). Keyless POIs keep the poiCubeSize cube, which the yaw leaves unchanged
     * because a cube is rotation-invariant — so their contact is bit-identical to before.
     */
    queryContact (cx, cy, cz, r) {
        const cube = POI_PARAMS.poiCubeSize * 0.5
        for (const q of this._list) {
            if (q.hidden) continue                    // FEAT-102: a hidden marker has no collider
            const hit = this._boxesContact(q, cube, cx, cy, cz, r)
            if (hit) return hit
            for (const sat of q.satellites ?? []) {   // FEAT-149: the yard's solid things
                const s = satSolid(sat)
                const h = s && this._boxesContact(s, cube, cx, cy, cz, r)
                if (h) return h
            }
        }
        // BUG-246: and the route houses (FEAT-295). Their boxes were engine colliders only (main.js _syncPoiPhysics), so
        // the body met a porch floor but the tires — this query — rolled through it: the 0.40 m deck and the 0.50 m porch
        // stand at or under the bumper blade's bottom edge, the chamfer slid the body up onto them, and the truck crept on
        // with its front wheels inside the porch until the house wall stopped it. Both halves of MESH == PHYSICS here too.
        for (const h of this._routeHouses) {
            const hit = this._boxesContact(h, cube, cx, cy, cz, r)
            if (hit) return hit
        }
        return null
    }

    /**
     * One marker's contact. Its solid shape is `collision.boxes` when the asset lists several
     * (offset, model-local — a yard of separate things), else one box of `collision.size` centered
     * on the marker, else the placeholder cube. First box in contact wins, as POIs never overlap.
     */
    _boxesContact (q, cube, cx, cy, cz, r) {
        const c = q.collision
        const boxes = c?.boxes ?? [{ c: null, s: c?.size ?? [cube * 2, cube * 2, cube * 2] }]
        for (const b of boxes) {
            const hx = b.s[0] * 0.5, hy = b.s[1] * 0.5, hz = b.s[2] * 0.5
            const ox = b.c ? b.c[0] : 0, oy = b.c ? b.c[1] : hy, oz = b.c ? b.c[2] : 0
            // Broad phase in world space against the box's bounding radius (about the marker
            // origin, so an offset box is still enclosed) — cheap and rotation-proof, so the
            // oriented test below only runs for a marker actually within reach.
            const wx = cx - (q.modelX ?? q.x), wz = cz - (q.modelZ ?? q.z)
            const reach = Math.hypot(Math.abs(ox) + hx, Math.abs(oz) + hz) + r
            if (wx * wx + wz * wz > reach * reach) continue
            const bcy = (q.baseY ?? q.y) + oy         // box centre: base-seated on the carved ground (BUG-91)
            const dy = cy - bcy
            if (dy > hy + r || dy < -hy - r) continue
            // Into the marker's own frame: undo yaw about Y. (cos, −sin; sin, cos) is the inverse
            // of the rotation applied to the mesh, so dx runs along the model's +X and dz its +Z.
            // modelYaw, NOT the pad yaw — a quarter-turned Winnebago's box must turn with it.
            const cs = Math.cos(q.modelYaw ?? q.yaw ?? 0), sn = Math.sin(q.modelYaw ?? q.yaw ?? 0)
            const dx =  cs * wx - sn * wz - ox
            const dz =  sn * wx + cs * wz - oz
            if (dx > hx + r || dx < -hx - r || dz > hz + r || dz < -hz - r) continue
            // Closest point on the box to the query center, in box-local axes.
            const qx = dx < -hx ? -hx : dx > hx ? hx : dx
            const qy = dy < -hy ? -hy : dy > hy ? hy : dy
            const qz = dz < -hz ? -hz : dz > hz ? hz : dz
            const ex = dx - qx, ey = dy - qy, ez = dz - qz
            const d2 = ex * ex + ey * ey + ez * ez
            let lx, ly, lz, depth
            if (d2 >= r * r) continue
            if (d2 > 1e-12) {
                const d = Math.sqrt(d2)
                lx = ex / d; ly = ey / d; lz = ez / d; depth = r - d
            } else {
                // Center inside the box: push out along the axis with the least penetration.
                const px = hx - Math.abs(dx), py = hy - Math.abs(dy), pz = hz - Math.abs(dz)
                if (px <= py && px <= pz)      { lx = Math.sign(dx) || 1; ly = 0; lz = 0; depth = px + r }
                else if (py <= pz)             { lx = 0; ly = Math.sign(dy) || 1; lz = 0; depth = py + r }
                else                           { lx = 0; ly = 0; lz = Math.sign(dz) || 1; depth = pz + r }
            }
            // Back to world: re-apply the yaw to the normal (it is a direction, so rotation only).
            return { nx: cs * lx + sn * lz, ny: ly, nz: -sn * lx + cs * lz, depth }
        }
        return null
    }

    // ── the expedition camp (FEAT-103 alpha) ────────────────────────────────────────────────
    /**
     * Where the camp stands: on a road that already crosses the planners' wall (`wall`, the region
     * radius less REGION_MARGIN), cut there. No road is ever added (owner, 2026-10-26).
     *
     * Required of the road: it leaves a dead end when cut — exactly one of its nodes is on the
     * spawn's piece of the planners' graph, so a road that leaves and comes back in does not count;
     * ≥ poiCampMinRunM of road from the last junction (planner degree ≥ 3) to the cut, room for the
     * connector's hazards later; a 14 x 8 m pad passing the ordinary reject battery within
     * poiCampBandM of road before the cut. Then the FARTHEST from the spawn by road, to the cut;
     * ties to the edge key. On that road the pad nearest the cut wins — the end of the road.
     * FEAT-292: a GENERATOR of every qualifying crossing in that preference order, one pad each, computed only as far
     * as it is read: build takes the first, and _evenRequisition reads on only when that one's requisition is off.
     *
     * Deterministic in (seed, network, center). The far node is past the wall, so the planner enters
     * the camp's edge through its inner node only (mission.js `_roll`), and nothing the game sends a
     * player to can sit past it: the pool, the customers and the planners' graph already drop the edge.
     * Yields pad records (the _padsOnEdge shape) plus `rowS`, the arc where its barricade row stands
     * (build hands it to _barrierRow); nothing when no road qualifies.
     */
    * _campCrossings (road, canon, r, wall, posOf, adj, P) {
        // ROAD meters from the spawn, which is the region center and stands on a road: find its point
        // on the planners' edges (10 m samples), then go out through either end of that edge. The
        // nearest NODE is no stand-in — on seed 4 it sits 1.9 km of road from the spawn's own edge.
        let at = null
        for (const e of canon) {
            if (!adj.has(e.ka) || !adj.has(e.kb)) continue
            const ed = road.edgeParData(e.a, e.b)
            if (!ed?.centerline) continue
            const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
            for (let t = 0; t <= L; t += 10) {
                const d = r(ed.centerline.pointAt(off + t))
                if (!at || d < at.d) at = { d, e, ed, off, L, t }
            }
        }
        if (!at) return
        const p0 = at.ed.centerline.pointAt(at.off), pa = posOf.get(at.e.ka), pb = posOf.get(at.e.kb)
        const [k0, k1] = Math.hypot(p0.x - pa.x, p0.z - pa.z) < Math.hypot(p0.x - pb.x, p0.z - pb.z)
            ? [at.e.ka, at.e.kb] : [at.e.kb, at.e.ka]    // k0 sits at the edge's arc start
        const d0 = graphDijkstra(adj, k0).dist, d1 = graphDijkstra(adj, k1).dist
        const dist = new Map()
        for (const [k, v] of d0) dist.set(k, Math.min(v + at.t, (d1.get(k) ?? Infinity) + at.L - at.t))
        // Road meters from a node back to the last junction. The cut edge is not in adj, so a node
        // whose only planner edge leads back is a bend in the connector, not a junction.
        const runBack = (k) => {
            let len = 0, prev = null
            for (let hops = 0; hops < 50; hops++) {
                const nb = adj.get(k).filter(x => x.to !== prev)
                if (adj.get(k).length >= 3 || nb.length !== 1) break
                len += nb[0].w; prev = k; k = nb[0].to
            }
            return len
        }
        const roads = [], seen = new Set()
        for (const e of canon) {
            const ek = `${e.ka}|${e.kb}`
            if (seen.has(ek)) continue
            seen.add(ek)
            const homeA = dist.has(e.ka)
            if (homeA === dist.has(e.kb)) continue      // both on the piece (a loop) or neither
            const ed = road.edgeParData(e.a, e.b)
            if (!ed?.centerline) continue
            const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
            const hk = homeA ? e.ka : e.kb, hp = posOf.get(hk)
            const p0 = ed.centerline.pointAt(off), p1 = ed.centerline.pointAt(off + L)
            const dir = Math.hypot(p0.x - hp.x, p0.z - hp.z) < Math.hypot(p1.x - hp.x, p1.z - hp.z) ? 1 : -1
            const sHome = dir > 0 ? off : off + L
            let cut = null      // road meters from the home node to the first point past the wall
            for (let t = 0; t <= L; t += 5) if (r(ed.centerline.pointAt(sHome + dir * t)) > wall) { cut = t; break }
            if (cut == null || cut + runBack(hk) < P.poiCampMinRunM) continue
            roads.push({ e, ek, ed, off, L, hk, sHome, dir, cut, d: dist.get(hk) + cut })
        }
        roads.sort((a, b) => (b.d - a.d) || (a.ek < b.ek ? -1 : 1))
        const lat = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5) + P.poiPadGap + P.poiPadHalfWid
        roads: for (const c of roads) {
            // Back from the cut, the pad nearest it first; clear of both edge ends like any pad.
            for (let t = c.cut - P.poiPadHalfLen - 20; t >= Math.max(0, c.cut - P.poiCampBandM); t -= 15) {
                const s = c.sHome + c.dir * t
                if (s < c.off + P.poiEndClearM || s > c.off + c.L - P.poiEndClearM) continue
                if (r(c.ed.centerline.pointAt(s)) > wall - 20) continue
                let best = null
                for (const side of [1, -1]) {
                    const cand = this._evaluate(road, c.ed, s, side, lat, P)
                    if (cand && (!best || cand.cut < best.cut)) best = cand
                }
                if (!best) continue
                yield { id: `camp:${c.ek}`, index: -1, aId: c.e.a, bId: c.e.b, edge: c.ek, padKind: 'std', s,
                        runKey: c.ed.key, ...best, roadM: c.d - c.cut + t, rowS: s + c.dir * (P.poiPadHalfLen + P.poiCampBarrierGap) }
                continue roads
            }
        }
    }

    /**
     * FEAT-292 (DEC-424, owner 2026-11-18): the camp's crossing evens the requisition between worlds. `out` is the
     * roster with today's camp (the first crossing, dressed) last; `crossings` the rest of _campCrossings. The
     * requisition's loaded total L (offer-board.js requisitionTotal: the board's own sources, route streams and
     * planner) is measured for today's camp; within poiCampReqBand of poiCampReqTargetM it stays, and that world is
     * exactly as before. Otherwise every other crossing is measured and the one nearest the target wins, ties to the
     * siting's order. Sources are the roster's, which the camp never moves (it is chosen before the camp). A pure
     * function of the seed and the world: nothing saved, the same camp on every load. Returns the camp, swapped into
     * `out` dressed. Main thread, behind the loading screen; measured in the FEAT-292 ticket.
     */
    _evenRequisition (out, crossings, region, seed, P) {
        const road = this._d.getRoad(), roster = out.slice(0, -1), today = out.at(-1)
        const ms = new MissionSystem({ getRoad: () => road, getRegion: () => region })
        const memo = new Map(), plan = (src, o) => ms.planOffer(src, { ...o, distMemo: memo })   // distance only (mission.js)
        const off = (c) => Math.abs((requisitionTotal(seed, [...roster, c], c, plan) ?? Infinity) - P.poiCampReqTargetM)
        let best = today, bestOff = off(today)
        if (bestOff <= P.poiCampReqBand * P.poiCampReqTargetM) return today
        for (const c of crossings) {
            const d = off({ ...c, type: CAMP_SLOT.type })
            if (d < bestOff) { best = c; bestOff = d }
        }
        if (best !== today) out[out.length - 1] = this._dress(best, CAMP_SLOT, slotPadKind(CAMP_SLOT), null, seed, P)
        return out.at(-1)
    }

    /**
     * A row of Type III barricades (ASSET-71 roadBarrier) across the deck at arc `s` of edge `ed`: the
     * road is closed, not hidden (owner, 2026-10-26). poiRowBarricades of them, the outer ends on the
     * paved edges with even gaps between, shoulders open (owner, 2026-10-29). `inward` (±1 along the
     * arc) is the way back into the play area, where the striped -Z faces look. Each stands ON the
     * deck's plane under it: the roads out cross the wall on grades to 37 % and cross-slopes to 20 %
     * (seed 6), and main.js makes each a loose 10 kg debris body (FEAT-154, owner 2026-10-31), which
     * must start at rest — not drop onto the slope, nor burst out of a deck it was sunk into. Base
     * poses { x, y, z, yaw, n }: the deck height at its center and the plane's unit normal.
     */
    _barrierRow (road, ed, s, inward, P) {
        const [w, , d] = PROP_MODELS.roadBarrier.collision.size, n = P.poiRowBarricades
        const pitch = (2 * (P.roadHalfWidth ?? 5) - w) / (n - 1)      // 3.5 m: 0.5 m gaps on a 10 m road
        const cp = ed.centerline.pointAt(s), ct = ed.centerline.tangentAt(s)
        const tl = Math.hypot(ct.x, ct.z) || 1
        const yaw = Math.atan2(-inward * ct.x / tl, -inward * ct.z / tl)   // -Z, (−sin yaw, −cos yaw), faces inward
        const ax = Math.cos(yaw), az = -Math.sin(yaw)                      // +X: across the road
        const bx = -az, bz = ax                                            // +Z: (sin yaw, cos yaw), its back
        return Array.from({ length: n }, (_, k) => {
            const o = (k - (n - 1) / 2) * pitch, x = cp.x + ax * o, z = cp.z + az * o
            const y = road.sampleRoadTopY(x, z)
            const h = (u, v) => road.sampleRoadTopY(x + ax * u + bx * v, z + az * u + bz * v) ?? y
            // The slope across its width and along its depth; their sum is the deck's gradient here.
            const sa = (h(w / 2, 0) - h(-w / 2, 0)) / w, sb = (h(0, d / 2) - h(0, -d / 2)) / d
            const gx = sa * ax + sb * bx, gz = sa * az + sb * bz, nl = Math.hypot(gx, 1, gz)
            return { x, y, z, yaw, n: [-gx / nl, 1 / nl, -gz / nl] }
        })
    }

    /**
     * FEAT-392 (DEC-686, owner 2026-12-11: "also place the roadblock signs at the end"): a barricade row across the tip of
     * every stub (road.stubEnds(): a road ending at a graph leaf) inside the planners' wall, poiStubRowM back from its
     * end and facing back up it. A steep stub's end is held level (road.js _applyStubTurnaround), so the row stands on
     * the turnaround; _rowOnPlane still slides it (up to 4 m) where the deck under it is not a plane.
     */
    _stubRows (road, r, wall, P) {
        const rows = []
        for (const end of road.stubEnds()) {
            if (r(end) > wall) continue
            const e = road._network.get(end.key), ed = e && road.edgeParData(e.cellA, e.cellB)
            if (!ed?.centerline || ed.key !== end.key) continue
            const L = ed.centerline.length, k = end.atA ? 1 : -1, s = end.atA ? P.poiStubRowM : L - P.poiStubRowM
            if (L < 4 * P.poiStubRowM) continue
            rows.push(...this._rowOnPlane(road, ed, s, Math.min(s, s + 4 * k), Math.max(s, s + 4 * k), k, P))
        }
        return rows
    }

    /**
     * FEAT-154: the row at arc `s`, moved if it must be to stand on a PLANE. Each barricade is a loose body that must
     * start at rest (_barrierRow), so the deck under its whole footprint has to fit the plane it is seated on. Near a
     * junction it may not: on its apron (31 cm off on seed 6 under BUG-121's region circles), or on the vertical knee
     * where a steep leg blends into it (398411380: −37 % to −62 % under one barricade's 1.15 m depth, 18 cm off, 20 m
     * from a junction whose pad reaches 14 m). The fit is the test, not the pad's reach: a row on a bend's fillet or
     * a ring's flat mouth stands fine (seven such on the 51-world census fit within 3.3 cm), and a 32 m ring is out
     * of any short slide's reach. So a row whose footprints miss their planes by more than poiRowFitM moves to the
     * nearest arc in [lo, hi], 1 m at a time either way, where they do not; failing that, to the best-fitting arc.
     * [lo, hi] keeps it within poiRowSlideM of its wall crossing.
     */
    _rowOnPlane (road, ed, s, lo, hi, inward, P) {
        const [w, , d] = PROP_MODELS.roadBarrier.collision.size
        const misfit = (row) => {   // m: the worst gap between the deck and a barricade's plane over its footprint
            let worst = 0
            for (const b of row) {
                const ax = Math.cos(b.yaw), az = -Math.sin(b.yaw), fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw)
                for (let u = -w / 2; u <= w / 2 + 1e-9; u += w / 6) for (const v of [-d / 2, 0, d / 2]) {
                    const dx = ax * u + fx * v, dz = az * u + fz * v, y = road.sampleRoadTopY(b.x + dx, b.z + dz)
                    if (y != null) worst = Math.max(worst, Math.abs(y - (b.y - (b.n[0] * dx + b.n[2] * dz) / b.n[1])))
                }
            }
            return worst
        }
        const row = this._barrierRow(road, ed, s, inward, P)
        let best = { row, m: misfit(row) }
        if (best.m <= P.poiRowFitM) return row
        for (let k = 1; s - k >= lo || s + k <= hi; k++) {
            for (const t of [s + k, s - k]) {
                if (t < lo || t > hi) continue
                const moved = this._barrierRow(road, ed, t, inward, P), m = misfit(moved)
                if (m <= P.poiRowFitM) return moved
                if (m < best.m) best = { row: moved, m }
            }
        }
        return best.row
    }

    /**
     * FEAT-154: the roads the rows and the fade's returns walk: each graph edge once (networkGraph can list one twice),
     * then BUG-63's parallel runs (`~p`: a second road between one node pair, in the world but not in networkGraph, so
     * a planner never routes one). On 2 of 51 census worlds a parallel crossed the wall with no row (Lane A,
     * 2026-11-07). { ka, kb, ek, ed() }, `ed` in edgeParData's shape: a centerline and its arc span.
     */
    _wallRoads (road, canon) {
        const out = [], seen = new Set()
        for (const e of canon) {
            const ek = `${e.ka}|${e.kb}`
            if (seen.has(ek)) continue
            seen.add(ek)
            out.push({ ka: e.ka, kb: e.kb, ek, ed: () => road.edgeParData(e.a, e.b) })
        }
        for (const p of road.parallelRuns?.() ?? []) {
            const ed = { centerline: p.centerline, arcOffset: 0, arcLength: p.length }
            out.push({ ka: idKey(p.cellA), kb: idKey(p.cellB), ek: p.key, ed: () => ed })
        }
        return out
    }

    /**
     * FEAT-154: a row on every road out (owner, 2026-10-30). Every road from inside the planners' wall
     * to outside it crosses the wall's circle, so a row at each crossing closes them all. The edges
     * walked are those OFF the planners' graph (an end past the wall, or on a stranded piece): an edge
     * the planners use never gets one, even where it bulges past the wall, or it would stand on a job
     * route. Each crossing (5 m samples) gets a row facing back inside, slid along the edge to keep
     * poiRowNodeClearM from both its ends (a junction mouth) — so past a junction just inside the wall
     * a leg's row can stand a few meters beyond the edge fade's line (owner, 2026-10-31: accepted). The
     * camp's edge is skipped: its row stands at the pad. BUG-63's parallel runs are roads out too (_wallRoads).
     * Each road's rows are also filed under its key in `rowsOf` (read by _returnSpots).
     */
    _edgeRows (road, canon, r, wall, adj, campEdge, P, rowsOf, only = null) {
        const rows = []
        for (const w of this._wallRoads(road, canon)) {
            if (w.ek === campEdge || (adj.has(w.ka) && adj.has(w.kb)) || (only && w.ek !== only)) continue
            const ed = w.ed()
            if (!ed?.centerline) continue
            const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
            const clear = Math.min(P.poiRowNodeClearM, L / 2)
            let prev = r(ed.centerline.pointAt(off)) > wall
            for (let t = 5; t < L + 5; t += 5) {
                const tt = Math.min(t, L), out = r(ed.centerline.pointAt(off + tt)) > wall
                if (out !== prev) {
                    const sc = off + tt, s0 = off + Math.min(Math.max(tt - 2.5, clear), L - clear), win = P.poiRowSlideM
                    const row = this._rowOnPlane(road, ed, s0, Math.max(off + clear, sc - win), Math.min(off + L - clear, sc + win), out ? -1 : 1, P)
                    rows.push(...row)
                    rowsOf.set(w.ek, [...(rowsOf.get(w.ek) ?? []), ...row])
                }
                prev = out
            }
        }
        return rows
    }

    /**
     * FEAT-154: the edge fade's return spots — every 10 m of road with an end on the planners' graph,
     * `rIn` or less from the centre: the job roads, and the inside stretch of each road out (so a road
     * exit comes back on the same road, just inside its row) and of the camp's. { x, z, tx, tz, ek (the road's key) }.
     *
     * No spot sits on the far side of a row, nor within poiEdgeReturnM inside it (owner, 2026-11-01:
     * the camp's row stands at its pad, ~30 m inside the wall, so the return put the truck just past
     * the barricades and it crashed back through them). A row's back axis (poi.js _barrierRow: +Z =
     * (sin yaw, cos yaw)) points out, so a spot is "past" a row when it lies along that axis from it.
     *
     * BUG-222 (2026-11-18): only a row on the spot's OWN road can put it past (`rowsOf`: road key → its barricades).
     * A row's half-plane reaches 60 m sideways, so tested against every row it dropped the inside stretch of a
     * neighboring road (a sibling leg off a junction just outside the wall): on 5 of 24 far returns over 60 worlds
     * the fade then skipped a spot 13–32 m inside the truck's own row for one 41–62 m away, once 454 m.
     */
    _returnSpots (road, canon, r, rIn, adj, rowsOf, P) {
        const out = [], keep = P.poiEdgeReturnM
        const past = (p, bars) => bars.some(b => Math.hypot(p.x - b.x, p.z - b.z) < 60 && (p.x - b.x) * Math.sin(b.yaw) + (p.z - b.z) * Math.cos(b.yaw) > -keep)
        for (const w of this._wallRoads(road, canon)) {
            if (!adj.has(w.ka) && !adj.has(w.kb)) continue
            const bars = rowsOf.get(w.ek) ?? []
            const ed = w.ed()
            if (!ed?.centerline) continue
            const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
            for (let t = 0; t <= L; t += 10) {
                const p = ed.centerline.pointAt(off + t)
                if (r(p) > rIn || past(p, bars)) continue
                const ct = ed.centerline.tangentAt(off + t), tl = Math.hypot(ct.x, ct.z) || 1
                out.push({ x: p.x, z: p.z, tx: ct.x / tl, tz: ct.z / tl, ek: w.ek })
            }
        }
        return out
    }

    // ── placement ───────────────────────────────────────────────────────────────────────────
    /**
     * FEAT-105: the pads of kind `kind` this edge offers. `poiCandidates` arc positions are drawn
     * from the edge's own PRNG, each tries both sides, and every one that passes is kept if it lies
     * poiPadSpacing or more along the edge from the last kept — so a long edge can offer several,
     * a short one at most one. A pure function of (seed, edge, kind): the same edge yields the same
     * pads from any window, so placement stays window-invariant (FEAT-60), keyed off the graph edge
     * and never the streamed runKey.
     *
     * `kind` is { key, halfLen, halfWid }: 'std' is the 14 x 8 lay-by; a model that needs more asks
     * through its registry `pad` and gets its own tries, so a pad's kind is decided when it is sited.
     */
    _padsOnEdge (road, e, P, seed, kind) {
        const ed = road.edgeParData(e.a, e.b)
        if (!ed || !ed.centerline) return []
        // QUAL-24: this edge may be a STRETCH of a longer run — a deg-2 chain merge swallowed it — so
        // its arc domain is [off, off+L] inside the registered run, not [0, len]. `s` below stays in
        // that run's GLOBAL arc domain, which is what the pad record, tunnelSpanAt and the mission
        // anchor all expect. An unmerged edge reports off=0 and L=len, so this is identity there.
        const off = ed.arcOffset ?? 0
        const L = ed.arcLength ?? ed.centerline.length
        const clear = P.poiEndClearM
        if (!(L > 2 * clear + 40)) return []      // too short to hold a pad clear of both ends

        const ek = `${e.ka}|${e.kb}`
        const tag = kind.key === 'std' ? '' : `:${kind.key}`
        const rnd = mulberry32(hash32(`poi:${seed}:${ek}${tag}`))

        const stations = []
        for (let k = 0; k < P.poiCandidates; k++) stations.push(off + clear + rnd() * (L - 2 * clear))
        stations.sort((a, b) => a - b)
        const out = []
        let last = -Infinity
        for (const s of stations) {
            if (s - last < P.poiPadSpacing) continue
            const best = this._siteAt(road, ed, s, kind, P)
            if (!best) continue
            out.push({ id: `poi:${ek}${tag}@${out.length}`, index: -1, aId: e.a, bId: e.b, edge: ek,
                       padKind: kind.key, s, runKey: ed.key, ...best })   // best.s: a slid pad's own arc
            last = out.at(-1).s
        }
        return out
    }

    /**
     * The pad of kind `kind` at arc `s` of edge `ed`, or null. BUG-315 (DEC-673): a local SEARCH over set-back pads first,
     * then today's lay-by (its size, at the road's height, no driveway) where no set-back passes, so the pool never loses a
     * site to the set-back. The search tries both sides, a slide of 0 / ± poiPadSlide along the road, four set-backs from
     * poiPadSetback to poiPadSetbackMax, and the pad angled 0 / ± half / ± poiPadYawMax off square (rural America: a
     * building need not face its road square). Every try passes _evaluate's cheap tests; the survivors are ranked by
     * _setbackScore (earthwork, driveway grade, driveway cross tilt, then a small lean to square, near and unslid, so a flat
     * site stays a plain 3 m set-back) and the water test, the dear one, runs down that ranking until one is dry. Variety
     * comes from the terrain alone: nothing here is random. Where the road is flat (grade <= poiLaybyFlatGrade over the
     * pad), the site ALSO carries its lay-by as `layBy`, which a gas station or store takes when dressed (LAYBY_TYPES).
     * Lateral offset from the CENTERLINE to the pad centre: past the shoulder, the gap and the set-back, then the pad's
     * half depth, plus what an angled pad's near corner swings toward the road, so that corner keeps the set-back. padRise is
     * how far the pad's height may stray from the road's (the set-back x poiDriveGrade); only a set-back pad has it, so a
     * camp pad (which shares _evaluate) stays at the road's height.
     */
    _siteAt (road, ed, s, kind, P) {
        const lat0 = (P.roadHalfWidth ?? 5) + (P.roadShoulderWidth ?? 2.5) + P.poiPadGap
        const layK = { ...P, poiPadHalfLen: kind.halfLen, poiPadHalfWid: kind.halfWid }
        const layBy = () => this._bestSide(road, ed, s, lat0 + kind.halfWid, layK)
        const sb0 = P.poiPadSetback ?? 0
        if (!(sb0 > 0)) return layBy()
        const hl = kind.halfLen + (P.poiPadGrowLen ?? 0) / 2, hw = kind.halfWid + (P.poiPadGrowWid ?? 0) / 2
        const sb1 = Math.max(sb0, P.poiPadSetbackMax ?? sb0), slide = P.poiPadSlide ?? 0, yawMax = (P.poiPadYawMax ?? 0) * Math.PI / 180
        const Ks = [0, 1, 2, 3].map(i => sb0 + (sb1 - sb0) * i / 3).filter((sb, i, a) => a.indexOf(sb) === i).map(sb => [sb,
            { ...P, poiPadHalfLen: hl, poiPadHalfWid: hw, padRise: sb * (P.poiDriveGrade ?? 0), poiMaxCutFill: P.poiSetbackMaxCutFill ?? P.poiMaxCutFill }])
        const cands = [], memo = new Map()
        const tryAt = (ds, side, sb, K, d, probe) => {
            const yaw = d * yawMax, lat = lat0 + sb + hw * Math.cos(yaw) + hl * Math.abs(Math.sin(yaw))
            const c = this._evaluate(road, ed, s + ds, side, lat, K, { yaw, dry: false, probe, memo })
            if (!c) return
            c.s = s + ds; c.setback = sb
            c.score = this._setbackScore(c, K) + 0.1 * Math.abs(d) + 0.05 * (sb1 > sb0 ? (sb - sb0) / (sb1 - sb0) : 0) + 0.05 * (ds ? 1 : 0)
            cands.push([c, K])
        }
        for (const side of [1, -1]) {
            // Square and unslid first, every set-back. Where none passes and even the best of them needs more than
            // SEARCH_HOPE x the cap of earthwork, the side is a hillside the slide and the angle cannot save (they move the
            // footprint a few metres, and leave the pad's height bound to the road's): skip them. ponytail: a cheap bound, not a proof; the census
            // (test/bug315-setback-census.mjs) measures what it loses against the full grid.
            const probe = {}, n = cands.length
            for (const [sb, K] of Ks) tryAt(0, side, sb, K, 0, probe)
            if (cands.length === n && !(probe.cut <= SEARCH_HOPE * Ks[0][1].poiMaxCutFill)) continue
            for (const ds of slide > 0 ? [0, -slide, slide] : [0]) for (const [sb, K] of Ks)
                for (const d of yawMax > 0 ? [0, 0.5, -0.5, 1, -1] : [0]) if (ds || d) tryAt(ds, side, sb, K, d, null)
        }
        cands.sort((a, b) => a[0].score - b[0].score)
        // BUG-320: and its driveway stands (the middle mouth every POI falls back to, _driveway): a candidate whose
        // mouth breaks the limits fails here, so the search moves on (or the site stays a lay-by), never keeps it.
        let best = cands.find(([c, K]) => !this._onRoad(road, c, ed.key, c.s, K) && !this._wet(road, c, K) && this._driveway(road, c, K)?.fit !== 'none')?.[0] ?? null
        if (!best || best.flat) {
            const lay = layBy()
            if (!best) return lay
            if (lay) best.layBy = lay
        }
        return best
    }

    /** The lay-by tier: the side of the road that needs less earthwork, or null. Its `s` is the station's own. */
    _bestSide (road, ed, s, lat, K) {
        let best = null
        for (const side of [1, -1]) {
            const c = this._evaluate(road, ed, s, side, lat, K)
            if (c && (!best || c.cut < best.cut)) best = c
        }
        if (best) { best.s = s; best.setback = 0 }
        return best
    }

    /**
     * BUG-315 (DEC-673): a set-back try's cost, each term against its own limit: the earthwork (cut / the cap), the
     * driveway's grade (pad over road top, over the driveway's length at its middle, / poiDriveGrade) and its cross tilt
     * (the road's grade along the pad, which the mouth inherits and an angled pad's mouth stretches by 1 / cos, / the same).
     */
    _setbackScore (c, K) {
        const g = K.poiDriveGrade || 0.15
        return c.cut / K.poiMaxCutFill + c.driveGrade / g + c.driveTilt / g
    }

    /**
     * The reject tests, in ascending cost order. Returns the pad record on acceptance, else null.
     *
     * ON water rejects; NEAR water does not (owner, 2026-07-28) — a waterside pullout is good, and
     * FEAT-45's camp scoring wants water proximity as a POSITIVE. The earthwork cap is how "flat
     * open ground bordering a road" is expressed: it bounds the visible scar directly, which is the
     * thing that actually looks wrong, rather than proxying it through an abstract slope threshold.
     *
     * BUG-315 (DEC-673): `yaw` angles the pad off square (radians; its frame tx/nx turns, its centre stays `lat` out along
     * the ROAD's normal, which the record keeps as rtx/rtz/rnx/rnz for whatever stands on the road: the shoulder strip, the
     * road seat). `dry` false skips the water test (_wet), so _siteAt runs it only down its ranking.
     */
    _evaluate (road, ed, s, side, lat, P, { yaw = 0, dry = true, probe = null, memo = null } = {}) {
        const key = memo && `${s}|${side}`
        let r = memo?.get(key)
        if (r === undefined) { r = this._roadAt(road, ed, s, side, P); memo?.set(key, r) }
        if (!r) return null
        const { cp, tx, tz, nx, nz, topY, ends, roadGrade } = r
        // The pad's own frame: the road's turned by yaw (both axes, so it stays right-handed).
        const cy = Math.cos(yaw), sy = Math.sin(yaw)
        const ptx = tx * cy + nx * sy, ptz = tz * cy + nz * sy, pnx = nx * cy - tx * sy, pnz = nz * cy - tz * sy

        const cx = cp.x + nx * lat, cz = cp.z + nz * lat

        // 2. Junction pads / connector fillets already own their ground — never stack on one.
        for (const nd of road.padReachNodes()) {
            if (Math.hypot(nd.x - cx, nd.z - cz) <= nd.reach) return null
        }
        // 2b. OTHER roads (owner, 2026-09-07): see _otherRoadNear.
        if (this._otherRoadNear(road, ed.key, cx, cz, lat)) return null

        // 5. EARTHWORK CAP — the "flat open ground" test, measured against the ROAD-CARVED surface
        //    (analyticHeight), not raw terrain. Raw would bill the pad for the ROAD's cut/fill,
        //    which is already-spent earthwork and not the pad's scar; on seed 6 that reads a median
        //    of 10 m and rejects everything. Falling back to raw only keeps a terrain stub honest.
        const terrain = this._d.getTerrain?.()
        const groundAt = terrain?.analyticHeight ? ((x, z) => terrain.analyticHeight(x, z))
            : terrain?.rawHeightWorld ? ((x, z) => terrain.rawHeightWorld(x, z)) : null
        // FEAT-302: a set-back pad stands at the height that halves its worst cut and fill (the middle of the
        // ground's range under it), held within padRise of the road's top so its driveway keeps poiDriveGrade.
        let cut = 0, y = topY
        if (groundAt) {
            const gs = []
            for (const [px, pz] of this._footprint(cx, cz, ptx, ptz, pnx, pnz, P, CUTFILL_NU, CUTFILL_NV)) {
                const gy = groundAt(px, pz)
                if (!isFinite(gy)) return null
                gs.push(gy)
            }
            const rise = P.padRise ?? 0
            if (rise > 0) {
                // within rise of the road's top at the pad's middle AND both its ends, so a driveway as long as the pad
                // (a lot's) keeps its grade on a graded road too; where the road climbs more than that, the ends' middle
                const tops = [topY, ...ends.filter(e => e != null && isFinite(e))]
                let lo = Math.max(...tops) - rise, hi = Math.min(...tops) + rise
                if (lo > hi) lo = hi = (Math.max(...tops) + Math.min(...tops)) / 2
                y = Math.min(hi, Math.max(lo, (Math.min(...gs) + Math.max(...gs)) / 2))
            }
            for (const gy of gs) cut = Math.max(cut, Math.abs(gy - y))
            if (cut > P.poiMaxCutFill) {
                if (probe) probe.cut = Math.min(probe.cut ?? Infinity, cut)
                return null
            }
        }

        // The driveway at the pad's middle runs along the pad's normal from its near side to the asphalt edge.
        const driveLen = Math.max(0.5, (lat - P.poiPadHalfWid * cy - P.roadHalfWidth) / cy)
        const rec = {
            x: cx, z: cz, y, cut, roadY: topY,
            tx: ptx, tz: ptz, nx: pnx, nz: pnz, side,
            // BUG-315 (DEC-673): the road's frame at the pad (== the pad's unless it is angled) and the pad's angle off it.
            rtx: tx, rtz: tz, rnx: nx, rnz: nz, padYaw: yaw,
            driveGrade: Math.abs(y - topY) / driveLen, driveTilt: roadGrade / cy, flat: roadGrade <= (P.poiLaybyFlatGrade ?? 0),
            // FEAT-60: the yaw a marker MODEL stands at. Model forward is −Z (ASSETS.md), and a
            // building on a lay-by faces the road it was built for — so −Z maps to −n (the pad
            // normal points away from the centerline). An object at rotation.y = θ aims its −Z at
            // (−sinθ, −cosθ), hence θ = atan2(nx, nz). Its +X then runs along the road, which is
            // also the only orientation a 12 m trailer fits a 14 × 8 m pad in. An angled pad's model turns with it.
            yaw: Math.atan2(pnx, pnz),
            halfLen: P.poiPadHalfLen, halfWid: P.poiPadHalfWid, cornerR: P.poiPadCornerR,
            // The mission start point: ON the road at this arc position, facing along the edge.
            roadX: cp.x, roadZ: cp.z,
        }
        return dry && (this._onRoad(road, rec, ed.key, s, P) || this._wet(road, rec, P)) ? null : rec
    }

    /**
     * _evaluate's tests that read the road alone at arc `s`, side `side` (the same for every set-back, slide-free pad
     * there, so _siteAt's search memoizes them): its frame, then 1, 3, 4 below; null when one rejects. Every test reads
     * only the edge and its immediate surroundings — nothing about the window or the region. That is what keeps
     * placement window-invariant (the region clip is a post-filter in build()). Each is a pure reject, so their order
     * against _evaluate's changes the cost and never the accepted set.
     */
    _roadAt (road, ed, s, side, P) {
        const cl = ed.centerline
        const cp = cl.pointAt(s)
        const ct = cl.tangentAt(s)
        const tl = Math.hypot(ct.x, ct.z) || 1
        const tx = ct.x / tl, tz = ct.z / tl
        // Right-hand normal (matches the signedLat convention: positive = right of road heading).
        const nx = tz * side, nz = -tx * side

        // 1. Inside a tunnel bore, or close enough to a portal that the pad would hang off the
        //    headwall. The bore owns its own earthwork (FEAT-40) and a pullout there is nonsense.
        if (road.tunnelSpanAt) {
            for (const ds of [-40, 0, 40]) {
                const sa = Math.min(cl.length, Math.max(0, s + ds))
                if (road.tunnelSpanAt(ed.key, sa)) return null
            }
        }

        // 3. The road's own surface at the shoulder edge on the pad side IS the pad's design top:
        //    carve the pad flush with the carved shoulder dirt and the lay-by is driveable-onto with
        //    no step. Null means the resolver found no road here — nothing to hang a pullout off.
        const edgeLat = P.roadHalfWidth + P.roadShoulderWidth
        const topY = road.sampleRoadTopY(cp.x + nx * edgeLat, cp.z + nz * edgeLat)
        if (topY == null || !isFinite(topY)) return null

        // 4. Cross-slope: a pullout on a superelevated corner reads wrong (and drains into the road).
        const yL = road.sampleRoadTopY(cp.x + tz * edgeLat, cp.z - tx * edgeLat)
        const yR = road.sampleRoadTopY(cp.x - tz * edgeLat, cp.z + tx * edgeLat)
        if (yL != null && yR != null && Math.abs(yL - yR) / (2 * edgeLat) > P.poiMaxCrossSlope) return null

        // The road's tops at the pad's ends: a set-back pad's height is held near them (_evaluate), and they give the
        // road's grade along the pad (BUG-315: the driveway's cross tilt, the lay-by's flat test).
        const ends = [-1, 1].map(k => road.sampleRoadTopY(cp.x + tx * k * P.poiPadHalfLen + nx * edgeLat, cp.z + tz * k * P.poiPadHalfLen + nz * edgeLat))
        const roadGrade = ends.every(e => e != null && isFinite(e)) ? Math.abs(ends[1] - ends[0]) / (2 * P.poiPadHalfLen) : 0
        return { cp, tx, tz, nx, nz, topY, ends, roadGrade }
    }

    /**
     * 5b. ON a road (BUG-341): asphalt under pad `c`'s footprint, or its OWN road's shoulder edge past the stretch it faces.
     * _otherRoadNear passes the pad's own road, and one that bends back on itself (1510380470) ran its other leg through a
     * motorhome's pad, its fill lifting the pad 1 m. A pure reject, on a ~5 m lattice (the asphalt is 10 m wide).
     */
    _onRoad (road, c, runKey, s, P) {
        const halfW = P.roadHalfWidth ?? 5, reach = halfW + (P.roadShoulderWidth ?? 2.5)
        for (const [x, z] of this._footprint(c.x, c.z, c.tx, c.tz, c.nx, c.nz, P, 4, 3)) {
            const hit = road.queryNearest(x, z, reach)
            if (!hit?.point) continue
            if (Math.hypot(hit.point.x - x, hit.point.z - z) < halfW) return true
            if (hit.runKey === runKey && Math.abs(hit.arcS - s) > P.poiPadHalfLen + 30) return true
        }
        return false
    }

    /**
     * 6. ON water — pond no-go (radius + skirt) or a stream channel under pad `c`'s footprint. LAST (FEAT-105, measured):
     * the water probes cost ~15x the earthwork lattice and the cap rejects most candidates, so testing it first skips them
     * on doomed sites; BUG-315's search runs it only down its ranking. A pure reject, so the order changes the cost and never
     * the accepted set.
     */
    _wet (road, c, P) {
        const water = this._d.getWater?.()
        if (!water) return false
        const wet = (x, z) => water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel
        // NB: streamChannelAt ALWAYS returns a record — {inChannel:false,inBank:false, stream:null} away from any
        // stream — so it must be READ, not truth-tested. Only inChannel rejects: the BANK is the waterside pullout we want.
        for (const [px, pz] of this._footprint(c.x, c.z, c.tx, c.tz, c.nx, c.nz, P, 3, 2)) if (wet(px, pz)) return true
        // FEAT-302 (DEC-069: where a road crosses water it is a causeway; a driveway is not one): a SET-BACK pad's
        // driveway crosses the ground between the asphalt and the pad, so that band is dry too, every meter over the
        // pad's length along the road and the mouth's flare (where every middle and lot mouth lands; a residence's ramps
        // reach further and are tested in _driveway), out to the pad's near side at its middle. Wet: this try fails.
        if (P.padRise > 0) {
            const lat = (c.x - c.roadX) * c.rnx + (c.z - c.roadZ) * c.rnz, cy = Math.cos(c.padYaw ?? 0), sy = Math.abs(Math.sin(c.padYaw ?? 0))
            const hl = P.poiPadHalfLen * cy + P.poiPadHalfWid * sy + (P.poiDriveFlare ?? 0), v0 = P.roadHalfWidth, v1 = lat - P.poiPadHalfWid * cy
            for (let a = -hl; a <= hl; a += 1) for (let b = v0; b <= v1; b += 1)
                if (wet(c.roadX + c.rtx * a + c.rnx * b, c.roadZ + c.rtz * a + c.rnz * b)) return true
            // BUG-341: an ANGLED pad's mouth runs along the pad's normal, not the road's, and up to 30 m out of that band
            // (1799637907: a shop's drive crossed a stream by the asphalt): the same band again in the pad's own frame.
            if (c.padYaw) for (let u = -P.poiPadHalfLen - (P.poiDriveFlare ?? 0); u <= P.poiPadHalfLen + (P.poiDriveFlare ?? 0); u += 1)
                for (let v = this._edgeV(c, P, u); v <= -P.poiPadHalfWid; v += 1)
                    if (wet(c.x + c.tx * u + c.nx * v, c.z + c.tz * u + c.nz * v)) return true
        }
        return false
    }

    /** Lattice of world points covering the pad footprint (inclusive of the rim). */
    * _footprint (cx, cz, tx, tz, nx, nz, P, nu, nv) {
        for (let i = 0; i <= nu; i++) {
            const u = (i / nu * 2 - 1) * P.poiPadHalfLen
            for (let j = 0; j <= nv; j++) {
                const v = (j / nv * 2 - 1) * P.poiPadHalfWid
                yield [cx + tx * u + nx * v, cz + tz * u + nz * v]
            }
        }
    }
}
