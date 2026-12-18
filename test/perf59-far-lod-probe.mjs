// test/perf59-far-lod-probe.mjs — PERF-59 research probe (not a gate). Pure node, no browser.
//
// Prices a coarse far terrain sampled from the SAME height() the chunk Worker runs (DEC-057: never stored):
//   1. height() cost per call on this machine (the Worker's whole job per vertex);
//   2. today's terrain per quality tier: built chunks, triangles, Worker ms to fill the ring;
//   3. per grid spacing s: the vertical error of the coarse mesh against the 1 m chunk mesh (same split
//      diagonal as three's PlaneGeometry), and that error in screen pixels at the distance the spacing is used;
//   4. a nested far ring (spacing doubling per ring) out to R: vertices, triangles, Worker ms per rebuild.
//
// Run: node test/perf59-far-lod-probe.mjs [--seeds=5] [--R=4000]
import { height, makeTerrainNoise, CHUNK_SIZE, GRID_SAMPLES } from '../src/terrain-height.js'
import { RANGER_PARAMS } from '../data/ranger.js'

const arg = (k, d) => Number((process.argv.find(a => a.startsWith(`--${k}=`)) ?? '').split('=')[1] ?? d) || d
const SEEDS = arg('seeds', 5), R_FAR = arg('R', 4000)
const P = RANGER_PARAMS
const rng = (() => { let s = 12345; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32 })()
const seeds = Array.from({ length: SEEDS }, () => (rng() * 2 ** 32) >>> 0)

// 1. height() cost.
const n0 = makeTerrainNoise(seeds[0])
const h0 = (x, z) => height(x, z, n0.noiseCoarse, n0.noiseFine, n0.noiseRegional, P)
let sink = 0
for (let i = 0; i < 2e5; i++) sink += h0(i * 0.7, i * 1.3)   // warm the JIT
const N_T = 2e6, t0 = performance.now()
for (let i = 0; i < N_T; i++) sink += h0(i * 0.37 + 1e4, i * 0.91 - 3e3)
const usPerCall = (performance.now() - t0) * 1000 / N_T
console.log(`height(): ${usPerCall.toFixed(3)} µs/call (node, one core)   [sink ${sink > 0 ? '+' : '-'}]`)

// 2. Today per tier (ring, warm from main.js QUALITY_PRESETS).
const TIERS = { Low: [1, 1], Normal: [2, 1], High: [3, 3], Ultra: [4, 4] }
const triPerChunk = 2 * (GRID_SAMPLES - 1) ** 2, vPerChunk = GRID_SAMPLES ** 2
console.log('\ntier    built chunks  terrain tris   fog-opaque radius  Worker ms (full ring, 1 core)')
for (const [t, [r, w]] of Object.entries(TIERS)) {
  const side = 2 * (r + w) + 1, chunks = side * side
  console.log(`${t.padEnd(7)} ${String(chunks).padStart(6)} (${side}×${side})  ${(chunks * triPerChunk / 1e3).toFixed(0).padStart(6)} k  ` +
    `${String((r + w) * CHUNK_SIZE - 8).padStart(8)} m        ${(chunks * vPerChunk * usPerCall / 1000).toFixed(0).padStart(6)}`)
}

// 3. Coarse-mesh error vs the 1 m mesh, per spacing. Truth = height(); the coarse mesh interpolates the
// cell's corners on PlaneGeometry's split (a-b-d / b-c-d, diagonal from (0,1) to (1,0) in cell coords).
const triInterp = (h00, h10, h01, h11, u, v) => (u + v <= 1)
  ? h00 + (h10 - h00) * u + (h01 - h00) * v
  : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v)
const RAD_PER_PX = (60 * Math.PI / 180) / 1200   // Normal: 60° vertical FOV over 1200 lines
console.log('\nvertical error of a coarse grid vs the 1 m mesh (m; 4000 points over the seeds), and its p95 in Normal-screen px\nwhen spacing s is used from radius s·k:')
console.log('spacing   p50    p95    max      k=16  k=32  k=64')
for (const s of [4, 8, 16, 32, 64, 128]) {
  const errs = []
  for (const seed of seeds) {
    const n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
    for (let i = 0; i < 4000 / SEEDS; i++) {
      const cx = Math.floor((rng() - 0.5) * 2e4 / s) * s, cz = Math.floor((rng() - 0.5) * 2e4 / s) * s
      const u = rng(), v = rng()
      const e = triInterp(h(cx, cz), h(cx + s, cz), h(cx, cz + s), h(cx + s, cz + s), u, v) - h(cx + u * s, cz + v * s)
      errs.push(Math.abs(e))
    }
  }
  errs.sort((a, b) => a - b)
  const q = f => errs[Math.min(errs.length - 1, Math.floor(f * errs.length))]
  const px = k => (q(0.95) / (s * k) / RAD_PER_PX).toFixed(1).padStart(5)   // spacing s used from radius s·k
  console.log(`${String(s).padStart(5)} m  ${q(0.5).toFixed(2).padStart(6)} ${q(0.95).toFixed(2).padStart(6)} ${errs[errs.length - 1].toFixed(2).padStart(6)}` +
    `     ${px(16)} ${px(32)} ${px(64)}`)
}

// 4. A nested far ring: square annuli, spacing doubling each time the radius doubles (s ≈ r/k at radius r),
// from the built terrain's edge out to R_FAR. Counted as vertices of each annulus's own grid.
console.log(`\nfar ring to ${R_FAR} m, spacing = radius/k rounded to a power of 2 (doubling per ring), min 8 m`)
console.log('k   tier    starts at  rings  vertices  tris     Worker ms / full rebuild (1 core)')
for (const K of [16, 32, 64]) for (const [t, [r, w]] of Object.entries(TIERS)) {
  const inner0 = (r + w + 0.5) * CHUNK_SIZE   // half-width of today's built square
  let inner = inner0, verts = 0, tris = 0, rings = 0
  while (inner < R_FAR) {
    const outer = Math.min(inner * 2, R_FAR), s = Math.max(8, 2 ** Math.round(Math.log2(inner / K)))
    const cellsOut = (2 * outer / s) ** 2, cellsIn = (2 * inner / s) ** 2
    verts += cellsOut - cellsIn + 8 * outer / s; tris += 2 * (cellsOut - cellsIn); inner = outer; rings++
  }
  console.log(`${String(K).padEnd(3)} ${t.padEnd(7)} ${String(Math.round(inner0)).padStart(5)} m  ${rings}      ${(verts / 1e3).toFixed(0).padStart(4)} k    ${(tris / 1e3).toFixed(0).padStart(4)} k   ${(verts * usPerCall / 1000).toFixed(0)}`)
}

// 5. PERF-59 option A as built (src/terrain-far.js): the far ring per tier, from the built edge to where the
// haze is 98 % (main.js _syncFogEdge), on each seed. Worker ms = one buildFarRing on one core (node).
// Draw calls: +1 per tier (one mesh, one material). Triangles include the skirt.
const { buildFarRing, farLook, farSpacing, FAR_HAZE_K } = await import('../src/terrain-far.js')
const FOG = { Low: 0.008, Normal: 0.004, High: 0.0027, Ultra: 0.002 }   // main.js QUALITY_PRESETS fogDensity
console.log('\nPERF-59 A, far ring as built (median over seeds):')
console.log('tier    land to (was)    s     vertices  tris     worker ms / rebuild   (alt spacing: tris, ms)')
for (const [t, [r, w]] of Object.entries(TIERS)) {
  const k = r + w, R = Math.max((k * CHUNK_SIZE) - 8, Math.min(990, FAR_HAZE_K / FOG[t])), E = R + CHUNK_SIZE
  const run = (s) => {
    const ms = [], out = []
    for (const seed of seeds.slice(0, 3)) {
      const n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
      buildFarRing(h, { hx: 3, hz: -2, k, E, s, seed, look: farLook(P) })   // warm
      const t0 = performance.now()
      const g = buildFarRing(h, { hx: 3, hz: -2, k, E, s, seed, look: farLook(P) })
      ms.push(performance.now() - t0); out.push(g)
    }
    ms.sort((a, b) => a - b)
    return { v: out[0].pos.length / 3, tri: out[0].idx.length / 3, ms: ms[1] }
  }
  const s = farSpacing(k), a = run(s), b = run(s === 8 ? 16 : 8)
  console.log(`${t.padEnd(7)} ${String(Math.round(R)).padStart(4)} m (${k * CHUNK_SIZE - 8})   ${String(s).padStart(2)} m  ${(a.v / 1e3).toFixed(1).padStart(6)} k  ${(a.tri / 1e3).toFixed(1).padStart(5)} k   ${a.ms.toFixed(1).padStart(6)}` +
    `               (${s === 8 ? 16 : 8} m: ${(b.tri / 1e3).toFixed(1)} k, ${b.ms.toFixed(1)} ms)`)
}
