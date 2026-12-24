// FEAT-427 picture driver (rainy-day script, not a gate): tools/chrome-slot.sh node test/feat427-look.mjs --out=<dir>
// The people moving, as strips of frames, drawn by a close camera of the script's own beside the game's: on the tutorial seed
// the manager under the firing, Mom hailing, idle, her wave as the truck parks and as it leaves, her cards' poses, Larry's cards
// and Katie by the fire. Then the cost: µs per person per frame, and at the busiest place the draw calls and frame time with
// the people moving and still, alternating. --only=arrival stops after her wave. Console errors go to <out>/console.txt and fail the run.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, screenshot } from './lib/cdp.mjs'
import { startVite, until, pageCtl, goLive, closeDialogues } from './lib/story-boot.mjs'
import { TUTORIAL } from '../data/tutorial.js'

const arg = (n, d) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), CDP = 9427, out = arg('out', 'wip/feat427')
mkdirSync(out, { recursive: true })
const v = await startVite(ROOT)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
const client = await connect({ port: CDP }), ctl = pageCtl(client), { js, tap } = ctl
const errors = [], only = arg('only', ''), DONE = {}
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
const shot = async (name) => { await screenshot(client, join(out, `${name}.png`)); console.log(`wrote ${name}.png`) }

const poi = (type) => `window.__poi().list().find(q => q.type === '${type}' && !q.hidden)`
const at = (type) => `window.__people().find(f => f.q?.type === '${type}')`
/** `n` frames of person `f`, `every` ms apart, side by side; the camera stands `d` m off, `side` rad round from their front. `during` runs beside it. */
const strip = async (name, f, { n = 8, every = 500, d = 4.6, side = 0.35, during = null } = {}) => {
  const shooting = js(`(async () => {
    const f = ${f}; if (!f?.at) return null
    const R = window.__renderer(), scene = window.__campGear.root.parent.parent, cam = window.__cam().clone(), low = f.pup?.joints?.seated
    cam.fov = 26; cam.near = 0.1; cam.updateProjectionMatrix()
    const a = f.yaw + ${side}, y = f.at.y + (low ? -0.45 : 0)
    cam.position.set(f.at.x - Math.sin(a) * ${d}, y + 0.35, f.at.z - Math.cos(a) * ${d}); cam.lookAt(f.at.x, y + 0.02, f.at.z); cam.updateMatrixWorld()
    const W = R.domElement.width, H = R.domElement.height, w = Math.round(H * 0.62), c = document.createElement('canvas')
    c.width = ${n} * 280; c.height = 452; const g = c.getContext('2d')
    for (let i = 0; i < ${n}; i++) {
      const t0 = performance.now()
      await new Promise(r => requestAnimationFrame(r))
      R.render(scene, cam); g.drawImage(R.domElement, (W - w) / 2, 0, w, H, i * 280, 0, 278, 452)
      await new Promise(r => setTimeout(r, Math.max(0, ${every} - (performance.now() - t0))))
    }
    return c.toDataURL('image/png').split(',')[1] })()`)
  if (during) await during()
  const png = await shooting
  if (!png) { console.log(`${name}: nobody there`); return }
  writeFileSync(join(out, `${name}.png`), Buffer.from(png, 'base64')); console.log(`wrote ${name}.png`)
}
/** The truck in POI expression `q`'s spot, or `back` m short of it. */
const seat = async (q, back = 0) => {
  await js(`(() => { const s = window.__towSeat(${q}); window.__seated = false
    window.__teleport(s.x + ${back} * Math.sin(s.heading), s.z + ${back} * Math.cos(s.heading), s.heading).then(() => { window.__seated = true }) })()`)
  if (!await until(() => js('window.__seated'), 30000)) throw new Error('the teleport never seated')
  await until(() => js('window.__vs.velocity.length() < 0.3'), 10000)
}
const unpark = async () => { if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(300) } }
const park = async () => { await unpark(); await sleep(500); if (!await js('!!window.__vs.parked')) await tap(' ') }
/** Play the game's own cards: `pick` (a function's source) reads them off data/dialogue.js. */
const play = (pick) => js(`import('/data/dialogue.js').then(D => { window.__dlg.play('look-' + performance.now(), (${pick})(D).map(c => ({ speaker: c.speaker, text: c.text, pose: c.pose }))) })`)
const posed = (...keys) => `D => { const all = Object.values(D).find(v => v && v['tut-handover']); return ${JSON.stringify(keys)}.map(k => all[k].find(c => c.pose)) }`
const katie = 'window.__people().find(f => !f.q)'

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await goLive(client, ctl, { port: v.port, seed: TUTORIAL.seed })
  await js(`import('/src/dialogue.js').then(({ DialogueSystem: S }) => { const c = S.prototype.current; S.prototype.current = function () { window.__dlg = this; return c.call(this) } })`)
  await sleep(2500); await strip('01-manager-firing', at('foodVendor'), { n: 5 }); await shot('01-manager-game')
  await closeDialogues(ctl); await sleep(800)
  await js('document.getElementById("tc-play").click()'); await sleep(4000)
  await until(() => js('window.__tutorial().phase === "day"'), 60000); await sleep(2500)
  await strip('02-manager-idle', at('foodVendor'), { every: 1000 })

  await closeDialogues(ctl)
  await seat(poi('momsHouse'), 20); await sleep(3000); await unpark()   // short of her spot: she hails
  await strip('03-mom-hails', at('momsHouse'), { every: 700 })
  // Rolled in from there and braked in her spot, as a player arrives (a teleport into the spot lands parked, and is waved at then).
  await strip('04-mom-wave-arrival', at('momsHouse'), { n: 10, every: 550, during: async () => { await js(`(async () => { const s = window.__towSeat(${poi('momsHouse')}), v = window.__vs
    for (let i = 0; i < 100; i++) { const dx = s.x - v.position.x, dz = s.z - v.position.z, d = Math.hypot(dx, dz); if (d < 1) break
      v.velocity.set(dx / d * 8, v.velocity.y, dz / d * 8); await new Promise(r => setTimeout(r, 50)) }
    v.velocity.set(0, 0, 0) })()`); await tap(' '); console.log('parked:', await js('!!window.__vs.parked')) } }); await shot('04-mom-game')
  if (only === 'arrival') throw DONE
  await closeDialogues(ctl); await sleep(500)
  await strip('05-mom-idle', at('momsHouse'), { n: 10 }); await strip('05-mom-idle-side', at('momsHouse'), { n: 4, side: -1.3, every: 1000 })
  const turn = async () => { await sleep(900); await tap('Enter'); await sleep(150); await tap('Enter') }   // the words whole, then the next card
  await play(posed('tut-handover', 'tut-moms', 'tut-joboffer')); await sleep(200)
  await strip('06-mom-cards', at('momsHouse'), { n: 10, every: 330, during: turn }); await shot('06-mom-card-game')
  await strip('07-mom-card-2-side', at('momsHouse'), { n: 3, side: -1.3 })
  for (let i = 0; i < 4 && await js('window.__dlg.current()?.pose === "crossed"'); i++) { await tap('Enter'); await sleep(200) }
  await sleep(700); await strip('08-mom-card-3', at('momsHouse'), { n: 4 }); await closeDialogues(ctl)
  await strip('09-mom-wave-leaving', at('momsHouse'), { n: 10, every: 450, during: async () => { await unpark()
    await js(`(() => { const h = window.__towSeat(${poi('momsHouse')}).heading; window.__vs.velocity.set(-Math.sin(h) * 7, 0, -Math.cos(h) * 7) })()`) } })
  console.log('the truck left her spot:', await js(`(q => Math.hypot(q.x - window.__vs.position.x, q.z - window.__vs.position.z).toFixed(1) + ' m from the pad')(${poi('momsHouse')})`))

  await seat(poi('larrysHouse')); await park(); await sleep(3500)
  await strip('10-larry-idle', at('larrysHouse'), { n: 6 })
  await play('D => D.LARRY_PACK.slice(0, 2)'); await sleep(200)
  await strip('11-larry-cards', at('larrysHouse'), { n: 10, every: 330, during: turn }); await closeDialogues(ctl)

  const camp = await js(`(() => { const cs = window.__campSys(), c = window.__car(); let best = null
    for (let a = 0; a < 6.28 && !best; a += 0.2) for (let d = 8; d < 60 && !best; d += 4) { const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, g = cs.evaluate(x, z); if (g?.pad) best = { x, z } }
    return best })()`)
  if (camp) {
    await js(`window.__seated = false; window.__teleport(${camp.x}, ${camp.z}, 0).then(() => { window.__seated = true })`)
    await until(() => js('window.__seated'), 30000); await sleep(2500)
    await js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue')?.querySelector('button')?.click()`)
    await sleep(3500); await strip('12-katie', katie, { every: 1000, side: 0.6 }); await shot('12-katie-game')
    await play(posed('tut-katie')); await sleep(900); await strip('13-katie-point', katie, { n: 4, side: 0.6 })
  } else console.log('no camp site near Larry\'s')
  await closeDialogues(ctl)

  // The cost. The busiest place: the most people within 60 m of one of them.
  const busy = await js(`(() => { const P = window.__people().filter(f => f.q && !f.q.hidden && f.at), n = f => P.filter(o => o.at.distanceTo(f.at) < 60).length
    const b = P.sort((a, b) => n(b) - n(a))[0]; window.__busy = b.q; return b.q.type + ', ' + n(b) + ' people within 60 m, ' + P.length + ' in the world' })()`)
  await seat('window.__busy'); await park(); await sleep(4000); await closeDialogues(ctl)
  await js(`(() => { const P = window.__people().filter(f => f.q === window.__busy), a = P[0].yaw, c = P[0].at
    window.__view(c.x - Math.sin(a) * 9, c.y + 2, c.z - Math.cos(a) * 9, a + Math.PI, -0.15) })()`); await sleep(1500)
  console.log('busiest:', busy); await shot('14-busiest')
  const sample = (on) => js(`(async () => { const raf = () => new Promise(r => requestAnimationFrame(r)); let ms = 0, n = 0
    for (const f of window.__people()) { if (!f.pup?.rig) continue; const p = f.pup, C = p.constructor.prototype
      p.show = ${on} ? C.show : function () { C.show.call(this, false) }; p.show(f.near)
      p.update = ${on} ? function (t, dt) { const a = performance.now(); C.update.call(this, t, dt); ms += performance.now() - a; n++ } : () => {} }
    for (let i = 0; i < 30; i++) await raf()
    const R = window.__renderer(), info = R.info; info.autoReset = false; ms = n = 0; info.reset(); const calls = [], gaps = []; let last = performance.now()
    for (let i = 0; i < 240; i++) { await raf(); const t = performance.now(); gaps.push(t - last); last = t; calls.push(info.render.calls); info.reset() }
    info.autoReset = true
    calls.sort((a, b) => a - b); gaps.sort((a, b) => a - b)
    return { moving: n / 240, usEach: n ? +(ms / n * 1000).toFixed(1) : 0, calls: calls[120], msMedian: +gaps[120].toFixed(2), ms99: +gaps[237].toFixed(2) } })()`)
  for (let i = 0; i < 3; i++) for (const on of [false, true]) console.log(on ? 'moving' : 'still ', JSON.stringify(await sample(on)))
} catch (e) { if (e !== DONE) { errors.push(e.stack); console.log(e.stack) } } finally {
  writeFileSync(join(out, 'console.txt'), errors.join('\n')); console.log(`${errors.length} console errors`)
  cleanup(); try { v.proc.kill() } catch {}
  process.exitCode = errors.length ? 1 : 0
}
