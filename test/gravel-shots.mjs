// DEC-881 / DEC-882 look (rainy-day script, not a gate): the edge and the face of a gravel and a dirt road, in the real page.
//   tools/chrome-slot.sh node test/gravel-shots.mjs --out=<dir> [--seed=N (default: random)] [--root=<another checkout>] [--tag=after]
// Boots a story run (free roam has no loose roads), then per kind seats the truck in lane on the straightest, flattest stretch and
// shoots, day (13:00) and dusk (19:30): chase = the game's own view · edge = across the deck's edge from 0.9 m up · face = the deck
// from a driver's eye · mouth = where the road meets pavement. The spot is a function of the seed, so two checkouts pair up.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, until, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const OUT = arg('out', null), SEED = arg('seed', String(1 + Math.floor(Math.random() * 4294967294))), TAG = arg('tag', 'after')
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })
const vite = await startVite(arg('root', new URL('..', import.meta.url).pathname)), CDP = await freePort()
if (!vite) throw new Error('vite never served')
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
const client = await connect({ port: CDP }), ctl = pageCtl(client), { js, tap } = ctl, errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
const look = (c, t) => js(`window.__view(${c.join()}, ${Math.atan2(c[0] - t[0], c[2] - t[2])}, ${Math.atan2(t[1] - c[1], Math.hypot(t[0] - c[0], t[2] - c[2]))})`)
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await goLive(client, ctl, { port: vite.port, seed: SEED, query: '&nodl=1' }).catch(e => { if (!/audio clock/.test(e.message)) throw e })   // silent here
  await skipOpening(ctl)
  const spots = await js(`(() => {
    const r = window.__roadSys(), hw = r._params.roadHalfWidth, out = {}
    for (const [k, e] of r._network) {
      if (!e.surface) continue
      const L = e.polyCum.at(-1), f = (s) => r.runFrameAt(s, k, {}), at = (s, lat) => { const p = r.runPointAt(k, s), t = f(s), x = p.x + t.tz * lat, z = p.z - t.tx * lat; return [x, r.sampleRoadTopY(x, z) ?? p.y, z] }
      for (let s = 50; s < L - 60; s += 10) {
        const a = f(s), b = f(s + 40), bend = 1 - (a.tx * b.tx + a.tz * b.tz), climb = Math.abs(r.runPointAt(k, s + 40).y - r.runPointAt(k, s).y) / 40, score = bend * 5 + climb
        if (out[e.surface] && score >= out[e.surface].score) continue
        out[e.surface] = { score, key: k, s, seat: at(s, 2.2), h: Math.atan2(-a.tx, -a.tz), edgeCam: at(s + 14, hw + 2.2), edgeAt: at(s + 20, hw - 0.8), faceCam: at(s + 12, 0), faceAt: at(s + 24, 0.6), mouthCam: at(24, -1), mouthAt: at(6, 0) }
      }
    }
    return out })()`)
  console.log(`seed ${SEED}`, JSON.stringify(Object.fromEntries(Object.entries(spots).map(([k, p]) => [k, `${p.key} at ${p.s} m`]))))
  if (!spots.gravel && !spots.dirt) throw new Error('no loose road in this region')
  for (const [kind, p] of Object.entries(spots)) {
    await js(`window.__chase(); window.__seated = false; window.__teleport(${p.seat[0]}, ${p.seat[2]}, ${p.h}, 0.1).then(() => { window.__seated = true })`)
    if (!await until(() => js('window.__seated'), 60000)) throw new Error('teleport never seated')
    if (!await js('!!window.__vs.parked')) await tap(' ')
    await sleep(8000)
    for (const [hour, when] of [[13, 'day'], [19.5, 'dusk']]) {
      await js(`(() => { window.__chase(); window.sky._playH = ${hour}; window.sky.setTimeOfDay(${hour}) })()`)
      await sleep(4000)
      const shot = async (view) => { await sleep(2500); await screenshot(client, `${OUT}/${kind}-${view}-${when}-${TAG}.png`) }
      await shot('chase')
      const up = (q, m) => [q[0], q[1] + m, q[2]]
      await look(up(p.edgeCam, 0.9), p.edgeAt); await shot('edge')
      await look(up(p.faceCam, 1.5), p.faceAt); await shot('face')
      await look(up(p.mouthCam, 2.2), p.mouthAt); await shot('mouth')
    }
  }
} catch (e) { console.error(`FAIL: ${e.message}`); process.exitCode = 1 } finally {
  if (errors.length) { console.error(`FAIL: ${errors.length} console error(s), first: ${errors[0]?.slice(0, 600)}`); process.exitCode = 1 } else console.log('no console errors')
  client.close?.(); cleanup(); vite.proc.kill()
}
process.exit(process.exitCode ?? 0)
