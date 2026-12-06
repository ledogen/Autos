// BUG-306 picture driver (rainy-day script, not a gate): node test/bug306-shots.mjs [--out=<dir>] [--http=<port>] [--cdp=<port>]
// Starts its own Vite on this checkout, opens the main menu -> new game -> mode scenarios, and at 1600x900 and 1280x720 (UI size 100 % and 140 %) takes
// the list at its top and with the cursor on the LAST entry. It measures the overlap in px between the control hint (.mm-foot) and every visible
// list row (the row's box clipped to the menu's scroll box) and exits 1 loudly if any is above 0. Default out: wip/bug-306/ of the main checkout.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const out = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/bug-306')
const HTTP = +arg('http', 8306), CDP = +arg('cdp', 9306)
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
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')) }
const key = async k => { for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: k === 'ArrowDown' ? 40 : 38 }) }

// Overlap of the hint with each visible row, px (vertical overlap where the boxes also share columns). Rows are clipped to the menu's scroll box first.
const MEASURE = `(() => {
  const menu = document.getElementById('main-menu').getBoundingClientRect()
  const foot = document.querySelector('#main-menu .mm-foot').getBoundingClientRect()
  const rows = [...document.querySelectorAll('#mm-scenario-list button, #mm-setup-panel .mm-sel, #su-back')].filter(b => b.offsetParent)
  const ov = (a, b) => Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) * (Math.min(a.right, b.right) > Math.max(a.left, b.left) ? 1 : 0)
  const res = rows.map(b => {
    const r = b.getBoundingClientRect()
    const vis = { top: Math.max(r.top, menu.top), bottom: Math.min(r.bottom, menu.bottom), left: r.left, right: r.right }
    return { row: b.textContent.slice(0, 24), visible: vis.bottom > vis.top, overlap: vis.bottom > vis.top ? ov(vis, foot) : 0 }
  })
  const list = [...document.querySelectorAll('#mm-scenario-list button')]
  const last = list[list.length - 1].getBoundingClientRect()
  return { foot: { top: foot.top, bottom: foot.bottom }, menuBottom: menu.bottom, rows: res, lastTop: last.top, lastBottom: last.bottom, onLast: list[list.length - 1].classList.contains('nav-focus') }
})()`

let bad = 0
const check = async (tag, label) => {
  const m = await js(MEASURE)
  const worst = Math.max(0, ...m.rows.map(r => r.overlap))
  const lastOk = label === 'top' || (m.onLast && m.lastTop >= 0 && m.lastBottom <= m.foot.top)
  console.log(`  ${tag} ${label}: hint ${m.foot.top.toFixed(0)}-${m.foot.bottom.toFixed(0)}, menu bottom ${m.menuBottom.toFixed(0)}, ${m.rows.filter(r => r.visible).length} visible rows, worst overlap ${worst} px` +
    (label === 'last' ? `, last row ${m.lastTop.toFixed(0)}-${m.lastBottom.toFixed(0)} cursor on it: ${m.onLast}` : ''))
  if (worst > 0 || !lastOk) { bad++; console.error(`FAIL ${tag} ${label}: overlap ${worst} px (must be 0)` + (lastOk ? '' : ', last entry not fully visible above the hint')) }
}

step('navigate the menu')
await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?seed=6` })
if (!await until(() => js('(() => { const b = document.getElementById("mm-new"); return !!b && !!b.offsetParent })()'), 120000)) throw new Error('main menu never showed')
await client.cmd('Page.bringToFront')
// The menu's handlers are wired while main.js is still evaluating (BUG-231): wait for the world, then retry the click until the page's element shows.
step('wait for the world (__rsReady)')
if (!await until(() => js('window.__rsReady === true'), 180000)) throw new Error('world never ready')

for (const [w, h] of [[1600, 900], [1280, 720]]) {
  for (const zoom of [1, 1.4]) {
    const tag = `${w}x${h}@${Math.round(zoom * 100)}%`
    step(`${tag}: size the window and the UI`)
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await js(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}'); ${zoom >= 1.3 ? 'document.documentElement.dataset.uiScale = "big"' : 'delete document.documentElement.dataset.uiScale'}`)
    if (zoom === 1) {   // the scrim moved to #main-menu::after: one full-window picture of the main page per size
      await sleep(500)
      step(`${tag}: main page picture`)
      await shot(`${tag.replace('@', '-')}-main.png`)
    }
    step(`${tag}: new game page, mode scenarios`)
    if (!await until(() => js('(() => { const b = document.getElementById("su-back"); if (b.offsetParent) return true; document.getElementById("mm-new").click(); return false })()'), 60000, 300)) throw new Error(`${tag}: new game page never opened`)
    for (let i = 0; i < 6 && !await js('document.getElementById("mm-setup-panel").dataset.mode === "scenarios"'); i++) {
      await js('document.querySelector("#mm-setup-panel [data-key=gameMode]").click()'); await sleep(300)
    }
    if (!await until(() => js('document.querySelectorAll("#mm-scenario-list button").length > 0'), 10000)) throw new Error(`${tag}: scenario list never showed`)
    await js('document.getElementById("main-menu").scrollTop = 0')
    await sleep(500)
    step(`${tag}: list at top`)
    await shot(`${tag.replace('@', '-')}-top.png`)
    await check(tag, 'top')
    step(`${tag}: cursor to the last entry (ArrowDown, bounded)`)
    const n = await js('document.querySelectorAll("#mm-scenario-list button").length')
    const lastOn = 'document.querySelector("#mm-scenario-list button:last-child").classList.contains("nav-focus")'
    for (let i = 0; i < 60 && !await js(lastOn); i++) { await key('ArrowDown'); await sleep(60) }
    if (!await js(lastOn)) throw new Error(`${tag}: cursor never reached the last of ${n} entries`)
    await sleep(500)
    await shot(`${tag.replace('@', '-')}-last.png`)
    await check(tag, 'last')
    step(`${tag}: back`)
    await js('document.getElementById("su-back").click()')
    await sleep(300)
  }
}
cleanup?.()
try { vite.kill() } catch {}
if (bad) { console.error(`BUG-306 FAIL: ${bad} measurement(s) with the hint over a row`); process.exit(1) }
console.log(`BUG-306 PASS: hint overlap 0 px on every visible row; pictures in ${out}`)
process.exit(0)
