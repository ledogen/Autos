/**
 * src/roadside.js — DEC-837 (owner, 2026-12-23: "maybe some random cones and signs and barriers occasionally"): a few
 * knockable clusters on the road's shoulder, placed from the built road like the road signs (road-signs.js).
 *
 *   bend  3–6 cones or delineators in a row round the OUTSIDE of a tight bend, where a truck runs wide.
 *   work  a ROAD WORK stand, cones, and a sawhorse or two water barriers, on a stretch whose asphalt is worn out
 *         (road-quality.js), so the stand is true (DEC-501: a sign that lies is worse than no sign).
 *   farm  a stack of old tires or two hay bales by the end of a farm's pad.
 *
 * Pure: a function of (seed, the built road, the farms, what already stands there). Nothing is saved; a knocked one
 * stands again when its area re-streams (DEC-473, main.js _updateOrnaments). main.js calls it once per story region,
 * after the signs, and streams the pieces in with them.
 *
 * WHERE NOTHING STANDS: road-signs.js seat() holds every piece off the asphalt, junction pads, POI lots and parking
 * spots, tunnels, water and embankments. The boss road and the camp leg (`story` runs) are skipped whole. A demolition
 * job's line is known only once the job is planned, so main.js takes the pieces near it away then (`roadside`; DEC-430).
 */

import { PROP_MODELS } from '../data/prop-models.js'
import { resample, runReadings, bendsOf, seat, SIGN_PARAMS } from './road-signs.js'
import { roadQuality, ROAD_QUALITY_STRETCH } from './road-quality.js'
import { runNear } from './rockslide.js'
import { hash32, mulberry32 } from './seed.js'

export const ROADSIDE = {
    kmPer: { bend: 6, work: 9 },   // [DEFAULT] km of the region's road per cluster; the farms get one each
    sepM: 500,                     // m between two clusters
    bendR: 60, bendTurnDeg: 45,    // the bends worth coning off
    bendGapM: 4.5,                 // m between the cones of a run
    wornQ: 0.2,                    // road quality at or under this is worn out (0 worst .. 1 new)
    workStraightR: 120,            // a work site stands where the road is no tighter than this
    edgeGapM: 0.5,                 // m from the paved edge to a piece's nearest point
    clearM: 8,                     // m from a sign, a mailbox, a yard piece or a barricade
    maxSlope: 0.22,                // rise / run of the shoulder under a piece (a tight bend is banked up to ~0.2)
    maxLipM: 0.04,                 // m the shoulder may leave a piece's own flat base at its corners
}

/**
 * The region's clusters: [{ key, x, y, z, yaw, up, variant, kind, cluster, roadside: true }], a satellite each (poi.js's shape;
 * `up` = the shoulder's normal, which the piece stands along).
 * `height` / `isWater` / `region` as placeRoadSigns takes them; `farms` = the farm POIs; `avoid` = what stands there already.
 */
export function placeRoadside (road, { seed, height, isWater = () => false, region, farms = [], avoid = [], P = ROADSIDE }) {
    const inRegion = (x, z) => Math.hypot(x - region.x, z - region.z) <= region.r - SIGN_PARAMS.edgeM
    const out = [], centers = []

    /** One piece at arc s of run e, on `side` (+1 = right of travel dir), or null when its spot is not clear. `turn` =
     *  radians off facing the oncoming truck, or 'along' = lengthwise by the road, its face to the deck. */
    const piece = (key, e, s, dir, side, turn = 0) => {
        const [hx, , hz] = PROP_MODELS[key].collision.size.map(v => v / 2)
        const lat = road._params.roadHalfWidth + P.edgeGapM + (turn === 'along' ? hz : hx)
        const at = seat({ road, height, isWater, inRegion, P: { ...SIGN_PARAMS, sideM: [side * lat], asphaltClearM: lat - 0.2, minGapM: P.clearM, maxDeckDy: Infinity } }, e, s, dir, [0], avoid)
        if (at.why != null) return null
        const yaw = at.yaw + (turn === 'along' ? -side * Math.PI / 2 : turn)
        // It stands square to the shoulder's own top (15 cm over the carved dirt), which banks with the bend.
        const c = Math.cos(yaw), n = Math.sin(yaw), top = (u, v) => road.sampleRoadTopY(at.x + u * c + v * n, at.z - u * n + v * c)
        const y = top(0, 0), gu = (top(hx, 0) - top(-hx, 0)) / (2 * hx), gv = (top(0, hz) - top(0, -hz)) / (2 * hz)
        if (!(Math.hypot(gu, gv) <= P.maxSlope) || Math.abs(height(at.x, at.z) - y) > 0.3) return null
        if ([[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]].some(([u, v]) => !(Math.abs(top(u, v) - y - gu * u - gv * v) <= P.maxLipM))) return null
        const l = Math.hypot(gu, gv, 1)
        return { key, x: at.x, y, z: at.z, yaw, up: { x: -(gu * c + gv * n) / l, y: 1 / l, z: (gu * n - gv * c) / l }, variant: 0, roadside: true }
    }
    /** Stand a cluster round (x, z) if every piece of it fits and no other cluster is near. */
    const stand = (kind, x, z, pieces) => {
        if (centers.some(c => Math.hypot(c.x - x, c.z - z) < P.sepM)) return false
        const got = pieces()
        if (got.includes(null)) return false
        for (const p of got) out.push({ ...p, kind, cluster: centers.length })
        centers.push({ x, z })
        return true
    }

    // The farms first: there are only a few. Either end of the pad, on its side of the road.
    for (const q of farms) {
        const n = runNear(road, { x: q.roadX, z: q.roadZ, vx: 0, vz: 0 })
        if (!n) continue
        const rnd = mulberry32(hash32(`roadside-farm:${seed}:${q.id}`)), end = rnd() < 0.5 ? 1 : -1, tires = rnd() < 0.5, turn = rnd() - 0.5
        const side = Math.sign((q.x - n.c.x) * -n.c.tz + (q.z - n.c.z) * n.c.tx)
        for (const du of [2, 4, 6, 9, 12].flatMap(d => [end * (q.halfLen + d), -end * (q.halfLen + d)])) {
            if (stand('farm', q.x, q.z, () => tires ? [piece('oldTire', n.e, n.s + du, 1, side, turn)]
                : [0, 1.4].map(d => piece('hayBale', n.e, n.s + du + d, 1, side, 'along')))) break
        }
    }

    // Then the bends and the worn stretches: every candidate in the region, in an order drawn from the seed.
    const cand = { bend: [], work: [] }
    let km = 0
    for (const [key, e] of road._network) {
        if (e.story || !(e.points?.length >= 3) || !e.polyCum) continue
        const S = resample(e, SIGN_PARAMS.ds), { kap } = runReadings(S, SIGN_PARAMS.kWin), step = S[1].s
        km += S.filter(p => inRegion(p.x, p.z)).length * step / 1000
        const add = (kind, i, side) => {
            const { s, x, z } = S[i]
            if (inRegion(x, z)) cand[kind].push({ e, s, x, z, side, h: hash32(`roadside:${seed}:${key}:${kind}:${i}`) })
        }
        for (const b of bendsOf(kap, { ...SIGN_PARAMS, ...P })) add('bend', b.imin, -Math.sign(b.turn))   // turn + = to the right, so its outside is the left
        // The middle of each quality stretch, so the whole site lies on the same worn asphalt.
        for (let s = ROAD_QUALITY_STRETCH / 2; s < S.at(-1).s; s += ROAD_QUALITY_STRETCH) {
            const i = Math.round(s / step)
            if (roadQuality(s, key, seed) <= P.wornQ && Math.abs(kap[i]) < 1 / P.workStraightR) add('work', i, 1)
        }
    }
    for (const kind of ['work', 'bend']) {
        let left = Math.round(km / P.kmPer[kind])
        for (const c of cand[kind].sort((a, b) => a.h - b.h)) {
            if (left <= 0) break
            const rnd = mulberry32(c.h), n = 3 + Math.floor(rnd() * 4), dir = rnd() < 0.5 ? 1 : -1, one = rnd() < 0.5
            if (stand(kind, c.x, c.z, () => kind === 'bend'
                ? Array.from({ length: n }, (_, i) => piece(one ? 'trafficCone' : 'delineator', c.e, c.s + (i - (n - 1) / 2) * P.bendGapM, 1, c.side))
                // Travel order: the stand, two cones, what they lead to, a cone behind it.
                : [[-22, 'sandwichSignWork'], [-12, 'trafficCone'], [-7, 'trafficCone'],
                    ...(one ? [[-2, 'sawhorse']] : [[-2, 'waterBarrier', 'along'], [-0.6, 'waterBarrier', 'along']]), [4, 'trafficCone']]
                    .map(([d, key, turn]) => piece(key, c.e, c.s + dir * d, dir, c.side, turn)))) left--
        }
    }
    return out
}
