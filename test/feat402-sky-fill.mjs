// test/feat402-sky-fill.mjs — FEAT-402 paper-study probe (pure node, not a gate).
//
// Question: how much does the real sky's fill vary with the direction a surface faces, and how much of that does
// today's HemisphereLight (one sky colour above, one ground colour below) already carry? That is the look gain of
// image-based diffuse lighting (IBL) over the hemisphere, before any GPU cost.
//
// Method: run the real SkySystem (as particle-shade.mjs does), read the sky LUT it writes (64 azimuths × 32
// elevations, half floats, row j at sin(el) = ((j + .5) / 32)², column i at azimuth 2π(i + .5) / 64 measured as
// atan2(x, −z), sky.js skyHaze), and integrate the irradiance E(n) = Σ L(d) max(0, n·d) dΩ of the SKY HALF only
// (dΩ = 2u/32 · 2π/64) on: a roof (n up), and walls facing toward the sun's azimuth, 90° off it, and away from it.
// The sun's circumsolar glare is added in the shader (skyGlare), not in the LUT, so this UNDER-states the sun side.
// The L2 spherical-harmonic (SH, 9 coefficients) fit of the same LUT is scored by its worst error on those walls.
//
//   node test/feat402-sky-fill.mjs
import * as THREE from 'three'
import { SkySystem, sunAt } from '../src/sky.js'

const scene = new THREE.Scene()
const sun = new THREE.DirectionalLight(), sunFar = new THREE.DirectionalLight(), ambient = new THREE.HemisphereLight()
const sky = new SkySystem({ scene, renderer: { toneMapping: 0, toneMappingExposure: 1 }, sun, sunFar, farSplit: 0.6, ambient })
const W = 64, H = 32, lut = sky._skyMat.uniforms.skyLut.value.image.data
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
// Directions and solid angles of the LUT texels.
const T = []
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const u = (j + 0.5) / H, y = u * u, ce = Math.sqrt(1 - y * y), az = 2 * Math.PI * (i + 0.5) / W
  T.push({ d: [Math.sin(az) * ce, y, -Math.cos(az) * ce], w: (2 * u / H) * (2 * Math.PI / W), k: (j * W + i) * 4 })
}
const L = (t) => [0, 1, 2].map(c => THREE.DataUtils.fromHalfFloat(lut[t.k + c]))
const E = (n) => { const e = [0, 0, 0]; for (const t of T) { const c = Math.max(0, n[0] * t.d[0] + n[1] * t.d[1] + n[2] * t.d[2]); if (c > 0) { const l = L(t); for (let k = 0; k < 3; k++) e[k] += l[k] * c * t.w } } return e }
// L2 SH basis (real, unnormalised constants folded in) and the cosine-lobe convolution (Ramamoorthi & Hanrahan 2001).
const Y = ([x, y, z]) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)]
const A = [Math.PI, 2 * Math.PI / 3, 2 * Math.PI / 3, 2 * Math.PI / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4]
const shOf = () => { const s = Array.from({ length: 9 }, () => [0, 0, 0]); for (const t of T) { const l = L(t), y = Y(t.d); for (let b = 0; b < 9; b++) for (let c = 0; c < 3; c++) s[b][c] += l[c] * y[b] * t.w } return s }
const Esh = (s, n) => { const y = Y(n); return [0, 1, 2].map(c => s.reduce((a, sb, b) => a + A[b] * sb[c] * y[b], 0)) }

const rows = []
for (const h of [6.0, 7.5, 9, 12, 17, 19.0, 19.75, 20.25]) {
  sky.setTimeOfDay(h)
  const s = sunAt(h), sd = sky.sunDir, saz = Math.atan2(sd.x, -sd.z)
  const wall = (a) => [Math.sin(saz + a), 0, -Math.cos(saz + a)]
  const up = E([0, 1, 0]), to = E(wall(0)), side = E(wall(Math.PI / 2)), away = E(wall(Math.PI))
  const sh = shOf(), walls = [0, Math.PI / 2, Math.PI].map(wall)
  const shErr = Math.max(...walls.map(n => Math.abs(lum(Esh(sh, n)) - lum(E(n))) / lum(E(n))))
  const rb = (c) => (c[0] / c[2]).toFixed(2)
  rows.push({ h, sunEl: +(s.el * 180 / Math.PI).toFixed(1), toAway: +(lum(to) / lum(away)).toFixed(2), sideAway: +(lum(side) / lum(away)).toFixed(2),
    wallRoof: +(lum(to) / lum(up)).toFixed(2), rbTo: rb(to), rbAway: rb(away), shWorstErr: +(shErr * 100).toFixed(1) })
}
console.log('hour  sun°   toward/away  side/away  toward/roof  red/blue toward  red/blue away  SH worst wall error %')
for (const r of rows) console.log(`${String(r.h).padEnd(5)} ${String(r.sunEl).padStart(5)}   ${String(r.toAway).padStart(6)}      ${String(r.sideAway).padStart(6)}     ${String(r.wallRoof).padStart(6)}       ${r.rbTo.padStart(6)}          ${r.rbAway.padStart(6)}         ${r.shWorstErr}`)
console.log('\nThe hemisphere light gives every wall the SAME sky fill: toward/away = 1.00 and one red/blue at every hour.')
