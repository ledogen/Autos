// FEAT-418 spot finder (pure node, not a gate): where on a seed's world to frame the owner's three ground-look views.
//   node test/feat418-spots.mjs [--seeds=a,b] [--r=2400]
// Samples the analytic terrain (test/lib/terrain-headless.mjs: the game's own TerrainSystem methods, no road carve)
// and the same green/rock rule the vertex colours paint with (TerrainSystem.groundAt), over a square of half-size r
// around the origin, and returns per seed the best few spots of each kind, each with the camera's heading:
//   meadow    full grass, near flat, a local basin (h below its 40 m ring mean: the meadow tint), grass all around;
//             heading = the most open of 16 directions (lowest terrain rise over 200 m)
//   field     grass, grass for 150 m ahead; heading = the longest line of sight at 3 m eye height (to 3 km). Grass
//             only grows below the treeline (60 m), so it lies in valleys and the longest views are ~400-700 m
//   mountain  grassy low ground; heading = the steepest elevation angle to terrain 600 m–3 km out that stands 150 m
//             or more above the eye (the peak); the peak is the highest angle on that ray, so only sky is behind it
// Spots of a kind are kept 300 m apart. Roads are not known here: test/feat418-shots.mjs skips a spot a road crosses.
import { fileURLToPath } from 'node:url'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { TerrainSystem } from '../src/terrain.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'

const DIRS = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8)   // heading a: forward = (sin a, cos a)

export function findSpots(seed, R = 2400, keep = 3) {
  const t = makeTerrainHeadless(seed, P, null), H = (x, z) => t.analyticHeight(x, z)
  const T = { ...t, _params: P, groundClassify: TerrainSystem.prototype.groundClassify }
  const G = (x, z) => TerrainSystem.prototype.groundAt.call(T, x, z)
  const ring = (x, z, r, n, f) => { for (let i = 0; i < n; i++) if (!f(x + r * Math.cos(i * 2 * Math.PI / n), z + r * Math.sin(i * 2 * Math.PI / n))) return false; return true }
  const ray = (x, z, a, d) => [x + Math.sin(a) * d, z + Math.cos(a) * d]
  const found = { meadow: [], field: [], mountain: [] }
  for (let x = -R; x <= R; x += 30) for (let z = -R; z <= R; z += 30) {
    const g = G(x, z)
    if (g.green < 0.9 || g.slope > 0.05) continue
    // meadow
    if (g.green > 0.97 && g.slope < 0.03 && ring(x, z, 40, 8, (a, b) => G(a, b).green > 0.9)) {
      let mean = 0; ring(x, z, 40, 8, (a, b) => (mean += H(a, b) / 8, true))
      const rel = g.h - mean
      if (rel < -2) {
        let best = null
        for (const a of DIRS) { let rise = -Infinity; for (let d = 20; d <= 200; d += 20) rise = Math.max(rise, H(...ray(x, z, a, d)) - g.h); if (!best || rise < best.rise) best = { a, rise } }
        found.meadow.push({ x, z, h: g.h, heading: best.a, score: -rel - best.rise / 4, rel: +rel.toFixed(1), rise200: +best.rise.toFixed(1) })
      }
    }
    // field (no flatness ring: below the treeline the fine layer rolls ±5-10 m per 60 m everywhere, so none passes)
    {
      let best = null, eye = g.h + 3
      for (const a of DIRS) {
        if (![30, 60, 90, 120, 150].every(d => G(...ray(x, z, a, d)).green > 0.8)) continue   // a grass foreground
        let d = 20; while (d < 3000 && H(...ray(x, z, a, d)) < eye) d += 20
        if (!best || d > best.d) best = { a, d }
      }
      if (best?.d >= 400) found.field.push({ x, z, h: g.h, heading: best.a, score: best.d, clearM: best.d })
    }
    // mountain (every 4th grid point: the rays are the cost)
    if ((x / 30 + z / 30) % 4 === 0) {
      let best = null, eye = g.h + 1.7
      for (const a of DIRS) {
        let top = null
        for (let d = 50; d <= 3000; d += 50) { const rise = H(...ray(x, z, a, d)) - eye, ang = Math.atan2(rise, d); if (!top || ang > top.ang) top = { a, d, ang, rise } }
        if (top.d >= 600 && top.rise >= 150 && (!best || top.ang > best.ang)) best = top
      }
      if (best) found.mountain.push({ x, z, h: g.h, heading: best.a, score: best.ang, peakDeg: +(best.ang * 180 / Math.PI).toFixed(1), peakM: best.d, riseM: Math.round(best.rise) })
    }
  }
  const out = {}
  for (const k in found) {
    out[k] = []
    for (const s of found[k].sort((p, q) => q.score - p.score)) {
      if (out[k].length >= keep) break
      if (out[k].every(o => Math.hypot(o.x - s.x, o.z - s.z) > 300)) out[k].push({ ...s, h: +s.h.toFixed(1), heading: +s.heading.toFixed(3), score: undefined })
    }
  }
  return out
}

// The two random seeds the 2026-12-18 sheet uses (drawn with crypto.getRandomValues; seed 6 is only the test seed).
export const SPOT_SEEDS = [1896405408, 3494015367]

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
  for (const seed of arg('seeds', SPOT_SEEDS.join(',')).split(',').map(Number)) {
    const t0 = Date.now(), s = findSpots(seed, +arg('r', 2400))
    console.log(`seed ${seed} (${Date.now() - t0} ms)`)
    for (const k in s) for (const p of s[k]) console.log(`  ${k.padEnd(8)} ${JSON.stringify(p)}`)
    for (const k in s) if (!s[k].length) { console.log(`FAIL: no ${k} on seed ${seed}`); process.exitCode = 1 }
  }
}
