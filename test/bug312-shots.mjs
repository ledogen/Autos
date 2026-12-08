// BUG-311/312 + FEAT-369 picture driver (rainy-day script, not a gate): node test/bug312-shots.mjs <base url> --out=<dir>
// Free roam, Esc → pause → settings (a long menu-nav list in a scroller). Walks the list down then up with the arrow keys and
// reads, per step, the scroller's scrollTop and the gap past the selected row on the side it moves toward; then a fake pad's
// right stick Y for 1 s (FEAT-369): scrollTop must move and the selection must not.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://100.111.133.99:3887'
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/bug-312'
const CDP = 9396
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); console.log('wrote', name) }
const key = async (k, code, vk) => { for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk }); await sleep(180) }
const read = () => js(`(() => { const f = document.querySelector('.nav-focus'); if (!f) return null
  let s = f.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement
  if (!s) return { label: f.textContent.trim().slice(0, 24), scroller: null }
  const fr = f.getBoundingClientRect(), sr = s.getBoundingClientRect()
  return { label: f.textContent.trim().slice(0, 24), top: Math.round(s.scrollTop), max: s.scrollHeight - s.clientHeight, rowH: Math.round(fr.height),
    gapBelow: Math.round(sr.bottom - fr.bottom), gapAbove: Math.round(fr.top - sr.top) } })()`)
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `${base}/index.html?nomenu=1&seed=6` })
  for (let t = 0; t < 240 && !(await js('window.__rsReady === true')); t++) await sleep(250)
  await sleep(2000)
  await key('Escape', 'Escape', 27); await sleep(500)
  await js(`Array.from(document.querySelectorAll('#pause-menu button')).find(b => /settings/i.test(b.textContent))?.click()`); await sleep(600)
  const log = async (dir) => { const r = await read(); console.log(dir, r.label.padEnd(26), 'top', r.top, '/', r.max, 'spare below', r.gapBelow - r.rowH, 'above', r.gapAbove - r.rowH) }
  for (let i = 0; i < 22; i++) { await key('ArrowDown', 'ArrowDown', 40); await log('v') }
  for (let i = 0; i < 22; i++) { await key('ArrowUp', 'ArrowUp', 38); await log('^') }
  await shot('settings-top.png')
  await js(`window.__fp = { on: true, axes: [0, 0, 0, 0], b: new Array(17).fill(0) }
    navigator.getGamepads = () => __fp.on ? [{ index: 0, id: 'fake', mapping: 'standard', axes: __fp.axes,
      buttons: __fp.b.map(v => ({ value: v, pressed: v > 0.5, touched: v > 0 })) }] : [null]`)
  await sleep(300)
  const a = await read()
  await js('__fp.axes[3] = 1'); await sleep(1000); await js('__fp.axes[3] = 0'); await sleep(200)
  const b = await read()
  console.log('right stick 1 s down: scrollTop', a.top, '→', b.top, 'selection', JSON.stringify(a.label), '→', JSON.stringify(b.label))
  await shot('settings-after-stick.png')
} finally { cleanup() }
