// FEAT-241 contact sheet (rainy-day script, not a gate): node test/feat241-sheet.mjs [--out=<dir>]
// Starts its own Vite on this checkout, boots free roam (?nomenu=1&seed=6, test seed) and screenshots the chase view of the
// truck once per factory paint (data/factory-paints.js) -> <out>/<id>.png. Default out: wip/feat-241/ of the main checkout.
// Run it through the Chrome queue: tools/chrome-slot.sh node test/feat241-sheet.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { FACTORY_PAINTS } from '../data/factory-paints.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-241')
const HTTP = +arg('http', 8241), CDP = +arg('cdp', 9241)
mkdirSync(out, { recursive: true })
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1280,720' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=roamer` })
if (!await until(() => js('window.__rsReady === true'), 180000)) { console.error('FAIL: world never ready'); cleanup(); process.exit(1) }
await client.cmd('Page.bringToFront')
await sleep(3000)
// Open roadside above a pond on the menu seed (data/menu-places.js row 1 of branch land/feat-365-paper-menu: -540, 480, compass 195);
// the seed-6 free-roam spawn sits in a tunnel. __teleport heading is radians, positive = west, so compass degrees negate.
await client.cmd('Runtime.evaluate', { awaitPromise: true, expression: `window.__teleport(-540, 480, ${-195 * Math.PI / 180}, 0.5)` }, { timeoutMs: 120000 })
await js('window.sky.setTimeOfDay(13)')
await sleep(6000)   // chunks stream in, the truck settles on its springs, the chase camera swings round
// Hide every page element that is not the canvas or one of its ancestors (HUD, gauges, debug text, lil-gui, stats).
await js(`(() => {
  const keep = new Set(); for (let e = window.__renderer().domElement; e; e = e.parentElement) keep.add(e)
  for (const e of keep) for (const c of e.parentElement ? e.parentElement.children : []) if (!keep.has(c)) c.style.setProperty('display', 'none', 'important')
  const st = document.createElement('style'); st.textContent = '#teleport-btn { display: none !important }'; document.head.appendChild(st)   // the freecam's "Teleport here (T)" button
})()`)
// Mean luminance (0..255) of a base64 PNG, read back through a canvas, so a dark scene can never pass silently.
const lumOf = async b64 => (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
  const im = new Image(); im.src = 'data:image/png;base64,${b64}'; await im.decode()
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height
  const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data
  let s = 0; for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
  return s / (d.length / 4)
})()` }, { timeoutMs: 60000 })).result.result.value
// Front three-quarter view, body about half the frame: the chase camera looks along the truck's heading, so read that,
// then park the freecam 6 m ahead and 3.5 m to the side of the truck, 1.6 m up, looking at the body.
const frame = `(() => {
  const c = window.__car(), d = new (window.__cam().position.constructor)()
  window.__cam().getWorldDirection(d)
  const h = Math.hypot(d.x, d.z), fx = d.x / h, fz = d.z / h, sx = -fz, sz = fx   // forward, and its right-hand side
  const ox = c.x + fx * 6 + sx * 3.5, oz = c.z + fz * 6 + sz * 3.5, oy = c.y + 1.6
  const dx = c.x - ox, dy = (c.y + 0.3) - oy, dz = c.z - oz
  window.__view(ox, oy, oz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)))
})()`
await js(frame)
await js('window.sky.setTimeOfDay(13)'); await sleep(1500)
{ // lit-scene assertion: a 1 pm open-air frame is bright (a tunnel or a night frame measured ~20-40)
  const probe = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 })
  const lum = await lumOf(probe.result.data)
  console.log(`mean luminance ${lum.toFixed(1)} / 255`)
  if (!(lum >= 70)) { console.error(`FAIL: scene is dark (mean luminance ${lum.toFixed(1)} < 70): tunnel, night, or the sky hour was overridden`); cleanup(); process.exit(1) }
}
const shots = []
for (const p of FACTORY_PAINTS) {
  await js(`window.__bodyColor(${JSON.stringify(p.hex)}); window.sky.setTimeOfDay(13)`)   // ~1 pm, set again each shot in case the clock pushed
  await sleep(1500)
  const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 })
  writeFileSync(join(out, `${p.id}.png`), Buffer.from(s.result.data, 'base64'))
  shots.push(s.result.data)
  console.log(`${p.id} ${p.name} (${p.code}) ${p.hex}`)
}
// sheet.png: the seven shots as centre-cropped tiles side by side, labelled name / code / hex, drawn in the page's own canvas.
const sheetR = await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
  const shots = ${JSON.stringify(shots)}, paints = ${JSON.stringify(FACTORY_PAINTS)}
  const TW = 400, TH = 450, LH = 64
  const cv = document.createElement('canvas'); cv.width = TW * paints.length; cv.height = TH + LH
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height)
  for (let i = 0; i < paints.length; i++) {
    const im = new Image(); im.src = 'data:image/png;base64,' + shots[i]; await im.decode()
    const sh = im.height, sw = Math.round(sh * TW / TH), sx = Math.round((im.width - sw) / 2)
    g.drawImage(im, sx, 0, sw, sh, i * TW, 0, TW, TH)
    g.fillStyle = '#000'; g.font = '16px monospace'; g.textBaseline = 'top'
    g.fillText(paints[i].name, i * TW + 8, TH + 6); g.fillText(paints[i].code + '  ' + paints[i].hex, i * TW + 8, TH + 28)
    g.fillStyle = paints[i].hex; g.fillRect(i * TW + 8, TH + 48, 60, 10)
  }
  return cv.toDataURL('image/png').split(',')[1]
})()` }, { timeoutMs: 60000 })
const sheet = sheetR.result
if (sheet.exceptionDetails) { console.error('FAIL sheet: ' + (sheet.exceptionDetails.exception?.description || sheet.exceptionDetails.text)); cleanup(); process.exit(1) }
writeFileSync(join(out, 'sheet.png'), Buffer.from(sheet.result.value, 'base64'))
console.log('sheet.png written')
cleanup(); vite.kill(); process.exit(0)
