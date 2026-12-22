// desktop/check.mjs: `node check.mjs <path to TheRoamer.exe> [--out=dir] [--launcher="wine"]` drives the real wrapper and says
// what works (Node 22+, no install). It opens the exe with Chromium's debugging port on, plays into a run, presses the
// browser's own shortcut keys with real Windows key events, quits, starts it again and looks for the save.
// Prints one PASS / FAIL / INFO line per check; writes check.json + two screenshots. TEST-WINDOWS.md says what is left to the eye.
import { execFile, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const args = process.argv.slice(2), opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const exe = args.find((a) => !a.startsWith('--')), out = resolve(opt('out') ?? 'check-out'), launcher = opt('launcher')
if (!exe) { console.error('usage: node check.mjs <path to TheRoamer.exe> [--out=dir]'); process.exit(2) }
const PORT = 9333 /* host.cc, --debug */, win = process.platform === 'win32'
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms, every = 250) => { const t0 = Date.now(); for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every) } }
const results = []
const say = (verdict, name, detail = '') => { results.push({ verdict, name, detail }); console.log(`${verdict}  ${name}${detail === '' ? '' : '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`) }
const check = (name, ok, detail) => say(ok ? 'PASS' : 'FAIL', name, detail)

async function open (...flags) {
  const [cmd, ...pre] = launcher ? launcher.split(' ') : [exe]
  const proc = spawn(cmd, [...pre, ...(launcher ? [exe] : []), '--debug', ...flags], { cwd: dirname(resolve(exe)), stdio: 'ignore' })
  const exited = new Promise((r) => proc.on('exit', (code) => r({ code })))
  const t0 = Date.now()
  const page = await until(async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('https://roamer.example')), 60000)
  if (!page) { proc.kill(); throw new Error('the window never showed the game page (is the WebView2 Runtime installed?)') }
  const ws = new WebSocket(page.webSocketDebuggerUrl), wait = new Map(), errors = [], workers = new Set()
  let id = 0
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no debugging connection')) })
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id) }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
    else if (m.method === 'Target.attachedToTarget' && m.params.targetInfo.type === 'worker') { workers.add(m.params.targetInfo.url.split('/').pop()); watch(m.params.sessionId) }
  }
  const cmdp = (method, params = {}, sessionId) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); setTimeout(() => r({ error: 'timeout' }), 30000) })
  const js = async (expression) => { const m = await cmdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (m.error || m.result?.exceptionDetails) throw new Error(JSON.stringify(m.error ?? m.result.exceptionDetails).slice(0, 300)); return m.result.result.value }
  const watch = (session) => cmdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, session)   // a worker's own workers report to it, not to the page
  await cmdp('Runtime.enable'); await watch()
  const shot = async (name) => { const m = await cmdp('Page.captureScreenshot', { format: 'png' }); if (m.result) writeFileSync(join(out, name), Buffer.from(m.result.data, 'base64')) }
  return { proc, exited, js, shot, errors, workers, t0 }
}

/** Frames per second over `s` seconds, and the slowest 1 % of frames in ms. */
const fps = (js, s) => js(`new Promise((done) => { const d = []; let last = performance.now(); const t0 = last
  const f = (t) => { d.push(t - last); last = t; if (t - t0 < ${s * 1000}) requestAnimationFrame(f); else { d.sort((a, b) => a - b); done({ fps: +(d.length * 1000 / (t - t0)).toFixed(1), medianMs: +d[d.length >> 1].toFixed(1), p99Ms: +d[Math.floor(d.length * 0.99)].toFixed(1) }) } }
  requestAnimationFrame(f) })`)

/** Real key presses through Windows, to the wrapper's window (debugger key events would skip the browser's shortcut handling). */
const press = (keys) => promisify(execFile)('powershell', ['-NoProfile', '-Command', `$s = New-Object -ComObject WScript.Shell; if (-not $s.AppActivate('The Roamer')) { exit 3 }; Start-Sleep -Milliseconds 300; $s.SendKeys('${keys}')`]).then(() => true, () => false)

const MENU = 'window.__rsReady === true && !!document.getElementById("mm-new")'
const LIVE = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on")'
try {
  let a = await open('--windowed')
  check('the menu loads', await until(() => a.js(MENU), 180000), `${((Date.now() - a.t0) / 1000).toFixed(1)} s`)
  const env = await a.js(`(async () => { const c = document.createElement('canvas').getContext('webgl2'), x = c?.getExtension('WEBGL_debug_renderer_info')
    const ac = new AudioContext(); await Promise.race([ac.resume(), new Promise((r) => setTimeout(r, 1000))])
    return { engine: navigator.userAgent.match(/Edg\\/[\\d.]+/)?.[0], origin: location.origin, secure: isSecureContext, webgl2: !!c, gpu: x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : null, audio: ac.state,
      pads: navigator.getGamepads().filter(Boolean).map((p) => p.id), size: [innerWidth, innerHeight, devicePixelRatio], lock: 'requestPointerLock' in document.body } })()`)
  say('INFO', 'page', env)
  check('WebGL 2 on a real GPU', env.webgl2 && !/swiftshader|basic render|llvmpipe/i.test(env.gpu ?? ''), env.gpu)
  check('sound starts without a click', env.audio === 'running', env.audio)
  check('the menu has a quit item', await a.js('!!document.getElementById("mm-quit")'))
  await a.shot('menu.png')

  await a.js('document.getElementById("pm-story").click()')
  await a.js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  check('a story run goes live (physics WASM + road and terrain workers)', await until(() => a.js(LIVE), 240000))
  check('all three worker scripts ran, the nested one too', ['road-network-worker', 'road-route-worker', 'terrain-worker'].every((n) => [...a.workers].some((w) => w.startsWith(n))), [...a.workers])
  await sleep(5000)
  const rate = await fps(a.js, 15)
  say('INFO', 'frame rate in the run (compare fps with the monitor\'s Hz)', rate)
  await a.shot('run.png')

  if (win) {
    await a.js('window.__still = 1')
    for (const k of ['{F5}', '^r', '^w', '^p', '^f', '%{LEFT}', '{F12}', '^{+}']) { if (!await press(k)) { say('FAIL', 'could not press keys: is the desktop locked, or this a remote shell?'); break } await sleep(400) }
    check('F5, Ctrl+R/W/P/F, Alt+Left, F12, Ctrl++ do nothing', await a.js('window.__still === 1 && devicePixelRatio').catch(() => false) === env.size[2])
    const full = 'Math.abs(innerWidth - screen.width) < 2 && Math.abs(innerHeight - screen.height) < 2'
    await press('{F11}'); check('F11 fills the screen', await until(() => a.js(full), 4000), await a.js('[innerWidth, innerHeight, screen.width, screen.height]'))
    say('INFO', 'frame rate fullscreen', await fps(a.js, 10))
    await press('{F11}'); check('F11 again goes back to a window', await until(() => a.js(`!(${full})`), 4000))
  } else say('INFO', 'real key presses and F11: only tested on Windows')

  await a.js(`localStorage.setItem('wrapper-check', '1')`)
  const idb = (mode, op) => `new Promise((r, j) => { const o = indexedDB.open('wrapper-check', 1); o.onupgradeneeded = () => o.result.createObjectStore('s'); o.onerror = () => j(o.error); o.onsuccess = () => { const q = o.result.transaction('s', '${mode}').objectStore('s').${op}; q.onsuccess = () => r(q.result ?? null); q.onerror = () => j(q.error) } })`
  await a.js(idb('readwrite', `put(7, 'k')`))
  const saved = await a.js('window.__autosave()').catch((e) => String(e))
  say('INFO', 'the game wrote its save', saved)
  check('no page errors', a.errors.length === 0, a.errors.slice(0, 5))
  a.js('document.getElementById("mm-quit").click()').catch(() => {})   // the page is gone before it can answer
  const end = await Promise.race([a.exited, sleep(10000)])
  check('quit closes the program', !!end && end.code === 0, end ? `exit code ${end.code}` : 'still running after 10 s')
  if (!end) a.proc.kill()

  await sleep(3000)
  a = await open('--windowed')
  await until(() => a.js(MENU), 180000)
  check('localStorage survives a restart', await a.js(`localStorage.getItem('wrapper-check')`) === '1')
  check('IndexedDB survives a restart', await a.js(idb('readonly', `get('k')`)) === 7)
  check('the menu offers "continue" (the run was saved)', await until(() => a.js('getComputedStyle(document.getElementById("mm-continue")).display !== "none"'), 10000))
  await a.js(`localStorage.removeItem('wrapper-check'); indexedDB.deleteDatabase('wrapper-check'); 1`)
  if (win) {   // the title-bar X and Alt+F4 are both WM_CLOSE; taskkill without /F sends the same
    await promisify(execFile)('taskkill', ['/PID', String(a.proc.pid)]).catch(() => {})
  } else a.js('document.getElementById("mm-quit").click()').catch(() => {})
  const end2 = await Promise.race([a.exited, sleep(10000)])
  check('closing the window closes the program', !!end2 && end2.code === 0)
  if (!end2) a.proc.kill()
} catch (e) { say('FAIL', 'the check stopped', e.message) }
writeFileSync(join(out, 'check.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 1))
const bad = results.filter((r) => r.verdict === 'FAIL').length
console.log(bad ? `CHECK: ${bad} FAILED` : 'CHECK: all passed')
process.exit(bad ? 1 : 0)
