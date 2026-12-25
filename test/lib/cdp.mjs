// test/lib/cdp.mjs — shared Chrome DevTools Protocol client for AUTOS tools (PERF-08 harness).
//
// Extracted from test/screenshot.mjs so screenshot + profiling drivers share one scaffold:
// launch headless Chrome (node's built-in WebSocket + fetch — no playwright), a promise-based
// cmd() channel, Runtime.evaluate helper, event subscription (needed for Tracing.dataCollected),
// Chrome trace capture, and scripted keyboard input.
//
// WebGL renders headless via --use-angle=metal on macOS (CDP_ANGLE overrides; CHROME_BIN the binary). The page needs an HTTP
// server (file:// breaks ES modules): startVite() serves this checkout. Not a gate — never run by `npm test`.
// The small helpers every browser script used to re-type (QUAL-40 TEST-03) live at the bottom: freePort, until, startVite,
// jsOrThrow, screenshot. A new picture job imports them.

import { writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

// INFRA-07: both are env-overridable so the INFRA-01 Windows runner can point at its own Chrome and
// use `CDP_ANGLE=d3d11`. Defaults are the macOS ones every existing script assumed.
// FEAT-390: on Windows the binary is looked for where Chrome installs (machine-wide, then per user) and ANGLE defaults to
// d3d11; macOS is unchanged.
const WIN_CHROME = ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].filter(k => process.env[k]).map(k => join(process.env[k], 'Google', 'Chrome', 'Application', 'chrome.exe'))
export const CHROME = process.env.CHROME_BIN || (process.platform === 'win32'
  ? WIN_CHROME.find(p => existsSync(p)) ?? WIN_CHROME[0] ?? 'chrome.exe'
  : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const ANGLE = process.env.CDP_ANGLE || (process.platform === 'win32' ? 'd3d11' : 'metal')
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// Launch Chrome at `url` with a throwaway profile dir. `headed: true` opens a real window —
// headless compositing differs from real compositing, so perf runs may want both. Audio is muted
// unless `audio: true`.
// Returns { chrome, cleanup }; cleanup kills the process and removes the profile dir
// (also wired to process exit/SIGINT so orphans don't accumulate).
// `bin` overrides the binary for this launch (test/autoplay.mjs --chrome=<path>).
export function launchChrome (url, { port = 9222, headed = false, audio = false, windowSize = '1400,900', extraArgs = [], bin = CHROME } = {}) {
  const userDir = mkdtempSync(join(tmpdir(), 'autos-cdp-'))
  const args = [
    // --mute-audio is the DEFAULT on every harness launch, headed or not: CDP-synthesized keydowns
    // count as a user gesture, so the harness DOES unlock WebAudio and a run would otherwise play
    // the engine drone out of the host's speakers mid-session. Opt back in with `audio: true` when
    // the point of the run is to hear it.
    ...(audio ? [] : ['--mute-audio']),
    ...(headed ? [] : ['--headless=new']),
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDir}`,
    `--use-angle=${ANGLE}`,
    `--window-size=${windowSize}`,
    // A headless Chrome takes its device scale from whatever the OS calls the primary display at launch: on a scale-2 display a
    // 1400x900 window is a 684 px page, cards wrap, and a layout step fails for no fault of the game (PC, 2026-12-24). Pin it.
    ...(headed || extraArgs.some(a => a.startsWith('--force-device-scale-factor')) ? [] : ['--force-device-scale-factor=1']),
    ...extraArgs,
    url,
  ]
  const chrome = spawn(bin, args, { stdio: 'ignore' })
  chrome.on('error', () => {})   // a missing binary: the connect that follows fails and says so; do not crash the process
  // INFRA-15: chrome.kill() returns at once and Chrome (plus its helper processes) is still writing into the profile, so a bare
  // rmSync lost the race and left the directory behind (374 piled up). SIGKILL, then retry the removal while it drains.
  // FEAT-390: cleanup also takes its process listeners off again, so a harness that launches Chrome hundreds of times in a
  // night (autoplay's reboots) does not pile them up.
  const onSig = () => { cleanup(); process.exit(1) }
  const cleanup = () => {
    try { chrome.kill('SIGKILL') } catch {}
    try { rmSync(userDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) } catch {}
    process.off('exit', cleanup); for (const sig of SIGS) process.off(sig, onSig)
  }
  process.on('exit', cleanup)
  // SIGTERM (pkill's default, TaskStop) and SIGHUP (a closed terminal) too: unhandled, node dies without its 'exit'
  // handlers and the headless Chrome lives on, orphaned, rendering on the shared GPU for hours (2026-11-05: two of
  // them skewed another lane's frame traces). SIGKILL can't be caught.
  for (const sig of SIGS) process.on(sig, onSig)
  return { chrome, cleanup }
}

const SIGS = ['SIGINT', 'SIGTERM', 'SIGHUP']

// Poll the CDP HTTP endpoint until the page target appears (Chrome takes a moment to boot).
async function pageWs (port) {
  for (let i = 0; i < 60; i++) {
    try {
      const t = await (await fetch(`http://localhost:${port}/json/list`)).json()
      const p = t.find(x => x.type === 'page' && x.webSocketDebuggerUrl)
      if (p) return p.webSocketDebuggerUrl
    } catch {}
    await sleep(250)
  }
  throw new Error('no page target')
}

// Connect to the page target. Returns a client:
//   cmd(method, params)  — send a command, resolve with the raw response message
//   evalJS(expr)         — Runtime.evaluate returnByValue; resolves { val } or { err }
//   on(method, cb)       — subscribe to a CDP event (e.g. 'Tracing.dataCollected')
//   close()              — close the socket
export async function connect ({ port = 9222, cmdTimeoutMs = 60000 } = {}) {
  const ws = new WebSocket(await pageWs(port))
  await new Promise(r => ws.onopen = r)
  let _id = 0
  const pend = new Map()        // id -> { res, rej, timer }
  const listeners = new Map()   // method -> Set<cb>
  // A dropped socket or a lost response must REJECT, never hang — an unattended profiling run
  // once sat on a pending cmd() for 3 hours. Every command carries a deadline; socket
  // close/error rejects everything in flight.
  const failAll = why => { for (const [, p] of pend) { clearTimeout(p.timer); p.rej(new Error(why)) } pend.clear() }
  ws.onclose = () => failAll('CDP socket closed')
  ws.onerror = () => failAll('CDP socket error')
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.method === 'Inspector.targetCrashed') { failAll('the renderer crashed'); return }   // FEAT-390: fail fast, do not wait out timeouts
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); clearTimeout(p.timer); pend.delete(m.id); p.res(m); return }
    if (m.method && listeners.has(m.method)) for (const cb of listeners.get(m.method)) cb(m.params)
  }
  const cmd = (method, params = {}, { timeoutMs = cmdTimeoutMs } = {}) => new Promise((res, rej) => {
    const id = ++_id
    const timer = setTimeout(() => { pend.delete(id); rej(new Error(`CDP timeout: ${method} after ${timeoutMs} ms`)) }, timeoutMs)
    pend.set(id, { res, rej, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
  // CDP nests the payload: message.result = { result: {type,value}, exceptionDetails }.
  const evalJS = async expr => {
    const m = await cmd('Runtime.evaluate', { expression: expr, returnByValue: true })
    const R = m.result || {}
    if (R.exceptionDetails) return { err: R.exceptionDetails.exception?.description || R.exceptionDetails.text || JSON.stringify(R.exceptionDetails) }
    return { val: R.result?.value }
  }
  const on = (method, cb) => {
    if (!listeners.has(method)) listeners.set(method, new Set())
    listeners.get(method).add(cb)
    return () => listeners.get(method).delete(cb)
  }
  const client = { ws, cmd, evalJS, on, close: () => ws.close() }
  await cmd('Page.enable')
  await cmd('Runtime.enable')
  // CDP_THROTTLE=6 runs the page's main thread at a sixth of its speed: a stand-in for a slow machine (it does not slow the GPU process)
  if (Number(process.env.CDP_THROTTLE) > 1) await cmd('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CDP_THROTTLE) })
  return client
}

// ── Chrome trace capture ─────────────────────────────────────────────────────
// Categories chosen for perf attribution: frame pipeline + user_timing (src/perf.js mirror)
// + GPU process activity. Trace JSON can be tens of MB — events are appended to `outPath`
// incrementally as Tracing.dataCollected batches arrive, not buffered whole.
export const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink.user_timing',
  'toplevel',
  'gpu',
  'disabled-by-default-gpu.service',
  '__metadata',
].join(',')

// Start tracing. Returns a handle; call handle.stop() to end and write the trace file.
export async function startTracing (client, outPath, { categories = TRACE_CATEGORIES } = {}) {
  const events = []
  const off = client.on('Tracing.dataCollected', p => { events.push(...p.value) })
  await client.cmd('Tracing.start', { categories, transferMode: 'ReportEvents' })
  return {
    async stop () {
      // Big traces take a while to flush; give the end+complete handshake its own generous
      // deadline rather than the default cmd timeout, and never wait forever on the complete event.
      const done = new Promise((r, rej) => {
        const offEnd = client.on('Tracing.tracingComplete', () => { offEnd(); clearTimeout(t); r() })
        const t = setTimeout(() => { offEnd(); rej(new Error('Tracing.tracingComplete never arrived (180 s)')) }, 180000)
      })
      await client.cmd('Tracing.end', {}, { timeoutMs: 120000 })
      await done
      off()
      writeFileSync(outPath, JSON.stringify({ traceEvents: events }))
      return { outPath, eventCount: events.length }
    },
  }
}

// ── The last seconds before a stall (PERF-62) ─────────────────────────────────
// Chrome keeps tracing into a ring (the oldest events fall out), so a stall that comes once in an hour is caught without knowing when:
// save() after it has happened. 80 MB holds about 45 s at 60 fps and 20 s at 140 (measured: 400 MB held 240 s at 60). The GPU process is what this is for: the game's own timers cannot see it. gpu.angle carries the driver's
// shader compiles, viz the frames handed to the screen, v8.gc the garbage collector.
export const STALL_CATEGORIES = ['__metadata', 'toplevel', 'gpu', 'gpu.angle', 'viz', 'v8', 'devtools.timeline', 'blink.user_timing', ...['gpu.angle', 'gpu.service', 'gpu.dawn', 'skia.shaders', 'v8.gc', 'devtools.timeline.frame', 'display.framedisplayed', 'viz.gpu_composite_time'].map(c => 'disabled-by-default-' + c)]
export async function traceRing (client, { bufferMB = 80 } = {}) {
  const start = () => client.cmd('Tracing.start', { transferMode: 'ReturnAsStream', streamCompression: 'gzip', traceConfig: { recordMode: 'recordContinuously', traceBufferSizeInKb: bufferMB * 1024, includedCategories: STALL_CATEGORIES, excludedCategories: ['*'] } })
  const r = await start(); if (r.error) throw new Error('tracing would not start: ' + r.error.message)
  return {
    /** Ends the ring, writes it (gzipped JSON, chrome://tracing and ui.perfetto.dev read it) and, unless `last`, starts the next. Resolves with its size in MB. */
    async save (path, last = false) {
      const done = new Promise((res, rej) => { const t = setTimeout(() => { off(); rej(new Error('the trace never ended (180 s)')) }, 180000), off = client.on('Tracing.tracingComplete', p => { off(); clearTimeout(t); res(p) }) })
      const [{ stream }] = await Promise.all([done, client.cmd('Tracing.end', {}, { timeoutMs: 120000 })])
      const parts = []
      for (;;) { const { result: q } = await client.cmd('IO.read', { handle: stream, size: 1 << 20 }); parts.push(Buffer.from(q.data, q.base64Encoded ? 'base64' : 'utf8')); if (q.eof) break }
      await client.cmd('IO.close', { handle: stream })
      const all = Buffer.concat(parts); writeFileSync(path, all)
      if (!last) await start()
      return +(all.length / 1048576).toFixed(1)
    },
  }
}

// ── Scripted keyboard input ──────────────────────────────────────────────────
// Raw down/up dispatch for driving scenarios. `key` is a DOM key value ('w', 'ArrowUp', ' ').
const KEY_CODES = { w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', i: 'KeyI', ' ': 'Space', Shift: 'ShiftLeft', c: 'KeyC' }
export async function keyEvent (client, key, down) {
  const code = KEY_CODES[key] ?? key
  await client.cmd('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp',
    key, code,
    windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
  })
}

// After a CDP timeout: is the page's JS stuck (a game freeze) or is the renderer not answering at all (a stalled tab)?
// Debugger.pause interrupts running JS: a stack within 10 s means JS was running (its top frames name the loop); none
// means the renderer itself is wedged. Returns one line to print (it also names the page URL, since the world code is
// unreadable on a frozen page).
export async function freezeProbe (client) {
  const url = await client.cmd('Runtime.evaluate', { expression: 'location.href' }, { timeoutMs: 3000 }).then(m => m.result?.result?.value, () => 'url unreadable')
  let stack = 'no Debugger.paused in 10 s: the renderer is not answering (a stalled tab, not game JS)'
  try {
    const paused = new Promise(r => client.on('Debugger.paused', r))
    await client.cmd('Debugger.enable', {}, { timeoutMs: 5000 }); await client.cmd('Debugger.pause', {}, { timeoutMs: 5000 })
    const p = await Promise.race([paused, sleep(10000).then(() => null)])
    if (p) stack = 'JS was running; stack: ' + p.callFrames.slice(0, 8).map(f => `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/')}:${f.location.lineNumber + 1}`).join(' < ')
  } catch (err) { stack = `debugger probe failed: ${err.message}` }
  return `  freeze probe (page ${url}): ${stack}`
}

// ── the shared script helpers (QUAL-40 TEST-03) ──────────────────────────────
// A free TCP port, picked by the OS.
export const freePort = () => new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })

// Poll fn until it returns truthy (resolves with that value) or ms elapse (resolves null). A throw counts as not yet.
export async function until (fn, ms, every = 250) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v } catch {} await sleep(every) }
  return null
}

// Serve the checkout at `root` with its own Vite on `port`, killed when this process exits. Resolves once the page
// answers; a Vite that never serves within `ms` ends the run (exit 1), as every script did by hand.
export async function startVite (root, port, ms = 20000) {
  const vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' })
  process.on('exit', () => { try { vite.kill() } catch {} })
  if (!await until(() => fetch(`http://localhost:${port}/`).then(r => r.ok, () => false), ms, 200)) { console.error(`FAIL: vite never served :${port}`); process.exit(1) }
  return vite
}

// client.evalJS that throws on a page exception, naming the expression; resolves with the value.
export async function jsOrThrow (client, expr) {
  const r = await client.evalJS(expr)
  if (r.err) throw new Error(`${r.err} in ${expr.slice(0, 80)}`)
  return r.val
}

// A PNG of the page to `path`.
export async function screenshot (client, path, { timeoutMs = 20000 } = {}) {
  const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs })
  writeFileSync(path, Buffer.from(s.result.data, 'base64'))
}
