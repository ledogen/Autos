// RAINY-DAY (not a gate): node test/bug243-bay-entry.mjs --seed=<s>[,<s>…]   → one JSON line per auto-shop bay on stdout
//
// BUG-243: the step a truck meets driving from the road into the auto shop's bay A (serviceStation `park`, the lift).
// On each seed's story region (test/lib/story-region.mjs), for every autoShop, walks the straight line the truck takes in:
// from 2 m inside the asphalt edge, square to the road, to the far end of the park box, every 0.1 m, on the surface the
// wheels ride (asphalt: sampleRoadTopY; off it: analyticHeight, the carved ground the mesh and the heightfield share).
// Reports per bay:
//   rise      park-box centre minus the asphalt edge (m, signed: + = the bay is above the road)
//   lip       the largest height change over any 0.3 m (a tire-sized step; m)
//   g05       steepest 0.5 m grade (%)
//   gWB       steepest grade over one wheelbase (2.85 m, data/ranger.js wheelbase; %)
//   belly     worst ground intrusion above the axle-to-axle chord (m) — breakover: bottoms out past the truck's
//             0.368 m undercarriage clearance (src/physics.js undY = wheelRadius - cgHeight, data/ranger.js)
//   sag       worst grade change between consecutive wheelbase chords (%) — approach: the nose digs past tan 37°
//             = 75 % (src/physics.js, the approach-angle comment)
//   padVsRoad pad height (q.y) minus the road top at the shoulder edge level with the bay (m): how far the flat pad,
//             set at the road's height at the PAD's middle (poi.js _evaluate step 3), misses the road where the bay is
//   roadG     the road's grade along the pad (%), setback (0 = lay-by, >0 = set back with a gravel driveway)
// --opt= prototypes a fix on the LAY-BY auto shops only (monkeypatched here, src/ untouched), to price the owner's options.
// Since DEC-589 src/poi.js builds option C (_levelBay + the driveway), so run it WITHOUT --opt to measure what ships:
//   repin  the pad's height is the road's top at the shoulder edge level with the BAY, not the pad's middle
//   drive  the FEAT-302 gravel driveway mouth across the bay, from the asphalt edge to the pad (as a set-back pad has)
//   both   repin, then the driveway
import { buildStoryRegion } from './lib/story-region.mjs'
import { dropZoneWorld, PoiSystem } from '../src/poi.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'

const WB = P.wheelbase, DS = 0.1
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1]
const opt = arg('opt') || ''
if (opt) {
    const orig = PoiSystem.prototype._driveway
    PoiSystem.prototype._driveway = function (road, q, PP, junctions) {
        if (q.type !== 'autoShop' || (q.setback ?? 0) > 0 || !q.park) return orig.call(this, road, q, PP, junctions)
        if (opt === 'repin' || opt === 'both') {
            const b = dropZoneWorld(q, q.park), u = (b.x - q.x) * q.tx + (b.z - q.z) * q.tz, e = PP.roadHalfWidth + PP.roadShoulderWidth
            const y = road.sampleRoadTopY(q.roadX + q.tx * u + q.nx * e, q.roadZ + q.tz * u + q.nz * e)
            if (y != null && isFinite(y)) { q.baseY += y - q.y; q.y = y }
        }
        if (opt === 'drive' || opt === 'both') { q.setback = 1e-9; const d = orig.call(this, road, q, PP, junctions); q.setback = 0; return d }
        return null
    }
}
for (const s of (arg('seed') || '').split(',').filter(Boolean)) {
    const r = buildStoryRegion(s)
    const road = r.poi._d.getRoad(), terrain = r.poi._d.getTerrain()
    const hw = P.roadHalfWidth ?? 5, sh = P.roadShoulderWidth ?? 2.5
    for (const q of r.poi.list()) {
        if (q.type !== 'autoShop' || !q.park) continue
        const b = dropZoneWorld(q, q.park)
        // the bay's along-road and across-road coordinates in the pad frame (n points away from the road)
        const u = (b.x - q.x) * q.tx + (b.z - q.z) * q.tz, vPark = (b.x - q.x) * q.nx + (b.z - q.z) * q.nz
        const at = (v) => [q.x + q.tx * u + q.nx * v, q.z + q.tz * u + q.nz * v]
        const onAsphalt = (x, z) => { const nr = road.queryNearest(x, z, 40); return nr?.point && Math.hypot(nr.point.x - x, nr.point.z - z) < hw }
        // find the asphalt edge on this line, walking out from the pad
        let vEdge = vPark
        while (vEdge > vPark - 40 && !onAsphalt(...at(vEdge))) vEdge -= DS
        const H = (v) => { const [x, z] = at(v); return onAsphalt(x, z) ? road.sampleRoadTopY(x, z) : terrain.analyticHeight(x, z) }
        const vs = [], hs = []
        for (let v = vEdge - 2; v <= vPark + b.halfZ; v += DS) { vs.push(v); hs.push(H(v)) }
        const n = hs.length, k3 = Math.round(0.3 / DS), k5 = Math.round(0.5 / DS), kW = Math.round(WB / DS)
        let lip = 0, g05 = 0, gWB = 0, belly = 0, sag = 0
        for (let i = 0; i + k3 < n; i++) lip = Math.max(lip, Math.abs(hs[i + k3] - hs[i]))
        for (let i = 0; i + k5 < n; i++) g05 = Math.max(g05, Math.abs(hs[i + k5] - hs[i]) / 0.5)
        for (let i = 0; i + kW < n; i++) {
            const g = (hs[i + kW] - hs[i]) / WB
            gWB = Math.max(gWB, Math.abs(g))
            for (let j = i + 1; j < i + kW; j++) belly = Math.max(belly, hs[j] - (hs[i] + g * (j - i) * DS))
            if (i + 2 * kW < n) sag = Math.max(sag, Math.abs((hs[i + 2 * kW] - hs[i + kW]) / WB - g))
        }
        const iPark = vs.findIndex((v) => v >= vPark), iEdge = vs.findIndex((v) => v >= vEdge)
        const edgeLat = hw + sh
        const roadAt = (uu) => road.sampleRoadTopY(q.roadX + q.tx * uu + (q.nx) * edgeLat, q.roadZ + q.tz * uu + q.nz * edgeLat)
        const yRoadBay = roadAt(u)
        const roadG = (roadAt(q.halfLen) - roadAt(-q.halfLen)) / (2 * q.halfLen)
        console.log(JSON.stringify({ seed: s, opt, x: +q.x.toFixed(0), z: +q.z.toFixed(0), setback: q.setback ?? 0, u: +u.toFixed(2),
            edgeToPark: +(vPark - vEdge).toFixed(1), rise: +(hs[iPark] - hs[iEdge]).toFixed(3), lip: +lip.toFixed(3),
            g05: +(100 * g05).toFixed(1), gWB: +(100 * gWB).toFixed(1), belly: +belly.toFixed(3), sag: +(100 * sag).toFixed(1),
            padVsRoad: +(q.y - yRoadBay).toFixed(3), roadG: +(100 * roadG).toFixed(1) }))
    }
}
