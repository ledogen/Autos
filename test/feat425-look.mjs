// FEAT-425 browser look (rainy-day script, not a gate). From a checkout's root:
//   tools/chrome-slot.sh node test/feat425-look.mjs --out=<dir> [--root=<other checkout>] [--tag=after] [--only=tunnel,dash,cockpit,exit,truck]
// tunnel: a long straight bore by day at Normal, seen from outside its portal, just inside and 60 m inside. --root=<a checkout without
//   the change> --tag=before gives the other half of the pair.
// dash: the parked cockpit view at noon, 20:00 and midnight (DEC-864: in the dark only the markings, needles and lit lamps glow).
// lamps: the cockpit at midnight and noon, headlights off and on (the L key), no warning light and check engine (FEAT-434), a crop of the
//   dash at 2x beside each frame, and the shader programs built by the toggles, which must be 0 (not in the default set).
// exit: the bore's far mouth coming up out of the dark, 200 to 80 m off, zoomed in (not in the default set).
// truck: the parked truck from its right side and from behind, by day (not in the default set).
// cockpit: the driving AI from the same spot in the cockpit view, printing the eye's offset from its mark (cm: right, up, back) each second.
import { join, dirname, resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, until, startVite, jsOrThrow, screenshot, freePort, keyEvent } from './lib/cdp.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const ROOT = resolve(arg('root', join(dirname(fileURLToPath(import.meta.url)), '..'))), OUT = arg('out', 'wip/feat-425'), TAG = arg('tag', 'after')
const ONLY = arg('only', 'tunnel,dash,cockpit').split(','), SEED = arg('seed', '675325687')
mkdirSync(OUT, { recursive: true })

// The bore whose tube shows the most of itself down its own axis from the mouth: the longest reach before the centerline leaves an 8 m tube.
const { road } = buildRoadRegion(SEED)
let best = null
for (const [k, e] of road._network) for (const sp of e.tunnelSpans ?? []) for (const dir of [1, -1]) {
  const s0 = dir > 0 ? sp.s0 : sp.s1, at = s => road.runPointAt(k, s0 + dir * s), L = sp.s1 - sp.s0
  if (road.isMouth && !road.isMouth(k, s0)) continue
  const a = at(0), b = at(Math.min(L, 60)), n = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / n, uz = (b.z - a.z) / n
  let reach = 0
  for (; reach < L; reach += 4) { const q = at(reach); if (Math.abs((q.x - a.x) * uz - (q.z - a.z) * ux) > 6) break }
  if (!best || reach > best.reach) best = { k, s0, dir, reach, L, ux, uz }
}
if (!best) throw new Error(`seed ${SEED} has no open bore`)
console.log(`seed ${SEED}: bore ${best.k} ${best.L.toFixed(0)} m long, ${best.reach} m in sight`)
const pose = (s) => {   // on the lane's centerline, s m past the portal, looking down the bore
  const p = road.runPointAt(best.k, best.s0 + best.dir * s), g = road.runProfile(best.s0 + best.dir * s, best.k)
  return { x: p.x, y: g.gradeY + 1.8, z: p.z, yaw: Math.atan2(-best.ux, -best.uz) }
}
if (process.argv.includes('--site')) process.exit(0)

const http = await freePort(), cdp = await freePort()
await startVite(ROOT, http)
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1280,720' })
const errors = []
try {
  const client = await connect({ port: cdp }), js = e => jsOrThrow(client, e)
  client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
  client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `http://localhost:${http}/index.html?nomenu=1&prof=1&seed=${SEED}` })
  if (!await until(() => js('window.__rsReady === true'), 120000)) throw new Error('never ready')
  await js('window.__q("Normal"); window.sky.setTimeOfDay(12); true')
  const out = pose(-20)
  await js(`window.__ok = false; window.__teleport(${out.x}, ${out.z}, ${out.yaw}).then(() => { window.__ok = true })`)
  if (!await until(() => js('window.__ok'), 60000)) throw new Error('never seated')
  await sleep(4000)
  if (ONLY.includes('tunnel')) {
    for (const [name, s] of [['1-outside', -20], ['2-mouth', 5], ['3-inside', 60]]) {
      const e = pose(s)
      await js(`window.__view(${e.x}, ${e.y}, ${e.z}, ${e.yaw}, 0)`); await sleep(9000)   // the exposure opens on a 6 s time constant (DEC-262)
      await screenshot(client, join(OUT, `${TAG}-tunnel-${name}.png`)); console.log('wrote', name)
    }
    await js('window.__chase()')
  }
  if (ONLY.includes('exit')) {
    await js('window.__fov = window.__cam().fov; true')
    for (const d of [200, 180, 160, 140, 125, 110, 80]) {
      const e = pose(best.L - d)
      await js(`window.__view(${e.x}, ${e.y}, ${e.z}, ${e.yaw}, 0); window.__cam().fov = 12; window.__cam().updateProjectionMatrix()`); await sleep(d === 200 ? 12000 : 4000)
      await screenshot(client, join(OUT, `${TAG}-exit-${String(d).padStart(3, '0')}m.png`)); console.log('wrote exit', d)
    }
    await js('window.__cam().fov = window.__fov; window.__cam().updateProjectionMatrix(); window.__chase()')
  }
  if (ONLY.includes('truck')) {
    const v = JSON.parse(await js('JSON.stringify(window.__vs.position)')), fx = -Math.sin(out.yaw), fz = -Math.cos(out.yaw)
    for (const [name, side, back] of [['side', 5, 0], ['behind', 4, 4]]) {   // m right of the truck, m behind it
      const x = v.x - fz * side - fx * back, z = v.z + fx * side - fz * back
      await js(`window.__view(${x}, ${v.y + 1}, ${z}, ${Math.atan2(x - v.x, z - v.z)}, ${-0.8 / Math.hypot(side, back)})`); await sleep(5000)
      await screenshot(client, join(OUT, `${TAG}-truck-${name}.png`)); console.log('wrote truck', name)
    }
    await js('window.__chase()')
  }
  if (['dash', 'lamps', 'cockpit'].some(o => ONLY.includes(o))) {
    for (let i = 0; i < 2; i++) { await keyEvent(client, 'c', true); await keyEvent(client, 'c', false); await sleep(200) }
  }
  if (ONLY.includes('dash')) {
    for (const h of [12, 20, 0]) {
      await js(`window.sky.setTimeOfDay(${h}); true`); await sleep(9000)
      await screenshot(client, join(OUT, `${TAG}-dash-${String(h).padStart(2, '0')}h.png`)); console.log('wrote dash', h)
    }
    await js('window.sky.setTimeOfDay(12); true')
  }
  if (ONLY.includes('lamps')) {
    const key = async (k) => { await keyEvent(client, k, true); await keyEvent(client, k, false); await sleep(1500) }
    const programs = () => js('window.__renderer().info.programs.map(p => p.id).join()')
    const shot = async (name) => {
      await screenshot(client, join(OUT, `${TAG}-${name}.png`))
      const { result: { data } } = await client.cmd('Page.captureScreenshot', { format: 'png', clip: { x: 340, y: 380, width: 600, height: 340, scale: 2 } })
      writeFileSync(join(OUT, `${TAG}-${name}-crop.png`), Buffer.from(data, 'base64')); console.log('wrote', name)
    }
    // The parked truck's BRAKE lamp is on; for a dash with no lamp lit the handbrake reads as off for the second a shot takes.
    const noBrake = (on) => js(on ? "Object.defineProperty(window.__vs, 'handbrake', { configurable: true, get: () => false, set () {} }); true"
      : "Object.defineProperty(window.__vs, 'handbrake', { configurable: true, enumerable: true, writable: true, value: true }); true")
    const built = []
    for (const [when, h] of [['night', 0], ['day', 12]]) {
      await js(`window.sky.setTimeOfDay(${h}); true`); await sleep(9000)
      const was = await programs()
      for (const lights of ['off', 'low', 'high']) {
        await noBrake(true); await js("window.__damage.set('engine', 1); true"); await sleep(500)
        if (lights !== 'high') await shot(`${when}-lights-${lights}-no-warning`)
        await js("window.__damage.set('engine', 0.4); true"); await sleep(500)
        if (lights !== 'high') await shot(`${when}-lights-${lights}-check-engine`)
        await noBrake(false)
        await key('l')   // off, low, high, off
      }
      const old = new Set(was.split(',')), now = (await programs()).split(',')
      built.push(now.filter(p => !old.has(p)).length)
    }
    await js("window.sky.setTimeOfDay(0); window.__damage.flat[0] = true; window.__vs.fuel.gal = 2; true"); await sleep(9000)
    await shot('night-lights-off-engine-flat-fuel')
    console.log(`programs built by the headlight toggles: night ${built[0]}, day ${built[1]}`)
    if (built.some(Boolean)) errors.push('a headlight toggle built a shader program')
  }
  if (ONLY.includes('cockpit')) {
    await js('window.__autoDrive.setOn(true)')
    for (let i = 0; i < 24; i++) {
      await sleep(1000)
      console.log(i, await js(`(() => { const c = window.__cam(), v = window.__vs, p = c.position.clone().sub(v.position).applyQuaternion(v.quaternion.clone().invert())
        return JSON.stringify({ kmh: Math.round(v.velocity.length() * 3.6), yaw: +v.angularVelocity.y.toFixed(2), cm: [p.x + 0.355, p.y - 0.749, p.z - 0.32].map(q => +(q * 100).toFixed(1)) }) })()`))
      if (i % 4 === 3) await screenshot(client, join(OUT, `${TAG}-cockpit-${String(i).padStart(2, '0')}.png`))
    }
  }
} catch (e) { errors.push(e.stack) } finally { cleanup() }
console.log(errors.length ? `ERRORS (${errors.length}):\n${[...new Set(errors)].slice(0, 8).join('\n')}` : 'no console errors')
process.exit(errors.length ? 1 : 0)
