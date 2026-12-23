// test/map-open-hitch.mjs — the worst map frame at a job giver against an ordinary open, on the tutorial seed (rainy-day script, not a gate).
//   tools/chrome-slot.sh node test/map-open-hitch.mjs --out=<dir>
// Every number is main-thread ms inside Map2D's own calls, wrapped from here. Four opens, in order: ordinary at the start (the preloaded
// sheet) · ordinary after a teleport (cold tiles) · parked at the food vendor of PC playtest 7 (2.6 km east, the side column hides, the
// canvas resizes) · ordinary there again once the offer is declined (the column returns: a second resize).
import { mkdirSync, writeFileSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { until, startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'
import { TUTORIAL } from '../data/tutorial.js'

const OUT = process.argv.find(a => a.startsWith('--out='))?.slice(6)
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })
const v = await startVite(process.cwd())
if (!v) throw new Error('vite never came up')
const port = await freePort()
const { cleanup } = launchChrome('about:blank', { port, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
try {
  const client = await connect({ port, cmdTimeoutMs: 120000 })
  const errors = []
  client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  const ctl = pageCtl(client), { js, key, tap } = ctl
  await goLive(client, ctl, { port: v.port, seed: TUTORIAL.seed })
  await skipOpening(ctl)
  // One row per map frame: ms in render(), ms in the sheet build, the biggest budget it was given, resizes; `show` rows are the open itself.
  await js(`(() => { const m = window.__map2d(); let row = null; window.__mapRows = []
    const wrap = (k, on) => { const f = m[k]; m[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { on(performance.now() - t, a) } } }
    const add = (k, x) => { if (row) row[k] = (row[k] ?? 0) + x }
    wrap('_stepBackground', (ms, [b]) => { add('sheet', ms); if (row) row.budget = b === Infinity ? 'whole' : b })
    wrap('_buildRoad', ms => add('buildRoad', ms)); wrap('_resize', () => add('resizes', 1)); wrap('_syncGiver', ms => add('giver', ms))
    for (const k of ['show', 'render']) { const f = m[k]; m[k] = function (...a) { if (row) return f.apply(this, a)
      row = { k }; const t = performance.now(); try { return f.apply(this, a) } finally { row.ms = performance.now() - t; if (k !== 'render' || m.isOpen()) window.__mapRows.push({ ...row, building: !!m._bgJob }); row = null } } } })()`)
  const report = {}
  const read = async (name) => {
    await until(() => js('window.__map2d().isOpen() && !window.__map2d()._bgJob && !window.__map2d()._bgDirty && !window.__map2d()._streaming'), 60000)
    await sleep(500)
    const rows = await js('window.__mapRows.splice(0)')
    const r = report[name] = { frames: rows.length, worst: rows.reduce((a, b) => b.ms > a.ms ? b : a), over16: rows.filter(q => q.ms > 16.7).length,
      whole: rows.filter(q => q.budget === 'whole').map(q => +q.ms.toFixed(1)), buildFrames: rows.filter(q => q.sheet).length,
      sheetMs: +rows.reduce((a, q) => a + (q.sheet ?? 0), 0).toFixed(0), resizes: rows.reduce((a, q) => a + (q.resizes ?? 0), 0) }
    console.log(name, JSON.stringify(r))
  }
  const seat = async (x, z, h) => {
    await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
    if (!await until(() => js('window.__seated'), 60000)) throw new Error('teleport never seated')
    await sleep(3000)
  }
  const close = async () => { await js('window.__map2d().hide()'); await sleep(500); await js('window.__mapRows.length = 0') }

  await js('window.__mapRows.length = 0')
  await tap('m'); await read('ordinary, at the start'); await close()
  const far = await js(`(() => { const q = window.__map2d()._getPois().filter(q => q.x < -1000 && !q.hidden && q.roadX != null)[0]; return { x: q.roadX, z: q.roadZ } })()`)
  await seat(far.x, far.z, 0)
  await tap('m'); await read('ordinary, elsewhere'); await close()

  const g = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.id === 'poi:2,-1,0|2,0,2@0'); if (!q) return null; const s = window.__towSeat(q); return { x: s.x, z: s.z, h: s.heading, type: q.type } })()`)
  if (!g) throw new Error('the food vendor is not in this region')
  await seat(g.x, g.z, g.h)
  await js('window.__mapRows.length = 0')
  await client.cmd('Profiler.enable'); await client.cmd('Profiler.setSamplingInterval', { interval: 1000 }); await client.cmd('Profiler.start')
  if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(400) }
  // Park by holding Space to rest; then latch.
  await key(' ', true); await sleep(500); await until(() => js('window.__vs.velocity.length() < 0.5'), 20000); await key(' ', false); await sleep(100)
  if (!await js('!!window.__vs.parked')) await tap(' ')
  // A giver that is also a shop asks Shop / Jobs first (DEC-700).
  if (!await until(() => js('document.querySelector("#svc-screen [data-act=jobs]")?.click(), document.getElementById("mp-accept").checkVisibility()'), 8000)) {
    await screenshot(client, `${OUT}/no-offer.png`)
    throw new Error('parking opened no offer: ' + await js(`JSON.stringify({ parked: window.__vs.parked, v: window.__vs.velocity.length(), at: window.__vs.position, mission: window.__mission().state,
      menus: window.__openMenus(), offers: window.__map2d()._getBoard()?.view('poi:2,-1,0|2,0,2@0', 0)?.count, tut: window.__tutorial?.().phase, svc: document.getElementById('svc-screen').innerText.slice(0, 200) })`))
  }
  if (!await js('window.__map2d().isOpen()')) await js('document.getElementById("mp-map").click()')
  if (!await until(() => js('window.__map2d().isOpen()'), 3000)) throw new Error('no map at the giver')
  await until(() => js('window.__mapRows.some(r => r.k === "render")'), 5000)
  console.log('mid-rebuild at the shot:', await js('!!window.__map2d()._bgJob'))
  await screenshot(client, `${OUT}/giver-mid.png`)
  await read('at the giver')
  const prof = (await client.cmd('Profiler.stop')).result.profile
  writeFileSync(`${OUT}/giver.cpuprofile`, JSON.stringify(prof))
  await screenshot(client, `${OUT}/giver-settled.png`)
  await js('window.__mapRows.length = 0; document.getElementById("mp-decline").click()')
  await sleep(500)
  if (!await js('window.__map2d().isOpen()')) await tap('m')
  await read('ordinary, after the giver')
  await screenshot(client, `${OUT}/after-giver.png`)
  writeFileSync(`${OUT}/rows.json`, JSON.stringify(report, null, 1))
  console.log(errors.length ? `ERRORS ${errors.join('\n')}` : 'no page errors')
} finally { cleanup(); v.proc.kill() }
process.exit(0)
