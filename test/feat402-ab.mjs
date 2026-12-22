// test/feat402-ab.mjs — FEAT-402 / DEC-808 BROWSER A/B (not a gate; the orchestrator runs it, DEC-630): does the sky-fill
// probe (brick 1) visibly change the frame, what does it cost, and does the contact shadow now darken the ground under the truck?
//
// FILL (default): one build, the probe toggled live. OFF = the probe's coefficients 2..8 zeroed before every render: what
// is left (c0 + c1, fitSkyProbe's base) is EXACTLY the old HemisphereLight, so OFF is main's fill on every material, the
// billboards (they share the array) and the clouds. ON = refit (setTimeOfDay). Per seed × view × hour: OFF, ON, OFF again;
// OFF↔OFF is the noise floor (wind, water, clouds), OFF↔ON the probe. Views: a house (nearest building POI, 22 m off,
// 6 m up), a rock face (steepest ground within 150 m of the spawn, 35 m downhill of it), the truck (7 m back), a vista
// (30 m back, 45 m up: the billboards). Reports per image mean |Δ| (0..255, all pixels, RGB mean) and the share of
// pixels with a channel moved > 4/255; writes off/on PNGs and a ×16 |Δ| heat map (white = moved).
// CONTACT (same run): the contact shadow off / on / off at the spawn from the low side view and a 3.5 m-up view; inside
// the quad's full-opacity core (its inner 45 %, projected) the median on/off ratio of screen value (expect 1 − 0.55 =
// 0.45 where nothing sits between) and mean darkening, and the share of pixels moved > 4 OUTSIDE the whole quad.
// COST (--cost --b=<checkout without the probe, e.g. ~/CodeShit/CarGame = main>): GPU active cycles (busy % × MHz,
// test/lib/ioreport.py; never ms or watts) of this build vs B at the house / truck / vista views, alternated A B per
// rep. Toggling OFF in one build changes no shader (same program), so its cost is by construction the same: the
// shader cost is LightProbe vs HemisphereLight, i.e. this build vs main. Wants a quiet machine.
//
//   node test/feat402-ab.mjs [--seeds=a,b,c (default 3 random)] [--hours=12,17,19]
//   node test/feat402-ab.mjs --cost --b=~/CodeShit/CarGame [--seeds=…] [--reps=2] [--hold=8]
// Output: ~/CodeShit/CarGame/wip/feat-402/ab/ (results.json + PNGs), summary on stdout.
import { homedir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { inflateSync, deflateSync, crc32 } from 'node:zlib'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT = join(homedir(), 'CodeShit/CarGame/wip/feat-402/ab')
const COST = process.argv.includes('--cost'), B = arg('b', '') && resolve(arg('b').replace(/^~/, homedir()))
const SEEDS = arg('seeds', '') ? arg('seeds').split(',') : [0, 1, 2].map(() => String(Math.floor(Math.random() * 2 ** 32)))
const HOURS = arg('hours', '12,17,19').split(',').map(Number), REPS = +arg('reps', 2), HOLD = +arg('hold', 8)
if (COST && !B) { console.error('--cost needs --b=<checkout without the probe>'); process.exit(1) }
mkdirSync(OUT, { recursive: true })

// ── PNG in / out (Chrome's screenshots: 8-bit RGB or RGBA, not interlaced) ─────────────────────────────────────────
function decodePng (buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = []
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len)
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12]) throw new Error('PNG: 8-bit, non-interlaced only') }
    if (type === 'IDAT') idat.push(d)
    p += 12 + len }
  const bpp = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), s = w * bpp, out = new Uint8Array(w * h * 3), cur = new Uint8Array(s), prev = new Uint8Array(s)
  for (let y = 0; y < h; y++) { const f = raw[y * (s + 1)], row = raw.subarray(y * (s + 1) + 1, (y + 1) * (s + 1))
    for (let i = 0; i < s; i++) { const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c)
      cur[i] = row[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f] }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) out[(y * w + x) * 3 + k] = cur[x * bpp + k]
    prev.set(cur) }
  return { w, h, px: out }
}
function writeGreyPng (path, w, h, g) {
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'ascii'); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) raw.set(g.subarray(y * w, (y + 1) * w), y * (w + 1) + 1)
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}
/** mean |Δ| over all pixels (RGB mean, 0..255) and the share with a channel moved > 4; `heat` = ×16 |Δ| grey map. */
function diff (A, Bm, heat) {
  const n = A.w * A.h, g = heat ? new Uint8Array(n) : null; let sum = 0, moved = 0
  for (let i = 0; i < n; i++) { let m = 0, s = 0
    for (let k = 0; k < 3; k++) { const d = Math.abs(A.px[i * 3 + k] - Bm.px[i * 3 + k]); s += d; if (d > m) m = d }
    sum += s / 3; if (m > 4) moved++; if (g) g[i] = Math.min(255, m * 16) }
  if (heat) writeGreyPng(heat, A.w, A.h, g)
  return { meanAbs: +(sum / n).toFixed(3), movedPct: +(moved / n * 100).toFixed(2) }
}
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++)
  if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c }

// ── the page ────────────────────────────────────────────────────────────────────────────────────────────────────────
const pw = []
if (COST) { const io = spawn('python3', ['-I', `${ROOT}/test/lib/ioreport.py`, '0.5']); process.on('exit', () => io.kill())
  io.stdout.on('data', b => { for (const l of String(b).trim().split('\n')) try { pw.push(JSON.parse(l)) } catch {} }) }
const gpu = async ms => { const t0 = Date.now(); await sleep(ms); const a = pw.filter(p => p.t > t0)
  return Math.round(a.reduce((s, p) => s + (p.gpuBusy ?? 0) / 100 * (p.gpuMHz ?? 0), 0) / Math.max(1, a.length)) }
const [HTTP, HTTP_B, CDP] = [await freePort(), await freePort(), await freePort()]
await startVite(ROOT, HTTP, 20000)
if (COST) await startVite(B, HTTP_B, 20000)
launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })   // the owner's 2090×1226 canvas
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  const x = m.result?.exceptionDetails
  if (x) throw new Error(`${x.exception?.description ?? x.text} — in: ${e.slice(0, 120)}`)
  return m.result?.result?.value }
const shot = async () => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }); return Buffer.from(s.result?.data ?? s.data, 'base64') }
const settle = async () => { let last = -1, still = 0; for (let i = 0; i < 40 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === last ? still + 1 : 0; last = c; await sleep(1000) } }
const look = (x, y, z, tx, ty, tz) => js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-(tx - x), -(tz - z))}, ${Math.atan2(ty - y, Math.hypot(tx - x, tz - z))})`)
const hour = h => js(`(() => { window.sky._playH = ${h}; window.sky.setTimeOfDay(${h}) })()`)
const hud = hide => js(`(() => { const c = document.querySelector('canvas'); for (const el of document.body.querySelectorAll('*'))
  if (el !== c && !el.contains(c)) el.style.visibility = ${hide} ? 'hidden' : '' })()`)

async function boot (port, seed) {
  await client.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?nomenu=1&prof=1&seed=${seed}` })
  if (!await until(() => js(`window.__rsReady === true && !!window.__vs && !!window.sky`), 120000, 1000)) throw new Error(`seed ${seed}: the world never got ready`)
  await sleep(6000)   // the truck settles on its springs
  // OFF: zero c2..c8 before every render (a refit between frames is undone before it is drawn); ON: refit at the hour.
  await js(`(() => { const sc = window.sky.scene; window.__fillOff = false
    sc.onBeforeRender = () => { if (window.__fillOff && window.sky.ambient.sh) { const c = window.sky.ambient.sh.coefficients; for (let i = 2; i < 9; i++) c[i].set(0, 0, 0) } } })()`)
  const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
  // A house: the nearest building POI to the spawn; the camera on its road side.
  const house = await js(`(() => { const T = new Set(['residence', 'momsHouse', 'larrysHouse', 'farm', 'generalStore', 'autoShop', 'gasStation', 'office', 'school', 'doctor', 'tackleShop', 'foodVendor', 'firewoodYard'])
    const L = window.__poi().list().filter(q => T.has(q.type) && !q.hidden && q.roadX !== undefined)
    L.sort((a, b) => Math.hypot(a.x - ${sp.x}, a.z - ${sp.z}) - Math.hypot(b.x - ${sp.x}, b.z - ${sp.z}))
    const q = L[0]; return q && { type: q.type, x: q.x, z: q.z, rx: q.roadX, rz: q.roadZ } })()`)
  // A rock face: the steepest analytic ground within 150 m of the spawn (6 m grid), the camera 35 m downhill of it.
  const rock = await js(`(() => { let best = null; const H = window.terrain
    for (let i = -25; i <= 25; i++) for (let j = -25; j <= 25; j++) { const x = ${sp.x} + i * 6, z = ${sp.z} + j * 6
      const gx = (H(x + 1, z) - H(x - 1, z)) / 2, gz = (H(x, z + 1) - H(x, z - 1)) / 2, s = Math.hypot(gx, gz)
      if (!best || s > best.s) best = { x, z, s, gx, gz } }
    const L = Math.hypot(best.gx, best.gz) || 1, cx = best.x - best.gx / L * 35, cz = best.z - best.gz / L * 35
    return { ...best, y: H(best.x, best.z), cx, cz, cy: H(cx, cz) + 4, deg: Math.atan(best.s) * 180 / Math.PI } })()`)
  return { sp, house, rock }
}

if (COST) {
  const rows = []
  for (let rep = 0; rep < REPS; rep++) for (const seed of SEEDS) for (const [build, port] of [['A', HTTP], ['B', HTTP_B]]) {
    const { sp, house } = await boot(port, seed)
    await hour(17); await sleep(2000)
    const views = [['truck', () => js(`window.__view(${sp.x + Math.sin(sp.h) * 7}, ${sp.y + 2.6}, ${sp.z + Math.cos(sp.h) * 7}, ${sp.h}, -0.18)`)],
      ['vista', () => js(`window.__view(${sp.x + Math.sin(sp.h) * 30}, ${sp.y + 45}, ${sp.z + Math.cos(sp.h) * 30}, ${sp.h}, -0.45)`)]]
    for (const [vn, place] of views) {
      await place(); await settle()
      const mcyc = await gpu(HOLD * 1000)
      rows.push({ seed, view: vn, build, rep: rep + 1, mcyc })
      console.log(`${seed} ${vn.padEnd(5)} ${build} r${rep + 1}: GPU ${mcyc} Mcyc/s`)
    }
  }
  writeFileSync(`${OUT}/cost.json`, JSON.stringify(rows, null, 1))
  const mean = a => a.reduce((s, r) => s + r.mcyc, 0) / Math.max(1, a.length)
  for (const vn of ['truck', 'vista']) { const a = mean(rows.filter(r => r.view === vn && r.build === 'A')), b = mean(rows.filter(r => r.view === vn && r.build === 'B'))
    console.log(`${vn.padEnd(5)}: A (probe) ${a.toFixed(0)} Mcyc/s · B ${b.toFixed(0)} Mcyc/s · ${((a / b - 1) * 100).toFixed(1)} %`) }
  client.close(); process.exit(0)
}

const rows = []
for (const seed of SEEDS) {
  const { sp, house, rock } = await boot(HTTP, seed)
  console.log(`seed ${seed}: house ${house ? `${house.type} ${Math.hypot(house.x - sp.x, house.z - sp.z).toFixed(0)} m off` : 'none'} · rock face ${rock.deg.toFixed(0)}° at ${Math.hypot(rock.x - sp.x, rock.z - sp.z).toFixed(0)} m`)
  await hud(true)
  const views = [
    ['truck', async () => js(`window.__view(${sp.x + Math.sin(sp.h) * 7}, ${sp.y + 2.6}, ${sp.z + Math.cos(sp.h) * 7}, ${sp.h}, -0.18)`)],
    ['vista', async () => js(`window.__view(${sp.x + Math.sin(sp.h) * 30}, ${sp.y + 45}, ${sp.z + Math.cos(sp.h) * 30}, ${sp.h}, -0.45)`)],
    ['rock', async () => look(rock.cx, rock.cy, rock.cz, rock.x, rock.y + 2, rock.z)],
  ]
  if (house) views.push(['house', async () => { const dx = house.rx - house.x, dz = house.rz - house.z, L = Math.hypot(dx, dz) || 1, cx = house.x + dx / L * 22, cz = house.z + dz / L * 22
    return look(cx, await js(`window.terrain(${cx}, ${cz})`) + 6, cz, house.x, await js(`window.terrain(${house.x}, ${house.z})`) + 2, house.z) }])
  for (const h of HOURS) {
    for (const [vn, place] of views) {
      if (vn === 'house') { await js(`window.__teleport(${house.rx}, ${house.rz}, 0)`); await sleep(1500) }   // the truck there, so the place streams
      await hour(h); await place(); await settle(); await sleep(2500)   // exposure eases after the hour push
      const take = async off => { await js(`window.__fillOff = ${off}`); if (!off) await hour(h); await sleep(800); return shot() }
      const [o1, on, o2] = [await take(true), await take(false), await take(true)]
      const tag = `${seed}-${vn}-${h}`
      writeFileSync(`${OUT}/fill-${tag}-off.png`, o1); writeFileSync(`${OUT}/fill-${tag}-on.png`, on)
      const [A, Bon, A2] = [o1, on, o2].map(decodePng)
      const r = { kind: 'fill', seed, view: vn, hour: h, probe: diff(A, Bon, `${OUT}/fill-${tag}-heat.png`), noise: diff(A, A2) }
      rows.push(r)
      console.log(`  fill ${vn.padEnd(5)} ${String(h).padStart(2)} h: probe mean |Δ| ${r.probe.meanAbs} · ${r.probe.movedPct} % px > 4 | noise ${r.noise.meanAbs} · ${r.noise.movedPct} %`)
    }
    if (views.some(v => v[0] === 'house')) { await js(`window.__teleport(${sp.x}, ${sp.z}, ${sp.h})`); await sleep(4000) }
    // The contact shadow at the spawn: low side view on the sun's side, and 3.5 m up.
    const csSp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
    const sunYaw = await js(`Math.atan2(window.sky.sunDirection.x, window.sky.sunDirection.z)`)
    const side = [csSp.h + Math.PI / 2, csSp.h - Math.PI / 2].sort((a, b) => Math.cos(b - sunYaw) - Math.cos(a - sunYaw))[0]
    await hour(h)
    for (const [vn, dist, up, pitch] of [['low', 5, -0.3, -0.04], ['high', 6, 3.5, -0.5]]) {
      await js(`window.__view(${csSp.x + Math.sin(side) * dist}, ${csSp.y + up}, ${csSp.z + Math.cos(side) * dist}, ${side}, ${pitch})`); await sleep(2500)
      const take = async on => { await js(`window.sky.scene.getObjectByName('contact-shadow').userData.params.enabled = ${on}`); await sleep(1200); return shot() }
      const [o1, on, o2] = [await take(false), await take(true), await take(false)]
      const tag = `${seed}-${vn}-${h}`
      writeFileSync(`${OUT}/contact-${tag}-off.png`, o1); writeFileSync(`${OUT}/contact-${tag}-on.png`, on)
      const [A, Bon, A2] = [o1, on, o2].map(decodePng)
      // The quad's corners (whole, and its full-opacity core) on screen, in screenshot pixels.
      const poly = await js(`(() => { const m = window.sky.scene.getObjectByName('contact-shadow'), cam = window.__cam(), V = m.position.constructor
        const pr = k => [[-k, -k], [k, -k], [k, k], [-k, k]].map(([a, b]) => { const v = new V(a, 0, b).applyMatrix4(m.matrix).project(cam)
          return [(v.x + 1) / 2 * ${A.w}, (1 - v.y) / 2 * ${A.h}] })
        return { all: pr(0.5), core: pr(0.225), opacity: m.material.opacity } })()`)
      const ratios = []; let dark = 0, nCore = 0, outMoved = 0, nOut = 0
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * 3
        const vo = (A.px[i] + A.px[i + 1] + A.px[i + 2]) / 3, vn2 = (Bon.px[i] + Bon.px[i + 1] + Bon.px[i + 2]) / 3
        if (inPoly(x, y, poly.core)) { nCore++; dark += vo - vn2; if (vo > 10) ratios.push(vn2 / vo) }
        else if (!inPoly(x, y, poly.all)) { nOut++; if (Math.max(Math.abs(A.px[i] - Bon.px[i]), Math.abs(A.px[i + 1] - Bon.px[i + 1]), Math.abs(A.px[i + 2] - Bon.px[i + 2])) > 4) outMoved++ } }
      ratios.sort((a, b) => a - b)
      const r = { kind: 'contact', seed, view: vn, hour: h, opacity: +poly.opacity.toFixed(3), corePx: nCore,
        coreRatioMedian: ratios.length ? +ratios[ratios.length >> 1].toFixed(3) : null, coreDarkMean: nCore ? +(dark / nCore).toFixed(1) : null,
        outsideMovedPct: +(outMoved / Math.max(1, nOut) * 100).toFixed(3), whole: diff(A, Bon, `${OUT}/contact-${tag}-heat.png`), noise: diff(A, A2) }
      rows.push(r)
      console.log(`  contact ${vn.padEnd(4)} ${String(h).padStart(2)} h: opacity ${r.opacity} · core ${nCore} px, on/off ${r.coreRatioMedian} (expect ${(1 - r.opacity).toFixed(2)} where the ground shows), darkening ${r.coreDarkMean}/255 · outside the quad ${r.outsideMovedPct} % px > 4 (noise ${r.noise.movedPct} %)`)
    }
  }
  await hud(false)
}
writeFileSync(`${OUT}/results.json`, JSON.stringify({ seeds: SEEDS, rows }, null, 1))
const F = rows.filter(r => r.kind === 'fill'), avg = (a, f) => a.reduce((s, r) => s + f(r), 0) / Math.max(1, a.length)
console.log(`\nFILL summary (${F.length} images; probe vs its own noise floor)`)
for (const v of ['truck', 'vista', 'rock', 'house']) for (const h of HOURS) { const a = F.filter(r => r.view === v && r.hour === h); if (!a.length) continue
  console.log(`  ${v.padEnd(5)} ${String(h).padStart(2)} h: mean |Δ| ${avg(a, r => r.probe.meanAbs).toFixed(2)} (noise ${avg(a, r => r.noise.meanAbs).toFixed(2)}) · px > 4: ${avg(a, r => r.probe.movedPct).toFixed(1)} % (noise ${avg(a, r => r.noise.movedPct).toFixed(1)} %)`) }
console.log(`→ ${OUT}`)
client.close(); process.exit(0)
