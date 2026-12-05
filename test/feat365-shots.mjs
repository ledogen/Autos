// FEAT-365 picture driver (rainy-day script, not a gate): node test/feat365-shots.mjs [--out=<dir>] [--http=<port>] [--cdp=<port>]
// Starts its own Vite on this checkout. For each candidate menu place (data/menu-places.js, ?menuplace=<row>; NO ?seed=, which would
// keep the link's world instead of the menu world, DEC-483) at 1600x900 it waits for the menu WORLD to show (window.__menuWorldShown,
// DEC-637: the real world at the pinned seed, truck at the place, fixed camera) and takes the main page, the new-game page (mode
// scenarios) and the settings page; row 0 also at 1280x720 with UI size 140 %. Then free roam (?seed=6&nomenu=1): a driving picture
// with the HUD (W held ~3 s), and the pause card (Esc).
// Every visit reads the COMPUTED styles of every VISIBLE element (and its ::before/::after) in the page, minus developer chrome (#hud,
// #dmg-hud, lil-gui, stats.js), and fails loudly on any colour of the retired dark "System/Autos" set (DEC-637: everything is paper).
// Default out: wip/feat-365/ of the main checkout.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { MENU_PLACES } from '../data/menu-places.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/feat-365')
const HTTP = +arg('http', 8365), CDP = +arg('cdp', 9365)
mkdirSync(out, { recursive: true })

const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }

step(`vite on :${HTTP}`)
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 20000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); step(`  wrote ${name}`) }
const key = async (k, vk, type) => { for (const t of type ? [type] : ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type: t, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, windowsVirtualKeyCode: vk }) }
const size = async (w, h, zoom) => {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await js(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}'); ${zoom >= 1.3 ? 'document.documentElement.dataset.uiScale = "big"' : 'delete document.documentElement.dataset.uiScale'}`)
}

// The retired dark set, as computed values: the old :root tokens (surfaces rgba(0,0,0,.6/.7/.86), lines #3a4450 #4a5a6a #55606b
// #8fa2b4, text #e6ecf2 #cfd6dd #8a939c #6a7a88, System green #00ff88 and its hover #b6ffd9, story blue #7fc2ff, key #ffcf3c, money
// #8ce99a, accept #5ad06a/#b6f0be, bad #ff5a4e/#ff8a7a) and the old menu grounds #05070a / rgba(4,7,10,a).
const SCAN = `(() => {
  const RGB = ['0, 255, 136', '182, 255, 217', '5, 7, 10', '4, 7, 10', '58, 68, 80', '74, 90, 106', '85, 96, 107', '143, 162, 180',
    '230, 236, 242', '207, 214, 221', '138, 147, 156', '106, 122, 136', '127, 194, 255', '255, 207, 60', '140, 233, 154',
    '90, 208, 106', '182, 240, 190', '255, 90, 78', '255, 138, 122']
  const BAD = [...RGB.map(c => new RegExp('rgba?\\\\(' + c + '\\\\b')), /rgba\\(0, 0, 0, 0\\.(6|7|86)\\)/]
  const PROPS = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor',
    'outlineColor', 'textShadow', 'fill', 'stroke']
  const DEV = '#hud, #dmg-hud, .lil-gui, div[style*="z-index: 10000"]'
  const hits = []
  let n = 0
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest(DEV) || el.tagName === 'CANVAS' || el.tagName === 'SCRIPT') continue
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue   // not drawn
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo)
      if (pseudo && cs.content === 'none') continue
      n++
      for (const p of PROPS) {
        const v = cs[p]
        if (v && BAD.some(re => re.test(v))) hits.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + (pseudo || '') + ' ' + p + ' = ' + v.slice(0, 90))
      }
    }
  }
  const st = window.__stage
  return { hits, n, roamer: document.body.classList.contains('roamer'), stage: st ? st.scene.background?.getHexString() : null }
})()`

let bad = 0
const scan = async tag => {
  const r = await js(SCAN)
  console.log(`  ${tag}: scanned ${r.n} visible boxes; body.roamer ${r.roamer}; stage background ${r.stage}; dark-set hits ${r.hits.length}`)
  for (const h of r.hits) console.error(`    HIT ${h}`)
  if (r.hits.length || !r.roamer || r.stage === '0a0d11') bad++
  return r
}

for (let row = 0; row < MENU_PLACES.length; row++) {
  const p = MENU_PLACES[row], tag = `place${row}`
  step(`${tag}: seed "${p.seed}" (${p.x}, ${p.z}) heading ${p.heading} hour ${p.hour}: ${p.note}`)
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?menuplace=${row}` })
  await client.cmd('Page.bringToFront')
  await size(1600, 900, 1)
  step('  wait for the menu world (__menuWorldShown)')
  if (!await until(() => js('typeof window.__menuWorldShown === "function" && window.__menuWorldShown()'), 240000)) { console.error(`    HIT ${tag}: the menu world never showed`); bad++; continue }
  await sleep(4000)   // the terrain ring and props finish streaming round the seat
  step(`${tag}: main page`)
  await shot(`${tag}-1600x900-main.png`)
  await scan(`${tag} main`)

  step(`${tag}: new game page, mode scenarios`)
  if (!await until(() => js('(() => { const b = document.getElementById("su-back"); if (b.offsetParent) return true; document.getElementById("mm-new").click(); return false })()'), 60000, 300)) throw new Error(`${tag}: new game page never opened`)
  for (let i = 0; i < 6 && !await js('document.getElementById("mm-setup-panel").dataset.mode === "scenarios"'); i++) {
    await js('document.querySelector("#mm-setup-panel [data-key=gameMode]").click()'); await sleep(300)
  }
  if (!await until(() => js('document.querySelectorAll("#mm-scenario-list button").length > 0'), 10000)) throw new Error(`${tag}: scenario list never showed`)
  await js('document.getElementById("main-menu").scrollTop = 0')
  await sleep(500)
  await shot(`${tag}-1600x900-newgame.png`)
  await scan(`${tag} new game`)
  await js('document.getElementById("su-back").click()')
  await sleep(300)

  step(`${tag}: settings page`)
  if (!await until(() => js('(() => { const b = document.getElementById("mm-settings-back"); if (b.offsetParent) return true; document.getElementById("mm-settings").click(); return false })()'), 30000, 300)) throw new Error(`${tag}: settings page never opened`)
  await sleep(500)
  await shot(`${tag}-1600x900-settings.png`)
  await scan(`${tag} settings`)
  await js('document.getElementById("mm-settings-back").click()')
  await sleep(300)

  if (row === 0) {
    step(`${tag}: main page at 1280x720, UI size 140 %`)
    await size(1280, 720, 1.4)
    await sleep(800)
    await shot(`${tag}-1280x720-140pct-main.png`)
    await scan(`${tag} main 140 %`)
  }
}

step('free roam (?seed=6&nomenu=1): driving with the HUD, then the pause card')
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6&nomenu=1` })
await client.cmd('Page.bringToFront')
if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('free roam never ready')
await size(1600, 900, 1)
await sleep(1500)
await key('w', 87, 'keyDown')
await sleep(3000)
await shot('freeroam-1600x900-driving.png')
await key('w', 87, 'keyUp')
await scan('free roam driving')
if (!await until(async () => { if (await js('document.getElementById("pause-menu").style.display === "flex"')) return true; await key('Escape', 27); return false }, 20000, 600)) throw new Error('pause card never opened')
await sleep(500)
await shot('pause-1600x900.png')
await scan('pause')

cleanup?.()
try { vite.kill() } catch {}
if (bad) { console.error(`FEAT-365 FAIL: ${bad} visit(s) show a retired dark colour, no menu world, or no body.roamer (see HIT lines)`); process.exit(1) }
console.log(`FEAT-365 PASS: paper everywhere outside developer chrome, the menu world showed for every place; pictures in ${out}`)
process.exit(0)
