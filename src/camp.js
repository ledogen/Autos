// ── FEAT-45: dispersed camping zones ───────────────────────────────────────────────────────
//
// A dispersed-camping ZONE (a "camping area") is a permission, not a place: a stretch of road
// (BLM/forest-service style) beside which pulling off and sleeping is allowed. It carries no quality
// judgment at all — how good a given spot is comes from the LIVE grading in Phase D (flatness /
// view / shade / water), never from the zone.
//
// A ZONE IS ONE CONTINUOUS RUN OF ROAD (FEAT-299, DEC-437). It was a disc laid over the network, and
// a disc broke into several pieces wherever roads crossed its rim. Now each zone is grown along the
// planners' roads from a seed point to a target length (growArea): every road within some driving
// distance of the seed, so it is one piece by construction and carries on down every leg of a
// junction it meets. The target is campAreaMeanM ± campAreaVar, rolled per zone.
//
// THE WINDOW-INVARIANCE RULE (SM-INV-12, and the poi.js discipline restated): a zone's SEED (whether
// a cell has one, where, and its size roll) may depend ONLY on the seed and the macro cell it was
// rolled in. The region clip is a POST-FILTER in build() — see the comment there — exactly as
// PoiSystem.build() clips its POIs. The run itself is grown over the region's built network in
// growAreas(), a region-build pass as cold as that network (the POI roster reads it the same way):
// nothing of it is saved, a resume rebuilds it.
//
// WHAT THE PLAYER SEES: the run's road, as a yellow casing on the 2D map (map2d._drawCampZones), and
// camping is tethered to within `campRoadEdgeM` of the road edge — the player is not meant to wander
// off-road hunting spots. zoneAt() is that corridor: within the tether of the run's road.
//
// MOM'S HOUSE IS NOT A CAMP (FEAT-60, owner 2026-08-05). It is a POI — a sited building on a
// lay-by, one per region, placed by the roster in poi.js and wearing a trailer model. All this
// module does for it is lend it the sleep path, because a bed is a bed and there was no reason to
// write sleeping twice. So: `_moms` holds her parking spot (FEAT-318: the box poi.js gives her, handed in to
// build(), never derived here), `atMoms()` gates her doorstep, and nothing about camping's zone permission,
// road tether, pad digging or vibe grading applies to the place. FEAT-45 originally pinned her to
// the region center as a stand-in, which is how the world briefly had two mom's houses several
// hundred meters apart — one on the map, one with the trailer on it.
//
// Isolation discipline (the story.js / poi.js / day.js rule): no THREE, no worldgen imports.
// Everything arrives through the `deps` adapter main.js hands us.

import { hash32, mulberry32, clamp01 } from './seed.js'
import { runLog } from './run-log.js'   // FEAT-242: the opt-in run log (every hook is behind runLog.on)

const MOMS_SLACK = 0.3   // m — her spot grows by this for the knock: main.js PARK_SLACK, a wheel over the line still counts

/**
 * Tunables. Zone siting + the road tether only — none of this may ever enter RANGER_PARAMS
 * (a camp* key landing in it would re-route the whole world for a camping knob). Same reason
 * POI_PARAMS and DAY_PARAMS stand apart.
 */
export const CAMP_PARAMS = {
    campCellM:      1024,   // m — macro cell; one zone seed roll per cell
    campZoneChance: 0.26,   // P(a cell carries a zone) — the FEAT-45 density, kept by FEAT-299
    campAreaMeanM:  930,  // m of road in a zone, mean — FEAT-299: the measured median of the old discs
    campAreaVar:    0.5, // ± fraction: a zone's target is mean × (1 ± var), uniform, rolled per zone
    campReachM:     2000,   // m — FEAT-164: the longest drive from any road in the region to a camp zone;
                            // growAreas adds zones until it holds (owner 2026-11-05: "i like the 2000m
                            // spacing between camping zones best")
    campRoadEdgeM:  40,    // m past the shoulder edge that dispersed camping is allowed (owner
                            // 2026-07-31: was 20 — the wider tether roughly doubles the siting
                            // ray's candidate ladder, so watch the re-grade cost if widened again).
                            // FEAT-182: in a run the equipped pack's `reachM` replaces it (reachM());
                            // this is the reach with no pack to ask (headless).

    // ── The site (Phase D) ────────────────────────────────────────────────────────────────────
    campPadHalfM:    3,     // m — half-extent of the camp bench: a 6 m pad, RATIFIED
    campPadGapM:     0.6,   // m — gap from the shoulder edge to the pad's near side (poiPadGap's twin)
    campShadeR:      10,    // m — tree-count reach for the shade score (owner, 2026-07-30: shade
                            // reads a wider ring than flatness — a pine 8 m off still shades the pad)
    campMaxUnevenM:  1.2,   // m — spread at/above which the flatness SCORE bottoms out at zero.
                            // (Was also the campable gate; split 2026-07-31 — see campGateUnevenM.
                            // 0.6 → 0.9 same day: the score curve was too strict — ordinary decent
                            // ground was reading as mediocre. 0.9 → 1.2 owner 2026-10-19, with the
                            // gate, so a bad campsite stays a real step up from the truck.)
    campGateUnevenM: 1.5,   // m — spread above which a site is NOT campable at all (owner,
                            // 2026-07-31: the shared 0.6 floor made even a crappy site too hard to
                            // find on hilly ground; 1.2 → 1.5 2026-10-19). Between the two, a site
                            // camps at zero flatness credit — extra flatness is still rewarded on
                            // the same curve.
    campShadeFullN:  5,     // trees inside the shade ring that earn FULL shade credit (owner: 5
                            // over the 10 m ring — 3 was tuned for the old 6 m reach)
    campWaterR:      50,    // m — how far out water still counts for anything, and the "fishable"
                            // reach (owner 2026-10-19: 30 → 50). ponytail: _streamScan keeps 5×8
                            // probes, so its outer ring is ~39 m between spokes — a narrow stream
                            // grazing the far edge can slip through; add rings if that shows up.
    campWaterBestM:  5,     // m — at or inside this, full water credit (camping ON the bank is best)

    // ── The view (the field-of-vision scan — see skylineView) ─────────────────────────────────
    campViewR:        2000, // m — outer reach of the scan. "Extremely far away" has to mean km, not
                            // hundreds of meters, or a hillside 600 m off reads as a vista.
    campViewFarM:     1200, // m — distance at which terrain counts as fully far away. Terrain nearer
                            // than this scores in proportion, so 60 m of hillside is worth ~nothing.

    // THE SCAN SEES FURTHER THAN THE GAME DRAWS, DELIBERATELY AND FOR NOW (owner, 2026-08-01; see
    // FEAT-56). The scan samples rawHeightWorld, which is analytic and defined everywhere, so it
    // scores mountains that are never rendered: the terrain mesh ends at the chunk ring (~160 m on
    // Normal, ~288 m on Ultra), FogExp2 at 0.006 is 96% opaque by 300 m, and the camera far plane
    // clips at 1000 m. campViewFarM 1200 is therefore PAST the far plane. The far half of this
    // judgment is real terrain the player cannot yet see, and the score is knowingly ahead of the
    // renderer — FEAT-56 is what closes the gap. Do not "fix" it by shrinking the scan to the fog:
    // that reduces an epic view to "you can see 200 m", which is not the thing being scored.
    campViewNearM:    12,   // m — first sample. Nearer than this is the pad itself, not the view.
    campViewAz:       12,   // azimuths (every 30°)
    campViewSteps:    18,   // samples per azimuth, GEOMETRICALLY spaced near→far: occlusion is
                            // decided by near ground, so that is where the resolution belongs.
    campViewEyeM:     5,    // m — probe height (owner, 2026-08-01). NOT an eye height: nobody sits
                            // welded to the pad, and a handful of steps to the edge of the clearing
                            // is part of camping there. 5 m buys back roughly that much, in the one
                            // variable a single-point scan has to spend it in.
    campViewFovDeg:   20,   // ° — the field of vision judged, above and below level. Everything
                            // steeper than this down is the ground at your feet and everything
                            // steeper up is the sky or a wall you are not looking at.
    campViewShapeLo:  0.05, // the response curve on the raw far-fraction: at/below LO the view scores
    campViewShapeHi:  0.22, // 0, at/above HI it scores 1, smoothstepped between. LO is what makes a
                            // mediocre outlook worth nothing instead of a third of a segment; HI is
                            // what keeps a genuinely big view REACHABLE rather than asymptotic.
                            //
                            // BOTH ARE MEASURED, NOT CHOSEN, AND THE POPULATION THEY ARE MEASURED
                            // OVER IS THE WHOLE POINT (2026-08-01, seeds 1/6/42). Calibrated against
                            // the whole map the window is p50 0.125 / max 0.67 — and camping it is
                            // then nearly impossible to max, because FLAT GROUND AND BIG VIEWS ARE
                            // ANTICORRELATED: flat ground is valley floor. Over CAMPABLE ground only
                            // (spread ≤ campGateUnevenM, ~7% of the map) the same statistic runs
                            // p50 0.08 · p90 0.165 · best ~0.26–0.41. The score's job is to rank
                            // campsites against each other, so the campable population is the right
                            // denominator and these two are set on it. Re-measure over CAMPABLE
                            // ground before moving either.
}

// Vibe weights, RE-RATIFIED 2026-08-01 as the bar's FOUR segments: flatness 40%, view 15%, shade
// 20%, water 25%. (Was flat 50 / shade 30 / water 20 before the view segment landed.) They are the
// max widths of the stacked bar as well as the score weights, so the bar IS the score — a full
// flatness segment is visibly two fifths of the bar because flatness is two fifths of the judgment.
// Keep the four in the bar's left-to-right order; index.html and _renderVibeBar assume it.
export const VIBE_W = { flat: 0.4, view: 0.15, shade: 0.2, water: 0.25 }

// The vibe assist from packed camp gear (items.md §2b; FEAT-66). Each segment an item `fills` gets
// its WHOLE deficit back — the awning and the tarp shade a treeless site fully (owner, 2026-11-02) —
// and every assist together stays under the ruled cap (2026-10-20). Applied to the CHOSEN site only,
// never inside the hunt (_gradeFlat/_gradeAmenity): boosting there would steer which spot is picked.
// Inert on a site already good at that thing, so the place still sets the ceiling (SM-INV-6).
export const VIBE_ASSIST_CAP = 0.3

/** Per-segment assist { shade: 0.2, … } for a graded site and the Set of segments packed gear fills. */
export function vibeAssist (site, fills) {
    const out = {}
    let left = VIBE_ASSIST_CAP
    for (const seg of fills) {
        out[seg] = Math.min(left, Math.max(0, VIBE_W[seg] - (site?.[seg + 'Score'] ?? 0)))
        left -= out[seg]
    }
    return out
}

/** FEAT-400: a site's score as its four parts, whole percents { flat, view, shade, water } that add up to exactly the camp card's
 *  "Camp Vibe N%" (each is the running total's floor less the one before). `assist`: vibeAssist's. */
export function vibeParts (site, assist = {}) {
    const out = {}
    let sum = 0, shown = 0
    for (const k of Object.keys(VIBE_W)) {
        sum += (site[k + 'Score'] ?? 0) + (assist[k] ?? 0)
        const upTo = Math.floor(sum * 100 + 1e-9)
        out[k] = upTo - shown; shown = upTo
    }
    return out
}

// Grading lattice: 5×5 over the 6 m square (1.5 m spacing). Enough to catch a rock ledge or a ditch
// lip without turning a 10 Hz poll into a terrain-sampling loop.
const GRADE_N = 5

// ── THE SITING RAY (owner's post-drive pass, 2026-07-30) ──────────────────────────────────────
// Grading the ONE spot just off the shoulder made every camp land on the shoulder ("pretty, not
// vibey"), and on hilly ground it declared most of a zone uncampable because the single spot it
// looked at happened to be the road's own cut slope. So the site is now chosen by casting a ray
// straight out from the road edge on the driver's side and grading a ladder of candidates along it.
// Since FEAT-309 (DEC-452) a ladder runs out on EACH side of the road and the better one wins.
//
//   CAMP_RAY_STEP_M  spacing of the candidates (≈21 of them over the 40 m tether)
//   CAMP_RESAMPLE_M  how far the truck must move before the ladder is re-graded
//
// THE MEMO IS A DISTANCE, NOT A GRID. Quantizing the query position (snapping it to a lattice) would
// be the cheaper-looking memo and it is the project's standing footgun: worldgen queries must never
// be fed a rounded position (PERF-24/25's never-quantize-the-query lesson), because two truck
// positions 10 cm apart would then grade DIFFERENT ground and the score would pop as you crept. So
// the memo holds the exact position the ladder was graded at and re-grades once the truck has left a
// CAMP_RESAMPLE_M ball around it — same query, just less often. The road SIDE is not part of the key:
// both sides are graded each time (FEAT-309), so crossing the centerline inside the ball changes no site.
const CAMP_RAY_STEP_M = 2
const CAMP_RESAMPLE_M = 1.5
// items.md §2c (owner, 2026-10-16): no pack reaches further than this past the shoulder.
const CAMP_REACH_CAP_M = 120

// THE PAD MUST CLEAR EVERY ROAD, NOT JUST ITS OWN (owner, 2026-10-01 capture, seed 335938443). The
// ray is cast off the NEAREST road, and the setback lat0 keeps the pad off that road by
// construction — but nothing kept it off a DIFFERENT one. At a junction or beside a spur the ray
// runs straight across the other leg, and a flat rung there won: the pad landed 2.3 m from the
// spur's centerline, i.e. on its asphalt. So every rung is checked against the whole network with
// the same setback (halfWidth + shoulder + padGap + padHalf): no centerline of ANY road may come
// nearer than that. A rung that fails is not a site, exactly like a rung off the terrain; a ray
// with no surviving rung yields no pad, so "make camp" is simply not offered there.
//
// The tolerance lets the near rung's OWN road through — it sits at exactly lat0 from it on a
// straight. On the inside of a bend the own road comes closer than lat0 and that rung is rejected,
// which is correct: its bench would bite into the shoulder.
const CAMP_ROAD_CLEAR_TOL_M = 0.25

// THE COVERAGE (FEAT-299). The disc layer was tuned to ~20% of the map's AREA (owner-ratified, FEAT-45);
// a zone is road now, so what it covers is road. The cell chance stayed and the mean target is the
// measured median road length of the old discs (930 m), so a zone is the size a typical disc was.
// MEASURED (test/camp-area-census.mjs, 400 random regions, 2026-11-21): the discs held a median 25 % of
// a region's road (mean 26 %, their road per zone right-skewed: mean 1181 m), the runs 22 % (mean 23 %),
// 9.2 zones a region against 8.9.

/**
 * How epic the outlook from (x,z) is, 0..1 — the raw view score, before VIBE_W.view scales it.
 *
 * THE DEFINITION (owner, 2026-08-01): a good view is one where the MAJORITY OF YOUR FIELD OF VISION
 * is looking at terrain that is extremely far away. Everything below follows from that sentence, and
 * it is worth being precise about what it replaced, because the two sound alike and are not.
 *
 * The first cut scored AZIMUTHAL openness — how many compass directions were unobstructed. That is
 * the wrong axis, and a flat plain is the proof: every direction is open and sees for kilometers, so
 * it scored well, while what you would actually be looking at is grass 40 m from your boots with the
 * whole distance crushed into a hairline at the horizon. Field of vision is ANGULAR, so the scan is
 * angular: each azimuth is marched outward, and each visible sample is credited with the SLICE OF
 * VERTICAL ANGLE it fills, weighted by how far away it is. Near ground subtends a great deal of
 * angle and is worth nothing; a distant range subtends little but is worth full marks. The score is
 * that angular average — literally "what fraction of what you are looking at is far away".
 *
 * Consequences worth knowing before retuning:
 *   · campViewFovDeg clips the band to ±20° of level. Below that is the ground at your feet, which
 *     no one counts as their view, and above it is sky or a wall you are not looking at. Without the
 *     clip a summit scores badly, because the mountainside beneath you fills half the frame.
 *   · SKY IS NOT PENALIZED. The average is taken over the terrain-filled part of the band only.
 *     What ruins a view is near ground in your face, not the absence of anything — so a cliff edge
 *     with nothing but air in front reads as a view (and an azimuth with no terrain in band at all
 *     scores 1). What kills a direction is a hillside, which fills the band at close range.
 *   · The azimuths are a PLAIN MEAN. "Majority of your field of vision" is a majority claim, so a
 *     vista in one direction out of twelve should not carry the site. (The first cut weighted the
 *     best third and that is exactly what made it forgiving of mediocre spots.)
 *   · Visibility is the standard viewshed test — a sample counts only if nothing closer stands
 *     higher — so a near lip that hides the valley behind it costs you the valley.
 *
 * WHY AN ANALYTIC SCAN AND NOT A REAL RAYCAST. Casting rays at the streamed chunk meshes would
 * answer a different question every time the window moved — the score would depend on what happened
 * to be resident — and that is exactly the dependency SM-INV-12 forbids. This walks a HEIGHT
 * SAMPLER instead, so it is as pure as the sampler is: fed terrain.rawHeightWorld (pure noise, no
 * carve, no streaming) the answer is a function of (worldSeed, x, z) and nothing else.
 *
 * @param {(x:number,z:number)=>number} sampleH  height sampler, meters
 * @param {number} x
 * @param {number} z
 * @param {object} P  merged CAMP_PARAMS
 * @returns {number} 0..1
 */
export function skylineView (sampleH, x, z, P) {
    const R = Math.max(1, P.campViewR)
    const near = Math.max(1, Math.min(P.campViewNearM, R))
    const AZ = Math.max(1, P.campViewAz | 0)
    const STEPS = Math.max(2, P.campViewSteps | 0)
    const h0 = sampleH(x, z)
    if (!isFinite(h0)) return 0
    const eye = h0 + P.campViewEyeM
    const fov = P.campViewFovDeg * Math.PI / 180
    const farM = Math.max(1e-6, P.campViewFarM)
    const growth = Math.pow(R / near, 1 / (STEPS - 1))

    let sum = 0
    for (let a = 0; a < AZ; a++) {
        const ang = (a / AZ) * Math.PI * 2
        const dx = Math.cos(ang), dz = Math.sin(ang)
        let horizon = -Infinity   // running max ANGLE — the skyline this direction is stuck behind
        let prevA = -fov          // top of the band already accounted for; starts at the band floor
        let wSum = 0, fSum = 0    // angular weight, and that weight times farness
        let d = near
        for (let s = 0; s < STEPS; s++, d *= growth) {
            const hs = sampleH(x + dx * d, z + dz * d)
            if (!isFinite(hs)) break
            const aEl = Math.atan2(hs - eye, d)
            if (aEl <= horizon) continue          // hidden behind something closer
            horizon = aEl
            // This sample owns the band from the last skyline up to itself: that slice of the frame
            // is filled by terrain at distance d. Clipped to the judged band at both ends.
            const lo = Math.max(prevA, -fov)
            const hi = Math.min(aEl, fov)
            if (hi > lo) {
                const w = hi - lo
                wSum += w
                fSum += w * clamp01(d / farM)
            }
            if (aEl > prevA) prevA = aEl
            if (aEl >= fov) break                 // walled in: the rest of the band is behind this
        }
        // No terrain in the band at all ⇒ you are above everything in this direction. That is the
        // top of a cliff, not a bad view.
        sum += wSum > 1e-9 ? fSum / wSum : 1
    }

    // The response curve. Raw far-fractions bunch low (near ground is angularly enormous), so a
    // linear read would make every site a third of a segment and nothing would ever max out.
    const t = clamp01((sum / AZ - P.campViewShapeLo)
                      / Math.max(1e-6, P.campViewShapeHi - P.campViewShapeLo))
    return t * t * (3 - 2 * t)   // smoothstep
}

/** Multi-source Dijkstra over the roads `segs` from the node distances already in `dist` (filled in place).
 *  A linear-scan queue (mission.js graphDijkstra's shape): a region is a few dozen nodes. */
function driveDist (segs, dist) {
    const adj = new Map()
    for (const s of segs) for (const [k, to] of [[s.ka, s.kb], [s.kb, s.ka]]) {
        if (!adj.has(k)) adj.set(k, [])
        if (!dist.has(k)) dist.set(k, Infinity)
        adj.get(k).push({ to, w: s.L })
    }
    const queue = [...dist].filter(([, d]) => d < Infinity).map(([k, d]) => ({ k, d }))
    while (queue.length) {
        queue.sort((p, q) => p.d - q.d)
        const { k, d } = queue.shift()
        if (d > dist.get(k)) continue
        for (const e of adj.get(k) ?? []) {
            if (d + e.w < dist.get(e.to)) { dist.set(e.to, d + e.w); queue.push({ k: e.to, d: d + e.w }) }
        }
    }
    return dist
}

/** Sorted, merged copy of arc intervals `[[s0, s1], …]`. */
function mergeSpans (iv) {
    const out = []
    for (const [a, b] of [...iv].sort((p, q) => p[0] - q[0])) {
        if (out.length && a <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b)
        else out.push([a, b])
    }
    return out
}

/** The polyline of `pts` (arc `cum`) between arcs a < b. */
function arcSlice (pts, cum, a, b) {
    const at = (s) => {
        let i = 1
        while (i < cum.length - 1 && cum[i] < s) i++
        const t = clamp01((s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1))
        return { i, x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), z: pts[i - 1].z + t * (pts[i].z - pts[i - 1].z) }
    }
    const A = at(a), B = at(b), out = [{ x: A.x, z: A.z }]
    for (let i = A.i; i < B.i; i++) out.push({ x: pts[i].x, z: pts[i].z })
    out.push({ x: B.x, z: B.z })
    return out
}

/** Squared XZ distance from (x,z) to segment p→q, and the fraction along it of the nearest point. */
function segNear (p, q, x, z) {
    const dx = q.x - p.x, dz = q.z - p.z
    const t = clamp01(((x - p.x) * dx + (z - p.z) * dz) / ((dx * dx + dz * dz) || 1))
    return { d2: (p.x + t * dx - x) ** 2 + (p.z + t * dz - z) ** 2, t }
}

/**
 * FEAT-299 (DEC-437): one camping area, grown along the roads `segs` ({ka, kb, pts, cum, L, tun}: pts[0] sits
 * on ka, `tun` its bores) from the road point nearest `from`: every road within driving distance ρ of that
 * point, ρ found by bisection so the area holds `target` meters of road (a road piece smaller than that is
 * taken whole). A ball in driving distance is ONE piece by construction — every point's shortest drive to
 * the seed runs inside the ball — and at a junction it carries on down every leg: the junction is absorbed.
 * `spans` are the road it covers, per road; `lines` the same road minus its bores (you cannot camp in a
 * tunnel), the geometry zoneAt and the map read.
 *
 * @returns {{ x:number, z:number, L:number, len:number, spans:Array<{ka,kb,L,s0,s1}>,
 *             lines:Array<Array<{x,z}>>, bb:number[] } | null}
 */
export function growArea (segs, from, target) {
    let best = Infinity, si = -1, ss = 0, sx = 0, sz = 0
    segs.forEach((s, k) => {
        for (let i = 1; i < s.pts.length; i++) {
            const n = segNear(s.pts[i - 1], s.pts[i], from.x, from.z)
            if (n.d2 >= best) continue
            best = n.d2; si = k; ss = s.cum[i - 1] + n.t * (s.cum[i] - s.cum[i - 1])
            sx = s.pts[i - 1].x + n.t * (s.pts[i].x - s.pts[i - 1].x); sz = s.pts[i - 1].z + n.t * (s.pts[i].z - s.pts[i - 1].z)
        }
    })
    if (si < 0) return null
    const home = segs[si]
    const dist = driveDist(segs, new Map([[home.ka, ss], [home.kb, Math.min(home.L - ss, home.ka === home.kb ? ss : Infinity)]]))
    const cover = (rho) => {
        const out = []
        segs.forEach((s, k) => {
            const iv = [], dA = dist.get(s.ka), dB = dist.get(s.kb)
            if (dA < rho) iv.push([0, Math.min(s.L, rho - dA)])
            if (dB < rho) iv.push([Math.max(0, s.L - (rho - dB)), s.L])
            if (k === si) iv.push([Math.max(0, ss - rho), Math.min(s.L, ss + rho)])
            for (const [s0, s1] of mergeSpans(iv)) if (s1 > s0) out.push({ ka: s.ka, kb: s.kb, L: s.L, s0, s1, seg: s })
        })
        return out
    }
    const length = (sp) => sp.reduce((t, q) => t + q.s1 - q.s0, 0)
    let lo = 0, hi = Math.max(...[...dist.values()].filter(Number.isFinite)) + Math.max(...segs.map((s) => s.L))
    let spans = cover(hi)
    if (length(spans) > target) {
        // BUG-258 (B2): ρ to 1 cm, not 0.5 m. The area's road grows at (number of open fronts) × dρ, so a 0.5 m bracket left
        // a ball with three or more fronts up to ~1.5 m short of its target (seed 6 on B2: 655 of 656 m), outside ± 1 m.
        while (hi - lo > 0.01) { const mid = (lo + hi) / 2; if (length(cover(mid)) > target) hi = mid; else lo = mid }
        spans = cover(lo)
    }
    const lines = []
    for (const q of spans) {
        let s = q.s0
        for (const t of [...(q.seg.tun ?? [])].sort((p, r) => p.s0 - r.s0)) {
            if (t.s1 <= s || t.s0 >= q.s1) continue
            if (t.s0 > s) lines.push(arcSlice(q.seg.pts, q.seg.cum, s, t.s0))
            s = Math.max(s, t.s1)
        }
        if (q.s1 > s) lines.push(arcSlice(q.seg.pts, q.seg.cum, s, q.s1))
        delete q.seg
    }
    const bb = [Infinity, -Infinity, Infinity, -Infinity]
    for (const l of lines) for (const p of l) {
        bb[0] = Math.min(bb[0], p.x); bb[1] = Math.max(bb[1], p.x); bb[2] = Math.min(bb[2], p.z); bb[3] = Math.max(bb[3], p.z)
    }
    return { x: sx, z: sz, L: target, len: length(spans), spans, lines, bb }
}

/**
 * FEAT-164: the worst drive from any point of a road network to a camp zone, and where it is.
 * `segs` are the roads as `{ka, kb, pts, cum, L}` (end-node keys, the ka → kb polyline, its arc); a zone's
 * `spans` (growArea) are the road it covers. Multi-source Dijkstra over the nodes, each road seeding its
 * ends with the arc to its first / last covered point; then the worst POINT of each road: a zone-less
 * road's is (dA + dB + L) / 2, the stretch before its first covered point (dA + s0) / 2, a gap between
 * two covered stretches half the gap. A piece with no zone at all is Infinity, at a road's midpoint.
 * test/camp-reach.mjs measures the same thing independently.
 *
 * @returns {{ d:number, at:{x:number,z:number}|null }}
 */
export function campReach (segs, zones) {
    const on = new Map()   // road ka|kb → its covered arcs, every zone together
    for (const q of zones) for (const sp of q.spans) {
        const k = sp.ka + '|' + sp.kb
        if (!on.has(k)) on.set(k, [])
        on.get(k).push([sp.s0, sp.s1])
    }
    const dist = new Map()
    const spans = segs.map((s) => {
        const iv = mergeSpans(on.get(s.ka + '|' + s.kb) ?? [])
        if (!iv.length) return { s0: null }
        let gap = 0, gapAt = 0
        for (let i = 1; i < iv.length; i++) if (iv[i][0] - iv[i - 1][1] > gap) { gap = iv[i][0] - iv[i - 1][1]; gapAt = (iv[i][0] + iv[i - 1][1]) / 2 }
        const s0 = iv[0][0], s1 = iv[iv.length - 1][1]
        dist.set(s.ka, Math.min(dist.get(s.ka) ?? Infinity, s0))
        dist.set(s.kb, Math.min(dist.get(s.kb) ?? Infinity, s.L - s1))
        return { s0, s1, gap, gapAt }
    })
    driveDist(segs, dist)
    let d = 0, at = null
    segs.forEach((s, i) => {
        const { s0, s1, gap, gapAt } = spans[i], dA = dist.get(s.ka), dB = dist.get(s.kb)
        const consider = (v, arc) => {
            if (v <= d) return
            const j = s.cum.findIndex((c) => c >= arc)
            d = v; at = s.pts[j < 0 ? s.pts.length - 1 : j]
        }
        if (s0 === null) consider((dA + dB + s.L) / 2, dA === Infinity ? s.L / 2 : (dB - dA + s.L) / 2)
        else {
            consider((dA + s0) / 2, (s0 - dA) / 2)
            consider((dB + s.L - s1) / 2, s.L - (s.L - s1 - dB) / 2)
            consider(gap / 2, gapAt)
        }
    })
    return { d, at: at && { x: at.x, z: at.z } }
}

/**
 * The dispersed-camping layer: zone generation, the region-scoped zone list the map and the
 * in-world queries read, and the road-adjacency half of the Phase-D eligibility test.
 */
/** FEAT-308 (DEC-451): the camp card's line above the prompt speed — whether this is camping ground, and
 *  only on it the nudge to slow down for the graded site. [DEFAULT] copy: the owner writes the words. */
export const campFastLine = (inZone) => inZone ? 'camping area<br>slow down to look for a campsite' : 'no camping here'

/**
 * FEAT-309: does siting ray `a` beat ray `b` (each a _gradeSide result)? By the score the prompt shows:
 * a flat site beats none; two flat sites, the higher vibe; neither flat, the flatter ground (spread),
 * so the card reports the nearer miss, and a ray with rungs beats one with none (spread Infinity).
 * STRICT, so a tie keeps `b`: evaluate passes the truck's own side as `b`.
 */
function sideBeats (a, b) {
    if (!!a.best !== !!b.best) return !!a.best
    if (a.best) return a.best.vibe > b.best.vibe
    return (a.pick?.spread ?? Infinity) < (b.pick?.spread ?? Infinity)
}

export class CampSystem {
    /**
     * @param {object} deps
     *   getRoad()    — the play RoadSystem (a getter: main.js swaps instances on reseed)
     *   getSeed()    — numeric worldSeed
     *   getParams()  — the live params object (road cross-section widths live there)
     *   getTerrain() — TerrainSystem: analyticHeight (the flatness grade) and rawHeightWorld
     *                  (the skyline scan behind the view score)                [Phase D]
     *   getWater()   — WaterSystem, for pondsInBBox / streamChannelAt           [Phase D]
     *   treesNear(x,z,r) → count — the deterministic scatter re-roll main.js owns [Phase D]
     *   getReachM()  — the equipped pack's reach [m] (FEAT-182); absent → campRoadEdgeM
     */
    constructor (deps) {
        this._d = deps
        this._list = []         // the zones, grown by growAreas()
        this._seeds = []        // the cell grid's zone seeds for the built region (build)
        this._built = null      // {x,z,r,seed} the current seeds were rolled for
        this._camps = []        // pads dug this run (see makeCampAt) — run state, not worldgen
        this._moms = null       // {x,z} mom's house — the POI's position, handed to build()
        this._eval = null       // memoized grade (see evaluate)
        this._rev = 0           // bumped whenever a memoized grade must be thrown away
        this._ctrls = []
        this._read = null
    }

    /** Every zone in the built region (growArea's shape, plus `fill: true` on a reach-fill zone), empty until
     *  growAreas(). Read-only to callers. */
    zones () { return this._list }

    /**
     * Roll the zone SEEDS for a region disc, `{x, z, u}` (u the size roll). Idempotent for the same
     * (center, radius, seed) — the same discipline poiSystem.build() uses, so a re-entry into the same
     * region is free. The zones themselves grow from these over the network in growAreas().
     *
     * Cost: one roll per macro cell overlapping the region (a 2.5 km region is ~7×7 cells). No
     * terrain, no water, no network reads.
     *
     * @param momsAt mom's parking spot in world space, { x, z, yaw, halfX, halfZ } (poi.js dropZoneWorld of her park
     *   box, FEAT-318), from the POI roster (FEAT-60). MOM'S HOUSE IS NOT A CAMP
     *   — it is a POI with a building on it, and sleeping there merely reuses this module's sleep
     *   path because a bed is a bed. Passing it in (rather than assuming the region center, as
     *   FEAT-45 did) is what stops the world from having two mom's houses in two places.
     */
    build (center, radius, momsAt = null) {
        if (!center) return this._seeds
        const seed = this._d.getSeed()
        if (this._built && this._built.seed === seed
            && this._built.r === radius
            && Math.hypot(this._built.x - center.x, this._built.z - center.z) < 1e-6) return this._seeds

        const P = this._P()
        const S = P.campCellM
        const c0x = Math.floor((center.x - radius) / S), c1x = Math.floor((center.x + radius) / S)
        const c0z = Math.floor((center.z - radius) / S), c1z = Math.floor((center.z + radius) / S)

        const out = []
        for (let cx = c0x; cx <= c1x; cx++) {
            for (let cz = c0z; cz <= c1z; cz++) {
                const zone = this._cellZone(cx, cz, seed, P)
                if (!zone) continue
                // THE REGION CLIP IS A POST-FILTER, NEVER PART OF GENERATION. Membership is decided
                // by the seed's position, a pure fn of (seed, cell), so two regions that both contain
                // it agree on that seed exactly — which is window-invariance (SM-INV-12).
                if (Math.hypot(zone.x - center.x, zone.z - center.z) > radius) continue
                out.push(zone)
            }
        }

        this._seeds = out
        this._list = []
        this._built = { x: center.x, z: center.z, r: radius, seed }
        // A new region is a new run's ground: last region's camps are gone, and mom's house is
        // wherever this region's roster put it. FEAT-45 sited it at the region center because
        // nothing yet decided where mom lived; FEAT-60's roster does, guarantees exactly one per
        // region, and puts a trailer on it. Null only if a pool too small to fill even the first
        // roster slot left the region without one — better no marker than a phantom bed.
        this._camps = []
        this._moms = momsAt ? { x: momsAt.x, z: momsAt.z, yaw: momsAt.yaw, halfX: momsAt.halfX, halfZ: momsAt.halfZ } : null
        this._rev++
        return out
    }

    /** Drop the region's zones and everything hung off them (leaving story mode). */
    clear () {
        this._list = []
        this._seeds = []
        this._built = null
        this._camps = []
        this._moms = null
        this._eval = null
        this._rev++
    }

    /**
     * FEAT-299 (DEC-437): grow the zones over the region's planners' roads — one run of road from each of
     * build()'s seeds (growArea, target campAreaMeanM × (1 ± campAreaVar) by the seed's roll) — then
     * FEAT-164's REACH FILL, so no road in the region is more than `campReachM` of driving from a zone. The
     * cell grid cannot promise that on its own: it is a coin per cell, and seed 4194356868's region drew 3
     * zones for 37 km of road, its worst drive 5.7 km (seeds 1–20: 2.3–5.9 km, median ~3.7 km).
     * The fill is farthest-point greedy: measure every road's drive to the nearest zone (campReach), grow a
     * zone from the worst point, repeat; a fill zone carries `fill: true`.
     *
     * NOT a pure f(seed, cell), deliberately: it reads the region's built network, as the POI roster
     * does — a region-build pass behind the loading screen, as cold as the network it reads (nothing
     * saved; a resume rebuilds it). Idempotent: a second call returns the same list.
     *
     * @param {Set<string>} mainNodes  the region's main piece (BUG-85) — the roads the planners use
     * @param {(p:{x:number,z:number})=>boolean} inside  the planners' wall test
     */
    growAreas (mainNodes, inside) {
        const P = this._P(), road = this._d.getRoad(), g = road?.networkGraph()
        if (!g || !this._built || !mainNodes || this._list.length) return this._list
        const segs = []
        for (const [a, b, runKey] of g.edges) {
            if (!mainNodes.has(g.key(a)) || !mainNodes.has(g.key(b)) || !inside(g.pos(a)) || !inside(g.pos(b))) continue
            const { points: pts, polyCum: cum, tunnelSpans: tun } = road._network.get(runKey)
            // Orient the polyline a → b: its first point sits on one end node.
            const pa = g.pos(a), n = pts.length - 1
            const fwd = Math.hypot(pts[0].x - pa.x, pts[0].z - pa.z) <= Math.hypot(pts[n].x - pa.x, pts[n].z - pa.z)
            segs.push({ ka: g.key(fwd ? a : b), kb: g.key(fwd ? b : a), pts, cum, L: cum[n], tun })
        }
        if (!segs.length) return this._list
        // A canonical order, so a tie for the worst point breaks the same way however the network
        // was registered (Worker adopt vs synchronous build).
        segs.sort((p, q) => (p.ka + '|' + p.kb < q.ka + '|' + q.kb ? -1 : 1))
        const size = (u) => P.campAreaMeanM * (1 + P.campAreaVar * (2 * u - 1))
        const list = this._seeds.map((q) => growArea(segs, q, size(q.u)))
        for (let i = 0; i < 64; i++) {   // ponytail: each pass re-measures the whole region (~ms); a guard, never reached
            const w = campReach(segs, list)
            if (w.d <= P.campReachM || !w.at) break
            // The i-th fill rolls its size like any zone: the fill order is canonical (segs sorted above).
            list.push({ ...growArea(segs, w.at, size(mulberry32(hash32(`campfill:${this._built.seed}:${i}`))())), fill: true })
        }
        // A NEW array: map2d memoizes its casing on the list's identity.
        this._list = list
        this._rev++
        return this._list
    }

    /**
     * The zone whose road (x,z) is within the camping tether of, or null: the corridor beside the run that
     * camping is allowed in. Scans the built region list — the region IS the play surface (the wall is
     * hard). A few dozen runs at 10 Hz behind a box test; a spatial index would be ceremony.
     */
    zoneAt (x, z) {
        const t = this.tetherM(), t2 = t * t
        for (const q of this._list) {
            const b = q.bb
            if (x < b[0] - t || x > b[1] + t || z < b[2] - t || z > b[3] + t) continue
            for (const l of q.lines) for (let i = 1; i < l.length; i++) if (segNear(l[i - 1], l[i], x, z).d2 <= t2) return q
        }
        return null
    }

    /**
     * Road adjacency at (x,z) — the half of Phase D's camping eligibility that is about geometry
     * rather than permission, built here because the map's zone rendering needs the same notion of
     * "this ground belongs to the road corridor".
     *
     *   lateral   — XZ distance to the nearest road centerline, or Infinity beyond the search radius
     *   onSurface — true when the point is on the PAVED surface itself
     *   surfaceY  — the road-top Y under the point (null off the graded footprint); Phase D's pad
     *               wants it, and it is already paid for by the resolve above
     *
     * The camp prompt (main.js) takes a site in a zone (zoneAt), within the tether (tetherM()) and
     * graded flat with a pad; the pad ladder starts at the shoulder edge, so no site is on the pavement.
     *
     * Uses RoadSystem.queryNearest — the same nearest-centerline machinery gps.js/mission.js/the
     * map's teleport snap read — with the search radius clamped to the tether, so the tile-block
     * scan stays tiny. Intended cadence is the ~10 Hz prompt poll, never per physics step —
     * measured ~44 µs/call on seed 6's streamed network (≈0.4 ms per second of play at 10 Hz).
     *
     * ON `onSurface` — DELIBERATELY NOT `sampleRoadTopY(x,z) != null`. That sampler is the graded
     * APRON sampler (QUAL-10): it extrapolates the road-top plane laterally well past the asphalt,
     * and measured on seed 6 it returns a finite Y for essentially every point out to ~35 m from
     * the centerline — i.e. for the whole 27.5 m camping tether. Using it as the pavement test
     * would make "off the road" unsatisfiable and no site would ever be campable. The honest test
     * is the cross-section geometry the ribbon is built from: paved ⇔ a road resolves here AND the
     * point is inside roadHalfWidth.
     */
    nearRoadInfo (x, z) {
        const road = this._d.getRoad()
        if (!road || typeof road.queryNearest !== 'function') {
            return { lateral: Infinity, onSurface: false, surfaceY: null }
        }
        // A hair of slack past the tether so a caller comparing `lateral <= tether` sees a real
        // number right at the boundary instead of Infinity.
        const nr = road.queryNearest(x, z, this.tetherM() + 1)
        if (!nr || !nr.point) return { lateral: Infinity, onSurface: false, surfaceY: null }
        const lateral = Math.hypot(nr.point.x - x, nr.point.z - z)
        const surfaceY = road.sampleRoadTopY ? road.sampleRoadTopY(x, z) : null

        // Phase D: the pad also needs the road FRAME here — the tangent, and which side of it we are
        // standing on — so the bench can be built square to the road on the player's own side. Same
        // convention poi.js sites its lay-bys with: right-hand normal (tz, −tx), side ∈ {+1, −1}.
        const t = nr.tangent
        const tl = t ? (Math.hypot(t.x, t.z) || 1) : 1
        const tx = t ? t.x / tl : 1, tz = t ? t.z / tl : 0
        const side = ((x - nr.point.x) * tz - (z - nr.point.z) * tx) < 0 ? -1 : 1

        return {
            lateral,
            onSurface: lateral <= this._k('roadHalfWidth', 5),
            surfaceY: surfaceY != null && isFinite(surfaceY) ? surfaceY : null,
            roadX: nr.point.x, roadZ: nr.point.z,
            tx, tz, side,
            nx: tz * side, nz: -tx * side,   // unit normal pointing FROM the road TOWARD the query
        }
    }

    /** The tether distance Phase D compares `lateral` against. Exposed so callers don't re-derive it. */
    tetherM () {
        return this._k('roadHalfWidth', 5) + this._k('roadShoulderWidth', 2.5) + this.reachM()
    }

    /** How far past the shoulder camp may be tonight: the equipped pack's reach (FEAT-182, items.md §2c),
     *  capped at CAMP_REACH_CAP_M. */
    reachM () {
        return Math.min(CAMP_REACH_CAP_M, this._d.getReachM?.() ?? CAMP_PARAMS.campRoadEdgeM)
    }

    // ── The site: grading, the vibe score, camps and mom's house (Phase D) ───────────────────
    //
    // WHERE THE SITE IS. Not where the truck is, and — since the 2026-07-30 pass — not the single
    // spot beside it either. The truck may legitimately sit on the shoulder, that is what shoulders
    // are for, but a bench dug there would be half in the road; and a bench dug one pad-width off it
    // is still ON the shoulder as far as the player's eye is concerned. So the site is chosen along
    // a RAY cast from the road edge outward to the tether (one each side, FEAT-309): the near end of
    // that ray is the old single candidate (nearest centerline point, out along the right-hand
    // normal by shoulder + gap + half the pad, exactly the way poi.js sites a lay-by), and the far
    // end is the last spot dispersed camping is still permitted at. The BEST flat candidate on that
    // ladder is the site — so "not flat" now means the whole ray is unusable, not that the shoulder
    // verge happened to be.
    //
    // Grading and pad still describe the same ground, which is the whole point: the score has to be
    // a promise about what gets built, and now also about WHERE.

    /** Is (x, z) camping ground: in an area, or within the ball a site was graded in from inside one (see evaluate)? */
    campable (x, z) {
        const m = this._eval
        return !!this.zoneAt(x, z) || !!(m?.inZone && m.rev === this._rev && Math.hypot(m.qx - x, m.qz - z) < CAMP_RESAMPLE_M)
    }

    /**
     * Grade the campsite the player would make from (x,z). The one function behind the prompt, the
     * vibe bar, the world marker and the pad.
     *
     * @returns {{
     *   inZone:boolean, lateral:number, withinTether:boolean, hasRoad:boolean, side:number,
     *   spread:number, flat:boolean, flatScore:number, viewScore:number, shadeScore:number,
     *   waterScore:number,
     *   trees:number, waterDist:number, waterFound:boolean, vibe:number, cands:number,
     *   pad:{x,z,y,tx,tz,nx,nz,halfLen,halfWid}|null
     * }}
     *
     * Cadence: the ~10 Hz prompt poll. The ladder is graded only when the truck has left the
     * CAMP_RESAMPLE_M ball it was last graded in. FEAT-400: inside that ball a site once in reach stays
     * so — a truck on a grade rolls between the tap that frees the brake and the tap that parks it, and
     * on the camping area's edge a 10 cm roll took back the camp the prompt had just offered.
     */
    evaluate (x, z) {
        const zone = this.zoneAt(x, z)
        const nr = this.nearRoadInfo(x, z)
        const tether = this.tetherM(), reach = this.reachM()

        const m = this._eval
        if (m && m.rev === this._rev && m.reach === reach   // a new pack: a new ladder
            && Math.hypot(m.qx - x, m.qz - z) < CAMP_RESAMPLE_M) {
            // NB: qx/qz are NOT advanced here. They anchor the ball the ladder was graded in — creep
            // the anchor along with the truck and it would never re-grade at all.
            m.inZone ||= !!zone
            m.lateral = nr.lateral
            m.withinTether ||= nr.lateral <= tether
            m.hasRoad = isFinite(nr.lateral)
            return m
        }

        const out = {
            rev: this._rev, qx: x, qz: z, side: nr.side, reach,
            inZone: !!zone, lateral: nr.lateral, withinTether: nr.lateral <= tether,
            hasRoad: isFinite(nr.lateral),
            spread: Infinity, flat: false, flatScore: 0, viewScore: 0, shadeScore: 0, waterScore: 0,
            trees: 0, waterDist: Infinity, waterFound: false, vibe: 0, cands: 0, pad: null,
        }
        this._eval = out
        if (!out.hasRoad) return out   // nothing to hang a bench off — grading has no spot to grade
        const P = this._P()            // for the grade only — not on a memo hit

        // BOTH SIDES OF THE ROAD, EVERY GRADE (FEAT-309, DEC-452). The ray used to run out on the
        // truck's own side only, so a flat meadow across the road was invisible unless the player
        // parked over there. Now one ladder runs out each way and the better site wins by the score
        // the prompt already shows (sideBeats). TIE → the truck's own side: no crossing the road for
        // nothing.
        const own = this._gradeSide(nr, P, reach)
        const far = this._gradeSide({ ...nr, side: -nr.side, nx: -nr.nx, nz: -nr.nz }, P, reach)
        const r = sideBeats(far, own) ? far : own
        out.cands = r.cands
        const pick = r.pick
        if (!pick) return out

        out.spread = pick.spread
        out.flat = pick.flat
        out.flatScore = pick.flatScore
        out.viewScore = pick.viewScore
        out.trees = pick.trees
        out.shadeScore = pick.shadeScore
        out.waterDist = pick.waterDist
        out.waterFound = pick.waterFound
        out.waterScore = pick.waterScore
        out.vibe = pick.vibe

        // The pad record — the POI pad shape verbatim, because it rides the POI pad carve.
        // y = the chosen spot's own ground level (its lattice mean): a camp bench is flattened to
        // the ground it sits on, not to the road, since it is meters off the shoulder.
        out.pad = {
            x: pick.x, z: pick.z, y: pick.y,
            tx: r.nr.tx, tz: r.nr.tz, nx: r.nr.nx, nz: r.nr.nz,
            halfLen: P.campPadHalfM, halfWid: P.campPadHalfM,
        }
        return out
    }

    /**
     * One siting ray, out from the road edge along nr's normal (nr.nx, nr.nz), graded: the best flat
     * rung, or the flattest rung when none is flat (amenity-graded either way, so the debug read-out
     * describes real ground), and how many rungs survived the road/POI/terrain rejects.
     * @returns {{ nr:object, cands:number, best:object|null, pick:object|null }}
     */
    _gradeSide (nr, P, reach) {
        let cands = 0
        // The ray: from the road edge (the near candidate, pad snug against the shoulder gap) out to
        // the tether limit, one candidate every CAMP_RAY_STEP_M.
        const lat0 = this._k('roadHalfWidth', 5) + this._k('roadShoulderWidth', 2.5)
                   + P.campPadGapM + P.campPadHalfM
        const steps = Math.max(1, Math.round(reach / CAMP_RAY_STEP_M))

        // TWO PASSES, ON PURPOSE. Flatness is the gate and only flat candidates can win, so the
        // expensive half — shade (a chunked scatter walk) and water (~40 stream probes) — runs on the
        // survivors only. Then the survivors are taken FLATTEST FIRST and bounded: view + shade +
        // water can add at most VIBE_W.view + VIBE_W.shade + VIBE_W.water, so once a candidate's
        // flatness alone cannot reach the best score already found, neither can any flatter-scoring
        // candidate behind it, and the pass stops. That is what keeps an 11-rung ladder from costing
        // 11 water searches on the open flat ground where every rung passes the gate.
        const AMENITY_MAX = VIBE_W.view + VIBE_W.shade + VIBE_W.water
        const flats = []
        let flattest = null
        const road = this._d.getRoad()
        const clearR = lat0 - CAMP_ROAD_CLEAR_TOL_M
        for (let i = 0; i <= steps; i++) {
            const t = i / steps
            const lat = lat0 + t * reach
            const cx = nr.roadX + nr.nx * lat, cz = nr.roadZ + nr.nz * lat
            if (road.queryNearest(cx, cz, clearR)) continue   // on/against another road: not a site
            if (road.poiPadBlocked(cx, cz, P.campPadHalfM)) continue   // a POI's lot is flat because it is paved, not a site (owner, 2026-10-23)
            const c = this._gradeFlat(cx, cz, nr, P, t)
            if (!c) continue                       // off the terrain: not a site
            cands++
            if (!flattest || c.spread < flattest.spread) flattest = c
            if (c.flat) flats.push(c)
        }
        // ONE STREAM SCAN PER RAY END, SHARED BY EVERY CANDIDATE (owner, 2026-07-31). Stream probing
        // was the amenity pass's dominant cost (~40 streamChannelAt per candidate); now two fixed
        // scans — at the road edge and at the tether limit — collect hit POINTS, and each candidate
        // just measures distance to them. Two ends rather than one so the far half of a wide tether
        // can still see water beyond the near scan's reach.
        const waterPts = []
        this._streamScan(nr.roadX + nr.nx * lat0, nr.roadZ + nr.nz * lat0, P, waterPts)
        this._streamScan(nr.roadX + nr.nx * (lat0 + reach), nr.roadZ + nr.nz * (lat0 + reach), P, waterPts)

        // THE VIEW IS SCANNED PER RAY END, NOT PER CANDIDATE — the _streamScan trick, for the same
        // reason. A 600 m skyline does not meaningfully change over the 40 m the ladder spans, but it
        // DOES change enough at a rim edge to be worth more than one reading, so both ends are
        // scanned and each candidate lerps between them by its position along the ray.
        //
        // MEASURED (2026-08-01, seeds 1/6/42): 44–55 µs per scan on real terrain noise, so ~100 µs
        // for the pair — against a re-grade that already spends ~44 µs in queryNearest alone and
        // ~275 analyticHeight calls (each strictly dearer than rawHeightWorld: road resolve + water
        // carve on top of the same noise) in the ladder. Paid only when the truck has left the
        // CAMP_RESAMPLE_M ball, i.e. ≲1 ms per second of creeping about looking for a site.
        //
        // The same sweep says the score SPREADS ACROSS CAMPABLE GROUND, which is the population that
        // matters: median 0.06–0.13, p90 0.63–0.90, ~20% of flat sites over 0.5 and 4–9% maxing out,
        // on every seed. Harsh at the bottom and genuinely reachable at the top, which is the
        // shape asked for — a segment that pinned near one value would be 15% of the bar doing
        // nothing. See campViewShapeLo/Hi for why the population is flat ground and not the map.
        const viewEnds = [
            this._viewAt(nr.roadX + nr.nx * lat0, nr.roadZ + nr.nz * lat0, P),
            this._viewAt(nr.roadX + nr.nx * (lat0 + reach), nr.roadZ + nr.nz * (lat0 + reach), P),
        ]

        flats.sort((a, b) => b.flatScore - a.flatScore)
        let best = null
        for (const c of flats) {
            if (best && c.flatScore + AMENITY_MAX <= best.vibe) break
            this._gradeAmenity(c, P, waterPts, viewEnds)
            if (!best || c.vibe > best.vibe) best = c
        }

        // No flat candidate anywhere on the ray ⇒ "not flat" — and the record reports the flattest
        // spot found, so the debug spread read-out still describes real ground rather than Infinity.
        const pick = best || flattest
        if (pick && !best) this._gradeAmenity(pick, P, waterPts, viewEnds)
        return { nr, cands, best, pick }
    }

    /**
     * Flatness half of one candidate at (cx,cz), or null when the lattice leaves the terrain.
     *
     * Graded against analyticHeight — the CARVED surface, the same reading poi.js's earthwork cap
     * uses. Raw terrain would bill the site for the road's own cut/fill bench, which is already-spent
     * earthwork and not the campsite's ground.
     */
    _gradeFlat (cx, cz, nr, P, t = 0) {
        const terrain = this._d.getTerrain?.()
        const h = terrain?.analyticHeight ? ((px, pz) => terrain.analyticHeight(px, pz)) : null
        let lo = Infinity, hi = -Infinity, sum = 0, n = 0
        if (h) {
            const half = P.campPadHalfM
            for (let i = 0; i < GRADE_N; i++) {
                const u = (i / (GRADE_N - 1) * 2 - 1) * half
                for (let j = 0; j < GRADE_N; j++) {
                    const v = (j / (GRADE_N - 1) * 2 - 1) * half
                    const gy = h(cx + nr.tx * u + nr.nx * v, cz + nr.tz * u + nr.nz * v)
                    if (!isFinite(gy)) return null
                    if (gy < lo) lo = gy
                    if (gy > hi) hi = gy
                    sum += gy; n++
                }
            }
        } else { lo = hi = 0; sum = 0; n = 1 }
        const spread = hi - lo
        return {
            // t = where this rung sits along the siting ray, 0 at the road edge and 1 at the tether
            // limit. Only the view uses it (the two end scans are lerped by it).
            x: cx, z: cz, y: sum / n, spread, t,
            flat: spread <= P.campGateUnevenM,
            flatScore: VIBE_W.flat * clamp01(1 - spread / Math.max(1e-6, P.campMaxUnevenM)),
            viewScore: 0,
            trees: 0, shadeScore: 0, waterDist: Infinity, waterFound: false, waterScore: 0,
            vibe: 0,
        }
    }

    /**
     * The raw view score at one point, 0..1 — skylineView driven by the CARVE-FREE terrain sampler.
     *
     * rawHeightWorld, not analyticHeight, and for two reasons. It is pure noise, so the score stays a
     * function of (worldSeed, x, z) and cannot drift with the streaming window (SM-INV-12); and it is
     * the honest reading anyway — a skyline 600 m out is the shape of the land, not the cut the road
     * took through it. It is also the cheaper call by some way: no road resolve, no water carve.
     */
    _viewAt (x, z, P) {
        const terrain = this._d.getTerrain?.()
        if (!terrain?.rawHeightWorld) return 0
        return skylineView((px, pz) => terrain.rawHeightWorld(px, pz), x, z, P)
    }

    /** View + shade + water for a candidate that has already passed _gradeFlat. Mutates `c` in place. */
    _gradeAmenity (c, P, waterPts, viewEnds) {
        // ── view (up to 0.15) — lerped between the two per-ray-end skyline scans ──────────────
        const v0 = viewEnds?.[0] ?? 0, v1 = viewEnds?.[1] ?? 0
        c.viewScore = VIBE_W.view * clamp01(v0 + (v1 - v0) * clamp01(c.t ?? 0))

        // ── shade (up to 0.2) — tree quantity inside the grading area ─────────────────────────
        c.trees = this._d.treesNear?.(c.x, c.z, P.campShadeR) ?? 0
        c.shadeScore = VIBE_W.shade * clamp01(c.trees / Math.max(1, P.campShadeFullN))

        // ── water (up to 0.25) — how close the nearest water is ───────────────────────────────
        c.waterDist = this._waterDistance(c.x, c.z, P, waterPts)
        c.waterFound = c.waterDist <= P.campWaterR
        c.waterScore = VIBE_W.water * clamp01(
            (P.campWaterR - c.waterDist) / Math.max(1e-6, P.campWaterR - P.campWaterBestM))

        c.vibe = c.flatScore + c.viewScore + c.shadeScore + c.waterScore
        return c
    }

    /**
     * Ring/spoke stream scan around one point, pushing every probe position that lands in a stream
     * channel or bank into `pts`. No early exit: 40 probes flat, and hits in EVERY direction are
     * kept — a candidate 30 m along the ray wants the hit on its own side, not just the first one
     * this scan happened to meet. NB streamChannelAt always returns a record; read it, never
     * truth-test it.
     */
    _streamScan (x, z, P, pts) {
        const water = this._d.getWater?.()
        if (!water?.streamChannelAt) return
        const c = water.streamChannelAt(x, z)
        if (c && (c.inChannel || c.inBank)) pts.push({ x, z })
        const R = P.campWaterR, RINGS = 5, SPOKES = 8
        for (let i = 1; i <= RINGS; i++) {
            const r = (i / RINGS) * R
            for (let k = 0; k < SPOKES; k++) {
                const a = (k / SPOKES) * Math.PI * 2
                const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
                const s = water.streamChannelAt(px, pz)
                if (s && (s.inChannel || s.inBank)) pts.push({ x: px, z: pz })
            }
        }
    }

    /**
     * Nearest water from (x,z): exact pond distance (pondsInBBox is memoized and cheap), one
     * self-probe for standing in a stream, and the shared per-ray stream points from _streamScan —
     * the per-candidate ring scan this replaces was the amenity pass's dominant cost.
     */
    _waterDistance (x, z, P, waterPts) {
        const water = this._d.getWater?.()
        if (!water) return Infinity
        const R = P.campWaterR
        let best = Infinity

        if (water.pondsInBBox) {
            for (const p of water.pondsInBBox(x - R, z - R, x + R, z + R)) {
                const d = Math.hypot(p.floorX - x, p.floorZ - z) - p.radius
                if (d < best) best = Math.max(0, d)
            }
        }
        const c = water.streamChannelAt?.(x, z)
        if (c && (c.inChannel || c.inBank)) return 0
        if (waterPts) for (const p of waterPts) {
            const d = Math.hypot(p.x - x, p.z - z)
            if (d < best) best = d
        }
        return best
    }

    /** Camp pads dug this run. Handed to RoadSystem.setCampPads by main.js — same records. */
    camps () { return this._camps }

    /**
     * Record a camp at a graded pad. Returns the full pad list for setCampPads.
     * The bench lasts exactly as long as the camp: breaking camp un-digs it (removeCamp). The
     * original reading kept old benches as permanent earthwork, but the owner reversed it
     * (2026-07-30): a leftover pad is perfectly flat ground, so re-camping your own old bench
     * gamed the flatness score.
     */
    makeCampAt (pad) {
        if (!pad) return this._camps
        runLog.on && runLog.event('camp', { act: 'make', px: pad.x, pz: pad.z, py: pad.y })
        this._camps.push(pad)
        this._rev++          // the ground just changed under every memoized grade
        return this._camps
    }

    /**
     * Break camp: drop the pad so the ground reverts to the seed's own shape. Returns the remaining
     * pad list for setCampPads — the caller re-bakes the covering chunks, same as digging.
     */
    removeCamp (pad) {
        const i = this._camps.indexOf(pad)
        if (i >= 0) { this._camps.splice(i, 1); this._rev++; runLog.on && runLog.event('camp', { act: 'break', px: pad.x, pz: pad.z }) }
        return this._camps
    }

    /** Is (x,z) in mom's parking spot (FEAT-318: her strip, grown by MOMS_SLACK), close enough to knock? The box test
     *  is poi.js overDropZone's, on the world box. */
    atMoms (x, z) {
        const m = this._moms
        if (!m) return false
        const cs = Math.cos(m.yaw), sn = Math.sin(m.yaw), dx = x - m.x, dz = z - m.z
        return Math.abs(cs * dx - sn * dz) <= m.halfX + MOMS_SLACK && Math.abs(sn * dx + cs * dz) <= m.halfZ + MOMS_SLACK
    }

    // ── generation ──────────────────────────────────────────────────────────────────────────
    /**
     * One param lookup, live-override first. Deliberately NOT `{...CAMP_PARAMS, ...getParams()}` —
     * that spread copies the whole of RANGER_PARAMS and cost 100+ µs per nearRoadInfo call when it
     * sat in the query path (measured).
     */
    _k (key, dflt) {
        const v = this._d.getParams?.()?.[key]
        return v === undefined ? dflt : v
    }

    /**
     * The camp params, with any `camp*` override the live params carry (only a gate passes one, e.g.
     * camp-reach's campReachM). The game's live params (RANGER_PARAMS) carry none, so this returns
     * CAMP_PARAMS itself — no copy of the ~340 RANGER_PARAMS keys on every evaluate miss (QUAL-37).
     * Read-only: callers never write to it.
     */
    _P () {
        const o = this._d.getParams?.()
        if (o) for (const k in CAMP_PARAMS) if (k in o) return { ...CAMP_PARAMS, ...o }
        return CAMP_PARAMS
    }

    /**
     * The one zone seed roll for macro cell (cx,cz), or null. PURE f(seed, cell, params) — this is
     * the whole of SM-INV-12 for camping. The draw order (chance → x → z → size) is part of the
     * layout of every seed: do not reorder it. The fourth draw was the old disc's radius; FEAT-299
     * spends it on the size roll `u` (0..1), so every seed point stands where its disc center stood.
     */
    _cellZone (cx, cz, seed, P) {
        const rnd = mulberry32(hash32(`camp:${seed}:${cx},${cz}`))
        if (rnd() >= P.campZoneChance) return null
        const S = P.campCellM
        const x = (cx + rnd()) * S
        const z = (cz + rnd()) * S
        return { x, z, u: rnd() }
    }

    /**
     * Self-contained debug folder (the SkySystem.addGui / DaySystem.addGui pattern — attaches to the
     * existing panel, no edit to debug.js). Hidden in story mode by the existing setDebugLockout.
     * Read-outs refresh from the caller's GUI tick via syncGui().
     *
     * @param {object} [acts] optional buttons main.js owns: {openCamp} jumps straight to the camp
     *   dialogue at the truck (skips the 30-min chore) so the sleep flow can be exercised anywhere.
     */
    addGui (gui, acts = {}) {
        if (!gui) return null
        const f = gui.addFolder('Story · Camp (FEAT-45)')
        const read = { zone: '—', lateral: '—', spread: '—', trees: '0', water: '—', vibe: '—' }
        this._ctrls = [
            f.add(read, 'zone').name('in zone').disable(),
            f.add(read, 'lateral').name('road lateral').disable(),
            f.add(read, 'spread').name('spread (m)').disable(),
            f.add(read, 'trees').name('trees ≤10 m').disable(),
            f.add(read, 'water').name('water (m)').disable(),
            f.add(read, 'vibe').name('vibe').disable(),
        ]
        this._read = read

        f.add(CAMP_PARAMS, 'campMaxUnevenM', 0.1, 3, 0.05).name('flat score zero (m)')
        f.add(CAMP_PARAMS, 'campGateUnevenM', 0.1, 3, 0.05).name('campable floor (m)')
        f.add(CAMP_PARAMS, 'campShadeFullN', 1, 12, 1).name('trees for full shade')
        f.add(CAMP_PARAMS, 'campWaterR', 5, 120, 5).name('water reach (m)')
        f.add(CAMP_PARAMS, 'campWaterBestM', 1, 30, 1).name('water full credit (m)')
        f.add(CAMP_PARAMS, 'campShadeR', 3, 30, 1).name('shade reach (m)')
        f.add(CAMP_PARAMS, 'campPadHalfM', 1, 8, 0.5).name('pad half (m)')
        f.add(CAMP_PARAMS, 'campPadGapM', 0, 3, 0.1).name('pad gap (m)')
        // The zone GENERATOR knobs (campCellM / campZoneChance / campAreaMeanM / campAreaVar) are
        // deliberately not sliders: zones are laid out once at region entry, so a live tweak would
        // silently lie until the next re-entry — and the camp-zones gate pins the density they produce.
        if (acts.openCamp) f.add({ go: acts.openCamp }, 'go').name('skip to camp dialogue')
        return f
    }

    /** Refresh the debug read-outs against the truck's current grade. Safe before addGui(). */
    syncGui (x, z) {
        if (!this._read) return
        const g = this.evaluate(x, z)
        const r = this._read
        r.zone = g.inZone ? 'yes' : 'no'
        r.lateral = isFinite(g.lateral) ? g.lateral.toFixed(1) : '—'
        r.spread = isFinite(g.spread) ? g.spread.toFixed(2) : '—'
        r.trees = String(g.trees)
        r.water = isFinite(g.waterDist) ? g.waterDist.toFixed(1) : '—'
        r.vibe = g.vibe.toFixed(2)
        for (const c of this._ctrls) c.updateDisplay()
    }
}
