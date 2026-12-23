/**
 * src/mission.js — story-mode BETA mission generator + run state machine.
 *
 * This is the testing harness for the par economy (DESIGN.md "The economy: par, payout, wear"),
 * not final story-mode gameplay. It rolls a random A→B delivery on the road network, shows it on
 * the 2D map with an ACCEPT button, counts down, and grades the drive against the FEAT-29 par
 * oracle on arrival.
 *
 * Design rules this obeys (see .planning/story-mode/DESIGN.md — read it before editing):
 *   - "Where missions and POIs live" [RATIFIED 2026-07-20] — mission endpoints are ARBITRARY
 *     points on road edges (an edge + arc position), never snapped to graph nodes. A store is no
 *     likelier to sit at an intersection than halfway down a road. Endpoints here are mid-edge by
 *     construction. Quick Job keeps random points; POI jobs come from the mission board (FEAT-67).
 *   - SM-INV-2 — par comes from src/par.js, which reads road geometry only. Nothing here may feed
 *     it a vehicle quantity.
 *   - SM-INV-3 — no par countdown on the HUD while driving. The player sees elapsed time and
 *     distance-to-go; par itself is never shown — its surface is the letter (result card, and live
 *     on the FEAT-87 rank timer).
 *   - REGENERATE/RETRY are testing affordances and are labeled as such. Real story mode has no
 *     do-overs: regenerate exists only for Quick Job (a POI job's offers come from the mission
 *     board, FEAT-67), and retry is gated off for paid jobs by PAID_JOB_DO_OVERS. Quick Job keeps
 *     both; it is the calibration rig and pays nothing.
 *   - FEAT-67 — a POI job is one of the MISSION BOARD's offers (src/offer-board.js). This module
 *     never imports the board: main.js hands enterFromPoi the POI's live offers plus a `plan`
 *     callback that turns one into a priced mission (planOffer below), and owns take/complete/
 *     cancel on the board around accept, settle and cancel().
 *   - FEAT-113 — `elapsed` is WORLD time since the start line (getClockH), so a sleep or a time skip
 *     spends the tip and a pause (the camp) holds it. DEC-289: the parking brake holds the world clock
 *     but not the job — spendParked() moves the start line and the deadline earlier by the parked time. A board job also carries a deadline (`dueH`,
 *     stamped by the board at take): past it the job is `expired` — it can no longer arrive, and
 *     main.js's "mission expired" button (parked only) signs it off through expire(). No pop-up
 *     while driving, and no countdown (SM-INV-3).
 *   - SM-INV-4 (FEAT-53) — a POI job settles through the economy on arrival: terms (day tier +
 *     rank thresholds) are FROZEN at accept, payout/points fold into the result card. The
 *     economy arrives through the deps adapter (getTerms/onSettle); this module never imports
 *     economy.js, so headless gates can roll missions with no economy attached.
 *
 * Cost discipline (FEAT-29 acceptance): routing + par run ONCE at generate time, off the frame
 * loop. update() is a couple of distance checks per frame.
 */

import { computePar, routeDistance, gradeRun, PAR_REF, PAR_SLACK } from './par.js'
import { roadQuality } from './road-quality.js'
import { DAY_PARAMS } from './day-params.js'
import { runLog, scalars } from './run-log.js'   // FEAT-242: the opt-in run log (every hook is behind runLog.on)
// FEAT-291: a multi-drop is ordered and guided by the paper round's tour planner. A cycle (paper-route.js imports this
// file) that is safe: neither module touches the other's bindings at load time, only inside functions.
import { planTourJob, stepJob, TourGuide } from './paper-route.js'

// FEAT-113: real seconds per game hour — the unit par and `elapsed` are counted in (par 180 s = 3 h).
// Read at use: dayLengthSec is a live debug slider.
export const secPerGameH = () => DAY_PARAMS.dayLengthSec / 24

const ON_JOB_STATES = new Set(['countdown', 'loading', 'staging', 'running'])

// THE PLANNING NETWORK IS THE PLAY NETWORK (owner, 2026-09-07). Missions used to plan on a second,
// PRIVATE RoadSystem streamed to its own 1400 m radius. That was necessary while Quick Job was a
// free-roam affordance and the play instance only ever held a ~320 m window. It is not necessary
// now: missions exist ONLY inside story mode — the Quick Job button is hidden outside it and POI
// givers are placed and dropped with the region — and story mode has already built the play
// instance out to REGION_RADIUS_M + WARM_MARGIN_M around the region center and FROZEN it. That
// band is a strict superset of anything a mission may propose (the wall clips candidates well
// inside it), so the private instance was duplicated plan-layer work whose pre-warm could not even
// begin until the loading screen cleared. Rushing straight into a Quick Job beat the warm and paid
// the build synchronously on the main thread — that was "building the road network for this area".
// If free-roam missions ever return they need their own wide band again: blueprint it from here.
// Leg bounds are measured in ROAD meters along the planning graph (BUG-52 — they were chord-sum
// meters until then). Scaled ×1.3 from the chord-era 1500 / 4000 so leg lengths did not move with
// the fix: shortest-path distances read 1.19-1.35× (p50) longer in road meters than in chord-sum
// meters on seeds 6/20/11 at a 1400 m band. Payout scales with leg length, so retuning these is an
// economy call, not a planner one.
const LEG_MIN = 1950                // m of road
const LEG_MAX = 5200                // m of road
const MAX_EDGES = 9                 // routing cap: each edge is tens of ms on a cache miss
const ARRIVE_RADIUS = 28            // m — you're there
const COUNTDOWN = 3.0               // s — the start countdown (a START count, not a par clock)
// FEAT-46 start zone (owner, 2026-08-02): a POI job does NOT count down. You are parked on the pad,
// possibly facing the wrong way, and a 3-2-1 handbrake launch punished you for that — the workaround
// was to decline, turn around, and re-open the SAME offer, which is ceremony pretending to be a
// choice. Instead the marker owns a radius: accept, sort yourself out inside it for as long as you
// like, and the clock starts the instant you cross the threshold. Accepting SWAPS the marker's
// orange interaction ring for a green one at this radius (main.js's _updateMissionRings), so there
// is only ever one circle in front of you and its color is the state: orange means "stop here",
// green means "cross here and you're running".
// Quick Job keeps the countdown: it TELEPORTS you to a start pin already facing the right way, so
// the handbrake launch is exactly right there and nothing about it needs fixing.
// Exported (FEAT-61): the paper route stages out of Larry's place through the same threshold, for
// the same reason — you are parked on a pad, possibly facing the wrong way, and the round should
// not be timing you while you sort that out.
export const START_ZONE_R = 25      // m — POI start threshold, measured from the marker
// FEAT-53: real story mode has no do-overs (DESIGN.md — a retried paid job is a direct payout
// exploit: drive badly, retry, get paid for the good lap). Held as a const flag in the
// DEBUG_LOCKOUT house style (story.js): flip to true to re-open retry on POI jobs for a calibration
// session. (Its regenerate half went with FEAT-67: a POI job's offers are the board's, and there is
// nothing to re-roll.) Quick Job (fromPoi === null) is untouched — it pays nothing.
const PAID_JOB_DO_OVERS = false
// FEAT-67: road-meter graph distance band for a POI DESTINATION (×1.3 from the chord-era 800, as
// LEG_MIN above). Wider at the bottom than the roadside band (LEG_MIN): a region holds ~14 POIs, so
// demanding the full LEG_MIN would leave most offers with no POI in range and quietly turn the
// 50 % POI share into a roadside one.
const POI_LEG_MIN = 1050            // m of road
const EDGE_T_MARGIN = 0.12          // keep endpoints off the junction pads at both ends
// FEAT-43: when story mode supplies a region, the whole mission must fit INSIDE its wall.
// The planning network ALWAYS reaches past that wall — story mode warms the play band to
// REGION_RADIUS_M + WARM_MARGIN_M precisely so the boundary roads are whole, and a streamed band
// carries a wide margin on top. Measured on seed 6 back when planning had its own 1400 m instance,
// it already offered nodes out to 2783 m, 4 of 43 beyond the 2500 m wall; _roll picks BOTH
// endpoints freely from that set, so ~1 roll in 10 landed outside. These two guards therefore
// carry MORE weight now that the candidate set is the whole region band: node candidates are
// filtered to the region, and the finished polyline is re-checked — a centerline between two
// in-region nodes can still bow past the wall.
// Exported (FEAT-61): the paper route's customers must be sited inside the SAME wall, or they are
// people no route can reach. One constant, so the two can never disagree about where the edge is.
export const REGION_MARGIN = 100    // m — keep missions this far clear of the wall itself
const REGION_ROLL_TRIES = 8         // re-rolls before admitting the region has no qualifying leg
// Exported (2026-08-17): the paper route samples its own drive trace, and buildRunExport() stamps
// `hz: TRACE_HZ` into every export — so a second sampler at a different rate would make the file
// lie about itself. One rate, one constant, both callers.
export const TRACE_HZ = 10          // driven-trace sample rate
export const TRACE_DIV = Math.round(60 / TRACE_HZ)
/** One driven-trace row — buildRunExport's trace `columns`, in order. */
export const traceRow = (c, t) => [
    +t.toFixed(2), +c.x.toFixed(2), +(c.y ?? 0).toFixed(2), +c.z.toFixed(2),
    +(c.speed ?? 0).toFixed(2), +(c.heading ?? 0).toFixed(3),
    +(c.throttle ?? 0).toFixed(2), +(c.brake ?? 0).toFixed(2), +(c.steer ?? 0).toFixed(3),
]
const TOPO_DS = 2.0                 // m — topology export spacing (matches par's own sampling)

/** Seconds on the page clock (the guide's re-plan cadence; never game state). */
const _nowS = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000

/**
 * Heading that makes the truck FACE the direction (tx, tz).
 *
 * THE CONVENTION, because getting it backwards is silent and expensive: `_seatOnGroundPlane` in
 * main.js puts the front axle at body-local -Z and yaws the body by `heading` with
 * `wx = lx·cos h + lz·sin h`, `wz = -lx·sin h + lz·cos h`. Front-minus-rear therefore points along
 * **(-sin h, -cos h)** — so to face (tx, tz) you need `h = atan2(-tx, -tz)`, not `atan2(tx, tz)`.
 *
 * Missions shipped with the naive version and spawned the player facing backwards EVERY time. It
 * hid well: the map showed the route correctly, the truck sat on the road, and the only symptom
 * was a U-turn that also quietly inflated every calibration time it was measured against.
 */
export function headingToFace(tx, tz) { return Math.atan2(-tx, -tz) }

/** Inverse of headingToFace: the unit direction a truck seated at `heading` will point. */
export function facingFromHeading(h) { return { x: -Math.sin(h), z: -Math.cos(h) } }

/**
 * The planning graph, keyed by node key: positions, the original ids, and road-length adjacency.
 *
 * BUG-52: an edge weighs its run's driven arc length (the networkGraph tuple's 4th slot), NOT the
 * chord between its nodes. The chord under-priced exactly the edges the terrain punished hardest —
 * a big detour factor is what a ridge crossing looks like (seed 20's spawn edge: 452 m chord vs
 * 1134 m of road). Chord survives only as the fallback for an edge with no measured run.
 *
 * EDGES are filtered, not just endpoints (FEAT-43 guard 1): an edge with one node outside the
 * region wall is a road that LEAVES the region, and admitting it as a hop would route the player
 * through the boundary even when both pins sit inside.
 *
 * Exported because FEAT-61's PaperRouteSystem plans a 15-stop tour over the same graph. It is a
 * sibling of this system, not a mode inside it, so this is the seam they share — one adjacency
 * builder rather than two that drift.
 *
 * @param {{edges:Array,key:Function,pos:Function}} g — road.networkGraph()
 * BUG-85: `nodes`, when given, is the region's MAIN piece (world-validate.js `mainNodes`, carried
 * on story.js region().nodes). An edge with a node outside it is on a STRANDED piece — inside the
 * wall but joined to the spawn by no road — so it is dropped, and no endpoint, route or roadside
 * drop can land there.
 *
 * @param {(p:{x:number,z:number})=>boolean} inRegion — the region post-filter (`() => true` if none)
 * @param {Set<string>|null} [nodes] — the main piece's node keys (null ⇒ no piece filter)
 */
export function buildGraphAdj(g, inRegion = () => true, nodes = null) {
    const posOf = new Map(), idOf = new Map(), adj = new Map()
    const touch = (id) => {
        const k = g.key(id)
        if (!posOf.has(k)) { posOf.set(k, g.pos(id)); idOf.set(k, id); adj.set(k, []) }
        return k
    }
    for (const [a, b, , len] of g.edges) {
        if (!inRegion(g.pos(a)) || !inRegion(g.pos(b))) continue
        if (nodes && (!nodes.has(g.key(a)) || !nodes.has(g.key(b)))) continue
        const ka = touch(a), kb = touch(b)
        const pa = posOf.get(ka), pb = posOf.get(kb)
        const w = len > 0 ? len : Math.hypot(pa.x - pb.x, pa.z - pb.z)
        adj.get(ka).push({ to: kb, w }); adj.get(kb).push({ to: ka, w })
    }
    return { posOf, idOf, adj }
}

/**
 * BUG-128: does the ROAD of graph edge (a, b) leave `inside`? Sampled every 10 m along its routed centerline. One
 * test for both sides of the wall: the planner drops such an edge from its graph (MissionSystem._bowingEdges), and
 * poi.js places no pad on one, so placement and planning cannot disagree about what is inside.
 */
export function edgeLeaves(road, a, b, inside) {
    const ed = road.edgeParData(a, b)
    if (!ed?.centerline) return false
    const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
    for (let t = 0; t < L + 10; t += 10) if (!inside(ed.centerline.pointAt(off + Math.min(t, L)))) return true
    return false
}

/**
 * Dijkstra from one node over a buildGraphAdj adjacency (road-length graph metric — cheap, nothing
 * is routed). Returns dist + parent chain to every reachable node. `maxD` stops expanding past that
 * distance (the leg planner's LEG_MAX band); the paper-route tour leaves it unbounded. Shared by the
 * mission leg planner and PaperRouteSystem so the two searches cannot drift (a linear-scan sorted
 * queue: fine at region graph sizes, and its tie order is part of what the gates pin).
 */
export function graphDijkstra(adj, startK, maxD = Infinity) {
    const dist = new Map([[startK, 0]]), prev = new Map()
    const queue = [{ k: startK, d: 0 }]
    while (queue.length) {
        queue.sort((a, b) => a.d - b.d)
        const { k, d } = queue.shift()
        if (d > (dist.get(k) ?? Infinity)) continue
        if (d > maxD) continue
        for (const e of adj.get(k) || []) {
            const nd = d + e.w
            if (nd < (dist.get(e.to) ?? Infinity)) {
                dist.set(e.to, nd); prev.set(e.to, k); queue.push({ k: e.to, d: nd })
            }
        }
    }
    return { dist, prev }
}

export class MissionSystem {
    /**
     * @param {object} o
     * @param {() => import('./road.js').RoadSystem} o.getRoad — getter for the PLAY road system
     *        (a getter, not the instance: main.js swaps RoadSystem instances on seed regen)
     * @param {() => {x:number,z:number}} o.getCar
     * @param {(x:number,z:number,heading:number)=>void} o.teleport
     * @param {()=>void} [o.setSpawn] — FEAT-46: set the spawn point to the truck's current pose.
     *        Called on ACCEPT only (never retry): taking a job is the commitment, so it is also the
     *        checkpoint. Optional — headless gates roll missions without ever launching one.
     * @param {(open:boolean)=>void} o.setMapOpen
     * @param {()=>number} [o.getSeed] — world seed; road-surface quality is seeded from it
     * @param {()=>void} [o.onChange] — called whenever the UI-visible state changes
     * @param {()=>({x:number,z:number,r:number}|null)} [o.getRegion] — FEAT-43 story region, when
     *        one is active. Missions are confined to it (see REGION_MARGIN).
     * @param {()=>{day:number,dayTier:number,thresholds:object}} [o.getTerms] — FEAT-53: the
     *        economy's terms at this moment (EconomySystem.terms()). Stamped onto the mission at
     *        ACCEPT and read back at settlement. Optional — without it, jobs grade on the day-1
     *        default thresholds and nothing pays.
     * @param {(result:object, mission:object)=>{payout:number,base:number,tip:number,points:number}} [o.onSettle] —
     *        FEAT-53: settle a finished POI job (EconomySystem.settle). Optional, POI jobs only.
     * @param {()=>number} [o.getClockH] — FEAT-113: the absolute world clock (DaySystem.clockH). Optional
     *        — without it (headless gates) `elapsed` sums the update() steps and nothing expires.
     * @param {()=>?{poly:object[],polyCum:number[]}} [o.getDetour] — BUG-271: the GPS's re-plan of a running job's line from the
     *        truck (StrayGuide), or null. The map's line and the "to go" read it, so they cannot disagree with the chevrons.
     */
    constructor({ getRoad, getCar, getSeed, getRegion, teleport, setSpawn, setMapOpen, onChange, getTerms, onSettle, getClockH, getDetour }) {
        this._getRoad = getRoad
        this._getDetour = getDetour || (() => null)
        this._getCar = getCar
        this._getRegion = getRegion || (() => null)
        this._getSeed = getSeed || (() => 0)
        this._teleport = teleport
        this._setSpawn = setSpawn || null
        this._setMapOpen = setMapOpen
        const changed = onChange || (() => {})
        this._onChange = () => { runLog.on && this._logState(); changed() }   // FEAT-242: every state change comes through here
        this._getTerms = getTerms || null
        this._onSettle = onSettle || null
        this._getClockH = getClockH || null
        this._t0H = 0            // FEAT-113: the world clock at the start line

        // 'idle' | 'generating' | 'offer' | 'countdown' | 'loading' | 'staging' | 'running' | 'done'
        // 'loading' (FEAT-88) comes before 'staging' on a HAUL job only: the load has to be in the
        // bed before the start zone means anything. main.js owns the loading beat (it can see the
        // truck and the debris) and calls loadingDone() when the last piece has dropped.
        // 'countdown' and 'staging' are the two mutually exclusive start rituals: a Quick Job counts
        // down at the pin it teleported you to, a POI job stages inside its start zone (see
        // START_ZONE_R). Nothing ever passes through both.
        this.state = 'idle'
        this.mission = null      // { start, end, par, distance, poly }
        this.elapsed = 0
        this.countdown = 0
        this.result = null       // { elapsed, par, letter, ratio, margin }
        this.leg = 0             // FEAT-102/89: which leg is being driven (a fetch: 0 out, 1 back); a multi-drop: stops handed over
        this._dropped = new Set() // FEAT-291: a multi-drop's stops handed over (poiIds), in any order
        this.drops = new TourGuide()   // FEAT-291: the GPS's shortest tour from the truck through the stops still owed
        this.error = null
        this._trace = []         // driven trace rows (see update); reset on accept
        this._traceTick = 0
        // FEAT-67: the parked POI's live board offers and which one the panel shows. `_plan` is
        // main.js's offer→mission callback (memoized on the offer, so cycling back is instant).
        this.offers = []
        this.offerIdx = 0
        this.offer = null
        this._plan = null
    }

    // ── lifecycle ───────────────────────────────────────────────────────────────────────────

    /** Enter story mode: roll a mission and offer it on the map. */
    enter() {
        this.state = 'generating'
        this.result = null
        this.error = null
        this._onChange()
        // Yield one frame so the "planning" panel paints before the (blocking) stream + routing.
        setTimeout(() => this._generate(), 0)
    }

    /**
     * FEAT-46/67: take a job from the POI you are parked at. The offers are the MISSION BOARD's live
     * offers at that POI (FEAT-67 — the single hidden offer per POI per day is gone); the panel
     * shows one at a time and cycle() steps through them. Each is priced by main.js's `plan`
     * callback — the start is PINNED to the marker's own (edge, arc) point and accepting does NOT
     * teleport — you are already standing there, and the run begins when you drive out of the
     * marker's start zone (START_ZONE_R).
     *
     * Offers whose route cannot be planned are dropped from the list; if none survive, the panel
     * says so and nothing opens.
     *
     * @param {object} poi — a record from PoiSystem.list()
     * @param {object[]} offers — the board's live offers at this POI (opaque here; `.id` is read)
     * @param {(offer:object)=>object|null} plan — offer → priced mission (see planOffer), or null
     */
    enterFromPoi (poi, offers = [], plan = null) {
        if (!poi || !plan || this.isOnJob()) return   // a job in hand is never replaced by an offer
        this.offers = offers.slice()
        this.offerIdx = 0
        this._plan = plan
        this.result = null
        this.error = null
        this._present()
    }

    /** FEAT-67: step the parked panel to the previous (−1) / next (+1) live offer. */
    cycle (delta) {
        if (this.state !== 'offer' || this.offers.length < 2) return
        const n = this.offers.length
        this.offerIdx = ((this.offerIdx + delta) % n + n) % n
        this._present(Math.sign(delta) || 1)
    }

    /** Show offers[offerIdx], skipping (and dropping) any whose route cannot be planned. */
    _present (step = 1) {
        while (this.offers.length) {
            const o = this.offers[this.offerIdx]
            let m = null
            try { m = this._plan(o) } catch (e) { console.warn('[mission] offer planning failed', e) }
            if (m) {
                this.offer = o
                this.mission = m
                this.state = 'offer'
                this._setMapOpen(true)
                this._onChange()
                return
            }
            this.offers.splice(this.offerIdx, 1)
            if (step < 0) this.offerIdx--
            const n = this.offers.length
            if (n) this.offerIdx = ((this.offerIdx % n) + n) % n
        }
        this.offer = null
        this.mission = null
        this.state = 'idle'
        this.error = 'no route found for any offer here'
        this._onChange()
    }

    /**
     * Re-roll the offer. TESTING ONLY, and QUICK JOB ONLY — real story mode has no do-overs, and
     * since FEAT-67 a POI job's offers are the board's: there is nothing at a POI to re-roll.
     */
    regenerate() {
        if (this.state !== 'offer' || this.mission?.fromPoi) return
        this.state = 'generating'
        this._onChange()
        setTimeout(() => this._generate(), 0)
    }

    /**
     * Take the job. Two things happen here that do NOT happen on retry:
     *   • a POI job does not seat you at the start pin — you are already standing on the pad, and it
     *     goes straight to 'staging': turn around at your leisure, the clock starts when you leave
     *     the marker's start zone;
     *   • THE SPAWN POINT MOVES TO WHERE YOU ACCEPTED FROM. Accepting a job is the commitment, so
     *     it is also the checkpoint: reset now and you come back to the job you took, not to
     *     wherever you last happened to stop.
     */
    accept() {
        if (this.state !== 'offer' || !this.mission) return
        // FEAT-53: freeze the TERMS of the contract — pay tier, region and rank thresholds — at the
        // moment of commitment (SM-INV-4; owner 2026-08-01: lock both). Settlement reads these, never the
        // finish-day's values, so a job accepted at 23:58 pays and grades on the day you took it.
        // The converse — accepting at 1 a.m. to buy tomorrow's HIGHER tier — is a RATIFIED feature
        // (DESIGN.md: "Nobody authored it; do not 'fix' it").
        if (this._getTerms) this.mission.terms = this._getTerms()
        // FEAT-142: Impatient / Patient move a courier's TIME thresholds (a smaller ratio is tighter).
        const ts = this.mission.thresholdScale
        if (ts && ts !== 1 && this.mission.terms?.thresholds) {
            const th = this.mission.terms.thresholds
            this.mission.terms = { ...this.mission.terms, thresholds: Object.fromEntries(Object.entries(th).map(([k, v]) => [k, v * ts])) }
        }
        this.mission.dueH = this.offer?.dueH ?? null   // FEAT-113: stamped by the board's take()
        this.mission.expired = false
        this.mission.rankT0 = null   // DEC-827: no target down yet
        // FEAT-67: taking the offer OFF THE BOARD is main.js's job, done just before this call (it
        // owns the board and re-checks the offer is still live — a food offer lives ~2 real minutes).
        // FEAT-103: a requisition line taken at the CAMP (`approach`, set by main.js) waits, untimed,
        // for the truck to park at its source — the load drops there, not here (reachSource()).
        this._launch({ seat: !this.mission.fromPoi, setSpawn: true, load: !!this.mission.bundles && !this.mission.approach })
    }

    /**
     * FEAT-103: parked at the source of a line taken at the camp. The job now begins exactly as if it
     * had been accepted here: a haul goes 'loading', anything else stages in the start zone around you.
     */
    reachSource() {
        if (this.state !== 'staging' || !this.mission?.approach) return false
        this.mission.approach = false
        if (this.mission.bundles) this.state = 'loading'
        this._onChange()
        return true
    }

    /** FEAT-88: the haul load is in the bed — the job stages exactly like any other POI job. */
    loadingDone() {
        if (this.state !== 'loading') return
        this.state = 'staging'
        this._onChange()
    }

    /**
     * Re-run the SAME mission from its start line. TESTING ONLY, like regenerate — real story
     * mode has no do-overs — but for calibration it is exactly what you want: a second lap of a
     * route you now know isolates "learning the road" from everything else.
     */
    retry() {
        if (this.state !== 'done' || !this.mission) return
        // FEAT-53: no retry on a paid job — driving it badly, retrying, and getting paid for the
        // good lap is a direct payout exploit. (The _settled flag below is the second line of
        // defense if this gate is ever bypassed.)
        if (!PAID_JOB_DO_OVERS && this.mission.fromPoi) return
        this.result = null
        // ALWAYS seats, even for a POI job: a retry is a second lap of a known road for calibration,
        // and it is only comparable if it starts at the same start line. Without this you would
        // "retry" from wherever the last run ENDED. It does not move the spawn either — retry is a
        // testing affordance, not a commitment.
        this._launch({ seat: true, setSpawn: false })
    }

    /**
     * Shared start path for accept/retry: (optionally) seat at the start pin, reset the run state,
     * count down.
     *
     * FEAT-46: a POI job skips the seat on ACCEPT — the player drove to the marker themselves and
     * the job starts from where they are parked. (Owner, 2026-07-28: "no need to teleport the car to
     * the road. the player should know they need to get outta there quick.") The pad sits beside the
     * centerline, so the first few meters are the driver's own problem, which is the point — and
     * since 2026-08-02 those meters are UNTIMED: the start zone is where you sort out the pull-out.
     *
     * @param {{seat:boolean, setSpawn:boolean}} o
     */
    _launch({ seat = true, setSpawn = false, load = false } = {}) {
        const s = this.mission.start
        if (seat) this._teleport(s.x, s.z, s.heading)
        // Spawn-checkpoint write, ONLY when we did not just teleport. The teleport's own spawn
        // override already IS the respawn pose (the start pin), and the reseat it queues is
        // ASYNC — calling setSpawn here on the same tick would overwrite that override with the
        // PRE-teleport pose, and the queued reseat would then land the truck right back where it
        // stood (BUG 2026-08-01: "quick job no longer teleports you"). For a POI job (no seat)
        // this reads the pad you are parked on, which is exactly the checkpoint we want.
        if (setSpawn && !seat) this._setSpawn?.()
        this._setMapOpen(false)
        // A POI job STAGES (free to manoeuvre inside its zone, clock starts on the way out); a Quick
        // Job counts down where it was just seated. `seat` is not the discriminator — a POI RETRY
        // seats and must still stage, because its start zone is the thing being retried.
        const staged = !!this.mission.startZone
        this.state = staged ? (load ? 'loading' : 'staging') : 'countdown'
        this._polyIdx = 0            // route-remaining projection restarts at the start pin
        this.leg = 0                 // FEAT-102: a fetch starts on its outbound leg
        this._resetDrops()
        this.countdown = staged ? 0 : COUNTDOWN
        this.elapsed = 0
        this._trace = []
        this._traceTick = 0
        this._onChange()
    }

    /**
     * FEAT-42: the board job in hand as plain data, or null (no job, or a Quick Job — the
     * calibration rig has no offer to re-plan from). The route is NOT in here: resume() is handed it
     * re-planned. What is, is everything that happened to the contract since the plan — the terms
     * frozen at accept, the deadline, the haul pick, the clock, the leg, a failure.
     */
    snapshot() {
        const m = this.mission
        if (!this.isOnJob() || !m?.offerId) return null
        return { state: this.state, elapsed: this.elapsed, t0H: this._t0H, leg: this.leg,
                 dropped: this._anyOrder() ? [...this._dropped] : null,   // FEAT-291: which stops, in any order
                 terms: m.terms ?? null, dueH: m.dueH, expired: !!m.expired, failed: !!m.failed,
                 approach: !!m.approach, bundles: m.bundles, payMult: m.payMult, stockCost: m.stockCost ?? null,
                 sitePaid: m.sitePaid ?? 0,   // DEC-403: the demolition shares already in the wallet
                 rankT0: m.rankT0 ?? null }   // DEC-827: when the first target fell
    }

    /**
     * FEAT-42: put a saved job back in hand. `mission` is its offer re-planned (main.js); `s` is
     * snapshot(). Lands straight in the saved state — no accept (the board took it, the stock was
     * paid, and the spawn checkpoint is the run save's own seat), no countdown, no stage reset.
     */
    resume(offer, mission, s) {
        Object.assign(mission, { terms: s.terms, dueH: s.dueH, expired: s.expired, failed: s.failed,
                                 approach: s.approach, bundles: s.bundles, payMult: s.payMult, stockCost: s.stockCost, sitePaid: s.sitePaid ?? 0, rankT0: s.rankT0 ?? null })
        this.offers = []
        this.offer = offer
        this.mission = mission
        this.result = null
        this.error = null
        this.state = s.state
        this.elapsed = s.elapsed
        this._t0H = s.t0H
        this.leg = s.leg
        this.countdown = 0
        this._polyIdx = mission.legs && s.leg ? mission.legs[s.leg - 1].polyIdx : 0
        // FEAT-291: a save from before any-order handed its stops over in tour order.
        this._resetDrops(s.dropped ?? (this._anyOrder() ? mission.legs.slice(0, s.leg).map(l => l.poiId) : []))
        this._trace = []
        this._traceTick = 0
        this._setMapOpen(false)
        this._onChange()
    }

    /** Put the job down: no offer, no run. (Decline, or leaving the mode.) */
    exit() {
        this.state = 'idle'
        this.mission = null
        this._resetDrops()
        this.result = null
        this.offers = []
        this.offer = null
        this._plan = null
        this._setMapOpen(false)
        this._onChange()
    }

    /**
     * FEAT-67: CANCEL the job in hand — the player phones the customer. The cancel button is the
     * only caller: leaving the route or the region never cancels (owner, 2026-09-27). Returns the
     * board offer id that was cancelled (null for a Quick Job, which has none) so main.js can lock
     * the slot; nothing settles.
     *
     * The job still ends on its result card (owner, 2026-10-15): "abandoned", $0, and `cargo` —
     * main.js's read of what became of the load ({ kind, … }, or null when there was none).
     * "continue" then puts it down like any finished job.
     */
    cancel(cargo = null) {
        if (!this.isOnJob()) return null
        const id = this.mission?.offerId ?? null
        // DEC-403: a demolition job's shares stay paid — `payout` says what the job put in the wallet (the run log reads it).
        this.result = { abandoned: true, elapsed: this.elapsed, payout: this.mission?.sitePaid ?? 0, base: 0, tip: 0, points: 0, cargo }
        this.state = 'done'
        this._onChange()
        return id
    }

    /** FEAT-242: one run-log line per state (or offer) change — the offer, the job's scalars and terms, the result. */
    _logState() {
        const key = this.state + ':' + (this.offer?.id ?? '')
        if (key === this._logKey) return
        this._logKey = key
        const m = this.mission, r = this.result
        runLog.event('mission', {
            state: this.state, elapsed: Math.round((this.elapsed ?? 0) * 10) / 10,
            offer: this.offer ? scalars(this.offer) : null,
            spec: this.offer?._spec ? scalars(this.offer._spec) : null,
            job: m ? { ...scalars(m), terms: m.terms ? { ...scalars(m.terms), thresholds: m.terms.thresholds } : null } : null,
            result: r ? { ...scalars(r), award: r.award?.name ?? null, cargo: r.cargo ? scalars(r.cargo) : null } : null,
        })
    }

    /**
     * DEC-827: the clock the rank (and so the tip) reads. A demolition job (`rankPar`, demolition.js sitePar) counts from
     * its first target down (`rankT0`, on the mission clock) and stands at 0 until then; every other job, from the start line.
     */
    rankElapsed() {
        const m = this.mission
        return !m?.rankPar ? this.elapsed : m.rankT0 == null ? 0 : this.elapsed - m.rankT0
    }

    /** True while a job is taken and not yet finished — the states the cancel button applies to. */
    isOnJob() { return ON_JOB_STATES.has(this.state) }

    isActive() { return this.state !== 'idle' }

    /** Markers for the 2D map (null when there's nothing to draw). */
    markers() {
        if (!this.mission) return null
        const { legs, fetch } = this.mission
        // FEAT-291: a running multi-drop's line is the guide's tour from the truck (the demolition site's _siteLine).
        return { start: this.mission.start, end: this.mission.end, poly: (this._anyOrder() && this.isOnJob() && this.drops.tour?.poly) || this._getDetour()?.poly || this.mission.poly,   // BUG-271: the GPS's re-plan
                 pickup: fetch ? legs[0].end : null,
                 // FEAT-89: a multi-drop's stops short of the last, in tour order.
                 stops: legs && !fetch ? legs.slice(0, -1).map(l => l.end) : null }
    }

    /**
     * FEAT-102/89: the POI a running job is waiting for you to park at — a fetch's pickup, or a
     * multi-drop's stop short of the last — or null (on the last leg, or not running). main.js's
     * park trigger reads it. The last leg arrives by driving up, like any point-to-point job.
     */
    pickupPoiId() {
        const legs = this.mission?.legs
        // FEAT-113: nor past its deadline, when a stop can no longer pay.
        // FEAT-144: nor while its loose load is out of the bed (main.js sets cargoOut) — go back for it.
        return this.state === 'running' && legs && this.leg < legs.length - 1 && !this.mission.failed && !this.mission.expired && !this.mission.cargoOut
            ? legs[this.curLeg()].poiId : null
    }

    /** FEAT-291: every POI a park hands something over at right now — a multi-drop's owed stops, in ANY order, while more
     *  than one is owed (the last arrives by driving up); a fetch's pickup. Empty when nothing waits on a park. */
    pickupPoiIds() {
        const id = this.pickupPoiId()
        if (!id || !this._anyOrder()) return id ? [id] : []
        return this.mission.legs.filter(l => !this._dropped.has(l.poiId)).map(l => l.poiId)
    }

    /** FEAT-291: true on a multi-drop (stops in any order); a fetch's two legs stay in order. */
    _anyOrder() { return !!this.mission?.legs && !this.mission.fetch }

    /** FEAT-291: index into mission.legs of the stop the GPS leads to: a fetch's leg; a multi-drop's first owed stop on
     *  the guide's tour (before one lands, in the planned order). */
    curLeg() {
        const legs = this.mission?.legs
        if (!legs || !this._anyOrder()) return this.leg ?? 0
        const id = this.drops.leg?.customers?.[0]?.id
        const i = legs.findIndex(l => l.poiId === id && !this._dropped.has(id))
        return i >= 0 ? i : Math.max(0, legs.findIndex(l => !this._dropped.has(l.poiId)))
    }

    _resetDrops(ids = []) {
        this.drops.cancel()
        this.drops = new TourGuide()
        this._dropped = new Set(ids)
        // BUG-212: the guide keeps the planned order (the shortest from the giver) unless a re-plan beats it by keepM.
        this.drops.order = this.mission?.stopIds?.filter(id => !this._dropped.has(id)) ?? null
    }

    /** FEAT-291: re-plan the guide's tour (TourGuide.poll) through the multi-drop's stops still owed, from the truck. */
    _pollDrops() {
        const m = this.mission
        const owed = m.legs.filter(l => !this._dropped.has(l.poiId)).map(l => l.pt).filter(Boolean)
        if (owed.length) this.drops.poll(this._getRoad(), this._getCar(), owed, this._planRegion(this._getRoad()), _nowS())
    }

    /**
     * FEAT-102: what the GPS guides along. A fetch's route lies exactly on top of itself, so a GPS
     * tracking the WHOLE thing cannot tell the outbound pass from the return after the U-turn —
     * it kept matching the outbound and pointing back at the pickup (owner, 2026-10-08). So each
     * leg is handed over as its OWN route: a new object per leg, which gps.js re-bakes and
     * re-acquires from zero (its identity seam). Any other job is its own route, as before.
     */
    guideRoute() {
        const m = this.mission
        if (!m?.legs) return m
        // FEAT-291: a multi-drop follows the guide's tour from the truck once one has landed and leads to a stop still owed.
        const g = this._anyOrder() && this.drops.leg
        if (g && !this._dropped.has(g.customers?.[0]?.id)) return g
        if (!m._legRoutes) {
            const cut = [0, ...m.legs.slice(0, -1).map(l => l.segIdx), m.segments.length]
            // BUG-284: each leg carries its own poly (the stretch of the job's polyline it covers): the stray test measures against it.
            m._legRoutes = m.legs.map((l, i) => ({ segments: m.segments.slice(cut[i], cut[i + 1]), objective: l.objective,
                poly: m.poly?.slice(i ? m.legs[i - 1].polyIdx : 0, l.polyIdx + 1) }))
        }
        return m._legRoutes[this.curLeg()]
    }

    /**
     * FEAT-102: the item is acquired — main.js calls this when the parking brake latches at the
     * pickup (owner, 2026-10-08: "pull up and park; the item is instantly acquired"). FEAT-89: or
     * handed over at a multi-drop stop. Advances to the next leg. False (and nothing changes) unless
     * a job is running on a leg that ends in a park.
     */
    acquire(poiId = this.pickupPoiId()) {
        if (!poiId || !this.pickupPoiIds().includes(poiId)) return false
        const legs = this.mission.legs
        this._polyIdx = legs[this._anyOrder() ? legs.findIndex(l => l.poiId === poiId) : this.leg].polyIdx   // the projection resumes at the stop
        this.leg++
        // FEAT-291: a multi-drop's stop, in any order. The tour through the rest is planned at once (a few ms at ≤ 4 stops), so
        // the GPS never leads for a frame to the stop just handed over.
        // A plan still in flight went through this stop: dropped for the new one.
        if (this._anyOrder()) { this._dropped.add(poiId); this.drops.cancel(); this._pollDrops(); this.drops.pump(Infinity) }
        this._onChange()
        return true
    }

    /**
     * FEAT-30 calibration: everything needed to work out WHY a run scored the way it did, as a
     * downloadable blob. The point is to close the loop on subjective reports ("felt slow, got S")
     * — which need the route's shape, not just the score, to explain.
     *
     * Reports the profile par ACTUALLY priced (via par.js's own sampleRoute) rather than
     * re-deriving it here, so the export can't drift from the thing it is describing.
     */
    exportRun(note = '') {
        if (!this.mission) return null
        return buildRunExport({
            note,
            segs: this.mission.segments,
            result: this.result && !this.result.expired
                ? { elapsed_s: +this.result.elapsed.toFixed(2), par_s: +this.result.par.toFixed(2),
                    ratio: +this.result.ratio.toFixed(3), letter: this.result.letter,
                    margin_s: +this.result.margin.toFixed(2) }
                : { elapsed_s: +this.elapsed.toFixed(2), par_s: +this.mission.par.toFixed(2), incomplete: true },
            edges: this.mission.edges,
            start: { x: +this.mission.start.x.toFixed(1), z: +this.mission.start.z.toFixed(1),
                     heading_rad: +this.mission.start.heading.toFixed(4) },
            end: { x: +this.mission.end.x.toFixed(1), z: +this.mission.end.z.toFixed(1) },
            trace: this._trace,
            seed: this._getSeed(),
        })
    }

    /**
     * The POI start threshold ({x,y,z,r}) of the job in hand, or null for a Quick Job. Read by
     * main.js to draw the in-world circle; the zone exists from the moment the offer is rolled, but
     * only 'staging' has any reason to show it.
     */
    startZone() { return this.mission?.startZone || null }

    /**
     * Meters of slack left inside the start zone: r − (distance from its center). Zero or below
     * means the truck has crossed the threshold. Returns 0 when there is no zone, so a job that
     * somehow reaches 'staging' without one starts immediately rather than hanging there forever.
     */
    startZoneExitDist() {
        const z = this.mission?.startZone
        if (!z) return 0
        const c = this._getCar()
        return z.r - Math.hypot(c.x - z.x, c.z - z.z)
    }

    /** Meters remaining, as the crow flies. Used for the ARRIVAL check (a radius on a point). */
    distanceToGo() {
        if (!this.mission) return 0
        // FEAT-102: a fetch measures to the CURRENT leg's end — the pickup, then home.
        const legs = this.mission.legs
        const c = this._getCar(), e = legs ? legs[this.curLeg()].end : this.mission.end
        return Math.hypot(c.x - e.x, c.z - e.z)
    }

    /**
     * Meters remaining ALONG THE ROUTE to the current leg's end (BUG-205) — the honest HUD number. Crow-flies distance INCREASES
     * while you drive a winding route correctly, which reads as "going the wrong way" (and once
     * broke a verification run). Projects the car onto the mission polyline (windowed around the
     * last match, full re-scan when the window loses the car) and reports the arc left from there.
     * Arrival still uses distanceToGo() — this is display, not game state.
     */
    routeRemaining() {
        const m = this.mission
        if (!m || !m.poly || m.poly.length < 2 || !m.polyCum) return this.distanceToGo()
        const tour = this._tourLeft()
        if (tour) return tour[0]
        const c = this._getCar()
        const dt = this._getDetour()   // BUG-271: the re-planned line ends at the same leg end, so the leg left is the arc left along it
        if (dt?.polyCum) return routeLeftM(dt, c.x, c.z)
        const poly = m.poly, cum = m.polyCum
        const last = this._polyIdx ?? 0
        let bi = last, bd = Infinity
        const scan = (lo, hi) => {
            for (let i = lo; i <= hi; i++) {
                const d = (poly[i].x - c.x) ** 2 + (poly[i].z - c.z) ** 2
                if (d < bd) { bd = d; bi = i }
            }
        }
        // FEAT-102: on a fetch's return leg the route retraces the outbound points, so never match
        // back onto the outbound half — the number would read the whole job again. (FEAT-89: any
        // leg past the first floors at the stop it left.)
        const li = this.curLeg()
        const floor = m.legs && li ? m.legs[li - 1].polyIdx : 0
        // BUG-205 (owner 11-17: "the waypoint distance measure at top of screen is wrong"): a multi-stop job reads to the
        // stop the GPS leads to (guideRoute's leg), never to the job's end; and the projection stays on that leg.
        const ceil = m.legs?.[li]?.polyIdx ?? poly.length - 1
        scan(Math.max(floor, last - 20), Math.min(ceil, last + 40))
        if (bd > 200 * 200) scan(floor, ceil)     // off the window (teleport, big shortcut)
        this._polyIdx = bi
        return Math.max(this.distanceToGo(), cum[ceil] - cum[bi])
    }

    /**
     * BUG-205 follow-up (owner 11-18: "add back in total distance… it helps you plan"): metres left for the WHOLE job
     * along its line — the current leg (routeRemaining) plus every leg after it, in the order the GPS follows; a fetch's
     * is out and back. Equals routeRemaining on a single-stop job and on the last leg.
     */
    routeTotalRemaining() {
        const m = this.mission, tour = this._tourLeft(), leg = tour ? tour[0] : this.routeRemaining()
        if (tour) return tour[1]
        if (!m?.legs || !m.polyCum) return leg
        const cum = m.polyCum, ceil = m.legs[this.curLeg()]?.polyIdx ?? cum.length - 1
        return leg + cum[cum.length - 1] - cum[ceil]
    }

    /** FEAT-291: [the leg, the whole job] left along the guide's tour from the truck — a running multi-drop once its tour
     *  has landed and leads to a stop still owed — or null. The leg is its own slice of the line (routeLeftM), so a tour
     *  that doubles back cannot match the far arm; the total adds the tour past that first stop. */
    _tourLeft() {
        const t = this._anyOrder() && this.state === 'running' && this.drops.tour, f = t?.stopsAt?.[0]
        if (!f || this._dropped.has(f.c.id)) return null
        const c = this._getCar(), cum = t.polyCum
        const leg = routeLeftM({ poly: t.poly.slice(0, f.p + 1), polyCum: cum.slice(0, f.p + 1) }, c.x, c.z)
        return [leg, leg + cum[cum.length - 1] - cum[f.p]]
    }

    // ── per-frame ───────────────────────────────────────────────────────────────────────────
    /** Cheap: a countdown tick and one distance check. Safe to call every frame. */
    update(dt) {
        // FEAT-113: past the deadline the job is dead in hand — nothing starts, nothing arrives. It
        // waits for the player to park and sign it off (expire()), never pops a card mid-drive.
        const m = this.mission
        // FEAT-395 (DEC-713): a noFail job (the tutorial's first) shows its deadline but never expires.
        if (m?.dueH != null && !m.expired && !m.noFail && this.isOnJob() && this._getClockH?.() >= m.dueH) {
            m.expired = true
            this._onChange()
        }
        if (m?.expired) return
        // No _onChange() on the countdown/elapsed ticks — those are redrawn by main.js's throttled
        // ~10 Hz HUD block. Firing it per physics step would be 60 DOM writes a second.
        if (this.state === 'countdown') {
            this.countdown -= dt
            if (this.countdown <= 0) this._startRun()
            return
        }
        // Staging: one distance check. Crossing OUT of the start zone is the start — there is no
        // countdown, no hold, and no way back in (the zone is a threshold, not a trigger volume, so
        // re-entering it does not stop the clock you already started).
        if (this.state === 'staging') {
            if (m.approach) return     // FEAT-103: still driving to the source — nothing is timed yet
            if (this.startZoneExitDist() <= 0) { this._startRun(); this._onChange() }
            return
        }
        if (this.state !== 'running') return
        if (this._anyOrder()) this._pollDrops()   // FEAT-291: cheap until due (TourGuide.poll); main.js pumps the plan
        this.elapsed = this._getClockH ? (this._getClockH() - this._t0H) * secPerGameH() : this.elapsed + dt
        if (m.siteDown > 0) m.rankT0 ??= this.elapsed   // DEC-827: main.js counts the targets down (siteDown)

        // Driven trace — where you actually were and what you were doing, at TRACE_HZ. This is the
        // richest single signal for fitting anything later: it says WHERE time went, not just how
        // much. Downsampled off the 60 Hz physics step; a 3-minute run is ~1800 rows, small next to
        // the topology array.
        if ((this._traceTick++ % TRACE_DIV) === 0) {
            const c = this._getCar()
            this._trace.push(traceRow(c, this.elapsed))
        }
        // FEAT-102: a fetch's outbound leg ends with a PARK at the pickup (acquire()), never a
        // drive-by — and the giver's own end sits inside the start zone, so testing it here would
        // finish the job on its first frame. FEAT-89: a multi-drop's stops short of the last, too.
        if (this.mission.legs && this.leg < this.mission.legs.length - 1) return
        // FEAT-97: a fragile load destroyed on the way has failed the job — there is nothing left to
        // deliver; main.js's "clean up cargo" is the way out of it. FEAT-144: a loose load out of the bed
        // (cargoOut) has not failed it — the job just cannot finish until the load is back in the bed.
        if (this.mission.failed || this.mission.cargoOut) return
        // FEAT-65 slice 2: a demolition job is done when its site is CLEARED (main.js sets `cleared` as
        // the last target falls), wherever the truck is — not on arrival, so it can turn back for a miss.
        if (this.mission.targets ? this.mission.cleared : this.distanceToGo() <= ARRIVE_RADIUS) {
            const par = this.mission.rankPar || this.mission.par, elapsed = this.rankElapsed()   // DEC-827: the bar's own two numbers
            // FEAT-53: grade on the thresholds FROZEN at accept (missing terms → day-1 default
            // inside gradeRun — headless gates and free-roam rolls are unchanged).
            this.result = { elapsed, par, ...gradeRun(elapsed, par, this.mission.terms?.thresholds) }
            // Settle a paid job exactly once (_settled = the double-pay guard; it lives on the
            // mission object so ANY future re-entry path inherits it). Quick Job never settles —
            // it is the calibration rig and pays nothing. The settle callback runs inside the
            // physics step, so a broken economy must degrade to "no payout", never a dropped loop.
            if (this.mission.fromPoi && !this.mission._settled && this._onSettle) {
                this.mission._settled = true
                try {
                    const s = this._onSettle(this.result, this.mission)
                    if (s) {
                        this.result.payout = s.payout; this.result.points = s.points; this.result.award = s.award ?? null
                        this.result.base = s.base ?? s.payout; this.result.tip = s.tip ?? 0   // the result card's two rows
                        this.result.dock = s.dock ?? 0; this.result.dockPct = s.dockPct ?? 0   // DEC-823: …and its damage line
                        if (s.care) this.result.care = s.care   // …or its care line
                        if (s.deedMove) this.result.deedMove = s.deedMove   // DEC-848: the condition moved the deed; the card says why
                    }
                } catch (e) {
                    console.warn('[mission] settle failed — run graded but unpaid', e)
                }
            }
            this.state = 'done'
            this._onChange()
        }
    }

    /**
     * DEC-289 (owner, 2026-11-15): parked under the brake the world clock stands still, the job in hand does not.
     * main.js calls this on each parked step with the game hours the clock would have moved: the start line and
     * the deadline move that much earlier, so elapsed (and the rank bar on it) and "due in" run at the driving
     * rate. True when the deadline moved (main.js then tells the board, which locks the slot on the same line).
     */
    spendParked(dH) {
        const m = this.mission
        if (!this.isOnJob() || !m || m.expired || !(dH > 0)) return false
        if (this.state === 'running') this._t0H -= dH
        if (!Number.isFinite(m.dueH)) return false
        m.dueH -= dH
        return true
    }

    _startRun() {
        this.state = 'running'
        this.elapsed = 0
        this._t0H = this._getClockH?.() ?? 0
    }

    /**
     * FEAT-113: sign off a job whose deadline passed — main.js's "mission expired" button, pressed
     * parked. The result card says so; nothing settles. Returns the board offer id (the board has
     * already locked the slot at the deadline, so main.js has nothing to lock).
     */
    expire() {
        if (!this.mission?.expired || !this.isOnJob()) return null
        this.result = { expired: true, dueH: this.mission.dueH, payout: this.mission.sitePaid ?? 0 }   // DEC-403: the shares kept, no tip
        this.state = 'done'
        this._onChange()
        return this.mission.offerId ?? null
    }

    /**
     * True while the player must sit still (the start countdown holds the truck).
     *
     * 'staging' is deliberately NOT held: manoeuvring inside the start zone is the whole point of it
     * — a hold there would be the 3-2-1 launch by another name.
     */
    isHeld() { return this.state === 'countdown' }

    // ── generation ──────────────────────────────────────────────────────────────────────────
    _generate() {
        try {
            // A roll can come up empty because the FEAT-43 region rejected the leg it happened to
            // draw (guard 2 only fires after the route is built), so inside a region we re-roll
            // before reporting failure. Retries are cheap THERE and only there: the region is
            // pre-warmed, so every edgeParData is a cache hit. Outside a region a failed roll still
            // reports immediately — retrying could route live edges and block for seconds.
            const tries = this._getRegion() ? REGION_ROLL_TRIES : 1
            this.mission = null
            for (let i = 0; i < tries && !this.mission; i++) this.mission = this._roll(null)
            if (this.mission) { this.mission.fromPoi = null; this.mission.startZone = null }
            this.state = this.mission ? 'offer' : 'idle'
            if (!this.mission) this.error = 'no route found near here — try again'
            if (this.mission) this._setMapOpen(true)
        } catch (e) {
            console.warn('[mission] generation failed', e)
            this.error = String(e && e.message || e)
            this.state = 'idle'
        }
        this._onChange()
    }

    /**
     * FEAT-67: price one board offer from `poi` WITHOUT touching the system's state — the map's
     * hover card and the parked panel both call this (through main.js, which memoizes the result on
     * the offer). Same retry rule as _generate, but every roll draws from the offer's own seeded
     * stream, so the same offer always plans the same route.
     *
     * @param {object} poi — the source POI (PoiSystem record)
     * @param {object} o
     * @param {()=>number} o.rng — the offer's route stream (OfferBoard.routeRng)
     * @param {{kind:'poi'|'roadside', pick:number, pois:object[], strict?:boolean}|null} o.dest —
     *        destination wish: a POI (chosen by `pick` among the reachable candidates in `pois`) or a
     *        roadside point. A POI wish that finds no reachable candidate falls back to roadside —
     *        unless `strict` (FEAT-100: a thing bound for a class), when the roll fails instead.
     *        `fetch` (FEAT-102): the POI is a PICKUP and the job comes back here — see fetchRoute.
     *        `stops` (FEAT-89): a MULTI-DROP of up to that many POIs of `pois` — see _multiDrop.
     * @returns {object|null} the mission, with fromPoi / startZone / endPoiId set
     */
    planOffer (poi, { rng, dest = null, minM = 0, distMemo = null } = {}) {
        const anchor = { aId: poi.aId, bId: poi.bId, s: poi.s, poiId: poi.id }
        const tries = this._getRegion() ? REGION_ROLL_TRIES : 1
        let m = null
        for (let i = 0; i < tries && !m; i++) m = this._roll(anchor, { rng, dest, minM, distMemo })
        if (!m) return null
        if (dest?.fetch) m = fetchRoute(m, poi.id)
        if (dest?.stops > 1) m = this._multiDrop(m, { rng, dest, tries, poi })
        m.fromPoi = poi.id
        // The start threshold is centered on the MARKER (where you are parked), not on the mission's
        // road-side start pin ~11 m out across the shoulder.
        m.startZone = { x: poi.x, z: poi.z, y: poi.y ?? 0, r: START_ZONE_R }
        return m
    }

    /**
     * FEAT-89: grow a planned first leg into a MULTI-DROP — each next stop is the NEAREST of `pois`
     * not yet on the tour, by road from the stop before (the order is chosen for you; the paper
     * route's nearest-next idea without its coverage scoring). Every leg is an ordinary anchored POI
     * roll from the stop it leaves, so it keeps the courier floor and band. A stop that plans no leg
     * ends the tour short; a tour of one stop is a plain point-to-point job.
     */
    _multiDrop (first, { rng, dest, tries, poi }) {
        const legs = [first], used = new Set([first.endPoiId])
        while (legs.length < dest.stops) {
            const at = dest.pois.find(q => q.id === legs[legs.length - 1].endPoiId)
            const pois = dest.pois.filter(q => !used.has(q.id))
            if (!at || !pois.length) break
            const anchor = { aId: at.aId, bId: at.bId, s: at.s, poiId: at.id }
            let m = null
            for (let i = 0; i < tries && !m; i++) m = this._roll(anchor, { rng, dest: { kind: 'poi', pois, strict: true, nearest: true } })
            if (!m) break
            legs.push(m); used.add(m.endPoiId)
        }
        return legs.length > 1 ? this._tourOf(poi, legs, dest.pois) ?? joinLegs(legs) : first
    }

    /**
     * FEAT-291 (owner, 2026-11-18: "the router should choose the shortest path through all of them and show you that as the
     * default route. Basically reuse the old paper customer routing"): the stops _multiDrop chose, in the SHORTEST order
     * from the giver — the paper round's planner (planTourJob: each stop an (edge, arc) point spliced into the graph,
     * Held-Karp exact), drained at once. Par is that tour priced once, the reference driver halting at every stop, so pay
     * and the deadline follow its length. Each leg keeps its stop's point (`pt`) for the guide's re-plan. Null — the greedy
     * order stands (joinLegs) — when the planner cannot reach every stop or its line leaves the wall (FEAT-43 guard 2).
     */
    _tourOf (poi, legs, pois) {
        const road = this._getRoad(), region = this._planRegion(road)
        const stops = legs.map(l => pois.find(q => q.id === l.endPoiId))
        if (!poi || stops.some(q => !q)) return null
        const t = stepJob(planTourJob(road, poi, stops, stops.length, region, REGION_MARGIN), Infinity).value
        if (!t || t.stopsAt.length !== legs.length) return null
        if (region && t.poly.some(p => Math.hypot(p.x - region.x, p.z - region.z) > region.r - REGION_MARGIN)) return null
        const byId = new Map(legs.map(l => [l.endPoiId, l]))
        const out = t.stopsAt.map(({ n, p, c }) => ({ end: byId.get(c.id).end, poiId: c.id, polyIdx: p, segIdx: n, objective: byId.get(c.id).objective, pt: c }))
        // The last stop arrives by driving up, like any job's end (joinLegs' shape); par ends at rest either way.
        const segments = t.segments.map((g, i, a) => (i === a.length - 1 && g.stop ? { ...g, stop: false } : g))
        const pr = computePar(segments), fin = byId.get(out.at(-1).poiId), g0 = segments[0]
        const sp = g0.centerline.pointAt(g0.s0), st = g0.centerline.tangentAt(g0.s0), dir = g0.s1 >= g0.s0 ? 1 : -1
        return {
            ...legs[0], start: { x: sp.x, z: sp.z, heading: headingToFace(st.x * dir, st.z * dir) },
            end: fin.end, endPoiId: fin.endPoiId, objective: fin.objective, par: pr.time, distance: pr.distance,
            poly: t.poly, polyCum: t.polyCum, segments, edges: segments.length, legs: out, stopIds: out.map(l => l.poiId),
        }
    }

    /** The wall a roll plans inside: the story region, or (FEAT-77 follow-up, see _roll) the streamed network's band. */
    _planRegion (road) {
        return this._getRegion()
            ?? (road._networkCenter && road._proto?.radius
                ? { x: road._networkCenter.x, z: road._networkCenter.z, r: road._proto.radius } : null)
    }

    /**
     * BUG-128: the planners' edges ('ka|kb', ka < kb) with both nodes inside `inRegion` whose ROAD leaves it
     * (edgeLeaves; guard 2 samples the route every 25 m). Cached per network revision and region: the network is
     * frozen while a region is live, so this runs once per region, not once per roll.
     */
    _bowingEdges(road, g, inRegion, region) {
        const tag = `${road._networkRev}|${region.x}|${region.z}|${region.r}`
        if (this._bowing?.tag === tag) return this._bowing.set
        const set = new Set()
        for (const [a, b] of g.edges) {
            if (!inRegion(g.pos(a)) || !inRegion(g.pos(b))) continue   // guard 1 drops it already
            if (!edgeLeaves(road, a, b, inRegion)) continue
            const ka = g.key(a), kb = g.key(b)
            set.add(ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`)
        }
        this._bowing = { tag, set }
        return set
    }

    /**
     * Roll one mission. Plan on the node graph with road-meter edge lengths (BUG-52; cheap — anchors
     * only, no routing), then route ONLY the chosen path and price it with the par oracle.
     *
     * Par is the time on THIS route, the geometrically shortest one. That is honest for a beta
     * harness — it's the line a player naturally takes — but note it is not min-par over all
     * routes; a cleverer line through the network could beat par for reasons that aren't driving.
     *
     * @param {{aId:any,bId:any,s:number}|null} [anchor] — FEAT-46: pin the START to a POI's exact
     *   (graph edge, arc) point instead of rolling it.
     * @param {object} [o]
     * @param {()=>number} [o.rng] — FEAT-67: the roll's randomness. A board offer passes its own
     *   seeded stream (same offer → same route); Quick Job keeps Math.random (SM-INV-12 run layer).
     * @param {object|null} [o.dest] — FEAT-67: destination wish (see planOffer). Anchored rolls only.
     * @param {number} [o.minM] — a leg floor in road meters on top of the planner's own (an item
     *   reward needs the distance, owner 2026-10-25). Anchored POI legs only; the roadside floor
     *   (LEG_MIN) is above any value passed today.
     */
    _roll(anchor = null, { rng = Math.random, dest = null, minM = 0, distMemo = null } = {}) {
        const road = this._getRoad()
        if (!road) return null
        // The POST-CULL registered network — the roads that actually exist. Planning off the raw
        // Urquhart set (what this did originally) invents routes across empty hillsides.
        const g = road.networkGraph()
        if (!g.edges.length) return null

        // FEAT-43 guard 1: drop everything outside the story region before any planning happens.
        // buildGraphAdj applies it per EDGE — see the note there for why that is the part that
        // matters. Guard 2 (the routed polyline) is further down.
        // FEAT-77 follow-up (2026-09-08): with no story region, fence the roll to the BAND the
        // network was streamed on, less the same margin. The streamed graph reaches well past its
        // nominal radius (FEAT-43 measured 2783 m of nodes on a 1400 m band), and a T on that
        // frontier can exist in this band and not in the 320 m play band the truck streams on
        // arrival — its side road's far node lies beyond the other band's graph margin. A mission
        // planned onto a frontier edge then "evaporates" (mission-network's drop-point check,
        // seed 6 (3825,-1225): 1.95 km from a 1400 m band center). Ground inside the radius is
        // complete in both bands; the frontier is not, and it is not the planner's to roll on.
        const region = this._planRegion(road)
        const rMax = region ? region.r - REGION_MARGIN : Infinity
        const inRegion = (p) => !region || Math.hypot(p.x - region.x, p.z - region.z) <= rMax

        const { posOf, idOf, adj } = buildGraphAdj(g, inRegion, region?.nodes)
        // BUG-128: guard 1 by the ROAD, not only its nodes. An edge whose two nodes sit inside the wall can still bow past
        // it (3109505264: to 2485 m, past the 2410 m fade line), and guard 2 below refuses every route that drives such
        // an edge. Left in the graph, Dijkstra put that edge on the shortest path, guard 2 refused the route, nothing
        // searched again, and a requisition line, which must always plan (SM-INV-7), never did. Dropped here, the search
        // only finds routes guard 2 accepts. Planning only: poi.js places on the plain graph, so no POI moves.
        if (region) {
            const bow = this._bowingEdges(road, g, inRegion, region)
            const ek = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`)
            if (bow.size) for (const [k, es] of adj) adj.set(k, es.filter(e => !bow.has(ek(k, e.to))))
        }

        // Start node: ANY node in the planned network, not just the one nearest the car. _launch()
        // teleports the player to the start pin regardless (see accept/retry), so pinning the start
        // to the car threw away nearly the whole streamed network as possible origins and made every
        // mission radiate from one point — a handful of shortest-path fans that all shared a long
        // common prefix ("a couple of options with subtle variations"). Rolling BOTH endpoints freely
        // turns the pool from O(endpoints) into O(pairs) at zero extra streaming cost (the network
        // already holds these roads). "The whole network" is now the frozen region band, so the
        // thing that bounds a job is the WALL rather than a window that slid about with the truck;
        // the shortest-path route body stays intentional (a quick job takes the natural line).

        // Dijkstra over the graph's road-meter edges (BUG-52) from one start → reachable nodes in the leg band,
        // capped at MAX_EDGES hops. No routing here (graph metric only), so it's cheap to run per
        // start candidate. Returns the parent chain plus the qualifying endpoints.
        const legCandidates = (startK, lo = LEG_MIN, hi = LEG_MAX) => {
            const { dist, prev } = graphDijkstra(adj, startK, hi)
            const ends = [...dist.entries()]
                .filter(([k, d]) => d >= lo && d <= hi && k !== startK)
                .filter(([k]) => _pathLength(prev, k, startK) <= MAX_EDGES)
            return { prev, ends, dist }
        }

        let startK = null, prev = null, endK = null
        // FEAT-46: the anchored roll. A POI sits mid-edge, so the leg LEAVES that edge through one
        // of its two nodes; that node is the start of the ordinary node-path search, and the partial
        // stretch from the POI out to it is prepended as a segment afterwards. The player is NOT
        // teleported — they are already standing on the pad — so unlike the free roll there is no
        // freedom in where this begins.
        let exitK = null
        // FEAT-67: a destination POI, when the offer wants one and one is reachable. `entry` is the
        // node of the destination's edge the route comes in through — the NEARER one by graph
        // distance, so the route never drives past the POI and doubles back to it. (The path to the
        // nearer node cannot pass through the farther one: that node would then be nearer.)
        let destPoi = null
        let direct = false   // BUG-125: destPoi is on the giver's own edge, driven straight along it
        if (anchor) {
            const ka = g.key(anchor.aId), kb = g.key(anchor.bId)
            const onA = adj.has(ka), onB = adj.has(kb)
            if (!onA && !onB) return null      // POI edge outside the planner's set
            // FEAT-65: the expedition camp's road is cut at the wall — ONE node on the graph — so the job the
            // camp gives (its demolition line) leaves through that inner node. Every roster POI has both on.
            const pair = !onA ? [[kb, ka]] : !onB ? [[ka, kb]] : rng() < 0.5 ? [[ka, kb], [kb, ka]] : [[kb, ka], [ka, kb]]
            const edgeKey = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`)
            const srcEdge = edgeKey(ka, kb)
            if (dest?.kind === 'poi' && dest.pois?.length) {
                // Every courier leg takes the POI floor, strict wishes too (owner, 2026-10-25: a
                // 0.3 km courier rewarding a mounted tire — "increase the courier floor to 1 km").
                // FEAT-100 had let a strict wish (a thing bound for a class) go down to zero hops;
                // now the one school being too near means that offer does not plan. `minM` raises
                // the floor further for an offer carrying an item (data/offers.js BONUS_LEG_MIN_M).
                // FEAT-103: a requisition line (`anyLeg`) must ALWAYS plan — its source and the camp
                // are fixed for the run, so a leg band that refused them would make it unwinnable
                // (SM-INV-7). It takes any length and any hop count.
                const lo = dest.anyLeg ? 0 : Math.max(POI_LEG_MIN, minM)
                const hi = dest.anyLeg ? Infinity : LEG_MAX
                // BUG-125: a destination on the giver's OWN edge. The route below is always head + node path +
                // tail (out to a node, through the graph, in from a node), so it could reach one only by driving
                // past it to the junction and back, or round the block — which is why the node-path candidates
                // skip it (srcEdge, FEAT-67). It is driven STRAIGHT along the shared road instead: one partial
                // segment, the leg band measured along it, joining every exit's options on equal terms.
                const own = []
                const se = road.edgeParData(anchor.aId, anchor.bId)
                if (se) {
                    const off = se.arcOffset ?? 0, L = se.arcLength ?? se.centerline.length
                    const at = (x) => Math.max(off, Math.min(off + L, x))
                    for (const q of dest.pois) {
                        if (q.id === anchor.poiId || edgeKey(g.key(q.aId), g.key(q.bId)) !== srcEdge) continue
                        const d = Math.abs(at(q.s) - at(anchor.s))
                        if (d >= Math.max(lo, 1) && d <= hi) own.push({ q, d, direct: true })
                    }
                }
                // FEAT-89: `nearest` takes the closest candidate over BOTH exits (a multi-drop's next stop), by road
                // from the exit node. FEAT-292 (DEC-424): `nearerEnd` (a requisition line) takes it over both exits by
                // the whole drive, the stretch from the POI out to that exit included: the nearer end of its road.
                // FEAT-363: …and the stretch IN, from the destination's entry node to it (tailM), which also picks that
                // entry. Without it a truck's re-plan to a door just past the far end of its own long road (a circuit
                // gate) went in from the door's other end, round the whole loop. A one-node destination (the camp, at
                // the wall) has no choice of entry, so a requisition line is unchanged.
                const endM = (ed, k, s) => {   // arc along `ed` from its end at node k to arc s
                    const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length, p = posOf.get(k)
                    const pE = ed.centerline.pointAt(off + L), pS = ed.centerline.pointAt(off)
                    const s1 = Math.hypot(pE.x - p.x, pE.z - p.z) < Math.hypot(pS.x - p.x, pS.z - p.z) ? off + L : off
                    return Math.abs(s1 - Math.max(off, Math.min(off + L, s)))
                }
                const headM = (ex) => dest.nearerEnd && se ? endM(se, ex, anchor.s) : 0
                const tailM = (q, k) => {
                    const ed = dest.nearerEnd && posOf.has(k) && road.edgeParData(q.aId, q.bId)
                    return ed ? endM(ed, k, q.s) : 0
                }
                let near = null
                for (const [ex, other] of pair) {
                    const c = legCandidates(ex, lo, hi)
                    const opts = [...own]
                    for (const q of dest.pois) {
                        const qa = g.key(q.aId), qb = g.key(q.bId)
                        // ONE node is enough (FEAT-103): the expedition camp's road is cut at the wall,
                        // so its far node is off the graph and the route comes in through the inner one
                        // (an off-graph node's distance is Infinity, so `entry` below can only pick the
                        // inner). Every roster POI and customer already sits on an edge with both nodes
                        // on (poi.js build / buildHouses), so this admits the camp and nothing else.
                        if ((!adj.has(qa) && !adj.has(qb)) || edgeKey(qa, qb) === srcEdge) continue
                        const da = (c.dist.get(qa) ?? Infinity) + tailM(q, qa), db = (c.dist.get(qb) ?? Infinity) + tailM(q, qb)
                        const entry = da <= db ? qa : qb
                        const d = Math.min(da, db)
                        // BUG-225: an UNREACHABLE destination is not a candidate. A requisition line's band is
                        // [0, ∞] (anyLeg), so an Infinity distance passed it, `entry` became the off-graph node,
                        // and the destination stretch below read posOf of nothing (seed 6666666 with no main-
                        // piece filter: the camp chooser's graph keeps a bowing edge the planner drops). Now
                        // the line does not plan, and its callers already handle a null.
                        if (!(d >= lo && d <= hi && d < Infinity)) continue
                        if (!dest.anyLeg && _pathLength(c.prev, entry, ex) > MAX_EDGES) continue
                        // Same doubling-back rule as the roadside leg: never leave along the anchor edge.
                        if (_firstHop(c.prev, entry, ex) === other) continue
                        opts.push({ q, entry, d })
                    }
                    if (!opts.length) continue
                    if (dest.nearest || dest.nearerEnd) {
                        const o = opts.reduce((a, b) => (b.d < a.d ? b : a)), d = o.d + (o.direct ? 0 : headM(ex))
                        if (!near || d < near.d) near = { ex, c, o, d }
                        continue
                    }
                    opts.sort((a, b) => (a.q.id < b.q.id ? -1 : a.q.id > b.q.id ? 1 : 0))
                    const o = opts[Math.min(opts.length - 1, Math.floor(dest.pick * opts.length))]
                    if (o.direct) { destPoi = o.q; direct = true; break }
                    exitK = ex; startK = ex; prev = c.prev; endK = o.entry; destPoi = o.q
                    break
                }
                if (near?.o.direct) { destPoi = near.o.q; direct = true }
                else if (near) { exitK = startK = near.ex; prev = near.c.prev; endK = near.o.entry; destPoi = near.o.q }
            }
            if (!destPoi && dest?.strict) return null
            if (!destPoi) {
                for (const [ex, other] of pair) {
                    const c = legCandidates(ex)
                    // Reject any leg whose FIRST hop doubles back along the anchor edge — the route
                    // would drive off the pad, past the POI, and traverse the same stretch twice.
                    const ends = c.ends.filter(([k]) => _firstHop(c.prev, k, ex) !== other)
                    if (!ends.length) continue
                    exitK = ex; startK = ex; prev = c.prev
                    endK = ends[(rng() * ends.length) | 0][0]
                    break
                }
            }
        } else {
            // Shuffle the node set and take the first start with a reachable endpoint in the leg band.
            // Most nodes qualify; the loop just skips the few dead-end / window-edge nodes whose whole
            // leg band falls off the streamed network. Quick Job rolls are run-layer randomness — free
            // to use Math.random (SM-INV-12).
            const starts = [...posOf.keys()]
            for (let i = starts.length - 1; i > 0; i--) {           // Fisher-Yates
                const j = (rng() * (i + 1)) | 0
                ;[starts[i], starts[j]] = [starts[j], starts[i]]
            }
            for (const s of starts) {
                const c = legCandidates(s)
                if (!c.ends.length) continue
                startK = s; prev = c.prev
                endK = c.ends[(rng() * c.ends.length) | 0][0]
                break
            }
        }
        // Price a finished route: par, the HUD's arc table, the region's guard 2, the mission record.
        const priced = (segments, poly) => {
            // FEAT-292: `distMemo` (a Map) asks for the route and its distance only, par unpriced (`par` reads 1): the
            // camp's crossing choice (poi.js _evenRequisition) measures ~85 routes and keeps none.
            const { time, distance } = distMemo ? { time: 1, distance: routeDistance(segments, distMemo) } : computePar(segments)
            if (!(time > 0)) return null

            // Cumulative XZ arc along the map polyline, for the HUD's route-remaining readout.
            const polyCum = polyCumOf(poly)

            // FEAT-43 guard 2: the routed road between two in-region nodes can still bow past the wall,
            // so re-check what the player will actually drive. Cheap — poly is already built, and it is
            // the same 25 m sampling the map draws.
            if (region && poly.some(p => !inRegion(p))) return null

            const first = segments[0], last = segments[segments.length - 1]
            const sp = first.centerline.pointAt(first.s0)
            const st = first.centerline.tangentAt(first.s0)
            const dir = first.s1 >= first.s0 ? 1 : -1
            const ep = last.centerline.pointAt(last.s1)

            return {
                start: { x: sp.x, z: sp.z, heading: headingToFace(st.x * dir, st.z * dir) },
                end: { x: ep.x, z: ep.z },
                par: time,
                distance,
                poly,
                polyCum,
                edges: segments.length,
                // FEAT-67: the destination POI, or null for a roadside drop. The card names it.
                endPoiId: destPoi?.id ?? null,
                // FEAT-218: where the destination actually stands (the route ends at its road point); gps.js aims the turn arrow at it when it is off the road.
                objective: destPoi ? { x: destPoi.x, z: destPoi.z } : null,
                // The priced route, retained so par can be recomputed under a different PAR_REF
                // without re-routing (FEAT-30 calibration). Not read by gameplay.
                segments,
            }
        }

        // BUG-125: a same-edge destination is the one stretch of road between the two markers.
        if (direct) {
            const ed = road.edgeParData(anchor.aId, anchor.bId)
            const off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
            const s0 = Math.max(off, Math.min(off + L, anchor.s)), s1 = Math.max(off, Math.min(off + L, destPoi.s))
            const poly = []
            samplePoly(ed.centerline, s0, s1, poly)
            return priced([{ centerline: ed.centerline, gradeAt: ed.gradeAt, s0, s1, runKey: ed.key,
                cellA: anchor.aId, cellB: anchor.bId, endDeg: 2 }], poly)   // ends mid-edge: no junction to announce
        }

        if (startK == null || endK == null) return null

        // Node path start → end.
        const nodePath = []
        for (let k = endK; k != null; k = prev.get(k)) { nodePath.unshift(k); if (k === startK) break }
        // Zero hops is a route only between two POIs (FEAT-100): out along the giver's edge to the
        // node, straight in along the destination's. Both partial stretches are appended below.
        if (nodePath.length < 2 && !(anchor && destPoi)) return null

        // Route the path's edges and build par segments. DESIGN.md: the first and last edge are
        // PARTIAL — the endpoints sit mid-edge, so they contribute an arc RANGE, not a whole edge.
        const segments = [], poly = []
        for (let i = 0; i < nodePath.length - 1; i++) {
            const a = idOf.get(nodePath[i]), b = idOf.get(nodePath[i + 1])
            const ed = road.edgeParData(a, b)
            if (!ed) return null
            // QUAL-24: an edge may be a STRETCH of a longer run (a deg-2 chain merge swallowed it), so
            // its arc domain is [off, off+L] inside the registered run, not [0, len]. Unmerged edges
            // report off=0 and L=len, so this is identity for them.
            const off = ed.arcOffset ?? 0
            const L = ed.arcLength ?? ed.centerline.length
            // Which way does this centerline run? Compare its start point to node A's position.
            const p0 = ed.centerline.pointAt(off)
            const pa = posOf.get(nodePath[i])
            const pEndE = ed.centerline.pointAt(off + L)
            const forward = Math.hypot(p0.x - pa.x, p0.z - pa.z) < Math.hypot(pEndE.x - pa.x, pEndE.z - pa.z)
            let s0 = forward ? off : off + L, s1 = forward ? off + L : off

            // Mid-edge endpoints on the first and last edge. An ANCHORED roll has no freedom at the
            // start — the POI's own partial stretch is prepended below and IS the first segment.
            if (i === 0 && !anchor) {
                const t = EDGE_T_MARGIN + rng() * (0.55 - EDGE_T_MARGIN)
                s0 = off + (forward ? L * t : L * (1 - t))
            }
            // A POI destination ends on its OWN edge (appended below), so the last node-path edge is
            // driven whole, right up to the entry node.
            if (i === nodePath.length - 2 && !destPoi) {
                const t = EDGE_T_MARGIN + rng() * (0.55 - EDGE_T_MARGIN)
                s1 = off + (forward ? L * (1 - t) : L * t)
            }
            // FEAT-39: DEGREE of the node this edge ends at. A join is a real intersection — a
            // place the driver has a choice — only when that node carries three or more edges; a
            // degree-2 node is just the road bending through (QUAL-16 made those first-class), and
            // the turn angle alone cannot tell the two apart. The GPS assist filters on this.
            const endDeg = (adj.get(nodePath[i + 1]) || []).length
            // QUAL-24: carry the ABSTRACT EDGE (site pair) alongside the runKey. A runKey names a run
            // GROUPING, and a deg-2 chain merge groups by the streamed band — so a mission planned on
            // one window could name a chain another never forms, and the drop point looked like it
            // evaporated. Planning on the play instance itself makes that class structurally
            // impossible in a frozen region, but NOT on the degraded entry path (a timed-out region
            // warm leaves streaming live), and the site pair is stable across windows either way —
            // so it stays what anything re-resolving the road later should key on.
            segments.push({ centerline: ed.centerline, gradeAt: ed.gradeAt, s0, s1, runKey: ed.key, cellA: a, cellB: b, endDeg })

            // Map polyline for this traversed range.
            samplePoly(ed.centerline, s0, s1, poly)
        }

        // FEAT-46: prepend the POI's own partial stretch — from the marker's arc position out to the
        // node the leg leaves through. DESIGN.md's arc-RANGE rule is exactly what makes this free:
        // par already integrates partial edges, so a POI start needs no new machinery, just a segment.
        if (anchor) {
            const ed = road.edgeParData(anchor.aId, anchor.bId)
            if (!ed) return null
            // QUAL-24: arc domain is [off, off+L] within the registered run (identity when unmerged).
            const off = ed.arcOffset ?? 0
            const L = ed.arcLength ?? ed.centerline.length
            const ex = posOf.get(exitK)
            const s1 = nearerEndArc(ed, off, L, ex)
            // The POI's arc was measured on the PLAY network's copy of this edge; clamp rather than
            // trust it blind, so a length that differs in the last ulp can't produce an out-of-range s.
            const s0 = Math.max(off, Math.min(off + L, anchor.s))
            if (Math.abs(s1 - s0) < 1) return null      // the marker sits on top of the exit node
            const head = []
            samplePoly(ed.centerline, s0, s1, head)
            segments.unshift({
                centerline: ed.centerline, gradeAt: ed.gradeAt, s0, s1, runKey: ed.key,
                cellA: anchor.aId, cellB: anchor.bId,   // QUAL-24: window-stable edge identity
                endDeg: (adj.get(exitK) || []).length,
            })
            poly.unshift(...head)
        }

        // FEAT-67: append the destination POI's own partial stretch — from the entry node in to the
        // marker's arc position. The mirror of the FEAT-46 head above, and just as free: par already
        // integrates partial edges.
        if (destPoi) {
            const ed = road.edgeParData(destPoi.aId, destPoi.bId)
            if (!ed) return null
            const off = ed.arcOffset ?? 0
            const L = ed.arcLength ?? ed.centerline.length
            const en = posOf.get(endK)
            const s0 = nearerEndArc(ed, off, L, en)
            const s1 = Math.max(off, Math.min(off + L, destPoi.s))
            if (Math.abs(s1 - s0) >= 1) {
                samplePoly(ed.centerline, s0, s1, poly, 1)
                segments.push({
                    centerline: ed.centerline, gradeAt: ed.gradeAt, s0, s1, runKey: ed.key,
                    cellA: destPoi.aId, cellB: destPoi.bId,   // QUAL-24: window-stable edge identity
                    endDeg: 2,                                // ends mid-edge: no junction to announce
                })
            }
        }

        return priced(segments, poly)
    }
}

/** Push {x, z} points every ~25 m along `centerline` from arc s0 to s1 onto `out` (j0 = 1 skips the shared first point). */
export function samplePoly (centerline, s0, s1, out, j0 = 0) {
    const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 25))
    for (let j = j0; j <= n; j++) {
        const p = centerline.pointAt(s0 + (s1 - s0) * (j / n))
        out.push({ x: p.x, z: p.z })
    }
}

/** The arc end of edge `ed` ([off, off+L]) that lies nearer to `node` ({x, z}). */
export function nearerEndArc (ed, off, L, node) {
    const pEnd = ed.centerline.pointAt(off + L), pStart = ed.centerline.pointAt(off)
    return Math.hypot(pEnd.x - node.x, pEnd.z - node.z) < Math.hypot(pStart.x - node.x, pStart.z - node.z) ? off + L : off
}

/** Cumulative XZ arc length at each vertex of a {x,z} polyline — the HUD's route-remaining table. */
export function polyCumOf (poly) {
    const cum = [0]
    for (let i = 1; i < poly.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].z - poly[i - 1].z))
    }
    return cum
}

/** FEAT-217 (DEC-270): meters left ALONG a planned route ({ poly, polyCum }) from (x, z) — the arc past the line's nearest
 *  vertex, floored at the crow distance to its end (routeRemaining's rule). For a line with no job behind it (the
 *  tutorial's GPS). ponytail: a full scan with no window, so a line that doubles back past itself can match the far arm;
 *  routeRemaining's window is the upgrade if a tutorial line ever does. `end` (FEAT-311): measure to that vertex instead of the
 *  line's last, matching only the vertices up to it (the leg to a paper route's next porch). `from` (BUG-258): match only
 *  from that vertex on (the porch last delivered), so a leg before it that doubled back cannot take the match. */
export function routeLeftM ({ poly, polyCum: cum }, x, z, end = poly.length - 1, from = 0) {
    let bi = from, bd = Infinity
    for (let i = from; i <= end; i++) {
        const d = (poly[i].x - x) ** 2 + (poly[i].z - z) ** 2
        if (d < bd) { bd = d; bi = i }
    }
    const e = poly[end]
    return Math.max(Math.hypot(e.x - x, e.z - z), cum[end] - cum[bi])
}

/**
 * FEAT-102: turn a planned giver → pickup route into the whole FETCH — out to the pickup and back
 * the same way (FEAT-89: "the return re-uses the outbound route"). One par over both legs: the
 * outbound's last segment is a STOP, so the reference driver halts at the pickup (par.js caps the
 * speed to 0 there, which also absorbs the U-turn), and computePar prices the joined segments once.
 *
 * The return is the outbound reversed: segments in reverse order with s0/s1 swapped, and each
 * one's endDeg moved to the node it now ends at — the start node of the segment before it in the
 * outbound. The last one ends mid-edge at the giver, so 2 (no junction to announce).
 *
 * Fields: endPoiId stays the PICKUP (the card names it; no two offers fetch from the same place);
 * end becomes the giver's road point; legs[i].end is what each leg arrives at.
 */
function fetchRoute (m, giverId) {
    const out = m.segments.map((g, i, a) => (i === a.length - 1 ? { ...g, stop: true } : g))
    const n = out.length
    const back = out.slice().reverse().map((g, j) => ({
        ...g, s0: g.s1, s1: g.s0, stop: false, endDeg: j < n - 1 ? out[n - 2 - j].endDeg : 2,
    }))
    const segments = [...out, ...back]
    const { time, distance } = computePar(segments)
    const poly = [...m.poly, ...m.poly.slice(0, -1).reverse()]
    const polyCum = polyCumOf(poly)
    const home = { x: m.start.x, z: m.start.z }
    return {
        ...m, par: time, distance, poly, polyCum, segments, edges: segments.length, end: home,
        fetch: true,
        objective: null,
        legs: [{ end: m.end, poiId: m.endPoiId, polyIdx: m.poly.length - 1, segIdx: n, objective: m.objective }, { end: home, poiId: giverId }],
    }
}

/**
 * FEAT-89: join planned legs (each giver/stop → next stop) into ONE multi-drop. Every leg but the
 * last ends in a STOP, so the reference driver halts at each hand-over and computePar prices the
 * whole tour once — rest to rest per leg, so it equals the legs' own pars summed. legs[i] is what
 * leg i arrives at, with the poly / segment index where it ends (guideRoute and routeRemaining cut
 * there). endPoiId is the LAST stop; stopIds names them all, in order, for the card.
 */
export function joinLegs (legs) {
    const segments = [], poly = [], out = []
    legs.forEach((l, i) => {
        const last = i === legs.length - 1
        segments.push(...l.segments.map((g, j, a) => (!last && j === a.length - 1 ? { ...g, stop: true } : g)))
        poly.push(...(i ? l.poly.slice(1) : l.poly))   // each leg starts where the one before ended
        out.push({ end: l.end, poiId: l.endPoiId, polyIdx: poly.length - 1, segIdx: segments.length, objective: l.objective })
    })
    const { time, distance } = computePar(segments)
    const fin = legs[legs.length - 1]
    return {
        ...legs[0], end: fin.end, endPoiId: fin.endPoiId, objective: fin.objective, par: time, distance, poly, polyCum: polyCumOf(poly),
        segments, edges: segments.length, legs: out, stopIds: out.map(l => l.poiId),
    }
}

// FEAT-46: the FIRST node stepped to on the way from `root` out to `k` (i.e. the last node before
// root when the parent chain is walked back). Used to reject an anchored leg that doubles back along
// the POI's own edge. Returns null if the chain doesn't reach root.
function _firstHop(prev, k, root) {
    let last = null, n = 0
    while (k != null && k !== root && n < 64) { last = k; k = prev.get(k); n++ }
    return k === root ? last : null
}

// Hop count from `k` back to `root` through the Dijkstra parent chain (bounded scan).
function _pathLength(prev, k, root) {
    let n = 0
    while (k != null && k !== root && n < 64) { k = prev.get(k); n++ }
    return k === root ? n : Infinity
}


/**
 * Build a `rangersim-run-export/2` blob from a priced route plus the drive made on it.
 *
 * SHARED, NOT DUPLICATED [2026-08-17]. This was the body of `MissionSystem.exportRun` until the
 * paper route needed the same export. A second copy of the topology sampler would have been a
 * second thing to keep in step with par.js's own sampling — precisely the drift the project's SYNC
 * rules exist to prevent — so the mission types now differ only in what they can SAY about a route
 * (a point-to-point job has a start and an end; a paper round has customers). Anything a caller
 * wants to record beyond the shared shape rides in `extra`.
 *
 * Par is recomputed here from `segs` rather than passed in, deliberately: the export can then never
 * describe a different route than the one it reports par for.
 *
 * @param {object} o
 * @param {ParSegment[]} o.segs    the route AS PRICED, in travel order
 * @param {object} o.result        the `result` block verbatim (elapsed_s / par_s / ratio / letter / …)
 * @param {number} o.edges         edge count of the route
 * @param {object} o.start         { x, z, heading_rad }
 * @param {object} o.end           { x, z }
 * @param {number[][]} [o.trace]   driven-trace rows at TRACE_HZ
 * @param {number} [o.seed]        world seed (feeds the per-500 m road-quality column)
 * @param {object} [o.extra]       merged into the top level — mission-type-specific calibration data
 */
export function buildRunExport ({ note = '', segs, result, edges = 0, start = null, end = null,
                                  trace = [], seed = 0, extra = null }) {
    const par = computePar(segs)

        // ── TOPOLOGY: the road itself, sampled along the driven route ──────────────────────
        // Columnar (a `columns` header + numeric rows) rather than an array of objects: same
        // information, a fraction of the bytes, and it drops straight into a dataframe.
        //
        // Sampled at TOPO_DS along each segment's traversed arc range, in TRAVEL order, so index
        // order is the order you drove it. Everything here is the ROAD, not the drive:
        //   s_m          cumulative 3D distance along the route
        //   x, z, elev_m world position and routed design elevation
        //   heading_rad  atan2 of the travel-direction tangent
        //   curv_1pm     SIGNED curvature (left/right matters; +ve = left, router convention)
        //   grade        dElev/ds, signed (+ve = climbing)
        //   quality      0..1 per-500 m road-surface tier; drives pothole severity (road-quality.js)
        //   par_ms       what par thinks you should be doing here
        // Camber is deliberately NOT a column: it is a deterministic slew-limited function of
        // curv_1pm (road.js camberFromCurvature — saturating superelevation), so storing it would
        // just be a second copy of the curvature column.
        const cols = ['s_m', 'x', 'z', 'elev_m', 'heading_rad', 'curv_1pm', 'grade', 'quality', 'par_ms']
        const rows = []
        let sAcc = 0, prevX = null, prevZ = null, prevY = null
        for (const sg of segs) {
            const dir = sg.s1 >= sg.s0 ? 1 : -1
            const span = Math.abs(sg.s1 - sg.s0)
            const nS = Math.max(1, Math.ceil(span / TOPO_DS))
            for (let i = 0; i <= nS; i++) {
                if (i === 0 && rows.length) continue          // shared join sample
                const sc = sg.s0 + dir * span * (i / nS)      // arc position on THIS centerline
                const p = sg.centerline.pointAt(sc)
                const t = sg.centerline.tangentAt(sc)
                const y = sg.gradeAt(sc)
                if (prevX !== null) sAcc += Math.hypot(p.x - prevX, p.z - prevZ, y - prevY)
                prevX = p.x; prevZ = p.z; prevY = y
                // Local grade from a centered difference on the design elevation.
                const ds = span / nS
                const yF = sg.gradeAt(Math.max(0, Math.min(sg.centerline.length, sc + dir * ds * 0.5)))
                const yB = sg.gradeAt(Math.max(0, Math.min(sg.centerline.length, sc - dir * ds * 0.5)))
                rows.push([
                    +sAcc.toFixed(2), +p.x.toFixed(2), +p.z.toFixed(2), +y.toFixed(2),
                    +Math.atan2(t.x * dir, t.z * dir).toFixed(4),
                    +(sg.centerline.curvatureAt(sc) * dir).toFixed(6),
                    +((yF - yB) / ds).toFixed(4),
                    +roadQuality(sc, sg.runKey ?? '', seed).toFixed(3),
                    0,   // par_ms filled below
                ])
            }
        }
        // Par's speed target, resampled onto the topology rows by arc position.
        for (let i = 0, j = 0; i < rows.length; i++) {
            while (j < par.dist.length - 1 && par.dist[j] < rows[i][0]) j++
            rows[i][8] = +par.speeds[j].toFixed(2)
        }

        const total = sAcc || 1
        let climb = 0, descent = 0
        for (let i = 1; i < rows.length; i++) {
            const dy = rows[i][3] - rows[i - 1][3]
            if (dy > 0) climb += dy; else descent += -dy
        }

    return {
        format: 'rangersim-run-export/2',
        note,
        result,
            // PAR_SLACK rides along with PAR_REF [2026-08-16]: `par_s` is referenceTime × PAR_SLACK,
            // so a run recorded under a different slack is measured against a different STANDARD
            // even at identical PAR_REF. Without this the corpus cannot tell the two apart and any
            // future refit silently mixes scales — which is exactly the trap the runs recorded
            // before the re-anchor fell into.
            par_ref: { ...PAR_REF, slack: PAR_SLACK },
            // The job's own par stretch (main.js _planOffer: haul × HAUL_PAR_SLACK, freight ×
            // (1 + FREIGHT_PAR_SLACK_PER_KG · kg); 1 for everything else). `par_s` carries it,
            // `par_ms` and `par_avg_kmh` are the bare oracle — divide by this to put them on one scale.
            par_job_mult: result?.par_s > 0 ? +(result.par_s / par.time).toFixed(4) : null,
            route: {
                distance_m: +total.toFixed(1),
                edges,
                start, end,
                climb_m: +climb.toFixed(1), descent_m: +descent.toFixed(1),
                par_avg_kmh: +(total / par.time * 3.6).toFixed(1),
            },
            topology: { spacing_m: TOPO_DS, columns: cols, rows },
            trace: {
                hz: TRACE_HZ,
                columns: ['t_s', 'x', 'y', 'z', 'speed_ms', 'heading_rad', 'throttle', 'brake', 'steer_rad'],
                rows: trace,
            },
            ...(extra || {}),
        }
}
