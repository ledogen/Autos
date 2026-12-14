// FEAT-399 (DEC-724): the filming rigs in the real app. Boots free roam in Chrome (own Vite, this checkout), toggles filming
// mode, cycles the four rigs, checks slow-mo scales the sim clock, records 3 s and checks the blob.
// USAGE: node test/film-record-cdp.mjs [--headed]     Not in npm test (browser; the orchestrator runs it).
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, freePort, startVite, jsOrThrow, until } from './lib/cdp.mjs'
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HTTP, 15000)
const { cleanup } = launchChrome(`http://localhost:${HTTP}/index.html?nomenu=1&seed=6`, { port: CDP, headed: process.argv.includes('--headed') })
const c = await connect({ port: CDP })
const errors = []
c.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
c.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
const js = e => jsOrThrow(c, e)
let bad = 0
const check = (ok, m) => { console.log(ok ? '  ok  ' : '  FAIL', m); if (!ok) bad++ }
try {
  check(await until(() => js('window.__rsReady === true'), 120000, 250), 'app booted')
  await sleep(3000)
  await js('window.__film.setOn(true)')
  check(await js('document.body.classList.contains("ui-hidden") && document.body.classList.contains("filming")'), 'filming mode: HUD off')
  for (const rig of ['chase', 'tripod', 'orbit', 'fly']) {
    await js(`window.__film.setRig("${rig}")`); await sleep(700)
    const p0 = await js('JSON.stringify(window.__cam().position)'); await sleep(700); const p1 = await js('JSON.stringify(window.__cam().position)')
    console.log(`  ${rig}: camera ${p1}`)
    check(await js('isFinite(window.__cam().position.x + window.__cam().position.y + window.__cam().position.z)'), `${rig}: camera pose finite`)
    if (rig === 'orbit') check(p0 !== p1, 'orbit: camera moves')
    if (rig === 'tripod') check(p0 === p1, 'tripod: camera stays put')
  }
  await js('window.__film.setRig("chase")')
  const rate = async scale => { await js(`window.__film.scale = ${scale}`); const t0 = await js('window.__simT()'); await sleep(2000); return ((await js('window.__simT()')) - t0) / 2 }
  const full = await rate(1), slow = await rate(0.25)
  check(slow < full * 0.45 && slow > full * 0.1, `slow-mo: sim ran ${slow.toFixed(2)}x at scale 0.25 (full ${full.toFixed(2)}x)`)
  await js('window.__film.paused = true'); const tp = await js('window.__simT()'); await sleep(1000)
  check(Math.abs((await js('window.__simT()')) - tp) < 0.02, 'pause: sim clock frozen')
  await js('window.__film.paused = false; window.__film.scale = 1')
  await js('window.__film.toggleRecord()')
  check(await js('window.__film.recording'), 'recording started')
  const dims = await js('(() => { const k = document.querySelector("canvas"); return k.width + "x" + k.height })()')
  check(dims === '1920x1080', `canvas ${dims} while recording`)
  await sleep(3000)
  await js('window.__film.toggleRecord()')
  check(await until(() => js('window.__film.lastBytes > 0'), 10000, 200), 'recording saved')
  const bytes = await js('window.__film.lastBytes')
  check(bytes > 100000, `blob ${(bytes / 1e6).toFixed(2)} MB (3 s)`)
  await js('window.__film.setOn(false)')
  check(await js('!document.body.classList.contains("ui-hidden") && !document.body.classList.contains("filming")'), 'filming off: HUD back')
  check(!errors.length, `no console errors${errors.length ? ': ' + errors[0] : ''}`)
} catch (e) { bad++; console.log('FAIL', e.message) }
cleanup()
console.log(bad ? `film-record-cdp: ${bad} FAIL` : 'film-record-cdp: PASS')
process.exit(bad ? 1 : 0)
