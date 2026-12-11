// BUG-315 look (rainy-day script, not a gate): the picks test/bug315-setback-census.mjs wrote (--json): since DEC-673 the
// set 'jank', the 8 worst set-back pads by its combined score (bank, ground over the roofline, driveway grade and tilt, a
// bend, the pad's angle), each captioned with its numbers. Older census files carry per-SETTING picks (cut / fill).
//   tools/chrome-slot.sh node test/bug315-shots.mjs [--census=<census.json>] [--out=<dir>] [--port=<vite port>] [--only=<set>] [--seed=<s>]
//   (BUG-320, one site: --only=jank --seed=3743571790 --out=/Users/ledogen/CodeShit/CarGame/wip/bug-320/shots)
// Starts its own Vite on --port (this checkout) unless one already answers there. Per (setting, seed) it boots a story run
// on the seed with the setting's knobs in the live params (RANGER_PARAMS, what the debug panel's sliders write) BEFORE the
// run's POIs build, skips the tutorial card, holds the clock at 13:00, hides every DOM overlay and the POI halos, and frames
// each pick twice: ROAD, a driver's eye 25 m back along the road in the pad's lane; HIGH, 35 deg down from the road side at
// 40 deg off square, near enough that the pad is a third of the frame. Files: <out>/<setting>/<cut|fill>-<seed>-<road|high>.png,
// a contact sheet <out>/<setting>.png (two per row, captioned), and shots.json.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const CENSUS = arg('census', '/Users/ledogen/CodeShit/CarGame/wip/bug-315/census3.json')
const OUT = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/bug-315/shots'), PORT = +arg('port', 8315), CDP = +arg('cdp', 9315)
const { shots } = JSON.parse(readFileSync(CENSUS, 'utf8'))
const only = arg('only', null)
const seedOnly = arg('seed', null)
const todo = shots.filter(s => (!only || s.set === only) && (!seedOnly || s.seed === seedOnly))
const slug = name => name.replace(/[^0-9a-z.]+/gi, '-').replace(/-+$/, '')
mkdirSync(OUT, { recursive: true })
const until = async (fn, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn().catch(() => null); if (v) return v; await sleep(every) } return null }

const base = `http://localhost:${PORT}`
let vite = null
if (!await fetch(base).then(r => r.ok).catch(() => false)) {
  vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true })
  if (!await until(() => fetch(base).then(r => r.ok), 60000, 500)) throw new Error('vite never came up on ' + PORT)
}
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
await client.cmd('Runtime.enable')
await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400)); return m.result?.result?.value }
const key = async () => { for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(300) }
const report = [], sheets = new Map()
// every DOM overlay off (the canvas and its ancestors stay), and the POI halos / quest beam (the alpha-mapped curtains)
const HIDE = `(() => {
  const keep = window.__renderer().domElement
  for (let n = keep; n && n !== document.body; n = n.parentElement)
    for (const s of n.parentElement.children) if (s !== n) s.style.setProperty('display', 'none', 'important')
  window.__props()._scene.traverse(o => { const m = o.material; if (o.isMesh && m && !Array.isArray(m) && m.transparent && m.alphaMap && m.depthWrite === false) m.visible = false })
  window.__day()._hour = 13; window.sky.setTimeOfDay(13)
})()`
const vis = id => `(e => !!e && getComputedStyle(e).display !== 'none')(document.getElementById('${id}'))`
try {
  const groups = new Map()
  for (const s of todo) { const k = `${s.set}|${s.seed}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s) }
  for (const picks of groups.values()) {
    const { set, seed, params } = picks[0]
    const dir = `${OUT}/${slug(set)}`
    mkdirSync(dir, { recursive: true })
    await client.cmd('Page.navigate', { url: `${base}/index.html` })
    if (!await until(() => js('!!document.getElementById("pm-story") && window.__rsReady === true'), 120000)) throw new Error('menu never came up')
    // the knobs go into the live params object the POI system reads (main.js getParams: () => RANGER_PARAMS); a fresh page
    // per group, so one setting never leaks into the next
    await js(`Object.assign(window.__poi()._d.getParams(), ${JSON.stringify(params)})`)
    await js('document.getElementById("pm-story").click()')
    await js(`document.getElementById("su-seed").value = "${seed}"; document.getElementById("su-start").click()`)
    const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
    if (!await until(() => js(live), 240000)) throw new Error(`story never went live on seed ${seed}`)
    // FEAT-383: the driveway edge band is a shader uniform built at boot, so a knob for it is written to the uniform too
    if (params.driveEdgeBand != null) await js(`window.__terrain().driveEdge.value.x = ${+params.driveEdgeBand}`)
    // the tutorial card: skip (the first click arms "are you sure", the second skips), then the dialogue lines that follow
    for (let n = 0, quiet = 0; n < 120 && quiet < 8; n++) {
      if (await js(vis('tut-card'))) { await js('document.getElementById("tc-skip").click()'); quiet = 0; await sleep(400) }
      else if (await js(vis('dialogue-panel'))) { await key(); quiet = 0 }
      else { quiet++; await sleep(500) }
    }
    for (const p of picks) {
      const q = await js(`(() => { const q = window.__poi().list().find(q => Math.hypot(q.x - ${p.x}, q.z - ${p.z}) < 3); if (!q) return null
        return { type: q.type, x: q.x, z: q.z, y: q.y, tx: q.tx, tz: q.tz, nx: q.nx, nz: q.nz, roadX: q.roadX, roadZ: q.roadZ,
                 halfLen: q.halfLen, halfWid: q.halfWid, setback: q.setback, drive: !!q.drive } })()`)
      const name = `${p.what}-${seed}`, cap = p.cap ?? `${p.what} ${(p.what === 'cut' ? p.cutUp : p.fillDn).toFixed(2)} m`
      if (!q) { console.log(`${dir}/${name}: NO POI at ${p.x},${p.z} (${set})`); report.push({ ...p, found: false }); continue }
      await js(`window.__teleport(${q.roadX - q.tx * 70}, ${q.roadZ - q.tz * 70}, 0)`)   // the truck 70 m back along the road, behind both cameras
      await js(HIDE)
      await sleep(10000)   // ring fill + model loads
      const gy = (x, z) => js(`window.__terrain().analyticHeight(${x}, ${z})`)
      // ROAD: the pad's lane, 25 m back, eye 1.3 m over the asphalt, looking at the pad's middle
      const ex = q.roadX + q.nx * 2.5 - q.tx * 25, ez = q.roadZ + q.nz * 2.5 - q.tz * 25, ey = (await gy(ex, ez)) + 1.3
      // HIGH: aimed between the pad and the road's centreline, 35 deg down, from the road side 40 deg off square (toward the
      // truck's end); the distance puts the pad's length at a third of the frame's width
      const { fov, aspect } = await js('(c => ({ fov: c.fov, aspect: c.aspect }))(window.__cam())')
      const hHalf = Math.atan(Math.tan(fov * Math.PI / 360) * aspect)
      const d = 3 * 2 * Math.max(q.halfLen, q.halfWid) / (2 * Math.tan(hHalf))
      const Tx = (q.x + q.roadX) / 2, Tz = (q.z + q.roadZ) / 2, Ty = (q.y + (await gy(q.roadX, q.roadZ))) / 2
      const az = 40 * Math.PI / 180, el = 35 * Math.PI / 180
      const hx = -q.nx * Math.cos(az) - q.tx * Math.sin(az), hz = -q.nz * Math.cos(az) - q.tz * Math.sin(az)
      const cx = Tx + hx * d * Math.cos(el), cz = Tz + hz * d * Math.cos(el), cy = Ty + d * Math.sin(el)
      const shots = []
      for (const [view, x, y, z, tx, ty, tz] of [['road', ex, ey, ez, q.x, q.y + 1, q.z], ['high', cx, cy, cz, Tx, Ty, Tz]]) {
        const dx = tx - x, dz = tz - z
        await js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-dx, -dz)}, ${Math.atan2(ty - y, Math.hypot(dx, dz))})`)
        await js(HIDE)
        await sleep(3000)
        const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
        writeFileSync(`${dir}/${name}-${view}.png`, Buffer.from(shot.result.data, 'base64'))
        shots.push({ b64: shot.result.data, cap: `${cap} · ${q.type} · seed ${seed} · ${view}` })
      }
      if (!sheets.has(set)) sheets.set(set, [])
      sheets.get(set).push(...shots)
      report.push({ ...p, found: true, setback: q.setback, drive: q.drive })
      console.log(`${dir}/${name}: ${cap}, ${q.type}, setback ${q.setback}, driveway ${q.drive}`)
    }
  }
  // the contact sheets: two per row at half size under a caption bar (the setting), each image captioned (its numbers, type, seed, view)
  for (const [set, imgs] of sheets) {
    const png = await js(`(async () => {
      const imgs = ${JSON.stringify(imgs)}, W = 800, H = 450, BAR = 44
      const c = document.createElement('canvas'); c.width = 2 * W; c.height = Math.ceil(imgs.length / 2) * H + BAR
      const g = c.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height)
      g.fillStyle = '#eee'; g.font = '22px monospace'; g.fillText(${JSON.stringify(`BUG-315 · ${set} · ${JSON.stringify(todo.find(s => s.set === set)?.params ?? {})}`)}, 14, 30)
      for (const [i, im] of imgs.entries()) {
        const el = new Image(); el.src = 'data:image/png;base64,' + im.b64; await el.decode()
        const x = (i % 2) * W, y = BAR + Math.floor(i / 2) * H
        g.drawImage(el, x, y, W, H)
        g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y + H - 30, W, 30)
        g.fillStyle = '#fff'; g.font = '14px monospace'; g.fillText(im.cap, x + 10, y + H - 10)
      }
      return c.toDataURL('image/png').split(',')[1]
    })()`)
    writeFileSync(`${OUT}/${slug(set)}.png`, Buffer.from(png, 'base64'))
    console.log(`sheet ${OUT}/${slug(set)}.png`)
  }
} finally {
  writeFileSync(`${OUT}/shots.json`, JSON.stringify(report, null, 1))
  client.close(); cleanup?.()
  if (vite) process.kill(-vite.pid)
}
process.exit(0)
