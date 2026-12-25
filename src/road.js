/**
 * src/road.js — RoadSystem: the road network, its surface, and every query against it.
 *
 * THE PIPELINE (a pure function of worldSeed, stream center and params — caches are memoization):
 *  1. TOPOLOGY — blue-noise sites (FEAT-13) joined by an Urquhart graph (_buildUrquhart), degree-
 *     capped (_degreeDrops). Node ids are site triples [cmx,cmz,k]; FEAT-76 adds promoted T nodes.
 *  2. ROUTING — one graph edge = one call to routeEdgeV2 (corridor-router.js: corridor A* →
 *     exact profile solve → curvature-bounded centerline). The same function runs in the route and
 *     network Workers, so off-thread results are identical by construction.
 *  3. PLAN LAYER — the _v2* planners reconcile edges that crowd each other near a shared node or
 *     mid-span (merges, T-promotion, the crossing rung, shoves) on PURE per-edge samples, so the
 *     plan is window-invariant.
 *  4. REGISTRATION — _streamNetwork(center) builds this._network, keyed "g:<idA>:<idB>" (one run per
 *     surviving edge): points, polyCum, clArc, centerline, the two node ids. It is the single
 *     source of truth for everything below.
 *  5. SLICING — _sliceNetwork cuts each run at 64 m tile boundaries into this._tiles (the splines
 *     queryNearest and the ribbon mesh read).
 *  6. SURFACE — run profiles (grade, camber), junction pads and deg-2 connectors, and the carve
 *     cross-section. _sampleCarveWorld is what physics rides; the terrain mesh carve calls the same
 *     resolver, so MESH == PHYSICS.
 *
 * FORBIDDEN patterns:
 *   Do NOT call terrain.getChunkHeight / chunk-sampled functions (chunk-load-order dependent).
 *   Do NOT route from inside the physics fixed-timestep loop (route lazily, query O(1)).
 *   Do NOT allocate per call in queryNearest / the carve path (GC pressure at ~900 samples/step).
 *   Do NOT let a query's answer depend on what happens to be streamed (D-16 window-invariance).
 */

import * as THREE from 'three'
import { seedFor, mulberry32 } from './seed.js'
import { coarseHeight, makeCoarseNoise, makeTerrainNoise, height, CHUNK_SIZE } from './terrain-height.js'   // the raw coarse layer — same function the terrain renders (road grade is amplitude-independent)
import { crownProfile, potholeNoise, looseEdge, signedCurvature, DEEP_BANK_TOE_EXTRA, padSd, driveAt, PAD_RIM_HOLD } from './road-carve.js'
import { ROAD_V2 } from '../data/road-v2.js'   // FEAT-68: the v2 price list (QUAL-37: one copy)
import { truncatedHeightField, routeEdgeV2, profileSolve, dequantizeProfile, roundCrests, priceProfile, extendBorePortals, boreStopDepth, stationSpeeds, projectProfile, CLS, V2_TRUNC_K, clearReq, nearestOnFlat } from './corridor-router.js'   // FEAT-68: router v2 · BUG-55: bundle solve · FEAT-81: crest rule · FEAT-77: clearance rule · portal placement
import { PAR_REF } from './par.js'   // FEAT-82: the junction recovery is a vertical curve at par's junction-approach speed
import { centerlineFromDescriptors, CenterlineCurve, Centerline, reversePrimitives, makePrimitive } from './centerline.js'
import { delaunay, urquhartEdges } from './road-graph.js'

// A CHUNK_SIZE tile's (tx, tz) as ONE number — a Map key that costs no string build per lookup.
// Collision-free for |t| < 32768 tiles (±2000 km).
const _tileKey = (tx, tz) => (tx + 32768) * 65536 + (tz + 32768)

// FEAT-13 v2: total order on site ids [cmx,cmz,k] — the Poisson-disk priority tie-break.
function idLess(a, b) { return a[0] !== b[0] ? a[0] < b[0] : (a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]) }

// QUAL-10: shared no-influence result for _junctionCarve (allocation-free hot-path default).
const _ZERO_JC = { frac: 0, widen: 0 }
// Inter-leg CREASE fix ("ruled surface" grade blend): near a ≥2-leg node the RULED inter-leg blend
// (_carveDirtY) reaches (roadJunctionCarveRadius × this) as an ARC distance along the winning leg. The
// Voronoi step between two legs GROWS with radius, so the blend must reach well past the crown/camber-ease
// + widen core (R) — set to fully cover the observed crease (≥ r≈28 on the seed-6 trident). Deliberately a
// hardcoded const, NOT a road* param — every ^road key re-routes the whole world when it changes,
// and this is carve-time only (zero routing effect), so it has no business forcing that.
// (Same rationale as KINK_MAX in road-mesh.js.)
const BLEND_REACH_MULT = 10.0
// BUG-343: the last meters of that reach, over which the blend eases out (_junctionCarve).
const JN_ARC_FADE = 20.0
const JN_SHARE_M = 10.0   // m: how much nearer one end of a short road must be to own the blend alone
// Ruled inter-leg blend (_carveDirtY): BARYCENTRIC weights w_i = taper_i · ∏_{j≠i} soft(gap_j), where
// gap = distance to the leg's nearest centerline point − halfWidth. This is the LINEAR ruled
// interpolation between the legs (constant-slope banked gore, no local steepening — an exp/inverse-distance
// weight concentrates the whole grade change at the Voronoi crossover, a steep lateral step; inverse-distance
// also spikes at each asphalt edge).
// RULE_SOFT (junction-flow stage 3) is the SMOOTH-CLAMP radius that replaced the old `max(0,gap) + RULE_EPS`.
// The hard clamp FROZE a leg's weight the moment the query entered that leg's asphalt, so the whole inter-leg
// grade handover was squeezed into the thin annulus where BOTH gaps are still positive — at the seed-6 3-way
// (-341,2430) that was a 1.33 m rise across 1.25 m (>45°) bracketed by two hard C1 knees (one at each leg's
// asphalt edge). That crease is what read as "tearing" on the pad: vertex normals break across it, and since
// stage 2 the pad's physics rides the same field. soft(g) = ½(g + √(g² + RULE_SOFT²)) is a smooth positive
// clamp: ≈ g when g ≫ RULE_SOFT, RULE_SOFT/2 at the asphalt edge, and decaying (not frozen) to ~0 on the
// centerline — so the weight ratio keeps evolving INSIDE the asphalt and the handover spreads over ~5 m
// instead of 1.25 m, with no knee anywhere. It is also STRICTLY purer on a clean ribbon than the old floor
// (a sibling's weight now decays as the query moves onto a leg instead of resting at RULE_EPS), so ribbons
// sit closer to their own cross-section, not further. Sized ≈ ¼ road width: small enough that a leg still
// dominates its own asphalt, large enough to span the throat overlap.
// RULE_LEG_REACH is the in-range cutoff (a leg past it is a separate road); RULE_TAPER eases a leg's weight to
// 0 over the last meters before that cutoff so it can't POP in (barycentric weight doesn't decay with its own
// distance, so the cutoff needs an explicit smooth taper).
const RULE_SOFT = 1.2
const RULE_SOFT2 = RULE_SOFT * RULE_SOFT
// BUG-155: RULE_SOFT's two-sided clamp never reaches 0 on a leg's own asphalt (0.4 at lat 4.5), so a sibling 3 m off kept
// ~12 % of the weight there and physics bent 0.34 m off the drawn ribbon (1074499174, just past a mouth) — and stepped by
// that much across the mouth chord, where the pad's mask is the leg's own deck. Its reason was the PAD (overlapping
// pavements, a thin handover annulus); since the solved pad (owner 2026-10-04) the ring is a thin-plate spline that never
// reads this blend, and past a leg's cutback its pavement overlaps no sibling's (BUG-59). So past the cutback the clamp
// turns ONE-SIDED (_ruleClamp): 0 on the asphalt, RULE_EDGE_W of C1 softening outside it. RULE_FLOOR keeps a sliver of
// the soft clamp so pavements that still overlap past both cutbacks (a merge shape) blend exactly as before.
const RULE_EDGE_W = 0.6
const RULE_FLOOR = 1e-3
function _ruleClamp(g, a) {
    const soft = 0.5 * (g + Math.sqrt(g * g + RULE_SOFT2))
    if (a <= 0) return soft
    const one = g <= 0 ? 0 : g < 2 * RULE_EDGE_W ? g * g / (4 * RULE_EDGE_W) : g - RULE_EDGE_W
    return (1 - a) * soft + a * (one + RULE_FLOOR * soft)
}
const RULE_TAPER = 4.0
const RULE_EASE = 10.0   // m of a leg's gap over which the whole blend comes in (BUG-343: over RULE_TAPER, 4, two legs 12 m apart in height made a 6 m/m face)
// BUG-156: two limbs of one leg within this much of each other's distance (m) both count whole (_limbWeight).
const RULE_LIMB_TIE = 0.5
const RULE_LEG_REACH = 14.0
// Arc half-window (m) for the near-node leg projection: confine each leg's nearest-foot search to this much
// of the leg either side of its node endpoint, so a curving/looping leg can't contribute a far-branch grade
// (bimodal foot → torn surface). Comfortably covers the pad + gore radius; beyond it a leg has left the node.
const RULE_NODE_WINDOW = 40.0
// Max plausible road grade (rise/run) a leg can climb away from its node — used to reject wrong-branch
// projected grades (a leg looping back, or an unrelated road crossing at a very different height within the
// window). Generous vs the router's real grade cap so it never rejects a genuine leg.
const MAX_LEG_SLOPE = 0.30
const OWN_BRANCH_M = 8.0   // m of arc from a pass within which a branch is its own: whole in the nearer half
const RULE_OVER = 1.5   // m past that line over which a leg fades out
// Radial fade (m from node center) of the junction blend: full inside JN_FADE_IN, gone by JN_FADE_OUT. The
// plaza/gore is a local feature; past FADE_OUT the legs have diverged into separate roads and must NOT be
// blended (that raised gore steps where two unrelated roads cross far from the node). FADE_IN covers the
// pad + near gore; FADE_OUT is set past the trident's slow-diverging crease (~r24) but short of where legs
// become distinct roads (~r40+).
// JUNCTION DECK HOLD (owner ruling 2026-09-07, junction-stitch's last 66): a leg leaving a node RIDES
// THE JUNCTION PLANE until its pavement has parted from every sibling leg's pavement, and only then
// recovers its own grade. Two ribbons that still overlap the same ground must be at the same height
// — the pad plane — or the drawn asphalt is a lip (median 1.3 m at 12 m out, measured on the
// shipped series). JN_HOLD_MARGIN: edge-to-edge daylight (m) that counts as "parted" — a touch is
// not a part. JN_HOLD_MAX_PLANE: the furthest a hold onto a site node's PAD PLANE may reach — the
// plane is the pad's model of the ground, and 60 m out it was 7 m off a leg that hugs a 13 %
// trunk (seed 7 (-1663,1613), measured); a pair still overlapping past 30 m is a merge shape,
// not a junction gore, and the leg is better off on its own line. JN_HOLD_MAX_SURFACE: the
// reach when the target is a promoted T's TRUNK SURFACE, which is the sibling itself and stays
// right as long as the two share ground. Both feed _junctionHoldReach; the fade below is the
// CARVE's inter-leg blend and is a separate reach.
const JN_HOLD_MARGIN = 1.0
const JN_HOLD_MAX_PLANE = 30.0
const JN_HOLD_MAX_SURFACE = 60.0
const JN_ANCHOR_KEEP = 15.0   // m of a T's through piece, from P, that no far-end blend may touch
const JN_OVER_CEILING = 0.02  // rise/run — BUG-341: a run this far past the 38 % ceiling (40 %) gets a longer junction recovery …
const JN_HOLD_GIVES = 0.08    // … and one still this far past it (46 %, where the truck stops on a long climb) shorter deck holds
const APRON_M = 12.5          // m — BUG-326 (DEC-688): a ≥3-way end's first station (7.5–12.5 m out, _v2GradePts) rides the deck's grade
const BORE_FLOOR_KMAX = 0.04  // 1/m — a tube floor's vertical-curvature line, across its portals too (DEC-542, BUG-273)
const JN_FADE_IN = 22.0
// BUG-112 (FEAT-40's lining ramp, now shared — RoadSystem.boreShade): a bore is lit at its portals and dark
// inside — this deep, reached over this many meters from the nearer portal.
export const BORE_SHADE_DEEP = 0.25
const BORE_SHADE_RAMP = 25
const JN_FADE_OUT = 34.0
// Junction-pad ring geometry (moved from road-mesh.js so the CARVE path is the single source of the
// welded pad boundary — the mesh now reads road.js's cached node.ring). Not road* params (no route-sig
// effect). STRAIGHT_GAP: angular gap (rad, ~155°) past which a consecutive-leg corner is a through
// road's back side.
const STRAIGHT_GAP = 2.7

// BUG-56 workstream C: the RE-ROUTE ladder — how much harder each rung prices grade than the
// ordinary route. wGrade sets the grade the search WANTS (g* = 1/sqrt(wGrade)); ×2 moves it from
// 7.5 % to 5.3 %, ×6 to 3.1 %. A LADDER, not one number, and the first rung that solves wins: a
// harder price buys a longer, gentler corridor, and a longer corridor is one that wanders further
// from the line the graph asked for. Measured 2026-08-27 — jumping straight to ×6 on seed 6
// g:8,1,0:9,1,0 fixed the grade (106 % -> 32 %) and put the new line 1.3 m from its sibling for
// 158 samples, which is graph-topology's corridor-clearance red. Take the gentlest deviation that
// works. Not a cap change: gMaxRoad is untouched, per the owner's ruling that tightening it trades
// away connectivity.
const HARD_GRADE_RUNGS = [2, 3, 6]
// (THROAT_* and _throatSweep — the narrow-gore OUTWARD sweep that paved a Y-throat until its ribbon
// inner edges were a road width apart — were deleted 2026-09-07. Pad reach is now a property of the
// legs themselves: each leg's cutback runs out to where its pavement has PARTED from every sibling's
// (_legPartingReach, the same walk the deck hold uses), so the mouth chords never overlap, the exact
// weld no longer self-intersects at a narrow throat, and the gore is paved exactly to the parting
// point — the owner's ruling for BUG-59, over "a road width apart" and over the 13.5 m floor.)
// PAD_RIM_HOLD: full-depth carve band OUTSIDE the pad ring (m) — ≥ the terrain-grid cell diagonal
// (1 m grid → 1.42 m) so no terrain triangle straddling the ring boundary can interpolate above the
// pad asphalt (see _junctionPadCarve). Hardcoded: geometry only, no route-cache-signature effect.
// Lives in road-carve.js (FEAT-71: poi-yard gates a model's overhang against it).
// THE SOLVED PAD (_buildPadSurface): TPS sample lattice along each leg past its mouth (step, band
// length, min spacing — m), the bake grid cell, how far past ring + rim hold the grid reaches before
// handing back to the leg field, and the mouth ease (m inside a mouth over which the pad blends onto
// the ribbon's own deck). Geometry only.
const PAD_TPS_STEP = 1.5
const PAD_TPS_STEP_FAR = 3.0
const PAD_TPS_NEAR = 6.0
const PAD_TPS_BAND = 12.0
const PAD_TPS_MIN_SEP = 0.9
const PAD_GRID_H = 1.0
const PAD_GRID_PAST = 5.0
const PAD_MOUTH_EASE = 1.5
const PAD_THROUGH_EASE = 2.0   // m inside a T trunk's pavement edge over which the pad hands off to the trunk deck
const PAD_THROUGH_FREE = 1.0   // m strip past a trunk's edge with no spline samples: room to bend onto a side road
const PAD_THROUGH_BLEND = 2.0  // m of distance lead over which a T trunk's nearer half takes over its deck from the other (BUG-137)
// PAD_DIRT_EXTRA: extra dirt depth (m, beyond roadClearanceMargin) under the pad + rim-hold band —
// keeps the 1 m-grid terrain triangles below the asphalt where the ruled plaza surface bends inside
// one cell (linear dirt interpolation rides the bend's convex hull and would poke through a bare
// clearanceMargin=0.15). PERF-25: this used to be paired with a 5-point neighborhood-MIN of the top
// field (PAD_TOP_MIN_R) that dynamically ducked the dirt under free-resolve creases; the pad surface
// is now the resolve-free, position-continuous _nodeSurfaceTop, which has no free-resolve crease
// class, so the fixed margin is the whole armor. Physics is unaffected: inside the ring the truck
// rides the asphalt top (padTopY overlay in _sampleCarveWorld), not this dirt. Hardcoded (no
// route-cache-signature effect).
const PAD_DIRT_EXTRA = 0.15
// BUG-122: _ribbonDrawnAt keeps the physics asphalt overlay within this of a padded leg's mouth (m) — the ribbon's first
// section lies on the mouth chord, which on a curving leg sits off arc = mouth at the ribbon's edges.
const RIBBON_MOUTH_SLACK = 1.0
// QUAL-16 (junction-flow) DEG2_HERMITE_TENSION: cubic-Hermite tangent magnitude, × the mouth-to-mouth
// gap, for the deg-2 connector's rung-2 fallback (_buildDeg2ArcGeom). 1.0 (tangents as long as the
// chord) is the standard chord-length parameterization: it reproduces a gentle arc to within a few cm
// over the ~20–25 m gaps a connector spans, and degrades gracefully into an S (laterally offset mouths)
// or a U (near-antiparallel legs) — the two shapes the single tangent circle cannot express at all.
// Hardcoded, NOT a road* param (carve-time geometry only, no route-cache-signature effect).
const DEG2_HERMITE_TENSION = 1.0
// DEG2_SHARP_* (junction-flow stage 3): a SHARP deg-2 kink read as a fat blob, not a bend. The
// tangent-circle fillet takes the largest radius that fits between the two mouths, and with the
// mouths pinned at cutback + halfWidth/2 a ~93° kink leaves only R = 7.9 against a 5 m half-width
// (seed-6 1900.7,831.0) — an inner edge radius of 2.9 m, i.e. a swept lobe rather than a road bend.
// A real road spreads a sharp bend over MORE length, so pull both mouths further back along their
// legs as the kink sharpens: t and r (mouth→intersection distances) grow ~1:1 with the pullback, so
// the tangent length Lt and hence R grow with them. Ramped in over DEG2_SHARP_IN..DEG2_SHARP_FULL so
// gentle kinks — and every existing seed-6 connector below 60° — are untouched; the existing
// min(…, len·0.45) mouth cap clamps it on short legs, which degrade gracefully to their old, tighter
// fillet. Hardcoded, NOT road* params (carve-time geometry only, no route-cache-signature effect).
const DEG2_SHARP_IN = 60 * Math.PI / 180
const DEG2_SHARP_FULL = 100 * Math.PI / 180
const DEG2_SHARP_PULLBACK = 8.0
// XS_SOFT (junction-flow stage 5): the softening radius (m) in the deg-2 connector's cross-section
// blend weight 1/(gap² + XS_SOFT²), gap = the query's distance to that leg's asphalt EDGE
// (_connectorDesignAt). Over a lead-in gap ≡ 0 across the full road width, so that leg's weight is
// 1/XS_SOFT² while its sibling — a road-width away at the mouth — is ~100× smaller: the connector's
// cross-section there IS that ribbon's, to the millimeter. Deliberately sharper than the
// centerline-distance weight it replaced: a grade may safely average across the throat (both legs are
// welded to one node Y there), but banking must not — averaging it is exactly the flat strip this stage
// removes — and the weld to each ribbon has to be exact, not approximate.
const XS_SOFT2 = 0.5 * 0.5
// XS_OFF_FADE (BUG-40): the distance (m) over which a deg-2 connector leg's weight fades to zero once
// the query lies PAST that leg's own terminus (_projectOntoRun overDist). Off its end a leg has no
// grade to report — runProfile CLAMPS to the endpoint sample, i.e. a fictitious horizontal extension of
// that leg out over its sibling. On an ordinary elbow that fiction is harmless: the sibling is a road-
// width away so its 1/(gap²+XS_SOFT²) weight is ~1%. On a TIGHT kink the two legs' asphalt overlaps, the
// sibling's gap-to-edge is 0 on the leg you are actually driving on, and the fiction lands at HALF
// weight — measured 0.43 m of lift 4.7 m short of the seed-6 41,619 node, a +42% grade spike against a
// +13% approach that launches the truck (~5.7 g of surface curvature at 20 m/s). Fading on the
// CONTINUOUS overDist (not the offEnd boolean) keeps the design surface C0/C1: at its own mouth a leg
// has overDist 0 ⇒ weight 1 ⇒ the weld to that ribbon is exact and unchanged.
const XS_OFF_FADE = 4.0
// DEG2_PLANE_KINK (BUG-90): a degree-2 kink at least this sharp runs both legs' banks off to flat at the node
// (_runEndpointJunctions' flatCamber) and holds both legs on one shared plane while their pavements overlap
// (junction-stitch). BUG-236: that plane is fitted to the two runs' own grades through the node height
// (_deg2BendPlane), no longer the terrain-biased plaza plane; a GENTLER connector bend joins its runs on one vertical
// curve through the node instead (_applyJunctionBlend). Either way the core between the mouths carries its own deck
// (_connectorDesignAt). With connectors off the plaza plane (_junctionPadPlane) stays.
const DEG2_PLANE_KINK = 60 * Math.PI / 180
const _BJ_RP = { gradeY: 0, tx: 1, tz: 0 }   // BUG-230: _bareJoinFrame's scratch profile sample
const _xsOffFade = (d) => { const u = Math.min(1, Math.max(0, d / XS_OFF_FADE)); return 1 - u * u * (3 - 2 * u) }
// Reusable sinks for the connector design-surface path (carve hot path — no per-query allocation).
const _CD_A = { grade: 0, gap: 0, xs: 0, off: 0 }
const _CD_B = { grade: 0, gap: 0, xs: 0, off: 0 }
const _CD_OUT = { grade: 0, lateral: 0 }
const _CD_RP = { gradeY: 0, tx: 1, tz: 0 }   // runProfile `out` wherever only .gradeY is read AT ONCE (never held)

// PERF-39: re-project a point onto a run from a REUSED resolve frame. (u, v) are the point's offsets along / across
// (+ = right) the frame's tangent at its foot; k is the run's signed curvature there (centerline.js: left turn positive,
// so the center of the bend lies on the −v side). The centerline is lines + circular arcs, so on the frame's own primitive
// the arc offset and lateral below are the EXACT polar ones — the straight-tangent `arc += u, lat = v` they replace put a
// wheel's tread samples 0.37 m ahead 6 mm off sideways on a 12 m bend, and its arc short by the factor 1 + k·v on the
// shoulder (0.27 m of arc at 5 m out: up to 54 mm of grade). Same answer as before at u = 0 (the resolve point itself).
// w = 1 + k·v is the point's distance from the bend's center in radii; _hintHolds keeps it ≥ 0.5.
const _CURV = { a: 0, l: 0 }
function _curvedOffset(u, v, k) {
    const w = 1 + k * v
    if (!k || u === 0) { _CURV.a = u; _CURV.l = v; return _CURV }
    _CURV.a = Math.atan2(k * u, w) / k
    _CURV.l = (Math.hypot(k * u, w) - 1) / k
    return _CURV
}
const _thrY = new Float64Array(4), _thrE = new Float64Array(4), _thrOut = { lat: 0, over: 0 }   // _throughDeckTop scratch (never held)
const _ribOut = { lat: 0, over: 0, s: 0 }   // _padRibbonMask scratch (never held)
const _CD_RT = { tx: 1, tz: 0 }   // _ribbonFrameTangent scratch (never held)
let _rbGap = new Float64Array(16), _rbGrade = new Float64Array(16), _rbTaper = new Float64Array(16), _rbLeg = new Float64Array(16)   // _carveDirtY's blend (grown)
// FEAT-46 POI_ROAD_FEATHER: band (m) OUTSIDE the ribbon+shoulder across which a POI lay-by pad's
// authority ramps 0 → 1 (see _poiPadCarve). This is not a look tunable — it is the mechanism that
// makes the ratified "POIs never influence routing determinism" rule structural: a pad has exactly
// zero authority at and inside the shoulder edge, so it can never move the ribbon, its shoulder or
// its camber, and the same seed drives identically in free roam and story mode. Gated by the
// resolved lateral distance, so it holds for every pad position without per-pad tuning.
const POI_ROAD_FEATHER = 2.0
// roadQuality imported for SURF-06 D-03: pothole severity uses the same per-stretch
// quality hook as markings. Importing from road-quality.js (not road-mesh.js) avoids
// the road-mesh.js → terrain.js → road.js chain issues.
import { roadQuality } from './road-quality.js'
import { SURFACES, asphaltOf, HOLE_CELL_M, LOOSE_EDGE_LIP, LOOSE_EDGE_FADE } from '../data/road-surface.js'   // FEAT-423
import { makeHole, holeDepth } from './road-potholes.js'
import { perfAdd } from './perf.js'  // ?hitch sub-buckets (D-arc perf triage)

// ── Module-scope scratch vectors (queryNearest allocation guard) ───────────────
// queryNearest is called at near-60fps cadence (resolveSpawn + Phase 9 consumption).
// Using a single reusable scratch vector for the per-sample distance check avoids
// per-sample Vector3 allocation (RESEARCH anti-pattern; GC pressure kills frame time).
// The two final return vectors (point, tangent) are still allocated once per call — only
// the search loop scratch is reused.
const _scratchPt  = new THREE.Vector3()
// _scratchTan: module-scope scratch for getTangentAt reuse in queryNearest D4 footprint check
// (avoids one Vector3 allocation per new-nearest sample — consistent with _scratchPt rationale).
const _scratchTan = new THREE.Vector3()

// ── Module-scope 2D segment intersection (D-16 / P9 junction detection) ────────
/**
 * XZ 2-D segment intersection test. Returns the crossing point + parametric positions
 * {x, z, t, u} (t along segment A, u along segment B — both ∈ (0,1)) or null if
 * the segments are parallel, collinear, or only touch at an endpoint.
 * Open-interval test (t, u ∈ (1e-6, 1−1e-6)) means shared endpoints are NOT
 * counted as crossings — the caller's self-crossing removal / junction detection
 * logic handles endpoint touching cases separately.
 *
 * Pure function of its inputs — no allocations, no side effects.
 * Module scope so the crossing classifier (_detectJunctions) can reuse it to find inter-run
 * (and self-run) crossings across this._network without duplicating the math; t/u let the caller
 * interpolate each strand's Y and arc position at the crossing.
 *
 * @param {number} ax — segment A start X
 * @param {number} az — segment A start Z
 * @param {number} bx — segment A end X
 * @param {number} bz — segment A end Z
 * @param {number} cx — segment B start X
 * @param {number} cz — segment B start Z
 * @param {number} dx — segment B end X
 * @param {number} dz — segment B end Z
 * @returns {{x:number, z:number, t:number, u:number}|null}
 */
function _segCrossParam(ax, az, bx, bz, cx, cz, dx, dz) {
    const ex = bx - ax, ez = bz - az
    const fx = dx - cx, fz = dz - cz
    const denom = ex * fz - ez * fx
    if (Math.abs(denom) < 1e-10) return null  // parallel/collinear
    const t = ((cx - ax) * fz - (cz - az) * fx) / denom
    const u = ((cx - ax) * ez - (cz - az) * ex) / denom
    if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) {
        return { x: ax + t * ex, z: az + t * ez, t, u }
    }
    return null
}

// QUAL-40 ROAD-07: THE bracket search over a monotone arc table — the last lo in [0, n−2] with
// a[lo] <= s (s strictly inside the table), so [lo, lo + 1] holds s. Every site shares this one `<=`
// tie rule; callers clamp s / return early at the ends. (The hinted callers try their hint first.)
function _bracket(a, s) {
    let lo = 0, hi = a.length - 1
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= s) lo = m; else hi = m }
    return lo
}

// Position + unit XZ tangent at chord arc `a` along a polyline (clamped to its ends).
function _polyAtArc(pts, cum, a) {
    const n = pts.length
    const lo = a <= 0 ? 0 : a >= cum[n - 1] ? n - 2 : _bracket(cum, a)
    const A = pts[lo], B = pts[lo + 1]
    const seg = cum[lo + 1] - cum[lo] || 1e-9
    const t = Math.max(0, Math.min(1, (a - cum[lo]) / seg))
    const ex = B.x - A.x, ez = B.z - A.z, l = Math.hypot(ex, ez) || 1
    return { x: A.x + t * ex, z: A.z + t * ez, tx: ex / l, tz: ez / l }
}

// Dense Gaussian elimination with partial pivoting (A row-major N×N, overwritten). null if singular.
function _solveDense(A, b, N) {
    for (let c = 0; c < N; c++) {
        let p = c, pv = Math.abs(A[c * N + c])
        for (let r = c + 1; r < N; r++) { const v = Math.abs(A[r * N + c]); if (v > pv) { pv = v; p = r } }
        if (pv < 1e-12) return null
        if (p !== c) {
            for (let k = 0; k < N; k++) { const t = A[c * N + k]; A[c * N + k] = A[p * N + k]; A[p * N + k] = t }
            const t = b[c]; b[c] = b[p]; b[p] = t
        }
        const inv = 1 / A[c * N + c]
        for (let r = c + 1; r < N; r++) {
            const f = A[r * N + c] * inv
            if (f === 0) continue
            for (let k = c; k < N; k++) A[r * N + k] -= f * A[c * N + k]
            b[r] -= f * b[c]
        }
    }
    const x = new Float64Array(N)
    for (let r = N - 1; r >= 0; r--) {
        let v = b[r]
        for (let k = r + 1; k < N; k++) v -= A[r * N + k] * x[k]
        x[r] = v / A[r * N + r]
    }
    return x
}

// Bicubic (Catmull-Rom) read of a solved pad grid — C1, so wheel normals do not facet at cell lines.
// Module-scope helpers (no per-call closures: this is on the carve/physics path).
const _catmullRom = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
/** Element-wise === of two equal-length number (or boolean) arrays: the PERF-50 pad-surface reuse key. */
function _sameNums(a, b) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
}
function _padGridCell(ps, jc, ii) {
    const W = ps.W, g = ps.grid
    const ic = Math.min(W - 1, Math.max(0, ii)), k = jc * W + ic
    let v = g[k]
    if (v !== v) {   // NaN: evaluate the spline at this cell once
        const x = (ic - ps.M) * ps.H, z = (jc - ps.M) * ps.H, s = ps.sol, n = ps.n
        v = s[n] + s[n + 1] * x + s[n + 2] * z
        for (let q = 0; q < n; q++) {
            const dx = x - ps.kx[q], dz = z - ps.kz[q], r2 = dx * dx + dz * dz
            if (r2 > 1e-12) v += s[q] * 0.5 * r2 * Math.log(r2)
        }
        g[k] = v
    }
    return v
}
function _padGridRow(ps, jj, i, u) {
    const jc = Math.min(ps.W - 1, Math.max(0, jj))
    return _catmullRom(_padGridCell(ps, jc, i - 1), _padGridCell(ps, jc, i), _padGridCell(ps, jc, i + 1), _padGridCell(ps, jc, i + 2), u)
}
function _padGridSample(ps, wx, wz) {
    const fx = (wx - ps.cx) / ps.H + ps.M, fz = (wz - ps.cz) / ps.H + ps.M
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
    return _catmullRom(_padGridRow(ps, j - 1, i, u), _padGridRow(ps, j, i, u), _padGridRow(ps, j + 1, i, u), _padGridRow(ps, j + 2, i, u), v)
}

/**
 * BUG-53 merge machinery: nearest point on a sampled polyline in XZ, with its cumulative arc.
 * Used to place a merge's fork ABREAST on both runs and to measure the conflict separation.
 * `lo`/`hi` bound the search to an arc window — without one, a run that loops back can answer a
 * fork lookup with a point from the wrong end of itself.
 * @returns {{d: number, cum: number, y: number}}
 */
function _nearestOnPolyXZ(px, pz, pts, polyCum, lo = -Infinity, hi = Infinity) {
    let d = Infinity, cum = 0, y = 0, tx = 1, tz = 0, fx = px, fz = pz
    for (let i = 1; i < pts.length; i++) {
        if (polyCum[i] < lo || polyCum[i - 1] > hi) continue   // outside the searched arc window
        const a = pts[i - 1], b = pts[i]
        // triangle inequality: no point of this segment can beat `d` if its start is further away
        // than d plus the segment's own length. Cheap, and it skips most of a long run.
        // Compared SQUARED (Math.hypot is the expensive call in V8, and this loop is the plan
        // layer's hottest self-time: 2.2 s of a 12 s 2800 m region build, measured 2026-09-22). The
        // 1e-9 slack keeps the prune conservative: it skips only segments hypot would also skip.
        // (A multi-segment skip-ahead on the same inequality was tried 2026-10-01 and measured no
        // gain — the hot calls are near-parallel roads, where nothing is far enough to skip.)
        const sx = px - a.x, sz = pz - a.z, r = d + (polyCum[i] - polyCum[i - 1])
        if (sx * sx + sz * sz > r * r * (1 + 1e-9)) continue
        const ex = b.x - a.x, ez = b.z - a.z
        const l2 = ex * ex + ez * ez
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - a.x) * ex + (pz - a.z) * ez) / l2)) : 0
        const qx = a.x + t * ex, qz = a.z + t * ez
        // Same squared pre-test; the winner's distance is still Math.hypot, so `d` is unchanged.
        const wx = px - qx, wz = pz - qz
        if (wx * wx + wz * wz > d * d * (1 + 1e-9)) continue
        const dd = Math.hypot(wx, wz)
        if (dd < d) {
            d = dd; cum = polyCum[i - 1] + t * (polyCum[i] - polyCum[i - 1]); y = a.y + t * (b.y - a.y)
            // tx/tz — the unit XZ tangent of the winning segment, in the polyline's own direction.
            // Callers that copy a RUN-FRAME quantity across two runs (camber, BUG-56 B4) need it to
            // tell whether the two runs walk this ground the same way round.
            const l = Math.sqrt(l2) || 1
            tx = ex / l; tz = ez / l
            fx = qx; fz = qz
        }
    }
    return { d, cum, y, tx, tz, fx, fz }
}

// PERF-31: _nearestOnPolyXZ's own hit, or null when NO point of the polyline lies within `bar` —
// proven, never guessed. For callers whose predicate is false past a fixed distance (the clearance
// rule past reqMax, a legacy road-width bar), so a point plainly apart skips the full O(n) scan.
// The proof walks vertices with an arc skip: polyCum is at least the XZ chord (the fact the scan's
// own prune rests on), so a vertex at distance d clears the next d − bar meters of arc in one
// binary-searched step. Whenever it cannot prove "apart" it returns the full scan, so a caller sees
// bit-identical hits. The 1e-6 m slack only ever costs speed, never an answer.
function _nearestWithinXZ(px, pz, pts, polyCum, bar) {
    const n = pts.length, EPS = 1e-6
    let i = 0
    while (i < n) {
        const ax = pts[i].x, az = pts[i].z
        const d = Math.hypot(px - ax, pz - az)
        if (d <= bar + EPS) return _nearestOnPolyXZ(px, pz, pts, polyCum)
        const sMax = polyCum[i] + (d - bar) - EPS * (1 + d)   // every arc below sMax is apart
        let lo = i, hi = n - 1
        while (lo < hi) { const m = (lo + hi + 1) >> 1; if (polyCum[m] <= sMax) lo = m; else hi = m - 1 }
        if (lo > i) { i = lo; continue }
        if (i + 1 >= n) return null
        // segment i→i+1 straddles sMax: test it exactly
        const ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az, l2 = ex * ex + ez * ez
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * ex + (pz - az) * ez) / l2)) : 0
        if (Math.hypot(px - ax - t * ex, pz - az - t * ez) <= bar + EPS) return _nearestOnPolyXZ(px, pz, pts, polyCum)
        i++
    }
    return null
}

/**
 * BUG-56 B0: convex hull of XZ points, monotone chain, CCW, no repeated endpoint. A hull is simple
 * by construction, which is the whole point of it here — it is the one pad boundary that cannot
 * self-intersect, so it can be the floor under a ladder whose every other rung is allowed to fail.
 */
function _convexHullXZ(pts) {
    if (pts.length < 3) return null
    const P = pts.slice().sort((a, b) => (a.x - b.x) || (a.z - b.z))
    const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
    const half = (src) => {
        const h = []
        for (const p of src) {
            while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop()
            h.push(p)
        }
        h.pop()
        return h
    }
    const hull = [...half(P), ...half(P.slice().reverse())]
    return hull.length >= 3 ? hull : null
}

/** BUG-53 merge machinery: sample a polyline at a cumulative arc (clamped at both ends). */
function _polyAtCum(pts, polyCum, cum) {
    const n = polyCum.length
    if (cum <= polyCum[0]) return { x: pts[0].x, y: pts[0].y, z: pts[0].z }
    if (cum >= polyCum[n - 1]) return { x: pts[n - 1].x, y: pts[n - 1].y, z: pts[n - 1].z }
    const lo = _bracket(polyCum, cum)
    const span = polyCum[lo + 1] - polyCum[lo] || 1
    const t = (cum - polyCum[lo]) / span
    return { x: pts[lo].x + (pts[lo + 1].x - pts[lo].x) * t,
             y: pts[lo].y + (pts[lo + 1].y - pts[lo].y) * t,
             z: pts[lo].z + (pts[lo + 1].z - pts[lo].z) * t }
}

/**
 * BUG-53 merge machinery: unit XZ tangent at a cumulative arc, oriented AWAY FROM THE NODE
 * (`fwd` false flips it, for a run spelled with its node at the far end).
 */
function _polyTangentAtCum(pts, polyCum, cum, fwd) {
    const a = _polyAtCum(pts, polyCum, cum - 4), b = _polyAtCum(pts, polyCum, cum + 4)
    const ex = b.x - a.x, ez = b.z - a.z
    const l = Math.hypot(ex, ez) || 1
    const s = fwd ? 1 : -1
    return { x: s * ex / l, z: s * ez / l }
}

/**
 * BUG-55 pair census: min XZ distance between two segments (0 when they properly cross). Used to
 * test node-to-node CHORDS for candidate conflict partnership — cheap, and a pure function of the
 * site positions, so the candidate set is identical from every window.
 */
function _segSegDistXZ(a, b, c, d) {
    const d1x = b.x - a.x, d1z = b.z - a.z, d2x = d.x - c.x, d2z = d.z - c.z
    const den = d1x * d2z - d1z * d2x
    if (Math.abs(den) > 1e-12) {
        const t = ((c.x - a.x) * d2z - (c.z - a.z) * d2x) / den
        const u = ((c.x - a.x) * d1z - (c.z - a.z) * d1x) / den
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0
    }
    const pt = (px, pz, sx, sz, ex, ez) => {
        const vx = ex - sx, vz = ez - sz
        const l2 = vx * vx + vz * vz
        const tt = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - sx) * vx + (pz - sz) * vz) / l2)) : 0
        return Math.hypot(px - (sx + tt * vx), pz - (sz + tt * vz))
    }
    return Math.min(pt(a.x, a.z, c.x, c.z, d.x, d.z), pt(b.x, b.z, c.x, c.z, d.x, d.z),
                    pt(c.x, c.z, a.x, a.z, b.x, b.z), pt(d.x, d.z, a.x, a.z, b.x, b.z))
}

// FEAT-76: the trunk's longitudinal grade VECTOR at vertex i — dy/ds carried on the XZ tangent.
// The promoted node's pad plane is this, exactly: a plane through a point on a built road, tilted
// the way that road is already tilted.
function _trunkGradeAt(T, i) {
    const n = T.points.length - 1
    const j0 = Math.max(0, i - 2), j1 = Math.min(n, i + 2)
    const ds = T.polyCum[j1] - T.polyCum[j0]
    const m = ds > 1e-6 ? (T.points[j1].y - T.points[j0].y) / ds : 0
    const tx = T.points[j1].x - T.points[j0].x, tz = T.points[j1].z - T.points[j0].z
    const tl = Math.hypot(tx, tz) || 1
    return { gx: m * tx / tl, gz: m * tz / tl }
}

// FEAT-76: the indices of a promoted node's two THROUGH strands (away-tangents wx, wz), or null under three legs: the
// most nearly anti-parallel pair. BUG-234: at an X both pairs are nearly straight through P (the side halves are one
// offset road too), so the tie would fall to a vertex's rounding; an X records its trunk's axis and the two strands
// most aligned with it are the through road.
export { _throughPair as throughPair }   // FEAT-72: road-signs.js reads which legs are the through road
function _throughPair(strands, axis) {
    if (strands.length < 3) return null
    if (axis && strands.length === 4) {
        const al = strands.map((s, i) => [Math.abs(s.wx * axis.x + s.wz * axis.z), i]).sort((p, q) => q[0] - p[0] || p[1] - q[1])
        return [al[0][1], al[1][1]]
    }
    let bi = 0, bj = 1, bDot = Infinity
    for (let i = 0; i < strands.length; i++) for (let j = i + 1; j < strands.length; j++) {
        const d = strands[i].wx * strands[j].wx + strands[i].wz * strands[j].wz
        if (d < bDot) { bDot = d; bi = i; bj = j }
    }
    return [bi, bj]
}

// BUG-76: is run entry `b` geometrically identical to `a` (points incl. Y, arc origin, clArc,
// tunnel / off-curve spans, condemned mark)? The adopt's dirty-region diff and profile re-stamp.
function _sameRun(a, b) {
    if (a.arcOrigin !== b.arcOrigin || a.points.length !== b.points.length) return false
    for (let i = 0; i < a.points.length; i++) {
        const p = a.points[i], q = b.points[i]
        if (p.x !== q.x || p.y !== q.y || p.z !== q.z) return false
    }
    if (JSON.stringify(a.tunnelSpans || null) !== JSON.stringify(b.tunnelSpans || null)
        || JSON.stringify(a.offCurveSpans || null) !== JSON.stringify(b.offCurveSpans || null)
        || !!a.condemned !== !!b.condemned) return false
    const ca = a.clArc, cb = b.clArc
    if (ca === cb) return true
    if (!ca || !cb || ca.length !== cb.length) return false
    for (let i = 0; i < ca.length; i++) if (ca[i] !== cb[i]) return false
    return true
}

// A graph node id [a, b, c] → its string key (the `g.key` of every band graph).
const _idKey = (id) => `${id[0]},${id[1]},${id[2]}`

// FEAT-76: the polyline VERTEX index nearest an arc position. A T is split at a real vertex, never
// between two, so the promoted node names a point that exists in the geometry — the id, the pad
// plane, the junction cluster and both trunk halves then agree exactly instead of to within a lerp.
function _nearestVertexAtCum(polyCum, cum) {
    const lo = _bracket(polyCum, cum), hi = lo + 1
    return (cum - polyCum[lo] <= polyCum[hi] - cum) ? lo : hi
}

// XZ bounding box of a point list.
function _xzBox(pts) {
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity
    for (const p of pts) {
        if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x
        if (p.z < minz) minz = p.z; if (p.z > maxz) maxz = p.z
    }
    return { minx, maxx, minz, maxz }
}

// Plan-layer partner discovery: distance from the chord A2→B2 to the nearest of `pts` (every
// `stride`-th) inside the chord's CHORD-inflated box — Infinity when none is. ONE walk for the
// conflict planner, the census and the pre-warm, so the warm discovers exactly their partners.
function _chordToRoute(A2, B2, pts, CHORD, stride = 1) {
    const cnx = Math.min(A2.x, B2.x) - CHORD, cxx = Math.max(A2.x, B2.x) + CHORD
    const cnz = Math.min(A2.z, B2.z) - CHORD, cxz = Math.max(A2.z, B2.z) + CHORD
    let d = Infinity
    for (let ip = 0; ip < pts.length; ip += stride) {
        const p = pts[ip]
        if (p.x < cnx || p.x > cxx || p.z < cnz || p.z > cxz) continue
        const dd = _segSegDistXZ(p, p, A2, B2)
        if (dd < d) { d = dd; if (d <= 0) break }
    }
    return d
}

// The coarse both-sides gate before a full conflict walk: does any stride-8 sample of P come
// within sqrt(lim2) of any stride-8 sample of Q?
function _coarseNear(Ppts, Qpts, lim2) {
    for (let ip = 0; ip < Ppts.length; ip += 8) {
        const px = Ppts[ip].x, pz = Ppts[ip].z
        for (let iq = 0; iq < Qpts.length; iq += 8) {
            const dx = px - Qpts[iq].x, dz = pz - Qpts[iq].z
            if (dx * dx + dz * dz <= lim2) return true
        }
    }
    return false
}

/**
 * BUG-53/55: a WINNER bore near the fork blocks the merge (the taper band would fight the
 * portal); bores deeper inside the adopted stretch are fine — the tunnel is simply shared, the
 * winner provides tube + collider, and the loser is excluded from resolve there. The LOSER's own
 * bores need no guard at all: a ceded strand is replaced wholesale (its bore vanishes with it)
 * and the outer re-solve makes fresh spans.
 */
function _winnerBoreAtFork(S, nodeAtStart, cutCum) {
    if (!S.spans) return false
    const cutCl = _interpArcTable(S.polyCum, S.clArc, cutCum)
    const a = nodeAtStart ? cutCl - 30 : cutCl
    const b = nodeAtStart ? cutCl : cutCl + 30
    return S.spans.some((sp2) => sp2.s1 > a && sp2.s0 < b)
}

/**
 * BUG-55: the conflict walk, anchored on the INTERVAL rather than a node. WHERE do P and Q stay
 * one road? Every maximal interval in which P's samples sit within PROX of Q's polyline, each
 * already extended across its FLARES (a stretch where they swing apart and come back — one road
 * with a bulge, not two roads going different places). Intervals are in P's arc, measured from
 * P's start when `fromStart`, else from its end — the node-anchored planner passes its
 * node-at-start flag so interval [0] starts at the shared node exactly as before; the pair census
 * walks disjoint pairs with `fromStart` true. `onFlare` fires when a flare exceeds the bound
 * (genuinely two roads) so the planner's skip-and-count telemetry stays attached.
 */
// FEAT-77: `near(pa, hit)` is the CONFLICT PREDICATE (RoadSystem._v2Near) — the old fixed PROX
// became a function of the two samples' heights and the earthwork between them. FLARE stays a
// plain distance: it bounds how far the pair may swing apart inside a gap, not whether they touch.
function _conflictIntervalsXZ(PS, fromStart, QS, near, GAPM, FLARE, onFlare) {
    const n = PS.pts.length
    const idx = (k) => (fromStart ? k : n - 1 - k)
    const arcAt = (k) => (fromStart ? PS.polyCum[idx(k)] : PS.L - PS.polyCum[idx(k)])
    let lastD = Infinity
    // PERF-31: a sample proven further than both the predicate's bar and FLARE is not near, and
    // lastD = Infinity decides the gap walk's only use of it (flare > FLARE) as its distance would.
    const bar = Math.max(near.bar ?? Infinity, FLARE)
    const nearAt = (k) => {
        const pa = PS.pts[idx(k)]
        const h = _nearestWithinXZ(pa.x, pa.z, QS.pts, QS.polyCum, bar)
        if (!h) { lastD = Infinity; return false }
        lastD = h.d
        return near(pa, h, arcAt(k))
    }
    const out = []
    let k = 0
    while (k < n) {
        while (k < n && !nearAt(k)) k++
        if (k >= n) break
        const s0 = arcAt(k)
        let end = arcAt(k)
        while (k < n && nearAt(k)) { end = arcAt(k); k++ }
        for (;;) {
            let j = k, flare = 0, apart = true
            while (j < n && (apart = !nearAt(j)) && arcAt(j) - end <= GAPM) { flare = Math.max(flare, lastD); j++ }
            if (j >= n || apart) break                  // parted for good
            if (flare > FLARE) { if (onFlare) onFlare(); break } // genuinely two roads
            while (j < n && nearAt(j)) { end = arcAt(j); j++ }
            k = j
        }
        out.push({ s0, s1: end })
    }
    return out
}

/**
 * Allocating linear interpolation between two Vector3 (used at SLICE time, not query cadence —
 * slicing is a one-shot per re-stream, so the allocation here is not on the hot query path).
 * @param {THREE.Vector3} a
 * @param {THREE.Vector3} b
 * @param {number} t — 0..1
 * @returns {THREE.Vector3} new vector a + (b-a)·t
 */
function _lerpVec3(a, b, t) {
    return new THREE.Vector3(
        a.x + (b.x - a.x) * t,
        a.y + (b.y - a.y) * t,
        a.z + (b.z - a.z) * t,
    )
}

// ── Curvature → camber (saturating superelevation model) ─────────────────────
/**
 * Road banking angle as a SATURATING function of curvature, replacing the old linear
 * `camberStrength·κ` (which grew unboundedly with curvature and had to be hard-clamped, so a
 * single gain over-banked hairpins the moment gentle curves got any bank at all).
 *
 *   camber(κ) = maxRad · |κ| / (|κ| + κ_half)      (sign carried from κ)
 *
 * Properties (this is the "fundamental change", not a variable-rate patch):
 *   • Straight (κ→0):        camber → 0, linear with gain maxRad/κ_half.
 *   • Knee (|κ| = κ_half):   camber = maxRad/2  — κ_half = 1/kneeRadius sets where half-bank lands.
 *   • Tight (|κ|→∞):         camber → maxRad (asymptote) — hairpins PLATEAU, never exceed maxRad,
 *                            so no separate clamp is needed (the function is self-bounding).
 *   • Effective gain camber/κ = maxRad/(|κ|+κ_half) DECREASES with curvature → more bank per unit
 *     curvature on sweepers/long curves, less on hairpins (the requested feel).
 *
 * Defaults maxAngle 20° + kneeRadius 60 m fit ~4/10/15 effective strength at hairpin/50 m/long.
 * Used by _computeCamberArrays — the one camber routine the ribbon, carve and physics all read.
 *
 * @param {number} kappa   — signed curvature (1/m)
 * @param {number} maxRad  — asymptotic max bank (radians)
 * @param {number} kHalf   — half-saturation curvature (1/m) = 1/kneeRadius
 * @returns {number} banking angle (radians), |result| < maxRad
 */
function camberFromCurvature(kappa, maxRad, kHalf) {
    const a = Math.abs(kappa)
    const mag = maxRad * a / (a + kHalf)
    return kappa < 0 ? -mag : mag
}

// ── D2 camberProfile binary-search interpolation (plan 09-21) ─────────────────
/**
 * Binary-search + linear interpolation on a camber profile array pair.
 * Module-scope (allocation-free, no `this`) so camberProfile() can call it without
 * creating a closure per query. O(log N) per call.
 *
 * @param {number[]} arcPos    — monotone arc-length positions (meters)
 * @param {number[]} camberRad — corresponding banking angles (radians)
 * @param {number}   s         — query arc-length (meters)
 * @returns {number} interpolated camber angle (radians)
 */
function _interpolateCamber(arcPos, camberRad, s) {
    const N = arcPos.length
    if (N === 0) return 0
    if (s <= arcPos[0])     return camberRad[0]
    if (s >= arcPos[N - 1]) return camberRad[N - 1]
    const lo = _bracket(arcPos, s), hi = lo + 1
    const span = arcPos[hi] - arcPos[lo]
    if (span < 1e-9) return camberRad[lo]
    const t = (s - arcPos[lo]) / span
    return camberRad[lo] + t * (camberRad[hi] - camberRad[lo])
}

// ── P0 run-profile sampler (plan 09-25) ───────────────────────────────────────
/**
 * ONE binary search on arcPos, then interpolate the profile arrays (gradeY, tx, tz).
 * Module-scope (allocation-free, no `this`), O(log N) per call.
 * Returns the out-object reference (caller provides or we allocate once).
 *
 * @param {number[]} arcPos    — monotone arc-length positions (meters)
 * @param {number[]} gradeY    — Y-height per sample
 * @param {number[]|null} gradeM — FEAT-81: dY/d(arc) per sample (from _profileTangents); null = linear
 * @param {number[]} tx        — unit XZ tangent X per sample
 * @param {number[]} tz        — unit XZ tangent Z per sample
 * @param {number}   s         — query arc-length (meters)
 * @param {object}   out       — { gradeY, tx, tz } object to write into
 * @returns {object} out — mutated with interpolated values
 */
function _interpolateRunProfile(arcPos, gradeY, gradeM, tx, tz, s, out, hint) {
    const N = arcPos.length
    if (N === 0) {
        out.gradeY = 0; out.tx = 1; out.tz = 0
        return out
    }
    if (s <= arcPos[0]) {
        out.gradeY = gradeY[0]; out.tx = tx[0]; out.tz = tz[0]
        return out
    }
    if (s >= arcPos[N - 1]) {
        out.gradeY = gradeY[N-1]; out.tx = tx[N-1]; out.tz = tz[N-1]
        return out
    }
    // Binary search for interval [lo, hi] containing s. PERF-49 lever 1: first try the previous call's interval
    // (`hint.lo`); the search's answer is the unique lo with arcPos[lo] ≤ s < arcPos[lo + 1], so a hint that brackets
    // s IS that answer and the result is bit-identical.
    let lo = hint ? hint.lo : 0, hi = lo + 1
    if (!(hi < N && arcPos[lo] <= s && arcPos[hi] > s)) {
        lo = _bracket(arcPos, s); hi = lo + 1
        if (hint) hint.lo = lo
    }
    const span = arcPos[hi] - arcPos[lo]
    if (span < 1e-9) {
        out.gradeY = gradeY[lo]; out.tx = tx[lo]; out.tz = tz[lo]
        return out
    }
    const t = (s - arcPos[lo]) / span
    if (gradeM) {
        // FEAT-81: cubic Hermite through the samples with the precomputed tangents — the profile is
        // C¹ in arc, so a crest reads as one vertical curve instead of a corner at every 4 m polyline
        // vertex. Measured before this: every vertex on a crest was a grade step of 4/R rad (2.3° at
        // R 100 m), i.e. a ~1 m/s vertical-velocity kick every 4 m at speed — the owner's "tiny
        // wobbles". The curve passes through every sample exactly, so run ends (node heights),
        // priced == built at the stations, and every seam contract are untouched; the only change is
        // BETWEEN samples, by at most the chord mid-ordinate (span²/8R ≈ 2 cm at R 100 m).
        const t2 = t * t, t3 = t2 * t
        const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2
        out.gradeY = h00 * gradeY[lo] + h10 * span * gradeM[lo] + h01 * gradeY[hi] + h11 * span * gradeM[hi]
    } else {
        out.gradeY = gradeY[lo] + t * (gradeY[hi] - gradeY[lo])
    }
    out.tx        = tx[lo]        + t * (tx[hi]        - tx[lo])
    out.tz        = tz[lo]        + t * (tz[hi]        - tz[lo])
    return out
}

// FEAT-81: per-sample profile tangents dY/d(arc) for the cubic Hermite in _interpolateRunProfile —
// the non-uniform Catmull-Rom estimate (centered secant over the two neighboring spans, one-sided at
// the ends). Built ONCE per run at cache time on the FINAL gradeY (after the junction blends), never
// on the raw points, so the curve is the shipped profile's own.
function _profileTangents(arcPos, gradeY) {
    const N = arcPos.length
    const m = new Array(N)
    if (N < 2) { if (N === 1) m[0] = 0; return m }
    const secant = (a, b) => { const d = arcPos[b] - arcPos[a]; return d > 1e-9 ? (gradeY[b] - gradeY[a]) / d : 0 }
    m[0] = secant(0, 1)
    m[N - 1] = secant(N - 2, N - 1)
    for (let i = 1; i < N - 1; i++) m[i] = secant(i - 1, i + 1)
    return m
}

// Interpolate a monotonic table key[]→val[] (both ascending Float64Array, same length) at `k`.
// Used to map a run's polyline cumulative-XZ arc → centerline arc (Phase B slice mapping).
// PERF-49 lever 1: a search hint ({ lo }) hung on a network entry NON-enumerable, so no JSON / spread / structured clone
// of the entry (fingerprint-world's network hash, the worker hand-off) ever sees it.
function _hintOn(o, k) { const h = { lo: 0 }; Object.defineProperty(o, k, { value: h }); return h }

// PERF-49 lever 1: `hint` ({ lo }) carries the previous call's interval; one that brackets k is the search's own
// unique answer (key[lo] ≤ k < key[lo + 1]), so the result is bit-identical.
function _interpArcTable(key, val, k, hint) {
    const n = key.length
    if (n === 0) return 0
    if (k <= key[0]) return val[0]
    if (k >= key[n - 1]) return val[n - 1]
    let lo = hint ? hint.lo : 0, hi = lo + 1
    if (!(hi < n && key[lo] <= k && key[hi] > k)) {
        lo = _bracket(key, k); hi = lo + 1
        if (hint) hint.lo = lo
    }
    const span = key[hi] - key[lo] || 1
    const t = (k - key[lo]) / span
    return val[lo] + t * (val[hi] - val[lo])
}

// ── Module constants ───────────────────────────────────────────────────────────
// Tile side length in meters: the terrain chunk size (terrain-height.js), so road tiles and
// terrain chunks are aligned by construction.
export { CHUNK_SIZE }
// For test/nearest-within.mjs only — the gate that pins _nearestWithinXZ to the full scan.
export { _nearestOnPolyXZ, _nearestWithinXZ }

/**
 * Which router built the roads this build drives on. Stamped into every calibration run export
 * (`rangersim-run-export/2`, mission.js/paper-route.js) for the same reason `par_ref` carries
 * PAR_SLACK: a drive recorded on different ROADS is a drive against a different standard, and a
 * corpus that cannot tell the two apart lets a future refit silently mix them.
 *
 * That is not hypothetical — it is BUG-41 Stage 2. PAR_REF was fitted 2026-08-16 against human
 * drives on v1 roads; router v2 took over the whole network 2026-08-18 (`7cff01d`) with measurably
 * different geometry (QUAL-28: 10.4% vs 5.2% of length in >200 m straights, 17 switchbacks against
 * 52). Par's dominant dial is corner speed, and v2 changed the corners — so the v1 corpus in `runs/`
 * and a v2 corpus must never be fitted together. Bump this whenever the router's OUTPUT geometry
 * changes enough that old drives stop describing the roads being priced.
 */
export const ROAD_ROUTER_VERSION = 'v2'

// ── PROTOTYPE constants (valley-following streaming trunk — spike) ─────────────
// Non-destructive experimental routing for the Phase-8 redesign. Endless roads as a
// deterministic chain of valley-anchor connections, streamed around the view like terrain.
const PROTO_ANCHOR_SPACING = 256   // m between macro-grid anchors
const PROTO_REGEN_MOVE     = 96    // m — re-stream the trunk once the view center moves this far
const PROTO_SAMPLE_DS      = 4     // m — centerline → polyline sampling spacing (profile/slice/query density)
const STORY_PIN_M          = 20    // m — FEAT-326 PROTOTYPE: a story piece holds a boss stretch's grade this far from it (addStoryRun)
// BUG-141 free-roam seat (RoadSystem.freeRoamSeat): the owner's "under a 20% grade", how far from a dead end, the slide step
// (also the chord the grade is read over). BUG-328: the preferred grade, how far ahead of the nose it holds, how far from a
// bore's portal, how far (straight line) the seat may move from the spawn point.
const SEAT_MAX_GRADE = 0.20, SEAT_DEAD_END_M = 150, SEAT_STEP_M = 8
const SEAT_GOOD_GRADE = 0.10, SEAT_AHEAD_M = 50, SEAT_PORTAL_M = 40, SEAT_REACH_M = 600
const ACUTE_ELBOW_COS      = Math.cos(75 * Math.PI / 180)   // BUG-86: a deg-2 elbow sharper than 75° gets no through pin
const LOOP_TRIM_M          = 500   // m — BUG-105: the longest loop (site → crossing along both legs) a trim cuts off (owner 11-07, bug105-trim: "under 500m")
// BUG-67 (owner, 2026-11-03): sibling tunnels colliding at a junction — see _reseat and the T slide.
const RESEAT_TRIGGER_M     = 50    // m of 22 m-ring relief above which a junction site is re-seated
const RESEAT_FIT_M         = 25    // m — the relief a new seat must be at or under
const RESEAT_REACH_M       = 60    // m — the farthest a site walks
const T_SLIDE_M            = 25    // m — a T's fork stays this far outside its trunk's bores when it can

// BUG-57 rung (owner re-scope 2026-08-25, session 2): "keep the connection, trim the mess." The
// merge ladder gains TANGLE-ONLY relaxations, gated on this test: a pair whose two pure routes
// PROPERLY CROSS beyond the 30 m shared-node throat is a tangle, not a hairpin (the owner's own
// ruling on the (j) stacks: "tangled messes, not really hairpins"), so for those pairs — and
// only those — the >135° angle guard is waived, the fork may slide outward past the crossings,
// and the taper may abandon the loser's own wiggly course for a DIRECT SPAN. Non-crossing pairs
// take the identical ladder they always did (byte-identical worlds outside tangles).
// Strict proper crossings between two pure samples (open interval — the census convention:
// coincident merged chains touch at shared vertices, an inclusive test counts every touch).
// Pure fn of the two samples; `throat` excludes crossings within 30 m of the shared node.
function _pairProperCrossingsXZ(SA, aNodeAtStart, SB, bNodeAtStart, throat) {
    const out = []
    const pa = SA.pts, ca = SA.polyCum, pb = SB.pts, cb = SB.polyCum
    for (let i = 1; i < pa.length; i++) {
        const ax = pa[i - 1].x, az = pa[i - 1].z, bx = pa[i].x, bz = pa[i].z
        const lox = Math.min(ax, bx), hix = Math.max(ax, bx)
        const loz = Math.min(az, bz), hiz = Math.max(az, bz)
        const rx = bx - ax, rz = bz - az
        for (let j = 1; j < pb.length; j++) {
            const cx = pb[j - 1].x, cz = pb[j - 1].z, dx = pb[j].x, dz = pb[j].z
            if (Math.max(cx, dx) < lox || Math.min(cx, dx) > hix
                || Math.max(cz, dz) < loz || Math.min(cz, dz) > hiz) continue
            const sx = dx - cx, sz = dz - cz
            const den = rx * sz - rz * sx
            if (Math.abs(den) < 1e-12) continue
            const t = ((cx - ax) * sz - (cz - az) * sx) / den
            const u = ((cx - ax) * rz - (cz - az) * rx) / den
            if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue
            const sA = ca[i - 1] + t * (ca[i] - ca[i - 1])
            const sB = cb[j - 1] + u * (cb[j] - cb[j - 1])
            if (throat) {
                const dA = aNodeAtStart ? sA : SA.L - sA
                const dB = bNodeAtStart ? sB : SB.L - sB
                if (Math.min(dA, dB) < 30) continue
            }
            out.push({ sA, sB })
        }
    }
    return out
}

// Corner-facet fix: _resolveRoadSurface refines the WINNING run's frame onto its exact primitive
// centerline (the same curve the ribbon samples) instead of the 4 m polyline, which faceted the dirt
// and staircased collision on sharp corners. W = ±window around the polyline foot; DS = coarse scan
// pitch inside it (Centerline.nearest then does one projection refine). Single-minimum at radius ≥ 12 m.
const ANALYTIC_REFINE_WINDOW = 6   // m
const ANALYTIC_REFINE_DS     = 1.0 // m
// PERF-25: spatial-cell candidate cache for _resolveRoadSurface. The resolver's cost is dominated by
// _projectOntoRun walking the FULL polyline of every run in the 3×3 tile block (hundreds of segments)
// for every physics sample — on a junction pad that is 6 resolves per wheel query (center + the pad's
// 5-point neighborhood-MIN), and mm suspension jitter defeats any result memo (PERF-24's exact-key
// memo only collapses EXACT repeats). Fix: cache, per RESOLVE_CELL-sized cell, the candidate runs and
// the SEGMENT-INDEX WINDOWS that can possibly matter for any query in the cell, then evaluate the
// exact projection at (wx,wz) restricted to those windows. The QUERY is never quantized (the PERF-24
// hard rule) — the cell key only selects which precomputed windows to scan; the maths at (wx,wz) is
// bit-identical to the full scan whenever a candidate is accepted (proof at _resolveCellCands).
const RESOLVE_CELL       = 8    // m — cell size; must divide CHUNK_SIZE so a cell never straddles blocks
// Acceptance-radius safety factor: every candidate _resolveRoadSurface can ACCEPT lies within
// ~1.14 × footHW of the query (interior feet have dist == |lat| ≤ footHW; vertex-clamped feet on a
// smooth polyline (PROTO_SAMPLE_DS 4 m at min radius ≥ 8 → per-vertex turn ≤ ~29°) satisfy
// lat ≥ dist·cos 29°; run-END clamps are offEnd-gated at endHW < footHW; self-pass rivals are
// local minima within footHW, so inside the same ranges). 1.2 covers the bound with margin.
const RESOLVE_ACC_SAFETY = 1.2
const RESOLVE_CELL_CAP   = 384  // cells kept before the map is cleared (bounded, like carveHint)
// FEAT-40 self-overlap crease blend: a winding run that passes ITSELF within the resolver
// footprint (switchback wrapping a spur) makes the nearest-pass projection FLIP arcs at the
// equidistant line — with tunnel-era deep earthwork (15–25 m cuts/fills) that flip is a 25 m
// surface cliff the terrain grid renders as accordion pleats. The resolver therefore also takes
// every OTHER pass of the winning run (each other local minimum of its distance, _runPassMinima;
// BUG-130 replaced a ±40 m arc window that hid close switchback arms) and composes it with the winner
// as earthwork (off-ribbon only; BUG-64 _carveCrossSectionBlended), so the seam is a bank, not a teleport.
// BUG-130: a rival's carve is faded IN, so it is zero where it is gained or lost: by distance over the last
// RIVAL_FADE_D before footHW, and (a pass of the winner's own run) by PROMINENCE over RIVAL_PROM_M, the rise of the
// distance between it and the neighboring minimum, so a pass born at a fold (two minima splitting) starts at 0.
// At a FLIP the two passes are equidistant and must weigh the same (the winner is always whole), so a self pass
// within RIVAL_TIE_M of the winner's distance is also whole once it stands out (BUG-171: m = max(prominence, tie · gate)).
const RIVAL_FADE_D     = 3     // m
// PERF-42: how far from its resolve point a SOLO resolve (_resolveRoadSurface) may be reused off the deck (_hintHolds).
// A wheel's samples lie within it (world-contacts.js: the tread ≤ 0.39 m from the hub, a normal's ±0.5 m differences
// round the pressure center); a point farther out resolves afresh, so the bound is the proof's, not the caller's.
const HINT_REACH_M     = 1     // m
const _RG_POSE = { x: 0, z: 0, theta: 0, kappa: 0 }   // _runGradeAt's foot pose (scratch)
// PERF-43: how far (m of centerline arc) a point's polyline foot may sit from a hub foot for _refineFrame to start there.
// A wheel's samples lie within PATCH_R of the hub, so their feet within ~PATCH_R / (1 + κv) of its; 3 m covers the
// shoulder of a 12 m bend and stays inside the refine's own ±ANALYTIC_REFINE_WINDOW.
const PATCH_WARM_M = 3
const PATCH_REACH2 = 1.5 * 1.5   // m² — the disc a patch serves: PATCH_R = 1 m (world-contacts.js) + margin
const _RF_POSE = { x: 0, z: 0, theta: 0, kappa: 0 }, _RF_HIT = { s: 0, x: 0, z: 0, tangent: { x: 1, z: 0 }, curvature: 0 }   // scratch
const RIVAL_PROM_M     = 2     // m
const RIVAL_TIE_M      = 2.5     // m
// BUG-171: the tie term counts only for a pass that already stands out: × smooth(prominence / TIE_PROM_M). A pass (or
// limb) born at a fold has prominence 0, so it starts at weight 0 instead of arriving whole as a step inside the tie
// distance; at a flip of two developed minima (prominence > TIE_PROM_M) it is whole, as before.
const TIE_PROM_M       = 0.1     // m
// BUG-343: the ground at the center of a bend. Every point of an arc is equally far from its center, so "the nearest point
// of the road" is undefined there: within centimeters the nearest foot swings from one end of the arc to the other, and
// the bank swings with it between the two ends' grades (7.0 m apart on a 143° bend of 12 m radius at 24 %: a wall of
// 5.4 m in 0.15 m). No weight on the two passes can repair it (they must weigh the same at the flip and one must be 0
// where it is born, and both happen at that one point). So inside BEND_FILL_R × radius of an arc's center the earthwork is
// one graded face spanning the bend: the carve read once at BEND_FILL_N stations round that circle (on a road's shoulder edge
// where one is inside it), filled across it by the outline's mean-value weights. Whole within BEND_FILL_CORE of the circle's radius, eased back to the passes' own
// banks at its edge. Census of 233 arcs under 36 m radius, 2 random story regions, arcs whose bank still drops over 0.3 m in
// 0.1 m: 43 at 0.375, 33 at 0.5, 22 at 0.65 (core 0.4), 26 at 0.8: too small a circle leaves the two arms' tie fade outside it.
const BEND_FILL_R    = 0.65
const BEND_FILL_CORE = 0.4
const BEND_FILL_N    = 24
const BEND_FILL_EDGE = 1     // m past ANY road's shoulder over which the fill eases in: no deck or shoulder ever moves
const _rivalSmooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))
let _passD = new Float64Array(256), _passT = new Float64Array(256)   // _runPassMinima scratch (grown as needed)
let _legSeq = new Float64Array(256)   // _projectLegNearNode scratch: the window's stationary distances² (grown as needed)
// BUG-171's continuous frame for _projectLegNearNode, chords i0..iEnd: 9 numbers per chord — its start (ax, az), its
// vector (ex, ez), its length, and the frame tangent at its two vertices (t0, t1): the unit bisector of the chords
// meeting there, the chord itself at a run end. Query-independent, so cached per node leg (_legProjWin).
function _legFrame(pts, i0, iEnd) {
    const N = pts.length, F = new Float64Array(9 * (iEnd - i0 + 1))
    let ux = pts[i0 + 1].x - pts[i0].x, uz = pts[i0 + 1].z - pts[i0].z, l = Math.hypot(ux, uz) || 1e-8
    ux /= l; uz /= l
    let t0x = ux, t0z = uz
    if (i0 > 0) {
        const px = pts[i0].x - pts[i0 - 1].x, pz = pts[i0].z - pts[i0 - 1].z, pl = Math.hypot(px, pz) || 1e-8
        t0x += px / pl; t0z += pz / pl; l = Math.hypot(t0x, t0z) || 1e-8; t0x /= l; t0z /= l
    }
    for (let i = i0, o = 0; i <= iEnd; i++, o += 9) {
        const ax = pts[i].x, az = pts[i].z, ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az
        let t1x = ux, t1z = uz, nx = ux, nz = uz
        if (i + 2 < N) {
            nx = pts[i + 2].x - pts[i + 1].x; nz = pts[i + 2].z - pts[i + 1].z
            l = Math.hypot(nx, nz) || 1e-8; nx /= l; nz /= l
            t1x += nx; t1z += nz; l = Math.hypot(t1x, t1z) || 1e-8; t1x /= l; t1z /= l
        }
        F[o] = ax; F[o + 1] = az; F[o + 2] = ex; F[o + 3] = ez; F[o + 4] = Math.hypot(ex, ez) || 1e-8
        F[o + 5] = t0x; F[o + 6] = t0z; F[o + 7] = t1x; F[o + 8] = t1z
        ux = nx; uz = nz; t0x = t1x; t0z = t1z
    }
    return F
}
// BUG-156: one side's weight for a near-node leg limb (the foot at index q of the window's distance² sequence, d2 its own).
// Walk outward to the KEY SADDLE b, the highest distance before it first drops below this foot's (topographic
// prominence: a higher foot met on the way does not stop the walk), then on through the lower basin past it to its
// floor m. With p = √b − √d2 (this limb's depth) and δ = √d2 − √m (how much farther it is than the lower one):
//     wt = max(1 − (1 − smooth(p / RIVAL_PROM_M)) · δ / (δ + p),  smooth(1 − δ / RULE_LIMB_TIE) · smooth(p / TIE_PROM_M))
// 0 at a fold (p = 0 with δ ≥ RULE_LIMB_TIE: a limb being born or dying beside a nearer one); 1 where the two are
// equally near (δ = 0, the flip between two limbs, so neither is privileged at the swap); 1 once the limb is
// RIVAL_PROM_M deep; 1 on a side where nothing nearer lies within the window. A fold elsewhere in the window moves no
// OTHER limb's saddle or floor, so nothing else steps either. The tie term is BUG-130's (the resolver fades a self pass
// in by max(prominence, tie)) at a shorter reach: where a leg wraps the query at an almost constant distance (it
// bends around the gore), every limb is shallow and they trade places within centimeters, and a pure depth weight
// rebuilt the wrap as steep ramps (up to 1.08 m per 5 cm where main has 0.62, beside 1074499174's steep T). Limbs within
// RULE_LIMB_TIE of the nearer one stay whole, as they were. Census, 8 random seeds, 0.5 m: 111 of 5563 junction-disc
// discontinuities gone, none new; 49 of 7254 gore lines better by > 2 cm, none worse (2.5 m: 52 gone; 0: 157 gone, 7 worse).
function _limbWeight(seq, ns, q, d2, dir) {
    let b = d2, k = q + dir
    for (; k >= 0 && k < ns && seq[k] >= d2; k += dir) if (seq[k] > b) b = seq[k]
    if (k < 0 || k >= ns) return 1
    let m = seq[k]
    for (; k >= 0 && k < ns && seq[k] <= b; k += dir) if (seq[k] < m) m = seq[k]
    const B = Math.sqrt(b), D = Math.sqrt(d2), p = B - D, dl = D - Math.sqrt(m)
    if (!(dl + p > 1e-9)) return 1
    return Math.max(1 - (1 - _rivalSmooth(p / RIVAL_PROM_M)) * dl / (dl + p), _rivalSmooth(1 - dl / RULE_LIMB_TIE) * _rivalSmooth(p / TIE_PROM_M))
}
// FEAT-40 bore notch: inside a bore span the terrain SKIN (Y-less / above-apex probes) is not
// simply raw — near each mouth the open cut's cross-section continues with its floor RISING at
// this V:H slope per meter into the span, capped at raw. The mouth face is therefore a graded
// funnel (renders clean on the height grid) instead of a footprint-wide vertical stop face at
// the portal line, and the surface is C0 straight through the portal. The below-crown part of
// the funnel sits inside the shader discard capsule; the collar hides the fringe.
const BORE_NOTCH_SLOPE = 1.2  // V:H — mouth-funnel floor rise per meter into the bore
// BUG-81 item 5 (owner 2026-11-01: "most irl tunnel mouths have earth basically fully framing the
// portal"): the funnel rises from the DECK, so it only clears the crown R/BORE_NOTCH_SLOPE ≈ 6.7 m in
// and the tube's top lay bare behind the collar — at every portal, whatever portalCover was. Over the
// tube the skin is therefore never below a MOUND hugging the arch at R + BORE_MOUND_M about the deck
// center, from the portal line on; raw ground still wins wherever it is higher. Inside the collar's
// outer radius (R + 2.6, road-mesh.js buildPortalRing), so the step at the portal line hides behind it.
const BORE_MOUND_M = 1.5
// QUAL-24 dangling run end: arc-length (m) over which a run's carve footprint EXTRA (the FEAT-40
// deep-bank toe) feathers away as it approaches a terminus that is a graph LEAF (degree-1 site — a
// road that genuinely stops, not a junction and not an end whose neighbor merely hasn't streamed).
// Beyond the terminus the cross-section also folds RADIALLY (see _carveCrossSection), so a dead end
// reads as a modest gravel turnaround with an ordinary embankment nose instead of the full-width
// 18 m plateau + vertical stop face the un-folded, lat-only cross-section left there.
const LEAF_END_TAPER = 30     // m
// FEAT-392 (DEC-686, owner 2026-12-11): a stub (a road ending at a graph LEAF) whose last STUB_TURN_M climb or drop
// anywhere steeper than STUB_TURN_GRADE is held LEVEL over those STUB_TURN_M: a turnaround (the dead end stays, DEC-396).
// The 10 m deck + 2.5 m shoulders are already wide enough for a three-point turn (the Ranger sweeps a ~7 m radius at full
// lock), so it is not widened. The road eases into it over STUB_TURN_EASE_M before, its own grade scaled linearly to 0 (a
// vertical curve: never steeper than the road's own grade, DEC-409's rule for a junction's recovery). Not a grade smoother
// (DEC-065): it touches only a leaf's last 30 m, as the junction blend touches a node's. Camber goes to 0 with it.
const STUB_TURN_M = 15, STUB_TURN_GRADE = 0.08, STUB_TURN_EASE_M = 15

// ── D-16: anchor-band half-width, SCALED to the active road radius ─────────────
// _streamNetwork registers every graph edge with a node inside the macro band [mx0..mx1]×[mz0..mz1].
// The band must scale with the road radius R (= the draw-distance preset's terrain ring), or edges
// whose nodes sit just outside it but whose geometry curves into the VISIBLE disc drop out → a chunk
// gets carved with no road there → sections "disappear" on fly-over and never self-heal (Mechanism B).
// Half-width = ceil(R / spacing) + ROAD_BAND_MARGIN cells; the margin absorbs an edge's reach past its
// nodes plus arc bulge. Per draw-distance preset: Near (R=192) → HW 2 / ±512 m, Normal/Far
// (R=320/512) → HW 3 / ±768 m, Ultra (R=640) → HW 4 / ±1024 m. Run identity is band-independent
// (the edge key), so widening only changes WHICH runs land in the network, never their geometry/arcS
// (D-16 invariant). [margin=1 validated: replay window-invariance on the disappearing-road capture
// passes with gradeΔ=hitΔ=0.]
const ROAD_REACH_MAX_R = 1024   // m — BUG-341: windows up to this radius also register the roads that only pass through
const ROAD_BAND_MARGIN = 1  // extra macro-cols beyond ceil(R/spacing) each side (edge reach past its nodes + bulge)


// ── Off-thread route pre-warm tuning (PERF-03 Workstream A) ───────────────────
const PREWARM_MARGIN    = 2   // extra macro-cols/rows beyond the streamer band to route AHEAD of need

// ── FEAT-76: PROMOTED node identity ────────────────────────────────────────────────────────────
// A promoted node is the point where a side road departs an existing trunk — the T that replaces
// the old wye. It is NOT a blue-noise site, so it has no site id; it needs a synthetic one that
// four modules outside the road system (mission.js, map2d.js, paper-route.js, world-validate.js)
// can carry as an opaque triple.
//
// The id is the millimeter-quantized world XZ with k = -1:
//   · it CANNOT collide with a real site id, structurally — every real candidate index is >= 0.
//     This does not depend on the quantization being lucky.
//   · it survives the `${a},${b},${c}` / .split(',').map(Number) round trip those modules use, and
//     contains no ':' so the four places that split a run key on ':' are unaffected.
//   · it is window-invariant because the point it names is a VERTEX of the trunk's registered
//     polyline, which is bit-identical in every window (same route, same profile solve, same
//     inputs), AND because WHICH vertex is chosen is decided at plan time on the pure samples
//     (_v2PromotableProbe, BUG-61) — the assembly applies that choice, it never re-ranks. The
//     quantization is belt-and-braces, not the guarantee.
const PROMOTED_K = -1
const _promotedId = (x, z) => [Math.round(x * 1000), Math.round(z * 1000), PROMOTED_K]
// m — a bore shorter than this reads as noise and is dropped (_v2GradePts); BUG-58 re-solves a
// profile that would leave one, so a dropped stub never ships as an open cut past cutMax.
const MIN_BORE_M = 12
// BUG-262 (DEC-495, owner: "10m"): the least distance along a leg from an underground junction to a tunnel portal
const UG_PORTAL_M = 10
// BUG-63: the key suffix of a mid-span side half that shares its node pair with a trunk piece
// (_v2MidSpanKeys). Such a run is in the world but not in the abstract graph (networkGraph).
const PARALLEL_SUFFIX = '~p'
const _isPromotedId = (id) => !!id && id.length === 3 && id[2] === PROMOTED_K
// BUG-105 loop trim (owner, 2026-11-06): a BEND node at the crossing where a degree-2 site's two legs cross each other.
// Like a promoted id it names a point, not a site — x, z in mm — but no table backs it: its position is a pure fn of
// the id (the node-height rule at that point), so every thread and window derives the same one with nothing shipped.
const BEND_K = -2
const _bendId = (x, z) => [Math.round(x * 1000), Math.round(z * 1000), BEND_K]
const _isBendId = (id) => !!id && id.length === 3 && id[2] === BEND_K

// Samplers over a graded edge polyline: arc s → position / routed design Y.
// `arc` is ANY monotone per-point arc array — the caller picks the domain. edgeParData passes
// `clArc` (the routed centerline arc, exact inverse of the sampling in _assembleGraphEdges) for a
// plain run and `polyCum` (the driven chord-sum arc) for a merged one; see the BUG-41 invariant
// there. Used by edgeParData → par oracle (FEAT-29).
// BUG-53: points-backed stand-in for a trimmed run's centerline — .pointAt(s)/.length over the
// REGISTERED (spliced) polyline, in whichever domain _gradeSampler is given.
function _pointSampler(points, arc) {
    const n = arc.length
    return {
        length: arc[n - 1],
        pointAt(s) {
            if (s <= arc[0]) return { x: points[0].x, z: points[0].z }
            if (s >= arc[n - 1]) return { x: points[n - 1].x, z: points[n - 1].z }
            const lo = _bracket(arc, s), hi = lo + 1
            const span = arc[hi] - arc[lo]
            const t = span > 1e-9 ? (s - arc[lo]) / span : 0
            return { x: points[lo].x + (points[hi].x - points[lo].x) * t, z: points[lo].z + (points[hi].z - points[lo].z) * t }
        },
        tangentAt(s) {
            const a = this.pointAt(Math.max(arc[0], s - 2))
            const b = this.pointAt(Math.min(arc[n - 1], s + 2))
            const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz)
            return l > 1e-9 ? { x: dx / l, z: dz / l } : { x: 1, z: 0 }
        },
        curvatureAt(s) {
            const h = 3
            const t0 = this.tangentAt(Math.max(arc[0] + h, s - h))
            const t1 = this.tangentAt(Math.min(arc[n - 1] - h, s + h))
            const cross = t0.x * t1.z - t0.z * t1.x
            const dot = Math.max(-1, Math.min(1, t0.x * t1.x + t0.z * t1.z))
            return Math.atan2(cross, dot) / (2 * h)
        },
    }
}

function _gradeSampler(points, arc) {
    const n = arc.length
    return (s) => {
        if (n === 0) return 0
        if (s <= arc[0]) return points[0].y
        if (s >= arc[n - 1]) return points[n - 1].y
        const lo = _bracket(arc, s), hi = lo + 1
        const span = arc[hi] - arc[lo]
        const t = span > 1e-9 ? (s - arc[lo]) / span : 0
        return points[lo].y + (points[hi].y - points[lo].y) * t
    }
}

/**
 * The road system. Every cache on it is memoization only: clearing them and re-querying identical
 * inputs always produces identical results.
 *
 * The optional third constructor argument replaces the simplex coarse-height closure with a
 * function, for gates that want synthetic terrain: new RoadSystem(ws, params, mockCoarseHeight).
 */
/**
 * BUG-77: bore spans from _v2GradePts are on the CENTERLINE arc (clArc). A run whose points have left
 * the primitive centerline (it carries offCurveSpans: a promoted side road's departure band, a shove's
 * deflection) is READ on its driven arc, polyCum — tunnelSpanAt, the carve, the tube mesh and the
 * collider all walk polyCum there (edgeParData's arcOf). Left unconverted the bore was drawn where
 * polyCum = s: 24 m short of the solved portal on seed 6's g:1067143,-293510,-1. Both tables are
 * per-vertex and monotone, so a span end maps by interpolating its vertex segment.
 */
function spansOnPolyCum (spans, clArc, polyCum) {
    if (!spans) return spans
    const n = clArc.length
    const map = (a) => {
        const lo = _bracket(clArc, a), hi = lo + 1
        const t = Math.max(0, Math.min(1, (a - clArc[lo]) / ((clArc[hi] - clArc[lo]) || 1)))
        return polyCum[lo] + t * (polyCum[hi] - polyCum[lo])
    }
    return spans.map((sp) => ({ ...sp, s0: map(sp.s0), s1: map(sp.s1) }))
}

export class RoadSystem {
    /**
     * @param {number} worldSeed — uint32 from parseWorldSeed()
     * @param {object} params — RANGER_PARAMS (road routing + coarse terrain fields required)
     * @param {Function|null} [coarseHeightOverride] — optional override for testing
     */
    constructor(worldSeed, params, coarseHeightOverride = null) {
        this._worldSeed          = worldSeed
        this._params             = params
        // (08-06) Old per-tile router caches (_tileCache/_waypointCache) removed — the canonical
        // stores are this._network (08-05) sliced into this._tiles (this plan). No per-tile cache.
        // FEAT-76: the T-promotion tables, rebuilt by every _assembleGraphEdges.
        //   _promoted     nodeKey -> { id, pos, gx, gz }   (a departure node on a trunk; which leg
        //                 is the through road is derived from the built tangents, see _v2PromotedRole;
        //                 an X, BUG-234, adds axis {x, z}: its trunk's tangent at P, which settles that)
        //   _promotedAway 'nodeKey|nbrKey'                           (edges that no longer START there)
        this._promoted           = new Map()
        this._promotedAway       = new Set()
        this._noiseCoarse        = null       // built by _reinitNoise()
        this._coarseHeightOverride = coarseHeightOverride  // test injection point
        this._reinitNoise(worldSeed, params)
        this._protoInit()
    }

    // ── Noise init ─────────────────────────────────────────────────────────────
    /**
     * Build the coarse noise closure with terrain-height.js's makeCoarseNoise — the derivation
     * TerrainSystem uses, so _coarseH() returns the same raw heights as the terrain.
     * @param {number} worldSeed
     * @param {object} params
     */
    _reinitNoise(worldSeed, params) {
        this._worldSeed  = worldSeed
        this._params     = params
        this._noiseCoarse = makeCoarseNoise(worldSeed)
        this._noiseAll    = null   // BUG-343: all three layers, built by _rawH on first use
        this._v2TruncF   = null   // FEAT-68: octave-truncated corridor field re-derives from the new noise
    }

    /** FEAT-68: memoized octave-truncated coarse field (V2_TRUNC_K octaves) — the corridor stage's
     *  terrain. Under a test's coarseHeightOverride the corridor searches THAT field (it has no
     *  octaves to truncate), so a synthetic-terrain gate routes on the terrain it profiles on. */
    _v2Trunc() {
        if (!this._v2TruncF) {
            this._v2TruncF = this._coarseHeightOverride
                ? (x, z) => this._coarseHeightOverride(x, z)
                : truncatedHeightField(this._noiseCoarse, this._params, V2_TRUNC_K)   // shared with the route Worker's rebuild — see corridor-router.js
        }
        return this._v2TruncF
    }

    // ── Height accessor ────────────────────────────────────────────────────────
    /**
     * Raw coarse height at world (wx, wz).
     * If a coarseHeightOverride was provided at construction (test injection),
     * delegates to that instead of the simplex closure.
     *
     * @param {number} wx
     * @param {number} wz
     * @returns {number} raw meters (pre-amplitude)
     */
    _coarseH(wx, wz) {
        if (this._coarseHeightOverride) {
            return this._coarseHeightOverride(wx, wz)
        }
        return coarseHeight(wx, wz, this._noiseCoarse, this._params)
    }

    // The full raw terrain height (every layer: what analyticHeight carves). Only _bendRing needs it at points of its own.
    _rawH(wx, wz) {
        if (this._coarseHeightOverride) return this._coarseHeightOverride(wx, wz)
        const n = this._noiseAll ??= makeTerrainNoise(this._worldSeed)
        return height(wx, wz, n.noiseCoarse, n.noiseFine, n.noiseRegional, this._params)
    }

    // ── Public API ──────────────────────────────────────────────────────────────

    /**
     * Warm + slice the network around tile `(tileX, tileZ)`: streams `_streamNetwork` centered on the
     * tile's world center, then `_sliceNetwork()`, so the per-tile slices in `this._tiles` exist.
     * `_streamNetwork` is lazy-gated (move-threshold / dirty), so close-together calls reuse one stream.
     *
     * @param {number} tileX — tile column (world tile = [tileX·64,(tileX+1)·64))
     * @param {number} tileZ — tile row
     */
    ensureTile(tileX, tileZ) {
        this._streamNetwork(_scratchPt.set((tileX + 0.5) * CHUNK_SIZE, 0, (tileZ + 0.5) * CHUNK_SIZE))
        this._sliceNetwork()
    }

    /**
     * BUG-141 (owner 11-07: "it should always spawn you on relatively level ground and not right at the end of the
     * spur … under a 20% grade") + BUG-328 (owner 12-11: "no player ever spawns facing up a super steep hill … I also
     * don't like spawning in tunnels"). The free-roam seat near a road point `near` (queryNearest's answer): at least
     * SEAT_DEAD_END_M from a dead end, facing the long way, out of every bore by SEAT_PORTAL_M, and the deck from the
     * seat through SEAT_AHEAD_M ahead of the nose under SEAT_GOOD_GRADE on every SEAT_STEP_M chord. A dead end is found
     * by walking from a run's end through two-leg nodes (bends) to the first node that is not one: one leg = dead end.
     * Facing: away from a dead end, else toward the farther end of the run. A seat also stays SEAT_AHEAD_M from either
     * end of its run, so the road ahead and a neighbour's portal are both on runs it can read.
     * Search: the landed run first, then the other runs of the streamed network nearest first, each from its point
     * nearest `near` outward in SEAT_STEP_M steps, nothing past SEAT_REACH_M from `near`. The first spot under
     * SEAT_GOOD_GRADE wins; failing that the first under SEAT_MAX_GRADE; failing that the gentlest clear of a bore
     * (and only with no such spot the gentlest at all). Story mode never calls it: its region center is the unrefined
     * spawn (BUG-121). Returns { point, tangent (the way the nose points), grade (the steepest chord read), deadEnd,
     * runKey, arcS } or null.
     */
    freeRoamSeat(near) {
        const e0 = near && this._network.get(near.runKey)
        if (!e0 || !e0.points || e0.points.length < 2) return null
        const nx = near.point.x, nz = near.point.z
        const runs = []
        for (const [key, e] of this._network) {
            if (!e.points || e.points.length < 2) continue
            const q = _nearestOnPolyXZ(nx, nz, e.points, e.polyCum)
            if (key === near.runKey || q.d <= SEAT_REACH_M) runs.push({ key, e, s0: q.cum, d: key === near.runKey ? -1 : q.d })
        }
        runs.sort((a, b) => a.d - b.d)
        let ok20 = null, best = null
        for (const { key, e, s0 } of runs) {
            const P = e.points, C = e.polyCum, L = C[C.length - 1]
            const dA = this._deadEndReach(key, true), dB = this._deadEndReach(key, false)   // m past each end
            const lo = Math.max(SEAT_AHEAD_M, SEAT_DEAD_END_M - dA), hi = Math.min(L - SEAT_AHEAD_M, L - SEAT_DEAD_END_M + dB)
            const chord = (u, v) => {
                const a = _polyAtCum(P, C, u), b = _polyAtCum(P, C, v)
                return Math.abs(b.y - a.y) / Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z))
            }
            const bored = (s) => (e.tunnelSpans ?? []).some((sp) => s > sp.s0 - SEAT_PORTAL_M && s < sp.s1 + SEAT_PORTAL_M)
            for (let k = 0; k * SEAT_STEP_M <= L; k++) {
                for (const s of k ? [s0 + k * SEAT_STEP_M, s0 - k * SEAT_STEP_M] : [s0]) {
                    if (s < lo || s > hi) continue
                    const p = _polyAtCum(P, C, s)
                    if (Math.hypot(p.x - nx, p.z - nz) > SEAT_REACH_M) continue
                    // toward B: the road ahead is the rest of the run plus whatever lies past B (Infinity at a junction)
                    const aheadB = L - s + dB, aheadA = s + dA
                    const dir = (aheadB === aheadA ? L - s >= s : aheadB > aheadA) ? 1 : -1
                    let g = chord(s - SEAT_STEP_M / 2, s + SEAT_STEP_M / 2)
                    for (let u = 0; u < SEAT_AHEAD_M; u += SEAT_STEP_M) g = Math.max(g, chord(s + dir * u, s + dir * Math.min(SEAT_AHEAD_M, u + SEAT_STEP_M)))
                    const c = { key, e, s, dir, g, p, deadEnd: Math.min(s + dA, L - s + dB), bore: bored(s) }
                    if (!best || (best.bore && !c.bore) || (best.bore === c.bore && g < best.g)) best = c
                    if (c.bore) continue
                    if (g < SEAT_GOOD_GRADE) return this._seatOut(c)
                    if (g < SEAT_MAX_GRADE) ok20 ??= c
                }
            }
        }
        if (ok20 || best) return this._seatOut(ok20 ?? best)
        // the landed run is too short for any spot past both margins: its point nearest `near`, facing the long way
        const C = e0.polyCum, L = C[C.length - 1], s = Math.min(L, Math.max(0, runs[0].s0))
        return this._seatOut({ key: near.runKey, e: e0, s, dir: L - s >= s ? 1 : -1, g: Infinity, p: _polyAtCum(e0.points, C, s),
            deadEnd: Math.min(s + this._deadEndReach(near.runKey, true), L - s + this._deadEndReach(near.runKey, false)) })
    }

    // BUG-141/BUG-328: freeRoamSeat's answer from its chosen spot
    _seatOut({ key, e, s, dir, g, p, deadEnd }) {
        const P = e.points, C = e.polyCum, L = C[C.length - 1]
        const a = _polyAtCum(P, C, Math.max(0, s - 2)), b = _polyAtCum(P, C, Math.min(L, s + 2))
        const tangent = new THREE.Vector3((b.x - a.x) * dir, 0, (b.z - a.z) * dir).normalize()
        return { point: new THREE.Vector3(p.x, p.y, p.z), tangent, grade: g, deadEnd, runKey: key, arcS: s }
    }

    // BUG-141: meters from a run's end (A when atStart) to a dead end, walking on through two-leg nodes; Infinity when
    // the walk reaches a junction (three or more legs) or loops back.
    _deadEndReach(runKey, atStart) {
        let key = runKey, e = this._network.get(key), cell = atStart ? e.cellA : e.cellB, d = 0
        for (let hops = 0; hops < 64; hops++) {
            const inc = this._proto.nodeInc.get(_idKey(cell)) ?? []
            if (inc.length === 1) return d
            if (inc.length !== 2) return Infinity
            key = inc[0] === key ? inc[1] : inc[0]
            e = this._network.get(key)
            if (!e || key === runKey) return Infinity
            d += e.polyCum[e.polyCum.length - 1]
            cell = _idKey(e.cellA) === _idKey(cell) ? e.cellB : e.cellA
        }
        return Infinity
    }

    /**
     * Find the nearest valley-trunk centerline point to world position `(wx, wz)` within `radiusM`,
     * returning `{ point, tangent }` (tangent UNIT length) or `null` if nothing is within radius.
     * D-07 consumer: `resolveSpawn` reads `nearest.point` + `nearest.tangent` to place the truck on
     * the road facing down it.
     *
     * Searches the sliced per-tile splines in `this._tiles`, restricted to a tile block sized from
     * the radius (`ceil(radiusM/CHUNK_SIZE)` tiles each way, so the block always covers the full
     * radius — CR-01), falling back to the raw `this._network` polylines if no spline came within
     * radius. Samples each candidate spline at arc-length intervals using the
     * module-scope `_scratchPt` for the per-sample probe (no per-sample allocation); only the two
     * returned vectors are allocated. Safe to call before any tile is warmed (returns null, no throw).
     *
     * 09-17 (SURF-04 gap closure): after probeSlice finds the nearest DISCRETE sample bestU (=i/n,
     * ~2 m spacing), a LOCAL PROJECTION REFINE maps (wx,wz) to a continuous parameter refinedU by
     * projecting onto the two XZ polyline segments bracketing bestU (prev→bestU and bestU→next).
     * This makes nr.point.y C0-continuous as the query moves — eliminating the ~2 m staircase that
     * previously kicked the suspension via _sampleCarveWorld(designY = nr.point.y). The refine is
     * O(1) and allocation-free (uses only scalar locals + _scratchPt reuse for bracket evaluation).
     *
     * @param {number} wx — world x
     * @param {number} wz — world z
     * @param {number} [radiusM=200] — max XZ distance to accept a hit
     * @returns {{ point: THREE.Vector3, tangent: THREE.Vector3, runKey: string, arcS: number, camberSign: number } | null}
     *   arcS is run-global; camberSign maps run-frame camber into the slice's W→E sweep frame.
     *   The raw-polyline fallback returns runKey '' and arcS 0.
     */
    queryNearest(wx, wz, radiusM = 200) {
        if (!this._tiles) return null
        const r2 = radiusM * radiusM

        // ── D4 (plan 09-20): stateless arm-disambiguation ─────────────────────────
        // Switchback arms are always laterally separated (never vertically stacked, user-confirmed).
        // Physics stays a pure 2D height field — signature unchanged.
        //
        // Strategy: track TWO parallel bests:
        //   intBest* — nearest sample on a spline whose footprint the query is INTERIOR to
        //              (|signedLat| ≤ footprint half-width = roadHalfWidth + roadShoulderWidth)
        //   extBest* — globally nearest sample regardless of footprint membership
        //
        // Final selection: if any interior candidate was found, prefer it over the exterior
        // globally-nearest; otherwise fall back to the globally-nearest (existing behavior).
        //
        // signedLat = dx*tz − dz*tx  (lateral distance, sign = side — same formula as _sampleCarveWorld).
        // getTangentAt is called ONLY when a new nearest sample is discovered (rare), so the per-sample
        // hot path adds no extra work beyond the one getPointAt that already runs.
        // No new Vector3 allocations in the hot path — getTangentAt reuse via _scratchTan.
        const footprintHW = this._params.roadHalfWidth + this._params.roadShoulderWidth

        let extBestD2 = r2,  intBestD2 = r2
        let extBestSpline = null, intBestSpline = null
        let extBestU = 0,    intBestU = 0
        let extBestN = 0,    intBestN = 0
        let extBestRunKey = '', intBestRunKey = ''
        // BUG-10: run-arc endpoints of the matched slice (for run-global camber arcS + sign).
        let extBestArcS0 = 0, extBestArcS1 = 0, intBestArcS0 = 0, intBestArcS1 = 0

        // Aliases for the 09-17 projection refine (applied to whichever best wins below)
        let bestSpline = null, bestU = 0, bestN = 0, bestRunKey = ''
        let bestArcS0 = 0, bestArcS1 = 0

        const qTileX = Math.floor(wx / CHUNK_SIZE)
        const qTileZ = Math.floor(wz / CHUNK_SIZE)

        // Probe one slice: sample its spline at N arc-length intervals, track nearest U within radius.
        // D4: a sample is INTERIOR when the query sits within the footprint beside it — laterally within
        // footprintHW of its tangent AND along the road within one sample spacing `ds` of it. BUG-121: the
        // lateral test alone was against the tangent's infinite line, so from ~9 m off a road a sample 100+ m
        // up a bend whose straight continuation passed the query counted as interior and beat the true nearest
        // road (87 % of off-footprint queries on random seeds, worst +189 m). An interior sample therefore lies
        // within intR2 = footprintHW² + ds² of the query, which bounds both the tangent work and the skip below.
        // The first probe of a slice records the XZ box of exactly these samples (`sl.bb`); later probes skip
        // the slice when no sample in that box could pass either test: none can beat extBestD2, and none can be
        // interior (box beyond intR2) or beat intBestD2. Exact, not a bound — the scan order of the rest is
        // unchanged.
        const probeSlice = (sl) => {
            const bb = sl.bb
            const spline = sl.spline, runKey = sl.runKey ?? '', arcS0In = sl.arcS0 ?? 0, arcS1In = sl.arcS1 ?? 0
            const len = spline.getLength ? spline.getLength() : 0
            // ~1 sample / 2 m, clamped to [16, 256] — enough resolution for a 200 m radius query.
            const n = Math.max(16, Math.min(256, Math.ceil((len || 64) / 2)))
            const ds = (len || 64) / n, intR2 = footprintHW * footprintHW + ds * ds
            if (bb) {
                const ox = wx < bb[0] ? bb[0] - wx : wx > bb[1] ? wx - bb[1] : 0
                const oz = wz < bb[2] ? bb[2] - wz : wz > bb[3] ? wz - bb[3] : 0
                const bd2 = ox * ox + oz * oz
                if (bd2 >= extBestD2 && (bd2 > intR2 || bd2 >= intBestD2)) return
            }
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
            for (let i = 0; i <= n; i++) {
                const u = i / n
                spline.getPointAt(u, _scratchPt)
                if (!bb) {
                    if (_scratchPt.x < x0) x0 = _scratchPt.x; if (_scratchPt.x > x1) x1 = _scratchPt.x
                    if (_scratchPt.z < z0) z0 = _scratchPt.z; if (_scratchPt.z > z1) z1 = _scratchPt.z
                }
                const dx = _scratchPt.x - wx, dz = _scratchPt.z - wz
                const d2 = dx * dx + dz * dz
                if (d2 < extBestD2) {
                    extBestD2 = d2; extBestSpline = spline; extBestU = u; extBestN = n
                    extBestRunKey = runKey
                    extBestArcS0 = arcS0In; extBestArcS1 = arcS1In
                }
                // D4: check if this sample is a new interior nearest (footprint membership)
                if (d2 < intBestD2 && d2 <= intR2) {
                    // Compute signed lateral at this sample — getTangentAt reuses _scratchTan.
                    // This branch fires only for a candidate closer than the current interior best
                    // AND close enough to be interior at all (intR2), so it stays rare off the road too.
                    spline.getTangentAt(u, _scratchTan)
                    const tz = _scratchTan.z, tx = _scratchTan.x
                    // dx/dz are query − sample, so lateral = (sample − query) cross tangent
                    // signedLat = −dx*tz + dz*tx  (point-to-sample offset cross tangent, consistent
                    // with _sampleCarveWorld: signedLat = dx*tz − dz*tx where dx = samplePt − query)
                    const signedLat = (-dx) * tz - (-dz) * tx  // = dx_fwd*tz − dz_fwd*tx
                    const along = dx * tx + dz * tz             // BUG-121: the query beside THIS sample
                    if (Math.abs(signedLat) <= footprintHW && Math.abs(along) <= ds) {
                        intBestD2 = d2; intBestSpline = spline; intBestU = u; intBestN = n
                        intBestRunKey = runKey
                        intBestArcS0 = arcS0In; intBestArcS1 = arcS1In
                    }
                }
            }
            if (!bb) sl.bb = [x0, x1, z0, z1]
        }

        // Size the search block from the radius (CR-01). A hard-coded 3×3 block spans only ±1 tile
        // (±64 m), narrower than the default 200 m radius, so in-radius roads 2–3 tiles away were
        // silently missed and resolveSpawn fell through to terrain-only. `blk = ceil(radiusM/CHUNK_SIZE)`
        // guarantees every tile that could hold an in-radius point is scanned (200/64 → 4 tiles each way).
        const blk = Math.ceil(radiusM / CHUNK_SIZE)
        for (let dx = -blk; dx <= blk; dx++) {
            for (let dz = -blk; dz <= blk; dz++) {
                const key = `${qTileX + dx},${qTileZ + dz}`
                const segs = this._tiles.get(key)
                if (segs && segs.length) {
                    for (const s of segs) probeSlice(s)
                }
            }
        }

        // D4 (plan 09-20): arm-disambiguation — prefer interior spline over exterior.
        // If any spline's footprint contains the query, use it; otherwise fall back to the
        // globally-nearest spline (existing 09-17 behavior, fully preserved).
        if (intBestSpline) {
            bestSpline  = intBestSpline;  bestU = intBestU; bestN = intBestN
            bestRunKey  = intBestRunKey
            bestArcS0   = intBestArcS0;   bestArcS1 = intBestArcS1
        } else {
            bestSpline  = extBestSpline;  bestU = extBestU; bestN = extBestN
            bestRunKey  = extBestRunKey
            bestArcS0   = extBestArcS0;   bestArcS1 = extBestArcS1
        }

        if (bestSpline) {
            // ── 09-17 PROJECTION REFINE ─────────────────────────────────────────────
            // probeSlice found the nearest DISCRETE sample bestU (step = du = 1/bestN, ~2 m).
            // Project (wx,wz) onto the two XZ segments bracketing bestU to find a continuous
            // refinedU. This eliminates the ~2 m Y staircase that causes the physics bounce.
            // All work is done in scalars or by reusing _scratchPt — no new Vector3 per call.
            let refinedU = 0, refinedD2 = Infinity
            const refine = (spline, u0, n) => {
                const du = 1 / n
                const uPrev = Math.max(0, u0 - du)
                const uNext = Math.min(1, u0 + du)
                // Evaluate the three bracket points into scalars (reuse _scratchPt repeatedly).
                spline.getPointAt(uPrev, _scratchPt)
                const prevX = _scratchPt.x, prevZ = _scratchPt.z
                spline.getPointAt(u0, _scratchPt)
                const midX = _scratchPt.x, midZ = _scratchPt.z
                spline.getPointAt(uNext, _scratchPt)
                const nextX = _scratchPt.x, nextZ = _scratchPt.z

                // Project query (wx,wz) onto segment [prev→mid].
                const abX = midX - prevX, abZ = midZ - prevZ
                const lenSq = abX * abX + abZ * abZ
                const tA = lenSq < 1e-12 ? 0
                    : Math.max(0, Math.min(1, ((wx - prevX) * abX + (wz - prevZ) * abZ) / lenSq))
                const pxA = prevX + tA * abX, pzA = prevZ + tA * abZ
                const dA2 = (wx - pxA) ** 2 + (wz - pzA) ** 2

                // Project query (wx,wz) onto segment [mid→next].
                const cbX = nextX - midX, cbZ = nextZ - midZ
                const lenSqB = cbX * cbX + cbZ * cbZ
                const tB = lenSqB < 1e-12 ? 0
                    : Math.max(0, Math.min(1, ((wx - midX) * cbX + (wz - midZ) * cbZ) / lenSqB))
                const pxB = midX + tB * cbX, pzB = midZ + tB * cbZ
                const dB2 = (wx - pxB) ** 2 + (wz - pzB) ** 2

                // Pick the closer segment and map its projection fraction to a u value.
                if (dA2 <= dB2) { refinedU = uPrev + tA * (u0 - uPrev); refinedD2 = dA2 }
                else            { refinedU = u0 + tB * (uNext - u0);    refinedD2 = dB2 }
            }
            refine(bestSpline, bestU, bestN)
            // BUG-321: a run is sliced per tile, so at a slice's END sample the bracket above has only one
            // segment, and a query over the NEXT slice's first segment stuck to the shared end point until
            // that slice's second sample won (~0.5 m of travel, then a 6–9 cm step in the distance). At an
            // end sample, also refine the run's adjoining slice (same runKey, sharing that end's run arc; it
            // sits in a tile around the end point) and keep the nearer projection.
            if (bestRunKey && (bestU === 0 || bestU === 1)) {
                const sEnd = bestU === 1 ? bestArcS1 : bestArcS0
                bestSpline.getPointAt(bestU, _scratchPt)
                const eTileX = Math.floor(_scratchPt.x / CHUNK_SIZE), eTileZ = Math.floor(_scratchPt.z / CHUNK_SIZE)
                let keepU = refinedU, keepD2 = refinedD2
                for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                    for (const sl of this._tiles.get(`${eTileX + dx},${eTileZ + dz}`) ?? []) {
                        if (sl.runKey !== bestRunKey || sl.spline === bestSpline) continue
                        const u0 = Math.abs((sl.arcS0 ?? 0) - sEnd) < 1e-3 ? 0 : Math.abs((sl.arcS1 ?? 0) - sEnd) < 1e-3 ? 1 : -1
                        if (u0 < 0) continue
                        const len = sl.spline.getLength ? sl.spline.getLength() : 0
                        refine(sl.spline, u0, Math.max(16, Math.min(256, Math.ceil((len || 64) / 2))))   // probeSlice's n
                        if (refinedD2 < keepD2) {
                            keepU = refinedU; keepD2 = refinedD2
                            bestSpline = sl.spline; bestArcS0 = sl.arcS0 ?? 0; bestArcS1 = sl.arcS1 ?? 0
                        }
                    }
                }
                refinedU = keepU
            }

            // Two allocations (the returned vectors): point + unit tangent at the refined position.
            const point = bestSpline.getPointAt(refinedU)
            const tangent = bestSpline.getTangentAt(refinedU)   // getTangentAt returns a UNIT vector
            // BUG-10: arcS is now the RUN-GLOBAL arc (arcS0 + (arcS1−arcS0)·refinedU), NOT tile-local,
            // so camberProfile/roadQuality index the continuous run profile (no per-tile sawtooth).
            // camberSign maps the run-frame signed camber into a slice that may run E→W (reversed).
            const runArcS = bestArcS0 + (bestArcS1 - bestArcS0) * refinedU
            const camberSign = bestArcS1 >= bestArcS0 ? 1 : -1
            return { point, tangent, runKey: bestRunKey, arcS: runArcS, camberSign }
        }

        // Fallback: no sliced spline came within radius — probe the raw network polylines
        // (covers tiles whose slices were too short to spline, or queries before slicing settled).
        // This is the normal answer to a keep-out query that misses, so each run's XZ point box is
        // recorded on its first full scan (stamped with the rev + the points array it measured) and a
        // run whose box is no closer than fbD2 is skipped — none of its points could pass `d2 < fbD2`.
        let fbD2 = r2
        let fbPoints = null
        let fbIdx = -1
        if (this._network) {
            const rev = this._networkRev
            for (const e of this._network.values()) {
                const points = e.points
                const bb = e._qnBB
                const fresh = bb && bb.rev === rev && bb.pts === points && bb.n === points.length
                if (fresh) {
                    const ox = wx < bb.x0 ? bb.x0 - wx : wx > bb.x1 ? wx - bb.x1 : 0
                    const oz = wz < bb.z0 ? bb.z0 - wz : wz > bb.z1 ? wz - bb.z1 : 0
                    if (ox * ox + oz * oz >= fbD2) continue
                }
                let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
                for (let i = 0; i < points.length; i++) {
                    const p = points[i]
                    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x
                    if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z
                    const dx = p.x - wx, dz = p.z - wz
                    const d2 = dx * dx + dz * dz
                    if (d2 < fbD2) { fbD2 = d2; fbPoints = points; fbIdx = i }
                }
                if (!fresh) e._qnBB = { rev, pts: points, n: points.length, x0, x1, z0, z1 }
            }
        }
        if (!fbPoints) return null
        const p = fbPoints[fbIdx]
        const q = fbPoints[Math.min(fbPoints.length - 1, fbIdx + 1)]
        const rr = fbPoints[Math.max(0, fbIdx - 1)]
        const point = p.clone()
        const tangent = new THREE.Vector3(q.x - rr.x, q.y - rr.y, q.z - rr.z)
        if (tangent.lengthSq() < 1e-12) tangent.set(0, 0, 1)
        // Orient the fallback tangent WEST→EAST (increasing x) to match the sliced-spline path's
        // convention (_assignSlice reverses slices so getPoint(0)=west, getPoint(1)=east). Raw
        // this._network runs keep their build order and are NOT consistently W→E, so without this
        // the spawn heading (atan2(tangent.x, tangent.z)) could flip 180° vs the primary path
        // depending on build order (WR-04). Negate when the run points E→W so parity is deterministic.
        if (tangent.x < 0) tangent.negate()
        tangent.normalize()   // UNIT tangent (contract)
        // Fallback path: runKey unknown (network fallback lacks segment metadata), arcS=0.
        return { point, tangent, runKey: '', arcS: 0, camberSign: 1 }
    }

    /**
     * collectChunkSplinePoints — pre-sample nearby road splines into a flat [x,y,z, x,y,z, …] array
     * for the terrain carve (_carveTableGen).
     *
     * This is the SINGLE getPointAt site on the carve path: it runs once per chunk, outside the
     * 4225-vertex loop, and samples every candidate spline in the radius-sized tile block (the same
     * scan as queryNearest) at ~1.5 m arc intervals. The carve uses the points only as a cheap
     * nearest-distance probe to skip vertices no road can reach, plus their Y range to bound the
     * widest possible toe — the surface itself comes from _resolveRoadSurface (QUAL-07).
     *
     * Samples include points slightly beyond the chunk edge (the caller passes
     * `queryRadius = maxExt + CHUNK_SIZE * 0.71`) so adjacent chunks see the same spline points near
     * their shared boundary — no seam steps.
     *
     * @param {number} centerX — chunk center world X
     * @param {number} centerZ — chunk center world Z
     * @param {number} radiusM — search radius in meters
     * @returns {number[]} flat stride-3 positions (collectConnectorSamples appends the same layout)
     */
    collectChunkSplinePoints(centerX, centerZ, radiusM) {
        const pts = []
        const qTileX = Math.floor(centerX / CHUNK_SIZE)
        const qTileZ = Math.floor(centerZ / CHUNK_SIZE)
        const blk    = Math.ceil(radiusM / CHUNK_SIZE)

        for (let dx = -blk; dx <= blk; dx++) {
            for (let dz = -blk; dz <= blk; dz++) {
                const segs = this._tiles.get(`${qTileX + dx},${qTileZ + dz}`)
                if (!segs || !segs.length) continue
                for (const { spline } of segs) {
                    // ~1 sample per 1.5 m, clamped to [2, 512].
                    const len = spline.getLength() || 64
                    const n   = Math.max(2, Math.min(512, Math.ceil(len / 1.5)))
                    for (let i = 0; i <= n; i++) {
                        spline.getPointAt(i / n, _scratchPt)
                        pts.push(_scratchPt.x, _scratchPt.y, _scratchPt.z)
                    }
                }
            }
        }
        return pts
    }

    /**
     * QUAL-16: connector-arc centerline points near a chunk, as a flat stride-3 array
     * ([x, y=grade, z, …]; terrain.js reads STRIDE = 3). The terrain carve (_buildCarveTable) appends
     * these to its run-sample probe so its per-vertex distance SKIP doesn't drop a connector's OUTER
     * flank (a bend-outside toe vertex is far from every RUN sample, so without this the mesh leaves the
     * connector's fill/cut bench uncarved → a wall at the asphalt edge, while physics — which has no skip
     * — carves it, breaking mesh == collision). Pure fn of the streamed network (window-invariant).
     */
    collectConnectorSamples(centerX, centerZ, radiusM) {
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()
        const out = []
        const r2 = radiusM * radiusM
        // BUG-343: a bend's fill reaches its arc's center, past a shallow bank's own toe: the skip must not cull it.
        this._bendDiscsAt(centerX, centerZ)
        for (const q of this._bendDiscs.all) if ((q.x - centerX) ** 2 + (q.z - centerZ) ** 2 <= r2) out.push(q.x, this.runProfile(q.s, q.key, _CD_RP).gradeY, q.z)
        if (!this._deg2ArcTiles || !this._deg2ArcTiles.size) return out
        const seen = new Set()
        const blk = Math.ceil(radiusM / CHUNK_SIZE)
        const qTileX = Math.floor(centerX / CHUNK_SIZE), qTileZ = Math.floor(centerZ / CHUNK_SIZE)
        for (let dx = -blk; dx <= blk; dx++) for (let dz = -blk; dz <= blk; dz++) {
            const list = this._deg2ArcTiles.get(_tileKey(qTileX + dx, qTileZ + dz))
            if (!list) continue
            for (const arc of list) {
                if (seen.has(arc)) continue
                seen.add(arc)
                for (let i = 0; i < arc.points.length; i++) {
                    const px = arc.points[i].x, pz = arc.points[i].z
                    const ex = px - centerX, ez = pz - centerZ
                    if (ex * ex + ez * ez > r2) continue
                    out.push(px, arc.grades[i], pz)   // stride 3: [x, y, z]
                }
            }
        }
        return out
    }

    /**
     * Clear cached road data and remove any debug lines from the scene.
     * Clears the valley-trunk network and proto caches (the per-tile caches are gone).
     */
    invalidateCache() {
        // ── PERF-30: stale-until-replaced (param change) ─────────────────────────
        // With a network Worker wired and a warm network up, DEFER the destructive half of the
        // invalidation: keep the network/tiles/viz/generation/rev exactly as they are — the world
        // the player is driving stays coherent (rev-keyed caches still match the geometry they
        // were computed from) — and clear only the route-derivation caches (_invalidateProto: the
        // epoch bump discards in-flight replies, and sites/graph/cls re-derive under the new
        // params). adoptNetwork() then performs the WHOLE swap atomically: new network, rev bump,
        // and the _generation bump (regen:true) that signals ribbon + carve to rebuild.
        // Transient caveat, accepted: until the reply lands, an UNCACHED query against the stale
        // network re-derives sites/degrees under the new params (rev-cached answers — profiles,
        // pad planes — are unaffected, and a slider drag rarely moves the window mid-flight).
        if (this._networkDispatch && this._network && this._network.size > 0) {
            this._invalidateProto()
            const c = this._networkCenter
            this._networkDispatch({ x: c ? c.x : 0, z: c ? c.z : 0, radius: this._proto.radius, reason: 'params' })
            return
        }
        if (this._network) this._network.clear()
        if (this._tiles) this._tiles.clear()
        this._slicedFrom = null
        this._lastBandSig = null   // force the next _streamNetwork to rebuild (route/params changed)
        // D1: bump the single invalidation counter — signals ribbon tiles + carve chunks to rebuild.
        this._generation++
        this._networkRev++         // invalidate per-run profile/adjacency caches (route/params changed)
        this._invalidateProto()
    }

    /**
     * Per-frame entry point (08-07): stream the valley-trunk network around `center`, slice it into
     * per-tile splines, and — if the viz is enabled — refresh the centerline debug lines for the new
     * window. The streamer is lazy-gated (move-threshold / dirty / param-debounce) so this is cheap
     * when nothing changed. This is THE single road update path the render loop calls (replaces the
     * retired updateProto).
     *
     * @param {THREE.Vector3} center — stream center (same as terrain stream center)
     */
    update(center) {
        // ?hitch sub-buckets (D-arc): split stream(routing) vs slice(spline build).
        let _pt = performance.now()
        // PERF-30: the per-frame path may DEFER a real rebuild to the network Worker
        // (stale-until-replaced); every other caller (ensureTile, spawn resolve) builds
        // synchronously because it needs the answer now.
        this._streamNetwork(center, true)
        perfAdd('road.streamNetwork', performance.now() - _pt)
        _pt = performance.now()
        this._sliceNetwork()
        perfAdd('road.sliceNetwork', performance.now() - _pt)
    }

    /**
     * Set the streamed road radius (m) — how far around the view center the valley-trunk network is
     * built. Marks the network dirty so the next `update`/stream rebuilds the window at the new
     * radius. (Replaces the retired setProtoRadius — one viz now.)
     * @param {number} r — radius in meters
     */
    setRadius(r) {
        if (r > 0 && r !== this._proto.radius) {
            this._proto.radius = r
            this._proto.dirty = true
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // VALLEY-TRUNK STREAMING CORE (the real routing engine — D-08)
    //
    // Endless deterministic roads as a chain of valley-anchor connections, streamed
    // around the view center each frame (same model as terrain chunks). Cost is
    // dominated by altitude + grade with a SOFT (finite) grade penalty, so the route
    // wraps AROUND high ground instead of climbing it (D-04 / D-02 REVISED). This IS
    // the canonical RoadSystem core: _streamNetwork(center) builds this._network (the
    // single source of truth for slicing/queries), driven by the per-frame update(center)
    // entry point. (The centerline debug viz was deleted, QUAL-40 ROAD-03.) (`this._proto` is kept as the
    // streamer's internal state bag — stream radius, sites, band graph, node incidence, route cache.)
    // ═══════════════════════════════════════════════════════════════════════════

    _protoInit() {
        // FEAT-68: the D-09 cost-weight block (_proto.params: wDist/wAlt/wGrade/wOver/wTurn/
        // maxGrade/minTurnRadius) and its per-re-stream _refreshParams() copy are GONE with the
        // arc-lattice router that priced with them. v2's prices live in RANGER_PARAMS.roadV2 and
        // reach the router (main thread AND Worker) through the route spec — nothing to refresh.
        this._proto = {
            radius:   640,                                   // m — streamed road radius (set from terrain stream radius)
            sites:    new Map(),                             // FEAT-13 v2: "cmx,cmz" → blue-noise candidate sites
            aliveSites: new Map(),                           // FEAT-13 v2: "cmx,cmz" → Poisson-disk-accepted sites
            graph:    null,                                  // FEAT-13 v2: current band Urquhart {sig, edges, adj, key}
            nodeInc:  new Map(),                             // FEAT-13 v2: site-key → [runKey,…] incident registered edges
            cls:      new Map(),                             // route key (_edgeClsKey: node ids + rounded positions) → Centerline
            lastCenter: null,
            dirty:    true,
        }
        // D1 — single invalidation source (plan 09-19).
        // Bumped on every re-route (invalidateCache) AND every real re-stream (_streamNetwork past
        // lazy gate). Consumed by ribbon tiles (road-mesh.js builtGeneration) and terrain-carve
        // chunks (terrain.js builtRoadGeneration) to detect and rebuild stale geometry.
        this._generation = 0

        // Network-content revision (D-16 Phase 3). Bumped on every re-route (invalidateCache) and
        // every re-stream that actually REBUILDS the network (not the identical-signature skip below).
        // Per-run caches (runProfile/camberProfile/adjacency) key off this instead of _generation:
        // a positional re-stream that produces identical geometry leaves _networkRev untouched, so
        // those caches survive (the perf win) — and a real change bumps it, lazily invalidating them
        // (replaces the old eager BUG-14 clear-on-restream band-aid). Distinct from _generation, which
        // still drives ribbon/carve MESH rebuilds.
        this._networkRev = 0
        // PERF-50: last built junction-pad surface per node key, reused across adopts while its samples are identical
        // (_buildPadSurface); pruned to the live nodes in _detectNodeJunctions.
        this._padSurfCache = new Map()
        this._lastBandSig = null   // signature of the last built network window (for the rebuild skip)

        // Canonical valley-trunk network store — built ONLY by _streamNetwork.
        // key "g:<idA>:<idB>" (graph edge) → run entry { points, polyCum, clArc, centerline, cellA, cellB, … }.
        this._network = new Map()
        this._networkCenter = null   // center the current network was streamed around

        // Per-tile sliced spline store — built ONLY by _sliceNetwork from this._network.
        // key "<tileX>,<tileZ>" → { spline, points, runKey, arcS0, arcS1 }[] (a tile MAY hold several segments).
        // Each segment is a slice of ONE continuous network polyline cut at 64 m (CHUNK_SIZE)
        // boundaries, so adjacent tiles share the exact boundary point (C0) and tangent (C1) by
        // construction — NO shared-seam-waypoint machinery (D-06 REVISED).
        this._tiles = new Map()
        this._slicedFrom = null      // identity of the network the current slice was built from

        // Crossing classifier cache (P9 plan 04 — SURF-07; reworked into the FEAT-07/08/11/13 classifier).
        // key nodeKey "<round(x)>,<round(z)>" → { records: [...] } (crossings grouped by rounded point)
        // Pure function of this._network — deterministic + window-invariant by transitivity (D-16).
        // Cleared on re-stream (same site as this._tiles.clear()).
        this._junctions = new Map()
        // PERF: memo key for _detectJunctions, keyed by _networkRev like every other cache in this
        // file (_hintCache / _cellCands / _nodeJunctionsRev / _degreeDropsMemo). -1 = never computed.
        // Replaced an identity guard whose extra `_junctions.size > 0` clause silently defeated the
        // whole memo in graph mode (where zero crossings is the CORRECT answer) — see _detectJunctions.
        this._junctionsRev = -1
        this._crossingList = []      // flat per-crossing classified records (rebuilt with _junctions)
        // FEAT-07 Step 2: per-run index of AT_GRADE mid-span crossings to flatten toward {arc, nodeY}.
        this._crossingsByRun = new Map()   // runKey → [{ arc, nodeY, slope }] (rebuilt with _junctions)

        // FEAT-46: story-mode POI lay-by pads, pushed in by src/poi.js AFTER routing (setPoiPads).
        // null in free roam and in every headless gate ⇒ _poiPadCarve returns immediately and the
        // carve is bit-identical to a build without POIs. This is the seam that keeps the ratified
        // "POIs never influence routing determinism" rule true rather than merely intended.
        this._poiPads = null
        // FEAT-45: camp pads, pushed in by main.js when the player makes camp. Same record shape and
        // the SAME carve — _padsAll is the merged list every pad consumer reads, so there is exactly
        // one pad mechanism and a camp bench is a lay-by that happens to have been dug at runtime.
        this._campPads = null
        this._padsAll = null
        this._padsRev = 0   // QUAL-41 WORLD-01: bumped by every pad change; see surfaceRev()

        // ── Off-thread route pre-warming (PERF-03 Workstream A) ──────────────────
        // warmBandComplete() asks a Worker to route the connections the streamer will soon need and
        // posts the resulting primitives back; ingestRoutedConnections() drops them into _proto.cls. The
        // synchronous _streamNetwork then finds cache HITS instead of paying the 12–21 ms arc search
        // on a macro-cell crossing — the routing hitch moves off the main thread. If no dispatcher is
        // set (headless gates, or before wiring) routing stays fully synchronous: identical behavior,
        // so the invariance/restream gates are untouched. _routeEpoch tags each dispatch so a reply
        // from before a re-route (cls cleared) is discarded as stale.
        this._routeDispatch  = null        // (jobs, epoch) => post to Worker; set via setRouteDispatcher
        this._networkDispatch = null       // PERF-30: ({x,z,radius,reason}) => network Worker build; set via setNetworkDispatcher
        this._pendingRoutes  = new Set()   // cls keys requested from the Worker, awaiting a reply
        this._routeEpoch     = 0           // bumped on every _invalidateProto (param/route change)
        this.warmPlanDemand  = false       // PERF-31 W2: opt-in — warmBandComplete also warms the plan layer's route demand (worker pre-warm only; see _warmPlanJobs)
        this.warmFailed      = false       // a route worker reported a throw — the pre-warm loop gives up and builds synchronously
        this._urqMemo        = new Map()   // PERF-26: sig -> graph for the persist=false builds
    }

    /**
     * D1 — generation counter accessor (plan 09-19).
     * Returns the current generation; increments whenever the road network re-routes
     * (invalidateCache) or truly re-streams (_streamNetwork past lazy gate).
     * Consumed by road-mesh.js (builtGeneration) and terrain.js (builtRoadGeneration)
     * to detect and frame-spread-rebuild stale ribbon tiles and carve chunks.
     * @returns {number}
     */
    roadGeneration() { return this._generation }

    /**
     * Does the STREAMED network actually reach (x, z)?
     *
     * The carve and the ribbon read the network; when it does not cover a point, "no road here" and
     * "the road has not arrived yet" are indistinguishable to them. That ambiguity is the whole of
     * the teleport bug: jump to a spot the current window does not cover, terrain streams in and
     * carves flat (correctly, against what it can see), then the positional build lands — and a
     * 'move' adopt does NOT bump _generation (by design: window-invariant geometry must not
     * re-carve in-range tiles on every frame of driving), so nothing ever reconciles those chunks.
     * They stayed raw until evicted. terrain.js pairs this with builtRoadGeneration so a chunk
     * carved OUTSIDE coverage is re-carved once coverage arrives, without re-carving everything.
     */
    networkCoversXZ(x, z) {
        const c = this._proto.lastCenter, r = this._proto.radius
        if (!c || !(r > 0)) return false
        const dx = x - c.x, dz = z - c.z
        return dx * dx + dz * dz <= r * r
    }

    /**
     * Does the streamed network reach this CHUNK_SIZE tile? Corners + center, because coverage is a
     * circle and a tile is square, so a corner can be inside while the center is not. The terrain
     * carve (TerrainSystem._roadCoversChunk) and the ribbon (RoadMeshSystem._roadCoversTile) both read
     * THIS, so they agree about when a tile's emptiness is real.
     */
    networkCoversTile(tileX, tileZ) {
        const S = CHUNK_SIZE, x0 = tileX * S, z0 = tileZ * S
        return this.networkCoversXZ(x0, z0) || this.networkCoversXZ(x0 + S, z0)
            || this.networkCoversXZ(x0, z0 + S) || this.networkCoversXZ(x0 + S, z0 + S)
            || this.networkCoversXZ(x0 + S / 2, z0 + S / 2)
    }

    _invalidateProto() {
        this._proto.sites.clear()           // FEAT-13 v2: sites + Urquhart graph derive from seed + params
        this._proto.aliveSites.clear()
        this._bendPos?.clear()              // BUG-105: a bend's height reads the same terrain
        this._proto.graph = null
        this._urqMemo.clear()   // PERF-26: the persist=false memo derives from the same sites+params
        this._proto.nodeInc.clear()
        // Param changes affect routing results → drop the per-connection centerline cache
        // (a pure fn of params, so the next miss recomputes the new value).
        if (this._proto.cls) this._proto.cls.clear()
        // Off-thread routing (PERF-03 WS-A): the cleared cache must be re-warmable, and any Worker
        // reply still in flight was routed against the OLD params → bump the epoch so it's discarded
        // as stale, and clear pending so the new params' connections get re-dispatched.
        this._routeEpoch++
        this._pendingRoutes.clear()
    }

    // ── Off-thread route pre-warming API (PERF-03 Workstream A) ──────────────────
    /**
     * Wire the Worker route dispatcher. `fn(jobs, epoch)` posts _v2EdgeSpec jobs to the route
     * Worker pool (src/road-worker.js), which runs the SAME routeEdgeV2 the synchronous path
     * calls and replies via ingestRoutedConnections().
     * Until set, routing is fully synchronous (headless gates never set it → unchanged behavior).
     */
    setRouteDispatcher(fn) { this._routeDispatch = fn }

    /**
     * PERF-31 W2.2 — begin a pre-warmed build (network-worker use only; never call this on a
     * main-thread instance). The rebuild's rev bump and CR-02 memo bounds move HERE, to the
     * START of the warm→build pair: the rev still advances exactly once per real rebuild (so a
     * moved window's warm never reads the previous window's frozen delete set — the closed-set
     * rule stays rev-scoped), the bounds run before the warm fills the caches (so the build
     * cannot evict its own pre-warm), and the rebuild itself then SKIPS both via _prewarmCarry,
     * carrying the warm's rev-keyed pass-1 plan memos (delete verdicts, conflict pairs, samples
     * — pure fns of the cached routes) into the build instead of re-deriving them (measured:
     * the settle re-derivation ate nearly the whole off-thread routing win). Call once per
     * build request, BEFORE the first warmBandComplete pump; consumed by the next rebuild.
     */
    beginPrewarmedBuild() {
        this._networkRev++
        if (this._proto.cls && this._proto.cls.size > 1500) this._proto.cls.clear()
        this._prewarmCarry = true
    }

    /**
     * PERF-30: wire the network-Worker dispatcher. `fn({x, z, radius, reason})` asks the network
     * Worker (src/road-network-client.js) for a full off-thread build; the reply comes back
     * through adoptNetwork(). reason: 'move' = window change (stale-until-replaced), 'params' =
     * deferred invalidateCache (the swap bumps _generation). Until set, streaming is fully
     * synchronous (headless gates never set it → unchanged behavior).
     */
    setNetworkDispatcher(fn) { this._networkDispatch = fn }

    /** Current route epoch — dispatch tags carry it so stale (pre-re-route) replies are dropped. */
    routeEpoch() { return this._routeEpoch }

    /**
     * FEAT-17: pond route-around injection. Roads route AROUND ponds (streams are bridged instead).
     * Kept decoupled — main.js hands the water queries in; road.js never imports water.js. Both parts
     * of the exclusion ride this one call:
     *   Part B (anchor filter): noGoFn(x,z)→bool — anchor SITES inside a pond+skirt disc are dropped
     *     from the alive set (_aliveSitesIn), keeping graph nodes/junctions out of the water.
     *   Part A (arc exclusion, the actual guarantee): discsFn(minX,minZ,maxX,maxZ)→flat [cx,cz,r,...]
     *     — pond+skirt discs attached to every route SPEC as pure DATA (opts.pondDiscs), so the
     *     Worker pre-warm and the synchronous fallback route with the SAME exclusion and the cache
     *     stays byte-identical. The corridor search hard-blocks lattice cells inside a disc.
     * Both fns must be pure fns of (seed, coords, params) — window-invariance rides on it (the
     * WaterSystem is; see test/water-invariance.mjs). Invalidates the proto caches: the network
     * derives from the anchor set + route specs, so changing the filter changes the network.
     * Unset (headless gates) → behavior byte-unchanged.
     */
    setWaterNoGo(noGoFn, discsFn, streamAt = null) {
        this.streamAt = streamAt   // (x, z) => does a stream run here: no pothole over its culvert (road-potholes.js)
        this._waterNoGo = noGoFn
        this._pondDiscsInBBox = discsFn
        this._invalidateProto()
    }

    /**
     * Macro-column band half-width (cells each side of the center column), SCALED to the active road
     * radius so the registered network always covers the carved disc at every draw-distance preset.
     * See the ROAD_BAND_MARGIN block: ceil(R / spacing) covers the disc, +margin absorbs an edge's
     * reach past its nodes so no visible run is dropped (Mechanism B fix). Used by BOTH
     * warmBandComplete (pre-warm) and _streamNetwork (register) so they stay consistent.
     */
    _bandHalfWidth() {
        return Math.ceil(this._proto.radius / PROTO_ANCHOR_SPACING) + ROAD_BAND_MARGIN
    }

    /**
     * The streamed window (macro-cell box + signature) for a view center at the active radius — THE
     * one derivation of the band, shared by _streamNetwork and holdsWindow() so the "is this window
     * already built" question can never be answered two ways (PERF-33).
     */
    _bandAt(x, z) {
        const R = this._proto.radius
        const center_mx = Math.floor(x / PROTO_ANCHOR_SPACING)
        const HW = this._bandHalfWidth()
        const mx0 = center_mx - HW
        const mx1 = center_mx + HW
        const mz0 = Math.floor((z - R) / PROTO_ANCHOR_SPACING)
        const mz1 = Math.ceil((z + R) / PROTO_ANCHOR_SPACING)
        return { mx0, mx1, mz0, mz1, sig: `${mz0}:${mz1}:${mx0}:${mx1}:${this._generation}` }
    }

    /**
     * PERF-33: true when the network already installed IS the window a build at (x, z, radius) would
     * produce — the network is a pure function of the band (D-16), so such a build is a no-op. The
     * network client asks this before dispatching a queued 'move', which is how a request coalesced
     * while an earlier build was in flight dies instead of paying a second full adopt on arrival.
     */
    holdsWindow(x, z, radius) {
        return !this._proto.dirty && radius === this._proto.radius && this._network.size > 0
            && this._bandAt(x, z).sig === this._lastBandSig
    }

    /**
     * PERF-33: forget the stream center, so the next update() decides by BAND alone. The network
     * worker's instance persists across builds and has its own PROTO_REGEN_MOVE lazy gate: a request
     * landing < 96 m from the worker's previous center returned the OLD window unchanged, while the
     * main thread (which decides by band) kept re-requesting — a chain of full adopts, one per build
     * cycle, until the car cleared 96 m. A request IS the decision; an identical band still
     * short-circuits cheaply in _streamNetwork.
     */
    forgetStreamCenter() {
        this._networkCenter = null
    }

    /**
     * Warm-scan core (FEAT-68 v2 rewrite): collect every dispatchable route job for `edges`.
     * A v2 route is a PURE fn of (terrain, anchor pair, node heights, deg-2 pins) — no sibling
     * deps, no solo routes, no corridor discs — so a job is just the edge's _v2EdgeSpec and the
     * scan is a cache walk. The QUAL-14 dependency machinery (solo pre-warms, disc readiness,
     * solo-reuse adoption) died with it. Jobs are CANONICAL spellings only (id-ordered, the same
     * rule as _edgeCenterline); the reverse spelling derives from the cached forward on demand.
     *
     * `g`/`drop` are the caller's window graph + degree-drop set — needed to derive each edge's
     * deg-2 heading pins exactly as registration will (_v2EdgeDirs is window-invariant, so warm
     * windows and the streaming band agree). A cached DIRLESS entry for an edge that carries pins
     * is NOT cache-complete (the _edgeCenterline guard would re-route it synchronously) — the
     * scan re-dispatches it and the reply overwrites.
     *
     * Returns { jobs, deferred } — deferred means not yet cache-complete (replies still in flight):
     * callers rescan until false.
     *
     * QUAL-27: the per-call JOB and EVAL budgets (and their rotating resume cursor) are gone with
     * warmRoutes, the movement pre-warm they throttled. Every surviving caller — the network
     * Worker's own pre-warm, the plan-layer demand scan — wants the WHOLE list in one pass and
     * always passed Infinity for both.
     */
    _warmScan(g, drop, edges) {
        // FEAT-77's clearance pass (inside _v2EdgeDirs) needs the PASS-1 route of each edge and of
        // every partner it compares against, and a cache miss there routes SYNCHRONOUSLY on the
        // calling thread. Dispatch those first so the pool does them (measured 2026-09-22, seed 811
        // 2800 m story region: ~6 s of the 7.8 s pre-warm was pass-1 routes run inline on the
        // network worker's one thread, against ~0.7 s through the 4-worker pool).
        const pre = this._warmPass1(g, drop, edges)
        if (pre.jobs.length || pre.deferred) return pre
        const jobs = []
        let deferred = false
        for (let i = 0; i < edges.length; i++) {
            let [c1, c2] = edges[i]
            if ((c1[0] - c2[0] || c1[1] - c2[1] || c1[2] - c2[2]) > 0) [c1, c2] = [c2, c1]   // canonical spelling
            const dirs = this._v2EdgeDirs(g, drop, g.key(c1), g.key(c2))
            const key = this._edgeClsKey(c1, c2) + this._v2DirsNS(dirs)   // R4: pin-fingerprinted
            if (this._pendingRoutes.has(key)) { deferred = true; continue }
            const cached = this._proto.cls?.get(key)
            if (cached && (!dirs || cached._v2Dirs)) continue   // cache-complete (mirrors the _edgeCenterline guard)
            const spec = this._v2EdgeSpec(c1, c2, dirs)
            this._pendingRoutes.add(key)
            jobs.push(spec)
        }
        return { jobs, deferred }
    }

    /**
     * The pass-1 wave ahead of _warmScan. Two stages, because partner discovery needs the edge's
     * own pass-1 line: (1) each edge's pass-1 route; (2) once those are cached, the pass-1 routes of
     * every clearance partner (_v2ClearPartners — the same set _v2ClearanceFor will sample).
     * Pure dispatch: routes nothing itself beyond what _v2RunSample1 already would, and every key it
     * warms is one the clearance pass demands, so the output is unchanged (network-worker-parity).
     */
    _warmPass1(g, drop, edges, partners = true) {
        const jobs = []
        let deferred = false
        const seen = new Set()
        const want = (c1, c2) => {
            if ((c1[0] - c2[0] || c1[1] - c2[1] || c1[2] - c2[2]) > 0) [c1, c2] = [c2, c1]   // canonical spelling
            const kA = g.key(c1), kB = g.key(c2)
            if (seen.has(kA + '|' + kB)) return
            seen.add(kA + '|' + kB)
            const dirs = this._v2EdgeDirsBase(g, drop, kA, kB)
            const key = this._edgeClsKey(c1, c2) + this._v2DirsNS(dirs)
            if (this._pendingRoutes.has(key)) { deferred = true; return }
            const cached = this._proto.cls?.get(key)
            if (cached && (!dirs || cached._v2Dirs)) return
            this._pendingRoutes.add(key)
            jobs.push(this._v2EdgeSpec(c1, c2, dirs))
        }
        for (const [c1, c2] of edges) want(c1, c2)
        if (jobs.length || deferred || !partners) return { jobs, deferred }
        for (const [c1, c2] of edges) {
            const S = this._v2RunSample1(g, drop, c1, c2)
            if (!S) continue
            for (const [, [q1, q2]] of this._v2ClearPartners(g, drop, g.key(c1), g.key(c2), S)) want(q1, q2)
        }
        return { jobs, deferred }
    }

    // ── Story mode: mission geometry (FEAT-29 par oracle support) ───────────────
    /**
     * The graph the world ACTUALLY BUILT — the registered post-cull network, not the raw Urquhart
     * edge set.
     *
     * This distinction is load-bearing and cost a real bug. `_streamNetwork` runs
     * `_assembleGraphEdges`, which registers the Urquhart edges MINUS the spec-time degree drops
     * (`_degreeDrops`), and the mid-span T promotions then split some of those edges in two. The
     * roads that exist in the world are therefore never the raw Urquhart set. A planner that reads
     * `_buildUrquhart` directly — as missionGraph originally did — routes over edges the world
     * never builds, and draws confident blue lines across empty hillsides.
     *
     * Reading `_network` instead means the planner can only ever propose roads that were actually
     * built, and `edgeParData` returns their REGISTERED centerlines (identical to the ones the
     * ribbon and carve use) rather than re-routing them without their neighbors' context.
     *
     * @returns {{ edges: Array<[id,id,string,number]>, adj: Map<string,Set<string>>, key: (id)=>string,
     *             pos: (id)=>THREE.Vector3, idOf: Map<string,any> }}
     */
    networkGraph() {
        const edges = [], adj = new Map(), idOf = new Map()
        // Runs are 1:1 with abstract edges (the post-cull, post-T-promotion set). Everything that decides
        // per-edge — POI siting rolls once per edge — depends on this staying the EDGE count.
        const emit = (a, b, runKey, len) => {
            const ka = _idKey(a), kb = _idKey(b)
            idOf.set(ka, a); idOf.set(kb, b)
            if (!adj.has(ka)) adj.set(ka, new Set())
            if (!adj.has(kb)) adj.set(kb, new Set())
            adj.get(ka).add(kb); adj.get(kb).add(ka)
            edges.push([a, b, runKey, len])
        }
        // BUG-52: `len` is the run's DRIVEN arc (polyCum's end — the edgeParData domain), so the
        // planners weight an edge by the road, not the chord between its nodes.
        for (const [runKey, e] of this._network) {
            if (!e.cellA || !e.cellB) continue
            if (runKey.endsWith(PARALLEL_SUFFIX)) continue   // BUG-63: a second road between one node pair
            emit(e.cellA, e.cellB, runKey, e.polyCum?.[e.polyCum.length - 1])
        }
        return { edges, adj, key: _idKey, idOf, pos: (id) => this._nodePos(id) }
    }

    /**
     * BUG-63's parallel runs: a second road between one node pair (key PARALLEL_SUFFIX), in the world — drawn, carved,
     * collided — but not in networkGraph. `[{ key, cellA, cellB, centerline, length }]`, the centerline the points-backed
     * sampler over the run's driven arc (polyCum), as edgeParData hands out for a trimmed run. Read-only. FEAT-154:
     * poi.js rows a parallel that crosses the story wall like any other road out.
     */
    parallelRuns() {
        const out = []
        for (const [key, e] of this._network) {
            if (!key.endsWith(PARALLEL_SUFFIX) || !e.points || e.points.length < 2 || !e.polyCum) continue
            out.push({ key, cellA: e.cellA, cellB: e.cellB, centerline: _pointSampler(e.points, e.polyCum), length: e.polyCum[e.polyCum.length - 1] })
        }
        return out
    }

    /**
     * Routed geometry for one graph edge, in the form the par oracle consumes:
     * `{ centerline, gradeAt(s), key }`. Reuses the registered network entry when the edge is
     * streamed; otherwise routes it (cached in _proto.cls) and grades a fresh sample — the same
     * five lines _assembleGraphEdges uses, so par is computed on the SAME curve the carve builds.
     *
     * A cache miss routes synchronously (routeEdgeV2, tens of ms). Mission-offer time only —
     * never the frame loop (FEAT-29 acceptance).
     */
    edgeParData(c1, c2) {
        const key = `g:${_idKey(c1)}:${_idKey(c2)}`
        const alt = `g:${_idKey(c2)}:${_idKey(c1)}`
        // Return the REGISTERED key, not the one the caller happened to build. An edge is stored
        // under whichever endpoint order _assembleGraphEdges saw first, so `g:A:B` and `g:B:A` name
        // the same road — but road-quality HASHES the runKey, so handing back the reversed spelling
        // yields a different surface-quality series for the same stretch of tarmac.
        // BUG-53: a run's primitive centerline is a stale record wherever its points left it (its
        // offCurveSpans — a promoted T's departure band, a shove's deflection) — hand consumers a
        // points-backed sampler instead, so GPS/mission lines follow the road that actually exists.
        // The shim covers the consumed surface: .pointAt(s) and .length
        // (mission.js/gps.js/poi.js/paper-route.js).
        //
        // BUG-41: that shim originally kept the PRE-MERGE centerline arc (`clArc`) so existing `s`
        // values would keep their meaning. That was the defect. A merged run's points follow the
        // winner's course, so its clArc is no longer the arc of the road underneath them — measured
        // on seed 6, 10 of 52 runs off by 2.10% (p50) to 6.80% (33.3 m), which made par price a road
        // SHORTER than the one driven, and par is the FEAT-53 payout denominator. Worse, the
        // handed out spoke two arc domains at once — poi.js's ceded-road rejection compared them
        // directly with a ±20 m tolerance against a ≤33 m error.
        //
        // INVARIANT: what this returns speaks ONE arc domain throughout, and it is the run's DRIVEN
        // arc — the same domain as runProfile().gradeY, the carve, the ribbon, the physics and every
        // span record. For a merged run that is polyCum. For a plain run the analytic centerline IS
        // that road (its length matches clArc's end exactly, and polyCum — the chord sum of its own
        // samples — agrees to 0.040% worst case), so it is kept: its curvatureAt is exact, and par
        // integrates curvature as its dominant term. Do not "unify" that to a sampler; the ±3 m
        // finite difference would smear curvature on every plain run to buy 0.04%.
        const clOf = (hit) => hit.offCurveSpans ? _pointSampler(hit.points, hit.polyCum) : hit.centerline
        const arcOf = (hit) => hit.offCurveSpans ? hit.polyCum : hit.clArc
        const par = (k, hit) => {
            // runProfile indexes arcPos from -(arcOrigin), so a non-zero origin would shift the
            // driven arc out from under the sampler and silently restore the bug. Measured 0 on
            // every run; fail loudly rather than assume it stays that way.
            if (hit.arcOrigin) throw new Error(`BUG-41: run ${k} has arcOrigin ${hit.arcOrigin}; edgeParData assumes 0`)
            const cl = clOf(hit)
            if (hit.surface) cl.surface = SURFACES[hit.surface]   // FEAT-423: rides with the line, so par prices it on every route
            return { key: k, centerline: cl, gradeAt: _gradeSampler(hit.points, arcOf(hit)) }
        }
        if (this._network.has(key)) return par(key, this._network.get(key))
        if (this._network.has(alt)) return par(alt, this._network.get(alt))
        // (QUAL-24 chain-span view removed with the merge — runs are 1:1 with edges.)
        // Dirless on purpose: this fallback only touches never-registered edges (no settled
        // adjacency to derive deg-2 heading pins from). If the edge later registers, the
        // _edgeCenterline cache guard re-routes it heading-ful and overwrites.
        const cl = this._edgeCenterline(c1, c2)
        if (!cl || cl.length < 1e-6) return null
        const n = Math.max(1, Math.ceil(cl.length / PROTO_SAMPLE_DS))
        const pts = new Array(n + 1)
        const clArc = new Float64Array(n + 1)
        for (let i = 0; i <= n; i++) {
            const s = cl.length * i / n
            clArc[i] = s
            const p = cl.pointAt(s)
            pts[i] = new THREE.Vector3(p.x, this._coarseH(p.x, p.z), p.z)
        }
        this._v2GradePts(pts, clArc, { apron: this._v2ApronEnds(c1, c2) })   // FEAT-68: par prices the same profile the carve builds
        return { key, centerline: cl, gradeAt: _gradeSampler(pts, clArc) }
    }

    /**
     * Pre-route this instance's whole registered band OFF-THREAD, and report when nothing is left.
     *
     * Routing is ~99% of the cost of a cold stream (measured: 19.5 s cold at 2200 m radius vs
     * 0.21 s once the per-connection route cache is populated). So a large read-only network — the
     * story-mode mission planner — becomes essentially free to build IF its routes are warmed in
     * advance on the road Worker.
     *
     * @returns {boolean} true once every connection in the band is cached (nothing dispatched, no
     *   replies outstanding, no deferred dependencies) — callers pump until it returns true.
     */
    warmBandComplete(center) {
        if (!this._routeDispatch) return true        // no worker (headless/tests): nothing to warm
        const R = this._proto.radius
        const cmx = Math.floor(center.x / PROTO_ANCHOR_SPACING)
        const HW = this._bandHalfWidth()
        const mx0 = cmx - HW - PREWARM_MARGIN, mx1 = cmx + HW + PREWARM_MARGIN
        const mz0 = Math.floor((center.z - R) / PROTO_ANCHOR_SPACING) - PREWARM_MARGIN
        const mz1 = Math.ceil((center.z + R) / PROTO_ANCHOR_SPACING) + PREWARM_MARGIN
        const g = this._buildUrquhart(mx0, mx1, mz0, mz1, false)
        // Only the edges that will actually REGISTER — same in-band filter _assembleGraphEdges
        // applies. The raw band+margin Urquhart set is ~5x larger (260 vs 50 edges at a 1400 m
        // radius), and warming all of it routes roads no mission can ever use.
        const inBand = this._nodeInBand(mx0, mx1, mz0, mz1)
        // QUAL-21 Stage 2: skip degree-capped edges (settled spec-time — never registered/routed).
        const { drop } = this._degreeDrops(mx0, mx1, mz0, mz1)
        const edges = g.edges.filter(([c1, c2]) => !drop.has(g.key(c1) + '|' + g.key(c2)) && (inBand(c1) || inBand(c2)))
        const { jobs, deferred } = this._warmScan(g, drop, edges)
        if (jobs.length > 0) this._routeDispatch(jobs, this._routeEpoch)
        if (jobs.length > 0 || deferred) return false
        // PERF-31 W2 (pin parity): the registered band is cached — now warm the PLAN layer's
        // demand (settle 1-ring incident edges, then census discovery partners) so the build
        // thread routes ~nothing. Multi-round by construction: partners need the settle edges'
        // routes to exist, so each pump advances one wave and the caller keeps pumping.
        // OPT-IN (warmPlanDemand): the wave-3 settle derivation is a single ~4.6 s synchronous
        // bite (measured, 1400 m window) — fine inside the network worker's pre-warm where it
        // replaces the build's own settle cost, a freeze anywhere a main-thread caller pumps
        // this (mission warm, map2d). Main-thread callers keep the wave-1-only behavior.
        if (!this.warmPlanDemand) return true
        const p = this._warmPlanJobs(center)
        if (p.jobs.length > 0) this._routeDispatch(p.jobs, this._routeEpoch)
        return p.jobs.length === 0 && !p.deferred
    }

    /**
     * PERF-31 W2 (pin parity): enumerate the PLAN layer's route demand beyond the registered
     * band, with the same pins the build will derive, so warmBandComplete can pre-route it
     * off-thread. Two waves, mirrored from the build:
     *   1. the settle set — _v2SettleDeletions's selection verbatim: post-drop edges incident
     *      to any endpoint node of an in-band edge (the 1-ring whose deletions can flip an
     *      in-band pin);
     *   2. census partners — _v2ConflictPairs's discovery bound verbatim: wide-graph edges
     *      whose chord comes within censusChordM(+stride slack) of a settle edge's route,
     *      pin-derived through the SAME graph the census will sample them with (band graph
     *      when the edge is spelled there, the degree-drop wide graph otherwise).
     * Wave 2 needs wave 1's routes in cache, so a pump that dispatches wave-1 jobs stops
     * there and the next pump discovers partners against the cached routes.
     * Read-only on plan state: routes nothing itself, never calls _v2DeleteFor — it only
     * derives job specs via the shared _warmScan/_v2EdgeDirs machinery. The graphs/bounds are
     * the BUILD's own (no prewarm margin), so cache keys match what _assembleGraphEdges and
     * its plan passes will demand.
     */
    _warmPlanJobs(center) {
        const R = this._proto.radius
        const cmx = Math.floor(center.x / PROTO_ANCHOR_SPACING)
        const HW = this._bandHalfWidth()
        const mx0 = cmx - HW, mx1 = cmx + HW
        const mz0 = Math.floor((center.z - R) / PROTO_ANCHOR_SPACING)
        const mz1 = Math.ceil((center.z + R) / PROTO_ANCHOR_SPACING)
        const g = this._buildUrquhart(mx0, mx1, mz0, mz1, false)
        const { drop, wide } = this._degreeDrops(mx0, mx1, mz0, mz1)
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        // Wave 0 — BUG-341: the pass-1 lines _v2WindowEdges reads to find roads that only pass through.
        // First its reach candidates, then the legs at its edges' nodes (the T forecast reads those).
        if (this._proto.radius <= ROAD_REACH_MAX_R) {
            const s0 = this._warmPass1(g, drop, this._v2ReachCandidates(g, drop, mx0, mx1, mz0, mz1), false)
            if (s0.jobs.length || s0.deferred) return s0
            const s01 = this._warmPass1(g, drop, this._v2IncidentEdges(g, drop, this._v2BandEdges(g, drop, mx0, mx1, mz0, mz1)), false)
            if (s01.jobs.length || s01.deferred) return s01
        }
        // Wave 1 — the settle set (the same selection _v2SettleDeletions settles).
        const settleEdges = this._v2SettleEdges(g, drop, mx0, mx1, mz0, mz1)
        const s1 = this._warmScan(g, drop, settleEdges)
        if (s1.jobs.length || s1.deferred) return s1
        // Wave 2 — census discovery partners against the (now cached) settle routes.
        const CHORD = (this._v2Costs().censusChordM ?? 300)
        const spell = this._v2EdgeSpellings(g)
        const seen = new Set()
        for (const [c1, c2] of settleEdges) {
            const kA = g.key(c1), kB = g.key(c2)
            seen.add(kA < kB ? kA + '|' + kB : kB + '|' + kA)   // settle edges are already warmed
        }
        const partnersG = [], partnersW = []
        for (const [c1, c2] of settleEdges) {
            // The census samples `own` at PROTO_SAMPLE_DS and strides 8 — reproduce that walk on
            // the cached centerline (pure cache hit after wave 1; XZ only, no height needed).
            const cl = this._edgeCenterline(c1, c2, this._v2EdgeDirs(g, drop, g.key(c1), g.key(c2)))
            if (!cl || cl.length < 1e-6) continue
            const n = Math.max(1, Math.ceil(cl.length / PROTO_SAMPLE_DS))
            const own = []
            for (let i = 0; i <= n; i += 8) own.push(cl.pointAt(cl.length * i / n))
            const { minx, maxx, minz, maxz } = _xzBox(own)
            for (const { q1, q2, ab, ck: qck, A, B } of this._edgeEnds(wide)) {
                if (seen.has(qck)) continue
                if (drop.has(ab)) continue
                const A2 = A ?? this._nodePos(q1), B2 = B ?? this._nodePos(q2)
                { const ex = A2.x - B2.x, ez = A2.z - B2.z; if (ex * ex + ez * ez <= _mband2) continue }
                if (Math.max(A2.x, B2.x) < minx - CHORD || Math.min(A2.x, B2.x) > maxx + CHORD
                    || Math.max(A2.z, B2.z) < minz - CHORD || Math.min(A2.z, B2.z) > maxz + CHORD) continue
                if (_chordToRoute(A2, B2, own, CHORD) > CHORD + 16) continue
                seen.add(qck)
                const spQ = spell.get(qck)
                if (spQ) partnersG.push(spQ)
                else partnersW.push([q1, q2])
            }
        }
        const s2g = this._warmScan(g, drop, partnersG)
        const s2w = this._warmScan(wide, drop, partnersW)
        if (s2g.jobs.length || s2w.jobs.length || s2g.deferred || s2w.deferred)
            return { jobs: [...s2g.jobs, ...s2w.jobs], deferred: s2g.deferred || s2w.deferred }
        // Wave 3 — the settle pass's PASS-2 pins. Run the same _v2SettleDeletions the build will
        // run (a pure fn of pass-1 routes, which are all cached now — its _v2DeleteFor calls are
        // memo/cache walks, and the odd 2-ring sample it still needs routes synchronously here
        // and lands in cache). This is enumeration ONLY from the build's perspective:
        // _streamNetwork bumps _networkRev before _assembleGraphEdges, so every rev-keyed
        // verdict/frozen set minted here dies at the bump and the build re-derives its own from
        // the same cached routes. If any node's pin CLASS flipped, rescan everything —
        // _v2EdgeDirs now reads the frozen sets and yields the flipped (built-degree) keys the
        // plan's pass 2 will demand; _warmScan skips all the unflipped (already cached) keys.
        if (this._v2SettleDeletions(g, drop, wide, mx0, mx1, mz0, mz1)) {
            const s3 = this._warmScan(g, drop, settleEdges)
            const s3g = this._warmScan(g, drop, partnersG)
            const s3w = this._warmScan(wide, drop, partnersW)
            return { jobs: [...s3.jobs, ...s3g.jobs, ...s3w.jobs],
                     deferred: s3.deferred || s3g.deferred || s3w.deferred }
        }
        return { jobs: [], deferred: false }
    }

    /**
     * QUAL-14 perf: export the route cache as plain primitive-descriptor entries (structured-
     * clonable) for main.js's in-session cache, so returning to a seed visited earlier this
     * session is instant. Centerlines rebuild losslessly from their descriptors, so this is the
     * whole cache state.
     */
    exportRouteCache() {
        // Third tuple element = the FEAT-68 _v2Dirs tag (dirs-aware routing) — without it every
        // imported entry would read as dirless and registration would re-route the whole cache.
        // (clsSolo died with the QUAL-14 dependency machinery — v2 has no solo routes.)
        const dump = (m) => m ? [...m.entries()].map(([k, cl]) => [k, cl.primitives, cl._v2Dirs ? 1 : 0]) : []
        return { cls: dump(this._proto.cls) }
    }

    /** QUAL-14 perf: import a persisted route cache (fills only missing keys — live entries win). */
    importRouteCache(data) {
        if (!data) return
        if (!this._proto.cls) this._proto.cls = new Map()
        for (const [k, prims, v2dirs] of data.cls || []) {
            if (!this._proto.cls.has(k) && prims && prims.length) {
                const cl = centerlineFromDescriptors(prims)
                if (v2dirs) cl._v2Dirs = true
                this._proto.cls.set(k, cl)
            }
        }
    }

    /**
     * Consume Worker-routed connections: drop each {key, prims, v2Dirs} into
     * _proto.cls (the memoization the synchronous router would otherwise fill). Stale replies
     * (epoch != current — a re-route happened since dispatch) are discarded wholesale. Pure cache
     * population: the network/slices/queries are untouched until the next natural _streamNetwork,
     * which then finds these as cache hits. A live entry wins over a reply UNLESS the reply
     * upgrades a dirless entry to heading-ful (the _edgeCenterline cache-poisoning guard's rule).
     * prims:null = the worker raced ahead of 'init' — the key re-warms on a later scan.
     */
    ingestRoutedConnections(results, epoch) {
        if (epoch !== this._routeEpoch) return   // routed against stale params — discard
        if (!this._proto.cls) this._proto.cls = new Map()
        for (const r of results) {
            this._pendingRoutes.delete(r.key)
            if (r.failed) this.warmFailed = true
            if (!r.prims) continue
            const have = this._proto.cls.get(r.key)
            if (have && (have._v2Dirs || !r.v2Dirs)) continue
            const cl = centerlineFromDescriptors(r.prims)
            if (r.v2Dirs) cl._v2Dirs = true
            if (r.dirsSpec) cl._v2DirsSpec = r.dirsSpec   // R-01: as the sync path sets it — the re-route reads it
            this._proto.cls.set(r.key, cl)
        }
    }


    // ── PERF-30: network export/adopt (the network-worker protocol) ─────────────────────────────
    /**
     * Serialize the REGISTERED network — everything a second RoadSystem needs to answer surface/
     * slice/junction queries as if it had built the network itself — as structured-clonable data.
     * Runs carry their exact primitive centerline as descriptors (the importRouteCache convention:
     * centerlines rebuild losslessly via centerlineFromDescriptors). Planner state that post-build
     * consumers read rides along: the R4 frozen delete set (_graphDegreeOf / pads / leaf tapers
     * classify by BUILT degree), the band graph (so the adopter never re-runs Delaunay), the
     * condemned keys (story reads the mark at run start), and the census tallies.
     * Typed arrays are COPIES — postMessage transfer must not detach the live entries.
     */
    exportNetwork() {
        const runs = []
        for (const [key, e] of this._network) {
            const n = e.points.length
            const pts = new Float64Array(n * 3)
            for (let i = 0; i < n; i++) {
                pts[i * 3] = e.points[i].x; pts[i * 3 + 1] = e.points[i].y; pts[i * 3 + 2] = e.points[i].z
            }
            runs.push({
                key, cellA: e.cellA, cellB: e.cellB, arcOrigin: e.arcOrigin ?? 0,
                pts,
                polyCum: Float64Array.from(e.polyCum),
                clArc: Float64Array.from(e.clArc),
                prims: e.centerline ? e.centerline.primitives : null,
                v2Dirs: !!(e.centerline && e.centerline._v2Dirs),
                tunnelSpans: e.tunnelSpans ?? null,
                offCurveSpans: e.offCurveSpans ?? null,
                rerouted: !!e.rerouted, condemned: !!e.condemned,
                ...(e.mapHidden ? { mapHidden: true } : {}),   // FEAT-326 PROTOTYPE (DEC-507): the boss road is not drawn on the map
                ...(e.mapOpen ? { mapOpen: true } : {}),       // …and the open exit and the camp leg are drawn through the fog
                ...(e.surface ? { surface: e.surface } : {}),   // FEAT-423: 'gravel' / 'dirt'; absent on a paved road
            })
        }
        // Band box parsed back out of the sig (mz0:mz1:mx0:mx1:gen) — the adopter re-composes the
        // sig with its OWN _generation so its _streamNetwork short-circuits on the adopted window.
        let band = null
        if (this._lastBandSig) {
            const [mz0, mz1, mx0, mx1] = this._lastBandSig.split(':').map(Number)
            band = { mz0, mz1, mx0, mx1 }
        }
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen : null
        const g = this._proto.graph
        // The degree pass deletes dropped pairs from g.adj but leaves g.edges raw (see
        // _assembleGraphEdges) — export both, or the adopter resurrects every dropped edge when it
        // rebuilds adj (measured: a dropped pair came back as a phantom degree-3 junction).
        let dropped = null
        if (g) {
            dropped = []
            for (const [a, b] of g.edges) {
                if (!g.adj.get(g.key(a))?.has(g.key(b))) dropped.push([g.key(a), g.key(b)])
            }
        }
        return {
            center: this._networkCenter ? { x: this._networkCenter.x, z: this._networkCenter.z } : null,
            radius: this._proto.radius,
            band,
            runs,
            graph: g ? { sig: g.sig, edges: g.edges, dropped } : null,
            delFrozen: delF ? [...delF.del] : [],
            delFlip: delF ? [...delF.flip] : [],
            // FEAT-76: the promoted-T tables. The adopter cannot re-derive these — they are a
            // product of the build, not of the coordinates — and without them _graphDegreeOf reads
            // the raw graph, so a node the T turned into a two-leg bend comes back as a phantom
            // three-way junction (measured: degree 3 vs 4 at [-3,1,1], network-worker-parity red).
            promoted: [...this._promoted].map(([k, r]) => [k, {
                id: r.id, x: r.pos.x, y: r.pos.y, z: r.pos.z, gx: r.gx, gz: r.gz, ...(r.axis ? { axis: r.axis } : {}),
            }]),
            promotedAway: [...this._promotedAway],
            // PERF-50 (QUAL-40 ROAD-01): the AT_GRADE flatten index the build's _detectJunctions already filled
            // (runKey → [{ arc, nodeY, slope }], [] on shipped worlds since BUG-57 / DEC-471), so the adopter
            // never re-runs that O(runs × segs) scan on the main thread (~42 ms per adopt at story radius).
            crossings: [...this._crossingsByRun],
            // FEAT-265: restored Urquhart sides, which _graphDegreeOf adds (absent when none, so such a world exports as before)
            ...(this._v2Restored?.size ? { restored: [...this._v2Restored] } : {}),
            tallies: {
                shoves: this._v2Shoves || 0, reroutes: this._v2Reroutes || 0,
                infeasible: this._v2Infeasible || 0, condemned: this._v2Condemned || 0,
            },
        }
    }

    /**
     * Adopt a network built elsewhere (the PERF-30 network worker — or exportNetwork() of any
     * other instance). Replaces this instance's registered network ATOMICALLY within this call:
     * fills _network, restores the planner state consumers read (frozen deletes, band graph,
     * condemned marks), and performs the SAME post-rebuild bookkeeping _streamNetwork does — rev
     * bump (every rev-keyed cache invalidates in the same swap), slice reset, crossing index (shipped).
     * After adopting, _streamNetwork with the same (center, radius, params) short-circuits at the
     * band-sig guard, so play keeps driving this network until the next real window change.
     */
    adoptNetwork(data, opts = null) {
        // regen:true = this build replaced the network's SHAPE (param change), not just its window —
        // bump the single invalidation counter so ribbon tiles + carve chunks rebuild against the
        // new geometry (the half of invalidateCache() that was deferred to this swap). A positional
        // adopt must NOT bump it (D1: window-invariant geometry — rebuilding in-range tiles is
        // pure waste and flickers).
        if (opts && opts.regen) this._generation++
        // BUG-76: a POSITIONAL adopt can still change geometry inside chunks that are already carved —
        // a mid-span T promotion exists or not depending on the window (the FEAT-77 clearance re-route
        // sees different neighbors, so the plan declines the T), and a flip has been measured 114 m
        // from the car. No generation bump reaches those chunks, so capture the OLD network here
        // (entries are never mutated, only the Map is cleared) and diff it after the swap.
        const diffOld = !(opts && opts.regen) && this._network.size > 0
            ? { runs: new Map(this._network), pads: this.padReachNodes() }
            : null
        const keepProfiles = diffOld ? this._profileKeepSnapshot() : null
        this._networkCenter = data.center ? new THREE.Vector3(data.center.x, 0, data.center.z) : null
        this._proto.lastCenter = this._networkCenter ? this._networkCenter.clone() : null
        this._proto.dirty = false
        if (data.radius > 0) this._proto.radius = data.radius
        this._lastBandSig = data.band
            ? `${data.band.mz0}:${data.band.mz1}:${data.band.mx0}:${data.band.mx1}:${this._generation}`
            : null
        this._networkRev++   // one swap: every rev-keyed cache (profiles, camber, adjacency, leaf flags) invalidates together
        this._network.clear()
        this._slicedFrom = null
        if (this._tiles) this._tiles.clear()
        if (this._junctions) this._junctions.clear()
        this._junctionsRev = -1
        for (const r of data.runs) {
            const n = r.pts.length / 3
            const points = new Array(n)
            for (let i = 0; i < n; i++) points[i] = new THREE.Vector3(r.pts[i * 3], r.pts[i * 3 + 1], r.pts[i * 3 + 2])
            let cl = null
            if (r.prims && r.prims.length) {
                cl = centerlineFromDescriptors(r.prims)
                if (r.v2Dirs) cl._v2Dirs = true
            }
            const entry = {
                points, arcOrigin: r.arcOrigin, centerline: cl,
                polyCum: r.polyCum, clArc: r.clArc,   // PERF-56 ROAD-05: exportNetwork's arrays are already private copies (transferred across the Worker)
                cellA: r.cellA, cellB: r.cellB, tunnelSpans: r.tunnelSpans || null,
            }
            // Optional fields mirror the registration sites: absent on a plain run, present on a
            // merged/shoved one — consumers distinguish by presence.
            if (r.offCurveSpans) entry.offCurveSpans = r.offCurveSpans
            if (r.mapHidden) entry.mapHidden = true
            if (r.mapOpen) entry.mapOpen = true
            if (r.surface) entry.surface = r.surface
            if (r.rerouted) entry.rerouted = true
            if (r.condemned) entry.condemned = true
            this._network.set(r.key, entry)
        }
        // R4 frozen deletes at THIS instance's new rev — _graphDegreeOf subtracts them, so pads,
        // leaf tapers and pins classify by the built network exactly as the builder did.
        this._v2DelFrozen = { rev: this._networkRev, del: new Set(data.delFrozen || []), flip: new Set(data.delFlip || []) }
        // FEAT-76: the promoted-T tables ride across with the runs (see exportNetwork).
        this._promoted = new Map((data.promoted || []).map(([k, r]) => [k, {
            id: r.id, pos: new THREE.Vector3(r.x, r.y, r.z), gx: r.gx, gz: r.gz, ...(r.axis ? { axis: r.axis } : {}),
        }]))
        this._promotedAway = new Set(data.promotedAway || [])
        this._v2Restored = new Set(data.restored || [])
        if (data.tallies) {
            this._v2Shoves = data.tallies.shoves; this._v2Reroutes = data.tallies.reroutes
            this._v2Infeasible = data.tallies.infeasible; this._v2Condemned = data.tallies.condemned
        }
        // Adopt the builder's band graph (pure data: same sites, same Urquhart — byte-identical to
        // what _buildUrquhart would derive here) so _graphDegreeOf never sees a null graph, which
        // silently reads as degree 2 everywhere (no pads, no leaf tapers).
        if (data.graph) {
            const adj = new Map()
            for (const [a, b] of data.graph.edges) {
                const ka = _idKey(a), kb = _idKey(b)
                if (!adj.has(ka)) adj.set(ka, new Set())
                if (!adj.has(kb)) adj.set(kb, new Set())
                adj.get(ka).add(kb); adj.get(kb).add(ka)
            }
            // Re-apply the degree-pass drops the builder applied to ITS adj (edges stays raw on
            // both sides — that asymmetry is _assembleGraphEdges' own convention).
            for (const [ka, kb] of data.graph.dropped || []) {
                adj.get(ka)?.delete(kb); adj.get(kb)?.delete(ka)
            }
            this._proto.graph = { sig: data.graph.sig, edges: data.graph.edges, adj, key: _idKey }   // no urqDropped: never reused to build
        }
        // Node incidence (site-key → [runKey,…]) — _graphNodeStrands/_graphJunctionGradeY read it
        // for the pad plane, and only _assembleGraphEdges fills it. Registration pushed each run to
        // both endpoints in edge order == network insertion order, which the export preserved — so
        // this walk reproduces the arrays byte-for-byte (strand ORDER feeds a float least-squares).
        this._proto.nodeInc.clear()
        for (const [runKey, e] of this._network) {
            for (const id of [e.cellA, e.cellB]) {
                if (!id) continue
                const k = _idKey(id)
                let a = this._proto.nodeInc.get(k)
                if (!a) { a = []; this._proto.nodeInc.set(k, a) }
                a.push(runKey)
            }
        }
        // Same eager ordering as _streamNetwork: the crossing flatten index is in place before any
        // run profile is built (the AT_GRADE mid-span flatten reads it), then slices. PERF-50: it is the
        // builder's, shipped in the export — not re-scanned here. _junctionsRev stays -1, so the
        // test-only crossingList() still computes the full classifier lazily, to the same index.
        this._crossingsByRun = new Map(data.crossings)
        if (keepProfiles) this._restampRunProfiles(keepProfiles, diffOld.runs)
        this._sliceNetwork()
        this._lastAdoptDirty = diffOld ? this._adoptDirtyRegions(diffOld) : null
        return this._network
    }

    /** BUG-76: the dirty discs of the last positional adopt (see _adoptDirtyRegions), or null. */
    lastAdoptDirty() { return this._lastAdoptDirty ?? null }

    // ── FEAT-326 PROTOTYPE (DEC-508, DEC-509): roads the story builds OUTSIDE its region ─────────────────────────────
    // Story mode may only trim inside the region; outside it routes its own roads (the camp leg, the boss road) with the
    // same router (routeEdgeV2 via _edgeCenterline) and the same profile solve (_v2GradePts). A pure function of the
    // seed and the region's network, edited after the region's build: storyTrim, then addStoryRun per road, then
    // storyRoadsDone. Free roam never calls them.

    /**
     * DEC-509's trim at radius R around c: a run with every point past R is dropped; a run with one end inside that
     * leaves is cut at its first point past R. Its points are kept as built (nothing inside moves) and so is its key
     * (road quality hashes it); its outer end becomes a bend node at the cut, seated at the deck there. A run with both
     * ends outside that dips inside is left alone, and so is one whose only point past R is its outer end. A run whose
     * outer end node is also an end of a run left whole is not cut either (slice 10, 878477069: the open exit was cut 22 m
     * short of its node, and the road left whole there ended on the camp leg's line, 4 m above it); it is listed at that node.
     * @returns {Array<{ key, id, x, z, y, tx, tz, g }>} each cut end: the run, its new node, the deck there, the outward tangent,
     *   the run's grade there going outward (its last 10 m: _runAwayGrade)
     */
    storyTrim(c, R) {
        const out = [], d = p => Math.hypot(p.x - c.x, p.z - c.z)
        const cutAt = (pts) => {   // the index of the first point past R from the inside end, or −1 for a run left whole
            const n = pts.length, inA = d(pts[0]) <= R
            if (inA === d(pts[n - 1]) <= R) return -1
            for (let k = 0; k < n; k++) { const i = inA ? k : n - 1 - k; if (d(pts[i]) > R) return i > 0 && i < n - 1 ? i : -1 }
            return -1
        }
        const whole = new Set()
        for (const e of this._network.values()) if (!e.points.every(p => d(p) > R) && cutAt(e.points) < 0) for (const id of [e.cellA, e.cellB]) if (id) whole.add(_idKey(id))
        for (const [key, e] of [...this._network]) {
            const pts = e.points, n = pts.length
            if (pts.every(p => d(p) > R)) { this._network.delete(key); continue }
            const inA = d(pts[0]) <= R
            const j = cutAt(pts)
            if (j < 0) continue
            const outer = inA ? e.cellB : e.cellA
            if (outer && whole.has(_idKey(outer))) {
                const p = pts[inA ? n - 1 : 0], q = pts[inA ? n - 2 : 1], l = Math.hypot(p.x - q.x, p.z - q.z) || 1
                out.push({ key, id: outer, x: p.x, z: p.z, y: p.y, tx: (p.x - q.x) / l, tz: (p.z - q.z) / l, g: -(this._runAwayGrade(key, !inA)?.g ?? 0) })
                continue
            }
            const L = e.clArc[n - 1], arcJ = e.clArc[j], polyJ = e.polyCum[j], polyL = e.polyCum[n - 1]
            const [i0, i1] = inA ? [0, j + 1] : [j, n]
            const base = inA ? 0 : polyJ, baseCl = inA ? 0 : arcJ
            const spans = (sp) => sp ? sp.filter(t => inA ? t.s0 < polyJ : t.s1 > polyJ)
                .map(t => ({ ...t, s0: Math.max(0, t.s0 - base), s1: Math.min((inA ? polyJ : polyL) - base, t.s1 - base) })) : null
            const p = pts[j], id = _bendId(p.x, p.z)
            ;(this._bendPos ??= new Map()).set(_idKey(id), new THREE.Vector3(p.x, p.y, p.z))
            const entry = { points: pts.slice(i0, i1), arcOrigin: 0, polyCum: e.polyCum.slice(i0, i1).map(v => v - base),
                clArc: e.clArc.slice(i0, i1).map(v => v - baseCl), centerline: e.centerline ? e.centerline.slice(inA ? 0 : arcJ, inA ? arcJ : L) : null,
                tunnelSpans: spans(e.tunnelSpans), cellA: inA ? e.cellA : id, cellB: inA ? id : e.cellB }
            if (e.offCurveSpans) entry.offCurveSpans = spans(e.offCurveSpans)
            if (e.rerouted) entry.rerouted = true
            if (e.condemned) entry.condemned = true
            this._network.set(key, entry)
            const q = pts[inA ? j - 1 : j + 1], l = Math.hypot(p.x - q.x, p.z - q.z) || 1
            out.push({ key, id, x: p.x, z: p.z, y: p.y, tx: (p.x - q.x) / l, tz: (p.z - q.z) / l, g: -(this._runAwayGrade(key, !inA)?.g ?? 0) })
        }
        return out.sort((a, b) => a.key < b.key ? -1 : 1)
    }

    /**
     * One story road through `nodes` ([{ id?, x, z, dx, dz, hold?, holdY?(x, z) }], the heading each is passed at).
     * EACH PIECE IS ITS OWN RUN, joined node to node the way the world's roads join (owner's ride, 2026-11-27: one run
     * spliced from several routed pieces kinked at every join, up to 60°, R 8.4 m — the router keeps a heading pin only
     * to within its lattice cone). So every join is a world deg-2 node and gets what the world gives one: the connector
     * fillet (_buildDeg2ArcGeom), its carve and camber blend, the weld (DEC-068). Each piece is keyed g:<a>:<b>.
     * A node with `hold` W is a straight stretch along its heading: the window c ± W·d (a boss site: the heap lies on a
     * straight), its deck holdY(x, z) at each sample (DEC-507: the caller's ground, dug in), and a reach at each end of up
     * to what a connector there may take (cutback + halfWidth/2 + the sharp-kink pullback), so the window stays on the
     * stretch's own ribbon (the reach's deck: below, at `ext`). Its bank is the storyCut face (_carveCrossSection) over
     * ± bankCore m of the middle, eased in over bankFade m. Between stretches each piece is routed by _edgeCenterline with
     * both headings pinned and solved by the world's own profile solve (_v2GradePts), its ends pinned to the stretch's
     * deck (yA pins the road's start, e.g. a storyTrim cut; an unpinned end takes the node-height rule).
     * Nothing is registered unless every piece routes; when one does not, `_storyFailAt` = its far node's index. With
     * `joinMax` [°] a piece that leaves or meets a pinned node more than that off its heading counts as not routed; with
     * `avoid` (more lines to keep clear of, [{x, z, y}] each) so does one that comes within a deck width of another road
     * outside its two nodes' mouths.
     * `gA` pins the road's start grade (with yA: a storyTrim cut's own grade, `g`).
     * @returns {{ keys, entries, ids, sites: Array<{ e, s }>, path, siteS: number[] } | null} sites = each stretch's run
     *   and its middle on it; path = the pieces end to end (points, polyCum, centerline, tunnelSpans; NOT a network entry:
     *   the sites' places on it are siteS) for whoever walks the whole road.
     */
    addStoryRun(nodes, { yA, gA, bankCore = 30, bankFade = 10, bankSlope = 1.2, joinMax, avoid } = {}) {
        // The reach at each end of a stretch: the deck goes on straight past the window at the window's own end grade
        // (capped at gMaxRoad), for up to `reach` m and while it stays within the fill the router can start from (fillMax,
        // less 2 m). Following the dug ground instead ran up to 64 % at a site over a crest, and its end grade met the
        // routed piece's with steps of 28–34 %/10 m at the connector (region max 16–22). Where the ground falls off the
        // heading it stops short, and the connector there takes the difference out of the window's outer end.
        const C2 = this._v2Costs(), fillLim = C2.fillMax - 2
        const reach = this.junctionCutbackDist() + 0.5 * this._params.roadHalfWidth + DEG2_SHARP_PULLBACK
        const ext = (nd, sgn) => {
            const x0 = nd.x + sgn * nd.dx * nd.hold, z0 = nd.z + sgn * nd.dz * nd.hold, y0 = nd.holdY(x0, z0)
            // the window's own end grade (its last meter), so the reach is C1 with the window's deck
            const g = Math.max(-C2.gMaxRoad, Math.min(C2.gMaxRoad, y0 - nd.holdY(x0 - sgn * nd.dx, z0 - sgn * nd.dz)))
            const yAt = (u) => y0 + g * u
            let L = 0
            for (let u = 1; u <= reach; u++) { if (yAt(u) - this._coarseH(x0 + sgn * nd.dx * u, z0 + sgn * nd.dz * u) > fillLim) break; L = u }
            return { L, yAt, g: sgn * g }   // g: the stretch's grade in its own forward direction
        }
        const ends = nodes.map(nd => {
            if (!nd.hold) return { a: { x: nd.x, z: nd.z }, b: { x: nd.x, z: nd.z }, W: 0 }
            const W = nd.hold, A = ext(nd, -1), B = ext(nd, 1)
            return { a: { x: nd.x - nd.dx * (W + A.L), z: nd.z - nd.dz * (W + A.L) }, b: { x: nd.x + nd.dx * (W + B.L), z: nd.z + nd.dz * (W + B.L) },
                W, A, B, len: 2 * W + A.L + B.L }
        })
        const ids = nodes.map((nd, i) => nd.id ?? _bendId(nd.x, nd.z))
        // A stretch's deck t m along it from its start: holdY over the window, the reach's deck either side of it.
        const stY = (i, t) => {
            const nd = nodes[i], E = ends[i], u = t - E.A.L
            return u < 0 ? E.A.yAt(-u) : u > 2 * E.W ? E.B.yAt(u - 2 * E.W) : nd.holdY(E.a.x + nd.dx * t, E.a.z + nd.dz * t)
        }
        const flat = (P) => { const f = new Float64Array(P.length * 3); P.forEach((q, k) => { f[3 * k] = q.x; f[3 * k + 1] = q.y; f[3 * k + 2] = q.z }); return f }
        const stLines = ends.flatMap((E, i) => {
            if (!E.W) return []
            const nd = nodes[i], P = []
            for (let t = 0; t <= E.len; t += PROTO_SAMPLE_DS) P.push({ x: E.a.x + nd.dx * t, y: stY(i, t), z: E.a.z + nd.dz * t })
            return [flat(P)]
        })
        const others = [...[...this._network.values()].filter(e => e.story).map(e => e.points), ...(avoid ?? [])].map(flat)
        const endId = (i, p) => (ends[i].W ? _bendId(p.x, p.z) : ids[i])
        const sample = (c) => {
            const m = Math.max(1, Math.ceil(c.length / PROTO_SAMPLE_DS)), P = new Array(m + 1), A = new Float64Array(m + 1)
            for (let i = 0; i <= m; i++) { const t = c.length * i / m, q = c.pointAt(t); A[i] = t; P[i] = new THREE.Vector3(q.x, this._coarseH(q.x, q.z), q.z) }
            return { P, A }
        }
        // Each piece on its own: a routed one is solved with its ends pinned, and re-planned on the hard-grade rungs when
        // it cannot solve (the never-drape ladder _registerRun climbs).
        const prims = [], pieces = [], pts = [], arcs = [], tunnelSpans = [], runs = []
        let s = 0
        const add = (c, P, A, hold, ts, ia, ib) => {
            const pc = new Float64Array(P.length)
            for (let i = 1; i < P.length; i++) pc[i] = pc[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z)
            const clA = Float64Array.from(A)
            runs.push({ key: `g:${_idKey(ia)}:${_idKey(ib)}`, entry: { points: P, arcOrigin: 0, centerline: c, polyCum: pc, clArc: clA, cellA: ia, cellB: ib,
                tunnelSpans: ts?.length ? spansOnPolyCum(ts, clA, pc) : null, story: true,
                storyCut: hold >= 0 ? { at: [ends[hold].A.L + ends[hold].W], core: bankCore, fade: bankFade, slope: bankSlope } : null } })
            prims.push(...c.primitives)
            for (let i = pts.length ? 1 : 0; i < P.length; i++) { pts.push(P[i]); arcs.push(s + A[i]) }
            for (const t of ts ?? []) tunnelSpans.push({ ...t, s0: t.s0 + s, s1: t.s1 + s })
            pieces.push({ s0: s, s1: s + c.length, hold }); s += c.length
        }
        for (let i = 0; i < nodes.length; i++) {
            if (i > 0) {
                const a = nodes[i - 1], b = nodes[i], ia = endId(i - 1, ends[i - 1].b), ib = endId(i, ends[i].a)
                // G1 at a via (a node with no stretch): its heading is whatever the road arrives with — the piece in is not
                // pinned there, the piece out leaves along it. A pinned via whose pin the router had to drop (it retries
                // unpinned) left a heading kink: owner's tear, 2026-11-27, a 58° fold on the leg (R 8.4 m).
                const last = prims.at(-1), arrived = last ? { x: Math.cos(last.theta1), z: Math.sin(last.theta1) } : null
                const dirs = { startDir: i > 1 && !ends[i - 1].W && arrived ? arrived : { x: a.dx, z: a.dz },
                    goalDir: ends[i].W || i === nodes.length - 1 ? { x: b.dx, z: b.dz } : undefined }
                // FEAT-77's berth (the world's second pass): the piece is routed clear of the road's stretches, its pieces
                // so far and the story's other roads, each a line with its deck heights. Its own two nodes are exempt over the
                // connector's mouth (cutback + halfWidth/2), not the world's 30 m throat: seed 3077161972's piece looped round
                // 10 m above its site's stretch, 3 m beside it and 21 m from their node.
                const occupied = { lines: [...stLines, ...runs.map(r => flat(r.entry.points)), ...others], exemptM: reach - DEG2_SHARP_PULLBACK,
                    exempt: [ends[i - 1].b.x, ends[i - 1].b.z, 0, ends[i].a.x, ends[i].a.z, 0], prm: this._v2ClearPrm() }
                dirs.occupied = occupied
                const yS = i === 1 ? yA : (ends[i - 1].W ? stY(i - 1, ends[i - 1].len) : undefined)
                const yE = ends[i].W ? stY(i, 0) : undefined
                // Never drape (BUG-56 C): a piece no rung solves is not shipped terrain-following (seed 2780614362, 106 %
                // over 10 m); the road does not route and the caller tries its next set of nodes.
                let best = null
                for (const mult of [0, ...HARD_GRADE_RUNGS]) {
                    const c = this._edgeCenterline(ia, ib, dirs, mult || undefined)
                    if (!c || !(c.length > 1e-6)) { if (mult) continue; break }   // no corridor at all: grade prices will not open one (seed 2971426336: 4 × 10 s)
                    // Slice 9: a router that dropped its heading pin (its unpinned rung) can leave a node at any angle; past
                    // `joinMax` the connector there is a hairpin (159° → R 4.8 m on seed 3949025947), so the rung is passed over.
                    if (joinMax != null) {
                        const dev = (th, d) => d ? Math.acos(Math.max(-1, Math.min(1, Math.cos(th) * d.x + Math.sin(th) * d.z))) : 0
                        if (Math.max(dev(c.primitives[0].theta0, dirs.startDir), dev(c.primitives.at(-1).theta1, dirs.goalDir)) > joinMax * Math.PI / 180) continue
                    }
                    // Slice 10 (with `avoid`): nor may it cross or run onto another road (the berth above only prices nearness).
                    // The world's at-grade crossing blend took up the height difference: 30–39 %/10 m where the leg hooked round
                    // a via and back across itself 5–7 m higher or lower (3655922532, 2829222530).
                    if (avoid && this._storyHits(c, occupied, 2 * this._params.roadHalfWidth)) continue
                    const { P, A } = sample(c), inf0 = this._v2Infeasible || 0
                    // A piece leaves and meets a stretch on the stretch's own grade over STORY_PIN_M (owner's drive 2026-11-28,
                    // "really wobbly right where the first rock slide appears": 563656175's first site met a piece climbing
                    // 21 % against its −4 %, and the junction blend bent the break 1.6 m down into the site's deck).
                    const gS = i === 1 ? gA : (ends[i - 1].W ? ends[i - 1].B.g : undefined), gE = ends[i].W ? ends[i].A.g : undefined
                    let ts = this._v2GradePts(P, A, { yA: yS, yB: yE, gA: gS, gB: gE, pinM: ends[i - 1].W || ends[i].W ? STORY_PIN_M : 0 })
                    // the grades give way before the route does (slice 10: 3717546984's leg had no profile from its cut's grade)
                    if ((this._v2Infeasible || 0) > inf0 && (gS != null || gE != null)) { this._v2Infeasible = inf0; ts = this._v2GradePts(P, A, { yA: yS, yB: yE }) }
                    if ((this._v2Infeasible || 0) > inf0) { this._v2Infeasible = inf0; continue }
                    best = { c, P, A, ts }
                    break
                }
                if (!best) { this._storyFailAt = i; return null }   // the piece nodes[i − 1] → nodes[i]: the caller may move one of them
                add(best.c, best.P, best.A, -1, best.ts, ia, ib)
            }
            if (ends[i].W) {
                const nd = nodes[i]
                const c = new Centerline([makePrimitive(ends[i].a.x, ends[i].a.z, Math.atan2(nd.dz, nd.dx), ends[i].len, 0)])
                const { P, A } = sample(c)
                for (let k = 0; k < P.length; k++) P[k].y = stY(i, A[k])
                add(c, P, A, i, null, endId(i, ends[i].a), endId(i, ends[i].b))
            }
        }
        const cl = new Centerline(prims), n = pts.length - 1, clArc = Float64Array.from(arcs)
        const near = (t) => { let i = 0; while (i < n && clArc[i] < t - 1e-6) i++; return i }
        const polyCum = new Float64Array(n + 1)
        for (let i = 1; i <= n; i++) polyCum[i] = polyCum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
        const siteS = pieces.filter(pc => pc.hold >= 0).map(pc => polyCum[near(pc.s0 + ends[pc.hold].A.L + ends[pc.hold].W)])
        const path = { points: pts, polyCum, centerline: cl, clArc, tunnelSpans: tunnelSpans.length ? spansOnPolyCum(tunnelSpans, clArc, polyCum) : null }
        for (const r of runs) this._network.set(r.key, r.entry)
        const sites = runs.filter(r => r.entry.storyCut).map(r => ({ e: r.entry, s: r.entry.storyCut.at[0] }))
        return { keys: runs.map(r => r.key), entries: runs.map(r => r.entry), ids, sites, path, siteS }
    }

    /** FEAT-326 PROTOTYPE (slice 10): does centerline `c` come within `d` m of a line of `occ` (addStoryRun's berth: flat
     *  [x, y, z, …] lines, its two nodes' mouths exempt), sampled every PROTO_SAMPLE_DS? */
    _storyHits(c, occ, d) {
        const ex = occ.exempt, r = occ.exemptM
        for (let t = 0; t <= c.length; t += PROTO_SAMPLE_DS) {
            const q = c.pointAt(t)
            if (Math.hypot(q.x - ex[0], q.z - ex[1]) < r || Math.hypot(q.x - ex[3], q.z - ex[4]) < r) continue
            for (const ln of occ.lines) if (nearestOnFlat(q.x, q.z, ln).d < d) return true
        }
        return false
    }

    /** After the story's edits: what adoptNetwork does after a swap (a rev bump that keeps the frozen deletes, node
     *  incidence, crossings, slices), and one generation bump so ribbons and carve rebuild against it. */
    storyRoadsDone() {
        this.invalidateProfileCaches()
        this._slicedFrom = null
        if (this._tiles) this._tiles.clear()
        if (this._junctions) this._junctions.clear()
        this._junctionsRev = -1
        this._proto.nodeInc.clear()
        for (const [runKey, e] of this._network) {
            for (const id of [e.cellA, e.cellB]) {
                if (!id) continue
                const k = _idKey(id)
                ;(this._proto.nodeInc.get(k) ?? this._proto.nodeInc.set(k, []).get(k)).push(runKey)
            }
        }
        this._detectJunctions()
        this._sliceNetwork()
        this._generation++
    }

    /** FEAT-423 (DEC-838): lay the region's loose roads ([{ key, surface }], road-surface.js markRoadSurfaces). The rev and the
     *  generation bump as storyRoadsDone's do: the road tiles and the far roads rebuild in the new surface. */
    setSurfaces(marks) {
        for (const { key, surface } of marks) this._network.get(key).surface = surface
        this.invalidateProfileCaches()
        this._generation++
    }

    /**
     * FEAT-423: the surface (data/road-surface.js SURFACES) at a world point; `nr` is its road resolve (carveHint). On a road's
     * own deck: gravel, dirt, or the asphalt's age. On a junction pad: padSurface. Anywhere else: the ground.
     */
    surfaceAt(x, z, nr = this.carveHint(x, z)) {
        let e = null, key, arc
        if (nr) {
            const dx = x - nr.point.x, dz = z - nr.point.z, t = nr.tangent
            key = nr.runKey ?? ''; arc = (nr.arcS ?? 0) + dx * t.x + dz * t.z
            if (Math.abs(dx * t.z - dz * t.x) < this._params.roadHalfWidth && this._leafEndDist(key, arc) >= 0) e = this._network.get(key)
        }
        if (!e || !this._ribbonDrawnAt(key, arc)) {
            const pad = this._junctionPadCarve(x, z, 0, -Infinity)?.node
            if (pad) return this.padSurface(pad)
            if (!e) return SURFACES.ground
        }
        return SURFACES[e.surface] ?? asphaltOf(roadQuality(arc, key, this._worldSeed))
    }

    /** DEC-846: the pothole in cell `i` of one side (-1 / +1) of a run, or null (road-potholes.js). Kept until the network changes. */
    potholeCell(runKey, i, side) {
        const e = this._params.potholeEnabled && this._network.get(runKey)
        if (!e || !e.polyCum) return null
        if (e._holesRev !== this._networkRev) { e._holesRev = this._networkRev; e._holes = new Map() }
        const k = 2 * i + (side > 0 ? 1 : 0)
        let h = e._holes.get(k)
        if (h === undefined) e._holes.set(k, h = makeHole(this, runKey, e, i, side))
        return h
    }

    /**
     * DEC-881: what lies on a deck's own cross-section at (x, z), `lat` m off the line at arc `arcS`: its waviness `bump`, and on a
     * gravel or dirt road the edge rolled off to LOOSE_EDGE_LIP over the dirt beside it, where asphalt stands roadClearanceMargin
     * proud. ONE formula for the ribbon (road-mesh.js _ribbonSection) and the tires (_sampleCarve). The road is whole at a pad's or a
     * connector's mouth, so they weld as they did, and in front of a driveway, which meets it flush.
     */
    edgeDrop(runKey, arcS, lat, x, z, bump = 0) {
        const p = this._params, hw = p.roadHalfWidth ?? 5
        if (!SURFACES[this._network?.get(runKey)?.surface]?.loose) return bump
        let k = looseEdge(lat, hw)
        if (k === 0) return bump
        let d = LOOSE_EDGE_FADE   // m to the nearest of those
        for (const j of this._junctionCarveArcs?.get(runKey) ?? []) d = Math.min(d, Math.abs(arcS - j.arc) - (j.mouth ?? j.cutback ?? this.junctionCutbackDist()))
        for (const q of this._padsAll ?? []) {
            if (!q.drive) continue
            const dx = x - q.x, dz = z - q.z, r = Math.max(q.halfLen + q.halfWid, q.drive.reach ?? 0) + LOOSE_EDGE_FADE
            if (Math.abs(dx) < r && Math.abs(dz) < r) d = Math.min(d, driveAt(q, dx, dz, false)?.sd ?? d)
        }
        if (d <= 0) return bump
        const t = d / LOOSE_EDGE_FADE
        k *= t * t * (3 - 2 * t)
        return bump * (1 - k) - k * (p.roadClearanceMargin - LOOSE_EDGE_LIP)
    }

    /** FEAT-423: a junction pad is asphalt of its roads' mean age, unless every road that meets on it is loose: then the first's. */
    padSurface(node) {
        const s = node.legs.map(l => this._network.get(l.runKey)?.surface)
        return s.every(Boolean) ? SURFACES[s[0]] : asphaltOf(this.padQuality(node))
    }

    /** DEC-838: a pad wears the mean age of the roads that meet on it (at their ends). */
    padQuality(node) {
        return node.legs.reduce((s, l) => s + roadQuality(l.arc, l.runKey, this._worldSeed), 0) / node.legs.length
    }

    /**
     * Conservative lateral reach of a road's carve from its centerline (m): ribbon + carve core +
     * the capped embankment apron. The ONE definition — terrain.js's _carveTableGen early-reject
     * and the BUG-76 adopt diff both read it, so the dirty region can never be narrower than what a
     * run actually carves.
     */
    carveReach() {
        const p = this._params
        return p.roadHalfWidth + p.roadShoulderWidth + p.roadCarveExtraWidth
             + p.roadMaxEmbankmentToe + DEEP_BANK_TOE_EXTRA + 4
    }

    /**
     * S-07 (review-2): the pre-swap state a positional adopt needs to keep the run profiles that
     * cannot have changed. A run profile reads only its own entry, its two endpoint nodes' degree
     * and incident runs (pad plane, deck hold, grade line — the 1-ring), its own mid-span crossings
     * and the params. null when no profile of this rev is cached.
     */
    _profileKeepSnapshot() {
        const cache = this._runProfileCache
        if (!cache || this._runProfileCacheRev !== this._networkRev || !this._proto.graph) return null
        const deg = new Map()
        for (const k of cache.keys()) {
            const e = this._network.get(k)
            if (!e || !e.cellA || !e.cellB) continue
            for (const id of [e.cellA, e.cellB]) { const nk = _idKey(id); if (!deg.has(nk)) deg.set(nk, this._graphDegreeOf(id)) }
        }
        return { deg, inc: new Map(this._proto.nodeInc), xs: this._crossingsByRun }
    }

    /**
     * S-07: after the swap, carry a cached profile to the new rev when NOTHING it reads changed — the
     * run itself and every run at both endpoint nodes are _sameRun, each endpoint keeps its degree
     * and its incident list (ORDER too: it feeds the pad plane's least squares), neither endpoint
     * is a promoted T (its side reads the trunk's camber chain, beyond the 1-ring), and the run has
     * no mid-span crossing before or after. Everything else is dropped and rebuilds lazily.
     */
    _restampRunProfiles(keep, oldRuns) {
        const cache = this._runProfileCache, rev = this._networkRev
        const inc = this._proto.nodeInc
        const same = new Map()
        const unchanged = (k) => {
            let v = same.get(k)
            if (v === undefined) { const o = oldRuns.get(k), e = this._network.get(k); v = !!(o && e && _sameRun(o, e)); same.set(k, v) }
            return v
        }
        const nodeKept = (id) => {
            if (_isPromotedId(id) || _isBendId(id)) return false
            const nk = _idKey(id), a = keep.inc.get(nk), b = inc.get(nk)
            if (!a || !b || a.length !== b.length) return false
            for (let i = 0; i < a.length; i++) if (a[i] !== b[i] || !unchanged(a[i])) return false
            return keep.deg.get(nk) === this._graphDegreeOf(id)
        }
        for (const [k, ent] of cache) {
            const e = this._network.get(k)
            const ok = e && e.cellA && e.cellB && unchanged(k)
                && !keep.xs?.get(k)?.length && !this._crossingsByRun?.get(k)?.length
                && nodeKept(e.cellA) && nodeKept(e.cellB)
            if (ok) ent.rev = rev
            else cache.delete(k)
        }
        this._runProfileCacheRev = rev
    }

    /**
     * BUG-76: the ground a positional adopt re-shaped, as `{x, z, reach}` discs — the shape
     * TerrainSystem.recarveInPlace() and RoadMeshSystem.invalidateRegions() take. Null when nothing
     * changed (the common case: the window slid and every in-range run is byte-identical).
     *
     * A run is DIRTY when it was added, removed, or its geometry changed (points incl. Y, arc origin,
     * tunnel / off-curve spans). Discs go down both the OLD and the NEW polyline, since the old carve
     * has to be undone where the road left. The carve follows each run's PROFILE, and profiles couple
     * at shared nodes (deck hold, junction blend, leaf tapers) — but only NEAR the node: a neighbor
     * run recovers its own profile within roadJunctionBlendLength. So each dirty run's endpoints get
     * one wider disc (carve reach + blend + 10 m) instead of walking every neighbor's full length,
     * which re-carved ~2× the chunks for nothing (almost every adopt adds or drops a frontier run, and
     * its neighbors reach into the built ring). Pads whose position or reach changed add their own
     * disc. test/adopt-reconcile.mjs holds the soundness side: it streams a route, adopts every
     * network change, and fails if any built chunk is left carving a road that is no longer there.
     */
    _adoptDirtyRegions(old) {
        const changed = new Set()
        for (const [k, e] of this._network) { const o = old.runs.get(k); if (!o || !_sameRun(o, e)) changed.add(k) }
        for (const k of old.runs.keys()) if (!this._network.has(k)) changed.add(k)

        const regions = []
        const reach = this.carveReach(), STEP = 24
        const nodeReach = reach + this._params.roadJunctionBlendLength + 10
        const walk = (e) => {
            const pts = e.points; let acc = STEP
            for (let i = 0; i < pts.length; i++) {
                if (i > 0) acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
                if (acc >= STEP || i === pts.length - 1) { regions.push({ x: pts[i].x, z: pts[i].z, reach: reach + STEP }); acc = 0 }
            }
            const a = pts[0], b = pts[pts.length - 1]
            if (a) regions.push({ x: a.x, z: a.z, reach: nodeReach })
            if (b) regions.push({ x: b.x, z: b.z, reach: nodeReach })
        }
        for (const k of changed) {
            const a = old.runs.get(k), b = this._network.get(k)
            if (a) walk(a)
            if (b && b !== a) walk(b)
        }
        const padSig = (n) => `${n.x}|${n.z}|${n.reach}`
        const newPads = this.padReachNodes()
        const oldSet = new Set(old.pads.map(padSig)), newSet = new Set(newPads.map(padSig))
        for (const n of old.pads) if (!newSet.has(padSig(n))) regions.push({ ...n })
        for (const n of newPads) if (!oldSet.has(padSig(n))) regions.push({ ...n })

        return regions.length ? regions : null
    }

    // ── FEAT-13 v2 graph topology — Urquhart graph over a blue-noise anchor set ──────────────────────
    // The lattice (one grid anchor per cell + spanning-forest neighbor edges) is replaced by:
    //   (1) BLUE-NOISE anchor SITES — multiple seeded candidates per macro-cell, Poisson-disk thinned, so
    //       there are no parallel rows (a grid forces parallelism into ANY edge rule — handoff §4/§5A);
    //   (2) URQUHART edges (Delaunay minus each triangle's longest edge, src/road-graph.js) over a bounded
    //       band+margin neighborhood — sparse, varied-angle, CONNECTED by construction (Urquhart ⊇ MST),
    //       and window-invariant (the Delaunay of a fixed point set is unique; the margin makes interior
    //       edges independent of the stream center — verified by test/graph-topology.mjs).
    // A node id is a SITE id `[cmx, cmz, k]` (macro-cell + candidate index). _nodePos resolves it to a
    // world position; everything downstream (_v2EdgeSpec, headings, junction blend) reads through it.

    // The seeded candidate sites for macro-cell (cmx,cmz): roadSiteCandidates points jittered across the
    // whole cell, each optionally valley-snapped (a bounded gradient-descent so sites still favor valley
    // floors). Pure fn of (seed, cell) → window-invariant. Cached per cell.
    _anchorSites(cmx, cmz) {
        const ckey = `${cmx},${cmz}`
        const cached = this._proto.sites.get(ckey)
        if (cached) return cached
        const S = this._params.roadSiteSpacing
        const C = Math.max(1, Math.round(this._params.roadSiteCandidates))
        const snap = this._params.roadSiteValleySnap
        const snapCap = S * 0.45
        const rng = mulberry32(seedFor(this._worldSeed, 'roadsite', cmx, cmz))
        const out = []
        for (let k = 0; k < C; k++) {
            let wx = (cmx + rng()) * S, wz = (cmz + rng()) * S
            let h = this._coarseH(wx, wz)
            if (snap) {
                const ox = wx, oz = wz
                for (let s = 0; s < 48; s++) {
                    let bx = wx, bz = wz, bh = h
                    for (let a = 0; a < 8; a++) {
                        const ang = a / 8 * Math.PI * 2
                        const nx = wx + Math.cos(ang) * 8, nz = wz + Math.sin(ang) * 8
                        const nh = this._coarseH(nx, nz)
                        if (nh < bh) { bh = nh; bx = nx; bz = nz }
                    }
                    if (bh >= h) break
                    if (Math.hypot(bx - ox, bz - oz) > snapCap) break
                    wx = bx; wz = bz; h = bh
                }
            }
            // pos is seated LAZILY: the Poisson recursion touches ~10k cells per window (pos0 only), and
            // seating every candidate there cost +2.8 s per window; only sites a graph reads get seated.
            const self = this
            out.push({ id: [cmx, cmz, k], pos0: new THREE.Vector3(wx, h, wz), get pos() { return (this._pos ??= self._reseat(this.pos0)) },
                       pri: seedFor(this._worldSeed, 'roadsitePri', cmx, cmz * 131 + k) })
        }
        this._proto.sites.set(ckey, out)
        return out
    }

    // BUG-67 (owner, 2026-11-03): a junction is not seated on a steep face. On one, a leg's portal lands
    // on the junction's apron and the next leg's lane runs through its ring — sibling tunnels colliding
    // (owner capture 1793661400345). "Relief" = max − min ground over the 22 m ring _v2NodeHeight reads
    // (+ the center). A site whose relief exceeds RESEAT_TRIGGER_M walks to the NEAREST ring (10 m steps,
    // 16 bearings, out to RESEAT_REACH_M) holding a point at or under RESEAT_FIT_M, taking the flattest
    // point on that ring; no such point in reach → it stays (a half-flatter seat on the same face is how
    // seed 19's -2,2,0 lost its only solvable leg: condemned in its story region). The trigger is 50 m,
    // not 40: at 40 a node with 40.1 m of relief (seed 20 2,-1,0) moved and grew a leg 8 m beside a
    // promoted-T trunk; at 50, 3 of 340 corpus nodes move. Pure fn of (seed, terrain, pos0) →
    // window-invariant; Poisson acceptance keeps reading pos0, so the node SET is untouched and only
    // seats move.
    _seatRelief(x, z) {
        const R = 22, N = 12
        const h = this._coarseH(x, z); let lo = h, hi = h
        for (let i = 0; i < N; i++) {
            const a = 2 * Math.PI * i / N, v = this._coarseH(x + R * Math.cos(a), z + R * Math.sin(a))
            if (v < lo) lo = v; if (v > hi) hi = v
        }
        return hi - lo
    }
    _reseat(p) {
        if (this._seatRelief(p.x, p.z) <= RESEAT_TRIGGER_M) return p
        for (let r = 10; r <= RESEAT_REACH_M; r += 10) {
            let best = Infinity, bx = 0, bz = 0
            for (let i = 0; i < 16; i++) {
                const a = 2 * Math.PI * i / 16, x = p.x + r * Math.cos(a), z = p.z + r * Math.sin(a)
                const v = this._seatRelief(x, z)
                if (v < best) { best = v; bx = x; bz = z }
            }
            if (best <= RESEAT_FIT_M) return new THREE.Vector3(bx, this._coarseH(bx, bz), bz)
        }
        return p
    }

    // Poisson-disk acceptance: a site is ALIVE iff no STRICTLY higher-priority accepted site lies within
    // roadSiteMinDist. Acceptance reads only higher-priority sites in the bounded ±W-cell window covering
    // minDist (each a pure fn) → window-invariant, order-independent (min-priority over a fixed set).
    _siteAlive(site) {
        if (site._alive !== undefined) return site._alive   // memoized (DAG over strict priority → cycle-free)
        const minD = this._params.roadSiteMinDist
        if (minD <= 0) return (site._alive = true)
        const S = this._params.roadSiteSpacing
        const W = Math.max(1, Math.ceil(minD / S) + 1)
        const minD2 = minD * minD
        const [cmx, cmz] = site.id
        site._alive = true   // optimistic; a closer higher-priority site below flips it (never re-entered)
        for (let dz = -W; dz <= W; dz++) {
            for (let dx = -W; dx <= W; dx++) {
                for (const other of this._anchorSites(cmx + dx, cmz + dz)) {
                    if (other === site) continue
                    // strictly higher priority (lower pri value; tie-break by id for total order)
                    const hp = other.pri < site.pri || (other.pri === site.pri && idLess(other.id, site.id))
                    if (!hp) continue
                    if (!this._siteAlive(other)) continue   // a rejected site cannot suppress us
                    const ex = other.pos0.x - site.pos0.x, ez = other.pos0.z - site.pos0.z
                    if (ex * ex + ez * ez < minD2) return (site._alive = false)
                }
            }
        }
        return (site._alive = true)
    }

    // The alive sites in macro-cell (cmx,cmz) (post Poisson-disk thinning). Cached per cell.
    // FEAT-17: sites inside a pond+skirt no-go disc are dropped AFTER Poisson acceptance (a drowned
    // site still suppresses its neighbors — keeps acceptance independent of whether water is wired).
    // setWaterNoGo cleared this cache, so the filter applies from the first post-injection query.
    _aliveSitesIn(cmx, cmz) {
        const ckey = `${cmx},${cmz}`
        const cached = this._proto.aliveSites.get(ckey)
        if (cached) return cached
        const out = this._anchorSites(cmx, cmz).filter(s =>
            this._siteAlive(s) && !(this._waterNoGo && this._waterNoGo(s.pos.x, s.pos.z)))
        this._proto.aliveSites.set(ckey, out)
        return out
    }

    // World position for a site id [cmx,cmz,k]. FEAT-76: a PROMOTED id (k = -1) is not a site — it
    // names a point on a trunk run, and its position (deck height included) comes from the
    // promotion table this rev's assembly built. The fallback is only reached for an id that
    // outlived its network (a stale capture), and reads terrain rather than throwing.
    _siteAt(id) {
        if (_isPromotedId(id)) {
            const rec = this._promoted?.get(_idKey(id))
            if (rec) return rec.pos
            const px = id[0] / 1000, pz = id[1] / 1000
            return new THREE.Vector3(px, this._coarseH(px, pz), pz)
        }
        if (_isBendId(id)) {
            const k = _idKey(id)
            let p = this._bendPos?.get(k)
            if (!p) { const x = id[0] / 1000, z = id[1] / 1000; p = new THREE.Vector3(x, this._v2NodeHeight(x, z), z); (this._bendPos ??= new Map()).set(k, p) }
            return p
        }
        for (const s of this._anchorSites(id[0], id[1])) if (s.id[2] === id[2]) return s.pos
        return this._coarseAnchorFallback(id)
    }
    _coarseAnchorFallback(id) {   // defensive — a non-existent candidate index
        const S = this._params.roadSiteSpacing
        const x = (id[0] + 0.5) * S, z = (id[1] + 0.5) * S
        return new THREE.Vector3(x, this._coarseH(x, z), z)
    }

    // Node id → world position (a blue-noise site, or a FEAT-76 promoted T node). Every graph helper
    // reads here.
    _nodePos(id) { return this._siteAt(id) }

    // PERF-27: a graph's edges with their endpoint keys and seats, built once per graph object. The warm re-scans every
    // pump, and the partner loops (_warmPlanJobs' census discovery, _v2ClearPartners, _v2ShoveFor, _v2ConflictPairs)
    // walk every graph edge per edge they scan — two string-keyed _nodePos site lookups and three key strings each
    // time, ~30 % of a re-scan pump (2026-11-07 trace). A graph is never mutated once built (PERF-26) and a site's seat
    // is pure, so the entries are what the loops computed. A promoted id (FEAT-76, its seat rev-dependent) is never
    // seated here: its A/B is null and the loop reads _nodePos as before.
    _edgeEnds(g) {
        if (g._ends) return g._ends
        const seat = (q) => _isPromotedId(q) ? null : this._nodePos(q)
        return (g._ends = g.edges.map(([q1, q2]) => {
            const a = g.key(q1), b = g.key(q2)
            return { q1, q2, a, b, ab: a + '|' + b, ck: a < b ? a + '|' + b : b + '|' + a, A: seat(q1), B: seat(q2) }
        }))
    }

    // Build (or reuse) the Urquhart graph over the band [mx0,mx1]×[mz0,mz1] padded by roadGraphMargin
    // cells. Returns { edges:[[idA,idB]...], adj:Map(key→Set(key)), key(id) }. Interior edges are
    // window-invariant; the margin must be wide enough that adding farther sites can't change them
    // (graph-topology.mjs asserts this across two centers). Cached on the padded-band signature.
    // persist=true caches into this._proto.graph (the junction-degree source — used by the streaming
    // assemble path). The warm scans pass persist=false: they only need the edge LIST for route jobs and
    // run on their own band, so they must NOT clobber the streaming graph (degree would go stale on a
    // rebuild-skip). Window-invariance makes both bands agree on shared interior edges either way.
    // (PERF-26 lesson, kept: a caller that builds many single-use windows must not write this
    // 6-entry memo — ~113 distinct sigs per scan once evicted the warm-band and cull graphs
    // _degreeDrops depends on, 16 times over. No such caller exists today.)
    _buildUrquhart(mx0, mx1, mz0, mz1, persist = true, marginOverride = null) {
        const M = marginOverride != null ? Math.max(1, Math.round(marginOverride)) : Math.max(1, Math.round(this._params.roadGraphMargin))
        // FEAT-13: the SITE grid is decoupled from the 256 m macro-grid. The band [mx0,mx1] is in
        // macro-cells; convert to the band's WORLD extent, then iterate SITE cells at roadSiteSpacing
        // scale that cover it (+margin). When roadSiteSpacing == PROTO_ANCHOR_SPACING this is the identity
        // (site cell == macro cell), so existing behavior is byte-unchanged; raising it makes the anchor
        // field genuinely sparser (fewer cells → fewer nodes), which the 256 m grid could not.
        const S = this._params.roadSiteSpacing
        const wx0 = mx0 * PROTO_ANCHOR_SPACING, wx1 = (mx1 + 1) * PROTO_ANCHOR_SPACING
        const wz0 = mz0 * PROTO_ANCHOR_SPACING, wz1 = (mz1 + 1) * PROTO_ANCHOR_SPACING
        const scx0 = Math.floor(wx0 / S) - M, scx1 = Math.floor((wx1 - 1e-6) / S) + M
        const scz0 = Math.floor(wz0 / S) - M, scz1 = Math.floor((wz1 - 1e-6) / S) + M
        const sig = `${S}:${scx0},${scx1},${scz0},${scz1}`
        if (persist && this._proto.graph && this._proto.graph.sig === sig && this._proto.graph.urqDropped) return this._proto.graph   // FEAT-265: an adopted graph carries no urqDropped
        // PERF-26: the persist=false path was the ONLY one without a memo, and it is the hot one —
        // the warm scans re-derive the graph per call while `sig` is quantized to roadSiteSpacing
        // (256 m by default), so most calls rebuilt a byte-identical graph: delaunay() +
        // urquhartEdges() over the whole band+margin, 30–91 ms at 4× CPU, and (in the era when the
        // movement pre-warm ran on the main thread) the single largest streaming hitch.
        // `sig` already captures site spacing and the margin-expanded cell box, so it is a complete
        // key; _invalidateProto clears the memo on the same signal that nulls _proto.graph.
        // Safe to share the object: the persist=true path has always returned one shared _proto.graph
        // across calls, so callers already treat the result as immutable (verified: no call site
        // mutates .edges/.adj).
        if (!persist) {
            const hit = this._urqMemo.get(sig)
            if (hit) return hit
        }
        const ids = [], pts = []
        for (let cz = scz0; cz <= scz1; cz++)
            for (let cx = scx0; cx <= scx1; cx++)
                for (const s of this._aliveSitesIn(cx, cz)) { ids.push(s.id); pts.push([s.pos.x, s.pos.z]) }
        const adj = new Map()
        const edges = []
        // FEAT-265: the Delaunay edges Urquhart removed, each with the apex of every triangle that
        // removed it — [idA, idB, [apexId…]], idA/idB in the same index order as `edges`, sorted by key
        // so every window lists them alike. Read only by _v2RestoreDropped.
        const urqDropped = []
        if (pts.length >= 3) {
            const tris = delaunay(pts)
            const dropped = new Map()
            for (const [i, j] of urquhartEdges(pts, tris, dropped)) {
                const a = ids[i], b = ids[j], ka = _idKey(a), kb = _idKey(b)
                if (!adj.has(ka)) adj.set(ka, new Set())
                if (!adj.has(kb)) adj.set(kb, new Set())
                adj.get(ka).add(kb); adj.get(kb).add(ka)
                edges.push([a, b])
            }
            for (const { i, j, apex } of dropped.values()) urqDropped.push([ids[i], ids[j], apex.map((k) => ids[k])])
            urqDropped.sort((x, y) => { const kx = _idKey(x[0]) + '|' + _idKey(x[1]), ky = _idKey(y[0]) + '|' + _idKey(y[1]); return kx < ky ? -1 : kx > ky ? 1 : 0 })
        }
        const g = { sig, edges, adj, key: _idKey, urqDropped }
        if (persist) this._proto.graph = g
        else {
            // Bounded: warm / stream / spawn / map windows alternate between a handful of sigs, the
            // same reason _degreeDrops keeps ~6. Drop the whole map rather than tracking LRU age —
            // a rebuild is correct, just slower, so the failure mode of eviction is only perf.
            if (this._urqMemo.size > 6) this._urqMemo.clear()
            this._urqMemo.set(sig, g)
        }
        return g
    }

    // Graph-mode degree of a site (incident Urquhart-edge count over the current band graph) — drives
    // junction classification: degree ≥ 3 = junction (flatten + camber→0 + pad); 2 = continuing path.
    // R4 (2026-09-01): the degree is the BUILT degree — crossing-rung deletions (_v2Deleted, frozen
    // per rev by _v2SettleDeletions) subtract, because a deleted edge never registers a run. Before
    // R4 a node that LOST an edge to the delete rung still classified (and padded, and flattened
    // camber) as its graph degree — the seed-6 node 4,1,1 three-way-plaza-on-two-roads defect.
    _graphDegreeOf(id) {
        const g = this._proto.graph
        if (!g) return 2
        const nk = g.key(id)
        // FEAT-76: a promoted node is not in the Urquhart graph at all — its degree is what
        // REGISTERED there (trunk in, trunk out, side road out = 3 by construction). BUG-105: nor is a loop
        // trim's bend (2).
        if (_isPromotedId(id)) return this._proto.nodeInc.get(nk)?.length ?? 3
        if (_isBendId(id)) return this._proto.nodeInc.get(nk)?.length ?? 2
        // FEAT-265: a restored Urquhart edge (_v2RestoreDropped) is a built leg the band graph never lists.
        let plus = 0
        if (this._v2Restored?.size) for (const pr of this._v2Restored) if (pr.startsWith(nk + '|')) plus++
        const nbrs = g.adj.get(nk)
        if (!nbrs) return plus
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        // FEAT-76: subtract edges that were PROMOTED AWAY from this node — the side road of a T no
        // longer starts here, it starts out on the trunk. Same shape as the R4 frozen delete set
        // above, and for the same reason: _graphDegreeOf is a CONSUMER of the settled plan (pads,
        // camber flattening, leaf tapers), never an input to routing, so subtracting here cannot
        // reach back into the departure pins. Without it a node that is now a two-leg bend would
        // still fit a three-way pad plane and flatten its camber. Directed on purpose: the edge is
        // gone from THIS end only — its far end still has the road arriving.
        const promAway = this._promotedAway
        if ((!delF || !delF.size) && (!promAway || !promAway.size)) return nbrs.size + plus
        let n = plus
        for (const o of nbrs) {
            if (delF && delF.has(nk + '|' + o)) continue
            if (promAway && promAway.has(nk + '|' + o)) continue
            n++
        }
        return n
    }

    // FEAT-68 (2026-08-19): the crossing + clearance culls are DELETED, with their one-ring
    // universe, candidate-pair scan, and XZ-polyline plumbing (inventory item 9, evidence-forced).
    // They existed to police v1's wander; measured on v2 across 10 seeds they deleted 11-21 GOOD
    // edges per seed (connectivity 95.7%->54.1% mean largest-component share) while the thing they
    // guard against — real crossings between non-adjacent runs — occurred ZERO times. With them
    // gone: 10/10 seeds fully connected. The rare legitimate geography-funnel overlap is the
    // crossing classifier's business, not a cull's. (BUG-25 and its radius-invariance gate retire
    // with this — the machinery they debugged no longer exists.)

    // PERF-worldgen degree pass (user connectivity preference): at any node whose graph degree
    // exceeds roadGraphMaxDegree, drop incident edges LONGEST CHORD FIRST (the long diagonal is
    // the redundant triangle hypotenuse — the shorter legs already connect it), each drop allowed
    // only if the edge's endpoints keep a bounded-hop detour — connectivity always wins. 0 = off.
    //
    // QUAL-21 Stage 2: this is the SINGLE canonical implementation of the degree decisions —
    // returned as a drop-pair-key Set (both orders) over a wide graph. It is PURE TOPOLOGY (chords
    // + candidate-excluded BFS — no routed geometry), so it runs at SPEC TIME: _assembleGraphEdges
    // applies the drops BEFORE routing (doomed edges are never routed — was: route then cull) and
    // the warm paths skip them. This replaced the Stage-1 _degreeCulledNbrsAt SIMULATION (a
    // hand-mirrored copy under a DEGREE SIM SYNC rule — a drift hazard with no reason to exist).
    //
    // WINDOW-INVARIANCE (two failed designs taught this — both caught, while the routed-geometry
    // culls still existed, by the since-deleted cull-radius gate as phantom map roads, the BUG-25
    // class; this degree pass is now the only drop left, and it is what keeps that class closed):
    //   v1 decided over the stream window's one-ring → boundary nodes saw window-dependent
    //      candidate sets.
    //   v2 decided over the wide graph but updated degrees SEQUENTIALLY → each drop changed
    //      the next node's decision, an influence chain of unbounded reach that no margin
    //      absorbs (the QUAL-14 percolation trap).
    // v3 (this) is ORDER-FREE, every term a bounded-radius pure fn of the graph:
    //   Phase 1 — CANDIDATES: at every node with degree > maxDeg, its (degree − maxDeg)
    //     longest incident edges are candidates (pure local rule, 1-hop information).
    //   Phase 2 — SAFETY: a candidate actually drops iff its endpoints reconnect within
    //     hopCap hops in (graph − ALL candidates). The subtracted set is itself
    //     window-invariant, so the check is too; and every dropped edge keeps a detour that
    //     uses NO dropped edge ⇒ connectivity of the survivors is guaranteed outright.
    // Every consumer window then merely APPLIES each decision to the edges it can see.
    _degreeDropSet(dg) {
        const drops = new Set()
        const maxDeg = this._params.roadGraphMaxDegree
        if (!maxDeg) return drops
        // Tight detour cap: only an edge whose endpoints reconnect within THIS many hops is
        // "redundant enough" to lose to the degree cap. Low = only near-triangle diagonals (some
        // 4-ways survive — the user wants fewer, not none); higher = progressively more
        // aggressive thinning.
        const hopCap = this._params.roadGraphDegreeDetourHops
        const pairK = (a, b) => a + '|' + b
        const dgAdj = new Map()
        const incAll = new Map()   // nodeKey → [{other, chord}]
        const addAdj = (a, b) => { (dgAdj.get(a) || dgAdj.set(a, new Set()).get(a)).add(b) }
        for (const [a, b] of dg.edges) {
            const ka = dg.key(a), kb = dg.key(b)
            const pa = this._nodePos(a), pb = this._nodePos(b)
            const chord = Math.hypot(pb.x - pa.x, pb.z - pa.z)
            addAdj(ka, kb); addAdj(kb, ka)
            ;(incAll.get(ka) || incAll.set(ka, []).get(ka)).push({ other: kb, chord })
            ;(incAll.get(kb) || incAll.set(kb, []).get(kb)).push({ other: ka, chord })
        }
        // Phase 1: candidate pairs (canonicalized), no mutation anywhere.
        const candSet = new Set()
        const candList = []   // [{ka, kb}] canonical lo/hi, deterministic order
        for (const nk of [...dgAdj.keys()].sort()) {
            const excess = dgAdj.get(nk).size - maxDeg
            if (excess <= 0) continue
            const cands = incAll.get(nk)
                .sort((x, y) => (y.chord - x.chord) || (pairK(nk, x.other) < pairK(nk, y.other) ? -1 : 1))
                .slice(0, excess)
            for (const c of cands) {
                const lo = nk < c.other ? nk : c.other, hi = nk < c.other ? c.other : nk
                if (candSet.has(pairK(lo, hi))) continue
                candSet.add(pairK(lo, hi)); candSet.add(pairK(hi, lo))
                candList.push({ ka: nk, kb: c.other, lo, hi })
            }
        }
        if (!candList.length) return drops
        // Phase 2: BFS in (graph − candidates); drop each candidate whose endpoints reconnect.
        const detourSafe = (a, b) => {
            const q = [[a, 0]], seen = new Set([a])
            while (q.length) {
                const [u, d] = q.shift()
                if (d >= hopCap) continue
                for (const v of dgAdj.get(u) || []) {
                    if (candSet.has(pairK(u, v))) continue   // no candidate edge may serve as detour
                    if (v === b) return true
                    if (!seen.has(v)) { seen.add(v); q.push([v, d + 1]) }
                }
            }
            return false
        }
        candList.sort((x, y) => (pairK(x.lo, x.hi) < pairK(y.lo, y.hi) ? -1 : 1))
        for (const c of candList) {
            if (!detourSafe(c.ka, c.kb)) continue   // load-bearing → survives the cap
            drops.add(pairK(c.lo, c.hi)); drops.add(pairK(c.hi, c.lo))
        }
        return drops
    }

    // Memoized degree decisions for a stream/warm window, as { drop }. Keyed by (window,
    // _networkRev) — warm scans repeat the same window between move thresholds.
    //
    // PERF-26: the margin is roadGraphMargin + degreeDetourHops + 1, because _degreeDropSet's
    // Phase-2 BFS reaches at most roadGraphDegreeDetourHops (4) — that box already contains the
    // detour neighborhood of every in-window candidate, which is the whole window-invariance
    // argument; a wider box cannot change an in-window decision, only cost more.
    //
    // BUG-55: the entry also carries that same wide graph as `wide` — the pair census scans its
    // chords against each registering edge's ROUTE for conflict partners that share no node
    // (shape E). A discoverable partner's chord lies within censusChordM of a route that stays
    // near the band, comfortably inside this box. One build, two readers; the census inherits
    // the identical invariance argument.
    _degreeDrops(mx0, mx1, mz0, mz1) {
        const sig = `${mx0}:${mx1}:${mz0}:${mz1}`
        if (!this._degreeDropsMemo || this._degreeDropsMemo.rev !== this._networkRev)
            this._degreeDropsMemo = { rev: this._networkRev, map: new Map() }
        const memo = this._degreeDropsMemo.map
        const hit = memo.get(sig)
        if (hit) return hit
        const gMargin = this._params.roadGraphMargin
        const dropMargin = gMargin + this._params.roadGraphDegreeDetourHops + 1
        const wide = this._buildUrquhart(mx0, mx1, mz0, mz1, false, dropMargin)
        const entry = { drop: this._degreeDropSet(wide), wide }
        if (memo.size > 6) memo.clear()   // warm/stream/spawn windows alternate — keep a handful
        memo.set(sig, entry)
        return entry
    }

    // (QUAL-22 lived here: _protoEdgeCost + _chordCost, a coarse-height chord integral used as the
    // Urquhart pruning weight so the graph dropped each triangle's most-EXPENSIVE edge instead of
    // its longest. Implemented, measured, and deleted un-shipped — see the closed ticket.)

    // (Road Overhaul Phase C: _protoConnect / _protoSimplify / _removeLoops / _removeSelfCrossings
    // deleted; the routed primitive centerline is now the SOLE representation. _streamNetwork samples it
    // into the run polyline (Y = coarse height), so the separate point-mode search + collinear-simplify +
    // loop/self-crossing cleanup are all gone. _segCrossParam stays (module scope, _detectJunctions).)

    // FEAT-13: route SPEC for a node-id edge c1→c2 (canonical 'g' cache key). Node ids are blue-noise
    // site ids [cmx,cmz,k]; the key joins their components so it is unique.
    _edgeClsKey(c1, c2) {
        const a = this._nodePos(c1), b = this._nodePos(c2)
        return `g${c1.join('_')}>${c2.join('_')}:${a.x.toFixed(0)},${a.z.toFixed(0)}>${b.x.toFixed(0)},${b.z.toFixed(0)}`
    }

    // FEAT-68 (v2): route an edge — corridor search on the octave-truncated field, then stage-3
    // curve generation (RDP → Chaikin → line-arc fillets). Pure fn of (terrain, anchor pair,
    // deg-2 approach headings); the cache is memoization only, never coupling. Terminal headings
    // at JUNCTIONS, corridor discs, solo-reuse and the self-clearance wrapper are all gone with
    // the wander.
    //
    // `dirs` = {startDir?, goalDir?} unit {x,z} — deg-2 canonical approach headings (registration
    // passes them; they are a pure fn of the settled post-drop adjacency, so every window derives
    // the identical pins and cache entries stay window-invariant).
    _edgeCenterline(c1, c2, dirs, hardGrade) {
        if (!this._proto.cls) this._proto.cls = new Map()
        // BUG-56 C: each grade-hard re-route rung is a SEPARATE geometry for the same edge, so each
        // gets its own cache namespace — a rung must never be handed back to an ordinary request,
        // an ordinary route must never be handed back to a re-route, and two rungs must not collide.
        const key = this._edgeClsKey(c1, c2) + (hardGrade ? `#g${hardGrade}` : '') + this._v2DirsNS(dirs)
        const cached = this._proto.cls.get(key)
        // CACHE-POISONING GUARD: entries are tagged `_v2Dirs` when routed by a dirs-aware caller.
        // A dirless caller (edgeParData's standalone fallback — it only touches never-registered
        // edges, where no settled adjacency exists to derive pins from) can route an edge FIRST;
        // if registration later requests the same edge WITH dirs it must re-route and overwrite —
        // registered geometry always ships heading-ful, or window invariance breaks (which curve
        // an edge got would depend on who asked first). Dirless requests accept any cached entry:
        // the dirs are deterministic per edge, so a dirful entry IS that edge's one true geometry.
        if (cached && (!dirs || cached._v2Dirs)) return cached
        // FEAT-68: routes are direction-CANONICAL. The search (A*, RDP, Chaikin) is not
        // direction-symmetric, and which spelling a window asks for depends on local site order —
        // v1's "routing is directional" gotcha, measured again here as 36 m of AB-vs-BA drift
        // (story-poi pad positions). Route the id-ordered direction once; the other spelling is
        // its EXACT reverse (reversePrimitives), so both are one pure geometry.
        const canon = (c1[0] - c2[0] || c1[1] - c2[1] || c1[2] - c2[2]) <= 0
        if (!canon) {
            // reversed traversal: leave B along −goalDir, arrive at A along −startDir. Sibling
            // bearings SWAP ends unnegated — they are node-local bearings toward the node's other
            // neighbors, not directions of travel. PERF-31 W1: dropping them here minted a
            // sib-less forward key per reversed request (a guaranteed cache miss beside the warm
            // scan's sib-ful entry — 39 of the 214 demanded keys, a full extra routeEdgeV2 each).
            const neg = (d) => d ? { x: -d.x, z: -d.z } : undefined
            const flip = dirs ? { startDir: neg(dirs.goalDir), goalDir: neg(dirs.startDir) } : undefined
            if (flip && dirs.occupied) flip.occupied = dirs.occupied   // FEAT-77: the lines are symmetric
            if (flip && dirs._built) flip._built = true
            if (flip && dirs.sibGoal) flip.sibStart = dirs.sibGoal
            if (flip && dirs.sibStart) flip.sibGoal = dirs.sibStart
            const fwd = this._edgeCenterline(c2, c1, flip, hardGrade)
            const cl = new Centerline(reversePrimitives(fwd.primitives))
            if (fwd._v2Dirs) cl._v2Dirs = true
            cl._v2DirsSpec = dirs
            this._proto.cls.set(key, cl)
            this._pendingRoutes.delete(key)
            return cl
        }
        // routeEdgeV2 is THE route function — the route Worker imports the same one, so the
        // pre-warmed cache entry and this synchronous fallback are byte-identical by construction
        // (the FEAT-68 no-mirror fence; test/road-worker-parity.mjs pins the field derivation).
        const spec = this._v2EdgeSpec(c1, c2, dirs, hardGrade)
        const res = routeEdgeV2(spec, this._v2Trunc(), (x, z) => this._coarseH(x, z))
        const cl = res.cl
        cl._v2DirsSpec = dirs   // BUG-56 C: the re-route rung needs the pins this edge was routed with
        if (dirs) cl._v2Dirs = true   // tag = "a dirs-aware caller routed this" (even if pins fell back)
        this._proto.cls.set(key, cl)
        this._pendingRoutes.delete(key)
        return cl
    }

    /**
     * FEAT-68: the v2 route-job spec for an edge — the ONE place it is built, shared by the
     * synchronous path (_edgeCenterline) and the Worker pre-warm (_warmScan), so both routes are
     * computed from identical inputs. Structured-clonable throughout (plain numbers/arrays).
     * The 2.5D corridor plans the DECK pinned at the same node heights the profile pins to;
     * pond+skirt no-go discs (FEAT-17) are fetched over the corridor's own (wide) search box.
     */
    _v2EdgeSpec(c1, c2, dirs, hardGrade) {
        const A = this._nodePos(c1), B = this._nodePos(c2)
        const margin = Math.max(800, Math.hypot(B.x - A.x, B.z - A.z))
        const blockedDiscs = this._pondDiscsInBBox ? this._pondDiscsInBBox(
            Math.min(A.x, B.x) - margin, Math.min(A.z, B.z) - margin,
            Math.max(A.x, B.x) + margin, Math.max(A.z, B.z) + margin) : undefined
        return {
            key: this._edgeClsKey(c1, c2) + (hardGrade ? `#g${hardGrade}` : '') + this._v2DirsNS(dirs),   // its own cache namespace (BUG-56 C / R4)
            ax: A.x, az: A.z, yA: this._v2NodeHeight(A.x, A.z),
            bx: B.x, bz: B.z, yB: this._v2NodeHeight(B.x, B.z),
            margin, blockedDiscs, dirs,
            // BUG-56 C — the RE-ROUTE price list. gMaxRoad is UNCHANGED: the owner ruled out
            // tightening the cap, because that trades connectivity for grade and connectivity wins.
            // What changes is wGrade, the length-vs-grade dial (cost/m = 1 + wGrade·g², minimized at
            // g* = 1/sqrt(wGrade)). At 180 the search wants 7.5 %; at 180·HARD_GRADE_MULT it wants
            // ~3 %, so it BUYS LENGTH to go round the pitch it could not solve over. Same search,
            // same field, one number moved — still a pure function of (endpoints, seed, params).
            costs: hardGrade ? { ...this._v2Costs(), wGrade: (this._v2Costs().wGrade ?? 180) * hardGrade }
                             : this._v2Costs(),   // ride the spec so Worker-routed edges price identically (own module instance)
        }
    }

    /**
     * FEAT-68: the live v2 price list. RANGER_PARAMS.roadV2 is the real one (debug sliders mutate
     * it in place, exactly like every other road knob); it IS data/road-v2.js's ROAD_V2, the default
     * for headless callers that construct a RoadSystem without it. Read fresh each time — never
     * cached — so a slider edit takes effect on the next route with no invalidation of its own.
     */
    _v2Costs() { return this._params?.roadV2 ?? ROAD_V2 }

    /**
     * FEAT-77 — HOW FAR APART TWO ROADS MUST BE HERE (owner rulings 2026-09-07/08). Two adjacent
     * roads keep `clearEdgeM` of daylight between their pavement edges, AND neither road's
     * earthwork may reach the other. "Reach the other" is the physical case, not any overlap of
     * aprons (owner 2026-09-08 — two fills merging build one bank and no wall):
     *
     *   (i)  the UPPER road is on fill, and its embankment surface, falling at roadFillSlope from
     *        its shoulder, would still be ABOVE the lower road's deck where the lower road's
     *        shoulder edge sits — the lower road's bed is cut into the upper's bank: a wall.
     *   (ii) the LOWER road is in cut, and its cut face, rising at roadCutSlope from its
     *        shoulder, would still be BELOW the upper road's deck under the upper's shoulder edge —
     *        the upper road sits over the lower's excavation: undermined.
     *
     * Each case needs `edgeU + edgeL + slope·Δy` of center separation (edge = carveHalfWidth +
     * shoulder), but an apron only reaches carveHalfWidth + roadMaxEmbankmentToe from its own
     * center — the carve caps it there — so past cap + edge the other road is out of reach and the
     * case cannot arise. Hence, per case, req = min(edgeU + edgeL + slope·Δy, cap + edge), and
     *
     *     center separation >= max(2·halfWidth + clearEdgeM, req_i, req_ii)
     *
     * 22 m floor, 28.5 m at most (18 + 10.5). The owner's photo site — the upper road on 2.7 m of
     * fill, 27.6 m from the lower one — still fails; two hillside legs both on fill 30 m apart with
     * 10 m of height between them pass, because the upper's bank ends 1.5 m short of the lower's
     * shoulder. Deck-to-deck height alone (65 m at the photo) was rejected: the ground between
     * carries most of it, and the cap is why a hillside road's theoretical toe never ships either.
     *
     * `pa` is a sample on one route (deck in `.y`), `hit` the nearest point on the other
     * (_nearestOnPolyXZ: d, y, fx, fz). Ground is _coarseH — the field the profile solved against —
     * so this is a pure function of the two pure samples and the params: window-invariant like the
     * PROX it replaces, and identical on every thread.
     */
    _v2ClearReq(pa, hit) { return clearReq(pa, hit, (x, z) => this._coarseH(x, z), this._v2ClearPrm()) }

    /** The rule's parameters, as corridor-router.clearReq takes them — one derivation, read fresh. */
    _v2ClearPrm() {
        const p = this._params || {}
        const HW = p.roadHalfWidth
        const chw = Math.min(HW + p.roadCarveExtraWidth, p.roadMinTurnRadius)
        return { HW, floor: 2 * HW + (this._v2Costs().clearEdgeM ?? 12), edge: chw + p.roadShoulderWidth,
                 cap: chw + p.roadMaxEmbankmentToe, fill: p.roadFillSlope, cut: p.roadCutSlope }
    }

    /**
     * How far ABREAST of the trunk a T's side road may sit at its fork. The departure band
     * translates the side's own line onto P by that offset over LB = sqrt(2·g0·RB) ≤ 90 m, so
     * the geometric limit is generous; what bounded it before (mergeProxM · 1.6 = 28.8 m) was a
     * wye-era number, and under FEAT-77 a fork is often pushed past it by the clearance rule and
     * the sibling stagger (seed 6 node 4,1,1: the second side road's only legal forks sit 34 m
     * off the trunk). A 34 m shift over a 60 m band is a 30° departure — an ordinary T.
     */
    _v2ForkAbreastMax() { return Math.max((this._v2Costs().mergeProxM ?? 18) * 1.6, this._v2ClearMax() + 12) }

    /** The largest _v2ClearReq can return — a capped apron reaching the other road's shoulder. */
    _v2ClearMax() {
        const p = this._params || {}
        const HW = p.roadHalfWidth
        const chw = Math.min(HW + p.roadCarveExtraWidth, p.roadMinTurnRadius)
        return Math.max(2 * HW + (this._v2Costs().clearEdgeM ?? 12), chw + p.roadMaxEmbankmentToe + chw + p.roadShoulderWidth)
    }

    /**
     * The conflict predicate the walkers take: are these two samples inside the rule? `s` is the
     * walk's arc from its start; `throat(s)` says whether that arc is inside a shared node's throat
     * (clearThroatM), where the rule is not owed and the old proximity (mergeProxM) still decides.
     */
    _v2Near(throat = null) {
        const PROX = this._v2Costs().mergeProxM ?? 18
        // The rule's parameters cannot change during one synchronous walk, so they are derived once
        // per predicate rather than once per sample — and clearReq never returns more than
        // max(floor, cap + edge), so a pair already further apart than that is "not near" without
        // the two terrain samples the rule would take. Same answer for every input.
        const prm = this._v2ClearPrm(), ground = (x, z) => this._coarseH(x, z)
        const reqMax = Math.max(prm.floor, prm.cap + prm.edge)
        const pred = (pa, hit, s) => {
            if (throat && s !== undefined && throat(s)) return hit.d <= PROX
            return hit.d > reqMax ? false : hit.d <= clearReq(pa, hit, ground, prm)
        }
        pred.bar = throat ? Math.max(PROX, reqMax) : reqMax   // PERF-31: false for every hit past it (_nearestWithinXZ)
        return pred
    }

    /**
     * The predicate for run (c1→c2, length L) walked from its START against a partner whose graph
     * nodes are `qKeys`: the throat is the first/last clearThroatM meters wherever the two share
     * that end's node. A disjoint partner shares neither and gets the rule end to end.
     */
    _v2NearVs(g, c1, c2, L, qKeys) {
        const T = this._v2Costs().clearThroatM ?? 30
        const sA = qKeys.includes(g.key(c1)), sB = qKeys.includes(g.key(c2))
        if (!sA && !sB) return this._v2Near()
        return this._v2Near((s) => (sA && s < T) || (sB && s > L - T))
    }

    /**
     * FEAT-77 — THE THROAT IS GEOMETRIC (owner ruling 2026-09-10). Two legs of one node owe each
     * other the clearance rule only once their PAVEMENTS HAVE PARTED: walking P out from the
     * shared node, the throat ends at the first sample whose centerline is `floor` (2·HW +
     * clearEdgeM, the daylight separation) from Q — never shorter than clearThroatM (the pad and
     * the deck hold own that much regardless) and never longer than 4× it (legs still inside the
     * floor 120 m out are a hug, and the rule's floor is exactly what they violate; inside the
     * throat the old proximity still decides, so a hug is a conflict either way). Before this,
     * a fixed 30 m throat put 11 of the battery's 16 residue rows 30–80 m past a node, where two
     * legs leaving at an ordinary angle are 20–28 m apart with a few meters of height between
     * them — the junction's own geometry, not two roads sharing earthwork. Pure per pair.
     * Applies to the RULE as JUDGED — the road-clearance gate and the re-convergence test
     * (_v2ConflictPairs). T formation (_v2NodeMerges), the crossing invariant and the pass-2
     * loser walk (_v2ClearanceFor) keep the fixed 30 m — see the notes at each.
     */
    _v2ThroatLen(PS, fromStart, QS) {
        const T = this._v2Costs().clearThroatM ?? 30
        const CAP = 4 * T
        const floor = this._v2ClearPrm().floor
        const n = PS.pts.length
        for (let k = 0; k < n; k++) {
            const i = fromStart ? k : n - 1 - k
            const s = fromStart ? PS.polyCum[i] : PS.L - PS.polyCum[i]
            if (s > CAP) return CAP
            if (s < T) continue
            const h = _nearestOnPolyXZ(PS.pts[i].x, PS.pts[i].z, QS.pts, QS.polyCum)
            if (h && h.d >= floor) return Math.max(T, s)
        }
        return CAP
    }

    // R4 (2026-09-01): the PLAN REV. The plan layer (samples, conflict pairs, merge/shove/ceded/
    // disjoint/bundle/census/view memos) is versioned by this tag rather than _networkRev, so the
    // assembly can run it TWICE per re-stream when the crossing rung's deletions flip a node's
    // pin class: pass 1 (tag == _networkRev) plans on graph-degree pins and decides the delete
    // set; pass 2 (tag == _networkRev + 0.5) re-plans on BUILT-degree pins with the delete
    // verdicts FROZEN (_v2DeleteMemo stays on _networkRev). Deletions are the one verdict judged
    // on layer-0 — that is what breaks the pins→routes→crossings→degree→pins cycle.
    _planRev() {
        const t = this._v2PlanTag
        return t && t.rev === this._networkRev ? t.tag : this._networkRev
    }

    // R4: EVERY dirful route is cache-keyed on the pins themselves (a pure fn of (edge, pins)).
    // Two failures forced this, both measured by world-determinism's 10.16 m spawn move:
    //   1. a bare '#b' suffix let one window's built pins answer another window's request;
    //   2. the settle pass routes MARGIN edges (never registered in this window) whose pins come
    //      from the band graph's fringe-truncated adjacency — cached under the plain key, they
    //      poisoned the window that later registers the edge with its interior (correct) pins.
    //      The old cache guard's "a dirful entry IS the edge's one true geometry" assumption only
    //      ever held for in-band edges, and pre-R4 only those were dirful-routed.
    // Sibling bearings ride the key too — they steer demoted rungs, so they are route content.
    _v2DirsNS(dirs) {
        if (!dirs) return ''
        const f = (d) => d ? `${d.x.toFixed(5)},${d.z.toFixed(5)}` : 'x'
        const fs = (a) => a ? a.map((d) => `${d.x.toFixed(3)},${d.z.toFixed(3)}`).join('|') : 'x'
        // FEAT-77: an occupied set is content-keyed (FNV-1a over the lines at centimeters), like R4's
        // `#b` namespace — the same winners give the same key in every window and on every thread.
        let o = ''
        if (dirs.occupied) {
            let hsh = 0x811c9dc5
            for (const ln of dirs.occupied.lines) for (let i = 0; i < ln.length; i++) { hsh ^= Math.round(ln[i] * 100) & 0xffffffff; hsh = Math.imul(hsh, 0x01000193) >>> 0 }
            o = `#o${dirs.occupied.lines.length}:${hsh.toString(16)}${dirs.occupied.refit ? 'r' : ''}`
        }
        return `#p${f(dirs.startDir)};${f(dirs.goalDir)};${fs(dirs.sibStart)};${fs(dirs.sibGoal)}${o}`
    }

    // FEAT-68 deg-2 canonical approach headings: a pass-through node is a POINT ON a longer
    // corridor, not a route boundary — its two incident edges should meet tangentially. The
    // through-direction at a deg-2 node of the SETTLED post-drop adjacency is the
    // neighbor-to-neighbor chord (neighbors sorted lexicographically for determinism). Pure fn of
    // the settled adjacency — every window derives identical pins, so the route cache stays
    // window-invariant. Junctions (deg ≠ 2) get no pin: naive meets are checkpoint-sanctioned,
    // junction geometry is its own deferred pass. `drop` filters degree-capped pairs when the
    // caller's graph has not had them deleted from adj (warm windows); on the streaming graph the
    // deletions are already applied and the filter is a no-op — same result either way.
    _v2NodeThrough(g, drop, nk) {
        const nbrs = g.adj.get(nk)
        if (!nbrs) return null
        let ks = [...nbrs]
        if (drop) ks = ks.filter((o) => !drop.has(nk + '|' + o))
        // R4: pins read the BUILT degree — an edge the crossing rung deleted is not a road, and
        // the node it leaves behind pins as what remains. The frozen set is per-rev, minted by
        // _v2SettleDeletions AFTER plan pass 1, so pass 1 itself is graph-degree by construction.
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        if (delF && delF.size) ks = ks.filter((o) => !delF.has(nk + '|' + o))
        if (ks.length !== 2) return null
        ks.sort()
        const p1 = this._nodePos(ks[0].split(',').map(Number))
        const p2 = this._nodePos(ks[1].split(',').map(Number))
        // BUG-86: an ACUTE elbow (both neighbors within 75° of each other, seen from the node) is a
        // turnaround, not a point on a corridor. The through pin there sits ~90° off BOTH legs' own
        // bearings, so each leg is forced to leave square to where it is going — a teardrop at the
        // node, and the two legs run back side by side (seed 1813164377 node 0,-3,2: 67° elbow,
        // 600 m hug, 3 crossings). No through pin: the caller pins each leg to its OWN chord, as at
        // a junction (an unpinned leg wanders — seed 6 node 6,-2,0 looped 300 m before its chord).
        // 75°, not 90°: the battery holds 3–8 deg-2 elbows per window at 65–89°; re-pinning all of
        // them (90°) moved Ts into two new junction-mouth rows (junction-stitch seed 11, clearance
        // seed 6 mark-B).
        const pn = this._nodePos(nk.split(',').map(Number))
        const ax = p1.x - pn.x, az = p1.z - pn.z, bx = p2.x - pn.x, bz = p2.z - pn.z
        if (ax * bx + az * bz > ACUTE_ELBOW_COS * Math.hypot(ax, az) * Math.hypot(bx, bz)) return null
        const dx = p2.x - p1.x, dz = p2.z - p1.z, l = Math.hypot(dx, dz)
        return l > 1e-9 ? { x: dx / l, z: dz / l, toward: ks[1] } : null
    }

    // Signing is by NEIGHBOR IDENTITY, not by the edge's own chord: through runs k1→k2, so an
    // edge leaving toward k2 pins +through, toward k1 pins −through; an arrival continues toward
    // the OTHER neighbor. (Chord-dot signing was measured wrong at acute elbows — a node sitting
    // behind one neighbor along the chord got pins that REVERSE travel through the node, a
    // sanctioned cusp. Identity signing keeps travel consistent through every joint.)
    //
    // BUG-53: JUNCTION ends (settled degree >= 3), and BUG-86 acute deg-2 elbows (no through pin),
    // get a CHORD pin — each leg must depart its node
    // toward its own far node (60° cone + the terminal-region rule, same machinery as deg-2).
    // Unpinned junction legs all pick the same best exit out of the node, which is the measured
    // generator of the node-sharing overlap/crossing class: two runs collinear out of one node,
    // sharing earthworks for 100-500 m (the owner's "huge tear", seed 6 node -7,2,0: 244 m at
    // 0.1 m separation). The chord is a pure fn of the two endpoint positions, so the pin is
    // window-invariant wherever the degree class is (same settled-adjacency argument as the deg-2
    // through pins), and the feasibility ladder still demotes any pin the terrain refuses.
    // Leaf ends (degree 1) stay unpinned — there is nothing to separate.
    /**
     * FEAT-77 SECOND PASS. Every route consumer reaches the router through this one seam, so the
     * pass-2 input rides here: the base dirs (pins + sibling bearings, pure graph data) plus, for
     * an edge the clearance walk names a LOSER, the winners' pass-1 lines as `occupied`. The
     * router prices meters inside those lines' clearance (corridor-router.js, wClear), so the
     * loser buys length or grade to go round — the owner's "make the secondary edge aware of the
     * primary and give it a berth" (2026-09-08). A pair the T machinery can resolve (inside
     * mergeProxM somewhere) is left to it; the second pass takes the pairs "too distant to
     * combine" — inside the rule but never inside the merge distance.
     *
     * Invariance: pass-1 routes are pure per edge; the partner set is the node's incidence plus
     * the census's chord bound; the loser is the longer pass-1 route (tie: larger key); the
     * cache key carries a content hash of the lines (_v2DirsNS). No ordering, no cycles: a loser
     * is routed against WINNERS' PASS-1 lines only, never against another loser's pass-2 line.
     */
    _v2EdgeDirs(g, drop, kA, kB) {
        const base = this._v2EdgeDirsBase(g, drop, kA, kB)
        const occ = this._v2ClearanceFor(g, drop, kA, kB)
        if (!occ) return base
        return { ...(base || {}), occupied: occ }
    }

    // Signing is by NEIGHBOR IDENTITY, not by the edge's own chord: through runs k1→k2, so an
    // edge leaving toward k2 pins +through, toward k1 pins −through; an arrival continues toward
    // the OTHER neighbor. (Chord-dot signing was measured wrong at acute elbows — a node sitting
    // behind one neighbor along the chord got pins that REVERSE travel through the node, a
    // sanctioned cusp. Identity signing keeps travel consistent through every joint.)
    //
    // BUG-53: JUNCTION ends (settled degree >= 3) get a CHORD pin — each leg must depart its node
    // toward its own far node (60° cone + the terminal-region rule, same machinery as deg-2).
    // Unpinned junction legs all pick the same best exit out of the node, which is the measured
    // generator of the node-sharing overlap/crossing class: two runs collinear out of one node,
    // sharing earthworks for 100-500 m (the owner's "huge tear", seed 6 node -7,2,0: 244 m at
    // 0.1 m separation). The chord is a pure fn of the two endpoint positions, so the pin is
    // window-invariant wherever the degree class is (same settled-adjacency argument as the deg-2
    // through pins), and the feasibility ladder still demotes any pin the terrain refuses.
    // Leaf ends (degree 1) stay unpinned — there is nothing to separate.
    _v2EdgeDirsBase(g, drop, kA, kB) {
        const s = this._v2NodeThrough(g, drop, kA), t = this._v2NodeThrough(g, drop, kB)
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen : null
        const degOf = (nk) => {
            const nbrs = g.adj.get(nk)
            if (!nbrs) return 0
            let n = 0
            for (const o of nbrs) {
                if (drop && drop.has(nk + '|' + o)) continue
                if (delF && delF.del.size && delF.del.has(nk + '|' + o)) continue   // R4: built degree
                n++
            }
            return n
        }
        let chord
        const chordDir = () => {
            if (chord === undefined) {
                const pa = this._nodePos(kA.split(',').map(Number))
                const pb = this._nodePos(kB.split(',').map(Number))
                const dx = pb.x - pa.x, dz = pb.z - pa.z, l = Math.hypot(dx, dz)
                chord = l > 1e-9 ? { x: dx / l, z: dz / l } : null
            }
            return chord ?? undefined
        }
        const neg = (d) => ({ x: -d.x, z: -d.z })
        const startDir = s ? (s.toward === kB ? { x: s.x, z: s.z } : neg(s))
            : (degOf(kA) >= 2 ? chordDir() : undefined)
        const goalDir = t ? (t.toward === kA ? neg(t) : { x: t.x, z: t.z })
            : (degOf(kB) >= 2 ? chordDir() : undefined)
        if (!startDir && !goalDir) return undefined
        const dirs = { startDir, goalDir }
        // R5: sibling bearings at each end — the chords from the node toward its OTHER settled
        // neighbors (pure graph data, the same window-invariance class as the pins; A1 proved
        // pricing the sibling's whole corridor by chord proxy does NOT work, so this carries only
        // the departure bearings and routeEdgeV2 prices only the exit). Sorted for determinism.
        const sibsOf = (nk, exclude) => {
            const nbrs = g.adj.get(nk)
            if (!nbrs || nbrs.size < 2) return undefined
            const pn = this._nodePos(nk.split(',').map(Number))
            const out = []
            for (const o of [...nbrs].sort()) {
                if (o === exclude) continue
                if (drop && drop.has(nk + '|' + o)) continue
                if (delF && delF.del.size && delF.del.has(nk + '|' + o)) continue
                const po = this._nodePos(o.split(',').map(Number))
                const dx = po.x - pn.x, dz = po.z - pn.z, l = Math.hypot(dx, dz)
                if (l > 1e-9) out.push({ x: dx / l, z: dz / l })
                if (out.length >= 4) break
            }
            return out.length ? out : undefined
        }
        const sibStart = sibsOf(kA, kB), sibGoal = sibsOf(kB, kA)
        if (sibStart) dirs.sibStart = sibStart
        if (sibGoal) dirs.sibGoal = sibGoal
        // R4: an edge whose endpoint's pin CLASS flipped when the delete set settled routes in its
        // own cache namespace ('#b') — its pins differ from the layer-0 pins the warm path derives,
        // and the two geometries must never collide on one cache key.
        if (delF && (delF.flip.has(kA) || delF.flip.has(kB))) dirs._built = true
        return dirs
    }

    // ── BUG-53: fork-at-last-crossing trims (owner-ruled 2026-08-21) ──────────────────────────
    // Two runs sharing a node that CROSS mid-span are the same corridor drawn twice. The fix, at
    // the POLYLINE level: the loser adopts the winner's polyline VERBATIM from the shared node out
    // to the farthest crossing (one pavement, a Y-fork at the crossing, both terminal strands
    // kept), its outer profile re-solves pinned to the winner's height at the fork, and the ceded
    // interval is suppressed in the slicer + surface resolve. Crossings evaporate; the graph, the
    // site ids and connectivity are untouched. Full design: the FEAT-68 ticket ("The trim,
    // re-ruled and designed at the POLYLINE level").

    // The runKey spelling _assembleGraphEdges will register an edge under (the g.edges tuple
    // order). Profiles are not perfectly direction-symmetric (DP tie-breaks), so the trim must
    // sample the winner in its REGISTERED spelling or the copied heights could drift sub-quantum.
    _v2EdgeSpellings(g) {
        if (!this._v2SpellMemo) this._v2SpellMemo = new WeakMap()
        let m = this._v2SpellMemo.get(g)
        if (m) return m
        m = new Map()
        for (const [c1, c2] of g.edges) {
            const a = g.key(c1), b = g.key(c2)
            m.set(a < b ? a + '|' + b : b + '|' + a, [c1, c2])
        }
        this._v2SpellMemo.set(g, m)
        return m
    }

    // Pure sampled + profiled view of an edge's PRE-TRIM route, in a given spelling — exactly the
    // arrays _registerRun would build for it. Memoization only (pure fn of terrain + edge + prices).
    // FEAT-77: the PASS-1 sample — the edge routed on its base dirs alone. What the clearance walk
    // compares; never handed to a consumer (they take _v2RunSample, which is pass 2 for a loser).
    _v2RunSample1(g, drop, c1, c2) {
        const key = `g:${g.key(c1)}:${g.key(c2)}`
        if (!this._v2Sample1Memo || this._v2Sample1Memo.rev !== this._planRev())
            this._v2Sample1Memo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2Sample1Memo.map
        const hit = memo.get(key)
        if (hit !== undefined) return hit
        const out = this._v2SampleEdge(c1, c2, this._v2EdgeDirsBase(g, drop, g.key(c1), g.key(c2)), g)
        if (memo.size > 500) memo.clear()
        memo.set(key, out)
        return out
    }

    // THE PLAN LAYER SEES THE LINE THAT SHIPS. _registerRun re-routes an edge whose profile cannot
    // solve on its corridor (BUG-56 C: wGrade priced hard, HARD_GRADE_RUNGS) — and until now only
    // registration knew. The merge planner, the T probe and the clearance pass all read the PURE
    // line, so a re-route that bought its length by running down a sibling's valley (seed 11
    // g:-3,0,1:-3,1,0: 776 m pure, 1342 m re-routed, hugging BOTH neighbors for 80 and 150 m)
    // was invisible to every rule that exists to stop exactly that, and the T probe declined the
    // pair because every departure it tried was solved on the corridor that cannot solve. Same
    // ladder, same order, same cached corridors as registration, so the sample IS the registered
    // line by construction; only edges that drape pay (a handful per window). Pure per edge:
    // window-invariant for the same reason the re-route is.
    _v2SampleEdge(c1, c2, dirs, g) {
        const inf0 = this._v2Infeasible || 0, miss0 = this._v2ApronMiss || 0
        const apron = this._v2ApronEnds(c1, c2, g)
        const cl = this._edgeCenterline(c1, c2, dirs)
        let out = this._v2SampleCenterline(cl, apron)
        if (out) out.cl = cl
        // BUG-326: an apron no legal profile holds climbs the same rungs (and accepts one only where the apron holds)
        if (out && ((this._v2Infeasible || 0) > inf0 || (this._v2ApronMiss || 0) > miss0)) {
            for (const mult of HARD_GRADE_RUNGS) {
                const alt = this._edgeCenterline(c1, c2, dirs, mult)
                if (!alt || !(alt.length > 1e-6)) continue
                const inf1 = this._v2Infeasible || 0, miss1 = this._v2ApronMiss || 0
                const s2 = this._v2SampleCenterline(alt, apron)
                if (!s2) continue
                if ((this._v2Infeasible || 0) > inf1 || (this._v2ApronMiss || 0) > miss1) { this._v2Infeasible = inf1; this._v2ApronMiss = miss1; continue }
                out = s2; out.cl = alt
                break
            }
        }
        return out
    }

    // PERF-31: ONE profile solve per centerline per network rev. The route cache hands back the same
    // Centerline object for the same (edge, pins) key and a sample is a pure fn of it (terrain +
    // prices, fixed within a rev), yet the pass-1 and pass-2 memos (_v2RunSample1 / _v2RunSample)
    // and R4's pass 2 (every plan memo re-keys on _planRev) each re-solved it: ~640 solves on ~290
    // centerlines per 1400 m window (2026-11-05). A hit replays the solve's tally deltas, so
    // _v2Infeasible (which _v2SampleEdge reads to climb the hard-grade rungs) and the rung/stub
    // tallies come out exactly as a re-solve would leave them. No caller mutates a sample, so pass 1
    // and pass 2 sharing one object is invisible.
    // BUG-326: one memo per `apron` (_v2ApronEnds) — a centerline sampled through two graphs may see two node degrees.
    _v2SampleCenterline(cl, apron = null) {
        if (!cl || !(cl.length > 1e-6)) return null
        if (this._v2ProfMemo?.rev !== this._networkRev) this._v2ProfMemo = { rev: this._networkRev, maps: new Map() }
        const ak = apron ? `${+apron[0]}${+apron[1]}` : '00'
        let map = this._v2ProfMemo.maps.get(ak)
        if (!map) this._v2ProfMemo.maps.set(ak, (map = new WeakMap()))
        return this._v2SolveMemo(map, cl, () => this._v2SampleCenterlineSolve(cl, apron))
    }

    // PERF-31: memoize a profile-solving call in `map` under `key`, replaying the solve's tally deltas
    // (_v2Infeasible, _v2StubResolved, _v2Rung) on a hit so every tally — and _v2Infeasible's use as a
    // drape signal by the callers — reads exactly as a re-solve would leave it.
    _v2SolveMemo(map, key, solve) {
        const rung = this._v2Rung || (this._v2Rung = [0, 0, 0, 0])
        const hit = map.get(key)
        if (hit) {
            this._v2Infeasible = (this._v2Infeasible || 0) + hit.dInf
            this._v2ApronMiss = (this._v2ApronMiss || 0) + hit.dMiss
            this._v2StubResolved = (this._v2StubResolved || 0) + hit.dStub
            for (let i = 0; i < 4; i++) rung[i] += hit.dRung[i]
            return hit.out
        }
        const inf0 = this._v2Infeasible || 0, miss0 = this._v2ApronMiss || 0, stub0 = this._v2StubResolved || 0, rung0 = rung.slice()
        const out = solve()
        map.set(key, { out, dInf: (this._v2Infeasible || 0) - inf0, dMiss: (this._v2ApronMiss || 0) - miss0,
            dStub: (this._v2StubResolved || 0) - stub0, dRung: rung.map((v, i) => v - rung0[i]) })
        return out
    }

    _v2SampleCenterlineSolve(cl, apron = null) {
        const n = Math.max(1, Math.ceil(cl.length / PROTO_SAMPLE_DS))
        const pts = new Array(n + 1)
        const clArc = new Float64Array(n + 1)
        for (let i = 0; i <= n; i++) {
            const sArc = cl.length * i / n
            clArc[i] = sArc
            const pp = cl.pointAt(sArc)
            pts[i] = new THREE.Vector3(pp.x, this._coarseH(pp.x, pp.z), pp.z)
        }
        const spans = this._v2GradePts(pts, clArc, { apron })
        const polyCum = new Float64Array(n + 1)
        for (let i = 1; i <= n; i++) polyCum[i] = polyCum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
        return { pts, clArc, polyCum, spans, L: polyCum[n] }
    }

    /**
     * FEAT-77 SECOND PASS — is edge (kA,kB) a LOSER, and against whom? Walks its pass-1 sample
     * against every partner's pass-1 sample (node-sharing partners from the graph, plus the
     * census's chord bound), outside the shared-node throat and outside bores. A pair is this
     * pass's business only where it is inside the rule yet NEVER inside mergeProxM — inside the
     * merge distance the T machinery owns it. Returns the router's occupancy payload or null.
     */
    _v2ClearanceFor(g, drop, kA, kB) {
        if (!this._v2ClearMemo || this._v2ClearMemo.rev !== this._planRev())
            this._v2ClearMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2ClearMemo.map
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (memo.has(ck)) return memo.get(ck)
        memo.set(ck, null)   // bars re-entry while computing
        const c1 = kA.split(',').map(Number), c2 = kB.split(',').map(Number)
        const S = this._v2RunSample1(g, drop, c1, c2)
        if (!S) return null
        const C = this._v2Costs()
        const PROX = C.mergeProxM ?? 18, THROAT = C.clearThroatM ?? 30
        const partners = this._v2ClearPartners(g, drop, kA, kB, S)
        const lines = [], exempt = [], judged = []
        for (const [pk, [q1, q2]] of partners) {
            const Q = this._v2RunSample1(g, drop, q1, q2)
            if (!Q) continue
            const qA = g.key(q1), qB = g.key(q2)
            const shA = qA === kA || qB === kA, shB = qA === kB || qB === kB
            // The pass-2 loser test keeps the FIXED throat (measured 2026-09-10): with the geometric
            // one, legs only marginally inside the rule 30–120 m out stop being losers, are never
            // re-routed against their winner's line, and the Ts those re-routes used to fold them
            // into vanish — seed 20's far band lost all three (promoted-node-id red). The gate
            // exempts that band (_v2ThroatLen); the router is still allowed to want more berth.
            const tA = shA ? THROAT : 0, tB = shB ? THROAT : 0
            let violates = false, merges = false
            for (let i = 0; i < S.pts.length; i++) {
                const s = S.polyCum[i]
                if ((shA && s < tA) || (shB && s > S.L - tB)) continue
                if ((S.spans || []).some((sp) => s >= sp.s0 - 80 && s <= sp.s1 + 80)) continue
                const h = _nearestWithinXZ(S.pts[i].x, S.pts[i].z, Q.pts, Q.polyCum, 60)   // PERF-31: null = proven > 60 m
                if (!h || h.d > 60) continue
                if (h.d < PROX) { merges = true; break }
                if (h.d < this._v2ClearReq(S.pts[i], h)) violates = true
            }
            // BUG-105: "inside mergeProxM somewhere" defers the pair to the T machinery — but only a
            // pair the node's plan gives a role is ever merged. Seed 163384989 (−12730, 14910): two
            // legs of −20,23,2 part, swing 64 m apart and come back to 5.8 m ~180 m out; the side
            // road already cedes to the trunk at that node (one merge per run per node) and the
            // planner's two walks disagree on where the node interval ends (176 m vs 16 m), so no
            // plan took the pair and this pass deferred it anyway — nobody owned it. Asked of the
            // PASS-1 plan (same lines this walk reads), so nothing here reads a pass-2 route.
            // A pair sharing NO node is the disjoint planner's (_v2DisjointFor), which plans it only when
            // NEITHER run holds a node-merge role — its loser must have none, its winner must be plain.
            // Seed 158847947 (2020, 625): 15.3 m apart for 168 m, the trunk already merges at a node, so
            // the disjoint planner declined it 'winner' and this pass deferred it all the same.
            // A pair this pass now takes over is judged as the gate judges it: past the GEOMETRIC throat
            // (_v2ThroatLen — the legs' pavements have parted), not the fixed one. Legs of one node
            // routinely run inside mergeProxM 30–120 m out while their pavements part — the junction's
            // own ground; re-routing those moved 41 windows that shipped no touch at all (2026-11-06).
            // A pair whose lines properly CROSS past the 30 m throat stays deferred: the crossing rungs
            // (_v2DeleteFor / _v2ShoveFor, BUG-57's invariant) own it. This pass takes only the GRAZE —
            // close, never crossing (seed 1247456971: 9 legs of one node crossing their sibling were
            // re-routed here before the crossing rung could judge them).
            let tAx = tA, tBx = tB
            const shK = shA ? kA : kB
            // …and only for the GRAZE tier (centers inside the pavement floor, 2·HW + clearEdgeM): banks-only
            // contact is reported, not chased (tier split, 2026-11-06). Seed 11 (1385, −1170): the pair
            // 1,-2,0|2,-1,1 × 0,-2,0|1,-2,0 sat 22.1 m apart (banks only); re-routing it against that one
            // winner swung the loser onto the node's third leg, 1.9 m apart for 88 m.
            const FLOOR = this._v2ClearPrm().floor
            const grazeWalk = (tAg, tBg, cedS, cedQ) => {
                const ceded = (iv, x) => iv.some(([a, b]) => x >= a && x <= b)
                for (let i = 0; i < S.pts.length; i++) {
                    const s = S.polyCum[i]
                    if ((shA && s < tAg) || (shB && s > S.L - tBg)) continue
                    if ((S.spans || []).some((sp) => s >= sp.s0 - 80 && s <= sp.s1 + 80)) continue
                    if (ceded(cedS, s)) continue
                    const h = _nearestWithinXZ(S.pts[i].x, S.pts[i].z, Q.pts, Q.polyCum, 60)
                    if (h && !ceded(cedQ, h.cum) && h.d < FLOOR) return true
                }
                return false
            }
            // Cheapest test first: the walk with nothing ceded is a superset of the one below, so a pair that does not
            // graze past the geometric throat even then stays deferred whatever the T machinery would answer — and the
            // ownership question (pass-1 T probes) is never asked. Asking it for every pair inside mergeProxM cost
            // +35 % of the network thread (2026-11-06).
            const tAg = shA ? this._v2ThroatLen(S, true, Q) : tA, tBg = shB ? this._v2ThroatLen(S, false, Q) : tB
            if (merges && grazeWalk(tAg, tBg, [], [])
                && ((shA || shB) ? !this._v2PlannedPair(g, drop, ck, pk)
                    : this._v2NodeRole(g, drop, kA, kB, ck) || this._v2NodeRole(g, drop, qA, qB, pk))
                && !_pairProperCrossingsXZ(S, shK === kA, Q, shK === qA, shA || shB).length) {
                merges = false
                tAx = tAg; tBx = tBg
                // …and never on a stretch a pass-1 T cedes (either run's line from its node to the fork
                // is replaced by the trunk, so it never ships).
                violates = grazeWalk(tAg, tBg, this._v2CededPass1(g, drop, ck, kA, S.L), this._v2CededPass1(g, drop, pk, qA, Q.L))
            }
            if (merges || !violates) continue
            // the LOSER re-routes: the longer pass-1 route, tie broken by the larger key
            const loserIsMe = S.L > Q.L + 1e-6 || (Math.abs(S.L - Q.L) <= 1e-6 && ck > pk)
            if (!loserIsMe) continue
            const flat = new Float64Array(Q.pts.length * 3)
            for (let i = 0; i < Q.pts.length; i++) { flat[3 * i] = Q.pts[i].x; flat[3 * i + 1] = Q.pts[i].y; flat[3 * i + 2] = Q.pts[i].z }
            lines.push(flat)
            judged.push({ Q, pk, qA, shA, shB })
            // exempt = [x, z, r, …]: the shared node and the fixed clearThroatM radius (corridor-router occAt)
            for (const nk of [kA, kB]) if (nk === qA || nk === qB) { const p = this._nodePos(nk.split(',').map(Number)); exempt.push(p.x, p.z, nk === kA ? tAx : tBx) }
        }
        if (!lines.length) return null
        const out = { lines, exempt, exemptM: THROAT, prm: this._v2ClearPrm() }
        // BUG-274 (C4): re-search only a loser still short on its fitted pass-2 line, and keep the re-search only if
        // it crosses no partner: a crossing hands the leg to the crossing rung, and a re-route can flip that rung's
        // delete verdict (rand 819582010: spur -3,-3,0|-2,-3,2 crosses -1,-4,2|-2,-3,2 116 m from the place both
        // before and after; re-searched 1456 → 1373 m, it became the one deleted, the place losing one of its two
        // roads). Same route-cache keys as the legs that ship.
        const base = this._v2EdgeDirsBase(g, drop, kA, kB) || {}
        const S2 = this._v2SampleEdge(c1, c2, { ...base, occupied: out }, g)
        if (S2 && this._v2StillShort(g, drop, kA, kB, ck, S2, judged)) {
            const S3 = this._v2SampleEdge(c1, c2, { ...base, occupied: { ...out, refit: true } }, g)
            if (S3 && !this._v2Crosses(g, drop, kA, kB, S3, partners)) out.refit = true
        }
        memo.set(ck, out)
        return out
    }

    // BUG-274 (C4): is the loser's FITTED pass-2 line still inside the rule against a winner, judged as the gate
    // judges it — past the GEOMETRIC throat on both legs, outside bores (±80 m), and off the stretches the pass-1
    // T plan cedes on either run? Only then does the router re-search it with a wider band (`refit`). Most losers'
    // fitted lines break the rule only where a T, a bore or the junction's own throat takes the pair over, and
    // re-routing those reshapes Ts that were already right (C3 re-searched 14–18 losers per window, 8.4 % of runs
    // moved). The pass-2 line is the one this occupancy routes (same route-cache key), so this costs no extra route.
    _v2StillShort(g, drop, kA, kB, ck, S2, judged) {
        const inBore = (P, s) => (P.spans || []).some((sp) => s >= sp.s0 - 80 && s <= sp.s1 + 80)
        const ceded = (iv, x) => iv.some(([a, b]) => x >= a && x <= b)
        // The ceded stretches are asked last and only at a short sample: the pass-1 T plans they read can demand
        // routes the build otherwise never makes (3 extra routes per 1400 m window when asked up front).
        let cedS = null
        for (const { Q, pk, qA, shA, shB } of judged) {
            const tA = shA ? this._v2ThroatLen(S2, true, Q) : 0, tB = shB ? this._v2ThroatLen(S2, false, Q) : 0
            const nQ = shA ? kA : shB ? kB : null, qFwd = nQ === qA
            const tQ = nQ ? this._v2ThroatLen(Q, qFwd, S2) : 0
            let cedQ = null
            for (let i = 0; i < S2.pts.length; i++) {
                const s = S2.polyCum[i]
                if (s < tA || s > S2.L - tB || inBore(S2, s)) continue
                const h = _nearestWithinXZ(S2.pts[i].x, S2.pts[i].z, Q.pts, Q.polyCum, 60)
                if (!h || h.d > 60) continue
                if (nQ && (qFwd ? h.cum < tQ : h.cum > Q.L - tQ)) continue
                if (inBore(Q, h.cum) || !(h.d < this._v2ClearReq(S2.pts[i], h))) continue
                if (ceded(cedS ??= this._v2CededPass1(g, drop, ck, kA, S2.L), s)) continue
                if (ceded(cedQ ??= this._v2CededPass1(g, drop, pk, qA, Q.L), h.cum)) continue
                return true
            }
        }
        return false
    }

    // BUG-274 (C4): does line S3 of edge (kA,kB) properly cross some clearance partner's pass-1 line?
    _v2Crosses(g, drop, kA, kB, S3, partners) {
        for (const [, [q1, q2]] of partners) {
            const Q = this._v2RunSample1(g, drop, q1, q2)
            if (!Q) continue
            const qA = g.key(q1), qB = g.key(q2)
            const sh = [kA, kB].find((k) => k === qA || k === qB)
            if (_pairProperCrossingsXZ(S3, sh === kA, Q, sh === qA, !!sh).length) return true
        }
        return false
    }

    // BUG-105: will a T own pair ck × pk? _v2MergeFor's own answer on the PASS-1 lines, either way round —
    // a node plan alone is not enough: the plan may have no buildable T (promote-infeasible: seeds
    // 3752380034, 1013531954, 3628580736) or lose to the run's other end (seed 10, BUG-104's site: the
    // side road's larger merge at 1,-2,1 wins, so its plan at 2,-2,0 is dropped). Nobody owned those.
    _v2PlannedPair(g, drop, ck, pk) {
        const spell = this._v2EdgeSpellings(g)
        for (const [l, w] of [[ck, pk], [pk, ck]]) {
            const sp = spell.get(l)
            if (!sp) continue
            for (const spec of this._v2MergeFor(g, drop, sp[0], sp[1], true) || []) {
                // BUG-274: a T owns the pair only if its fork CLEARS. A residual T (no fork clears; the best one ships)
                // leaves the rest of the hug to nobody: seed 3 (630, −721), node 0,−1,2's two legs fork 73 m out, the
                // decks part by 16 m on the side slope, and they run 17–24 m apart for 100 m past the fork.
                if (this._v2PromotableFor(g, drop, spec, sp[0], sp[1], true)?.fork?.why) continue
                const a = g.key(spec.winner[0]), b = g.key(spec.winner[1])
                if ((a < b ? a + '|' + b : b + '|' + a) === w) return true
            }
        }
        return false
    }

    // BUG-105: the arcs of edge ck — measured along its sample that starts at node startKey, length L — that the
    // T it will be promoted into cedes to the trunk (the PASS-1 _v2MergeFor answer: a plan the merge drops cedes nothing).
    _v2CededPass1(g, drop, ck, startKey, L) {
        const out = [], spell = this._v2EdgeSpellings(g).get(ck)
        if (!spell) return out
        const flip = g.key(spell[0]) !== startKey
        for (const sp of this._v2MergeFor(g, drop, spell[0], spell[1], true) || []) {
            const v = sp.variants?.[0]
            if (!v) continue
            let iv = sp.midSpan ? [Math.min(v.lIn, v.lOut), Math.max(v.lIn, v.lOut)] : (sp.loserNodeAtStart ? [0, v.lCut] : [v.lCut, L])
            if (flip) iv = [L - iv[1], L - iv[0]]
            out.push(iv)
        }
        return out
    }

    // BUG-105: does edge ck (nodes a, b) hold a node-merge role — _v2DisjointFor's two preconditions, on the
    // PASS-1 lines: a loser whose _v2MergeFor answers, or the winner of a node plan at either end.
    _v2NodeRole(g, drop, a, b, ck) {
        const sp = this._v2EdgeSpellings(g).get(ck)
        if (sp && this._v2MergeFor(g, drop, sp[0], sp[1], true)) return true
        for (const nk of [a, b]) for (const [, spec] of this._v2NodeMerges(g, drop, nk, false, true)) {
            const x = g.key(spec.winner[0]), y = g.key(spec.winner[1])
            if ((x < y ? x + '|' + y : y + '|' + x) === ck) return true
        }
        return false
    }

    /**
     * The partners FEAT-77's clearance pass compares edge (kA,kB) against: node-sharing edges first,
     * then every edge whose chord the pass-1 line `S` passes within censusChordM of. Shared by
     * _v2ClearanceFor and the warm's pass-1 wave (_warmPass1), so the set the pre-warm routes
     * off-thread can never drift from the set the clearance pass will sample.
     * @returns {Map<string, [number[], number[]]>} canonical pair key → the partner's node ids
     */
    _v2ClearPartners(g, drop, kA, kB, S) {
        const CHORD = this._v2Costs().censusChordM ?? 300
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        const dropped = (a, b) => (drop && drop.has(a + '|' + b)) || (delF && delF.size && delF.has(a + '|' + b))
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        // partners: node-sharing first, then chords the pass-1 line passes within CHORD of
        const partners = new Map()
        for (const [nk, other] of [[kA, kB], [kB, kA]]) for (const o of (g.adj.get(nk) || [])) {
            if (o === other || dropped(nk, o)) continue
            const pk = nk < o ? nk + '|' + o : o + '|' + nk
            if (pk !== ck) partners.set(pk, [nk.split(',').map(Number), o.split(',').map(Number)])
        }
        const { minx, maxx, minz, maxz } = _xzBox(S.pts)
        for (const { q1, q2, a, b, ck: pk, A: sA, B: sB } of this._edgeEnds(g)) {
            if (a === kA || a === kB || b === kA || b === kB || dropped(a, b)) continue
            if (partners.has(pk)) continue
            const A = sA ?? this._nodePos(q1), B = sB ?? this._nodePos(q2)
            if (Math.max(A.x, B.x) + CHORD < minx || Math.min(A.x, B.x) - CHORD > maxx || Math.max(A.z, B.z) + CHORD < minz || Math.min(A.z, B.z) - CHORD > maxz) continue
            let d = Infinity
            for (let i = 0; i < S.pts.length && d > CHORD; i += 4) d = Math.min(d, _segSegDistXZ(S.pts[i], S.pts[i], A, B))
            if (d <= CHORD) partners.set(pk, [q1, q2])
        }
        return partners
    }

    _v2RunSample(g, drop, c1, c2) {
        const key = `g:${g.key(c1)}:${g.key(c2)}`
        if (!this._v2SampleMemo || this._v2SampleMemo.rev !== this._planRev())
            this._v2SampleMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2SampleMemo.map
        const hit = memo.get(key)
        if (hit !== undefined) return hit
        // FEAT-77: pass 2 by construction — _v2EdgeDirs carries the loser's occupied lines.
        const out = this._v2SampleEdge(c1, c2, this._v2EdgeDirs(g, drop, g.key(c1), g.key(c2)), g)
        if (memo.size > 500) memo.clear()
        memo.set(key, out)
        return out
    }

    // Per-NODE merge plans: Map<loserCanonKey, spec>. A pure fn of the node's post-degree-drop
    // incident edges and their pure routes — the identical 1-ring the heading pins derive, so every
    // window computes the same plans (the BUG-25 invariance argument). Deterministic per-node role
    // resolution: pairs sorted, first-come role sets — a run that loses at N is never a winner at
    // N, one merge per run per node. One winner may serve SEVERAL losers: a junction whose legs all
    // leave together is a shared throat that forks twice (the owner's 1668/7534 capture, three legs
    // at one node).
    //
    // BUG-53 phase 2 (owner ruling 2026-08-22): the anchor is PROXIMITY, not a crossing. Two runs
    // CONFLICT while their centers are within mergeProxM — the shared-earthworks distance — and the
    // merge runs from the node out to the far end of the last conflict. A crossing is automatically
    // a conflict (the polylines meet there, so separation is ~0 at the samples either side), which
    // is why this one predicate replaces the crossing-anchored rule instead of sitting beside it:
    // pure-parallel pairs, crossings inside an overlap, and bow-apart-then-cross are all the same
    // shape to it. Crossings survive in the code for ONE job — licensing a merge to bridge a gap in
    // the conflict, which is what collapses a bow (capture 1044/7423). Mere proximity never bridges.
    // FEAT-77: `legacy` plans the node under the OLD fixed proximity (mergeProxM) instead of the
    // clearance rule. _v2MergeFor asks for it only when a pair's rule-based plan has no buildable
    // T: the owner's ruling is that a T main had must not be lost to the wider rule ("wherever
    // main resolved the pair with a T … omit the wider rule in these cases", 2026-09-08), and the
    // pair is then counted `promote-legacy` so the gate can still see the residue.
    // BUG-105: `pass1` plans the node on the PASS-1 samples — the question FEAT-77's clearance pass asks
    // ("will a merge own this pair?") without reading the pass-2 lines that pass itself produces. Quiet:
    // it is a forecast, so it leaves the skip tallies to the real plan.
    _v2NodeMerges(g, drop, nk, legacy = false, pass1 = false) {
        if (!this._v2MergeMemo || this._v2MergeMemo.rev !== this._planRev())
            this._v2MergeMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2MergeMemo.map
        // BUG-65: once the crossing rung's delete set is FROZEN for this rev (R4, after plan pass 1),
        // a leg that died is not a road and cannot be anyone's winner — a loser planned against it
        // would find no trunk at assembly and ship on its pure line, hugging the THIRD leg it was
        // never planned against (seed 6 node −5,7,1: 13 m apart for 84 m). So after the freeze the
        // node plans over its SURVIVING legs, and the memo key names the dead ones, so the pass-1
        // answer (which had to see the whole graph — the verdicts read plans through
        // _v2CededExtents) is never returned for the post-freeze question. Acyclic: pre-freeze this
        // is the pure pass-1 plan exactly as before (delF is null), and post-freeze _v2DeleteFor
        // mints no verdict, so nothing planned here can reach back into the delete set. Untouched
        // nodes keep the pass-1 key and its memo hit — only nodes that lost a leg re-plan.
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        const nbrsRaw = g.adj.get(nk)
        const nbrs0 = nbrsRaw ? [...nbrsRaw].filter((o) => !drop || !drop.has(nk + '|' + o)).sort() : []
        const dead = delF && delF.size ? nbrs0.filter((o) => delF.has(nk + '|' + o)) : []
        const mk = nk + (legacy ? '#L' : '') + (pass1 ? '#1' : '') + (dead.length ? '#d' + dead.join(';') : '')
        const hit = memo.get(mk)
        if (hit !== undefined) return hit
        if (pass1) {
            const k0 = this._v2MergeSkip && { ...this._v2MergeSkip }, w0 = this._v2MergeSkipWhy?.slice()
            try { return this._v2NodeMergesOn(g, drop, nk, legacy, memo, mk, dead, nbrs0, true) }
            finally { this._v2MergeSkip = k0; this._v2MergeSkipWhy = w0 }
        }
        return this._v2NodeMergesOn(g, drop, nk, legacy, memo, mk, dead, nbrs0, false)
    }

    _v2NodeMergesOn(g, drop, nk, legacy, memo, mk, dead, nbrs0, pass1) {
        const C = this._v2Costs()
        const PROX = C.mergeProxM ?? 18   // m — center separation that counts as one shared road
        const GAPM = C.mergeGapM ?? 200    // m — longest flare the merge may bridge, along the run
        const FLARE = C.mergeFlareM ?? 60  // m — widest the pair may swing apart inside a merge
        // m — the shortest shared throat worth merging. WAS 30, "pad-dressing territory" — but a pad
        // reaches 10 m by rule and 13.5 m as built (BUG-59), so 13-30 m was owned by NEITHER the pad
        // nor a merge, and every one of junction-stitch's 80 violations sat in that hole (10-28 m
        // from the node, median 12). Lowered so the two regimes meet. Below ~20 it gets worse again
        // (measured: 30 -> 80 sites, 20 -> 75, 14 -> 77) — a throat shorter than this cannot host a
        // departure band at all, so admitting it only produces declines.
        const MINREG = 20
        const MAXFRAC = 0.85 // sanity only — cross-node conflicts are checked PRECISELY at apply
                             // time (_v2MergeFor: the winner's own loser-region must not overlap the
                             // adopted strand). The old blanket 0.5 rejected the owner's captured
                             // braid, whose weave legitimately spans ~55% of each run. (Measured
                             // 2026-08-22: raising this to 0.95 changes no seed — it is not what
                             // bounds the remaining conflicts.)
        const FORKWIN = 80   // m — arc window for locating the fork abreast on the loser
        const MINSPAN = 60   // m — a mid-span strand shorter than this is not worth two forks
        const MIDSPAN_ON = C.mergeMidSpan !== false
        const out = new Map()
        const nbrs = dead.length ? nbrs0.filter((o) => !dead.includes(o)) : nbrs0
        if (nbrs.length < 2) { memo.set(mk, out); return out }
        const spell = this._v2EdgeSpellings(g)
        const inc = []
        for (const o of nbrs) {
            const ck = nk < o ? nk + '|' + o : o + '|' + nk
            const sp = spell.get(ck)
            if (!sp) continue
            const S = pass1 ? this._v2RunSample1(g, drop, sp[0], sp[1]) : this._v2RunSample(g, drop, sp[0], sp[1])
            if (!S || S.L < 2 * MINREG) continue
            inc.push({ ck, sp, S, nodeAtStart: g.key(sp[0]) === nk })
        }
        // arc measured FROM this node (runs are spelled either way round; the merge always starts
        // at the node, so every interval below is in node-arc, converted back at the end)
        const fromNode = (R, cum) => (R.nodeAtStart ? cum : R.S.L - cum)
        const toRunArc = (R, f) => (R.nodeAtStart ? f : R.S.L - f)
        // The conflict walk: WHERE do P and Q stay one road? Returns every maximal interval in
        // which they are within PROX, in node-arc, each already extended across its FLARES — a
        // stretch where they swing apart and come back.
        //
        // The flare bound is what makes one predicate cover several shapes. A pair that bulges out
        // and closes again is ONE road with a bulge, not two roads going different places, and
        // several of the owner's captures are exactly that (flares of 35, 44 and 49 m, one of them
        // crossing itself inside the flare). A crossing needs no case of its own — the polylines
        // MEET there, so its samples are already in conflict; that is why the crossing search this
        // replaced is gone entirely.
        //
        // Interval [0] always starts at the shared node (separation is 0 there). Later intervals are
        // MID-SPAN: the legs parted at the node, went their own way, and came back together further
        // out — the owner's seed-6 marks at (-1710,1760) and (-1091,2792), where a 82–121 m flare
        // sits between the node and 170–195 m of dead-parallel road.
        // Just the node-anchored interval's far end, walked lazily — most pairs at a junction part
        // company within a few samples, so this never touches the rest of the run.
        // FEAT-77: "within PROX" is now the height-aware conflict predicate (_v2ClearReq), with the
        // old proximity kept inside the shared node's throat (every walk here starts at the node).
        const THROAT = C.clearThroatM ?? 30
        // The T-forming conflict keeps the FIXED throat on purpose (2026-09-10): the geometric
        // throat (_v2ThroatLen) says where two legs stop OWING each other the rule — the gate and
        // the pass-2 walk read that — but a pair that rides 22–28 m apart with a height split for
        // the next hundred meters is still a T worth building (owner: main's Ts beat two roads).
        // Measured when this walk used the geometric throat: seed 20's far band lost all 3 Ts.
        const near = legacy ? Object.assign((pa, h) => h.d <= PROX, { bar: PROX }) : this._v2Near((s) => s < THROAT)
        const nearBar = Math.max(near.bar, FLARE)   // PERF-31: as _conflictIntervalsXZ's nearAt
        const firstInterval = (P, Q) => {
            const n = P.S.pts.length
            const idx = (k) => (P.nodeAtStart ? k : n - 1 - k)
            const arcAt = (k) => fromNode(P, P.S.polyCum[idx(k)])
            let lastD = Infinity
            const nearAt = (k) => {
                const pa = P.S.pts[idx(k)]
                const h = _nearestWithinXZ(pa.x, pa.z, Q.S.pts, Q.S.polyCum, nearBar)
                if (!h) { lastD = Infinity; return false }
                lastD = h.d
                return near(pa, h, arcAt(k))
            }
            let k = 0, end = 0
            while (k < n && nearAt(k)) { end = arcAt(k); k++ }
            if (!k) return 0
            for (;;) {
                let j = k, flare = 0, apart = true
                while (j < n && (apart = !nearAt(j)) && arcAt(j) - end <= GAPM) { flare = Math.max(flare, lastD); j++ }
                if (j >= n || apart || flare > FLARE) break
                while (j < n && nearAt(j)) { end = arcAt(j); j++ }
                k = j
            }
            return end
        }
        // Coarse gate before paying for a full-run walk. Nearly every pair of legs at a junction
        // parts immediately and never comes back, and scanning both runs end to end for all of them
        // tripled the network build. Sample every STRIDE-th vertex beyond the node interval: a
        // sample within PROX of the partner is at most STRIDE/2 vertices from a coarse one, so a
        // coarse hit within PROX + that distance cannot be missed.
        const MIDSTRIDE = 8
        // COARSE on both sides — every MIDSTRIDE-th vertex of each run, compared point to point.
        // A sample within PROX of the partner's line is at most MIDSTRIDE/2 vertices from a coarse
        // one on each side, so a true conflict always shows up as a coarse pair within
        // PROX + MIDSTRIDE·ds. Conservative, and it still rejects the ordinary case (two legs that
        // leave a junction and never meet again) in ~1k cheap comparisons instead of ~8k
        // point-to-polyline ones. Without this gate the full-run walk ran for nearly every pair and
        // tripled the network build.
        const coarseOf = (R) => {
            if (R.S._coarse) return R.S._coarse
            const out = []
            for (let i = 0; i < R.S.pts.length; i += MIDSTRIDE) out.push(R.S.pts[i])
            R.S._coarse = out
            return out
        }
        const maybeMidSpan = (P, Q, nodeEnd) => {
            const lim = this._v2ClearMax() + MIDSTRIDE * PROTO_SAMPLE_DS   // FEAT-77: the widest the rule can reach
            const lim2 = lim * lim
            const cq = coarseOf(Q), n = P.S.pts.length
            for (let k = 0; k < n; k += MIDSTRIDE) {
                const i = P.nodeAtStart ? k : n - 1 - k
                if (fromNode(P, P.S.polyCum[i]) < nodeEnd + MINSPAN) continue
                const px = P.S.pts[i].x, pz = P.S.pts[i].z
                for (let j = 0; j < cq.length; j++) {
                    const dx = px - cq[j].x, dz = pz - cq[j].z
                    if (dx * dx + dz * dz <= lim2) return true
                }
            }
            return false
        }
        // BUG-55: the walk itself lives at module scope (_conflictIntervalsXZ) so the pair census
        // can run it on DISJOINT pairs too; anchored here at this node, exactly as before.
        const conflictIntervals = (P, Q) =>
            _conflictIntervalsXZ(P.S, P.nodeAtStart, Q.S, near, GAPM, FLARE, () => this._v2MergeSkipped('flare'))
        // BUG-105: does P come inside the GRAZE floor (2·HW + clearEdgeM: under 12 m of daylight) of Q
        // beyond node-arc `from`?
        const FLOOR = this._v2ClearPrm().floor
        const grazes = (P, Q, from) => {
            for (let i = 0; i < P.S.pts.length; i++) {
                if (fromNode(P, P.S.polyCum[i]) <= from) continue
                const h = _nearestWithinXZ(P.S.pts[i].x, P.S.pts[i].z, Q.S.pts, Q.S.polyCum, FLOOR)
                if (h && h.d < FLOOR) return true
            }
            return false
        }

        // _v2MidSpanPair is a method so the BUG-55 disjoint planner reuses the IDENTICAL mid-span
        // construction and guards; ctx carries this planner's floors and report tag.
        const ctx = { MINREG, MINSPAN, tag: `@${nk}` }
        // BUG-105 (perf): the pair walk is a pure function of the legs' samples, memoized on those objects
        // (_v2NodeBase) — pass 1 and the final plan hand it the same ones wherever no leg was re-routed.
        const base = this._v2NodeBase(nk, legacy, dead, inc, () => {
            const pairs = [], cands = []
            for (let i = 0; i < inc.length; i++) for (let j = i + 1; j < inc.length; j++) {
                const A = inc[i], B = inc[j]
                // The node-anchored answer needs only the FIRST interval, and that is a prefix of the
                // run — so walk it lazily and stop. Only when there is no node merge to make do we pay
                // for the whole run (below), which is what a mid-span candidate needs.
                const fA = firstInterval(A, B), fB = firstInterval(B, A)
                // Under MINREG there is nothing to merge THAT STARTS AT THIS NODE — which is every pair
                // of legs at every junction, so it is not counted. Note what it does NOT cover: a pair
                // that parts at the node, goes its own way, and conflicts again deep mid-span — that is
                // the mid-span pair handled just below (_v2MidSpanPair).
                if (fA < MINREG || fB < MINREG) {
                    // Nothing to merge STARTING AT THIS NODE — which is every ordinary junction, so it
                    // is not reported. But the legs may still come back together further out: the
                    // owner's seed-6 marks part at the node, swing 82–121 m apart, and only then run
                    // 170–195 m dead parallel. That is a MID-SPAN merge, forked at both ends.
                    // BUG-55: the coarse gate runs even with the feature off, so a declined candidate
                    // is COUNTED — capture-classify can then answer "why didn't this pair merge" with
                    // a named reason instead of silence.
                    // From BOTH walks (BUG-105): one leg's walk can carry the whole conflict inside its own
                    // node interval (a flare bridged) while the other's parts at once and meets it only far
                    // out, past mergeGapM — so neither the node merge (needs both) nor A's mid-span probe
                    // (starts past fA) saw it. Seed 2166453044 (−89, −1307): fA 227, fB 16, the legs cross
                    // 160 m out and shipped 10.4 m apart for 92 m.
                    const mA = maybeMidSpan(A, B, fA), mB = maybeMidSpan(B, A, fB)
                    if (!mA && !mB) continue
                    if (!MIDSPAN_ON) { this._v2MergeSkipped('midspanOff', `${A.ck} x ${B.ck} @${nk}`); continue }
                    const midOf = (cx) => (mA && this._v2MidSpanPair(cx, A, B, conflictIntervals(A, B)))
                        || (mB && this._v2MidSpanPair(cx, B, A, conflictIntervals(B, A))) || null
                    const mid = midOf(ctx)
                    if (mid) pairs.push(mid)
                    else cands.push({ A, B, fA, midOf })   // the forced join's candidates (final plan, below)
                    continue
                }
                if (fA > MAXFRAC * A.S.L || fB > MAXFRAC * B.S.L) { this._v2MergeSkipped('frac', `${A.ck} x ${B.ck} @${nk}`); continue }
                // The SPINE survives: the longer run owns the shared pavement and the shorter legs join
                // it, which is how a real junction is built — and it is what makes a bundle of three or
                // more legs resolve to ONE winner, because a total order on length has a single maximum.
                // (The shipped rule picked the shorter node→fork strand. With a proximity anchor the two
                // strands end at the same place, so that rule degenerated into a lexicographic coin
                // flip, and at the owner's three-leg junction it made the through-road a loser — which
                // then barred it from serving the third leg at all.)
                const aWins = A.S.L > B.S.L || (A.S.L === B.S.L && A.ck < B.ck)
                const W = aWins ? A : B, L2 = aWins ? B : A
                const fW = aWins ? fA : fB, fLw = aWins ? fB : fA
                // R6 (owner, 2026-08-31): a merge that would overwrite a PINNED approach is a
                // preference, not a hard rule — at seed 21 node 1,0,2 all three legs routed with their
                // pins and the merge still replaced one leg's pinned approach with its sibling's
                // geometry (the 86°-apart pairing over the 160° through axis). Decline where it is
                // SAFE: the pair's routes never properly cross (a shipped crossing is delete-rung bait
                // — B3's hard rule split seed 7) and the overlap is bounded. Count where it is not.
                // "Did the leg keep its pin" is read off the GEOMETRY (first-leg direction vs the pin
                // cone), never off route metadata — a cache-rehydrated route must answer identically.
                const pinHeld = (R) => {
                    const dirs2 = this._v2EdgeDirsBase(g, drop, g.key(R.sp[0]), g.key(R.sp[1]))   // pins only (BUG-105: never the clearance pass)
                    const pin = dirs2 && (R.nodeAtStart ? dirs2.startDir
                        : (dirs2.goalDir ? { x: -dirs2.goalDir.x, z: -dirs2.goalDir.z } : null))
                    if (!pin) return false
                    const nP = R.S.pts.length
                    const i0 = R.nodeAtStart ? 0 : nP - 1, i1 = R.nodeAtStart ? 1 : nP - 2
                    const dx = R.S.pts[i1].x - R.S.pts[i0].x, dz = R.S.pts[i1].z - R.S.pts[i0].z
                    const l = Math.hypot(dx, dz) || 1
                    return (dx * pin.x + dz * pin.z) / l >= 0.5
                }
                const xingsEarly = _pairProperCrossingsXZ(A.S, A.nodeAtStart, B.S, B.nodeAtStart, true)
                if (pinHeld(L2)) {
                    // R8 refined "safe" as one road width beyond the pad. FEAT-77 (owner, 2026-09-07)
                    // supersedes it: the floor R6 declines at is THE CLEARANCE RULE (_v2ClearReq) —
                    // neither road's earthwork may reach the other. A pair that kept 16 m over 28 m
                    // used to be legal two roads and kept its pin; it is now a conflict, and declining
                    // the merge for it left it unresolved (measured the moment the predicate widened:
                    // declines 7 → 182, and the clearance residue was made of exactly those pairs).
                    // `minSep` is the worst SLACK against the rule, and a decline needs it non-negative.
                    let minSep = Infinity
                    {
                        const nP = L2.S.pts.length
                        for (let k2 = 0; k2 < nP; k2++) {
                            const i2 = L2.nodeAtStart ? k2 : nP - 1 - k2
                            const arc2 = fromNode(L2, L2.S.polyCum[i2])
                            if (arc2 < 15) continue
                            if (arc2 > fLw) break
                            const h2 = _nearestOnPolyXZ(L2.S.pts[i2].x, L2.S.pts[i2].z, W.S.pts, W.S.polyCum)
                            const slack = h2.d - this._v2ClearReq(L2.S.pts[i2], h2)
                            if (slack < minSep) minSep = slack
                        }
                    }
                    // The 80 m bound is graph-topology corridor-clearance's own endpoint exemption:
                    // a declined pair at 10–18 m of separation is legal R8 ground, but past 80 m from
                    // the node it would trip the 17.5 m parallel-runs floor — so a LONG hug merges
                    // (counted) even off a pinned approach. Seed 21's 175 m pair is the counted case.
                    // (History: R6 at 2·halfWidth and R8 at exactly 10 m contradicted each other, the
                    // owner ruled R8 wins and then dropped the 2·HW + 4 fix on the numbers. FEAT-77's
                    // rule settles it from above — it is stricter than both — so that record is closed.)
                    if (!xingsEarly.length && minSep >= 0 && fLw <= (C.mergePinDeclineMaxM ?? 80)) {
                        this._v2MergeSkipped('pin-decline', `${L2.ck} keeps its pinned approach @${nk} (R6 — overlap ${fLw.toFixed(0)} m, clear of the rule by ${minSep.toFixed(1)} m, no crossings)`)
                        continue
                    }
                    this._v2MergeSkipped('pin-overwrite', `${L2.ck} @${nk} (R6 counted — ${xingsEarly.length ? 'tangled' : `inside the rule by ${(-minSep).toFixed(1)} m over ${fLw.toFixed(0)} m`})`)
                }
                // VARIANTS: the full merge first, then progressively shorter ones. Only a solved profile
                // can say whether the loser's remaining road still grades from the winner's DECK at the
                // fork, and when it cannot, sharing LESS of the pavement is a real answer — better than
                // abandoning the merge and leaving two roads carving the same dirt. The assembly walks
                // this list and takes the first that builds. It is a pure function of the node's 1-ring,
                // so every window offers the same list and picks the same entry.
                //
                // Guards are reported only for the FULL merge: a shorter variant failing one of them is
                // the ladder working, not a defect going unfixed.
                const variants = []
                // BUG-57 rung (owner re-scope, session 2): "keep the connection, trim the mess". A
                // pair whose routes PROPERLY CROSS beyond the throat is a TANGLE — for those, and
                // only those, the ladder relaxes: the >135° guard is waived (the crossing is the
                // measured proof this is a mess, not a wanted hairpin), the fork may slide OUTWARD
                // past the crossings (extra frac rungs below), and
                // only variants whose ceded extent SPANS every crossing are kept — a merge that
                // leaves a crossing outside its built extent resolves nothing (the crossing rung
                // would still fire and the connection would die anyway).
                const xingsAB = xingsEarly
                const tangled = xingsAB.length > 0
                let maxCrossL = 0
                for (const x of xingsAB) maxCrossL = Math.max(maxCrossL, fromNode(L2, aWins ? x.sB : x.sA))
                const tryFrac = (frac, report) => {
                    const fWf = fW * frac
                    if (fWf < MINREG) return
                    const wCutF = toRunArc(W, fWf)
                    const wPtF = _polyAtCum(W.S.pts, W.S.polyCum, wCutF)
                    // The loser's own arc ABREAST of the fork — NOT its own walk result: the band must
                    // start beside the winner or it would begin skewed. Windowed on the loser's own
                    // divergence, because a run that loops back can otherwise answer with a point from
                    // the wrong end of itself.
                    const lo = toRunArc(L2, Math.max(0, fLw * frac - FORKWIN))
                    const hi = toRunArc(L2, Math.min(L2.S.L, fLw * frac + FORKWIN))
                    const nearF = _nearestOnPolyXZ(wPtF.x, wPtF.z, L2.S.pts, L2.S.polyCum, Math.min(lo, hi), Math.max(lo, hi))
                    const lCutF = nearF.cum, fLf = fromNode(L2, lCutF)
                    if (fLf < MINREG) { if (report) this._v2MergeSkipped('short', `${L2.ck} x ${W.ck} @${nk} fork at ${fLf.toFixed(0)}m`); return }
                    if (fLf > MAXFRAC * L2.S.L) { if (report) this._v2MergeSkipped('frac', `${L2.ck} x ${W.ck} @${nk}`); return }
                    const tW = _polyTangentAtCum(W.S.pts, W.S.polyCum, wCutF, W.nodeAtStart)
                    const tL = _polyTangentAtCum(L2.S.pts, L2.S.polyCum, lCutF, L2.nodeAtStart)
                    const th = Math.acos(Math.max(-1, Math.min(1, tW.x * tL.x + tW.z * tL.z)))
                    // A fork may be WIDE — a leg leaving at 100° is a T, and building it as one is the
                    // point. What no band can express is a leg DOUBLING BACK: past 135° the loser would
                    // U-turn off the winner, which is a switchback, not a fork, and merging one would
                    // delete a hairpin. WAIVED for a tangled pair — its crossing already proves the
                    // shape is not a hairpin worth keeping.
                    if (th > Math.PI * 0.75 && !tangled) {
                        if (report) {
                            this._v2MergeSkipped('angle', `${L2.ck} x ${W.ck} @${nk} ${(th * 180 / Math.PI).toFixed(0)}deg`)
                        }
                        return
                    }
                    if (_winnerBoreAtFork(W.S, W.nodeAtStart, wCutF)) { if (report) this._v2MergeSkipped('bore', `${L2.ck} x ${W.ck} @${nk}`); return }
                    // QUAL-30: NO BAND IS SIZED HERE any more, and the ladder that sized one is gone.
                    // A T's departure is built and judged at promotion time — _v2BuildDeparture walks
                    // its own radius ladder, _v2DepartureAccepts rules on the result — so the plan
                    // layer's whole job is to name WHERE the fork could go. One variant per fraction.
                    const ownLeft = L2.nodeAtStart ? L2.S.L - lCutF : lCutF
                    if (ownLeft < MINREG) return                  // no road left past the fork to carry on along
                    // The extent that must span the mess is the fork PLUS the departure blend, the same
                    // reach _v2CededExtents sanctions — not the bare fork. Testing the bare fork was
                    // measured to reject forks the wye's band join had cleared, and the pairs it dropped
                    // ran unsanctioned instead: 66 sample pairs under 9.5 m, worst 0.7 m
                    // (graph-topology GRAPH-CORRIDOR-CLEARANCE red at seed 6 (4060,2268)).
                    const LBmax = Math.max(20, Math.min(Math.sqrt(2 * PROX * 4 * this._params.roadMinTurnRadius), 90))
                    if (tangled && fLf + LBmax < maxCrossL + 10) return
                    variants.push({ wCut: wCutF, lCut: lCutF, forkPt: { x: wPtF.x, z: wPtF.z }, region: fLf })
                }
                for (const frac of [1, 0.75, 0.5]) tryFrac(frac, frac === 1)
                // OUTWARD rungs — "skip the points up to past the mess, connect further out".
                // BUG-57 introduced these for TANGLED pairs, targeted past the farthest crossing.
                // BUG-56 (owner addition 2026-08-26) generalizes the same technique to GRADE: with the
                // departure hold in force a leg must ride the through deck until it is laterally clear,
                // and where the fork lands on a steep stretch it can no longer both hold that deck and
                // make its climb — the strand solve declines. Looking further out gives it a fork where
                // it has room. Appended AFTER the standard ladder in every case, so an ordinary cession
                // still wins wherever it builds: these rungs are reached only when the shorter ones
                // failed to assemble.
                if (fLw > 1e-6 && fW > 1e-6) {
                    const cap = MAXFRAC * Math.min(W.S.L / fW, L2.S.L / fLw)
                    const want = tangled ? (maxCrossL + 40) / fLw : 1.25
                    const outward = [...new Set([want, want * 1.3, 1.5, 2].map((f) => Math.min(f, cap)))]
                        .filter((f) => f > 1.01).sort((x, y) => x - y)
                    for (const frac of outward) tryFrac(frac, false)
                }
                if (!variants.length) continue
                pairs.push({ W, L: L2, variants, region: variants[0].region, sortKey: L2.ck + '>' + W.ck })
            }
            return { pairs, cands }
        })
        const pairs = base.pairs.slice()
        // BUG-105 FORCED JOIN — the ladder's third rung (JOIN, SEPARATE, then this). A pair whose
        // FINAL lines (FEAT-77's re-route already tried) still GRAZE past both node intervals is
        // joined on a shorter strand: MINSPAN down to the promotion's own fork spacing (30 m).
        // Seed 51 (1818, 30): the legs bulge 60 m apart and kiss at 5 m, 44 m inside mergeProxM;
        // the berth is a price, so the re-route never moved. Final plan only, so pass 1 still
        // hands the pair to SEPARATE first, and nothing upstream reads this answer. Judged past the
        // GEOMETRIC throat, as the gate judges it, and it never displaces a JOIN (role order below).
        if (!pass1) for (const { A, B, fA, midOf } of base.cands) {
            if (!grazes(A, B, Math.max(fA, this._v2ThroatLen(A.S, A.nodeAtStart, B.S)))) continue
            const mid = midOf({ ...ctx, MINSPAN: 30 })
            if (mid) { mid.forced = true; this._v2MergeSkipped('forced-join', `${A.ck} x ${B.ck} @${nk}`); pairs.push(mid) }
        }
        // worst first, so a role conflict costs the SMALLER merge (deterministic: length, then key)
        // BUG-105: a FORCED join only fills a gap — it loses every role conflict, so it never makes a JOIN's
        // winner a loser (seed 804662785 node −2,−1,2: a 72 m forced pair outranked the two 70 m legs that
        // fork off its run, both were dropped, and they shipped 4 m apart).
        pairs.sort((a, b) => (!!a.forced - !!b.forced) || (b.region - a.region) || (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0))
        // Role sets. A winner may appear in several pairs (one throat, many forks); what is barred
        // is a run ceding twice at this node.
        // BUG-179 (DEC-366): a run MAY both win and lose here — a CHAIN of forks — when every fork it
        // wins lies past the fork it loses by the T's hold reach (JN_HOLD_MAX_SURFACE), so the later
        // fork lands on B's own road, not the stretch still held to A's trunk. At MINREG (30 m) seed
        // 1826998337 node −1,2,0 lost its second T (forks 52 m apart; a 5.0 m step where main has 0.1).
        // The case: B cedes to A at ~45 m and C still forks off B at 268 m (seed 1684703087 node −1,0,0;
        // barring it shipped A and B as two roads on one pavement, a 6.12 m tear past the plane hold).
        // Distances are from the node along the run itself. Chains cannot cycle: each link needs +60 m
        // along roughly parallel arcs.
        const CHAIN_GAP = JN_HOLD_MAX_SURFACE   // m — past the reach B is still held to A's trunk, so C forks off B's OWN road
        const lostAt = new Map(), wonAt = new Map()   // ck → loser cut / nearest won fork, m from node
        const nearest = new Map()   // winner ck → { lk: the loser whose fork is nearest the node, d }
        for (const pr of pairs) {
            // a MID-SPAN pair keeps the strict rule: it cannot be a link of a chain either way
            const v = pr.variants[0]
            const lD = pr.midSpan ? Infinity : fromNode(pr.L, v.lCut), wD = pr.midSpan ? -Infinity : fromNode(pr.W, v.wCut)
            const chainBad = (lost, won) => lost !== undefined && won !== undefined && won < lost + CHAIN_GAP
            if (lostAt.has(pr.L.ck) || chainBad(lostAt.get(pr.W.ck), Math.min(wD, wonAt.get(pr.W.ck) ?? Infinity))
                || chainBad(lD, wonAt.get(pr.L.ck))) { this._v2MergeSkipped('role', `${pr.L.ck} would cede to ${pr.W.ck} @${nk} (${pr.region.toFixed(0)} m)`); continue }
            lostAt.set(pr.L.ck, lD); wonAt.set(pr.W.ck, Math.min(wD, wonAt.get(pr.W.ck) ?? Infinity))
            out.set(pr.L.ck, {
                legacy,
                winner: pr.W.sp, winnerNodeAtStart: pr.W.nodeAtStart,
                loserNodeAtStart: pr.L.nodeAtStart, midSpan: !!pr.midSpan,
                variants: pr.variants, region: pr.region,
            })
            if (!pr.midSpan && !(nearest.get(pr.W.ck)?.d <= wD)) nearest.set(pr.W.ck, { lk: pr.L.ck, d: wD })
        }
        // BUG-179 (owner 2026-11-17: "newly created dead ends on old roads"): a CHAIN that cedes EVERY
        // other leg here leaves the node holding one run — the winner's stretch back from its nearest
        // fork, a paved dead end (36–175 m on 9 of 12 chains). So the winner's run ENDS at that fork:
        // its spec carries `trunkEnds`, _v2CommitPromotion never builds the node-side piece, and the
        // fork is a two-leg bend where the winner runs on into the side road. Chains only — a plain
        // throat that cedes every leg to one winner keeps its stub (main's, out of scope).
        // _v2TrunkEndsOk confirms at assembly that every other cession really merged.
        const keep = nbrs.map((o) => (nk < o ? nk + '|' + o : o + '|' + nk)).filter((ck) => !lostAt.has(ck) || lostAt.get(ck) === Infinity)
        if (keep.length === 1 && [...lostAt.keys()].some((ck) => wonAt.has(ck)) && nearest.has(keep[0]))
            out.get(nearest.get(keep[0]).lk).trunkEnds = true
        memo.set(mk, out)
        return out
    }

    // BUG-105 (perf): memo for _v2NodeMergesOn's pair walk, keyed on the legs' SAMPLE OBJECTS (+ node, legacy, dead
    // legs). The walk is a pure function of them; a pin change re-routes a leg, so it shows as a new sample. Pass 1 and
    // the final plan ask with the same objects wherever no leg was re-routed — on seed 6's bench windows 121 of 267
    // final plans repeat a pass-1 walk, and Stage 1's pass-1 forecast had made the network thread +35 %. Every skip the
    // walk logged is recorded and replayed on a hit, so the tallies read as a re-walk would leave them.
    _v2NodeBase(nk, legacy, dead, inc, walk) {
        if (this._v2BaseMemo?.rev !== this._networkRev) this._v2BaseMemo = { rev: this._networkRev, map: new Map(), ids: new WeakMap(), n: 0 }
        const M = this._v2BaseMemo
        const id = (o) => { let v = M.ids.get(o); if (v === undefined) M.ids.set(o, (v = ++M.n)); return v }
        const key = `${nk}|${legacy ? 'L' : ''}|${dead.join(';')}|${inc.map((R) => `${R.ck}:${id(R.S)}`).join(',')}`
        const hit = M.map.get(key)
        if (hit) { for (const [r, p] of hit.skips) this._v2MergeSkipped(r, p); return hit }
        const outer = this._v2SkipRec, skips = (this._v2SkipRec = [])
        let out
        try { out = walk() } finally { this._v2SkipRec = outer; if (outer) outer.push(...skips) }
        out.skips = skips
        M.map.set(key, out)
        return out
    }

    // A MID-SPAN merge: the two legs part at the node, go their own way, and later run
    // together. The loser cedes only that middle stretch and forks at BOTH ends, so its own
    // road either side of the shared strand survives — which is the point. Deleting the whole
    // leg back to the node instead would erase a real alternative line (one of the owner's
    // marks bulges 121 m with a 25 m deck difference through the bulge: that is a road, not a
    // wobble).
    _v2MidSpanPair(ctx, A, B, ivA) {
            // the longest interval that is NOT the node-anchored one, present on both sides
            // (BUG-55: a DISJOINT pair has no node-anchored interval — ctx.allIntervals starts at 0)
            let best = null
            for (let i = ctx.allIntervals ? 0 : 1; i < ivA.length; i++) {
                const len = ivA[i].s1 - ivA[i].s0
                if (len < ctx.MINSPAN) continue
                if (!best || len > best.len) best = { len, iv: ivA[i] }
            }
            if (!best) return null
            // BUG-55: a disjoint pair's winner is fixed by DISCOVERABILITY (ctx.winnerCk), not
            // the spine — the winner must be findable from the loser's route in every window.
            const aWins = ctx.winnerCk ? A.ck === ctx.winnerCk
                : (A.S.L > B.S.L || (A.S.L === B.S.L && A.ck < B.ck))
            const W = aWins ? A : B, L2 = aWins ? B : A
            const endPt = (f) => _polyAtCum(A.S.pts, A.S.polyCum, A.nodeAtStart ? f : A.S.L - f)
            const variants = []
            // Shrink the shared strand from either end when a fork will not build. The fork lands
            // where the two courses are already parting, so pulling it back a little puts it where
            // they are still nearly parallel and the taper is gentle. Full strand first; guards are
            // reported only for that one, since a shrunk attempt failing is the ladder working.
            // Shrink combos, widest strand first. More than a couple matter: the fork PINS the
            // loser to the winner's deck, and where that deck sits relative to the loser's own
            // profile varies along the strand — one of the owner's pairs is 14.5 m apart vertically
            // at its worst and only grades from a fork placed where the two decks are close.
            for (const [shIn, shOut] of [[0, 0], [0, 0.2], [0.2, 0], [0, 0.4], [0.4, 0], [0.2, 0.2],
                                         [0, 0.55], [0.55, 0], [0.3, 0.3]]) {
                const report = shIn === 0 && shOut === 0
                const f0 = best.iv.s0 + shIn * best.len, f1 = best.iv.s1 - shOut * best.len
                if (f1 - f0 < ctx.MINSPAN) continue
                const p0 = endPt(f0), p1 = endPt(f1)
                const onL0 = _nearestOnPolyXZ(p0.x, p0.z, L2.S.pts, L2.S.polyCum)
                const onL1 = _nearestOnPolyXZ(p1.x, p1.z, L2.S.pts, L2.S.polyCum)
                const onW0 = _nearestOnPolyXZ(p0.x, p0.z, W.S.pts, W.S.polyCum)
                const onW1 = _nearestOnPolyXZ(p1.x, p1.z, W.S.pts, W.S.polyCum)
                if (Math.abs(onL1.cum - onL0.cum) < ctx.MINSPAN || Math.abs(onW1.cum - onW0.cum) < ctx.MINSPAN) continue
                const lDir = onL1.cum > onL0.cum ? 1 : -1
                const wDir = onW1.cum > onW0.cum ? 1 : -1
                const headRoom = lDir > 0 ? onL0.cum : L2.S.L - onL0.cum
                const tailRoom = lDir > 0 ? L2.S.L - onL1.cum : onL1.cum
                if (headRoom < ctx.MINREG || tailRoom < ctx.MINREG) { if (report) this._v2MergeSkipped('room', `${L2.ck} x ${W.ck} ${ctx.tag} mid-span`); continue }
                if (_winnerBoreAtFork(W.S, wDir > 0, onW0.cum) || _winnerBoreAtFork(W.S, wDir < 0, onW1.cum)) {
                    if (report) this._v2MergeSkipped('bore', `${L2.ck} x ${W.ck} ${ctx.tag} mid-span`); continue
                }
                // Two forks. INNER: the loser arrives onto the winner, so its band runs BACK toward
                // its own head (-lDir) and the strand lies ahead on the winner (+wDir). OUTER: mirror.
                // QUAL-30: two forks, no bands — same reason as the node-anchored ladder above. The
                // head/tail room this used to re-check off the band joins was already checked off
                // onL0/onL1 a few lines up, so it is not re-stated here.
                variants.push({ midSpan: true, lDir,
                                wIn: onW0.cum, wOut: onW1.cum, lIn: onL0.cum, lOut: onL1.cum,
                                region: f1 - f0 })
                if (variants.length >= 6) break
            }
            if (!variants.length) return null
            return { W, L: L2, variants, region: best.len, midSpan: true, sortKey: L2.ck + '>' + W.ck }
    }

    // ── BUG-55 phase 4: DISJOINT pairs (shape E) ──────────────────────────────────────────────
    // Two runs that share NO node yet carve the same dirt — invisible to per-node planning. The
    // resolution is a MID-SPAN merge (both-ends taper) through the identical extracted machinery.
    //
    // Discovery is per registering edge, from its own route against the wide graph's chords
    // (censusChordM — the route-vs-chord result from phase 1). ROLES ARE FIXED BY
    // DISCOVERABILITY, not the spine: the winner must satisfy dist(winner.chord, loser.route)
    // <= censusChordM, so EVERY window that registers the loser finds the same winner and derives
    // the identical plan, while windows registering only the winner need no plan at all — the
    // winner is never modified. When both directions qualify, the spine (longer run) wins among
    // the eligible. The winner must further be PLAIN: present in the stream graph (registered
    // spelling known), not a node-merge loser, and heading no bundle — its registered profile is
    // then exactly its pure sample, and the loser's verbatim copy cannot drift. Candidates
    // failing that decline 'winner', counted.
    //
    // Known coverage bound, stated plainly: "winner present in the stream graph" is a window-
    // extent test. The geometry keeps it stable (the winner's chord sits within censusChordM of
    // the loser's route, far inside the margin-3 box for every window that registers the loser),
    // and the invariance gates + census measure it; if a frontier case ever appears, the answer
    // is a wider roadGraphMargin, not a looser rule.
    _v2DisjointFor(g, drop, wide, c1, c2) {
        const kA = g.key(c1), kB = g.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (!this._v2DisjointMemo || this._v2DisjointMemo.rev !== this._planRev())
            this._v2DisjointMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2DisjointMemo.map
        if (memo.has(ck)) return memo.get(ck)
        const fail = (v) => { memo.set(ck, v); return v }
        const C = this._v2Costs()
        if (C.mergeMidSpan === false) return fail(null)   // a disjoint resolution IS a mid-span merge
        // one merge machinery per run: a node-merge loser or winner keeps that role
        if (this._v2MergeFor(g, drop, c1, c2)) return fail(null)
        for (const nk of [kA, kB]) {
            for (const [, spec] of this._v2NodeMerges(g, drop, nk)) {
                const sA = g.key(spec.winner[0]), sB = g.key(spec.winner[1])
                if ((sA < sB ? sA + '|' + sB : sB + '|' + sA) === ck) return fail(null)
            }
        }
        const own = this._v2RunSample(g, drop, c1, c2)
        const GAPM = C.mergeGapM ?? 200, FLARE = C.mergeFlareM ?? 60
        const CHORD = C.censusChordM ?? 300
        const MINREG = 30, MINSPAN = 60
        if (!own || own.L < 2 * MINREG) return fail(null)
        const { minx, maxx, minz, maxz } = _xzBox(own.pts)
        const spell = this._v2EdgeSpellings(g)
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        let bestSpec = null, bestRegion = -1, bestKey = ''
        for (const { q1, q2, a: qA, b: qB, ab, ck: qck, A, B } of this._edgeEnds(wide)) {
            if (qA === kA || qA === kB || qB === kA || qB === kB) continue   // per-node planner's business
            if (drop.has(ab)) continue
            const A2 = A ?? this._nodePos(q1), B2 = B ?? this._nodePos(q2)
            { const ex = A2.x - B2.x, ez = A2.z - B2.z; if (ex * ex + ez * ez <= _mband2) continue }
            if (Math.max(A2.x, B2.x) < minx - CHORD || Math.min(A2.x, B2.x) > maxx + CHORD
                || Math.max(A2.z, B2.z) < minz - CHORD || Math.min(A2.z, B2.z) > maxz + CHORD) continue
            if (_chordToRoute(A2, B2, own.pts, CHORD) > CHORD) continue
            const spQ = spell.get(qck)
            const SQ = this._v2RunSample(spQ ? g : wide, drop, ...(spQ ?? [q1, q2]))
            if (!SQ || SQ.L < 2 * MINREG) continue
            // the coarse both-sides gate before a full walk (as the planner and census use)
            const lim = this._v2ClearMax() + 8 * PROTO_SAMPLE_DS   // FEAT-77: the widest the rule can reach
            if (!_coarseNear(own.pts, SQ.pts, lim * lim)) continue
            const ivs = _conflictIntervalsXZ(own, true, SQ, this._v2NearVs(g, c1, c2, own.L, (spQ ?? [q1, q2]).map((c) => (spQ ? g : wide).key(c))), GAPM, FLARE, null)
            if (!ivs.length) continue
            // roles: the partner is always discoverable from OUR route (that is how it was
            // found); we are an eligible winner only if OUR chord sits near ITS route
            const ownDisc = _chordToRoute(
                { x: own.pts[0].x, z: own.pts[0].z },
                { x: own.pts[own.pts.length - 1].x, z: own.pts[own.pts.length - 1].z },
                SQ.pts, CHORD) <= CHORD
            const weWin = ownDisc && (own.L > SQ.L || (own.L === SQ.L && ck < qck))
            if (weWin) continue   // we are untouched; the loser plans this pair from its side
            // the winner must be PLAIN (see header): in-graph and holding no node-merge role.
            // (QUAL-30: the "no bundle" clause went with _v2BundleSolve — there are no bundles.)
            if (!spQ || this._v2MergeFor(g, drop, spQ[0], spQ[1])) {
                this._v2MergeSkipped('winner', `${ck} x ${qck} disjoint`)
                continue
            }
            const ctx = { MINREG, MINSPAN, tag: 'disjoint', allIntervals: true, winnerCk: qck }
            const mid = this._v2MidSpanPair(ctx, { ck, S: own, nodeAtStart: true },
                                                 { ck: qck, S: SQ, nodeAtStart: true }, ivs)
            if (!mid) continue
            if (mid.region > bestRegion || (mid.region === bestRegion && qck < bestKey)) {
                bestSpec = { winner: spQ, midSpan: true, variants: mid.variants, region: mid.region }
                bestRegion = mid.region
                bestKey = qck
            }
        }
        return fail(bestSpec ? [bestSpec] : null)
    }

    // ── Conflict-pair enumeration for the crossing rung (BUG-55 phase 5, re-scoped BUG-57) ────
    // Every wide-graph partner whose route properly CROSSES this edge's route — node-sharing
    // partners included (unlike _v2DisjointFor's discovery, which leaves those to the per-node
    // planner: the rung answers for node-anchored tangles too). GEOMETRY ONLY — no planner
    // lookups — so a pair reads the same from every window (the census's invariance argument;
    // censusChordM is the same accepted discovery bound). Sanction and roles are the consumers'
    // business (_v2DeleteFor, _v2ShoveFor).
    _v2ConflictPairs(g, drop, wide, c1, c2) {
        const kA = wide.key(c1), kB = wide.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (!this._v2ConflictMemo || this._v2ConflictMemo.rev !== this._planRev())
            this._v2ConflictMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2ConflictMemo.map
        if (memo.has(ck)) return memo.get(ck)
        const fin = (v) => { memo.set(ck, v); return v }
        const C = this._v2Costs()
        const GAPM = C.mergeGapM ?? 200, FLARE = C.mergeFlareM ?? 60
        const CHORD = C.censusChordM ?? 300
        const spell = this._v2EdgeSpellings(g)
        const spOwn = spell.get(ck)
        const own = this._v2RunSample(spOwn ? g : wide, drop, ...(spOwn ?? [c1, c2]))
        if (!own || own.L < 60) return fin([])
        const { minx, maxx, minz, maxz } = _xzBox(own.pts)
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        const out = []
        for (const { q1, q2, a: qA, b: qB, ab, ck: qck, A, B } of this._edgeEnds(wide)) {
            if (qck === ck) continue
            if (drop.has(ab)) continue
            const A2 = A ?? this._nodePos(q1), B2 = B ?? this._nodePos(q2)
            { const ex = A2.x - B2.x, ez = A2.z - B2.z; if (ex * ex + ez * ez <= _mband2) continue }
            if (Math.max(A2.x, B2.x) < minx - CHORD || Math.min(A2.x, B2.x) > maxx + CHORD
                || Math.max(A2.z, B2.z) < minz - CHORD || Math.min(A2.z, B2.z) > maxz + CHORD) continue
            // Stride-8 walk (32 m steps) against a 300 m threshold with the stride's error bound
            // as slack: a real conflict needs routes within mergeProxM (18 m), so nothing real
            // can slip a 300+16 m discovery net. Deterministic, ~8× cheaper than full-stride —
            // this scan runs per registering edge and was the delete rung's measured cost.
            if (_chordToRoute(A2, B2, own.pts, CHORD, 8) > CHORD + 16) continue
            const spQ = spell.get(qck)
            const SQ = this._v2RunSample(spQ ? g : wide, drop, ...(spQ ?? [q1, q2]))
            if (!SQ || SQ.L < 60) continue
            const lim = this._v2ClearMax() + 8 * PROTO_SAMPLE_DS   // FEAT-77
            if (!_coarseNear(own.pts, SQ.pts, lim * lim)) continue
            const ivs0 = _conflictIntervalsXZ(own, true, SQ, this._v2NearVs(g, c1, c2, own.L, (spQ ?? [q1, q2]).map((c) => (spQ ? g : wide).key(c))), GAPM, FLARE, null)
            if (!ivs0.length) continue
            // BUG-57: PROPER CROSSINGS between the two pure routes — the crossing invariant's
            // raw material (owner ruling 2026-08-25: mid-span crossings are always defects; the
            // longer member of an unsanctioned-crossing pair dies). Strict open-interval
            // seg×seg test (the census's convention: coincident merged chains touch at shared
            // vertices, and an inclusive test would count every touch). GEOMETRY ONLY here —
            // plan sanction is _v2DeleteFor's business, so this stays a pure fn of the two
            // routes. The scan is bounded to the conflict intervals: a proper crossing has
            // separation 0 there, so it always lies inside a raw ≤PROX interval.
            const shared = [kA, kB].filter((k) => k === qA || k === qB)
            const ownStartKey = wide.key((spOwn ?? [c1, c2])[0])
            const crossings = []
            for (let ip = 1; ip < own.pts.length; ip++) {
                const sMid = 0.5 * (own.polyCum[ip - 1] + own.polyCum[ip])
                if (!ivs0.some((iv) => sMid >= iv.s0 - 8 && sMid <= iv.s1 + 8)) continue
                const ax = own.pts[ip - 1].x, az = own.pts[ip - 1].z
                const bx = own.pts[ip].x, bz = own.pts[ip].z
                const lox = Math.min(ax, bx), hix = Math.max(ax, bx)
                const loz = Math.min(az, bz), hiz = Math.max(az, bz)
                const rx = bx - ax, rz = bz - az
                for (let iq = 1; iq < SQ.pts.length; iq++) {
                    const cx2 = SQ.pts[iq - 1].x, cz2 = SQ.pts[iq - 1].z
                    const dx2 = SQ.pts[iq].x, dz2 = SQ.pts[iq].z
                    if (Math.max(cx2, dx2) < lox || Math.min(cx2, dx2) > hix
                        || Math.max(cz2, dz2) < loz || Math.min(cz2, dz2) > hiz) continue
                    const sx = dx2 - cx2, sz = dz2 - cz2
                    const den = rx * sz - rz * sx
                    if (Math.abs(den) < 1e-12) continue
                    const t = ((cx2 - ax) * sz - (cz2 - az) * sx) / den
                    const u = ((cx2 - ax) * rz - (cz2 - az) * rx) / den
                    if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) continue
                    const sOwn = own.polyCum[ip - 1] + t * (own.polyCum[ip] - own.polyCum[ip - 1])
                    const sQ = SQ.polyCum[iq - 1] + u * (SQ.polyCum[iq] - SQ.polyCum[iq - 1])
                    // FIXED 30 m shared-node THROAT: a crossing within 30 m of a node the two edges
                    // share, measured along EITHER leg (min of the two arc distances), is the node
                    // planner's geometry, not a defect. Not the same throat as the re-convergence
                    // test below, which uses the GEOMETRIC throat (_v2ThroatLen: where the legs part).
                    let throat = false
                    for (const sk of shared) {
                        const dOwn = sk === ownStartKey ? sOwn : own.L - sOwn
                        const dQ = sk === qA ? sQ : SQ.L - sQ
                        if (Math.min(dOwn, dQ) < 30) { throat = true; break }
                    }
                    if (throat) continue
                    crossings.push({ sOwn, sQ, x: ax + t * rx, z: az + t * rz })
                }
            }
            // Ruling-3 cleanup: the tear grades (nearLen/minSep/maxDy against the census
            // thresholds) fed the retired BFS vetting — the rung's consumers are crossing-
            // driven, so only crossing-bearing pairs are emitted now.
            // RE-CONVERGENCE (owner ruling 2026-09-10): two legs of ONE node that part, go their
            // own way, and come back inside the rule for a real stretch further out are not
            // solving a routing problem for the player — they go to the same places. Such a pair
            // is emitted with the interval, and the delete rung culls the longer member when its
            // endpoints keep a detour (_v2DeleteFor). The node-anchored interval (touching a
            // shared node's throat) is the junction's own business and never counts.
            let reconverge = null
            if (shared.length) {
                const MINSPAN = 60
                // "past the throat" is the GEOMETRIC throat here (_v2ThroatLen): an interval that
                // starts before the legs have parted is the junction's own approach, not a return.
                const throatOf = new Map()
                for (const sk of shared) throatOf.set(sk, this._v2ThroatLen(own, sk === ownStartKey, SQ))
                for (const iv of ivs0) {
                    let touches = false
                    for (const sk of shared) {
                        const tOwn = throatOf.get(sk)
                        if (sk === ownStartKey ? iv.s0 < tOwn : iv.s1 > own.L - tOwn) { touches = true; break }
                    }
                    if (touches || iv.s1 - iv.s0 < MINSPAN) continue
                    if (!reconverge || iv.s1 - iv.s0 > reconverge.s1 - reconverge.s0) reconverge = { s0: iv.s0, s1: iv.s1 }
                }
            }
            if (!crossings.length && !reconverge) continue
            out.push({ qck, spQ: spQ ?? [q1, q2], inG: !!spQ, shared, crossings, reconverge,
                       longer: own.L > SQ.L || (own.L === SQ.L && ck < qck) })
        }
        return fin(out)
    }

    // ── BUG-57: the CROSSING RUNG (owner ruling 2026-08-25 — the crossing invariant) ─────────
    // "If two legs cross on the way from one node to another, get rid of one of those legs so no
    // crossings are left." After the merge ladder, an edge DIES iff some conflict pair has an
    // UNSANCTIONED proper crossing and the edge is the pair's LONGER member (tie → lexicographic).
    // UNCONDITIONALLY — no tear grade, no substantiality floor, no detour vetting, no cluster
    // coordination. The defective-intersection set is infinite in a procedural world; threshold
    // detectors can never enumerate it, so the invariant replaces them (this superseded the
    // BUG-55 tear rung + nest resolver after a measured parity battery — every shipped deletion
    // re-derived with the identical victim across the seed battery).
    //
    // UNSANCTIONED = outside planned merge geometry (_v2CrossSanction: the pair's own merge
    // plans — end-anchored, mid-span, and the three-way both-ceding-to-one-spine shape) and
    // outside the 30 m shared-node throat (excluded at detection, _v2ConflictPairs). Nodes are
    // the ONLY intersections (ruling A, 2026-08-25): every surviving mid-span crossing is a
    // defect, so nothing here asks whether the crossing is "flat enough to keep" — the T/X
    // promotion concept is retired.
    //
    // CONNECTIVITY IS VALIDATED, NOT GUARDED: the verdict is a pure per-pair function of the two
    // pre-registration routes plus their merge plans — window-invariant with no graph context —
    // and a gate asserts component counts unchanged across the seed battery (measured: parity
    // battery 2026-08-25, no window changed its count). A seed that ever trips the gate falls
    // back to different seed gen (the owner's square-peg rule) rather than a per-deletion guard.
    //
    // The settled adjacency (g.adj) is deliberately NOT edited: registration-derived state
    // (pads, inc, surface) follows the surviving legs per-window as usual, while pins and
    // degrees keep reading the full graph identically everywhere — consistently stale beats
    // inconsistently fresh (a margin window cannot know what a distant band decided).
    //
    // The sanction: everywhere this run's PURE geometry will NOT SHIP, on the run's own pure arc,
    // unioned over its applied node-merge specs (or its disjoint spec when it has no node-merge
    // role; the real assembly consults them in that same order). This is the census's
    // offCurveSpans sanction moved to the plan layer, with two deliberate differences:
    //   · QUAL-30: read off the SPEC, not dry-assembled. A T promotion deletes the side road from
    //     its node to the fork outright, so the extent is that arc and the fork is already in the
    //     spec — where the wye needed a dry registration to find out where its band ended. The old
    //     concern the dry run addressed (a doomed or narrower-than-planned merge must not shield a
    //     crossing the shipped world keeps) is answered upstream instead: _v2MergeFor now drops any
    //     spec _v2PromotableFor cannot build, so a spec that survives to here WILL ship.
    //   · ANY winner, not just the pair partner: inside a sanctioned extent the registered geometry
    //     is the winner's pavement, so a crossing there is re-attributed to the winner's own
    //     conflict pairs — which see the identical pavement as the winner's pure route.
    // Reads only memoized-pure planner state (plan-layer bundles, never a delete verdict), so
    // _v2DeleteFor stays acyclic. The dead-winner rule can void a pass-1 plan at assembly after
    // this layer sanctioned by it — the crossing then ships for this rev and the census reports
    // it (same residue class BUG-55 accepted); BUG-65 re-plans such a node over its surviving
    // legs once the delete set is frozen (_v2NodeMerges), so the loser gets a live trunk instead.
    _v2CededExtents(g, drop, wide, c1, c2) {
        const kA = g.key(c1), kB = g.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (!this._v2ExtentMemo || this._v2ExtentMemo.rev !== this._planRev())
            this._v2ExtentMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2ExtentMemo.map
        if (memo.has(ck)) return memo.get(ck)
        const fin = (v) => { memo.set(ck, v); return v }
        const out = []
        const S = this._v2RunSample(g, drop, c1, c2)
        if (!S) return fin(out)
        const push = (a, b) => { if (b > a) out.push([Math.max(0, a), Math.min(S.L, b)]) }
        // QUAL-30: the sanctioned extent is read STRAIGHT OFF THE SPEC now, not dry-assembled.
        //
        // It used to mean "the stretch this run cedes to another, plus its taper band", and the only
        // way to know where the band ended was to build one — hence two dry registrations per pair,
        // the last live callers of _v2RegisterMerged and _v2RegisterMidSpan. Under the T promotion
        // the answer is both simpler and sharper: the side road DOES NOT EXIST from its node to the
        // fork, so the sanctioned stretch is exactly that arc, and the fork arc is already in the
        // spec as `lCut` (`lIn`/`lOut` for a mid-span pair). No band, nothing to assemble.
        // The extent is the loser's own arc that will NOT SHIP AS PURE GEOMETRY: the stretch the
        // promotion deletes (its node to the fork) plus the departure blend past the fork, whose
        // points leave the primitive exactly as a taper band's did. Computed PURELY — from the
        // spec's fork arc and the widest blend any rung can choose — because the alternative is to
        // run the promotion probe from here, and that probe swaps this._network while _v2ShoveFor
        // and _v2PairCensus call this DURING assembly. Conservative by construction: the widest
        // rung bounds every narrower one, so nothing bent goes unsanctioned.
        const Rmin4 = 4 * this._params.roadMinTurnRadius
        const extent = (sp) => {
            const v = sp.variants[0]
            if (!v) return
            // widest blend a rung can pick, from the fork gap bound (mergeProxM) — see the header
            const LB = Math.max(20, Math.min(Math.sqrt(2 * (this._v2Costs().mergeProxM ?? 18) * Rmin4), 90))
            if (sp.midSpan) push(Math.min(v.lIn, v.lOut) - LB, Math.max(v.lIn, v.lOut) + LB)
            else if (sp.loserNodeAtStart) push(0, v.lCut + LB)
            else push(v.lCut - LB, S.L)
        }
        const mf = this._v2MergeFor(g, drop, c1, c2)
        if (mf) for (const sp of mf) extent(sp)
        else {
            const dj = this._v2DisjointFor(g, drop, wide, c1, c2)
            if (dj) extent(dj[0])
        }
        return fin(out)
    }

    // BUG-57 rung (owner re-scope, session 2): the SHOVE — the nick-cross resolution. Two legs
    // that properly cross only BRIEFLY (poke across and come back: the run sits on the SAME side
    // of its partner on both sides of the contact) are neither mergeable — the shared course is
    // under the mid-span vocabulary's 60 m strand minimum — nor redundant: each is a distinct
    // connection the owner wants kept. The resolution is "keep both, deflect one clear": the
    // LONGER member (the standing order-free victim vocabulary) registers with a local lateral
    // deflection away from the partner, sized so the pair's separation stays >= shoveClearM over
    // the contact (above the census's 9 m tear floor), smooth-ramped over RAMP, and
    // measured against the same fold floor as every band. Pure fn of the two pure routes, so it
    // is window-invariant; ONE MACHINERY PER RUN stays strict (any merge/disjoint/bundle role
    // forbids a shove); every decline falls through to the delete rung, counted.
    // A leg that ENDS UP on the other side (odd contact — a genuine transit) cannot be shoved
    // clear and declines: that is delete-rung business.
    _v2ShoveFor(g, drop, wide, c1, c2) {
        const kA = g.key(c1), kB = g.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (!this._v2ShoveMemo || this._v2ShoveMemo.rev !== this._planRev())
            this._v2ShoveMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2ShoveMemo.map
        if (memo.has(ck)) return memo.get(ck)
        const fin = (v) => { memo.set(ck, v); return v }
        // one machinery per run: any merge-family role keeps its resolution
        if (this._v2MergeFor(g, drop, c1, c2)) return fin(null)
        if (this._v2DisjointFor(g, drop, wide, c1, c2)) return fin(null)
        const pairs = this._v2ConflictPairs(g, drop, wide, c1, c2)
        if (!pairs.length) return fin(null)
        const own = this._v2RunSample(g, drop, c1, c2)
        if (!own) return fin(null)
        const C = this._v2Costs()
        const CLEAR = C.shoveClearM ?? 12   // m — post-shove separation floor (census tear floor is 9)
        const RAMP = 40, RFLOOR = 6, DCAP = 30
        const inSpans = (spans, sv) => spans.some(([s0, s1]) => sv >= s0 - 1 && sv <= s1 + 1)
        const sancOwn = this._v2CededExtents(g, drop, wide, c1, c2)
        const nS = own.pts.length
        // candidate pairs: unsanctioned crossings where we are the LONGER member — or the
        // SHORTER, when the longer member's own plan cannot clear the pair (bend-locked:
        // deflecting into its own elbow breaks the fold floor; the straighter partner deflects
        // instead). One level only — ShoveFor(longer) never consults the shorter — so the
        // fallback is acyclic and both-shove is impossible.
        const cands = []
        for (const t of pairs) {
            if (!t.crossings?.length) continue
            const sancQ = t.inG ? this._v2CededExtents(g, drop, wide, t.spQ[0], t.spQ[1]) : []
            const un = t.crossings.filter((x) => !inSpans(sancOwn, x.sOwn) && !inSpans(sancQ, x.sQ))
            if (!un.length) continue
            if (!t.longer) {
                if (!t.inG) continue
                const other = this._v2ShoveFor(g, drop, wide, t.spQ[0], t.spQ[1])
                if (other?.pairs.has(ck)) continue   // the longer side handles it
            }
            cands.push({ t, un })
        }
        if (!cands.length) return fin(null)
        // The RAMP ladder: a longer run-in halves the curvature the deflection itself adds
        // (lateral d over arc L costs ~2d/(L/2)² of curvature), so a shove that folds at 40 m
        // can clear the floor at 70 or 100 — the same trade every band ladder makes.
        for (const RAMPL of [RAMP, 70, 100]) {
        const disp = new Float64Array(2 * nS)
        const cleared = new Set()
        const idxSpans = []
        for (const { t, un } of cands) {
            const SQ = this._v2RunSample(t.inG ? g : wide, drop, ...t.spQ)
            if (!SQ) continue
            // per-sample separation + side vs the partner, windowed around the crossings
            let aLo = Infinity, aHi = -Infinity
            for (const x of un) { aLo = Math.min(aLo, x.sOwn); aHi = Math.max(aHi, x.sOwn) }
            let iLo = 0, iHi = nS - 1
            while (iLo < nS - 1 && own.polyCum[iLo + 1] < aLo - 200) iLo++
            while (iHi > 0 && own.polyCum[iHi - 1] > aHi + 200) iHi--
            const sep = new Float64Array(nS).fill(Infinity), sideS = new Int8Array(nS)
            // FEAT-77: the floor each sample must clear — the height-aware rule outside a shared
            // node's throat, never below shoveClearM
            const nearQ = this._v2NearVs(g, c1, c2, own.L, t.spQ.map((c) => (t.inG ? g : wide).key(c)))
            const need = new Float64Array(nS).fill(CLEAR)
            const tqx = new Float64Array(nS), tqz = new Float64Array(nS)
            for (let i = iLo; i <= iHi; i++) {
                const qn = _nearestOnPolyXZ(own.pts[i].x, own.pts[i].z, SQ.pts, SQ.polyCum)
                const foot = _polyAtCum(SQ.pts, SQ.polyCum, qn.cum)
                const tq = _polyTangentAtCum(SQ.pts, SQ.polyCum, qn.cum, true)
                sep[i] = qn.d
                need[i] = Math.max(CLEAR, nearQ(own.pts[i], qn, own.polyCum[i]) ? this._v2ClearReq(own.pts[i], qn) : CLEAR)
                tqx[i] = tq.x; tqz[i] = tq.z
                const cr = tq.x * (own.pts[i].z - foot.z) - tq.z * (own.pts[i].x - foot.x)
                sideS[i] = cr >= 0 ? 1 : -1
            }
            // contact regions: maximal index runs with sep < CLEAR that contain an unsanctioned
            // crossing, merged when overlapping
            const regions = []
            for (const x of un) {
                let i = iLo
                while (i < iHi && own.polyCum[i + 1] < x.sOwn) i++
                let r0 = i, r1 = Math.min(i + 1, iHi)
                while (r0 > iLo && sep[r0 - 1] < need[r0 - 1]) r0--
                while (r1 < iHi && sep[r1 + 1] < need[r1 + 1]) r1++
                const prev = regions.find((r) => r0 <= r[1] + 1 && r1 >= r[0] - 1)
                if (prev) { prev[0] = Math.min(prev[0], r0); prev[1] = Math.max(prev[1], r1) }
                else regions.push([r0, r1])
            }
            let ok = true
            for (const [r0, r1] of regions) {
                const sLo = sideS[Math.max(iLo, r0 - 1)], sHi = sideS[Math.min(iHi, r1 + 1)]
                if (sLo !== sHi) {   // genuine transit — the leg ENDS UP on the other side
                    this._v2MergeSkipped('shove', `${ck} x ${t.qck}: transit — ends on the other side`)
                    ok = false; break
                }
            }
            if (!ok) continue
            for (const [r0, r1] of regions) {
                const S = sideS[Math.max(iLo, r0 - 1)]
                // deficit inside the region, spread outward under a smoothstep envelope so the
                // deflection ramps in/out over RAMP without kinking the line
                const padI = Math.ceil(RAMPL / PROTO_SAMPLE_DS) + 2
                for (let i = Math.max(iLo, r0 - padI); i <= Math.min(iHi, r1 + padI); i++) {
                    let want = 0
                    for (let j = r0; j <= r1; j++) {
                        const signedS = sideS[j] === S ? sep[j] : -sep[j]
                        const dj = need[j] + 4 - signedS   // +4: headroom the smoothing passes consume
                        if (dj <= 0) continue
                        const u = Math.max(0, 1 - Math.abs(own.polyCum[i] - own.polyCum[j]) / RAMPL)
                        want = Math.max(want, dj * u * u * (3 - 2 * u))
                    }
                    if (want <= 0) continue
                    const dx = S * -tqz[i] * want, dz = S * tqx[i] * want
                    if (dx * dx + dz * dz > disp[2 * i] * disp[2 * i] + disp[2 * i + 1] * disp[2 * i + 1]) {
                        disp[2 * i] = dx; disp[2 * i + 1] = dz
                    }
                }
                idxSpans.push([Math.max(0, r0 - padI - 4), Math.min(nS - 1, r1 + padI + 4),
                               t.inG ? `g:${g.key(t.spQ[0])}:${g.key(t.spQ[1])}` : `g:${wide.key(t.spQ[0])}:${wide.key(t.spQ[1])}`])
            }
            cleared.add(t.qck)
        }
        if (!cleared.size) return fin(null)
        // Smooth the deflection field: the per-pair max-envelope is only C0 (kinks where the
        // argmax switches) and the partner-normal direction jitters near the crossing — a few
        // box passes turn both into a gentle vector ramp before the fold floor judges it.
        for (let pass = 0; pass < 4; pass++) {
            const prev = Float64Array.from(disp)
            for (let i = 1; i < nS - 1; i++) {
                disp[2 * i] = 0.25 * prev[2 * (i - 1)] + 0.5 * prev[2 * i] + 0.25 * prev[2 * (i + 1)]
                disp[2 * i + 1] = 0.25 * prev[2 * (i - 1) + 1] + 0.5 * prev[2 * i + 1] + 0.25 * prev[2 * (i + 1) + 1]
            }
        }
        // BUG-56 B2 — A SHOVE MUST NOT UNPIN A NODE. The field above is built over
        // [r0 - padI, r1 + padI] under a smoothstep envelope in ARC, but nothing forces it to zero
        // at i = 0 / i = nS-1. When a contact region reaches a run END the endpoint therefore takes
        // the full deficit and walks off its junction: measured 2026-08-27 at seed 6 (-870, 2468),
        // node -2,3,1, where g:-3,3,2:-2,3,1 ends 17.3 m sideways and 1.60 m up from the node it is
        // supposed to share — a road stopping in a field. It passed every existing check (17.3 < DCAP)
        // and it also cost the node its pad: cluster membership is endpoint proximity within
        // EPS2 = (halfWidth*0.75)^2 ~= 3.75 m, so a 17.3 m endpoint drops the node from 3 legs to 2
        // and _buildJunctionRing returns null. Taper the field to zero at both ends over
        // min(RAMPL, distance-to-end) — the same smoothstep, applied in the one place the envelope
        // never reached. Applied AFTER the box passes so the pin is exact, and BEFORE the fold
        // floor / DCAP / re-crossing tests so they judge the tapered field: a shove that can no
        // longer clear falls to the next RAMPL rung and finally declines, which is a path that
        // already exists and is already counted.
        {
            const L = own.polyCum[nS - 1]
            for (let i = 0; i < nS; i++) {
                const dEnd = Math.min(own.polyCum[i], L - own.polyCum[i])
                if (dEnd >= RAMPL) continue
                const u = Math.max(0, dEnd / RAMPL)
                const w = u * u * (3 - 2 * u)
                disp[2 * i] *= w; disp[2 * i + 1] *= w
            }
        }
        let maxD = 0
        for (let i = 0; i < nS; i++) maxD = Math.max(maxD, Math.hypot(disp[2 * i], disp[2 * i + 1]))
        if (maxD > DCAP) { this._v2MergeSkipped('shove', `${ck}: deflection ${maxD.toFixed(0)} m > ${DCAP}`); return fin(null) }
        const pts2 = own.pts.map((p, i) => ({ x: p.x + disp[2 * i], z: p.z + disp[2 * i + 1] }))
        // fold floor over the deflected stretches (the same circumradius rule as every band);
        // a fold at this ramp falls through to the next RAMP rung
        let folded = false
        for (const [i0, i1] of idxSpans) {
            for (let i = Math.max(1, i0); i <= Math.min(nS - 2, i1) && !folded; i++) {
                const a = pts2[i - 1], b = pts2[i], c = pts2[i + 1]
                const la = Math.hypot(c.x - b.x, c.z - b.z), lb = Math.hypot(a.x - c.x, a.z - c.z)
                const lc = Math.hypot(b.x - a.x, b.z - a.z)
                const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x))
                if (area2 < 1e-9) continue
                if ((la * lb * lc) / (2 * area2) < RFLOOR) folded = true
            }
            if (folded) break
        }
        if (folded) {
            if (RAMPL === 100) { this._v2MergeSkipped('shove', `${ck}: deflected R < ${RFLOOR} m at every ramp`); return fin(null) }
            continue
        }
        // the shove must actually clear every pair it claims (open-interval crossing re-test)
        const polyCum2 = new Float64Array(nS)
        for (let i = 1; i < nS; i++) polyCum2[i] = polyCum2[i - 1] + Math.hypot(pts2[i].x - pts2[i - 1].x, pts2[i].z - pts2[i - 1].z)
        const S2 = { pts: pts2, polyCum: polyCum2, L: polyCum2[nS - 1] }
        let recross = false
        for (const t of pairs) {
            if (!cleared.has(t.qck)) continue
            const SQ = this._v2RunSample(t.inG ? g : wide, drop, ...t.spQ)
            const sk = t.shared[0]
            const aStart = sk !== undefined && sk === wide.key(c1)
            const bStart = sk !== undefined && sk === wide.key(t.spQ[0])
            if (_pairProperCrossingsXZ(S2, aStart, SQ, bStart, !!sk).length) { recross = true; break }
        }
        if (recross) {
            if (RAMPL === 100) { this._v2MergeSkipped('shove', `${ck}: still crosses after deflection`); return fin(null) }
            continue
        }
        // R-10: the line pts2 was deflected from — own.cl is the BUG-56 C re-route when the edge drapes
        return fin({ pairs: cleared, pts: pts2, idxSpans, cl: own.cl })
        }
        return fin(null)
    }

    _v2DeleteFor(g, drop, wide, c1, c2) {
        const kA = wide.key(c1), kB = wide.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        if (!this._v2DeleteMemo || this._v2DeleteMemo.rev !== this._networkRev) {
            this._v2DeleteMemo = { rev: this._networkRev, map: new Map() }
            this._v2Deleted = new Map()
        }
        const memo = this._v2DeleteMemo.map
        if (memo.has(ck)) return memo.get(ck)
        // R4: after the settle pass the delete set is CLOSED for this rev — a pass-2 (built-pin)
        // caller must never mint a verdict from re-planned geometry, or built degree would change
        // under the pins that were derived from it. An unseen pair is alive, full stop.
        if (this._v2DelFrozen?.rev === this._networkRev) return null
        const fin = (v) => { memo.set(ck, v); return v }
        const pairs = this._v2ConflictPairs(g, drop, wide, c1, c2)
        if (!pairs.length) return fin(null)
        const inSpans = (spans, s) => spans.some(([s0, s1]) => s >= s0 - 1 && s <= s1 + 1)
        const spellG = this._v2EdgeSpellings(g)
        // BUG-57 rung (session 2): a pair the run's own SHOVE plan clears is resolved — the run
        // registers deflected past the crossing instead of losing a member (only the longer
        // member ever shoves, so only the own-side plan can matter here).
        const spOwn0 = spellG.get(ck)
        const shoveOwn = this._v2ShoveFor(g, drop, wide, ...(spOwn0 ?? [c1, c2]))
        const hitPairs = [], pts = []
        let reconverged = false
        for (const t of pairs) {
            // RE-CONVERGENCE rung (owner ruling 2026-09-10): the longer member of a pair of legs
            // that re-converge past the throat dies, IF its endpoints keep a bounded-hop detour
            // through the rest of the graph ("it cannot be a connectivity problem if there is
            // another edge that runs to that exact destination"). Unsanctioned like a crossing:
            // a merge plan that already cedes the stretch resolves it instead.
            if (t.longer && t.reconverge) {
                const spOwn = spellG.get(ck)
                const sancOwn = this._v2CededExtents(g, drop, wide, ...(spOwn ?? [c1, c2]))
                const mid = 0.5 * (t.reconverge.s0 + t.reconverge.s1)
                if (!inSpans(sancOwn, mid) && this._v2DetourSafe(wide, drop, kA, kB)) {
                    hitPairs.push(t.qck); reconverged = true
                    const own = this._v2RunSample(g, drop, c1, c2)
                    if (own) { const q = _polyAtCum(own.pts, own.polyCum, mid); pts.push({ x: q.x, z: q.z }) }
                    continue
                }
            }
            // Victim = the LONGER member, full stop (tie → lexicographic; cull ONE leg of a
            // tangle, never both — the shorter member survives this pair by construction, so
            // per-pair verdicts are order-free and no victim chain can form).
            if (!t.longer || !t.crossings?.length) continue
            if (shoveOwn?.pairs.has(t.qck)) continue
            // ...or the SHORTER partner's plan clears it (the bend-locked fallback)
            if (t.inG && this._v2ShoveFor(g, drop, wide, t.spQ[0], t.spQ[1])?.pairs.has(ck)) continue
            // arcs align: crossings were measured on the registration-spelled samples, and the
            // extents are computed in that same spelling (a wide-only partner's window registers
            // it itself — no partner-side sanction here, exactly the old nomination's bound).
            const spOwn = spellG.get(ck)
            const sancOwn = this._v2CededExtents(g, drop, wide, ...(spOwn ?? [c1, c2]))
            const sancQ = t.inG ? this._v2CededExtents(g, drop, wide, t.spQ[0], t.spQ[1]) : []
            const un = t.crossings.filter((x) => !inSpans(sancOwn, x.sOwn) && !inSpans(sancQ, x.sQ))
            if (!un.length) continue
            hitPairs.push(t.qck)
            for (const x of un) pts.push({ x: x.x, z: x.z })
        }
        if (!hitPairs.length) return fin(null)
        const rec = { ck, key: `g:${g.key(c1)}:${g.key(c2)}`, pairs: hitPairs,
                      crossings: pts.length, at: pts, reconverged,
                      pts: this._v2RunSample(g, drop, c1, c2)?.pts ?? null }
        this._v2Deleted.set(ck, rec)
        return fin(rec)
    }

    // The re-convergence rung's connectivity guard: do a and b reconnect within
    // roadGraphDegreeDetourHops hops of the wide graph WITHOUT the edge a|b (or any dropped
    // edge)? The same bounded-hop test the degree pass uses (_degreeDropSet), on the same
    // margin graph, so a window that sees the pair sees the detour. Pure topology.
    _v2DetourSafe(wide, drop, a, b) {
        const hopCap = this._params.roadGraphDegreeDetourHops
        const q = [[a, 0]], seen = new Set([a])
        while (q.length) {
            const [u, d] = q.shift()
            if (d >= hopCap) continue
            for (const v of wide.adj.get(u) || []) {
                if ((u === a && v === b) || (u === b && v === a)) continue
                if (drop && drop.has(u + '|' + v)) continue
                if (v === b) return true
                if (!seen.has(v)) { seen.add(v); q.push([v, d + 1]) }
            }
        }
        return false
    }

    // Guard telemetry: every merge guard SKIPS AND COUNTS, never forces. Read by
    // test/capture-classify.mjs to answer "the owner's capture did not merge — which guard?".
    // The detail list names the pair as well as the reason (capped — this is a report, not a log).
    _v2MergeSkipped(reason, pair) {
        if (this._v2SkipRec) this._v2SkipRec.push([reason, pair])   // BUG-105: _v2NodeBase replays these
        this._v2MergeSkip = this._v2MergeSkip || {}
        this._v2MergeSkip[reason] = (this._v2MergeSkip[reason] || 0) + 1
        if (!pair) return
        this._v2MergeSkipWhy = this._v2MergeSkipWhy || []
        if (this._v2MergeSkipWhy.length < 64) this._v2MergeSkipWhy.push(`${reason}: ${pair}`)
    }

    // The merge spec(s) for an edge about to register — up to ONE PER END, both applied when
    // their ceded regions (taper bands included) are disjoint (a run can braid with different
    // partners at both its nodes: the owner's seed-6 capture). Overlapping regions keep the longer
    // one. Each spec is DROPPED when its winner has a loser-plan of its own whose ceded interval
    // overlaps the adopted strand — the adopted vertices must be the winner's REGISTERED (pure)
    // geometry. Raw per-node lookups only (plans never depend on other plans): order-free,
    // cycle-free.
    // BUG-105: `pass1` asks the same question of the PASS-1 lines and plans — what FEAT-77's clearance
    // pass needs to know ("will a T own this pair?") without reading the pass-2 lines it produces. A
    // forecast, so it is quiet: the skip tallies stay the real plan's.
    _v2MergeFor(g, drop, c1, c2, pass1 = false) {
        if (pass1) {
            const k0 = this._v2MergeSkip && { ...this._v2MergeSkip }, w0 = this._v2MergeSkipWhy?.slice()
            try { return this._v2MergeForOn(g, drop, c1, c2, true) }
            finally { this._v2MergeSkip = k0; this._v2MergeSkipWhy = w0 }
        }
        return this._v2MergeForOn(g, drop, c1, c2, false)
    }

    _v2MergeForOn(g, drop, c1, c2, pass1) {
        const kA = g.key(c1), kB = g.key(c2)
        const ck = kA < kB ? kA + '|' + kB : kB + '|' + kA
        const winnerOk = (spec) => {
            const wkA = g.key(spec.winner[0]), wkB = g.key(spec.winner[1])
            const wck = wkA < wkB ? wkA + '|' + wkB : wkB + '|' + wkA
            // BUG-179 (DEC-366): a CHAIN at one node — the winner cedes its end at the SAME node to a third
            // road. The T forks off the winner's OWN road past that cession, so only the fork (wCut0) must
            // clear it by JN_HOLD_MAX_SURFACE, the role loop's rule. The winner's plan at its OTHER node keeps the
            // adopted-strand test below, unchanged.
            const nS = wkA === kA || wkA === kB ? wkA : wkB, nO = nS === wkA ? wkB : wkA
            const wSame = this._v2NodeMerges(g, drop, nS, false, pass1).get(wck)
            const wRaw = this._v2NodeMerges(g, drop, nO, false, pass1).get(wck)
            if (!wSame && !wRaw) return true
            const wS = pass1 ? this._v2RunSample1(g, drop, spec.winner[0], spec.winner[1]) : this._v2RunSample(g, drop, spec.winner[0], spec.winner[1])
            if (!wS) return false
            const wCut0 = spec.variants[0].wCut
            if (wSame) {
                const c = wSame.variants[0].lCut
                if (!(spec.winnerNodeAtStart ? wCut0 >= c + JN_HOLD_MAX_SURFACE : wCut0 <= c - JN_HOLD_MAX_SURFACE)) return false
            }
            if (!wRaw) return true
            const lCut0 = wRaw.variants[0].lCut
            const adopt = spec.winnerNodeAtStart ? [0, wCut0] : [wCut0, wS.L]
            const wOwn = wRaw.loserNodeAtStart ? [0, lCut0] : [lCut0, wS.L]
            return !(adopt[1] > wOwn[0] + 1 && wOwn[1] > adopt[0] + 1)
        }
        let sA = this._v2NodeMerges(g, drop, kA, false, pass1).get(ck)
        let sB = this._v2NodeMerges(g, drop, kB, false, pass1).get(ck)
        // A MID-SPAN merge cedes a stretch in the middle of the run, so it cannot be combined with
        // an end merge on the same run — the assembly would have to splice three ceded regions and
        // solve four strands. Take the longer one alone.
        // FEAT-76: a spec the promotion cannot build is not a plan — drop it here so the crossing
        // rungs below stop standing down for a resolution that never arrives.
        // FEAT-77: a rule-based plan with no buildable T falls back to the node's plan under the
        // old proximity (owner 2026-09-08) — a T main had is kept, and the pair is counted.
        const promotable = (sp, k) => {
            if (!sp) return null
            if (this._v2PromotableFor(g, drop, sp, c1, c2, pass1)) return sp
            const l = k && !sp.legacy ? this._v2NodeMerges(g, drop, k, true, pass1).get(ck) : null
            if (l && (l.midSpan || winnerOk(l)) && this._v2PromotableFor(g, drop, l, c1, c2, pass1)) {
                this._v2MergeSkipped('promote-legacy', `${ck} has no T under the rule — kept the 18 m one`)
                return l
            }
            this._v2MergeSkipped('promote-infeasible', `${ck} has no T`)
            return null
        }
        if (sA?.midSpan || sB?.midSpan) {
            const both = [[sA, kA], [sB, kB]].filter(([sp]) => sp).map(([sp, k]) => promotable(sp, k)).filter(Boolean)
            if (!both.length) return null
            return [both.reduce((x, y) => (y.region > x.region ? y : x))]
        }
        if (sA && !winnerOk(sA)) { this._v2MergeSkipped('winner'); sA = null }
        if (sB && !winnerOk(sB)) { this._v2MergeSkipped('winner'); sB = null }
        sA = promotable(sA, kA); sB = promotable(sB, kB)
        if (sA && sB) {
            const st = sA.loserNodeAtStart ? sA : (sB.loserNodeAtStart ? sB : null)
            const en = !sB.loserNodeAtStart ? sB : (!sA.loserNodeAtStart ? sA : null)
            // QUAL-30: the two ends' FORKS must clear each other (was: their taper bands) — the
            // loser needs real own road between them either way.
            if (st && en && st !== en &&
                st.variants[0].lCut + 30 < en.variants[0].lCut) return [st, en]
            this._v2MergeSkipped('bothEnds')
            return [sA.region >= sB.region ? sA : sB]
        }
        const one = sA || sB
        return one ? [one] : null
    }

    /**
     * FEAT-76: CAN THIS PAIR ACTUALLY BE A T? — asked at PLAN time, on the pure samples.
     *
     * The crossing rungs (_v2ShoveFor, _v2DeleteFor, _v2DisjointFor) all stand down when a merge is
     * planned, on the reasoning that the merge is going to resolve the conflict. That reasoning was
     * sound while a merge always assembled SOMETHING — the band ladder had a rung for nearly every
     * shape. A T is stricter: it has no hold and no ceded strand, so a pair whose two roads run a
     * road width apart at five meters of height difference (seed 67, g:-3,-1,1:-3,0,1, two roads on
     * one hillside) has nowhere to put a junction. If the plan still claims that pair, the rungs
     * stand down for a resolution that never arrives and the crossing ships — measured, that was
     * road-connectivity's seed-67 red.
     *
     * So the plan layer asks the assembly layer's own question, using the assembly layer's own code
     * on the pre-registration samples (the `dry` pattern _v2RegisterMerged used for the same reason).
     * No second implementation to drift: identical candidate generation, identical departure build,
     * identical acceptance. Memoized per plan rev — one answer per pair per build.
     *
     * BUG-61: the answer also CARRIES THE FORK (`{ fork }`): which trunk vertex and
     * which band radius won the ranking. _v2PromoteOne applies that record rather than ranking
     * again on the registered network, because the registered network is what varies with the
     * window (trunk pieces, promotion order) and the id IS the vertex. `true` still means
     * "could not judge — leave the plan alone", `false` means no T can be built.
     */
    _v2PromotableFor(g, drop, spec, c1, c2, pass1 = false) {
        if (!this._v2PromoMemo || this._v2PromoMemo.rev !== this._planRev())
            this._v2PromoMemo = { rev: this._planRev(), map: new Map() }
        const kA = g.key(c1), kB = g.key(c2)
        // BUG-65: the winner is in the key — a post-freeze re-plan can hand the same loser a
        // different winner at a region the pass-1 spec also had.
        const mk = `${kA}|${kB}|${spec.midSpan ? 'm' : 'n'}${spec.legacy ? 'L' : ''}|${spec.region.toFixed(1)}|${g.key(spec.winner[0])}:${g.key(spec.winner[1])}${pass1 ? '|1' : ''}`
        const hit = this._v2PromoMemo.map.get(mk)
        if (hit !== undefined) return hit
        this._v2PromoMemo.map.set(mk, true)   // optimistic: bars re-entry, never observed as an answer
        const out = this._v2PromotableProbe(g, drop, spec, c1, c2, pass1)
        this._v2PromoMemo.map.set(mk, out)
        return out
    }

    _v2PromotableProbe(g, drop, spec, c1, c2, pass1 = false) {
        const sample = (a, b) => {
            const S = pass1 ? this._v2RunSample1(g, drop, a, b) : this._v2RunSample(g, drop, a, b)
            if (!S) return null
            const cl = S.cl   // the sample's own line — a re-routed edge is not its pure corridor
            if (!cl || !cl.slice) return null
            return { points: S.pts, polyCum: S.polyCum, clArc: S.clArc, centerline: cl, cellA: a, cellB: b, spans: S.spans }
        }
        const side = sample(c1, c2), T = sample(spec.winner[0], spec.winner[1])
        if (!side || !T) return true          // cannot judge — leave the plan alone
        const MINREG = 30
        const Rmin = this._params.roadMinTurnRadius
        const sideL = side.polyCum[side.polyCum.length - 1]
        const tL = T.polyCum[T.polyCum.length - 1]
        const wk0 = `g:${g.key(spec.winner[0])}:${g.key(spec.winner[1])}`
        const wCells = [g.key(spec.winner[0]), g.key(spec.winner[1])]
        const sA = g.key(side.cellA), sB = g.key(side.cellB)
        const nKey = wCells.includes(sA) ? sA : (wCells.includes(sB) ? sB : null)
        const ends = spec.midSpan
            ? (spec.variants[0] ? [{ lArc: spec.variants[0].lIn, nAtStart: spec.variants[0].lDir < 0 },
                                   { lArc: spec.variants[0].lOut, nAtStart: spec.variants[0].lDir > 0 }] : [])
            : (nKey ? [{ nAtStart: sA === nKey }] : [])
        if (!ends.length) return true
        const probe = { sideKey: `g:${sA}:${sB}`, spec }
        let fork = null
        // FEAT-77: SIBLING LOSERS SHARE THE TRUNK. When one winner serves several losers at this
        // node (a shared throat that forks twice — the owner's 1668/7534 capture, and seed 6's
        // 4,1,1 where two side roads leave alongside one trunk), each fork needs MINREG of trunk to
        // itself, and the assembly declines the second when it lands on a piece with no trunk left
        // ("no trunk left past the fork on this piece"). The probe is per pair, so the stagger is
        // made here from the node's own merge plans: losers of the same winner in canonical order,
        // and every EARLIER loser's decided fork is ground this one may not fork within MINREG of.
        // Pure: the order is the canonical key order, the earlier forks come from this same memoized
        // probe, and nothing feeds back — acyclic by the ordering.
        const taken = []
        if (!spec.midSpan && nKey) {
            const own = sA < sB ? `${sA}|${sB}` : `${sB}|${sA}`
            const wA = g.key(spec.winner[0]), wB = g.key(spec.winner[1])
            for (const [ck, sp] of this._v2NodeMerges(g, drop, nKey, false, pass1)) {
                if (ck >= own || sp.midSpan) continue
                const a = g.key(sp.winner[0]), b = g.key(sp.winner[1])
                if (!((a === wA && b === wB) || (a === wB && b === wA))) continue
                const [q1, q2] = ck.split('|').map((k) => k.split(',').map(Number))
                const r = this._v2PromotableFor(g, drop, sp, q1, q2, pass1)
                if (r && r.fork) { const h = _nearestOnPolyXZ(r.fork.x, r.fork.z, T.points, T.polyCum); if (h) taken.push(h.cum) }
            }
        }
        const net = this._network
        this._network = new Map([[wk0, T], [probe.sideKey, side]])
        try {
            // BUG-61: THE FORK IS DECIDED HERE, ONCE, AND THE ASSEMBLY APPLIES IT. FEAT-76's fixpoint
            // memo proved the node id window-invariant for a fork read off the plan layer's own
            // answer; the build then let the assembly RE-RANK forks over the registered network,
            // whose trunk pieces and promotion order vary with the window, and the same T landed
            // 4 m apart in two windows — a different id, a different run key, a road that
            // evaporates for anything holding the old key (mission-network's drop point). So the
            // ranking below is the assembly's own ranking, run on the PURE samples (full edges,
            // no pieces, no earlier promotions in sight): every window computes the identical
            // (fork vertex, band radius), and _v2PromoteOne only has to find that vertex on
            // whatever piece of the trunk it lives on. The order is the assembly's: candidates by
            // deck agreement, the band ladder gentlest first, the first (fork, rung) that CLEARS
            // wins, else the best score ships (owner ruling 2026-09-07 — a T always beats no T).
            // BUG-56 B5 — the floor for a departure band's radius is the ROAD'S OWN CONTRACT, roadMinTurnRadius, not a separate
            // smaller number. It used to be 6: enough to clear the 5.5 m ribbon FOLD limit (BUG-12,
            // gated by road-minradius) and the shipped network's tightest measured corner of 5.70 m,
            // and the note here argued that anything higher held a band to a standard the roads it
            // joins do not meet. The 2026-08-27 census says otherwise, and it is the reason the owner
            // opened this ticket: the MEDIAN taper band is tighter than the FIRST PERCENTILE of open
            // road — median band radius 23.3 m against open road's 1st pct 24.8 m and median 308 m —
            // with 38 of 70 bands under 25 m and 4 outright under roadMinTurnRadius, tightest 12.8 m.
            // "A road coming in perpendicular and then last second turning to be parallel" IS a 13-23 m
            // radius turn in a network that otherwise never goes below 25. A band is road; it may not
            // be tighter than road.
            //
            // But it is a LADDER, not a hard swap, and that was measured too. A gentler band is a LONGER
            // band, a longer band runs alongside the through road further, and a band that clears no
            // rung LOSES ITS MERGE — at which point the two roads run parallel unsanctioned, which is
            // what graph-topology's corridor-clearance check exists to catch. Swapping the floor outright
            // cost 3 merges and turned one of them into 50 sample pairs at 1.3 m separation. So: take the
            // gentlest band at or above the road's own radius first, and walk down to the road's own
            // minimum only when nothing gentler clears.
            const ladder = [4 * Rmin, 3 * Rmin, 2 * Rmin, Rmin]
            for (const en of ends) {
                const nAtStart = en.nAtStart
                const cands = spec.midSpan
                    ? [{ wCut: null, lArc: en.lArc }]
                    : this._v2ForkCandidates(probe, side, nAtStart, sideL, wk0)
                let chosen = null, best = null
                // BUG-67 T SLIDE (owner, 2026-11-03): a T never forks off its trunk inside a trunk bore
                // or within T_SLIDE_M of one of its portals — the side road would start underground
                // beside the trunk's own tube (owner capture 1793661489778: all three legs bore from the
                // T). Pass 0 skips such fork vertices, so the fork SLIDES to the best candidate in open
                // air; pass 1 (nothing cleared or scored) is the plain ranking — a T always beats no T.
                // Spans are the pure sample's, in centerline arc like T.clArc.
                const inBore = (iP) => !spec.midSpan && (T.spans || []).some((sp) => T.clArc[iP] > sp.s0 - T_SLIDE_M && T.clArc[iP] < sp.s1 + T_SLIDE_M)
                for (let pass = 0; pass < 2 && !chosen && !best; pass++)
                for (const c of cands) {
                    let iL, P, iP
                    if (spec.midSpan) {
                        const wArc = en === ends[0] ? spec.variants[0].wIn : spec.variants[0].wOut
                        if (wArc < MINREG || wArc > tL - MINREG) continue
                        iP = _nearestVertexAtCum(T.polyCum, wArc)
                        P = T.points[iP]
                        iL = _nearestVertexAtCum(side.polyCum, c.lArc)
                    } else {
                        const h = _nearestOnPolyXZ(c.forkPt.x, c.forkPt.z, T.points, T.polyCum)
                        if (!h || h.d > 4) continue
                        iP = _nearestVertexAtCum(T.polyCum, h.cum)
                        // Road must be left on BOTH sides of the fork to carry on along. Nothing
                        // more: the owner has ruled that a T beside another junction is legitimate
                        // road ("many roads have spontaneous spurs") — BUG-61.
                        if (T.polyCum[iP] < MINREG || tL - T.polyCum[iP] < MINREG) continue
                        if (taken.some((a) => Math.abs(a - T.polyCum[iP]) < MINREG)) continue   // FEAT-77 stagger
                        if (pass === 0 && inBore(iP)) continue
                        P = T.points[iP]
                        // Where the side road's OWN line resumes: its point abreast of P, windowed to
                        // the half of the run that leaves the shared node so a run that loops back
                        // cannot answer with a point from its far end.
                        const lo = nAtStart ? 0 : sideL * 0.15, hi = nAtStart ? sideL * 0.85 : sideL
                        const lh = _nearestOnPolyXZ(P.x, P.z, side.points, side.polyCum, lo, hi)
                        if (!lh || lh.d > this._v2ForkAbreastMax()) continue
                        iL = _nearestVertexAtCum(side.polyCum, lh.cum)
                    }
                    const kept = nAtStart ? sideL - side.polyCum[iL] : side.polyCum[iL]
                    if (kept < MINREG) continue
                    const grade = _trunkGradeAt(T, iP)
                    let cleared = false
                    for (const RB of ladder) {
                        const b = this._v2ProbeDeparture(side, iL, nAtStart, P, RB)
                        if (!b) continue
                        const why = this._v2DepartureAccepts(b, T, P, grade)
                        const pick = { P, iL, RB, b, why }
                        if (!why) { chosen = pick; cleared = true; break }
                        if (!best || b._score < best.b._score) best = pick
                    }
                    if (cleared) break
                }
                if (!chosen) chosen = best
                if (!chosen) return false
                // The decision the assembly applies: the fork VERTEX (world XZ — the registered
                // trunk carries the identical vertex) and the band radius that won. A mid-span
                // pair's two forks are already pure (spec.variants wIn/wOut), so it records none.
                if (!spec.midSpan) fork = { x: chosen.P.x, z: chosen.P.z, RB: chosen.RB, why: chosen.why }
            }
        } finally { this._network = net }
        return { fork }
    }

    // ── BUG-55: the pair census ────────────────────────────────────────────────────────────────
    // WHICH pairs of edges conflict, over the whole window — including pairs that share NO node
    // (shape E), which per-node planning cannot see at all.
    //
    // Discovery is ROUTE-vs-CHORD, and the direction matters. Chord-to-chord was measured dead:
    // blue-noise site spacing keeps disjoint chords >= 407 m apart, while routes wander up to
    // 657 m off their chords and land 0.3 m from each other (the seed-6 (3328,-27) tear). What a
    // registering edge CAN afford is a scan of its own routed polyline against every wide-graph
    // chord: a partner whose own wander stays under censusChordM shows up there, and only then
    // does that partner pay for a route. Measured 0-4 fresh partner routes per window at 300 m.
    //
    // Window invariance: "partner chord within T of MY route" is a pure function of one pure
    // route and one pure chord — no window extent anywhere — and the partner chords come from
    // the same margin-8 graph the degree pass builds, whose box contains every chord within
    // reach (see _degreeDrops). A pair BOTH of whose members wander beyond the bound is blind to
    // the census in every window equally: a counted coverage limit, not a tear risk (the offline
    // overlap-census O(n²) sweep and graph-topology SURFACE-SMOOTH stay the safety net).
    //
    // INSTRUMENT ONLY: this counts disjoint pairs for overlap-census and capture-classify. It
    // resolves nothing — resolution is _v2DisjointFor and the crossing rung; node-sharing pairs
    // plan through _v2NodeMerges.
    _v2PairCensus(mx0, mx1, mz0, mz1, g, drop, wide) {
        const sig = `${mx0}:${mx1}:${mz0}:${mz1}`
        if (!this._v2CensusMemo || this._v2CensusMemo.rev !== this._planRev())
            this._v2CensusMemo = { rev: this._planRev(), map: new Map() }
        const memo = this._v2CensusMemo.map
        const hit = memo.get(sig)
        if (hit) { this._v2Census = hit; return hit }
        const C = this._v2Costs()
        const CHORD = C.censusChordM ?? 300
        const isNear = this._v2Near()   // FEAT-77: the conflict predicate, in place of a fixed PROX
        const GAPM = C.mergeGapM ?? 200
        const FLARE = C.mergeFlareM ?? 60
        const out = { regEdges: 0, wideChords: 0, candPairs: 0, walked: 0, routedFresh: 0, disjoint: [] }
        const inWindow = this._v2WindowEdges(g, drop, mx0, mx1, mz0, mz1)
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        const spellG = this._v2EdgeSpellings(g)
        // routedFresh counts PARTNER samples that were memo misses at walk time — the census's
        // own marginal routing cost. The registration-set samples in step 1 are NOT counted: the
        // node planner walks those same edges regardless, the census just meets them first.
        const sampleOf = (gg, sp, countFresh) => {
            const key = `g:${gg.key(sp[0])}:${gg.key(sp[1])}`
            if (countFresh && (!this._v2SampleMemo || this._v2SampleMemo.rev !== this._planRev()
                || !this._v2SampleMemo.map.has(key))) out.routedFresh++
            return this._v2RunSample(gg, drop, sp[0], sp[1])
        }
        // 1. the registration set, sampled exactly as it will register (memo shared with the
        //    node planner, which walks these same edges anyway)
        const reg = []
        for (const [c1, c2] of g.edges) {
            const kA = g.key(c1), kB = g.key(c2)
            if (drop.has(kA + '|' + kB)) continue
            if (!inWindow.has(kA + '|' + kB)) continue
            const A = this._nodePos(c1), B = this._nodePos(c2)
            { const ex = A.x - B.x, ez = A.z - B.z; if (ex * ex + ez * ez <= _mband2) continue }
            const S = sampleOf(g, [c1, c2], false)   // registration spelling = g.edges tuple order
            if (!S || S.L < 60) continue
            reg.push({ kA, kB, ck: kA < kB ? kA + '|' + kB : kB + '|' + kA, S, ..._xzBox(S.pts) })
        }
        out.regEdges = reg.length
        // 2. every wide-graph chord that could be a partner
        const chords = []
        for (const [c1, c2] of wide.edges) {
            const kA = wide.key(c1), kB = wide.key(c2)
            if (drop.has(kA + '|' + kB)) continue
            const A = this._nodePos(c1), B = this._nodePos(c2)
            { const ex = A.x - B.x, ez = A.z - B.z; if (ex * ex + ez * ez <= _mband2) continue }
            chords.push({ c1, c2, kA, kB, ck: kA < kB ? kA + '|' + kB : kB + '|' + kA, A, B })
        }
        out.wideChords = chords.length
        // 3. discovery: partner chords within CHORD of a registered route (box pre-culls)
        const cand = new Map()   // canonical pair key → {P (reg entry), Q (chord entry), discD}
        for (const P of reg) {
            for (const c of chords) {
                if (c.kA === P.kA || c.kA === P.kB || c.kB === P.kA || c.kB === P.kB) continue // planner's business
                if (c.ck === P.ck) continue
                if (Math.max(c.A.x, c.B.x) + CHORD < P.minx || Math.min(c.A.x, c.B.x) - CHORD > P.maxx
                    || Math.max(c.A.z, c.B.z) + CHORD < P.minz || Math.min(c.A.z, c.B.z) - CHORD > P.maxz) continue
                const d = _chordToRoute(c.A, c.B, P.S.pts, CHORD)
                if (d > CHORD) continue
                const pk = P.ck < c.ck ? P.ck + '#' + c.ck : c.ck + '#' + P.ck
                const prev = cand.get(pk)
                if (!prev || d < prev.discD) cand.set(pk, { P, Q: c, discD: d })
            }
        }
        out.candPairs = cand.size
        // 4. walk each candidate pair (partner sampled in its registered spelling when the
        //    stream graph knows it; a wide-only partner's complete 1-ring gives it the same pins
        //    any window would derive)
        for (const { P, Q, discD } of cand.values()) {
            const spQ = spellG.get(Q.ck)
            const SQ = sampleOf(spQ ? g : wide, spQ ?? [Q.c1, Q.c2], true)
            if (!SQ || SQ.L < 60) continue
            const SP = P.S
            // the same coarse both-sides gate the mid-span planner uses, before paying for a
            // full point-to-polyline walk
            const lim = this._v2ClearMax() + 8 * PROTO_SAMPLE_DS   // FEAT-77: the widest the rule can reach
            if (!_coarseNear(SP.pts, SQ.pts, lim * lim)) continue
            out.walked++
            const ivs = _conflictIntervalsXZ(SP, true, SQ, isNear, GAPM, FLARE, null)
            if (!ivs.length) continue
            let nearLen = 0, minSep = Infinity, maxDy = 0
            for (const iv of ivs) nearLen += iv.s1 - iv.s0
            for (let ip = 0; ip < SP.pts.length; ip++) {
                const s = SP.polyCum[ip]
                if (!ivs.some((iv) => s >= iv.s0 - 1 && s <= iv.s1 + 1)) continue
                const q = _nearestOnPolyXZ(SP.pts[ip].x, SP.pts[ip].z, SQ.pts, SQ.polyCum)
                if (!isNear(SP.pts[ip], q)) continue   // FEAT-77: the same rule that drew the interval
                if (q.d < minSep) minSep = q.d
                const dy = Math.abs(SP.pts[ip].y - q.y)
                if (dy > maxDy) maxDy = dy
            }
            if (nearLen < 20) continue   // grazing contact, not a shared-pavement stretch
            out.disjoint.push({ a: `g:${P.kA}:${P.kB}`, b: `g:${Q.kA}:${Q.kB}`,
                                nearLen, minSep, maxDy, discD, tear: minSep < 9 || maxDy > 3 })
        }
        if (memo.size > 6) memo.clear()
        memo.set(sig, out)
        this._v2Census = out
        return out
    }

    /**
     * BUG-55 phase 4: stamp each disjoint census entry with whether the REGISTERED network
     * resolved it. The census walks PURE samples before registration, so it cannot know — a
     * merged pair still shows its raw conflict there, and without this flag the instruments
     * cannot tell "left over" from "unseen". Resolved means a merge extent between the pair is
     * in the network: either run's offCurveSpans naming the other, or both naming the same
     * third run (bundled onto one spine — the same three-way sanction capture-classify uses).
     * Read-time only — instruments call it AFTER the window has streamed; it never feeds
     * planning. (Phase 5: a pair resolved by DELETION gets stamped from _v2Deleted here too.)
     */
    _v2CensusStampResolved() {
        const cs = this._v2Census
        if (!cs) return cs
        const flip = (gk) => 'g:' + gk.slice(2).split(':').reverse().join(':')
        const runOf = (gk) => this._network.get(gk) ?? this._network.get(flip(gk))
        const names = (sp, gk) => sp.owner === gk || sp.owner === flip(gk)
        const delCk = (gk) => { const [a, b] = gk.slice(2).split(':'); return a < b ? a + '|' + b : b + '|' + a }
        for (const d of cs.disjoint) {
            const offA = runOf(d.a)?.offCurveSpans || [], offB = runOf(d.b)?.offCurveSpans || []
            d.resolved = (offA.some((sp) => names(sp, d.b))
                || offB.some((sp) => names(sp, d.a))
                || offA.some((sp) => offB.some((o) => o.owner === sp.owner))) ? 'merged'
                : (this._v2Deleted?.has(delCk(d.a)) || this._v2Deleted?.has(delCk(d.b))) ? 'deleted' : false
        }
        return cs
    }

    // FEAT-68: _gradeEdgeInPlace (v1 design-grade smoothing: wide-smooth + tanh deviation clamp)
    // and _tunnelPassOpts (FEAT-40's taut-string tunnel DETECTION pass) are DELETED. Both were
    // already unreachable: _v2GradePts solves the exact profile instead, and a bore is no longer
    // something found after the fact — it is a priced state the router chose. Their knobs
    // (roadEarthworkWindow / roadWDeviation / roadDeviationCap / tunnelMinDepth / MinLen / MaxLen /
    // PortalDepth / MaxGrade / tunnelsEnabled) went with them and none survives in data/ranger.js;
    // tunnelBoreRadius does, because bore GEOMETRY — mesh, collider, containment test — is still real.

    /**
     * FEAT-68 (v2) day-two node-height rule: a node pinned to terrain ON A CONVEX EDGE is
     * unreachable with bridges de-scoped — measured on seed 11: ground fell 24 m in the first
     * 30 m while the deck, pinned high and limited to 35% with an 8 m fill window, could not
     * follow (v1 encoded the same lesson as "node Y rides road grade, not the valley floor").
     * The pin is now the terrain NEIGHBORHOOD: the node may sit up to gMaxRoad·R below its own
     * spot height when a ring sample says the ground falls away — a small cut bench at the
     * junction (pads land there later anyway). Pure fn of (terrain, x, z) → every incident edge
     * computes the identical height from any window; node agreement and invariance survive.
     */
    _v2NodeHeight(x, z) {
        const R = 22, N = 12
        let h = this._coarseH(x, z)
        const allow = 0.35 * R
        for (let i = 0; i < N; i++) {
            const a = 2 * Math.PI * i / N
            const hr = this._coarseH(x + R * Math.cos(a), z + R * Math.sin(a)) + allow
            if (hr < h) h = hr
        }
        return h
    }

    /**
     * BUG-326 (DEC-688): which ends of edge (c1, c2) are APRONS — a ≥ 3-way junction whose deck the run's first station
     * rides (_v2GradePts). The PLANNED degree (band-graph adjacency), because routing runs before the plan settles and
     * _graphDegreeOf is a consumer of the settled plan; a node that later loses a leg keeps a gentle apron, which is
     * harmless. Promoted and bend ids are not band-graph nodes (a T's side road meets the trunk's own deck), so never.
     * `g`: the graph the caller plans with (band, or the wide graph a census partner is sampled through); registration
     * reads the band graph, which is the same one for every edge it registers.
     */
    _v2ApronEnds(c1, c2, g = this._proto.graph) {
        if (!g) return null
        const big = (id) => !_isPromotedId(id) && !_isBendId(id) && (g.adj.get(g.key(id))?.size ?? 0) >= 3
        const a = big(c1), b = big(c2)
        return a || b ? [a, b] : null
    }

    /**
     * BUG-326 (DEC-688): the junction deck's grade along a run leaving a ≥ 3-way node, rise per m in +arc direction. The
     * pad plane is a least-squares fit of its legs' first grades (_computePadPlane), so it is whatever its legs leave on:
     * every leg here leaves on ONE plane, the node's terrain slope clamped to roadJunctionPadMaxGrade, and the fit returns
     * that plane. A pure fn of terrain at the node and the leg's own first 10 m, so both spellings and every window agree.
     */
    _v2ApronGrade(pts, clArc, atStart) {
        const n = pts.length, N = atStart ? pts[0] : pts[n - 1]
        let i = atStart ? 1 : n - 2
        while (atStart ? (i < n - 1 && clArc[i] < APRON_M) : (i > 0 && clArc[n - 1] - clArc[i] < APRON_M)) i += atStart ? 1 : -1
        const dx = pts[i].x - N.x, dz = pts[i].z - N.z, l = Math.hypot(dx, dz) || 1
        const D = APRON_M, maxG = this._params.roadJunctionPadMaxGrade
        let gx = (this._coarseH(N.x + D, N.z) - this._coarseH(N.x - D, N.z)) / (2 * D)
        let gz = (this._coarseH(N.x, N.z + D) - this._coarseH(N.x, N.z - D)) / (2 * D)
        const m = Math.hypot(gx, gz), k = m > maxG ? (maxG > 0 ? maxG / m : 0) : 1
        const away = (gx * dx + gz * dz) * k / l
        return atStart ? away : -away
    }

    /**
     * FEAT-68 (v2): solve the vertical profile for a sampled run IN PLACE — priced == built.
     * Stations every ~10 m over the run's arc (profile detail below that is noise), ground from
     * the world-fixed coarse sampler, ENDPOINTS PINNED to terrain height at the run's ends (the
     * day-one junction node height rule — two runs sharing a node agree by construction). The
     * solved y lerps onto the 4 m samples. Returns FEAT-40-shaped spans [{s0,s1}] covering bore
     * and (crude for now) bridge stretches, or null. On an infeasible solve (a cost-model bug by
     * definition — the vocabulary can always buy its way through) the run keeps terrain-following
     * y as the mark-and-ship fallback and _v2Infeasible counts it.
     */
    _v2GradePts(pts, clArc, opts = {}) {
        const n = pts.length
        const L = clArc[n - 1]
        if (!(L > 1e-6) || n < 2) return null
        const nSt = Math.max(2, Math.round(L / 10))
        const st = { s: new Array(nSt + 1), ground: new Array(nSt + 1) }
        let j = 1
        for (let i = 0; i <= nSt; i++) {
            const t = L * i / nSt
            while (j < n - 1 && clArc[j] < t) j++
            const u = (t - clArc[j - 1]) / Math.max(1e-9, clArc[j] - clArc[j - 1])
            const x = pts[j - 1].x + (pts[j].x - pts[j - 1].x) * u
            const z = pts[j - 1].z + (pts[j].z - pts[j - 1].z) * u
            st.s[i] = t
            st.ground[i] = this._coarseH(x, z)
        }
        // BUG-53 trim: a spliced run's outer segment re-solves with its inner end pinned to the
        // WINNER's solved height at the fork, so the two branches leave from the same real deck.
        const yA = opts.yA ?? this._v2NodeHeight(pts[0].x, pts[0].z)
        const yB = opts.yB ?? this._v2NodeHeight(pts[n - 1].x, pts[n - 1].z)
        const C = this._v2Costs()
        this._v2Rung = this._v2Rung || [0, 0, 0, 0]
        // BUG-58: a bore shorter than MIN_BORE_M is dropped as noise below (spans), which ships its
        // stations as an OPEN CUT deeper than cutMax — a state the price list calls unbuildable
        // (measured: 30.8 m for 10 m over a knife-edge ridge, seed 11 (2098,-945)). So a solve that
        // leaves such a stub is re-solved with BORE forbidden at its stations: the deck must stay within
        // cutMax of the ground there (a crest over the ridge), priced == built. Up to three rounds (a
        // re-solve can move a stub); if the forbidding is infeasible the original solve stands.
        // FEAT-326 PROTOTYPE: a story piece's end grades (addStoryRun). BUG-326 (DEC-688): else an APRON end (opts.apron, a
        // ≥ 3-way junction, _v2ApronEnds) holds its first station on the junction deck's grade (_v2ApronGrade), so the
        // ladder below picks a gentler line or the next rung instead of leaving the deck's recovery an unclimbable gap.
        let pin = opts.gA != null || opts.gB != null ? { gA: opts.gA, gB: opts.gB, pinM: opts.pinM } : null
        const apron = !pin && opts.apron ? { gA: opts.apron[0] ? this._v2ApronGrade(pts, clArc, true) : null,
            gB: opts.apron[1] ? this._v2ApronGrade(pts, clArc, false) : null, pinM: APRON_M } : null
        if (apron) pin = apron
        const solve = (o) => {
            if (pin) o = { ...o, ...pin }
            let p = profileSolve(st, yA, yB, o)
            let mask = null
            for (let round = 0; p && round < 3; round++) {
                const stubs = p.segs.filter((sg) => sg.cls === CLS.BORE && sg.len < MIN_BORE_M)
                if (!stubs.length) break
                mask ??= new Uint8Array(st.s.length)
                for (let i = 1; i < st.s.length - 1; i++) if (stubs.some((sg) => st.s[i] >= sg.s0 - 1e-6 && st.s[i] <= sg.s1 + 1e-6)) mask[i] = 1
                const q = profileSolve(st, yA, yB, { ...o, noBoreAt: mask })
                if (!q) break
                p = q
                this._v2StubResolved = (this._v2StubResolved || 0) + 1
            }
            return p
        }
        const ladder = () => {
            let prof = solve({ costs: C })
            if (prof) this._v2Rung[0]++
            // Rung 1 (quantization pinch): thin-margin descents die at yStep 0.5 (grade quanta 5%) but
            // solve at 0.25 — the measured M0 failure class. Only failures pay the finer, slower solve.
            if (!prof) { prof = solve({ yStep: 0.25, costs: C }); if (prof) this._v2Rung[1]++ }
            // Rung 3: grant a SMALL relief above the vocabulary cap — the cap is a design comfort, the
            // gMaxRoad + gradeTol ceiling is the contract, and a road shipped here is steep but legal.
            //
            // The relief is RELATIVE to the live cap and never exceeds the ceiling. It used to be the
            // literal 0.38 (as the ceiling itself was until BUG-56 C), which silently overrode the
            // setting: with Max Road Grade dialed to 20%, the
            // handful of edges that could not solve at 20% shipped at 38% — nearly double the request —
            // which is exactly why the knob "seemed to have very little influence" (owner 2026-08-20).
            // Measured at cap 0.20 on seed 20: 54 edges solved at the cap, 2 fell here and produced the
            // 38% maximum. Honoring the cap instead means those 2 edges may MARK, which is the designed
            // answer — a mark says the terrain cannot meet the request, which is true information.
            const ceiling = C.gMaxRoad + (C.gradeTol ?? 0.14)
            const reliefCap = Math.min(ceiling, C.gMaxRoad + 0.03)
            if (!prof) { prof = solve({ yStep: 0.25, costs: { ...C, gMaxRoad: reliefCap } }); if (prof) this._v2Rung[2]++ }
            // Rung 4 (the CEILING rung): if even the relieved cap fails, ship the steepest road the
            // CONTRACT allows rather than fall through to the terrain-follow. Condemnation is for "no
            // legal road exists here", not for "your design cap was ambitious" — and the drape below is
            // a genuinely bad road (measured: a marked run at a 20% cap terrain-follows to 106%, where
            // a solved 38% road existed the whole time). BUG-56 C: the ceiling is gMaxRoad + gradeTol,
            // so it tracks the knob; it is the STRICT limit, and past it workstream C re-routes.
            if (!prof && reliefCap < ceiling) { prof = solve({ yStep: 0.25, costs: { ...C, gMaxRoad: ceiling } }); if (prof) this._v2Rung[3]++ }
            return prof
        }
        let prof = ladder()
        // BUG-326: no legal profile holds the apron. _v2ApronMiss tells the callers that own the re-route rungs
        // (_registerRun, _v2SampleEdge) to try a gentler corridor; failing that the run ships its old unpinned solve and
        // DEC-409's recovery ladder handles the deck, as before. Never a drape for an apron alone.
        if (!prof && apron) { this._v2ApronMiss = (this._v2ApronMiss || 0) + 1; pin = null; prof = ladder() }
        if (!prof) {
            // Mark-and-ship fallback: terrain-follow y, but BLEND the ends onto the shared node
            // heights over 60 m so a marked run still meets its solved neighbors (node agreement
            // is by construction everywhere else; a mark must not re-open v1's node disease).
            this._v2Infeasible = (this._v2Infeasible || 0) + 1
            const W = Math.min(60, L / 3)
            for (let i = 0; i < n; i++) {
                const dA = Math.max(0, 1 - clArc[i] / W)
                const dB = Math.max(0, 1 - (L - clArc[i]) / W)
                pts[i].y += dA * (yA - this._coarseH(pts[0].x, pts[0].z))
                          + dB * (yB - this._coarseH(pts[n - 1].x, pts[n - 1].z))
            }
            return null
        }
        // Vertical dequantize: the DP's elevation grid makes grade come in 5% quanta, so a gentle
        // steady grade would ship as a 0%/±5% staircase — micro-crests the suspension feels. This
        // low-passes them out, pins the endpoints, preserves every span, and re-prices.
        // FEAT-326 PROTOTYPE: a story piece's pinned stations (opts.gA / gB within pinM of an end) ride the end's grade line
        // exactly, and neither pass below moves them: the sag or crest into the piece's own profile starts past them.
        let fixed = null
        if (pin && pin.pinM > 0 && (pin.gA != null || pin.gB != null)) {
            const s0 = st.s[0], s1 = st.s[nSt]
            const lineA = (i) => pin.gA != null && st.s[i] - s0 <= pin.pinM ? yA + pin.gA * (st.s[i] - s0) : null
            const lineB = (i) => pin.gB != null && s1 - st.s[i] <= pin.pinM ? yB - pin.gB * (s1 - st.s[i]) : null
            fixed = (i) => lineA(i) != null || lineB(i) != null
            const y = prof.y.slice()
            for (let i = 1; i < nSt; i++) y[i] = lineA(i) ?? lineB(i) ?? y[i]
            prof = priceProfile(st, y, C) ?? prof
        }
        prof = dequantizeProfile(st, prof, C, fixed)
        // FEAT-81: crest/sag rounding at the design speed the corners here allow (owner ruling
        // 2026-09-08 — replaces "crest airtime is a FEATURE"). Curvature per station from the
        // routed XZ polyline (the same 3-point estimate par prices with).
        if (C.crestHold > 0) {
            const cl = _pointSampler(pts, clArc)
            const kappa = new Float64Array(nSt + 1)
            for (let i = 0; i <= nSt; i++) kappa[i] = Math.abs(cl.curvatureAt(st.s[i]))
            prof = roundCrests(st, prof, C, stationSpeeds(st, kappa), fixed)
        }
        let k = 1
        for (let i = 0; i < n; i++) {
            const t = clArc[i]
            while (k < nSt && st.s[k] < t) k++
            const u = (t - st.s[k - 1]) / Math.max(1e-9, st.s[k] - st.s[k - 1])
            pts[i].y = prof.y[k - 1] + (prof.y[k] - prof.y[k - 1]) * u
        }
        // ROUND THE STATION CORNERS. The solved profile is defined at ~10 m stations and lerped onto
        // the 4 m polyline, so grade is CONSTANT within a station and changes instantaneously at each
        // one — a corner every 10 m. Even with a perfectly smooth station-grade series that reads as
        // a periodic tick through the suspension (infinite vertical curvature at each corner, however
        // small the grade step). A short low-pass over the shipped samples turns each corner into a
        // vertical curve. Endpoints stay pinned (node heights are a boundary condition) and the
        // window is deliberately ~2 stations: long enough to round a corner, far too short to touch
        // a real crest, which spans many stations.
        //
        // UNBOUNDED, everywhere. A ±0.25 m bound on the displacement bit as a TRANSLATION, not a rounding:
        // at a big station corner every sample in the window wanted more than the bound, all saturated,
        // and the corner shipped lifted but still sharp. BUG-90 (dip 2, seed 2840746967 −169,−625:
        // −22 % → +1.4 %, R 17 m, bottomed) removed it on open road; BUG-216 (seed 660454599 (461, 976):
        // a bore floor's 0 % → 10 % corner shipped at 7.3 %/m, R 14 m, bottomed a new truck at 60 km/h)
        // removed the near-bore remnant. What the bound was kept for there holds by construction:
        //   • spans and portals: the bore/cut/fill CLASS lives on the solved stations (prof.cls, prof.segs,
        //     extendBorePortals below); this pass writes only the 4 m samples, so it cannot move a span.
        //   • the grade caps: a [¼ ½ ¼] pass makes every new segment grade a convex mix of its neighbors'
        //     (pinned ends included), so no grade exceeds the steepest station grade within the window
        //     (~2 stations). Near a portal that window reaches the open approach — the portal is a
        //     transition, not a line (road-tunnel.mjs) — but never past the steepest grade there. The
        //     bound broke this: clipping put corners back with overshoot (spot A: 15.5 % on a 10 % climb).
        //   • tube, lining, collider, containment, the portal cut: all read this deck (runProfile), so
        //     they move with it — MESH == PHYSICS in the bore by construction.
        // Its one real effect is the deck's departure from the priced stations: ≤ ~0.4 m at a big corner
        // (BUG-90 census p99 0.15 m), inside the slack every cover check already carries.
        const wSm = this._params.roadV2.vSmoothM
        if (wSm > 0 && n > 4) {
            const last = n - 1
            const dsPoly = L / last
            const passes = Math.max(1, Math.min(24, Math.round(2 * Math.pow(Math.min(wSm, 2.5 * (L / nSt)) / (2 * dsPoly), 2))))
            const cur = Float64Array.from(pts, (q) => q.y), nxt = Float64Array.from(cur)
            for (let p2 = 0; p2 < passes; p2++) {
                for (let i = 1; i < last; i++) nxt[i] = 0.25 * cur[i - 1] + 0.5 * cur[i] + 0.25 * cur[i + 1]
                for (let i = 1; i < last; i++) cur[i] = nxt[i]
            }
            for (let i = 1; i < last; i++) pts[i].y = cur[i]
        }
        // Portal placement: slide each bore's portals out to the cheapest buildable spot (the deck
        // is untouched — only which stations are bored changes). Last, because it breaks the
        // class-from-depth rule every pass above relies on (see extendBorePortals).
        // The end guard is the junction reach _clipTunnelSpansAtCrossings clears (blend + 10 m).
        prof = extendBorePortals(st, prof, C, this._params.tunnelBoreRadius,
            this._params.roadJunctionBlendLength + 10, MIN_BORE_M)
        const spans = []
        for (const sg of prof.segs) {
            if (sg.cls === CLS.BORE && sg.len >= MIN_BORE_M) spans.push({ s0: sg.s0, s1: sg.s1 })
        }
        return spans.length ? spans : null
    }


    // FEAT-40: remove bore coverage around AT_GRADE crossings (see call site in _streamNetwork).
    // Window-invariant: pure function of _network tunnelSpans (per-edge) + _crossingsByRun (RUNKEY-
    // SET-INVARIANT within loaded tiles). Splits spans around each crossing ± the junction blend
    // reach; sub-spans shorter than 12 m are dropped (a bore that short reads as noise).
    _clipTunnelSpansAtCrossings() {
        if (!this._crossingsByRun || !this._network) return
        const R = this._params.roadJunctionBlendLength + 10
        for (const [runKey, xs] of this._crossingsByRun) {
            const e = this._network.get(runKey)
            if (!e || !e.tunnelSpans) continue
            let spans = e.tunnelSpans
            for (const x of xs) {
                const out = []
                for (const s of spans) {
                    if (x.arc - R >= s.s1 || x.arc + R <= s.s0) { out.push(s); continue }
                    if (x.arc - R - s.s0 >= 12) out.push({ s0: s.s0, s1: x.arc - R })
                    if (s.s1 - (x.arc + R) >= 12) out.push({ s0: x.arc + R, s1: s.s1 })
                }
                spans = out
            }
            e.tunnelSpans = spans.length ? spans : null
        }
    }

    // BUG-147: a leg that leaves an UNDERGROUND junction in the open. A T promoted into its trunk's bore (pass 1 of
    // the T slide: no open-air fork, and a T always beats no T) leaves a node where the trunk bores both ways, and the
    // side road's trench there can sit right at cutMax, which its profile classes CUT. That lane then runs into the
    // trunk's closed lining — drawn and collider both — 3–9 m out (seed 4076238903 at (1734, −1393): 25.0 m deep).
    // Bore such a leg from the node until it is clear of every sibling's tube AND shallower than a portal's stop
    // depth. The node is then a shared bore (BUG-67): the linings drop inside each other's tubes, and the leg gets
    // a real mouth out in the open. Degree ≥ 3 only: at degree 2 a bore ending at the node is the road's own portal.
    // Spans only — the deck is untouched. Same inputs as siblingTubeTest (the legs of one node), so window-invariant
    // on the same terms; runs before the crossing clip so an at-grade crossing still wins.
    _boreOpenLegsAtUndergroundNodes() {
        if (!this._network) return
        const R = this._params.tunnelBoreRadius, dStop = boreStopDepth(this._v2Costs(), R)
        const byNode = new Map()
        for (const [k, e] of this._network) {
            if (!e.points?.length || !e.polyCum) continue
            const L = e.polyCum[e.polyCum.length - 1]
            for (const [c, atStart] of [[e.cellA, true], [e.cellB, false]]) {
                if (!c) continue
                const n = c.join(','); if (!byNode.has(n)) byNode.set(n, [])
                byNode.get(n).push({ k, e, L, atStart, bored: (e.tunnelSpans || []).some((sp) => atStart ? sp.s0 <= 1 : sp.s1 >= L - 1) })
            }
        }
        // BUG-331: a bore that opens just out from a ≥ 3-way node, beside a sibling leg still in the open, stood its
        // tube and collar over that sibling's lane (4076238903 at (1745, −1399): a side road's mouth 9.9 m from an
        // acute T, 43° off the trunk, its lining 1.96 m over the trunk's deck). Its mouth moves out along its own leg
        // until the collar (road-mesh.js ROUT = R + 2.6) clears every open sibling's lane; a bore left under MIN_BORE_M
        // is dropped. Spans only, the deck is untouched; the same per-node inputs as the rest of this pass.
        const CLEAR = R + 2.6 + this._params.roadHalfWidth, REACH = 40
        const inOwnBore = (e, s) => (e.tunnelSpans || []).some((sp) => s >= sp.s0 && s <= sp.s1)
        for (const legs of byNode.values()) {
            if (legs.length < 3) continue
            for (const leg of legs) {
                const { k, e, L, atStart } = leg
                const spans = e.tunnelSpans || []
                const sp = atStart ? spans.filter((o) => o.s0 > 1).sort((a, b) => a.s0 - b.s0)[0]
                    : spans.filter((o) => o.s1 < L - 1).sort((a, b) => b.s1 - a.s1)[0]
                if (!sp || (atStart ? sp.s0 : L - sp.s1) >= REACH) continue
                const hits = (s) => {
                    const p = this.runPointAt(k, s)
                    return p && legs.some((o) => {
                        if (o === leg) return false
                        const h = _nearestOnPolyXZ(p.x, p.z, o.e.points, o.e.polyCum)
                        return h && h.d < CLEAR && !inOwnBore(o.e, h.cum)
                    })
                }
                let s = atStart ? sp.s0 : sp.s1
                while ((atStart ? s < sp.s1 : s > sp.s0) && hits(s)) s += atStart ? 1 : -1
                if (atStart) sp.s0 = s; else sp.s1 = s
                if (sp.s1 - sp.s0 < MIN_BORE_M) { const rest = spans.filter((o) => o !== sp); e.tunnelSpans = rest.length ? rest : null }
            }
        }
        for (const legs of byNode.values()) {
            if (legs.length < 3) continue
            const tubes = legs.filter((l) => l.bored)
            if (!tubes.length) continue
            const want = new Map()
            for (const leg of legs) {
                if (leg.bored) continue
                const { k, L, atStart } = leg
                const inTube = (x, z) => tubes.some((t) => {
                    const h = _nearestOnPolyXZ(x, z, t.e.points, t.e.polyCum)
                    return h && h.d < R && (t.e.tunnelSpans || []).some((sp) => h.cum >= sp.s0 && h.cum <= sp.s1)
                })
                let d = 0
                for (; d < L / 2; d += 1) {
                    const s = atStart ? d : L - d, p = this.runPointAt(k, s)
                    if (!p) break
                    if (!inTube(p.x, p.z) && this._coarseH(p.x, p.z) - this.runProfile(s, k).gradeY < dStop) break
                }
                if (d >= 1) want.set(leg, d)
            }
            // BUG-262 (DEC-495: an underground junction sits at least "10m" from a portal): where every leg now leaves
            // the node in a bore, each bore opens its mouth no nearer than UG_PORTAL_M along the leg. The junction keeps
            // its place in the hill and the portal moves out into the open (2143977503 at (2994, 508): a T promoted 8.3 m
            // inside its trunk's bore, the slice leaving an 8.3 m bore; 94567479: 9.9 m). Spans only, as above.
            const ug = legs.every((l) => l.bored || want.has(l))
            for (const leg of legs) {
                const { e, L, atStart } = leg
                let d = want.get(leg) ?? 0
                if (ug) {
                    const own = (e.tunnelSpans || []).find((sp) => atStart ? sp.s0 <= 1 : sp.s1 >= L - 1)
                    const have = own ? (atStart ? own.s1 : L - own.s0) : 0
                    if (have < UG_PORTAL_M) d = Math.max(d, Math.min(UG_PORTAL_M, L / 2))
                }
                if (d < 1) continue
                const sp = atStart ? { s0: 0, s1: d } : { s0: L - d, s1: L }
                // a bore already further out within MIN_BORE_M joins it, rather than leave a stub of trench between
                const out = []
                for (const o of e.tunnelSpans || []) {
                    if (o.s0 <= sp.s1 + MIN_BORE_M && o.s1 >= sp.s0 - MIN_BORE_M) { sp.s0 = Math.min(sp.s0, o.s0); sp.s1 = Math.max(sp.s1, o.s1) }
                    else out.push(o)
                }
                out.push(sp); out.sort((a, b) => a.s0 - b.s0)
                e.tunnelSpans = out
            }
        }
    }

    // Node-in-band test by WORLD extent of the macro band [mx0..mx1]×[mz0..mz1] (site ids live on
    // a different grid than the macro band).
    _nodeInBand(mx0, mx1, mz0, mz1) {
        const wx0 = mx0 * PROTO_ANCHOR_SPACING, wx1 = (mx1 + 1) * PROTO_ANCHOR_SPACING
        const wz0 = mz0 * PROTO_ANCHOR_SPACING, wz1 = (mz1 + 1) * PROTO_ANCHOR_SPACING
        return (c) => { const p = this._nodePos(c); return p.x >= wx0 && p.x < wx1 && p.z >= wz0 && p.z < wz1 }
    }

    // BUG-341: the edges a window registers, as a Set of 'kA|kB' (both orders). An edge belongs to the window when a node
    // of it is in the box OR its ROAD enters the box. The node test alone dropped a road whose two sites sit outside while
    // the road between them runs through the middle: a route leaves its chord by up to ~560 m (1677 routes, 6 seeds), more
    // than the box's reach past the disc. Seed 2251607914: sites at z −101 and −275, the road at z 349, 4 m from the window
    // center — driving down it moved the box off its sites and the road went from under the truck.
    // A road that ends on another at a T also brings that TRUNK, wherever it lies: with no trunk the T is declined and the
    // side road goes back to its site, a different line and a different grade (9 cm, 131 m from the truck, seed 3310045521).
    // Read on the PASS-1 lines and plans (pure per edge), and frozen per (rev, box), because once the settle pass has
    // frozen its deletes the same calls would answer with pass-2 pins. Pure fn of the box, so D-16 stands.
    _v2WindowEdges(g, drop, mx0, mx1, mz0, mz1) {
        const sig = `${mx0}:${mx1}:${mz0}:${mz1}`
        if (this._v2WindowMemo?.rev !== this._networkRev) this._v2WindowMemo = { rev: this._networkRev, map: new Map() }
        const hit = this._v2WindowMemo.map.get(sig)
        if (hit) return hit
        const edges = this._v2BandEdges(g, drop, mx0, mx1, mz0, mz1)
        const out = new Set()
        const add = (c1, c2) => { const a = g.key(c1), b = g.key(c2); out.add(a + '|' + b); out.add(b + '|' + a) }
        for (const [c1, c2] of edges) add(c1, c2)
        if (this._proto.radius <= ROAD_REACH_MAX_R) {
            for (const [c1, c2] of edges) {   // grows as it goes: a trunk may itself end on another
                for (const { winner: [w1, w2] } of this._v2MergeFor(g, drop, c1, c2, true) || []) {
                    if (out.has(g.key(w1) + '|' + g.key(w2))) continue
                    add(w1, w2); edges.push([w1, w2])
                }
            }
        }
        this._v2WindowMemo.map.set(sig, out)
        return out
    }

    // The undropped edges with a node in the box, or a road that enters it.
    _v2BandEdges(g, drop, mx0, mx1, mz0, mz1) {
        const inBand = this._nodeInBand(mx0, mx1, mz0, mz1)
        const out = g.edges.filter(([c1, c2]) => !drop.has(g.key(c1) + '|' + g.key(c2)) && (inBand(c1) || inBand(c2)))
        for (const [c1, c2] of this._v2ReachCandidates(g, drop, mx0, mx1, mz0, mz1)) {
            const S = this._v2RunSample1(g, drop, c1, c2)
            if (S && this._entersBand(S.pts, mx0, mx1, mz0, mz1)) out.push([c1, c2])
        }
        return out
    }

    // The edges with no node in the box whose road could still reach it. The router searches within max(800 m, chord) of
    // the two sites' box (_v2EdgeSpec's margin), so nothing outside that can.
    // Only for a window that MOVES (free roam's, 576 m at most): the 2800 m story region is built once and frozen, no road
    // inside its 2500 m wall was missed on 12 seeds, and leaving it alone keeps every story world byte-identical.
    _v2ReachCandidates(g, drop, mx0, mx1, mz0, mz1) {
        if (this._proto.radius > ROAD_REACH_MAX_R) return []
        const inBand = this._nodeInBand(mx0, mx1, mz0, mz1)
        const _mband2 = this._params.roadMergeBand ** 2
        return g.edges.filter(([c1, c2]) => {
            if (drop.has(g.key(c1) + '|' + g.key(c2)) || inBand(c1) || inBand(c2)) return false
            const A = this._nodePos(c1), B = this._nodePos(c2)
            const d2 = (A.x - B.x) ** 2 + (A.z - B.z) ** 2
            return d2 > _mband2 && this._entersBand([A, B], mx0, mx1, mz0, mz1, Math.max(800, Math.sqrt(d2)))
        })
    }

    // Does the bounding box (pad > 0) or any vertex (pad 0) of `pts` touch the macro band's world box?
    _entersBand(pts, mx0, mx1, mz0, mz1, pad = 0) {
        const wx0 = mx0 * PROTO_ANCHOR_SPACING, wx1 = (mx1 + 1) * PROTO_ANCHOR_SPACING
        const wz0 = mz0 * PROTO_ANCHOR_SPACING, wz1 = (mz1 + 1) * PROTO_ANCHOR_SPACING
        if (!pad) return pts.some((p) => p.x >= wx0 && p.x < wx1 && p.z >= wz0 && p.z < wz1)
        const b = _xzBox(pts)
        return b.minx - pad < wx1 && b.maxx + pad >= wx0 && b.minz - pad < wz1 && b.maxz + pad >= wz0
    }

    // The settle set: every undropped edge incident to a node of an in-band edge, minus merge-band
    // stubs (≤ roadMergeBand chord). ONE selection for the build (_v2SettleDeletions) and the
    // pre-warm (_warmPlanJobs), so the warm can never miss a route the settle pass demands.
    _v2SettleEdges(g, drop, mx0, mx1, mz0, mz1) {
        const inWindow = this._v2WindowEdges(g, drop, mx0, mx1, mz0, mz1)
        return this._v2IncidentEdges(g, drop, g.edges.filter(([c1, c2]) => inWindow.has(g.key(c1) + '|' + g.key(c2))))
    }

    _v2IncidentEdges(g, drop, edges) {
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        const coreNodes = new Set()
        for (const [c1, c2] of edges) { coreNodes.add(g.key(c1)); coreNodes.add(g.key(c2)) }
        const out = []
        for (const [c1, c2] of g.edges) {
            if (drop.has(g.key(c1) + '|' + g.key(c2))) continue
            if (!coreNodes.has(g.key(c1)) && !coreNodes.has(g.key(c2))) continue
            const A = this._nodePos(c1), B = this._nodePos(c2)
            { const ex = A.x - B.x, ez = A.z - B.z; if (ex * ex + ez * ez <= _mband2) continue }
            out.push([c1, c2])
        }
        return out
    }

    // ── R4: the SETTLE pass ──────────────────────────────────────────────────────────────────
    // Evaluate the delete rung for every non-dropped, non-degenerate edge of the band graph (not
    // just the in-band registration set: a node's built degree needs a verdict for EVERY incident
    // edge, or pins would depend on which window asked — the BUG-25 variance class). Then freeze:
    //   del  — every deleted pair as 'kA|kB' both orders (g.key spellings, same as adj)
    //   flip — nodes whose PIN CLASS changed (2 = through pin, 3+ = chord pin, else none);
    //          only these force plan pass 2, and only their edges take the '#b' route namespace.
    // Returns whether any node flipped. Pure fn of (graph, drop, terrain) → window-invariant to
    // the same degree the delete rung itself is.
    _v2SettleDeletions(g, drop, wide, mx0, mx1, mz0, mz1) {
        // PERF (2026-09-01): settle ONLY the verdicts this window can consume — the in-band edges
        // registration will delete-check anyway, plus every edge incident to one of their endpoint
        // nodes (a margin edge's deletion changes that node's BUILT degree, hence the in-band
        // edge's pin). Settling the whole band graph routed 298 edges where registration needs
        // ~104 and owned 7.7 s of a 9.3 s build. Verdicts are pure fns of pass-1 routes, so any
        // window that consumes a node's pins evaluates the identical incident set — the same
        // 1-ring invariance argument the pins themselves ride on.
        for (const [c1, c2] of this._v2SettleEdges(g, drop, mx0, mx1, mz0, mz1)) this._v2DeleteFor(g, drop, wide, c1, c2)
        const del = new Set()
        for (const rec of (this._v2Deleted?.values() ?? [])) {
            const [, kA, kB] = rec.key.split(':')
            del.add(kA + '|' + kB); del.add(kB + '|' + kA)
        }
        const flip = new Set()
        const pinClass = (d) => (d === 2 ? 2 : d >= 3 ? 3 : 0)
        const touched = new Set()
        for (const pr of del) touched.add(pr.split('|')[0])
        for (const nk of touched) {
            const nbrs = g.adj.get(nk)
            if (!nbrs) continue
            let d0 = 0, d1 = 0
            for (const o of nbrs) {
                if (drop.has(nk + '|' + o)) continue
                d0++
                if (!del.has(nk + '|' + o)) d1++
            }
            if (pinClass(d0) !== pinClass(d1)) flip.add(nk)
        }
        this._v2DelFrozen = { rev: this._networkRev, del, flip }
        return flip.size > 0
    }

    // ── FEAT-76: WYE → T PROMOTION ─────────────────────────────────────────────────────────────
    // Two roads that share a corridor part company at a fork. The wye built that fork as a
    // one-sided taper band: the side road ceded its first stretch to the through road, then peeled
    // off through a band whose start tangent was FORCED to the through road's heading. That forcing
    // is what made it a wye — smooth as a fork in one direction of travel, an ambiguous merge in the
    // other — and it is what made the bands tight (median corner 23.3 m against open road's 1st
    // percentile of 24.8 m).
    //
    // A T is symmetric. It drives the same from all three approaches, it needs no band, no gore and
    // no ownership bookkeeping, and it is a shape the junction pad machinery already builds because
    // it is just a degree-3 node. So: SPLIT the trunk at the fork point P, start the side road AT P
    // on its OWN heading, and let the pad dress the corner.
    //
    //   BEFORE (wye)                          AFTER (T)
    //     N ==================\___ B            N =========P=========== A
    //       ==================                            \___ B
    //
    // THE ROUTING DOES NOT CHANGE. This runs in the ASSEMBLY layer, after every route is settled:
    // `g`, `g.adj`, the drop set, the frozen deletes and every departure pin are byte-identical to
    // what they were before this ticket. `A–P` and `P–A` are exact SLICES of the trunk's registered
    // geometry (Centerline.slice cuts constant-curvature primitives exactly, so a slice is still
    // ordinary road with an ordinary analytic centerline), and the side road keeps the geometry it
    // already had past the fork. Nothing re-solves that could feed back into a pin, so the
    // pins → routes → degree → pins cycle never closes. (Full argument:
    // .planning/research/T-PROMOTION-FIXPOINT.md.)
    //
    // What DOES re-solve is the side road's own vertical profile, because its start is now pinned to
    // the trunk's deck at P instead of to a node height at N. That is one run's profile, downstream
    // of everything, and it cannot move a road in plan.
    _v2PromoteTs(g, drop, promos) {
        this._promoteStats = { done: 0, declined: 0 }
        if (!promos || !promos.length) return
        // A run key can be replaced (the side road re-keys onto P) or split in two (a trunk with a
        // fork on it), and a trunk can carry more than one fork — so every lookup goes through the
        // live-pieces table rather than the key the plan layer named.
        const pieces = new Map()
        for (const pr of promos) {
            const ok = this._v2PromoteOne(g, drop, pr, pieces)
            if (ok) this._promoteStats.done++
            else this._promoteStats.declined++
        }
    }

    _v2PromoteOne(g, drop, pr, pieces) {
        const decline = (why) => { this._v2MergeSkipped('promote', `${pr.sideKey} ${why}`); return false }
        if (pr.spec.midSpan) return this._v2PromoteMidSpan(g, drop, pr, pieces)
        const MINREG = 30
        const wCells = [g.key(pr.spec.winner[0]), g.key(pr.spec.winner[1])]
        // The side run, and the shared node: the one id both the side edge and the winner touch.
        //
        // BUG-61: the side road may already be in PIECES — another T used it as ITS trunk and
        // split it — and whether that third road is in the window at all is a band question. So
        // declining a split side run ("side run already promoted") made this T's existence
        // window-dependent: mission-network's drop point sat between two Ts in the mission band
        // and beside one in the play band, because the play band also held the road that split
        // the side run first. The end that meets the shared node is still this promotion's run
        // whatever happened further along it: take the piece that touches the trunk. No piece
        // touching it means this END was already promoted, which is the one honest decline.
        let sideKey = null, side = null, nKey = null
        for (const k of (pieces.get(pr.sideKey) || [pr.sideKey])) {
            const e = this._network.get(k)
            if (!e || !e.points || e.points.length < 4 || !e.centerline?.slice) continue
            const a = g.key(e.cellA), b = g.key(e.cellB)
            const n = wCells.includes(a) ? a : (wCells.includes(b) ? b : null)
            if (!n) continue
            sideKey = k; side = e; nKey = n; break
        }
        if (!side) return decline('no side piece meets the trunk')
        const nAtStart = g.key(side.cellA) === nKey
        const sideL = side.polyCum[side.polyCum.length - 1]
        const wk0 = `g:${wCells[0]}:${wCells[1]}`
        const Rmin = this._params.roadMinTurnRadius
        const ladder = [4 * Rmin, 3 * Rmin, 2 * Rmin, Rmin]
        // The far end of the side run: a site node (ordinary pin) or, on a split piece, another T's
        // vertex — whose deck the departure must land on (see _v2BuildDeparture).
        const farCell = nAtStart ? side.cellB : side.cellA
        const farY = _isPromotedId(farCell) ? this._promoted.get(g.key(farCell))?.pos.y : undefined
        // Everything a commit needs, for a fork at world XZ (fx,fz): the live trunk piece under it,
        // the trunk VERTEX P (the split is exact and the synthetic id names a point that EXISTS in
        // the geometry rather than one interpolated onto it), and the side road's own vertex abreast
        // of P. null, with a reason, when the fork cannot be built on the pieces as they stand.
        const ctxAt = (fx, fz) => {
            let T = null, tKey = null, tHit = null
            for (const k of (pieces.get(wk0) || [wk0])) {
                const e = this._network.get(k)
                if (!e || !e.points || e.points.length < 4 || !e.centerline?.slice) continue
                const h = _nearestOnPolyXZ(fx, fz, e.points, e.polyCum)
                if (h && (!tHit || h.d < tHit.d)) { T = e; tKey = k; tHit = h }
            }
            if (!T || tHit.d > 4) return { why: 'the trunk rerouted out from under the plan' }
            const iP = _nearestVertexAtCum(T.polyCum, tHit.cum)
            const tL = T.polyCum[T.polyCum.length - 1]
            // Road must be left on BOTH sides of the fork. That is the whole spacing rule: the owner
            // ruled that a T beside another junction is legitimate road (BUG-61) — the 45 m guard
            // that once sat here only hid the id instability this ticket fixed.
            if (T.polyCum[iP] < MINREG || tL - T.polyCum[iP] < MINREG) return { why: 'no trunk left past the fork on this piece' }
            const P = T.points[iP]
            const pid = _promotedId(P.x, P.z), pKey = g.key(pid)
            if (this._promoted.has(pKey)) return { why: 'two forks on one vertex' }
            const lo = nAtStart ? 0 : sideL * 0.15, hi = nAtStart ? sideL * 0.85 : sideL
            const lHit = _nearestOnPolyXZ(P.x, P.z, side.points, side.polyCum, lo, hi)
            if (!lHit || lHit.d > this._v2ForkAbreastMax()) return { why: 'side road is not abreast of the fork' }
            const iL = _nearestVertexAtCum(side.polyCum, lHit.cum)
            const fromNode = nAtStart ? side.polyCum[iL] : sideL - side.polyCum[iL]
            if (fromNode < MINREG || sideL - fromNode < MINREG) return { why: 'no side road left past the fork' }
            const grade = _trunkGradeAt(T, iP)
            return { T, tKey, wk0, iP, P, pid, pKey, iL, side, sideKey, nAtStart, nKey, grade }
        }
        const ship = (c, built, why) => {
            // NOTHING CLEARED — SO SHIP THE BEST ONE ANYWAY. Owner ruling 2026-09-07: "the wye
            // geometry is generally a bad thing to have, we would prefer them to be Ts."
            //
            // This is not indulgence, it is what the measurement says. Declining a promotion does
            // NOT remove the deck step the test is objecting to — the two roads still run a road
            // width apart with the same profiles. It removes the JUNCTION and leaves the step. And
            // it is worse than that: promoting PINS the side road's start to the trunk's deck at P,
            // and that constraint is what was holding the two decks together. Measured over the
            // seven junctions this used to decline, the worst nearby deck step went the wrong way
            // in five of them — 5.04 m -> 13.20 m at seed 11 (-1754,-280), 2.81 -> 4.70 at seed 7
            // (-221,885) — because a declined side road solves its profile freely from its own node.
            //
            // So the test keeps its job, which is choosing the best fork and rung, and loses the one
            // it should never have had: refusing the whole junction on a defect that gets worse
            // without it. The residual is counted, not hidden, and it is junction-stitch's subject.
            if (why) this._v2MergeSkipped('promote-residual', `${pr.sideKey} shipped as the best available T — ${why}`)
            this._v2CommitPromotion(g, pieces, pr, { ...c, built })
            return true
        }
        // ── BUG-61: APPLY THE PLAN'S FORK. The probe already ran this very ranking on the pure
        // samples and recorded the vertex and rung that won; every window recorded the same one.
        // The registered polyline is that sample (same centerline, same solve — _registerRun and
        // _v2RunSample are the one sampler), so the vertex is here to be found on whichever piece
        // of the trunk carries it. Ranking again here is exactly what the ticket forbids.
        // Looked up by the GRAPH edge the plan judged (pr.sideKey spells its two graph nodes), not by
        // the piece's cells: a split side run's near cell is another T's vertex, which is no graph
        // edge, and the probe would answer "cannot judge" — sending the promotion to the registered
        // ranking, whose fork is exactly the window-dependent one BUG-61 removed (seed 6 (3069,994):
        // it landed 44 m from the node and left the next side road no trunk to fork on).
        const [sk0, sk1] = pr.sideKey.slice(2).split(':').map((k) => k.split(',').map(Number))
        const plan = this._v2PromotableFor(g, drop, pr.spec, sk0, sk1)
        const fork = plan && plan.fork ? plan.fork : null
        if (fork) {
            const c = ctxAt(fork.x, fork.z)
            if (c.T && Math.hypot(c.P.x - fork.x, c.P.z - fork.z) < 0.5) {
                // The planned rung first; the rest of the ladder only if this piece will not take it.
                const r0 = Math.max(0, ladder.indexOf(fork.RB))
                for (let r = r0; r < ladder.length; r++) {
                    const built = this._v2BuildDeparture(side, c.iL, nAtStart, c.P, ladder[r], farY)
                    if (!built) continue
                    return ship(c, built, this._v2DepartureAccepts(built, c.T, c.P, c.grade))
                }
            }
            // A rerouted trunk or side road (BUG-56 C's never-drape rung re-plans the corridor)
            // carries a different polyline from the sample the plan judged, so the vertex is not
            // there. Rare, counted, and the reroute verdict is itself per-edge pure — so the
            // ranking below is still the same in every window that built the same reroute.
            this._v2MergeSkipped('promote-replan', `${pr.sideKey} ${c.T ? 'plan fork is not a vertex of the registered trunk' : c.why}`)
        }
        // ── Registered-geometry ranking: the fallback for a rerouted pair (and a plan with no
        // fork record). Same order as the probe: deck agreement, ladder gentlest first, first
        // clear wins, else best score.
        const vs = this._v2ForkCandidates(pr, side, nAtStart, sideL, wk0)
        if (!vs.length) return decline('no node-anchored variant')
        let best = null
        for (const v of vs) {
            const c = ctxAt(v.forkPt.x, v.forkPt.z)
            if (!c.T) continue
            for (const RB of ladder) {
                const built = this._v2BuildDeparture(side, c.iL, nAtStart, c.P, Math.max(RB, Rmin), farY)
                if (!built) continue
                const why = this._v2DepartureAccepts(built, c.T, c.P, c.grade)
                if (!why) return ship(c, built, null)
                if (!best || built._score < best.score) best = { score: built._score, c, built, why }
            }
        }
        if (best) return ship(best.c, best.built, best.why)
        return decline('no variant promoted')
    }

    /**
     * A MID-SPAN pair — two roads that part at their shared node, go their own way, and come back
     * together further out — promotes to TWO Ts, and the road between them is the through road.
     *
     *   BEFORE (mid-span wye)              AFTER (two Ts)
     *     ----\________/----                 ----\        /----
     *     ================                   ======P1====P2======
     *
     * The side road is CUT: it exists up to P1, does not exist over the shared middle (that ground
     * is one road, the trunk), and resumes at P2. Both its original endpoints survive, so nothing
     * is added to _promotedAway and no node loses a leg — connectivity is untouched, and the two
     * halves reach each other along the trunk, which is what the geometry was already saying.
     *
     * Mechanically it is the node-anchored graft applied twice with no new machinery: one call each
     * for the piece before P1 and the piece after P2. Both must build and both must pass, or
     * neither is applied — half a mid-span promotion would leave the middle overlapping, which is
     * the defect this is meant to remove.
     */
    _v2PromoteMidSpan(g, drop, pr, pieces) {
        const decline = (why) => { this._v2MergeSkipped('promote', `${pr.sideKey} mid-span ${why}`); return false }
        const MINREG = 30
        const wCells = [g.key(pr.spec.winner[0]), g.key(pr.spec.winner[1])]
        const wk0 = `g:${wCells[0]}:${wCells[1]}`
        const Rmin = this._params.roadMinTurnRadius
        // BUG-105 (BUG-61's rule, mid-span): either run may already be in PIECES — another T split it as
        // its trunk — and whether that T is in the window is a band question. The plan's arcs are on the
        // ORIGINAL run, which is the plan's own pure sample once the registered run is gone (_registerRun
        // and _v2RunSample are the one sampler), so each arc is found on whichever piece carries it.
        // Declining a split run left the pair on its pure lines: seed 87 (843, 1583) 3.3 m apart for
        // 76 m (trunk split by another T), seed 200398059 (1020, −508) 12 m for 44 m (side run split).
        const orig = (key, c1, c2) => {
            const e = this._network.get(key)
            if (e) return e
            const S = this._v2RunSample(g, drop, c1, c2)
            return S && { points: S.pts, polyCum: S.polyCum }
        }
        const W0 = orig(wk0, ...pr.spec.winner)
        const [sk0, sk1] = pr.sideKey.slice(2).split(':').map((k) => k.split(',').map(Number))
        const S0 = orig(pr.sideKey, sk0, sk1)
        if (!W0 || !S0) return decline('no run')
        for (const v of pr.spec.variants) {
            if (!v.midSpan) continue
            // The side piece that carries the WHOLE strand: a strand spanning another T's fork has no
            // single road to cut.
            const lp0 = this._v2PieceAt(pieces, pr.sideKey, S0, v.lIn), lp1 = this._v2PieceAt(pieces, pr.sideKey, S0, v.lOut)
            if (!lp0 || !lp1 || lp0.tKey !== lp1.tKey) continue
            const side = lp0.T, sideKey = lp0.tKey
            if (side.points.length < 6) continue
            // The two ends, each treated exactly as a node-anchored graft: the piece at lIn keeps
            // the side of the run the loser arrives from, the piece at lOut keeps the side it
            // leaves on. lDir says which way round the loser walks the shared middle.
            const ends = [
                { wArc: v.wIn,  lArc: lp0.cum, nAtStart: v.lDir < 0 },
                { wArc: v.wOut, lArc: lp1.cum, nAtStart: v.lDir > 0 },
            ]
            const plans = []
            let ok = true
            for (const en of ends) {
                // Which trunk piece carries this end (the first end's commit may already have split it).
                const wp = this._v2PieceAt(pieces, wk0, W0, en.wArc)
                if (!wp) { ok = false; break }
                const { T, tKey } = wp
                const iP = _nearestVertexAtCum(T.polyCum, wp.cum)
                const tLen = T.polyCum[T.polyCum.length - 1]
                if (T.polyCum[iP] < MINREG || tLen - T.polyCum[iP] < MINREG) { ok = false; break }
                const P = T.points[iP]
                const pid = _promotedId(P.x, P.z), pKey = g.key(pid)
                if (this._promoted.has(pKey) || plans.some((q) => q.pKey === pKey)) { ok = false; break }
                const iL = _nearestVertexAtCum(side.polyCum, en.lArc)
                const kept = en.nAtStart ? side.polyCum[side.polyCum.length - 1] - side.polyCum[iL] : side.polyCum[iL]
                if (kept < MINREG) { ok = false; break }
                const grade = _trunkGradeAt(T, iP)
                // a split side piece ends on another T's vertex, whose deck the departure must land on
                const farCell = en.nAtStart ? side.cellB : side.cellA
                const farY = _isPromotedId(farCell) ? this._promoted.get(g.key(farCell))?.pos.y : undefined
                // Same ruling as the node-anchored path: the tests rank, they do not veto.
                let built = null, bestB = null, bestWhy = null
                for (const RB of [4 * Rmin, 3 * Rmin, 2 * Rmin, Rmin]) {
                    const b = this._v2BuildDeparture(side, iL, en.nAtStart, P, RB, farY)
                    if (!b) continue
                    const why = this._v2DepartureAccepts(b, T, P, grade)
                    if (!why) { built = b; break }
                    if (!bestB || b._score < bestB._score) { bestB = b; bestWhy = why }
                }
                if (!built && bestB) {
                    this._v2MergeSkipped('promote-residual', `${pr.sideKey} mid-span shipped as the best available T — ${bestWhy}`)
                    built = bestB
                }
                if (!built) { ok = false; break }
                plans.push({ T, tKey, wk0, iP, P, pid, pKey, side, sideKey, nAtStart: en.nAtStart, nKey: null, built, grade })
            }
            if (!ok || plans.length !== 2) continue
            // ONE commit for both ends. They were planned against the same snapshot of the trunk,
            // so committing them one after the other would slice the FULL trunk twice and leave two
            // overlapping copies of every piece (measured on seed 67: five runs where three belong,
            // two of them lying on top of each other, which is what road-connectivity read as a
            // crossing). Cut once, at both arcs, into three.
            if (plans[0].tKey !== plans[1].tKey) { this._v2MergeSkipped('promote', `${pr.sideKey} mid-span ends landed on different trunk pieces`); continue }
            if (Math.abs(plans[0].T.polyCum[plans[0].iP] - plans[1].T.polyCum[plans[1].iP]) < MINREG) continue
            this._v2CommitMidSpan(g, pieces, pr, plans)
            return true
        }
        return decline('no variant promoted')
    }

    // The live piece of run k0 covering a plan-layer arc on the ORIGINAL run R0 (its registered entry,
    // or the plan's pure sample once it was split), plus that arc re-expressed in the piece's own domain.
    _v2PieceAt(pieces, k0, R0, arc) {
        const q = _polyAtCum(R0.points, R0.polyCum, arc)
        let best = null
        for (const k of (pieces.get(k0) || [k0])) {
            const e = this._network.get(k)
            if (!e || !e.points || e.points.length < 4 || !e.centerline?.slice) continue
            const h = _nearestOnPolyXZ(q.x, q.z, e.points, e.polyCum)
            if (h && (!best || h.d < best.d)) best = { T: e, tKey: k, cum: h.cum, d: h.d }
        }
        return best && best.d <= 4 ? best : null
    }

    /**
     * WHERE TO PUT THE T — and this is the one placement rule a wye never needed.
     *
     * A wye did not have to care where along the shared stretch it forked: the loser rode the
     * winner's DECK up to the fork (the departure hold), so the two heights agreed there by
     * construction, wherever "there" was. A T has no hold. Its side road leaves P at the through
     * road's deck and is on its own profile immediately, so if P sits where the through road runs
     * five meters above the line the side road wants, the leg has to claw that back in the first
     * few tens of meters — which is a 30 % departure, and B6 rightly condemns it.
     *
     * So: PUT THE JUNCTION WHERE THE TWO ROADS CAN ACTUALLY MEET. Scan the legal fork window (from
     * MINREG out to the furthest arc the merge ladder itself was willing to fork at — the plan
     * layer still decides how much ground the pair shares, this only chooses a point inside it) and
     * rank by |through-road deck − side-road's own deck abreast of it|. Cheap: two polyline lookups
     * per candidate, no profile solve, so only the handful that survive the ranking pay for one.
     *
     * Window-invariant ONLY when run on the plan's PURE samples (_v2PromotableProbe, BUG-61): there
     * the two polylines are full edges with no earlier promotion in sight, and the total order
     * (deck error, then arc) breaks ties identically in every window. On the registered network the
     * trunk may already be a piece, and the answer moves with the window — that path is now the
     * rerouted-pair fallback in _v2PromoteOne, nothing more.
     */
    _v2ForkCandidates(pr, side, nAtStart, sideL, wk0) {
        const MINREG = 30
        const spec = pr.spec
        const T0 = this._network.get(wk0)
        const cand = []
        const push = (arc, forkPt) => cand.push({ wCut: arc, forkPt })
        // The plan's own rungs stay in the list — they are where the merge ladder wanted to fork,
        // and where the deck happens to agree they are still the best answer.
        const seen = new Set()
        for (const v of spec.variants) {
            if (v.midSpan || !v.forkPt) continue
            const k = v.wCut.toFixed(2)
            if (seen.has(k)) continue
            seen.add(k); push(v.wCut, v.forkPt); cand[cand.length - 1].fromPlan = true
        }
        if (!T0 || !T0.points || !cand.length) return cand
        const tL = T0.polyCum[T0.polyCum.length - 1]
        const wAtStart = !!spec.winnerNodeAtStart
        const fromNode = (a) => (wAtStart ? a : tL - a)
        let wMax = 0
        for (const c of cand) wMax = Math.max(wMax, fromNode(c.wCut))
        for (let a = MINREG; a <= Math.min(wMax, tL - MINREG); a += 8) {
            const arc = fromNode(a)
            if (arc < MINREG || arc > tL - MINREG) continue
            const q = _polyAtCum(T0.points, T0.polyCum, arc)
            const k = arc.toFixed(2)
            if (seen.has(k)) continue
            seen.add(k); push(arc, { x: q.x, z: q.z })
        }
        // THE PARTING POINT, added explicitly rather than hoped for. Everything above is bounded by
        // where the MERGE ladder was willing to fork, which is where the pair stops being within
        // mergeProxM (18 m) — a wye's question, because a wye owned the ground up to its fork. A T
        // owns nothing: it needs the place past which the two roads never come back inside one road
        // width, and on a pair that parts slowly that is further out than any rung the ladder
        // proposed. Walk the side road out from its node, find the last arc that is still too close,
        // and offer the trunk abreast of it (and a little past) as candidates.
        {
            // FEAT-77: "too close" is the clearance rule, not one road width — the parting point
            // is the last sample still inside the earthwork the rule protects. A legacy spec (the
            // fallback that keeps main's T) keeps the old one-road-width bar throughout.
            const legacyBar = 2 * this._params.roadHalfWidth + 2
            const nearT = spec.legacy ? Object.assign((pa, h) => h.d <= legacyBar, { bar: legacyBar }) : this._v2Near()
            // PERF-31: the LAST close sample, walked from the far end — the first close one is the
            // answer, and _nearestWithinXZ skips the plainly-apart ones without a full scan (this
            // loop was 15 % of the network thread scanning every sample against the whole trunk).
            let lastClose = -1, base = null
            for (let i = side.points.length - 1; i >= 0 && lastClose < 0; i--) {
                const q = _nearestWithinXZ(side.points[i].x, side.points[i].z, T0.points, T0.polyCum, nearT.bar)
                if (q && nearT(side.points[i], q)) { lastClose = i; base = q }
            }
            if (lastClose >= 0) {
                for (const extra of [0, 20, 45]) {
                    const arc = Math.min(tL - MINREG, Math.max(MINREG, base.cum + (wAtStart ? extra : -extra)))
                    const k = arc.toFixed(2)
                    if (seen.has(k)) continue
                    const q = _polyAtCum(T0.points, T0.polyCum, arc)
                    seen.add(k); push(arc, { x: q.x, z: q.z })
                }
            }
        }
        // Rank by how far apart the two decks are where they would meet — and first, THROW OUT ANY
        // FORK THAT DOES NOT ACTUALLY END THE SHARING.
        //
        // This is the trap the deck ranking walks into on its own. Put P halfway along a 400 m
        // shared stretch and the arithmetic is delighted — the decks agree there — but the side
        // road now EXISTS over the remaining 200 m of shared ground, running inside the through
        // road's corridor with a deck of its own. That is the defect the ticket removes, rebuilt by
        // accident, and it is what left seed 67 with three real crossings (road-connectivity red).
        // A fork is only a fork if the road past it is clear of the road it left: require the side
        // road's own line, beyond the departure band, to stay more than one road width plus the
        // seam window away from the trunk. Two polyline walks, no profile solve — this runs before
        // anything expensive.
        // FEAT-77: "clear of the road it left" is the owner's earthwork rule (_v2ClearReq), not one
        // road width plus a seam window — 46 of the battery's 52 clearance violators were T sides
        // whose fork had been accepted at that old 12 m bar.
        const legacyBar = 2 * this._params.roadHalfWidth + 2
        const near = spec.legacy ? Object.assign((pa, h) => h.d <= legacyBar, { bar: legacyBar }) : this._v2Near()
        const lo = nAtStart ? 0 : sideL * 0.15, hi = nAtStart ? sideL * 0.85 : sideL
        // PERF-31: a side sample's nearest trunk hit is the same for every candidate, so it is found
        // once. Past the band only `near` reads it, so a sample proven further than near.bar
        // (_nearestWithinXZ → null) skips the full scan; inside the band the lateral needs the hit.
        const qFull = [], qNear = []
        const fullAt = (i) => qFull[i] ?? (qFull[i] = _nearestOnPolyXZ(side.points[i].x, side.points[i].z, T0.points, T0.polyCum))
        const nearAt = (i) => {
            if (qFull[i]) return qFull[i]
            if (qNear[i] === undefined) qNear[i] = _nearestWithinXZ(side.points[i].x, side.points[i].z, T0.points, T0.polyCum, near.bar)
            return qNear[i]
        }
        for (const c of cand) {
            const h = _nearestOnPolyXZ(c.forkPt.x, c.forkPt.z, side.points, side.polyCum, lo, hi)
            const t = _nearestOnPolyXZ(c.forkPt.x, c.forkPt.z, T0.points, T0.polyCum)
            c.dY = (h && t) ? Math.abs(t.y - h.y) : Infinity
            c.gap = h ? h.d : Infinity
            c.clears = false
            if (!h) continue
            // the longest band this fork could use, so the check starts past every rung
            const LBmax = Math.sqrt(2 * Math.max(c.gap, 0.5) * 4 * this._params.roadMinTurnRadius)
            // INSIDE the band the departure is the side's own line translated toward P by
            // gap·(1−u)², u = arc from the fork over the band. A side whose own line comes BACK
            // toward the trunk within the band (a fork at a local bulge of a hug) gets translated
            // straight through it: measured as a 7.9 m lip 18 m from the fork at seed 6 node 4,1,1
            // (FEAT-77). So the band's own lateral, own(i) − gap·(1−u)², must keep the fork's side
            // of the trunk with a meter to spare, all the way along the longest band. Beyond the
            // band, the rule.
            let clears = true, sideSign = 0
            for (let i = 0; i < side.points.length && clears; i++) {
                const d = nAtStart ? side.polyCum[i] - h.cum : h.cum - side.polyCum[i]
                if (d < 0) continue
                if (d <= LBmax) {
                    const q = fullAt(i)
                    if (!q) continue
                    const lat = (side.points[i].x - q.fx) * q.tz - (side.points[i].z - q.fz) * q.tx
                    const sg = Math.sign(lat)
                    if (d < 1e-6 || !sideSign) { if (sg !== 0) sideSign = sg; continue }
                    const u = Math.min(1, d / Math.max(1e-6, LBmax))
                    if (lat * sideSign - c.gap * (1 - u) * (1 - u) < 1) clears = false
                    continue
                }
                const q = nearAt(i)
                if (q && near(side.points[i], q)) clears = false
            }
            c.clears = clears
        }
        const ok = cand.filter((c) => c.clears && c.gap < this._v2ForkAbreastMax() && Number.isFinite(c.dY))
                       .sort((a, b) => (a.dY - b.dY) || (a.wCut - b.wCut))
        // Best deck agreement first, then whatever the merge ladder itself proposed that the cut
        // dropped — a plan rung that survives every acceptance test is still a valid T even if its
        // decks are not the closest pair on the run, and truncating them out cost promotions.
        const out = ok.slice(0, 10)
        for (const c of ok.slice(10)) if (c.fromPlan) out.push(c)
        return out
    }

    // PERF-31: the T probe's departures, once per network rev. The probe's `side` wraps a plan SAMPLE
    // (one object per centerline since _v2SampleCenterline's memo) and R4's pass 2 re-probes every
    // pair: ~140 builds on ~85 distinct (sample, fork, band) per 1400 m window. A departure never
    // leaves the probe, and _v2DepartureAccepts only writes its _score/_*Over fields, each before
    // reading it, so sharing one is invisible. The registered-network callers (_v2PromoteOne,
    // _v2PromoteMidSpan) ship what they build and keep building their own.
    _v2ProbeDeparture(side, iL, nAtStart, P, RB) {
        if (this._v2DepMemo?.rev !== this._networkRev) this._v2DepMemo = { rev: this._networkRev, map: new WeakMap() }
        let m = this._v2DepMemo.map.get(side.points)
        if (!m) this._v2DepMemo.map.set(side.points, (m = new Map()))
        return this._v2SolveMemo(m, `${iL}|${nAtStart}|${P.x}|${P.y}|${P.z}|${RB}`,
            () => this._v2BuildDeparture(side, iL, nAtStart, P, RB))
    }

    /**
     * The side road's departure geometry: its OWN routed line from the fork onward, translated onto
     * P by an offset that decays to nothing.
     *
     * This is the taper's one good idea kept and its one bad idea dropped. The good idea: work in
     * the side road's own frame — the fork is a <= 18 m offset decaying over tens of meters, which
     * is a gentle shift, where a free curve from P to a point downstream is badly conditioned
     * exactly at the fork (its start curvature goes as the angle between start tangent and chord).
     * The bad idea, now gone: forcing the start tangent to the TRUNK's heading.
     *
     * THE DECAY IS w(u) = (1-u)^2, AND THE SHAPE OF IT IS THE WHOLE TICKET.
     *   w(0) = 1        the departure starts exactly on P
     *   w'(0) = -2      it leaves at atan(2*g0/LB) OFF the through road — an ANGLE, at the node
     *   w(1) = w'(1) = 0  it joins its own routed line tangentially, no crease
     *   w'' = const     the turn is spread evenly over the band, not piled up in the middle
     *
     * A smoothstep (w'(0) = 0) was tried first and is exactly the wrong curve: it leaves P PARALLEL
     * to the through road and only bends away later, which is a wye drawn a different way — it hugs
     * the trunk for tens of meters and every one of seed 6's forks failed the deck-seam test on it.
     * Putting the angle AT P instead is what makes the corner the junction pad's business, which is
     * where a T's corner belongs, and it leaves the band itself gentle.
     *
     * Band length is sized from the curvature the offset induces: |k| = 2*g0/LB^2, so LB =
     * sqrt(2*g0*R) buys a chosen radius. R is set well above roadMinTurnRadius on purpose — a band
     * is road and may not be tighter than road (BUG-56 B5).
     */
    _v2BuildDeparture(side, iL, nAtStart, P, RB, farY) {
        const i0 = nAtStart ? iL : 0
        const i1 = nAtStart ? side.points.length - 1 : iL
        if (i1 - i0 < 3) return null
        const cumL = side.polyCum[iL]
        const ownLen = Math.abs(side.polyCum[i1] - side.polyCum[i0])
        const dx0 = P.x - side.points[iL].x, dz0 = P.z - side.points[iL].z
        const g0 = Math.hypot(dx0, dz0)
        const LB = Math.max(20, Math.min(Math.sqrt(2 * Math.max(g0, 0.5) * RB), 90, ownLen * 0.6))
        const n = i1 - i0 + 1
        const pts = new Array(n)
        const clArc = new Float64Array(n)
        const cl0 = side.clArc[i0]
        let jLo = n - 1, jHi = 0                    // output indices the offset actually touches
        for (let i = i0; i <= i1; i++) {
            const u = Math.min(1, Math.abs(side.polyCum[i] - cumL) / LB)
            const w = (1 - u) * (1 - u)                // see the header — the angle belongs AT the node
            const q = side.points[i]
            pts[i - i0] = new THREE.Vector3(q.x + dx0 * w, q.y, q.z + dz0 * w)
            clArc[i - i0] = side.clArc[i] - cl0
            if (u < 1) { jLo = Math.min(jLo, i - i0); jHi = Math.max(jHi, i - i0) }
        }
        // Land the P end EXACTLY on the trunk vertex — the id, the pad plane and the junction
        // cluster all name that point, and a millimeter of drift here is a millimeter of gap.
        const pIdx = nAtStart ? 0 : n - 1
        pts[pIdx].set(P.x, P.y, P.z)
        const polyCum = new Float64Array(n)
        for (let i = 1; i < n; i++) polyCum[i] = polyCum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
        // The blend is the one stretch whose points have left the primitive centerline; declare it
        // so the analytic refine and the par sampler stay on the polyline there (the same
        // convention _v2RegisterShoved uses for a deflected run — this is why offCurveSpans stays
        // even though the wye's ceded and departure spans are gone).
        const offCurveSpans = [{
            s0: Math.max(0, polyCum[Math.max(0, jLo)] - 2),
            s1: Math.min(polyCum[n - 1], polyCum[Math.min(n - 1, jHi)] + 2),
        }]
        // A side road that is ALREADY a departure at its far end (a T at both ends) carries that
        // band's span too. Dropping it — the old behavior — sent the resolver back onto the
        // primitive centerline there, up to 27 m from the points the deck was graded on: the wheel
        // read itself as out on the shoulder and rode the carve ramp toward raw terrain (+2.8 m at
        // seed 7 (838,-326); 4 runs across the battery). Vertices map 1:1, so re-base by index.
        if (side.offCurveSpans) {
            const remap = (a) => {
                const c = side.polyCum
                let k = i0
                while (k < i1 && c[k + 1] < a) k++
                const t = Math.max(0, Math.min(1, (a - c[k]) / ((c[k + 1] - c[k]) || 1)))
                const j = k - i0
                return polyCum[j] + t * ((polyCum[Math.min(n - 1, j + 1)] - polyCum[j]))
            }
            const lo = side.polyCum[i0], hi = side.polyCum[i1]
            for (const csp of side.offCurveSpans) {
                if (csp.s1 <= lo || csp.s0 >= hi) continue
                offCurveSpans.push({ ...csp, s0: remap(Math.max(lo, csp.s0)), s1: remap(Math.min(hi, csp.s1)) })
            }
        }
        // The profile re-solves with the P end pinned to the TRUNK'S DECK — the two roads leave the
        // same real surface. The far end keeps the ordinary node-height pin, unless the caller
        // names one: a side road that was split as another T's trunk (BUG-61) is promoted on its
        // PIECE, whose far end is that other T — a deck, not a site, and _v2NodeHeight would put
        // it 6 m off (graph-topology's SURFACE-SMOOTH caught exactly that step).
        const inf0 = this._v2Infeasible || 0
        const ends = nAtStart ? { yA: P.y } : { yB: P.y }
        if (farY !== undefined) { if (nAtStart) ends.yB = farY; else ends.yA = farY }
        else if (this._v2ApronEnds(side.cellA, side.cellB)?.[nAtStart ? 1 : 0]) ends.apron = nAtStart ? [false, true] : [true, false]   // BUG-326: the far end's deck
        // BUG-77: the solver answers on clArc; a run carrying offCurveSpans is READ on polyCum.
        const tunnelSpans = spansOnPolyCum(this._v2GradePts(pts, clArc, ends), clArc, polyCum)
        if ((this._v2Infeasible || 0) > inf0) { this._v2Infeasible = inf0; return null }   // draped — try the next fork
        const centerline = side.centerline.slice(cl0, side.clArc[i1])
        return { pts, clArc, polyCum, centerline, tunnelSpans, offCurveSpans, nAtStart, LB, g0 }
    }

    /**
     * The two acceptance tests BUG-56 bought with real defects, ported off the band ladder they
     * used to live on. A T departure still needs both; it just does not need them expressed as a
     * rung of a taper.
     */
    _v2DepartureAccepts(built, T, P, grade) {
        const { pts, polyCum, nAtStart } = built
        const n = pts.length
        // Both tests run on the departure AS IT WILL SHIP, which means after the ordinary junction
        // grade reconciliation: the side road leaves P at the trunk's deck, on the trunk's slope,
        // and recovers its own solved profile over roadJunctionBlendLength via _applyJunctionBlend's
        // smoothstep. Testing the raw solve instead would condemn every T for a wall the pad
        // dresses — measured, it rejected all 11 of seed 6's. THIS is why a T needs no departure
        // hold: the fork is a NODE, so the reconciliation that ties any two legs together applies.
        const Rj = this._params.roadJunctionBlendLength
        const dOf = (i) => Math.abs(polyCum[i] - polyCum[nAtStart ? 0 : n - 1])
        const iEnd = nAtStart ? 1 : n - 2
        const wx = pts[iEnd].x - pts[nAtStart ? 0 : n - 1].x, wz = pts[iEnd].z - pts[nAtStart ? 0 : n - 1].z
        const wl = Math.hypot(wx, wz) || 1
        const slopeAway = grade.gx * wx / wl + grade.gz * wz / wl
        const yb = new Float64Array(n)
        for (let i = 0; i < n; i++) {
            const d = dOf(i)
            yb[i] = pts[i].y
            if (d < Rj) {
                const t = 1 - d / Rj, f = t * t * (3 - 2 * t)
                yb[i] += (P.y + slopeAway * d - pts[i].y) * f
            }
        }
        // Both tests start OUTSIDE the junction pad. Inside it there is no ribbon to judge: the pad
        // plane is the surface, and the pad's own rules govern it (roadJunctionPadMaxGrade for the
        // plane, roadJunctionBlendMaxGrade for the arrival ramp). Measured without this
        // exclusion, 7 of seed 6's 10 forks were condemned for deck gaps 4-10 m from the node, which
        // is paved plaza, not a wall between two ribbons.
        // R3 (owner, 2026-08-31): A PAD REACHES 10 m AT MOST — "the ruled bar, not the built reach".
        // FEAT-76 used roadJunctionCutback + roadHalfWidth = 15 m here, which is exactly the
        // "instrument margin" R3 tightened away, so the departure was being judged from 5 m further
        // out than the ruling allows. Measured 2026-09-07: 31 of the 34 junction-stitch violations
        // that sit at a promoted T fall in that 10-15 m ring — they were real, and this test was
        // looking past them.
        const padR = 10
        // ── B6: the departure grade — the steepest 12 m the driver actually meets leaving the T.
        //
        // The CAP is the road's own grade, not a fixed number, and that is a change from how the
        // wye ran this test. There, a fixed gMaxRoad was right: the hold spent the leg's climbing
        // room riding the through road's deck and the freed solve then clawed the height back, so
        // any steepness at the fork was an artifact of the merge and gMaxRoad was the standard it
        // had failed. A T has no hold — its departure grade is simply the grade of the road there.
        // Measured at seed 6 (3455,1758), g:5,1,0:5,2,2 already ships 25 % somewhere along its own
        // length; condemning its T for a 25 % departure condemns the terrain, not the junction, and
        // it cost that pair its merge and left two roads 7.7 m apart (graph-topology red).
        //
        // So the rule is: A T MAY NOT PUT A HUMP IN A ROAD. Cap at the worst 12 m this same run meets
        // away from the junction, plus the grade a junction arrival ramp is already allowed to add
        // anywhere else in the network (roadJunctionBlendMaxGrade — this is that same allowance,
        // not a new number); floored at gMaxRoad so a gentle road still gets a gentle departure, and
        // hard-stopped at the network's own ceiling. The ceiling is not the load-bearing half:
        // _v2GradePts already refuses to drape, so a candidate that cannot solve legally is declined
        // before it reaches here. What this test adds is "and it must match the road it joins".
        const Cst = this._v2Costs()
        const ceiling = (Cst.gMaxRoad ?? 0.24) + (Cst.gradeTol ?? 0.14)
        const inBand = (i) => dOf(i) >= padR && dOf(i) <= built.LB + padR
        const i0 = nAtStart ? 0 : Math.max(0, n - 1 - Math.ceil((built.LB + padR) / PROTO_SAMPLE_DS))
        const i1 = nAtStart ? Math.min(n - 1, Math.ceil((built.LB + padR) / PROTO_SAMPLE_DS)) : n - 1
        const worst12 = (from, to, band) => {
            let w = 0
            for (let i = from; i <= to; i++) {
                if (band !== inBand(i)) continue
                let j = i
                while (j < to && polyCum[j] - polyCum[i] < 12) j++
                const ds = polyCum[j] - polyCum[i]
                if (ds > 1e-6) w = Math.max(w, Math.abs(yb[j] - yb[i]) / ds)
            }
            return w
        }
        const worst = worst12(i0, i1, true)
        const own = worst12(0, n - 1, false)
        const ramp = this._params.roadJunctionBlendMaxGrade
        const depCap = Math.min(ceiling, Math.max(Cst.gMaxRoad ?? 0.24, own + ramp))
        built._gradeOver = Math.max(0, worst - depCap)
        const gradeWhy = worst > depCap
            ? `departure grade ${(100 * worst).toFixed(0)}% > cap ${(100 * depCap).toFixed(0)}% (the run's own worst 12 m is ${(100 * own).toFixed(0)}%)`
            : null
        // ── B3: the seam — two decks may not diverge faster than the ground between them can slope.
        // Only where the pavements TOUCH; past a couple of meters of daylight the ground between
        // them is ordinary embankment and the ordinary carve builds it.
        const TOLW = 0.15, FILLV = 1 / this._params.roadFillSlope, SEAM_WINDOW = 2
        const HWs = this._params.roadHalfWidth
        const NEARW = this._v2Costs().mergeProxM ?? 18
        const cam = this._computeCamberArrays(T.points, 0, 0)
        let seamOver = 0, seamWhy = null
        for (let i = i0; i <= i1; i++) {
            if (!inBand(i)) continue
            const q = _nearestOnPolyXZ(pts[i].x, pts[i].z, T.points, T.polyCum)
            if (!q || q.d >= NEARW) continue
            const sep = Math.max(0, q.d - 2 * HWs)
            if (sep > SEAM_WINDOW) continue
            const latQ = (pts[i].x - q.fx) * q.tz - (pts[i].z - q.fz) * q.tx
            const gap = Math.abs(yb[i] - (q.y + latQ * Math.sin(_interpolateCamber(cam.arcPos, cam.camberRad, q.cum))))
            const allow = TOLW + FILLV * sep
            if (gap - allow > seamOver) {
                seamOver = gap - allow
                seamWhy = `departure deck gap ${gap.toFixed(2)} m at ${sep.toFixed(1)} m of edge separation, ${dOf(i).toFixed(0)} m out from the T (allowed ${allow.toFixed(2)})`
            }
        }
        built._seamOver = seamOver
        // ── B7 (BUG-66): CLEARANCE — past the band and the junction's own throat, the side road's
        // BUILT deck must clear the trunk under the earthwork rule. The candidate prefilter
        // (_v2ForkCandidates) judged the side's PURE profile there, pinned at its old node's height;
        // the departure that ships is pinned to the TRUNK'S deck at P and re-solved, and on a trunk
        // riding a fill above a gully that puts the side 6–15 m below the trunk while it is still
        // 24–28 m abreast — the rule then asks 28.5 m (seven of the battery's eight road-clearance
        // rows, 4–16 m each, all promoted-T sides just past their band). Judged exactly as the gate
        // will measure the shipped pair: not inside the departure band (offCurveSpans ± 2), not
        // inside either run's geometric throat from P (_v2ThroatLen), not beyond 60 m of
        // separation (no apron reaches). A shortfall is a decline like the other two, and it ranks:
        // a meter of apron inside the other road's shoulder counts as a meter of deck step, so when
        // nothing clears, the fork that leaves the least earthwork conflict ships.
        const NEARC = 60
        const SS = { pts, polyCum, L: polyCum[n - 1] }, TS = { pts: T.points, polyCum: T.polyCum }
        const throatS = this._v2ThroatLen(SS, nAtStart, TS)
        const pOnT = _nearestOnPolyXZ(P.x, P.z, T.points, T.polyCum)
        const pCum = pOnT ? pOnT.cum : 0
        // the trunk's own throat from P, each way: the first sample ≥ clearThroatM out that is a
        // daylight-floor clear of the built side, capped like _v2ThroatLen
        const Tth = this._v2Costs().clearThroatM ?? 30, Tcap = 4 * Tth, floorC = this._v2ClearPrm().floor
        const trunkThroat = (dir) => {
            for (let j = 0; j < T.points.length; j++) {
                const c = pCum + dir * (T.polyCum[j] - T.polyCum[0])
                const s = dir * (c - pCum)
                if (s > Tcap) return Tcap
                if (c < T.polyCum[0] || c > T.polyCum[T.points.length - 1]) return Math.max(Tth, s)   // trunk ends: nothing past it to owe
                if (s < Tth) continue
                const q = _polyAtCum(T.points, T.polyCum, c)
                const h = _nearestOnPolyXZ(q.x, q.z, pts, polyCum)
                if (h && h.d >= floorC) return Math.max(Tth, s)
            }
            return Tcap
        }
        const thF = trunkThroat(1), thB = trunkThroat(-1)
        const [bs0, bs1] = built.offCurveSpans?.[0] ? [built.offCurveSpans[0].s0 - 2, built.offCurveSpans[0].s1 + 2] : [Infinity, -Infinity]
        // The MOUTH only: from P out to where the side first leaves the trunk's 60 m reach past
        // the band. What the side does further along (a mid-span pair's second strand, which the
        // other fork cuts away; a hug 400 m out) belongs to the plan layer, not to this fork.
        let clearOver = 0, clearWhy = null
        for (let k = 0; k < n; k++) {
            const i = nAtStart ? k : n - 1 - k
            const d = dOf(i)
            const s = polyCum[i]
            const inBandC = s >= bs0 && s <= bs1
            const q = _nearestOnPolyXZ(pts[i].x, pts[i].z, T.points, T.polyCum)
            if (!q) continue
            if (q.d > NEARC) { if (inBandC) continue; break }
            if (d < throatS || inBandC || q.d < 1e-6) continue
            const dT = q.cum - pCum
            if ((dT >= 0 && dT < thF) || (dT < 0 && -dT < thB)) continue
            const need = this._v2ClearReq({ x: pts[i].x, y: yb[i], z: pts[i].z }, q)
            if (need - q.d > clearOver) {
                clearOver = need - q.d
                clearWhy = `side ${q.d.toFixed(1)} m from the trunk where the rule wants ${need.toFixed(1)} (${Math.abs(yb[i] - q.y).toFixed(1)} m of height), ${d.toFixed(0)} m out from the T`
            }
        }
        built._clearOver = clearOver
        // The SCORE is what ranks candidates when none of them clears. Deck step in meters dominates;
        // grade excess is weighted to be comparable (a 1 % overshoot ~ 10 cm of step); a clearance
        // shortfall counts meter for meter.
        built._score = seamOver + built._gradeOver * 10 + clearOver
        return gradeWhy || seamWhy || clearWhy
    }

    // Apply the promotion: split the trunk at P into two ordinary runs, replace the side run with
    // its departure, and register P as a node the rest of the system can see.
    _v2CommitPromotion(g, pieces, pr, c) {
        const { T, tKey, wk0, iP, P, pid, pKey, side, sideKey, nAtStart, nKey, built } = c
        if (!this._network.has(tKey)) { this._v2MergeSkipped('promote', `${pr.sideKey} trunk piece ${tKey} went stale`); return }
        const tL = T.polyCum.length - 1
        const kA = g.key(T.cellA), kB = g.key(T.cellB)
        const aKey = `g:${kA}:${pKey}`, bKey = `g:${pKey}:${kB}`
        this._network.delete(tKey)
        // BUG-179: a chain's winner ENDS here (the plan's trunkEnds) — the piece back to the shared node is never built,
        // so no dead end is left at it and P is a two-leg bend, the trunk running on into the side road.
        const endA = pr.trunkEnds && kA === nKey, endB = pr.trunkEnds && kB === nKey
        if (!endA) this._network.set(aKey, this._v2SliceRun(T, 0, iP, T.cellA, pid))
        if (!endB) this._network.set(bKey, this._v2SliceRun(T, iP, tL, pid, T.cellB))
        // The side road: same run, new start. Its key names P instead of the shared node.
        const farKey = nAtStart ? g.key(side.cellB) : g.key(side.cellA)
        const newSideKey = nAtStart ? `g:${pKey}:${farKey}` : `g:${farKey}:${pKey}`
        this._network.delete(sideKey)   // mid-span: harmless on the second half, the entry is captured
        this._network.set(newSideKey, {
            points: built.pts, arcOrigin: 0, centerline: built.centerline,
            polyCum: built.polyCum, clArc: built.clArc,
            cellA: nAtStart ? pid : side.cellA, cellB: nAtStart ? side.cellB : pid,
            tunnelSpans: built.tunnelSpans, offCurveSpans: built.offCurveSpans,
            condemned: side.condemned, rerouted: side.rerouted,
        })
        // The pad plane at P rides the trunk's own longitudinal grade, so the through road keeps its
        // slope straight through the junction instead of being leveled onto a plaza. Which leg is
        // the through road is NOT recorded here — _v2PromotedRole derives it from the built tangents,
        // because a later promotion can split one of these runs again and a stored key would rot.
        this._promoted.set(pKey, {
            id: pid, pos: new THREE.Vector3(P.x, P.y, P.z),
            gx: c.grade.gx, gz: c.grade.gz,
        })
        // The side edge no longer STARTS at the shared node — directed, because its far end still
        // has the road arriving. _graphDegreeOf subtracts these so a node that is now a two-leg
        // bend stops being treated as a three-way junction.
        // A mid-span cut takes no leg off any node — both original endpoints survive on the two
        // halves — so only a node-anchored promotion has an edge to subtract.
        // Keyed on the GRAPH edge this side road was planned as — pr.sideKey spells its two graph
        // nodes — because _graphDegreeOf walks graph neighbors, and the piece's own far cell may
        // be a promoted vertex when the side road was split as another T's trunk (BUG-61).
        if (nKey) { const ends = pr.sideKey.slice(2).split(':'); this._promotedAway.add(nKey + '|' + (ends[0] === nKey ? ends[1] : ends[0])) }
        // The pieces table: this piece is replaced by its departure; any OTHER piece of the same
        // side road (a split, or a mid-span's other half) stays listed.
        pieces.set(pr.sideKey, [...(pieces.get(pr.sideKey) || []).filter((k) => k !== sideKey), newSideKey])
        pieces.set(wk0, [...(pieces.get(wk0) || [wk0]).filter((k) => k !== tKey), ...(endA ? [] : [aKey]), ...(endB ? [] : [bKey])])
    }

    // Both ends of a mid-span promotion, applied together: the trunk is cut at BOTH departure
    // points into three ordinary runs, and the side road becomes its two surviving halves. Doing
    // this as two independent commits is wrong — see the caller.
    // The run keys a mid-span commit writes: the trunk's three cuts (in arc order) and the side's two
    // halves (in plan order).
    // BUG-63: when the pair SHARES A NODE N — two roads that part at N, go their own ways and meet
    // again further out — the side's N → P half and the trunk's N → P piece are both g:N:P, and the
    // second _network.set silently overwrote the first: a road gone with no count, and P a promoted
    // node with two legs (a deck step). Declining the promotion instead is worse (junction-stitch
    // red: the pair ships unsanctioned — "a T always beats no T"). So BOTH roads ship and the side
    // half takes the key PARALLEL_SUFFIX. It is a second road between one node pair, which the
    // abstract graph (networkGraph) does not represent: it stays out of it, like a stranded piece —
    // in the world (drawn, carved, collided, P keeps three legs), not in the planners' graph.
    _v2MidSpanKeys(g, plans) {
        const ps = plans.slice().sort((a, b) => a.iP - b.iP)
        const T = ps[0].T, side = ps[0].side
        const kA = g.key(T.cellA), kB = g.key(T.cellB)
        const k1 = ps[0].pKey, k2 = ps[1].pKey
        const cuts = [`g:${kA}:${k1}`, `g:${k1}:${k2}`, `g:${k2}:${kB}`]
        const halves = plans.map((c) => {
            const farKey = c.nAtStart ? g.key(side.cellB) : g.key(side.cellA)
            const k = c.nAtStart ? `g:${c.pKey}:${farKey}` : `g:${farKey}:${c.pKey}`
            const flip = c.nAtStart ? `g:${farKey}:${c.pKey}` : `g:${c.pKey}:${farKey}`
            const taken = cuts.includes(k) || cuts.includes(flip)
                || (this._network.has(k) && k !== ps[0].tKey) || (this._network.has(flip) && flip !== ps[0].tKey)
            return taken ? k + PARALLEL_SUFFIX : k
        })
        return { cuts, halves }
    }

    _v2CommitMidSpan(g, pieces, pr, plans) {
        const ps = plans.slice().sort((a, b) => a.iP - b.iP)
        const T = ps[0].T, tKey = ps[0].tKey
        const tEnd = T.polyCum.length - 1
        const keys = this._v2MidSpanKeys(g, plans)
        this._network.delete(tKey)
        const cuts = [
            [keys.cuts[0], 0, ps[0].iP, T.cellA, ps[0].pid],
            [keys.cuts[1], ps[0].iP, ps[1].iP, ps[0].pid, ps[1].pid],
            [keys.cuts[2], ps[1].iP, tEnd, ps[1].pid, T.cellB],
        ]
        for (const [key, i0, i1, cA, cB] of cuts) this._network.set(key, this._v2SliceRun(T, i0, i1, cA, cB))
        pieces.set(ps[0].wk0, [...(pieces.get(ps[0].wk0) || [tKey]).filter((k) => k !== tKey), ...cuts.map((c) => c[0])])
        const side = ps[0].side
        this._network.delete(ps[0].sideKey)
        const halves = []
        for (const c of ps) {
            const key = keys.halves[plans.indexOf(c)]
            this._network.set(key, {
                points: c.built.pts, arcOrigin: 0, centerline: c.built.centerline,
                polyCum: c.built.polyCum, clArc: c.built.clArc,
                cellA: c.nAtStart ? c.pid : side.cellA, cellB: c.nAtStart ? side.cellB : c.pid,
                tunnelSpans: c.built.tunnelSpans, offCurveSpans: c.built.offCurveSpans,
                condemned: side.condemned, rerouted: side.rerouted,
            })
            halves.push(key)
            this._promoted.set(c.pKey, {
                id: c.pid, pos: new THREE.Vector3(c.P.x, c.P.y, c.P.z),
                gx: c.grade.gx, gz: c.grade.gz,
            })
        }
        pieces.set(pr.sideKey, [...(pieces.get(pr.sideKey) || [ps[0].sideKey]).filter((k) => k !== ps[0].sideKey), ...halves])
    }

    /**
     * BUG-105 OVERLAP JOIN (owner 2026-11-07, bug105-overlap: "(a) join with two Ts"). The after-layout backstop for
     * two shipped runs that share no node yet lie on each other's pavement: centerlines under 2·HW apart (the decks
     * overlap) for JOIN_MIN_M or more, without crossing in plan (a crossing is _detectJunctions' to own). The shorter
     * run is the side road and is cut exactly as a mid-span promotion cuts one: a T where they first touch, the
     * trunk's pavement for the shared stretch, a T where they part. Both ends are built by _v2BuildDeparture and
     * committed together by _v2CommitMidSpan, so every connection stays and only the duplicate pavement goes.
     * The plan never sees these pairs: the one in 240 census windows is seed 1394642004 (683, 1286), a promoted
     * T's departure made after the plan, 1.2 m beside g:1,1,1:1,2,1 for ~80 m. T departure blends are excluded as in
     * test/lib/close-pairs.mjs; bores and a shared node are not (BUG-262, _v2OverlapStretch). Pure in the two registered runs, so window-invariant wherever they are.
     */
    _v2JoinOverlaps(g) {
        const NEAR = 2 * this._params.roadHalfWidth, JOIN_MIN_M = 20
        const live = (e) => e && e.points && e.points.length >= 6 && e.centerline?.slice
        const keys = [...this._network.keys()].filter((k) => live(this._network.get(k))).sort()
        const boxes = new Map(keys.map((k) => {
            let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
            for (const p of this._network.get(k).points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z) }
            return [k, [x0 - NEAR, x1 + NEAR, z0 - NEAR, z1 + NEAR]]
        }))
        const cells = (e) => [g.key(e.cellA), g.key(e.cellB)]
        const found = []
        for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
            const a = boxes.get(keys[i]), b = boxes.get(keys[j])
            if (a[0] > b[1] || b[0] > a[1] || a[2] > b[3] || b[2] > a[3]) continue
            const A = this._network.get(keys[i]), B = this._network.get(keys[j])
            const shared = cells(A).filter((c) => cells(B).includes(c))
            const [sk, wk] = A.polyCum.at(-1) <= B.polyCum.at(-1) ? [keys[i], keys[j]] : [keys[j], keys[i]]
            const S = this._network.get(sk), W = this._network.get(wk)
            const thr = shared.length ? (e) => cells(e).map((c) => shared.includes(c)) : null
            const st = this._v2OverlapStretch(S, W, NEAR, thr)
            // BUG-262: the longer road rides the shorter one's deck when the shorter cannot reach the longer's (two
            // bores crossing 55 m apart in height: seed 2280440363's side road would climb 62 m in 228 m to its T)
            if (st && st.len >= JOIN_MIN_M) found.push({ sk, wk, ...st, alt: () => { const a = this._v2OverlapStretch(W, S, NEAR, thr); return a && a.len >= JOIN_MIN_M ? { sk: wk, wk: sk, ...a } : null } })
        }
        // ponytail: a join that cuts a run another join also names declines that one (stale); none in 240 windows.
        for (const f of found) if (!this._v2JoinOne(g, f)) { const a = f.alt(); if (a) this._v2JoinOne(g, a) }
    }

    // The longest stretch of S (vertex range i0..i1) within `near` of W, with W's arcs at its two ends; null when
    // there is none. A stretch inside which S crosses W is a crossing (the X junction's, _v2JoinCrossings) unless it is
    // long: DEC-471 widened the join to two roads that ride each other's pavement and cross on the way (the owner's
    // 2711103901, 164 m doubled, then crossing). Two pavements near apart overlap for 2·near/sin θ across a crossing
    // at θ, so CROSS_JOIN_MIN_M = 60 m is a graze under ~19°, never a real crossing.
    //
    // BUG-262 (DEC-495, owner: "match above ground behavior - merge into one road"): neither a bore nor a node the two
    // share exempts a pair. Both used to, and both let a graze through to the X junction: seed 2280440363's two legs of
    // node 0,-1,1 run 116 m within 2·HW in a bore, crossing twice at 3-9°, and shipped two X junctions inside the hill.
    // A pair that shares a node joins only on a crossing stretch clear of that node's throat (MINREG, as the X pass);
    // a stretch that rides from the node is the plan's fork merge, not this backstop's. `sharedEnds(e)` names which of
    // e's two ends sit on a shared node, null when there is none.
    _v2OverlapStretch(S, W, near, sharedEnds = null) {
        const CROSS_JOIN_MIN_M = 60, MINREG = 30
        const thrS = sharedEnds?.(S), thrW = sharedEnds?.(W)
        const out = (e, s, thr) => (thr && ((thr[0] && s < MINREG) || (thr[1] && e.polyCum.at(-1) - s < MINREG)))
            || (e.offCurveSpans || []).some((sp) => s >= sp.s0 - 2 && s <= sp.s1 + 2)
        let best = null, cur = null
        for (let i = 0; i <= S.points.length; i++) {
            const p = S.points[i]
            const h = p && !out(S, S.polyCum[i], thrS) ? _nearestWithinXZ(p.x, p.z, W.points, W.polyCum, near) : null
            if (h && h.d < near && !out(W, h.cum, thrW)) {
                const side = Math.sign((p.x - h.fx) * h.tz - (p.z - h.fz) * h.tx)
                if (!cur) cur = { i0: i, wIn: h.cum, side, crosses: false }
                else if (side && cur.side && side !== cur.side && !cur.crosses) { cur.crosses = true; cur.iX = i; cur.wX = h.cum }
                cur.i1 = i; cur.wOut = h.cum
                continue
            }
            if (cur) {
                cur.len = S.polyCum[cur.i1] - S.polyCum[cur.i0]
                const ok = cur.crosses ? cur.len >= CROSS_JOIN_MIN_M : !sharedEnds
                if (ok && (!best || cur.len > best.len)) best = cur
            }
            cur = null
        }
        return best
    }

    _v2JoinOne(g, f) {
        const decline = (why) => { this._v2MergeSkipped('overlap-join', `${f.sk} x ${f.wk} declined: ${why}`); return false }
        const S = this._network.get(f.sk), W = this._network.get(f.wk)
        if (!S || !W) return decline('an earlier join cut one of the two')
        const MINREG = 30, Rmin = this._params.roadMinTurnRadius
        const L = S.polyCum.at(-1), tLen = W.polyCum.at(-1)
        const plans = []
        for (const en of [{ iL: f.i0, wArc: f.wIn, nAtStart: false }, { iL: f.i1, wArc: f.wOut, nAtStart: true }]) {
            // DEC-471: a crossing stretch that runs to within MINREG of the side road's own end leaves the trunk at
            // the crossing instead (the owner's 2711103901: 164 m doubled, crossing ~20 m before the side's node)
            if (f.iX !== undefined && (en.nAtStart ? L - S.polyCum[en.iL] : S.polyCum[en.iL]) < MINREG) { en.iL = f.iX; en.wArc = f.wX }
            const iP = _nearestVertexAtCum(W.polyCum, en.wArc)
            if (W.polyCum[iP] < MINREG || tLen - W.polyCum[iP] < MINREG) return decline('no trunk left past a T')
            const P = W.points[iP], pid = _promotedId(P.x, P.z), pKey = g.key(pid)
            if (this._promoted.has(pKey) || plans.some((q) => q.pKey === pKey)) return decline('a T already on that vertex')
            if ((en.nAtStart ? L - S.polyCum[en.iL] : S.polyCum[en.iL]) < MINREG) return decline('no side road left past a T')
            const farCell = en.nAtStart ? S.cellB : S.cellA
            const farY = _isPromotedId(farCell) ? this._promoted.get(g.key(farCell))?.pos.y : undefined
            const grade = _trunkGradeAt(W, iP)
            // The tests rank, they never veto: a T always beats no T (the mid-span path's ruling).
            let built = null, bestWhy = null
            for (const RB of [4 * Rmin, 3 * Rmin, 2 * Rmin, Rmin]) {
                const b = this._v2BuildDeparture(S, en.iL, en.nAtStart, P, RB, farY)
                if (!b) continue
                const why = this._v2DepartureAccepts(b, W, P, grade)
                if (!why) { built = b; bestWhy = null; break }
                if (!built || b._score < built._score) { built = b; bestWhy = why }
            }
            if (!built) return decline('no departure builds')
            if (bestWhy) this._v2MergeSkipped('promote-residual', `${f.sk} overlap join shipped as the best available T — ${bestWhy}`)
            plans.push({ T: W, tKey: f.wk, wk0: f.wk, iP, P, pid, pKey, side: S, sideKey: f.sk, nAtStart: en.nAtStart, nKey: null, built, grade })
        }
        if (Math.abs(W.polyCum[plans[0].iP] - W.polyCum[plans[1].iP]) < MINREG) return decline('the two Ts under MINREG apart')
        this._v2CommitMidSpan(g, new Map(), { sideKey: f.sk }, plans)
        this._v2MergeSkipped('overlap-join', `${f.sk} x ${f.wk} joined over ${f.len.toFixed(0)} m`)
        return true
    }

    /**
     * BUG-234 X JUNCTION (DEC-471, owner 2026-11-20). The last assembly backstop: two shipped runs that still cross in
     * plan with no node there, after every promotion and the overlap join. The plan's crossing rung lets some through
     * (an excusing plan that never built, a restored Urquhart side it never sees, a pass-2 crossing, a pair its gates
     * never listed: classes A-F in the ticket), and FEAT-19's at-grade lift then ramps one deck onto the other (279 % at
     * seed 1960791808). Each crossing becomes a four-leg promoted node P on the through run's nearest vertex: the
     * through run is sliced there (_v2SliceRun: its deck does not move) and the other run's two halves are rebuilt as
     * departures landing on P (_v2BuildDeparture re-solves each onto P's deck). Either run may be the through one; the
     * pair whose four mouths accept ships, else the best-ranked (a junction always beats a ramp). The swap is the
     * fallback that builds the 55 m site (1960791808: the shorter road through, the other descending onto it). Where
     * neither road's deck can be reached from the other inside the grade ceiling (1315540905: a side road that would
     * climb 28 m in 56 m, or the through road 43 m in 102 m; no deck between the two solves either) the crossing
     * declines and ships as before: 2 of 45 in the 400-seed census. No road is deleted
     * (DEC-070): +1 node and +2 runs per site. Only a crossing under MINREG from a run's end is not this backstop's (the
     * node there owns it). Two legs of ONE node are no exemption: a T's side road that wanders back across its trunk
     * 47 m out ships a 94 % lift (seed 2080966469). Nor is a bore: FEAT-40 clips every bore clear of a crossing, so no
     * crossing ships grade-separated (DEC-446). Pure in the registered runs, like the overlap join, so window-invariant
     * wherever both runs register.
     */
    _v2JoinCrossings(g) {
        // Terminates: a decline retires its crossing for good, and a cut removes one. A departure's blend could in
        // principle mint a new crossing, so the pass is also capped; the 400-seed census needs at most a handful.
        const declined = new Set(), CAP = 64
        let n = 0
        for (let f = this._v2NextCrossing(declined); f; f = this._v2NextCrossing(declined)) {
            if (++n > CAP) { this._v2MergeSkipped('x-junction', `pass capped at ${CAP} crossings`); return }
            if (!this._v2CrossOne(g, f)) declined.add(f.sig)
        }
    }

    // The first crossing (run-key order) of two different registered runs that no node owns, or null.
    _v2NextCrossing(declined) {
        const MINREG = 30, G = 64
        const grid = new Map()
        for (const [k, e] of this._network) {
            const p = e.points
            if (!p || p.length < 6 || !e.polyCum || !e.clArc || !e.centerline?.slice || !e.cellA || !e.cellB) continue
            for (let i = 0; i < p.length - 1; i++) {
                const s = { runKey: k, i, a0: e.polyCum[i], a1: e.polyCum[i + 1] }
                const x0 = Math.floor(Math.min(p[i].x, p[i + 1].x) / G), x1 = Math.floor(Math.max(p[i].x, p[i + 1].x) / G)
                const z0 = Math.floor(Math.min(p[i].z, p[i + 1].z) / G), z1 = Math.floor(Math.max(p[i].z, p[i + 1].z) / G)
                for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) (grid.get(x + ',' + z) ?? grid.set(x + ',' + z, []).get(x + ',' + z)).push(s)
            }
        }
        let best = null
        for (const arr of grid.values()) for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
            let A = arr[i], B = arr[j]
            if (A.runKey === B.runKey) continue
            if (A.runKey > B.runKey) [A, B] = [B, A]
            const eA = this._network.get(A.runKey), eB = this._network.get(B.runKey)
            const a = eA.points, b = eB.points
            const ix = _segCrossParam(a[A.i].x, a[A.i].z, a[A.i + 1].x, a[A.i + 1].z, b[B.i].x, b[B.i].z, b[B.i + 1].x, b[B.i + 1].z)
            if (!ix) continue
            const sA = A.a0 + (A.a1 - A.a0) * ix.t, sB = B.a0 + (B.a1 - B.a0) * ix.u
            if (Math.min(sA, eA.polyCum.at(-1) - sA) < MINREG || Math.min(sB, eB.polyCum.at(-1) - sB) < MINREG) continue
            const sig = `${A.runKey}|${B.runKey}|${Math.round(ix.x)},${Math.round(ix.z)}`
            if (declined.has(sig)) continue
            if (!best || A.runKey < best.kA || (A.runKey === best.kA && (B.runKey < best.kB || (B.runKey === best.kB && sA < best.sA))))
                best = { kA: A.runKey, kB: B.runKey, sA, sB, sig }
        }
        return best
    }

    _v2CrossOne(g, f) {
        const MINREG = 30, Rmin = this._params.roadMinTurnRadius
        const decline = (why) => { this._v2MergeSkipped('x-junction', `${f.kA} x ${f.kB} declined: ${why}`); return false }
        const eA = this._network.get(f.kA), eB = this._network.get(f.kB)
        // Two runs that already meet at a PROMOTED node N (a T whose side road wanders back across its trunk 47 m out,
        // seed 2080966469; a pair this pass has crossed once) end up tying N and P together by two runs. A side leg's
        // deck reconciles onto its node's through legs, so if each run were the through road at one node and the side
        // road at the other, the two profiles would each wait on the other (an unbounded recursion). So the run that is
        // the through road at N is the through road at P too.
        const shared = [eA.cellA, eA.cellB].find((c) => _isPromotedId(c) && [eB.cellA, eB.cellB].some((d) => g.key(d) === g.key(c)))
        let force = null
        if (shared) {
            const nk = g.key(shared), legs = []
            for (const [k, e] of this._network) for (const atStart of [true, false]) {
                if (g.key(atStart ? e.cellA : e.cellB) !== nk) continue
                const st = this._strandAtEnd(e.points, atStart)
                if (st) legs.push({ ...st, key: k })
            }
            const pair = _throughPair(legs, this._promoted.get(nk)?.axis) || []
            const thr = pair.map((i) => legs[i].key)
            if (thr.includes(f.kA) !== thr.includes(f.kB)) force = thr.includes(f.kA) ? f.kA : f.kB
        }
        let best = null
        // the longer run is tried as the through road first; the other way round wins only on a better rank
        const LA = eA.polyCum.at(-1), LB = eB.polyCum.at(-1)
        const ways = [[f.kA, f.sA, f.kB, f.sB], [f.kB, f.sB, f.kA, f.sA]]
        if (LB > LA) ways.reverse()
        if (force) ways.splice(0, ways.length, ...ways.filter((w) => w[0] === force))
        for (const [tk, tArc, sk, sArc] of ways) {
            const T = this._network.get(tk), S = this._network.get(sk)
            const iP = _nearestVertexAtCum(T.polyCum, tArc), iL = _nearestVertexAtCum(S.polyCum, sArc)
            if (Math.min(T.polyCum[iP], T.polyCum.at(-1) - T.polyCum[iP]) < MINREG) continue
            if (Math.min(S.polyCum[iL], S.polyCum.at(-1) - S.polyCum[iL]) < MINREG) continue
            const P = T.points[iP], pid = _promotedId(P.x, P.z), pKey = g.key(pid)
            if (this._promoted.has(pKey)) continue
            const grade = _trunkGradeAt(T, iP)
            const halves = []
            for (const nAtStart of [false, true]) {
                const farCell = nAtStart ? S.cellB : S.cellA
                const farY = _isPromotedId(farCell) ? this._promoted.get(g.key(farCell))?.pos.y : undefined
                let built = null, why = null
                for (const RB of [4 * Rmin, 3 * Rmin, 2 * Rmin, Rmin]) {
                    const b = this._v2BuildDeparture(S, iL, nAtStart, P, RB, farY)
                    if (!b) continue
                    const w = this._v2DepartureAccepts(b, T, P, grade)
                    if (!w) { built = b; why = null; break }
                    if (!built || b._score < built._score) { built = b; why = w }
                }
                if (!built) break
                halves.push({ nAtStart, built, why })
            }
            if (halves.length < 2) continue
            const score = halves.reduce((s, h) => s + (h.why ? h.built._score : 0), 0)
            if (!best || score < best.score) best = { tk, sk, T, S, iP, P, pid, pKey, grade, halves, score }
            if (!score) break
        }
        if (!best) return decline('no X builds either way')
        const { T, S, iP, P, pid, pKey, halves } = best
        for (const h of halves) if (h.why) this._v2MergeSkipped('promote-residual', `${best.sk} X junction shipped as the best available — ${h.why}`)
        this._network.delete(best.tk); this._network.delete(best.sk)
        // BUG-63: two runs that share a far node would both be g:N:P — the second takes PARALLEL_SUFFIX, never overwrites
        const put = (cA, cB, run) => {
            let k = `g:${g.key(cA)}:${g.key(cB)}`
            const flip = `g:${g.key(cB)}:${g.key(cA)}`
            while (this._network.has(k) || this._network.has(flip + k.slice(flip.length))) k += PARALLEL_SUFFIX
            this._network.set(k, run)
        }
        put(T.cellA, pid, this._v2SliceRun(T, 0, iP, T.cellA, pid))
        put(pid, T.cellB, this._v2SliceRun(T, iP, T.points.length - 1, pid, T.cellB))
        for (const { nAtStart, built } of halves) {
            const cA = nAtStart ? pid : S.cellA, cB = nAtStart ? S.cellB : pid
            put(cA, cB, {
                points: built.pts, arcOrigin: 0, centerline: built.centerline,
                polyCum: built.polyCum, clArc: built.clArc, cellA: cA, cellB: cB,
                tunnelSpans: built.tunnelSpans, offCurveSpans: built.offCurveSpans,
                condemned: S.condemned, rerouted: S.rerouted,
            })
        }
        const ax = T.points[Math.min(iP + 1, T.points.length - 1)].x - T.points[Math.max(iP - 1, 0)].x
        const az = T.points[Math.min(iP + 1, T.points.length - 1)].z - T.points[Math.max(iP - 1, 0)].z, al = Math.hypot(ax, az) || 1
        this._promoted.set(pKey, { id: pid, pos: new THREE.Vector3(P.x, P.y, P.z), gx: best.grade.gx, gz: best.grade.gz, axis: { x: ax / al, z: az / al } })
        this._v2MergeSkipped('x-junction', `${best.sk} x ${best.tk} crossed at (${P.x.toFixed(0)}, ${P.z.toFixed(0)})`)
        return true
    }

    // One half of a split trunk, as an ORDINARY run: exact sub-centerline (constant-curvature
    // primitives cut exactly), the same vertices, arc tables re-based to start at zero. Nothing is
    // re-routed and nothing is re-graded — the through road does not move.
    _v2SliceRun(T, i0, i1, cellA, cellB) {
        const n = i1 - i0 + 1
        const pts = new Array(n)
        const clArc = new Float64Array(n)
        const polyCum = new Float64Array(n)
        const c0 = T.clArc[i0], p0 = T.polyCum[i0]
        for (let i = 0; i < n; i++) {
            pts[i] = T.points[i0 + i].clone()
            clArc[i] = T.clArc[i0 + i] - c0
            polyCum[i] = T.polyCum[i0 + i] - p0
        }
        const clip = (spans, off, lim) => spans
            ? spans.map((s) => ({ s0: Math.max(0, s.s0 - off), s1: Math.min(lim, s.s1 - off) }))
                   .filter((s) => s.s1 - s.s0 > 1e-6)
            : undefined
        const out = {
            points: pts, arcOrigin: 0,
            centerline: T.centerline.slice(c0, T.clArc[i1]),
            polyCum, clArc, cellA, cellB,
            // BUG-77: a run's spans are on the arc it is read on — polyCum where it carries
            // offCurveSpans, clArc otherwise — so a slice clips them on that same arc.
            tunnelSpans: T.offCurveSpans ? clip(T.tunnelSpans, p0, polyCum[n - 1]) : clip(T.tunnelSpans, c0, clArc[n - 1]),
        }
        const off = clip(T.offCurveSpans, p0, polyCum[n - 1])
        if (off && off.length) out.offCurveSpans = off
        if (T.condemned) out.condemned = true
        if (T.rerouted) out.rerouted = true
        return out
    }

    /**
     * BUG-105 loop trim (owner, 2026-11-06, bug105-calls 24 and 25: "detect a loop … and trim it off completely promoting
     * the crossing point to the intersection"). A degree-2 site in rough ground can send its two legs out together and
     * back across each other: the road visits the site and pays a loop for it (+2,000–2,900 cost-m against going
     * straight past, at the owner's two). When every crossing between the two legs' routes closes a loop (site →
     * crossing along both legs) of at most LOOP_TRIM_M, the road is cut at the OUTERMOST crossing: each leg registers from
     * its far end to there, and the crossing becomes a bend node (BEND_K) that the deg-2 connector rounds like any other
     * kink. The site leaves the road. Plan-time and pure — the legs' routes are per-edge pure, so every window cuts the
     * same. A leg the plan already uses (side or winner of a T or mid-span spec at the site or either far end, or a
     * disjoint side) is left to that machinery: those pairs resolve and never ship as loops. 140 census windows: 3
     * trims (844938307, 2502655950, 1227226248) + the owner's 3502246374 just outside them.
     * Returns null, or { id, cut: Map(neighbor key → the arc, on that leg's REGISTERED spelling, of the cut) }.
     */
    _v2LoopTrim(g, drop, wide, nk) {
        const memo = this._v2LoopTrims
        if (memo.has(nk)) return memo.get(nk)
        memo.set(nk, null)
        if (nk.split(',').map(Number)[2] < 0) return null
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        const nbrs = [...(g.adj.get(nk) || [])].filter((o) => !drop.has(nk + '|' + o) && !delF?.has(nk + '|' + o))
        if (nbrs.length !== 2) return null
        const pk = (a, b) => a < b ? a + '|' + b : b + '|' + a
        const spell = this._v2EdgeSpellings(g), legs = []
        for (const o of nbrs) {
            const [c1, c2] = spell.get(pk(nk, o)) || []
            if (!c1) return null
            const cl = this._edgeCenterline(c1, c2, this._v2EdgeDirs(g, drop, g.key(c1), g.key(c2)))
            if (!cl || !(cl.length > 1e-6)) return null
            legs.push({ o, c1, c2, cl, fromEnd: g.key(c2) === nk })
        }
        // arc s measured from the site, on either spelling
        const at = (L, s) => L.cl.pointAt(L.fromEnd ? L.cl.length - s : s)
        // The leg's samples out to `cap` (the first one at or past it included) — the full sampling's own points, so a
        // capped scan tests a subset of the full scan's segment pairs.
        const samp = (L, cap = Infinity) => {
            const n = Math.max(1, Math.ceil(L.cl.length / PROTO_SAMPLE_DS)), o = []
            for (let i = 0; i <= n; i++) { const s = L.cl.length * i / n, p = at(L, s); o.push({ x: p.x, z: p.z, s }); if (s >= cap) break }
            return o
        }
        // Every crossing between the legs: null when one closes a loop past the cap, else the outermost and the maxima.
        const scan = (pa, pb) => {
            let best = null, maxA = 0, maxB = 0
            for (let i = 0; i + 1 < pa.length; i++) {
                if (pa[i + 1].s < 8) continue   // the shared end at the site
                const a = pa[i], rx = pa[i + 1].x - a.x, rz = pa[i + 1].z - a.z
                for (let j = 0; j + 1 < pb.length; j++) {
                    if (pb[j + 1].s < 8) continue
                    const b = pb[j], sx = pb[j + 1].x - b.x, sz = pb[j + 1].z - b.z, den = rx * sz - rz * sx
                    if (Math.abs(den) < 1e-9) continue
                    const t = ((b.x - a.x) * sz - (b.z - a.z) * sx) / den, u = ((b.x - a.x) * rz - (b.z - a.z) * rx) / den
                    if (t < 0 || t > 1 || u < 0 || u > 1) continue
                    const sA = a.s + t * (pa[i + 1].s - a.s), sB = b.s + u * (pb[j + 1].s - b.s)
                    if (sA < 8 || sB < 8) continue
                    if (sA + sB > LOOP_TRIM_M) return null   // a crossing past the cap: not a loop this cuts off
                    maxA = Math.max(maxA, sA); maxB = Math.max(maxB, sB)
                    if (!best || sA + sB > best.sA + best.sB) best = { sA, sB }
                }
            }
            return { best, maxA, maxB }
        }
        // A crossing that closes a loop within the cap lies within LOOP_TRIM_M of the site on BOTH legs, so the near
        // stretches decide whether there is one. Nearly every site has none and stops here; the full scan (a crossing
        // past the cap anywhere declines the trim) runs only for the few that do. Same answer, a fraction of the cost.
        const [A, B] = legs
        if (!scan(samp(A, LOOP_TRIM_M), samp(B, LOOP_TRIM_M))?.best) return null
        const all = scan(samp(A), samp(B))
        // the cut must be outermost on BOTH legs, or the kept parts would still cross
        if (!all?.best || all.best.sA < all.maxA || all.best.sB < all.maxB) return null
        const { best } = all
        // the specs registration acts on (_v2MergeFor, filtered — the raw node table also lists the wyes BUG-105
        // declines, which is what leaves these loops) for every edge at the site and at both far ends
        const mine = new Set(nbrs.map((o) => pk(nk, o)))
        for (const k of [nk, ...nbrs]) for (const o of g.adj.get(k) || []) {
            if (drop.has(k + '|' + o) || delF?.has(k + '|' + o)) continue
            const [e1, e2] = spell.get(pk(k, o)) || []
            if (!e1) continue
            for (const spec of this._v2MergeFor(g, drop, e1, e2) || []) {
                if (mine.has(pk(k, o)) || mine.has(pk(g.key(spec.winner[0]), g.key(spec.winner[1])))) return null
            }
        }
        for (const L of legs) if ((this._v2DisjointFor(g, drop, wide, L.c1, L.c2) || []).length) return null
        // the crossing on the continuous lines: Newton from the sampled hit (p + tA·dA = q + tB·dB)
        let sA = best.sA, sB = best.sB
        for (let it = 0; it < 3; it++) {
            const p = at(A, sA), q = at(B, sB), p1 = at(A, sA + 0.5), q1 = at(B, sB + 0.5)
            const tax = (p1.x - p.x) / 0.5, taz = (p1.z - p.z) / 0.5, tbx = (q1.x - q.x) / 0.5, tbz = (q1.z - q.z) / 0.5
            const den = tbx * taz - tax * tbz
            if (Math.abs(den) < 1e-9) break
            const ex = q.x - p.x, ez = q.z - p.z
            sA += (tbx * ez - tbz * ex) / den; sB += (tax * ez - taz * ex) / den
        }
        const p = at(A, sA), q = at(B, sB)
        if (!(Math.hypot(p.x - q.x, p.z - q.z) < 0.5)) return null
        const out = { id: _bendId((p.x + q.x) / 2, (p.z + q.z) / 2),
            cut: new Map(legs.map((L, i) => { const s = i ? sB : sA; return [L.o, L.fromEnd ? L.cl.length - s : s] })) }
        memo.set(nk, out)
        return out
    }

    // FEAT-13 v2 graph mode: build the Urquhart network into this._network over the band
    // [mx0,mx1]×[mz0,mz1]. _buildUrquhart computes the edge set over band+margin so every undirected edge
    // is emitted identically from any stream center (window-invariant). Each edge with ≥1 in-band endpoint
    // is routed via _edgeCenterline, sampled, graded STANDALONE (the junction reconciliation in
    // _applyJunctionBlend ties shared nodes together), and registered with cellA/cellB = site ids. An
    // incidence map (site-key → runKeys) is built for the junction-grade reconciliation. runKey =
    // "g:<idA>:<idB>" (canonical, from _buildUrquhart's id order).
    _assembleGraphEdges(mx0, mx1, mz0, mz1) {
        // Instrument tallies (world-validate, census scripts) count THIS build, not the instance's
        // lifetime — the network worker's RoadSystem persists across builds.
        this._v2Shoves = this._v2Reroutes = this._v2Infeasible = this._v2Condemned = 0
        this._v2Rung = [0, 0, 0, 0]
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        const g = this._buildUrquhart(mx0, mx1, mz0, mz1)
        // QUAL-21 Stage 2: the degree pass is pure topology, so its drops apply HERE — before any
        // routing — instead of after every edge has already paid for its route search, which is
        // what the retired routed-geometry cull cost (FEAT-68). Doomed edges never register AND
        // never route; g.adj is updated for every dropped pair the streaming graph can see
        // (junction degrees agree with what wide windows build — the old pass's unregistered-edge
        // branch). The warm paths apply the same memoized decisions, and _nodeThroughPairs pairs
        // over this settled adjacency.
        const { drop, wide } = this._degreeDrops(mx0, mx1, mz0, mz1)
        for (const [c1, c2] of g.edges) {
            if (drop.has(g.key(c1) + '|' + g.key(c2))) {
                g.adj.get(g.key(c1))?.delete(g.key(c2)); g.adj.get(g.key(c2))?.delete(g.key(c1))
            }
        }
        const inWindow = this._v2WindowEdges(g, drop, mx0, mx1, mz0, mz1)   // BUG-341: before the settle pass freezes its deletes
        // R4: settle the crossing-rung delete set FIRST (plan pass 1, graph-degree pins). If any
        // deletion flips a node's pin class, everything re-plans on built-degree pins (pass 2:
        // _planRev bumps, plan memos lazily invalidate, delete verdicts stay frozen).
        this._v2PlanTag = null
        if (this._v2SettleDeletions(g, drop, wide, mx0, mx1, mz0, mz1))
            this._v2PlanTag = { rev: this._networkRev, tag: this._networkRev + 0.5 }
        // BUG-55: the pair census, on the settled adjacency (dirs sampled here must match what
        // registration builds). An INSTRUMENT (test/overlap-census.mjs, capture-classify.mjs read it
        // via _v2CensusStampResolved) — nothing in planning reads its result. It profiles at ~8 % of
        // a build, but that is partner sampling the crossing rung needs anyway: deferring it was
        // measured (2026-10-01) to move the cost, not remove it.
        this._v2PairCensus(mx0, mx1, mz0, mz1, g, drop, wide)
        this._proto.nodeInc.clear()
        this._promoted = new Map()
        this._promotedAway = new Set()
        this._v2Restored = new Set()
        const failedReg = new Set()   // FEAT-265: registration routes that came back empty
        this._promotedRoleMemo = null
        this._v2LoopTrims = new Map()
        const addInc = (idKey, runKey) => { const a = this._proto.nodeInc.get(idKey) || this._proto.nodeInc.set(idKey, []).get(idKey); a.push(runKey) }
        const promos = []
        // BUG-179: a chain's winner may END at its nearest fork (the plan's `trunkEnds`) only when every OTHER leg the
        // node plan cedes is really merged — a cession the pair-level checks drop (winner, promotable, a deleted winner)
        // leaves that leg on the node, and the winner's stretch is then its road out. Pure, so every window agrees.
        const trunkEndsOk = (spec, c1, c2) => {
            const wk = [g.key(spec.winner[0]), g.key(spec.winner[1])]
            const nk = [g.key(c1), g.key(c2)].find((k) => wk.includes(k))
            for (const [ck, s2] of this._v2NodeMerges(g, drop, nk, !!spec.legacy)) {
                if (s2 === spec || s2.midSpan) continue
                const [q1, q2] = ck.split('|').map((k) => k.split(',').map(Number))
                const r = (this._v2MergeFor(g, drop, q1, q2) || []).filter((x) => !this._v2DeleteFor(g, drop, wide, x.winner[0], x.winner[1]))
                const s2W = [g.key(s2.winner[0]), g.key(s2.winner[1])]
                if (!r.some((x) => !x.midSpan && x.loserNodeAtStart === s2.loserNodeAtStart
                    && [g.key(x.winner[0]), g.key(x.winner[1])].sort().join() === s2W.sort().join())) return false
            }
            return true
        }
        for (const [c1, c2] of g.edges) {
            if (drop.has(g.key(c1) + '|' + g.key(c2))) continue   // degree-capped: settled spec-time, never routed
            if (!inWindow.has(g.key(c1) + '|' + g.key(c2))) continue   // fully-margin edge: not registered (frontier, like rows pad)
            const A = this._nodePos(c1), B = this._nodePos(c2)
            { const ex = A.x - B.x, ez = A.z - B.z; if (ex * ex + ez * ez <= _mband2) continue }   // degenerate (coincident) edge
            // The delete rung (_v2DeleteFor — BUG-57's crossing invariant, which superseded the
            // BUG-55 tear grades): the longer member of an unsanctioned-crossing pair dies, as does
            // the longer member of a re-converging pair whose endpoints keep a detour. A deleted
            // edge never builds a centerline and never registers; g.adj stays untouched (see the
            // method header for why).
            if (this._v2DeleteFor(g, drop, wide, c1, c2)) continue
            const key = `g:${g.key(c1)}:${g.key(c2)}`
            const cl = this._edgeCenterline(c1, c2, this._v2EdgeDirs(g, drop, g.key(c1), g.key(c2)))
            if (!cl || cl.length < 1e-6) {   // no path on any rung: the Urquhart side it vouched for returns below
                const ka = g.key(c1), kb = g.key(c2)
                failedReg.add(ka < kb ? ka + '|' + kb : kb + '|' + ka)
                continue
            }
            // BUG-105 loop trim: a leg of a trimmed site registers from its far end to the bend, and has no other role
            // (_v2LoopTrim declines a leg the plan uses). The edge leaves the site's end only — directed, like a T's.
            const t1 = this._v2LoopTrim(g, drop, wide, g.key(c1)), t2 = this._v2LoopTrim(g, drop, wide, g.key(c2))
            if (t1 || t2) {
                const s0 = t1 ? t1.cut.get(g.key(c2)) : 0, s1 = t2 ? t2.cut.get(g.key(c1)) : cl.length
                if (!(s1 - s0 > PROTO_SAMPLE_DS)) continue
                const kept = cl.slice(s0, s1)
                kept._v2DirsSpec = cl._v2DirsSpec; kept._v2Dirs = cl._v2Dirs
                const cA = t1 ? t1.id : c1, cB = t2 ? t2.id : c2
                this._registerRun(`g:${_idKey(cA)}:${_idKey(cB)}`, kept, cA, cB)
                if (t1) this._promotedAway.add(g.key(c1) + '|' + g.key(c2))
                if (t2) this._promotedAway.add(g.key(c2) + '|' + g.key(c1))
                continue
            }
            // Conflicting pairs (BUG-53) resolve as T promotions (FEAT-76, below); an edge with no
            // node-merge role checks the DISJOINT planner (BUG-55 shape E), then the shove, before
            // registering plain. (The ceded-strand merge and BUG-55's bundles are gone — QUAL-30.)
            // BUG-55: a spec whose WINNER is deleted never applies — the loser registers on
            // its own line (the conflict died with the winner). Window-invariant: the winner's
            // verdict is winner-local, so every window drops the identical specs; acyclic:
            // _v2DeleteFor never consults other edges' delete verdicts.
            const alive = (spec) => !this._v2DeleteFor(g, drop, wide, spec.winner[0], spec.winner[1])
            const merge = (this._v2MergeFor(g, drop, c1, c2) || []).filter(alive)
            if (merge.length) {
                // FEAT-76: the side road registers PLAIN, full length, on its OWN line — no ceded
                // strand, no taper band. _v2PromoteTs (after this loop, once every route is
                // registered) trims it back to the fork and re-keys it onto a node ON the trunk.
                this._registerRun(key, cl, c1, c2)
                for (const spec of merge) promos.push({ sideKey: key, spec, trunkEnds: !!spec.trunkEnds && trunkEndsOk(spec, c1, c2) })
            }
            else {
                // QUAL-30: a DISJOINT pair (BUG-55 shape E — two runs sharing no node yet carving
                // the same dirt) resolves through the SAME T promotion as everything else. Its spec
                // is already the mid-span shape _v2PromoteMidSpan consumes, and that path never
                // reads a shared node — it works off spec.winner and the variants' wIn/wOut/lIn/lOut
                // alone — so a disjoint pair promotes to two Ts with no machinery of its own. This
                // is what retires _v2RegisterMidSpan, and with it _v2RegisterMerged.
                const dj = (this._v2DisjointFor(g, drop, wide, c1, c2) || []).filter(alive)
                if (dj.length) {
                    this._registerRun(key, cl, c1, c2)
                    promos.push({ sideKey: key, spec: dj[0] })
                }
                else {
                    // BUG-57 rung: a nick-crossed run with no merge-family role registers SHOVED —
                    // deflected clear of its crossing partners (_v2ShoveFor; plan-layer pure).
                    const shove = this._v2ShoveFor(g, drop, wide, c1, c2)
                    if (shove) this._v2RegisterShoved(key, shove.cl ?? cl, c1, c2, shove, g, drop)
                    else this._registerRun(key, cl, c1, c2)
                }
            }
        }
        // FEAT-265 (DEC-401): a failed route puts back the side Urquhart dropped on its account.
        this._v2RestoreDropped(g, drop, wide, this._nodeInBand(mx0, mx1, mz0, mz1), inWindow, failedReg)
        // FEAT-76: promote every planned wye to a T. Assembly-layer only — see _v2PromoteTs.
        this._v2PromoteTs(g, drop, promos)
        // BUG-105: two shipped roads the plan never paired that lie on each other's pavement join with two Ts.
        this._v2JoinOverlaps(g)
        // BUG-234 (DEC-471): two shipped roads that still cross with no node there meet at an X junction.
        this._v2JoinCrossings(g)
        // Node incidence is derived from the REGISTERED network, AFTER promotion: a T changes both
        // the run keys along its trunk and which node the side road starts from, and every consumer
        // of nodeInc (pad planes, strands, leaf tapers) has to see the roads that exist.
        for (const [runKey, e] of this._network) {
            if (!e.cellA || !e.cellB) continue
            addInc(g.key(e.cellA), runKey); addInc(g.key(e.cellB), runKey)
        }
    }

    // FEAT-265 (DEC-401): Urquhart drops each Delaunay triangle's longest side on the promise that the triangle's two
    // shorter sides are roads. A side that fails to route (no path on any rung: a pond's no-go disc walling a node
    // off) breaks that promise, and the dropped side comes back:
    //   - A dropped side d returns iff EVERY triangle that dropped it (≤ 2) has a short side that failed. A triangle
    //     whose two short sides both built still gives d its two-road detour, so d stays dropped.
    //   - "Failed" = a settled-graph edge (not degree-dropped, not a merge-band stub) whose route is empty. Degree
    //     drops and crossing deletes are not failures: each keeps its own detour rule.
    //   - One round: a restored side that fails to route stays dropped and restores nothing in turn.
    //   - A restored side whose profile cannot solve even on the hard-grade rungs stays dropped (a condemned road
    //     refuses the seed, DEC-054), as does one ending at a loop-trimmed site (BUG-105: no road meets there).
    //   - ASSEMBLY ONLY. Restored sides never enter g.adj, so no pin, plan verdict or degree-cap decision moves: a
    //     world with no failed route builds byte-identical to before. They route on CHORD pins at both ends (a pure
    //     fn of the two node positions), sit outside the degree cap (a node may reach 4: connectivity wins, as in the
    //     cap's own detour rule), and _graphDegreeOf counts them (pads, leaf tapers).
    // Window invariance: d is decided wherever it has an in-band endpoint, i.e. wherever it registers. Its triangles
    // are interior to the band graph, and an empty route is a reachability fact about the corridor (every rung's
    // costs are finite and the last rung is unpinned and uncapped), so it does not depend on the pins a window
    // derives. A short side this window does not register is routed here on its base pins: a cache hit when the
    // settle pass routed it, an extra route otherwise. Pure per (seed, site set, routes): the sync path, the network
    // worker and its route workers agree by construction.
    // ponytail: a restored side is still picked by its nodes alone (BUG-341 widened the planned edges only): it is one road
    // in thousands, and deciding by its line would route every dropped side near the box. Widen it here if one vanishes.
    _v2RestoreDropped(g, drop, wide, inBand, inWindow, failedReg) {
        const key = g.key
        const _mband = this._params.roadMergeBand, _mband2 = _mband * _mband
        const known = new Map()
        const failed = (x, y) => {
            const kx = key(x), ky = key(y), pk = kx < ky ? kx + '|' + ky : ky + '|' + kx
            if (failedReg.has(pk)) return true
            if (!g.adj.get(kx)?.has(ky)) return false            // not a planned road (Urquhart-dropped or degree-capped)
            if (inWindow.has(pk)) return false                   // registered here: failedReg holds the answer
            const A = this._nodePos(x), B = this._nodePos(y)
            if ((A.x - B.x) ** 2 + (A.z - B.z) ** 2 <= _mband2) return false
            let f = known.get(pk)
            if (f === undefined) {
                const cl = this._edgeCenterline(x, y, this._v2EdgeDirsBase(g, drop, kx, ky))
                f = !cl || !(cl.length > 1e-6)
                known.set(pk, f)
            }
            return f
        }
        for (const [a, c, apex] of g.urqDropped ?? []) {
            if (!inBand(a) && !inBand(c)) continue
            if (!apex.length || !apex.every((b) => failed(a, b) || failed(b, c))) continue
            if (this._v2LoopTrim(g, drop, wide, key(a)) || this._v2LoopTrim(g, drop, wide, key(c))) continue
            const pa = this._nodePos(a), pc = this._nodePos(c)
            const l = Math.hypot(pc.x - pa.x, pc.z - pa.z)
            const chord = { x: (pc.x - pa.x) / l, z: (pc.z - pa.z) / l }
            const legsInf = this._v2Infeasible || 0
            const legs = this._v2RestoreLegs(g, drop, a, c)
            this._v2Infeasible = legsInf   // the legs' samples replay their own tallies; this side's verdict is its own
            const inf0 = this._v2Infeasible || 0
            const smp = this._v2SampleEdge(a, c, { startDir: chord, goalDir: chord }, g)
            if (!smp || (this._v2Infeasible || 0) > inf0) { this._v2Infeasible = inf0; continue }
            // FEAT-77 for a restored side (DEC-427, option 3): one that grazes a leg of its nodes stays dropped.
            if (this._v2RestoreGrazes(smp, legs, key(a), key(c))) continue
            this._registerRun(`g:${key(a)}:${key(c)}`, smp.cl, a, c)
            this._v2Restored.add(key(a) + '|' + key(c)); this._v2Restored.add(key(c) + '|' + key(a))
        }
    }

    // FEAT-265 clearance (FEAT-77 for a restored side; DEC-427): a restored side is outside the plan layer, so the
    // clearance walk never makes it a loser. Instead a restored side that GRAZES one of the other legs at its two nodes
    // (centers under the graze floor past the geometric throat, the road-clearance random-seed tier: _v2RestoreGrazes)
    // stays dropped; it is never re-routed (a berth re-route put seed 1872706826's 1061 m side on a 32 % pitch and moved
    // the tutorial). The legs are their shipped pass-2 lines (_v2RunSample: pure per edge, so window-invariant).
    // ponytail: legs of the two nodes only — a restored side grazing a non-adjacent road or another restored side is
    // left to the gate; add _v2ClearPartners' chord partners if one shows.
    _v2RestoreLegs(g, drop, a, c) {
        const key = g.key, kA = key(a), kC = key(c)
        const delF = this._v2DelFrozen?.rev === this._networkRev ? this._v2DelFrozen.del : null
        const dropped = (x, y) => (drop && drop.has(x + '|' + y)) || (delF && delF.size && delF.has(x + '|' + y))
        const samples = []
        for (const [nk, n, other] of [[kA, a, kC], [kC, c, kA]]) {
            for (const o of [...(g.adj.get(nk) || [])].sort()) {
                if (o === other || dropped(nk, o)) continue
                const Q = this._v2RunSample(g, drop, n, o.split(',').map(Number))
                if (Q && Q.pts.length) samples.push({ Q, nk })
            }
        }
        return samples
    }

    // Does restored route S (spelled kA → kC) come under the graze floor of a leg past the geometric throat at the node
    // they share? The same walk the clearance pass's graze test makes (bores excluded).
    _v2RestoreGrazes(S, samples, kA, kC) {
        const FLOOR = this._v2ClearPrm().floor
        for (const { Q, nk } of samples) {
            const atA = nk === kA
            const t = this._v2ThroatLen(S, atA, Q)
            for (let i = 0; i < S.pts.length; i++) {
                const s = S.polyCum[i]
                if (atA ? s < t : s > S.L - t) continue
                if ((S.spans || []).some((sp) => s >= sp.s0 - 80 && s <= sp.s1 + 80)) continue
                const h = _nearestWithinXZ(S.pts[i].x, S.pts[i].z, Q.pts, Q.polyCum, 60)
                if (h && h.d < FLOOR) return true
            }
        }
        return false
    }

    /**
     * Sample a centerline into a network run: polyline at PROTO_SAMPLE_DS, design-graded, tunnel-passed,
     * with the arc tables the queries read. Factored out of _assembleGraphEdges so the QUAL-24 deg-2
     * chain merge can register a MERGED centerline through exactly the same path — a merged run must be
     * built the same way an ordinary one is, or it would not be ordinary road.
     */
    _registerRun(key, cl, cellA, cellB) {
        const sample = (curve) => {
            const n = Math.max(1, Math.ceil(curve.length / PROTO_SAMPLE_DS))
            const pts = new Array(n + 1)
            const clArc = new Float64Array(n + 1)
            for (let i = 0; i <= n; i++) {
                const s = curve.length * i / n
                clArc[i] = s
                const p = curve.pointAt(s)
                pts[i] = new THREE.Vector3(p.x, this._coarseH(p.x, p.z), p.z)
            }
            return { n, pts, clArc }
        }
        let { n, pts, clArc } = sample(cl)
        // FEAT-68 (v2): exact profile solve replaces design-grading + the FEAT-40 tunnel pass.
        // Bore stretches come back as FEAT-40-shaped spans (carve-skip + lining + collider through
        // the existing machinery). QUAL-27: bridges are gone from the vocabulary entirely.
        // QUAL-30: the BUG-55 bundled-winner branch is gone with _v2BundleSolve. A bundle existed
        // to bend a winner's profile so the fork DECKS its losers pinned to would agree — and under
        // the T there are no fork decks: the side road pins to the trunk's existing deck at P and
        // the trunk is not asked to move for it. Keeping the bundle would have gone on bending
        // through roads for forks that no longer exist, against FEAT-76's own ruling.
        let tunnelSpans, rerouted = false, condemned = false
        const apron = this._v2ApronEnds(cellA, cellB)
        {
            const inf0 = this._v2Infeasible || 0, miss0 = this._v2ApronMiss || 0
            tunnelSpans = this._v2GradePts(pts, clArc, { apron })
            const draped = (this._v2Infeasible || 0) > inf0
            // BUG-326 (DEC-688): an apron no legal profile holds re-routes on the same rungs; if none holds it the run
            // keeps its unpinned solve (tunnelSpans above), never a condemnation.
            if (draped || (this._v2ApronMiss || 0) > miss0) {
                // ── BUG-56 WORKSTREAM C — NEVER DRAPE ────────────────────────────────────────
                // The ladder above failed at every rung including the ceiling, so _v2GradePts fell
                // back to raw terrain height with 60 m end blends and NO grade bound whatsoever.
                // That drape is where every headline grade number came from: measured 2026-08-27,
                // four edges across the battery reached this line and one of them (g:8,1,0:9,1,0 on
                // seed 6) climbs 62 m in 85 m of arc — 108 %, in a world whose worst SOLVED road is
                // 38 %. Nothing was designed there and nobody checked the result.
                //
                // The failure is the CORRIDOR, not the cap: the profile solver was handed a plan
                // view that forces more climb than any legal profile can absorb. So re-plan it —
                // same search, same field, wGrade priced hard so the corridor buys length instead
                // of pitch — and solve on the new line through the ordinary ladder.
                for (const mult of HARD_GRADE_RUNGS) {
                    const alt = this._edgeCenterline(cellA, cellB, cl._v2DirsSpec, mult)
                    if (!alt || !(alt.length > 1e-6)) continue
                    const s2 = sample(alt)
                    const inf1 = this._v2Infeasible || 0, miss1 = this._v2ApronMiss || 0
                    const ts2 = this._v2GradePts(s2.pts, s2.clArc, { apron })
                    if ((this._v2Infeasible || 0) > inf1 || (this._v2ApronMiss || 0) > miss1) { this._v2Infeasible = inf1; this._v2ApronMiss = miss1; continue }
                    cl = alt; n = s2.n; pts = s2.pts; clArc = s2.clArc; tunnelSpans = ts2
                    rerouted = true
                    this._v2Reroutes = (this._v2Reroutes || 0) + 1
                    break
                }
                this._v2Infeasible = inf0 + (draped && !rerouted ? 1 : 0)   // one tick per EDGE, not per try
                this._v2ApronMiss = miss0 + (draped || rerouted ? 0 : 1)
                if (draped && !rerouted) {
                    // CONDEMNED — not deleted. A drape is evidence the edge was LOAD-BEARING (owner,
                    // 2026-08-27): it only drapes because nothing solved on that corridor, so cutting
                    // it is an improvement only if something else still connects the two nodes. The
                    // run therefore SHIPS, drape and all, carrying a mark. Story mode reads that mark
                    // at run start and advances the seed; free roam keeps the road and the mark, so
                    // the bad stretch is counted and surfaced rather than silently normal.
                    condemned = true
                    this._v2Condemned = (this._v2Condemned || 0) + 1
                }
            }
        }
        const polyCum = new Float64Array(n + 1)
        for (let i = 1; i <= n; i++) polyCum[i] = polyCum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
        const entry = { points: pts, arcOrigin: 0, centerline: cl, polyCum, clArc, cellA, cellB, tunnelSpans }
        if (rerouted) entry.rerouted = true
        if (condemned) entry.condemned = true
        this._network.set(key, entry)
        return pts
    }

    // BUG-57 rung: register a SHOVED run — the pure sample with _v2ShoveFor's lateral deflection
    // applied, profiled through the ordinary ladder. offCurveSpans mark the deflected stretches
    // (points off the primitive centerline: the ribbon sweeps from points and the analytic
    // refine stays off them — the taper-band convention), each owned by the partner it clears,
    // so the censuses and the (j) clearance gate read the residual proximity as intended.
    _v2RegisterShoved(key, cl, cellA, cellB, plan, g, drop) {
        const n = Math.max(1, Math.ceil(cl.length / PROTO_SAMPLE_DS))
        if (plan.pts.length !== n + 1) { this._registerRun(key, cl, cellA, cellB); return }
        const pts = new Array(n + 1)
        const clArc = new Float64Array(n + 1)
        for (let i = 0; i <= n; i++) {
            clArc[i] = cl.length * i / n
            pts[i] = new THREE.Vector3(plan.pts[i].x, this._coarseH(plan.pts[i].x, plan.pts[i].z), plan.pts[i].z)
        }
        // BUG-56 C: a shove whose deflected line cannot be profiled declines to the plain path, which
        // owns the never-drape ladder (re-route, then condemn). Deflecting is a preference; shipping
        // a run nobody graded is not an option, and re-routing a shoved line is meaningless anyway —
        // the deflection is defined against a corridor the re-route would replace.
        const inf0 = this._v2Infeasible || 0
        const tunnelSpans = this._v2GradePts(pts, clArc, { apron: this._v2ApronEnds(cellA, cellB, g) })
        if ((this._v2Infeasible || 0) > inf0) {
            this._v2Infeasible = inf0
            this._v2MergeSkipped('shove', `${key}: deflected profile infeasible`)
            this._registerRun(key, cl, cellA, cellB)
            return
        }
        const polyCum = new Float64Array(n + 1)
        for (let i = 1; i <= n; i++) polyCum[i] = polyCum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
        const offCurveSpans = plan.idxSpans.map(([i0, i1, owner]) => ({ s0: polyCum[i0], s1: polyCum[i1], owner }))
        this._network.set(key, { points: pts, arcOrigin: 0, centerline: cl, polyCum, clArc, cellA, cellB,
                                 tunnelSpans: spansOnPolyCum(tunnelSpans, clArc, polyCum), offCurveSpans })   // BUG-77
        this._v2Shoves = (this._v2Shoves || 0) + 1
    }

    // FEAT-68 (2026-08-19): the QUAL-24 deg-2 chain-merge machinery (_mergeDeg2Chains,
    // _deg2Chains, _mergeChainCenterline, the chainEdgeSpans/chainMembers views) is DELETED.
    // Its load-bearing half — grade agreement at deg-2 joints — is by construction now (every
    // edge pins its ends to _v2NodeHeight); its geometric half — tangent joints — is now the
    // router's own job (canonical approach headings at deg-2 nodes, computed from the settled
    // degree-capped adjacency and enforced as first/last-step direction constraints in the 2.5D
    // corridor search). Runs stay 1:1 with graph edges, which every consumer already assumes.

    // ── Canonical network builder (D-08) ────────────────────────────────────────
    /**
     * Build the canonical valley-trunk network around `center` into this._network — the
     * single source of truth for slicing (08-06), viz (08-07), and queries. Pure data:
     * allocates NO scene lines and applies NO visual y-lift (those are render-only, 08-07);
     * the network y is the raw routed height.
     *
     * Pipeline (FEAT-13 v2): over the streamed macro-cell window, each URQUHART edge between two
     * blue-noise site ids is ONE run keyed "g:<idA>:<idB>" — a pure function of the site pair,
     * band-independent → window-invariant by construction (no COVER overlap split, no loop-removal, no
     * owner-ratio origin). Each edge is graded standalone; shared nodes are reconciled by the junction
     * blend. Each run is stored as this._network["g:<idA>:<idB>"] = { points, arcOrigin:0, centerline,
     * polyCum, clArc, cellA, cellB }, where `centerline` is the edge's exact curvature-bounded primitive
     * curve the ribbon samples and cellA/cellB are its two site ids.
     *
     * Lazy streaming: honors the PROTO_REGEN_MOVE move-threshold and the dirty flag (slider drags are
     * debounced by the caller, main.js). On a real re-stream this._network is cleared
     * and rebuilt; the cache is bounded for endless play. Pure function of
     * (worldSeed, center, params) → identical inputs yield identical polylines.
     *
     * @param {THREE.Vector3} center — stream center (same as terrain stream center)
     * @returns {Map<string, {points: THREE.Vector3[]}>} this._network (also stored on the instance)
     */
    _streamNetwork(center, allowDefer = false) {
        // Lazy gating (viz-independent so it works headless).
        const moved = !this._networkCenter || center.distanceTo(this._networkCenter) > PROTO_REGEN_MOVE
        if (!moved && !this._proto.dirty && this._network.size > 0) return this._network

        // ── Network window signature (D-16 Phase 3) ───────────────────────────────
        // The network is a PURE function of (mz row range, mx band, _generation): the band
        // columns are derived from world coords + the active radius (center_mx ± _bandHalfWidth())
        // and per-row geometry is a pure fn of (mz, band). So if this signature is unchanged since the
        // last build and nothing is dirty, a re-stream would reproduce byte-identical geometry — skip
        // the whole rebuild/re-slice and KEEP every cache (the common case: moving within one 256 m cell).
        const { mx0, mx1, mz0, mz1, sig: bandSig } = this._bandAt(center.x, center.z)
        if (!this._proto.dirty && bandSig === this._lastBandSig && this._network.size > 0 && this._tiles && this._tiles.size > 0) {
            // Identical window → network/slices/profiles all still valid; just track the new center
            // so the next <PROTO_REGEN_MOVE move short-circuits at the lazy gate above.
            this._networkCenter = center.clone()
            this._proto.lastCenter = center.clone()
            return this._network
        }

        // ── PERF-30: stale-until-replaced ────────────────────────────────────────
        // A real rebuild is about to start. On the per-frame path with a network Worker wired and
        // a warm network to keep serving, hand the build to the Worker instead and return the OLD
        // network untouched — geometry, slices, profiles and rev-keyed caches all stay coherent
        // with each other while the replacement builds off-thread; adoptNetwork() swaps atomically
        // when the reply lands (the map's warm-restream pattern, promoted to play). The client
        // dedupes repeat dispatches while one is in flight. A COLD network (size 0) still builds
        // synchronously: nothing coherent exists to keep serving, and the cold flows (spawn
        // resolve, story entry) run behind the loading screen via the client's awaited build.
        if (allowDefer && this._networkDispatch && this._network.size > 0) {
            this._networkDispatch({ x: center.x, z: center.z, radius: this._proto.radius, reason: 'move' })
            return this._network
        }

        this._networkCenter = center.clone()
        this._proto.lastCenter = center.clone()
        this._proto.dirty = false
        this._lastBandSig = bandSig
        // PERF-31 W2.2: a rebuild the caller just PRE-WARMED for exactly this window (the
        // network worker's serialized warm→build) already took its rev bump and CR-02 bounds at
        // beginPrewarmedBuild() — skip both here so the warm's rev-keyed pass-1 plan memos and
        // route cache carry into this build instead of being re-derived/evicted.
        if (this._prewarmCarry) this._prewarmCarry = false
        else {
            this._networkRev++   // real rebuild → invalidate per-run profile/adjacency caches (lazy)
            // Bound the proto caches BEFORE building (CR-02). anchors/cls are pure functions of
            // coords, so a cache miss recomputes the identical value — evicting them is always benign.
            // Doing it pre-build (rather than post-build) makes the result independent of WHEN the
            // size threshold trips, preserving the module's purity contract (a network is a pure
            // function of seed+center+params, caches are memoization only).
            if (this._proto.cls && this._proto.cls.size > 1500) this._proto.cls.clear()
        }
        this._network.clear()
        // D1: do NOT bump _generation here. A positional re-stream produces window-INVARIANT
        // geometry (D-16: the network is a pure function of seed+world-coords+params), so an
        // in-range tile's geometry is identical before and after — rebuilding it is pure waste.
        // _streamNetwork is also called from multiple centers per frame (update() with the view
        // center AND ensureTile()/spawn with a tile center); they ping-pong _networkCenter past
        // PROTO_REGEN_MOVE and would bump generation every frame, forcing a continuous ribbon
        // rebuild + terrain re-carve loop (flicker + FPS collapse). Generation is bumped ONLY on a
        // real ROUTE/PARAM change via invalidateCache() — that is the only path that changes tile
        // geometry, and it is the path the maxGrade/camber sliders take (fixes bug #1 + #6).
        // A real re-stream invalidates the previous slice; _sliceNetwork re-slices on next call.
        this._slicedFrom = null
        if (this._tiles) this._tiles.clear()
        // Junction cache is a pure function of this._network — clear and rebuild on re-stream.
        if (this._junctions) this._junctions.clear()
        this._junctionsRev = -1

        // Per-run profile caches (runProfile/camberProfile) and the run-adjacency cache are keyed by
        // this._networkRev (bumped just above), so this real rebuild lazily invalidates them — no eager
        // clear needed (replaces the old BUG-14 clear-on-restream band-aid). With owner-anchored arc
        // origins (D-16 Phase 2) the arcS↔gradeY domain is window-invariant, so the only thing a real
        // rebuild changes is run EXTENT at the frontier; the rev bump re-derives those lazily.

        // ── Graph edge assembly (FEAT-13 v2) ─────────────────────────────────────
        // Build the URQUHART network into this._network: each undirected edge is routed once (canonical
        // key), sampled, graded STANDALONE, and registered with cellA/cellB = blue-noise site ids.
        // Window-invariant BY CONSTRUCTION — the Delaunay of a fixed point set is unique and the
        // band+margin neighborhood makes interior edges center-independent (no COVER split, no owner-
        // ratio threshold, no loop/self-crossing removal). Each run carries its edge's EXACT primitive
        // centerline (radius ≥ hardR by construction) so the ribbon/carve sample it directly (the BUG-12
        // fold fix), never a Catmull-Rom re-fit. Consumers read cellA/cellB, never a parsed runKey.
        this._assembleGraphEdges(mx0, mx1, mz0, mz1)

        // FEAT-07 Step 2: run the crossing classifier now (bounded + cached) so _crossingsByRun is
        // populated BEFORE any run profile is built — the AT_GRADE mid-span flatten in _buildRunProfile/
        // _buildCamberProfile reads that index. Once per real re-stream; lazy callers (mesh footprints,
        // crossingList()) then hit the identity-guard cache. Within rendered/loaded tiles both crossing
        // strands are always fully in-band (region runsets are identical across centers — the
        // RUNKEY-SET-INVARIANT guarantee), so the flatten is window-invariant where it is consumed; a
        // frontier crossing's short ramp (roadJunctionBlendLength) never reaches loaded geometry.
        this._detectJunctions()
        // FEAT-68 tombstone: the routed-geometry culls (crossing strands + clearance, FEAT-13 +
        // QUAL-14 Part B) used to run HERE and are DELETED — they shredded v2 geometry to a 54%
        // mean largest-component share while preventing no real crossing. The only drop left is
        // the degree cap, applied inside _assembleGraphEdges at spec time, pre-routing.
        // BUG-25 — the window-dependent survivor flip those culls caused — went with them, and was
        // re-measured closed on main 2026-09-21: at all 8 historical fixture centers (seeds 6, 67,
        // 0, testig) the road surface inside the 300 m play disc is identical at r=320/576/1024/1500.
        // _detectJunctions still runs each stream so _crossingsByRun / the flatten see the network
        // that was actually registered.

        // (FEAT-68: the QUAL-24 deg-2 chain merge that ran here is deleted.)

        // FEAT-40: crossings are only known now — a bore span may not contain an AT_GRADE crossing
        // (every crossing reconciles both strands to one Y with no ΔY gate, which would ramp a
        // surface road 30 m down into a bore). Clip bores clear of each crossing; the road there
        // reverts to an open cut and the normal junction reconciliation applies. The chord profile
        // itself stays — only the bore treatment (carve-skip/physics split/tube mesh) is withdrawn.
        this._boreOpenLegsAtUndergroundNodes()
        this._clipTunnelSpansAtCrossings()

        // NOTE (CR-02): no post-build cache eviction. _network is .clear()-ed + rebuilt for the
        // current window at the top of every real re-stream, so its size is window-bounded. The
        // per-connection centerline cache (_proto.cls) is evicted by size above.
        return this._network
    }

    // (Road Overhaul Phase C: _runOwnerAnchor / _canonSegArc deleted. Run identity is the
    // connection's own world key ("g:<idA>:<idB>" today) — band-independent by construction — so the owner-ratio
    // search that picked a world-fixed origin inside a band-truncated whole-row run is unnecessary.)

    // ── Per-tile slicing (D-06 REVISED — C0/C1 seam continuity is FREE) ──────────
    /**
     * Slice the canonical `this._network` continuous polylines into per-tile Catmull-Rom
     * splines stored in `this._tiles` (key "<tileX>,<tileZ>" → segment[]). Because each per-tile
     * spline is a SLICE of ONE continuous parent polyline, consecutive tiles share the exact
     * boundary-crossing point (C0) and — being samples of the same parent geometry — align
     * tangents there (C1). There is NO shared-seam-waypoint / ghost-point machinery (the old
     * approach that failed VERIFICATION.md is gone for good).
     *
     * For each network polyline: walk it segment-by-segment, and wherever the segment crosses a
     * 64 m (CHUNK_SIZE) tile boundary in x or z, insert the exact crossing point (linear
     * interpolation at the integer-boundary coordinate) into BOTH the ending sub-polyline and the
     * starting sub-polyline — so the two adjacent per-tile splines share that exact point. Each
     * sub-polyline is assigned to the tile containing its midpoint. Sub-polylines are de-duplicated
     * (consecutive coincident control points removed — centripetal divide-by-zero guard) and those
     * with < 2 distinct points are skipped. Each kept sub-polyline becomes a
     * `THREE.CatmullRomCurve3(points, false, 'centripetal', 0.5)` — the SAME parameterization as
     * the source network curve (so the slice geometry matches the rendered/source curve).
     *
     * Deterministic: pure function of `this._network` (itself a pure function of seed+coords+params).
     * Idempotent: re-slicing the same network identity is a no-op (memoized via `this._slicedFrom`).
     *
     * @returns {Map<string, {spline: THREE.CatmullRomCurve3, points: THREE.Vector3[], runKey: string, arcS0: number, arcS1: number}[]>} this._tiles
     */
    _sliceNetwork() {
        // Identity guard: re-slicing the identical network is a no-op. _streamNetwork/invalidateCache
        // null this._slicedFrom on any real network change, forcing a re-slice.
        if (this._slicedFrom === this._network && this._tiles.size > 0) return this._tiles

        this._tiles.clear()

        const S = CHUNK_SIZE
        for (const [runKey, entry] of this._network) {
            const points = entry.points
            if (!points || points.length < 2) continue
            // D-16 Phase 2: slice arcS measured from the run's world-deterministic owner anchor,
            // not run[0] — so arcS0/arcS1 (and the runProfile/camberProfile they index) are
            // window-invariant. Matches _buildRunProfile / _buildCamberProfile arcPos[0] = -arcOrigin.
            const arcOrigin = entry.arcOrigin ?? 0

            // Walk the polyline, cutting at every x/z integer-multiple-of-S boundary crossing.
            // `current` accumulates the active sub-polyline; on a cut we push the boundary point to
            // BOTH the closing sub-polyline and the new one (shared C0 point).
            let current = [points[0].clone()]
            // BUG-10 camber continuity: track cumulative XZ run arc-length so each slice records
            // the run-arc at its endpoints. XZ metric matches _buildCamberProfile's arcPos.
            // Without this, arcSOffset defaulted to 0 and camber sawtoothed back to the run start
            // at every tile seam.
            let runArcAtA = (entry.polyCum ? entry.polyCum[0] : 0) - arcOrigin   // run-arc at points[i-1]
            let sliceStartArc = runArcAtA    // run-arc at current[0] (owner-origined)
            const flush = (sliceEndArc) => {
                if (current.length >= 2) this._assignSlice(current, runKey, sliceStartArc, sliceEndArc)
                // start the next sub-polyline at the same boundary point we just closed on
            }
            for (let i = 1; i < points.length; i++) {
                const a = points[i - 1], b = points[i]
                const segLen = Math.hypot(b.x - a.x, b.z - a.z)  // XZ segment length (matches camber arcPos)
                // Collect all boundary crossings along segment a→b, ordered by parametric t∈(0,1).
                const crossings = []
                this._collectCrossings(a.x, b.x, S, (t) => crossings.push(t))
                this._collectCrossings(a.z, b.z, S, (t) => crossings.push(t))
                crossings.sort((p2, q) => p2 - q)
                let prevT = 0
                for (const t of crossings) {
                    if (t <= 1e-9 || t >= 1 - 1e-9) continue        // skip endpoints (no zero-length cut)
                    if (t <= prevT + 1e-9) continue                  // coincident crossings (corner) → one cut
                    const cp = _lerpVec3(a, b, t)
                    current.push(cp)                                  // close current sub-polyline ON the boundary
                    const cpArc = runArcAtA + segLen * t
                    flush(cpArc)
                    current = [cp.clone()]                            // next sub-polyline STARTS on the same point (C0)
                    sliceStartArc = cpArc
                    prevT = t
                }
                current.push(b.clone())
                runArcAtA += segLen
            }
            flush(runArcAtA)  // trailing slice of this run
        }

        this._slicedFrom = this._network
        // The carve memos are keyed by _networkRev, but what they cache is a scan of _tiles — and the
        // rev is bumped (and _tiles emptied) BEFORE this re-slice. A ground query landing in that gap
        // memoized "no road here" under the new rev, and kept answering it after the slices returned.
        this._cellCands = null
        this._hintCache = null
        return this._tiles
    }

    // ── Crossing classifier (FEAT-07/11/13 foundation) ────────────────────────────
    /**
     * Find every inter-run AND self-run XZ crossing in this._network and CLASSIFY each by crossing
     * angle. This is the spine the at-grade pad (FEAT-07), tunnel (FEAT-11) and N-S graph (FEAT-13)
     * steps consume. Every crossing merges FLAT (at grade) — dynamic overpasses were descoped: roads
     * in the woods meet at grade, never float one over another.
     *
     * BROAD PHASE (Design D — kills the old O(runs²×seg²) rescan that cost a 296 ms Ultra stall):
     * bucket every run's segments into CHUNK_SIZE world tiles, then run the narrow-phase seg×seg test
     * ONLY on pairs sharing a bucket. Near-linear in segment count. Run once per build (identity guard).
     *
     * Two outputs, both rebuilt together:
     *   - this._junctions — Map nodeKey "<round x>,<round z>" → { records } (the crossings grouped by
     *       rounded point; the group order drives the AT_GRADE flatten registration).
     *   - this._crossingList — flat per-crossing records (see _recordCrossing); the canonical classifier
     *       output, read via crossingList().
     *
     * CLASSIFICATION (pure fn of the crossing + params):
     *   NEAR_PARALLEL  angle < roadCrossAngleMin  — glancing/duplicate graze, not a junction (box merge).
     *   AT_GRADE       otherwise                  — flatten both strands to one shared pad.
     *
     * Pure function of this._network — deterministic + window-invariant by transitivity (D-16). The
     * SET of crossings over a fixed interior region is identical across stream centers because the runs
     * covering that region are themselves window-invariant (the RUNKEY-SET-INVARIANT guarantee asserted
     * by invariance.mjs); frontier runs differ between centers, so callers compare within a common
     * region (as invariance.mjs / the classifier gate do).
     *
     * @returns {Map<string, object>} this._junctions
     */
    _detectJunctions() {
        // Revision guard: re-detecting the same network is a no-op (this._crossingList stays valid too).
        //
        // PERF (FEAT-43): this guard USED to be `_junctionsFrom === _network && _junctions.size > 0`.
        // The size clause made the memo unreachable in graph mode, where an EMPTY crossing set is the
        // correct and universal answer (QUAL-12: the graph is the sole topology, so mid-span crossings
        // are culled and `_junctions` is legitimately empty). "Empty" was indistinguishable from
        // "not computed", so every caller re-ran the full O(runs × segs) broad+narrow phase.
        // RoadMeshSystem._buildRoadTile calls this on EVERY ribbon tile build, so the cost landed as a
        // per-tile hitch that scales with network size: measured 22 ms/call at the 320 m play radius and
        // 91 ms/call at story mode's 2800 m region radius (node; the browser saw ~4 ms vs ~42 ms per
        // ribbon tile). Keying on _networkRev — the same key every other cache here uses — makes it a
        // real memo: computed once per network revision, in BOTH modes.
        if (this._junctionsRev === this._networkRev) {
            return this._junctions
        }

        this._junctions.clear()
        this._crossingList = []
        this._crossingsByRun = new Map()

        const p = this._params || {}
        const angleMin = p.roadCrossAngleMin

        // ── Broad phase: bucket every run segment into the CHUNK_SIZE tiles its AABB touches. ──
        // Each seg record carries what the narrow phase + classifier need: world endpoints, endpoint Ys,
        // and run-local XZ arc (via polyCum).
        const buckets = new Map()   // packed (tx, tz) → seg[] (numeric key: exact for |tx|,|tz| < 2^20)
        for (const [runKey, entry] of this._network) {
            const pts = entry.points
            if (!pts || pts.length < 2) continue
            const polyCum = entry.polyCum
            for (let i = 0; i < pts.length - 1; i++) {
                const x0 = pts[i].x, z0 = pts[i].z, x1 = pts[i + 1].x, z1 = pts[i + 1].z
                const seg = {
                    runKey, segIdx: i,
                    x0, z0, x1, z1, y0: pts[i].y, y1: pts[i + 1].y,
                    a0: polyCum ? polyCum[i] : i, a1: polyCum ? polyCum[i + 1] : i + 1,
                }
                const txLo = Math.floor(Math.min(x0, x1) / CHUNK_SIZE), txHi = Math.floor(Math.max(x0, x1) / CHUNK_SIZE)
                const tzLo = Math.floor(Math.min(z0, z1) / CHUNK_SIZE), tzHi = Math.floor(Math.max(z0, z1) / CHUNK_SIZE)
                for (let tx = txLo; tx <= txHi; tx++) {
                    for (let tz = tzLo; tz <= tzHi; tz++) {
                        const k = (tx + 1048576) * 2097152 + (tz + 1048576)
                        let arr = buckets.get(k); if (!arr) { arr = []; buckets.set(k, arr) }
                        arr.push(seg)
                    }
                }
            }
        }

        // ── Narrow phase: seg×seg only within a shared bucket; dedup pairs (a seg spans ≥1 bucket). ──
        const seenPairs = new Set()
        for (const arr of buckets.values()) {
            for (let i = 0; i < arr.length - 1; i++) {
                const A = arr[i]
                for (let j = i + 1; j < arr.length; j++) {
                    const B = arr[j]
                    // Skip adjacent segments of the SAME run (they share an endpoint, not a real crossing).
                    if (A.runKey === B.runKey && Math.abs(A.segIdx - B.segIdx) <= 1) continue
                    // Canonical (S before T) so the same pair found via two buckets is recorded once.
                    // The cheap crossing test runs FIRST and only a hit pays for the pair key: ~22k
                    // pairs per build and almost none cross (it is a pure fn of the canonical pair,
                    // so the first sighting records and later ones dedupe exactly as before).
                    const aFirst = A.runKey < B.runKey || (A.runKey === B.runKey && A.segIdx < B.segIdx)
                    const S = aFirst ? A : B, T = aFirst ? B : A
                    const ix = _segCrossParam(S.x0, S.z0, S.x1, S.z1, T.x0, T.z0, T.x1, T.z1)
                    if (!ix) continue
                    const pk = `${S.runKey}#${S.segIdx}|${T.runKey}#${T.segIdx}`
                    if (seenPairs.has(pk)) continue
                    seenPairs.add(pk)
                    // Two legs of ONE node crossing inside that node's hold reach are the junction's
                    // own throat, not a mid-span crossing. The deck hold (_applyJunctionBlend) owns
                    // that ground; the AT_GRADE flatten this would register runs AFTER the hold,
                    // eases the leg toward a straight line through the crossing and kills the
                    // banking the hold just set — measured 2026-09-07 as the last roll residue in
                    // junction-stitch: seed 7 (-573,-428) (a side road wiggling across its trunk
                    // 35 m out), seed 6 (-890,2486) (two legs crossing 10 m out).
                    if (S.runKey !== T.runKey && this._legsOfOneNode(S, T, ix)) continue
                    this._recordCrossing(S, T, ix, angleMin)
                }
            }
        }

        // ── The AT_GRADE flatten index, crossing group by crossing group. ──
        for (const node of this._junctions.values()) {
            // FEAT-19: reconcile the strands of a node so they MEET at the crossing (no step) WITHOUT
            // flattening the through road's slope. Per crossing record, _addCrossingPair leaves the
            // THROUGH/crossbar strand on its grade and eases only the JOINING/upright strand onto the
            // through surface (height + local slope). EVERY crossing merges at grade (overpasses descoped),
            // so every node reconciles — including near-parallel grazes (which otherwise leave a collision
            // step where two overlapping strands sit at different Ys).
            for (const r of node.records) this._addCrossingPair(r)
        }

        this._junctionsRev = this._networkRev
        return this._junctions
    }

    // FEAT-19: classify a crossing record's two strands as THROUGH (interior arc, well away from its own
    // endpoints — the crossbar) vs JOINING (terminating near an endpoint — the upright), then register a
    // grade-LINE flatten for the JOINING strand only. The through strand keeps its gradeY untouched, so the
    // crossing follows the through road's slope instead of collapsing to a level pad. T-junction = one
    // through + one joining; X/4-way = both interior → the steeper is the dominant "through" surface and
    // the other matches it locally (can't preserve both unless they agree). Deterministic (interior test,
    // then steeper |slope|, then lower runKey) → window-invariant. The joining strand eases toward the
    // through strand's CONTACT Y so both still agree at the crossing (C0, no invisible step).
    _addCrossingPair(r) {
        const Rj = this._params.roadJunctionBlendLength
        const lenA = this._network.get(r.runA)?.polyCum?.at(-1) ?? 0
        const lenB = this._network.get(r.runB)?.polyCum?.at(-1) ?? 0
        const throughA = Math.min(r.arcA, lenA - r.arcA) >= Rj
        const throughB = Math.min(r.arcB, lenB - r.arcB) >= Rj
        let aDom
        if (throughA !== throughB) aDom = throughA   // T-junction: the interior (crossbar) strand dominates
        else {                                       // both interior (X) or both terminating: steeper wins
            const sa = Math.abs(r.mA), sb = Math.abs(r.mB)
            aDom = sa > sb || (sa === sb && r.runA <= r.runB)
        }
        if (aDom) {
            // A is through: ease B onto A's surface. slope = A's grade vector (mA·tA) projected onto B's
            // tangent → B lands tangent to the through surface at the contact (matches grade + local slope).
            const slope = r.mA * (r.tAx * r.tBx + r.tAz * r.tBz)
            this._addCrossingByRun(r.runB, r.arcB, r.yA, slope)
        } else {
            const slope = r.mB * (r.tBx * r.tAx + r.tBz * r.tAz)
            this._addCrossingByRun(r.runA, r.arcA, r.yB, slope)
        }
    }

    // Do runs S and T share an endpoint node, with this crossing within JN_HOLD_MAX_SURFACE of it
    // along either run? Pure fn of the two registered runs. See the call site.
    _legsOfOneNode(S, T, ix) {
        const eS = this._network.get(S.runKey), eT = this._network.get(T.runKey)
        if (!eS || !eT || !eS.cellA || !eT.cellA) return false
        const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
        let shared = null
        for (const c of [eS.cellA, eS.cellB]) if (same(c, eT.cellA) || same(c, eT.cellB)) { shared = c; break }
        if (!shared) return false
        const arcS = S.a0 + (S.a1 - S.a0) * ix.t, arcT = T.a0 + (T.a1 - T.a0) * ix.u
        const LS = eS.polyCum[eS.polyCum.length - 1], LT = eT.polyCum[eT.polyCum.length - 1]
        const dS = same(eS.cellA, shared) ? arcS : LS - arcS
        const dT = same(eT.cellA, shared) ? arcT : LT - arcT
        return Math.min(dS, dT) <= JN_HOLD_MAX_SURFACE
    }

    _addCrossingByRun(runKey, arc, nodeY, slope = 0) {
        let arr = this._crossingsByRun.get(runKey)
        if (!arr) { arr = []; this._crossingsByRun.set(runKey, arr) }
        arr.push({ arc, nodeY, slope })   // FEAT-19: nodeY = through-surface CONTACT Y; slope = dGradeY/dArc
    }

    /**
     * Classify one seg×seg crossing and fold it into this._crossingList + the node Map.
     * S/T are seg records (S canonical-first); ix is _segCrossParam's {x,z,t,u}. Pure fn of inputs.
     */
    _recordCrossing(S, T, ix, angleMin) {
        const yA = S.y0 + (S.y1 - S.y0) * ix.t
        const yB = T.y0 + (T.y1 - T.y0) * ix.u
        const arcA = S.a0 + (S.a1 - S.a0) * ix.t
        const arcB = T.a0 + (T.a1 - T.a0) * ix.u

        // Acute angle between the two segment directions.
        const v1x = S.x1 - S.x0, v1z = S.z1 - S.z0, v2x = T.x1 - T.x0, v2z = T.z1 - T.z0
        const l1 = Math.hypot(v1x, v1z) || 1, l2 = Math.hypot(v2x, v2z) || 1
        const dot = Math.abs((v1x * v2x + v1z * v2z) / (l1 * l2))
        const angle = Math.acos(Math.min(1, dot)) * (180 / Math.PI)

        const selfCrossing = S.runKey === T.runKey
        // Overpasses descoped: every crossing merges at grade. Angle only picks the pad style —
        // a shallow graze is a rectangular box merge, a real crossing gets a filleted pad.
        const kind = angle < angleMin ? 'NEAR_PARALLEL' : 'AT_GRADE'

        // FEAT-19: per-strand grade LINE at the crossing — unit XZ tangent (increasing-arc) + longitudinal
        // slope (dGradeY/dArc). The AT_GRADE flatten eases the JOINING strand toward the THROUGH strand's
        // surface (height + slope) instead of a flat scalar, so the through road keeps its grade (no level
        // pad). tA/mA describe strand S (runA), tB/mB strand T (runB). Pure fn of the seg endpoints.
        const tAx = v1x / l1, tAz = v1z / l1, tBx = v2x / l2, tBz = v2z / l2
        const mA = (S.a1 - S.a0) > 1e-9 ? (S.y1 - S.y0) / (S.a1 - S.a0) : 0
        const mB = (T.a1 - T.a0) > 1e-9 ? (T.y1 - T.y0) / (T.a1 - T.a0) : 0

        const posY = (yA + yB) * 0.5
        const record = {
            point: { x: ix.x, y: posY, z: ix.z },
            runA: S.runKey, segA: S.segIdx, arcA, yA, tAx, tAz, mA,
            runB: T.runKey, segB: T.segIdx, arcB, yB, tBx, tBz, mB,
            angle, selfCrossing, kind,
        }
        this._crossingList.push(record)

        // ── Group by rounded crossing point. The group only orders the flatten registrations
        // (_addCrossingPair runs group by group); no pad is ever built from a mid-span crossing — pads
        // come from _detectNodeJunctions.
        const nodeKey = `${Math.round(ix.x)},${Math.round(ix.z)}`
        let node = this._junctions.get(nodeKey)
        if (!node) { node = { records: [] }; this._junctions.set(nodeKey, node) }
        node.records.push(record)
    }

    /**
     * The classifier's canonical output: a flat array of per-crossing classified records (rebuilt with
     * _detectJunctions). See _recordCrossing for the record shape. Pure fn of this._network.
     * @returns {Array<object>}
     */
    crossingList() {
        this._detectJunctions()
        return this._crossingList
    }

    // ── BUG-14 diagnostic (read-only) ────────────────────────────────────────────────
    /**
     * Resolve the road at (wx, wz) EXACTLY as the physics carve path (_sampleCarveWorld)
     * does, and return NUMERIC diagnostics for the frame logger. Read-only — no state mutation.
     *
     * runKeys are hashed to small non-negative ints — the value is opaque; what matters for
     * diagnosis is whether `rk` (resolved run) and `arcS` stay CONTINUOUS across a tile seam.
     *
     * @param {number} wx — world X
     * @param {number} wz — world Z
     * @returns {{ hit:number, rk:number, arcS:number, gradeY:number, pointY:number, lat:number }}
     */
    debugSampleAt(wx, wz) {
        const p             = this._params
        const halfWidth     = p.roadHalfWidth     ?? 5
        const shoulderWidth = p.roadShoulderWidth
        const maxExt        = halfWidth + shoulderWidth + 4
        const hashKey = (k) => {
            if (!k) return 0
            let h = 0
            for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) | 0
            return h & 0x7fffffff
        }
        // The run the WHEELS ride (_resolveRoadSurface — the physics carve's own resolver), so a place
        // capture describes the surface that was actually driven; queryNearest only as the off-road
        // fallback, for a mark beside the road.
        const nr = this._resolveRoadSurface(wx, wz) ?? this.queryNearest(wx, wz, maxExt)
        if (!nr) return { hit: 0, rk: 0, arcS: 0, gradeY: 0, pointY: 0, lat: 0, minR: 9999 }
        const dx = wx - nr.point.x, dz = wz - nr.point.z
        const signedLat = dx * nr.tangent.z - dz * nr.tangent.x
        const arcS = nr.arcS ?? 0
        const runKey = nr.runKey ?? ''
        const gradeY = this.runProfile(arcS, runKey).gradeY
        const camber = this.camberProfile(arcS, runKey)   // banking (rad) — couples runs via seed; gated by restream-invariance
        // BUG-12 diagnostic: local XZ turn radius of THIS run's centerline near the truck, from the
        // continuous-profile tangents at arcS±ds. radius = arc / heading-change. If a ribbon FOLD is
        // seen where minR is still >> halfWidth (e.g. ≥15 m), the fold is NOT the per-run centerline —
        // it's a junction/mesh issue (between two runs), not the spline this run delivers.
        let minR = 9999
        {
            const ds = 4
            const a0 = this.runProfile(arcS - ds, runKey)
            const a1 = this.runProfile(arcS + ds, runKey)
            const dot = Math.max(-1, Math.min(1, a0.tx * a1.tx + a0.tz * a1.tz))
            const dth = Math.acos(dot)               // heading change over 2·ds
            minR = dth > 1e-6 ? (2 * ds) / dth : 9999 // arc / angle
        }
        return {
            hit:    1,
            rk:     hashKey(runKey),
            runKey,                         // the canonical key string (capture/replay diff; rk is its hash)
            arcS,
            gradeY,
            camber,
            pointY: nr.point.y,
            lat:    signedLat,
            minR,
        }
    }

    // ── BUG-12 fix-dev tool: dump real run geometry at a failing corner (read-only) ────
    /**
     * Continuous nearest-point projection of (wx,wz) onto a run's centerline POLYLINE.
     *
     * Unlike queryNearest (which samples the per-tile CatmullRom spline at ~2 m then refines within a
     * ±1-sample bracket — that bracket cannot track the true nearest point where the road curves, so
     * its arcS/signedLat LURCH, tearing the carve surface: the "invisible cliff" that pinned the truck
     * at the lone-pine spawn), this projects onto the raw network segments — the SAME points
     * _buildRunProfile integrates — so the foot point, run-global arcS and signed lateral are all
     * continuous in (wx,wz). arcS = (cumulative chord to foot) − arcOrigin, exactly the runProfile arc
     * domain (arcPos[0] = −arcOrigin, arcPos[i] = arcPos[i−1] + chord).
     *
     * @param {number} [avoidCum=-1] — FEAT-40 rival pass: when ≥ 0, candidates whose chord-cum lies
     *   within ±avoidSep of this value are SKIPPED, so the projection finds the run's next-nearest
     *   DISTINCT pass (self-overlap switchbacks). −1 = normal global-nearest behavior.
     * @param {number} [avoidSep=0]
     * @returns {{ fx,fz, tx,tz, arcS, signedLat, d2 } | null}
     */
    _projectOntoRun(netEntry, wx, wz, avoidCum = -1, avoidSep = 0) {
        const pts = netEntry.points
        const N = pts ? pts.length : 0
        if (N < 2) return null
        const arcOrigin = netEntry.arcOrigin ?? 0
        let bestD2 = Infinity, bestFx = 0, bestFz = 0, bestTx = 1, bestTz = 0, bestCum = 0
        let bestI = 0, bestTclamp = 0
        let cum = 0
        for (let i = 0; i < N - 1; i++) {
            const ax = pts[i].x, az = pts[i].z
            const ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az
            const segLen2 = ex * ex + ez * ez
            const segLen = Math.sqrt(segLen2) || 1e-8
            let t = segLen2 > 1e-12 ? ((wx - ax) * ex + (wz - az) * ez) / segLen2 : 0
            if (t < 0) t = 0; else if (t > 1) t = 1
            const cumT = cum + t * segLen
            cum += segLen
            if (avoidCum >= 0 && Math.abs(cumT - avoidCum) < avoidSep) continue
            const fx = ax + t * ex, fz = az + t * ez
            const ddx = wx - fx, ddz = wz - fz
            const d2 = ddx * ddx + ddz * ddz
            if (d2 < bestD2) {
                bestD2 = d2; bestFx = fx; bestFz = fz
                bestTx = ex / segLen; bestTz = ez / segLen
                bestCum = cumT
                bestI = i; bestTclamp = t
            }
        }
        if (bestD2 === Infinity) return null
        // Terminus overshoot: nearest foot is the run's very first/last vertex AND the query lies
        // longitudinally BEYOND that end (not beside the ribbon). Such a point is off the end of THIS
        // run — its continuation run (junction neighbor) owns the surface there — so reject it rather
        // than carve a bogus endpoint height (the 40 m "topmost" artifact came from accepting these).
        const beforeD = -((wx - pts[0].x) * bestTx + (wz - pts[0].z) * bestTz)
        const afterD  =  ((wx - pts[N - 1].x) * bestTx + (wz - pts[N - 1].z) * bestTz)
        const overBefore = bestI === 0 && bestTclamp === 0 && beforeD > 0
        const overAfter  = bestI === N - 2 && bestTclamp === 1 && afterD > 0
        // overDist (BUG-40): the CONTINUOUS twin of offEnd — how far past this run's own terminus the
        // query lies, longitudinally, in meters (0 when the foot is a genuine in-extent foot). offEnd is
        // a boolean, and any consumer that has to fade a leg out smoothly (the deg-2 connector blend)
        // needs the distance, not the flag: switching on the flag injects exactly the C0 crease this
        // file spends _carveDirtY fighting. Free — both projections are already computed above.
        const overDist = overBefore ? beforeD : overAfter ? afterD : 0
        // sCL: centerline TRUE-arc at the projected foot — the window center for _resolveRoadSurface's
        // analytic refine. clArc[i] is the exact arc-length at polyline vertex i (see _assembleGraphEdges);
        // interpolate by the winning segment's clamped fraction. Falls back to chord-cum (≈ true-arc on
        // straights) if a run predates the analytic centerline (clArc absent).
        const clArc = netEntry.clArc
        let sCL = bestCum
        if (clArc && bestI + 1 < clArc.length) {
            sCL = clArc[bestI] + (clArc[bestI + 1] - clArc[bestI]) * bestTclamp
        }
        return {
            fx: bestFx, fz: bestFz, tx: bestTx, tz: bestTz,
            arcS: bestCum - arcOrigin,
            // signedLat sign convention matches _sampleCarveWorld: (query − foot) cross tangent.
            signedLat: (wx - bestFx) * bestTz - (wz - bestFz) * bestTx,
            d2: bestD2,
            offEnd: overBefore || overAfter,
            overDist,
            sCL
        }
    }

    /**
     * BUG-130: every DISTINCT pass of one run near (wx,wz): each local minimum of the distance along its polyline (the
     * clamped segment projection _projectOntoRun uses), with its PROMINENCE, how far the distance rises between it and
     * the neighboring minimum (Infinity where there is none within the scanned stretch). `cand` (a PERF-25 cell
     * candidate) limits the scan to its segment ranges (anything outside them is beyond the cell's gate); null scans
     * the whole run. Minima farther than maxD are dropped. Each comes back shaped like a _projectOntoRun result
     * (fx,fz,tx,tz,arcS,signedLat,d2,offEnd,sCL) plus d, prom and cum; offEnd: clamped at the run's first or last vertex
     * (BUG-343: a pass that slides off the end of its run is still that pass, not one that vanished).
     */
    _runPassMinima(netEntry, cand, wx, wz, maxD, skipCum = -1) {
        const pts = netEntry.points, N = pts ? pts.length : 0
        const out = []
        if (N < 2) return out
        const ranged = !!cand && cand.pts === pts
        const n = ranged ? cand.segIdx.length : N - 1
        if (_passD.length < n) { _passD = new Float64Array(n * 2); _passT = new Float64Array(n * 2) }
        const D = _passD, T = _passT, sg = ranged ? cand.seg : null, si = ranged ? cand.segIdx : null
        // one pass: each segment's clamped-projection distance (the same maths as _projectOntoRun)
        for (let k = 0; k < n; k++) {
            let ax, az, ex, ez
            if (ranged) { const o = k * 6; ax = sg[o]; az = sg[o + 1]; ex = sg[o + 2]; ez = sg[o + 3] }
            else { ax = pts[k].x; az = pts[k].z; ex = pts[k + 1].x - ax; ez = pts[k + 1].z - az }
            const l2 = ex * ex + ez * ez
            let t = l2 > 1e-12 ? ((wx - ax) * ex + (wz - az) * ez) / l2 : 0
            if (t < 0) t = 0; else if (t > 1) t = 1
            const dx = wx - (ax + t * ex), dz = wz - (az + t * ez)
            D[k] = Math.sqrt(dx * dx + dz * dz); T[k] = t
        }
        // local minima in arc order, with the peak distance since the previous minimum (Infinity across a gap in
        // the ranges); a minimum's prominence is min(peak before it, peak after it) − its distance
        let prevMin = -1, peak = Infinity, cntMin = 0
        const arcOrigin = netEntry.arcOrigin ?? 0, clArc = netEntry.clArc
        let cumFull = 0
        for (let k = 0; k < n; k++) {
            const i = ranged ? si[k] : k
            const contig = k > 0 && (ranged ? si[k - 1] + 1 === i : true)
            if (!contig) peak = Infinity
            else if (D[k] > peak || peak === -Infinity) peak = D[k]
            const left = contig ? D[k - 1] : Infinity
            const right = k + 1 < n && (ranged ? si[k + 1] === i + 1 : true) ? D[k + 1] : Infinity
            const isMin = left >= D[k] && right > D[k] && D[k] <= maxD
            if (!isMin) { if (D[k] > peak) peak = D[k]; continue }
            // close the previous minimum's after-peak, open this one's before-peak
            if (prevMin >= 0) out[out.length - 1].prom = Math.min(out[out.length - 1].prom, peak - out[out.length - 1].d)
            const before = peak
            let ax, az, ex, ez, len, cum
            if (ranged) { const o = k * 6; ax = sg[o]; az = sg[o + 1]; ex = sg[o + 2]; ez = sg[o + 3]; len = sg[o + 4]; cum = sg[o + 5] }
            else {
                for (let jj = cntMin; jj < i; jj++) cumFull += Math.hypot(pts[jj + 1].x - pts[jj].x, pts[jj + 1].z - pts[jj].z)
                cntMin = i
                ax = pts[i].x; az = pts[i].z; ex = pts[i + 1].x - ax; ez = pts[i + 1].z - az; len = Math.sqrt(ex * ex + ez * ez) || 1e-8; cum = cumFull
            }
            const t = T[k], cumT = cum + t * len
            out.push({ k, cumT, d: D[k], prom: before - D[k], ax, az, ex, ez, len, i, t })
            prevMin = k; peak = -Infinity
        }
        // keep the non-winner minima, shaped like a _projectOntoRun result (the caller's rival frame refines it)
        const res = []
        for (const q of out) {
            if (skipCum >= 0 && Math.abs(q.cumT - skipCum) < 1) continue
            const fx = q.ax + q.t * q.ex, fz = q.az + q.t * q.ez, tx = q.ex / q.len, tz = q.ez / q.len
            const sCL = clArc && q.i + 1 < clArc.length ? clArc[q.i] + (clArc[q.i + 1] - clArc[q.i]) * q.t : q.cumT
            res.push({ fx, fz, tx, tz, arcS: q.cumT - arcOrigin, signedLat: (wx - fx) * tz - (wz - fz) * tx,
                       d2: q.d * q.d, offEnd: (q.i === 0 && q.t === 0) || (q.i === N - 2 && q.t === 1), sCL, d: q.d, prom: q.prom, cum: q.cumT })
        }
        return res
    }

    /**
     * PERF-25: windowed twin of _projectOntoRun — identical per-segment maths, but only the cached
     * segment-index ranges of one cell candidate are scanned, and any result farther than the cell's
     * proof gate (√gate2) is dropped. Whenever this returns non-null the result is BIT-IDENTICAL to
     * the full _projectOntoRun (same argmin: see the proof at _resolveCellCands); a null means the
     * full scan's result would have been rejected by every acceptance gate downstream.
     * `cand` = { pts, ranges:[i0,i1,...], cum0:[cumAt(i0)...] } from _resolveCellCands.
     */
    _projectOntoRunRanges(netEntry, cand, wx, wz, avoidCum, avoidSep, gate2) {
        const pts = netEntry.points
        const N = pts ? pts.length : 0
        if (N < 2 || pts !== cand.pts) return this._projectOntoRun(netEntry, wx, wz, avoidCum, avoidSep) // stale guard
        const arcOrigin = netEntry.arcOrigin ?? 0
        let bestD2 = Infinity, bestFx = 0, bestFz = 0, bestTx = 1, bestTz = 0, bestCum = 0
        let bestI = 0, bestTclamp = 0
        // Flat segment table [ax,az,ex,ez,segLen,cumStart]×n — same coordinates, same sqrt, same
        // running-sum cum values as the full scan (built by one walk in _resolveCellCands), so every
        // arithmetic result below is bit-identical to _projectOntoRun's.
        const seg = cand.seg, segIdx = cand.segIdx, nSeg = segIdx.length
        for (let k = 0; k < nSeg; k++) {
            const o = k * 6
            const ax = seg[o], az = seg[o + 1], ex = seg[o + 2], ez = seg[o + 3]
            const segLen = seg[o + 4], cum = seg[o + 5]
            const segLen2 = ex * ex + ez * ez
            let t = segLen2 > 1e-12 ? ((wx - ax) * ex + (wz - az) * ez) / segLen2 : 0
            if (t < 0) t = 0; else if (t > 1) t = 1
            const cumT = cum + t * segLen
            if (avoidCum >= 0 && Math.abs(cumT - avoidCum) < avoidSep) continue
            const fx = ax + t * ex, fz = az + t * ez
            const ddx = wx - fx, ddz = wz - fz
            const d2 = ddx * ddx + ddz * ddz
            if (d2 < bestD2) {
                bestD2 = d2; bestFx = fx; bestFz = fz
                bestTx = ex / segLen; bestTz = ez / segLen
                bestCum = cumT
                bestI = segIdx[k]; bestTclamp = t
            }
        }
        if (bestD2 === Infinity || bestD2 > gate2) return null
        const beforeD = -((wx - pts[0].x) * bestTx + (wz - pts[0].z) * bestTz)
        const afterD  =  ((wx - pts[N - 1].x) * bestTx + (wz - pts[N - 1].z) * bestTz)
        const overBefore = bestI === 0 && bestTclamp === 0 && beforeD > 0
        const overAfter  = bestI === N - 2 && bestTclamp === 1 && afterD > 0
        const overDist = overBefore ? beforeD : overAfter ? afterD : 0   // see _projectOntoRun
        const clArc = netEntry.clArc
        let sCL = bestCum
        if (clArc && bestI + 1 < clArc.length) {
            sCL = clArc[bestI] + (clArc[bestI + 1] - clArc[bestI]) * bestTclamp
        }
        return {
            fx: bestFx, fz: bestFz, tx: bestTx, tz: bestTz,
            arcS: bestCum - arcOrigin,
            signedLat: (wx - bestFx) * bestTz - (wz - bestFz) * bestTx,
            d2: bestD2,
            offEnd: overBefore || overAfter,
            overDist,
            sCL
        }
    }

    /**
     * PERF-25: per-cell resolver candidates — the expensive intermediate of _resolveRoadSurface,
     * cached per (RESOLVE_CELL cell, _networkRev, footHW) and evaluated EXACTLY at each query.
     * For the cell containing (wx,wz), scan the same 3×3 tile block the full resolver scans (same
     * first-seen run order, so tie-breaks are preserved) and record, per run, the contiguous
     * segment-index ranges within rInc of the cell center plus the chord-cum at each range start.
     *
     * BIT-IDENTITY PROOF (why windowed == full for every ACCEPTED candidate): let gate =
     * RESOLVE_ACC_SAFETY·footHW + 1 and rInc = gate + cellDiag/2. Every segment NOT in a window is
     * > rInc from the cell center, hence > gate from any query in the cell. (1) If the windowed
     * best foot has d ≤ gate, the full scan's argmin (d ≤ windowed d ≤ gate) is inside a window, so
     * both scans see it → identical result, including tie order (ascending i over a superset member).
     * (2) If the windowed best has d > gate (or no window exists), the full argmin either equals it
     * or is excluded (d > gate either way) — and no candidate with d > gate is ever accepted
     * downstream (see RESOLVE_ACC_SAFETY), so dropping the run changes nothing. The offEnd flags,
     * sCL, and rival avoid-skip all ride the identical argmin. Queries with excludeKeys (FEAT-40
     * bore retries) bypass the cache and take the full scan.
     */
    _resolveCellCands(wx, wz, footHW) {
        const gate = RESOLVE_ACC_SAFETY * footHW + 1
        let cache = this._cellCands
        if (!cache || cache.rev !== this._networkRev || cache.gate !== gate) {
            cache = this._cellCands = { rev: this._networkRev, gate, map: new Map() }
        }
        const cellX = Math.floor(wx / RESOLVE_CELL), cellZ = Math.floor(wz / RESOLVE_CELL)
        const key = (cellX + 33554432) * 67108864 + (cellZ + 33554432)   // packed (cellX, cellZ): ≤ 2^52, exact
        let cell = cache.map.get(key)
        if (cell !== undefined) return cell
        const cx = (cellX + 0.5) * RESOLVE_CELL, cz = (cellZ + 0.5) * RESOLVE_CELL
        const rInc = gate + RESOLVE_CELL * Math.SQRT1_2   // + half the cell diagonal
        const rInc2 = rInc * rInc
        const qtx = Math.floor(wx / CHUNK_SIZE), qtz = Math.floor(wz / CHUNK_SIZE)
        const seen = new Set()
        const list = []
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const segs = this._tiles.get(`${qtx + dx},${qtz + dz}`)
                if (!segs) continue
                for (const s of segs) {
                    const runKey = s.runKey ?? ''
                    if (seen.has(runKey)) continue
                    seen.add(runKey)
                    const netEntry = this._network.get(runKey)
                    const pts = netEntry?.points
                    if (!pts || pts.length < 2) continue
                    // One full walk per run per cell (amortized over every query the cell serves):
                    // emit a flat table [ax,az,ex,ez,segLen,cumStart] per in-range segment (+ its global
                    // index for offEnd/sCL). segLen/cumStart come from the SAME sqrt + running sum the
                    // full scan computes, so windowed projections reproduce its floats exactly.
                    const flat = [], idx = []
                    let cum = 0
                    for (let i = 0; i < pts.length - 1; i++) {
                        const ax = pts[i].x, az = pts[i].z
                        const ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az
                        const segLen2 = ex * ex + ez * ez
                        const segLen = Math.sqrt(segLen2) || 1e-8
                        let t = segLen2 > 1e-12 ? ((cx - ax) * ex + (cz - az) * ez) / segLen2 : 0
                        if (t < 0) t = 0; else if (t > 1) t = 1
                        const ddx = cx - (ax + t * ex), ddz = cz - (az + t * ez)
                        if (ddx * ddx + ddz * ddz <= rInc2) {
                            flat.push(ax, az, ex, ez, segLen, cum)
                            idx.push(i)
                        }
                        cum += segLen
                    }
                    if (idx.length) list.push({ runKey, pts, seg: Float64Array.from(flat), segIdx: Int32Array.from(idx) })
                }
            }
        }
        cell = list.length ? { list, gate2: gate * gate, byKey: new Map(list.map(c => [c.runKey, c])) } : null
        if (cache.map.size >= RESOLVE_CELL_CAP) cache.map.clear()
        cache.map.set(key, cell)
        return cell
    }

    /**
     * Nearest foot on a run's centerline polyline RESTRICTED to the arc window near a node endpoint
     * (`nodeArc` = 0 or the run length, in the polyCum domain; `win` meters each side). Used by the ruled
     * inter-leg blend (_carveDirtY): a full-run projection picks the globally nearest foot, which on a leg
     * that curves or loops back can JUMP a meter (bimodal minimum) or land hundreds of meters along the run
     * — sampling the leg's grade there tears the blended surface.
     *
     * The window ALONE cannot make the foot continuous: a leg can curve AROUND the gore inside 40 m
     * (min turn radius 8), holding TWO genuine distance-minima at once (seed-6 (132,−744): feet at
     * 0 m and 39.8 m along, grades 5.7 m apart, both limbs really are the adjacent road). An argmin
     * that picks ONE of them flips discontinuously as the query crosses the equidistance locus — a
     * >1 m lateral step in the blended gore (the MAX_LEG_SLOPE guard is too loose to catch a
     * plausibly-graded second limb). So this returns EVERY distance-local-minimum foot in the window
     * (on the continuous frame below, BUG-171), and the caller blends each as its own pseudo-leg: with all limbs
     * contributing simultaneously there is no switch — each foot, gap, and grade varies continuously
     * with the query. Returns an array of { d2, arcS } (ordered along the leg) | null.
     */
    _projectLegNearNode(netEntry, wx, wz, nodeArc, win, legWin) {
        const pts = netEntry.points
        const N = pts ? pts.length : 0
        if (N < 2) return null
        const arcOrigin = netEntry.arcOrigin ?? 0
        // PERF-25: the in-window segment range [i0,i1] and the chord-cum at i0 depend only on
        // (netEntry, nodeArc, win) — the caller caches them per node leg (_legProjWin) so the march
        // below starts at the window instead of walking the whole run polyline to find it. Identical
        // segment sequence → identical local-minimum bookkeeping → identical feet.
        let i0 = 0, iEnd = N - 2, cum = 0
        if (legWin && legWin.pts === pts) {
            if (legWin.i0 > legWin.i1) return null
            i0 = legWin.i0; iEnd = legWin.i1; cum = legWin.cum0
        }
        if (!(legWin && legWin.pts === pts)) {   // no cached window: find the segments overlapping [nodeArc ± win]
            const lo = nodeArc - win, hi = nodeArc + win
            let c = 0, a = -1, b = -2
            for (let i = 0; i < N - 1; i++) {
                const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z) || 1e-8
                if (c + l >= lo && c <= hi) { if (a < 0) { a = i; cum = c } b = i } else if (a >= 0) break
                c += l
            }
            if (a < 0) return null
            i0 = a; iEnd = b
        }
        // BUG-171 (DEC-260): the leg's distance profile is built on a CONTINUOUS frame, so its minima move continuously
        // with the query by construction. The polyline's own nearest point does not: inside a bend each chord holds its
        // own nearest point, the distance along the leg has a kink at every vertex, and the kept foot hopped a chord
        // length (3.5 m) across each vertex's bisector ray (582 census sites, up to 1.46 m). Here the frame's tangent
        // at each vertex is the bisector of its two chords (the chord itself at a run end), interpolated linearly along
        // each chord; positions stay ON the chords (the points runProfile integrates). A foot is where the query is
        // abeam the frame, g(t) = (q − P(t))·T(t) = 0, a quadratic in the chord fraction solved exactly; g is
        // continuous across vertices, so each root is too. g falling through 0 is a minimum (a limb's foot), rising a
        // maximum (the saddle between two limbs); a window end is a foot where g says the distance rises inward.
        // The profile _limbWeight walks is the frame's own distance², D(s) = |q − P(start)|² − 2∫ g ds (a curve with
        // tangent T has d|q − C|²/ds = −2 (q − C)·T), integrated in closed form chord by chord: its stationary points
        // ARE g's roots, so a saddle always stands above the floors beside it. (The chord distance at a root does not:
        // a max root read lower than its min, and the walk flipped a limb's weight 0 → 1 in 0.4 mm.) The sequence of
        // D at the stationary points and the ends is the walk's profile. A pair of roots is born or dies together at
        // a fold with zero prominence, where _limbWeight is 0, so no foot is gained or lost as a step. Each kept foot
        // carries { d2 (its true distance²), arcS, i, t (its chord + fraction, for callers that rebuild its position),
        // q (its index in the sequence), wt }.
        let out = null, ns = 0
        const need = 2 * (iEnd - i0 + 1) + 2
        const seq = _legSeq.length >= need ? _legSeq : (_legSeq = new Float64Array(2 * need))
        const keep = (d2, cumT, ki, kt) => (out ??= []).push({ d2, arcS: cumT - arcOrigin, i: ki, t: kt, q: ns, wt: 1 })
        // The frame depends only on the leg, never on the query: the caller's per-leg window carries it (DEC-261 cost
        // check: built per call it tripled this function's cost, ~3–5 % of a terrain window's build).
        const F = legWin && legWin.pts === pts ? (legWin.frame ??= _legFrame(pts, i0, iEnd)) : _legFrame(pts, i0, iEnd)
        let D0 = 0   // D at this chord's start vertex
        for (let i = i0, o = 0; i <= iEnd; i++, o += 9) {
            const ax = F[o], az = F[o + 1], ex = F[o + 2], ez = F[o + 3], segLen = F[o + 4]
            const t0x = F[o + 5], t0z = F[o + 6], t1x = F[o + 7], t1z = F[o + 8]
            const wx0 = wx - ax, wz0 = wz - az, dtx = t1x - t0x, dtz = t1z - t0z
            // g(t) = (w − t e)·(T0 + t (T1 − T0)) = c + b t + a t²;  D(t) = D0 − 2 L (c t + b t²/2 + a t³/3)
            const c = wx0 * t0x + wz0 * t0z, b = wx0 * dtx + wz0 * dtz - (ex * t0x + ez * t0z), a = -(ex * dtx + ez * dtz)
            if (i === i0) { D0 = wx0 * wx0 + wz0 * wz0; seq[ns] = D0; if (c < 0) keep(D0, cum, i, 0); ns++ }
            let r0 = NaN, r1 = NaN
            if (Math.abs(a) < 1e-12 * segLen) { if (b !== 0) r0 = -c / b }
            else {
                const disc = b * b - 4 * a * c
                if (disc >= 0) {
                    const qq = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(disc))   // the stable pair: qq / a and c / qq
                    r0 = qq / a; r1 = qq !== 0 ? c / qq : NaN
                    if (r1 < r0) { const s = r0; r0 = r1; r1 = s }
                }
            }
            for (let k = 0; k < 2; k++) {
                const t = k ? r1 : r0
                if (!(t >= 0 && t < 1)) continue
                seq[ns] = D0 - 2 * segLen * t * (c + t * (b / 2 + t * a / 3))
                if (2 * a * t + b < 0) { const dx = wx0 - t * ex, dz = wz0 - t * ez; keep(dx * dx + dz * dz, cum + t * segLen, i, t) }
                ns++
            }
            D0 -= 2 * segLen * (c + b / 2 + a / 3)
            if (i === iEnd) {
                seq[ns] = D0
                if (a + b + c > 0) { const dx = wx0 - ex, dz = wz0 - ez; keep(dx * dx + dz * dz, cum + segLen, i, 1) }
                ns++
            }
            cum += segLen
        }
        if (out && out.length > 1) for (const f of out) f.wt = Math.min(_limbWeight(seq, ns, f.q, seq[f.q], -1), _limbWeight(seq, ns, f.q, seq[f.q], 1))
        return out
    }

    // PERF-25: per-leg single-slot projection memo — one _sampleCarveWorld query evaluates the ruled
    // blend for the leg cross-section AND the pad surface at the SAME exact (wx,wz); the second call
    // reuses the first's feet. Exact-key (no quantization); leg records live per _networkRev.
    _projectLegMemo(netEntry, leg, wx, wz) {
        const m = leg._lpq
        if (m && m.wx === wx && m.wz === wz && m.pts === netEntry.points) return m.prs
        const prs = this._projectLegNearNode(netEntry, wx, wz, leg.arc, RULE_NODE_WINDOW,
                                             this._legProjWin(netEntry, leg, RULE_NODE_WINDOW))
        leg._lpq = { wx, wz, pts: netEntry.points, prs }
        return prs
    }

    // PERF-25: build (and cache on the leg record) the _projectLegNearNode segment window for one
    // node leg — the contiguous run of segment indices overlapping [nodeArc−win, nodeArc+win] plus
    // the chord-cum at the first one. Leg records are rebuilt with _detectNodeJunctions per
    // _networkRev; the pts identity check catches a re-streamed network entry at the same rev.
    _legProjWin(netEntry, leg, win) {
        let w = leg._plw
        const pts = netEntry.points
        if (w && w.pts === pts) return w
        const N = pts ? pts.length : 0
        const lo = leg.arc - win, hi = leg.arc + win
        let i0 = -1, i1 = -2, cum0 = 0, cum = 0
        for (let i = 0; i < N - 1; i++) {
            const ex = pts[i + 1].x - pts[i].x, ez = pts[i + 1].z - pts[i].z
            const segLen = Math.sqrt(ex * ex + ez * ez) || 1e-8
            if (cum + segLen >= lo && cum <= hi) {
                if (i0 < 0) { i0 = i; cum0 = cum }
                i1 = i
            } else if (i0 >= 0) break   // window is one contiguous arc interval
            cum += segLen
        }
        w = { pts, i0: i0 < 0 ? 1 : i0, i1, cum0, frame: null }   // frame: _legFrame, built on first use
        leg._plw = w
        return w
    }

    /**
     * QUAL-16: continuous nearest-point projection of (wx,wz) onto a deg-2 kink CONNECTOR arc's
     * centerline polyline (arc.points / arc.polyCum, built in _buildDeg2ArcGeom). Same math as
     * _projectOntoRun but on the cached connector centerline (no run arcOrigin — arc.polyCum starts
     * at 0). Rejects longitudinal overshoot past either anchor (there the continuation run owns the
     * surface, so the arc must not claim it). Returns { fx,fz,tx,tz,arcS,signedLat,d2 } or null.
     */
    _projectOntoDeg2Arc(arc, wx, wz) {
        const pts = arc.points, cum = arc.polyCum, N = pts.length
        if (N < 2) return null
        let bestD2 = Infinity, bestFx = 0, bestFz = 0, bestTx = 1, bestTz = 0, bestCum = 0
        let bestI = 0, bestT = 0
        for (let i = 0; i < N - 1; i++) {
            const ax = pts[i].x, az = pts[i].z
            const ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az
            const segLen2 = ex * ex + ez * ez
            const segLen = Math.sqrt(segLen2) || 1e-8
            let t = segLen2 > 1e-12 ? ((wx - ax) * ex + (wz - az) * ez) / segLen2 : 0
            if (t < 0) t = 0; else if (t > 1) t = 1
            const fx = ax + t * ex, fz = az + t * ez
            const ddx = wx - fx, ddz = wz - fz
            const d2 = ddx * ddx + ddz * ddz
            if (d2 < bestD2) {
                bestD2 = d2; bestFx = fx; bestFz = fz
                bestTx = ex / segLen; bestTz = ez / segLen
                bestCum = cum[i] + t * segLen
                bestI = i; bestT = t
            }
        }
        const overBefore = bestI === 0 && bestT === 0 &&
            ((wx - pts[0].x) * bestTx + (wz - pts[0].z) * bestTz) < 0
        const overAfter  = bestI === N - 2 && bestT === 1 &&
            ((wx - pts[N - 1].x) * bestTx + (wz - pts[N - 1].z) * bestTz) > 0
        if (overBefore || overAfter) return null
        return {
            fx: bestFx, fz: bestFz, tx: bestTx, tz: bestTz,
            arcS: bestCum,
            signedLat: (wx - bestFx) * bestTz - (wz - bestFz) * bestTx,
            d2: bestD2,
        }
    }

    /**
     * Resolve WHICH road the physics carve sits on at (wx,wz) — the nearest run whose footprint contains
     * the point — via the continuous polyline projection, returned in queryNearest's shape so
     * _sampleCarveWorld can consume it. This replaces queryNearest in the carve path.
     *
     * queryNearest answers "nearest centerline of ANY run" by sampling the per-tile spline at ~2 m and
     * refining within a ±1-sample bracket. That bracket cannot track the true nearest point where the
     * road curves, so its arcS/signedLat LURCH (→ same-run carve cliffs, e.g. the 66 cm step at the
     * lone-pine spawn); and at footprint overlaps the discrete sampling flips runs at different heights
     * (→ cross-run cliffs). Projecting onto the raw network segments (_projectOntoRun) makes arcS and
     * signedLat continuous in (wx,wz), and selecting the nearest footprint-INTERIOR run (queryNearest's
     * own interior policy, but continuous) removes both tear classes — the physics surface now tracks
     * the swept visual ribbon (road-mesh.js sweepRibbon, which resolves per-run along ordered points).
     *
     * A height-based "topmost" selection was tried and REJECTED: it teleported the surface onto
     * wrong-height runs that merely pass nearby (a 40 m artifact). Terminus-overshoot candidates
     * (off the end of a run) are also rejected — the junction-neighbor run owns the surface there.
     *
     * Candidates come from the 3×3 tile block (footprint ≤ halfWidth+shoulder ≈ 7.5 m ≪ 64 m tile, so
     * any run that can carve here has a slice in-block). Returns null off all road → raw terrain.
     */
    // excludeKeys (FEAT-40, optional Set<runKey>): candidates to skip — _sampleCarveWorld retries
    // without a bored run when the probe is above its apex, so the next-nearest SURFACE run (e.g. a
    // parallel corridor within the 18 m footprint) can own the point instead of a bore 30 m below.
    /**
     * Analytic frame refinement (corner-facet fix). The polyline projection gives a piecewise-constant
     * tangent that jumps ~19° per 4 m chord on radius-12 corners, faceting the dirt and staircasing
     * collision. Refine onto the run's exact primitive centerline (the SAME curve the visual ribbon
     * samples) so the frame is smooth and the dirt/asphalt seam stops tearing. Returns
     * {fx,fz,tx,tz,arcS} (arcS in the runProfile domain), or null where the polyline frame stands:
     * an offEnd projection (its arcS is clamped to the run end to stay C0 with the sibling arm at the
     * shared anchor, BUG-21) and a run without a centerline. BUG-53 offCurveSpans (T departure band,
     * shove deflection: the points left the centerline, so refining onto it would pull the frame off the
     * carve) get the band's own continuous frame instead (_bandRefine, BUG-154).
     */
    // PERF-43: inside a surface patch (_patchAt) a foot an earlier sample found on this run within PATCH_WARM_M of this
    // point's polyline foot is refined straight from there (_refineFoot's exact line / arc step, one or two poses) instead
    // of the ±6 m grid search — the same foot wherever it is the window's only one, which is everywhere off a bend's inner
    // half. A foot found by the search is added to the patch for the samples after it.
    // BUG-158: near a run end, decide END (polar cap) or INTERIOR by the frame the carve is priced in, not the polyline.
    // The interior frame is the analytic centerline (_refineFrame), whose end ray (the normal at s = 0 or s = length) is
    // not the polyline's: on a run that starts in a 12 m bend the two part by ~3°, and a point between them read the
    // polyline's end cap on one side and the analytic foot 1.4 m in on the other (0.67 m in the gore 25 m off seed
    // 1074499174's node (746, 432)). Decided by the analytic foot, the switch lies on the analytic end ray, where both
    // agree: the foot IS the terminus, arc = the end, |lat| = the radius to the terminus (the cap's lat'). An end's frame
    // takes the analytic end tangent for the same reason (its arc past the end, (p − terminus)·t, is 0 on that ray).
    // Returns pr itself (with the interior frame cached as pr.rf) or a replacement record; no centerline → pr unchanged.
    _reframeEnd(e, pr, wx, wz) {
        if (!e?.centerline || !e.polyCum || !e.points) return pr
        const ao = e.arcOrigin ?? 0, L = e.polyCum[e.polyCum.length - 1], cum = pr.arcS + ao
        if (cum > ANALYTIC_REFINE_WINDOW && cum < L - ANALYTIC_REFINE_WINDOW) return pr
        const f = this._refineFrame(e, pr.offEnd ? { arcS: pr.arcS, sCL: pr.sCL, offEnd: false } : pr, wx, wz)
        if (!f) { if (!pr.offEnd) pr.rf = null; return pr }
        const fc = f.arcS + ao, atStart = fc <= 1e-9, atEnd = fc >= L - 1e-9
        const lat = (wx - f.fx) * f.tz - (wz - f.fz) * f.tx
        if (!atStart && !atEnd) {
            if (!pr.offEnd) { pr.rf = f; return pr }
            return { fx: f.fx, fz: f.fz, tx: f.tx, tz: f.tz, arcS: f.arcS, signedLat: lat, d2: (wx - f.fx) ** 2 + (wz - f.fz) ** 2, offEnd: false, sCL: pr.sCL, rf: f }
        }
        const t = e.points[atStart ? 0 : e.points.length - 1]   // BUG-343: the RUN's end; a trimmed run's centerline goes on past it (5.7 m at 661407489 (1303.1, 1433.0))
        return { fx: t.x, fz: t.z, tx: f.tx, tz: f.tz, arcS: (atStart ? 0 : L) - ao, signedLat: (wx - t.x) * f.tz - (wz - t.z) * f.tx,
                 d2: (wx - t.x) ** 2 + (wz - t.z) ** 2, offEnd: true, sCL: pr.sCL }
    }

    _refineFrame(e, pr, wx, wz) {
        if (!e || pr.offEnd || !e.centerline || !(e.centerline.length > 1e-6) || !e.clArc || !e.polyCum) return null
        const arcOrigin = e.arcOrigin ?? 0
        if (e.offCurveSpans) {
            const a = pr.arcS + arcOrigin
            if (this._inBand(e, a)) return this._bandRefine(e, a, wx, wz)
        }
        const wLo = pr.sCL - ANALYTIC_REFINE_WINDOW, wHi = pr.sCL + ANALYTIC_REFINE_WINDOW
        let hit, s0 = NaN
        const patch = this._patchAt(wx, wz), feet = patch?.feet.get(e.points)
        if (feet) for (const s of feet) if (Math.abs(s - pr.sCL) < PATCH_WARM_M && !(Math.abs(s0 - pr.sCL) <= Math.abs(s - pr.sCL))) s0 = s
        if (s0 === s0) {
            const q = _RF_POSE, s = e.centerline._refineFoot(wx, wz, Math.max(wLo, Math.min(wHi, s0)), wLo, wHi, q)
            const c = Math.cos(q.theta), sn = Math.sin(q.theta)
            // the inner half of a bend (w = 1 + κv < 0.5, _hintHolds' test): near the center of curvature the run is
            // nearly equidistant along the arc and the window's feet are many — the grid search picks the one it picks
            // (a warm foot 0.8 m of arc from it read 154 mm off, seed 759313244 (112.7, 59.0))
            if (1 + q.kappa * ((wx - q.x) * sn - (wz - q.z) * c) >= 0.5) {
                _RF_HIT.s = s; _RF_HIT.x = q.x; _RF_HIT.z = q.z; _RF_HIT.tangent.x = c; _RF_HIT.tangent.z = sn
                _RF_HIT.curvature = q.kappa
                hit = _RF_HIT
            }
        }
        if (!hit) {
            if (s0 === s0) patch.valid = false   // a foot was there and could not be used
            hit = e.centerline.nearest(wx, wz, ANALYTIC_REFINE_DS, wLo, wHi)
            if (hit && patch) { if (feet) feet.push(hit.s); else patch.feet.set(e.points, [hit.s]) }
        }
        if (!hit) return null
        // Remap analytic TRUE-arc → polyline chord-arc (the runProfile/camberProfile domain), then
        // origin-shift. clArc↔polyCum are the paired per-run arrays; _interpArcTable is the same
        // helper the ribbon uses in the opposite direction (chord→true).
        // k + the arc to either end of the foot's primitive (lo ≤ 0 ≤ hi): a reused frame re-projects exactly only on
        // its own primitive (_curvedOffset, _hintHolds).
        // PERF-43: and not into a departure band (its own frame, _bandRefine): a reuse 0.4 m short of one read 5 mm off.
        const cl = e.centerline, pi = cl._locate(hit.s).i
        let lo = cl.starts[pi] - hit.s, hi = cl.starts[pi + 1] - hit.s
        if (e.offCurveSpans) for (const [a, b] of this._bandInfo(e).spans) {
            const sa = _interpArcTable(e.polyCum, e.clArc, a) - hit.s, sb = _interpArcTable(e.polyCum, e.clArc, b) - hit.s
            if (sa >= 0) hi = Math.min(hi, sa); else if (sb <= 0) lo = Math.max(lo, sb)
        }
        const f = { fx: hit.x, fz: hit.z, tx: hit.tangent.x, tz: hit.tangent.z, k: hit.curvature, lo, hi,
                    arcS: _interpArcTable(e.clArc, e.polyCum, hit.s) - arcOrigin }
        return this._bareJoinFrame(e, f, wx, wz)
    }

    /**
     * BUG-230: near a BARE degree-2 join (no connector) the ribbon's sections are framed on FEAT-10's weld (runFrameAt:
     * the analytic tangent eased to the join's bisector over roadJoinWeldLength), so the two runs' end sections
     * coincide. Physics projected the same point perpendicular to the analytic tangent instead: on a kink the two runs'
     * sections then overlapped on its inside, the surface stepped where ownership flipped by overlap × edge grade
     * (0.10 m at 4.6°) and the drawn ribbon sat up to 8 cm under it. Here the frame is re-solved on the ribbon's own
     * section: the arc s whose welded normal line passes through (wx, wz) (a few fixed-point steps; the weld turns
     * slowly). So physics and the mesh share one cross-section by construction. Joins a connector covers keep the
     * analytic frame (the strip is what is drawn there). The reused-hint window closes (lo = hi = 0): the frame is not
     * the primitive's own, so a neighbor re-solves rather than offsets it.
     */
    _bareJoinFrame(e, f, wx, wz) {
        const key = this._entryKeyOf(e)
        if (!key) return f
        let pc = this._runProfileCache?.get(key)
        if (!pc || pc.rev !== this._networkRev) { this.runProfile(f.arcS, key, _BJ_RP); pc = this._runProfileCache.get(key) }
        const w = pc?.weld
        if (!w || !((w.wS?.bare && f.arcS - w.aS < w.Rw) || (w.wE?.bare && w.aE - f.arcS < w.Rw))) return f
        const ao = e.arcOrigin ?? 0
        let s = f.arcS, q = null
        for (let it = 0; it < 4; it++) {
            q = e.centerline.pointAt(_interpArcTable(e.polyCum, e.clArc, s + ao))
            this._ribbonTangentAt(s, key, _BJ_RP)
            const along = (wx - q.x) * _BJ_RP.tx + (wz - q.z) * _BJ_RP.tz
            const sN = Math.max(w.aS, Math.min(w.aE, s + along))
            if (Math.abs(sN - s) < 1e-4) break
            s = sN
        }
        q = e.centerline.pointAt(_interpArcTable(e.polyCum, e.clArc, s + ao))
        this._ribbonTangentAt(s, key, _BJ_RP)
        return { fx: q.x, fz: q.z, tx: _BJ_RP.tx, tz: _BJ_RP.tz, k: f.k, lo: 0, hi: 0, arcS: s }
    }

    // BUG-230: network entry → its run key (memoized per network revision).
    _entryKeyOf(e) {
        if (this._entryKeyRev !== this._networkRev || !this._entryKeys) {
            this._entryKeys = new Map()
            for (const [k, v] of this._network) this._entryKeys.set(v, k)
            this._entryKeyRev = this._networkRev
        }
        return this._entryKeys.get(e)
    }

    /**
     * BUG-154: a departure band's CONTINUOUS frame. In a BUG-53 band the points have left the centerline, so the analytic
     * refine is declined — and the nearest CHORD's own frame was a staircase: the owning segment flips at every vertex
     * (at the bisector on the inside of a bend; on the outside as the next chord's foot leaves the vertex), so physics
     * stepped 0.2–0.43 m at the pavement edge on 2654449719's band while the drawn ribbon ran smooth. Here each vertex's
     * tangent is the bisector of its two chords (the centerline's own tangent where a vertex still sits on it), interpolated
     * linearly along each chord; positions stay ON the chords (the points _buildRunProfile integrates). _bandFrameAt samples it at a polyline cum (runFrameAt's band frame — the
     * ribbon); _bandRefine finds the foot of (wx,wz) on it (physics). On one chord "perpendicular to the interpolated
     * tangent" is a quadratic in the chord fraction, solved exactly; the nearest root over the chords around the
     * nearest-chord foot `cum` wins. The frame is continuous across vertices, so the foot is too wherever the root is
     * unique (|lat| below the band's turn radius, ~15 m on the tightest measured band). null → the polyline frame stands.
     */
    // Per run (cached by entry): which vertices still sit ON the centerline (they take its analytic tangent, so the band
    // frame meets the analytic frame exactly there), and each band widened out to the nearest such vertex — the switch
    // between the two frames happens where they coincide in both position and tangent, so it carries no step.
    _bandInfo(e) {
        const c = (this._bandInfoCache ??= new WeakMap()).get(e)
        if (c) return c
        const pts = e.points, pc = e.polyCum, n = pts.length, onCL = new Uint8Array(n)
        for (let k = 0; k < n; k++) { const q = e.centerline.pointAt(e.clArc[k]); onCL[k] = Math.hypot(q.x - pts[k].x, q.z - pts[k].z) < 0.01 ? 1 : 0 }
        const spans = e.offCurveSpans.map((csp) => {
            let a = this._bandSeg(pc, csp.s0), b = Math.min(n - 1, this._bandSeg(pc, csp.s1) + (pc[this._bandSeg(pc, csp.s1)] < csp.s1 - 1e-9 ? 1 : 0))
            while (a > 0 && !onCL[a]) a--
            while (b < n - 1 && !onCL[b]) b++
            return [pc[a], pc[b]]
        })
        // PERF-49: each vertex's band tangent, worked out once per run (re-deriving them per call was ~10 % of an airborne step
        // beside a junction: every tread sample's resolve re-derived the same five chords' ten tangents).
        const tx = new Float64Array(n), tz = new Float64Array(n)
        for (let k = 0; k < n; k++) {
            if (onCL[k]) { const t = e.centerline.tangentAt(e.clArc[k]); tx[k] = t.x; tz[k] = t.z; continue }
            let x = 0, z = 0
            if (k > 0) { const dx = pts[k].x - pts[k - 1].x, dz = pts[k].z - pts[k - 1].z, l = Math.hypot(dx, dz) || 1; x += dx / l; z += dz / l }
            if (k < n - 1) { const dx = pts[k + 1].x - pts[k].x, dz = pts[k + 1].z - pts[k].z, l = Math.hypot(dx, dz) || 1; x += dx / l; z += dz / l }
            const l = Math.hypot(x, z) || 1
            tx[k] = x / l; tz[k] = z / l
        }
        const info = { onCL, spans, tx, tz }
        this._bandInfoCache.set(e, info)
        return info
    }

    _inBand(e, cum) {
        if (!e.offCurveSpans || !e.centerline || !e.clArc || !e.polyCum) return false
        for (const [a, b] of this._bandInfo(e).spans) if (cum >= a && cum <= b) return true
        return false
    }

    _bandSeg(pc, cum) { return _bracket(pc, cum) }

    _bandFrameAt(e, cum, out) {
        const pts = e.points, pc = e.polyCum, i = this._bandSeg(pc, cum)
        const u = Math.min(1, Math.max(0, (cum - pc[i]) / ((pc[i + 1] - pc[i]) || 1e-9)))
        const T = this._bandInfo(e), Ax = T.tx[i], Az = T.tz[i]
        const tx = Ax + (T.tx[i + 1] - Ax) * u, tz = Az + (T.tz[i + 1] - Az) * u, l = Math.hypot(tx, tz) || 1
        out.x = pts[i].x + (pts[i + 1].x - pts[i].x) * u; out.z = pts[i].z + (pts[i + 1].z - pts[i].z) * u
        out.tx = tx / l; out.tz = tz / l
        return out
    }

    _bandRefine(e, cum, wx, wz) {
        const pts = e.points, pc = e.polyCum, i0 = this._bandSeg(pc, cum)
        let best = null, bestD2 = Infinity
        const T = this._bandInfo(e), TX = T.tx, TZ = T.tz   // PERF-49: the run's cached vertex tangents
        const root = (i, Dx, Dz, u) => {
            if (!(u >= -1e-9 && u <= 1 + 1e-9)) return
            const fx = pts[i].x + Dx * u, fz = pts[i].z + Dz * u, d2 = (wx - fx) ** 2 + (wz - fz) ** 2
            if (d2 < bestD2) { bestD2 = d2; best = { i, u: Math.min(1, Math.max(0, u)) } }
        }
        for (let i = Math.max(0, i0 - 2); i <= Math.min(pts.length - 2, i0 + 2); i++) {
            const Ax = TX[i], Az = TZ[i]
            const qx = wx - pts[i].x, qz = wz - pts[i].z, Dx = pts[i + 1].x - pts[i].x, Dz = pts[i + 1].z - pts[i].z
            const Bx = TX[i + 1] - Ax, Bz = TZ[i + 1] - Az
            // (q − u·D) · (A + u·B) = 0  ⇔  a·u² + b·u + c = 0
            const a = -(Dx * Bx + Dz * Bz), b = qx * Bx + qz * Bz - (Dx * Ax + Dz * Az), c = qx * Ax + qz * Az
            if (Math.abs(a) < 1e-9) { if (Math.abs(b) > 1e-12) root(i, Dx, Dz, -c / b) }
            else { const disc = b * b - 4 * a * c; if (disc >= 0) { const r = Math.sqrt(disc); root(i, Dx, Dz, (-b - r) / (2 * a)); root(i, Dx, Dz, (-b + r) / (2 * a)) } }
        }
        if (!best) return null
        const f = this._bandFrameAt(e, pc[best.i] + (pc[best.i + 1] - pc[best.i]) * best.u, this._bandOut ??= {})
        // lo = hi = 0: a band frame turns along its chords, so it is no line or arc and _curvedOffset cannot re-project a
        // reused hint on it — _hintHolds then holds only at the resolve point itself. (Without them the resolve defaulted
        // the primitive to ±Infinity and a hint was reused as a straight line: 48 mm off at a band's deck edge, PERF-42.)
        return { fx: f.x, fz: f.z, tx: f.tx, tz: f.tz, lo: 0, hi: 0, arcS: pc[best.i] + (pc[best.i + 1] - pc[best.i]) * best.u - (e.arcOrigin ?? 0) }
    }

    // The resolver's footprint half-width: endHW = carveHalfWidth + maxEmbankmentToe, plus DEEP_BANK_TOE_EXTRA. One
    // definition, because the PERF-25 cell cache is keyed by it: _runGradeAt scans the same cells (PERF-42), and a second
    // gate would thrash it.
    //  · BUG-15 (fill): the footprint must reach the MESH carve extent (carveHalfWidth + shoulderWidth, carveHalfWidth =
    //    halfWidth + carveExtraWidth capped at minRadius — same as terrain.js _buildCarveTable), not just halfWidth +
    //    shoulderWidth. Otherwise the physics resolver returns "no road" across the outer fill embankment the mesh
    //    raised, and the car falls through it.
    //  · FEAT-10: the embankment reaches carveHalfWidth + roadMaxEmbankmentToe (capped apron), so the footprint extends
    //    to the SAME toe — otherwise a wheel on the far fill embankment returns "no road" and drops through the dirt.
    //  · FEAT-40: the interior footprint must reach the deep-bank toe (base cap + extension) or the outer half of a deep
    //    cut wall resolves "no road" and the mesh/physics bank truncates to raw mid-slope. The BUG-21 offEnd apex-sliver
    //    gate deliberately stays at the BASE footprint (endHW): widening the radial fallback would resurrect the "run
    //    merely ending ~40 m off the query" teleport artifact it exists to reject.
    _resolveFootHW() {
        const p = this._params
        const endHW = Math.min(p.roadHalfWidth + p.roadCarveExtraWidth, p.roadMinTurnRadius) + p.roadMaxEmbankmentToe
        return endHW + DEEP_BANK_TOE_EXTRA
    }

    _resolveRoadSurface(wx, wz, excludeKeys = null) {
        if (!this._tiles || !this._network) return null
        const p = this._params
        const footHW = this._resolveFootHW()

        // Select the NEAREST footprint-interior run by true lateral distance (queryNearest's interior
        // policy), but via the continuous polyline projection so arcS/signedLat don't lurch at curves.
        // (Height-based "topmost" selection was tried and rejected — it teleported the surface onto
        // wrong-height runs that merely pass nearby.) Where genuinely overlapping runs at different
        // heights remain, this leaves at most a localized crease, not the old sampled-spline cliff.
        let bestLat = Infinity, bestPr = null, bestRunKey = ''
        // FEAT-40 / BUG-64: EVERY interior run and run end within reach is kept — the losers become
        // rivals whose earthwork _carveCrossSectionBlended unions with the winner's, so neither the
        // ownership flip nor a change of second-nearest run is a step.
        const inter = [], ends = []
        // BUG-21: terminal-vertex sliver fallback. At a shared hairpin apex BOTH continuation arms treat
        // the wedge just beyond the anchor as off-their-end (_projectOntoRun offEnd), so the primary
        // interior pass finds nothing and the surface pops to raw terrain (the +0.6 m jolt). Collect
        // offEnd candidates whose foot is the terminal vertex and that lie within footHW RADIALLY of it
        // (pr.d2 ≤ footHW² — a radial gate, NOT lateral-only: a run merely ending ~40 m off the query
        // has a small perpendicular lat but a large d2, so the radial gate still rejects the old
        // "topmost" 40 m artifact offEnd was added to kill). Used only if nothing interior wins; the
        // candidate's arcS is already clamped to the run end, so runProfile gives the endpoint gradeY —
        // C0 with the sibling arm, which shares the anchor (synced run-end camber, BUG-19/QUAL-05).
        let bestEndD2 = Infinity, bestEndPr = null, bestEndRunKey = ''
        // PERF-42: any run kept OUT of reach here that a point HINT_REACH_M away could take in (a vertex-clamped foot's
        // lateral can sit at cos 29° of its distance — the RESOLVE_ACC_SAFETY note), for the `solo` proof below.
        const nearR = footHW / Math.cos(29 * Math.PI / 180) + HINT_REACH_M
        let nearOut = false
        const consider = (runKey, pr) => {
            pr = this._reframeEnd(this._network.get(runKey), pr, wx, wz)   // BUG-158: end or interior by the analytic frame
            // QUAL-30: the ceded-ownership exclusion is gone with cededSpans. A wye's loser had
            // the winner's course verbatim over its ceded stretch, so both runs' points competed
            // for surface ownership on the same ground and the loser had to stand down. A promoted
            // T's side road does not exist there, so there is nothing to arbitrate.
            const latDist = Math.abs(pr.signedLat)
            if (pr.offEnd) {   // BUG-21 apex-sliver candidate (radial gate, weakest priority)
                // BUG-57: the gate widened endHW → footHW as part of the polar-cap continuation
                // (see below) — the extra ring only ever carries bank-toe weights, so the ~40 m
                // teleport artifact the old tight gate rejected stays rejected (W(footHW) ≈ 0).
                if (pr.d2 <= footHW * footHW) {
                    ends.push({ runKey, pr })
                    if (pr.d2 < bestEndD2) { bestEndD2 = pr.d2; bestEndPr = pr; bestEndRunKey = runKey }
                } else if (pr.d2 <= nearR * nearR) nearOut = true
                return
            }
            if (latDist > footHW) { if (pr.d2 <= nearR * nearR) nearOut = true; return }
            inter.push({ runKey, pr })
            if (latDist < bestLat) { bestLat = latDist; bestPr = pr; bestRunKey = runKey }
        }
        // PERF-25: cell-candidate fast path — same runs, same order, windowed projection (bit-identical
        // for every accepted candidate; see _resolveCellCands proof). FEAT-40 bore retries (excludeKeys)
        // take the full scan: they are rare and the exclusion set would poison a shared cache entry.
        const cands = excludeKeys ? undefined : this._resolveCellCands(wx, wz, footHW)
        if (cands !== undefined) {
            if (!cands) return null   // no run within reach of this cell — full scan finds nothing too
            for (const c of cands.list) {
                const netEntry = this._network.get(c.runKey)
                if (!netEntry) continue
                const pr = this._projectOntoRunRanges(netEntry, c, wx, wz, -1, 0, cands.gate2)
                if (pr) consider(c.runKey, pr)
            }
        } else {
            const qtx = Math.floor(wx / CHUNK_SIZE), qtz = Math.floor(wz / CHUNK_SIZE)
            const seen = new Set()
            for (let dx = -1; dx <= 1; dx++) {
                for (let dz = -1; dz <= 1; dz++) {
                    const segs = this._tiles.get(`${qtx + dx},${qtz + dz}`)
                    if (!segs) continue
                    for (const s of segs) {
                        const runKey = s.runKey ?? ''
                        if (seen.has(runKey)) continue
                        seen.add(runKey)
                        if (excludeKeys && excludeKeys.has(runKey)) continue
                        const netEntry = this._network.get(runKey)
                        if (!netEntry) continue
                        const pr = this._projectOntoRun(netEntry, wx, wz)
                        if (pr) consider(runKey, pr)
                    }
                }
            }
        }
        // BUG-21: fill the apex sliver — and BUG-57: continue it as a POLAR CAP. The fallback
        // used to be a binary accept/reject at an endHW radial gate, which was invisible while
        // every junction wedge had a sibling leg's interior footprint over it — but the crossing
        // rung can delete the leg whose corridor covered the wedge (a 3-leg junction degrading to
        // a sharp 2-leg corner), and then the gate boundary ships as a wall: full deck at 17.9 m,
        // raw at 18.2 m (measured 87 m second-difference in a deep cut, carve-mesh-smoothness
        // red). Instead, the terminus now acts as a point around which the run's lateral
        // cross-section ROTATES: consumers price the wedge at an effective lateral of
        // max(perpendicular lat, radial distance to the terminus) — continuous with the interior
        // bank across the end-ray (both sides read the same ~18 m lateral there) and falling to
        // the ordinary toe (W → 0) by footHW. Applied in _carveCrossSectionBlended so mesh ==
        // physics inherit it from one place.
        let endRadial
        // BUG-64: also when the end is radially NEARER than the interior winner — a far run whose
        // toe stops short of here must not suppress the polar cap of the run that ends right here
        // (seed 20 (1748,418): the outside of an anchor bend went to raw between two runs' ends,
        // a 5.9 m notch, because a third road 22 m off held the point with no carve).
        if (bestEndPr && (!bestPr || bestEndD2 < bestLat * bestLat)) {
            bestPr = bestEndPr; bestRunKey = bestEndRunKey
            endRadial = Math.sqrt(bestEndD2)
        }
        if (!bestPr) return null

        // Default to the polyline frame (the apex-sliver offEnd fallback and any run lacking a centerline
        // stay on it). fx/fz/tx/tz/arcS come straight from the selected _projectOntoRun result.
        let fx = bestPr.fx, fz = bestPr.fz, tx = bestPr.tx, tz = bestPr.tz, arcS = bestPr.arcS, k = 0, lo = -Infinity, hi = Infinity

        // Analytic frame refinement (_refineFrame). Both carve consumers (terrain _buildCarveTable,
        // physics _sampleCarveWorld) rebuild signedLat/arcSEff from point+tangent, so they inherit it.
        const ce = this._network.get(bestRunKey)
        const hit = bestPr.rf !== undefined ? bestPr.rf : this._refineFrame(ce, bestPr, wx, wz)
        if (hit) ({ fx, fz, tx, tz, arcS, k = 0, lo = -Infinity, hi = Infinity } = hit)   // k, lo, hi: for a reused hint (_hintHolds)

        // FEAT-40 rival passes: every DISTINCT competing carve field — the winning run's own other passes
        // (self-overlap switchbacks, BUG-130), every other interior RUN, and every
        // run END in reach (BUG-64). Each keeps its projection AT this point plus its tangent frame, so
        // _carveCrossSectionBlended re-projects it LIVE (a hint reused for analyticNormal's ±0.5 m
        // offsets must still see each bank's true slope — the BUG-83 lesson); an end also keeps its
        // terminal vertex for the polar-cap radius. (The polyline foot is NOT the perpendicular foot
        // under a smoothed tangent, so the frame is anchored here, not there.) offEnd self-passes and
        // passes beyond the interior footprint don't count.
        const rivals = []
        const rivalOf = (runKey, q, end) => {
            // Same analytic frame the winner gets, or the flip between them is a step (0.45 m at 27 m
            // out on a seed-7 bend, chord vs centerline).
            const f = end ? null : q.rf !== undefined ? q.rf : this._refineFrame(this._network.get(runKey), q, wx, wz)
            return f
                ? { runKey, arcS: f.arcS, lat: (wx - f.fx) * f.tz - (wz - f.fz) * f.tx, x0: wx, z0: wz, tx: f.tx, tz: f.tz, k: f.k ?? 0, end: null }
                : { runKey, arcS: q.arcS, lat: q.signedLat, x0: wx, z0: wz, tx: q.tx, tz: q.tz, end: end ? { x: q.fx, z: q.fz } : null }
        }
        // Each run in reach gives its nearest pass (inter / ends) and, BUG-130, EVERY other pass of its own (each other local
        // minimum of its distance), faded IN (rv.m) by distance before footHW and, one that is not its run's nearest, by its
        // prominence or its tie with that nearest, so none is gained or lost as a step.
        // BUG-343: of every run, not of the winner's alone. A road that comes back past a junction it ends at has two passes
        // there; listed only while its run won, the higher one's bank went out as a wall where a neighbor took over (5.7 m
        // in 5 cm at 2148063619 (-1607.9, 1288.0)), and again where the run's own nearest pass flipped to its end.
        const passes = (c, end) => {
            const e = this._network.get(c.runKey), dN = Math.sqrt(c.pr.d2)
            if (c.pr !== bestPr) {
                const m = _rivalSmooth((footHW - (end ? dN : Math.abs(c.pr.signedLat))) / RIVAL_FADE_D)
                if (m > 0) { const rv = rivalOf(c.runKey, c.pr, end); rv.m = m; rivals.push(rv) }
            }
            for (const p of this._runPassMinima(e, cands ? cands.byKey.get(c.runKey) : null, wx, wz, footHW, c.pr.arcS + (e.arcOrigin ?? 0))) {
                const m = _rivalSmooth((footHW - p.d) / RIVAL_FADE_D)
                    * Math.max(_rivalSmooth(p.prom / RIVAL_PROM_M), _rivalSmooth(1 - (p.d - dN) / RIVAL_TIE_M) * _rivalSmooth(p.prom / TIE_PROM_M))
                if (!(m > 0)) continue
                const q = this._reframeEnd(e, p, wx, wz), rv = rivalOf(c.runKey, q, q.offEnd)
                rv.m = m; rivals.push(rv)
            }
        }
        for (const c of inter) passes(c, false)
        for (const c of ends) passes(c, true)

        // PERF-42 SOLO: no other carve field reaches the disc HINT_REACH_M round here — no rival, no other run or run end
        // that could fade in (distance moves at most as far as the point does), the winner's toe beyond the disc. A
        // resolve anywhere in the disc then has the same winner and, unless the winner's OWN run passes again there
        // (_soloPassFree checks that at the point), no rivals: the carve is the winner's own cross-section at that
        // point's lateral and arc, which _hintHolds re-projects exactly on the winner's primitive. So off the deck a solo
        // resolve is reused across the disc. Before, every tread sample there resolved afresh (57 a wheel): the
        // shoulder cost a wheel twice the deck — the bench's physics spike seconds.
        const solo = cands && ce && !endRadial && !bestPr.offEnd && rivals.length === 0 && inter.length === 1 && ends.length === 0
            && !nearOut && bestLat + HINT_REACH_M < footHW ? { footHW, cum: bestPr.arcS + (ce.arcOrigin ?? 0) } : null

        // camberSign = 1: the projection uses the run's own canonical polyline direction (arcS increases
        // along it), so run-frame camber maps to the world frame directly (no E→W slice reversal here).
        return {
            point:      new THREE.Vector3(fx, this.runProfile(arcS, bestRunKey, _CD_RP).gradeY, fz),
            tangent:    new THREE.Vector3(tx, 0, tz),
            runKey:     bestRunKey,
            arcS:       arcS,
            camberSign: 1,
            kappa:      k,   // PERF-39: the winner's curvature at its foot (0 off the analytic frame), for _curvedOffset,
            primLo:     lo,  //   and the arc back / on to the ends of its primitive (±Infinity off it), for _hintHolds
            primHi:     hi,
            qx: wx, qz: wz,  //   and the point it was resolved at
            rivals,
            solo,        // PERF-42: { footHW, cum } when reusable off the deck within HINT_REACH_M (_hintHolds), else null
            endRadial,   // BUG-57: set only on an apex-sliver fallback hit — the polar-cap radius
        }
    }

    // Carve-radius nearest-run query — the run-match the physics carve path uses. Exposed so a caller
    // doing several samples in a tiny neighborhood (terrain.analyticNormal's ±0.5 m finite differences,
    // queryContacts' height+normal for one wheel) can find the run ONCE and pass it back as a hint to
    // _sampleCarveWorld for every offset, instead of re-running the tile scan ~5× per wheel-contact.
    // (That redundancy is the "lag only when wheels touch the ground" symptom: ~5 full queries/wheel/
    // substep, but ONLY when in contact — analyticNormal is skipped airborne.)
    // Memoized by quantized position + networkRev so the physics death-spiral can't explode the cost:
    // a slow frame makes the fixed-timestep accumulator dispatch up to ~15 outer steps × 4 suspension
    // substeps × (4 wheels), all calling queryContacts → carveHint at NEARLY the same wheel position
    // (the spiral fires when the truck is ~stationary). queryNearest is O(slices in the 3×3 tile block),
    // which BALLOONS on tight switchbacks (many road arms per tile) — so those ~300 calls/frame at full
    // cost are the 5fps lock that only a slow CPU on a switchback hits (and that recovers airborne, when
    // no wheel is in contact). 0.1 m cells: a wheel's substeps (sub-cm apart) share one query; distinct
    // wheels (≥1.6 m apart = 16 cells) and distinct runs never collide. Pure fn of (pos, rev) → a hit is
    // identical to a fresh query at the cell; rev-cleared (re-stream) and size-bounded.
    carveHint(wx, wz) {
        if (!this._hintCache || this._hintCache.rev !== this._networkRev) {
            this._hintCache = { rev: this._networkRev, map: new Map() }
        }
        const m = this._hintCache.map
        // 0.05 m cells: the death-spiral fires when the truck is ~STATIONARY (a slow frame dispatches
        // many catch-up steps at one spot), so even a tiny cell fully collapses it — while keeping the
        // cached-run position error small during normal driving (≤0.05 m → grade error sub-cm), which
        // bounds rest-height drift well under the penetration tolerance. Wheels (≥1.6 m = 32 cells) and
        // distinct runs never share a cell.
        // Numeric key (a string key cost ~0.07 µs more per lookup, ~800 lookups/step): packed
        // (qx, qz) with each offset by 2^25 and qx scaled by 2^26, so the key stays ≤ 2^52 and every
        // cell is distinct for |coord| < 1,677 km. (2^26 × 2^27 overflows 2^53 and merges cells.)
        const key = (Math.round(wx * 20) + 33554432) * 67108864 + (Math.round(wz * 20) + 33554432)
        let nr = m.get(key)
        if (nr === undefined) {
            // Continuous-projection road resolver, NOT queryNearest — see _resolveRoadSurface.
            nr = this._resolveRoadSurface(wx, wz)
            // Cap raised with the per-sample hint (main.js queryContacts): the footprint stencil
            // asks for nine distinct cells per wheel per query, so 128 thrashed and lost the reuse
            // the memo exists for.
            if (m.size > 1024) m.clear()
            m.set(key, nr)
        }
        return nr
    }

    // ── Phase 9: Analytic carve world sampler (SURF-04) ──────────────────────────────
    /**
     * Sample the road carve at a world-space position (wx, wz) for use in analyticHeight.
     * Returns { blendW, gradeY } or null if no road is near.
     *
     * The blend formula is byte-identical to the _buildCarveTable inner loop (SURF-05 height-agreement requirement).
     *
     * NOTE: does NOT receive or call terrain — the caller (analyticHeight) already has the
     * raw height and passes rawAmp separately to avoid infinite recursion.
     *
     * @param {number} wx     — world X
     * @param {number} wz     — world Z
     * @param {number} rawAmp — raw terrain height at (wx,wz), amplitude already applied (meters)
     * @param {object|null|undefined} [nrHint] — precomputed carveHint(wx,wz) result. When provided
     *   (incl. null), it is used in place of a fresh queryNearest and the point is PROJECTED onto that
     *   run (arcSEff/signedLat) — so the 4 offsets of one normal share one tile scan, accurately
     *   (projection error over ±0.5 m on radius≥8 m is sub-mm; no position quantization → no stepping).
     * @returns {{ blendW: number, gradeY: number } | null}
     *
     * Pure function of (wx, wz, roadSystem, params, rawAmp) — deterministic (D-16).
     */
    // PERF-39: does a REUSED resolve still describe (wx, wz) exactly? The caller resolves afresh (the mesh's own
    // per-point answer) where it would not:
    //  · OFF the winner's deck, anywhere but the resolve point itself. There the rivals' banks blend in with weights
    //    (rv.m) frozen at the resolve point, and rivals that fade in nearby are missing: 0.2 m of tread depth 0.37 m
    //    away on a switchback bank (seed 7). ON the deck rivals are never blended (_carveCrossSectionBlended).
    //    BUG-343: this let the carveHint memo's own 5 cm through, on the reading that a weight moves little in 5 cm. Beside
    //    a bend's center it moved 0.38 → 0.06 (1.79 m of height). A sample that close to its hub is 1 in ~50 of a tread's.
    //  · in the inner half of a bend: near a hairpin's center the nearest foot jumps round the arc. BUG-343: a SOLO frame on
    //    the straight before the arc has curvature 0, so that test cannot see the arc: the bend's circle itself is asked
    //    (_inBendCircle; a line's frame reused where a fresh resolve lands on the arc read 26.7 mm off, seed 759313244).
    //  · past the end of the winner's primitive: _curvedOffset is exact on one line / arc only (8 mm of tread depth at
    //    an arc→line joint).
    //  PERF-42: except a SOLO resolve (_resolveRoadSurface) within HINT_REACH_M of where it was made, where its run does
    //  not pass again (_soloPassFree) — no rival there.
    //  PERF-43: a run-END winner (BUG-21) is on its deck only within halfWidth RADIALLY of its terminus (the polar cap's
    //  lateral, _carveCrossSectionBlended) — its perpendicular lateral called a point 18 m out "on the deck" and reused
    //  it across a winner flip (2.75 m off at seed 759313244 (187.8, 1227.3)).
    _hintHolds(nr, wx, wz) {
        const dx = wx - nr.point.x, dz = wz - nr.point.z, v = dx * nr.tangent.z - dz * nr.tangent.x
        const q2 = (wx - nr.qx) ** 2 + (wz - nr.qz) ** 2
        const vEff = nr.endRadial !== undefined ? Math.max(Math.abs(v), Math.hypot(dx, dz)) : Math.abs(v)
        if (vEff > this._params.roadHalfWidth && q2 > 1e-10
            && !(nr.solo && q2 <= HINT_REACH_M * HINT_REACH_M && !this._inBendCircle(wx, wz) && this._soloPassFree(nr, wx, wz))) return false
        if (nr.primLo === undefined) return true
        if (1 + nr.kappa * v < 0.5) return false
        const a = _curvedOffset(dx * nr.tangent.x + dz * nr.tangent.z, v, nr.kappa).a
        return a >= nr.primLo && a <= nr.primHi
    }

    // PERF-42: no other pass of a solo winner's own run within reach of (wx, wz) — the self-pass rivals a resolve here
    // would find. Checked at the point, not proven at the resolve: near a bend's center of curvature the run is nearly
    // equidistant along the bend, so a point a meter off the resolve can see two passes where it saw one (seed
    // 1768572700 (144, 745): 12 m inside the start of a 12 m bend, a 0.14 m step). One walk of the run's segments.
    _soloPassFree(nr, wx, wz) {
        const e = this._network.get(nr.runKey), cands = e && this._resolveCellCands(wx, wz, nr.solo.footHW)
        return !!cands && this._runPassMinima(e, cands.byKey.get(nr.runKey), wx, wz, nr.solo.footHW, nr.solo.cum).length === 0
    }

    // PERF-43: the per-wheel surface patch — the road context worked out ONCE at a wheel's hub for every sample within
    // PATCH_R of it (the tread solve's ~65, world-contacts.js). analyticHeight takes it where it took a carveHint.
    // THE RULE: every search in the carve stack (so far: a centerline foot) starts from the nearest answer an
    // earlier sample of the same patch found; the first sample in the disc searches and fills it. So the context is
    // worked out once per wheel and each sample pays only its own local maths — and a sample's answer is still the one a
    // fresh evaluation gives (the same foot, refined from nearer), which test/hint-reuse.mjs holds to 2.5 mm everywhere.
    // `valid` stays true while every sample is served (false once a sample had to search past a held answer).
    surfacePatch(hx, hz, queryY, out) {
        out.patch = true; out.hx = hx; out.hz = hz; out.qy = queryY; out.valid = true
        const feet = out.feet ??= new Map()
        feet.clear()
        // The hub's resolve through carveHint's memo: the tunnel-wall test asks it at the same hub (world-contacts.js), so
        // one resolve serves both (a resolve of its own here was a second full resolve per wheel query, +10 % at seed
        // 759313244's spikes). Its feet seed the patch: each analytic foot's true arc from its runProfile-domain arcS.
        const nr = out.nr = this.carveHint(hx, hz)
        out.surface = this.surfaceAt(hx, hz, nr)   // FEAT-423: one surface per tire, read at its hub
        const foot = (runKey, arcS) => {
            const e = this._network.get(runKey)
            if (!e?.clArc || !e.polyCum || !e.points) return
            const s = _interpArcTable(e.polyCum, e.clArc, arcS + (e.arcOrigin ?? 0))
            const l = feet.get(e.points); if (l) l.push(s); else feet.set(e.points, [s])
        }
        if (nr) {
            if (nr.endRadial === undefined) foot(nr.runKey, nr.arcS)
            for (const rv of nr.rivals) if (!rv.end) foot(rv.runKey, rv.arcS)
        }
        return out
    }

    // The active patch for a sample at (wx, wz): only within PATCH_R (+ margin) of its hub, so a lazy build that runs
    // inside a sample at points of its own (a pad's spline bake, _buildPadSurface) cannot read a wheel's context.
    _patchAt(wx, wz) {
        const pa = this._patch
        return pa && (wx - pa.hx) ** 2 + (wz - pa.hz) ** 2 <= PATCH_REACH2 ? pa : undefined
    }

    _sampleCarveWorld(wx, wz, rawAmp, nrHint, queryY) {
        if (!nrHint?.patch) return this._sampleCarve(wx, wz, rawAmp, nrHint, queryY)
        this._patch = nrHint
        try { return this._sampleCarve(wx, wz, rawAmp, nrHint.nr, queryY) } finally { this._patch = undefined }
    }

    _sampleCarve(wx, wz, rawAmp, nrHint, queryY) {
        const p             = this._params
        const halfWidth     = p.roadHalfWidth     ?? 5
        const clearanceMargin = p.roadClearanceMargin

        // Continuous-projection road resolver replaces queryNearest in the carve path —
        // see _resolveRoadSurface. nrHint (from carveHint) is already a _resolveRoadSurface result.
        // NB (QUAL-16 × FEAT-40 × junction pad): nr may be null on the open-side pad rim or the
        // bend-outside void (outside every run footprint) — the deg-2 connector overlay AND the
        // junction-pad carve below still cover those points, so do NOT early-return on a null nr.
        let nr = (nrHint !== undefined) ? nrHint : this._resolveRoadSurface(wx, wz)
        if (nr && nr === nrHint && !this._hintHolds(nr, wx, wz)) nr = this._resolveRoadSurface(wx, wz)

        // FEAT-40 bore ownership: a run in a bore span only owns probes BELOW its apex (a wheel in
        // the tube). Anything else — a probe on the hill overhead, or a Y-less caller (mesh carve
        // table, props, camera; their undefined comparison is false) — falls through to the next-
        // nearest SURFACE run (parallel corridors sit within the 18 m resolver footprint), or to raw
        // terrain if no other run claims the point. Without the retry, walking a surface road beside
        // a bore snapped the carve to "raw hill" mid-shoulder (a 7 m collision step, road-smoothness).
        let _excl = null
        while (nr) {
            const adx = wx - nr.point.x, adz = wz - nr.point.z
            const ao = _curvedOffset(adx * nr.tangent.x + adz * nr.tangent.z, adx * nr.tangent.z - adz * nr.tangent.x, nr === nrHint ? (nr.kappa ?? 0) : 0)
            const aArc = (nr.arcS ?? 0) + ao.a, aLat = ao.l
            if (!this.boreSpanAt(nr.runKey ?? '', aArc)) break
            const topY = this.runProfile(aArc, nr.runKey, _CD_RP).gradeY + p.tunnelBoreRadius
            // In the bore: this run owns the probe. BUG-299: only within the tube + its mound (rm); beside it a probe is on
            // the hill and reads the skin the mesh draws (the floor's cross-section there was an invisible bank, 8 m off).
            if (queryY < topY && Math.abs(aLat) < p.tunnelBoreRadius + BORE_MOUND_M) break
            // FEAT-40: skin probe over a bore — mouth-funnel notch (no decal/pothole overlay:
            // this is the cutting face over the tube, not a drivable deck).
            const notch = this._boreSkinCS(nr, aArc, aLat, rawAmp, queryY, wx, wz)
            if (notch) return notch
            ;(_excl ??= new Set()).add(nr.runKey ?? '')
            if (_excl.size > 3) { nr = null; break }     // stacked-bore backstop
            nr = this._resolveRoadSurface(wx, wz, _excl)
        }

        // ── QUAL-07: leg-corridor carve (the shared cross-section) — null when nr is null or beyond toe ──
        let cs = null, latDist = Infinity, side = 1, arcSEff = 0, runKey = ''
        if (nr) {
            const dx = wx - nr.point.x
            const dz = wz - nr.point.z
            const tx = nr.tangent.x, tz = nr.tangent.z
            // Per-point arc + signed lateral (positive = right of road heading) from the frame: for a REUSED hint
            // (analyticNormal's ±0.5 m offsets, a wheel's tread samples off its hub's resolve — PERF-39) the exact
            // polar re-projection onto the bend (_curvedOffset); for a resolve at this very point, the plain one.
            // A run-END winner (BUG-21 apex sliver) reads its arc PAST the end, (p − terminus)·tangent, as a resolve here
            // does (its foot is the terminus, its kappa 0). PERF-43: the reuse had pinned it at the end — past a leaf end
            // (QUAL-24's cap) a 3.0 m height error 0.5 m from the hub (seed 759313244 (187.4, 1233.0)).
            const reused = nr === nrHint
            const off = _curvedOffset(dx * tx + dz * tz, dx * tz - dz * tx, reused ? (nr.kappa ?? 0) : 0)
            arcSEff = (nr.arcS ?? 0) + off.a
            const signedLat = off.l
            latDist = Math.abs(signedLat); side = signedLat < 0 ? -1 : 1
            runKey  = nr.runKey ?? ''
            // FEAT-40: rival blend (_carveCrossSectionBlended) so self-overlap / bore seams match the mesh;
            // wx,wz forwarded through to _carveDirtY so the QUAL-10 pad-plane inter-leg RULED blend still
            // fires near a ≥2-leg node. Returns the DIRT-trough surface (clearance subtracted) + shoulder
            // blend, or null beyond the fill/cut toe — the connector + pad overlays below still get a turn.
            cs = this._carveCrossSectionBlended(nr, signedLat, arcSEff, rawAmp, queryY, wx, wz)
        }

        // QUAL-16: compose the deg-2 kink CONNECTOR's own FULL run-style cross-section (flat core →
        // smoothstep shoulder → fill/cut toe, _connectorCarve) over the run surface. Coverage = max
        // (blendW), so the connector corridor is never LESS carved than the connector standing alone — no
        // scoop / poke-through. The connector grade DOMINATES its own core (co.blendW≈1) so the swept
        // corridor gets one flat graded bench instead of the cliff-y run-vs-run Voronoi surface + junction
        // step the two straight legs leave at a sharp kink (the walls at the asphalt edge); it feathers
        // (co.blendW→0) back to the run grade at the connector toe, C0. Off a connector co is null → run
        // surface unchanged. Both inputs continuous → no dithering.
        const co = this._connectorCarve(wx, wz, rawAmp, queryY)
        if (co) {
            // Connector grade is the design target across its WHOLE footprint (flat core + smoothstep
            // shoulder + toe); blendW = max(run, connector) feathers it to raw at the toe. This replaces
            // the cliff-y run-vs-run Voronoi surface + junction step at the sharp kink with one smooth
            // graded bench, all the way from the asphalt edge out to the connector toe (co.gradeY follows
            // the legs' grades so it matches the ribbons at the weld). Run surface unchanged off connectors.
            cs = this._withConnector(cs, co)
            // latDist stays the RUN's lateral (the run ribbon's edge + the POI-pad gate below); the
            // connector strip's own edge is tested separately by the decal branch (BUG-90). Only where
            // there is NO run (the bend-outside void) does the connector's own edge stand in for it.
            if (!nr) { latDist = co.lat; arcSEff = co.arcS; runKey = '' }
        }
        cs = this._bendFill(cs, nr, co, latDist, wx, wz)   // BUG-343

        // FEAT-46: the POI lay-by bench, composed the same way as the connector above (dominance +
        // feather), NOT via _mergeCarve — see _poiPadCarve for why the pad must dominate its own
        // footprint. `latDist` gates it to zero inside the ribbon + shoulder, so this line cannot
        // change the road surface; with no pads set (free roam, every gate) it is a null check.
        const pq = this._poiPadCarve(wx, wz, rawAmp, latDist)
        if (pq) cs = this._withPoiPad(cs, pq)

        // Junction-pad carve (first-class pad footprint, incl. the back-arc bulb) composed with the leg
        // + connector carve — never LESS coverage than any alone, and smooth where they overlap (all ride
        // the pad plane near the node). This is what covers the open-side rim the corridors miss.
        // PERF-24/25: the pad surface is the resolve-free _nodeSurfaceTop (one ruled-blend evaluation,
        // feet shared with the leg cross-section above via the per-leg memo) — no extra resolves at all.
        const cs2 = this._mergeCarve(cs, this._junctionPadCarve(wx, wz, rawAmp, queryY),
            nr ? this._nearRibbonEdge(nr, arcSEff, latDist, wx, wz) : Infinity)
        if (!cs2) return null   // beyond the fill/cut toe of all three — unaffected terrain

        // ── Physics-only asphalt overlay (the one intentional mesh↔collision difference) ──
        // The terrain mesh draws the dirt trough everywhere; ON the drawn asphalt (junction pad or
        // ribbon) the truck instead rides the asphalt on top of it. Both branches below therefore
        // reproduce the height of the ASPHALT GEOMETRY at this point — that is the whole contract
        // (QUAL-07 mesh == collision); the merged dirt `cs2.gradeY` is the surface only where no
        // asphalt is drawn.
        let gradeY = cs2.gradeY
        const onRun = nr && latDist < halfWidth && this._leafEndDist(runKey, arcSEff) >= 0 && this._ribbonDrawnAt(runKey, arcSEff)
        if (cs2.padTopY != null) {
            // ── On-PAD (inside the junction ring) ── road-mesh.js buildJunctionFootprint puts every
            // pad vertex at `_nodeSurfaceTop(node,x,z) + apronLift`, which is exactly padTopY. So the
            // wheel rides padTopY, full stop — the whole ring interior, ribbon or open sector alike
            // (the pad polygon is what is DRAWN there: the ribbons are trimmed back at the cutback).
            // One field over the whole interior also means no seam at lat == halfWidth.
            //
            // JUNCTION-FLOW: this replaces (a) `cs.gradeY + clearanceMargin` — one LEG's pinned
            // cross-section extended across the plaza, which under the saturating-camber model rides
            // up to ~1 m off the drawn pad near the rim — and (b) the PAD_EDGE_FEATHER band that used
            // to fade that excess out over the last 1.6 m inside the ring (and, in fading, dropped
            // physics up to 0.44 m BELOW the pad triangles the truck was visibly standing on). With
            // the overlay pinned to the mesh's own field there is no excess to feather: the only step
            // left at the ring exit is the drawn asphalt→dirt dropoff (clearance, 0.15 m — BUG-122: the
            // pad's PAD_DIRT_EXTRA armor stops at the ring), the same edge dropoff as a ribbon shoulder
            // (BUG-15), and the MESH has that identical step there. No potholes either: potholes are an on-ribbon-only
            // physics-side micro-noise (D-03) and the pad geometry is smooth.
            gradeY = cs2.padTopY
        } else if (onRun || (co && co.lat < halfWidth)) {
            // ── On-RIBBON ── ride the asphalt decal: the LEG cross-section's own design top
            // (cs.gradeY + clearanceMargin) — the same field the ribbon mesh vertices ride
            // (sampleRoadTopY) — plus the SURF-06 pothole micro-noise (D-03, physics-only).
            // JUNCTION-FLOW: this used to add clearanceMargin to the MERGED dirt cs2.gradeY, which
            // near a pad carries the pad's own duck (PAD_DIRT_EXTRA + crease duck) — so inside the
            // ring and out through the rim-hold band the wheel rode ~0.15 m BELOW the drawn asphalt.
            // The duck is a MESH-DIRT armor (keep tan interp slivers under the asphalt); it must not
            // move the decal. Off pads cs2.gradeY == cs.gradeY, so this is a no-op there.
            // QUAL-24: not PAST a graph-leaf terminus (_leafEndDist < 0) — the ribbon mesh stops at
            // the run's last vertex, so there is no asphalt to ride out on the dangling-end cap.
            // Without the gate physics floated clearanceMargin above the drawn dirt for the whole
            // cap (lat ≈ 0 straight off the end), the one place mesh == collision was breaking there.
            // BUG-90: OR on the deg-2 connector strip (_buildDeg2Ribbon sweeps ±halfWidth along the
            // arc, Y = sampleRoadTopY). Its fillet cuts the inside of the bend past both runs' edges;
            // testing only the run's lat dropped the wheel clearanceMargin into the dirt there while it
            // visibly drove on asphalt — a 0.15 m sink, then a lip back up onto the next leg's ribbon.
            // Potholes stay run-ribbon only: the strip is drawn smooth.
            gradeY = (cs ? cs.gradeY : cs2.gradeY) + clearanceMargin
            if (onRun) gradeY += this.edgeDrop(runKey, arcSEff, latDist, wx, wz, p.potholeEnabled ? potholeNoise(wx, wz, roadQuality(arcSEff, runKey, this._worldSeed), p) : 0)
            if (onRun && p.potholeEnabled) {
                const h = this.potholeCell(runKey, Math.floor(arcSEff / HOLE_CELL_M), side)   // DEC-846
                if (h) gradeY -= holeDepth(h, wx, wz)
            }
        }

        return { blendW: cs2.blendW, gradeY }
    }

    // FEAT-40: the bore span containing run-arc `arcS` on `runKey`, or null. Spans are per-edge,
    // few (usually 0–2), and window-invariant (set by applyTunnelPassInPlace at assembly).
    // `inset` (m, optional) shrinks the span from both ends — the terrain-mesh carve table passes
    // ~4 so the open cut continues INTO the bore mouth and the ragged carved→raw vertex boundary
    // lands inside the tube (hidden by the lining + headwall) instead of spiking at the portal.
    tunnelSpanAt(runKey, arcS, inset = 0) {
        const spans = this._network?.get(runKey)?.tunnelSpans
        if (!spans) return null
        for (let i = 0; i < spans.length; i++) {
            const s = spans[i]
            if (arcS >= s.s0 + inset && arcS <= s.s1 - inset) return s
        }
        return null
    }

    // BUG-259: tunnelSpanAt, with a span that ends at an UNDERGROUND junction (_undergroundNodes) carried on past the
    // run's end: the chamber where the legs meet is inside the hill, so a probe there that resolves onto a leg past its
    // end is in that leg's bore. The surface ownership rule, the rivals and the shade read this; the wall contact does
    // not (no lining stands past the end).
    boreSpanAt(runKey, arcS) {
        const sp = this.tunnelSpanAt(runKey, arcS)
        if (sp || !(arcS < 0 || arcS > 0)) return sp
        const e = this._network?.get(runKey), L = e?.polyCum?.at(-1)
        if (!e?.tunnelSpans || !(arcS < 0 || arcS > L)) return null
        const ug = this._undergroundNodes()
        return arcS < 0 ? (ug.has(runKey + '|A') ? e.tunnelSpans.find((s) => s.s0 <= 1) : null) ?? null
            : (ug.has(runKey + '|B') ? e.tunnelSpans.find((s) => s.s1 >= L - 1) : null) ?? null
    }

    // BUG-259: how far run-arc `arcS` lies inside bore span `sp` from its nearer PORTAL — a span end at an underground
    // junction is none (Infinity when both are). The mouth funnel and the bore shade both measure from here.
    _boreDepthIn(runKey, sp, arcS) {
        const ug = this._undergroundNodes(), L = this._network.get(runKey)?.polyCum?.at(-1) ?? Infinity
        return Math.min(sp.s0 <= 1 && ug.has(runKey + '|A') ? Infinity : arcS - sp.s0,
            sp.s1 >= L - 1 && ug.has(runKey + '|B') ? Infinity : sp.s1 - arcS)
    }

    // BUG-112: how dark the bore is at run-arc `arcS` — 1 at a portal (and anywhere outside a bore), easing to
    // BORE_SHADE_DEEP over BORE_SHADE_RAMP m inside. ONE formula for everything in the tube (lining, apron, ribbon,
    // pads, the truck): each darkens its own color by it, so they go dark together and no seam shows between them.
    boreShade(runKey, arcS) {
        const sp = this.boreSpanAt(runKey, arcS)
        if (!sp) return 1
        const t = Math.max(0, Math.min(1, this._boreDepthIn(runKey, sp, arcS) / BORE_SHADE_RAMP))
        return 1 - (1 - BORE_SHADE_DEEP) * t * t * (3 - 2 * t)
    }

    // BUG-112: boreShade at a world point — the nearest run's arc (carveHint, memoized per cell), and only below
    // the tube's apex (a point on the hill over a bore is in daylight). For what has no run arc of its own: the
    // truck, a junction pad's vertices.
    boreShadeAt(x, y, z) {
        if (!this._nearBoreRun(x, z)) return 1   // PERF-50: no bored run can be the nearest here — skip the resolve
        const nr = this.carveHint(x, z)
        if (!nr?.point || !nr.tangent) return 1
        const arc = (nr.arcS ?? 0) + (x - nr.point.x) * nr.tangent.x + (z - nr.point.z) * nr.tangent.z
        if (!this.boreSpanAt(nr.runKey ?? '', arc)) return 1
        if (y >= this.runProfile(arc, nr.runKey, this._boreShadeProf ??= { gradeY: 0, tx: 1, tz: 0 }).gradeY + this._params.tunnelBoreRadius) return 1
        return this.boreShade(nr.runKey, arc)
    }

    // PERF-50: false when no run with a bore span can win carveHint at (x, z), so boreShadeAt is 1 there without
    // resolving (a junction pad paid one full resolve per vertex for it: 3–7 ms a pad). The resolver only takes runs
    // sliced into the 3×3 road tiles round the point (_resolveCellCands and its full scan), and a run's slices lie in
    // the tile bbox of its points, so that bbox grown by one tile is a superset. Exact, not a heuristic.
    // Memoized per network (revision and object).
    _nearBoreRun(x, z) {
        if (this._boreBoxRev !== this._networkRev || this._boreBoxNet !== this._network) {
            this._boreBoxRev = this._networkRev; this._boreBoxNet = this._network; this._boreBoxes = []
            for (const e of this._network?.values() ?? []) {
                if (!e.tunnelSpans?.length || !e.points?.length) continue
                let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
                for (const p of e.points) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z) }
                this._boreBoxes.push(Math.floor(x0 / CHUNK_SIZE) - 1, Math.floor(z0 / CHUNK_SIZE) - 1,
                    Math.floor(x1 / CHUNK_SIZE) + 1, Math.floor(z1 / CHUNK_SIZE) + 1)
            }
        }
        const tx = Math.floor(x / CHUNK_SIZE), tz = Math.floor(z / CHUNK_SIZE), b = this._boreBoxes
        for (let i = 0; i < b.length; i += 4) if (tx >= b[i] && tz >= b[i + 1] && tx <= b[i + 2] && tz <= b[i + 3]) return true
        return false
    }

    /**
     * BUG-67 SHARED BORE (owner, 2026-11-03): sibling tubes at one junction make an underground Y. Where
     * two runs that share a node both bore away from it (a T promoted onto a trunk that was already
     * underground: owner capture 1793661489778, s77), each tube's lining runs through the other's lane
     * and each split's portal ring stands inside the other tube. So a lining triangle, a portal ring and
     * a wall contact INSIDE a sibling's tube do not exist — the tubes merge. This returns the test for
     * `runKey`: (x, y, z) → true where the point is inside the bore of another run sharing one of its
     * nodes (radius tunnelBoreRadius about that run's centerline, from its apron 1.5 m under the deck up,
     * within one of its spans), or null when no sibling bores — the common case, so callers skip the work.
     * Memoized per run and network revision. Meshes and the wall contact read the same test (MESH == PHYSICS).
     * A sibling's tube ends flat: at a mouth 1.5 m out, where buildTunnelTube's lip meets the portal ring; at an end
     * inside another tube, at the span end itself. The polyline search alone rounded each end into a cap of radius
     * R about its last vertex, reaching 2.2 m past a mouth where there is no lining to meet the other tube's cut
     * (seed 717319401). The R run-on past an end inside another tube is left out: it is open-ended, so a lining it
     * cut stopped short where nothing covered it — a crescent of rock, 28 cm wide, round seed 4076238903's
     * underground Y; it only closes the wedge outside the bend, which no sibling's span reaches. `basic` keeps the
     * capped shape: isMouth reads it, because the lips themselves are read from isMouth.
     * The test's optional 4th argument `inset` (m) shrinks the bore, lip end included: the lining miter cuts on it.
     */
    siblingTubeTest(runKey, basic = false) {
        if (this._sibRev !== this._networkRev) { this._sibRev = this._networkRev; this._sibTests = new Map(); this._sibByNode = null; this._mouths = new Map() }
        const memo = basic ? runKey + '|basic' : runKey
        if (this._sibTests.has(memo)) return this._sibTests.get(memo)
        if (!this._sibByNode) {
            this._sibByNode = new Map()
            for (const [k, e] of this._network) for (const c of [e.cellA, e.cellB]) {
                if (!c) continue
                const n = c.join(','); if (!this._sibByNode.has(n)) this._sibByNode.set(n, [])
                this._sibByNode.get(n).push(k)
            }
        }
        const me = this._network.get(runKey), R = this._params.tunnelBoreRadius
        const tubes = []
        for (const c of me ? [me.cellA, me.cellB] : []) {
            for (const k of (c && this._sibByNode.get(c.join(','))) || []) {
                const e = this._network.get(k)
                if (k === runKey || !e?.tunnelSpans || tubes.some((t) => t.k === k)) continue
                tubes.push({ k, e })
            }
        }
        let test = null
        if (tubes.length) {
            const prof = { gradeY: 0, tx: 1, tz: 0 }
            const ends = new Map()   // span → its two ends' lip frames (outward tangent), built on first use
            const endsOf = (k, sp) => {
                let v = ends.get(sp)
                if (!v) ends.set(sp, v = [[sp.s0, -1], [sp.s1, 1]].map(([s, dir]) => {
                    const p = this.runPointAt(k, s), g = this.runProfile(s, k, { gradeY: 0, tx: 1, tz: 0 })
                    // BUG-259: an end that meets its partner on a miter plane carries its run-on (R, as the tube is built)
                    return p && { x: p.x, z: p.z, tx: g.tx * dir, tz: g.tz * dir, lip: this.isMouth(k, s) ? 1.5 : this.tubeMiterPlane(k, s) ? R : 0 }
                }))
                return v
            }
            // each span's own segments and its plan box grown by 2R (the bore, plus a lip, with room): a point outside
            // the box skips the span, and the search walks only those segments, not the whole run
            const spans = tubes.flatMap(({ k, e }) => e.tunnelSpans.map((sp) => {
                const pts = e.points, cum = e.polyCum
                let i0 = 0, i1 = -1, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
                for (let i = 1; i < pts.length; i++) {
                    if (cum[i] < sp.s0 || cum[i - 1] > sp.s1) continue
                    if (!i0) i0 = i
                    i1 = i
                    for (const p of [pts[i - 1], pts[i]]) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z) }
                }
                const mps = basic ? [] : [this.tubeMiterPlane(k, sp.s0), this.tubeMiterPlane(k, sp.s1)].filter(Boolean)
                return { k, sp, pts, cum, i0, i1, mps, x0: x0 - 2 * R, x1: x1 + 2 * R, z0: z0 - 2 * R, z1: z1 + 2 * R }
            }))
            test = (x, y, z, inset = 0) => {
                const R2 = (R - inset) * (R - inset)
                for (const { k, sp, pts, cum, i0, i1, mps, x0, x1, z0, z1 } of spans) {
                    if (x < x0 || x > x1 || z < z0 || z > z1) continue
                    // BUG-259: near a miter plane the bore is only its own side of it (shrunk by the inset like the rest)
                    if (mps.some((m) => (x - m.x) ** 2 + (z - m.z) ** 2 < 4 * R * R && (x - m.x) * m.nx + (z - m.z) * m.nz < inset)) continue
                    // nearest point of the span's centerline (the run polyline over [s0, s1])
                    let best = Infinity, bs = 0
                    for (let i = i0; i <= i1; i++) {
                        const ax = pts[i - 1].x, az = pts[i - 1].z, dx = pts[i].x - ax, dz = pts[i].z - az
                        const L2 = dx * dx + dz * dz, sl = cum[i] - cum[i - 1]
                        let t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0
                        if (!basic && sl > 0) t = Math.max((sp.s0 - cum[i - 1]) / sl, Math.min((sp.s1 - cum[i - 1]) / sl, t))   // held to the span
                        const s = cum[i - 1] + sl * t
                        if (basic && (s < sp.s0 || s > sp.s1)) continue
                        const d2 = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2
                        if (d2 < best) { best = d2; bs = s }
                    }
                    const end = basic ? null : bs <= sp.s0 + 1e-6 ? endsOf(k, sp)[0] : bs >= sp.s1 - 1e-6 ? endsOf(k, sp)[1] : null
                    if (end) {   // nearest at an end: on along the lip, lateral from its line, then flat
                        const along = (x - end.x) * end.tx + (z - end.z) * end.tz
                        if (along > end.lip - inset) continue
                        if (along > 0) best -= along * along
                    }
                    if (best >= R2) continue
                    const h = y - this.runProfile(bs, k, prof).gradeY
                    if (h > -1.5 && best + h * h < R2) return true
                }
                return false
            }
        }
        this._sibTests.set(memo, test)
        return test
    }

    /**
     * BUG-259 (item 4, "the roof sections also dont miter perfectly"): at an UNDERGROUND junction (_undergroundNodes) a leg's
     * bore meets its PARTNER — the leg leaving the node most nearly opposite it (over 135°: the same road through the node)
     * — on the plane bisecting the two, the pipe miter. Each tube runs on R past the node (buildTunnelTube) to close the
     * wedge outside the bend, but siblingTubeTest ended every bore flat at the node: the wedge was nobody's, so the
     * crossing road's lining and the partners' own run-ons stood in it (seed 1960791808: thin lines of lining over the
     * chamber). With the plane, each bore is its span plus its run-on, on its own side of the plane. Returns the plane
     * {x, z, nx, nz} (n toward this leg's side) for the span end at run-arc `s`, or null.
     */
    tubeMiterPlane(runKey, s) {
        const L = this._network?.get(runKey)?.polyCum?.at(-1)
        if (!(L > 0) || (s > 1 && s < L - 1)) return null
        const key = runKey + (s <= 1 ? '|A' : '|B'), node = this._undergroundNodes().get(key)
        if (!node || node.boreJoin) return null   // a join's two tubes meet as BUG-67's siblings do
        if (!node.miter) {
            node.miter = new Map()
            const u = node.legs.map((l) => {
                const atA = l.arc < 1e-6, f = this.runFrameAt(l.arc, l.runKey), sg = atA ? 1 : -1, n = Math.hypot(f.tx, f.tz) || 1
                return { key: l.runKey + (atA ? '|A' : '|B'), x: f.tx * sg / n, z: f.tz * sg / n }
            })
            const opp = (a) => u.reduce((b, c) => (c !== a && (!b || a.x * c.x + a.z * c.z < a.x * b.x + a.z * b.z) ? c : b), null)
            for (const a of u) {
                const b = opp(a)
                if (!b || opp(b) !== a || a.x * b.x + a.z * b.z > -Math.SQRT1_2) continue
                const nx = a.x - b.x, nz = a.z - b.z, n = Math.hypot(nx, nz)
                node.miter.set(a.key, { x: node.pos.x, z: node.pos.z, nx: nx / n, nz: nz / n })
            }
        }
        return node.miter.get(key) ?? null
    }

    /**
     * BUG-67 shared bore: is the span end at run-arc `s` a real tunnel MOUTH? Not when it lies inside a
     * sibling's tube — the split at a T promoted underground, where the tube carries on as the sibling's.
     * Such an end gets no portal ring (road-mesh.js) and no skin cut (terrain.js _tunnelPortals). The
     * mouth-funnel notch (_boreNotchCS) still measures from it: dropping that let the junction's other
     * claimants carve the skin to the deck over the T (capture 1793661489778, measured 2026-11-04). Except at an
     * underground junction (_undergroundNodes, BUG-259, DEC-494), where no claimant carves the chamber either.
     * Memoized per run, arc and network revision.
     */
    isMouth(runKey, s) {
        const test = this.siblingTubeTest(runKey, true)   // also resets the memo on a new network revision
        if (!test) return true
        const key = runKey + '|' + s
        let m = this._mouths.get(key)
        if (m === undefined) {
            const p = this.runPointAt(runKey, s)
            m = !p || !test(p.x, this.runProfile(s, runKey, _CD_RP).gradeY + this._params.tunnelBoreRadius / 2, p.z)
            this._mouths.set(key, m)
        }
        return m
    }

    /**
     * BUG-259, DEC-494 (owner, 2026-11-24: "There should be no earthwork at the intersection. There should only be earthwork near
     * the portals."): the junction nodes that sit INSIDE the hill — three or more legs, every one leaving the node in a
     * bore, none of those span ends a mouth. Returns a Map 'runKey|A' / 'runKey|B' (the run end at the node) → node, and
     * flags each such node record `underground`. Over one, the mouth-funnel notch does not measure from the node and the
     * pad carve leaves the skin raw: before, both cut the hill down toward the deck (seed 1960791808's X: 61 m deep,
     * the leg's camber laid on the skin and up through the other road's ribbon). Memoized per network revision.
     * BUG-259 slice 3: a JOIN inside the hill is one too, flagged `boreJoin` instead (it has no pad): two runs meeting end to
     * end — a kinked deg-2 node (its connector record) or a straight pass-through (no record: a bare {pos, legs, boreJoin}) —
     * both leaving in a bore that is no mouth there. Before, the join read as a portal: the shade was daylight (1.0) there, the
     * connector and a leg past its end carved the skin down into the tube, and the tube's floor and the hill covered the road
     * (seed 515997046 (2918, 517): the skin 15-25 m under the raw hill, down to the deck; 2311041641 (−1583, 436)).
     */
    _undergroundNodes() {
        const nodes = this._detectNodeJunctions()
        if (this._ugNodes?.nodes === nodes && this._ugNodes.rev === this._networkRev) return this._ugNodes.map
        const map = new Map()
        const boreEnd = (l) => {   // 'runKey|A' / '|B' when the run leaves this end in a bore that is no mouth there
            const e = this._network.get(l.runKey), L = e?.polyCum?.at(-1) ?? 0, atA = l.arc < 1e-6
            const sp = (e?.tunnelSpans || []).find((s) => atA ? s.s0 <= 1 : s.s1 >= L - 1)
            return sp && !this.isMouth(l.runKey, atA ? sp.s0 : sp.s1) ? l.runKey + (atA ? '|A' : '|B') : null
        }
        const deg2At = new Map()
        for (const node of nodes?.values() ?? []) {
            if (node.deg2) { for (const l of node.legs) deg2At.set(l.runKey + (l.arc < 1e-6 ? '|A' : '|B'), node); continue }
            if (!node.legs || node.legs.length < 3) continue
            const ends = node.legs.map(boreEnd)
            if (!ends.every(Boolean)) continue
            node.underground = true
            for (const k of ends) map.set(k, node)
        }
        const cells = new Map()   // graph site → the run ends on it
        for (const [runKey, e] of this._network) {
            if (!e.cellA || !e.cellB || !e.points?.length) continue
            for (const atA of [true, false]) {
                const c = String(atA ? e.cellA : e.cellB), l = { runKey, arc: atA ? 0 : e.polyCum.at(-1), p: atA ? e.points[0] : e.points.at(-1) }
                const list = cells.get(c); if (list) list.push(l); else cells.set(c, [l])
            }
        }
        for (const legs of cells.values()) {
            if (legs.length !== 2 || legs[0].runKey === legs[1].runKey) continue
            const ends = legs.map(boreEnd)
            if (!ends.every(Boolean) || ends.some((k) => map.has(k))) continue
            const node = deg2At.get(ends[0]) ?? { pos: { x: legs[0].p.x, y: legs[0].p.y, z: legs[0].p.z }, legs: legs.map(({ runKey, arc }) => ({ runKey, arc })) }
            node.boreJoin = true
            if (node.deg2) node.deg2.boreJoin = true   // _connectorCarve reads it off the arc
            for (const k of ends) map.set(k, node)
        }
        this._ugNodes = { nodes, rev: this._networkRev, map }
        return map
    }

    // BUG-37: bore WALL contact — the carve heightfield above (_sampleCarveWorld) only resolves the
    // bore FLOOR (bore-ownership rule); the curved half-tube sides (buildTunnelTube, road-mesh.js)
    // have no matching collision, so a wheel drove straight through the concrete. This is a half-
    // cylinder containment test (radius tunnelBoreRadius, axis at gradeY along the run centerline,
    // upper half only) returning the same {normal,depth,contactPoint} shape queryContacts/propSystem
    // already push into the wheel/body contact solver — reuse, not a new collision capability.
    // (lat,h) uses the SAME rightDir (tz,-tx) buildTunnelTube uses for its wall-ring vertices
    // (road-mesh.js), so the test runs in the mesh's own cross-section frame (mesh == collision).
    queryTunnelWallContact(wx, wy, wz, r = 0, nrHint) {
        const nr = nrHint !== undefined ? nrHint : this.carveHint(wx, wz)   // null hint = "no road" — do not look again
        if (!nr) return null
        const dx = wx - nr.point.x, dz = wz - nr.point.z
        const tx = nr.tangent.x,    tz = nr.tangent.z
        const aArc   = (nr.arcS ?? 0) + dx * tx + dz * tz   // same decomposition as _sampleCarveWorld
        const lat    = dx * tz - dz * tx                     // signedLat, no extra call
        const runKey = nr.runKey ?? ''
        if (!this.tunnelSpanAt(runKey, aArc)) return null     // not inside a bore span
        const R = this._params.tunnelBoreRadius
        const gradeY = this.runProfile(aArc, runKey, _CD_RP).gradeY   // floor Y at this arc
        const h = wy - gradeY                                  // height above the springline
        // FULL cylinder, not just the upper arch: camber tilts the physics FLOOR (_carveDirtY's
        // tiltY = signedLat*sin(camberAngle)) but NOT the rendered arch (buildTunnelTube's h=R·sin(θ)
        // ignores camberRad) — so on the low side of a banked bore the drivable surface, and the wheel
        // riding it, legitimately sits at h<0 right where the wall is. A hard h<0 cutoff killed the
        // wall contact exactly there (BUG-37 follow-up). A wheel never sits deep enough below grade
        // (h≈-R) for the lower half to false-fire on ordinary ground contact — at lat≈0 (floor center)
        // rho≈|h| stays well under R regardless of sign, so only the region near the wall triggers.
        const rho = Math.hypot(lat, h)
        // BUG-81: the lining is a SHELL seen from inside — only a center INSIDE the tube can touch it.
        // Without this, any probe whose arc fell in the span counted as "inside", so a wheel on the
        // hillside beside a portal (lat 9 m, R 8) read depth 1.4 m (2.9 m at 10.5 m) with the normal
        // yanking it toward the bore axis — past 2·wheelRadius that is physics.js's catastrophic-
        // penetration teleport (the owner's portal brush that launched and totaled the truck). It
        // also caps depth < r, the invariant that failsafe relies on, and excludes the hill overhead
        // and a wheel resting on the tube's outer crown (which it used to pull DOWN into the bore).
        if (rho >= R) return null
        const depth = rho + r - R
        if (depth <= 1e-9) return null
        const invRho = rho > 1e-9 ? 1 / rho : 0
        const nLat = -lat * invRho, nH = -h * invRho           // inward unit normal in the (lat,h) plane
        const normal = new THREE.Vector3(nLat * tz, nH, -nLat * tx)  // right=(tz,0,-tx), up=(0,1,0)
        const t = r - depth
        const contactPoint = new THREE.Vector3(wx - normal.x * t, wy - normal.y * t, wz - normal.z * t)
        // BUG-67 shared bore: the wall here is ON the lining, which buildTunnelTube does not build inside a
        // sibling's tube — no wall to touch there (MESH == PHYSICS).
        if (this.siblingTubeTest(runKey)?.(contactPoint.x, contactPoint.y, contactPoint.z)) return null
        return { normal, depth, contactPoint }
    }

    // ── QUAL-07: dirt-surface helper (the crown/camber/clearance fold, shared) ───────────────
    /**
     * The carve DIRT surface at a resolved point: run-global grade + crown + camber tilt − clearance.
     * Single source of the cross-section's vertical fold, used by _carveCrossSection AND the terrain
     * mesh's D3 cross-arm max-floor (so the exterior-arm floor uses identical math). Clearance is
     * ALWAYS subtracted (terrain-carve convention); physics adds it back on-ribbon to ride the decal.
     *
     * BUG-14: run-global continuous gradeY is C0 across slice/chunk seams. BUG-13: NOT capped to
     * rawAmp + fillHeight. BUG-15: crown/camber fold across the WHOLE footprint with full signedLat
     * (same formula as sweepRibbon) so the surface is C0 at the ribbon edge into the shoulder.
     */
    _carveDirtY(signedLat, arcSEff, runKey, camberSign, wx, wz) {
        const p = this._params
        const halfWidth     = p.roadHalfWidth      ?? 5
        const crownHeight   = p.crownHeight         ?? 0.05
        const clearanceMargin = p.roadClearanceMargin
        let crownY = crownProfile(signedLat, halfWidth, crownHeight)
        const camberAngle = camberSign * this.camberProfile(arcSEff, runKey)
        let tiltY = signedLat * Math.sin(camberAngle)
        // QUAL-10: ease crown+camber to FLAT through a junction — a crossing is a flat plaza, and the
        // crown/camber extrapolated across the widened junction carve core (below) would dome/tilt.
        const jc = this._junctionCarve(runKey, arcSEff)
        if (jc.frac > 0) { const k = 1 - jc.frac; crownY *= k; tiltY *= k }
        let gradeY = this.runProfile(arcSEff, runKey, _CD_RP).gradeY
        // Inter-leg CREASE fix — the "ruled surface" grade blend. Each ≥2-leg node's runs leave the shared
        // node INDEPENDENTLY, so _resolveRoadSurface hard-switching to the nearest leg leaves a STEP at the
        // Voronoi boundary between two legs (their grades diverge — up to ~4.5 m at r=24 on the seed-6 sloped
        // trident). Replace the hard switch with a ruled surface: blend EVERY nearby leg's centerline grade,
        // weighted by an EXPONENTIAL falloff of the point's GAP to that leg's asphalt (gap = distance to the
        // leg's nearest centerline point − halfWidth, clamped ≥0). exp(−gap/scale) is smooth EVERYWHERE — in
        // particular it has NO cliff at the asphalt edge (an inverse-distance 1/(gap+ε) collapses ~10× over
        // 0.25 m there and pops siblings in → a lateral shoulder step the shoulder-continuity gate catches);
        // and it decays a far leg to ~0 by itself, so a separate road (or a far bimodal branch of a looping
        // leg) never perturbs the surface. The blend is a PURE FUNCTION OF POSITION — it does NOT privilege
        // the "winning" leg — so it hands off CONTINUOUSLY across the Voronoi boundary (a winning-privileged
        // variant SNAPPED to the dominant leg, re-introducing the crease). On a real ribbon (one leg within
        // ~halfWidth) that leg's gap→0 gives weight 1 while siblings are exp-suppressed, so the ribbon stays
        // put; in the throat near the node (trimmed-back ribbons overlap) it averages toward the shared node
        // grade = the flat plaza. Shared fn ⇒ mesh (pad + apron via sampleRoadTopY / _carveCrossSection) and
        // physics agree. Window-invariant. Needs (wx,wz).
        // BUG-343: a road shorter than twice the blend's reach has a node at either end; round its middle the two blends
        // are weighed together (_junctionCarve `share`), not swapped at the midpoint (2 m at 2148063619 (-3025.9, 1467.2)).
        // On this road's own deck and shoulder the nearer node still blends alone, as it did: neither moves for it.
        const ownY = gradeY, su = (Math.abs(signedLat) - halfWidth - p.roadShoulderWidth) / 1.5
        const sw = jc.other && su > 0 ? (su >= 1 ? 1 : su * su * (3 - 2 * su)) : 0
        let kSum = 1
        for (let nj = jc.node && wx !== undefined ? jc : null; nj; nj = sw > 0 ? nj.other : null) {
            const share = nj === jc ? 1 - (1 - nj.share) * sw : nj.share * sw
            // Collect each in-range leg's soft-clamped gap-to-asphalt, grade, and reach-taper, then blend by
            // BARYCENTRIC weights w_i = taper_i · ∏_{j≠i} soft(gap_j). This is the LINEAR ruled
            // interpolation between the legs (for two legs w_A = gap_B, w_B = gap_A ⇒ blend rides the straight
            // line between the two ribbon edges), so the gore is a CONSTANT-slope banked ramp — no local
            // steepening. That is what lets it span the whole plaza out to r≈24: an exp/inverse-distance weight
            // CONCENTRATES the entire grade change at the Voronoi crossover (a steep local lateral step) even
            // when the average ruled slope is gentle; the linear ramp spreads it evenly (≈ Δgrade / gore-width).
            // It also has NO 1/gap edge spike — as a point moves ONTO a leg's asphalt soft(gap_i) decays toward
            // 0, so every OTHER weight (which carries that factor) decays with it and w_i alone survives ⇒ that
            // leg's grade, smoothly (the ribbon never moves). Pure function of position, and now C1 as well as
            // C0 (RULE_SOFT) ⇒ continuous across every Voronoi switch with no crease at the asphalt edges.
            const nodeLegs = nj.node.legs, cutDefault = this.junctionCutbackDist()
            let tMax = 0, nB = 0   // the in-range branches, in _rbGap / _rbGrade / _rbTaper (module scratch: no arrays per sample)
            for (let li = 0; li < nodeLegs.length; li++) {
                const leg = nodeLegs[li], ne = this._network.get(leg.runKey)
                if (!ne) continue
                // Project onto the leg's NEAR-NODE arc window only. EVERY distance-local-minimum limb is
                // returned and blended as its own pseudo-leg (see _projectLegNearNode: a curving leg can
                // hold two genuine minima at once, and picking one by argmin tears the gore at the flip).
                const prs = this._projectLegMemo(ne, leg, wx, wz)
                if (!prs) continue
                // The branch nearest the RESOLVED arc of the query's own run rides the already-computed
                // gradeY (the resolved cross-section's grade — keeps the pinned/hinted surface exact);
                // every other branch samples the profile at its own foot.
                // BUG-343: by how near that branch's arc is: a pass out past the leg's window has no branch of its own here, and
                // lent its grade to another's, which the guard below then dropped (3.8 m at 1768572700 (-2714.2, 924.0)).
                // Only off its own deck and shoulder, over 4 m: neither moves for it.
                let ownIdx = -1, bestDa = Infinity
                if (leg.runKey === runKey) {
                    for (let bi = 0; bi < prs.length; bi++) {
                        const da = Math.abs(prs[bi].arcS - arcSEff)
                        if (da < bestDa) { bestDa = da; ownIdx = bi }
                    }
                }
                for (let bi = 0; bi < prs.length; bi++) {
                    const pr = prs[bi]
                    const gap = Math.sqrt(pr.d2) - halfWidth
                    if (gap >= RULE_LEG_REACH) continue                  // out of range: not a co-leg here
                    const own = bi === ownIdx ? Math.max(1 - _rivalSmooth(su * 1.5 / 4), _rivalSmooth((OWN_BRANCH_M - bestDa) / (OWN_BRANCH_M / 2))) : 0
                    const legGrade = own === 1 ? ownY : own * ownY + (1 - own) * this.runProfile(pr.arcS, leg.runKey, _CD_RP).gradeY
                    // Plausibility guard: every leg leaves the node welded at nodeY with a bounded road
                    // grade, so at arc distance `along` its grade must lie within nodeY ± MAX_LEG_SLOPE·
                    // along. A projected grade outside that is a WRONG-BRANCH artifact (an unrelated road
                    // crossing at a very different height within the window) — blending it would raise a
                    // tall ramp between two roads that merely pass near. Reject it. (Uses the node's own
                    // grade → window-invariant.)
                    const along = Math.abs(pr.arcS - leg.arc)
                    const over = Math.abs(legGrade - nj.node.nodeY) - MAX_LEG_SLOPE * along - halfWidth   // BUG-343: fades out over RULE_OVER m past the line, not at it
                    if (over >= RULE_OVER) continue
                    // RULE_SOFT smooth clamp — see the const's note: a hard max(0,gap) froze the weight at
                    // the asphalt edge and squeezed the whole inter-leg handover into the throat annulus.
                    // BUG-155: one-sided past this leg's cutback, over the pad mask's ramp (_padRibbonMask's au; the
                    // mask reads the ribbon's station since BUG-146, this the polyline foot's — ≤ lat·tan(kink/2) apart),
                    // so the pad, the dirt and the on-ribbon overlay all hand over to the leg's own deck in one 1.5 m
                    // band inside the mouth. Per-leg, from its own foot ⇒ still a pure
                    // function of position.
                    const au = Math.min(1, Math.max(0, (along - ((leg.cutback ?? cutDefault) - PAD_MOUTH_EASE)) / PAD_MOUTH_EASE))
                    if (nB === _rbGap.length) { const g = (a) => { const b = new Float64Array(a.length * 2); b.set(a); return b }; _rbGap = g(_rbGap); _rbGrade = g(_rbGrade); _rbTaper = g(_rbTaper); _rbLeg = g(_rbLeg) }
                    _rbGap[nB] = _ruleClamp(gap, au * au * (3 - 2 * au)); _rbGrade[nB] = legGrade
                    // Smooth in-range taper (1 → 0 across the last RULE_TAPER m before the cutoff).
                    // Barycentric weight does NOT decay with a leg's OWN distance, so without this a leg
                    // crossing RULE_LEG_REACH would POP in with a non-trivial weight (a lateral shoulder
                    // step). The taper eases its weight to 0 at the cutoff so it fades in/out; at its own
                    // asphalt (gap 0) the taper is 1.
                    // BUG-156: × the limb's own weight (_limbWeight), so a limb born at a fold starts at 0.
                    const tu = Math.min(1, Math.max(0, (RULE_LEG_REACH - gap) / RULE_TAPER))
                    const wt = pr.wt * _rivalSmooth(1 - over / RULE_OVER)
                    _rbLeg[nB] = li; _rbTaper[nB++] = tu * tu * (3 - 2 * tu) * wt
                    tMax = Math.max(tMax, _rivalSmooth((RULE_LEG_REACH - gap) / RULE_EASE) * wt)
                }
            }
            let wSum = 0, gSum = 0, wMax = 0, wLeg = 0
            for (let i = 0; i < nB; i++) {
                let w = _rbTaper[i]
                for (let j = 0; j < nB; j++) if (j !== i) w *= _rbGap[j]   // taper_i · ∏_{j≠i} gap_j
                wSum += w
                wLeg = i > 0 && _rbLeg[i] === _rbLeg[i - 1] ? wLeg + w : w   // BUG-343: a leg's share is all its limbs'
                if (wLeg > wMax) wMax = wLeg
                gSum += w * _rbGrade[i]
            }
            // Apply the ruled blend (NO single/blend crossfade — that leaked a partial crease wherever the
            // "winning" single flipped at a Voronoi switch). On a CLEAN open ribbon (only one leg in range) wSum
            // reduces to that leg's weight ⇒ its grade exactly, so the driving ribbon never moves. It bends
            // toward the shared grade only where a sibling is genuinely close (the plaza approach).
            if (wSum > 0) {
                // RADIAL fade of the junction influence, centered on the node. The blend is found via the
                // winning run's ARC distance (generous, so the gate never switches the blend off mid-carve),
                // but arc ≠ radial on a curving leg, so without this a leg that has diverged into a SEPARATE
                // road 40 m out would still be blended (a 0.5 m gore step where two unrelated roads' grades
                // cross). Fade to the pure single-leg surface between FADE_IN and FADE_OUT so the plaza/gore
                // influence is confined to the actual intersection; beyond it the ribbon is its ordinary self.
                // fade → single is safe here (unlike a lateral crossfade) because by FADE_OUT the legs have
                // diverged past co-dominance, so blendGrade ≈ single already — no crease is re-exposed.
                const radial = Math.hypot(wx - nj.node.pos.x, wz - nj.node.pos.z)
                const fu = Math.min(1, Math.max(0, (radial - JN_FADE_IN) / (JN_FADE_OUT - JN_FADE_IN)))
                let fade = (1 - fu * fu * (3 - 2 * fu)) * nj.reach        // 1 at the node → 0 past FADE_OUT, or at the arc reach
                // A promoted T's THROUGH road is never re-shaped by its side road (owner ruling
                // 2026-10-04): on its own pavement the blend is off, easing back in across 2 m of
                // shoulder. Inside the pad _nodeSurfaceTop reads the through deck directly
                // (_ownDeckTop), so the frame this point resolved to cannot put a seam on the trunk.
                if (nj.through) {
                    const lu = Math.min(1, Math.max(0, (halfWidth + 2 - Math.abs(signedLat)) / 2))
                    fade *= 1 - lu * lu * (3 - 2 * lu)
                }
                // BUG-129: the blend is ALSO scaled by the strongest in-range leg's taper. gSum/wSum normalizes the
                // tapers away, so when every leg in range is a SIBLING easing out at RULE_LEG_REACH (the query's own
                // leg out of reach: beyond its end, on a far bank) the last one kept 100 % of the blend to the very
                // edge and then popped: the design jumped from its grade to this run's own (1.15 m inside a full-
                // weight fill bank on 24316861, the soak's 1 m cliff). Where the own leg is in range its taper is 1,
                // so nothing changes there.
                gradeY += share * fade * tMax * (gSum / wSum - ownY)
                // Ease the single-ribbon CROSS-SLOPE (crown + camber tilt) to flat by blend PURITY (the
                // dominant leg's weight share) IN the faded junction region: on a clean ribbon/shoulder
                // purity ≈ 1 (or fade 0) ⇒ crown/camber untouched = the ordinary cross-section; where legs
                // are co-dominant near the node they ease to the flat ruled plaza, killing the camber FLIP
                // at the Voronoi boundary. The remap max(0, 2·pur − 1) is what makes the kill COMPLETE: raw
                // purity only reaches 1/2 at a two-leg crease, and multiplying the tilt by 1/2 still leaks
                // half the flip — pre-camber-rework tilts were small enough (≤ ~0.5 m) to hide that, but the
                // saturating-camber model banks sweeper legs to ~±1.5 m of edge tilt, and half a flip is a
                // >1 m lateral step at every gore crease (shoulder gate plaza tol 0.70). Remapped, purity 1
                // (own asphalt: every sibling weight carries this leg's gap→0 factor) still gives exactly the
                // ordinary cross-section, while ≤ 1/2 (two or more co-dominant legs) is fully flat — the
                // crease line carries NO cross-slope jump at all. Both purity and fade are position-continuous.
                const pur = wMax / wSum
                kSum -= share * fade * tMax * (1 - Math.max(0, 2 * pur - 1))
            }
        }
        crownY *= kSum; tiltY *= kSum
        return gradeY + crownY + tiltY - clearanceMargin
    }

    // ── QUAL-10: junction carve influence ────────────────────────────────────────────────────
    /**
     * Junction carve influence for a point at run-arc `arcSEff` on `runKey`. Near a NODE junction (the
     * run's endpoint arcs at graph T/X nodes, _junctionCarveArcs from _detectNodeJunctions) the carve
     * holds the road grade FLAT out to a WIDENED core (`widen`) so the terrain is dug/filled to the
     * junction pad instead of clipping through it, and the cross-section eases crown/camber to flat
     * (`frac`) so a crown isn't extrapolated across that wide core. `frac` = 1 at the node, 0 at radius R
     * along the run. Each leg of the node widens its own band → the union covers the pad disc; `node`
     * rides along for _carveDirtY's inter-leg blend. Pure fn of the network (window-invariant); zero
     * influence when the run ends at no junction. (This used to read FEAT-19's mid-span crossings,
     * _crossingsByRun; those still feed other passes, never this carve — they carry no pad.)
     */
    _junctionCarve(runKey, arcSEff) {
        // Node junctions (graph T/X + rows cross-anchors) carry the pad locations as per-run ENDPOINT arcs.
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()
        const arcs = this._junctionCarveArcs && this._junctionCarveArcs.get(runKey)
        if (!arcs || arcs.length === 0) return _ZERO_JC
        // R read FRESH from params (NOT baked into the _networkRev-cached arc list) so the carve-radius
        // slider takes effect on a surface rebuild without a full re-route.
        const R = this._params.roadJunctionCarveRadius
        if (R <= 0) return _ZERO_JC
        // Blend reach: the ruled inter-leg blend (_carveDirtY) that kills the Voronoi crease must reach much
        // FURTHER than the crown/camber-ease + widen core (R), because the step grows with radius. Tracks R
        // via a multiplier so it scales with junction size; live-tunable (not baked in the arc list).
        const Rb = R * BLEND_REACH_MULT
        let minAlong = Infinity, near = null, far = null, farAlong = Infinity
        for (let i = 0; i < arcs.length; i++) {
            const along = Math.abs(arcSEff - arcs[i].arc)
            if (along < minAlong) { far = near; farAlong = minAlong; minAlong = along; near = arcs[i] }
            else if (along < farAlong) { farAlong = along; far = arcs[i] }
        }
        if (!near || minAlong >= Rb) return _ZERO_JC
        const frac = minAlong < R ? 1 - minAlong / R : 0        // crown/camber ease + widen (core reach R)
        // BUG-343: the blend eases out over the last JN_ARC_FADE m of that reach. The radial fade ends it on a leg that
        // leaves; on one that loops back past its node it was still whole at the reach, and stopped there as a wall.
        const at = (a, along, share, other) => { const u = Math.min(1, (Rb - along) / JN_ARC_FADE); return { frac, widen: frac * R, node: a.node, through: !!a.through, reach: u * u * (3 - 2 * u), share, other } }
        const u = Math.min(1, 0.5 + 0.5 * (farAlong - minAlong) / JN_SHARE_M), share = u * u * (3 - 2 * u)
        // node ref lets _carveDirtY enumerate the sibling legs for the ruled inter-leg grade blend. The blend
        // WEIGHT is per-leg LATERAL (gap to each leg's asphalt), not this arc distance — a lateral weight is
        // symmetric for both legs at their shared Voronoi boundary and so welds exactly to each ribbon, which
        // an arc-distance weight (different arc-along per leg) can't.
        return at(near, minAlong, share, share < 1 && farAlong < Rb ? at(far, farAlong, 1 - share, null) : null)
    }

    // QUAL-10: how far the swept ribbons are cut back from a junction node (meters) to clear room for the
    // radiused intersection pad. ONE source shared by the ribbon trim (RoadMeshSystem._buildRoadTile) and
    // the pad mouth distance (buildJunctionFootprint) so the pad meets the trimmed ribbon end exactly.
    junctionCutbackDist() {
        return this._params.roadJunctionCutback
    }

    // ── QUAL-10: NODE junctions (the actual graph T/X/Y intersections) ─────────────────────────
    /**
     * Where ≥3 streamed runs meet at a shared ANCHOR — the real intersections of the shipped graph
     * network. Unlike _detectJunctions (mid-span CROSSINGS, which are culled/absent in graph mode) these
     * are found by clustering streamed run ENDPOINTS (the run-join seal welds them to one point), so it
     * needs no abstract-graph incidence and is a pure fn of the streamed network. Also builds
     * _junctionCarveArcs (runKey → {endpoint arc, radius}) so the terrain carve (_junctionCarve) flattens
     * and widens the plaza at these nodes. Cached by _networkRev.
     *
     * Records match buildJunctionFootprint's shape: { pos, nodeY, legs:[{runKey,dir}], kind }.
     * @returns {Map<string, object>} nodeKey → node record
     */
    _detectNodeJunctions() {
        if (this._nodeJunctionsRev === this._networkRev && this._nodeJunctions) return this._nodeJunctions
        const halfWidth = this._params.roadHalfWidth
        const EPS2 = Math.pow(Math.max(2, halfWidth * 0.75), 2)

        // Cluster every streamed run's two ENDPOINTS; each leg carries an OUTWARD unit dir + its
        // endpoint arc (QUAL-11: buildJunctionFootprint welds the pad mouth to the ribbon's real
        // end cross-section at leg.arc ± cutback, so legs must know WHICH endpoint the node owns).
        const clusters = []   // { x, z, ys:[], legs:[{runKey,dir,arc}] }
        const addEnd = (x, z, y, dir, runKey, arc) => {
            for (const c of clusters) {
                const dx = c.x - x, dz = c.z - z
                if (dx * dx + dz * dz < EPS2) { c.ys.push(y); c.legs.push({ runKey, dir, arc }); return }
            }
            clusters.push({ x, z, ys: [y], legs: [{ runKey, dir, arc }] })
        }
        for (const [runKey, e] of this._network) {
            const pts = e.points
            if (!pts || pts.length < 2) continue
            const cum = e.polyCum
            const len = cum ? cum[cum.length - 1] : 0
            const a0 = pts[0], b0 = pts[1]
            const d0 = Math.hypot(b0.x - a0.x, b0.z - a0.z) || 1
            addEnd(a0.x, a0.z, a0.y, { x: (b0.x - a0.x) / d0, z: (b0.z - a0.z) / d0 }, runKey, 0)
            const n = pts.length, an = pts[n - 1], bn = pts[n - 2]
            const dn = Math.hypot(bn.x - an.x, bn.z - an.z) || 1
            addEnd(an.x, an.z, an.y, { x: (bn.x - an.x) / dn, z: (bn.z - an.z) / dn }, runKey, len)
        }

        const nodes = new Map()
        const carveArcs = new Map()
        const deg2ArcTiles = new Map()   // QUAL-16: _tileKey → [connector arc] for _connectorCarve / collectConnectorSamples
        // QUAL-16: a 2-leg cluster is a road continuing through the node — but each graph edge is
        // routed INDEPENDENTLY, so nothing makes the two arrival tangents anti-parallel. Above
        // roadJunctionKinkDeg the centerline heading KINK reads as a corner (wedge notch + abrupt
        // camber slew), so admit those as mini-junctions: same cutback + carve machinery, n = 2.
        // Straight pass-throughs stay untouched ribbons (no pad spam along every road). The mesh
        // connector for n = 2 is a swept fillet ARC (_buildDeg2Ribbon), not a pad — so sharp kinks
        // are fine (they just curve tighter, no hairpin crescent). NO upper kink cap (QUAL-21
        // follow-up, 2026-07-25): a 120° KINK_MAX used to skip the cluster entirely on the theory
        // that the fitted arc pinches there — but skipping built NOTHING (no fillet, no pad, no
        // camber flatten): a naked >120° elbow with a multi-meter plaza-rim step and a full camber
        // flip. Cost-pruned topology (QUAL-22) makes such elbows common (valley confluences whose
        // third leg the crossing cull removed — user captures 1784910746309/1784910841316). Admit
        // every kinked 2-leg cluster; _buildDeg2ArcGeom builds a connector for essentially all of them
        // (tangent circle, else Hermite — see _pushDeg2Core), so the deg-3 pad ladder is now a last
        // resort for degenerate 2-leg input only.
        const kinkMin = this._params.roadJunctionKinkDeg * Math.PI / 180
        // QUAL-21 Phase 5b-1 DECISION (2026-07-25): the admission KEEPS the first-chord proxy.
        // A true-analytic-tangent admission was implemented and measured — it fails BOTH ways:
        //  · it drops the connector at G1 S-joints / cull-created corridor welds whose bench was
        //    covering a real camber/grade SEAM (0.875 m knife-edge at seed-6 (-888,-488) lat 10);
        //  · it newly admits connectors at true-kink nodes the chord read as smooth, whose bench
        //    then FLATTENS a legitimately banked sweeper (same node, same step size).
        // The chord kink ≈ heading kink + curvature/camber activity inside the first chord — an
        // accidental but empirically better-calibrated "does a bench help here" detector than pure
        // heading. The two census over-admissions (11.2°/13.5° first-chord, true kink ≈ 0) are
        // cosmetic paved corners, accepted. Connector DELETION is off the table regardless: 6/12
        // census deg-2 nodes are cull-created with real kinks (up to 89.5°) that need the bench.
        for (const c of clusters) {
            if (c.legs.length < 2) continue
            if (c.legs.length === 2) {
                if (kinkMin <= 0) continue   // slider 0 = deg-2 pads off
                const [A, B] = c.legs
                const dot = Math.max(-1, Math.min(1, A.dir.x * B.dir.x + A.dir.z * B.dir.z))
                const kink = Math.PI - Math.acos(dot)   // away-heading kink: 0 = perfectly continuous
                if (kink <= kinkMin) continue
            }
            // QUAL-13: sloped pad — resolve the cluster's graph node id via any leg's netEntry
            // (endpoint arc 0 → cellA, else cellB) and ride its pad PLANE. nodeY/pos.y become the
            // plane at the cluster center so the pad-mesh fallback + carve agree with the blended
            // approaches instead of the flat endpoint mean. plane = null keeps the flat behavior
            // (deg-2 kink nodes / degenerate strands).
            let plane = null
            if (this._proto?.graph) {
                for (const a of c.legs) {
                    const e = this._network.get(a.runKey)
                    if (!e || !e.cellA || !e.cellB) continue
                    const id = a.arc < 1e-6 ? e.cellA : e.cellB
                    if (this._graphDegreeOf(id) >= 3) { plane = this._junctionPadPlane(id); if (plane) break }
                }
            }
            const nodeY = plane
                ? this._padPlaneY(plane, c.x, c.z)
                : c.ys.reduce((s, v) => s + v, 0) / c.ys.length
            const legs = c.legs.slice().sort((p, q) => Math.atan2(p.dir.x, p.dir.z) - Math.atan2(q.dir.x, q.dir.z))
            const node = {
                pos: new THREE.Vector3(c.x, nodeY, c.z), nodeY, plane, legs, kind: 'AT_GRADE',
            }
            // QUAL-16: build the deg-2 connector fillet arc ONCE here (cached per _networkRev). The mesh
            // (_buildDeg2Ribbon) reads node.deg2.points/halfWidth to sweep the strip, and _resolveRoadSurface
            // projects onto it so the terrain earthwork + collision follow the same arc → no scoop on sharp
            // bends. null (degenerate 2-leg input only, now that _pushDeg2Core has a Hermite rung) → mesh
            // falls back to the pad ladder, no carve candidate.
            if (legs.length === 2) {
                const arc = this._buildDeg2ArcGeom(node)
                if (arc) {
                    node.deg2 = arc
                    // BUG-201: each leg's ribbon ENDS on the connector's mouth, welded there (DEC-068's weld, the
                    // ribbon's last section exactly on the mouth). It used to stop at the bare cutback, 2.5 m short
                    // of the mouth and up to 10.5 m with the sharp-kink pullback, so the leg ran on straight past
                    // the point the connector turns off it and stuck out of the bend's outer edge (up to ~1 m):
                    // the light sliver. Mesh trim, physics overlay (_ribbonDrawnAt) and collider all read this.
                    legs.forEach((a, i) => { a.mouth = arc.mouthD[i]; a.weld = true })
                    // junction-flow: the connector's own reach from the node center, for padReachNodes().
                    // A connector node has no ring (see below) but still OWNS its ground — src/poi.js must
                    // not stack a lay-by on a bend fillet, and the terrain skip guard must not cull its rim.
                    let ar = 0
                    for (const pt of arc.points) {
                        const r = Math.hypot(pt.x - c.x, pt.z - c.z); if (r > ar) ar = r
                    }
                    node.deg2MaxR = ar
                    const seenTiles = new Set()
                    for (const pt of arc.points) {
                        const key = _tileKey(Math.floor(pt.x / CHUNK_SIZE), Math.floor(pt.z / CHUNK_SIZE))
                        if (seenTiles.has(key)) continue
                        seenTiles.add(key)
                        let arr = deg2ArcTiles.get(key); if (!arr) { arr = []; deg2ArcTiles.set(key, arr) }
                        arr.push(arc)
                    }
                }
            }
            // Build + cache the welded pad-boundary RING here (single source of truth): the terrain carve
            // (_junctionPadCarve) reads it to guarantee the whole pad footprint is a first-class carve
            // region, and the mesh (buildJunctionFootprint) reads the SAME ring so mesh == collision. Cached
            // by _networkRev with the rest of _nodeJunctions. ringMaxR = pad reach for the carve quick-reject.
            //
            // QUAL-16 (junction-flow): a deg-2 node that GOT a connector arc has NO pad — the mesh draws the
            // swept ribbon (_buildDeg2Ribbon) and never reaches the ring branch — so giving it one is pure
            // harm: _junctionPadCarve would still excavate the full ~14 m welded footprint (incl. the ~268°
            // back-gap bulb a 2-leg weld produces) at full depth, leaving a bare graded disc with only a
            // ribbon threaded through it (seed-6 1268.7,2719.4 / 1900.7,831.0 — 11–17 m of cut/fill under
            // 57–66% un-paved ring interior). The connector owns its own earthwork end to end
            // (_connectorCarve + collectConnectorSamples, which feeds the terrain skip guard), and the leg
            // ribbons are cut back only as far as the connector's own mouths — no naked gap. ring = null
            // makes every consumer (pad carve, padReachNodes, the mesh's ring branch) skip the node.
            // BUG-59 (owner ruling 2026-09-07: pave the gore to where the pavements part). Each leg of
            // a real (≥3-leg) junction is cut back to the FURTHER of the default cutback and the
            // arc at which its pavement has parted from every sibling's — the same walk the deck
            // hold uses (_legPartingReach), so the pad ends exactly where the profiles let go of the
            // plane. Mouths then never overlap, the exact weld stops self-intersecting at narrow
            // throats (which is what put 47 of 70 junctions on the 13.5 m circle-pad floor), and
            // the ring's reach becomes a property of the junction's own geometry. The ribbon mesh
            // and the marking feather read leg.cutback off the carve-arc record below.
            if (!node.deg2 && c.legs.length >= 3) {
                const cut0 = this.junctionCutbackDist()
                const reach = JN_HOLD_MAX_PLANE + 2 * halfWidth + JN_HOLD_MARGIN
                for (const a of c.legs) {
                    const e = this._network.get(a.runKey)
                    if (!e || !e.polyCum) { a.cutback = cut0; continue }
                    const sibs = []
                    for (const b of c.legs) {
                        if (b === a) continue
                        const sb = this._network.get(b.runKey)
                        if (!sb || !sb.points || !sb.polyCum) continue
                        const L = sb.polyCum[sb.polyCum.length - 1], bAtStart = b.arc < 1e-6
                        sibs.push({ pts: sb.points, cum: sb.polyCum, lo: bAtStart ? 0 : Math.max(0, L - reach), hi: bAtStart ? Math.min(L, reach) : L, twin: this._sameEnds(e, sb) })
                    }
                    a.cutback = Math.max(cut0, this._legPartingReach(e, a.arc < 1e-6, sibs, JN_HOLD_MAX_PLANE))
                    // BUG-146: the walk reads polyline VERTICES (4 m apart) and stops at the plane hold's 30 m, so on two
                    // nearly parallel legs it could end one vertex short of where the pavements really part — and the
                    // two mouths touched with their decks apart (0.20 m at seed 1353361482, 0.12 m at 917338424): a step
                    // the pad can't take out, since past a mouth it must meet each ribbon exactly. So where the
                    // pavements have not parted by the mouth (the walk's own daylight), the cutback marches out to where
                    // they do, 0.25 m at a time — never past RULE_NODE_WINDOW − halfWidth, so the mouth stays inside
                    // the window the pad projects its legs in. Only the pad moves: the deck hold keeps the walk.
                    {
                        const L = e.polyCum[e.polyCum.length - 1], atStart = a.arc < 1e-6, CLEAR = 2 * halfWidth + JN_HOLD_MARGIN
                        const parted = (s) => {
                            const p = this.runPointAt(a.runKey, atStart ? s : L - s)
                            return !p || sibs.every(sb => !(_nearestOnPolyXZ(p.x, p.z, sb.pts, sb.cum, sb.lo, sb.hi)?.d < CLEAR))
                        }
                        const sMax = Math.min(RULE_NODE_WINDOW - halfWidth, L * 0.45 - halfWidth * 0.5)
                        if (a.cutback < sMax && !parted(a.cutback + halfWidth * 0.5)) {
                            let s = a.cutback
                            while (s < sMax && !parted(s)) s += 0.25
                            a.cutback = Math.min(s, sMax)
                        }
                    }
                    // The leg's MOUTH (arc from the node): the chord the ring corners sit on AND, since the
                    // ribbon-pad weld, where the ribbon ENDS — no overlap. ONE source: _junctionMouths, the
                    // ribbon trim and the marking feather all read leg.mouth. A short node↔node run pulls its
                    // mouth in to 45 % of its length.
                    a.mouth = Math.min(a.cutback + halfWidth * 0.5, e.polyCum[e.polyCum.length - 1] * 0.45)
                }
            }
            // A promoted T's THROUGH legs (owner ruling 2026-10-04: the trunk is never re-shaped by the
            // junction — not by the ruled blend, not by the solved pad).
            for (const a of c.legs) {
                const e = this._network.get(a.runKey)
                const id = e && e.cellA && e.cellB ? (a.arc < 1e-6 ? e.cellA : e.cellB) : null
                a.through = !!id && _isPromotedId(id) && this._v2PromotedRole(id, a.runKey) === 'through'
            }
            this._setJunctionRing(node)
            nodes.set(`${Math.round(c.x)},${Math.round(c.z)}`, node)
            for (const a of c.legs) {
                let arr = carveArcs.get(a.runKey); if (!arr) { arr = []; carveArcs.set(a.runKey, arr) }
                // node ref rides along so _carveDirtY can enumerate the SIBLING legs and blend their grades
                // by lateral proximity (the ruled inter-leg surface that kills the Voronoi crease). The node
                // carries pos + legs + plane; the open-rim fallback still reads node.plane in _junctionPadCarve.
                // `mouth` only where a pad is drawn: the ribbon ends welded to the pad's mouth chord there.
                arr.push({ arc: a.arc, node, cutback: a.cutback, through: a.through, mouth: a.weld ? a.mouth : undefined })
            }
        }
        this._nodeJunctions = nodes
        for (const k of this._padSurfCache.keys()) if (!nodes.has(k)) this._padSurfCache.delete(k)
        this._junctionCarveArcs = carveArcs
        this._deg2ArcTiles = deg2ArcTiles
        this._nodeJunctionsRev = this._networkRev
        // BUG-259: an underground junction's pad is paved to its legs' pavement (_junctionRingWeld). Which nodes are
        // underground reads the bores (isMouth → runProfile), which needs the junctions above: so they are flagged
        // now, and their rings and welds rebuilt.
        for (const node of new Set(this._undergroundNodes().values())) {
            if (node.boreJoin) continue
            this._setJunctionRing(node)
            for (const a of node.legs) for (const r of carveArcs.get(a.runKey) ?? []) if (r.node === node && r.arc === a.arc) r.mouth = a.weld ? a.mouth : undefined
        }
        return nodes
    }

    /** node.ring (the welded pad boundary), its reach ringMaxR and each leg's weld flag. */
    _setJunctionRing(node) {
        node.ring = node.deg2 ? null : this._buildJunctionRing(node)
        if (!node.ring) return
        let mr = 0
        for (const rp of node.ring) { const r = Math.hypot(rp.x - node.pos.x, rp.z - node.pos.z); if (r > mr) mr = r }
        node.ringMaxR = mr
        // The ribbon-pad WELD: a leg's ribbon ends exactly on its mouth chord only where the ring
        // really carries that chord as one of its edges (the weld rung always; the hull floor for 98 %
        // of legs). Anywhere else the ribbon keeps its cutback overlap under the pad.
        const halfWidth = this._params.roadHalfWidth
        for (const a of node.legs) a.weld = a.mouth !== undefined && this._ringHasMouth(node.ring, a, halfWidth)
    }

    // ── Junction pad boundary + carve (single source of truth, shared by mesh + collision) ──────
    /** Does the ring carry `leg`'s mouth chord (its two corners, consecutive, to 5 cm) as an edge? */
    _ringHasMouth(ring, leg, halfWidth) {
        const arc = leg.arc + (leg.arc < 1e-6 ? 1 : -1) * leg.mouth
        const c = this.runPointAt(leg.runKey, arc), p = this.runFrameAt(arc, leg.runKey)   // BUG-153: the ribbon's frame
        if (!c || !p) return false
        const t = Math.hypot(p.tx, p.tz) || 1, nx = p.tz / t * halfWidth, nz = -p.tx / t * halfWidth
        const at = (q, x, z) => Math.abs(q.x - x) < 0.05 && Math.abs(q.z - z) < 0.05
        for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length]
            if ((at(a, c.x + nx, c.z + nz) && at(b, c.x - nx, c.z - nz)) || (at(b, c.x + nx, c.z + nz) && at(a, c.x - nx, c.z - nz))) return true
        }
        return false
    }

    /**
     * Assemble the welded pad-boundary RING for a node via the fallback ladder (exact weld → convex
     * hull floor), verifying the weld with _ringSelfIntersects. Moved here from
     * RoadMeshSystem.buildJunctionFootprint so the CARVE path owns the ring; the mesh reads the
     * cached node.ring. Returns an open XZ boundary polygon or null.
     */
    _buildJunctionRing(node) {
        if (!node.legs || node.legs.length < 2) return null
        // The half-fillet weld rung is GONE (owner, 2026-08-27). Censused across the battery it
        // fired 0 times in 176 real junctions: every weld that self-intersects at full fillet also
        // self-intersects at half, because the cause is two mouth CHORDS overlapping and shrinking
        // the corner fillets does not move a mouth. Ladder is weld -> hull.
        // The QUAL-10 CIRCLE pad that sat between them is gone too (owner, 2026-10-12): it fired 0 times
        // in 201 battery junctions, and where it did fire its flared mouths carried no mouth chord, so
        // its ribbons could not weld (the hull carries the chord for 98 % of legs) and read as a glitchy
        // round patch beside welded junctions.
        let ring = this._junctionRingWeld(node)
        if (ring && this._ringSelfIntersects(ring)) ring = null
        // BUG-56 B0 — THE FLOOR. Before this rung the ladder could end in nothing, and did at 27 of
        // 176 real (>=3-leg) junctions across the battery — 15 %, measured 2026-08-27. Every one of
        // them failed the same way: the exact weld SELF-INTERSECTS at both fillet scales because two
        // of the legs leave the node on the same bearing (20 of the 27 are separated by under half a
        // degree — the slowly-diverging Y this whole ticket is about), so their mouth chords overlap
        // and the boundary crosses itself. (The circle pad then failed on them as well: it folded two
        // same-bearing legs into one direction and emitted too few corners.)
        // ring = null makes EVERY consumer skip the node — pad carve, padReachNodes, the mesh's pad
        // branch — while the legs stay cut back, so what shipped was a naked gap where the
        // intersection should be. A crude pad beats that, always. Two-leg nodes too: one whose
        // connector arc is degenerate falls back to this ladder (the circle used to catch it).
        if (!ring || ring.length < 3) ring = this._junctionRingHull(node)
        return (ring && ring.length >= 3) ? ring : null
    }

    /**
     * THE LAST RUNG (BUG-56 B0): the convex hull of every leg's ribbon width at its mouth AND at the
     * node (the leg's own cross-section chord through the node center). Crude on purpose — it has no
     * fillets and no throat sweep, so a junction that lands here is paved as one flat convex plaza
     * rather than a shaped intersection. What it buys is that it CANNOT FAIL: a hull is simple by construction, so _ringSelfIntersects
     * has nothing to reject, and the node chords guarantee at least three distinct points and that the
     * node itself is inside even when every leg leaves on the same side — without the half-width disc
     * that used to seed it (a round back on a one-sided pad).
     *
     * Landing here is a SYMPTOM, not a resolution — the legs that force it are the same
     * shallow-departure forks B4/B5/B6 are about, and as those land the population here should
     * shrink. test/pad-census.mjs prints the count so it stays visible instead of quietly becoming
     * the normal way a junction gets built.
     */
    _junctionRingHull(node) {
        const m = this._junctionMouths(node)
        if (!m) return null
        const { legs, halfWidth } = m
        const nx = node.pos.x, nz = node.pos.z
        const pts = []
        for (const l of legs) {
            for (const [cx, cz] of [[l.cx, l.cz], [nx, nz]]) {
                pts.push({ x: cx - l.dz * halfWidth, z: cz + l.dx * halfWidth })
                pts.push({ x: cx + l.dz * halfWidth, z: cz - l.dx * halfWidth })
            }
        }
        return _convexHullXZ(pts)
    }

    /**
     * The node's LEG MOUTHS: each leg's real cross-section center and outward unit direction at the
     * cut-back, bearing-sorted. ONE definition shared by every rung of the ring ladder, so a
     * fallback pad is anchored to exactly the pavement the exact weld would have welded to. Returns
     * null when any leg's geometry is unusable — the whole ladder then declines together, which is
     * the honest outcome (there is nothing to build a pad against).
     */
    _junctionMouths(node) {
        const road = this
        const params = this._params
        if (!road._network) return null
        const halfWidth = params.roadHalfWidth
        const nx = node.pos.x, nz = node.pos.z
        const cutback = this.junctionCutbackDist()
        const T = cutback + halfWidth * 0.5

        const legs = []
        for (const leg of node.legs) {
            if (leg.arc === undefined || !leg.runKey) return null
            const e = road._network.get(leg.runKey)
            const cum = e?.polyCum
            const len = cum ? cum[cum.length - 1] : 0
            if (!(len > 1e-3)) return null
            const s = leg.arc < 1e-6 ? 1 : -1                       // +arc direction away from node?
            // BUG-59: the mouth sits at THIS leg's cutback — the default, or further out where the
            // leg's pavement is still overlapping a sibling's (leg.cutback, _detectNodeJunctions).
            // leg.mouth (set with leg.cutback in _detectNodeJunctions) on a padded node; the same rule inline
            // for any other caller.
            const mouthArc = leg.arc + s * (leg.mouth ?? Math.min((leg.cutback ?? cutback) + halfWidth * 0.5, len * 0.45))
            const c = road.runPointAt(leg.runKey, mouthArc)
            if (!c) return null
            const prof = road.runFrameAt(mouthArc, leg.runKey)     // BUG-153: the ribbon's frame (the weld's)
            let dx = prof.tx * s, dz = prof.tz * s                  // outward unit dir (away from node)
            const dl = Math.hypot(dx, dz)
            if (dl < 1e-6) return null
            dx /= dl; dz /= dl
            legs.push({ cx: c.x, cz: c.z, dx, dz, bear: Math.atan2(c.x - nx, c.z - nz), runKey: leg.runKey, mouthArc, s, len })
        }
        legs.sort((a, b) => a.bear - b.bear)
        return { legs, T, halfWidth }
    }

    /**
     * QUAL-11 exact-weld pad boundary — each leg's mouth is its own run cross-section chord welded to
     * the trimmed ribbon end; corners between consecutive mouths round the throat; a wide back gap gets
     * a node-centered bulb (open sector) or a straight chord (through road). Pure fn of node + streamed
     * network (window-invariant, D-16). (Formerly RoadMeshSystem._junctionRingWeld.)
     */
    _junctionRingWeld(node) {
        const params = this._params
        const m = this._junctionMouths(node)
        if (!m) return null
        const { legs, T, halfWidth } = m
        const n = legs.length
        // NOTE: the old "pitchfork guard" (reject when Σleg-dirs / n > 0.55) was removed — it rejected
        // valid one-sided tridents whose weld is a clean, non-self-intersecting pad (seed-6 node 253,-131).
        // The real correctness gate is _ringSelfIntersects() in _buildJunctionRing.

        const edgePt = (l, side) => ({ x: l.cx + (-l.dz) * side * halfWidth, z: l.cz + (l.dx) * side * halfWidth })
        // BUG-259: an UNDERGROUND junction (_undergroundNodes) is paved as exactly the legs' own pavement: no fillet,
        // no straight back chord, so the bore floor's gravel shoulder runs on round the chamber and the pad never
        // reaches the lining (seed 2280440363: the hull pad 4.3 m past the wall; 1960791808: fillets 1.5 m into the
        // 3 m shoulder).
        const ug = !!node.underground
        const filletR = ug ? 0 : params.roadFilletRadius
        const ring = []
        let merged = false   // underground: the previous corner merged its two legs' mouths (see below)
        for (let i = 0; i < n; i++) {
            const A = legs[i], B = legs[(i + 1) % n]
            // Mouth chord of A: arriving-corner edge (+1) → departing-corner edge (−1) — the exact weld.
            if (!merged) ring.push(edgePt(A, 1))
            merged = false
            const eA = edgePt(A, -1)
            ring.push(eA)
            const eB = edgePt(B, 1)
            let gap = B.bear - A.bear
            while (gap <= 0) gap += 2 * Math.PI
            if (gap > STRAIGHT_GAP && n >= 3) {
                // Wide back gap: through-road back (anti-parallel legs) keeps a straight chord; an OPEN
                // sector follows both legs' real outer edges in to the node (openBack), so the pad there
                // is exactly the two ribbons' own pavement. (A node-centered bulb used to sweep the
                // roadless gap — a round patch up to 29 m across, owner capture 1792452436172.)
                const ce = this._cornerEdgeFillet(A, B, halfWidth, filletR, T, true)
                // BUG-146: the through road's straight chord is exact only while both legs run straight to their
                // mouths. A long mouth on a bending leg (paved out to where it parts from its sibling) put it up to
                // 2.1 m inside the pavement — dirt bitten out of the road beside the node (seed 917338424 (−111, −464);
                // 0.84 m on main at (101, −987)). Where any true-edge point stands more than 0.3 m outside the chord
                // (away from the node), the ring walks the true edges instead, as an open back does.
                if (!ug && A.dx * B.dx + A.dz * B.dz < -0.85) {
                    const lx = eB.x - eA.x, lz = eB.z - eA.z, ll = Math.hypot(lx, lz) || 1
                    const side = (p) => ((p.x - eA.x) * lz - (p.z - eA.z) * lx) / ll
                    const inward = Math.sign(side(node.pos)) || 1
                    if (!ce || ce.every(p => side(p) * inward > -0.3)) continue   // through-road back: straight chord
                }
                for (const p of ce ?? this._cornerJoin(eA, A, eB, B, filletR, T)) ring.push(p)
                continue
            }
            // A narrow Y-throat needs no special rung any more (BUG-59): its two mouths sit past the
            // point where the ribbons parted (per-leg cutback, _detectNodeJunctions), so the facing
            // mouth edges are already clear of each other and the ordinary crotch fillet below
            // closes the gore at the parting point.
            // Deg-2 kink corners (only a degenerate 2-leg node whose connector arc failed lands here):
            // both sides follow the true ribbon edges — the concave side to its crotch, the convex side
            // in to the node (a straight-chord join would cut the bend's sagitta out of the pavement and
            // leave a hairpin apex unpaved, seed-7 709,-256).
            // Road-side crotch: INTERIOR fillet — tuck the pad boundary concavely into the crotch,
            // tangent to both ribbon edges (a real curb return). The old node-centered OUTWARD-arc
            // override made every corner bulge; the "exposed flat throat" it guarded against is covered
            // by the pad fill itself (mouths sit past the parting point, BUG-59). Prefer the TRUE-edge
            // walk (_cornerEdgeFillet): on curved legs the straight edge-LINE intersection _cornerJoin
            // uses lands wrong (or misses) and un-tucks the corner; the walk follows the real ribbon
            // edges to the real crotch apex. _ringSelfIntersects remains the gate.
            const ce = this._cornerEdgeFillet(A, B, halfWidth, filletR, T, n === 2)
            if (ce) { for (const p of ce) ring.push(p); continue }
            // BUG-259: underground, two legs whose facing edges never cross before their mouths still overlap there
            // (two roads crossing at 3°, seed 2280440363): their mouth chords lie over each other and any corner
            // between them crosses itself. One chord from A's outer corner to B's spans both; neither ribbon welds.
            if (ug) {
                ring.pop()
                merged = true
                if (i === n - 1) ring.shift()
                continue
            }
            for (const p of this._cornerJoin(eA, A, eB, B, filletR, T)) ring.push(p)
        }
        // Drop consecutive duplicates (incl. the wrap seam).
        const out = []
        for (const p of ring) {
            const q = out[out.length - 1]
            if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 0.05) out.push(p)
        }
        while (out.length >= 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) <= 0.05) out.pop()
        return out.length >= 3 ? out : null
    }

    /**
     * Corner points joining leg A's departing ribbon-edge line to leg B's arriving edge line: a true
     * tangent-arc fillet where the edge lines intersect node-side, else a tangent-matched cubic Hermite.
     * (Formerly RoadMeshSystem._cornerJoin — pure geometry.)
     */
    _cornerJoin(eA, A, eB, B, filletR, T) {
        const qx = eA.x - eB.x, qz = eA.z - eB.z
        const det = B.dx * A.dz - A.dx * B.dz
        if (Math.abs(det) > 1e-4) {
            const t = (B.dx * qz - B.dz * qx) / det
            const u = (A.dx * qz - A.dz * qx) / det
            const tMax = T * 3.5
            if (t > 0.5 && u > 0.5 && t < tMax && u < tMax) {
                const C = { x: eA.x - A.dx * t, z: eA.z - A.dz * t }
                const cosPhi = Math.max(-1, Math.min(1, A.dx * B.dx + A.dz * B.dz))
                const phi = Math.acos(cosPhi)
                if (phi > 0.06 && phi < Math.PI - 0.06) {
                    const tanHalf = Math.tan(phi / 2)
                    const r = Math.min(filletR, Math.min(t, u) * tanHalf * 0.95)
                    if (r < 0.15) return [C]
                    const L = r / tanHalf
                    const TA = { x: C.x + A.dx * L, z: C.z + A.dz * L }
                    const TB = { x: C.x + B.dx * L, z: C.z + B.dz * L }
                    let bx = A.dx + B.dx, bz = A.dz + B.dz
                    const bl = Math.hypot(bx, bz) || 1
                    const h = r / Math.sin(phi / 2)
                    const O = { x: C.x + (bx / bl) * h, z: C.z + (bz / bl) * h }
                    const a0 = Math.atan2(TA.x - O.x, TA.z - O.z)
                    let dAng = Math.atan2(TB.x - O.x, TB.z - O.z) - a0
                    while (dAng > Math.PI) dAng -= 2 * Math.PI
                    while (dAng < -Math.PI) dAng += 2 * Math.PI
                    const steps = Math.max(2, Math.min(16, Math.ceil(Math.abs(dAng) * r / 1.2)))
                    const arc = [TA]
                    for (let k = 1; k < steps; k++) {
                        const ang = a0 + dAng * (k / steps)
                        arc.push({ x: O.x + Math.sin(ang) * r, z: O.z + Math.cos(ang) * r })
                    }
                    arc.push(TB)
                    return arc
                }
            }
        }
        const dist = Math.hypot(eB.x - eA.x, eB.z - eA.z)
        if (dist < 0.05) return []
        const m0x = -A.dx * dist, m0z = -A.dz * dist
        const m1x = B.dx * dist,  m1z = B.dz * dist
        const K = Math.max(4, Math.min(16, Math.ceil(dist / 1.5)))
        const pts = []
        for (let k = 1; k < K; k++) {
            const tt = k / K, t2 = tt * tt, t3 = t2 * tt
            const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + tt, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2
            pts.push({
                x: h00 * eA.x + h10 * m0x + h01 * eB.x + h11 * m1x,
                z: h00 * eA.z + h10 * m0z + h01 * eB.z + h11 * m1z,
            })
        }
        return pts
    }

    /**
     * Interior corner via TRUE ribbon edges: walk leg A's departing edge (side −1) and leg B's
     * arriving edge (side +1) from the node out to their mouths along the real curved centerlines
     * (runPointAt/runProfile — the mouth frame family, walked inbound of the mouths), find
     * the OUTERMOST crossing of the two edge polylines (the real crotch apex), and join with a small
     * tangent fillet built from the crossing's LOCAL edge directions. Straight edge-LINE intersection
     * (_cornerJoin) gets this wrong on curved legs — three of four corners at seed-6 (939,−1410)
     * missed their fillet window and fell to the fat Hermite, leaving the pad bulged. Returns ring
     * points strictly between eA and eB (mouth edge points, pushed by the caller): down A's true edge
     * → fillet → back up B's true edge. null when the edges never cross inside the walk (diverging
     * gore — caller falls back to _cornerJoin), unless `openBack`: then a diverging pair returns both
     * true edges walked in to where they come closest (the node end on a clean pair), so an open back sector is paved as exactly the two
     * ribbons' own pavement. Pure fn of the streamed network (D-16).
     */
    _cornerEdgeFillet(A, B, halfWidth, filletR, T, openBack = false) {
        const STEP = 1.0
        const walkIn = (l, side) => {
            const a0 = l.s > 0 ? 0 : l.len            // node-end arc of this leg
            const extMax = Math.abs(l.mouthArc - a0)  // mouth sits at ext = extMax
            if (!(extMax > STEP)) return null
            const pts = []
            for (let ext = 0; ; ext += STEP) {
                const e = Math.min(ext, extMax)
                const a = a0 + l.s * e
                const c = this.runPointAt(l.runKey, a)
                if (!c) return null
                const prof = this.runFrameAt(a, l.runKey)   // BUG-153: the ribbon's frame
                let dx = prof.tx * l.s, dz = prof.tz * l.s
                const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl
                pts.push({ x: c.x + (-dz) * side * halfWidth, z: c.z + dx * side * halfWidth, ext: e, dx, dz })
                if (e >= extMax) break
            }
            return pts.length >= 2 ? pts : null
        }
        const pA = walkIn(A, -1), pB = walkIn(B, +1)
        if (!pA || !pB) return null
        // Outermost polyline crossing (max combined ext = nearest the mouths) — the crotch apex.
        let best = null
        for (let i = 0; i < pA.length - 1; i++) for (let j = 0; j < pB.length - 1; j++) {
            const ax = pA[i].x, az = pA[i].z, bx = pA[i + 1].x, bz = pA[i + 1].z
            const cx = pB[j].x, cz = pB[j].z, dx = pB[j + 1].x, dz = pB[j + 1].z
            const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx)
            if (Math.abs(den) < 1e-9) continue
            const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den
            const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den
            if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue
            const extA = pA[i].ext + t * (pA[i + 1].ext - pA[i].ext)
            const extB = pB[j].ext + u * (pB[j + 1].ext - pB[j].ext)
            if (!best || extA + extB > best.extA + best.extB) best = { extA, extB, x: ax + t * (bx - ax), z: az + t * (bz - az) }
        }
        if (!best) {
            if (!openBack) return null
            // Join the two edges where they come closest — the node end on a clean pair; a meter or so
            // out where a run bends in its first meters and the node-end points land crossed (seed-6
            // 5541,-89).
            let bi = 0, bj = 0, bd = Infinity
            for (let i = 0; i < pA.length - 1; i++) for (let j = 0; j < pB.length - 1; j++) {
                const d = Math.hypot(pA[i].x - pB[j].x, pA[i].z - pB[j].z)
                if (d < bd) { bd = d; bi = i; bj = j }
            }
            return [...pA.slice(bi, -1).reverse(), ...pB.slice(bj, -1)]
        }
        // BUG-259: no fillet (an underground junction): down A's true edge to the apex, back up B's.
        if (!(filletR > 0)) return [...pA.slice(0, -1).filter((p) => p.ext > best.extA).reverse(), { x: best.x, z: best.z }, ...pB.slice(0, -1).filter((p) => p.ext > best.extB)]
        const extMaxA = pA[pA.length - 1].ext, extMaxB = pB[pB.length - 1].ext
        // Hand the fillet off to the straight-line builder a few meters up each edge from the apex,
        // using the LOCAL sample positions/tangents there (the edges are locally straight over ≤6 m).
        const hand = Math.min(6, (extMaxA - best.extA) * 0.8, (extMaxB - best.extB) * 0.8)
        if (hand < 0.5) return [{ x: best.x, z: best.z }]   // apex at the mouths: sharp corner point
        let ia = pA.length - 1; while (ia > 0 && pA[ia - 1].ext >= best.extA + hand) ia--
        let ib = pB.length - 1; while (ib > 0 && pB[ib - 1].ext >= best.extB + hand) ib--
        const hA = pA[ia], hB = pB[ib]
        const corner = this._cornerJoin(hA, hA, hB, hB, filletR, T)
        const out = []
        for (let i = pA.length - 2; i >= ia; i--) out.push(pA[i])   // down A's edge (mouth pt = eA, already pushed)
        for (const p of corner) out.push(p)
        for (let j = ib; j <= pB.length - 2; j++) out.push(pB[j])   // back up B's edge (eB pushed next)
        return out
    }

    /** XZ self-intersection test for an assembled pad boundary. (Formerly _ringSelfIntersects.) */
    _ringSelfIntersects(ring) {
        const m = ring.length
        const cross = (ax, az, bx, bz) => ax * bz - az * bx
        for (let i = 0; i < m; i++) {
            const a = ring[i], b = ring[(i + 1) % m]
            for (let j = i + 2; j < m; j++) {
                if (i === 0 && j === m - 1) continue
                const c = ring[j], d = ring[(j + 1) % m]
                const d1 = cross(b.x - a.x, b.z - a.z, c.x - a.x, c.z - a.z)
                const d2 = cross(b.x - a.x, b.z - a.z, d.x - a.x, d.z - a.z)
                const d3 = cross(d.x - c.x, d.z - c.z, a.x - c.x, a.z - c.z)
                const d4 = cross(d.x - c.x, d.z - c.z, b.x - c.x, b.z - c.z)
                if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return true
            }
        }
        return false
    }

    /**
     * Signed XZ distance from an open boundary ring to (x,z): NEGATIVE inside, POSITIVE outside (= min
     * distance to any boundary edge, incl. the implicit closing edge). Even-odd point-in-polygon for the
     * sign; per-segment closest-point for the magnitude.
     */
    _signedRingDist(ring, x, z) {
        const n = ring.length
        let inside = false, minD2 = Infinity
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = ring[i].x, zi = ring[i].z, xj = ring[j].x, zj = ring[j].z
            if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside
            const dx = xj - xi, dz = zj - zi
            const l2 = dx * dx + dz * dz || 1
            let t = ((x - xi) * dx + (z - zi) * dz) / l2
            t = t < 0 ? 0 : t > 1 ? 1 : t
            const px = xi + t * dx, pz = zi + t * dz
            const d2 = (x - px) * (x - px) + (z - pz) * (z - pz)
            if (d2 < minD2) minD2 = d2
        }
        const d = Math.sqrt(minD2)
        return inside ? -d : d
    }

    /**
     * Junction PAD carve at world (wx,wz): makes the entire welded pad footprint (node.ring, incl. the
     * back-arc bulb) a first-class carve region so mesh == collision everywhere on the pad — not just
     * along the leg corridors. It only EXTENDS COVERAGE; the design SURFACE it carves to is the SAME
     * surface the pad MESH rides — the resolve-free node surface _nodeSurfaceTop (PERF-25: the ruled
     * inter-leg blend road-mesh.js samplePadY also reads) minus clearance, falling back to the fitted pad
     * plane only where no leg answers (the far open-side rim). So where the leg carve already covers,
     * _mergeCarve keeps the leg's designY (no seam, no mesh/physics step on climbing/descending legs);
     * where the leg carve returned null (beyond its toe or outside every run footprint — the open
     * sector), pad supplies full coverage. INSIDE the ring
     * blendW = 1; OUTSIDE it ramps designY → raw over shoulder + fill/cut toe (the SAME run params
     * _carveCrossSection uses), driven by distance outside the ring. DIRT convention (clearance
     * subtracted), composed with the leg carve by _mergeCarve. Returns {blendW,gradeY}|null (raw terrain).
     * BUG-259: an UNDERGROUND node (_undergroundNodes) owns only probes below its bore apex, the bore-ownership rule
     * (_sampleCarve): `queryY` undefined (the terrain skin, a Y-less caller) or above it reads raw hill.
     */
    _junctionPadCarve(wx, wz, rawAmp, queryY) {
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()
        const nodes = this._nodeJunctions
        if (!nodes || nodes.size === 0) return null
        const p = this._params
        const shoulderWidth = p.roadShoulderWidth   ?? 2.5
        const fillSlope     = p.roadFillSlope        ?? 3.0
        const cutSlope      = p.roadCutSlope         ?? 1.0
        const maxToe        = p.roadMaxEmbankmentToe
        const clearanceMargin = p.roadClearanceMargin
        const reachCap = PAD_RIM_HOLD + shoulderWidth + maxToe

        // This runs for every ground-height sample (≈900 per physics step, plus every carved terrain
        // vertex), and it used to test EVERY ringed node in the network each time — a cost that grew
        // with the network (a story region holds several times the nodes of a free-roam window).
        // The index lists, per CHUNK_SIZE tile, the nodes whose reach disc can touch it, in the
        // node Map's own order: the same survivors, tested in the same order, so the answer (and the
        // strict-< tie-break) is unchanged. Rebuilt when the nodes or the reach parameters change.
        let idx = this._padTiles
        if (!idx || idx.nodes !== nodes || idx.reachCap !== reachCap) {
            const tiles = new Map()
            for (const node of nodes.values()) {
                if (!node.ring) continue
                const r = (node.ringMaxR ?? 0) + reachCap + 1
                const tx0 = Math.floor((node.pos.x - r) / CHUNK_SIZE), tx1 = Math.floor((node.pos.x + r) / CHUNK_SIZE)
                const tz0 = Math.floor((node.pos.z - r) / CHUNK_SIZE), tz1 = Math.floor((node.pos.z + r) / CHUNK_SIZE)
                for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
                    const k = _tileKey(tx, tz)
                    let arr = tiles.get(k); if (!arr) { arr = []; tiles.set(k, arr) }
                    arr.push(node)
                }
            }
            idx = this._padTiles = { nodes, reachCap, tiles }
        }
        const near = idx.tiles.get(_tileKey(Math.floor(wx / CHUNK_SIZE), Math.floor(wz / CHUNK_SIZE)))
        if (!near) return null

        // Pick the ring this point is most inside (or nearest outside) among nearby nodes.
        let best = null, bestSd = Infinity
        for (const node of near) {
            const cd = Math.hypot(wx - node.pos.x, wz - node.pos.z)
            if (cd > (node.ringMaxR ?? 0) + reachCap + 1) continue
            const sd = this._signedRingDist(node.ring, wx, wz)
            if (sd < bestSd) { bestSd = sd; best = node }
        }
        if (!best) return null
        this._undergroundNodes()
        if (best.underground && !(queryY < best.pos.y + p.tunnelBoreRadius)) return null

        // Design surface = the resolve-FREE node surface (_nodeSurfaceTop): the SAME ruled inter-leg
        // blend the leg cross-sections ride (_carveDirtY), but based on the node's OWN nearest leg
        // branch instead of a free _resolveRoadSurface — a pure, position-continuous function of the
        // node record. PERF-25: this replaced the 5-point neighborhood-MIN of sampleRoadTopY (5 full
        // resolves + 5 blends per physics sample, unmemoizable under mm suspension jitter). The min's
        // crease duck armored against free-resolve tears (adjacent samples resolving to different,
        // possibly UNRELATED runs); with the base pinned to the node's own legs that tear source is
        // gone, and the fixed PAD_DIRT_EXTRA margin (feathered with the rim ramp) keeps the dirt under
        // the asphalt across a terrain cell. Fall back to the fitted pad plane where no leg is in
        // range (degenerate strands). Mesh (_buildCarveTable) evaluates the same function ⇒
        // mesh == collision unchanged as an invariant.
        const planeTop = best.plane ? this._padPlaneY(best.plane, wx, wz) : best.nodeY
        const ns = this._nodeSurfaceTop(best, wx, wz)
        const topC = (ns != null && isFinite(ns)) ? ns : planeTop
        // RIM HOLD: keep full pad depth (blendW=1) out to PAD_RIM_HOLD beyond the ring, not just inside
        // it. The terrain grid is 1 m; without the hold, a vertex just OUTSIDE the ring already rides
        // partway up the cut bank, and the triangle it shares with an inside vertex interpolates ABOVE
        // the pad surface up to a cell-diagonal (~1.4 m) INSIDE the ring. Holding full depth for ≥ one
        // cell diagonal guarantees every triangle touching the pad interior has ALL its vertices at the
        // deepened design dirt, so the fill/cut feather starts one cell out. padTopY (inside the ring
        // only) is the asphalt surface physics rides — see the pad overlay in _sampleCarveWorld.
        // padTopY carries the apron lift so it is byte-identical to the pad MESH vertex height
        // (road-mesh.js samplePadY = _nodeSurfaceTop + roadJunctionApronLift); the design DIRT below
        // deliberately does not (a lifted apron just gets more clearance under it). Lift is 0 by
        // default, so this is a no-op unless the user raises the slider.
        const padTopY = bestSd <= 0 ? topC + p.roadJunctionApronLift : null
        // BUG-122: PAD_DIRT_EXTRA is armor UNDER the pad's asphalt, so it stops at the ring. Outside it the
        // dirt is exposed beside an asphalt edge (the pad's own rim, or a leg ribbon running on past the mouth)
        // and stands clearanceMargin below the top, the same designed curb as every ribbon edge. When the extra
        // ran on through the hold band and the ramp, every pad rim dropped clearance + PAD_DIRT_EXTRA (0.30 m,
        // twice the ribbon's 0.15) and dragged that doubled lip up to ~20 m along the approach ribbons' edges
        // (36 of 52 leg edges on random seeds; a wheel climbing back on at 15 m/s took a 75 kN strut spike). The
        // dirt steps 0.15 m at the ring edge itself, which is where the asphalt edge is: under the pad on one
        // side, the curb's drop on the other.
        if (bestSd <= PAD_RIM_HOLD) return { blendW: 1.0, gradeY: topC - clearanceMargin - (bestSd <= 0 ? PAD_DIRT_EXTRA : 0), padTopY, sd: bestSd, node: bestSd <= 0 ? best : null }

        // Outside the hold band: ramp designY → raw over shoulder + fill/cut toe, mirroring
        // _carveCrossSection (which ramps beyond carveHalfWidth). `over` = distance past the hold.
        const designY = topC - clearanceMargin
        const over = bestSd - PAD_RIM_HOLD
        const fillReach = shoulderWidth + Math.max(0, designY - rawAmp) * fillSlope
        const cutReach  = shoulderWidth + Math.max(0, rawAmp - designY) * cutSlope
        const beyondToe = Math.min(Math.max(fillReach, cutReach), maxToe)
        if (over >= beyondToe) return null
        const ramp = Math.max(shoulderWidth, beyondToe)
        const u = Math.min(1, over / ramp)
        const w = 1.0 - u * u * (3.0 - 2.0 * u)
        return { blendW: w, gradeY: designY, padTopY: null, sd: bestSd }
    }

    /**
     * PERF-25: the node's asphalt-top surface at (wx,wz), resolve-free. Projects the query onto the
     * node's OWN legs (cached windows + the per-leg single-slot memo — a _sampleCarveWorld query
     * shares feet with the leg cross-section's ruled blend), picks the nearest branch as the base
     * cross-section, and evaluates the SAME _carveDirtY ruled blend the ribbons ride — no
     * _resolveRoadSurface. Where the nearest branch coincides with what a free resolve would pick
     * (everywhere except the old degenerate-node tear lines) this equals the old sampleRoadTopY within
     * float noise; at the tear lines it is the CONTINUOUS leg-based value instead of the jumping
     * free-resolve one. Returns asphalt top (clearance included) or null when no leg branch is in
     * range (caller falls back to the pad plane).
     *
     * The nearest-branch pick only sets the crown/camber fold's frame (signedLat, arcS, runKey); the
     * GRADE comes from _carveDirtY's ruled blend, which enumerates every leg and is a pure function of
     * position. So the branch switch is not itself a crease source — the pad's 1.3 m knee was in the
     * ruled blend's gap clamp (see RULE_SOFT), and with that smoothed the switch measures as no seam
     * at all (a runner-up cross-section blend on top of it moved the pad field by < 1 mm at every
     * seed-6 site, so it is deliberately NOT paid for here).
     */
    _nodeSurfaceTop(node, wx, wz) {
        if (!node.ring || !node.legs || node.legs.length < 3) return this._legSurfaceTop(node, wx, wz)
        if (node.padSurf === undefined) node.padSurf = this._buildPadSurface(node)
        const ps = node.padSurf
        if (!ps) return this._legSurfaceTop(node, wx, wz)
        const r = Math.hypot(wx - node.pos.x, wz - node.pos.z)
        if (r >= ps.r1) return this._legSurfaceTop(node, wx, wz)
        const g = _padGridSample(ps, wx, wz)
        // Radial hand-off to the leg field well outside the ring + rim hold (dirt only, never asphalt).
        const qu = Math.max(0, (r - ps.r0) / (ps.r1 - ps.r0)), q = qu * qu * (3 - 2 * qu)
        // Exactness mask: on a leg's own ribbon past its mouth (or anywhere on a T's through road) the
        // pad IS that road's deck — the seam with the ribbon mesh is exact, and the trunk untouched.
        let y = g
        const rib = this._padRibbonMask(node, ps, wx, wz)
        if (rib.m > 0) y += rib.m * (rib.y - y)
        if (q > 0) { const leg = this._legSurfaceTop(node, wx, wz); if (leg != null) y += q * (leg - y) }
        if (ps.anyThrough) {
            const own = this._throughDeckTop(node, ps, wx, wz)
            if (own) y += own.m * (own.y - y)
        }
        return y
    }

    /**
     * A promoted T's through road, read DIRECTLY on its own centerline: {y, m} with y the nearer
     * through leg's own deck at (wx,wz) — profile + crown + camber, no inter-leg blend — and m its
     * weight: 1 on the pavement, easing to 0 over the last `ease` meters INSIDE its edge (the solved
     * surface is sampled on the pavement, so it already agrees there — the ease has nothing to bend).
     * null off the pavement. null when no through leg is in
     * range.
     * BUG-137: the halves share the node, not their decks. Where the trunk bends at its T, a point on the
     * inside of the bend lies beside both halves at different stations, and on a 15–20 % grade their decks
     * there differ by the grade change between those stations (0.24 m at seed 917338424's causeway T). So the
     * halves within PAD_THROUGH_BLEND of the nearest are smoothstep-blended by distance, not picked: equal
     * at the bisector, the nearer alone a blend-width past it. On a straight trunk the nearer leads by more
     * than that everywhere off the node, so nothing changes there.
     */
    _throughDistance(node, through, wx, wz) {
        let d2 = Infinity
        for (let li = 0; li < node.legs.length; li++) {
            if (!through[li]) continue
            const leg = node.legs[li], ne = this._network.get(leg.runKey)
            const prs = ne && this._projectLegMemo(ne, leg, wx, wz)
            if (prs) for (const pr of prs) if (pr.d2 < d2) d2 = pr.d2
        }
        return Math.sqrt(d2)
    }

    _throughDeckTop(node, ps, wx, wz, ease = PAD_THROUGH_EASE) {
        const hw = this._params.roadHalfWidth
        const d = this._throughDistance(node, ps.through, wx, wz)
        if (!(d <= hw)) return null
        // each through half's own deck and its distance (|lateral| + overshoot past its end); then the blend
        const ys = _thrY, es = _thrE
        let n = 0, eMin = Infinity
        for (let li = 0; li < node.legs.length && n < 4; li++) {
            if (!ps.through[li]) continue
            const leg = node.legs[li], ne = this._network.get(leg.runKey)
            const prs = ne && this._projectLegMemo(ne, leg, wx, wz)
            if (!prs?.length) continue
            let pr = null
            for (const q of prs) if (!pr || q.d2 < pr.d2) pr = q
            ys[n] = this._legDeckTop(ne, leg, pr, wx, wz, _thrOut)
            es[n] = _thrOut.lat + _thrOut.over
            if (es[n] < eMin) eMin = es[n]
            n++
        }
        if (!n) return null   // guard: d ≤ hw means some half projected, but never let a NaN height out
        let ySum = 0, wSum = 0
        for (let k = 0; k < n; k++) {
            const u = 1 - (es[k] - eMin) / PAD_THROUGH_BLEND
            if (u <= 0) continue
            const w = u >= 1 ? 1 : u * u * (3 - 2 * u)
            ySum += w * ys[k]; wSum += w
        }
        const lu = Math.min(1, Math.max(0, (hw - d) / ease))
        return { y: ySum / wSum, m: lu * lu * (3 - 2 * lu) }
    }

    /**
     * A leg's OWN deck at (wx,wz), from its projection foot `pr`: profile + crown + camber, with NO
     * inter-leg blend (wx/wz are not passed on to _carveDirtY). That is the cross-section the ribbon
     * MESH draws (sweepRibbon, potholes aside), so the pad hands off to it at the mouths. The blended
     * _legSurfaceTop keeps the siblings' pull right onto a leg's pavement edge (RULE_SOFT) and missed
     * the ribbon's edge by up to 42 cm at the mouth corners (BUG-82 follow-up, the ribbon-pad tears).
     */
    // The ribbon draws a cross-section as a straight line through runPointAt(s), perpendicular to the
    // runProfile tangent at s, at ONE height per s. So the deck it draws at (wx,wz) is the section
    // whose line passes through the point: a few Newton steps on (p − c(s))·t(s) = 0 from the polyline
    // foot. The polyline segment's own frame put a point 5 m out on a tight bend at a different station
    // than the ribbon does — on a steep grade a 14–18 cm miss at the mouth corners, where the pad welds
    // to the ribbon's section vertices (BUG-82 defect, found on BUG-63's restored seed-7 T: a leg
    // turning 40° in its first 12.5 m on a 37 % cross-slope).
    // BUG-137: the station stays on the run. runPointAt clamps to the run's ends, so a point past one (the
    // outside of a through road's kink at its T, where both halves' feet sit on the node) kept stepping s
    // outward while the point stood still — and the two halves' runaway decks disagreed by up to 0.8 m,
    // which the nearer-half pick in _throughDeckTop turned into a 0.49 m cliff on the pavement. Past an end
    // the deck carries on at the end section's own grade, `over` meters along the end tangent (a trunk half
    // read past the node then agrees with the other half, which continues the same road). `out`, if given,
    // gets the point's |lateral| from the section line and that overshoot.
    // PERF-43: one sample asks for the same leg's deck at the same point twice (_padRibbonMask, then _throughDeckTop on a
    // T's trunk): a one-slot memo on the leg answers the second. (Starting the Newton walk at a station an earlier sample
    // converged to saved nothing — it is quadratic, so 1 m nearer is not a step fewer — so each sample walks its own.)
    _legDeckTop(ne, leg, pr, wx, wz, out) {
        const mo = leg._ldt
        if (mo && mo.pr === pr && mo.wx === wx && mo.wz === wz) {
            if (out) { out.lat = mo.lat; out.over = mo.over; out.s = mo.s }
            return mo.y
        }
        const o = leg._ldt ??= { pr: null, wx: 0, wz: 0, y: 0, lat: 0, over: 0, s: 0 }
        const y = this._legDeckSolve(ne, leg, pr, wx, wz, o)
        o.pr = pr; o.wx = wx; o.wz = wz; o.y = y
        if (out) { out.lat = o.lat; out.over = o.over; out.s = o.s }
        return y
    }

    // runFrameAt(s).tx/tz without the profile sample where the run has the centerline the tangent comes from (the
    // chord tangent otherwise IS runProfile's, so that case still takes it).
    _ribbonFrameTangent(s, runKey) {
        const e = this._network?.get(runKey)
        if (!e || !e.centerline || !(e.centerline.length > 1e-6) || !e.clArc || !e.polyCum) return this.runFrameAt(s, runKey, _CD_RP)
        return this._ribbonTangentAt(s, runKey, _CD_RT)
    }

    _legDeckSolve(ne, leg, pr, wx, wz, out) {
        const cm = this._params.roadClearanceMargin
        const sMax = ne.polyCum?.[ne.polyCum.length - 1] ?? Infinity
        let s = pr.arcS, c = null, rp = null
        for (let k = 0; k < 4; k++) {
            c = this.runPointAt(leg.runKey, s)
            rp = this._ribbonFrameTangent(s, leg.runKey)   // BUG-153: the drawn ribbon's section line
            if (!c) break
            const ds = (wx - c.x) * rp.tx + (wz - c.z) * rp.tz
            s = Math.max(0, Math.min(sMax, s + ds))
            if (Math.abs(ds) < 1e-4) break
        }
        if (!c) {
            if (out) { out.lat = Math.sqrt(pr.d2); out.over = 0; out.s = pr.arcS }
            return this._carveDirtY(pr.signedLat ?? 0, pr.arcS, leg.runKey, 1) + cm
        }
        c = this.runPointAt(leg.runKey, s)
        rp = this._ribbonFrameTangent(s, leg.runKey)
        const tx = rp.tx, tz = rp.tz, lat = (wx - c.x) * tz - (wz - c.z) * tx, along = (wx - c.x) * tx + (wz - c.z) * tz
        const over = s >= sMax ? Math.max(0, along) : s <= 0 ? Math.max(0, -along) : 0
        let y = this._carveDirtY(lat, s, leg.runKey, 1) + cm
        if (over > 0) {
            const h = Math.min(0.5, sMax / 2)
            y += (y - this._carveDirtY(lat, s <= 0 ? h : sMax - h, leg.runKey, 1) - cm) / h * over
        }
        if (out) { out.lat = Math.abs(lat); out.over = over; out.s = s }
        return y
    }

    /**
     * The ribbon-exactness weight `m` at (wx,wz) for a solved pad, and `y` the deck it pulls toward (the
     * winning leg's OWN deck, _legDeckTop — the ribbon mesh's surface): 1 on a leg's pavement past its mouth
     * (the through legs of a promoted T along their whole length — owner ruling 2026-10-04, "through
     * road untouched"), easing to 0 over PAD_MOUTH_EASE inside the mouth and over 1 m past the
     * pavement edge. Continuous, so the hand-off between the solved surface and the ribbons carries
     * no step.
     */
    // Through legs too: past its mouth a trunk meets its own ribbon like any leg, and _throughDeckTop's
    // 2 m edge ease left the fitted surface 21 cm off the ribbon's edge there. Inside the cut (where a
    // side road bends onto the trunk) this mask is 0 and _throughDeckTop rules, as before.
    // BUG-144: where two legs' bands meet, `y` is not the heavier leg's deck. Two nearly parallel legs 28 m out from a
    // big node disagree by up to 0.23 m, and the pick tore the pad where one band took over. Now: in the gap between
    // pavements each deck is weighted by v / (its distance past its own edge), so each leg is exact at its own edge and
    // the gap is a straight ramp between the two; where pavements overlap, by v × the depth inside each, which meets
    // the one-leg case continuously at either edge. With one leg in range it is that leg's deck, as before.
    _padRibbonMask(node, ps, wx, wz) {
        const hw = this._params.roadHalfWidth
        let m = 0, yIn = 0, wIn = 0, yOut = 0, wOut = 0
        for (let li = 0; li < node.legs.length; li++) {
            const leg = node.legs[li]
            const ne = this._network.get(leg.runKey)
            if (!ne) continue
            const prs = this._projectLegMemo(ne, leg, wx, wz)
            if (!prs) continue
            for (const pr of prs) {
                const d = Math.sqrt(pr.d2), lu = Math.min(1, Math.max(0, hw + 1 - d))
                if (lu <= 0) continue
                // BUG-146: the ease runs along the station the RIBBON draws (_legDeckTop's section through the point), not
                // the polyline foot's arcS. On the inside of a polyline kink the nearest foot jumps segments at the
                // bisector (1 m, 4.9 m out on seed 917338424's 12° kink), and an ease sitting there tore the pad 0.11 m.
                // A foot 2 m short of the ease (d·tan(φ/2) at 6 m out: kinks to 37°) is inside it whatever the
                // station, and skips the deck solve as before.
                const c0 = ps.cut[li] - PAD_MOUTH_EASE
                if (Math.abs(pr.arcS - leg.arc) < c0 - 2) continue
                const y = this._legDeckTop(ne, leg, pr, wx, wz, _ribOut), e = d - hw
                const au = Math.min(1, Math.max(0, (Math.abs(_ribOut.s - leg.arc) - c0) / PAD_MOUTH_EASE))
                if (au <= 0) continue
                const v = lu * lu * (3 - 2 * lu) * au * au * (3 - 2 * au)
                if (v > m) m = v
                if (e < 0) { yIn -= e * v * y; wIn -= e * v } else { const w = v / Math.max(e, 1e-6); yOut += w * y; wOut += w }
            }
        }
        return { m, y: wIn > 0 ? yIn / wIn : wOut > 0 ? yOut / wOut : 0 }
    }

    /**
     * THE SOLVED PAD (owner 2026-10-04: "the smoothest possible surface that connects all the
     * incoming roads"). The pad interior used to be the ruled blend of each leg's own profile —
     * profiles that had been bent onto a fitted plane out to the mouth and eased back past it — and
     * that composition dipped 0.2–1.6 m below the smooth join inside the ring (test/junction-ride.mjs:
     * median 0.18 m, p99 0.93 m over 1228 leg-to-leg paths), the "fall into the pad, climb out".
     *
     * Now: a THIN-PLATE SPLINE — the exact minimizer of bending energy ∫(f_xx² + 2f_xz² + f_zz²)
     * among all surfaces through the given points — fitted to the decks of the roads OUTSIDE the
     * pad: three lines (center and both pavement edges + 1 m) on every leg from its mouth outward,
     * and on a promoted T's through road along its whole length (it is held, not solved). Nothing
     * inside the ring is prescribed: the pad is whatever bends least while meeting every road in
     * height, grade and cross-slope. All legs equal at a plain node (owner ruling, no "main road").
     *
     * Baked once per node onto a PAD_GRID_H grid (cached on the node, rebuilt with it per
     * _networkRev) and read back bicubically, so the field is C1 and costs 16 reads per sample.
     * Mesh (samplePadY), physics (padTopY) and the carve all read _nodeSurfaceTop ⇒ mesh == collision.
     * Pure fn of the node record ⇒ window-invariant like the rest of the node blend.
     */
    _buildPadSurface(node) {
        const hw = this._params.roadHalfWidth
        const clearanceMargin = this._params.roadClearanceMargin
        const cx = node.pos.x, cz = node.pos.z
        const xs = [], zs = [], ys = []
        const through = [], cut = []
        const add = (x, z, thr, own) => {
            for (let k = 0; k < xs.length; k++) {
                const dx = xs[k] - x, dz = zs[k] - z
                if (dx * dx + dz * dz < PAD_TPS_MIN_SEP * PAD_TPS_MIN_SEP) return
            }
            // A T's trunk is sampled on its own deck across its pavement; a side road's sample on the
            // trunk pavement or in the PAD_THROUGH_FREE strip past it is dropped — that strip is the room
            // the spline bends in between the two (seed 6 (-2041,1974): two decks 1 m apart overshot 0.6 m).
            // Dropping more than that starved the side mouth and creased the pad where the ribbon blend
            // took over (capture 1791130261179).
            let y
            if (thr) {
                const own = this._throughDeckTop(node, { through }, x, z, 1e-6)
                if (!own) return
                y = own.y
            } else {
                if (anyThrough && Math.hypot(x - cx, z - cz) < r1 && this._throughDistance(node, through, x, z) < hw + PAD_THROUGH_FREE) return
                y = own ?? this._legSurfaceTop(node, x, z)
            }
            if (y == null || !isFinite(y)) return
            xs.push(x); zs.push(z); ys.push(y)
        }
        const r1 = (node.ringMaxR ?? 15) + PAD_RIM_HOLD + PAD_GRID_PAST
        for (const leg of node.legs) { through.push(!!leg.through); cut.push(leg.cutback ?? this.junctionCutbackDist()) }
        const anyThrough = through.some(Boolean)
        for (let li = 0; li < node.legs.length; li++) {
            const leg = node.legs[li]
            const e = this._network.get(leg.runKey)
            const thr = through[li]
            if (!e || !e.points || !e.polyCum) continue
            const L = e.polyCum[e.polyCum.length - 1], atStart = leg.arc < 1e-6
            const a0 = thr ? 0.5 : cut[li]
            const a1 = Math.min(L, Math.max(a0 + PAD_TPS_BAND, r1 + 2))
            // Lines across each road's own deck — the spline must REPRODUCE the surface it hands off to
            // at the mouths, or the ribbon blend bends it back (capture 1791130261179: a side road held
            // to a banked trunk carries a 0.3 m-bowed cross-section that three lines cut the corner of).
            // Trunk: on its pavement. Side road: out to its edge + 1 m.
            const lats = thr ? [-hw, -hw / 2, 0, hw / 2, hw] : [-(hw + 1), -hw * 0.6, -hw * 0.3, 0, hw * 0.3, hw * 0.6, hw + 1]
            // Dense only where the hand-off happens — the first PAD_TPS_NEAR m past a side road's mouth;
            // the trunk (overridden on its pavement by its own deck) and the outer band are coarse. The
            // dense solve is O(n³): 195 → ~100 samples took the per-pad build from 5.4 ms to ~1 ms.
            for (let a = a0; a <= a1 + 1e-6; a += (!thr && a - a0 < PAD_TPS_NEAR) ? PAD_TPS_STEP : PAD_TPS_STEP_FAR) {
                const f = _polyAtArc(e.points, e.polyCum, atStart ? a : L - a)
                // On a side road's PAVEMENT the sample is its own deck (what the ribbon mesh draws and the
                // mouth mask snaps to); the shoulder lines keep the blended carve, the dirt really there.
                for (const lat of lats) add(f.x + lat * f.tz, f.z - lat * f.tx, thr,
                    !thr && Math.abs(lat) <= hw ? this._carveDirtY(lat, atStart ? a : L - a, leg.runKey, 1) + clearanceMargin : undefined)
            }
        }
        const n = xs.length
        if (n < 6) return null
        // PERF-50: the solve below is ~90 % of a pad's build (2–6 ms) and every pad is rebuilt after each network
        // adopt. Its result is a pure function of the samples (xs, zs, ys), the centre, r1, through and cut — so a pad
        // whose samples came out bit-identical reuses the last surface built at this node. The key IS the samples:
        // a moved leg, a regraded run, a connector or a param that changes any sample's height forces a rebuild.
        const ckey = `${Math.round(cx)},${Math.round(cz)}`
        const hit = this._padSurfCache.get(ckey)
        if (hit && hit.ps.cx === cx && hit.ps.cz === cz && hit.r1 === r1 && _sameNums(hit.xs, xs) && _sameNums(hit.zs, zs)
            && _sameNums(hit.ys, ys) && _sameNums(hit.ps.through, through) && _sameNums(hit.ps.cut, cut)) return hit.ps
        // TPS system [K P; Pᵀ 0][w; a] = [y; 0], K_ij = φ(|p_i − p_j|), φ(r) = r² ln r, P = [1 x z]
        // (coordinates node-relative for conditioning). Dense Gaussian elimination: n ≈ 100–250.
        const N = n + 3, A = new Float64Array(N * N), b = new Float64Array(N)
        const phi = (r2) => r2 > 1e-12 ? 0.5 * r2 * Math.log(r2) : 0
        for (let i = 0; i < n; i++) {
            const xi = xs[i] - cx, zi = zs[i] - cz
            for (let j = i + 1; j < n; j++) {
                const dx = xs[j] - xs[i], dz = zs[j] - zs[i]
                A[i * N + j] = A[j * N + i] = phi(dx * dx + dz * dz)
            }
            A[i * N + n] = A[n * N + i] = 1
            A[i * N + n + 1] = A[(n + 1) * N + i] = xi
            A[i * N + n + 2] = A[(n + 2) * N + i] = zi
            b[i] = ys[i]
        }
        const sol = _solveDense(A, b, N)
        if (!sol) return null
        // The grid is filled LAZILY (NaN = not yet evaluated, see _padGridSample): a cell costs one
        // spline evaluation (n log terms), and baking all ~2500 up front was two thirds of the build —
        // most are read frames later or never. One ring past r1 so the bicubic stencil stays inside.
        const H = PAD_GRID_H, M = Math.ceil(r1 / H) + 2, W = 2 * M + 1
        const grid = new Float64Array(W * W).fill(NaN)
        const kx = new Float64Array(n), kz = new Float64Array(n)
        for (let k = 0; k < n; k++) { kx[k] = xs[k] - cx; kz[k] = zs[k] - cz }
        const ps = { cx, cz, H, M, W, grid, sol, kx, kz, n, r0: r1 - PAD_GRID_PAST + 1, r1: r1 - 1, through, cut, anyThrough }
        this._padSurfCache.set(ckey, { ps, xs, zs, ys, r1 })
        return ps
    }

    _legSurfaceTop(node, wx, wz) {
        const legs = node.legs
        if (!legs || !this._network) return null
        let bestD2 = Infinity, bestPr = null, bestLeg = null, bestNe = null
        for (const leg of legs) {
            const ne = this._network.get(leg.runKey)
            if (!ne) continue
            const prs = this._projectLegMemo(ne, leg, wx, wz)
            if (!prs) continue
            for (let bi = 0; bi < prs.length; bi++) {
                if (prs[bi].d2 < bestD2) { bestD2 = prs[bi].d2; bestPr = prs[bi]; bestLeg = leg; bestNe = ne }
            }
        }
        const clearanceMargin = this._params.roadClearanceMargin
        let runTop = null
        if (bestPr) {
            // Reconstruct the winning foot's frame from its recorded (segment, fraction) — the exact
            // values the projection computed, no re-walk.
            const pts = bestNe.points
            const i = Math.min(bestPr.i, pts.length - 2)
            const ax = pts[i].x, az = pts[i].z
            const ex = pts[i + 1].x - ax, ez = pts[i + 1].z - az
            const segLen = Math.hypot(ex, ez) || 1e-8
            const tx = ex / segLen, tz = ez / segLen
            const fx = ax + bestPr.t * ex, fz = az + bestPr.t * ez
            const signedLat = (wx - fx) * tz - (wz - fz) * tx
            runTop = this._carveDirtY(signedLat, bestPr.arcS, bestLeg.runKey, 1, wx, wz) + clearanceMargin
        }
        // QUAL-16 deg-2 elbows: compose the kink CONNECTOR overlay exactly as sampleRoadTopY does —
        // the connector's flat graded bench DOMINATES its own core and feathers to the leg field at
        // its toe. Without this the elbow pad carved to the raw 2-leg ruled blend, meters off the
        // bench on steep kinks (measured 4.1 m at seed-6 683,-417). Cheap: no resolve involved.
        return this._withConnectorTop(runTop, wx, wz, clearanceMargin)
    }

    /**
     * Compose the leg-corridor carve `a` (_carveCrossSection) with the junction-pad carve `b`
     * (_junctionPadCarve), both DIRT-convention {blendW,gradeY}|null. The pad only EXTENDS COVERAGE: when
     * the leg carve is present, keep ITS gradeY — that cross-section is C0 laterally (BUG-15) and pinned
     * to the resolved run, so the pad (which does its own, possibly different, resolve) must NOT override
     * it or it tears the shoulder (shoulder-lateral-continuity). Take the MAX blendW so the pad fills the
     * carved core over the WHOLE footprint (never LESS coverage than either alone). The pad supplies
     * gradeY ONLY where the leg carve is absent (nr null / beyond the leg toe — the open-side rim), which
     * is exactly the surface the pad MESH rides there (sampleRoadTopY / plane), so mesh == collision.
     */
    /**
     * The deg-2 connector's cross-section composed over the run's (QUAL-16): the connector's grade dominates its own
     * footprint (`co.dom`), and the coverage is the larger blend weight. Shared by _sampleCarveWorld and the terrain
     * mesh (_buildCarveTable), so mesh == collision by construction.
     * BUG-129: the dominance fades with the connector's SHARE of that coverage. It used to apply in full right out to
     * the connector's toe, under the run's larger weight: the connector's design leaked in under the run's bank
     * (co.blendW 0.01, cs.blendW 0.65, dom 1) and snapped back to the run's where the connector ended (0.5 m step on
     * 24316861). In its core (co.blendW ≥ cs.blendW) nothing changes.
     */
    _withConnector(cs, co) {
        // BUG-343: its coverage fades at its ends with its dominance; whole there, it dropped out as a step (0.5 m) where it stops.
        const w = co.blendW * co.dom
        if (!cs) return w > 0 ? { blendW: w, gradeY: co.gradeY } : null
        const blendW = Math.max(cs.blendW, w)
        const dom = blendW > 0 ? w / blendW : 0
        return { blendW, gradeY: co.gradeY * dom + cs.gradeY * (1 - dom) }
    }

    /**
     * BUG-214: the POI / camp bench `pq` (_poiPadCarve) composed over the run + connector carve `cs` as a second
     * earthwork LAYER: the road's carve first, then the bench pulls THAT surface toward its own design by `pq.dom`
     * (the road gate × the bench's own falloff). h = h_road + d·(benchY − h_road) is a convex mix, so the ground
     * always lies between the bench, the road's design and the terrain: a spike is impossible by construction.
     * It replaces max(blendW) with a dom-weighted target, which let the road's target leak in under the BENCH's
     * coverage — BUG-129's leak the other way round: a road 35 m up the hill whose toe only just reached (cs.blendW
     * 0.001, gradeY 16 m above the bench) took 39 % of the target at bench weight 0.61, a 3.6 m spike beside a camp
     * pad (seed 281831). Shared by _sampleCarveWorld and the terrain mesh (_buildCarveTable): mesh == collision.
     */
    _withPoiPad(cs, pq) {
        const d = pq.dom
        if (!cs) return d > 0 ? { blendW: d, gradeY: pq.gradeY } : null
        if (!(d > 0)) return cs
        const c = (1 - d) * cs.blendW
        const blendW = d + c
        return { blendW, gradeY: (d * pq.gradeY + c * cs.gradeY) / blendW }
    }

    _mergeCarve(a, b, dRib = Infinity) {
        if (!a) return b || null
        if (!b) return a
        const blendW = Math.max(a.blendW, b.blendW)
        if (b.padTopY != null) {
            // INSIDE the ring (the pad drawn over it): take the LOWER dirt. The pad's crease-ducking design
            // (top − clearance − PAD_DIRT_EXTRA) must not be overridden by the leg's shallower cross-section or the
            // tan slivers return. BUG-150: by however much — a duck cap (1.2 m, mesh and physics since BUG-145) once
            // bounded it against the free-sampled duck field's tears, which PERF-25's resolve-free pad surface removed;
            // all the cap still did was strand the dirt above a pad whose crease is deeper (1.88 m at seed 169372896's
            // hillside T, where the mesh dirt poked 0.30 m up through the drawn pad).
            return { blendW, gradeY: a.gradeY + (Math.min(a.gradeY, b.gradeY) - a.gradeY) * b.blendW, padTopY: b.padTopY }
        }
        // BUG-123: OUTSIDE the ring the dirt is exposed beside an asphalt edge and stands clearanceMargin below THAT
        // edge's top, so the NEARER edge governs: a drawn ribbon's (the leg's dirt, `a`) or the pad's rim (`b`). It
        // used to take the lower of the two here too, and where the pad's top (the ruled node surface) and the leg's
        // own top differ by 0.1–0.25 m the edge lip grew by that much: beside a ribbon past the mouth when the pad
        // sat lower, beside the pad's rim when the leg sat lower (16 of 52 leg edges on random seeds still stood
        // > 0.25 m after BUG-122). `dRib` is the distance to the nearest drawn ribbon edge (_ribbonEdgeDist,
        // continuous across a leg's mouth), `b.sd` the distance outside the ring; the pad's share smoothsteps over
        // ±0.5 m of their difference, so the hand-over is C0. BUG-150: uncapped — the pad's rim-hold band (b at full
        // depth for PAD_RIM_HOLD past the ring) then always meets the rim at the designed 0.15 m, and b.blendW's ramp
        // beyond the hold carries the dirt back to the leg's. The cap left a 0.42 m dirt WALL above the pad's rim there.
        const u = Math.min(1, Math.max(0, dRib - (b.sd ?? 0) + 0.5))
        const g = u * u * (3 - 2 * u)
        return { blendW, gradeY: a.gradeY + (b.gradeY - a.gradeY) * b.blendW * g, padTopY: null }
    }

    /**
     * PAD reach nodes for the terrain carve-table skip guard: {x,z,reach}. A vertex within `reach`
     * of one of these may be pad-carved even if it's beyond the nearest road SAMPLE (a junction's
     * open-side rim, or a POI lay-by, has no ribbon nearby), so the sample-distance skip must not
     * cull it. Two sources, both listed here so terrain.js has one thing to ask for:
     *   • junction pads (QUAL-10) — reach = ringMaxR + shoulder + maxToe, cached with _nodeJunctions.
     *   • QUAL-16 deg-2 CONNECTORS (junction-flow) — reach = deg2MaxR + the same apron. These nodes
     *     have no ring (the connector replaced the pad), but they still own their ground for both
     *     consumers: src/poi.js must not stack a lay-by on a bend fillet, and the terrain skip guard
     *     must not cull the connector's outer rim.
     *   • FEAT-46 POI lay-by pads — reach = the stadium's own half-diagonal + the same apron.
     * Also the reject list src/poi.js sites against: a POI never stacks on a junction's ground.
     */
    padReachNodes() {
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()
        const out = []
        const p = this._params
        const extra = PAD_RIM_HOLD + p.roadShoulderWidth + p.roadMaxEmbankmentToe
        if (this._nodeJunctions) for (const n of this._nodeJunctions.values()) {
            if (n.ring) out.push({ x: n.pos.x, z: n.pos.z, reach: (n.ringMaxR ?? 0) + extra })
            else if (n.deg2) out.push({ x: n.pos.x, z: n.pos.z, reach: (n.deg2MaxR ?? 0) + extra })
        }
        out.push(...this.storyPadReach())
        return out
    }

    /**
     * The story-layer share of padReachNodes(): the POI + camp pads alone, same reach. It is what
     * the terrain must re-carve when pads arrive — pads do not bump roadGeneration, so nothing else
     * marks those chunks stale (terrain.js recarveInPlace).
     */
    storyPadReach() {
        return this._padsAll ? this._padsAll.map(q => this.padReachOf(q)) : []
    }

    /** One pad's carve footprint as a {x, z, reach} region (see storyPadReach). */
    padReachOf(pad) {
        const p = this._params
        const extra = PAD_RIM_HOLD + p.roadShoulderWidth + p.roadMaxEmbankmentToe
        return { x: pad.x, z: pad.z, reach: Math.max(Math.hypot(pad.halfLen, pad.halfWid), pad.drive?.reach ?? 0) + extra }   // FEAT-302: and its driveway
    }

    /**
     * FEAT-46: hand the story layer's POI lay-by pads to the carve. Pass null/empty to release them.
     *
     * Called ONCE per story-mode entry, after the region is routed and frozen — never during
     * routing, and never in free roam. Bumping _networkRev is deliberately NOT done here: pads do
     * not change the network, and the junction/route caches keyed by that rev must not be dropped.
     * What DOES need invalidating is the physics carve hint memo, whose entries were sampled
     * before the pads existed.
     *
     * @param {Array<{x,z,y,tx,tz,halfLen,halfWid}>|null} pads
     */
    setPoiPads(pads) {
        this._poiPads = (pads && pads.length) ? pads : null
        this._syncPads()
    }

    /**
     * FEAT-45: hand the story layer's CAMP pads to the same carve. Identical record shape to a POI
     * pad ({x,z,y,tx,tz,halfLen,halfWid}); the only difference is when they arrive — a camp bench is
     * dug mid-run, when the player makes camp, so the caller must re-bake the covering chunks after
     * calling this (main.js does it behind the make-camp fade). Held separately from the POI pads
     * only so poi.js's `setPoiPads(null)` rebuild-clear cannot take a camp with it.
     */
    setCampPads(pads) {
        this._campPads = (pads && pads.length) ? pads : null
        this._syncPads()
    }

    /**
     * Rebuild the merged pad list every consumer reads (_poiPadCarve, poiPadBlocked, padReachNodes).
     * Bumping _networkRev is deliberately NOT done here: pads do not change the network, and the
     * junction/route caches keyed by that rev must not be dropped. What DOES need invalidating is the
     * physics carve hint memo, whose entries were sampled before the pads existed.
     */
    _syncPads() {
        const all = [...(this._poiPads || []), ...(this._campPads || [])]
        this._padsAll = all.length ? all : null
        this._hintCache = null
        this._padsRev++
    }

    /**
     * QUAL-41 WORLD-01: a revision of the COMPOSED road surface — the network AND the pad carve. Consumers that
     * cache against surfaceAt (the water ribbons' BUG-33 suppression) key on this, not on _networkRev alone: a pad
     * changes the ground without bumping _networkRev (by design, above), and a ribbon kept across it drew water over
     * a bench dug below the stream, or left a gap where a broken camp's bench had been.
     */
    surfaceRev() { return `${this._networkRev}|${this._padsRev}` }

    /**
     * FEAT-85: is (wx,wz) within `keepOut` of a junction's graded pad? The roadside cover must not
     * stand on the apron (graded ground, not verge). Disc test against each node's ring reach —
     * the same radius the ring hull was built to; deg-2 fillets use their own reach. Read-only.
     */
    junctionPadBlocked(wx, wz, keepOut = 0) {
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()
        const nodes = this._nodeJunctions
        if (!nodes) return false
        for (const n of nodes.values()) {
            const r = (n.ring ? (n.ringMaxR ?? 0) : (n.deg2 ? (n.deg2MaxR ?? 0) : 0)) + keepOut
            if (r <= 0) continue
            const dx = wx - n.pos.x, dz = wz - n.pos.z
            if (dx * dx + dz * dz <= r * r) return true
        }
        return false
    }

    /**
     * FEAT-85: walk every per-tile road slice in the 3×3 tiles around chunk (cx, cz), sampled at
     * ~stepM along the arc, so the roadside cover scatter can stand clumps beside the road without
     * a nearest-road query per candidate. Read-only. Samples carry position, the unit XZ tangent,
     * the run-arc arcS (for along-road noise fields) and a `bore` flag (inside or within 8 m of a
     * tunnel span — nothing grows in the tube or on the headwall). The 3×3 reach is what keeps a
     * chunk's cover complete at its edges: a clump belongs to the chunk it LANDS in, and a road
     * running past a chunk boundary contributes from the neighbor's slice.
     *
     * @returns {Array<{ runKey: string, samples: Array<{x, z, tx, tz, arcS, bore}> }>}
     */
    walkTileRoads(cx, cz, stepM = 1) {
        const out = []
        if (!this._tiles) return out
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
            const segs = this._tiles.get(`${cx + dx},${cz + dz}`)
            if (!segs || !segs.length) continue
            for (const s of segs) {
                const spline = s.spline
                if (!spline || !spline.getLength) continue
                const len = spline.getLength()
                if (!(len > 0.5)) continue
                const n = Math.max(2, Math.ceil(len / stepM))
                const runKey = s.runKey ?? ''
                const a0 = s.arcS0 ?? 0, a1 = s.arcS1 ?? (a0 + len)
                const samples = new Array(n + 1)
                for (let i = 0; i <= n; i++) {
                    const u = i / n
                    spline.getPointAt(u, _scratchPt)
                    spline.getTangentAt(u, _scratchTan)
                    const tl = Math.hypot(_scratchTan.x, _scratchTan.z) || 1
                    const arcS = a0 + (a1 - a0) * u
                    samples[i] = {
                        x: _scratchPt.x, z: _scratchPt.z,
                        tx: _scratchTan.x / tl, tz: _scratchTan.z / tl,
                        arcS,
                        bore: !!this.tunnelSpanAt(runKey, arcS, -8),
                    }
                }
                out.push({ runKey, samples })
            }
        }
        return out
    }

    /**
     * FEAT-46: is (wx,wz) on (or within `keepOut` of) a POI lay-by pad? The prop scatter treats a
     * pad exactly like the road — a tree growing out of the pullout blocks the only thing a pullout
     * is for, and the bench is graded ground, not forest floor. Same stadium test the carve uses.
     * Always false in free roam (no pads set), so the scatter is unchanged there.
     */
    poiPadBlocked(wx, wz, keepOut = 0) {
        const pads = this._padsAll
        if (!pads) return false
        for (const q of pads) {
            const dx = wx - q.x, dz = wz - q.z
            const rough = Math.max(q.halfLen + q.halfWid, q.drive?.reach ?? 0) + keepOut   // a rounded-rect corner reaches past halfLen; FEAT-302 a driveway further
            if (dx > rough || dx < -rough || dz > rough || dz < -rough) continue
            if (padSd(q, dx, dz) <= keepOut || driveAt(q, dx, dz)?.sd <= keepOut) return true   // FEAT-302: and its driveway
        }
        return false
    }

    /**
     * FEAT-46: the POI lay-by carve at world (wx,wz) — a flat graded bench beside the road, the
     * pull-off an orange marker cube stands on. Same shape as _junctionPadCarve (full depth inside
     * the footprint + PAD_RIM_HOLD, then the shared shoulder + fill/cut ramp to the toe) with three
     * deliberate differences:
     *
     *  1. THE FOOTPRINT IS A STADIUM, not a ring — a pullout is longer than it is wide, and it is
     *     aligned to the road tangent. Signed distance = dist-to-segment − halfWid.
     *  2. THE DESIGN SURFACE IS FLAT at pad.y − clearanceMargin, where pad.y is the road's asphalt
     *     top sampled AT THE SHOULDER EDGE on the pad's side (src/poi.js). So the bench is flush
     *     with the carved shoulder dirt exactly where they meet: you drive onto it, no curb. There
     *     is no asphalt mesh over a dirt pullout, so it emits NO padTopY — physics rides the same
     *     carved dirt the mesh draws, and mesh == collision holds with nothing extra to keep in sync.
     *  3. IT IS GATED OUT OF THE ROAD'S OWN CROSS-SECTION by `latDist` (distance to the resolved
     *     run). Authority is zero at the shoulder edge and ramps to full ROAD_FEATHER meters beyond,
     *     which is what makes the ratified guarantee — "the same seed drives identically in free roam
     *     and story mode" — true BY CONSTRUCTION rather than by tuning. A pad can never move the
     *     ribbon, its shoulder, or its camber. FEAT-302: a set-back pad's DRIVEWAY owns the shoulder in front of it
     *     (flush with the asphalt, like a junction mouth); the ribbon and its camber still never move.
     *
     * Returned `dom` is the composition weight (_withPoiPad, the one composition both call sites use): the
     * bench DOMINATES its own footprint and feathers back to the leg cross-section at its rim. It cannot use _mergeCarve —
     * that gives the leg priority everywhere it reaches, which on a fill embankment is the whole
     * pad, and the bench would silently do nothing.
     *
     * FEAT-45: camp benches ride this exact function (they are just pads in `_padsAll`), which is
     * why "making camp never moves the road" needs no separate proof — difference (3) covers them.
     *
     * @returns {{blendW:number, gradeY:number, dom:number}|null} DIRT convention, null = untouched.
     */
    _poiPadCarve(wx, wz, rawAmp, latDist) {
        const pads = this._padsAll
        if (!pads) return null
        const p = this._params
        const halfWidth       = p.roadHalfWidth       ?? 5
        const shoulderWidth   = p.roadShoulderWidth   ?? 2.5
        const fillSlope       = p.roadFillSlope       ?? 3.0
        const cutSlope        = p.roadCutSlope        ?? 1.0
        const maxToe          = p.roadMaxEmbankmentToe
        const clearanceMargin = p.roadClearanceMargin

        // Road gate: no authority at all inside the ribbon + shoulder, full authority ROAD_FEATHER
        // beyond it. smoothstep so the handoff is C1, not just C0. FEAT-302: a DRIVEWAY is the one exception, it
        // owns the shoulder in front of its pad (below), so the gate here is the ribbon's edge.
        const gateLat = halfWidth + shoulderWidth
        if (latDist <= halfWidth) return null

        const reachCap = PAD_RIM_HOLD + shoulderWidth + maxToe
        let best = null, bestSd = Infinity, bestY = 0, bestS = 1, onDrive = false, padDriveSd = Infinity
        for (const q of pads) {
            const dx = wx - q.x, dz = wz - q.z
            const rough = Math.max(q.halfLen + q.halfWid, q.drive?.reach ?? 0) + reachCap + 1   // FEAT-302: a trailer's ramps reach past the pad
            if (dx > rough || dx < -rough || dz > rough || dz < -rough) continue
            const sd = padSd(q, dx, dz)
            // FEAT-302: the pad's driveway is part of its bench, graded on its own surface (road-carve.js driveAt).
            const dr = driveAt(q, dx, dz, false)   // a run is the pad's own ground
            if (sd < bestSd) { bestSd = sd; best = q; bestY = q.y; bestS = 1; onDrive = false; padDriveSd = dr ? dr.sd : Infinity }
            if (dr && dr.sd < bestSd) { bestSd = dr.sd; best = q; bestY = dr.y; bestS = dr.s; onDrive = true }
        }
        if (!best || bestSd > reachCap) return null
        // FEAT-302 (owner 2026-11-24, "connect to the road with what is effectively a junction"): a driveway has full
        // authority from the ribbon's edge out, where its top IS the asphalt's (driveAt: the road's plane there). So
        // the ground meets the asphalt flush, with no 0.15 m drop onto the shoulder, the way a junction pad welds to
        // its ribbon; the ribbon itself and its camber never change (latDist <= halfWidth returned above). Only the
        // shoulder in front of a set-back pad, and its rim, differ from free roam. A pad keeps its shoulder gate.
        // DEC-498 ("allow driveways through the check", the shoulder only in a driveway MOUTH): the mouth's own authority
        // is full over its footprint and PAD_RIM_HOLD, then fades out over one shoulder width, so the shoulder changes
        // within 4.1 m of a mouth and nowhere else. max() with the pad gate keeps it continuous across the shoulder edge.
        const gu = Math.min(1, Math.max(0, (latDist - gateLat) / POI_ROAD_FEATHER))
        let gate = gu * gu * (3 - 2 * gu)
        // BUG-243 (DEC-589): a LAY-BY pad with a driveway (the auto shop) takes its mouth's authority where the pad wins
        // too. Its edge stands 0.6 m past the shoulder, inside this feather, so the road's shoulder and cut bank kept up
        // to 80 % of the pad's road-side band behind the mouth (a 0.1-0.2 m step where the mouth met the pad) and the
        // authority jumped at the mouth's corners. A set-back pad keeps its own gate: its edge is past the feather.
        const driveSd = onDrive ? bestSd : !(best.setback > 0) ? padDriveSd : Infinity
        if (driveSd < Infinity) {
            const gm = 1 - Math.min(1, Math.max(0, (driveSd - PAD_RIM_HOLD) / shoulderWidth))
            gate = Math.max(gate, gm * gm * (3 - 2 * gm))
        }
        if (gate <= 0) return null

        // A driveway's dirt IS its drivable top at the asphalt (flush), easing to the pad's clearance by the pad.
        const designY = bestY - clearanceMargin * bestS

        // Full depth inside the footprint and for PAD_RIM_HOLD beyond it — the same one-cell-diagonal
        // hold _junctionPadCarve documents: without it a vertex just outside the footprint already
        // rides the bank, and its shared triangle interpolates above the bench INSIDE the pad.
        if (bestSd <= PAD_RIM_HOLD) return { blendW: 1.0, gradeY: designY, dom: gate }

        // Outside the hold: ramp designY → raw over shoulder + fill/cut toe, mirroring
        // _carveCrossSection and _junctionPadCarve so a pad toe looks like every other toe.
        const over = bestSd - PAD_RIM_HOLD
        const fillReach = shoulderWidth + Math.max(0, designY - rawAmp) * fillSlope
        const cutReach  = shoulderWidth + Math.max(0, rawAmp - designY) * cutSlope
        const beyondToe = Math.min(Math.max(fillReach, cutReach), maxToe)
        if (over >= beyondToe) return null
        const ramp = Math.max(shoulderWidth, beyondToe)
        const u = Math.min(1, over / ramp)
        const w = 1.0 - u * u * (3.0 - 2.0 * u)
        return { blendW: w, gradeY: designY, dom: gate * w }
    }

    // ── QUAL-16: deg-2 kink connector fillet arc geometry ──────────────────────────────────────
    /**
     * Join a deg-2 node's two mouth cross-sections with a driveable connector and return the swept
     * CENTERLINE (densified ≤ 3 m) plus the data the carve/mesh need. Formerly lived inside
     * road-mesh.js `_buildDeg2Ribbon`; moved here so it is computed ONCE (cached on the node per
     * _networkRev) and shared by the mesh (sweep) AND _resolveRoadSurface (earthwork/collision), so
     * mesh == collision through the bend. The centerline rides ON each real ribbon from its anchor
     * point to its mouth (the lead-ins), so the connector's grade interp is C0 with the ribbons it
     * welds to. Pure fn of node + params + streamed network (window-invariant, D-16).
     *
     * Returns { points:[{x,z}], polyCum:Float64Array, grades:Float64Array, halfWidth, netKeys,
     * totalLen, key } or null. Null is now essentially unreachable for a well-formed 2-leg node —
     * see _pushDeg2Core's rung 2 — and only the caller's pad-ladder fallback consumes it.
     */
    _buildDeg2ArcGeom(node) {
        if (!node.legs || node.legs.length !== 2 || !this._network) return null
        const halfWidth = this._params.roadHalfWidth
        const cutback = this.junctionCutbackDist()
        const T = cutback + halfWidth * 0.5

        // One leg's mouth record, `extra` meters further back along the leg than the nominal
        // cutback + halfWidth/2 (DEG2_SHARP_PULLBACK). Both the mouth and its lead-in anchor move
        // together so the anchor stays outboard of the mouth; len·0.45 caps both on a short leg.
        const mouthAt = (leg, extra) => {
            if (leg.arc === undefined || !leg.runKey) return null
            const e = this._network.get(leg.runKey)
            const cum = e?.polyCum
            const len = cum ? cum[cum.length - 1] : 0
            if (!(len > 1e-3)) return null
            const s = leg.arc < 1e-6 ? 1 : -1
            const mouthArc = leg.arc + s * Math.min(T + extra, len * 0.45)
            const c = this.runPointAt(leg.runKey, mouthArc)
            if (!c) return null
            const prof = this.runFrameAt(mouthArc, leg.runKey)   // BUG-153: the ribbon's frame
            let ox = prof.tx * s, oz = prof.tz * s
            const ol = Math.hypot(ox, oz)
            if (ol < 1e-6) return null
            const anchorArc = leg.arc + s * Math.min(cutback + halfWidth * 2 + extra, len * 0.45)
            return { runKey: leg.runKey, cx: c.x, cz: c.z, ox: ox / ol, oz: oz / ol, mouthArc, anchorArc, s }
        }

        let mouth = []
        for (const leg of node.legs) {
            const m = mouthAt(leg, 0)
            if (!m) return null
            mouth.push(m)
        }
        // Sharp-kink pullback: measure the kink from the nominal mouth tangents (the same delta the
        // fillet fits to), then rebuild both mouths further back so the fillet radius grows and the
        // bend spreads over more road instead of lobing out sideways. Two passes, once per node per
        // _networkRev — the result is cached on the node.
        {
            const dot = -(mouth[0].ox * mouth[1].ox + mouth[0].oz * mouth[1].oz)
            const delta = Math.acos(Math.max(-1, Math.min(1, dot)))
            const u = (delta - DEG2_SHARP_IN) / (DEG2_SHARP_FULL - DEG2_SHARP_IN)
            if (u > 0) {
                const k = u >= 1 ? 1 : u * u * (3 - 2 * u)
                const pulled = []
                for (const leg of node.legs) {
                    const m = mouthAt(leg, DEG2_SHARP_PULLBACK * k)
                    if (!m) return null
                    pulled.push(m)
                }
                mouth = pulled
            }
        }
        const [A, B] = mouth

        const SEG = 3
        const center = []
        const pushStraight = (x0, z0, x1, z1, includeStart) => {
            const d = Math.hypot(x1 - x0, z1 - z0)
            const n = Math.max(1, Math.ceil(d / SEG))
            for (let k = includeStart ? 0 : 1; k <= n; k++) {
                const f = k / n
                center.push({ x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f })
            }
        }
        const pushRun = (runKey, from, to, includeStart) => {
            const d = Math.abs(to - from)
            const n = Math.max(1, Math.ceil(d / SEG))
            for (let k = includeStart ? 0 : 1; k <= n; k++) {
                const p = this.runPointAt(runKey, from + (to - from) * (k / n))
                if (p) center.push({ x: p.x, z: p.z })
            }
        }
        pushRun(A.runKey, A.anchorArc, A.mouthArc, true)   // anchorA → cA, on the ribbon
        let iMouthA = center.length - 1
        if (!this._pushDeg2Core(center, A, B, halfWidth, SEG, pushStraight)) return null
        let iMouthB = center.length - 1
        pushRun(B.runKey, B.mouthArc, B.anchorArc, false)  // cB → anchorB, on the ribbon

        // Drop coincident vertices (e.g. a lead-in whose anchorArc and mouthArc clamp to the same arc
        // pushes one point twice). A zero-length segment has no tangent, so _projectOntoDeg2Arc read
        // signedLat 0 and never rejected the overshoot past the anchor: the connector carved its full
        // design grade over everything behind its start out to the 3×3 tile block — 35 m flat-floored
        // pits beside the road (seed 434078763 near 728,-950). Mouth indices are remapped onto the
        // surviving vertex at the same spot.
        {
            let w = 0
            for (let r = 0; r < center.length; r++) {
                if (w > 0 && Math.hypot(center[r].x - center[w - 1].x, center[r].z - center[w - 1].z) < 1e-6) {
                    if (r === iMouthA) iMouthA = w - 1
                    if (r === iMouthB) iMouthB = w - 1
                    continue
                }
                if (r === iMouthA) iMouthA = w
                if (r === iMouthB) iMouthB = w
                center[w++] = center[r]
            }
            center.length = w
        }
        if (center.length < 2) return null

        const polyCum = new Float64Array(center.length)
        for (let i = 1; i < center.length; i++) {
            polyCum[i] = polyCum[i - 1] + Math.hypot(center[i].x - center[i - 1].x, center[i].z - center[i - 1].z)
        }

        // Per-vertex grade = distance-weighted blend of the TWO legs' run grades sampled at that centerline
        // vertex (project onto each run → runProfile grade, weight 1/(d²+1)). The connector carve rides this,
        // so at the connector↔ribbon boundary the height matches the runs (both → nodeY at the node, where
        // the legs are welded). This is the CENTERLINE grade only — the connector's crown and camber ride
        // on top of it laterally (junction-flow stage 5, _connectorDesignAt); `grades` itself feeds only
        // collectConnectorSamples' centerline probe, where camber is zero and crown is the 5 cm peak.
        const netA = this._network.get(A.runKey), netB = this._network.get(B.runKey)
        const grades = new Float64Array(center.length)
        for (let i = 0; i < center.length; i++) {
            const prA = netA ? this._projectOntoRun(netA, center[i].x, center[i].z) : null
            const prB = netB ? this._projectOntoRun(netB, center[i].x, center[i].z) : null
            const gA = prA ? this.runProfile(prA.arcS, A.runKey).gradeY : null
            const gB = prB ? this.runProfile(prB.arcS, B.runKey).gradeY : null
            if (gA != null && gB != null) {
                const wA = 1 / (prA.d2 + 1), wB = 1 / (prB.d2 + 1)
                grades[i] = (gA * wA + gB * wB) / (wA + wB)
            } else grades[i] = gA != null ? gA : (gB != null ? gB : node.nodeY)
        }
        // junction-flow stage 3 — LANE-MARKING PHASE across the connector. Both lead-ins ride ON their
        // run's centerline, so the run-global arc there is an exact linear function of the connector's
        // own chord distance: arcS = mouthArc + σ·(c − cMouth), σ = the sign of the arc as travel
        // proceeds along the connector. Handing each half of the connector its OWN leg's function makes
        // the connector's dash phase byte-match the ribbon it overlaps on BOTH lead-ins (coincident,
        // identical stripes — no ghosting, nothing for the z-fight to reveal). The two functions cannot
        // be reconciled (unrelated runs, and their σ can even differ in sign), so the unavoidable single
        // phase jump is parked at the connector's MIDPOINT — the apex of the bend, where no ribbon
        // draws and it costs one smeared dash instead of a 20 m marking hole.
        const markPhase = {
            aArc: A.mouthArc, aSig: Math.sign(A.mouthArc - A.anchorArc) || 1, aCum: polyCum[iMouthA], aKey: A.runKey,
            bArc: B.mouthArc, bSig: Math.sign(B.anchorArc - B.mouthArc) || 1, bCum: polyCum[iMouthB], bKey: B.runKey,
            midCum: 0.5 * (polyCum[iMouthA] + polyCum[iMouthB]),
        }
        return {
            points: center,
            polyCum,
            grades,
            halfWidth,
            markPhase,
            netKeys: [A.runKey, B.runKey],   // the two legs — _connectorCarve blends their grades in WORLD space
            mouthD: [Math.abs(A.mouthArc - node.legs[0].arc), Math.abs(B.mouthArc - node.legs[1].arc)],   // BUG-201: node.legs order
            totalLen: polyCum[center.length - 1],
            iCore: [iMouthA, iMouthB],   // BUG-236: the core's vertex range, mouth to mouth (_connectorCore)
            core: null,                  // BUG-236: its deck, built on first use (_connectorCore)
        }
    }

    /**
     * QUAL-16: the deg-2 connector CORE — the centerline from mouth A's cross-section point to mouth
     * B's, appended to `center` (cA is already the last point pushed by the caller's lead-in; cB is
     * the last point this pushes). Two rungs:
     *
     *   1. The cheapest tangent CIRCLE: the largest radius that still fits between the two mouths,
     *      i.e. the gentlest, most driveable curve. What QUAL-16 originally shipped.
     *   2. (junction-flow) A cubic HERMITE sweep between the mouths, leg directions as tangents,
     *      when rung 1 is degenerate. The tangent circle needs the two mouth centerlines to actually
     *      INTERSECT ahead of both mouths; laterally offset mouths put the intersection BEHIND one of
     *      them (t ≤ 0.5), which the old code treated as "no connector" — so a gentle 23° kink whose
     *      mouths are offset near-S (seed-6 -586.7,560.5, t = −2.1) fell through to the pad ladder and
     *      built a 14.5 m dirt PLAZA on what is visually a straight road. The Hermite has no such
     *      requirement: it degrades into an S for offset mouths and a U for near-antiparallel legs
     *      (the >120° cull-created elbows), neither of which a single circle can express.
     *
     * So rung 2 is deliberately near-unconditional — it guards only truly degenerate input (coincident
     * mouths, non-finite output). A slightly tight connector is always better than a bare graded disc.
     * Both rungs sample at the same SEG spacing and emit into the same array, so every consumer
     * (_buildDeg2Ribbon, _connectorCarve, _projectOntoDeg2Arc, _deg2ArcTiles, _connectorDesignAt) is
     * blind to which rung ran. Pure fn of the mouth records (window-invariant, D-16).
     *
     * @returns {boolean} true if a core was appended.
     */
    _pushDeg2Core(center, A, B, halfWidth, SEG, pushStraight) {
        const uAx = -A.ox, uAz = -A.oz   // travel direction INTO the node at mouth A
        const uBx =  B.ox, uBz =  B.oz   // travel direction OUT of the node at mouth B
        const qx = B.cx - A.cx, qz = B.cz - A.cz
        const gap = Math.hypot(qx, qz)
        if (!(gap > 1e-3)) return false

        // ── Rung 1: tangent circle ──────────────────────────────────────────────────────────────
        const det = uAx * uBz - uAz * uBx
        if (Math.abs(det) >= 1e-4) {
            const t = (qx * uBz - qz * uBx) / det
            const r = (uAx * qz - uAz * qx) / det
            const cosD = Math.max(-1, Math.min(1, uAx * uBx + uAz * uBz))
            const delta = Math.acos(cosD)
            const tanH = Math.tan(delta / 2)
            const Lt = Math.min(t, r) - halfWidth * 0.5
            const R = Lt / tanH
            let bx = -uAx + uBx, bz = -uAz + uBz
            const bl = Math.hypot(bx, bz)
            // R < halfWidth = the inside edge would pinch; tanH < 1e-4 = no turn to fillet. Both now
            // fall THROUGH to the Hermite instead of failing the whole connector.
            if (t > 0.5 && r > 0.5 && tanH >= 1e-4 && Lt >= 0.5 && R >= halfWidth && bl >= 1e-6) {
                const Ix = A.cx + uAx * t, Iz = A.cz + uAz * t
                const PAx = Ix - uAx * Lt, PAz = Iz - uAz * Lt
                const PBx = Ix + uBx * Lt, PBz = Iz + uBz * Lt
                bx /= bl; bz /= bl
                const h = R / Math.cos(delta / 2)
                const Ox = Ix + bx * h, Oz = Iz + bz * h
                const a0 = Math.atan2(PAx - Ox, PAz - Oz)
                const a1 = Math.atan2(PBx - Ox, PBz - Oz)
                let dAng = a1 - a0
                while (dAng >  Math.PI) dAng -= 2 * Math.PI
                while (dAng < -Math.PI) dAng += 2 * Math.PI
                pushStraight(A.cx, A.cz, PAx, PAz, false)   // cA → PA (short entry into the fillet)
                const arcSteps = Math.max(2, Math.ceil(Math.abs(dAng) * R / SEG))
                for (let k = 1; k <= arcSteps; k++) {
                    const ang = a0 + dAng * (k / arcSteps)
                    center.push({ x: Ox + Math.sin(ang) * R, z: Oz + Math.cos(ang) * R })
                }
                pushStraight(PBx, PBz, B.cx, B.cz, false)   // PB → cB
                return true
            }
        }

        // ── Rung 2: cubic Hermite cA → cB ───────────────────────────────────────────────────────
        const mag = gap * DEG2_HERMITE_TENSION
        const m0x = uAx * mag, m0z = uAz * mag
        const m1x = uBx * mag, m1z = uBz * mag
        const at = (u) => {
            const u2 = u * u, u3 = u2 * u
            const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u
            const h01 = -2 * u3 + 3 * u2,    h11 = u3 - u2
            return { x: h00 * A.cx + h10 * m0x + h01 * B.cx + h11 * m1x,
                     z: h00 * A.cz + h10 * m0z + h01 * B.cz + h11 * m1z }
        }
        // Coarse length pass first, so the emitted spacing matches rung 1's SEG (a Hermite in u is not
        // arc-length uniform; uniform-in-u sampling at the right COUNT is close enough for a ≤ 3 m rung).
        let est = 0, prev = { x: A.cx, z: A.cz }
        for (let k = 1; k <= 16; k++) { const p = at(k / 16); est += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p }
        if (!isFinite(est) || est < 1e-3) return false
        const n = Math.max(2, Math.ceil(est / SEG))
        for (let k = 1; k <= n; k++) {
            const p = at(k / n)
            if (!isFinite(p.x) || !isFinite(p.z)) return false
            center.push(p)
        }
        return true
    }

    /**
     * QUAL-16: smooth run grade at a WORLD point on `runKey` — the same ANALYTIC-centerline refinement
     * _resolveRoadSurface uses. The raw polyline projection (_projectOntoRun) snaps its foot between
     * segments for a point far off a CURVED run, jumping arcS ~2 m (→ a grade step); refining onto the
     * exact primitive centerline removes that. Writes into the caller's `out` (allocation-free hot path)
     * and returns it, or null:
     *   grade — the run's centerline grade here
     *   xs    — the run's OWN lateral fold here (crown + camber tilt, junction-flow stage 5)
     *   gap   — distance to that run's asphalt EDGE (the blend weight _connectorDesignAt uses)
     * Pure fn of the streamed network.
     */
    _runGradeAt(runKey, wx, wz, out) {
        const ce = this._network.get(runKey)
        if (!ce) return null
        // PERF-42: the PERF-25 windowed projection when this point's cell holds the run — bit-identical whenever it answers
        // (the proof at _resolveCellCands); the full scan otherwise, so the result is the full scan's in every case. The
        // full scan walked the whole run for every height sample near a deg-2 kink (two legs each, ~65 samples a wheel):
        // a third of a wheel's ground query there, the bench's spike seconds (a wheel 6× its calm cost).
        const cands = this._resolveCellCands(wx, wz, this._resolveFootHW()), cc = cands?.byKey.get(runKey)
        const pr = (cc && this._projectOntoRunRanges(ce, cc, wx, wz, -1, 0, cands.gate2)) || this._projectOntoRun(ce, wx, wz)
        if (!pr) return null
        let arcS = pr.arcS
        // BUG-53: inside an offCurveSpan (T departure band, shove deflection) the run's own
        // centerline is a stale record — keep the polyline arc rather than refine onto the wrong curve.
        let inCeded = false
        if (ce.offCurveSpans) {
            const aC = pr.arcS + (ce.arcOrigin ?? 0)
            for (const csp of ce.offCurveSpans) if (aC >= csp.s0 - 0.5 && aC <= csp.s1 + 0.5) { inCeded = true; break }
        }
        if (!inCeded && ce.centerline && ce.centerline.length > 1e-6 && ce.clArc && ce.polyCum) {
            // The analytic foot, refined straight from the polyline foot (pr.sCL) with the centerline's EXACT step on a line
            // or an arc (_refineFoot), within ±20 m of it. The connector grade is sampled up to ~15 m OFF a leg, where the
            // polyline foot snaps ~2 m between segments on a curved leg; the exact step walks it onto the true foot in one
            // or two iterations, so the grade stays smooth. PERF-42: this replaced a 0.25 m grid search over the ±20 m
            // window (then one refine) — the same foot at every one of 3,664 connector leg feet on two seeds (|Δs| and
            // |Δgrade| < 0.5 µm, wip measurement), at 0.2 µs instead of 2.1–2.6. The search ran twice for every height
            // sample near a deg-2 kink, half a wheel's ground query there: the bench's spike seconds.
            const cl = ce.centerline, lo = Math.max(0, pr.sCL - 20), hi = Math.min(cl.length, pr.sCL + 20)
            const s = cl._refineFoot(wx, wz, Math.max(lo, Math.min(hi, pr.sCL)), lo, hi, _RG_POSE)
            arcS = _interpArcTable(ce.clArc, ce.polyCum, s) - (ce.arcOrigin ?? 0)
        }
        const p = this._params
        const halfWidth = p.roadHalfWidth
        out.grade = this.runProfile(arcS, runKey, _CD_RP).gradeY
        // junction-flow stage 5: the leg's OWN lateral fold here — the same crown + camber tilt
        // _carveDirtY and sweepRibbon apply to the ribbon, in the run's canonical frame (this projection
        // uses the run's own direction, so camberSign is +1). pr.signedLat is the perpendicular offset
        // from the foot, i.e. exactly the ribbon's uLat at this point, and it stays signed relative to
        // this run — so a leg the connector traverses backwards still reproduces its tilt correctly.
        //
        // BUG-40: the camber lever arm is BOUNDED at the carve footprint edge. Unbounded, this term is a
        // banked plane extrapolated to infinity, and at a saturated bank (camberMaxAngleDeg 20 on a
        // sub-knee radius) every extra meter of |signedLat| adds ~0.34 m of height — 0.60 m of phantom
        // lift measured at 5 m off the sibling leg on the seed-6 41,619 elbow. Beyond XS_LAT_CAP the
        // fold is held flat: that is past the shoulder AND past carveHalfWidth, so the ribbon, the
        // shoulder plane and the connector weld are all bit-unchanged (only the far toe, which ramps to
        // raw terrain anyway, ever sees the cap). Bounding here and not in _carveDirtY is deliberate —
        // _carveDirtY's fold IS the road's own cross-section (BUG-15 needs it continuous across the whole
        // footprint); this one is a SIBLING's cross-section imported over a road it does not own.
        const latCap = halfWidth + p.roadCarveExtraWidth
        const latB = Math.max(-latCap, Math.min(latCap, pr.signedLat))
        out.xs = crownProfile(pr.signedLat, halfWidth, p.crownHeight)
               + latB * Math.sin(this.camberProfile(arcS, runKey))
        out.gap = Math.max(0, Math.sqrt(pr.d2) - halfWidth)
        out.off = pr.overDist ?? 0
        return out
    }

    /**
     * QUAL-16 + junction-flow stage 5: the deg-2 connector's DESIGN SURFACE at a world point, written into
     * `out` as { grade, lateral } (asphalt grade before clearance, plus the lateral crown/camber fold) or
     * null off both legs. Between the mouths the core's own deck owns it (BUG-236, the first lines of the
     * function); this block documents the two-leg blend (_connectorBlendAt) the lead-ins keep, and the
     * core's mouth values are read from.
     *
     * The connector is a BEND, not a flat plaza: it carries the whole cross-section — grade, crown and
     * superelevation. A gentle deg-2 node is NOT flatCamber (≥3-way nodes and ≥60° kinks ease their
     * banking onto a pad plane, _runEndpointJunctions; BUG-90 also runs off a leg whose high edge faces
     * the kink's inside), so the other legs arrive at their mouths fully banked; a laterally FLAT
     * connector met them with a cross-slope STEP — a visible plane break at each mouth and a cross-slope
     * jolt through the wheels (1.20 m of edge-to-edge disagreement measured at the seed-6 -586,562 elbow,
     * where the leg banks 12.5°). So blend BOTH parts of each leg's cross-section: its centerline grade
     * and its own lateral fold (crown + camber, _runGradeAt.xs).
     *
     * ONE weight for both: 1/(gap² + XS_SOFT²) on the distance to that leg's ASPHALT EDGE, not its
     * centerline. Over a lead-in — which rides ON its run — that leg's gap is 0 for the full road width,
     * so it wins outright and the connector's cross-section IS that ribbon's (measured residual 5 mm on a
     * straight lead-in). That is what makes the strip and the ribbon it overlaps COINCIDENT rather than
     * crossing, which also removes the depth-crossover tonal patch at the mouth; the centerline-distance
     * weight it replaces still bled ~0.19 m of the sibling leg's grade in at the mouth. Through the bend
     * the two cross-sections hand over smoothly, and in the throat (both gaps → 0) it averages toward the
     * shared node surface, as before. Weighting on gap also suppresses a wrong-branch foot harder than
     * the old 1/(d²+1) did: worst field discontinuity across every seed-6 connector footprint fell from
     * 3.93 m to 1.92 m per 0.1 m.
     *
     * Evaluated in WORLD space (not from the connector's own arc-length) so it is CONTINUOUS across a
     * tight kink where the fillet centerline curves back within the footprint width: projecting onto the
     * connector's arc-length flips to the far limb and jumps (17 m of arcS measured INSIDE the asphalt at
     * the seed-6 -1138,667 elbow). Each leg grade is the ANALYTIC-refined run grade (_runGradeAt), so it
     * doesn't step where the polyline foot snaps far off a curved leg.
     *
     * Note the fold is read per LEG, in that leg's frame — nothing here uses the connector's own
     * signedLat/tangent, which are per-chord and jump at every centerline vertex and across the fillet's
     * medial axis (an earlier connector-frame formulation tore by 1.5–2.9 m inside the asphalt at the
     * seed-6 -396,-341 and 1900,833 elbows). Deliberately no extra curvature-driven bank of the
     * connector's own either: the legs' camber is already curvature-driven and they curve toward the
     * node, so the bend banks INTO the turn on its own, and any addition would have to vanish at both
     * mouths to keep the weld exact — buying wobble, not banking.
     * Pure fn of the streamed network (window-invariant, D-16). Allocation-free.
     */
    _connectorDesignAt(arc, wx, wz, out, prIn) {
        // BUG-236: between the two mouths the connector is ONE road with its own deck (_connectorCore): its height a
        // cubic in arc length along its own center line, C1 to each run at its mouth, and the normal crown about that
        // center line plus a bank run linearly from one mouth's bank to the other's. The two-leg blend below made a
        // bump the legs do not have where it handed one run's EXTENDED grade and cross-section over to the other's
        // (8–15 m off both legs at a sharp kink, where the crown fold is −15 to −40 cm): census median 8.5 cm on the
        // grade and 10 cm on the cross-section. The lead-ins, which ride ON their legs, keep the blend: its weld to the
        // ribbon is exact there. WHICH part owns the point is the nearest-chord projection's call (as for the whole
        // connector: a point its lead-in is nearest stays the lead-in's — on a hairpin the core curls back within a few
        // meters of it); WHERE it lies along and across the core is a ruled sweep (continuous in x, z), never the chord.
        const core = arc.core ?? (arc.core = this._connectorCore(arc))
        const pr = core && (prIn || this._projectOntoDeg2Arc(arc, wx, wz))
        if (pr && pr.arcS > core.c0 && pr.arcS < core.c1) {
            const f = this._coreFrame(core, wx, wz, pr)
            if (f) {
                const L = core.c1 - core.c0, u = (f.s - core.c0) / L, u2 = u * u, u3 = u2 * u
                out.grade = (2 * u3 - 3 * u2 + 1) * core.y0 + (u3 - 2 * u2 + u) * L * core.m0 + (3 * u2 - 2 * u3) * core.y1 + (u3 - u2) * L * core.m1
                out.lateral = crownProfile(f.lat, core.hw, core.crown) + Math.max(-core.cap, Math.min(core.cap, f.lat)) * (core.k0 + (core.k1 - core.k0) * u)
                // Off its own asphalt the core hands over to the two-leg blend across the shoulder (smoothstep, hw →
                // hw + shoulder): out there the connector's bench overlaps the LEGS' pavement (on the outside of a
                // bend the node sits up to 10 m off the core), and the blend IS each leg's own surface there. The core's
                // deck extended 10 m sideways stood 0.65 m above the leg at 2832975687's node and its shoulder ramp
                // warped the leg's pavement by 13 % (bare-join gate).
                const e = (Math.abs(f.lat) - core.hw) / core.sh
                if (e > 0) {
                    const g = out.grade, l = out.lateral
                    if (!this._connectorBlendAt(arc, wx, wz, out)) { out.grade = g; out.lateral = l; return out }
                    const t = e >= 1 ? 1 : e * e * (3 - 2 * e)
                    out.grade = g + (out.grade - g) * t; out.lateral = l + (out.lateral - l) * t
                }
                return out
            }
        }
        return this._connectorBlendAt(arc, wx, wz, out)
    }

    /**
     * BUG-236: the connector core's deck, read off the two-leg blend (_connectorBlendAt) at its mouths, where the blend
     * IS that leg's ribbon: height y and grade m (per m along the connector, read 1 m back onto the lead-in) and the
     * cross-slope k (rise per m toward +lat, read ±3 m about the center line; the crown cancels). Plus the sweep frame:
     * each core vertex's unit normal, the bisector of its two chords. null for a core shorter than 0.5 m.
     */
    _connectorCore(arc) {
        const [i0, i1] = arc.iCore ?? [], P = arc.points, cum = arc.polyCum
        if (!(i1 > i0) || !(cum[i1] - cum[i0] > 0.5)) return null
        const nrm = new Float64Array(2 * (i1 - i0 + 1))
        for (let i = i0; i <= i1; i++) {
            let tx = 0, tz = 0
            for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
                if (a < 0 || b >= P.length) continue
                const dx = P[b].x - P[a].x, dz = P[b].z - P[a].z, l = Math.hypot(dx, dz) || 1
                tx += dx / l; tz += dz / l
            }
            const l = Math.hypot(tx, tz) || 1
            nrm[2 * (i - i0)] = tz / l; nrm[2 * (i - i0) + 1] = -tx / l   // +lat = (tz, −tx), _projectOntoDeg2Arc's sign
        }
        // At each mouth the rung is that RUN's own normal (its ribbon's frame, as the mesh's lead-in takes it): every point
        // on it projects onto the leg at the mouth, so the core meets the lead-in's blend at one height across the width.
        // A chord bisector there leaned ~half a chord's turn off it: on a 23 % grade a 4 cm step at the edge.
        // Its sign follows the chord normal it replaces (a lead-in's markPhase sign can read against the core's travel).
        const mp = arc.markPhase
        if (mp) for (const [i, a, key] of [[i0, mp.aArc, mp.aKey], [i1, mp.bArc, mp.bKey]]) {
            const f = this.runFrameAt(a, key), k = 2 * (i - i0)
            if (!f) continue
            const sg = f.tz * nrm[k] - f.tx * nrm[k + 1] < 0 ? -1 : 1
            nrm[k] = sg * f.tz; nrm[k + 1] = -sg * f.tx
        }
        const at = (s) => {   // the center line at connector arc length s (lead-ins included)
            let i = 0; while (i < cum.length - 2 && cum[i + 1] < s) i++
            const t = Math.max(0, Math.min(1, (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1)))
            return { x: P[i].x + (P[i + 1].x - P[i].x) * t, z: P[i].z + (P[i + 1].z - P[i].z) * t }
        }
        const o = { grade: 0, lateral: 0 }
        const G = (s) => { const q = at(s); return this._connectorBlendAt(arc, q.x, q.z, o) ? o.grade : null }
        const K = (i) => {
            const x = P[i].x, z = P[i].z, n = nrm.subarray(2 * (i - i0), 2 * (i - i0) + 2), D = 3
            const yp = this._connectorBlendAt(arc, x + n[0] * D, z + n[1] * D, o) ? o.lateral : null
            const ym = this._connectorBlendAt(arc, x - n[0] * D, z - n[1] * D, o) ? o.lateral : null
            return yp != null && ym != null ? (yp - ym) / (2 * D) : null
        }
        const c0 = cum[i0], c1 = cum[i1]
        const y0 = G(c0), y1 = G(c1), b0 = G(Math.max(0, c0 - 1)), b1 = G(Math.min(cum[cum.length - 1], c1 + 1))
        const k0 = K(i0), k1 = K(i1)
        if (y0 == null || y1 == null || b0 == null || b1 == null || k0 == null || k1 == null) return null
        const p = this._params, hw = p.roadHalfWidth
        return { i0, i1, P, cum, nrm, c0, c1, y0, y1, k0, k1,
                 m0: (y0 - b0) / Math.max(1e-6, c0 - Math.max(0, c0 - 1)),
                 m1: (b1 - y1) / Math.max(1e-6, Math.min(cum[cum.length - 1], c1 + 1) - c1),
                 hw, sh: p.roadShoulderWidth, crown: p.crownHeight, cap: hw + p.roadCarveExtraWidth }
    }

    /**
     * BUG-236: (wx, wz) in the connector core's own frame — arc length s along its center line and lateral offset lat.
     * The frame is a ruled sweep: the point lies on the segment between vertex i + λ·n_i and vertex i+1 + λ·n_{i+1}
     * (n = the vertex normals), solved per chord for t; s and λ are then continuous in x, z wherever the rungs do not
     * cross. The nearest-chord projection is not: its arc length jumps 2·lat·tan(turn/2) across each vertex bisector on
     * the inside (0.7 m at the edge of an 8° chord turn, a 7 cm step on a 10 % grade). `pr` = that projection: of several
     * solutions (rungs crossing past the bend's own radius) the one nearest its arc length and distance off wins;
     * in the sliver between a mouth's chord bisector and its rung (half a chord's turn) the end chord is extended.
     */
    _coreFrame(core, wx, wz, pr) {
        const { i0, i1, P, cum, nrm } = core, dNear = Math.sqrt(pr.d2)
        let best = null, bestD = Infinity, ext = null, extD = Infinity
        for (let i = i0; i < i1; i++) {
            const k = 2 * (i - i0), nx0 = nrm[k], nz0 = nrm[k + 1], fx = nrm[k + 2] - nx0, fz = nrm[k + 3] - nz0
            const ex = P[i + 1].x - P[i].x, ez = P[i + 1].z - P[i].z, dx = wx - P[i].x, dz = wz - P[i].z
            // (D − tE) × (n0 + tF) = 0  →  a t² + b t + c = 0; both roots are candidates
            const a = -(ex * fz - ez * fx), b = (dx * fz - dz * fx) - (ex * nz0 - ez * nx0), c = dx * nz0 - dz * nx0
            let t1, t2
            if (Math.abs(a) < 1e-12) { if (Math.abs(b) < 1e-12) continue; t1 = t2 = -c / b }
            else {
                const disc = b * b - 4 * a * c
                if (disc < 0) continue
                const r = Math.sqrt(disc), q = -0.5 * (b + (b < 0 ? -r : r))
                t1 = q / a; t2 = Math.abs(q) > 1e-12 ? c / q : t1
            }
            for (const t of t1 === t2 ? [t1] : [t1, t2]) {
                const inside = t >= -1e-9 && t <= 1 + 1e-9, end = (i === i0 && t < 0 && t > -0.5) || (i === i1 - 1 && t > 1 && t < 1.5)
                if (!inside && !end) continue
                const nx = nx0 + t * fx, nz = nz0 + t * fz, n2 = nx * nx + nz * nz
                const f = { s: cum[i] + t * (cum[i + 1] - cum[i]), lat: ((dx - t * ex) * nx + (dz - t * ez) * nz) / (n2 || 1) }
                // the solution the nearest-chord projection agrees with (along, and in distance off the center line)
                const sc = Math.abs(f.s - pr.arcS) + Math.abs(Math.abs(f.lat) - dNear)
                if (inside) { if (sc < bestD) { bestD = sc; best = f } } else if (sc < extD) { extD = sc; ext = f }
            }
        }
        return best || ext
    }

    // The two-leg blend (QUAL-16 + junction-flow stage 5, documented at _connectorDesignAt): the connector's lead-ins,
    // and the mouth values its core is built from.
    _connectorBlendAt(arc, wx, wz, out) {
        const a = this._runGradeAt(arc.netKeys[0], wx, wz, _CD_A)
        const b = this._runGradeAt(arc.netKeys[1], wx, wz, _CD_B)
        if (!a || !b) {
            const o = a || b
            if (!o) return null
            out.grade = o.grade; out.lateral = o.xs
            return out
        }
        // BUG-40: fade a leg out over XS_OFF_FADE m past its own terminus — see the const. Smoothstep so
        // both the weight and its derivative are continuous; if BOTH legs are off-end (the throat of a
        // sharp fillet, where the corner is cut past both mouths) the tapers collapse together and the
        // ratio is undefined, so fall back to the untapered weights — there both grades are the same
        // clamped node height anyway, which is exactly the plaza value that throat should carry.
        let wA = 1 / (a.gap * a.gap + XS_SOFT2), wB = 1 / (b.gap * b.gap + XS_SOFT2)
        const tA = wA * _xsOffFade(a.off), tB = wB * _xsOffFade(b.off)
        if (tA + tB > 1e-9) { wA = tA; wB = tB }
        const wS = wA + wB
        out.grade = (a.grade * wA + b.grade * wB) / wS
        out.lateral = (a.xs * wA + b.xs * wB) / wS
        return out
    }

    /**
     * Compose the deg-2 connector's bench over a run/pad top: the connector DOMINATES its own core
     * and feathers to `runTop` at its toe. ONE composition for the pad surface (_nodeSurfaceTop) and
     * the ribbon surface (sampleRoadTopY) — mesh == collision depends on the two never drifting.
     */
    _withConnectorTop(runTop, wx, wz, clearanceMargin) {
        const co = this._connectorCarve(wx, wz, undefined, -Infinity)   // the asphalt top: the deck, in a bore too
        if (!co) return runTop
        const coTop = co.gradeY + clearanceMargin
        const w = runTop != null ? co.blendW * co.dom : 1
        return runTop != null ? coTop * w + runTop * (1 - w) : coTop
    }

    /**
     * QUAL-16: the deg-2 kink CONNECTOR's own carve cross-section at (wx,wz) — used ONLY as a fallback
     * where the run scan leaves the connector footprint uncarved (the void on a sharp bend, off both
     * straight corridors and beyond their toes → the mesh connector floats over raw terrain / terrain
     * pokes through the asphalt). A full ROAD cross-section — run-following centerline grade plus crown
     * and the leg-to-leg camber handover (_connectorDesignAt) — with the standard
     * fill/cut toe ramp to raw, so it is C0 with the surrounding terrain (both → raw where the toes meet)
     * and with the ribbons (whole cross-section → that leg's near each mouth). Returns { blendW, gradeY }
     * (DIRT, clearance already folded out) or null (no connector near, off its footprint, or beyond the
     * toe). Window-invariant.
     *
     * QUAL-24's deg-2 chain merge (_mergeDeg2Chains) is deleted (FEAT-68), so this is the MAIN path
     * for every kinked deg-2 node, not only a streaming-frontier fallback.
     * @param {number} [rawAmp] raw terrain height here. Omitted ⇒ the coarse field,
     *   sampled only once a connector is actually in reach (most callers are nowhere near one).
     */
    _connectorCarve(wx, wz, rawAmp, queryY) {
        if (this._nodeJunctionsRev !== this._networkRev) this._detectNodeJunctions()   // arcs belong to THIS network
        if (!this._deg2ArcTiles || !this._deg2ArcTiles.size) return null
        const p = this._params
        const halfWidth     = p.roadHalfWidth      ?? 5
        const shoulderWidth = p.roadShoulderWidth   ?? 2.5
        const clearanceMargin = p.roadClearanceMargin
        const carveExtraWidth = p.roadCarveExtraWidth
        const minRadius       = p.roadMinTurnRadius
        const carveHalfWidth  = Math.min(halfWidth + carveExtraWidth, minRadius)
        const maxEmbankmentToe = p.roadMaxEmbankmentToe
        const qtx = Math.floor(wx / CHUNK_SIZE), qtz = Math.floor(wz / CHUNK_SIZE)
        // Nearest connector arc in the 3×3 block.
        let bestArc = null, bestPr = null, bestLat = Infinity
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const list = this._deg2ArcTiles.get(_tileKey(qtx + dx, qtz + dz))
            if (!list) continue
            for (const arc of list) {
                const pr = this._projectOntoDeg2Arc(arc, wx, wz)
                if (!pr) continue
                const lat = Math.abs(pr.signedLat)
                if (lat < bestLat) { bestLat = lat; bestArc = arc; bestPr = pr }
            }
        }
        if (!bestArc) return null
        // PERF-32: reject on the STRUCTURAL lateral ceiling BEFORE pricing the design. The real gate is
        // `bestLat > toeExt` below, which needs cd.grade — but toeExt is Math.min(..., latCeiling), so
        // toeExt <= latCeiling always and anything past the ceiling is rejected either way. Hoisting the
        // half of the test that needs no design is therefore exact, not an approximation.
        //
        // It matters because _connectorDesignAt is the most expensive call in the whole surface path:
        // two _runGradeAt, each a full run-polyline projection PLUS a 40 m analytic-centerline scan at
        // 0.25 m DS (162 pose evaluations). The arc list is a 3x3 CHUNK block = 192 m, so without this
        // line every ground sample within 192 m of a connector paid ~250 us for a guaranteed-null
        // return — and the wheel contact path takes 33 tire-envelope samples x 24 queries per physics
        // step. Measured on the PERF-32 capture, 30 m off the connector: 7.3 -> 1.5 ms/step.
        const latCeiling = carveHalfWidth + maxEmbankmentToe
        if (bestLat > latCeiling) return null
        const cd = this._connectorDesignAt(bestArc, wx, wz, _CD_OUT, bestPr)
        if (cd == null) return null
        // BUG-259 slice 3: a connector at a join inside the hill (_undergroundNodes, boreJoin) owns only probes in its bore,
        // as a bored run does; the skin over it (a Y-less probe: the terrain mesh) stays the hill's.
        if (bestArc.boreJoin && !(queryY < cd.grade + p.tunnelBoreRadius)) return null
        if (rawAmp === undefined) rawAmp = this._coarseH(wx, wz)
        const designY = cd.grade - clearanceMargin
        const fillSlope = p.roadFillSlope, cutSlope = p.roadCutSlope
        const fillToe = halfWidth + shoulderWidth + Math.max(0, designY - rawAmp) * fillSlope
        const cutToe  = halfWidth + shoulderWidth + Math.max(0, rawAmp - designY) * cutSlope
        const toeExt  = Math.min(Math.max(fillToe, cutToe), carveHalfWidth + maxEmbankmentToe)
        if (bestLat > toeExt) return null
        // blendW: 1 across the flat core (carveHalfWidth), then the SAME smoothstep shoulder→toe falloff
        // _carveCrossSection uses (QUAL-06/07) — ramp = max(shoulderWidth, toeExt−carveHalfWidth), C1 at
        // both ends. So the connector flanks get an ordinary graded road cut/fill bench (no wall/sawtooth
        // at the asphalt edge), identical in shape to a run's embankment.
        // BUG-158: the ramp ENDS at the toe. The toe is anchored at halfWidth + shoulder (not carveHalfWidth, as a run's
        // is), so on a shallow bank it falls inside carveHalfWidth + shoulderWidth, and a ramp of max(shoulderWidth, ·)
        // from carveHalfWidth still stood blendW > 0 there: the connector vanished at the toe with up to a third of its
        // weight (seed 11's hairpin (−1396.7, −740.3)). The core gives way instead — never below halfWidth, because
        // toeExt ≥ halfWidth + shoulderWidth — and the toe (the earthwork footprint) stays where it was.
        const coreW = Math.min(carveHalfWidth, toeExt - shoulderWidth)
        const ramp = toeExt - coreW
        let blendW
        if (bestLat < coreW) blendW = 1.0
        else { const u = Math.min(1, (bestLat - coreW) / ramp); blendW = 1.0 - u * u * (3.0 - 2.0 * u) }
        // Longitudinal end-feather `dom`: the connector rides ONTO each leg over its ribbon-ride ends, so
        // near arc-length 0 / totalLen the connector grade should hand back to the RUN grade rather than
        // hard-cut to null at the anchor (where a run grazing the connector's end saw a step, co(flat) vs
        // run(crowned)). dom = 1 in the interior, smoothstep to 0 within END_FEATHER m of either end.
        const END_FEATHER = 6
        const endDist = Math.min(bestPr.arcS, bestArc.totalLen - bestPr.arcS)
        let dom = 1.0
        if (endDist < END_FEATHER) { const u = Math.max(0, endDist) / END_FEATHER; dom = u * u * (3.0 - 2.0 * u) }
        // junction-flow stage 5: fold in the LATERAL cross-section (crown + camber, _connectorDesignAt).
        // Added to the design surface ONLY — the toe reach above still comes off the centerline grade, so
        // the connector's earthwork FOOTPRINT is bit-for-bit what it was. Every consumer of gradeY (the
        // physics carve, the terrain mesh, sampleRoadTopY — and through it _buildDeg2Ribbon's vertex Y)
        // folds it identically, so mesh == collision through the bend by construction.
        return { blendW, gradeY: designY + cd.lateral, lat: bestLat, arcS: bestPr.arcS, dom }
    }

    // ── QUAL-11: run centerline XZ at a run-global arc ─────────────────────────────────────────
    /**
     * World XZ of a run's centerline at run-global arc `arcS` — the same cumulative-XZ polyline
     * metric the ribbon trim (_buildRoadTile) and runProfile use. buildJunctionFootprint samples
     * this to place each pad mouth ON the run so the mouth cross-section coincides with the swept
     * ribbon (exact weld — no flare needed to hide the seam). Pure fn of the streamed network
     * (window-invariant, D-16). Returns null for an unknown/degenerate run; arcS is clamped.
     *
     * @param {string} runKey
     * @param {number} arcS — run-global arc (m)
     * @returns {{x:number,z:number}|null}
     */
    runPointAt(runKey, arcS) {
        const e = this._network.get(runKey)
        const pts = e?.points, cum = e?.polyCum
        if (!pts || pts.length < 2 || !cum) return null
        const n = pts.length
        const s = Math.max(0, Math.min(cum[n - 1], arcS))
        // PERF-49 lever 1: the previous call's segment first. The search returns the last lo ≤ n − 2 with
        // cum[lo] ≤ s, so a hint meeting exactly that is its answer (bit-identical).
        const h = e._ptHint ?? _hintOn(e, '_ptHint')
        let lo = h.lo
        if (!(lo <= n - 2 && cum[lo] <= s && (lo === n - 2 || cum[lo + 1] > s))) {
            lo = _bracket(cum, s)
            h.lo = lo
        }
        const span = cum[lo + 1] - cum[lo] || 1
        const t = (s - cum[lo]) / span
        const a = pts[lo], b = pts[lo + 1]
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    }

    // ── QUAL-10: asphalt-TOP surface sampler (junction apron) ─────────────────────────────────
    /**
     * The road's asphalt-TOP Y at any world XZ near the network — the surface the ribbon MESH and the
     * truck both ride (= _carveDirtY + clearanceMargin, i.e. run grade + crown + camber, extrapolated
     * laterally past halfWidth, folding FEAT-19's junction grade line). QUAL-10's junction apron samples
     * this per-vertex so the pad rides the SAME graded surface as the ribbons it overlaps → one
     * continuous surface + merged normals instead of a flat nodeY pad. Unlike _sampleCarveWorld this
     * adds clearance EVERYWHERE (the whole apron is asphalt, not dirt) and omits pothole micro-noise
     * (the apron stays clean/smooth). Pure fn of the network (window-invariant). Returns null beyond the
     * road footprint (caller falls back to nodeY).
     */
    sampleRoadTopY(wx, wz) {
        // BUG-233: inside a ringed (≥ 3-leg) pad the drawn pad and the physics overlay both ride padTopY
        // (_nodeSurfaceTop + apron lift, _sampleCarveWorld's on-pad branch). The free resolve below picks one leg and,
        // at a pad's tear line, a different one: it read up to 0.86 m under the pad, so a truck seated there
        // (_groundSampleY's four corners) or a paper landing there sat inside the asphalt. padTopY needs no raw height.
        const pad = this._junctionPadCarve(wx, wz, 0, -Infinity)   // the asphalt top, in a bore too (BUG-259)
        if (pad?.padTopY != null) return pad.padTopY
        const nr = this._resolveRoadSurface(wx, wz)
        const clearanceMargin = this._params.roadClearanceMargin
        let runTop = null
        if (nr) {
            const dx = wx - nr.point.x, dz = wz - nr.point.z
            const arcSEff   = (nr.arcS ?? 0) + dx * nr.tangent.x + dz * nr.tangent.z
            const signedLat = dx * nr.tangent.z - dz * nr.tangent.x
            // wx,wz forwarded so _carveDirtY's QUAL-10 pad-plane inter-leg ruled blend fires (the apron
            // rides the SAME ruled junction surface as the physics carve).
            runTop = this._carveDirtY(signedLat, arcSEff, nr.runKey ?? '', nr.camberSign ?? 1, wx, wz) + clearanceMargin
            if (Math.abs(signedLat) < (this._params.roadHalfWidth ?? 5) && this._ribbonDrawnAt(nr.runKey, arcSEff)) runTop += this.edgeDrop(nr.runKey, arcSEff, signedLat, wx, wz)   // DEC-881
        }
        // QUAL-16: compose the deg-2 kink CONNECTOR overlay — the SAME dom-blended design grade the
        // carve (_sampleCarveWorld / terrain _buildCarveTable) rides — so the connector ribbon mesh
        // (_buildDeg2Ribbon samples this per vertex) sits exactly clearanceMargin above the carved
        // dirt through the bend. Without this the ribbon rode the run-Voronoi field while the dirt
        // rode the connector blend; where the two legs' grades differ across a sharp kink the dirt
        // rose above the drawn asphalt (the z-fighting dirt interleave at the 87° kink). Weight =
        // blendW·dom: under the asphalt blendW = 1 so this IS the physics composition (mesh ==
        // collision); it feathers C1 to the run/raw field at the connector toe and ends.
        return this._withConnectorTop(runTop, wx, wz, clearanceMargin)
    }

    // ── QUAL-24: graph-LEAF terminus distance (the dangling-run-end cap) ─────────────────────
    /**
     * Signed arc distance from `arcSEff` to the nearer terminus of `runKey` that is a graph LEAF —
     * POSITIVE inside the run, NEGATIVE beyond the terminus, +Infinity when neither end is a leaf.
     *
     * "Leaf" is decided from GRAPH TOPOLOGY (`_graphDegreeOf(cellA/cellB) === 1`), never from the
     * streamed network or the window: a run is registered as a WHOLE graph edge, so its endpoints
     * are always graph sites, but at a degree-≥2 site the continuation edge may simply not have
     * streamed yet. Keying the cap on the streamed leg count would therefore change the surface when
     * the same area re-streams at a different radius (restream-invariance). The Urquhart band graph
     * is window-invariant in its interior (roadGraphMargin), and a run end sits at most one edge
     * length outside the stream band — deep inside that margin. Junction-owned ends (degree ≥ 2) are
     * cut back and covered by pads/connectors and are deliberately left alone, so the BUG-21
     * apex-sliver fallback and every pad/connector overlay are untouched by this.
     *
     * Memoized on the netEntry, stamped with _networkRev (the same signal every other per-run cache
     * in this file uses) — the carve path calls this per vertex/probe.
     */
    /**
     * BUG-123: the distance (m) from a point on run `runKey` (at arcSEff, latDist off its centerline) to the nearest
     * edge of that run's DRAWN ribbon. Past every padded end's trim it is just the lateral distance past the edge;
     * inside a trim (the ribbon starts at the mouth, road-mesh.js trimOf) it is the distance to where the ribbon
     * begins, so it runs continuously across the mouth. Ringless (deg-2) ends do not count, as in _ribbonDrawnAt.
     */
    _ribbonEdgeDist(runKey, arcSEff, latDist) {
        const lat = Math.max(0, latDist - this._params.roadHalfWidth)
        const arcs = this._junctionCarveArcs ? this._junctionCarveArcs.get(runKey) : null
        if (!arcs) return lat
        const cutback = this.junctionCutbackDist()
        let gap = 0
        // BUG-343: measured inward from the end; a point 9 m past it is 9 m farther from the mouth, not 9 m along the road
        for (const j of arcs) if (j.node?.ring) gap = Math.max(gap, (j.mouth ?? j.cutback ?? cutback) - (j.arc < 1 ? arcSEff - j.arc : j.arc - arcSEff))
        return gap > 0 ? Math.hypot(gap, lat) : lat
    }

    // BUG-343: the nearest drawn ribbon edge of ANY pass here. Of the winner alone, it jumped where the winner flipped between
    // two legs with mouths at different distances, and the pad's share of the dirt with it (0.55 m beside a pad's rim, 9
    // of 246 junctions). Past the winner's shoulder only: neither deck nor shoulder moves for it.
    _nearRibbonEdge(nr, arcSEff, latDist, wx, wz) {
        let d = this._ribbonEdgeDist(nr.runKey ?? '', arcSEff, latDist)
        const u = _rivalSmooth((latDist - this._params.roadHalfWidth - this._params.roadShoulderWidth) / 0.5)
        if (u > 0 && nr.rivals.length) {
            let m = d
            for (const rv of nr.rivals) {
                const dx = wx - rv.x0, dz = wz - rv.z0, o = _curvedOffset(dx * rv.tx + dz * rv.tz, rv.lat + dx * rv.tz - dz * rv.tx, rv.k ?? 0)
                const past = rv.end ? (wx - rv.end.x) * rv.tx + (wz - rv.end.z) * rv.tz : o.a   // a run END's own arc is clamped there
                let e = this._ribbonEdgeDist(rv.runKey, rv.arcS + past, Math.abs(o.l))
                if (rv.end) e = Math.max(e, Math.abs(past))   // no ribbon past the end, pad or none
                m = Math.min(m, d + (e - d) * (rv.m ?? 1))
            }
            d += (m - d) * u
        }
        return d
    }

    /**
     * BUG-122: is this run's ribbon DRAWN at arcSEff? road-mesh.js trims a ribbon within (mouth ?? cutback) of every
     * junction end it has (_buildRoadTile's trimOf, same records, same rule); inside that the junction pad, or at a
     * deg-2 bend the connector strip, is what is drawn. The physics asphalt overlay follows the same rule, or the
     * strip a pad's ring leaves uncovered beside a trimmed leg (up to ~0.5 m wide) rode an invisible ribbon top up to
     * ~0.35 m above the dirt drawn there.
     * BUG-127: deg-2 (ringless) ends too. At a sharp bend the connector's arc cuts the corner, and the trimmed legs'
     * OUTER corner is gravel in the mesh; physics rode the legs' ribbon tops over it, up to 0.18 m above the drawn
     * dirt (27 % of the trimmed footprint at 7 bends on random seeds, ~340 m²). The connector strip keeps its own
     * overlay in _sampleCarveWorld (co.lat < halfWidth), so where it is drawn nothing changes.
     * RIBBON_MOUTH_SLACK: the ribbon's first section lies on the pad's mouth CHORD, which on a curving leg sits off
     * arc = mouth at the ribbon's edges; within this of the mouth the overlay stays (ribbon or pad is drawn there),
     * or those slivers dipped clearanceMargin into the dirt (85 extra vertical-curvature kinks at junctions).
     */
    _ribbonDrawnAt(runKey, arcSEff) {
        const arcs = this._junctionCarveArcs ? this._junctionCarveArcs.get(runKey) : null
        if (!arcs) return true
        const cutback = this.junctionCutbackDist()
        for (const j of arcs) if (Math.abs(arcSEff - j.arc) < (j.mouth ?? j.cutback ?? cutback) - RIBBON_MOUTH_SLACK) return false
        return true
    }

    // QUAL-24: which ends of a run are graph leaves (sets e._leafA / e._leafB, memoized per _networkRev).
    _leafFlags(e) {
        if (e._leafRev !== this._networkRev) {
            e._leafRev = this._networkRev
            e._leafA = !!(e.cellA && this._graphDegreeOf(e.cellA) === 1)
            e._leafB = !!(e.cellB && this._graphDegreeOf(e.cellB) === 1)
        }
        return e
    }

    /** FEAT-392: every stub end in the network — a run end at a graph LEAF (_leafFlags): { key, atA, x, z }. */
    stubEnds() {
        const out = []
        for (const [key, e] of this._network) {
            if (!e.points || e.points.length < 2) continue
            this._leafFlags(e)
            if (e._leafA) out.push({ key, atA: true, x: e.points[0].x, z: e.points[0].z })
            if (e._leafB) out.push({ key, atA: false, x: e.points.at(-1).x, z: e.points.at(-1).z })
        }
        return out
    }

    _leafEndDist(runKey, arcSEff) {
        const e = this._network ? this._network.get(runKey) : null
        if (!e) return Infinity
        this._leafFlags(e)
        if (!e._leafA && !e._leafB) return Infinity
        const cum = e.polyCum
        const o = e.arcOrigin ?? 0
        let d = Infinity
        if (e._leafA) d = arcSEff - (-o)                                  // arc at the run's first vertex
        if (e._leafB) {
            const d1 = (cum ? cum[cum.length - 1] : 0) - o - arcSEff      // arc at the run's last vertex
            if (d1 < d) d = d1
        }
        return d
    }

    /**
     * FEAT-392 (DEC-686): hold a steep stub end level, in place on the profile arrays. For each leaf end of the run
     * (QUAL-24's _leafFlags) whose gradeY anywhere over the last STUB_TURN_M is steeper than STUB_TURN_GRADE, the
     * heights are re-integrated from STUB_TURN_M + STUB_TURN_EASE_M out: each segment keeps its own slope times
     * f(d) = clamp((d − STUB_TURN_M) / STUB_TURN_EASE_M, 0, 1), d the arc to the end, integrated exactly (F below).
     * So the far side is untouched, the ease is a vertical curve no steeper than the road, and the last STUB_TURN_M are
     * level. An end inside a tunnel's reach is left alone. Returns { A, B } (which ends were held) or undefined.
     */
    _applyStubTurnaround(runKey, arcPos, gradeY, e) {
        this._leafFlags(e)
        if (!e._leafA && !e._leafB) return undefined
        const N = arcPos.length, reach = STUB_TURN_M + STUB_TURN_EASE_M, o = e.arcOrigin ?? 0
        const L = arcPos[N - 1] - arcPos[0]
        const F = (d) => d <= STUB_TURN_M ? 0 : d <= reach ? (d - STUB_TURN_M) ** 2 / (2 * STUB_TURN_EASE_M) : STUB_TURN_EASE_M / 2 + d - reach
        let out
        for (const atA of [true, false]) {
            if (!(atA ? e._leafA : e._leafB)) continue
            const dOf = (i) => atA ? arcPos[i] - arcPos[0] : arcPos[N - 1] - arcPos[i]
            const inward = atA ? 1 : -1, end = atA ? 0 : N - 1
            if ((e.tunnelSpans ?? []).some((sp) => atA ? sp.s0 - o - arcPos[0] < reach : arcPos[N - 1] - (sp.s1 - o) < reach)) continue
            let steep = false
            for (let i = end; i + inward >= 0 && i + inward < N && dOf(i) < STUB_TURN_M; i += inward) {
                const ds = Math.abs(arcPos[i + inward] - arcPos[i])
                if (ds > 1e-9 && Math.abs(gradeY[i + inward] - gradeY[i]) / ds > STUB_TURN_GRADE) { steep = true; break }
            }
            if (!steep) continue
            let k = end   // the farthest sample within reach (or the run's far end): the re-integration's anchor
            while (k + inward >= 0 && k + inward < N && dOf(k) < reach) k += inward
            let prevOld = gradeY[k]
            for (let i = k - inward; atA ? i >= 0 : i < N; i -= inward) {
                const d0 = dOf(i + inward), d1 = dOf(i), ds = d0 - d1, old = gradeY[i]
                gradeY[i] = gradeY[i + inward] + (ds > 1e-9 ? (old - prevOld) / ds * (F(d0) - F(d1)) : 0)
                prevOld = old
            }
            ;(out ??= { A: false, B: false })[atA ? 'A' : 'B'] = true
        }
        if (out && L < reach) out.short = true
        return out
    }

    // ── QUAL-07: the ONE road-carve cross-section function ───────────────────────────────────
    /**
     * Resolve the carve DIRT-trough surface + shoulder blend at a point already resolved to a run.
     * This is the single cross-section both consumers share: the terrain mesh (_buildCarveTable,
     * tessellation) and physics (_sampleCarveWorld, point sample) — so mesh vertex Y == collision
     * surface by construction (no more float-above-the-bank on fills).
     *
     * Inputs are the resolved (signedLat, arcSEff, runKey, camberSign) — each consumer computes those
     * its own way: physics via continuous polyline projection (_resolveRoadSurface); the mesh via
     * point-to-segment projection onto the pre-collected sample polyline. rawAmp is the raw terrain
     * height (world-space, amplitude applied) at the point, for the fill/cut toe.
     *
     * Returns the DIRT surface: gradeY = runProfile.gradeY + crown + camberTilt − clearanceMargin
     * (clearance ALWAYS subtracted — the terrain-carve convention). Physics rides the asphalt decal
     * on-ribbon by adding clearanceMargin back (see _sampleCarveWorld). Off-ribbon both read this dirt.
     *
     * @param {number} [floorY=-Infinity] — QUAL-07/D3 cross-arm max-floor: where this vertex overlaps a
     *   HIGHER neighboring arm's footprint, the carve must not cut below that arm's dirt surface (a
     *   lower arm's cut can't remove an upper arm's support). The mesh passes the exterior arm's
     *   _carveDirtY; physics (single-arm) leaves it at the default.
     * @returns {{ blendW:number, gradeY:number } | null}  null = beyond the fill/cut toe (raw terrain)
     */
    _carveCrossSection(signedLat, arcSEff, runKey, camberSign, rawAmp, wx, wz, floorY = -Infinity) {
        const p             = this._params
        const halfWidth     = p.roadHalfWidth      ?? 5
        const shoulderWidth = p.roadShoulderWidth   ?? 2.5
        // BUG-15 (fill): hold the full road grade out to carveHalfWidth (= halfWidth + carveExtraWidth,
        // capped at minRadius) so the raised fill embankment / cut bench has a flat core wider than the
        // ribbon, then ramp to raw over the variable toe. Same extent the mesh carve uses.
        const carveExtraWidth = p.roadCarveExtraWidth
        const minRadius       = p.roadMinTurnRadius
        // QUAL-10: near a junction, WIDEN the flat road-level core so terrain is carved to the pad disc
        // (union of the crossing runs' widened bands) instead of leaving the fillet corners at embankment
        // height where they clip through the pad. _carveDirtY has already eased crown/camber to flat here.
        const jc = this._junctionCarve(runKey, arcSEff)
        const carveHalfWidth  = Math.min(halfWidth + carveExtraWidth, minRadius) + jc.widen

        const latDist = Math.abs(signedLat)

        // QUAL-24 (dangling run end): a run that STOPS — its terminus is a graph leaf, so no
        // neighbor run, pad or connector owns the ground past it — used to be capped by a lat-ONLY
        // cross-section. Straight off the end signedLat ≈ 0, so blendW stayed 1 and the full road
        // grade was held out to the resolver's radial acceptance (endHW ≈ 18 m) and then stopped
        // dead: an 18 m plateau ringed by a vertical face (6.03 m in ONE 0.25 m sample at the seed-6
        // dead end (2699.9, 1628.0) — a fortress mound burying the stream below it, shadow and all;
        // 13.4 m at a deeper one). Fold the section RADIALLY instead:
        // past the terminus the toe test and the shoulder→toe smoothstep run on hypot(lat, over)
        // rather than lat, so the surface rolls off in EVERY direction at the ordinary fill/cut
        // slope. rad is C1 across the terminus plane (∂rad/∂over = over/rad → 0 as over → 0), and
        // both carve consumers (physics _sampleCarveWorld, terrain _buildCarveTable) share this fn,
        // so the drawn embankment and the collision surface taper identically (QUAL-07).
        const dLeaf = this._leafEndDist(runKey, arcSEff)
        const over  = dLeaf < 0 ? -dLeaf : 0
        const radDist = over > 0 ? Math.hypot(latDist, over) : latDist
        // Longitudinal feather of the footprint EXTRA over the final LEAF_END_TAPER meters: the
        // FEAT-40 deep-bank toe is what lets a toe reach past the resolver's off-end acceptance
        // radius, which would leave a residual step exactly where the cap ends. Faded to 0 at the
        // terminus the capped toe becomes carveHalfWidth + maxEmbankmentToe == endHW, so blendW
        // reaches 0 inside the resolved region and the nose feathers to raw with nothing left over.
        let leafTaper = 1
        if (dLeaf < LEAF_END_TAPER) {
            const u = Math.max(0, dLeaf) / LEAF_END_TAPER
            leafTaper = u * u * (3.0 - 2.0 * u)
        }

        // Dirt surface (run grade + crown/camber − clearance). D3: a higher overlapping arm raises it.
        let designY = this._carveDirtY(signedLat, arcSEff, runKey, camberSign, wx, wz)
        if (floorY > designY) designY = floorY

        // Fill/cut toe + blend (FEAT-10): the embankment ramps at its SLOPE over the variable toe so a
        // tall fill descends gently to terrain instead of dropping its height over a fixed shoulder.
        // FEAT-10 cap: apron ≤ carveHalfWidth + roadMaxEmbankmentToe (no shard-fighting at tight turns).
        const fillSlope = p.roadFillSlope
        const cutSlope  = p.roadCutSlope  ?? 1.0
        const maxEmbankmentToe = p.roadMaxEmbankmentToe
        // Anchor the toe at carveHalfWidth (the ACTUAL flat-core edge, which _junctionCarve WIDENS near a
        // node by jc.widen) + shoulderWidth — NOT the bare halfWidth. Otherwise, where the junction widen
        // pushes carveHalfWidth past a shallow fill/cut toe, `toeExt < carveHalfWidth`: the core (blendW=1
        // out to carveHalfWidth) extends beyond toeExt, so `latDist > toeExt → null` clips it and the flat
        // plaza butts STRAIGHT onto raw terrain — a near-vertical embankment wall around the pad (the truck
        // flips / falls through it). Anchoring here guarantees the smoothstep ramp band always exists beyond
        // the widened core, so the bank descends at its slope. Shared fn ⇒ mesh + physics stay in agreement.
        const fillToe = carveHalfWidth + shoulderWidth + Math.max(0, designY - rawAmp) * fillSlope
        const cutToe  = carveHalfWidth + shoulderWidth + Math.max(0, rawAmp - designY) * cutSlope
        // FEAT-40: DEEP_BANK_TOE_EXTRA lets tunnel-scale cuts (15–25 m) keep their design slope
        // instead of compressing into a near-vertical staircased face at the base cap. Shallow
        // banks never reach the base cap, so this only widens genuinely deep walls. Must stay
        // ≤ the _resolveRoadSurface interior footprint (same constant folded there).
        // BUG-258: near a junction carveHalfWidth carries jc.widen, which pushed this cap past that footprint
        // (_resolveFootHW, 36 m): the resolver stopped at 36 m while the bank still had weight, and the fill
        // ended in a standing cliff (3.03 m at seed 308883464 (−557, 163)). Capping the toe at the footprint
        // brings blendW to 0 inside the resolved region. The core (≤ minRadius + R) stays far inside it.
        const toeExt  = Math.min(Math.max(fillToe, cutToe), carveHalfWidth + maxEmbankmentToe + DEEP_BANK_TOE_EXTRA * leafTaper,
            this._resolveFootHW())
        if (radDist > toeExt) return null   // beyond the fill/cut toe — unaffected terrain

        const ramp = Math.max(shoulderWidth, toeExt - carveHalfWidth)
        let blendW
        if (radDist < carveHalfWidth) {
            blendW = 1.0
        } else {
            // QUAL-06/QUAL-07: SMOOTHSTEP shoulder falloff (was linear). u = 0 at the carve-core edge,
            // 1 at the toe; blendW = 1 − smoothstep(u) = 1 − u²(3−2u) has ZERO slope at BOTH ends, so
            // the bank has no hard crease at the top-of-bank (core edge) and feathers to terrain at the
            // toe — killing the staircase/crease the linear ramp left on coarse-grid steep banks. The
            // mesh and physics share this fn, so both get the C1 bank identically (agreement preserved).
            const u = Math.min(1, (radDist - carveHalfWidth) / ramp)
            blendW = 1.0 - u * u * (3.0 - 2.0 * u)
        }
        // FEAT-326 PROTOTYPE (DEC-507): at a boss site the cut bank is a plane face rising at storyCut.slope from the
        // core edge, so the dig makes a barrier to skipping: the smoothstep face above never reaches 45° under a 5 m cut
        // (its peak slope is 1.5·h / (shoulder + h)). Eased in along the road over storyCut.fade m. Shared by the mesh
        // and physics carve, like the rest of the section.
        const sc = rawAmp > designY ? this._network.get(runKey)?.storyCut : null
        if (sc && radDist >= carveHalfWidth) {
            let w = 0
            for (const s of sc.at) {
                const d = Math.abs(arcSEff - s) - sc.core
                w = Math.max(w, d <= 0 ? 1 : d >= sc.fade ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / sc.fade))
            }
            // The face rises from the core EDGE's design height, so the deck's camber does not lay it back.
            const yEdge = this._carveDirtY(Math.sign(signedLat || 1) * carveHalfWidth, arcSEff, runKey, camberSign, wx, wz)
            if (w > 0) blendW += (Math.min(1, Math.max(0, 1 - (yEdge + (radDist - carveHalfWidth) * sc.slope - designY) / (rawAmp - designY))) - blendW) * w
        }

        return { blendW, gradeY: designY }
    }

    // ── FEAT-40: mouth-funnel notch over a bore span ─────────────────────────────────────────
    /**
     * The terrain-SKIN surface over a bore span for Y-less / above-apex probes: the open cut's
     * own cross-section with its floor LIFTED by dIn·BORE_NOTCH_SLOPE (dIn = arc distance into
     * the span from the nearer portal), capped at raw. C0 with the approach trough at the portal
     * line (lift 0), and it self-retires mid-bore (lifted floor ≥ raw ⇒ returns null ⇒ the raw
     * hill stays overhead). The below-crown part of the funnel is inside the mouth's shader
     * discard capsule, so what renders is a graded V-cutting funneling into the arch — replacing
     * the old footprint-wide vertical stop face at the portal line that staircased on the grid.
     * Shared by physics (_sampleCarveWorld) and the mesh (_buildCarveTable): mesh == collision.
     *
     * @returns {{ blendW:number, gradeY:number } | null}  null = raw hill / not applicable
     */
    _boreNotchCS(runKey, camberSign, aArc, signedLat, rawAmp) {
        const sp = this.tunnelSpanAt(runKey, aArc)
        if (!sp) return null
        const dIn = this._boreDepthIn(runKey, sp, aArc)   // BUG-259: no funnel climbs out of an underground junction
        if (dIn === Infinity) return null
        const cs = this._carveCrossSection(signedLat, aArc, runKey, camberSign, rawAmp)
        if (!cs) return null
        // BUG-299: where the approach rides on FILL (design above the raw hill) a lifted floor only climbs further above
        // raw, so the funnel returned raw AT the portal line and the bank dropped by its fill height (7.7 m, seed
        // 170475908 (−920, −1954)). The embankment instead runs on into the span and ends at its own fill slope.
        if (cs.gradeY > rawAmp) {
            const fillY = cs.gradeY - dIn / this._params.roadFillSlope
            return fillY > rawAmp ? { blendW: cs.blendW, gradeY: fillY } : null
        }
        let liftedY = cs.gradeY + dIn * BORE_NOTCH_SLOPE
        const rm = this._params.tunnelBoreRadius + BORE_MOUND_M
        if (Math.abs(signedLat) < rm)
            liftedY = Math.max(liftedY, this.runProfile(aArc, runKey, _CD_RP).gradeY + Math.sqrt(rm * rm - signedLat * signedLat))
        if (liftedY >= rawAmp) return null
        return { blendW: cs.blendW, gradeY: liftedY }
    }

    // The terrain skin over a bored winner `nr` (physics _sampleCarve and the mesh carve table both call this: mesh ==
    // collision). BUG-261 (DEC-603): outside the mound the funnel joins the rival earthwork union like any pass, so it
    // runs on past an ownership line to its own toe instead of stopping there (a bore-funnel step, 11 → 2.2 per world).
    _boreSkinCS(nr, aArc, aLat, rawAmp, queryY, wx, wz) {
        const notch = this._boreNotchCS(nr.runKey ?? '', nr.camberSign ?? 1, aArc, aLat, rawAmp)
        if (!nr.rivals?.length) return notch
        // Past the funnel's own TOE (the winner's cross-section has ended, so never inside the mound) the winner adds nothing
        // but its rivals still count: the fall-through excludes the whole run, so a self-pass rival dropped out there (a
        // 2.5 m step, 484467394 (325, −1953)). Where the funnel has retired into the hill, or the span ends at an underground
        // junction, it still falls through as today (the chamber and the tube's cover keep their own rules: tunnel-x-junction).
        let w = notch
        if (!w) {
            const rk = nr.runKey ?? '', sp = this.tunnelSpanAt(rk, aArc)
            if (!sp || this._boreDepthIn(rk, sp, aArc) === Infinity || this._carveCrossSection(aLat, aArc, rk, nr.camberSign ?? 1, rawAmp)) return null
            w = { blendW: 0, gradeY: rawAmp }
        }
        const u = this._carveCrossSectionBlended(nr, aLat, aArc, rawAmp, queryY, wx, wz, w)
        return u && u.blendW > 1e-4 ? u : notch
    }

    // ── FEAT-40: cross-section with self-overlap rival blend ─────────────────────────────────
    /**
     * _carveCrossSection composed with every competing pass (nr.rivals, set by _resolveRoadSurface)
     * — a self-overlapping run's other pass, or another run whose earthwork reaches here. Without
     * this, the nearest-pass flip is a surface TELEPORT — up to 25 m where the tunnel pass dug deep
     * earthwork — that the terrain grid renders as accordion pleats.
     *
     * Every rival (nr.rivals: self-passes, other runs, run ends in reach) is unioned with the winner
     * as earthwork (BUG-64, below), faded to 0 at the winner's ribbon edge (the road deck itself is
     * never blended — a wheel on the ribbon must ride exactly its run's surface). A rival pass inside
     * a bore span contributes RAW unless the probe is below its apex (same bore-ownership rule
     * as the resolver's exclusion loop). Composing the OFFSETS from raw keeps the
     * caller identity h = raw + blendW·(gradeY − raw) exact. Shared by physics
     * (_sampleCarveWorld) and the terrain mesh (_buildCarveTable) so mesh == collision holds.
     *
     * @returns {{ blendW:number, gradeY:number } | null}
     */
    _carveCrossSectionBlended(nr, signedLat, arcSEff, rawAmp, queryY, wx, wz, boreCS) {
        // BUG-57: polar-cap continuation on an apex-sliver fallback hit — the junction wedge is
        // priced at the run's cross-section for lat' = max(|perpendicular lat|, radius from the
        // terminus), rotating the bank around the run end. Continuous with the interior footprint
        // across the end-ray, ordinary toe by footHW. Shared by physics (_sampleCarveWorld) and
        // the mesh (_buildCarveTable): mesh == collision holds.
        // BUG-83: the radius is recomputed LIVE from the terminus (nr.point) rather than read from
        // nr.endRadial, because analyticNormal reuses one resolver hit for its four ±0.5 m
        // finite-difference samples — a frozen radius flattened the bank's normal from ~47° to
        // ~6°, and the wheels climbed the cut like a ladder (wall-climb capture 2026-10-12).
        // Identical to nr.endRadial at the resolved point itself (mesh and rd_gh unchanged).
        let latEff = signedLat
        if (nr.endRadial !== undefined && !boreCS) {
            const r = Math.hypot(wx - nr.point.x, wz - nr.point.z)
            if (r > Math.abs(signedLat)) latEff = (signedLat < 0 ? -1 : 1) * r
        }
        const cs = boreCS ?? this._carveCrossSection(latEff, arcSEff, nr.runKey ?? '', nr.camberSign ?? 1, rawAmp, wx, wz)
        const rivals = nr.rivals
        if (!rivals || !rivals.length) return cs
        const p = this._params
        // BUG-261: a bored winner (`boreCS`, its funnel) keeps its mound unblended — rivals fade in from the mound's edge.
        const halfWidth = p.roadHalfWidth, deckHW = boreCS ? p.tunnelBoreRadius + BORE_MOUND_M : halfWidth
        // The winner's deck is never blended — a wheel on the ribbon rides exactly its run's surface.
        // BUG-158: measured on the lateral the winner's cross-section is priced at (latEff). A run-END winner's deck is
        // the disc round its terminus, not the strip straight off its end: the perpendicular lat dropped every rival
        // out to footHW along that axis, so where an end and an interior leg tie the surface jumped from the cap's
        // toe to the leg's full bank (1.08 m at 13 m from seed 1074499174's node (−35, 200), 7.16 m on 3561904408).
        const latDist = Math.abs(latEff)
        if (latDist <= deckHW) return cs
        // BUG-64: the passes compose as EARTHWORK, not as a nearness cross-fade. Each pass's offset
        // from raw (its blendW folded in) is unioned: the fills by max (the higher bank stands), the
        // cuts by min (the deeper cut is dug), and fill meeting cut sums. The old 50/50 mix with ONE
        // rival averaged a pass whose toe had already ended (raw) with the other's bank inside a 12 m
        // band, and dropped a leg's bank whole when the second-nearest run changed — steps no single
        // bank has (seed 20 (1748,418): 80° between roads 50 m apart on 14° ground). max/min of
        // continuous banks is continuous and no steeper than the steepest bank, and it is symmetric in
        // the passes, so neither an ownership flip nor a rival change is a seam.
        // Over the winner's core + shoulder (ribbon edge → carveHalfWidth + shoulder) each rival is
        // eased from the WINNER'S OWN surface to its own. Where earthworks do not overlap no rival has
        // coverage there, so this changes nothing; where a neighbor's bank does reach this road, the
        // difference ramps in over 5.5 m instead of standing up as a step (seed 7 (-175,938): a fill
        // 3.5 m above the shoulder — road-fill-support). Both fades are 1 at any ownership flip
        // between roads that keep their own shoulders, so the union stays symmetric there.
        const fadeW = Math.min(halfWidth + p.roadCarveExtraWidth, p.roadMinTurnRadius) + p.roadShoulderWidth - halfWidth
        const fadeU = Math.min(1, (latDist - deckHW) / fadeW)
        const fade = fadeU * fadeU * (3 - 2 * fadeU)
        // BUG-343: two passes nearer to each other than two such bands flip between unlike sums (1.5 m at 2148063619 (2052.6,
        // 900.8), 8.8 m from both), so past the shoulder a rival as near as the winner is whole whatever the band says.
        const tieIn = fade < 1 ? (1 - fade) * _rivalSmooth((latDist - deckHW - p.roadShoulderWidth) / 0.5) : 0
        const wB = cs ? cs.blendW : 0
        const dB = cs ? wB * (cs.gradeY - rawAmp) : 0
        let fill = Math.max(dB, 0), cut = Math.min(dB, 0), w = wB
        const boreR = p.tunnelBoreRadius
        for (const rv of rivals) {
            // Re-projected LIVE from its foot + tangent; a run END rides its polar cap (BUG-57).
            // PERF-39: on its bend, exactly (_curvedOffset; u = 0 at the resolve point itself — the mesh — is the plain form).
            const dx = wx - rv.x0, dz = wz - rv.z0
            const ro = _curvedOffset(dx * rv.tx + dz * rv.tz, rv.lat + dx * rv.tz - dz * rv.tx, rv.k ?? 0)
            const arcS = rv.end ? rv.arcS : rv.arcS + ro.a   // a run END's arc stays clamped at the end (as resolved)
            let lat = ro.l
            if (rv.end) {
                const r = Math.hypot(wx - rv.end.x, wz - rv.end.z)
                if (r > Math.abs(lat)) lat = (lat < 0 ? -1 : 1) * r
            }
            // Bore-ownership rule: a pass inside a bore span is raw unless the probe is below its apex.
            // BUG-261 (DEC-603): its mouth funnel instead (raw where the funnel has retired). A run END at an
            // underground junction counts as bored too: its arc is clamped AT the end, where the span's end can fall a hair
            // short of it and boreSpanAt says open; that open cut dug the chamber (tunnel-x-junction, DEC-494).
            const ugEnd = rv.end && this._undergroundNodes().has(rv.runKey + (arcS < 1 ? '|A' : '|B'))
            // BUG-299: below the apex only within its tube + mound, as the winner's ownership in _sampleCarve.
            const bored = (ugEnd || this.boreSpanAt(rv.runKey, arcS)) && !(queryY !== undefined && Math.abs(lat) < boreR + BORE_MOUND_M &&
                queryY < this.runProfile(arcS, rv.runKey, _CD_RP).gradeY + boreR)
            const csR = bored ? this._boreNotchCS(rv.runKey, 1, arcS, lat, rawAmp)
                : this._carveCrossSection(lat, arcS, rv.runKey, 1, rawAmp, wx, wz)
            if (!csR) continue
            const m = rv.m ?? 1                                      // BUG-130: faded in where it is gained/lost
            const wR = csR.blendW * m
            const f = tieIn > 0 ? fade + tieIn * _rivalSmooth(1 - (Math.abs(lat) - latDist) / RIVAL_TIE_M) : fade
            const dR = dB + (csR.blendW * (csR.gradeY - rawAmp) - dB) * f * m
            if (dR > fill) fill = dR
            if (dR < cut) cut = dR
            if (wR > w) w = wR
        }
        if (!(w > 1e-4)) return null
        return { blendW: w, gradeY: rawAmp + (fill + cut) / w }
    }

    // BUG-343: the graded face inside a bend (BEND_FILL_R), laid over the runs' + the connector's carve `cs`. nr, co: the
    // resolve and the connector there (either may be null); latDist: the point's lateral on nr. Shared by _sampleCarve and
    // the terrain mesh (_buildCarveTable): mesh == collision.
    _bendFill(cs, nr, co, latDist, wx, wz) {
        const discs = this._bendDiscsAt(wx, wz)
        if (!discs) return cs
        const lat = Math.min(co ? co.lat : Infinity, nr?.endRadial !== undefined ? Math.hypot(wx - nr.point.x, wz - nr.point.z) : latDist)
        const edge = lat - this._params.roadHalfWidth - this._params.roadShoulderWidth
        if (!(edge > 0)) return cs
        let w = cs ? cs.blendW : 0, y = cs ? w * cs.gradeY : 0, hit = false   // both blend linearly: h = raw + (y − w · raw)
        for (const q of discs) {
            const dx = wx - q.x, dz = wz - q.z, rho = Math.hypot(dx, dz) / q.r
            if (rho >= 1 || !(q.ring === undefined ? this._bendRing(q) : q.ring)) continue
            // Mean-value weights (Floater): station i weighs (tan(a/2) + tan(b/2)) / distance, a and b the angles its two sides
            // of the outline span as seen from here. Summed side by side: each side gives its tan(angle/2) to both its ends.
            const o = q.ring, n = o.length
            let sum = 0, gw = 0, gy = 0, ax = o[n - 4] - dx, az = o[n - 3] - dz, la = Math.hypot(ax, az) + 1e-9
            for (let i = 0, j = n - 4; i < n; j = i, i += 4) {
                const bx = o[i] - dx, bz = o[i + 1] - dz, lb = Math.hypot(bx, bz) + 1e-9
                const t = (la * lb - ax * bx - az * bz) / (ax * bz - az * bx || 1e-12), pa = t / la, pb = t / lb
                sum += pa + pb; gw += pa * o[j + 2] + pb * o[i + 2]; gy += pa * o[j + 3] + pb * o[i + 3]
                ax = bx; az = bz; la = lb
            }
            const m = _rivalSmooth((1 - rho) / (1 - BEND_FILL_CORE)) * _rivalSmooth(edge / BEND_FILL_EDGE)
            w += (gw / sum - w) * m; y += (gy / sum - y) * m; hit = true
        }
        if (!hit) return cs
        return w > 1e-4 ? { blendW: w, gradeY: y / w } : null
    }

    // BUG-343: the bend circles that can hold (wx, wz), from an index over the network's arcs (one build per network revision).
    // Sorted by position, not by run order: where two circles overlap their order shows, and it must not follow the window.
    _bendDiscsAt(wx, wz) {
        if (this._bendDiscs?.rev !== this._networkRev) {
            const map = new Map(), all = [], footHW = this._resolveFootHW()
            for (const [key, e] of this._network) (e.centerline?.primitives ?? []).forEach((p, n) => {
                const k = p.kappa, R = 1 / Math.abs(k), r = Math.min(BEND_FILL_R * R, footHW - R)   // a larger one would reach past the resolver's footprint
                if (!k || r < 1) return
                const q = { x: p.x0 - Math.sin(p.theta0) / k, z: p.z0 + Math.cos(p.theta0) / k, r, ring: undefined, key, s: e.centerline.starts[n] + p.length / 2 }
                all.push(q)
                for (let i = Math.floor((q.x - r) / RESOLVE_CELL); i <= Math.floor((q.x + r) / RESOLVE_CELL); i++)
                    for (let j = Math.floor((q.z - r) / RESOLVE_CELL); j <= Math.floor((q.z + r) / RESOLVE_CELL); j++) {
                        const t = _tileKey(i, j), l = map.get(t)
                        if (l) l.push(q); else map.set(t, [q])
                    }
            })
            for (const l of map.values()) l.sort((a, b) => a.x - b.x || a.z - b.z || a.r - b.r)
            this._bendDiscs = { rev: this._networkRev, map, all }
        }
        return this._bendDiscs.map.get(_tileKey(Math.floor(wx / RESOLVE_CELL), Math.floor(wz / RESOLVE_CELL)))
    }

    _inBendCircle(wx, wz) {
        for (const q of this._bendDiscsAt(wx, wz) ?? []) if ((wx - q.x) ** 2 + (wz - q.z) ** 2 < q.r * q.r) return true
        return false
    }

    // The outline the face spans: the carve before the fill at BEND_FILL_N stations round circle q, built on the first sample
    // inside it: [x, z from the center, blendW, blendW · gradeY] each. A station that lands on a road is walked in to its
    // shoulder's edge, the line the face has to meet: read out on the deck, the face came to the low arm's shoulder 1.5 m
    // too high and fell the rest at 47° (seed 11 (238, -283)). Null (no fill) where a bore's tube is in it: the hill over it is no bank.
    _bendRing(q) {
        const ring = new Float64Array(4 * BEND_FILL_N), patch = this._patch, shoulder = this._params.roadHalfWidth + this._params.roadShoulderWidth
        this._patch = undefined   // the circle is every caller's: it must not read one wheel's context
        q.ring = ring
        for (let i = 0; i < BEND_FILL_N && q.ring; i++) {
            const c = Math.cos(2 * Math.PI * i / BEND_FILL_N), s = Math.sin(2 * Math.PI * i / BEND_FILL_N), o = 4 * i
            for (let d = q.r, n = 0; ; n++) {
                const x = q.x + c * d, z = q.z + s * d, nr = this._resolveRoadSurface(x, z), raw = this._rawH(x, z), co = this._connectorCarve(x, z, raw)
                let cs = null, lat = co ? co.lat : Infinity
                if (nr) {
                    const dx = x - nr.point.x, dz = z - nr.point.z, arc = nr.arcS + dx * nr.tangent.x + dz * nr.tangent.z, v = dx * nr.tangent.z - dz * nr.tangent.x
                    const bore = this.boreSpanAt(nr.runKey, arc)
                    if (bore && Math.abs(v) < this._params.tunnelBoreRadius + BORE_MOUND_M) { q.ring = null; break }   // the face would cut the tube's cover: none here
                    lat = Math.min(lat, nr.endRadial !== undefined ? Math.hypot(dx, dz) : Math.abs(v))
                    if (!bore) cs = this._carveCrossSectionBlended(nr, v, arc, raw, undefined, x, z)   // beside a bore, clear of the tube: the hill as it lies
                }
                const over = shoulder - lat
                if (over > 0.01 && n < 6 && d > 0.2 * q.r) { d = Math.max(0.2 * q.r, d - over); continue }
                if (co) cs = this._withConnector(cs, co)
                ring[o] = c * d; ring[o + 1] = s * d
                if (cs) { ring[o + 2] = cs.blendW; ring[o + 3] = cs.blendW * cs.gradeY }
                break
            }
        }
        this._patch = patch
        return q.ring
    }

    // ── Longitudinal grade: there is NO smoother (FEAT-68) ────────────────────────
    // _v2GradePts solves the exact profile (priced == built) onto the canonical run polyline that
    // BOTH consumers read (physics via _buildRunProfile.gradeY, ribbon via _buildRoadTile slicing).
    // Smoothing that solved profile after the fact would break priced == built. Crest SHAPE is the
    // solver's business, not a post-pass's: FEAT-81 keys the crest rate to par corner speed, which
    // OVERRULED the older "crest airtime is a feature" reading — so a "too jumpy / too flat"
    // complaint belongs in that rule, never in a smoother bolted on here.
    // The D-06 per-spline design-grade smoother is DELETED (FEAT-68 close,
    // 2026-09-22): _smoothDesignGrade, sampleDesignGradeAt, invalidateDesignGradeCache, the
    // _designGradeCache WeakMap, setRawHeightSampler and the designGradeWindow knob had no caller
    // left in src/ — the last one went with _gradeEdgeInPlace. Do not reintroduce a smoother here.

    /**
     * Invalidate the per-run profile caches (runProfile/camberProfile/adjacency/junction), which
     * bake camber (camberMaxAngleDeg/camberKneeRadiusM/roadCamberRate) into camberRad. These key off
     * _networkRev, which normally bumps only on a re-route or real re-stream — NOT on a surface-param
     * slider change. So bumping
     * it here (without touching _generation — topology is unchanged) forces the next profile query
     * to lazily rebuild camber against the new params. Without this the Camber Strength / Camber Rate
     * sliders recompute carve tables + clear ribbon tiles but re-read the OLD cached camber → no-op.
     * The R4 frozen-delete set is a product of the BUILD, not a cache: its stamp rides across the
     * bump, or _graphDegreeOf reads raw degrees (phantom pads / leaf caps) until the next rebuild.
     */
    invalidateProfileCaches() {
        const keepFrozen = this._v2DelFrozen?.rev === this._networkRev
        this._networkRev++
        if (keepFrozen) this._v2DelFrozen.rev = this._networkRev
    }

    // ── P4: Run-adjacency index (plan 09-29) ─────────────────────────────────────
    /**
     * Return the canonical run key whose LAST point XZ-matches THIS run's first point
     * (within XZ_ADJACENCY_EPS). Used by _buildCamberProfile / _buildRunProfile to seed
     * the start camber from the predecessor run's end camber instead of forcing 0 (BUG-10).
     *
     * Built once per network revision into `this._runAdjacencyCache`:
     *   { rev: number (_networkRev), map: Map<runKey → predecessorRunKey> }
     *
     * Algorithm: for each network run, record its last-point XZ in a spatial hash
     * (keyed by rounded meter). A second pass looks up each run's first-point. O(R)
     * where R = number of runs in the current network window — negligible vs profile build.
     *
     * Cycle-safe: we only return the predecessor KEY; the caller decides how to read the
     * camber value (from an already-cached profile or from raw curvature) — no recursion here.
     *
     * @param {string} runKey — canonical run key to look up
     * @returns {string|null} predecessor runKey, or null if none found
     */
    _predecessorRunKey(runKey) {
        if (!this._network) return null

        const currentRev = this._networkRev
        // Rebuild adjacency index when the network content changes (rev bump) or not yet built.
        if (!this._runAdjacencyCache || this._runAdjacencyCache.rev !== currentRev) {
            // Spatial hash: "<rx>,<rz>" → runKey  (endpoint → runKey whose END is there)
            const XZ_EPS = 2.0   // meters — shared boundary nodes are exact duplicates; use generous eps
            const hash = new Map()
            const hashKey = (x, z) => `${Math.round(x / XZ_EPS)},${Math.round(z / XZ_EPS)}`

            for (const [rk, entry] of this._network) {
                const pts = entry.points
                if (!pts || pts.length < 2) continue
                const last = pts[pts.length - 1]
                hash.set(hashKey(last.x, last.z), rk)
            }

            // Now build map from runKey → predecessor (the run whose end matches this run's start).
            const adjMap = new Map()
            for (const [rk, entry] of this._network) {
                const pts = entry.points
                if (!pts || pts.length < 2) continue
                const first = pts[0]
                const predKey = hash.get(hashKey(first.x, first.z))
                // Guard: a run must not be its own predecessor (shouldn't happen but be safe).
                if (predKey && predKey !== rk) {
                    adjMap.set(rk, predKey)
                }
            }

            this._runAdjacencyCache = { rev: currentRev, map: adjMap }
        }

        return this._runAdjacencyCache.map.get(runKey) ?? null
    }

    /**
     * Return the start-camber seed (radians) for the given run.
     * Used by _buildCamberProfile / _buildRunProfile to replace the forced rawCamber[0]=0.
     *
     * Lookup order (cycle-safe — no recursive call to _buildCamberProfile):
     *   1. Find predecessor run via _predecessorRunKey.
     *   2. If predecessor profile is already in _camberProfileCache (current _networkRev):
     *      use its last camberRad value (stitched, slew-limited end camber).
     *   3. Else: compute predecessor's end camber from raw curvature only — walk the
     *      predecessor points, build rawCamber[], forward-march slew from 0 — and return
     *      the last value. No seeding of the predecessor (avoids deeper recursion).
     *   4. If no predecessor: return 0 (genuine run start, no boundary context).
     *
     * @param {string} runKey
     * @returns {number} start camber in radians
     */
    _runStartCamber(runKey) {
        const predKey = this._predecessorRunKey(runKey)
        return predKey ? this._runEndCamber(predKey) : 0
    }

    /**
     * Deterministic, ORDER-INDEPENDENT slew-limited END camber of a run, seeded by its predecessor
     * chain. Memoized per network revision.
     *
     * Why this exists (Road Overhaul): with per-connection runs every macro-anchor is a run boundary,
     * so camber is stitched across a chain of predecessors (_predecessorRunKey). The previous
     * _runStartCamber read the predecessor's end from the camber-profile CACHE when present and
     * otherwise recomputed it UNSEEDED — so the seed (hence the whole downstream profile) depended on
     * cache-fill order, i.e. on streaming history. That is exactly the restream-variance the gate
     * catches. This recursion is a pure function of the band's run set: it walks the predecessor chain
     * to the band frontier (predecessor absent → seed 0) and forward-marches each run's raw camber,
     * so the value is identical regardless of which run was queried first. In graph mode run CYCLES
     * exist: only the depth-16 cap and the tentative memo below bound them, so on a cycle the result
     * depends on query order — numerically benign, since the slew march converges.
     *
     * @param {string} runKey
     * @param {number} [depth=0]
     * @returns {number} slew-limited end camber (radians)
     */
    _runEndCamber(runKey, depth = 0) {
        if (!this._runEndCamberCache || this._runEndCamberCache.rev !== this._networkRev) {
            this._runEndCamberCache = { rev: this._networkRev, map: new Map() }
        }
        const memo = this._runEndCamberCache.map
        const hit = memo.get(runKey)
        if (hit !== undefined) return hit

        const entry = this._network?.get(runKey)
        if (!entry || !entry.points || entry.points.length < 2) { memo.set(runKey, 0); return 0 }

        // Seed from the predecessor's stitched end camber (bounded recursion up the row chain).
        const predKey = depth < 16 ? this._predecessorRunKey(runKey) : null
        const seed = predKey ? this._runEndCamber(predKey, depth + 1) : 0
        memo.set(runKey, seed)   // tentative cycle-guard; overwritten with the true end below

        // BUG-19 FIX: march via the SHARED canonical camber routine — the SAME arc-length-windowed
        // curvature _buildCamberProfile uses — so the end value this returns is byte-identical to the
        // predecessor profile's real end. Previously this used a per-adjacent-point finite difference
        // while _buildCamberProfile used the arc-window (the BUG-12 camber fix), so the seed handed to
        // the next run didn't match the predecessor's actual end → banking stepped at every run
        // boundary (the camber discontinuity). One routine = they can't desync again.
        const { camberRad } = this._computeCamberArrays(entry.points, entry.arcOrigin, seed)
        const end = camberRad[camberRad.length - 1]
        memo.set(runKey, end)
        return end
    }

    // ── D2: One slew-limited camber profile per canonical run (plan 09-21) ───────
    /**
     * BUG-19: the SINGLE canonical camber computation for a run's centerline points. Arc-length-WINDOWED
     * curvature (camberArcWindow m — spacing-invariant, the BUG-12 camber fix) → camberFromCurvature
     * (saturating superelevation) → forward slew-rate march from `seed`. Shared by _buildCamberProfile
     * (the profile the carve/ribbon read) AND
     * _runEndCamber (the cross-run seed source) so the two can NEVER desync. They HAD desynced —
     * _runEndCamber used a per-adjacent-point finite difference while _buildCamberProfile used the
     * window — so the seed handed to each run didn't match the predecessor's real end camber and banking
     * stepped at every continuing run boundary (BUG-19, a regression of BUG-10).
     *
     * @param {THREE.Vector3[]} pts — run centerline points (≥ 2)
     * @param {number} arcOrigin — owner arc origin; arcPos[0] = -arcOrigin (D-16 frame, matches slicer)
     * @param {number} seed — camber (rad) at sample 0 (predecessor end, or 0 for a free run start)
     * @returns {{ arcPos: number[], camberRad: number[] }}
     */
    _computeCamberArrays(pts, arcOrigin, seed) {
        const N = pts.length
        const p = this._params || {}
        const maxCamberRad    = p.camberMaxAngleDeg * (Math.PI / 180)   // asymptotic max bank
        const kHalf           = 1 / p.camberKneeRadiusM                 // half-bank curvature
        const slewRateRadPerM = p.roadCamberRate * (Math.PI / 180)
        const windowM         = p.camberArcWindow        // m — arc-length curvature window

        // Arc-position LUT (D-16 Phase 2: owner-origined so arcS indexes the slicer's frame).
        const arcPos = new Array(N)
        arcPos[0] = -(arcOrigin ?? 0)
        for (let i = 1; i < N; i++) {
            const dx = pts[i].x - pts[i - 1].x, dz = pts[i].z - pts[i - 1].z
            arcPos[i] = arcPos[i - 1] + Math.sqrt(dx * dx + dz * dz)
        }
        const totalArc = arcPos[N - 1], arc0 = arcPos[0]

        // Polyline tangent at arc-length s (binary search) — spacing-invariant curvature over windowM.
        const tangentAtArcS = (s) => {
            s = Math.max(arc0, Math.min(totalArc, s))
            const lo = _bracket(arcPos, s), hi = lo + 1
            const span = arcPos[hi] - arcPos[lo]
            if (span < 1e-9) {
                for (let k = lo; k < N - 1; k++) {
                    const dx = pts[k + 1].x - pts[k].x, dz = pts[k + 1].z - pts[k].z
                    const len = Math.sqrt(dx * dx + dz * dz)
                    if (len > 1e-9) return { tx: dx / len, tz: dz / len }
                }
                return { tx: 1, tz: 0 }
            }
            const dx = pts[hi].x - pts[lo].x, dz = pts[hi].z - pts[lo].z
            const len = Math.sqrt(dx * dx + dz * dz) || 1e-9
            return { tx: dx / len, tz: dz / len }
        }

        // Windowed curvature → saturating camber → forward slew-rate march, seeded at sample 0.
        const camberRad = new Array(N)
        camberRad[0] = seed
        let prev = seed
        for (let i = 1; i < N; i++) {
            const s = arcPos[i]
            const sA = Math.max(arc0, s - windowM / 2)
            const sB = Math.min(totalArc, s + windowM / 2)
            const tA = tangentAtArcS(sA), tB = tangentAtArcS(sB)
            const kappa = signedCurvature(tA.tx, tA.tz, tB.tx, tB.tz, sB - sA)
            const raw = camberFromCurvature(kappa, maxCamberRad, kHalf)
            const maxDelta = slewRateRadPerM * (arcPos[i] - arcPos[i - 1])
            const delta = raw - prev
            if      (delta >  maxDelta) prev = prev + maxDelta
            else if (delta < -maxDelta) prev = prev - maxDelta
            else                        prev = raw
            camberRad[i] = prev
        }

        // BUG-277 (DEC-590): round the corners of the bank's slew. The march above is a rate clamp, so the
        // bank's slope jumps where the 1.5 °/m limit starts or stops binding: a grade break of l·r on a wheel
        // track l m off the center line (16.8 cm under an 8 m straightedge for the in-lane outer wheel).
        // Rule: each stored bank becomes the mean of the marched bank (piecewise-linear between points,
        // integrated exactly) over a centered camberRoundM (16 m) window. Each corner becomes a parabola 16 m
        // long; the peak rate stays ≤ roadCamberRate and a held bank ≥ 16 m long keeps its value. The window
        // shrinks symmetrically within camberRoundM/2 of a run's ends, so camberRad[0] stays the seed and the
        // end stays the march's end: _runEndCamber's seed chain (BUG-19) is unchanged. This rounds the
        // CROSS-SLOPE's along-road profile only; it is NOT a longitudinal grade smoother (DEC-065 stands).
        // Junction / crossing / story-cut eases apply after this, in _buildCamberProfile.
        const halfRound = (p.camberRoundM ?? 0) / 2
        if (halfRound > 0 && N > 2) {
            const cum = new Float64Array(N)   // ∫ bank ds from arc0 to arcPos[i]
            for (let i = 1; i < N; i++) cum[i] = cum[i - 1] + 0.5 * (camberRad[i - 1] + camberRad[i]) * (arcPos[i] - arcPos[i - 1])
            const intTo = (s) => {
                const lo = _bracket(arcPos, s), hi = lo + 1
                const len = arcPos[hi] - arcPos[lo], u = s - arcPos[lo]
                if (len < 1e-9) return cum[lo]
                return cum[lo] + u * (camberRad[lo] + 0.5 * (camberRad[hi] - camberRad[lo]) * u / len)
            }
            const rounded = camberRad.slice()
            for (let i = 1; i < N - 1; i++) {
                const s = arcPos[i], w = Math.min(halfRound, s - arc0, totalArc - s)
                if (w > 1e-6) rounded[i] = (intTo(s + w) - intTo(s - w)) / (2 * w)
            }
            return { arcPos, camberRad: rounded }
        }
        return { arcPos, camberRad }
    }

    // ── FEAT-10/13 junction surface: flatten grade + camber at graph junction nodes ─────────────
    // A graph node where ≥2 edges meet is a real intersection. Each run is graded/banked independently,
    // so the runs arrive at different Ys / banking there → an invisible collision step (road-smoothness)
    // + a banking jolt. Near such a node we ease this run's camber → 0 and its grade → nodeY (the mean
    // incident road grade, _graphJunctionGradeY) so ALL edges AGREE at the node — one flat, continuous,
    // navigable pad. Canonical (pure fn of the incidence map) → window-invariant.

    // Per-run endpoint junction info: the two endpoint node ids come from netEntry.cellA/cellB (FEAT-13 —
    // no runKey parsing). nodeY = the shared junction Y both runs ease toward — the AVERAGE incident road
    // grade (not terrain). FEAT-19: each endpoint also carries `slopeAway` (dGradeY per meter moving AWAY
    // from the node along THIS run) so the blend eases toward a grade LINE (nodeY + slopeAway·d), keeping
    // the through road's slope/inclination through the node instead of collapsing it to a level pad.
    _runEndpointJunctions(runKey) {
        const NONE = { is: false, y: 0, flatCamber: false, slopeAway: 0 }
        const ANCHOR = { ...NONE, anchor: true }
        const e = this._network?.get(runKey)
        if (!e || !e.cellA || !e.cellB || !e.points || e.points.length < 2) return { jStart: NONE, jEnd: NONE }
        // `is` = needs grade reconciliation (ease toward the shared mean for C0); `flatCamber` = also kill
        // camber + read as a full intersection. Degree ≥ 2 joins reconcile grade (per-edge grading leaves a
        // small step otherwise), but only degree ≥ 3 are true junctions that flatten camber — a degree-2
        // pass-through keeps its banking/flow. (id = a blue-noise site id [cmx,cmz,k].)
        // `thisStrand` = this run's away-from-node tangent at the endpoint; slopeAway projects the node's
        // dominant grade VECTOR onto it (FEAT-19) — the through axis's slope, carried into this run.
        const nodeInfo = (id, thisStrand, isStart) => {
            // FEAT-76: at a promoted T the through road needs NO reconciliation — the two halves are
            // slices of one polyline and already agree at P to the last bit, and easing them toward
            // a line would be the one thing this ticket forbids (moving the trunk). The side road
            // does reconcile, onto the pad plane, which here IS the trunk's own surface: it leaves P
            // at the trunk's deck and on the trunk's slope, then recovers its own profile over
            // roadJunctionBlendLength. That is the whole departure treatment — a T needs no hold.
            // BUG-90: an ORPHANED promoted T — its side road gone, graph degree 2 — is no T: with < 3
            // strands _v2PromotedRole is null, so both legs read as ANCHORs and got NO junction blend at
            // all, each keeping its own solved line straight through the kink. On a through grade the
            // fillet's inside line then crossed G·(a+b) of leg disagreement in ~3 m (seed 7 −1423,558:
            // a 114° hairpin on 10–17 %, 1.67 m — the census's worst connector). It is a deg-2 pass-
            // through, so it falls through to that treatment. Degree is graph topology (window-invariant).
            if (_isPromotedId(id) && this._graphDegreeOf(id) !== 2) {
                const prom = this._promoted?.get(this._proto.graph.key(id))
                if (!prom) return NONE
                // A THROUGH end is an ANCHOR: the far end's blend must not reach it, or the two trunk
                // halves leave P on different grades (seed 7 (-1494,1168): a 35 m piece bent from its
                // own 19 % to 40 % at P by the far node's hold + recovery — a 1.6 g crest straight on).
                if (this._v2PromotedRole(id, runKey) !== 'side') return ANCHOR
                return { is: true, flatCamber: true, y: prom.pos.y,
                         slopeAway: thisStrand ? prom.gx * thisStrand.wx + prom.gz * thisStrand.wz : 0,
                         plane: { cx: prom.pos.x, cz: prom.pos.z, y0: prom.pos.y, gx: prom.gx, gz: prom.gz },
                         surface: this._promotedTrunkSurface(id),
                         hold: this._junctionHoldReach(runKey, e, isStart, id, JN_HOLD_MAX_SURFACE) }
            }
            const d = this._graphDegreeOf(id)
            const is = d >= 2
            let flatCamber = d >= 3
            // QUAL-21 follow-up (2026-07-25): an admitted deg-2 ELBOW — kink beyond the old 120°
            // fillet ceiling, where the connector takes the PAD-LADDER fallback instead of a swept
            // fillet — must ALSO kill camber: the fillet used to carry banking across the bend, but
            // a flat pad meeting two ribbons banked ±15° the opposite way is a full camber flip at
            // the rim (user captures 1784910746309/1784910841316, cost-pruned valley confluences).
            // BUG-90 lowered that line to DEG2_PLANE_KINK (60°): the fillet's inside line crosses
            // both legs' cross-sections, and on a through grade they disagree by G·(a+b) there — a
            // crest or sag packed into the ~3 m leg handover. One shared plane makes them agree, as
            // at a ≥3-way node. Gentler kinks keep their banking — the fillet arc sweeps it — except
            // a leg whose HIGH edge faces the kink's inside (`inside`, see _applyJunctionBlend).
            // Pure fn of the registered endpoint tangents (window-invariant).
            // vNode2: the design speed THROUGH this node, squared, for the FEAT-82 recovery curve.
            // A ≥3-way node is a corner priced at PAR_REF.junctionRadius. A degree-2 pass-through is
            // priced the way par.js prices it (owner capture 1791793263302, 2026-10-12): the
            // effective radius grows as the kink closes and a kink inside junctionDeadband is no
            // corner at all — nobody brakes for a graph node they cannot see, so the sag past its
            // hold must fit the speed the run allows, not an 18 m corner's.
            let vNode2 = PAR_REF.mu * PAR_REF.g * PAR_REF.junctionRadius
            let inside = null   // BUG-90: a gentle deg-2 kink's inside direction (see _applyJunctionBlend)
            let join = null     // BUG-230/275: a gentle deg-2 join's other leg, bare or connector (see _applyJunctionBlend's bank mean)
            let curve = null    // BUG-236: a CONNECTOR bend's other leg — the two runs meet on one vertical curve (_applyJunctionBlend)
            let bend = null     // BUG-236: a SHARP connector bend's strands — its plane is fitted to the two runs (_deg2BendPlane)
            if (d === 2) {
                const strands = this._graphNodeStrands(id)
                if (strands && strands.length === 2) {
                    const dot = strands[0].wx * strands[1].wx + strands[0].wz * strands[1].wz
                    const kink = Math.PI - Math.acos(Math.max(-1, Math.min(1, dot)))
                    // BUG-230: _detectNodeJunctions builds a connector only above roadJunctionKinkDeg, on the same
                    // first-chord kink. BUG-90's bank run-off is for that connector's inside apex; at a BARE join (no
                    // connector) it ran ONE leg's bank off while the other kept it — a 0.27 m step at the edge.
                    const kinkMin = this._params.roadJunctionKinkDeg * Math.PI / 180
                    // the other leg at this node (BUG-230's bank mean at a bare join; BUG-236's shared run-off at a connector)
                    const oth = strands[0].key === runKey ? strands[1] : strands[0], oe = this._network.get(oth.key)
                    const other = oe && oth.key !== runKey ? { key: oth.key, isStart: this._proto.graph.key(oe.cellA) === this._proto.graph.key(id) } : null
                    if (kink >= DEG2_PLANE_KINK) flatCamber = true
                    else {
                        if (kinkMin > 0 && kink > kinkMin) inside = { x: strands[0].wx + strands[1].wx, z: strands[0].wz + strands[1].wz, other }
                        // BUG-275: a gentle CONNECTOR bend takes the bank mean too: where both legs END (or both start) at the
                        // node the camber chain links neither, so each kept its own bank (8.02° meeting 9.17°: a 10 cm bump).
                        // A crest-side node still runs both off first (BUG-236 option 1, DEC-461): joinCam yields to flatS/E.
                        join = other
                    }
                    // BUG-236: a GENTLE connector bend joins its two runs on one vertical curve; a sharp one (≥ DEG2_PLANE_KINK)
                    // keeps its legs on one shared plane while their pavements overlap (_deg2BendPlane).
                    if (kinkMin > 0 && kink > kinkMin && other) { if (kink < DEG2_PLANE_KINK) curve = other; else bend = { strands, other } }
                    const rEff = kink > PAR_REF.junctionDeadband ? PAR_REF.junctionRadius / Math.min(1, kink / (Math.PI / 2)) : Infinity
                    vNode2 = Math.min(PAR_REF.vMax * PAR_REF.vMax, PAR_REF.mu * PAR_REF.g * rEff)
                }
            }
            let y = this._graphJunctionGradeY(id)
            let slopeAway = 0
            // QUAL-13: a true ≥3-way junction eases onto its sloped PAD PLANE — y = plane at the
            // node, slopeAway = plane grade along this strand — so every leg lands tangent to ONE
            // shared tilted plaza. Degree-2 pass-throughs keep the FEAT-19 through-axis line.
            // BUG-236: a gentle connector bend has no plane (its legs meet on the vertical curve); a sharp one rides the plane
            // fitted to its two runs, not the plaza plane a ≥3-way node fits.
            const plane = bend ? this._deg2BendPlane(id, bend.strands, runKey, bend.other) : flatCamber ? this._junctionPadPlane(id) : null
            if (plane && thisStrand) {
                y = plane.y0
                slopeAway = plane.gx * thisStrand.wx + plane.gz * thisStrand.wz
            } else if (is && thisStrand) {
                const strands = this._graphNodeStrands(id)
                if (strands) { const G = this._junctionGradeVector(strands); slopeAway = G.gx * thisStrand.wx + G.gz * thisStrand.wz }
            }
            // The plane is handed on so the hold can evaluate it AT each sample's XZ: two legs held on
            // one plane then agree wherever their ribbons overlap, which a per-leg grade LINE (arc
            // distance × slope along the leg's own departure) only approximates on a curving leg.
            // part (BUG-200): where this leg's pavement really parts from every sibling's, past the plane's hold cap — the
            // design-maximum recovery may not climb out of pavement a sibling still shares. Lazy: only that recovery reads it.
            return { is, flatCamber, y, slopeAway, plane: plane || null, vNode2, inside, join, curve, hold: is ? this._junctionHoldReach(runKey, e, isStart, id, JN_HOLD_MAX_PLANE) : 0,
                     part: is ? () => this._junctionHoldReach(runKey, e, isStart, id, JN_HOLD_MAX_SURFACE) : null }
        }
        return { jStart: nodeInfo(e.cellA, this._strandAtEnd(e.points, true), true), jEnd: nodeInfo(e.cellB, this._strandAtEnd(e.points, false), false) }
    }

    /**
     * The THROUGH ROAD'S BUILT SURFACE at a promoted T, as a height field over XZ — what the side
     * road is held to. A plane through P with the trunk's grade was measured insufficient: the
     * trunk is BANKED there (its own camber, untouched by the promotion — the through legs get no
     * blend at all), and a side road banked to the grade plane alone still met the trunk's edge
     * 0.4–2.5 m off across the overlap (junction-stitch's last twelve rows, 2026-09-07, every one
     * at a T with the trunk cambered 5–15°). So sample the trunk itself: project onto the nearer
     * through piece, take its shipped deck plus its camber tilt at that lateral — the same
     * arithmetic the ribbon sweep and _carveDirtY use — and the two ribbons share one surface
     * wherever they share ground. Reads the through pieces' profiles, which never read the side's
     * (nodeInfo returns NONE for a through leg), so there is no cycle. null when the roles are not
     * known yet (fewer than three legs registered at P).
     */
    _promotedTrunkSurface(id) {
        const strands = this._graphNodeStrands(id)
        const through = strands.filter((st) => this._v2PromotedRole(id, st.key) === 'through')
                               .map((st) => ({ key: st.key, e: this._network.get(st.key) }))
                               .filter(({ e }) => e && e.points && e.polyCum)
        if (through.length < 2) return null
        const g = this._proto.graph, nk = g.key(id)
        const HW = this._params.roadHalfWidth, crownH = this._params.crownHeight
        const R = this._params.roadJunctionCarveRadius
        return (x, z) => {
            let best = null, bestE = null, key
            for (const t of through) {
                const h = _nearestOnPolyXZ(x, z, t.e.points, t.e.polyCum)
                if (h && (!best || h.d < best.d)) { best = h; bestE = t.e; key = t.key }
            }
            if (!best) return null
            const arc = best.cum - (bestE.arcOrigin ?? 0)
            const lat = (x - best.fx) * best.tz - (z - best.fz) * best.tx
            // The trunk's deck AS BUILT: crown + camber eased to flat toward P exactly as _carveDirtY
            // does it (_junctionCarve's frac = 1 − along/R), not profile + raw banking. Extrapolating
            // the raw bank 11 m sideways held the side road 0.5–0.8 m off the trunk's real (flattened)
            // edge at banked Ts (seed 3 (-34,1524)); the old inter-leg blend smeared that into a dip.
            // Inlined rather than calling _carveDirtY: _junctionCarve builds the node rings, which
            // read run profiles — this one among them.
            const along = g.key(bestE.cellA) === nk ? arc : bestE.polyCum[bestE.polyCum.length - 1] - arc
            const k = R > 0 ? Math.min(1, along / R) : 1
            return this.runProfile(arc, key).gradeY
                + k * (crownProfile(lat, HW, crownH) + lat * Math.sin(this.camberProfile(arc, key)))
        }
    }

    /**
     * THE DECK HOLD REACH — how far out from node `id` this run's pavement still overlaps a sibling
     * leg's pavement (owner ruling 2026-09-07). Walk this run's own polyline out from the node and
     * find the LAST sample within `maxReach` at which any other run incident to the node passes
     * closer than one road width plus JN_HOLD_MARGIN, center to center. Up to that arc the two
     * ribbons share ground and the junction plane owns both; past it they are two roads.
     *
     * 0 when no sibling comes that close (an open crossroads), which leaves the blend exactly as it
     * was. Pure function of the registered polylines incident to the node — window-invariant over
     * the domain where the node's runs are streamed, like everything else the node blend reads.
     * Cheap: a few dozen point-to-polyline lookups per run end, once per profile build.
     */
    _junctionHoldReach(runKey, e, atStart, id, maxReach) {
        const g = this._proto.graph
        if (!g) return 0
        const nk = g.key(id)
        const inc = this._proto.nodeInc.get(nk)
        if (!inc || inc.length < 2) return 0
        const HW = this._params.roadHalfWidth
        const reach = maxReach + 2 * HW + JN_HOLD_MARGIN
        const sibs = []
        for (const k of inc) {
            if (k === runKey) continue
            const s = this._network.get(k)
            if (!s || !s.points || s.points.length < 2 || !s.polyCum) continue
            const L = s.polyCum[s.polyCum.length - 1]
            const sAtStart = g.key(s.cellA) === nk
            sibs.push({ pts: s.points, cum: s.polyCum, lo: sAtStart ? 0 : Math.max(0, L - reach), hi: sAtStart ? Math.min(L, reach) : L, twin: this._sameEnds(e, s) })
        }
        return this._legPartingReach(e, atStart, sibs, maxReach)
    }

    /**
     * The parting walk itself: along run `e` from its `atStart` end, the LAST arc within `maxReach`
     * at which any of `sibs` (registered polylines, each with the arc window to search) passes
     * closer than one road width plus JN_HOLD_MARGIN, center to center. 0 if none ever does. Shared
     * by the deck hold (_junctionHoldReach, siblings from the graph incidence) and the pad's per-leg
     * cutback (_detectNodeJunctions, siblings from the endpoint cluster) so the pad ends exactly
     * where the profiles let go of the plane. Pure fn of its inputs.
     */
    _legPartingReach(e, atStart, sibs, maxReach) {
        if (!sibs.length) return 0
        const HW = this._params.roadHalfWidth
        const CLEAR = 2 * HW + JN_HOLD_MARGIN
        const pts = e.points, n = pts.length
        let hold = 0, arc = 0
        for (let i = 0; i < n; i++) {
            const idx = atStart ? i : n - 1 - i
            if (i > 0) {
                const q = pts[atStart ? idx - 1 : idx + 1]
                arc += Math.hypot(pts[idx].x - q.x, pts[idx].z - q.z)
                if (arc > maxReach) break
            }
            const p = pts[idx]
            for (const sb of sibs) {
                if (sb.parted) continue
                const h = _nearestOnPolyXZ(p.x, p.z, sb.pts, sb.cum, sb.lo, sb.hi)
                if (h && h.d < CLEAR) { hold = arc; break }
                // BUG-341: a twin (a second road between the same two nodes) meets this one again at its FAR node. That
                // overlap is the far junction's: counted here, a 64 m twin held one T's deck over its whole length and
                // stepped 8 m in the middle (seed 4242626296 (1699, −1729)). So a twin is done with at its first parting.
                if (sb.twin) sb.parted = true
            }
        }
        return hold
    }

    // BUG-341: do two registered runs join the same two graph nodes?
    _sameEnds(a, b) {
        const k = (id) => this._proto.graph.key(id), a0 = k(a.cellA), a1 = k(a.cellB), b0 = k(b.cellA), b1 = k(b.cellB)
        return (a0 === b0 && a1 === b1) || (a0 === b1 && a1 === b0)
    }

    // FEAT-19: one run END at a node → unit XZ tangent pointing AWAY from the node + the longitudinal grade
    // slope (dGradeY/m) moving away. isStart picks the start endpoint (cellA, points[0]) vs the end
    // (cellB, last point). Returns null for a degenerate zero-length terminal segment. Pure fn of points.
    _strandAtEnd(pts, isStart) {
        const N = pts.length
        const p0 = isStart ? pts[0] : pts[N - 1]          // the node endpoint
        const p1 = isStart ? pts[1] : pts[N - 2]          // the next interior point (away from node)
        const dx = p1.x - p0.x, dz = p1.z - p0.z
        const len = Math.hypot(dx, dz)
        if (len < 1e-6) return null
        return { wx: dx / len, wz: dz / len, mAway: (p1.y - p0.y) / len }
    }

    // FEAT-19: incident strands at a GRAPH node (away-tangent + away-slope per registered incident edge).
    /**
     * FEAT-76: at a promoted T, WHICH LEG IS THE THROUGH ROAD?
     *
     * Derived from the built tangents, never from a stored run key. The commit knows which runs it
     * made, but a later promotion can split one of them again (a trunk that carries two forks, a
     * side road that becomes someone else's trunk) and then a stored key names a run that no longer
     * exists — at which point the junction blend stops recognizing the departing leg and ships a
     * step at the node. The geometry cannot go stale: the two legs whose away-tangents are most
     * nearly anti-parallel ARE the through road, which is the same thing a driver sees.
     *
     * Returns 'through' | 'side' | null (not a promoted node, or not yet three legs).
     */
    _v2PromotedRole(id, runKey) {
        if (!_isPromotedId(id)) return null
        const nk = this._proto.graph.key(id)
        if (!this._promotedRoleMemo || this._promotedRoleMemo.rev !== this._networkRev)
            this._promotedRoleMemo = { rev: this._networkRev, map: new Map() }
        let roles = this._promotedRoleMemo.map.get(nk)
        if (!roles) {
            roles = new Map()
            const strands = this._graphNodeStrands(id)
            const pair = _throughPair(strands, this._promoted.get(nk)?.axis)
            if (pair) for (let i = 0; i < strands.length; i++) roles.set(strands[i].key, pair.includes(i) ? 'through' : 'side')
            this._promotedRoleMemo.map.set(nk, roles)
        }
        return roles.get(runKey) || null
    }

    _graphNodeStrands(id) {
        const g = this._proto.graph
        const inc = g ? this._proto.nodeInc.get(g.key(id)) : null
        if (!inc || !inc.length) return []
        const kid = g.key(id)
        const out = []
        for (const runKey of inc) {
            const e = this._network?.get(runKey)
            if (!e || !e.points || e.points.length < 2) continue
            const s = this._strandAtEnd(e.points, g.key(e.cellA) === kid)
            if (s) { s.key = runKey; out.push(s) }
        }
        return out
    }

    // FEAT-19: the dominant grade VECTOR at a junction node (world XZ, dGradeY per horizontal meter). The
    // node's THROUGH axis = the most anti-collinear pair of incident strands (a T-junction's crossbar
    // arms, or a degree-2 pass-through's two arms); the MEAN of that pair's away-gradient vectors is the
    // surface every strand is reconciled to. Projecting this vector onto each strand's tangent
    // (slopeAway) gives a grade LINE that keeps the through slope and lets the joining roads match it,
    // instead of easing everything to a flat scalar (the level-pad bug). Pure fn of the incident strands
    // → window-invariant over the domain where the node's edges are all streamed (same as the mean-Y).
    //
    // MEAN, not the steeper arm (owner capture 1791793263302, 2026-10-12). Two separately graded edges
    // meeting at a degree-2 node can disagree in grade — one arrived at −10 %, the other left at +15 %,
    // a legal sag between two solved decks that agree in height. "Steeper wins" told the gentler leg to
    // leave the node DESCENDING at 13 % against its own +10 % climb, so the deck hold drove it 2.4 m
    // under its solved line 8 m out and the recovery had to climb back at the grade cap: a 20 m
    // vertical-radius V that put 3.5 g through the front struts at 26 m/s. The mean is the C1 join —
    // each leg takes half the disagreement — and it is exactly what the ≥3-way pad plane's
    // least-squares fit returns for a collinear pair, so the two paths now agree. For a promoted T's
    // crossbar the two arms are halves of one polyline (mAway equal and opposite along opposite
    // tangents), so the mean IS the trunk's own slope: bit-identical to before there.
    _junctionGradeVector(strands) {
        if (!strands || strands.length < 2) return { gx: 0, gz: 0 }
        let bi = 0, bj = 1, minDot = Infinity
        for (let i = 0; i < strands.length; i++) {
            for (let j = i + 1; j < strands.length; j++) {
                const d = strands[i].wx * strands[j].wx + strands[i].wz * strands[j].wz
                if (d < minDot) { minDot = d; bi = i; bj = j }
            }
        }
        const a = strands[bi], b = strands[bj]
        return { gx: 0.5 * (a.mAway * a.wx + b.mAway * b.wx), gz: 0.5 * (a.mAway * a.wz + b.mAway * b.wz) }
    }

    // FEAT-13 v2 graph-mode junction Y: the AVERAGE endpoint grade-Y of every registered run incident to
    // this site (via the _assembleGraphEdges incidence map) — the mean ROAD height, so easing toward it
    // doesn't collapse the junction to the terrain valley floor even when all incident roads bridge the
    // valley on a fill (the ~10 m hump/dip regression). Falls back to the site terrain Y if no incident run.
    _graphJunctionGradeY(id) {
        const g = this._proto.graph
        const inc = g ? this._proto.nodeInc.get(g.key(id)) : null
        if (!inc || !inc.length) return this._siteAt(id).y
        let sum = 0, n = 0
        for (const runKey of inc) {
            const e = this._network?.get(runKey)
            if (!e || !e.points || e.points.length < 2) continue
            // endpoint matching this node: cellA → points[0], cellB → last
            if (g.key(e.cellA) === g.key(id)) { sum += e.points[0].y; n++ }
            else if (g.key(e.cellB) === g.key(id)) { sum += e.points[e.points.length - 1].y; n++ }
        }
        return n > 0 ? sum / n : this._siteAt(id).y
    }

    // ── QUAL-13: sloped junction pad plane ──────────────────────────────────────────────────
    /**
     * The pad PLANE for a ≥3-way graph junction: { cx, cz, y0, gx, gz } with
     * padY(x,z) = y0 + gx·(x−cx) + gz·(z−cz). Replaces the flat nodeY = mean(end Ys) disc that
     * dug huge uphill cut walls wherever a junction sits on a hillside (the pad held the DOWNHILL
     * mean while the uphill terrain towered over it).
     *
     * Grade vector: least-squares fit of the incident strands' arrival slopes — solve
     * min Σ (G·dir_i − mAway_i)² over the node's strands, so the pad tilts the way the roads
     * already climb (emergent from the graded network, not injected). Clamped to
     * roadJunctionPadMaxGrade so the plaza stays drivable. Collinear/degenerate strand sets fall
     * back to the FEAT-19 through-axis vector.
     *
     * Elevation: mean approach Y (the old nodeY), then biased toward the L1-best fit of the raw
     * coarse terrain over the pad disc (median of plane-residuals at a fixed ring pattern),
     * capped at ±roadJunctionPadTerrainBias. All Ys live in the pre-amplitude routed/points
     * space (network point Ys ARE _coarseH values — same field the router prices).
     *
     * Pure fn of the streamed incident runs + coarse noise + params → deterministic and
     * window-invariant over the domain where the node's edges are streamed (same guarantee as
     * _graphJunctionGradeY). Cached per node key, rev-guarded like the profile caches.
     * @param {Array} id — graph site id [cmx,cmz,k]
     * @returns {{cx:number,cz:number,y0:number,gx:number,gz:number}|null} null → caller keeps
     *   the flat/through-axis behavior
     */
    _junctionPadPlane(id) {
        const g = this._proto.graph
        if (!g) return null
        const key = g.key(id)
        if (!this._padPlaneCache) this._padPlaneCache = new Map()
        const hit = this._padPlaneCache.get(key)
        if (hit && hit.rev === this._networkRev) return hit.plane
        // Stale-rev entries are never served — drop them all on the first miss of a new rev, so the
        // map holds one network's nodes, not every node a session ever visited.
        if (this._padPlaneCacheRev !== this._networkRev) { this._padPlaneCache.clear(); this._padPlaneCacheRev = this._networkRev }
        const plane = this._computePadPlane(id)
        this._padPlaneCache.set(key, { rev: this._networkRev, plane })
        return plane
    }

    /**
     * BUG-236: the plane a SHARP degree-2 connector bend (kink ≥ DEG2_PLANE_KINK) holds both legs on while their pavements
     * overlap — at a switchback the two legs leave the node 0–120° apart and share ground for up to 30 m, so they must
     * share one surface there (junction-stitch, BUG-56). It is a point on two roads already solved, so it passes through
     * the node at their shared height and its grade vector is SOLVED from the two runs' own grades leaving the node
     * (G·wA = gA, G·wB = gB, the first 10 m, _runAwayGrade): each leg rides out on its own grade, and the recovery past the
     * hold has little grade break to absorb. The ≥3-way plaza plane it replaces here pulled its height up to 3 m toward
     * the terrain, so the legs left the node off their own solved height and the recovery bent them back (23 of the
     * census's 60 sag bumps were at kinks ≥ 60°). Capped at 24 % (DEC-409's design maximum); the plaza's 7 % cap here
     * measured 10 bends over 15 cm against 5 (60-seed census), since it pulls the legs off their own grades again. Legs nearly parallel (det < 0.05) take the through-axis mean
     * (_junctionGradeVector). Pure fn of the two runs' points; both legs compute the same plane.
     */
    _deg2BendPlane(id, strands, runKey, other) {
        const e = this._network.get(runKey), st = this._proto.graph.key(e.cellA) === this._proto.graph.key(id)
        const P = st ? e.points[0] : e.points[e.points.length - 1]
        const a = strands[0], b = strands[1]
        const ga = this._runAwayGrade(a.key, a.key === runKey ? st : other.isStart)
        const gb = this._runAwayGrade(b.key, b.key === runKey ? st : other.isStart)
        if (!ga || !gb) return this._junctionPadPlane(id)
        const det = a.wx * b.wz - a.wz * b.wx
        let gx, gz
        if (Math.abs(det) > 0.05) { gx = (ga.g * b.wz - gb.g * a.wz) / det; gz = (a.wx * gb.g - b.wx * ga.g) / det }
        else { const G = this._junctionGradeVector(strands); gx = G.gx; gz = G.gz }
        const m = Math.hypot(gx, gz), cap = 0.24
        if (m > cap) { gx *= cap / m; gz *= cap / m }
        return { cx: P.x, cz: P.z, y0: P.y, gx, gz }
    }

    _computePadPlane(id) {
        const p = this._params || {}
        const maxG = p.roadJunctionPadMaxGrade
        const strands = this._graphNodeStrands(id)
        if (!strands || strands.length < 2) return null
        // FEAT-76: a PROMOTED node's plane is NAILED to the trunk — y0 is the trunk's own deck at
        // the departure point and the grade vector is the trunk's own longitudinal grade there.
        // No least-squares fit over the three strands, and above all no terrain bias: an ordinary
        // site node has no deck of its own and is right to be pulled toward the ground, but this
        // node IS a point on a road that is already built. Letting the bias move it (up to
        // roadJunctionPadTerrainBias, 3 m) would put a step in the middle of a previously smooth
        // through road — the one thing this ticket's ruling forbids. There is no freedom here.
        // roadJunctionPadMaxGrade is NOT applied here. It exists so a plaza fitted through several
        // legs' arrival slopes cannot come out as a cliff; this plane is not fitted, it IS the
        // through road's own surface, and that road already grades inside the network's contract.
        // Clamping it would tilt the pad away from the trunk and put the step back.
        const prom = _isPromotedId(id) ? this._promoted?.get(this._proto.graph.key(id)) : null
        if (prom) return { cx: prom.pos.x, cz: prom.pos.z, y0: prom.pos.y, gx: prom.gx, gz: prom.gz }
        const site = this._siteAt(id)
        const cx = site.x, cz = site.z
        // Least-squares grade vector from arrival slopes (2×2 normal equations).
        let sxx = 0, sxz = 0, szz = 0, bx = 0, bz = 0
        for (const s of strands) {
            sxx += s.wx * s.wx; sxz += s.wx * s.wz; szz += s.wz * s.wz
            bx  += s.wx * s.mAway; bz += s.wz * s.mAway
        }
        let gx, gz
        const det = sxx * szz - sxz * sxz
        if (det > 1e-4) {
            gx = (szz * bx - sxz * bz) / det
            gz = (sxx * bz - sxz * bx) / det
        } else {
            const G = this._junctionGradeVector(strands)   // near-collinear legs: through-axis
            gx = G.gx; gz = G.gz
        }
        const mag = Math.hypot(gx, gz)
        if (maxG <= 0) { gx = 0; gz = 0 }
        else if (mag > maxG) { const k = maxG / mag; gx *= k; gz *= k }

        let y0 = this._graphJunctionGradeY(id)
        const biasCap = p.roadJunctionPadTerrainBias
        if (biasCap > 0) {
            // Median plane-residual of raw coarse terrain over the pad disc: center + two fixed
            // 8-point rings at R/2 and R (R = the pad's physical extent — cutback + halfWidth).
            const R = p.roadJunctionCutback + p.roadHalfWidth
            const res = [this._coarseH(cx, cz)]
            for (const r of [R * 0.5, R]) {
                for (let a = 0; a < 8; a++) {
                    const ang = a / 8 * Math.PI * 2
                    const dx = Math.cos(ang) * r, dz = Math.sin(ang) * r
                    res.push(this._coarseH(cx + dx, cz + dz) - (gx * dx + gz * dz))
                }
            }
            res.sort((a, b) => a - b)
            const median = res[(res.length - 1) >> 1]
            y0 += Math.max(-biasCap, Math.min(biasCap, median - y0))
        }
        return { cx, cz, y0, gx, gz }
    }

    // QUAL-13: evaluate a pad plane at world XZ (shared by the blend, _detectNodeJunctions and the
    // pad-mesh fallback so every consumer reads ONE surface).
    _padPlaneY(plane, x, z) {
        return plane.y0 + plane.gx * (x - plane.cx) + plane.gz * (z - plane.cz)
    }

    // Mutate gradeY (→ a grade LINE) and/or camberRad (→0) in place within roadJunctionBlendLength of a
    // junction endpoint, via a smoothstep ramp. Pass null for whichever array isn't being flattened.
    // FEAT-19: the grade target is the LINE `endpoint.y + slopeAway·d` (d = distance from the node along
    // this run), NOT the flat scalar `endpoint.y`. d ≥ 0 at both ends and slopeAway is the through-axis
    // slope moving AWAY from the node, so the through road holds its grade across the node (no level pad)
    // while both runs still meet at endpoint.y AT the node (d = 0) → C0 step-free. Camber is unchanged
    // (still → 0 only at flatCamber nodes and BUG-90 crest-side legs): inclination handling stays as-is.
    // BUG-236: a run's SOLVED grade leaving one end (rise per m away from that node, over the first min(10 m, 45 %) of
    // the run), its length, and `open` — the distance from that node to its first bore (polyCum spans, as the
    // underground-junction test reads them): the vertical curve never reshapes a bore's floor (BUG-216's rule). Read
    // from the routed points (the solved profile, before any junction blend), so both legs read the same numbers.
    _runAwayGrade(key, isStart) {
        const e = this._network?.get(key), P = e?.points
        if (!P || P.length < 2 || !e.polyCum) return null
        const cum = e.polyCum, M = P.length, len = cum[M - 1], d = Math.min(10, 0.45 * len)
        if (!(d > 0)) return null
        let i = isStart ? 0 : M - 1
        const step = isStart ? 1 : -1, s0 = cum[i]
        while (i + step >= 0 && i + step < M && Math.abs(cum[i + step] - s0) < d) i += step
        const j = i + step, a = Math.abs(cum[i] - s0), b = Math.abs(cum[j] - s0), f = (d - a) / ((b - a) || 1)
        const y = P[i].y + (P[j].y - P[i].y) * f
        let open = Infinity
        for (const sp of e.tunnelSpans || []) open = Math.min(open, Math.max(0, isStart ? sp.s0 : len - sp.s1))
        return { g: (y - P[isStart ? 0 : M - 1].y) / d, len, open }
    }

    _applyJunctionBlend(runKey, arcPos, gradeY, camberRad, pts, relief = null) {
        const ej = this._runEndpointJunctions(runKey)
        if (!ej.jStart.is && !ej.jEnd.is) return
        const Rj = this._params.roadJunctionBlendLength
        if (Rj <= 0) return
        const N = arcPos.length, aStart = arcPos[0], aEnd = arcPos[N - 1]
        const ss = (t) => t * t * (3 - 2 * t)
        const havePts = !!pts && pts.length === N
        // The height this run is reconciled TO at sample i, `d` meters out from endpoint j: the pad
        // PLANE at the sample's own XZ when the node has one (a ≥3-way junction, or a promoted T's
        // side road — the plane there IS the trunk's surface), else FEAT-19's grade line.
        const target = (j, i, d) => {
            if (havePts && j.surface) { const y = j.surface(pts[i].x, pts[i].z); if (y != null) return y }
            return (j.plane && havePts) ? this._padPlaneY(j.plane, pts[i].x, pts[i].z) : j.y + j.slopeAway * d
        }
        // DECK HOLD (owner ruling 2026-09-07): the leg rides the plane out to `hold` — where its
        // pavement has parted from every sibling's (_junctionHoldReach) — and only then eases back
        // to its own solved profile. Capped so both ends of a short run never fight across the middle.
        // Opposite a promoted T's through end (an ANCHOR) the whole blend — hold, grade reach, recovery
        // window — must end JN_ANCHOR_KEEP short of it (at most half the run), so the trunk leaves P on
        // its own solved profile, the same one its other half carries.
        const span = aEnd - aStart
        const keepS = ej.jStart.anchor ? Math.min(JN_ANCHOR_KEEP, 0.5 * span) : 0
        const keepE = ej.jEnd.anchor ? Math.min(JN_ANCHOR_KEEP, 0.5 * span) : 0
        const reachCap = Math.max(1, Math.min(Math.max(Rj, span * 0.45), span - keepS - keepE))
        // BUG-341: `relief` (0..1, set only by the re-run at the end of this function) is how much of each hold past the
        // default cutback is kept.
        const cut = this.junctionCutbackDist()
        const held = (h) => relief === null ? h : Math.min(h, cut + relief * Math.max(0, h - cut))
        const hS = held(Math.min(ej.jStart.hold || 0, span * 0.45, span - keepE))
        const hE = held(Math.min(ej.jEnd.hold || 0, span * 0.45, span - keepS))
        // QUAL-13: adaptive GRADE reach past the hold. When the plane sits far above/below this
        // run's own profile where the hold lets go, easing the full ΔY over the fixed 30 m
        // manufactures a 60–130 % grade spike at the mouth (the road-character "max grade pinned
        // at junction blends" artifact). Stretch the recovery so the correction grade itself stays
        // ≤ roadJunctionBlendMaxGrade. Camber keeps the fixed Rj reach (banking should still
        // recover near the pad).
        const maxBG = this._params.roadJunctionBlendMaxGrade
        const gradeReach = (j, hold, fromStart) => {
            if (!j.is || !gradeY || maxBG <= 0) return Rj
            // the run's own profile at the first sample past the hold, against the plane there
            let i = fromStart ? 0 : N - 1
            while (fromStart ? (i < N - 1 && arcPos[i] - aStart < hold) : (i > 0 && aEnd - arcPos[i] < hold)) i += fromStart ? 1 : -1
            const d = fromStart ? arcPos[i] - aStart : aEnd - arcPos[i]
            return Math.min(Math.max(Rj, reachCap - hold), Math.max(Rj, Math.abs(target(j, i, d) - gradeY[i]) / maxBG))
        }
        const RgS = Math.max(1, Math.min(gradeReach(ej.jStart, hS, true), span - keepE - hS))
        const RgE = Math.max(1, Math.min(gradeReach(ej.jEnd, hE, false), span - keepS - hE))
        const RcS = Math.max(1, Math.min(Rj, span - keepE - hS)), RcE = Math.max(1, Math.min(Rj, span - keepS - hE))
        // weight at `d` meters out: 1 inside the hold, smoothstep down over `reach` past it
        const w = (d, hold, reach) => d <= hold ? 1 : (d < hold + reach ? ss(1 - (d - hold) / reach) : 0)
        // THE ROLL HALF of normal matching (owner, BUG-56: "camber gives the roll, grade gives the
        // pitch — both, or the car is thrown"). A leg held on a sloping plane with a FLAT
        // cross-section has its edges off that plane by halfWidth × the plane's cross-slope, and
        // two such legs 45° apart on a 7 % plane still disagreed by 0.67 m where their edges
        // touched (seed 6 (-892,-499), measured after the grade hold alone). So inside the hold
        // the banking is not killed but SET: the plane's cross-slope in this run's own frame —
        // +lateral is (tz, -tx) and tilt rises toward +lateral for +camber, the convention
        // _carveDirtY and the ribbon sweep both read. No plane (a degree-2 pass-through) keeps
        // the old kill-to-flat.
        const HWc = this._params.roadHalfWidth
        const planeCam = (j, i) => {
            if (!j.plane || !havePts) return 0
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)]
            const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1
            const tx = dx / l, tz = dz / l
            if (j.surface) {
                // the trunk's built surface: its cross-slope across THIS run, read AT THE RIBBON
                // EDGES (±halfWidth). Read 1 m either side it was a tangent, and the trunk's
                // banking changes along its arc, so this run's edges — which land on the trunk
                // up to halfWidth·sin(angle) apart along it — sat 0.2–0.3 m off (junction-stitch
                // 2026-09-07). Fitting through the edges puts the edges ON the trunk, which is
                // where two ribbons meet.
                const x = pts[i].x, z = pts[i].z
                const yp = j.surface(x + HWc * tz, z - HWc * tx), ym = j.surface(x - HWc * tz, z + HWc * tx)
                if (yp != null && ym != null) return Math.atan((yp - ym) / (2 * HWc))
            }
            return Math.atan(j.plane.gx * tz - j.plane.gz * tx)
        }
        // BUG-90 (owner capture 1792957491413, the vault at 10 m/s): at a gentle deg-2 kink the
        // connector fillet cuts the INSIDE of the bend, 3–5 m out across each leg's own cross-section.
        // A leg whose HIGH edge faces that inside lifts the apex by lat·sin(bank) — +0.31 m above the
        // node there, handed over in ~5 m. Such a leg runs its bank off to flat at the node like a
        // ≥3-way leg (a reverse-curve crossover); a leg banked INTO the bend keeps it. The sign is read
        // a cutback out, where the fillet apex projects, from this run's own pre-blend camber.
        // BUG-236: the NODE decides, not the leg. The two legs share one start bank (the P4 chain), but each read the
        // sign at its OWN cutback, where a leg that slews to its own bank is already flat — so one leg ran off to 0°
        // while the other kept 10.7° at the node, and the connector blended the 0.95 m edge disagreement into a hump,
        // a dip and a crease (seed 1225608752 (−766, 223)). Both legs now test BOTH legs' pre-blend banks (the other
        // leg's from the same routines its own profile build calls), so both answer alike: either is crest-side,
        // both run off.
        const crestSide = (j, fromStart, cam, P, ap) => {
            const M = ap.length, a0 = ap[0], aM = ap[M - 1]
            let i = fromStart ? 0 : M - 1
            while (fromStart ? (i < M - 1 && ap[i] - a0 < cut) : (i > 0 && aM - ap[i] < cut)) i += fromStart ? 1 : -1
            const th = cam[i]
            const s = this._strandAtEnd(P, fromStart)
            if (!s || Math.abs(th) < 1e-4) return false
            const tx = fromStart ? s.wx : -s.wx, tz = fromStart ? s.wz : -s.wz   // +arc direction
            return Math.sign(th) * (tz * j.inside.x - tx * j.inside.z) > 0     // high edge = sign·(tz, −tx)
        }
        const bankCrest = (j, fromStart) => {
            if (!j.inside || !camberRad || !havePts) return false
            if (crestSide(j, fromStart, camberRad, pts, arcPos)) return true
            const o = j.inside.other, oe = o && this._network.get(o.key)
            if (!oe || !(oe.points?.length >= 2)) return false
            const pre = this._computeCamberArrays(oe.points, oe.arcOrigin, this._runStartCamber(o.key))
            return crestSide(j, o.isStart, pre.camberRad, oe.points, pre.arcPos)
        }
        const flatS = ej.jStart.flatCamber || bankCrest(ej.jStart, true)
        const flatE = ej.jEnd.flatCamber || bankCrest(ej.jEnd, false)
        // BUG-230: at a BARE deg-2 join (no connector) both legs ease their bank to the MEAN of the two at the node —
        // the grade's own rule (owner 2026-10-12): each leg takes half the disagreement, so the two end sections bank
        // alike by construction. The camber predecessor chain links only a head to a tail; an end-end or start-start
        // join had two independent banks (0° meeting 3.01°: a 0.23 m step at the edge). Both legs read both PRE-blend
        // node banks from the same routines (_runStartCamber / _runEndCamber), so they agree on the mean exactly.
        // Banks in each leg's AWAY-from-node frame: a continuous bank reads a and −a.
        const joinCam = (j, fromStart) => {
            if (!j.join || !camberRad || (fromStart ? flatS : flatE)) return null
            const node = (k, st) => st ? this._runStartCamber(k) : this._runEndCamber(k)
            const aOwn = (fromStart ? 1 : -1) * node(runKey, fromStart), aOth = (j.join.isStart ? 1 : -1) * node(j.join.key, j.join.isStart)
            return (fromStart ? 1 : -1) * (aOwn - aOth) / 2
        }
        const Rjn = Math.max(1, Math.min(this._params.roadJoinWeldLength, span * 0.45))
        const jcS = ej.jStart.is ? joinCam(ej.jStart, true) : null, jcE = ej.jEnd.is ? joinCam(ej.jEnd, false) : null
        // BUG-200 (DEC-409): the run's own solved profile, before the hold bends it — the recovery's grade cap reads it.
        const own = gradeY ? gradeY.slice() : null
        for (let i = 0; i < N; i++) {
            // fG = grade-reconcile weight (any junction endpoint); fC = camber weight (only a
            // flatCamber endpoint — a ≥3-way intersection or a ≥60° deg-2 kink — or a BUG-90 crest-side
            // leg; any other degree-2 pass-through keeps its banking while still reconciling grade to C0).
            let fG = 0, ny = 0, fC = 0, nc = 0
            if (ej.jStart.is) {
                const d = arcPos[i] - aStart
                const fs = w(d, hS, RgS)
                if (gradeY && fs > fG && !ej.jStart.curve) { fG = fs; ny = target(ej.jStart, i, d) }
                if (camberRad && flatS) { const fc = w(d, hS, RcS); if (fc > fC) { fC = fc; nc = planeCam(ej.jStart, i) } }
                if (jcS !== null) { const fc = w(d, 0, Rjn); if (fc > fC) { fC = fc; nc = jcS } }
            }
            if (ej.jEnd.is) {
                const d = aEnd - arcPos[i]
                const fs = w(d, hE, RgE)
                if (gradeY && fs > fG && !ej.jEnd.curve) { fG = fs; ny = target(ej.jEnd, i, d) }
                if (camberRad && flatE) { const fc = w(d, hE, RcE); if (fc > fC) { fC = fc; nc = planeCam(ej.jEnd, i) } }
                if (jcE !== null) { const fc = w(d, 0, Rjn); if (fc > fC) { fC = fc; nc = jcE } }
            }
            if (gradeY && fG > 0)    gradeY[i] += (ny - gradeY[i]) * fG
            if (camberRad && fC > 0) camberRad[i] += (nc - camberRad[i]) * fC
        }
        // BUG-236: a GENTLE CONNECTOR bend is ONE road through the node. The two runs are solved separately and meet there
        // with a grade break (114 of 203 connector nodes on 60 random seeds were sags with > 10 % change); the deck hold
        // and corner-speed recovery below left that break as a hump or dip in the bend (census median 22.6 cm, worst
        // 55 cm against an 8 m straightedge). Instead one symmetric parabolic vertical curve centered on the node joins
        // the two runs' solved grades: grade change A = the two away-grades summed (> 0 = sag), length 2·half with
        // half = A / κ / 2, κ the open-road rule the solver prices every crest and sag by (roadV2.crestHold /
        // sagLoad · g / vMax², i.e. crest R ≥ 160 m, sag R ≥ 80 m), capped at 45 % of either run, 80 m and either leg's first bore. Offset
        // A/(4·half)·(half − d)² at d m out: C1 with the run's own profile at half, and both legs compute the same
        // A and half, so they meet at the same height and grade at the node (whose height floats onto the curve).
        // Not a grade smoother (DEC-065): it shapes only the joint between two solved runs, which no solve sees,
        // and leaves every meter past `half` as solved; its grade lies between the two runs' own (DEC-409).
        if (gradeY) for (const [j, st] of [[ej.jStart, true], [ej.jEnd, false]]) {
            if (!j.curve) continue
            const o = this._runAwayGrade(runKey, st), t = this._runAwayGrade(j.curve.key, j.curve.isStart)
            if (!o || !t) continue
            const A = o.g + t.g, C = this._params.roadV2
            const load = A > 0 ? C.sagLoad : C.crestHold
            if (!(load > 0)) continue
            const kap = PAR_REF.g * load / (PAR_REF.vMax * PAR_REF.vMax)
            const half = Math.min(Math.abs(A) / kap / 2, 0.45 * o.len, 0.45 * t.len, 80, o.open, t.open)
            if (!(half > 0.5)) continue
            for (let i = 0; i < N; i++) {
                const d = st ? arcPos[i] - aStart : aEnd - arcPos[i]
                if (d < half) gradeY[i] += A / (4 * half) * (half - d) * (half - d)
            }
        }
        // FEAT-82 (owner 2026-09-08): the recovery past the hold is a VERTICAL CURVE, not a ramp.
        // Measured after the deck hold landed: the worst crests on 54 km of road were all 35–47 m
        // from a node — the leg rode the pad plane out to the hold and then bent back to its own
        // solved line over the grade-limited reach (a slope handoff of up to 0.15 over ~30 m, R
        // 24–40 m, 1.2–1.7 g of lift at the 20 m/s a driver still carries there). The smoothstep
        // above stays as the initial guess (it closes the height gap and keeps the correction grade
        // ≤ roadJunctionBlendMaxGrade); projectProfile then bounds the second difference of the
        // shipped samples past the hold to the FEAT-81 crest/sag rule at the junction-approach
        // design speed — brake-limited outward from par's junction corner speed, capped by the
        // run's own curvature envelope and PAR_REF.vMax — widening the free window (×1.5, up to the
        // 45 % run cap) until the curve fits. Samples inside the hold and past the window are
        // pinned, so the pad plane and the run's own profile are untouched; only the handoff bends.
        if (gradeY && havePts) {
            const crestHold = this._params.roadV2.crestHold
            if (crestHold > 0) {
                // the deck's own slope leaving the node along this run (rise per meter into the run) — the recovery's
                // tangent where no held sample lies past the node (BUG-200)
                const deck = (j, i0, i1) => { const d1 = Math.abs(arcPos[i1] - arcPos[i0]) || 1; return (target(j, i1, d1) - target(j, i0, 0)) / d1 }
                const part = (j, h, keep) => j.part && h > 0 && (relief === null || relief === 1) ? Math.max(h, Math.min(j.part(), span * 0.45, span - keep)) : h
                const spans = this._network?.get(runKey)?.tunnelSpans
                const bore = spans ? (a) => spans.some((sp) => a >= sp.s0 && a <= sp.s1) : null
                // the relief's recovery may run on to the other end's hold, not just to 45 % of the run
                const capS = relief === null ? reachCap : Math.max(reachCap, span - Math.max(hE, keepE))
                const capE = relief === null ? reachCap : Math.max(reachCap, span - Math.max(hS, keepS))
                if (ej.jStart.is && !ej.jStart.curve) this._recoverFromHold(arcPos, gradeY, pts, true, hS, RgS, capS, crestHold, ej.jStart.vNode2, own, deck(ej.jStart, 0, 1), part(ej.jStart, hS, keepE), bore)
                if (ej.jEnd.is && !ej.jEnd.curve) this._recoverFromHold(arcPos, gradeY, pts, false, hE, RgE, capE, crestHold, ej.jEnd.vNode2, own, deck(ej.jEnd, N - 1, N - 2), part(ej.jEnd, hE, keepS), bore)
            }
        }
        // BUG-341: where all that still leaves the road past the 38 % ceiling and steeper than it was solved, its height is
        // squeezed between two holds, or into a recovery window too short for it: 13 m in 16 m, 110 %, on seed 213470898
        // (579, −540). Only such a road is done again. First its recovery may run to the other end's hold: that alone
        // brings most under 40 %, and the shared asphalt stays on one deck. Past JN_HOLD_GIVES the holds give way too, a
        // step at a time down to the default cutback: the two roads then part in height while their edges still touch, so
        // only a pitch the truck cannot climb buys it. The gentlest try ships.
        if (relief !== null || !own || !havePts) return
        const C = this._params.roadV2, capG = (C.gMaxRoad ?? 0.24) + (C.gradeTol ?? 0.14)
        const over = (y) => {
            let m = 0
            for (let i = 1; i < N; i++) {
                const dy = Math.abs(y[i] - y[i - 1])
                if (dy > Math.abs(own[i] - own[i - 1])) m = Math.max(m, dy / ((arcPos[i] - arcPos[i - 1]) || 1) - capG)
            }
            return m
        }
        // A road still on a sibling's asphalt where the 45 % cap cut its hold has no room of its own to give way in.
        const roomy = Math.max(ej.jStart.hold || 0, ej.jEnd.hold || 0) <= span * 0.45
        let best = over(gradeY)
        for (const k of roomy ? [1, 0.75, 0.5, 0.25, 0] : [1]) {
            if (best <= (k === 1 ? JN_OVER_CEILING : JN_HOLD_GIVES)) break
            const y = own.slice()
            this._applyJunctionBlend(runKey, arcPos, y, null, pts, k)
            const m = over(y)
            if (m < best) { best = m; for (let i = 0; i < N; i++) gradeY[i] = y[i] }
        }
    }

    // FEAT-82: bend the handoff past a deck hold into a vertical curve that satisfies the crest/sag
    // rule at the junction-approach design speed. See _applyJunctionBlend.
    _recoverFromHold(arcPos, gradeY, pts, fromStart, hold, reach0, reachCap, crestHold, vNode2, own, deckSlope, part = hold, bore = null) {
        const N = arcPos.length
        if (N < 4) return
        const g = PAR_REF.g
        const sagLoad = this._params.roadV2.sagLoad
        const gmu = PAR_REF.mu * g
        // vNode2: par's corner speed THROUGH the node, squared — see _runEndpointJunctions, where a
        // degree-2 pass-through gets its kink-aware (possibly uncapped) value.
        if (!(vNode2 > 0)) vNode2 = gmu * PAR_REF.junctionRadius
        const dOf = (i) => fromStart ? arcPos[i] - arcPos[0] : arcPos[N - 1] - arcPos[i]
        // Design speed at sample i: brake-limited outward from the node, under the run's own
        // curvature envelope (3-point, as par prices it) and the flat terminal speed.
        const vAt = (i) => {
            const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(N - 1, i + 1)]
            const ux = b.x - a.x, uz = b.z - a.z, wx = c.x - b.x, wz = c.z - b.z
            const lu = Math.hypot(ux, uz) || 1e-9, lw = Math.hypot(wx, wz) || 1e-9
            const cross = (ux * wz - uz * wx) / (lu * lw), dot = Math.max(-1, Math.min(1, (ux * wx + uz * wz) / (lu * lw)))
            const kappa = Math.abs(Math.atan2(cross, dot)) / (0.5 * (lu + lw))
            const vEnv = kappa > 1e-6 ? Math.sqrt(gmu / kappa) : PAR_REF.vMax
            return Math.min(PAR_REF.vMax, vEnv, Math.sqrt(vNode2 + 2 * PAR_REF.brake * dOf(i)))
        }
        const cCrest = new Float64Array(N), cSag = new Float64Array(N)
        for (let i = 1; i < N - 1; i++) {
            const ds = 0.5 * (arcPos[i + 1] - arcPos[i - 1])
            const vv = Math.max(1, vAt(i)) ** 2
            cCrest[i] = ds * ds * g * crestHold / vv
            cSag[i] = sagLoad > 0 ? ds * ds * g * sagLoad / vv : Infinity
            // DEC-542: a sample whose stencil touches a bore is held to the tube floor's line too, so it binds across
            // the portal (the junction-approach rule is looser than it only near the node).
            if (bore && (bore(arcPos[i - 1]) || bore(arcPos[i]) || bore(arcPos[i + 1]))) {
                const kb = ds * ds * BORE_FLOOR_KMAX
                cCrest[i] = Math.min(cCrest[i], kb); cSag[i] = Math.min(cSag[i], kb)
            }
        }
        const C = this._v2Costs()
        const capG = (C.gMaxRoad ?? 0.24) + (C.gradeTol ?? 0.14)   // the ceiling — a leg may be steep, never illegal
        // One solve: the smoothstep start projected onto the crest/sag rule (and the grade cap) over a free window
        // past the hold, widened ×1.5 up to the 45 % run cap until the residual fits. Residual = curvature violation
        // (m of second difference over the limit) across the window AND its pinned neighbors — the handoff into the
        // pinned own profile is where an undersized window shows — judged on the residual, not the projection's last
        // step size (the sweeps creep for a long time at ~1e-3 while the curve is already within 2 mm). A capped solve
        // (`over`) also counts meters of rise over its cap. `ext` = the sample arrays it works on (see ghost below).
        const solve = (ext, capAt, over) => {
            const { s, y0, cC, cS, dAt, interior, edge = 0, hold } = ext
            const M = s.length, maxReach = Math.max(0, reachCap - hold)
            // The projection runs on the samples the widest window can free, ±2 (every constraint it can move): the
            // rest of the run is pinned and skipped anyway, so the result is the same, without sweeping the whole run.
            let i0 = M, i1 = -1
            for (let i = 0; i < M; i++) { const d = dAt(i); if (d > hold - 8 - 1e-9 && d < hold + maxReach + 8) { if (i < i0) i0 = i; i1 = i } }
            i0 = Math.max(0, i0 - 2); i1 = Math.min(M - 1, i1 + 2)
            const sw = s.slice(i0, i1 + 1), cCw = cC.slice(i0, i1 + 1), cSw = cS.slice(i0, i1 + 1)
            // The window's cap and free mask as arrays: the sweeps read each up to 3× per sample per sweep, and the
            // closures behind them (segG, dAt) cost more than the sweep's own arithmetic. Same values, same result.
            const W = Math.max(0, i1 - i0 + 1), capW = new Float64Array(W), freeW = new Uint8Array(W)
            for (let i = 0; i < W; i++) capW[i] = capAt(i + i0)
            // one window of reach r: project, then the residual. A capped rung stops sweeping at 1 mm a sweep (the
            // residual, not the step, decides the fit; the default 1e-5 crept on for hundreds of sweeps).
            const trial = (r) => {
                const y = y0.slice()
                const fr = (i) => { const d = dAt(i); return interior(i) && d > hold + edge && d < hold + r }
                if (i1 > i0) {
                    const yw = y.slice(i0, i1 + 1)
                    for (let i = 0; i < W; i++) freeW[i] = fr(i + i0) ? 1 : 0
                    projectProfile(sw, yw, { cCrest: cCw, cSag: cSw, cap: (i) => capW[i], free: (i) => freeW[i] === 1, maxIt: 600, tol: over ? 1e-3 : undefined })
                    for (let i = i0; i <= i1; i++) y[i] = yw[i - i0]
                }
                let res = 0
                for (let i = Math.max(1, i0); i < Math.min(M - 1, i1 + 1); i++) {
                    const d = dAt(i); if (d < hold - 8 || d > hold + r + 8) continue
                    const d2 = y[i - 1] - 2 * y[i] + y[i + 1]
                    res = Math.max(res, -d2 - cC[i], d2 - cS[i])
                    if (over && (fr(i) || fr(i + 1))) res = Math.max(res, Math.abs(y[i + 1] - y[i]) - capAt(i) * (s[i + 1] - s[i]))
                }
                return { y, res, fr }
            }
            let reach = Math.min(maxReach, Math.max(reach0, 1)), best = null, resid = Infinity, free = null
            // A capped rung that misses at its first window is tried once at the widest: if that misses too the rung
            // cannot fit, and the next rung is tried without the four windows in between (~20 ms a junction).
            for (let attempt = 0; attempt < 6; attempt++) {
                if (over && attempt === 1 && reach < maxReach - 1e-6) {
                    const wide = trial(maxReach)
                    if (!(wide.res < 0.02)) return { best: wide.y, resid: wide.res, free: wide.fr, ok: false }
                }
                const { y, res, fr } = trial(reach)
                if (res < resid) { best = y; resid = res; free = fr }
                if (res < 0.02 || reach >= maxReach - 1e-6) break
                reach = Math.min(maxReach, reach * 1.5)
            }
            return { best, resid, free, ok: resid < 0.02 }
        }
        const ship = (ext, r) => { if (r.best) for (let i = 0; i < ext.s.length; i++) if (r.free(i)) gradeY[i - ext.off] = r.best[i] }
        const base = { s: arcPos, y0: gradeY.slice(), cC: cCrest, cS: cSag, dAt: dOf, interior: (i) => i > 0 && i < N - 1, off: 0, hold }
        const ceilingPass = () => { const r = solve(base, () => capG, false); ship(base, r); return 'ceiling' }
        if (!own) return ceilingPass()
        // BUG-200 (DEC-409): the recovery is held to the DESIGN maximum — the solver's vocabulary cap gMaxRoad, or the
        // run's own solved grade between two samples where that is already steeper — so a junction never makes a road
        // steeper than the solver built it. Before, the smoothstep start blended a held line into a diverging one and
        // reached the 38 % ceiling on 1 run in 10 (BUG-200's census; seed 688224244's hairpin: 22 % solved, 38.8 %
        // shipped). FALLBACK ORDER: the design maximum with the curvature rule met; else the gentlest grade between it
        // and the ceiling that still meets the rule (bisected, 1.75 % steps); else the old ceiling pass, unchanged.
        const gDesign = C.gMaxRoad ?? 0.24
        // A hold shorter than one sample leaves no held sample past the node, so nothing pins the deck's tangent and a
        // capped recovery arrives at the node at full grade (seed 11 (1929, −1254): 21 % into a level pad, a 0.13 /m
        // crest). A ghost sample one spacing beyond the node, on the deck's line, carries the rule across the node — at
        // HALF the limit, because the leg on the node's far side bends from the same deck at once: two halves, one rule.
        // A sample AT the hold's edge is on the deck (the blend's weight is 1 there); the old pass let float noise
        // (6.483192797380411 > 6.483192797380407 on seed 11) free it, harmless only while nothing pushed on it.
        const EDGE = 1e-6
        const iN = fromStart ? 0 : N - 1, iA = fromStart ? 1 : N - 2
        const ghost = dOf(iA) > Math.max(hold, part) + EDGE && Number.isFinite(deckSlope)
        // A leg whose pavement still overlaps a sibling's past the plane's 30 m hold cap (a merge shape) keeps its start
        // values out to where they part: climbing out at the design maximum there tore 0.48 m across shared pavement
        // (BUG-179 site #13, seed 209215080), where the old pass's late ceiling climb happened to stay on the deck.
        // BUG-273 (DEC-542): the recovery runs on into a bore like any road, and the bore's samples carry the tube floor's
        // curvature line (cCrest/cSag above). BUG-216 x BUG-200 had pinned them instead, but pinned at the smoothstep
        // start, unprojected: where the blend's reach ran past a portal the floor kept the blend's crest (seed 3 (−992,
        // −464), 0.041 /m against 0.04).
        let ext = { ...base, edge: EDGE, hold: Math.max(hold, part) }
        if (ghost) {
            const h = Math.abs(arcPos[iA] - arcPos[iN]), yG = gradeY[iN] - deckSlope * h
            const vN2 = Math.max(1, vAt(iN)) ** 2
            const cG = 0.5 * h * h * g * crestHold / vN2, sG = sagLoad > 0 ? 0.5 * h * h * g * sagLoad / vN2 : Infinity
            const pre = fromStart, off = pre ? 1 : 0, M = N + 1
            const s = new Float64Array(M), y0 = new Float64Array(M), cC = new Float64Array(M), cS = new Float64Array(M)
            for (let i = 0; i < N; i++) { s[i + off] = arcPos[i]; y0[i + off] = gradeY[i]; cC[i + off] = cCrest[i]; cS[i + off] = cSag[i] }
            const iG = pre ? 0 : N, iNx = iN + off
            s[iG] = pre ? arcPos[0] - h : arcPos[N - 1] + h; y0[iG] = yG
            cC[iNx] = cG; cS[iNx] = sG
            ext = { s, y0, cC, cS, off, edge: EDGE, hold: ext.hold, dAt: (i) => i === iG ? -h : dOf(i - off), interior: (i) => i - off > 0 && i - off < N - 1 }
        }
        const segG = (i) => { const k = i - ext.off; return k < 0 || k >= N - 1 ? 0 : Math.abs(own[k + 1] - own[k]) / ((arcPos[k + 1] - arcPos[k]) || 1) }
        const rung = (gc) => solve(ext, (i) => (i - ext.off < 0 || i - ext.off >= N - 1) ? Infinity : Math.min(capG, Math.max(gc, segG(i))), true)
        let r = rung(gDesign)
        if (r.ok) { ship(ext, r); return 'tight' }
        let lo = gDesign, hi = capG, fit = null
        for (let k = 0; k < 3; k++) {
            const mid = 0.5 * (lo + hi), rm = rung(mid)
            if (rm.ok) { fit = rm; hi = mid } else lo = mid
        }
        if (fit) { ship(ext, fit); return 'partial' }
        return ceilingPass()
    }

    // FEAT-07 Step 2 + FEAT-19: reconcile this run toward each AT_GRADE MID-SPAN crossing within
    // roadJunctionBlendLength of the crossing arc — the same smoothstep ramp as _applyJunctionBlend, but
    // anchored at an interior arcS (a graph mid-span crossing) instead of a shared anchor endpoint. This
    // is the JOINING/upright side only (the through/crossbar strand registered no crossing entry, so it
    // keeps its grade). FEAT-19: the ease target is a grade LINE x.nodeY + x.slope·(s − x.arc) — the
    // through strand's surface (CONTACT Y + local slope) — NOT a flat scalar. At the crossing (s = x.arc)
    // the target = the through CONTACT Y, so both strands still meet at one elevation → no invisible step
    // (the FEAT-07 "mess" fix); away from it the joining road follows the through slope instead of going
    // flat. The ribbon, the carve, and physics all read this gradeY (mesh == collision, QUAL-07). Pure fn
    // of _crossingsByRun (itself a pure fn of the network) → window-invariant. No-op for runs with none.
    _applyMidspanJunctionBlend(runKey, arcPos, gradeY, camberRad) {
        const xs = this._crossingsByRun?.get(runKey)
        if (!xs || xs.length === 0) return
        const Rj = this._params.roadJunctionBlendLength
        if (Rj <= 0) return
        const N = arcPos.length
        const aStart = arcPos[0], aEnd = arcPos[N - 1]
        const ss = (t) => t * t * (3 - 2 * t)
        for (let i = 0; i < N; i++) {
            let f = 0, ny = 0
            for (const x of xs) {
                const d = Math.abs(arcPos[i] - x.arc)
                if (d < Rj) { const fs = ss(1 - d / Rj); if (fs > f) { f = fs; ny = x.nodeY + x.slope * (arcPos[i] - x.arc) } }
            }
            if (f <= 0) continue
            // Endpoint taper: a mid-span crossing's ramp must NOT alter gradeY/camber at the run's own
            // endpoints — that is the shared-anchor blend's territory, and the continuing neighbor run
            // keeps its anchor value there. Forcing this run's end toward a crossing nodeY breaks C0
            // (a collision-only step, road-smoothness) and the cross-run camber seed (camber-continuity).
            // Zero the influence within Rj of each end so endpoints stay = the graded anchor value.
            let g = 1
            const dS = arcPos[i] - aStart; if (dS < Rj) g = Math.min(g, ss(dS / Rj))
            const dE = aEnd - arcPos[i];   if (dE < Rj) g = Math.min(g, ss(dE / Rj))
            f *= g
            if (f <= 0) continue
            if (camberRad) camberRad[i] *= (1 - f)
            if (gradeY)    gradeY[i] += (ny - gradeY[i]) * f
        }
    }

    /**
     * Build and cache a rate-limited camber profile for the canonical run `runKey`.
     * Called once per run; subsequent calls return the cached sampled array.
     *
     * Algorithm:
     *   1. Walk the network run's control points, computing arc positions and
     *      tangents (finite-difference between adjacent points).
     *   2. At each sample i, compute raw camber = camberFromCurvature(κ_i) — the saturating
     *      superelevation model (see that helper); κ_i = signedCurvature(T_{i-1}, T_i, ds_i).
     *   3. Forward-march a slew-rate limit: the stored camber at i+1 cannot change
     *      by more than roadCamberRate·Δs from the stored camber at i.
     *   4. Return { arcPos: Float64Array, camberRad: Float64Array } arrays.
     *
     * Cache: Map keyed by runKey, invalidated when this._networkRev changes.
     * O(N) build once per run, O(log N) binary-search per camberProfile query.
     * No allocation per query (allocation-disciplined inner loop).
     *
     * P4 (09-29): camberRad[0] is now seeded from the adjacent predecessor run's end
     * camber (via _runStartCamber) instead of being forced to 0. Runs with no predecessor
     * (genuine free starts) still fall through to 0. Cycle-safe: _runStartCamber never
     * calls _buildCamberProfile recursively (it reads from the already-cached profile or
     * from a raw forward-march without seeding the predecessor further).
     *
     * @param {string} runKey — canonical run key (a graph edge, "g:<idA>:<idB>")
     * @returns {{ arcPos: number[], camberRad: number[] } | null}
     */
    _buildCamberProfile(runKey) {
        const netEntry = this._network?.get(runKey)
        if (!netEntry || !netEntry.points || netEntry.points.length < 2) return null
        // BUG-19: build via the shared canonical routine, seeded from the predecessor's end (P4/BUG-10).
        // _runEndCamber uses the SAME routine, so the seed equals the predecessor profile's real end.
        const prof = this._computeCamberArrays(netEntry.points, netEntry.arcOrigin, this._runStartCamber(runKey))
        // A ≥3-way node is a flat plaza: the junction blend's camber-kill is the last word on banking.
        this._applyJunctionBlend(runKey, prof.arcPos, null, prof.camberRad, netEntry.points)   // FEAT-10: camber→0 at shared-anchor junctions
        this._applyMidspanJunctionBlend(runKey, prof.arcPos, null, prof.camberRad)   // FEAT-07 Step 2: camber→0 at AT_GRADE crossings
        // FEAT-392: a stub's level turnaround is flat across too, eased by the same weight as its grade.
        this.runProfile(0, runKey)
        const turn = this._runProfileCache.get(runKey)?.turn
        if (turn) for (let i = 0; i < prof.arcPos.length; i++) {
            const d = Math.min(turn.A ? prof.arcPos[i] - prof.arcPos[0] : Infinity, turn.B ? prof.arcPos.at(-1) - prof.arcPos[i] : Infinity)
            prof.camberRad[i] *= 1 - Math.max(0, Math.min(1, (STUB_TURN_M + STUB_TURN_EASE_M - d) / STUB_TURN_EASE_M))
        }
        // FEAT-326 PROTOTYPE: a boss site's straight is flat across (its banks are measured from the deck), eased over 20 m.
        const sc = netEntry.storyCut
        if (sc) for (let i = 0; i < prof.arcPos.length; i++) {
            let w = 0
            for (const s of sc.at) { const d = Math.abs(prof.arcPos[i] - s) - sc.core; w = Math.max(w, d <= 0 ? 1 : d >= 20 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d / 20)) }
            prof.camberRad[i] *= 1 - w
        }
        return prof
    }

    // ── P0 — Continuous per-run profile (plan 09-25) ──────────────────────────
    /**
     * Build a unified RoadRunProfile for the given run, holding parallel arc-indexed arrays.
     *
     * GEOMETRY SOURCE: this._network.get(runKey).points ONLY — no new geometry source,
     * no getPointAt/getTangentAt, no _tiles read. Same XZ arc-walk as _buildCamberProfile.
     * DETERMINISM (D-16): pure function of network entry — no Math.random, no Date, no session state.
     *
     * @param {string} runKey — canonical run key (a graph edge, "g:<idA>:<idB>")
     * @returns {{ arcPos: number[], gradeY: number[], gradeM: number[], tx: number[], tz: number[] } | null}
     *   arcPos   — monotone XZ arc-length positions (meters), N entries
     *   gradeY   — routed centerline Y per sample (meters), continuous along the full run
     *   gradeM   — FEAT-81 dY/d(arc) per sample (Hermite tangents)
     *   tx/tz    — unit XZ tangent (forward direction) per sample; last sample replicates previous
     *   Banking is NOT here — it is camberProfile()'s (_buildCamberProfile).
     */
    _buildRunProfile(runKey) {
        const netEntry = this._network?.get(runKey)
        if (!netEntry || !netEntry.points || netEntry.points.length < 2) return null

        const pts = netEntry.points
        const N = pts.length

        const p = this._params || {}
        const arcPos    = new Array(N)
        const gradeY    = new Array(N)
        const tx        = new Array(N)
        const tz        = new Array(N)

        arcPos[0]    = -(netEntry.arcOrigin ?? 0)   // D-16 Phase 2: owner-origined (matches slicer arcS0/arcS1)
        gradeY[0]    = pts[0].y

        // Forward tangent for sample 0: direction toward sample 1.
        {
            const ax = pts[1].x - pts[0].x
            const az = pts[1].z - pts[0].z
            const len = Math.sqrt(ax * ax + az * az) || 1e-8
            tx[0] = ax / len
            tz[0] = az / len
        }

        for (let i = 1; i < N; i++) {
            const ax = pts[i].x - pts[i - 1].x
            const az = pts[i].z - pts[i - 1].z
            const ds = Math.sqrt(ax * ax + az * az)
            arcPos[i] = arcPos[i - 1] + ds
            gradeY[i]  = pts[i].y

            // Unit XZ tangent at sample i: forward segment i-1 → i (normalized).
            const segLen = ds || 1e-8
            tx[i] = ax / segLen
            tz[i] = az / segLen
        }
        // (tx[N-1]/tz[N-1] = forward tangent of the last segment.)

        // FEAT-10: seal the ribbon across a DEGREE-2 run join. The ribbon cross-section frame is
        // runProfile.tx/tz; at the join the two runs' last-segment directions kink, so their ±halfWidth
        // edge vertices don't meet → an outside-of-bend wedge (terrain shows through), even though the
        // centerline is continuous. Both runs blend their endpoint tangent over roadJoinWeldLength toward
        // the BISECTOR of the two built away-tangents (a mitre), so the end cross-sections COINCIDE.
        // The target comes from the routed points (_graphNodeStrands), never the node-to-node chord: the
        // v2 router does not leave a node along that chord (median 20°, up to 105° off), and aiming there
        // twisted the ribbon's first 6 m into a bow-tie (owner capture 1792452228448, 72° twist).
        // ≥3-way nodes and >120° elbows get no weld: a junction pad covers the end (cutback 10 m > 6 m).
        // BUG-153: the weld is kept on the profile too — runFrameAt re-applies it on the analytic tangent.
        let weld = null
        {
            const Rw = p.roadJoinWeldLength
            const weldDir = (id, isStart) => {
                if (!id) return null
                const st = this._graphNodeStrands(id)
                if (st.length !== 2) return null
                const own = st.find(s => s.key === runKey), oth = st[0] === own ? st[1] : st[0]
                if (!own || own.wx * oth.wx + own.wz * oth.wz > 0.5) return null   // kink > 120°: pad elbow
                const ax = own.wx - oth.wx, az = own.wz - oth.wz, L = Math.hypot(ax, az), sg = isStart ? 1 : -1
                // BUG-230: `bare` = no connector covers this join (the BUG-90 `inside` / bank-mean test in
                // _runEndpointJunctions); physics then frames on this weld too (_refineFrame), as the ribbon does.
                const kink = Math.PI - Math.acos(Math.max(-1, Math.min(1, own.wx * oth.wx + own.wz * oth.wz)))
                const kinkMin = p.roadJunctionKinkDeg * Math.PI / 180
                return { x: sg * ax / L, z: sg * az / L, bare: kink < DEG2_PLANE_KINK && !(kinkMin > 0 && kink > kinkMin) }
            }
            const wS = Rw > 0 ? weldDir(netEntry.cellA, true) : null
            const wE = Rw > 0 ? weldDir(netEntry.cellB, false) : null
            if (wS || wE) {
                const aS = arcPos[0], aE = arcPos[N - 1]
                weld = { wS, wE, aS, aE, Rw }
                for (let i = 0; i < N; i++) {
                    let bx = tx[i], bz = tz[i]
                    const dS = arcPos[i] - aS
                    if (wS && dS < Rw) { const t = 1 - dS / Rw, f = t * t * (3 - 2 * t); bx += (wS.x - bx) * f; bz += (wS.z - bz) * f }
                    const dE = aE - arcPos[i]
                    if (wE && dE < Rw) { const t = 1 - dE / Rw, f = t * t * (3 - 2 * t); bx += (wE.x - bx) * f; bz += (wE.z - bz) * f }
                    const L = Math.hypot(bx, bz) || 1e-8
                    tx[i] = bx / L; tz[i] = bz / L
                }
            }
        }

        // FEAT-10: flatten grade → nodeY near merged junction endpoints so crossing runs agree at the
        // node (no invisible collision step). Banking is camberProfile's (_buildCamberProfile runs the
        // camber half of the same blends), so this profile carries no camber.
        this._applyJunctionBlend(runKey, arcPos, gradeY, null, pts)
        // FEAT-07 Step 2: same flatten at AT_GRADE mid-span crossings (both strands → one shared node Y).
        this._applyMidspanJunctionBlend(runKey, arcPos, gradeY, null)
        // FEAT-392: a steep stub end held level (the last word on its grade: nothing meets a leaf end).
        const turn = this._applyStubTurnaround(runKey, arcPos, gradeY, netEntry)

        // FEAT-81: tangents for the C¹ profile, on the FINAL gradeY (post-blend).
        const gradeM = _profileTangents(arcPos, gradeY)
        return { arcPos, gradeY, gradeM, tx, tz, weld, turn }
    }

    /**
     * BUG-153: the RIBBON's cross-section frame at run arc `arcS` — runProfile's sample, with tx/tz replaced by
     * the tangent physics projects onto: the run's exact analytic centerline at the true arc (the corner-facet
     * fix, _refineFrame). runProfile.tx is the INCOMING chord, linearly interpolated, so on a curve it trails the
     * true tangent by up to a chord's whole turn (9.5° per 4 m chord at R 24 m); every section built on it tilted
     * against the surface the wheel rides by grade × lat × tan(lag) — ~0.1 m at the pavement edge just past
     * junction mouths, where legs bend into the node on slopes (BUG-149's leg lip). In a BUG-53 band (offCurveSpans
     * ± 0.5 m) it is the band's continuous frame, the one physics' _bandRefine projects onto (BUG-154); with no
     * centerline the chord tangent stands. FEAT-10's degree-2
     * join seal is re-applied on top: the same weld directions, the same smoothstep over roadJoinWeldLength, so
     * two welded runs' end sections still coincide.
     * EVERY reader that draws or rebuilds the ribbon's edge takes this frame — the sweep (road-mesh
     * _ribbonSection), the pad mouths and ring (_junctionMouths, _ringHasMouth: the BUG-82 weld), the crotch walk,
     * the deg-2 connector mouths and lead-ins, and the leg deck under a pad (_legDeckTop). runProfile.tx stays the
     * chord tangent for everything else (curvature, the tunnel tube and portals, the lip frames).
     */
    runFrameAt(arcS, runKey, out) {
        const r = this.runProfile(arcS, runKey, out)
        this._ribbonTangentAt(arcS, runKey, r)
        return r
    }

    // runFrameAt's tangent alone, written into out.tx / out.tz (left as they are with no centerline: the chord tangent
    // runProfile already put there). PERF-43: _legDeckTop's Newton walk reads only the tangent, and the profile sample
    // runFrameAt also takes (a binary search and an interpolation) was a third of each step.
    _ribbonTangentAt(arcS, runKey, r) {
        const e = this._network?.get(runKey)
        if (!e || !e.centerline || !(e.centerline.length > 1e-6) || !e.clArc || !e.polyCum) return r
        const a = arcS + (e.arcOrigin ?? 0)
        let bx, bz
        if (this._inBand(e, a)) {
            const f = this._bandFrameAt(e, a, this._bandOut ??= {})   // BUG-154: the band's continuous frame, physics' own
            bx = f.tx; bz = f.tz
        } else {
            const t = e.centerline.tangentAt(_interpArcTable(e.polyCum, e.clArc, a, e._clHint ?? _hintOn(e, '_clHint')))
            bx = t.x; bz = t.z
        }
        const w = this._runProfileCache.get(runKey)?.weld
        if (w) {
            const dS = arcS - w.aS, dE = w.aE - arcS
            if (w.wS && dS < w.Rw) { const u = 1 - Math.max(0, dS) / w.Rw, f = u * u * (3 - 2 * u); bx = bx * (1 - f) + w.wS.x * f; bz = bz * (1 - f) + w.wS.z * f }
            if (w.wE && dE < w.Rw) { const u = 1 - Math.max(0, dE) / w.Rw, f = u * u * (3 - 2 * u); bx = bx * (1 - f) + w.wE.x * f; bz = bz * (1 - f) + w.wE.z * f }
        }
        const L = Math.hypot(bx, bz) || 1e-8
        r.tx = bx / L; r.tz = bz / L
        return r
    }

    /**
     * Return the banking angle (radians) at continuous-run arc-position `arcS` for `runKey`.
     * D2 (plan 09-21): ONE slew-rate-limited profile per canonical run — ribbon sweep,
     * terrain carve, and physics all call this so visual == physics banking.
     *
     * Cache: keyed by runKey, invalidated when this._networkRev changes (the rev every per-run cache
     * keys off — see its declaration; _generation is the ribbon/carve REBUILD signal, not a cache key).
     * Query: O(log N) binary search — allocation-free in the inner loop (no new arrays).
     *
     * @param {number} arcS   — continuous arc-length position along the run (meters)
     * @param {string} runKey — canonical run key matching the network entry
     * @returns {number} banking angle in radians (positive = bank right on left turn)
     */
    camberProfile(arcS, runKey) {
        if (!runKey) return 0

        // Lazy-init the per-instance cache Map.
        if (!this._camberProfileCache) this._camberProfileCache = new Map()

        // Network-revision invalidation: rebuild if the network content changed since last build.
        const currentRev = this._networkRev
        const cached = this._camberProfileCache.get(runKey)
        if (cached && cached.rev === currentRev) {
            // Fast path: binary-search and interpolate.
            return _interpolateCamber(cached.arcPos, cached.camberRad, arcS)
        }

        // (Re)build the profile for this run — first dropping every stale-rev entry (never served).
        if (this._camberProfileCacheRev !== currentRev) { this._camberProfileCache.clear(); this._camberProfileCacheRev = currentRev }
        const profile = this._buildCamberProfile(runKey)
        if (!profile) return 0

        this._camberProfileCache.set(runKey, { rev: currentRev, ...profile })
        return _interpolateCamber(profile.arcPos, profile.camberRad, arcS)
    }

    /**
     * P0 — Continuous per-run profile sampler (plan 09-25).
     * Returns gradeY/tx/tz sampled at run-global arc-position `arcS` for `runKey`.
     *
     * ONE source, ONE arc domain. Both sides of any tile/chunk seam resolve to the same arcS,
     * so anything read by arcS is C0 by construction — seam-continuity is guaranteed.
     *
     * Cache: lazy-init `this._runProfileCache` Map, entries keyed by runKey carrying
     *   { rev, arcPos, gradeY, gradeM, tx, tz }.
     * Invalidation: rebuilt when `this._networkRev` differs from the stored rev (same discipline
     *   as camberProfile / _camberProfileCache).
     * Query: ONE binary search on arcPos via _interpolateRunProfile, O(log N) per call.
     * Allocation: the returned object { gradeY, tx, tz } is the ONLY allocation
     *   per query. Signature optionally accepts a caller-provided `out` object to avoid it.
     *
     * @param {number} arcS   — run-global arc-length position (meters)
     * @param {string} runKey — canonical run key matching the network entry ("g:<idA>:<idB>")
     * @param {object} [out]  — optional reusable { gradeY, tx, tz } to write into
     * @returns {{ gradeY: number, tx: number, tz: number }}
     *   gradeY    — routed centerline Y (meters)
     *   tx / tz   — unit XZ forward tangent components (banking is camberProfile()'s)
     *   Falls back to zeroed sample { gradeY:0, tx:1, tz:0 } for unknown/empty run.
     */
    runProfile(arcS, runKey, out) {
        const result = out ?? { gradeY: 0, tx: 1, tz: 0 }

        if (!runKey) {
            result.gradeY = 0; result.tx = 1; result.tz = 0
            return result
        }

        // Lazy-init per-instance cache.
        if (!this._runProfileCache) this._runProfileCache = new Map()

        const currentRev = this._networkRev
        const cached = this._runProfileCache.get(runKey)
        if (cached && cached.rev === currentRev) {
            // Fast path: ONE binary search, interpolate the arrays.
            return _interpolateRunProfile(
                cached.arcPos, cached.gradeY, cached.gradeM, cached.tx, cached.tz,
                arcS, result, cached.hint
            )
        }

        // (Re)build profile for this run — first dropping every stale-rev entry (never served).
        if (this._runProfileCacheRev !== currentRev) { this._runProfileCache.clear(); this._runProfileCacheRev = currentRev }
        const profile = this._buildRunProfile(runKey)
        if (!profile) {
            // BUG-14 secondary: runKey not found in this._network — _tiles/_network desync.
            // This can happen when queryNearest returns a runKey that has already been evicted
            // from this._network by a re-stream. Fail loud so the caller can diagnose (D-16).
            // Do NOT silently snap gradeY to 0 (that would pull the truck underground).
            if (runKey) console.warn(`[road] runProfile: runKey "${runKey}" not in _network (desync) arcS=${arcS.toFixed(1)}`)
            result.gradeY = 0; result.tx = 1; result.tz = 0
            return result
        }

        this._runProfileCache.set(runKey, { rev: currentRev, ...profile, hint: { lo: 0 } })
        return _interpolateRunProfile(
            profile.arcPos, profile.gradeY, profile.gradeM, profile.tx, profile.tz,
            arcS, result
        )
    }

    /**
     * Invoke `cb(t)` for every t∈(0,1) at which the linear segment [v0,v1] crosses an
     * integer multiple of `step` (a tile boundary on one axis). No allocation.
     * @param {number} v0 — segment start coordinate (x or z)
     * @param {number} v1 — segment end coordinate
     * @param {number} step — CHUNK_SIZE
     * @param {(t:number)=>void} cb
     */
    _collectCrossings(v0, v1, step, cb) {
        if (v0 === v1) return
        const lo = Math.min(v0, v1), hi = Math.max(v0, v1)
        // First boundary strictly greater than lo.
        let k = Math.floor(lo / step) + 1
        let boundary = k * step
        while (boundary < hi - 1e-9) {
            const t = (boundary - v0) / (v1 - v0)
            if (t > 1e-9 && t < 1 - 1e-9) cb(t)
            k++
            boundary = k * step
        }
    }

    /**
     * De-duplicate a sub-polyline's coincident control points, assign it to the tile containing
     * its midpoint, build its centripetal Catmull-Rom spline, and store it in `this._tiles`.
     * Skips sub-polylines that collapse to < 2 distinct points.
     * @param {THREE.Vector3[]} pts — a sub-polyline (one tile's slice of a network polyline)
     * @param {string} runKey — parent network-run key
     */
    _assignSlice(pts, runKey, arcSHead = 0, arcSTail = 0) {
        // Centripetal divide-by-zero guard: drop consecutive coincident control points.
        const clean = []
        for (const p of pts) {
            const last = clean[clean.length - 1]
            if (!last || Math.abs(last.x - p.x) > 1e-6 || Math.abs(last.y - p.y) > 1e-6 || Math.abs(last.z - p.z) > 1e-6) {
                clean.push(p)
            }
        }
        if (clean.length < 2) return

        // Assign by midpoint tile (a slice lies within one tile by construction, since it was cut
        // at every boundary crossing; the midpoint is an unambiguous, deterministic representative).
        const mid = clean[(clean.length / 2) | 0]
        const tileX = Math.floor(mid.x / CHUNK_SIZE)
        const tileZ = Math.floor(mid.z / CHUNK_SIZE)
        const key = `${tileX},${tileZ}`

        // Orient the slice WEST→EAST (increasing x): getPoint(0.0)=west end, getPoint(1.0)=east end.
        // queryNearest's tangent / camberSign convention (WR-04) is expressed in this sweep frame.
        const head = clean[0], tail = clean[clean.length - 1]
        const reversed = (tail.x < head.x)
        if (reversed) clean.reverse()

        // BUG-10 camber continuity: arcS0/arcS1 = the RUN-arc-length at this slice's oriented u=0 and
        // u=1 endpoints. arcSHead/arcSTail are the run-arc at the original (pre-orientation) head/tail
        // (arcSHead < arcSTail since the run is walked in order). After the W→E reversal, the u=0 end
        // is the original tail. Consumers compute arcS(u) = arcS0 + (arcS1−arcS0)·u (the true run-arc,
        // monotonic in u even when the slice runs E→W) and camberSign = sign(arcS1−arcS0) to express
        // the run-frame signed camber in this slice's sweep frame.
        const arcS0 = reversed ? arcSTail : arcSHead
        const arcS1 = reversed ? arcSHead : arcSTail

        // Phase B (BUG-12 fold fix): sample the run's EXACT primitive centerline instead of re-fitting
        // these control points with overshooting centripetal Catmull-Rom. Map this slice's owner-
        // origined run-arc [arcS0, arcS1] to centerline arc by fraction of polyArc (both endpoints of a
        // tile-boundary cut map to the SAME fraction from each side → seam C0 preserved). Y is carried
        // from `clean` (already graded) so gradeY/camber agreement is unchanged; only XZ stops folding.
        // Fallback to Catmull-Rom for edge fragments with no centerline (tiny truncated bits).
        const entry = this._network.get(runKey)
        // BUG-53: inside an offCurveSpan (a promoted T's departure band, a shove's deflection) the
        // points are not on the run's primitive centerline, so the slice must sweep from the points
        // (Catmull-Rom fallback) or the ribbon follows the old line off the carve.
        let cededHere = false
        if (entry && entry.offCurveSpans) {
            const ao = entry.arcOrigin ?? 0
            const lo = Math.min(arcSHead, arcSTail) + ao, hi = Math.max(arcSHead, arcSTail) + ao
            cededHere = entry.offCurveSpans.some((csp) => hi > csp.s0 + 1e-6 && lo < csp.s1 - 1e-6)
        }
        let spline
        if (!cededHere && entry && entry.centerline && entry.centerline.length > 1e-6 && entry.polyCum) {
            // Map this slice's owner-origined arcS endpoints to centerline arc through the run's exact
            // polyline→centerline correspondence table (built in _streamNetwork by sequential
            // projection). arcS + arcOrigin = run polyline cumulative-XZ arc = the table's polyCum key.
            // A tile-boundary cut has one arcS shared by both adjacent slices → identical centerline arc
            // → seam C0 preserved. clean carries the graded Y (overlaid by CenterlineCurve).
            const arcOrigin = entry.arcOrigin ?? 0
            const s0 = _interpArcTable(entry.polyCum, entry.clArc, arcS0 + arcOrigin)
            const s1 = _interpArcTable(entry.polyCum, entry.clArc, arcS1 + arcOrigin)
            spline = new CenterlineCurve(entry.centerline, s0, s1, clean)
        } else {
            spline = new THREE.CatmullRomCurve3(clean, false, 'centripetal', 0.5)
        }
        let arr = this._tiles.get(key)
        if (!arr) { arr = []; this._tiles.set(key, arr) }
        arr.push({ spline, points: clean, runKey, arcS0, arcS1, bb: null })   // bb: queryNearest's lazy XZ sample box
    }

}
