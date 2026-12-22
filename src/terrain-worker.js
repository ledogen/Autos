/**
 * src/terrain-worker.js — the terrain chunk Worker (module entry).
 *
 * Spawned by TerrainSystem as a small pool: `new Worker(new URL('./terrain-worker.js',
 * import.meta.url), { type: 'module' })`, which Vite bundles as its own chunk (the road workers
 * are built the same way). It IMPORTS the height function the main thread uses — there is no copy.
 *
 * Protocol:
 *   in  { type: 'init', worldSeed, params }       — (re)seed the three noise layers
 *   in  { type: 'generate', cx, cz, key, epoch }  — build one 65×65 heightmap
 *   out { key, cx, cz, heights, epoch }           — heights.buffer transferred (zero-copy)
 *   in  { type: 'far', seq, epoch, key, hx, hz, k, E, s, look, roads }  — PERF-59: build the far ring (terrain-far.js)
 *   out { type: 'far', seq, epoch, key, hx, hz, k, pos, col, can, idx, ox, oz, road, ms }  — buffers transferred
 *   in  { type: 'farTrees', seq, chunks, params, s }   — PERF-59 F: the far forest (terrain-far.js farTreesOfChunk)
 *   out { type: 'farTrees', seq, chunks, offs, data, ms } — chunk c's records are data[offs[c] .. offs[c + 1]]
 *
 * Heights are RAW (pre-amplitude, pre-carve): the road carve never enters the Worker. The main
 * thread's _flushPendingQueue builds the carve table and applies the blend after receiving these.
 * Routing does not live here either (BUG-26: route jobs must never starve terrain generation).
 */

import { height, makeTerrainNoise, CHUNK_SIZE, GRID_SAMPLES } from './terrain-height.js'
import { buildFarRing, farTreesOfChunk } from './terrain-far.js'

const CELL_SIZE    = CHUNK_SIZE / (GRID_SAMPLES - 1)

let noise = null    // { noiseCoarse, noiseFine, noiseRegional } — set by 'init'
let params = null   // the structured-cloneable terrain-layer fields — set by 'init'
let worldSeed = 0   // PERF-59: the far ring's biome mask (biomeAt) folds it

self.onmessage = function (e) {
    if (e.data.type === 'init') {
        params = e.data.params
        noise = makeTerrainNoise(e.data.worldSeed)
        worldSeed = e.data.worldSeed
        return
    }
    if (e.data.type === 'far' && noise) {
        const t0 = performance.now()
        const d = e.data
        const r = buildFarRing((x, z) => height(x, z, noise.noiseCoarse, noise.noiseFine, noise.noiseRegional, params),
            { hx: d.hx, hz: d.hz, k: d.k, E: d.E, s: d.s, seed: worldSeed, look: d.look, roads: d.roads })
        self.postMessage({ type: 'far', seq: d.seq, epoch: d.epoch, key: d.key, hx: d.hx, hz: d.hz, k: d.k, ...r, ms: performance.now() - t0 },
            [r, r.road ?? {}].flatMap((g) => Object.values(g)).filter(ArrayBuffer.isView).map((a) => a.buffer))
        return
    }
    if (e.data.type === 'farTrees' && noise) {
        const t0 = performance.now()
        const { seq, chunks, params: fp, s } = e.data
        const h = (x, z) => height(x, z, noise.noiseCoarse, noise.noiseFine, noise.noiseRegional, params)
        const n = chunks.length / 2, parts = [], offs = new Int32Array(n + 1)
        for (let c = 0; c < n; c++) { parts.push(farTreesOfChunk(h, chunks[2 * c], chunks[2 * c + 1], worldSeed, s, fp)); offs[c + 1] = offs[c] + parts[c].length }
        const data = new Float32Array(offs[n])
        parts.forEach((a, c) => data.set(a, offs[c]))
        self.postMessage({ type: 'farTrees', seq, chunks, offs, data, ms: performance.now() - t0 }, [chunks.buffer, offs.buffer, data.buffer])
        return
    }
    if (e.data.type !== 'generate') return
    if (!noise) {
        console.warn('[terrain-worker] generate received before init — skipping key', e.data.key)
        return
    }

    const { cx, cz, key, epoch } = e.data
    const N = GRID_SAMPLES
    const heights = new Float32Array(N * N)
    const originX = cx * CHUNK_SIZE
    const originZ = cz * CHUNK_SIZE
    for (let zi = 0; zi < N; zi++) {
        for (let xi = 0; xi < N; xi++) {
            heights[zi * N + xi] = height(originX + xi * CELL_SIZE, originZ + zi * CELL_SIZE,
                noise.noiseCoarse, noise.noiseFine, noise.noiseRegional, params)
        }
    }
    // PERF-33: epoch echoed so replies from before a stream jump / regen are dropped.
    self.postMessage({ key, cx, cz, heights, epoch }, [heights.buffer])
}
