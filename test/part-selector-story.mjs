// Part selector in story mode (rainy-day script, not a gate): node test/part-selector-story.mjs [base] [--cdp=<port>] [--out=<dir>]
// Starts a story run on <base> (default the play build, http://m4air.tail74c75d.ts.net:8002), skips the opening, opens the debug
// panel (backtick), and fits the off-road springs through the Part selector's own <select> (a real change event). Prints what the
// panel, the fitted map and the spring rate say before and after, and screenshots the panel.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://m4air.tail74c75d.ts.net:8002'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9397)
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/part-selector'
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(250) } return false }
const key = (k, type) => client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k === '`' ? 'Backquote' : k.length === 1 ? 'Key' + k.toUpperCase() : k })
const tap = async k => { await key(k, 'keyDown'); await sleep(80); await key(k, 'keyUp') }
const shot = async n => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, n), Buffer.from(s.result.data, 'base64')); console.log('wrote', n) }
const errs = []
client.on('Runtime.exceptionThrown', p => errs.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errs.push(p.args.map(a => a.value ?? a.description).join(' ')) })
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `${base}/index.html` })
  if (!await until(() => js('!!document.getElementById("mm-new") && typeof window.__settings === "object"'), 60000)) throw new Error('no menu')
  await js('window.__settings.playedBefore = true; document.getElementById("mm-new").click()')
  await sleep(500)
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on")'
  if (!await until(() => js(live), 90000)) throw new Error('story never went live')
  await sleep(1500)
  await key('m', 'keyDown'); await sleep(1400); await key('m', 'keyUp')
  await until(() => js('window.__tutorial?.().phase === "free"'), 8000)
  for (let i = 0; i < 24 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); i++) { await tap('Enter'); await sleep(300) }
  console.log('story live:', await js('JSON.stringify({ mode: window.__gameMode?.() ?? null, tut: window.__tutorial?.().phase })'))
  await tap('`'); await sleep(500)
  const panel = () => js(`(() => { const g = document.querySelector('.lil-gui.root'); return { shown: !!g && getComputedStyle(g).display !== 'none' } })()`)
  console.log('panel after backtick:', JSON.stringify(await panel()))
  // UI size (FEAT-355): ?ui=<pct> sets it as the setting does; then a REAL mouse press on the springs <select> must show the
  // panel's own option list ON SCREEN.
  const ui = +(args.find(a => a.startsWith('--ui='))?.slice(5) ?? 100)
  await js(`document.documentElement.style.setProperty('--ui-zoom', '${ui / 100}'); ${ui >= 130 ? 'document.documentElement.dataset.uiScale = "big"' : ''}`)
  const at = await js(`(() => { const ctl = [...document.querySelectorAll('.lil-gui .controller')].find(c => c.querySelector('.name')?.textContent === 'Front springs')
    let el = ctl; while (el) { if (el.classList?.contains('lil-gui') && el.classList.contains('closed')) el.classList.remove('closed'); el = el.parentElement }
    ctl.scrollIntoView(); const r = ctl.querySelector('select').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await sleep(300)
  for (const type of ['mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
  await sleep(300)
  const menu = await js(`(() => { const m = [...document.body.children].find(d => d.tagName === 'DIV' && d.style.zIndex === '10000'); if (!m) return null
    const r = m.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), vw: innerWidth, vh: innerHeight, onScreen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.top < innerHeight } })()`)
  console.log(`ui ${ui}%: click at`, JSON.stringify(at), 'option list:', JSON.stringify(menu))
  await shot(`story-menu-ui${ui}.png`)
  // The Part selector's springs row: open its folders, then pick the off-road springs by a real change on the <select>.
  const r = await js(`(() => {
    const ctl = [...document.querySelectorAll('.lil-gui .controller')].find(c => /Front springs|Springs front|front springs/i.test(c.querySelector('.name')?.textContent ?? ''))
    if (!ctl) return { err: 'no springs row', names: [...document.querySelectorAll('.lil-gui .controller .name')].map(n => n.textContent).filter(t => /spring/i.test(t)) }
    let el = ctl; while (el) { if (el.classList?.contains('lil-gui') && el.classList.contains('closed')) el.classList.remove('closed'); el = el.parentElement }
    const sel = ctl.querySelector('select'), opts = [...sel.options].map(o => o.textContent)
    const before = { shown: ctl.querySelector('.display')?.textContent, value: sel.value }
    const pick = [...sel.options].findIndex(o => /off-?road/i.test(o.textContent))
    sel.selectedIndex = pick; sel.dispatchEvent(new Event('change'))
    return { name: ctl.querySelector('.name').textContent, opts, before, picked: opts[pick], after: ctl.querySelector('.display')?.textContent }
  })()`)
  console.log('springs row:', JSON.stringify(r))
  await sleep(500)
  console.log('fitted after:', await js('JSON.stringify({ front: window.__parts.fitted("springsFront"), rear: window.__parts.fitted("springsRear") })').catch(e => 'no __parts: ' + e.message))
  await shot('story-panel.png')
  console.log('errors:', errs.length ? errs.slice(0, 5) : 'none')
} catch (e) { console.error('FAIL', e.message); await shot('fail.png').catch(() => {}); console.log('errors:', errs.slice(0, 5)) } finally { cleanup() }
