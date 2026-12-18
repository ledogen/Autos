// test/feat419-cloud-night.mjs — FEAT-419 probe (pure node, not a gate): a cloud's displayed brightness against the
// sky behind it, by hour and moon phase. Runs the real SkySystem, then works the clouds' shader by hand (clouds.js:
// Lambert with the half-Lambert wrap and the sky-colour fill on every face, albedo CLOUD_ALBEDO, through three's ACES
// at the land's exposure) and reads the sky's zenith / 30° / horizon rows from the LUT it writes (displayed linear).
//   node test/feat419-cloud-night.mjs
import * as THREE from 'three'
import { SkySystem } from '../src/sky.js'
import { CLOUD_ALBEDO } from '../src/clouds.js'

const scene = new THREE.Scene()
const sun = new THREE.DirectionalLight(), sunFar = new THREE.DirectionalLight(), ambient = new THREE.LightProbe()
const renderer = { toneMapping: 0, toneMappingExposure: 1 }
const sky = new SkySystem({ scene, renderer, sun, sunFar, farSplit: 0.6, ambient })
const W = 64, H = 32, lut = sky._skyMat.uniforms.skyLut.value.image.data
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const aces = (v) => Math.max(0, (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081))
const row = (j) => { let s = 0; for (let i = 0; i < W; i++) { const k = (j * W + i) * 4; s += lum(...[0, 1, 2].map(c => THREE.DataUtils.fromHalfFloat(lut[k + c]))) } return s / W }
const jOf = (sinEl) => Math.min(H - 1, Math.max(0, Math.round(Math.sqrt(sinEl) * H - 0.5)))
console.log('hour   moon  | zenith  30°     horiz  | cloud under  side   top  (displayed linear; cloud/zenith)')
for (const cyc of [0, 0.5]) for (const h of [12, 19.0, 20.25, 20.5, 20.75, 21, 21.25, 22.5, 1.0]) {
  sky.setMoonCycle(cyc); sky.setTimeOfDay(h)
  const k = sun.intensity + sunFar.intensity, kc = lum(sun.color.r, sun.color.g, sun.color.b) * k, ly = sky.sunDirection.y
  const amb = lum(sky.fillSky.r, sky.fillSky.g, sky.fillSky.b) * sky.cloudLight   // the clouds read the probe straight up = fillSky (FEAT-402)
  const face = (ny) => aces(CLOUD_ALBEDO / Math.PI * (kc * sky.cloudLight * Math.max(0, 0.5 * ny * ly + 0.5) + amb) * renderer.toneMappingExposure / 0.6)
  const z = row(H - 1), s30 = row(jOf(0.5)), hz = row(0), u = face(-1)
  console.log(`${String(h).padEnd(6)} ${cyc ? 'full' : 'new '}  | ${z.toExponential(2)} ${s30.toExponential(2)} ${hz.toExponential(2)} | ${u.toExponential(2)} ${face(0).toExponential(2)} ${face(1).toExponential(2)}  ×${(u / z).toFixed(1)}`)
}
