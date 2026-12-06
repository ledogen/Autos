// FEAT-356 pictures (rainy-day script, not a gate): ONE Chrome session against a running Vite of this checkout. Every state at 1600x900 100 % and
// 1280x720 140 %, then the four slider cases (1600x900 at 100 % and 140 %, 1280x720 at 140 %, 3840x2160 at 60 %) with the menu held and a job in hand.
// usage: CHROME_SLOTS=1 tools/chrome-slot.sh node test/feat-356-shots.mjs <baseUrl> <outDir>   (ONLY=tow stops after the tow card)
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { SHOP_TYPES } from '../src/shop-stock.js'
const [BASE, OUT] = [process.argv[2], process.argv[3]]
mkdirSync(OUT, { recursive: true })
const CDP = 9400 + Math.floor(Math.random() * 400)
const until = async (fn, ms, every = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(every) } return null }
const { cleanup } = launchChrome('about:blank', { port: CDP })
const client = await connect({ port: CDP })
const js = async expr => { const r = await client.evalJS(expr); if (r.err) throw new Error(`eval ${expr.slice(0, 80)}: ${r.err}`); return r.val }
async function key (k, down) {
  const code = k.length === 1 && /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : ({ ' ': 'Space' })[k] ?? k
  await client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code })
}
const frames = async (n, ms) => { await js(`window.__frOk = false; { let k = 0; const t0 = performance.now(); const f = () => (++k >= ${n} && performance.now() - t0 >= ${ms}) ? (window.__frOk = true) : requestAnimationFrame(f); requestAnimationFrame(f) }`); await until(() => js('window.__frOk'), 5000, 30) }
const tap = async (k) => { await key(k, true); await frames(2, 60); await key(k, false) }
const simFor = async s => { const t0 = await js('window.__simT()'); await until(async () => (await js('window.__simT()')) - t0 >= s, 40000, 50) }
const log = (...a) => console.log(...a)

const PAD_SEAT = `((q) => { const P = window.__poi(), y = (q.y ?? 0) + 0.8
  if (q.park) { const s = window.__towSeat(q); return { x: s.x, z: s.z, h: s.heading } }
  const dx = q.roadX - q.x, dz = q.roadZ - q.z, L = Math.hypot(dx, dz) || 1
  for (let t = 0; t <= Math.min(9, L); t += 0.5) { const x = q.x + dx / L * t, z = q.z + dz / L * t; if (!P.queryContact(x, y, z, 3)) return { x, z } }
  return { x: q.x, z: q.z } })`
const seat = async (x, z, h) => {
  await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
  if (!await until(() => js('window.__seated'), 30000, 250)) throw new Error('seat never landed')
  await simFor(1)
}
const park = async (fresh = false) => {
  if (fresh && await js('window.__vs.parked')) { await tap(' '); await frames(4, 250) }
  if (await js('window.__vs.velocity.length() > 1.2')) { await key('s', true); await until(() => js('window.__vs.velocity.length() < 1.2'), 15000); await key('s', false) }
  await key(' ', true); await frames(4, 250); await until(() => js('window.__vs.velocity.length() < 0.5'), 30000); await key(' ', false); await frames(2, 60)
  if (!await js('window.__vs.parked')) await tap(' ')
}
const padOn = () => js(`window.__realPads ??= navigator.getGamepads.bind(navigator)
  window.__fp = { axes: [0, 0, 0, 0], b: new Array(17).fill(0) }
  navigator.getGamepads = () => [{ index: 0, id: 'fake', mapping: 'standard', axes: __fp.axes, buttons: __fp.b.map(v => ({ value: v, pressed: v > 0.5, touched: v > 0 })) }]`)
const sel = () => js('document.querySelector(".menu-sel")?.id ?? null')
const MEASURE = `(() => {
  const vis = e => { if (!e) return false; const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.05 && r.width > 0 && r.height > 0 }
  const R = e => { if (!vis(e)) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] }
  const q = id => document.getElementById(id)
  const un = rs => { rs = rs.filter(Boolean); return rs.length ? [Math.min(...rs.map(r => r[0])), Math.min(...rs.map(r => r[1])), Math.max(...rs.map(r => r[2])), Math.max(...rs.map(r => r[3]))] : null }
  const inter = (a, b) => { if (!a || !b) return null; const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return w > 1 && h > 1 ? [w, h] : null }
  const wallet = R(q('run-hud')), energy = R(q('energy-meter'))
  const block = un([wallet, energy])
  const rows = [...document.querySelectorAll('#hud-icons .hud-row, #hud-icons #job-cancel')].map(R)
  const cards = ['camp-prompt', 'recovery-card'].map(i => R(q(i))).filter(Boolean)
  const side = un([R(q('hud-icons')), ...rows, ...cards])
  const mine = un([block, side])
  const cluster = R(q('cluster'))
  const out = { vw: innerWidth, vh: innerHeight, block, side, mine, cluster, overCluster: [inter(block, cluster), inter(side, cluster)], dock: R(q('hud-dock')), jb: R(q('job-block')) }
  const wins = {}
  for (const id of ['dmg-screen', 'inv-screen', 'map-window']) {
    const e = q(id); if (!vis(e)) continue
    let card = e; if (id !== 'map-window') { const kids = [...e.querySelectorAll('*')].filter(k => vis(k) && k.getBoundingClientRect().width < innerWidth * 0.95 && k.getBoundingClientRect().width > 200); card = kids[0] || e }
    const r = R(card); wins[id] = { box: r, overBlock: inter(r, block), overSide: inter(r, side) }
  }
  out.wins = wins
  const T = {}
  for (const id of ['spawn-toast', 'ignition-hint', 'reset-countdown', 'machine-word', 'stranded-hint']) {
    const e = q(id); if (!e || e.dataset.shotForce !== '1') continue
    const r = R(e); if (!r) continue
    T[id] = { box: r, overBlock: inter(r, block), overSide: inter(r, side), overDock: inter(r, out.dock) }
  }
  out.toasts = T
  const cut = []
  for (const e of document.querySelectorAll('#hud-dock *')) {
    if (!vis(e)) continue
    const s = getComputedStyle(e), r = e.getBoundingClientRect()
    if (e.scrollWidth > e.clientWidth + 1 && s.overflowX !== 'visible' && e.clientWidth > 0 && !/sc-v|sc-tape/.test(e.className)) cut.push((e.id || e.className || e.tagName) + ' scrollW ' + e.scrollWidth + ' > ' + e.clientWidth)
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) cut.push((e.id || e.className || e.tagName) + ' offscreen ' + [r.left, r.top, r.right, r.bottom].map(Math.round))
  }
  out.cut = [...new Set(cut)].slice(0, 8)
  const hits = []
  for (const e of document.body.children) {
    if (e.tagName === 'CANVAS' || !e.id || ['hud-dock', 'job-block', 'job-stack', 'dmg-screen', 'inv-screen', 'map-window'].includes(e.id) || !vis(e)) continue
    const r = R(e); if (r[2] - r[0] >= innerWidth * 0.95 && r[3] - r[1] >= innerHeight * 0.95) continue
    if (getComputedStyle(e).position !== 'fixed') continue
    const a = inter(r, block), b = inter(r, side)
    if (a || b) hits.push(e.id + ' x block ' + (a || '-') + ' x side ' + (b || '-'))
  }
  out.hits = hits
  const ms = document.querySelector('.menu-sel'); const row = ms && (ms.closest('.hud-row') || ms)
  if (row) { const cs = getComputedStyle(row); out.cursor = { id: ms.id, outline: cs.outlineStyle + ' ' + cs.outlineWidth, bg: cs.backgroundColor, box: R(row) } }
  return out
})()`

const measures = {}
const VIEWS = [[1600, 900, 100], [1280, 720, 140]]   // width, height, UI size percent (FEAT-355's window.__applyUiScale)
const CASES = [[1600, 900, 100], [1600, 900, 140], [1280, 720, 140], [3840, 2160, 60]]
async function shot (name, state, w, h, pct, note) {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  await js(`window.__applyUiScale(${pct})`)
  await frames(4, 500)
  const m = await js(MEASURE)
  const sh = await client.cmd('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, name), Buffer.from(sh.result.data, 'base64'))
  measures[name] = { state, size: `${w}x${h} ${pct} %`, note, dockZoom: await js('getComputedStyle(document.documentElement).getPropertyValue("--dock-zoom")'), ...m }
  log(`  shot ${name} dockZoom=${measures[name].dockZoom} overCluster=${JSON.stringify(m.overCluster)} wins=${JSON.stringify(Object.fromEntries(Object.entries(m.wins).map(([k, v]) => [k, [v.overBlock, v.overSide]])))} hits=${JSON.stringify(m.hits)} cursor=${JSON.stringify(m.cursor ?? null)}`)
}
async function snap (state, note = '') {
  for (const [w, h, pct] of VIEWS) await shot(`${state}-${w}x${h}-${pct}.png`, state, w, h, pct, note)
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await js('window.__applyUiScale(100)')
  writeFileSync(join(OUT, 'measure.json'), JSON.stringify(measures, null, 1))
}
/** The four slider cases, B held (the open list) with a job in hand: the list must stay clear of the gauge cluster (overCluster [null, null]). */
async function sliderCases () {
  await js('__fp.b[1] = 1'); await frames(4, 250)
  for (const [w, h, pct] of CASES) await shot(`slider-held-job-${w}x${h}-${pct}.png`, 'slider-held-job', w, h, pct, 'pad B held, job in hand, cursor ' + await sel())
  await js('__fp.b[1] = 0'); await frames(4, 250)
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await js('window.__applyUiScale(100)')
  writeFileSync(join(OUT, 'measure.json'), JSON.stringify(measures, null, 1))
}
const closeWin = async (esc) => { for (let i = 0; i < 4 && await js('window.__openMenus().length'); i++) { await tap(esc); await sleep(300); if (!(await js('window.__openMenus().length'))) return } }
const TOASTS = ['spawn-toast', 'ignition-hint', 'reset-countdown', 'machine-word', 'stranded-hint']
const toastsOn = () => js(`for (const id of ${JSON.stringify(TOASTS)}) { const e = document.getElementById(id); e.dataset.shotForce = '1'; e.textContent ||= 'the rear shocks are badly worn'; e.style.opacity = '1' }`)
const toastsOff = () => js(`for (const id of ${JSON.stringify(TOASTS)}) { const e = document.getElementById(id); delete e.dataset.shotForce; e.style.opacity = '' }`)
const held = async (state, note) => { await js('__fp.b[1] = 1'); await frames(4, 250); await snap(state, note + ' cursor ' + await sel()); await js('__fp.b[1] = 0'); await frames(4, 250) }

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `${BASE}/index.html?seed=6` })
  await until(() => js('!!document.getElementById("pm-story")'), 90000, 250)
  await sleep(1500)
  await js('document.getElementById("pm-story").click()')
  await js('window.__settings.playedBefore = false')
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
  if (!await until(() => js(live), 180000, 500)) throw new Error('story never went live')
  await until(() => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'), 10000)
  let tut = false
  for (let i = 0; i < 45 && !tut; i++) {
    tut = await js('document.getElementById("tut-card")?.style.display === "flex" && document.getElementById("job-block").classList.contains("objective")')
    if (!tut) { await tap('Enter'); await sleep(250) }
  }
  await key('m', true); await sleep(1300); await key('m', false); await sleep(500)
  await key('m', true); await sleep(1300); await key('m', false)
  const free = () => js('window.__tutorial().phase === "free" && window.__mission().state === "idle" && window.__day().clockH() > 6.9')
  if (!await until(free, 15000, 250)) { log('skip did not land:', await js('JSON.stringify(window.__tutorial())')); throw new Error('no free phase') }
  for (let i = 0; i < 24 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); i++) { await tap('Enter'); await sleep(300) }
  await padOn()
  await frames(4, 500)
  if (await js('window.__vs.parked') === false) await park(true)
  log('hud-icons parent:', await js('document.getElementById("hud-icons").parentNode.id'))

  await snap('01-drive-nojob', 'no job, parked at the start')
  await held('02-menu-held-nojob', 'pad B held, no job')
  await tap('Tab'); await frames(4, 600)
  await snap('04-items-open', 'inventory open: ' + await js('document.getElementById("inv-screen").classList.contains("open")'))
  await closeWin('Escape')
  await tap('v'); await frames(4, 600)
  await snap('05-diag-open', 'dmg-screen open: ' + await js('document.getElementById("dmg-screen").classList.contains("open")'))
  await closeWin('Escape')
  await tap('m'); await frames(4, 600)
  await snap('06-map-open', 'map open: ' + await js('window.__map2d().isOpen()'))
  await closeWin('m')
  // camp card + tow card: FORCED by style (the real ones need a camp site / a tow state)
  await js(`document.getElementById("camp-row").style.display = 'flex'; document.getElementById("camp-icon").classList.add('on'); const p = document.getElementById("camp-prompt"); p.style.display = 'block'; document.getElementById("camp-prompt-text").textContent = 'FORCED: flat ground, a view to the east, shade, water.'`)
  await snap('07-camp-card', 'FORCED camp row + prompt by style')
  await js('document.getElementById("camp-prompt").style.display = ""; document.getElementById("camp-icon").classList.remove("on"); document.getElementById("camp-row").style.display = ""')
  { const p = await js('({ x: window.__vs.position.x + 150, z: window.__vs.position.z })'); await seat(p.x, p.z, 0); await park(true) }   // the tow row works off any POI's ground
  await tap('x'); await frames(4, 700)
  await snap('08-tow-card', 'X pressed, parked: card open = ' + await js('document.getElementById("recovery-card").style.display'))
  await tap('x'); await frames(4, 400)
  if (process.env.ONLY === 'tow') { cleanup(); process.exit(0) }
  // low energy + hungry
  await js('window.__day().setEnergy(0.8); window.__day()._fedUntilH = window.__day().clockH() - 20'); await sleep(1500)
  await snap('09-low-energy-hungry', 'energy 0.8 h, hungry')
  await js('window.__day().setEnergy(6); window.__day()._fedUntilH = window.__day().clockH() + 5'); await sleep(800)
  // night clock
  await js('window.__day()._hour = 22.5'); await sleep(1500)
  await snap('10-night', 'clock 22:30')
  await js('window.__day()._hour = 12'); await sleep(800)
  // toasts, nothing open
  await toastsOn(); await sleep(1200)
  await snap('11-toasts-nojob', 'all five toasts forced on, nothing open')
  await toastsOff()

  const givers = await js(`(() => { const b = window.__map2d()._getBoard(); if (!b) return []
    return window.__map2d()._getPois().filter(q => q.jobs && !q.hidden && !q.drop && !(q.park && !q.park.strip) && q.type !== 'expeditionCamp' && b.view(q.id, 0)?.count > 0)
      .map(q => ({ id: q.id, type: q.type, family: b.status(q.id)?.family, h: Math.atan2(-q.tx, -q.tz), ...${PAD_SEAT}(q) })) })()`)
  log('givers:', givers.map(g => g.type + ':' + g.family).join(' '))
  for (const g of givers) {
    if (g.family === 'papers') continue
    await seat(g.x, g.z, g.h)
    await park(true)
    if (SHOP_TYPES.has(g.type)) { if (!await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 3000)) continue; await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()') }
    if (!await until(() => js('document.getElementById("mp-accept").checkVisibility()'), 3000)) { log('no offer card at', g.type); continue }
    await js('document.getElementById("mp-accept").click()')
    if (!await until(() => js('document.getElementById("job-block").classList.contains("has-job")'), 6000)) { log('no job card for', g.type); await tap('Escape'); await sleep(300); await js('window.__mission().isOnJob() && (document.getElementById("job-cancel").click(), document.getElementById("job-cancel").click())'); continue }
    log('job taken at', g.type, g.family)
    await frames(4, 500)
    await snap('03a-job-details-open', 'job just accepted (details sheet open) at ' + g.type)
    await tap('n'); await frames(4, 500)
    await snap('03b-drive-job', 'job in hand, details collapsed')
    await held('03c-menu-held-job', 'pad B held with a job')
    await sliderCases()
    await tap('Tab'); await frames(4, 600)
    await snap('04b-items-open-job', 'inventory open with a job')
    await closeWin('Escape')
    await tap('v'); await frames(4, 600)
    await snap('05b-diag-open-job', 'diagnostics open with a job')
    await closeWin('Escape')
    await tap('m'); await frames(4, 600)
    await snap('06b-map-open-job', 'map open with a job')
    await closeWin('m')
    await js('window.__day().setEnergy(0.8); window.__day()._fedUntilH = window.__day().clockH() - 20'); await sleep(1200)
    await snap('09b-low-energy-hungry-job', 'job, energy 0.8, hungry')
    await js('window.__day()._hour = 22.5'); await sleep(1200)
    await snap('10b-night-job', 'job, 22:30')
    await toastsOn(); await sleep(1200)
    await snap('11b-toasts-job', 'toasts forced on with a job in hand')
    await toastsOff()
    break
  }
} catch (e) { console.log('FAILED', e.message); try { const sh = await client.cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, 'fail.png'), Buffer.from(sh.result.data, 'base64')) } catch {} }
writeFileSync(join(OUT, 'measure.json'), JSON.stringify(measures, null, 1))
cleanup(); process.exit(0)
