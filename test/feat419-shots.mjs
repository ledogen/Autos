// FEAT-419 picture driver (rainy-day script, not a gate): node test/feat419-shots.mjs --out=<dir> [--root=<checkout>] [--cdp=<port>] [--headed]
// Serves <root> (default THIS checkout) with its own Vite, boots ?nomenu=1&seed=6 and starts a story run on seed 6 with the
// tutorial skipped (modelled on FEAT-414's driver; seed 6 is the test seed: pictures, not "the world"). Seats the truck on the
// road in front of a trailer home and, at noon (control), dusk 20:45, 22:30 full moon, 22:30 new moon and 23:30 new moon (the
// windows out, only the porch lamp), shoots: the sky above the truck (55° up), the clouds right overhead (80° up), and the
// house from the road. Before/after: run once with --root=<main checkout> --out=<dir>/before, once here --out=<dir>/after.
// 1600x900. Console errors are written to <out>/console.txt and fail the run.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, until, sleep, jsOrThrow, screenshot, startVite, freePort } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const ROOT = args.find(a => a.startsWith('--root='))?.slice(7) ?? join(dirname(fileURLToPath(import.meta.url)), '..')
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? 'wip/feat-419/after'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9419)
mkdirSync(out, { recursive: true })
const HTTP = await freePort()
await startVite(ROOT, HTTP)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', headed: args.includes('--headed') })
const client = await connect({ port: CDP })
const js = e => jsOrThrow(client, e)
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const frames = (n) => sleep(n * 25)   // ~n frames at a headless 40 fps; the scene only has to settle
const errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))

const seat = async (x, z, h) => {
  await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}).then(() => { window.__seated = true })`)
  if (!await until(() => js('window.__seated'), 30000)) throw new Error(`teleport to (${x.toFixed(0)}, ${z.toFixed(0)}) never seated`)
  await frames(60)
}
// Freecam at (x, y, z) looking at (tx, ty, tz). Freecam forward at yaw ψ is (−sinψ, 0, −cosψ).
const look = (x, y, z, tx, ty, tz) => js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-(tx - x), -(tz - z))}, ${Math.atan2(ty - y, Math.hypot(tx - x, tz - z))})`)
const ground = (x, z) => js(`window.terrain(${x}, ${z})`)
// One framing: let the comets run a moment, shoot.
const sheet = async (name) => {
  await frames(20)
  await screenshot(client, join(out, `${name}.png`))
  step(`wrote ${name}.png`)
}
const hour = (h) => js(`(() => { window.sky._playH = ${h}; window.sky.setTimeOfDay(${h}) })()`)

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=6` })
  if (!await until(() => js('window.__rsReady === true'), 240000)) throw new Error('__rsReady never set')
  // Free roam posts no jobs, so no POI carries `jobs` and no orange curtain stands: start a story run the way
  // test/cdp-smoke.mjs 'story' does (pm-story → seed 6 → hold M to skip the tutorial → close the skip's cards).
  const key = (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k,
    code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : (k === 'Enter' ? 13 : 0) })
  const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
  await js('window.__settings.playedBefore = true')   // FEAT-184: a played-before browser skips on one hold, no confirm
  await js('document.getElementById("pm-story").click()')
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
  if (!await until(() => js(live), 240000)) throw new Error('the story run never went live')
  await until(dlg, 10000)   // the firing
  for (let i = 0; i < 3 && !await js('window.__tutorial().phase === "free"'); i++) { await key('m', true); await sleep(1400); await key('m', false); await sleep(800) }
  if (!await until(() => js('window.__tutorial().phase === "free"'), 10000)) throw new Error(`holding M did not skip the tutorial (phase ${await js('window.__tutorial().phase')})`)
  for (let i = 0; i < 30 && (await dlg() || await until(dlg, 800)); i++) { await key('Enter', true); await sleep(80); await key('Enter', false); await sleep(250) }
  step('story run live, tutorial skipped')
  const shots = []
  // A trailer home (mom's, Larry's or a residence): the only model with a porch lamp (data/prop-models.js porchLamp).
  const house = await js(`(() => { const q = window.__poi().list().find(q => q.modelKey === 'trailerHomeA' && !q.hidden)
    return q && { x: q.x, z: q.z, rx: q.roadX, rz: q.roadZ, type: q.type } })()`)
  if (!house) throw new Error('no trailer home in this region')
  step(`house: ${house.type} at (${house.x.toFixed(0)}, ${house.z.toFixed(0)})`)
  // The truck on the road in front of it, facing along the road (any heading: the sky shots look up over it).
  const dx = house.rx - house.x, dz = house.rz - house.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L
  await seat(house.rx + ux * 4, house.rz + uz * 4, Math.atan2(uz, -ux))
  const tp = await js('window.__car()')
  const T = tp ?? { x: house.rx + ux * 4, y: await ground(house.rx + ux * 4, house.rz + uz * 4) + 1, z: house.rz + uz * 4 }
  for (const [tag, h, moon] of [['noon', 13, 0.5], ['dusk-2045', 20.75, 0.5], ['night-2230-full', 22.5, 0.5], ['night-2230-new', 22.5, 0], ['night-2330-new', 23.5, 0]]) {
    await js(`window.sky.setMoonCycle(${moon})`)
    await hour(h)
    await frames(200)   // the auto exposure settles
    // The sky above the truck: 8 m behind it and 3 m up, looking 55° up over it.
    await look(T.x + ux * 8, T.y + 3, T.z + uz * 8, T.x - ux * 10, T.y + 3 + 18 * Math.tan(55 * Math.PI / 180), T.z - uz * 10)
    await sheet(`sky-${tag}`)
    // Straight up-ish (80°): the clouds right over the player.
    await look(T.x, T.y + 2, T.z, T.x - ux * 2, T.y + 2 + 2 * Math.tan(80 * Math.PI / 180), T.z - uz * 2)
    await sheet(`zenith-${tag}`)
    // The house from the road: 18 m out past the road point, eye 1.6 m.
    const cx = house.rx + ux * 18, cz = house.rz + uz * 18
    await look(cx, await ground(cx, cz) + 1.6, cz, house.x, await ground(house.x, house.z) + 2, house.z)
    await sheet(`house-${tag}`)
  }
} catch (e) {
  console.error(`FAIL: ${e.message}`)
  process.exitCode = 1
} finally {
  writeFileSync(join(out, 'console.txt'), errors.join('\n') + '\n')
  if (errors.length) { console.error(`FAIL: ${errors.length} console error(s), first: ${errors[0]?.slice(0, 300)}`); process.exitCode = 1 }
  else step('no console errors')
  client.close?.()
  cleanup()
}
process.exit(process.exitCode ?? 0)
