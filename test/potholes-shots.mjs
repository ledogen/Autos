// DEC-846 look (rainy-day script, not a gate): potholes in the real page, free roam.
//   tools/chrome-slot.sh node test/potholes-shots.mjs --out=<dir> [--seed=N]
// old-road.png: the chase view up the stretch with the most holes near the spawn; chipped.png / sunk.png: one hole of each kind from
// 3 m, with chipped-low / sunk-low across the deck (a crack or a leak at the refined quads shows there); new-road.png: new asphalt.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, until, sleep, screenshot, startVite, freePort } from './lib/cdp.mjs'
import { pageCtl } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const OUT = arg('out', null), SEED = arg('seed', '2468999461')
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })
const HTTP = await freePort(), CDP = await freePort()
await startVite(new URL('..', import.meta.url).pathname, HTTP)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
const client = await connect({ port: CDP }), { js, tap } = pageCtl(client), errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
const shot = (n) => screenshot(client, `${OUT}/${n}.png`)
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=${SEED}` })
  if (!await until(() => js('window.__rsReady === true'), 240000)) throw new Error('__rsReady never set')
  await js('(() => { window.sky._playH = 15.5; window.sky.setTimeOfDay(15.5) })()')
  const got = await js(`(async () => {
    const { holesBetween } = await import('/src/road-potholes.js'), { roadQuality } = await import('/src/road-quality.js')
    const r = window.__roadSys(), c = window.__cam().position, near = (p) => Math.hypot(p.x - c.x, p.z - c.z) < 700
    const at = (k, s, lat) => { const p = r.runPointAt(k, s), f = r.runFrameAt(s, k, {}); return { x: p.x + f.tz * lat, z: p.z - f.tx * lat, h: Math.atan2(-f.tx, -f.tz) } }
    let old = null, fresh = null; const all = []
    for (const [k, e] of r._network) {
      all.push(...holesBetween(r, k, 0, e.polyCum.at(-1)).filter(near).map(h => ({ ...h, key: k })))
      for (let s = 30; s < e.polyCum.at(-1) - 80; s += 10) {
        if (!near(r.runPointAt(k, s))) continue
        const n = holesBetween(r, k, s + 8, s + 45).length, q = roadQuality(s, k, r._worldSeed)
        if (!old || n > old.n) old = { n, q, ...at(k, s, 2.5) }
        if (q > 0.8 && !fresh) fresh = { q, ...at(k, s, 2.5) }
      }
    }
    // On the same road, in lane, 15 to 60 m off, where the truck's own footprint has no hole: it only has to stream the hole in.
    const clear = (h) => { for (let d = 15; d < 60; d += 3) for (const s of [h.s + d, h.s - d]) if (s > 10 && s < r._network.get(h.key).polyCum.at(-1) - 10 && !holesBetween(r, h.key, s - 5, s + 5).length) return at(h.key, s, 2.5) }
    const pick = (kind) => { const h = all.filter(h => h.kind === kind).sort((a, b) => b.r * b.depth - a.r * a.depth)[0]; return { ...h, y: r.sampleRoadTopY(h.x, h.z), seat: clear(h) } }
    return { old, fresh, chipped: pick('chipped'), sunk: pick('sunk'), n: all.length }
  })()`)
  console.log(JSON.stringify(got))
  // Every damage event the log would write, from here on: the page's own prices.
  await js(`(() => { const L = window.__runLog; window.__hits = []; L.on = true; L.event = (t, d) => { if (!['rimStrike', 'bumpStop', 'puncture', 'impact'].includes(t)) return
    const c = window.__car(); window.__hits.push({ t, ...d, at: [c.x, c.y, c.z].map(v => +v.toFixed(1)), v: +c.v.toFixed(1) }) } })()`)
  const seat = async (p) => {
    await js(`window.__seated = false; window.__teleport(${p.x}, ${p.z}, ${p.h}, 0.1).then(() => { window.__seated = true })`)
    if (!await until(() => js('window.__seated'), 60000)) throw new Error('teleport never seated')
    if (!await js('!!window.__vs.parked')) await tap(' ')   // the brake, or it rolls off down the grade
    await sleep(8000)
    const d = await js('({ flat: [...window.__damage.flat], v: window.__car().v, hit: window.__hits })')
    console.log(JSON.stringify(d))
    if (d.flat.some(Boolean)) throw new Error('a tire is flat')
  }
  await seat(got.old); await shot('old-road')
  await seat(got.fresh); await shot('new-road')
  for (const kind of ['chipped', 'sunk']) {
    const h = got[kind]
    await seat(h.seat)
    for (const [name, d, up] of [[kind, 1.8, 1.8], [`${kind}-low`, 3, 0.7]]) {
      await js(`window.__view(${h.x + d}, ${h.y + up}, ${h.z + 0.6 * d}, ${Math.atan2(d, 0.6 * d)}, ${Math.atan2(-up, Math.hypot(d, 0.6 * d))})`)
      await sleep(5000); await shot(name)
    }
  }
} catch (e) { console.error(`FAIL: ${e.message}`); process.exitCode = 1 } finally {
  if (errors.length) { console.error(`FAIL: ${errors.length} console error(s), first: ${errors[0]?.slice(0, 300)}`); process.exitCode = 1 } else console.log('no console errors')
  client.close?.(); cleanup()
}
process.exit(process.exitCode ?? 0)
