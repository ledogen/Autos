// test/menu-load-probe.mjs — PERF-58 step 1: how long a cold browser looks at the cream backdrop before the menu world shows,
// split by stage, and (--story) what the screen does when a game is started from that menu.
//
// Each run is a FRESH Chrome profile (launchChrome makes a throwaway one), so the HTTP cache is empty: the cold load a new
// player gets. A recorder injected before the page's own scripts (Page.addScriptToEvaluateOnNewDocument) stamps
// performance.now() — ms since navigation start — on:
//   - every perfMark line main.js already prints under ?prof=1 ('init: …', 'reseat: …', 'first animate frame'),
//   - the moment window.__rsReady is assigned (a setter, exact),
//   - per animation frame, the first frame each screen state changes: the boot splash, body.stage-on, __menuWorld()'s
//     menuWorld / worldInit / shown, the load caption, the run HUD, and the terrain ring around the truck filling.
// A per-frame stamp is the frame the player could first see it; a main thread busy in synchronous work delays it exactly as
// it delays the picture. Resource timings add when the WASM, the .glb models and the last script arrived.
//
// "cream" is the stage (src/stage.js, the paper sheet with the truck on its rock) drawn INSTEAD of the world: loop() in
// src/main.js renders it whenever the stage is active and the menu world is not shown, i.e. stage-on && !shown. PERF-58 step 2:
// a load started from the menu holds the menu world's last frame (__menuWorld().held) over the canvas, which is not cream.
//
// USAGE (from the checkout root; Chrome jobs go through tools/chrome-slot.sh):
//   tools/chrome-slot.sh node test/menu-load-probe.mjs --n=5 --story --out=wip/perf-58/menu-load.json
// FLAGS: --n=N runs (5) · --story (start a story run from the menu after it shows) · --story-seed=S (6, the test seed)
//        --dev (Vite dev server instead of the built app; default builds and serves `vite preview`, what players get)
//        --nobuild (serve the dist/ already there) · --noprof (no ?prof=1: no marks, no ring; checks the marks' own cost)
//        --frames=DIR (screencast every composited frame from 1.5 s before the menu world shows to 3 s after, named by ms
//        from SHOWN, plus the truck's height and speed per frame after it: the 'no void, no drop' check, PERF-58 2026-12-21)
//        --port=P (8058) --cdp=P (9258) --headed --timeout=S (180 per wait) --out=FILE
// Not a gate. Never run by npm test.

import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { launchChrome, connect, sleep, until, startVite, jsOrThrow } from './lib/cdp.mjs'

const argv = process.argv.slice(2)
const flag = (k, d) => { const f = argv.find(a => a.startsWith(`--${k}=`)); return f ? f.split('=').slice(1).join('=') : d }
const has = k => argv.includes(`--${k}`)
const N = Number(flag('n', 5)), PORT = Number(flag('port', 8058)), CDP = Number(flag('cdp', 9258))
const STORY = has('story'), STORY_SEED = flag('story-seed', '6'), PROF = !has('noprof'), HEADED = has('headed')
const TIMEOUT = Number(flag('timeout', 180)) * 1000, OUT = flag('out', ''), FRAMES = flag('frames', '')
const ROOT = join(import.meta.dirname, '..')
const vite = join(ROOT, 'node_modules/vite/bin/vite.js')

// ── Serve ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
if (has('dev')) await startVite(ROOT, PORT)
else {
  if (!has('nobuild')) {
    const b = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' })
    if (b.status !== 0) { console.error('FAIL: vite build'); process.exit(1) }
  }
  const p = spawn(process.execPath, [vite, 'preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  process.on('exit', () => { try { p.kill() } catch {} })
  if (!await until(() => fetch(`http://localhost:${PORT}/`).then(r => r.ok, () => false), 20000, 200)) { console.error(`FAIL: preview never served :${PORT}`); process.exit(1) }
}
const URL_ = `http://localhost:${PORT}/index.html${PROF ? '?prof=1' : ''}`

// ── The in-page recorder (runs before any page script) ───────────────────────────────────────────────────────────────────
const RECORDER = `(() => {
  const P = window.__pl = { marks: [], tr: [], t: {} }
  const now = () => performance.now()
  const log = console.log
  console.log = function (...a) {
    const m = typeof a[0] === 'string' && a[0].match(/^\\[perf @\\d+ms\\] (.*)$/)
    if (m) P.marks.push([m[1], now()])
    return log.apply(this, a)
  }
  let rs
  Object.defineProperty(window, '__rsReady', { configurable: true, get: () => rs, set: v => { rs = v; if (!P.t.rsReady) P.t.rsReady = now() } })
  const prev = {}
  const tick = () => {
    const mw = window.__menuWorld?.(), d = document
    const vis = id => { const e = d.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' }
    let ring = false
    try { const w = window.__world?.(); if (w && w.ring) { const n = 2 * (w.ring + w.warm) + 1; ring = w.chunks >= n * n } } catch {}
    const st = { splash: vis('boot-loading'), stageOn: !!d.body?.classList.contains('stage-on'), menuWorld: !!mw?.menuWorld,
      worldInit: !!mw?.worldInit, shown: !!mw?.shown, held: !!mw?.held, caption: vis('load-caption'), runHud: vis('run-hud'), ring }
    st.cream = st.stageOn && !st.shown && !st.held && !st.splash
    const t = now()
    for (const k in st) if (st[k] !== prev[k]) { P.tr.push([t, k, st[k]]); prev[k] = st[k] }
    if (st.shown && !P.t.shownWall) { P.t.shownWall = Date.now(); P.truck = []; }
    if (st.shown && P.truck.length < 400) { const w = window.__world?.(); if (w) P.truck.push([t, w.pos.y, w.speed]) }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})()`

// ── One cold run ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const firstOn = (tr, k, after = -1) => tr.find(([t, kk, v]) => kk === k && v && t > after)?.[0] ?? null
const firstOff = (tr, k, after = -1) => tr.find(([t, kk, v]) => kk === k && !v && t > after)?.[0] ?? null

async function run (i) {
  const { cleanup } = launchChrome('about:blank', { port: CDP, headed: HEADED })
  try {
    const client = await connect({ port: CDP })
    await client.cmd('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER })
    const frames = []
    if (FRAMES) {
      client.on('Page.screencastFrame', f => { frames.push({ wall: f.metadata.timestamp * 1000, data: f.data }); client.cmd('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
      await client.cmd('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 960, maxHeight: 600, everyNthFrame: 1 })
    }
    await client.cmd('Page.navigate', { url: URL_ })
    const js = e => jsOrThrow(client, e)
    if (!await until(() => js('window.__menuWorld?.().shown'), TIMEOUT)) throw new Error(`run ${i}: the menu world never showed: ${JSON.stringify(await client.evalJS('window.__menuWorld?.()'))}`)
    if (PROF) await until(() => js('window.__pl.tr.some(r => r[1] === "ring" && r[2])'), 30000)
    const page = await js(`(() => {
      const r = performance.getEntriesByType('resource'), last = re => Math.max(0, ...r.filter(e => re.test(e.name)).map(e => e.responseEnd))
      const kb = re => Math.round(r.filter(e => re.test(e.name)).reduce((s, e) => s + (e.transferSize || 0), 0) / 1024)
      const nav = performance.getEntriesByType('navigation')[0]
      return { pl: window.__pl, res: { 'html arrived': nav?.responseEnd ?? null, 'last script arrived': last(/\\.m?js(\\?|$)/), 'wasm arrived': last(/\\.wasm(\\?|$)/),
        'last .glb arrived': last(/\\.glb(\\?|$)/) }, kb: { js: kb(/\\.m?js(\\?|$)/), wasm: kb(/\\.wasm(\\?|$)/), glb: kb(/\\.glb(\\?|$)/), all: kb(/./) } }
    })()`)
    const { pl } = page, st = {}
    for (const [k, t] of Object.entries(page.res)) if (t) st[k] = t
    for (const [label, t] of pl.marks) if (!(label in st)) st[label] = t
    if (pl.t.rsReady) st['__rsReady'] = pl.t.rsReady
    for (const [name, k, on] of [['splash lifted (cream painted)', 'splash', false], ['menuWorld seated', 'menuWorld', true],
      ['worldInit (shaders warm)', 'worldInit', true], ['SHOWN', 'shown', true], ['terrain ring full', 'ring', true]]) {
      const t = on ? firstOn(pl.tr, k) : firstOff(pl.tr, k, firstOn(pl.tr, k) ?? -1)
      if (t != null) st[name] = t
    }
    let truck = null
    if (FRAMES) {
      await sleep(3200)
      const pl2 = await js('({ t: window.__pl.t, truck: window.__pl.truck })')
      await client.cmd('Page.stopScreencast')
      const t0 = pl2.truck[0], ys = pl2.truck.map(r => r[1])
      truck = { frames: pl2.truck.length, yAtShown: +t0[1].toFixed(3), maxDropM: +(t0[1] - Math.min(...ys)).toFixed(3), maxRiseM: +(Math.max(...ys) - t0[1]).toFixed(3),
        maxSpeed: +Math.max(...pl2.truck.map(r => r[2])).toFixed(3), speedAtShown: +t0[2].toFixed(3),
        series: pl2.truck.slice(0, 60).map(([t, y, v]) => [Math.round(t - t0[0]), +y.toFixed(3), +v.toFixed(3)]) }
      mkdirSync(FRAMES, { recursive: true })
      let kept = 0
      for (const f of frames) {
        const rel = Math.round(f.wall - pl2.t.shownWall)
        if (rel < -1500 || rel > 3000) continue
        writeFileSync(join(FRAMES, `run${i + 1}-${rel < 0 ? 'cover' : 'shown'}${rel >= 0 ? '+' : ''}${rel}ms.jpg`), Buffer.from(f.data, 'base64')); kept++
      }
      truck.framesSaved = kept
    }
    let story = null
    if (STORY) {
      const tClick = await js(`(() => { window.__settings.playedBefore = true; document.getElementById('mm-new').click()
        document.getElementById('su-seed').value = ${JSON.stringify(STORY_SEED)}; document.getElementById('su-start').click(); return performance.now() })()`)
      const live = await until(() => js('(() => { const t = window.__pl.tr; const h = t.findLast(r => r[1] === "runHud"), s = t.findLast(r => r[1] === "stageOn"); return h?.[2] && s && !s[2] })()'), TIMEOUT)
      const tr = (await js('window.__pl.tr')).filter(r => r[0] >= tClick - 1)
      const rel = t => t == null ? null : t - tClick
      story = { live: !!live, 'menu world hidden': rel(firstOff(tr, 'shown')), 'cream on': rel(firstOn(tr, 'cream')), 'caption on': rel(firstOn(tr, 'caption')),
        'held frame on': rel(firstOn(tr, 'held')), 'held frame off': rel(firstOff(tr, 'held', firstOn(tr, 'held') ?? -1)),
        'cream off (world handed)': rel(firstOff(tr, 'cream', firstOn(tr, 'cream') ?? -1)), 'run HUD on': rel(firstOn(tr, 'runHud')), trace: tr.map(([t, k, v]) => [Math.round(t - tClick), k, v]) }
    }
    client.close()
    return { stages: st, kb: page.kb, trace: pl.tr.map(([t, k, v]) => [Math.round(t), k, v]), truck, story }
  } finally { cleanup(); await sleep(500) }
}

// ── Main ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] }
const fmt = v => v == null ? '     —' : (v / 1000).toFixed(2).padStart(6)
function table (title, runs) {
  const names = [...new Set(runs.flatMap(r => Object.keys(r)))].filter(k => runs.some(r => typeof r[k] === 'number'))
  const rows = names.map(k => { const v = runs.map(r => r[k]).filter(x => typeof x === 'number'); return { k, n: v.length, med: pct(v, 0.5), p90: pct(v, 0.9) } })
    .sort((a, b) => a.med - b.med)
  console.log(`\n${title}\n  ${'stage'.padEnd(46)} median s   p90 s   Δ med s   n`)
  let prev = 0
  for (const r of rows) { console.log(`  ${r.k.padEnd(46)} ${fmt(r.med)}  ${fmt(r.p90)}  ${fmt(r.med - prev)}  ${r.n}`); prev = r.med }
}

console.log(`PERF-58 menu cold load: ${N} runs, ${has('dev') ? 'dev server' : 'built app'}, ${URL_}${STORY ? `, then story seed ${STORY_SEED}` : ''}`)
const results = []
for (let i = 0; i < N; i++) {
  try { const r = await run(i); results.push(r); console.log(`  run ${i + 1}: shown ${fmt(r.stages.SHOWN)} s${r.truck ? ` · truck after shown: drop ${r.truck.maxDropM} m, rise ${r.truck.maxRiseM} m, max speed ${r.truck.maxSpeed} m/s (${r.truck.framesSaved} frames saved)` : ''}${r.story ? ` · story: cream ${fmt(r.story['cream on'])} → ${fmt(r.story['cream off (world handed)'])} s after the click` : ''}`) }
  catch (e) { console.log(`  run ${i + 1}: FAILED ${e.message}`) }
}
if (!results.length) process.exit(1)
table('BOOT (s since navigation start; Δ = this stage minus the one above it)', results.map(r => r.stages))
const kb = k => pct(results.map(r => r.kb[k]), 0.5)
console.log(`  downloaded (median kB): js ${kb('js')} · wasm ${kb('wasm')} · glb ${kb('glb')} · all ${kb('all')} (main thread only; worker fetches not counted)`)
if (STORY) {
  table('STORY START (s since the start click)', results.map(r => r.story).filter(Boolean))
  const cut = results.filter(r => r.story && r.story['cream on'] != null).length
  console.log(`  cream showed after the click in ${cut}/${results.length} runs (0 = the menu world was held to the hand-over)`)
}
if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify({ meta: { n: N, url: URL_, dev: has('dev'), story: STORY, at: new Date().toISOString() }, results }, null, 2)); console.log(`\n  wrote ${OUT}`) }
process.exit(0)
