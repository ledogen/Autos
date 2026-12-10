// FEAT-381 browser check (rainy-day script, not a gate): node test/feat381-shots.mjs --out=<dir>
// Starts its own Vite on this checkout. From the real menu: new game → scenarios → the FEAT-381 trial (the `storyRoads` one,
// found in data/scenarios.js). Checks: the load finishes and the run starts; the truck sits at the crest on the BOSS road
// (the run the poses were extracted on), not a free-roam road; the GPS has a route. Pictures the start, the tight left (gate 4)
// and the finish from the chase cam. Then back to the menu: the play network must hand back its 320 m window and drop the
// boss road. Prints the load time. Exits 1 on any failed check.
// The HUD (owner, 2026-12-10: "no timer overlay or 3 2 1 showed"): for a control trial (the descent) and then this one, the
// countdown digit (#mission-hud .mh-count) must be seen visible, and after GO the timer must be visible and ticking. A miss
// prints the HUD's DOM state; every page exception and console error is printed as it comes.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
import { SCENARIOS } from '../data/scenarios.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const out = process.argv.find(a => a.startsWith('--out='))?.slice(6) ?? 'shots'
const def = SCENARIOS.find(s => s.storyRoads)
const BOSS_RUN = 'g:-2172223,4201217,-2:-3149372,4970498,-2'   // the run every pose sits on (test/scenario-route.mjs)
mkdirSync(out, { recursive: true })
const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const [HTTP, CDP] = [await freePort(), await freePort()]
const vite = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(HTTP), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
process.on('exit', () => { try { vite.kill() } catch {} })
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await f(); if (v) return v } catch {} await sleep(every) } return null }
if (!await until(() => fetch(`http://localhost:${HTTP}/`).then(r => r.ok, () => false), 15000, 200)) { console.error('FAIL: vite never served'); process.exit(1) }

const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
client.on('Runtime.exceptionThrown', p => console.log('[page exception]', p.exceptionDetails?.exception?.description?.split('\n').slice(0, 4).join(' | ') ?? p.exceptionDetails?.text))
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error' || p.type === 'warning') console.log(`[console.${p.type}]`, p.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300)) })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const frames = (n) => js(`new Promise(r => { let k = 0; const f = () => ++k >= ${n} ? r(1) : requestAnimationFrame(f); requestAnimationFrame(f) })`)
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); step(`wrote ${name}`) }
let fails = 0
const check = (ok, what) => { step(`${ok ? '[ ok ]' : '[FAIL]'} ${what}`); if (!ok) fails++ }
const onRoad = () => js(`(() => { const p = window.__vs.position, h = window.__roadSys().debugSampleAt(p.x, p.z), y = window.__roadSys().sampleRoadTopY(p.x, p.z)
  return { run: h.runKey, lat: +(h.lat ?? NaN).toFixed(2), dy: y == null ? null : +(p.y - y).toFixed(2), x: +p.x.toFixed(1), z: +p.z.toFixed(1) } })()`)
// Seat 15 m before pose p facing along it, let the chase cam settle, picture it.
const lookAt = async (p, name) => {
  await js(`window.__teleport(${p.x} + Math.sin(${p.heading}) * 15, ${p.z} + Math.cos(${p.heading}) * 15, ${p.heading})`)
  await frames(90)
  const r = await onRoad()
  check(r.run === BOSS_RUN && Math.abs(r.lat) < 3, `${name}: on the boss road ${JSON.stringify(r)}`)
  await shot(`${name}.png`)
}

const HUD_STATE = `(() => { const h = document.getElementById('mission-hud'), r = h.getBoundingClientRect(), chain = []
  for (let e = h.parentElement; e && e !== document.body; e = e.parentElement) chain.push(e.id || e.tagName)
  return { state: window.__scenario.state, inline: h.style.display, computed: getComputedStyle(h).display, visible: h.checkVisibility(),
    rect: [r.left, r.top, r.width, r.height].map(Math.round), text: h.textContent.trim(), parents: chain.join('<'), body: document.body.className, story: window.__story?.().isActive() ?? null } })()`
// From a fresh page: new game → scenarios → `name` → start; watch the HUD through the countdown and 2 s of running.
async function startTrial (name, fresh = true) {
  if (fresh) await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
  const pick = () => js(`(() => { const mm = document.getElementById('main-menu'); if (!mm) return false
    if (!mm.classList.contains('setup')) { document.getElementById('mm-new')?.click(); if (!mm.classList.contains('setup')) return false }
    const p = [...document.querySelectorAll('#mm-scenario-list button')].find(b => b.textContent.startsWith(${JSON.stringify(name)}))
    if (!p) { for (let i = 0; i < 4 && document.getElementById('mm-setup-panel').dataset.mode !== 'scenarios'; i++) document.querySelector('button[data-key=gameMode]').click(); return false }
    p.click(); document.getElementById('so-start')?.click(); return true })()`).catch(() => false)
  if (!await until(pick, 60000, 100)) throw new Error(`the button "${name}" never came up`)
  const t0 = Date.now()
  let sawCount = false, last = null
  const watch = async () => { const st = await js(HUD_STATE); last = st
    if (st.state === 'countdown' && st.visible && /^[123]$/.test(st.text)) sawCount = true
    return st.state === 'running' }
  if (!await until(watch, 300000, 100)) throw new Error(`${name}: never started running`)
  step(`${name}: load to GO ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  check(sawCount, `${name}: the countdown 3-2-1 showed${sawCount ? '' : ' ' + JSON.stringify(last)}`)
  await sleep(500)
  const a = await js(HUD_STATE); await sleep(1500); const b = await js(HUD_STATE)
  const ticking = a.visible && b.visible && /\d:\d\d\.\d/.test(b.text) && a.text !== b.text
  check(ticking, `${name}: the timer is visible and ticking${ticking ? ` (${b.text})` : ' ' + JSON.stringify([a, b])}`)
}

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await startTrial('the descent')   // the control: an ordinary trial
  await startTrial(def.name)
  const r0 = await onRoad(), d0 = Math.hypot(r0.x - def.spawn.x, r0.z - def.spawn.z)
  check(r0.run === BOSS_RUN && Math.abs(r0.lat) < 2 && d0 < 5 && r0.dy != null && Math.abs(r0.dy) < 1.5, `seated at the crest on the boss road: ${JSON.stringify(r0)}, ${d0.toFixed(1)} m from the spawn`)
  check(await until(() => js('window.__gps()?.segments?.length > 0'), 20000), 'the GPS has a route to gate 1')
  await frames(60)
  await shot('start.png')
  await lookAt(def.gates[3], 'tight-left')
  await lookAt(def.finish, 'finish')
  // Back to the menu (the finish card's menu button): play gets its window back, the boss road is gone.
  await js(`document.getElementById('sp-menu').click()`)
  const back = await until(() => js(`(() => { const r = window.__roadSys(); return r._proto.radius === 320 && !r._network.has(${JSON.stringify(BOSS_RUN)}) })()`), 60000)
  check(back, 'after the menu: play radius 320 m and the boss road dropped')

  // After a story run (the owner's path, 2026-12-10): story on seed 6, live, the opening skipped (test/part-selector-story.mjs),
  // pause menu → main menu, then both trials in the same page. The run HUD must be back home (not in #job-block).
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
  if (!await until(() => js('!!document.getElementById("mm-new") && typeof window.__settings === "object"'), 60000)) throw new Error('no menu')
  await js('window.__settings.playedBefore = true; document.getElementById("mm-new").click()')
  await sleep(500)
  for (let i = 0; i < 4 && await js('document.getElementById("mm-setup-panel").dataset.mode !== "story"'); i++) await js('document.querySelector("button[data-key=gameMode]").click()')
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  if (!await until(() => js('getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on")'), 120000)) throw new Error('story never went live')
  await sleep(1500)
  const key = (k, type) => client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k })
  await key('m', 'keyDown'); await sleep(1400); await key('m', 'keyUp')   // hold M: skip the opening
  await until(() => js('window.__tutorial?.().phase === "free"'), 8000)
  for (let i = 0; i < 24 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); i++) { await key('Enter', 'keyDown'); await sleep(80); await key('Enter', 'keyUp'); await sleep(300) }
  step(`story live: ${JSON.stringify(await js(HUD_STATE))}`)
  await key('Escape', 'keyDown'); await sleep(80); await key('Escape', 'keyUp'); await sleep(500)
  await js(`document.getElementById('pm-menu').click()`)
  await until(() => js(`document.getElementById('main-menu').style.display !== 'none'`), 10000)
  const home = await js(HUD_STATE)
  check(!home.body.includes('story-run') && home.parents === '', `after story → menu: no story-run, the run HUD back in <body> ${JSON.stringify(home)}`)
  await startTrial('the descent', false)
  await js(`document.getElementById('sp-menu').click()`)
  await startTrial(def.name, false)
} catch (e) {
  console.error('FAIL:', e.message); fails++
} finally {
  client.close?.()
  cleanup()
}
console.log(fails ? `feat381-shots: ${fails} FAIL` : 'feat381-shots: all pass')
process.exit(fails ? 1 : 0)
