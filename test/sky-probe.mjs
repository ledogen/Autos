// test/sky-probe.mjs — FEAT-402 brick 1 (DEC-770): the sky fill is a light probe fitted to the sky.
//
// The old fill was a HemisphereLight: E(n) = mix(ground, sky, 0.5·n.y + 0.5), the same on every wall. The probe keeps
// it as the base and adds only the sky's variation round the compass, at the real sky's toward ÷ away (sky.js fitSkyProbe).
// Asserts, every hour: roof = fillSky and floor = fillGround (the old hemisphere colours); a wall's fill averaged round
// the compass = the hemisphere's wall; no negative fill on any facing. Day hours: the L2 fit of the sky's own wall
// irradiance within 5 %, and the probe's toward ÷ away within 10 % of the full sky's. The dusk wall facing the sun gets
// more fill than the one facing away, and more so than at noon. The two shader chunks we patch / copy still have the
// shape clouds.js and prop-impostor.js expect.
// Prints the before (hemisphere) / after (probe) table per hour, plus the untaken option: the sky's full shape, whose
// bright horizon also lifts every wall's mean fill (an owner look call, not this brick).
//
//   node test/sky-probe.mjs
import * as THREE from 'three'
import { SkySystem } from '../src/sky.js'

let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; console.log('FAIL', msg) } }
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

const scene = new THREE.Scene()
const sun = new THREE.DirectionalLight(), sunFar = new THREE.DirectionalLight(), ambient = new THREE.LightProbe()
const sky = new SkySystem({ scene, renderer: { toneMapping: 0, toneMappingExposure: 1 }, sun, sunFar, farSplit: 0.6, ambient })
const v = new THREE.Vector3(), out = new THREE.Vector3()
const probe = (n) => { ambient.sh.getIrradianceAt(v.set(...n).normalize(), out); return [out.x, out.y, out.z] }
const hemi = (n) => { const w = 0.5 * n[1] + 0.5, s = sky.fillSky, g = sky.fillGround; return [g.r + (s.r - g.r) * w, g.g + (s.g - g.g) * w, g.b + (s.b - g.b) * w] }

// The sky's exact irradiance from the LUT (sun units; rows below 2° at 2°, as sky.js), and its raw L2 fit to score the fit.
const st = sky._st, W = 64, H = 32, HY = Math.sin(2 * Math.PI / 180)
const texels = []
for (let j = 0; j < H; j++) {
  const y = Math.max(((j + 0.5) / H) ** 2, HY), ce = Math.sqrt(1 - y * y), w = ((j + 1) ** 2 - j ** 2) / H ** 2 * (2 * Math.PI / W)
  for (let i = 0; i < W; i++) { const az = 2 * Math.PI * (i + 0.5) / W; texels.push({ d: [Math.sin(az) * ce, y, -Math.cos(az) * ce], w, k: (j * W + i) * 3 }) }
}
const Lof = (t) => [0, 1, 2].map(q => st.lut[t.k + q] + st.lutN[t.k + q])
const exactSky = (n) => {
  const e = [0, 0, 0]
  for (const t of texels) { const c = Math.max(0, n[0] * t.d[0] + n[1] * t.d[1] + n[2] * t.d[2]); if (c > 0) { const l = Lof(t); for (let q = 0; q < 3; q++) e[q] += l[q] * c * t.w } }
  return e
}
const rawSH = new THREE.SphericalHarmonics3(), basis = new Array(9), d = new THREE.Vector3(), l3 = new THREE.Vector3()
const fitRaw = () => {
  for (const c of rawSH.coefficients) c.set(0, 0, 0)
  for (const t of texels) {
    THREE.SphericalHarmonics3.getBasisAt(d.set(...t.d), basis)
    l3.set(...Lof(t))
    for (let m = 0; m < 9; m++) rawSH.coefficients[m].addScaledVector(l3, basis[m] * t.w)
  }
}

const sphere = []
for (let a = 0; a < 24; a++) for (let e = -6; e <= 6; e++) { const el = e * Math.PI / 12.5, az = a * Math.PI / 12; sphere.push([Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]) }

const f = (x) => x.toFixed(3), rb = (c) => (c[0] / c[2]).toFixed(2)
console.log('fill irradiance (luminance, render units); before = hemisphere, after = probe; walls relative to the sun\'s azimuth')
console.log('hour   roof     floor    | wall before | toward   side     away     | toward/away  r/b toward  r/b away | fit err % | full sky: wall mean, toward/away')
const ratio = {}
for (const h of [7.5, 12, 17, 19, 20.25, 23.5]) {
  sky.setTimeOfDay(h)
  const sd = sky.sunDir, saz = Math.atan2(sd.x, -sd.z), wall = (a) => [Math.sin(saz + a), 0, -Math.cos(saz + a)]
  const roof = probe([0, 1, 0]), floor = probe([0, -1, 0]), fs = sky.fillSky, fg = sky.fillGround
  const fsA = [fs.r, fs.g, fs.b], fgA = [fg.r, fg.g, fg.b]
  for (let q = 0; q < 3; q++) {
    check(Math.abs(roof[q] - fsA[q]) <= 1e-3 * Math.max(fsA[q], 1e-9) + 1e-12, `${h} h roof channel ${q}: ${roof[q]} vs ${fsA[q]}`)
    check(Math.abs(floor[q] - fgA[q]) <= 1e-3 * Math.max(fgA[q], 1e-9) + 1e-12, `${h} h floor channel ${q}: ${floor[q]} vs ${fgA[q]}`)
  }
  const minC = Math.min(...sphere.map(n => Math.min(...probe(n))))
  check(minC >= -1e-6 * lum(roof), `${h} h negative fill on some facing: ${minC}`)
  const to = probe(wall(0)), side = probe(wall(Math.PI / 2)), away = probe(wall(Math.PI)), before = hemi([1, 0, 0])
  const ring = Array.from({ length: 16 }, (_, a) => wall(a * Math.PI / 8))
  const mean = lum([0, 1, 2].map(q => ring.reduce((t, n) => t + probe(n)[q], 0) / 16))
  check(Math.abs(mean - lum(before)) <= 2e-3 * lum(before), `${h} h wall mean round the compass ${mean} vs hemisphere ${lum(before)}`)
  // The untaken full-shape option: the sky's own irradiance at the land's scale (per channel, roof-matched) + half the floor.
  const exUp = exactSky([0, 1, 0])
  const fullAt = (ns) => lum([0, 1, 2].map(q => ns.reduce((t, n) => t + exactSky(n)[q], 0) / ns.length * fsA[q] / exUp[q] + fgA[q] / 2))
  const full = fullAt(ring), fullRatio = fullAt([wall(0)]) / fullAt([wall(Math.PI)])
  fitRaw()
  const fitErr = Math.max(...[0, Math.PI / 2, Math.PI].map(a => { const n = wall(a), ex = lum(exactSky(n)); rawSH.getIrradianceAt(v.set(...n), out); return Math.abs(lum([out.x, out.y, out.z]) - ex) / ex }))
  ratio[h] = lum(to) / lum(away)
  if (sd.y > 0.05) {
    check(fitErr <= 0.05, `${h} h SH wall fit error ${(fitErr * 100).toFixed(1)} % > 5 %`)
    check(Math.abs(ratio[h] - fullRatio) <= 0.1 * fullRatio, `${h} h toward/away ${ratio[h].toFixed(2)} vs the full sky's ${fullRatio.toFixed(2)}`)
  }
  console.log(`${String(h).padEnd(6)} ${f(lum(roof))}    ${f(lum(floor))}    | ${f(lum(before))}       | ${f(lum(to))}    ${f(lum(side))}    ${f(lum(away))}    | ${ratio[h].toFixed(2).padStart(6)}       ${rb(to).padStart(6)}      ${rb(away).padStart(6)}   | ${(fitErr * 100).toFixed(1).padStart(4)}      | ${f(full)}  ${fullRatio.toFixed(2)}`)
}
check(ratio[19] > 1.2, `dusk toward/away ${ratio[19].toFixed(2)} ≤ 1.2: the probe lost the sky's direction`)
check(ratio[19] > ratio[12], `dusk toward/away ${ratio[19].toFixed(2)} not above noon's ${ratio[12].toFixed(2)}`)

// The look change's cost (the fit runs inside it, ~1 per 1.2 game-minutes). Report only.
for (let i = 0; i < 20; i++) sky.setTimeOfDay(12 + i * 0.02)
const t0 = performance.now(); for (let i = 0; i < 40; i++) sky.setTimeOfDay(13 + i * 0.02); const ms = (performance.now() - t0) / 40
console.log(`setTimeOfDay incl. the fit: ${ms.toFixed(2)} ms per call (node, report only)`)

// The shapes the shader patches rely on (clouds.js SKY_FILL; prop-impostor.js copies shGetIrradianceAt).
check(THREE.ShaderChunk.lights_fragment_begin.includes('getLightProbeIrradiance( lightProbe, geometryNormal )'), 'lights_fragment_begin probe line changed (clouds.js SKY_FILL)')
check(/vec3 shGetIrradianceAt\([\s\S]*?\n}/.test(THREE.ShaderChunk.lights_pars_begin), 'lights_pars_begin has no shGetIrradianceAt (prop-impostor.js)')

console.log(fails ? `FAIL: ${fails} check(s)` : 'PASS')
process.exit(fails ? 1 : 0)
