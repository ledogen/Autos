/**
 * src/terrain-far.js — PERF-59 option A (DEC-726): the FAR RING, coarse land from the built terrain's
 * edge out to where the haze closes. Pure: no THREE, no Worker API, so the terrain Worker and the
 * headless gate (test/terrain-far.mjs) run the same code (DEC-113).
 *
 * What it is: one grid at spacing s (8 or 16 m; divides CHUNK_SIZE, so the inner edge lies on the near
 * chunks' own edge lines) sampled from THE height() (raw: no road or stream carve, which are main-thread
 * blends), with a square HOLE over the near chunks' built square and a skirt hanging from the hole's edge.
 * Cells outside the extent circle are dropped. Rebuilt cold every time (DEC-057: nothing stored).
 *
 * THE SEAM. The far ring's inner edge sits on the outer edge of the near chunks. Its vertices there are
 * height() at s spacing; the near edge is the 1 m carved mesh, so the two differ by the coarse
 * interpolation error and the carve. From inside the hole (where the camera always is: the hole is
 * centred on the stream chunk) a near edge ABOVE the far edge hides the gap behind itself, and a near
 * edge BELOW it shows the far ring's SKIRT: a wall hanging FAR_SKIRT m straight down from the inner
 * edge, facing the hole. So no sky shows through the seam. The overlaps (the new row of near chunks
 * built before the ring re-centres) are settled by the material's polygon offset (terrain.js).
 *
 * THE COLOUR is the near chunks' vertex-colour rule (_writeChunkVertexColors) without the carve:
 * dirt → vegetation (fertile ↔ meadow by relative elevation) → rock by its coverage (share^γ, the
 * shader's rank rule), plus a FOREST TINT where biomeAt (the rule the tree scatter uses) says forest,
 * standing in for the trees the far ring does not carry (07-17: bare distant mountainsides read wrong).
 */

import { CHUNK_SIZE } from './terrain-height.js'
import { smooth01, hash2 } from './seed.js'
import { biomeAt, BIOME } from './biome.js'
import { BIOME_PARAMS } from '../data/biomes.js'
import { scatterChunkGen, scatterLitterGen } from './props/prop-scatter.js'
import { roadQuality } from './road-quality.js'

// FEAT-05/FEAT-85: the vegetation share of a ground sample — flat enough (below grassSlopeMax,
// feathered from half of it) AND below the treeline (feathered lo→hi). One definition, three
// readers: the near chunks' vertex colours, groundAt()/groundClassify() (the scatter), and the far ring.
export function vegBlendOf(slope, worldH, grassSlopeMax, treeLo, treeHi) {
    return (1 - smooth01(grassSlopeMax * 0.5, grassSlopeMax, slope)) * (1 - smooth01(treeLo, treeHi, worldH))
}

// The exp² haze 1 − exp(−(ρd)²) is 98 % opaque at d = FAR_HAZE_K / ρ: where the far ring's fog closes (main.js).
export const FAR_HAZE_K = Math.sqrt(-Math.log(0.02))
// Grid spacing by the hole's half-width: 8 m while the ring starts inside 400 m (Low, Normal), 16 m past it
// (High, Ultra) — p95 error 0.48 / 1.41 m, 1–2 / 3–5 px at the inner edge (PERF-59 probe).
export const farSpacing = (k) => (k + 0.5) * CHUNK_SIZE > 400 ? 16 : 8

const lin = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]   // = terrain-texture _hexLin
/** The colour rule's inputs, read off the terrain params (the near chunks' palette + biome thresholds). */
export function farLook(p) {
    return {
        dirt: lin(p.terrainDirtColor), grass: lin(p.terrainGrassColor), meadow: lin(p.terrainMeadowColor),
        rock: lin(p.terrainRockColor), canopy: lin(p.terrainFarCanopyColor), forest: p.terrainFarForest,
        cliffLo: p.roadCliffSlopeLo ?? 0.3, cliffHi: p.roadCliffSlopeHi ?? 0.6,
        grassSlopeMax: p.terrainGrassSlopeMax ?? 0.16, treeLo: p.terrainTreelineLo ?? 60, treeHi: p.terrainTreelineHi,
        relR: p.terrainRelRadius ?? 40, relLo: p.terrainMeadowRelLo ?? -12, relHi: p.terrainMeadowRelHi ?? -2,
        knollLo: p.terrainKnollRelLo ?? 1.5, knollHi: p.terrainKnollRelHi ?? 6, knollRock: p.terrainKnollRock ?? 0.55,
        gamma: p.terrainRockSparsity ?? 6,
    }
}

// PERF-59 F, THE CANOPY SHELL (dive § 3d, DEC-733): past the far billboards, forest vertices rise by CANOPY_H ± CANOPY_JIT m
// (a fixed per-node jitter: a broken top) and turn canopy green, so a far forest reads as forest, and a ridge carries a
// fringe of treetops against the sky. The rise is per vertex in the far material's shader by distance (terrain.js
// setFarShell): over the band where the billboards dissolve out, the shell rises in, so nothing pops.
export const CANOPY_H = 10, CANOPY_JIT = 2
export const FAR_SKIRT = 40   // m the skirt hangs below the inner edge (> coarse error max 16 m + a deep road cut)
const BIOME_STEP = 64         // m between forest-vs-meadow samples, bilinear between (its relief ring is 320 m, its mask ~450 m);
                              // the ROCK half of biomeAt (slope ≥ rockSlopeMin) is applied per vertex

/**
 * Build the far ring.
 *
 * @param {(x:number, z:number) => number} h   THE height() (raw, world metres)
 * @param {object} o
 * @param {number} o.hx, o.hz  hole centre chunk; the hole is chunks hx−k..hx+k × hz−k..hz+k
 * @param {number} o.k         hole half-width in chunks (= ring + warm: the near built square)
 * @param {number} o.E         extent (m) from the hole centre's chunk centre: cells farther out are dropped
 * @param {number} o.s         grid spacing (m), divides CHUNK_SIZE
 * @param {number} o.seed      world seed (biomeAt's meadow mask)
 * @param {object} o.look      colour rule: linear rgb [r,g,b] dirt/grass/meadow/rock/canopy, the biome
 *                             thresholds (terrain.js _farLook) and forest (tint strength 0..1)
 * @param {object} [o.roads]   the roads out there (see farRoadRibbon): the land is benched to their grade
 * @returns {{pos: Float32Array, col: Float32Array, can: Float32Array, idx: Uint32Array, ox: number, oz: number, road: object|null}}
 *          road: the far road ribbon's {pos, nor, col, mark, idx} in the same frame
 *          can: per vertex [rise m, forest share 0..1] for the canopy shell (CANOPY_H)
 *          positions are relative to (ox, 0, oz), the hole's min corner — the mesh's position
 */
export function buildFarRing(h, o) {
    const { hx, hz, k, E, s, seed, look: L, roads } = o
    const C = CHUNK_SIZE
    const ox = (hx - k) * C, oz = (hz - k) * C          // hole min corner (world)
    const holeN = (2 * k + 1) * C / s                    // hole width in cells
    const cxw = (hx + 0.5) * C, czw = (hz + 0.5) * C     // hole centre (world)
    const relHalo = Math.max(1, Math.ceil(L.relR / s))   // local-mean box radius in nodes
    const bStep = Math.max(1, Math.round(BIOME_STEP / s))
    const halo = Math.max(relHalo, bStep) + 1
    const reach = Math.ceil(E / s) + halo + 2             // nodes from the hole centre to sample
    // Node grid: node (i, j) at world (ox + (i − pad)·s, oz + (j − pad)·s); the hole is nodes pad..pad+holeN.
    const pad = Math.ceil(reach - holeN / 2)
    const NN = holeN + 2 * pad + 1
    const at = (i, j) => j * NN + i
    // Nodes deeper than `halo` inside the hole, or beyond the extent + halo, are never read: skip them.
    const holeDepth = (i, j) => Math.min(i - pad, pad + holeN - i, j - pad, pad + holeN - j)   // > 0 inside
    const cen = NN / 2 - 0.5, needR2 = (E / s + halo + 2) ** 2, cellR2 = (E / s) ** 2
    const need = new Uint8Array(NN * NN)
    const H = new Float32Array(NN * NN)
    for (let j = 0; j < NN; j++) for (let i = 0; i < NN; i++) {
        if (holeDepth(i, j) > halo || (i - cen) ** 2 + (j - cen) ** 2 > needR2) continue
        need[at(i, j)] = 1
        H[at(i, j)] = h(ox + (i - pad) * s, oz + (j - pad) * s)
    }

    // Slope per node (central differences at s), and the local mean (separable box blur, as _localMeanGrid,
    // by running sums; unsampled nodes are only ever averaged into nodes that are never emitted).
    const slopeOf = (i, j) => {
        const gx = (H[at(Math.min(NN - 1, i + 1), j)] - H[at(Math.max(0, i - 1), j)]) / (2 * s)
        const gz = (H[at(i, Math.min(NN - 1, j + 1))] - H[at(i, Math.max(0, j - 1))]) / (2 * s)
        return 1 - 1 / Math.sqrt(1 + gx * gx + gz * gz)
    }
    const boxBlur = (src, dst, stride, step) => {   // along one axis: lines of NN nodes `step` apart, `stride` between lines
        const run = new Float64Array(NN + 1)
        for (let l = 0; l < NN; l++) {
            const base = l * stride
            for (let q = 0; q < NN; q++) run[q + 1] = run[q] + src[base + q * step]
            for (let q = 0; q < NN; q++) {
                const lo = Math.max(0, q - relHalo), hi = Math.min(NN - 1, q + relHalo)
                dst[base + q * step] = (run[hi + 1] - run[lo]) / (hi - lo + 1)
            }
        }
    }
    const tmp = new Float32Array(NN * NN), mean = new Float32Array(NN * NN)
    boxBlur(H, tmp, NN, 1)      // rows
    boxBlur(tmp, mean, 1, NN)   // columns

    // Forest share on a coarser lattice (every bStep nodes), bilinear between: biomeAt costs 5 height()s.
    const BN = Math.ceil((NN - 1) / bStep) + 1
    const forest = new Float32Array(BN * BN)
    for (let bj = 0; bj < BN; bj++) for (let bi = 0; bi < BN; bi++) {   // the tint (L.forest) and the canopy shell
        const i = Math.min(NN - 1, bi * bStep), j = Math.min(NN - 1, bj * bStep)
        if (!need[at(i, j)]) continue
        const hc = H[at(i, j)]
        const x = ox + (i - pad) * s, z = oz + (j - pad) * s
        const b = biomeAt(x, z, seed, {
            slopeAt: () => 0,   // forest vs meadow only: rock is the per-vertex slope test below
            heightAt: (qx, qz) => (qx === x && qz === z) ? hc : h(qx, qz),
        })
        forest[bj * BN + bi] = b === BIOME.FOREST ? 1 : 0
    }
    const forestAt = (i, j) => {
        const fi = i / bStep, fj = j / bStep
        const bi = Math.min(BN - 2, Math.floor(fi)), bj = Math.min(BN - 2, Math.floor(fj))
        const ti = fi - bi, tj = fj - bj
        return (forest[bj * BN + bi] * (1 - ti) + forest[bj * BN + bi + 1] * ti) * (1 - tj)
             + (forest[(bj + 1) * BN + bi] * (1 - ti) + forest[(bj + 1) * BN + bi + 1] * ti) * tj
    }

    // PERF-59 far roads: the ring has no carve, so a road's cut would bury it and its fill leave it hanging. Every node of a
    // cell the pavement crosses goes FAR_ROAD_SINK under the lowest deck crossing there (NaN: no road), forest off.
    const bench = new Float32Array(NN * NN).fill(NaN)
    for (const { pts, spans } of roads?.runs ?? []) for (let p = 0; p < pts.length; p += 6) {
        if (inSpans(spans, pts[p + 3])) continue
        for (let q = -1; q <= 1; q++) {
            const i = Math.floor((pts[p] - pts[p + 5] * q * roads.half - ox) / s) + pad
            const j = Math.floor((pts[p + 2] + pts[p + 4] * q * roads.half - oz) / s) + pad
            if (i < 0 || j < 0 || i >= NN - 1 || j >= NN - 1) continue
            const y = pts[p + 1] - FAR_ROAD_SINK
            for (const n of [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)]) if (!(bench[n] <= y)) bench[n] = y
        }
    }

    // Emit cells: outside the hole, centre within E. Vertices on demand (shared, indexed).
    const vid = new Int32Array(NN * NN).fill(-1)
    const maxV = NN * NN + 8 * holeN
    const P = new Float32Array(maxV * 3), Cl = new Float32Array(maxV * 3), Cn = new Float32Array(maxV * 2), I = []
    let nv = 0
    const vert = (i, j) => {
        const n = at(i, j)
        if (vid[n] >= 0) return vid[n]
        const hh = H[n], slope = slopeOf(i, j), rel = hh - mean[n]
        const veg = vegBlendOf(slope, hh, L.grassSlopeMax, L.treeLo, L.treeHi)
        const md = 1 - smooth01(L.relLo, L.relHi, rel)
        const rockShare = Math.max(smooth01(L.cliffLo, L.cliffHi, slope), smooth01(L.treeLo, L.treeHi, hh),
            smooth01(L.knollLo, L.knollHi, rel) * L.knollRock)
        const rockW = Math.pow(rockShare, L.gamma)
        const onRoad = !Number.isNaN(bench[n])
        const fS = onRoad || slope >= BIOME_PARAMS.rockSlopeMin ? 0 : forestAt(i, j), fW = fS * L.forest
        Cn[nv * 2] = fS * (CANOPY_H + CANOPY_JIT * (2 * hash2(i - pad + ox / s, j - pad + oz / s, seed) - 1)); Cn[nv * 2 + 1] = fS
        for (let c = 0; c < 3; c++) {
            const vg = L.grass[c] + (L.meadow[c] - L.grass[c]) * md
            let v = L.dirt[c] + (vg - L.dirt[c]) * veg
            v += (L.rock[c] - v) * rockW
            v += (L.canopy[c] - v) * fW
            Cl[nv * 3 + c] = v
        }
        P[nv * 3] = (i - pad) * s; P[nv * 3 + 1] = onRoad ? bench[n] : hh; P[nv * 3 + 2] = (j - pad) * s
        vid[n] = nv
        return nv++
    }
    for (let j = 0; j < NN - 1; j++) for (let i = 0; i < NN - 1; i++) {
        const inHole = i >= pad && i < pad + holeN && j >= pad && j < pad + holeN
        if (inHole || (i + 0.5 - cen) ** 2 + (j + 0.5 - cen) ** 2 > cellR2) continue
        const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1)
        I.push(a, c, b, b, c, d)   // +y up (CCW from above)
    }

    // Skirt: every hole-edge segment, a wall FAR_SKIRT down, wound to face the hole centre.
    const lcx = cxw - ox, lcz = czw - oz
    const edge = []
    for (let t = 0; t < holeN; t++) edge.push([pad + t, pad, pad + t + 1, pad], [pad + holeN, pad + t, pad + holeN, pad + t + 1],
        [pad + t + 1, pad + holeN, pad + t, pad + holeN], [pad, pad + t + 1, pad, pad + t])
    const skirtVert = (v) => {
        P[nv * 3] = P[v * 3]; P[nv * 3 + 1] = P[v * 3 + 1] - FAR_SKIRT; P[nv * 3 + 2] = P[v * 3 + 2]
        for (let c = 0; c < 3; c++) Cl[nv * 3 + c] = Cl[v * 3 + c]
        Cn[nv * 2] = Cn[v * 2]; Cn[nv * 2 + 1] = Cn[v * 2 + 1]   // the skirt rises with its edge
        return nv++
    }
    for (const [i0, j0, i1, j1] of edge) {
        const p = vert(i0, j0), q = vert(i1, j1), pb = skirtVert(p), qb = skirtVert(q)
        // (Q−P) × down has horizontal part (ez, −ex)·d: facing the centre when it points at it.
        const ex = P[q * 3] - P[p * 3], ez = P[q * 3 + 2] - P[p * 3 + 2]
        const facing = ez * (lcx - P[p * 3]) - ex * (lcz - P[p * 3 + 2]) > 0
        if (facing) I.push(p, q, pb, q, qb, pb)
        else I.push(q, p, pb, qb, q, pb)
    }
    return { pos: P.slice(0, nv * 3), col: Cl.slice(0, nv * 3), can: Cn.slice(0, nv * 2), idx: new Uint32Array(I), ox, oz,
        road: roads ? farRoadRibbon(roads, ox, oz, holeN * s, cxw, czw, E, seed) : null }
}

export const FAR_ROAD_SINK = 0.5      // m the far land lies under the deck (the shoulder skirt hangs past it)
const FAR_ROAD_SKIRT = [1.5, 1.2]     // m out, m down: the dirt shoulder
const inSpans = (spans, arc) => !!spans?.some((t) => arc > t.s0 && arc < t.s1)

/**
 * PERF-59 far roads: the pavement from the built square's edge (where the full road tiles end) to the far ring's own edge,
 * so a road runs into the fog like the land does. One flat strip per run at its deck grade plus a dirt shoulder each side:
 * four verts a section, a section every ~8 m, no crown, camber, junction pad or tunnel. It wears the road tiles' own
 * material (road-mesh.js), so aMark carries their lane markings on.
 *
 * @param {object} roads  { half: pavement half-width m, dirt: 0xRRGGBB, runs: [{ key, spans: tunnelSpans|null, kind: 0 asphalt, 1 gravel, 2 dirt,
 *                        pts: Float32Array of x, deck y, z, run arc, tangent x, tangent z per ~4 m sample }] }
 * @param {number} W      hole width (m); the hole is [ox, ox + W] × [oz, oz + W]
 */
export function farRoadRibbon(roads, ox, oz, W, cxw, czw, E, seed) {
    const P = [], N = [], C = [], M = [], I = [], half = roads.half, [out, down] = FAR_ROAD_SKIRT
    const dirt = lin(roads.dirt), tar = [0.15, 0.15, 0.17]   // = road-mesh.js's asphalt, linear
    const drawn = (pts, p) => {
        const x = pts[p] - ox, z = pts[p + 2] - oz
        return !(x > 0 && x < W && z > 0 && z < W) && Math.hypot(pts[p] - cxw, pts[p + 2] - czw) < E
    }
    for (const { key, spans, kind, pts } of roads.runs) {
        const section = (p) => {
            const [x, y, z, arc, tx, tz] = pts.subarray(p, p + 6), q = roadQuality(arc, key, seed), v = P.length / 3
            for (const [lat, dy, col] of [[-half - out, -down, dirt], [-half, 0, tar], [half, 0, tar], [half + out, -down, dirt]]) {
                P.push(x + tz * lat - ox, y + dy, z - tx * lat - oz); N.push(0, 1, 0); C.push(...col)
                M.push(dy ? 0 : lat, arc, 2 * kind + q, dy ? 0 : 1)   // the shoulder wears no paint, as the tiles' skirts
            }
            return v
        }
        const end = pts.length - 6
        let base = -1   // the previous section's first vertex (-1: not emitted)
        for (let a = 0; a < end;) {
            const b = Math.min(a + 12, end)
            if ((drawn(pts, a) || drawn(pts, b)) && !inSpans(spans, pts[a + 3]) && !inSpans(spans, pts[b + 3])) {
                const va = base >= 0 ? base : section(a), vb = section(b)
                for (let j = 0; j < 3; j++) I.push(va + j, vb + j, va + j + 1, va + j + 1, vb + j, vb + j + 1)
                base = vb
            } else base = -1
            a = b
        }
    }
    return { pos: new Float32Array(P), nor: new Float32Array(N), col: new Float32Array(C), mark: new Float32Array(M), idx: new Uint32Array(I) }
}

/**
 * PERF-59 option F (DEC-732): THE FAR FOREST — one chunk's trees for the billboards past the built edge.
 *
 * Positions: the near scatter's own passes (scatterChunkGen) on THE raw height(), with the samplers it is
 * handed off any road, stream, pond or tunnel mouth: analyticHeight IS height() there and analyticNormal is the same
 * 0.5 m central difference, so a tree stands exactly where the near scatter stands it. Roads, water and tunnels are
 * main-thread state: PropSystem applies those keep-outs as it commits (a chunk they touch can differ from its near
 * scatter, because a rejected candidate shifts the chunk's rng stream; a known limit, PERF-59 § F).
 * Base height: the far ring's own surface at spacing s (the triangle of buildFarRing's grid the trunk stands on,
 * nodes on world multiples of s), so the trunk sits on the land that is drawn, sunk by groundSink like a near tree.
 *
 * @param {(x:number, z:number) => number} h  THE height() (raw)
 * @param {object} P  the flora params (FLORA_PARAMS, as the main thread has them)
 * @returns {Float32Array} FAR_TREE_STRIDE floats per tree: x, y, z, scale, tint, axis x, y, z, kind (cat index × 16 + variant), 0
 *
 * After the trees, the chunk's ROCKS, BUSHES and BOULDERS (owner 2026-12-22), the near scatter's own passes the same way:
 * x, base y, z, scale, seat (origin above the base), tint r, g, b, kind (+ 128 = from the litter pass: a zone rock), rotY.
 * The rocks need P.blobRadius (each sinks by its own size), the zone rocks P.groundLook (what ground reads as rock / dirt).
 */
export const FAR_TREE_STRIDE = 10
export const FAR_CATS = ['aspen', 'pine', 'rock', 'bush', 'boulder']
const runGen = (g) => { let r; do { r = g.next() } while (!r.done); return r.value }
export function farTreesOfChunk(h, cx, cz, seed, s, P) {
    const normalAt = (x, z) => {   // = terrain.js analyticNormal (EPS 0.5) off the carve
        const nx = -(h(x + 0.5, z) - h(x - 0.5, z)) / 1, nz = -(h(x, z + 0.5) - h(x, z - 0.5)) / 1
        const len = Math.sqrt(nx * nx + 1 * 1 + nz * nz)
        return { x: nx / len, y: 1 / len, z: nz / len }
    }
    const L = P.groundLook, S = { heightAt: h, normalAt, roadBlocked: () => false, blobRadius: P.blobRadius }
    if (L) S.groundAt = S.groundClassify = (slope, hh) => ({ green: vegBlendOf(slope, hh, L.grassSlopeMax, L.treeLo, L.treeHi),
        rock: Math.max(smooth01(L.cliffLo, L.cliffHi, slope), smooth01(L.treeLo, L.treeHi, hh)) })   // = terrain.js groundClassify
    const all = runGen(scatterChunkGen(cx, cz, seed, S, P, { litter: false })), nBase = all.length
    if (L) all.push(...runGen(scatterLitterGen(cx, cz, seed, S, { ...P, scatter: { ...P.scatter, cover: null } })))
    all.forEach((t, i) => { const c = FAR_CATS.indexOf(t.cat); t.kind = c < 0 ? -1 : c * 16 + t.variant + (i >= nBase ? 128 : 0) })
    const trees = all.filter((t) => t.kind >= 0)
    const out = new Float32Array(trees.length * FAR_TREE_STRIDE)
    const sink = P.scatter.groundSink
    trees.forEach((t, n) => {
        const i = Math.floor(t.x / s), j = Math.floor(t.z / s), fx = t.x / s - i, fz = t.z / s - j
        const x0 = i * s, z0 = j * s, hb = h(x0 + s, z0), hc = h(x0, z0 + s)
        let y
        if (fx + fz <= 1) { const ha = h(x0, z0); y = ha + (hb - ha) * fx + (hc - ha) * fz }
        else { const hd = h(x0 + s, z0 + s); y = hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fz) }
        if (t.kind >= 32) { out.set([t.x, y, t.z, t.scale, t.y - t.gy, t.tint[0], t.tint[1], t.tint[2], t.kind, t.rotY], n * FAR_TREE_STRIDE); return }
        // Trunk axis: the instance matrix's +Y (prop-system _buildPlaces: yaw rotY after a lean of tilt about
        // (cos tiltAz, 0, sin tiltAz)), so a far billboard leans like the near one.
        const st = Math.sin(t.tilt), vx = -Math.sin(t.tiltAz) * st, vz = Math.cos(t.tiltAz) * st
        const cr = Math.cos(t.rotY), sr = Math.sin(t.rotY)
        out.set([t.x, y - sink, t.z, t.scale, t.tint[0], vx * cr + vz * sr, Math.cos(t.tilt), -vx * sr + vz * cr,
            t.kind, 0], n * FAR_TREE_STRIDE)
    })
    return out
}
