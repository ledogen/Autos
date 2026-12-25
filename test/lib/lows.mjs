// test/lib/lows.mjs — test/autoplay.mjs --lows: the first hour as a person sees it, every drawn frame's period recorded, unclamped.
//
// DEFINITIONS. A frame's period = the time between two frames the GAME drew (its frame cap skips some display refreshes; those are
// not frames). Average fps = frames / their summed periods. "1 % low" = the mean fps of the slowest 1 % of frames: 1000 / (mean period
// of the ceil(1 % × n) longest). 0.1 % low the same. p99 and worst are periods in ms. Only live play counts: no title, no loading screen.
// Two readings of each: `all` (every frame of the valid minutes) and `player` (without the frames the harness made slow: more than
// HARNESS_MS of its own script inside the frame, or within SEAT_MS of a teleport it made, which builds the ground cold; not while the map is up: that open is the game's) and without the
// first LIVE_MS after a loading screen lifts (the last of the load).
// A minute is INVALID (left out) when the page was hidden in it, or its median period is over THROTTLED × the display's: a browser
// throttling a window nobody can see is not the game. `beat` counts frames of 1.5–2.5 display periods apart from the long ones: a 60 fps
// cap against a 59.94 Hz display may drop one now and then.
//
// The build is the PRODUCTION one (vite build into dist/, served by vite preview). Two things are added while bundling, never in src/:
// the modules the bot imports are put on window.__mods, and the quality tier's name can be read. ?prof's user-timing marks are left out.
import { writeFileSync, appendFileSync, mkdirSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { cpus, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

export const HARNESS_MS = 4, SEAT_MS = 10000, LIVE_MS = 3000, THROTTLED = 4, SLOW_MS = 100
const MODS = ['/data/ranger.js', '/src/capture.js', '/src/seed.js', '/src/day-params.js', '/src/camera.js', '/src/throw.js', '/src/sky.js', '/src/gps.js', '/data/items.js', '/data/parts.js', '/data/prop-models.js']

/** The production build of `root` with the bot's handles on it. */
export async function buildLows (root) {
  const { build } = await import('vite')
  await build({ root, logLevel: 'warn', plugins: [{
    name: 'lows-handles', enforce: 'pre',
    transform (code, id) {
      if (!id.split('?')[0].replaceAll('\\', '/').endsWith('/src/main.js')) return
      const at = 'window.__rsReady = true\n', src = code.replaceAll('\r\n', '\n')
      if (!src.includes(at)) throw new Error('lows: main.js no longer sets window.__rsReady on a line of its own')
      return { map: null, code: MODS.map((m, i) => `import * as __lm${i} from '..${m}'\n`).join('')
        + src.replace('if (_PROF) perfEnableUserTiming()', '')
          .replace(at, `window.__mods = { ${MODS.map((m, i) => `'${m}': __lm${i}`).join(', ')} }\nwindow.__quality = () => _qualityName\nwindow.__lowsScene = () => scene\n${at}`) }
    } }] })
  cpSync(join(root, 'test/lib'), join(root, 'dist/test/lib'), { recursive: true })   // the bot's own page helpers, fetched by URL
}

/** Chrome's flags for a real window that keeps drawing when nothing composes it (a display powered off). Vsync and the frame limit stay on. */
export const LOWS_FLAGS = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  '--disable-features=CalculateNativeWinOcclusion', '--enable-precise-memory-info', '--no-first-run', ...(process.platform === 'win32' ? ['--start-fullscreen'] : [])]

// Runs before the page's scripts. Its rAF callback is registered before the game's, so each one sees what the callback before it drew.
const page = (SLOW) => {
  if (window.__lows) return
  const L = window.__lows = { fr: [], raf: [], slow: [], lights: [], built: [], hid: 0, vis: document.visibilityState, wake: false }
  // GL work a frame issued: programs linked, programs drawn for the first time, ms spent waiting on the driver in queries, bytes uploaded
  const zero = () => ({ link: 0, waited: [], by: [], first: [], waitMs: 0, texKB: 0, bufKB: 0, harness: 0 })
  let g = zero()
  const GL = WebGL2RenderingContext.prototype
  const wrap = (n, f) => { const o = GL[n]; GL[n] = function (...a) { const t = performance.now(), r = o.apply(this, a); f(performance.now() - t, a); return r } }
  const kb = a => { let b = 0; for (const x of a) if (x && typeof x === 'object') b += x.byteLength ?? (x.width * x.height * 4 || 0); return b / 1024 }
  for (const n of ['linkProgram', 'compileShader']) wrap(n, dt => { if (n === 'linkProgram') g.link++; g.waitMs += dt })
  for (const n of ['getProgramParameter', 'getProgramInfoLog', 'getShaderParameter', 'getShaderInfoLog', 'getActiveUniform', 'getUniformLocation', 'readPixels', 'clientWaitSync', 'getSyncParameter', 'getBufferSubData', 'getError', 'checkFramebufferStatus']) wrap(n, dt => { g.waitMs += dt })
  for (const n of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D']) wrap(n, (dt, a) => { g.texKB += kb(a) })
  for (const n of ['bufferData', 'bufferSubData']) wrap(n, (dt, a) => { g.bufKB += typeof a[1] === 'number' ? a[1] / 1024 : kb(a) })
  // A program the game USED before the driver said it was built: the main thread stood still for its compile (BUG-186's blocking first use)
  const unbuilt = new WeakSet()
  { const link = GL.linkProgram, par = GL.getProgramParameter, log = GL.getProgramInfoLog, use = p => { if (unbuilt.has(p)) { unbuilt.delete(p); g.waited.push(p) } }
    GL.linkProgram = function (p) { unbuilt.add(p); return link.call(this, p) }
    GL.getProgramInfoLog = function (p) { use(p); return log.call(this, p) }
    GL.getProgramParameter = function (p, n) { if (n !== 0x91B1) use(p); const v = par.call(this, p, n); if (n === 0x91B1 && v) unbuilt.delete(p); return v } }   // COMPLETION_STATUS_KHR never waits
  // A program's FIRST DRAW: the driver may build the pipeline there and then, with no program compiled (BUG-175)
  const drew = new WeakSet(); let cur = null
  { const o = GL.useProgram; GL.useProgram = function (p) { cur = p; return o.call(this, p) } }
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const o = GL[n]; GL[n] = function (a, b, c, d, e) { if (cur && !drew.has(cur)) { drew.add(cur); g.first.push(cur) } return o.call(this, a, b, c, d, e) } }
  /** A harness function with its synchronous time booked to the frame it ran in. */
  const timed = window.__lowsWrap = f => Object.assign(function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { g.harness += performance.now() - t } }, { _lows: true })
  const wrapAll = o => { for (const k in o ?? {}) if (typeof o[k] === 'function' && !o[k]._lows) o[k] = timed(o[k]) }
  document.addEventListener('visibilitychange', () => { L.vis = document.visibilityState; if (L.vis === 'hidden') L.hid = 1 })
  const loafs = []
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration >= SLOW * 0.8) loafs.push({ t: e.startTime, end: e.startTime + e.duration, ms: Math.round(e.duration), blocking: Math.round(e.blockingDuration),
    style: e.styleAndLayoutStart ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart) : 0, scripts: e.scripts.filter(s => s.duration > 10).map(s => `${s.invoker} ${s.sourceFunctionName} ${Math.round(s.duration)} ms`) }) }).observe({ type: 'long-animation-frame' }) } catch {}
  // The game's hitch records, taken before its log is reset and turned to page time
  const seen = new WeakSet(), hits = []; let t0 = null
  const takeHits = () => { try { for (const h of window.__hitches().hitches) if (!seen.has(h)) { seen.add(h); if (h.ms >= SLOW * 0.8) hits.push({ ...h, at: t0 + h.t }) } } catch {} }
  const progs = new Set()
  const where = () => {
    const o = {}, v = window.__vs, q = f => { try { return f() } catch { return null } }
    if (v) { const p = v.position; Object.assign(o, { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z), kmh: Math.round(Math.hypot(v.velocity.x, v.velocity.z) * 3.6), parked: !!v.parked, bore: q(() => +window.__roadSys().boreShadeAt(p.x, p.y, p.z).toFixed(2)) }) }
    o.clockH = q(() => +window.__day().clockH().toFixed(2))
    const t = q(() => window.__tutorial()); o.leg = t && t.phase + (t.stop ? ':' + t.stop : '')
    o.job = q(() => { const m = window.__mission(); return m.state + (m.mission ? ':' + (m.mission.family ?? m.mission.kind ?? '') : '') })
    o.card = q(() => document.getElementById('dialogue-panel').style.display === 'block' ? document.getElementById('dlg-speaker').textContent + ': ' + document.getElementById('dlg-text').textContent.slice(0, 50) : null)
    o.menus = q(() => window.__openMenus().join(',')) || null
    o.lights = q(() => { let s = 0, p = 0; window.__lowsScene().traverseVisible(l => { if (l.isSpotLight) s++; else if (l.isPointLight) p++ }); return `${s} spot ${p} point` })   // the light state the programs are keyed on
    o.programs = q(() => window.__renderer().info.programs.length)
    return o
  }
  let work = null, tPrev = null, drawn = null, count = -1, live = false, phase = null, tick = 0, heap = 0, was = null, liveAt = null
  const context = () => {
    const hud = document.getElementById('run-hud')
    live = !!L.roam || (!!hud && getComputedStyle(hud).display !== 'none')
    try { phase = L.roam ? 'free roam' : window.__tutorial().phase === 'free' ? 'free play' : 'tutorial' } catch { phase = null }
    heap = Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576)
    wrapAll(window.__pt); wrapAll(window.__ap)
    if (window.__hitchReset && !window.__hitchReset._lows) { const o = window.__hitchReset; window.__hitchReset = Object.assign(() => { takeHits(); return o() }, { _lows: true }) }
    t0 ??= window.__perfData ? performance.now() - window.__perfData().sinceLoadMs : null
  }
  // THE LIGHT STATE a frame was drawn in (three.js keys every lit material's program on these counts): spots + spots with a map + points,
  // read off each light and its parents each drawn frame. Its changes are kept with the lights that did it, by name.
  // Which OBJECT a program was built for in a draw: three's own per-object hooks, on the prototype every mesh shares
  const hookDraws = () => {
    let P = window.__lowsScene(); while (P && !Object.hasOwn(P, 'onAfterShadow')) P = Object.getPrototypeOf(P)
    if (!P || P._lows) return; P._lows = true
    const list = window.__renderer().info, n = () => list.programs.length; let n0 = 0
    const who = (o, m, pass) => { const up = []; for (let q = o; q && up.length < 4; q = q.parent) up.push(q.name || q.type); g.by.push(`${pass}: ${up.join(' < ')} [${m?.name || m?.type}${o.isInstancedMesh ? ' instanced' : ''} side ${m?.side}]`) }
    P.onBeforeShadow = P.onBeforeRender = () => { n0 = n() }
    P.onAfterShadow = function (r, o, c, sc, geo, m) { if (n() > n0) who(this, m, 'shadow') }
    P.onAfterRender = function (r, sc, c, geo, m) { if (n() > n0) who(this, m, 'lit') }
  }
  let bulbs = [], state = null, onNow = new Set()
  const lightState = () => {
    if (tick % 15 === 0 || !bulbs.length) { hookDraws(); bulbs = []; window.__lowsScene().traverse(l => { if (l.isLight) bulbs.push(l) }) }
    const on = bulbs.filter(l => { for (let o = l; o; o = o.parent) if (!o.visible) return false; return true }), n = f => on.filter(f).length
    const s = `${n(l => l.isDirectionalLight)} dir (${n(l => l.isDirectionalLight && l.castShadow)} shadow) ${n(l => l.isHemisphereLight)} hemi ${n(l => l.isSpotLight)} spot (${n(l => l.isSpotLight && l.map)} map, ${n(l => l.isSpotLight && l.castShadow)} shadow) ${n(l => l.isPointLight)} point`
    const names = new Set(on.map(l => l.name || l.type)), was = onNow; onNow = names
    if (s === state) return null
    const from = state; state = s
    return { from, to: s, on: [...names].filter(x => !was.has(x)), off: [...was].filter(x => !names.has(x)) }
  }
  const mapUp = () => { try { return window.__map2d().isOpen() } catch { return false } }
  let prev = { g, fresh: [], before: 0 }   // (`before`: the harness's ms one frame further back, as the browser may stamp a held-up frame with the time it was due)
  // the work of the frame BEFORE this one: a frame that takes 3 s starts the next one 3 s late, so the long period holds its work
  const loop = t => {
    requestAnimationFrame(loop)
    if (tPrev !== null) L.raf.push(+(t - tPrev).toFixed(2))
    let n = count, list = null
    try { const i = window.__renderer().info; n = i.render.frame; list = i.programs } catch {}
    const fresh = []
    if (list && list.length !== progs.n) { progs.n = list.length; for (const p of list) if (!progs.has(p.id)) { progs.add(p.id); fresh.push(p.name || p.type) } }
    if (n !== count) {   // the callback before this one drew
      const on = live && !document.body.classList.contains('stage-on')
      try { const c = lightState(), w = c && window.__vs; if (c && on) L.lights.push({ k: 'lights', T: Date.now(), phase, x: Math.round(w.position.x), z: Math.round(w.position.z), kmh: Math.round(Math.hypot(w.velocity.x, w.velocity.z) * 3.6), ...c, built: fresh.length }) } catch {}
      if (on && was && (fresh.length || g.waited.length)) L.built.push({ T: Date.now(), sinceLiveS: Math.round((performance.now() - liveAt) / 1000), made: fresh.length, waited: g.waited.map(q => { const p = list?.find(p => p.program === q); return p ? p.name || p.type : '?' }), by: g.by, state })
      if (drawn !== null && on && was) {
        const ms = +(tPrev - drawn).toFixed(2), seat = Date.now() - (window.__ptSeatAt ?? 0) < SEAT_LIMIT && !mapUp()   // PERF-61: opening the map or an offer is the game's work, however lately the truck was seated
        const flag = (Math.max(g.harness, prev.g.harness, prev.before) > HARNESS_LIMIT ? 1 : 0) | (seat ? 2 : 0) | (performance.now() - liveAt < LIVE_LIMIT ? 4 : 0)
        L.fr.push([Math.round(Date.now() - (performance.now() - tPrev)), ms, phase === 'tutorial' ? 0 : phase === 'free play' ? 1 : 2, flag, Math.round(prev.g.bufKB + prev.g.texKB)])
        if (ms >= SLOW && !(flag & 6)) L.stallN = (L.stallN ?? 0) + 1
        if (ms >= SLOW) L.slow.push({ k: 'slow', T: Date.now(), at: tPrev, from: drawn, ms: Math.round(ms), phase, sinceLiveS: Math.round((performance.now() - liveAt) / 1000), sinceSeatS: window.__ptSeatAt ? Math.round((Date.now() - window.__ptSeatAt) / 1000) : null, ...where(), heapMB: [heap, Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576)],
          gl: Object.fromEntries(Object.entries(prev.g).map(([k, v]) => [k, Array.isArray(v) ? v.length : Math.round(v)])), newPrograms: prev.fresh,
          firstDrawn: prev.g.first.map(q => { const p = list?.find(p => p.program === q); return p ? p.name || p.type : '?' }) })
      }
      if (on && !was) liveAt = performance.now()
      was = on; drawn = tPrev; count = n; prev = { g, fresh, before: prev.g.harness }; g = zero()
    }
    tPrev = t
    if (++tick % 15 === 0) context()
  }
  requestAnimationFrame(loop)
  L.take = () => {
    takeHits()
    const now = performance.now(), out = [], wait = []
    for (const s of L.slow) (now - s.at > 1500 ? out : wait).push(s)   // the hitch and long-frame records land a little after the frame
    L.slow = wait
    for (const s of out) {
      const over = (a, b) => Math.min(b, s.at) - Math.max(a, s.from)
      const h = hits.filter(h => over(h.at, h.at + h.ms) > 0.5 * s.ms).sort((a, b) => b.ms - a.ms)[0]
      if (h) s.hitch = { ms: h.ms, cpu: h.cpu, unattr: h.unattr, prog: h.prog, top: h.top, ev: h.ev }
      const l = loafs.find(l => over(l.t, l.end) > 0.3 * s.ms); if (l) s.longFrame = { ms: l.ms, blocking: l.blocking, style: l.style, scripts: l.scripts }
      delete s.at; delete s.from
    }
    while (hits.length > 200) hits.shift(); while (loafs.length > 200) loafs.shift()
    // main-thread ms by the game's own buckets since the last take, for the phase it is in now (a take across a change of phase is dropped)
    let cpu = null
    try {
      const b = window.__perfData().buckets, ri = window.__ri()
      if (work && work.phase === phase && live) { cpu = { phase, n: (b['frame.render']?.n ?? 0) - work.n, calls: ri.calls, tris: ri.triangles, geoms: ri.geometries, texs: ri.textures, programs: ri.programs, heapMB: heap, kmh: Math.round(Math.hypot(window.__vs.velocity.x, window.__vs.velocity.z) * 3.6), ms: {} }; for (const k in b) { const d = b[k].ms - (work.ms[k] ?? 0); if (d > 0) cpu.ms[k] = +d.toFixed(2) } }
      work = { phase, n: b['frame.render']?.n ?? 0, ms: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.ms])) }
    } catch {}
    const o = { cpu, now: Date.now(), fr: L.fr, raf: L.raf, slow: out, lights: L.lights, built: L.built, vis: L.vis, hid: L.hid || L.vis === 'hidden' ? 1 : 0, wake: L.wake }
    L.fr = []; L.raf = []; L.lights = []; L.built = []; L.hid = 0
    return o
  }
  // The display is kept on while the page is visible (needs a user gesture: the harness evaluates it as one).
  L.lock = async () => {
    if (L.wake) return true
    try { const w = await navigator.wakeLock.request('screen'); L.wake = true; w.addEventListener('release', () => { L.wake = false }); return true } catch (e) { L.wakeWhy = String(e.message ?? e); return false }
  }
}
export const LOWS_PRE = `(${page.toString().replaceAll('SEAT_LIMIT', SEAT_MS).replaceAll('LIVE_LIMIT', LIVE_MS).replaceAll('HARNESS_LIMIT', HARNESS_MS)})(${SLOW_MS})`

// ── the numbers (pure) ──
const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : null
export const HIST = [0, 12.5, 17.5, 20.8, 25, 41.7, 50, 100, 250, 1000]   // ms, each bin's lower edge; the last is open
export function stats (ms, displayMs) {
  if (!ms.length) return null
  const s = [...ms].sort((a, b) => b - a), sum = a => a.reduce((x, y) => x + y, 0), low = q => { const k = Math.ceil(q * s.length); return +(1000 * k / sum(s.slice(0, k))).toFixed(1) }
  return { frames: s.length, seconds: Math.round(sum(s) / 1000), avgFps: +(1000 * s.length / sum(s)).toFixed(1), low1: low(0.01), low01: low(0.001), p99Ms: +s[Math.ceil(0.01 * s.length) - 1].toFixed(1), worstMs: Math.round(s[0]),
    beat: displayMs ? s.filter(x => x >= 1.5 * displayMs && x <= 2.5 * displayMs).length : null, over100: s.filter(x => x > SLOW_MS).length, over100LostS: +(sum(s.filter(x => x > SLOW_MS)) / 1000).toFixed(1) }
}
/** frames: [wall ms, period, phase 0 tutorial | 1 free play | 2 free roam, flag]; minutes: { hidden } by index. */
export function summarize (frames, raf, hidden, t0) {
  const displayMs = raf.length ? +[...raf].sort((a, b) => a - b)[Math.floor(raf.length * 0.2)].toFixed(2) : null   // rAF fires on refreshes: its common short interval
  const by = new Map(); for (const f of frames) { const m = Math.floor((f[0] - t0) / 60000); if (!by.has(m)) by.set(m, []); by.get(m).push(f) }
  const minutes = [...new Set([...by.keys(), ...hidden])].sort((a, b) => a - b).map(m => {
    const p = (by.get(m) ?? []).map(f => f[1]), med = median(p), hist = HIST.map((lo, i) => p.filter(x => x >= lo && x < (HIST[i + 1] ?? Infinity)).length)
    const why = hidden.has(m) ? 'the page was hidden' : med > THROTTLED * displayMs ? `median period ${med} ms: throttled` : null
    return { minute: m, frames: p.length, medianMs: med, refreshMs: [...p].sort((a, b) => a - b)[Math.floor(p.length * 0.2)] ?? null, hist,   // refreshMs: a step in it = the DISPLAY changed its rate (PERF-62: 7.0 to 6.0 inside a stall)
      valid: !why, ...(why ? { why } : {}) }
  })
  const bad = new Set(minutes.filter(m => !m.valid).map(m => m.minute)), ok = frames.filter(f => !bad.has(Math.floor((f[0] - t0) / 60000)))
  const pick = (ph, clean) => stats(ok.filter(f => (ph === null || f[2] === ph) && (!clean || !f[3])).map(f => f[1]), displayMs)
  const both = ph => ({ player: pick(ph, true), all: pick(ph, false) })
  return { displayMs, displayHz: displayMs && +(1000 / displayMs).toFixed(2), validMinutes: minutes.length - bad.size, invalidMinutes: bad.size, overall: both(null), tutorial: both(0), 'free play': both(1), 'free roam': both(2), minutes }
}

/** The recorder on the harness side: poll() every few seconds, the files rewritten as it goes (a cut run keeps what it had). */
export function createLows (dir, meta) {
  mkdirSync(dir, { recursive: true })
  const frames = [], raf = [], hidden = new Set(), per = new Map(), slow = [], work = {}, lights = [], built = []; let t0 = null, last = 0
  const cpu = () => cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return [a[0] + t - c.times.idle, a[1] + t] }, [0, 0])
  let c0 = cpu()
  const write = () => {
    const s = summarize(frames, raf, hidden, t0)
    for (const m of s.minutes) Object.assign(m, per.get(m.minute))
    // per frame, by phase: the game's own buckets (ms of main thread; frame.* are the parts of the loop, the rest nest in them) and the size of the scene
    s.perFrame = Object.fromEntries(Object.entries(work).map(([p, w]) => [p, { frames: w.n, loopMs: +(Object.entries(w.ms).reduce((a, [k, v]) => a + (k.startsWith('frame.') ? v : 0), 0) / w.n).toFixed(2), ...Object.fromEntries(['calls', 'tris', 'geoms', 'texs', 'programs', 'heapMB', 'kmh'].map(k => [k, Math.round(w[k] / w.takes)])), ms: Object.fromEntries(Object.entries(w.ms).map(([k, v]) => [k, +(v / w.n).toFixed(3)]).filter(e => e[1] >= 0.01).sort((a, b) => b[1] - a[1])) }]))
    // what the light state did in play, and the programs the game had to wait for (more than a few in one frame is a freeze on Windows)
    const worst = built.reduce((a, b) => b.waited.length > (a?.waited.length ?? 0) ? b : a, null)
    s.shaders = { lightStates: [...new Set(lights.map(c => c.to))], lightChanges: lights.length, made: built.reduce((a, b) => a + b.made, 0), waited: built.reduce((a, b) => a + b.waited.length, 0), waitedMost: worst?.waited.length ?? 0, waitedMostAt: worst }
    writeFileSync(join(dir, 'lights.json'), JSON.stringify({ lights, built }, null, 1))
    writeFileSync(join(dir, 'lows.json'), JSON.stringify({ definition: '1 % low = mean fps of the slowest 1 % of drawn frames, 1000 / mean(their periods); 0.1 % low the same; player = without the frames the harness itself slowed or the tail of a loading screen (header of test/lib/lows.mjs); minutes.hist bins start at [ms]: ' + HIST.join(', '), ...meta, ...s }, null, 1))
    writeFileSync(join(dir, 'slow-frames.json'), '[\n' + slow.map(x => JSON.stringify(x)).join(',\n') + '\n]\n')
    return s
  }
  return {
    meta, write,
    add (d) {
      t0 ??= d.now; const m = Math.floor((d.now - t0) / 60000)
      if (d.fr.length) appendFileSync(join(dir, 'frames.jsonl'), JSON.stringify({ T: d.fr[0][0], cols: 'period ms, phase (0 tutorial, 1 story free play, 2 free roam), flag (1 harness, 2 after a seat, 4 just out of a loading screen), KB sent to the GPU', f: d.fr.map(f => f.slice(1)) }) + '\n')
      for (const f of d.fr) frames.push(f); for (const r of d.raf) raf.push(r)
      for (const s of d.slow) slow.push({ minute: Math.floor((s.T - t0) / 60000), ...s })
      if (d.hid) hidden.add(m)
      lights.push(...d.lights ?? []); built.push(...d.built ?? [])
      if (d.cpu?.n > 0) { const w = work[d.cpu.phase] ??= { n: 0, takes: 0, ms: {} }; w.n += d.cpu.n; w.takes++; for (const k in d.cpu.ms) w.ms[k] = (w.ms[k] ?? 0) + d.cpu.ms[k]; for (const k of ['calls', 'tris', 'geoms', 'texs', 'programs', 'heapMB', 'kmh']) w[k] = (w[k] ?? 0) + d.cpu[k] }
      if (m !== last) { const c = cpu(); per.set(last, { cpuPct: Math.round(100 * (c[0] - c0[0]) / Math.max(1, c[1] - c0[1])), wakeLock: d.wake }); c0 = c; last = m; write() }
    },
    lines () {
      const s = write(), out = [], f = (n, x) => x && out.push(`   ${n.padEnd(20)} ${String(x.avgFps).padStart(5)} fps avg · 1 % low ${x.low1} · 0.1 % low ${x.low01} · p99 ${x.p99Ms} ms · worst ${x.worstMs} ms · ${x.beat} frames of ~2 refreshes · ${x.over100} over 100 ms (${x.over100LostS} s) · ${x.seconds} s`)
      out.push(`lows → ${dir}`, `   ${meta.gpu ?? ''} · ${meta.viewport} · quality ${meta.quality} · cap ${meta.frameCap} · display ${s.displayHz} Hz · valid minutes ${s.validMinutes} of ${s.validMinutes + s.invalidMinutes} · wake lock ${meta.wakeLock}`)
      for (const p of ['overall', 'tutorial', 'free play', 'free roam']) { f(p + ' (player)', s[p].player); f(p + ' (all)', s[p].all) }
      out.push(`   light states seen: ${s.shaders.lightStates.length} (${s.shaders.lightChanges} changes) · programs built in play: ${s.shaders.made} · waited for: ${s.shaders.waited}, most in one frame ${s.shaders.waitedMost}`)
      const P = Object.keys(s.perFrame), keys = [...new Set(P.flatMap(p => Object.keys(s.perFrame[p].ms).filter(k => k.startsWith('frame.'))))]
      if (P.length) out.push(`   ${'main thread, ms a frame'.padEnd(26)}${P.map(p => p.padStart(11)).join('')}`, ...['loopMs', 'calls', 'tris', 'programs', 'heapMB', 'kmh'].map(k => `   ${k.padEnd(26)}${P.map(p => String(s.perFrame[p][k]).padStart(11)).join('')}`),
        ...keys.map(k => `   ${k.padEnd(26)}${P.map(p => String(s.perFrame[p].ms[k] ?? 0).padStart(11)).join('')}`))
      return out
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {   // the self-check (test/autoplay-lib.mjs runs it)
  const ok = (what, x) => { if (!x) { console.error('FAIL ' + what); process.exit(1) } }
  const ms = [...Array(990).fill(16.7), ...Array(9).fill(50), 2500], s = stats(ms, 16.7)
  ok('1 % low is the mean of the slowest ten', s.low1 === +(1000 * 10 / (9 * 50 + 2500)).toFixed(1)); ok('0.1 % low is the worst one', s.low01 === 0.4 && s.worstMs === 2500); ok('over 100', s.over100 === 1)
  const fr = [], add = (m, p, n, ph = 0, fl = 0) => { for (let i = 0; i < n; i++) fr.push([m * 60000 + i, p, ph, fl]) }
  add(0, 16.7, 3000); add(1, 1000, 59); add(2, 16.7, 3000, 1); add(2, 300, 1, 1, 2); add(3, 16.7, 100)
  const r = summarize(fr, Array(1000).fill(16.7), new Set([3]), 0)
  ok('a throttled and a hidden minute are left out', r.validMinutes === 2 && r.invalidMinutes === 2 && r.overall.all.worstMs === 300)
  ok('a seat\'s frame is not the player\'s', r['free play'].player.worstMs === 17 && r['free play'].all.worstMs === 300)
  ok('the page script parses', !!new Function(LOWS_PRE))
  ok('the beat bucket holds 1.5 to 2.5 refreshes and no more', stats([16.7, 25.1, 33.4, 41.7, 41.8, 60], 16.7).beat === 3)
  ok('a machine that is merely slow stays valid', summarize(Array.from({ length: 600 }, (_, i) => [i, 50, 0, 0]), Array(1000).fill(16.7), new Set(), 0).validMinutes === 1)
  const dir = mkdtempSync(join(tmpdir(), 'lows-')), L = createLows(dir, { quality: 'Normal', frameCap: 0, viewport: 'v' })
  for (let i = 0; i < 40; i++) L.add({ now: 1e6 + i * 5000, fr: Array.from({ length: 300 }, (_, k) => [1e6 + i * 5000 + k, k ? 16.7 : i === 20 ? 2500 : 33.4, i < 25 ? 0 : 2, 0]), raf: Array(300).fill(16.7), hid: i === 30 ? 1 : 0, wake: true, lights: i === 20 ? [{ from: 'a', to: 'b' }] : [], built: i === 20 ? [{ made: 3, waited: ['x', 'y'] }] : [],
    slow: i === 20 ? [{ T: 1e6 + 100000, ms: 2500 }] : [], cpu: { phase: i < 25 ? 'tutorial' : 'free roam', n: 300, calls: 100, tris: 1, geoms: 1, texs: 1, programs: 1, heapMB: 1, kmh: 50, ms: { 'frame.render': 900, 'ribbon.x': 30 } } })
  const out = L.lines().join('\n'), j = JSON.parse(readFileSync(join(dir, 'lows.json'), 'utf8')), sl = JSON.parse(readFileSync(join(dir, 'slow-frames.json'), 'utf8')); rmSync(dir, { recursive: true })
  ok('the files: phases side by side, the hidden minute out, the freeze kept', j.tutorial.player.worstMs === 2500 && j['free roam'].player.over100 === 0 && j.invalidMinutes === 1 && !j.minutes[2].valid && sl.length === 1 && sl[0].minute === 1 && j.perFrame.tutorial.loopMs === 3 && /free roam \(player\)/.test(out) && /frame\.render +3 +3/.test(out))
  ok('the light states and the waited-for programs', /light states seen: 1 \(1 changes\) · programs built in play: 3 · waited for: 2, most in one frame 2/.test(out))
  console.log('PASS lows')
}
