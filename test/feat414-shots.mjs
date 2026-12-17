// FEAT-414/415 picture driver (rainy-day script, not a gate): node test/feat414-shots.mjs --out=<dir> [--cdp=<port>] [--headed]
// Serves THIS checkout with its own Vite, boots ?nomenu=1&seed=6 and starts a story run on seed 6 with the tutorial skipped (the test seed: pictures, not "the world"; free roam posts no jobs), and shoots
// every guidance look (gps.js GUIDE_LOOKS: flat, wind, wind-earthy) at the same framings, so the sheet compares like with
// like: a pump's zone, a job giver's parking spot, the start circle after accepting (with the flat start arrow), the job's
// guidance from the chase cam (chevrons + junction arrow), the junction arrow up close, the camera passing THROUGH it
// (0 m, 2 m, 4 m: the art pass's cyan flood), the destination, and the guidance at night. 1600x900. Console errors
// (a shader that fails to compile) are written to <out>/console.txt and fail the run.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, until, sleep, jsOrThrow, screenshot, startVite, freePort } from './lib/cdp.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? 'wip/feat-414/shots'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9414)
mkdirSync(out, { recursive: true })
const HTTP = await freePort()
await startVite(ROOT, HTTP)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', headed: args.includes('--headed') })
const client = await connect({ port: CDP })
const js = e => jsOrThrow(client, e)
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const frames = (n) => sleep(n * 25)   // ~n frames at a headless 40 fps; the scene only has to settle
const LOOKS = ['flat', 'wind', 'wind-earthy']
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
// One framing, every look: set the look, let the comets run a moment, shoot.
const sheet = async (name) => {
  for (const L of LOOKS) {
    await js(`window.__gpsSys().setLook(${JSON.stringify(L)})`)
    await frames(20)
    await screenshot(client, join(out, `${name}-${L}.png`))
  }
  step(`wrote ${name}-{${LOOKS.join(',')}}.png`)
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
  await hour(13)
  step(`story run live, tutorial skipped, ${await js('window.__map2d()._getPois().filter(q => q.jobs).length')} job givers`)

  // A pump: the blue zones beside the island, from the road.
  const pump = await js(`(() => { const q = window.__poi().list().find(q => q.type === 'gasStation' && !q.hidden); return q && { x: q.x, z: q.z, rx: q.roadX, rz: q.roadZ } })()`)
  // A job giver with a parking spot: the orange curtain.
  const giver = await js(`(() => { const all = window.__map2d?.()._getPois?.() ?? window.__poi().list()   // the smoke's list: it carries jobs
    const ok = q => q.jobs && !q.drop && !q.hidden && q.type !== 'gasStation' && q.type !== 'expeditionCamp'
    const q = all.find(q => ok(q) && q.park) ?? all.find(ok)
    if (!q) return null; const s = q.park ? window.__towSeat(q) : { x: q.roadX, z: q.roadZ, heading: 0 }; return { id: q.id, x: q.x, z: q.z, rx: q.roadX, rz: q.roadZ, sx: s.x, sz: s.z, h: s.heading } })()`)
  if (!giver) throw new Error('no job giver with a parking spot in this region')

  for (const [name, p, tx, tz] of [['pump', pump, pump?.x, pump?.z], ['park-spot', giver, giver.sx, giver.sz]]) {
    if (!p) { step(`${name}: none in this region, skipped`); continue }
    await seat(p.rx + (p.rx - tx) * 0.5 + 3, p.rz + (p.rz - tz) * 0.5 + 3, 0)   // the truck out of frame, the place streamed
    const dx = p.rx - tx, dz = p.rz - tz, L = Math.hypot(dx, dz) || 1, cx = tx + dx / L * 22, cz = tz + dz / L * 22
    await look(cx, await ground(cx, cz) + 6, cz, tx, await ground(tx, tz) + 1, tz)
    await sheet(name)
  }

  // Accept a job at the giver: the green start circle and the flat start arrow behind the truck.
  await js('window.__chase()')
  await seat(giver.sx, giver.sz, giver.h)
  const took = await js(`(() => { const M = window.__mission(), g = (window.__map2d?.()._getPois?.() ?? window.__poi().list()).find(q => q.id === ${JSON.stringify(giver.id)})
    const m = M.planOffer(g, { rng: Math.random }); if (!m) return false
    M.enterFromPoi(g, [{ id: 'feat414' }], () => m); M.accept(); window.__gpsSys().markStart(); return M.state })()`)
  if (!took) throw new Error('no job planned at the giver')
  if (!await until(() => js('window.__gpsSys()._route?.n > 1 && window.__gpsSys()._startArrow.visible'), 30000)) throw new Error('the GPS never baked a route with a start arrow')
  step(`job taken (${took})`)
  {
    const a = await js('(() => { const p = window.__gpsSys()._startArrow.position; return { x: p.x, y: p.y, z: p.z } })()')
    await look(giver.x + (a.x - giver.x) * 0.5 - 30, a.y + 22, giver.z + (a.z - giver.z) * 0.5 - 30, (giver.x + a.x) / 2, a.y, (giver.z + a.z) / 2)
    await sheet('start-circle')
    await js('window.__chase()')
    await frames(30)
    await sheet('start-chase')
  }

  // The guidance: the truck 60 m before the route's first junction, facing down the route; then the arrow itself.
  const route = await js(`(() => { const r = window.__gpsSys()._route, j = r.junctions[0]
    return { len: r.length, j: j && { s: j.s, i: j.i, ox: j.ox, oz: j.oz } } })()`)
  const pointAt = (s) => js(`(() => { const r = window.__gpsSys()._route; let i = 0; while (i < r.n - 2 && r.cum[i + 1] < ${s}) i++
    const dx = r.px[i + 1] - r.px[i], dz = r.pz[i + 1] - r.pz[i], L = Math.hypot(dx, dz) || 1, f = Math.max(0, Math.min(1, (${s} - r.cum[i]) / (r.cum[i + 1] - r.cum[i] || 1)))
    return { x: r.px[i] + dx * f, y: r.py[i], z: r.pz[i] + dz * f, dx: dx / L, dz: dz / L } })()`)
  const s0 = route.j ? Math.max(30, route.j.s - 60) : Math.min(120, route.len / 3)
  const p0 = await pointAt(s0)
  await seat(p0.x, p0.z, Math.atan2(-p0.dx, -p0.dz))
  await sheet('guide-chase')
  if (route.j) {
    const a = await js('(() => { const p = window.__gpsSys()._arrow.position; return { x: p.x, y: p.y, z: p.z } })()')
    const pin = await pointAt(route.j.s - 2)   // the road's direction into the junction
    for (const [tag, back, up] of [['arrow-20m', 20, 2.0], ['through-arrow-4m', 4, 1.6], ['through-arrow-2m', 2, 1.6], ['through-arrow-0m', 0, 1.6]]) {
      const cx = a.x - pin.dx * back, cz = a.z - pin.dz * back
      await look(cx, a.y + up, cz, a.x + pin.dx * 10, a.y + up, a.z + pin.dz * 10)
      await sheet(tag)
    }
    await js('window.__chase()')
  } else step('the route has no junction: arrow shots skipped')

  // Night (DEC-329: the glow drops to a trace, the headlights light the glyphs).
  await hour(22.5)
  await frames(200)   // the auto exposure settles
  await sheet('guide-night')
  await hour(13)

  // The destination: the ring on the road, or the down arrow over an off-road objective.
  const pe = await pointAt(Math.max(0, route.len - 110))
  await seat(pe.x, pe.z, Math.atan2(-pe.dx, -pe.dz))
  await sheet('destination')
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
