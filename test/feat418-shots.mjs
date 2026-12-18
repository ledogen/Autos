// FEAT-418 picture driver (rainy-day script, not a gate):
//   node test/feat418-shots.mjs --out=<dir> [--root=<checkout>] [--looks=0,1,2,3,4] [--cdp=<port>] [--headed]
// Serves <root> (default THIS checkout) with its own Vite, boots ?nomenu=1&seed=6 and starts a story run on seed 6 with
// the tutorial skipped, as test/feat414-shots.mjs does (seed 6 is the test seed: pictures, not "the world"). Then, for
// each ground look (src/terrain.js GROUND_LOOKS, flipped live through window.__groundLook — the same switch as the
// debug menu), it shoots the SAME places: the truck's roadside from the chase cam, and a dirt, a rock and a grass spot
// found near the spawn, each near (freecam 1.8 m up, 5 m off) and mid (8 m up, 30 m off), at 13:00 and golden hour
// (19:15). 1600x900. Per shot it records the frame's draw calls + triangles (all passes, averaged over 30 frames) and
// the compiled program count into <out>/stats.json; a program count that grows after the first look's pass is a
// recompile and fails the run, as do console errors (<out>/console.txt).
// --root=<main checkout> --looks=0 shoots main's look for the grass before/after (main has no __groundLook).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, until, sleep, jsOrThrow, screenshot, startVite, freePort } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const ROOT = resolve(arg('root', join(dirname(fileURLToPath(import.meta.url)), '..')))
const out = arg('out', 'wip/feat-418/shots')
const CDP = +arg('cdp', 9418)
const LOOKS = arg('looks', '0,1,2,3,4').split(',').map(Number)
const NAMES = ['current', 'bands', 'fade-near', 'sharp-maps', 'fade-near-gravel']
mkdirSync(out, { recursive: true })
const HTTP = await freePort()
await startVite(ROOT, HTTP)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', headed: args.includes('--headed') })
const client = await connect({ port: CDP })
const js = e => jsOrThrow(client, e)
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const frames = (n) => sleep(n * 25)
const errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))

const look = (x, y, z, tx, ty, tz) => js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-(tx - x), -(tz - z))}, ${Math.atan2(ty - y, Math.hypot(tx - x, tz - z))})`)
const ground = (x, z) => js(`window.terrain(${x}, ${z})`)
const hour = (h) => js(`(() => { window.sky._playH = ${h}; window.sky.setTimeOfDay(${h}) })()`)
// Frame totals over every pass (shadow, bake, main): autoReset off, count rAF frames, average.
const info = () => js(`new Promise(res => { const r = window.__renderer(), I = r.info; I.autoReset = false; I.reset(); let n = 0
  const tick = () => { if (++n < 30) return requestAnimationFrame(tick); const o = { calls: Math.round(I.render.calls / n), tris: Math.round(I.render.triangles / n), programs: I.programs.length }
    I.autoReset = true; res(o) }; requestAnimationFrame(tick) })`)
const stats = {}

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=6` })
  if (!await until(() => js('window.__rsReady === true'), 240000)) throw new Error('__rsReady never set')
  // The story run, as test/feat414-shots.mjs: pm-story → seed 6 → hold M to skip the tutorial → close the cards.
  const key = (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k,
    code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : (k === 'Enter' ? 13 : 0) })
  const dlg = () => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')
  await js('window.__settings.playedBefore = true')
  await js('document.getElementById("pm-story").click()')
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
  if (!await until(() => js(live), 240000)) throw new Error('the story run never went live')
  await until(dlg, 10000)
  for (let i = 0; i < 3 && !await js('window.__tutorial().phase === "free"'); i++) { await key('m', true); await sleep(1400); await key('m', false); await sleep(800) }
  if (!await until(() => js('window.__tutorial().phase === "free"'), 10000)) throw new Error('holding M did not skip the tutorial')
  for (let i = 0; i < 30 && (await dlg() || await until(dlg, 800)); i++) { await key('Enter', true); await sleep(80); await key('Enter', false); await sleep(250) }
  await frames(200)   // the ring streams in around the spawn
  const car = await js('window.__car()')
  // The spots: the nearest ground of each kind on a spiral out from the truck, 12 m or more off any road.
  const spots = await js(`(() => { const T = window.__terrain(), R = window.__roadSys(), want = { dirt: g => g.rock < 0.2 && g.green < 0.15, rock: g => g.rock > 0.75, grass: g => g.green > 0.85 }, got = {}
    for (let r = 16; r <= 160 && Object.keys(got).length < 3; r += 8) for (let a = 0; a < 6.283; a += 8 / r) {
      const x = ${car.x} + r * Math.cos(a), z = ${car.z} + r * Math.sin(a), g = T.groundAt(x, z)
      for (const k in want) if (!got[k] && want[k](g) && !R.queryNearest(x, z, 12)) got[k] = { x, z }
    } return got })()`)
  step(`truck (${car.x.toFixed(0)}, ${car.z.toFixed(0)}); spots ${JSON.stringify(spots)}`)
  const views = [['roadside-chase', null, null]]
  for (const k of ['dirt', 'rock', 'grass']) if (spots[k]) views.push([`${k}-near`, spots[k], 5], [`${k}-mid`, spots[k], 30])
  else step(`no ${k} spot within 160 m: skipped`)

  for (const n of LOOKS) {
    if (n !== 0 || await js('typeof window.__groundLook === "function"')) await js(`window.__groundLook(${n})`)
    await frames(240)   // the far atlas re-bakes (4 chunks/frame) and, for the gravel look, the props re-scatter
    for (const [h, tag] of [[13, 'day'], [19.25, 'golden']]) {
      await hour(h); await frames(120)   // the auto exposure settles
      for (const [name, p, back] of views) {
        if (!p) await js('window.__chase()')
        else {
          const dx = p.x - car.x, dz = p.z - car.z, L = Math.hypot(dx, dz) || 1, cx = p.x - dx / L * back, cz = p.z - dz / L * back
          await look(cx, await ground(cx, cz) + (back > 10 ? 8 : 1.8), cz, p.x, await ground(p.x, p.z), p.z)
        }
        await frames(40)
        const file = `${NAMES[n]}--${name}--${tag}.png`
        await screenshot(client, join(out, file))
        ;(stats[`${name}--${tag}`] ??= {})[NAMES[n]] = await info()
        step(`wrote ${file}`)
      }
    }
    // Every look walks the same views, so after the first pass a recompile is a program count that grew.
    const programs = await js('window.__renderer().info.programs.length')
    ;(stats.programsAfterLook ??= {})[NAMES[n]] = programs
    if (n !== LOOKS[0] && programs !== stats.programsAfterLook[NAMES[LOOKS[0]]]) {
      console.error(`FAIL: ${NAMES[n]} compiled new programs: ${JSON.stringify(stats.programsAfterLook)}`); process.exitCode = 1
    }
  }
} catch (e) {
  console.error(`FAIL: ${e.message}`)
  process.exitCode = 1
} finally {
  writeFileSync(join(out, 'stats.json'), JSON.stringify(stats, null, 1) + '\n')
  writeFileSync(join(out, 'console.txt'), errors.join('\n') + '\n')
  if (errors.length) { console.error(`FAIL: ${errors.length} console error(s), first: ${errors[0]?.slice(0, 300)}`); process.exitCode = 1 }
  else step('no console errors')
  client.close?.()
  cleanup()
}
process.exit(process.exitCode ?? 0)
