// FEAT-381 browser check (rainy-day script, not a gate): node test/feat381-shots.mjs --out=<dir>
// Starts its own Vite on this checkout. From the real menu: new game → scenarios → the FEAT-381 trial (the `storyRoads` one,
// found in data/scenarios.js). Checks: the load finishes and the run starts; the truck sits at the crest on the BOSS road
// (the run the poses were extracted on), not a free-roam road; the GPS has a route. Pictures the start, the tight left (gate 4)
// and the finish from the chase cam. Then back to the menu: the play network must hand back its 320 m window and drop the
// boss road. Prints the load time. Exits 1 on any failed check.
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

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
  const pick = () => js(`(() => { const mm = document.getElementById('main-menu'); if (!mm) return false
    if (!mm.classList.contains('setup')) { document.getElementById('mm-new')?.click(); if (!mm.classList.contains('setup')) return false }
    const p = [...document.querySelectorAll('#mm-scenario-list button')].find(b => b.textContent.startsWith(${JSON.stringify(def.name)}))
    if (!p) { for (let i = 0; i < 4 && document.getElementById('mm-setup-panel').dataset.mode !== 'scenarios'; i++) document.querySelector('button[data-key=gameMode]').click(); return false }
    p.click(); document.getElementById('so-start')?.click(); return true })()`).catch(() => false)
  if (!await until(pick, 60000, 100)) throw new Error(`the button "${def.name}" never came up`)
  const t0 = Date.now()
  if (!await until(() => js('window.__scenario.state === "running"'), 300000)) throw new Error('the trial never started running')
  step(`load to GO: ${((Date.now() - t0) / 1000).toFixed(1)} s`)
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
} catch (e) {
  console.error('FAIL:', e.message); fails++
} finally {
  client.close?.()
  cleanup()
}
console.log(fails ? `feat381-shots: ${fails} FAIL` : 'feat381-shots: all pass')
process.exit(fails ? 1 : 0)
