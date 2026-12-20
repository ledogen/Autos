// FEAT-418 picture driver (rainy-day script, not a gate):
//   node test/feat418-shots.mjs --out=<dir> [--seeds=a,b] [--looks=0,1,2,3,4,5] [--cdp=<port>] [--headed]
// The owner's three views (2026-12-18: "a meadow, an open field, and a mountain shooting up into the sky"), on random
// seeds (default test/feat418-spots.mjs SPOT_SEEDS; seed 6 is only a test seed). Per seed it boots free roam
// (?nomenu=1&seed=N), asks test/feat418-spots.mjs (pure node) for the candidate spots, flies the freecam to each kind's
// best candidate that no road crosses (25 m), lets the ground stream in, and shoots at 13:00 and golden hour (19:15):
//   meadow    eye 1.7 m, looking at the ground 30 m ahead across the basin
//   field     eye 3 m, the longest line of sight in frame, horizon high
//   mountain  eye 1.7 m at the foot, the peak in the upper third with only sky behind it
// Files, named so a folder view pairs them (<out>/<seed>/):
//   <view>--<hour>--look<N>-<name>.png       every ground look (src/terrain.js GROUND_LOOKS), 1 Bands included
//   <view>--<hour>--grass-BEFORE-0xbfc219.png and <view>--<hour>--grass-AFTER-0x99b217.png
//                                            look 0, the old fertile green and the new one (live recolor), same frame
// <out>/spots.json logs the seeds, every candidate and the spot shot. A program count that grows after the first look at
// a view is a recompile and fails the run, as do console errors (<out>/console.txt). 1600x900.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, until, sleep, jsOrThrow, screenshot, startVite, freePort } from './lib/cdp.mjs'
import { findSpots, SPOT_SEEDS } from './feat418-spots.mjs'

const args = process.argv.slice(2)
const arg = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const ROOT = new URL('..', import.meta.url).pathname
const out = arg('out', 'wip/feat-418/shots')
const CDP = +arg('cdp', 9418)
const LOOKS = arg('looks', '0,1,2,3,4,5').split(',').map(Number)
const SEEDS = arg('seeds', SPOT_SEEDS.join(',')).split(',').map(Number)
// --kinds: meadow-wide (owner 12-20: "a wider open meadow where you can see further into the distance") = a meadow
// candidate, eye 2.5 m, looking 300 m out to a point 8 m below the eye, so the near ground and the far basin share the frame.
const KINDS = arg('kinds', 'meadow,field,mountain').split(',')
const NAMES = ['current', 'bands', 'fade-near', 'sharp-maps', 'fade-near-gravel', 'bands-finer', 'bands-coarser']
const GRASS = { before: 0xbfc219, after: 0x99b217 }
const HOURS = [[13, '13h00'], [19.25, 'golden']]
mkdirSync(out, { recursive: true })
const HTTP = await freePort()
await startVite(ROOT, HTTP)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900', headed: args.includes('--headed') })
const client = await connect({ port: CDP })
const js = e => jsOrThrow(client, e)
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const errors = []
client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))

const look = (x, y, z, tx, ty, tz) => js(`window.__view(${x}, ${y}, ${z}, ${Math.atan2(-(tx - x), -(tz - z))}, ${Math.atan2(ty - y, Math.hypot(tx - x, tz - z))})`)
const hour = (h) => js(`(() => { window.sky._playH = ${h}; window.sky.setTimeOfDay(${h}) })()`)
// The ground around the camera streams in: 4 s, then until the chunk count holds 3 s (60 s cap).
const settle = async () => { await sleep(4000); let last = -1, still = 0; for (let i = 0; i < 60 && still < 3; i++) { const c = await js('window.__terrain()._chunkMap.size'); still = c === last ? still + 1 : 0; last = c; await sleep(1000) } }
// Live recolor (the debug Fertile color picker's path) + the far atlas re-bake that __groundLook does.
const grass = (hex) => js(`(() => { const T = window.__terrain(); T._params.terrainGrassColor = ${hex}; T.rebuildAllChunks(); window.__groundLook(T._params.terrainGroundLook) })()`)
const log = { seeds: SEEDS, views: {} }

try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  for (const seed of SEEDS) {
    const dir = join(out, String(seed)); mkdirSync(dir, { recursive: true })
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&seed=${seed}` })
    if (!await until(() => js('window.__rsReady === true && typeof window.__groundLook === "function"'), 240000)) throw new Error('__rsReady never set')
    const spots = findSpots(seed)
    log.views[seed] = { candidates: spots, shot: {} }
    for (const kind of KINDS) {
      let s = null
      for (const c of spots[kind === 'meadow-wide' ? 'meadow' : kind]) {
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading), eye = c.h + (kind === 'field' ? 3 : kind === 'meadow-wide' ? 2.5 : 1.7)
        const [d, ty] = kind === 'meadow' ? [30, c.h] : kind === 'meadow-wide' ? [300, eye - 8] : kind === 'field' ? [400, eye - 10] : [c.peakM, eye + c.riseM * 0.55]
        const cam = () => look(c.x, eye, c.z, c.x + fx * d, ty, c.z + fz * d)
        await cam(); await settle()
        if (await js(`!!window.__roadSys().queryNearest(${c.x}, ${c.z}, 25)`)) { step(`${seed} ${kind} (${c.x}, ${c.z}): a road, next candidate`); continue }
        s = { ...c, cam }; break
      }
      if (!s) { step(`${seed}: every ${kind} candidate has a road: skipped`); continue }
      log.views[seed].shot[kind] = { x: s.x, z: s.z, h: s.h, heading: s.heading }
      step(`${seed} ${kind} at (${s.x}, ${s.z})`)
      let programs0 = null
      for (const n of LOOKS) {
        await js(`window.__groundLook(${n})`); await sleep(6000)   // the far atlas re-bakes; the gravel look re-scatters
        for (const [h, tag] of HOURS) {
          await hour(h); await sleep(3000)   // the auto exposure settles
          await s.cam(); await sleep(1000)
          await screenshot(client, join(dir, `${kind}--${tag}--look${n}-${NAMES[n]}.png`))
        }
        const programs = await js('window.__renderer().info.programs.length')
        if (programs0 === null) programs0 = programs
        else if (programs !== programs0) { console.error(`FAIL: ${seed} ${kind} look ${n} compiled new programs (${programs0} → ${programs})`); process.exitCode = 1 }
      }
      await js('window.__groundLook(0)')
      for (const [k, hex] of Object.entries(GRASS)) {
        await grass(hex); await sleep(6000)
        for (const [h, tag] of HOURS) {
          await hour(h); await sleep(3000); await s.cam(); await sleep(1000)
          await screenshot(client, join(dir, `${kind}--${tag}--grass-${k.toUpperCase()}-0x${hex.toString(16)}.png`))
        }
      }
      await grass(GRASS.after)
      step(`${seed} ${kind}: ${LOOKS.length * 2 + 4} shots`)
    }
  }
} catch (e) {
  console.error(`FAIL: ${e.message}`)
  process.exitCode = 1
} finally {
  writeFileSync(join(out, 'spots.json'), JSON.stringify(log, null, 1) + '\n')
  writeFileSync(join(out, 'console.txt'), errors.join('\n') + '\n')
  if (errors.length) { console.error(`FAIL: ${errors.length} console error(s), first: ${errors[0]?.slice(0, 300)}`); process.exitCode = 1 }
  else step('no console errors')
  client.close?.()
  cleanup()
}
process.exit(process.exitCode ?? 0)
