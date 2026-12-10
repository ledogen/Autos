// BUG-315 look (rainy-day script, not a gate): per set-back SETTING (an earthwork cap, a driveway grade, a longer set-back),
// the worst cut and the worst fill it adds to the world, for the owner to pick from pictures (DEC-672). Reads the picks
// test/bug315-setback-census.mjs wrote (--json).
//   tools/chrome-slot.sh node test/bug315-shots.mjs [--census=<census.json>] [--out=<dir>] [--port=<vite port>] [--only=<setting>]
// Starts its own Vite on --port (this checkout) unless one already answers there. Per (setting, seed) it boots a story run
// on the seed with the setting's knobs in the live params (RANGER_PARAMS, what the debug panel's sliders write) BEFORE the
// run's POIs build, then frames each pick twice: ROAD, from the far edge of the road at eye height; HIGH, 20 m along the
// road and 9 m over the pad. Files: <out>/<setting>/<cut|fill>-<seed>-<road|high>.png, plus shots.json.
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const CENSUS = arg('census', '/Users/ledogen/CodeShit/CarGame/wip/bug-315/census2.json')
const OUT = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/bug-315/shots'), PORT = +arg('port', 8315), CDP = +arg('cdp', 9315)
const { shots } = JSON.parse(readFileSync(CENSUS, 'utf8'))
const only = arg('only', null)
const todo = shots.filter(s => !only || s.set === only)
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
const report = []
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
    for (let n = 0; n < 30 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); n++) await key()
    await js(`(() => { const s = document.createElement('style'); s.textContent = '#hud,#cluster,#teleport-btn,#run-hud,#minimap,#dialogue-panel{display:none!important}'; document.head.appendChild(s) })()`)
    for (const p of picks) {
      const q = await js(`(() => { const q = window.__poi().list().find(q => Math.hypot(q.x - ${p.x}, q.z - ${p.z}) < 3); if (!q) return null
        return { type: q.type, x: q.x, z: q.z, y: q.y, tx: q.tx, tz: q.tz, nx: q.nx, nz: q.nz, roadX: q.roadX, roadZ: q.roadZ, setback: q.setback, drive: !!q.drive } })()`)
      const name = `${p.what}-${seed}`
      if (!q) { console.log(`${dir}/${name}: NO POI at ${p.x},${p.z} (${set})`); report.push({ ...p, found: false }); continue }
      await js(`window.__teleport(${q.roadX + q.tx * 45}, ${q.roadZ + q.tz * 45}, 0)`)   // the truck 45 m along the road, out of frame
      await sleep(10000)   // ring fill + model loads
      const gy = (x, z) => js(`window.__terrain().analyticHeight(${x}, ${z})`)
      const ex = q.roadX - q.nx * 5, ez = q.roadZ - q.nz * 5, ey = (await gy(ex, ez)) + 1.6
      const hx = q.roadX - q.nx * 6 + q.tx * 20, hz = q.roadZ - q.nz * 6 + q.tz * 20, hy = q.y + 9
      for (const [view, x, y, z] of [['road', ex, ey, ez], ['high', hx, hy, hz]]) {
        const dx = q.x - x, dz = q.z - z
        await js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-dx, -dz)}, ${Math.atan2(q.y - y, Math.hypot(dx, dz))})`)
        await sleep(3000)
        const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
        writeFileSync(`${dir}/${name}-${view}.png`, Buffer.from(shot.result.data, 'base64'))
      }
      report.push({ ...p, found: true, setback: q.setback, drive: q.drive })
      console.log(`${dir}/${name}: ${p.what} ${(p.what === 'cut' ? p.cutUp : p.fillDn).toFixed(2)} m, ${q.type}, setback ${q.setback}, driveway ${q.drive}`)
    }
  }
} finally {
  writeFileSync(`${OUT}/shots.json`, JSON.stringify(report, null, 1))
  client.close(); cleanup?.()
  if (vite) process.kill(-vite.pid)
}
process.exit(0)
