// FEAT-423 (DEC-838): what a road is made of. The choice of which roads are loose is src/road-surface.js.

// THE TWO KNOBS of how much of the network is loose. They pull against each other: most roads have a steep bit somewhere, so
// at a 15 % grade limit only about 10 % of the network qualifies.
export const LOOSE_MAX_GRADE = 0.20   // rise / run over the steepest 20 m of a gravel or dirt road ("Can't be too steep")
export const LOOSE_SHARE = 0.20       // of the region's road length ("~20% of total network")

export const LOOSE_MIN_M = 150        // a shorter road is not worth a change of surface
export const LOOSE_DIRT = 0.4         // the chance a loose road is dirt, not gravel [DEFAULT]
/** The places a player must reach, whose roads stay paved. */
export const PAVED_POIS = ['foodVendor', 'momsHouse', 'larrysHouse', 'gasStation', 'autoShop']

// The tire on loose ground (tire.js tireOn lays these over the vehicle's own curve numbers). C and E are a published gravel
// curve's: Tavernini et al., "Minimum time cornering: the effect of road surface and car transmission layout" (2013), as
// tabled in Ajanovic et al., arXiv 1907.07825. That curve has almost no fall past its peak, so a gravel slide is easy to hold.
// B is NOT the published 1.53 (a tenth of that paper's tarmac stiffness): it is set so the curve is 97 % built where the tire
// lets go, 1.5 × the slip it lets go at on asphalt (34° against 24°: tan α · L / vRef = 0.27 against 0.18). At 10° it carries
// about half its grip where asphalt carries 87 %. D makes the force at the let-go point exactly μ.
const LOOSE_TIRE = { pacejkaB: 7.1, pacejkaC: 1.0901, pacejkaE: -0.95084, pacejkaD: 1.0312, tireBreakawaySlip: 0.27 }

/**
 * grip   × the tire's friction (frictionCoeff 0.8): dry figures. New asphalt is exactly 1. Gravel is never under dirt (DEC-880,
 *        owner 2026-12-24; it was 0.75): μ 0.67 on a Standard tire, 0.61 on an Old one. Measured roads: 0.5-0.65 loose, 0.6-0.7 packed.
 * roll   × rollingResistanceCoeff (0.015): gravel about 0.025, dirt about 0.035.
 * loose  the tire's own loose-ground share applies too (data/parts.js `looseGrip`).
 * tire   a loose road's own curve; a worn tire also loses less there (damage.js tireMuAtZeroLoose).
 * kind   what the road shader draws: 0 asphalt, 1 gravel, 2 dirt (road-mesh.js aMark).
 */
export const SURFACES = {
    new:    { id: 'new',    kind: 0, grip: 1,    roll: 1 },
    aged:   { id: 'aged',   kind: 0, grip: 0.97, roll: 1 },
    old:    { id: 'old',    kind: 0, grip: 0.92, roll: 1 },
    gravel: { id: 'gravel', kind: 1, grip: 0.85, roll: 0.025 / 0.015, loose: true, tire: LOOSE_TIRE },
    dirt:   { id: 'dirt',   kind: 2, grip: 0.85, roll: 0.035 / 0.015, loose: true, tire: LOOSE_TIRE },
    // Off the road: only the tire's loose-ground share. Its own grip, curve and rolling stay asphalt's, as they always were.
    ground: { id: 'ground', kind: 0, grip: 1,    roll: 1, loose: true },
}
/** The asphalt's age by its road-quality.js value: the tiers of the paint and the look (road-mesh.js). */
export const NEW_ABOVE = 0.66
export const asphaltOf = (q) => q >= NEW_ABOVE ? SURFACES.new : q >= 0.33 ? SURFACES.aged : SURFACES.old

// The edge of a gravel or dirt road (DEC-901, road.js edgeDrop): rolled off across its outer quarter, so it runs into the verge.
export const LOOSE_EDGE_LIP = 0.03    // m it still stands over the dirt beside it (asphalt: roadClearanceMargin, 0.15), or the ground's mesh shows through
export const LOOSE_EDGE_FADE = 8      // m along the road to come back up to a junction's mouth or a driveway

// Potholes (src/road-potholes.js, DEC-846), asphalt only. Each side of the road is cut into cells along it and a cell holds one
// hole or none; its chance is HOLE_MAX_CHANCE x (how far the asphalt's quality is under NEW_ABOVE, 0..1) squared. Per lane that is
// a hole about every 25 m on the worst road, 40 m on the average old one, 300 m on the average aged one, and none on new.
export const HOLE_CELL_M = 14
export const HOLE_MAX_CHANCE = 0.6
export const HOLE_CHIPPED = 0.7       // the share that is the wide shallow kind
/**
 * r      m, the rim's radius · depth  m, at the floor (less where the road's own waviness already dips)
 * flat   the level floor's share of the radius · shade  x the asphalt's colour on the floor
 * chipped: the top coat came off. sunk: a soft spot under the asphalt went down.
 */
export const HOLE_KINDS = {
    chipped: { r: [0.42, 0.75], depth: [0.03, 0.05], flat: 0.7,  shade: 0.55 },
    sunk:    { r: [0.22, 0.35], depth: [0.07, 0.11], flat: 0.4,  shade: 0.45 },
}
