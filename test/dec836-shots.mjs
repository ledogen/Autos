// DEC-836 picture driver (rainy-day script, not a gate): tools/chrome-slot.sh node test/dec836-shots.mjs --out=<dir> [--seed=<n>]
// The people, seen from the parked truck's chase camera. First the tutorial seed's firing day, played: the manager under the
// firing, mom at her door, Katie at a made camp. Then a run on <seed> (default: a random one, printed) with the tutorial
// skipped: the truck parked in the spot of one POI of each type that has people, its card up, by day, and two of them at
// 22:00 with the headlights on. Prints per stop where each figure is on the screen, and at the busiest place the draw calls
// and the frame time with the figures hidden and shown. 1600x900; console errors go to <out>/console.txt and fail the run.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, screenshot } from './lib/cdp.mjs'
import { startVite, until, pageCtl, goLive, closeDialogues, skipOpening } from './lib/story-boot.mjs'
import { TUTORIAL } from '../data/tutorial.js'

const arg = (n, d) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), CDP = 9836
const out = arg('out', 'wip/dec836'), seed = arg('seed', String((Math.random() * 2 ** 32) >>> 0)), only = arg('only', '')
mkdirSync(out, { recursive: true })
const v = await startVite(ROOT)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
const client = await connect({ port: CDP }), ctl = pageCtl(client), { js, key, tap } = ctl
const errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
const shot = async (name) => { await screenshot(client, join(out, `${name}.png`)); console.log(`wrote ${name}.png`) }

/** Seat the truck in POI expression `q`'s spot and pull the brake there. */
const parkAt = async (q) => {
  if (await js('!!window.__vs.parked')) await tap(' ')
  await js(`(() => { const q = ${q}, s = window.__towSeat(q); window.__seated = false
    window.__teleport(s.x, s.z, s.heading).then(() => { window.__seated = true }) })()`)
  if (!await until(() => js('window.__seated'), 30000)) throw new Error('the teleport never seated')
  await until(() => js('window.__vs.velocity.length() < 0.3'), 10000)
  if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(400) }
  await key(' ', true); await sleep(700); await key(' ', false); await sleep(300)
  if (!await js('!!window.__vs.parked')) await tap(' ')
  await sleep(3500)   // the card, the model's load, the exposure
}
/** Each figure of POI `q` on the screen: name, distance to the camera, NDC x and y of its chest. */
const seen = (q) => js(`(() => { const q = ${q}, c = window.__cam(), y = q.modelYaw ?? q.yaw, k = Math.cos(y), s = Math.sin(y)
  return (q.people ?? []).map(p => { const w = c.position.clone().set((q.modelX ?? q.x) + p.x * k + p.z * s, q.baseY + p.y + 1.2, (q.modelZ ?? q.z) - p.x * s + p.z * k)
    const d = w.distanceTo(c.position), n = w.project(c); return p.name + ' (' + p.key + ') ' + d.toFixed(1) + ' m at ' + (n.z < 1 ? n.x.toFixed(2) + ', ' + n.y.toFixed(2) : 'BEHIND') }) })()`)
const poi = (type) => `window.__poi().list().find(q => q.type === '${type}' && !q.hidden)`
const scene = 'window.__campGear.root.parent.parent'

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  if (!only || only === 'tutorial') {
    await goLive(client, ctl, { port: v.port, seed: TUTORIAL.seed })
    await sleep(2500); await shot('01-manager-firing'); console.log('firing', await seen(poi('foodVendor')))
    await closeDialogues(ctl); await sleep(800)
    await js('document.getElementById("tc-play").click()'); await sleep(4000)
    await until(() => js('window.__tutorial().phase === "day"'), 60000)
    await sleep(3000); await shot('02-manager-truck'); console.log('joint', await seen(poi('foodVendor')))
    await parkAt(poi('momsHouse')); await shot('03-mom'); console.log('mom', await seen(poi('momsHouse')))
    await closeDialogues(ctl); await parkAt(poi('larrysHouse')); await shot('04-larry'); console.log('larry', await seen(poi('larrysHouse')))
    // Katie: the debug panel's shortcut runs the real _enterCampScene, on the firing day; at the tutorial's camping area.
    const at = await js(`(() => { const cs = window.__campSys(), c = window.__car(); let best = null
      for (let a = 0; a < 6.28 && !best; a += 0.2) for (let d = 8; d < 60 && !best; d += 4) { const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, g = cs.evaluate(x, z); if (g?.pad) best = { x, z } }
      return best })()`)
    console.log('a camp site near the truck', JSON.stringify(at))
    if (at) {
      await js(`window.__seated = false; window.__teleport(${at.x}, ${at.z}, 0).then(() => { window.__seated = true })`)
      await until(() => js('window.__seated'), 30000); await sleep(2500)
      await js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue')?.querySelector('button')?.click()`)
      await sleep(3500); await shot('05-katie-camp')
      console.log('camp', await js('window.__campGear.root.children.map(c => c.name).join()'))
    }
  }
  if (!only || only === 'run') {
    console.log(`the run: seed ${seed}`)
    await goLive(client, ctl, { port: v.port, seed }); await skipOpening(ctl)
    const types = ['larrysHouse', 'foodVendor', 'expeditionCamp', 'gasStation', 'generalStore', 'autoShop', 'tackleShop', 'firewoodYard', 'workSite', 'residence', 'farm', 'office', 'school', 'doctor', 'strandedMotorist'].filter(t => !arg('types') || arg('types').split(',').includes(t))
    let n = 10
    for (const t of types) {
      const has = await until(() => js(`!!${poi(t)}`), 1000)
      if (!has) {   // the wreck shows only while its driver has a job: run the clock on until it does
        for (let i = 0; i < 30 && !await js(`!!${poi(t)}`); i++) { await js('window.__day().advanceMinutes(30)'); await sleep(400) }
        if (!await js(`!!${poi(t)}`)) { console.log(`${t}: never there`); continue }
      }
      await parkAt(poi(t)); await shot(`${n++}-${t}`); console.log(t, JSON.stringify(await seen(poi(t))))
      if (await js('window.__openMenus().length')) { await tap('Escape'); await sleep(1200); await shot(`${n - 1}-${t}-card-closed`) }
    }
    // The busiest place: draw calls and frame time, the figures hidden then shown, alternating.
    const busy = `window.__poi().list().filter(q => !q.hidden).sort((a, b) => (b.people?.length ?? 0) - (a.people?.length ?? 0))[0]`
    await parkAt(busy); console.log('busiest', await js(`(q => q.type + ' ' + q.people.length)(${busy})`))
    const sample = (on) => js(`(async () => { const f = []; ${scene}.traverse(o => { if (o.name.startsWith('model:person-')) f.push(o) }); for (const o of f) o.visible = ${on}
      const raf = () => new Promise(r => requestAnimationFrame(r)); for (let i = 0; i < 20; i++) await raf()
      const R = window.__renderer(), t0 = performance.now(), c0 = R.info.render.frame; const calls = []; for (let i = 0; i < 120; i++) { await raf(); calls.push(R.info.render.calls) }
      calls.sort((a, b) => a - b); return { figures: f.length, calls: calls[60], ms: +((performance.now() - t0) / 120).toFixed(2) } })()`)
    for (let i = 0; i < 3; i++) for (const on of [false, true]) console.log(on ? 'shown ' : 'hidden', JSON.stringify(await sample(on)))
    // Night.
    await js('window.__day().advanceMinutes(((22 - window.__day().hour() + 24) % 24) * 60)'); await sleep(1500)
    for (const t of ['residence', 'farm', 'larrysHouse']) {
      await parkAt(poi(t)); if (!await js('!!window.__lit')) { await tap('l'); await js('window.__lit = true') }
      await js(`(() => { const s = window.__towSeat(${poi(t)}); window.__seated = false   // the way in: 18 m short of the spot, the beam on them
        window.__teleport(s.x + 18 * Math.sin(s.heading), s.z + 18 * Math.cos(s.heading), s.heading).then(() => { window.__seated = true }) })()`)
      await until(() => js('window.__seated'), 30000); await sleep(3000); await shot(`${n}-night-${t}-way-in`); console.log('way in', t, JSON.stringify(await seen(poi(t))))
      await parkAt(poi(t)); await shot(`${n++}-night-${t}`); console.log('night', t, JSON.stringify(await seen(poi(t))))
      if (await js('window.__openMenus().length')) { await tap('Escape'); await sleep(1200); await shot(`${n - 1}-night-${t}-card-closed`) }
    }
  }
} finally {
  writeFileSync(join(out, 'console.txt'), errors.join('\n')); console.log(`${errors.length} console errors`)
  cleanup(); try { v.proc.kill() } catch {}
  process.exitCode = errors.length ? 1 : 0
}
