// test/look-hold-cdp.mjs — FEAT-420 rainy-day repro (not a gate): does a mouse-dragged chase view HOLD with the truck at rest?
//
// Boots the real app (own Vite, this checkout) in free roam on the test seed, waits for the truck to sit still, drags the
// view ~90° with the left mouse, releases, and logs every 0.25 s for 5 s: throttle, brake, handbrake, parked, speed and the
// camera's yaw off "behind the truck". Then presses W and checks the view comes back. Optional scenario: `--hold=s` keeps
// S (brake / reverse) down through the wait, `--hold=space` the handbrake.
//
// USAGE: CHROME_SLOTS=1 node test/look-hold-cdp.mjs [--headed] [--hold=s|space] [--drive] [--story] [--manual]

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHROME, launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'
import { goLive, pageCtl, skipOpening } from './lib/story-boot.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
if (!(await import('node:fs')).existsSync(CHROME)) { console.log(`SKIP (no Chrome at ${CHROME})`); process.exit(0) }
const hold = (process.argv.find(a => a.startsWith('--hold=')) ?? '').slice(7)
const [HTTP, CDP] = [await freePort(), await freePort()]
const vite = await startVite(ROOT, HTTP, 15000)
const { cleanup } = launchChrome('about:blank', { port: CDP, headed: process.argv.includes('--headed') })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(r.err); return r.val }
const key = (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code: k === ' ' ? 'Space' : `Key${k.toUpperCase()}` })
const mouse = (type, x, y) => client.cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
const deg = r => (r * 180 / Math.PI).toFixed(1)
// The camera's yaw off "behind the truck" (rad, wrapped), and the pedals.
const sample = () => js(`(() => { const v = window.__vs, c = window.__cam().position, q = v.quaternion
  const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y))   // body −Z in world
  const behind = Math.atan2(-fx, -fz), cam = Math.atan2(c.x - v.position.x, c.z - v.position.z)
  return { off: Math.atan2(Math.sin(cam - behind), Math.cos(cam - behind)), thr: v.throttle, brk: v.brake, hb: !!v.handbrake,
    parked: !!v.parked, box: v.drivetrain?.mGear != null ? 'manual g' + v.drivetrain.mGear : 'auto', spd: Math.hypot(v.velocity.x, v.velocity.z) } })()`)
const fmt = s => `${s.box}  off ${deg(s.off).padStart(6)}°  thr ${s.thr.toFixed(2)}  brk ${s.brk.toFixed(2)}  hb ${s.hb}  parked ${s.parked}  v ${s.spd.toFixed(3)} m/s`

let fail = 0
try {
  if (process.argv.includes('--manual')) {   // the M5OD-R1 fitted through the saved setting, then a reload reads it
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html` })
    await until(() => js('!!window.localStorage'), 30000)
    await js(`localStorage.setItem('autos-settings/1', JSON.stringify({ ...JSON.parse(localStorage.getItem('autos-settings/1') || '{}'), gearbox: 'manual' }))`)
  }
  if (process.argv.includes('--story')) { const ctl = pageCtl(client); await goLive(client, ctl, { port: HTTP, seed: 6 }); await skipOpening(ctl) }
  else {
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=6` })
    if (!await until(() => js('window.__rsReady === true'), 120000)) throw new Error('world never readied')
  }
  await until(async () => (await sample()).spd < 0.05, 20000)
  await sleep(1500)
  if (process.argv.includes('--drive')) {   // drive off, stop on the brake, let go of it: the way a player comes to rest
    await key('w', true); await sleep(2500); await key('w', false); await key('s', true)
    await until(async () => (await sample()).spd < 0.3, 10000, 30); if (hold !== 's') await key('s', false)
    for (let i = 0; i < 8; i++) { await sleep(250); console.log('stopping:  ' + fmt(await sample())) }
  }
  console.log('at rest:   ' + fmt(await sample()))
  if (hold) await key(hold === 'space' ? ' ' : hold, true)
  await sleep(500)
  // Drag left ~300 px (0.005 rad/px → ~86°), in 20 steps, then release.
  const [x0, y0] = [700, 450]
  await mouse('mousePressed', x0, y0)
  for (let i = 1; i <= 20; i++) { await mouse('mouseMoved', x0 - 15 * i, y0); await sleep(16) }
  await mouse('mouseReleased', x0 - 300, y0)
  const s0 = await sample(); console.log('released:  ' + fmt(s0))
  let last = s0
  for (let t = 0.25; t <= 5.001; t += 0.25) { await sleep(250); last = await sample(); console.log(`t ${t.toFixed(2)} s: ` + fmt(last)) }
  if (hold) await key(hold === 'space' ? ' ' : hold, false)
  const held = Math.abs(last.off) > Math.abs(s0.off) - 0.1 && Math.abs(s0.off) > 1
  console.log(held ? 'PASS  the view held at rest' : `FAIL  the view did not hold (${deg(s0.off)}° → ${deg(last.off)}°)`)
  if (!held) fail++
  // Drive: W for 1.5 s, the view should come back behind the truck.
  await key('w', true); await sleep(1500); await key('w', false); await sleep(1000)
  const d = await sample(); console.log('drove:     ' + fmt(d))
  const back = Math.abs(d.off) < 0.35
  console.log(back ? 'PASS  driving re-centred the view' : `FAIL  driving left the view at ${deg(d.off)}°`)
  if (!back) fail++
} catch (e) { console.log('ERROR ' + e.message); fail++ } finally { cleanup(); vite.kill?.() }
process.exit(fail ? 1 : 0)
