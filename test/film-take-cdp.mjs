// FEAT-391: re-film a replay take headless, one WebM per placed camera, so an agent can iterate on camera angles alone.
// With --take it loads a saved take (the debug panel's "Download take"); without one it records its own: the driving AI
// drives --secs sim-seconds on the test seed and --cams tripods are placed beside the route (12 m to the right, 2.5 m up).
// Per camera it writes cam<N>.png (the paused take at the truck's closest pass) and cam<N>.webm (the whole take through it).
// The take it used is saved as take.json; edit its `cams` ({x, y, z, fov}) and re-run with --take to try new angles.
// USAGE: node test/film-take-cdp.mjs [--take=<take.json>] [--out=<dir>] [--secs=20] [--cams=3] [--headed]
// Not in npm test (browser; the orchestrator runs it). Recording is real-time: a slow frame is a hitch in the clip.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launchChrome, connect, sleep, freePort, startVite, jsOrThrow, until, screenshot } from './lib/cdp.mjs'
import { TAKE_F, takeDuration } from '../src/film-rigs.js'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d
const OUT = arg('out', join(ROOT, 'wip/FEAT-391', new Date().toISOString().replace(/[:.]/g, '-')))
const SECS = +arg('secs', 20), NCAM = +arg('cams', 3), TAKE = arg('take', null)
const take = TAKE ? JSON.parse(readFileSync(TAKE, 'utf8')) : null
const seed = take?.seed || '6'
mkdirSync(OUT, { recursive: true })

const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HTTP, 15000)
const { cleanup } = launchChrome(`http://localhost:${HTTP}/index.html?nomenu=1&seed=${encodeURIComponent(seed)}`,
  { port: CDP, headed: process.argv.includes('--headed'), windowSize: '1600,900' })
const c = await connect({ port: CDP })
const errors = []
c.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text))
c.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
const js = e => jsOrThrow(c, e)
const jsAwait = async (e, timeoutMs = 60000) => {
  const m = await c.cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, { timeoutMs })
  if (m.result?.exceptionDetails) throw new Error(`${m.result.exceptionDetails.text} in ${e.slice(0, 80)}`)
  return m.result?.result?.value
}
const simFor = async s => { const t0 = await js('window.__simT()'); return until(async () => (await js('window.__simT()')) - t0 >= s, s * 4000 + 30000, 250) }
let bad = 0
const check = (ok, m) => { console.log(ok ? '  ok  ' : '  FAIL', m); if (!ok) bad++ }
try {
  check(await until(() => js('window.__rsReady === true'), 120000, 250), 'app booted')
  await sleep(3000)
  if (take) check(await js(`window.__film.loadTake(${JSON.stringify(take)})`), `loaded ${TAKE}`)
  else {
    // Record a take: the driving AI drives, the take records the drawn truck, then tripods go beside the route.
    await js('window.__film.toggleTake(); window.__autoDrive.setOn(true)')
    await simFor(SECS)
    await js('window.__film.toggleTake(); window.__autoDrive.setOn(false)')
    await js(`(() => { const f = window.__film, F = ${TAKE_F}, n = f.frames.length / F
      for (let k = 0; k < ${NCAM}; k++) {
        const i = Math.floor(n * (k + 1) / (${NCAM} + 1)) * F, fr = f.frames
        const vx = fr[i + 8], vz = fr[i + 10], l = Math.hypot(vx, vz) || 1, x = fr[i + 1] - vz / l * 12, z = fr[i + 3] + vx / l * 12
        f.cams.push({ x, y: window.terrain(x, z) + 2.5, z, fov: 40 })
      } })()`)
  }
  const t = await js('window.__film.takeJSON()')
  writeFileSync(join(OUT, 'take.json'), JSON.stringify(t))
  const dur = takeDuration(t.frames), n = t.frames.length / TAKE_F
  const F = t.frames, p0 = [F[1], F[3]], pN = [F[F.length - TAKE_F + 1], F[F.length - TAKE_F + 3]]
  const moved = Math.hypot(pN[0] - p0[0], pN[1] - p0[1])
  check(n > 30 && dur > 1, `take: ${n} frames, ${dur.toFixed(1)} s, ${(JSON.stringify(t).length / 1e3).toFixed(0)} KB, truck moved ${moved.toFixed(0)} m`)
  check(t.cams.length > 0, `${t.cams.length} placed cameras`)

  // Replay holds the sim: the live sim clock stands still while the take plays.
  await js('window.__film.useCam(0); window.__film.paused = false; window.__film.restart()')
  const s0 = await js('window.__simT()'); await sleep(1500)
  check(await js('window.__film.replayOn') && Math.abs((await js('window.__simT()')) - s0) < 0.02, 'replay: sim held while the take plays')

  // A still per camera at the truck's closest pass (paused take), then the whole take through each camera.
  for (let i = 0; i < t.cams.length; i++) {
    const cam = t.cams[i]
    let best = 0, bd = Infinity
    for (let k = 0; k < F.length; k += TAKE_F) { const d = Math.hypot(F[k + 1] - cam.x, F[k + 3] - cam.z); if (d < bd) { bd = d; best = F[k] } }
    await js(`window.__film.useCam(${i}); window.__film.paused = true; window.__film.playT = ${best}; window.__film.setReplay(true)`)
    await sleep(2500)   // aim settles, ground streams in round the posed truck
    await screenshot(c, join(OUT, `cam${i + 1}.png`))
    console.log(`  cam${i + 1}: (${cam.x.toFixed(1)}, ${cam.y.toFixed(1)}, ${cam.z.toFixed(1)}) fov ${cam.fov}, closest ${bd.toFixed(1)} m at ${best.toFixed(1)} s`)
  }
  for (let i = 0; i < t.cams.length; i++) {
    await js(`window.__shotBlob = undefined; window.__film.shoot(${i}).then(b => { window.__shotBlob = b })`)
    check(await until(() => js('window.__shotBlob !== undefined'), dur * 3000 + 60000, 500), `cam${i + 1}: take shot`)
    const size = await js('window.__shotBlob ? window.__shotBlob.size : 0'), CH = 512 << 10, parts = []   // small chunks: a multi-MB CDP reply dropped the socket (orchestrator run 12-19)
    for (let off = 0; off < size; off += CH) {
      parts.push(Buffer.from(await jsAwait(`(async () => { const u = new Uint8Array(await window.__shotBlob.slice(${off}, ${off + CH}).arrayBuffer()); let s = ''
        for (let k = 0; k < u.length; k += 32768) s += String.fromCharCode.apply(null, u.subarray(k, k + 32768)); return btoa(s) })()`), 'base64'))
    }
    writeFileSync(join(OUT, `cam${i + 1}.webm`), Buffer.concat(parts))
    check(size > 100000, `cam${i + 1}.webm ${(size / 1e6).toFixed(1)} MB`)
  }
  await js('window.__film.setOn(false)')
  check(await js('!window.__film.replayOn'), 'filming off ends the replay')
  check(!errors.length, `no console errors${errors.length ? ': ' + errors[0] : ''}`)
} catch (e) { bad++; console.log('FAIL', e.message) }
cleanup()
console.log(`  output: ${OUT}`)
console.log(bad ? `film-take-cdp: ${bad} FAIL` : 'film-take-cdp: PASS')
process.exit(bad ? 1 : 0)
