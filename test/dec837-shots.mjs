// DEC-837 look and drive-through (rainy-day script, not a gate): the knockable yard props and the roadside clusters in the real page.
//   tools/chrome-slot.sh node test/dec837-shots.mjs --out=<dir> [--seed=<s>] [--before] [--only=shots|budget|drive|site]
// shots: a house yard, a farm's end, a bend's cones, a road-work site, from the chase camera. budget: draw calls, triangles
// and live bodies stepped 60 m at a time along the roads past the clusters; --before runs the same stations with the kit
// placed nowhere (the two source files answered without it), stations.json and lines.json carrying them over. drive: the truck run down a
// cone row and into a sawhorse at 60 km/h. site: a real demolition job taken, and a roadside piece by its line goes.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { until, startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', null), SEED = arg('seed', '3260616168'), BEFORE = process.argv.includes('--before'), ONLY = arg('only', null)
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })
const does = (k) => !ONLY || ONLY.split(',').includes(k)

const v = await startVite(process.cwd())
if (!v) throw new Error('vite never came up')
const cdp = await freePort()
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1600,900', extraArgs: ['--disable-audio-output'] })
const errors = []
const KIT = ['birdBath', 'wheelbarrow', 'trashCan', 'plasticChair', 'gardenWindmill', 'sandwichSignEggs', 'oldTire', 'hayBale']   // the yard ones
try {
  const client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
  client.on('Runtime.consoleAPICalled', p => { if (p.type === 'error') errors.push(p.args.map(a => a.value ?? a.description).join(' ')) })
  client.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  if (BEFORE) {
    client.on('Fetch.requestPaused', ({ requestId, request }) => {
      const body = /roadside\.js/.test(request.url) ? 'export const placeRoadside = () => []'
        : readFileSync('data/prop-models.js', 'utf8').replace(/^.*(sandwichSignEggs|oldTire|hayBale|birdBath|wheelbarrow|trashCan|plasticChair|gardenWindmill): \{ url.*$/gm, l => l.replace(/tags: \[[^\]]*\],/, ''))
      void client.cmd('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }], body: Buffer.from(body).toString('base64') })
    })
    await client.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/src/roadside.js*' }, { urlPattern: '*/data/prop-models.js*' }] })
  }
  const ctl = pageCtl(client), { js, key, tap } = ctl
  await goLive(client, ctl, { port: v.port, seed: SEED })
  await skipOpening(ctl)
  await js(`(() => { const d = window.__debris, f = d.beforeStep.bind(d); d.beforeStep = (c, b) => { window.__ch = c; return f(c, b) } })()`)
  await js('window.__day()._hour = 13; window.sky.setTimeOfDay(13)')
  const seat = async (x, z, h, wait = 2500) => {
    await js(`window.__seated = false; window.__teleport(${x}, ${z}, ${h}, 0.1).then(() => { window.__seated = true })`)
    if (!await until(() => js('window.__seated'), 40000)) throw new Error('teleport never seated')
    await sleep(wait)
  }
  /** The run under (x, z): the point `du` m along it and the heading that looks back at (x, z). */
  const along = (x, z, du) => js(`(async () => { const { runNear, runAt } = await import('/src/rockslide.js'), n = runNear(window.__roadSys(), { x: ${x}, z: ${z}, vx: 0, vz: 0 })
    if (!n) return null; const L = n.e.polyCum.at(-1), s = Math.max(5, Math.min(L - 5, n.s + ${du})), c = runAt(n.e.points, n.e.polyCum, s), d = ${du} > 0 ? -1 : 1
    const lane = { x: c.x - d * c.tz * 2.5, z: c.z + d * c.tx * 2.5 }
    return { ...lane, h: Math.atan2(-d * c.tx, -d * c.tz) } })()`)
  const pieces = await js('window.__roadSigns().filter(s => s.roadside)')
  const clusters = Map.groupBy(pieces, p => p.cluster)
  console.log(`seed ${SEED}${BEFORE ? ' BEFORE' : ''}: ${clusters.size} clusters, ${pieces.length} pieces: ${[...clusters.values()].map(c => c[0].kind).join(' ')}`)
  const mean = (c, k) => c.reduce((a, p) => a + p[k], 0) / c.length
  const shot = (name) => screenshot(client, `${OUT}/${BEFORE ? 'before-' : ''}${name}.png`)

  if (does('shots')) {
    for (const kind of ['bend', 'work', 'farm']) {
      for (const [i, c] of [...clusters.values()].filter(c => c[0].kind === kind).slice(0, 3).entries()) {
        for (const du of [-20, 20]) {
          const a = await along(mean(c, 'x'), mean(c, 'z'), du + Math.sign(du) * (kind === 'work' ? 12 : 0))
          if (a) { await seat(a.x, a.z, a.h, 4000); await shot(`${kind}-${i}-${du < 0 ? 'a' : 'b'}-${c.map(p => p.key)[c.length >> 1]}`) }
        }
      }
    }
    const yards = await js(`window.__poi().list().map(q => ({ type: q.type, x: q.x, z: q.z, rx: q.roadX, rz: q.roadZ, keys: (q.satellites ?? []).map(s => s.key) }))`)
    for (const y of yards) y.n = y.keys.filter(k => KIT.includes(k)).length
    console.log(yards.filter(y => y.n).map(y => `${y.type}: ${y.keys.join(' ')}`).join('\n'))
    for (const [tag, list] of [['yard', yards.filter(y => y.type !== 'farm')], ['farmyard', yards.filter(y => y.type === 'farm')]]) {
      for (const [i, y] of list.sort((a, b) => b.n - a.n).slice(0, 2).entries()) {
        const a = await along(y.rx, y.rz, -9)
        if (!a) continue
        await seat(a.x, a.z, a.h, 4000)
        // the truck turned to look over its hood at the yard
        await seat(a.x, a.z, Math.atan2(-(y.x - a.x), -(y.z - a.z)), 4000)
        await shot(`${tag}-${i}-${y.type}`)
      }
    }
  }

  if (does('budget')) {
    const file = `${OUT}/stations.json`
    const stations = BEFORE ? JSON.parse(readFileSync(file, 'utf8')) : []
    if (!BEFORE) {
      for (const c of clusters.values()) for (let du = -120; du <= 120; du += 60) { const a = await along(mean(c, 'x'), mean(c, 'z'), du || 1); if (a) stations.push(a) }
      writeFileSync(file, JSON.stringify(stations))
    }
    const rows = []
    for (const s of stations) {
      await seat(s.x, s.z, s.h, 1500)
      // The same view with the new props shown and then hidden, shadow pass included: a before/after pair of page loads differs by
      // what had streamed in, far more than by the props. `with` a yard prop counts the older one it replaced as free.
      rows.push(await js(`(async () => { const R = window.__renderer(), I = R.info, kit = ${JSON.stringify(KIT)}, scene = window.__props()._scene, d = window.__debris
        const at = [...window.__roadSigns().filter(s => s.roadside), ...window.__poi().list().flatMap(q => (q.satellites ?? []).filter(s => kit.includes(s.key)))]
        const mine = []; for (const o of scene.children) if (o.visible && o.isGroup && at.some(s => Math.hypot(o.position.x - s.x, o.position.z - s.z) < 0.3 && Math.abs(o.position.y - s.y) < 2)) mine.push(o)
        const frame = () => new Promise(r => requestAnimationFrame(r)), auto = I.autoReset
        const measure = async () => { await frame(); I.autoReset = false; R.shadowMap.needsUpdate = true; I.reset(); await frame(); const o = { calls: I.render.calls, tris: I.render.triangles }; I.autoReset = auto; return o }
        const on = await measure(); for (const o of mine) o.visible = false
        const off = await measure(); for (const o of mine) o.visible = true
        return { ...on, dCalls: on.calls - off.calls, dTris: on.tris - off.tris, shown: mine.length, bodies: d.count, awake: d.awakeCount } })()`))
    }
    const q = (k, p) => rows.map(r => r[k]).sort((a, b) => a - b)[Math.floor(p * (rows.length - 1))]
    writeFileSync(`${OUT}/budget-${BEFORE ? 'before' : 'after'}.json`, JSON.stringify(rows))
    console.log(`budget over ${rows.length} stations: ` + ['calls', 'dCalls', 'tris', 'dTris', 'shown', 'bodies', 'awake'].map(k => `${k} median ${q(k, 0.5)} p95 ${q(k, 0.95)} max ${q(k, 1)}`).join(' · '))
  }

  if (does('drive')) {
    const run = async (name, from, to) => {   // points {x,z}: the truck set rolling at 60 km/h, 14 m short of `from`, straight at `to`
      const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, h = Math.atan2(-ux, -uz)
      await seat(from.x - ux * 14, from.z - uz * 14, h, 3000)
      if (await js('!!window.__vs.parked')) await tap(' ')
      await js('window.__damage.setAll(1); window.__damage.flat.fill(false)')   // each run on a sound truck
      if (await js('window.__vs.ignition?.state') !== 'running') { await key('i', true); await until(() => js('window.__vs.ignition?.state === "running"'), 8000); await key('i', false) }
      await key('w', true)
      await js(`(async () => { const { RANGER_PARAMS } = await import('/data/ranger.js'), e = window.__physicsEngine, f = new window.__vs.velocity.constructor(0, 0, -16.67).applyQuaternion(window.__vs.quaternion)
        e.setVelocity(window.__ch, f, { x: 0, y: 0, z: 0 }); window.__vs.velocity.copy(f); for (let i = 0; i < 4; i++) window.__vs.wheelOmega[i] = 16.67 / RANGER_PARAMS.wheelRadius
        window.__log = []; const t0 = window.__simT(); window.__iv = setInterval(() => { const c = window.__car(); window.__log.push([window.__simT() - t0, c.x, c.y, c.z, window.__vs.velocity.length() * 3.6]) }, 30) })()`)
      await sleep(650); await shot(`${name}-hit`)
      await sleep(900); await shot(`${name}-after`)
      await key('w', false); await key('s', true); await sleep(2500); await key('s', false)
      await key('w', true); await sleep(1500); await key('w', false); await sleep(300)   // off again: what is hung under comes along
      const log = await js('clearInterval(window.__iv), window.__log')
      const under = await js(`(() => { const p = window.__vs.position, q = new p.constructor(); return window.__debris._live.filter(r => { r.mesh.getWorldPosition(q); return Math.hypot(q.x - p.x, q.z - p.z) < 1.6 }).map(r => r.kind) })()`)
      const sp = log.filter(r => r[0] < 1.5).map(r => r[4])
      console.log(`${name}: ${sp[0].toFixed(1)} km/h in, lowest ${Math.min(...sp).toFixed(1)}, ${sp.at(-1).toFixed(1)} at 1.5 s; ${log.filter((_, i) => i % 4 === 0).map(r => r[4].toFixed(0)).join(' ')}; under or on the truck at the end: ${under.join(', ') || 'nothing'}`)
      await shot(`${name}-end`)
    }
    const lines = []
    const bend = [...clusters.values()].find(c => c[0].key === 'trafficCone' && c[0].kind === 'bend') ?? [...clusters.values()].find(c => c[0].kind === 'bend')
    if (bend) lines.push(['drive-cones', bend[0], bend[1]])
    const work = [...clusters.values()].find(c => c.some(p => p.key === 'sawhorse'))
    if (work) { const s = work.find(p => p.key === 'sawhorse'), c = work[2]; lines.push(['drive-sawhorse', c, s]) }
    const wb = [...clusters.values()].find(c => c.some(p => p.key === 'waterBarrier'))
    if (wb) { const s = wb.find(p => p.key === 'waterBarrier'); lines.push(['drive-barrier', wb[2], s]) }
    const tires = pieces.find(p => p.key === 'oldTire')
    if (tires) { const a = await along(tires.x, tires.z, -20); lines.push(['drive-tires', a, tires]) }
    if (BEFORE) lines.push(...JSON.parse(readFileSync(`${OUT}/lines.json`, 'utf8')))   // the control: the same lines with nothing standing there
    else writeFileSync(`${OUT}/lines.json`, JSON.stringify(lines))
    for (const l of lines) await run(...l)
  }

  if (does('site')) {
    const pick = await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH()
      for (const q of window.__map2d()._getPois()) if (q.jobs && q.park && !q.hidden && !q.drop && q.type !== 'expeditionCamp') { const o = b.offers(q.id, now).find(o => b.spec(o)?.targets); if (o) return { poi: q.id, id: o.id } }
      return null })()`)
    if (!pick) console.log('site: no demolition offer on the board')
    else {
      const s = await js(`window.__towSeat(window.__map2d()._getPois().find(q => q.id === ${JSON.stringify(pick.poi)}))`)
      await seat(s.x, s.z, s.heading)
      if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(500) }
      await tap(' ')
      const vis = (id) => js(`!!document.getElementById(${JSON.stringify(id)})?.checkVisibility()`)
      await until(async () => await vis('mp-accept') || await vis('svc-screen'), 5000)
      if (!await vis('mp-accept')) { await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()'); await until(() => vis('mp-accept'), 3000) }
      for (let i = 0; i < 8 && await js(`window.__mission().offer?.id !== ${JSON.stringify(pick.id)}`); i++) { await js('document.getElementById("mp-next").click()'); await sleep(250) }
      await until(() => js('window.__mission().mission?.par > 0'), 20000)
      await js('document.getElementById("mp-accept").click()')
      if (!await until(() => js('!!window.__site()'), 30000)) throw new Error('site: the demolition line never stood')
      const r = await js(`(async () => { const T = window.__site().targets, S = window.__roadSigns().filter(s => s.roadside), wait = ms => new Promise(r => setTimeout(r, ms))
        const d = s => Math.min(...T.map(t => Math.hypot(t.pos.x - s.x, t.pos.z - s.z))), near = S.filter(s => d(s) < 250).length
        // One piece's solved spot moved to the line: its model must go within a poll or two.
        const s = S.sort((a, b) => d(a) - d(b)).at(-1), at = { x: s.x, z: s.z }
        let mesh = null; window.__props()._scene.traverse(o => { if (!mesh && o.isGroup && Math.hypot(o.position.x - s.x, o.position.z - s.z) < 1e-6 && Math.abs(o.position.y - s.y) < 1e-6) mesh = o })
        const before = mesh?.visible; s.x = T[0].pos.x + 20; s.z = T[0].pos.z; await wait(1000); const during = mesh?.visible; Object.assign(s, at); await wait(1000)
        return { targets: T.length, near, piece: s.key, before, during, backOnceStreamedOut: mesh?.visible } })()`)
      console.log('site:', JSON.stringify(r))
    }
  }
} finally {
  cleanup(); v.proc.kill()
  if (errors.length) { console.log(`${errors.length} console errors; first: ${errors[0]?.slice(0, 300)}`); process.exitCode = 1 } else console.log('no console errors')
}
process.exit(process.exitCode ?? 0)
