// CENSUS (not a gate): node test/feat302-pad-census.mjs --seed=<s>   → one JSON line on stdout
//
// FEAT-302 (DEC-440): the lay-by pads under each candidate number set. Routes the story region once (~22 s), then
// rebuilds the POIs for each set and reports, per placed POI: its type/model, pad kind and size, the gap from the pad
// to the nearest paved edge, the earthwork at the pad's four corners against RAW terrain, the siting cut (the cap
// metric, against the road-carved ground), the driveway's steepest 0.5 m step on the carved surface, and what it
// clips (another road's shoulder, water, another pad). Set 0 is the pre-FEAT-302 lay-by exactly.
import { buildStoryRegion } from './lib/story-region.mjs'
import { POI_PARAMS } from '../src/poi.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { padSd, driveAt } from '../src/road-carve.js'
import { REGION_RADIUS_M } from '../src/story.js'

export const SETS = {
    today: { poiPadSetback: 0, poiPadGrowLen: 0, poiPadGrowWid: 0 },
    A: { poiPadSetback: 2, poiPadGrowLen: 1, poiPadGrowWid: 1 },
    B: { poiPadSetback: 3, poiPadGrowLen: 2, poiPadGrowWid: 1 },
    C: { poiPadSetback: 4, poiPadGrowLen: 2, poiPadGrowWid: 2 },
}

const s = (process.argv.find((a) => a.startsWith('--seed=')) || '').split('=')[1]
if (s) {
    const r = buildStoryRegion(s)
    const road = r.poi._d.getRoad(), terrain = r.poi._d.getTerrain(), water = r.poi._d.getWater()
    const hw = P.roadHalfWidth ?? 5, shoulder = P.roadShoulderWidth ?? 2.5, cm = P.roadClearanceMargin ?? 0.25
    const res = { seed: s }
    for (const [name, set] of Object.entries(SETS)) {
        Object.assign(POI_PARAMS, set)
        r.poi._built = null
        const out = r.poi.build(r.C, REGION_RADIUS_M, r.rep.mainNodes)
        const at = (q, u, v) => [q.x + q.tx * u + q.nx * v, q.z + q.tz * u + q.nz * v]
        const pads = out.map((q) => {
            const rim = []
            for (let i = 0; i <= 8; i++) for (const v of [-q.halfWid, q.halfWid]) rim.push(at(q, (i / 4 - 1) * q.halfLen, v))
            for (let j = 1; j < 4; j++) for (const u of [-q.halfLen, q.halfLen]) rim.push(at(q, u, (j / 2 - 1) * q.halfWid))
            let gap = Infinity
            for (const [x, z] of rim) { const nr = road.queryNearest(x, z, 40); if (nr?.point) gap = Math.min(gap, Math.hypot(nr.point.x - x, nr.point.z - z) - hw) }
            const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => at(q, a * q.halfLen, b * q.halfWid))
            const corner = Math.max(...corners.map(([x, z]) => Math.abs(q.y - cm - terrain.rawHeightWorld(x, z))))
            const lattice = [...rim, [q.x, q.z]]
            let grade = null, driveCorner = null
            if (q.drive) {
                const d = q.drive
                const pts = [[d.u - d.hw, d.vS], [d.u + d.hw, d.vS], [d.u - d.hw, -q.halfWid], [d.u + d.hw, -q.halfWid]]
                driveCorner = Math.max(...pts.map(([u, v]) => { const [x, z] = at(q, u, v); return Math.abs(driveAt(q, x - q.x, z - q.z).y - cm - terrain.rawHeightWorld(x, z)) }))
                for (const [u, v] of pts) lattice.push(at(q, u, v))
                grade = 0
                for (const uu of [d.u - d.hw + 0.5, d.u, d.u + d.hw - 0.5]) {
                    let prev = null
                    for (let v = d.vS - shoulder + 0.25; v <= -q.halfWid + 1; v += 0.5) {
                        const [x, z] = at(q, uu, v), h = terrain.analyticHeight(x, z)
                        if (prev != null) grade = Math.max(grade, Math.abs(h - prev) / 0.5)
                        prev = h
                    }
                }
            }
            // clips: another road's paved+shoulder band under the pad (own road tested by gap), water, another pad
            const clipRoad = gap < shoulder - 0.05
            const clipWater = lattice.some(([x, z]) => water.isRoadNoGo(x, z) || water.streamChannelAt?.(x, z)?.inChannel)
            const clipPad = out.some((o) => o !== q && lattice.some(([x, z]) => padSd(o, x - o.x, z - o.z) < 0 || (driveAt(o, x - o.x, z - o.z)?.sd ?? 1) < 0))
            return [q.modelKey ?? q.type, q.padKind ?? 'std', +(2 * q.halfLen).toFixed(1), +(2 * q.halfWid).toFixed(1), +gap.toFixed(2),
                    +corner.toFixed(2), +(q.cut ?? 0).toFixed(2), grade == null ? null : +grade.toFixed(3), driveCorner == null ? null : +driveCorner.toFixed(2),
                    (clipRoad ? 'r' : '') + (clipWater ? 'w' : '') + (clipPad ? 'p' : ''), q.type]
        })
        const pool = {}
        for (const q of r.poi.pool()) pool[q.padKind ?? 'std'] = (pool[q.padKind ?? 'std'] ?? 0) + 1
        res[name] = { placed: out.length, pool, pads }
    }
    console.log(JSON.stringify(res))
}
