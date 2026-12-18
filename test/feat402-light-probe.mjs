// test/feat402-light-probe.mjs — FEAT-402 lighting study BROWSER probe (not a gate; the orchestrator runs it, DEC-630).
//
// Prices the lighting options of the FEAT-402 dive on the real game, without touching src/: after boot it reaches the
// live scene through the dev handles (window.sky: scene, renderer, the hemisphere fill) and swaps the lighting in place.
// Variants (each applied from a clean base, held, measured, reverted):
//   base     today: HemisphereLight fill, no environment.
//   sh       the fill as an L2 spherical-harmonic light probe (9 colour numbers) fitted to the sky LUT, hemisphere off.
//            Scaled per channel so a roof gets exactly today's fill; only the direction-dependence is new.
//   envAll   scene.environment = a PMREM (pre-blurred cube) of the same sky, hemisphere off. In three r184 Lambert and
//            Phong take its diffuse part too; Standard (every .glb, water, the truck) also takes its reflections.
//   shStd    sh + that PMREM as envMap on the MeshStandardMaterials only (reflections on models, water, truck; the
//            terrain and the Lambert props never sample it). Its diffuse double-counts on those models: cost only.
//   pool8    base + 8 point lights 40 m around the truck (15 m reach): three's per-light cost (DEC-300 measured 1).
// Per (seed, tier, view, variant): GPU active cycles (busy % × MHz, test/lib/ioreport.py, the PERF-40 metric), draw
// calls, programs, and the worst frame in the 2.5 s after the switch (the recompile hitch). Once per page: the CPU ms
// of the SH fit and the GPU ms of the PMREM bake (gl.finish fenced). Look sheet: base | sh | envAll at 3 hours.
//
//   cd ~/CodeShit/CarGame-l402 && node test/feat402-light-probe.mjs
//   options: --seeds=2654449719,1172941705 --tiers=Normal,High --hold=6 --out=~/CodeShit/CarGame/wip/feat-402
// Output: <out>/results.json, <out>/<seed>-<tier>-<view>-<variant>.png (base view, 12 h) and <out>/look-<seed>-<h>-<variant>.png.
import { homedir } from 'node:os'
import { join } from 'node:path'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const { launchChrome, connect, sleep, freePort, startVite, until } = await import(`${ROOT}/test/lib/cdp.mjs`)
const { spawn } = await import('node:child_process')
const { mkdirSync, writeFileSync } = await import('node:fs')
const SEEDS = arg('seeds', '2654449719,1172941705').split(','), TIERS = arg('tiers', 'Normal,High').split(',')
const HOLD = +arg('hold', 6), OUT = arg('out', join(homedir(), 'CodeShit/CarGame/wip/feat-402'))
const VIEWS = [['near', 7, 2.6, -0.18], ['vista', 30, 45, -0.45]]   // [name, m back, m up, pitch] (the PERF-59 pair)
const VARIANTS = ['base', 'sh', 'envAll', 'shStd', 'pool8']
const LOOK_HOURS = [7.5, 12, 19]
mkdirSync(OUT, { recursive: true })

// The page side: installed once per load. Everything hangs off window.__f402.
const PAGE = /* js */`(async () => {
  const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /\\/deps\\/three\\.js/.test(n) || /three\\.module\\.js/.test(n))
  if (!url) throw new Error('three module URL not found among the page resources')
  const THREE = await import(url)
  const sky = window.sky, scene = sky.scene, renderer = sky.renderer, hemi = sky.ambient, gl = renderer.getContext()
  const W = 64, H = 32
  const Y = (x, y, z) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)]
  const A = [Math.PI, 2 * Math.PI / 3, 2 * Math.PI / 3, 2 * Math.PI / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4]
  const f = window.__f402 = { frames: [], probe: null, env: null, pool: [], saved: [], stats: {} }
  let last = performance.now()
  const tick = (t) => { f.frames.push([t, t - last]); last = t; if (f.frames.length > 2000) f.frames.splice(0, 1000); requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  // Radiance by direction, in LAND units: the sky LUT scaled per channel so the up-facing irradiance equals today's
  // hemisphere sky colour; below the horizon a flat ground of radiance groundColor / pi (what the hemisphere gives a floor).
  f.fit = () => {
    const t0 = performance.now(), lut = sky._skyMat.uniforms.skyLut.value.image.data, h = THREE.DataUtils.fromHalfFloat
    const tex = [], up = [0, 0, 0]
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const u = (j + 0.5) / H, y = u * u, ce = Math.sqrt(1 - y * y), az = 2 * Math.PI * (i + 0.5) / W, k = (j * W + i) * 4
      const d = [Math.sin(az) * ce, y, -Math.cos(az) * ce], w = (2 * u / H) * (2 * Math.PI / W), L = [h(lut[k]), h(lut[k + 1]), h(lut[k + 2])]
      tex.push({ d, w, L }); for (let c = 0; c < 3; c++) up[c] += L[c] * y * w
    }
    const hc = [hemi.color.r, hemi.color.g, hemi.color.b].map(v => v * hemi.intensity), gc = [hemi.groundColor.r, hemi.groundColor.g, hemi.groundColor.b].map(v => v * hemi.intensity / Math.PI)
    const s = hc.map((v, c) => v / Math.max(up[c], 1e-12))
    f.radiance = (x, y, z) => {
      if (y <= 0) return gc
      const az = ((Math.atan2(x, -z) / (2 * Math.PI)) % 1 + 1) % 1, i = Math.min(W - 1, Math.floor(az * W)), j = Math.min(H - 1, Math.max(0, Math.floor(Math.sqrt(y) * H)))
      const L = tex[j * W + i].L; return [L[0] * s[0], L[1] * s[1], L[2] * s[2]]
    }
    const sh = new THREE.SphericalHarmonics3()
    for (const t of tex) { const y = Y(...t.d); for (let b = 0; b < 9; b++) sh.coefficients[b].x += t.L[0] * s[0] * y[b] * t.w, sh.coefficients[b].y += t.L[1] * s[1] * y[b] * t.w, sh.coefficients[b].z += t.L[2] * s[2] * y[b] * t.w }
    // the ground half, analytically by sampling (uniform radiance gc over y < 0)
    const N = 4096
    for (let n = 0; n < N; n++) { const y = -(n + 0.5) / N, ce = Math.sqrt(1 - y * y), az = n * 2.399963; const yb = Y(Math.sin(az) * ce, y, -Math.cos(az) * ce)
      for (let b = 0; b < 9; b++) sh.coefficients[b].x += gc[0] * yb[b] * 2 * Math.PI / N, sh.coefficients[b].y += gc[1] * yb[b] * 2 * Math.PI / N, sh.coefficients[b].z += gc[2] * yb[b] * 2 * Math.PI / N }
    f.stats.shFitMs = performance.now() - t0
    return sh
  }
  f.buildEnv = () => {
    f.fit()   // sets f.radiance from the current sky
    const EW = 128, EH = 64, data = new Float32Array(EW * EH * 4)
    for (let v = 0; v < EH; v++) for (let u = 0; u < EW; u++) {
      // three's equirect lookup: u = atan(dir.z, dir.x) / 2pi + 0.5, v = asin(dir.y) / pi + 0.5
      const phi = ((u + 0.5) / EW - 0.5) * 2 * Math.PI, th = ((v + 0.5) / EH - 0.5) * Math.PI
      const L = f.radiance(Math.cos(phi) * Math.cos(th), Math.sin(th), Math.sin(phi) * Math.cos(th)), k = (v * EW + u) * 4
      data[k] = L[0]; data[k + 1] = L[1]; data[k + 2] = L[2]; data[k + 3] = 1
    }
    const eq = new THREE.DataTexture(data, EW, EH, THREE.RGBAFormat, THREE.FloatType)
    eq.mapping = THREE.EquirectangularReflectionMapping; eq.colorSpace = THREE.LinearSRGBColorSpace; eq.needsUpdate = true
    const pm = f.pmrem ??= new THREE.PMREMGenerator(renderer)
    gl.finish(); const t0 = performance.now()
    const rt = pm.fromEquirectangular(eq); gl.finish()
    f.stats.pmremMs = performance.now() - t0
    eq.dispose(); f.env?.dispose(); f.env = rt
    return rt.texture
  }
  const stdMats = () => { const s = new Set(); scene.traverse(o => { for (const m of [].concat(o.material ?? [])) if (m.isMeshStandardMaterial) s.add(m) }); return [...s] }
  f.reset = () => {
    hemi.visible = true; scene.environment = null
    if (f.probe) { scene.remove(f.probe); f.probe = null }
    for (const [m, e] of f.saved) { m.envMap = e; m.needsUpdate = true } f.saved = []
    for (const l of f.pool) scene.remove(l); f.pool = []
  }
  f.apply = (name) => {
    f.reset()
    if (name === 'sh' || name === 'shStd') { f.probe = new THREE.LightProbe(f.fit()); scene.add(f.probe); hemi.visible = false }
    if (name === 'envAll') { scene.environment = f.buildEnv(); hemi.visible = false }
    if (name === 'shStd') { const t = f.buildEnv(); for (const m of stdMats()) { f.saved.push([m, m.envMap]); m.envMap = t; m.needsUpdate = true } }
    if (name === 'pool8') {
      const c = window.__vs.position
      for (let i = 0; i < 8; i++) { const l = new THREE.PointLight(0xffd9a0, 2, 15, 2); l.position.set(c.x + 40 * Math.cos(i * Math.PI / 4), c.y + 3, c.z + 40 * Math.sin(i * Math.PI / 4)); scene.add(l); f.pool.push(l) }
    }
    f.switchAt = performance.now()
    return { std: stdMats().length }
  }
  f.hitch = () => { const a = f.frames.filter(([t]) => t > f.switchAt && t < f.switchAt + 2500).map(([, d]) => d); return a.length ? Math.round(Math.max(...a)) : null }
  return true
})()`

const pw = []; const io = spawn('python3', ['-I', `${ROOT}/test/lib/ioreport.py`, '0.5'])
io.stdout.on('data', b => { for (const l of String(b).trim().split('\n')) try { pw.push(JSON.parse(l)) } catch {} })
process.on('exit', () => io.kill())
const gpu = async ms => { const t0 = Date.now(); await sleep(ms); const a = pw.filter(p => p.t > t0)
  return Math.round(a.reduce((s, p) => s + (p.gpuBusy ?? 0) / 100 * (p.gpuMHz ?? 0), 0) / Math.max(1, a.length)) }
const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HTTP, 20000)
launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })   // the owner's 2090×1226 canvas
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  const x = m.result?.exceptionDetails
  if (x) throw new Error(`${x.exception?.description ?? x.text} — in: ${e.slice(0, 120)}`)
  return m.result?.result?.value }
const shot = async (name) => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.result?.data ?? s.data, 'base64')) }
const ri = async () => { const r = []
  for (let i = 0; i < 12; i++) { const x = await js(`new Promise(res => setTimeout(() => res(window.__ri()), 7))`); if (x.calls >= 5) r.push(x) }
  r.sort((a, b) => a.calls - b.calls); return r[r.length >> 1] ?? null }
const rows = [], pageStats = []
for (const seed of SEEDS) {
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&prof=1&seed=${seed}` })
  await until(() => js(`window.__rsReady === true && !!window.__vs && !!window.__q && !!window.sky`), 120000, 1000)
  await sleep(4000)
  await js(PAGE)
  const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
  const place = (back, up, pitch) => js(`window.__view(${sp.x + Math.sin(sp.h) * back}, ${sp.y + up}, ${sp.z + Math.cos(sp.h) * back}, ${sp.h}, ${pitch})`)
  for (const tier of TIERS) {
    await js(`window.__q('${tier}')`)
    await js(`window.sky.setTimeOfDay(12)`)
    for (const [vn, back, up, pitch] of VIEWS) {
      await place(back, up, pitch)
      let lastC = -1, still = 0
      for (let i = 0; i < 60 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === lastC ? still + 1 : 0; lastC = c; await sleep(1000) }
      for (const v of VARIANTS) {
        const info = await js(`window.__f402.apply('${v}')`)
        await sleep(3000)
        const hitch = await js(`window.__f402.hitch()`)
        const mcyc = await gpu(HOLD * 1000), r = await ri()
        const progs = await js(`window.sky.renderer.info.programs?.length ?? null`)
        if (v === 'base' || vn === 'near') await shot(`${seed}-${tier}-${vn}-${v}`)
        rows.push({ seed, tier, view: vn, variant: v, mcyc, calls: r?.calls, tris: r?.triangles, programs: progs, hitchMs: hitch, stdMaterials: info.std })
        console.log(`${seed} ${tier.padEnd(6)} ${vn.padEnd(5)} ${v.padEnd(6)} GPU ${mcyc} Mcyc/s · ${r?.calls} calls · ${progs} programs · worst frame after switch ${hitch} ms`)
      }
      await js(`window.__f402.reset()`)
    }
  }
  // The look sheet at Normal, near view: base | sh | envAll at three hours.
  await js(`window.__q('Normal')`); await place(7, 2.6, -0.18); await sleep(3000)
  for (const h of LOOK_HOURS) {
    await js(`window.sky.setTimeOfDay(${h})`); await sleep(1500)
    for (const v of ['base', 'sh', 'envAll']) { await js(`window.__f402.apply('${v}')`); await sleep(2500); await shot(`look-${seed}-${h}-${v}`) }
    await js(`window.__f402.reset()`)
  }
  pageStats.push({ seed, ...(await js(`window.__f402.stats`)) })
}
writeFileSync(`${OUT}/results.json`, JSON.stringify({ rows, pageStats }, null, 1))
const mean = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)
for (const tier of TIERS) for (const [vn] of VIEWS) {
  const at = (v) => rows.filter(r => r.tier === tier && r.view === vn && r.variant === v)
  const base = at('base')
  const d = v => mean(at(v).map(r => { const b = base.find(x => x.seed === r.seed)?.mcyc; return b ? (r.mcyc - b) / b * 100 : 0 }))
  console.log(`${tier.padEnd(6)} ${vn.padEnd(5)} base ${mean(base.map(r => r.mcyc)).toFixed(0)} Mcyc/s · ` + VARIANTS.slice(1).map(v => `${v} ${d(v) >= 0 ? '+' : ''}${d(v).toFixed(1)} %`).join(' · '))
}
console.log('page stats', JSON.stringify(pageStats))
client.close(); process.exit(0)
