// DEC-815: the trailer's film kit. Boots the real app, puts the truck somewhere, drives it (the driving AI, or a scripted
// pair of hands through the AI's own seat: controls only, never a force or a pose), points a camera and films the LIVE
// game. The shot table is test/trailer-shots.mjs. Unlike film-take-cdp.mjs (a replayed take: no dust, no sound) this films
// the drive itself, twice (the sim is fixed-step, so the same start and hands give the same drive; the drift is printed):
//   sound    real time, in a small window: the game's own mix, recorded off its master bus.
//   picture  FRAME-STEPPED: the page's clock is replaced, every drawn frame is exactly 1/60 s of game time however long it
//            took to draw, and each goes to an H.264 encoder. No hitch can reach the clip, at any quality or size.
// USAGE: CHROME_SLOTS=1 tools/chrome-slot.sh node test/trailer-film.mjs --shot=<name>[,<name>] [--out=<dir>] [--draft]
// --sound: only the sound pass, laid under the picture already in <out> (a new game sound does not need a new picture).
// No --shot: the list. --draft: the picture pass alone, Normal quality, one sample per pixel. Needs ffmpeg (FFMPEG=<path>).
// Not in npm test.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { launchChrome, connect, sleep, freePort, screenshot } from './lib/cdp.mjs'
import { startVite, pageCtl, until, goLive, skipOpening } from './lib/story-boot.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

// Before the app loads. (1) Whatever plays to the speakers also goes to a stream the recorder can take. (2) The stepped
// clock: off, everything is the browser's own; on, performance.now() moves 1/60 s per frame plus the real time spent inside
// the frame (capped, so a spare-time pump that watches the clock still ends).
function PRE () {
  const c = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (d, ...a) {
    const r = c.call(this, d, ...a)
    if (d && d === this.context.destination && this.context instanceof AudioContext) { this.context.__tap ??= this.context.createMediaStreamDestination(); c.call(this, this.context.__tap); window.__tapCtx = this.context }
    return r
  }
  const RAF = window.requestAnimationFrame.bind(window), PN = performance.now.bind(performance), C = window.__clock = { on: false }
  let v = 0, t0 = 0, off = 0, q = []
  window.requestAnimationFrame = f => C.on ? q.push(f) : RAF(t => f(t + off))
  performance.now = () => C.on ? v + Math.min(PN() - t0, 14) : PN() + off
  const step = async () => {
    if (!C.on) return
    t0 = PN(); v += 1000 / 60
    const run = q; q = []; for (const f of run) f(v)
    try { await C.after?.() } catch (e) { console.error('step', e) }
    setTimeout(step, 0)
  }
  C.start = () => { v = PN() + off; C.on = true; setTimeout(step, 50) }
  C.stop = () => { off = v - PN(); C.on = false; const run = q; q = []; for (const f of run) window.requestAnimationFrame(f) }
}

// After boot. Camera rigs run after film.update, so they have the last word on the camera.
function PAGE () {
  const f = window.__film, base = f.update, cam = window.__cam(), V = () => cam.position.clone().set(0, 0, 0)
  const T = window.__T = { rig: null, log: [] }
  const lerp = (a, b, k) => a + (b - a) * k, damp = (c, g, tau, dt) => tau > 0 ? g + (c - g) * Math.exp(-dt / tau) : g
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
  const yawOf = T.yawOf = q => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))   // heading: forward = (-sin, -cos)
  const local = (p, yaw, [r, u, b]) => [p.x + Math.cos(yaw) * r + Math.sin(yaw) * b, p.y + u, p.z - Math.sin(yaw) * r + Math.cos(yaw) * b]
  let st = null
  const RIGS = {
    // p + v·t looking at `at` + vat·t: a locked-off or slowly drifting camera
    static: (r, vs, t) => ({ p: r.p.map((x, i) => x + (r.v?.[i] ?? 0) * t), at: r.at.map((x, i) => x + (r.vat?.[i] ?? 0) * t) }),
    // a tripod that pans with the truck
    pan: (r, vs, t, dt, s) => {
      const p = r.p.map((x, i) => x + (r.v?.[i] ?? 0) * t), q = vs.position, l = r.lead ?? 0
      const g = [q.x + vs.velocity.x * l, q.y + (r.up ?? 0.2), q.z + vs.velocity.z * l]
      s.at = s.at ? s.at.map((x, i) => damp(x, g[i], r.tau ?? 0.08, dt)) : g
      return { p, at: s.at }
    },
    // DOLLY: rides a straight rail p → p2 at constant speed (over `over` s, then on), whatever the truck does. at = the point it looks at;
    // yaw = holds that heading (the way it looks, rad, level); neither: it follows the truck.
    dolly: (r, vs, t, dt, s) => {
      const k = t / r.over, p = r.p.map((x, i) => lerp(x, r.p2[i], k))
      if (r.yaw != null) return { p, at: [p[0] + Math.sin(r.yaw) * 10, p[1] + (r.pitch ?? 0) * 10, p[2] + Math.cos(r.yaw) * 10] }
      return r.at ? { p, at: r.at2 ? r.at.map((x, i) => lerp(x, r.at2[i], k)) : r.at } : { p, at: RIGS.pan({ ...r, v: null }, vs, t, dt, s).at }
    },
    // ZOOM: the camera stays put, the lens goes fov → fov2 (by equal ratios, so it reads as one steady push). at = a point; none: the truck
    zoom: (r, vs, t, dt, s) => ({ p: r.p, at: r.at ?? RIGS.pan({ ...r, v: null }, vs, t, dt, s).at, fov: r.fov * (r.fov2 / r.fov) ** Math.min(1, t / r.over) }),
    // travels beside the truck on its own height above the ground: the body's roll, dive and squat show against it. off / aim = [right, up, back]
    side: (r, vs, t, dt, s) => {
      const y = yawOf(vs.quaternion); s.yaw = s.yaw == null ? y : s.yaw + wrap(y - s.yaw) * (1 - Math.exp(-dt / (r.tau ?? 0.25)))
      const o = r.off2 ? r.off.map((x, i) => lerp(x, r.off2[i], Math.min(1, t / r.over))) : r.off, q = vs.position
      const c = local(q, s.yaw, o), a = local(q, s.yaw, r.aim ?? [0, 0, 0])
      const gc = window.terrain(c[0], c[2]) + o[1], ga = window.terrain(q.x, q.z) + (r.aim?.[1] ?? 0.6)
      s.cy = s.cy == null ? gc : damp(s.cy, gc, r.ytau ?? 0.12, dt); s.ay = s.ay == null ? ga : damp(s.ay, ga, r.ytau ?? 0.12, dt)
      return { p: [c[0], Math.max(s.cy, window.terrain(c[0], c[2]) + 0.18), c[2]], at: [a[0], s.ay, a[2]] }
    },
    // bolted to the body: [right, up, back]
    body: (r, vs) => {
      const m = o => { const v = V().set(...o).applyQuaternion(vs.quaternion).add(vs.position); return [v.x, v.y, v.z] }
      return { p: m(r.off), at: m(r.aim), up: V().set(0, 1, 0).applyQuaternion(vs.quaternion) }
    },
  }
  f.update = (vs, dt, drawn) => {
    base(vs, dt, drawn)
    T.each?.(drawn)
    const q = vs.quaternion
    // telemetry: t, x, y, z, heading, m/s, vy, body-up·y, strut travel ×4 (m), bump-stop force ×4 (N), brake, throttle, steer, the strapped load's health (-1: none), loose bundles aboard, rear slip (m/s)
    if (T.logOn) T.log.push([drawn, vs.position.x, vs.position.y, vs.position.z, yawOf(q), Math.hypot(vs.velocity.x, vs.velocity.z), vs.velocity.y, 1 - 2 * (q.x * q.x + q.z * q.z), ...(vs.strutComp ?? [0, 0, 0, 0]), ...(vs.bumpForce ?? [0, 0, 0, 0]), vs.brake, vs.throttle, vs.steerAngle, window.__cargo?.().freight?.health ?? -1, T.aboard(), Math.max(vs.slipVel?.[2] ?? 0, vs.slipVel?.[3] ?? 0)].map(v => +(+v).toFixed(3)))
    const r = T.rig; if (!r) return
    st ??= { t0: drawn }
    const t = drawn - st.t0, o = RIGS[r.t](r, vs, t, dt, st)
    cam.up.set(0, 1, 0); if (o.up) cam.up.copy(o.up)
    cam.position.set(...o.p); cam.lookAt(...o.at); cam.up.set(0, 1, 0)
    const fov = o.fov ? o.fov : r.fov2 ? lerp(r.fov, r.fov2, Math.min(1, t / r.over)) : r.fov ?? 40
    f.fov = fov; if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix() }
  }
  /** A rig object, or the game's own 'chase' / 'hood' / 'cockpit'. The HUD is off either way.
   *  g: 1 = the height in p (and p2) is above the ground there, the one in at is above the truck. */
  T.view = w => {
    const own = typeof w === 'string'
    const onG = p => p && [p[0], window.terrain(p[0], p[2]) + p[1], p[2]]
    if (w.g) w = { ...w, g: 0, p: onG(w.p), p2: onG(w.p2), at: w.at && [w.at[0], window.__vs.position.y + w.at[1], w.at[2]] }
    T.rig = own ? null : w; st = null
    if (own) {
      f.setOn(false); cam.fov = 60; cam.updateProjectionMatrix()
      for (let i = 0; i < 3 && T.camMod.getCameraMode() !== w; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC' }))
      T.camMod.snapCamera()
    } else { f.setRig('tripod'); f.setOn(true) }
    document.body.classList.add('ui-hidden')
  }
  T.hour = h => {   // in a story run the day clock owns the sky and would push its own hour back: set the clock
    const d = window.__day?.()
    if (d?._running) { d._hour = h; d._push(true) } else { window.sky._playH = h; window.sky.setTimeOfDay(h) }
  }
  T.seat = async (x, z, h, drop = 0.3) => { T.hands(null); await window.__teleport(x, z, h, drop); window.__damage.setAll(1); window.__damage.publish() }   // undamaged: the last take's knocks would steer this one
  /** fn(vs, t, s) → { steer, throttle, brake, hand }: a scripted driver in the AI's seat (steer = road-wheel rad, + left). null = hands off. */
  T.hands = fn => {
    const a = window.__autoDrive; a.setOn(false); if (!fn) return
    let t = 0; const s = {}, o = { steer: 0, throttle: 0, brake: 0, hand: false, key: false, shift: 0, clutch: 0, trouble: null }
    Object.assign(a, { on: true, _settle: 0, _x: window.__vs.position.x, _z: window.__vs.position.z, _last: '' })
    a._ap = { state: 'script', vT: 0, nextTurn: () => null, step: (vs, dt) => Object.assign(o, { steer: 0, throttle: 0, brake: 0, hand: false }, fn(vs, t += dt, s)) }
  }
  /** Scripted hands: hold the line through (x, z) at heading h. more(vs, t, s) adds to or overrides the controls (default: full throttle). */
  T.line = (x, z, h, more) => T.hands((vs, t, s) => {
    const right = (vs.position.x - x) * Math.cos(h) - (vs.position.z - z) * Math.sin(h)
    return { steer: Math.max(-0.5, Math.min(0.5, 1.1 * wrap(h + Math.atan(0.08 * right) - yawOf(vs.quaternion)))), throttle: 1, ...more?.(vs, t, s) }
  })
  /** Scripted hands: follow [[x, z, km/h], …], then `end` (controls, or a function of (vs, t) giving them) once past the last point. For long approaches: which way the AI turns at a junction is not repeatable. */
  T.follow = (pts, end) => T.hands((vs, t, s) => {
    if (t < 0.1) { vs.parked = false; if (vs.ignition.state !== 'running') { vs.ignition.state = 'running'; vs.drivetrain.engineRPM = 800 } }   // a story seat is parked, the key maybe off
    const p = vs.position, v = Math.hypot(vs.velocity.x, vs.velocity.z); s.i ??= 0
    while (s.i < pts.length && Math.hypot(pts[s.i][0] - p.x, pts[s.i][1] - p.z) < Math.max(8, 0.55 * v)) s.i++
    if (s.i >= pts.length) return typeof end === 'function' ? end(vs, t) : end
    const d = pts[s.i][2] / 3.6 - v, a = wrap(Math.atan2(p.x - pts[s.i][0], p.z - pts[s.i][1]) - yawOf(vs.quaternion)), L = Math.hypot(pts[s.i][0] - p.x, pts[s.i][1] - p.z)
    return { steer: Math.atan(2 * 2.83 * Math.sin(a) / L) * (1 + v * v / 900), throttle: Math.max(0, Math.min(1, 0.3 + d * 0.5)), brake: Math.max(0, Math.min(0.8, -d * 0.2 - 0.2)) }   // pure pursuit; the v² term makes up the understeer
  })
  /** `n` firewood bundles laid in the bed, where the yard's own layout puts them (src/debris.js bedDropPoints); loose bodies from then on. T.aboard() counts them. */
  T.bundles = async n => {
    const { bedDropPoints } = await import('/src/debris.js'), bed = (await import('/data/vehicle-models.js')).DEFAULT_VEHICLE_MODEL.bed, D = window.__debris, vs = window.__vs
    if (T._load) D.remove(T._load); T._load = []; T._bed = bed
    bedDropPoints(n, bed, 'trailer').forEach((d, i) => {
      const p = V().set(d.x, bed.floorY + 0.19 + 0.34 * Math.floor(i / 6), d.z).applyQuaternion(vs.quaternion).add(vs.position), q = vs.quaternion.clone().set(d.quaternion.x, d.quaternion.y, d.quaternion.z, d.quaternion.w).premultiply(vs.quaternion)
      const h = D.spawn(d.kind, { x: p.x, y: p.y, z: p.z }, { x: 0, y: 0, z: 0 }, { quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true, noDamage: true, spin: { x: 0, y: 0, z: 0 } })   // none given is a random one, and no two takes alike
      if (!h) throw new Error('bundle model not loaded'); T._load.push(h)
    })
  }
  T.aboard = () => (T._load ?? []).filter(h => { const p = V(), b = T._bed; window.__debris.pose(h, p, cam.quaternion.clone()); p.sub(window.__vs.position).applyQuaternion(window.__vs.quaternion.clone().invert()); return Math.abs(p.x) < 0.95 && p.z > b.frontZ - 0.2 && p.z < b.tailZ + 0.1 && p.y > -0.1 && p.y < 2 }).length
  /** The driving AI, its route draw reset so every pass takes the same road. */
  T.ai = (skill, pace) => { const a = window.__autoDrive; a.setOn(false); Object.assign(a, { skill, pace, _n: 0 }); a.setOn(true) }
  /** One pass: start the driver, wait `pre` sim-seconds, take `secs`. cuts = [[s, view], …], sim-seconds from the driver's start. */
  T.pass = ({ pre, secs, cuts, drive }, sound) => new Promise((resolve, reject) => {
    const canvas = document.querySelector('canvas'), chunks = [], N = Math.round(secs * 60), left = cuts.slice()
    let t0 = null, rec = null, enc = null, shoot = null, n = 0, going = false
    T.log = []; T.logOn = false
    const start = () => {
      going = T.logOn = true
      if (sound) {
        rec = new MediaRecorder(window.__tapCtx.__tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 })
        rec.ondataavailable = e => e.data.size && chunks.push(e.data)
        rec.onstop = () => resolve(new Blob(chunks)); rec.start()
      } else {
        const box = new OffscreenCanvas(1920, 1080), g = box.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'high'
        enc = new VideoEncoder({ output: c => { const u = new Uint8Array(c.byteLength); c.copyTo(u); chunks.push(u) }, error: reject })
        enc.configure({ codec: 'avc1.64002a', width: 1920, height: 1080, bitrate: 60e6, framerate: 60, avc: { format: 'annexb' } })
        shoot = () => { g.drawImage(canvas, 0, 0, 1920, 1080); const f = new VideoFrame(box, { timestamp: Math.round(n * 1e6 / 60) }); enc.encode(f, { keyFrame: n % 60 === 0 }); f.close() }
      }
    }
    T.each = drawn => {
      t0 ??= drawn; const t = drawn - t0 + 1e-4
      while (left.length && t >= left[0][0]) T.view(left.shift()[1])
      if (!going && t >= pre) start()
      if (!going || (sound ? t < pre + secs : n++ < N)) return
      T.each = shoot = null; T.logOn = false
      if (sound) rec.stop(); else enc.flush().then(() => { enc.close(); resolve(new Blob(chunks)) }, reject)
    }
    window.__clock.after = async () => { shoot?.(); while (enc?.state === 'configured' && enc.encodeQueueSize > 2) await new Promise(r => setTimeout(r, 1)) }
    drive()
  })
  T.post = async (p, url) => { const b = await p; await fetch(url, { method: 'POST', mode: 'no-cors', body: b }); return b.size }
}

/** Open the app: `seed` in free roam, or a story run with story = true (the shops). Returns the shot kit. */
export async function open ({ seed, story = false, draft = false, soundOnly = false, out }) {
  mkdirSync(out, { recursive: true })
  const v = await startVite(ROOT); if (!v) throw new Error('vite never came up')
  const port = await freePort()
  const { cleanup } = launchChrome('about:blank', { port, windowSize: '1920,1080', extraArgs: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'] })
  const c = await connect({ port, cmdTimeoutMs: 240000 }), ctl = pageCtl(c), { js } = ctl
  c.on('Runtime.exceptionThrown', p => console.log('page error:', (p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 200)))
  const size = dsf => c.cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: dsf, mobile: false })
  await size(1)
  await c.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(${PRE})()` })
  if (story) { await goLive(c, ctl, { port: v.port, seed }); await skipOpening(ctl) }
  else {
    await c.cmd('Page.navigate', { url: `http://localhost:${v.port}/index.html?nomenu=1&prof=1&seed=${seed}` })
    if (!await until(() => js('window.__rsReady === true'), 120000)) throw new Error('never booted')
    for (const type of ['keyDown', 'keyUp']) await c.cmd('Input.dispatchKeyEvent', { type, key: 'F24', code: 'F24', windowsVirtualKeyCode: 135 })
  }
  await js(`(${PAGE})()`); await js(`import('/src/camera.js').then(m => { window.__T.camMod = m })`); await sleep(1500)
  let sink = null
  // Receives the finished recordings from the page (bytes in, written to `out`; nothing is executed).
  const srv = createServer((q, r) => { const b = []; q.on('data', d => b.push(d)); q.on('end', () => { r.end(); sink?.(Buffer.concat(b)) }) })
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  const T = {
    ...ctl, c, out, sleep, until, size, draft,
    /** True when the page's audio clock runs. It can stall for the whole Mac (coreaudiod), and then every recording is empty: the picture is filmed alone and the run ends with an error. */
    hears: async name => {
      const d = await js('new Promise(r => { const c = window.__tapCtx, t = c?.currentTime ?? 0; setTimeout(() => r((c?.currentTime ?? 0) - t), 1000) })'), ok = d > 0.8 && d < 1.3
      if (!ok) { process.exitCode = 1; console.log(`${name}: NO SOUND TAKE, the audio clock moved ${d.toFixed(2)} s in a second`) }
      return ok
    },
    /** Print the length and level of a recording just made; an empty or short one ends the run with an error. */
    heard: (name, file, secs) => {
      const o = spawnSync(process.env.FFMPEG ?? 'ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const [h, m, x] = (o.match(/time=(\d+):(\d+):([\d.]+)(?![\s\S]*time=)/) ?? []).slice(1).map(Number), len = h * 3600 + m * 60 + x, max = +(o.match(/max_volume: (\S+)/)?.[1] ?? -999), ok = len > secs - 0.3 && max > -70
      if (!ok) process.exitCode = 1
      console.log(`${name}: ${ok ? '' : 'BAD SOUND TAKE, '}sound ${(len || 0).toFixed(2)} s of ${secs}, peak ${max} dB`)
    },
    still: n => screenshot(c, join(out, `${n}.png`)),
    settle: async (max = 25) => { let was = '', still = 0; for (let i = 0; i < max && still < 3; i++) { const w = await js('(w => w.chunks + "," + w.propChunks)(window.__world())'); still = w === was ? still + 1 : 0; was = w; await sleep(700) } },
    /**
     * Film one shot. s: { hour, at: [x, z, heading] (none: where the truck stands), prep: page JS after the seat, drive: page JS
     * that starts the driver (none: parked), pre, secs, view or cuts: [[sim s, view]] }. Writes <name>.mp4, <name>.json (telemetry).
     */
    film: async (name, s) => {
      const cuts = s.cuts ?? [[0, s.view]], logs = [], f = join(out, name), deaf = !draft && !await T.hears(name), mute = draft || deaf
      if (deaf && soundOnly) return null
      for (const sound of mute ? [false] : soundOnly ? [true] : [true, false]) {   // the sound pass is light by its pixel count, not its quality step: the grass a low step drops does not come back
        await size(sound ? 0.5 : draft ? 1 : 1.5)
        await js(`window.__q('${draft ? 'Normal' : 'Ultra'}')`)
        if (s.at) await js(`window.__T.seat(${s.at.join(', ')})`)
        await js(`window.__T.hour(${s.hour ?? 9}); window.__T.view(${JSON.stringify(cuts[0][1])})`)
        if (s.prep) await js(s.prep)
        await sleep(2500); if (!sound) await T.settle()
        const got = new Promise(r => { sink = r }), w0 = Date.now()
        if (!sound) await js('window.__clock.start()')
        await js(`window.__T.post(window.__T.pass({ pre: ${s.pre ?? 0}, secs: ${s.secs}, cuts: ${JSON.stringify(cuts)}, drive: () => { ${s.drive ?? ''} } }, ${sound}), 'http://127.0.0.1:${srv.address().port}/')`)
        if (!sound) await js('window.__clock.stop()')
        await js('window.__T.hands(null)')
        writeFileSync(`${f}.${sound ? 'webm' : 'h264'}`, await got); logs.push(await js('window.__T.log'))
        console.log(`${name}: ${sound ? 'sound' : 'picture'}, ${s.secs} s of game in ${((Date.now() - w0) / 1000).toFixed(0)} s`)
        if (sound) T.heard(name, f + '.webm', s.secs)
      }
      const L = logs.at(-1), old = soundOnly && JSON.parse(readFileSync(f + '.json')); if (old) logs.push(old); else writeFileSync(`${f}.json`, JSON.stringify(L))
      if (!mute) writeFileSync(`${f}.sound.json`, JSON.stringify(logs[0]))
      if (!mute) {   // the same sim moment in both passes, relative to the first frame taken
        const S = logs[0]; let d = 0, j = 0
        const V = logs.at(-1)
        for (const r of V) { const t = r[0] - V[0][0]; while (j < S.length - 1 && S[j][0] - S[0][0] < t) j++; d = Math.max(d, Math.hypot(r[1] - S[j][1], r[3] - S[j][3]) - r[5] / 30) }
        console.log(`${name}: the two passes' drives differ by ${Math.max(0, d).toFixed(2)} m at most`)
      }
      if (soundOnly) {
        renameSync(f + '.mp4', f + '.was.mp4')
        execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-y', '-i', f + '.was.mp4', '-i', f + '.webm', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', f + '.mp4'])
        rmSync(f + '.was.mp4')
      } else execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-y', '-r', '60', '-i', f + '.h264', ...(mute ? [] : ['-i', f + '.webm', '-c:a', 'aac', '-b:a', '256k']), '-c:v', 'copy', '-bsf:v', 'setts=ts=N/60/TB', f + '.mp4'])
      for (const x of ['.h264', '.webm']) rmSync(f + x, { force: true })
      return L
    },
    /**
     * Film the page itself, menus and all, frame-stepped at 60 fps (a screenshot per frame). acts = [[s, async () => …], …]: what the
     * player does, in node (T.js / T.hover / T.click). zoom = [x, y, w]: a 16:9 window of the page, drawn larger (type stays sharp);
     * zoom2 + over = the window it has moved to after `over` s: a slow push over a still page.
     * Not --draft: a real-time sound pass first, then `reset` puts the page back.
     */
    filmUI: async (name, { secs, acts, zoom = [0, 0, 1920], zoom2 = zoom, over = secs, reset }) => {
      const f = join(out, name), N = Math.round(secs * 60)
      const clipAt = t => { const [x, y, w] = zoom.map((a, i) => a + (zoom2[i] - a) * Math.min(1, t / over)); return { x, y, width: w, height: w * 9 / 16, scale: 1920 / w } }
      await size(1); await js(`window.__q('Ultra')`); await sleep(1500)
      const mute = draft || !await T.hears(name)
      if (!mute) {
        await js(`(() => { const ch = [], r = window.__uiRec = new MediaRecorder(window.__tapCtx.__tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 })
          r.ondataavailable = e => ch.push(e.data); r.onstop = () => fetch('http://127.0.0.1:${srv.address().port}/', { method: 'POST', mode: 'no-cors', body: new Blob(ch) }); r.start() })()`)
        const w0 = Date.now(); for (const [at, act] of acts) { await sleep(Math.max(0, at * 1000 - (Date.now() - w0))); await act() }
        await sleep(Math.max(0, secs * 1000 - (Date.now() - w0)))
        const got = new Promise(r => { sink = r }); await js('window.__uiRec.stop()'); writeFileSync(f + '.webm', await got); T.heard(name, f + '.webm', secs)
        await reset?.(); await sleep(1500)
      }
      const dir = f + '-frames', left = acts.slice(); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir)
      await js('window.__clock.after = () => new Promise(r => { window.__go = r }); window.__clock.start()')
      for (let i = 0; i < N; i++) {
        await js('new Promise(r => { const w = () => window.__go ? r() : setTimeout(w, 1); w() })')
        while (left.length && i / 60 >= left[0][0]) await left.shift()[1]()
        const m = await c.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 96, clip: clipAt(i / 60), optimizeForSpeed: true })
        writeFileSync(join(dir, `${String(i).padStart(5, '0')}.jpg`), Buffer.from(m.result.data, 'base64'))
        await js('(() => { const g = window.__go; window.__go = null; g() })()')
      }
      await js('window.__clock.after = null; window.__clock.stop(); window.__go?.(); window.__go = null')
      execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-y', '-framerate', '60', '-i', join(dir, '%05d.jpg'), ...(mute ? [] : ['-i', f + '.webm', '-c:a', 'aac', '-b:a', '256k']), '-vf', 'scale=1920:1080,format=yuv420p', '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', f + '.mp4'])
      rmSync(dir, { recursive: true, force: true }); rmSync(f + '.webm', { force: true }); console.log(`${name}: page, ${secs} s`)
    },
    rect: q => js(`(() => { const b = document.querySelector(${JSON.stringify(q)})?.getBoundingClientRect(); return b && [b.x, b.y, b.width, b.height] })()`),
    hover: async q => { const r = await T.rect(q); if (!r) throw new Error('nothing to hover: ' + q); await c.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0] + Math.min(60, r[2] / 2), y: r[1] + r[3] / 2 }) },
    click: async q => { await T.hover(q); await js(`document.querySelector(${JSON.stringify(q)}).click()`) },
    close: () => { srv.close(); cleanup(); try { v.proc.kill() } catch {} },
  }
  return T
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d
  const { SHOTS } = await import(arg('table', './trailer-shots.mjs')), names = arg('shot', '').split(',').filter(Boolean)
  if (!names.length || names.some(n => !SHOTS[n])) { console.log(Object.entries(SHOTS).map(([n, s]) => `${n.padEnd(16)} seed ${s.seed}  ${s.desc}`).join('\n')); process.exit(names.length ? 1 : 0) }
  let T = null, key = '', bad = 0
  for (const n of names) {   // shots that share a world share the browser
    const s = SHOTS[n], k = `${s.seed}${s.story ?? ''}`
    if (k !== key) { T?.close(); T = await open({ seed: s.seed, story: s.story, draft: process.argv.includes('--draft'), soundOnly: process.argv.includes('--sound'), out: arg('out', join(ROOT, 'wip/trailer/clips')) }); key = k }
    try { if (s.run) await s.run(T, n); else await T.film(n, s) } catch (e) { bad++; console.log(`${n}: FAIL ${e.message}`) }
  }
  T?.close()
  process.exit(bad ? 1 : 0)
}
