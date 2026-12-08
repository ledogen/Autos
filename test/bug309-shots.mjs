// BUG-309/310 picture driver (rainy-day script, not a gate): node test/bug309-shots.mjs <base url> --out=<dir> [--dpr=2]
// Free roam, the camp panel forced up (its own display rule), M opens the map: the panel must hide, then come back on close.
// Reads the legend canvas's bitmap width against the device pixels it covers (BUG-310).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://100.111.133.99:3924'
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/bug-309'
const dpr = +(args.find(a => a.startsWith('--dpr='))?.slice(6) ?? 2)
const ui = +(args.find(a => a.startsWith('--ui='))?.slice(5) ?? 100)
const CDP = 9395
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); console.log('wrote', name) }
const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await client.cmd('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) }); await sleep(600) }
const panel = () => js('getComputedStyle(document.getElementById("camp-panel")).display')
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: dpr, mobile: false })
  await client.cmd('Page.navigate', { url: `${base}/index.html?seed=6&nomenu=1` })
  if (ui !== 100) {   // the UI size setting (DEC-622): saved, then a reload reads it
    await sleep(3000)
    await js(`(() => { const k = 'autos-settings/1', o = JSON.parse(localStorage.getItem(k) || '{}'); o.uiScale = ${ui}; localStorage.setItem(k, JSON.stringify(o)) })()`)
    await client.cmd('Page.reload', {})
  }
  await sleep(45000)
  console.log('ui zoom:', await js('getComputedStyle(document.documentElement).getPropertyValue("--ui-zoom")'))
  await js('document.getElementById("camp-panel").style.display = "block"')
  console.log('panel before map:', await panel())
  await key('m', 'KeyM')
  console.log('map-open:', await js('document.body.classList.contains("map-open")'), 'panel with map open:', await panel())
  console.log('legend bitmap vs device px:', JSON.stringify(await js('(() => { const l = document.getElementById("map-legend"); return l ? [l.width, Math.round(l.getBoundingClientRect().width * devicePixelRatio), l.height, Math.round(l.getBoundingClientRect().height * devicePixelRatio)] : null })()')))
  await shot(`map-open-dpr${dpr}-ui${ui}.png`)
  const r = await js('(() => { const r = document.getElementById("map-legend").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()')
  const s = await client.cmd('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 1 } }, { timeoutMs: 20000 }); writeFileSync(join(out, `legend-dpr${dpr}-ui${ui}.png`), Buffer.from(s.result.data, 'base64'))
  await key('m', 'KeyM')
  console.log('map-open:', await js('document.body.classList.contains("map-open")'), 'panel after close:', await panel())
} finally { cleanup() }
