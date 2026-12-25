// BUG-351: how much a loose road's surface flickers, as a number (rainy-day script, not a gate).
//   tools/chrome-slot.sh node test/gravel-shimmer.mjs --out=<dir> [--seed=N (default: random)] [--root=<another checkout>] [--tag=before] [--only=gravel-fill,...] [--off]
// Shimmer is the picture changing while the view hardly does, so each view is rendered 16 times in one task (the world stands still) with
// the camera shifted by a fraction of a pixel; a pixel's standard deviation over the 16 is its flicker, in 8-bit steps, with no motion
// to account for. A second pass flies 12 steps of 2 cm and takes the frame-to-frame second difference. An ID pass names what each pixel
// shows (surface, pad, edge band, distance) and counts the pixels where this checkout's shader reads another surface kind than the mesh carries.
// 2560x1440 at scale 1, chase and cockpit height. --off: also with each part of the look switched off. Two checkouts pair up by seed.
import { mkdirSync, writeFileSync } from 'node:fs'
import { launchChrome, connect, until, sleep, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const OUT = arg('out', null), SEED = arg('seed', String(1 + Math.floor(Math.random() * 4294967294))), TAG = arg('tag', 'after'), only = arg('only', '')
const VARIANTS = process.argv.includes('--off') ? ['all', 'uSurfOn', 'uSurfNormal', 'uShoulderBump', 'uMottle'] : ['all']
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })

// Runs in the page, in one task.
const measure = function (variants) {
  const r = window.__renderer(), cam = window.__cam(), gl = r.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
  const scene = window.__terrain()._scene, roads = [], others = []
  scene.traverseVisible(o => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) (o.geometry?.attributes.aMark ? roads : others).push(o) })
  const px = new Uint8Array(W * H * 4), grab = () => { r.setRenderTarget(null); r.render(scene, cam); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px }
  const uni = r.properties.get(roads[0].material).uniforms
  // how this checkout's road shader reads the kind out of aMark.z (BUG-351: a bare floor before)
  const readKind = gl.getShaderSource(r.properties.get(roads[0].material).currentProgram.fragmentShader).match(/float rsKind\(float z\) \{ return (.*?); \}/)?.[1] ?? 'floor(z * 0.5)'
  const SM = window.__SM, id = (frag) => new SM({
    vertexShader: `attribute vec4 aMark; varying vec4 vMark; flat varying float vKind; varying float vDist;
      void main() { vMark = aMark; vKind = floor((aMark.z + 0.25) * 0.5); vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec4 vMark; flat varying float vKind; varying float vDist;
      void main() { bool road = vMark.x != 0.0 || vMark.y != 0.0 || vMark.w < 0.0, pad = vMark.w < -0.5; ${frag} }`,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
  const was = others.filter(o => !o.geometry?.attributes.aSurf && o.visible); was.forEach(o => { o.visible = false })
  const bg = scene.background; scene.background = null
  const pass = (frag) => { scene.overrideMaterial = id(frag); const a = grab().slice(); scene.overrideMaterial.dispose(); return a }
  const A = pass('gl_FragColor = vec4(!road ? 0.0 : pad ? 1.0 : (vKind + 1.0) / 5.0, abs(vMark.x) / 6.0, vDist / 255.0, 1.0);')
  const B = pass(`gl_FragColor = vec4(road && !pad && vKind > 0.0 && (${readKind.replace('z', 'vMark.z')}) != vKind ? 1.0 : 0.0, 0.0, 0.0, 1.0);`)
  scene.overrideMaterial = null; scene.background = bg   // `was` stays hidden: a barrier in front of the road is not the road's flicker
  if (!A.some((v, i) => i % 4 < 3 && v)) { was.forEach(o => { o.visible = true }); return { lit: false, png: [], jitter: { all: {} }, motion: {} } }
  const NAMES = [], cls = new Int16Array(W * H).fill(-1), name = s => { const i = NAMES.indexOf(s); return i < 0 ? NAMES.push(s) - 1 : i }
  let wrong = 0, loose = 0
  for (let i = 0; i < W * H; i++) {
    const k = A[4 * i], what = { 255: 'pad', 51: 'asphalt', 102: 'gravel', 153: 'dirt' }[k]
    if (!what) continue
    const lat = A[4 * i + 1] / 255 * 6, d = A[4 * i + 2]
    if (k === 102 || k === 153) { loose++; if (B[4 * i] > 127) wrong++ }
    cls[i] = name(`${what}${lat > 3.75 && what !== 'pad' ? ' edge' : ''} ${d < 12 ? '1:<12' : d < 40 ? '2:12-40' : d < 120 ? '3:40-120' : '4:>120'}`)
  }
  const lum = (i) => 0.299 * px[4 * i] + 0.587 * px[4 * i + 1] + 0.114 * px[4 * i + 2]
  // per class: [pixels, mean flicker, % of pixels over 8 steps]
  const table = (v) => {
    const o = NAMES.map(() => [0, 0, 0])
    for (let i = 0; i < W * H; i++) if (cls[i] >= 0) { const q = o[cls[i]]; q[0]++; q[1] += v[i]; if (v[i] > 8) q[2]++ }
    return Object.fromEntries(NAMES.map((n, c) => [n, o[c]]).filter(([, q]) => q[0] > 400).map(([n, q]) => [n, [q[0], +(q[1] / q[0]).toFixed(2), +(100 * q[2] / q[0]).toFixed(2)]]).sort())
  }
  const png = (f) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const x = c.getContext('2d'), im = x.createImageData(W, H)
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const o = 4 * (j * W + i); im.data.set(f((H - 1 - j) * W + i), o); im.data[o + 3] = 255 }
    x.putImageData(im, 0, 0); return c.toDataURL('image/png').slice(22)
  }
  const out = { lit: true, W, H, loose, wrong, jitter: {}, png: {} }
  for (const v of variants) {
    const old = uni[v]?.value; if (v !== 'all') uni[v].value = 0
    const s = new Float32Array(W * H), s2 = new Float32Array(W * H)
    for (let k = 0; k < 16; k++) {
      cam.setViewOffset(W, H, (k % 4) / 4, (k >> 2) / 4, W, H); grab()
      for (let i = 0; i < W * H; i++) if (cls[i] >= 0) { const l = lum(i); s[i] += l; s2[i] += l * l }
    }
    cam.clearViewOffset()
    const sd = s.map((a, i) => Math.sqrt(Math.max(0, s2[i] / 16 - (a / 16) ** 2)))
    out.jitter[v] = table(sd)
    if (v === 'all') {
      was.forEach(o => { o.visible = true }); grab(); was.forEach(o => { o.visible = false })
      out.png.shot = png(i => [px[4 * i], px[4 * i + 1], px[4 * i + 2]])
      out.png.flicker = png(i => { const l = lum(i) * 0.35; return cls[i] < 0 ? [l, l, l] : [Math.min(255, l + sd[i] * 12), l, l] })
    } else uni[v].value = old
  }
  const p0 = cam.position.clone(), dir = cam.getWorldDirection(p0.clone()), h = [], acc = new Float32Array(W * H)
  for (let k = 0; k < 12; k++) {
    cam.position.copy(p0).addScaledVector(dir, 0.02 * k); grab()
    const f = new Float32Array(W * H); for (let i = 0; i < W * H; i++) if (cls[i] >= 0) f[i] = lum(i)
    h.push(f); if (h.length > 3) h.shift()
    if (h.length === 3) for (let i = 0; i < W * H; i++) acc[i] += Math.abs(h[0][i] - 2 * h[1][i] + h[2][i]) / 10
  }
  cam.position.copy(p0); was.forEach(o => { o.visible = true })
  out.motion = table(acc)
  window.__png = out.png; out.png = Object.keys(out.png)   // read one at a time: together they overran the socket
  return out
}

const vite = await startVite(arg('root', new URL('..', import.meta.url).pathname)), CDP = await freePort()
if (!vite) throw new Error('vite never served')
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '2560,1440', extraArgs: ['--disable-audio-output'] })
const client = await connect({ port: CDP, cmdTimeoutMs: 240000 }), ctl = pageCtl(client), { js, tap } = ctl, errors = [], report = { seed: SEED, tag: TAG, views: {} }
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
  await goLive(client, ctl, { port: vite.port, seed: SEED }).catch(e => { if (!/audio clock/.test(e.message)) throw e })
  await skipOpening(ctl)
  // Per loose surface: the stretch most on fill, the one most in a cut, a crest, the mouth of a junction; and one asphalt stretch.
  const spots = await js(`(() => {
    const r = window.__roadSys(), t = window.__terrain(), best = {}
    for (const [k, e] of r._network) {
      const L = e.polyCum.at(-1), f = (s) => r.runFrameAt(s, k, {}), P = (s, lat = 0) => { const p = r.runPointAt(k, s), q = f(s), x = p.x + q.tz * lat, z = p.z - q.tx * lat; const y = r.sampleRoadTopY(x, z); return [x, Number.isFinite(y) ? y : q.gradeY, z] }
      const kind = e.surface ?? 'asphalt'
      if (e.tunnelSpans?.length) continue
      const put = (what, score, s, back = s - 7, at = s, ahead = s + 18, lat = 2.2) => { const n = kind + '-' + what, a = f(s); if (Number.isFinite(score) && !(best[n]?.score >= score)) best[n] = { score, key: k, s, at: P(at, lat), back: P(back, lat), ahead: P(ahead, 0.5), h: Math.atan2(-a.tx, -a.tz) } }
      for (let s = 40; s < L - 70; s += 10) {
        const a = f(s), b = f(s + 50), bend = 1 - (a.tx * b.tx + a.tz * b.tz), y = (d) => f(s + d).gradeY
        if (kind === 'asphalt') { put('plain', -bend * 5 - Math.abs(y(40) - y(0)) / 40, s); continue }
        const over = [15, 40].flatMap(d => [-5, 5].map(l => { const q = P(s + d, l); return y(d) - t.rawHeightWorld(q[0], q[2]) }))
        put('fill', Math.min(4, ...over) - 40 * bend, s); put('cut', -Math.max(-4, ...over) - 40 * bend, s)
        put('crest', 2 * y(20) - y(0) - y(50) - 40 * bend, s)
      }
      if (kind !== 'asphalt' && L > 90) put('mouth', 1, 22, 30, 23, 2, -2)
    }
    return best })()`)
  console.log(`seed ${SEED}`, Object.entries(spots).map(([k, p]) => `${k} ${p.score.toFixed(1)} (${p.key} at ${p.s} m)`).join(' · '))
  await js(`(async () => { window.__SM = (await import('/node_modules/three/build/three.module.js')).ShaderMaterial; window.__measure = ${measure} })()`)
  for (const [n, p] of Object.entries(spots).filter(([k]) => !only || only.split(',').includes(k))) {
    await js(`window.__chase(); window.__seated = false; window.__teleport(${p.back[0]}, ${p.back[2]}, ${p.h}, 0.1).then(() => { window.__seated = true })`)
    if (!await until(() => js('window.__seated'), 60000)) throw new Error('teleport never seated')
    if (!await js('!!window.__vs.parked')) await tap(' ')
    await sleep(9000)
    for (const [hour, when] of n === 'gravel-fill' ? [[13, 'day'], [19.5, 'dusk']] : [[13, 'day']]) {
      await js(`window.sky._playH = ${hour}; window.sky.setTimeOfDay(${hour})`)
      for (const [vn, up, c] of [['chase', 2.9, p.back], ['cockpit', 1.45, p.at]]) {
        const e = [c[0], c[1] + up, c[2]], q = p.ahead, id = `${SEED}-${n}-${when}-${vn}`
        await js(`window.__view(${e.join()}, ${Math.atan2(e[0] - q[0], e[2] - q[2])}, ${Math.atan2(q[1] - e[1], Math.hypot(q[0] - e[0], q[2] - e[2]))})`)
        await sleep(3500)
        let m   // now and then a view comes back all black (cause not found, the camera is right): asked again
        for (let i = 0; i < 4 && !(m?.lit); i++) { if (m) await sleep(2000); m = await js(`window.__measure(${JSON.stringify(vn === 'cockpit' ? VARIANTS : ['all'])})`) }
        for (const k of m.png) {
          let b = ''
          for (let part; (part = await js(`window.__png.${k}.slice(${b.length}, ${b.length + 1e6})`));) b += part
          writeFileSync(`${OUT}/${id}-${k}-${TAG}.png`, Buffer.from(b, 'base64'))
        }
        delete m.png; report.views[id] = m
        console.log(`${id}: loose px ${m.loose}, wrong kind ${m.wrong}${m.lit ? '' : ' BLACK'}`)
        for (const c of Object.keys(m.jitter.all)) console.log(`   ${c.padEnd(22)} ${Object.entries(m.jitter).map(([v, t]) => `${v} ${t[c]?.[1]} (${t[c]?.[2]}%)`).join(' | ')} | moving ${m.motion[c]?.[1]} (${m.motion[c]?.[2]}%)`)
      }
    }
  }
  console.log('DONE')
} catch (e) { console.error(`FAIL: ${e.message}`); process.exitCode = 1 } finally {
  writeFileSync(`${OUT}/report-${SEED}-${TAG}.json`, JSON.stringify(report))
  if (errors.length) console.error(`${errors.length} console error(s), first: ${errors[0]?.slice(0, 600)}`)
  client.close?.(); cleanup(); vite.proc.kill()
}
process.exit(process.exitCode ?? 0)
