// test/measure-starter-timing.mjs — BUG-294 rainy-day: how late is the starter, in audio-clock ms, at the OUTPUT?
// Boots ?nomenu=1&seed=6 (a test seed) in headless Chrome, taps whatever reaches ctx.destination with a ScriptProcessor, holds I and
// prints keydown -> cranking -> starter start() -> first output energy -> catch, plus the chug level against the catch's first 100 ms.
// COLD: the key that kills the spawn's running engine is the page's first gesture and the start follows 300 ms later, so the takes may
// still be decoding. WARM: a key first, 4 s for the decode. Roots are compared one after the other: --roots=before:<dir>,after:<dir>
// (default: this checkout). With --wait-for=<file> the later roots wait until that file exists. Through the slot:
//   CHROME_SLOTS=1 tools/chrome-slot.sh node test/measure-starter-timing.mjs --http=8147 --cdp=9347
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'
const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=').slice(1).join('=')
const HTTP = +arg('http', 8147), CDP = +arg('cdp', 9347), WAIT = arg('wait-for', '')
const ROOTS = arg('roots', `here:${process.cwd()}`).split(',').map(r => r.split(':'))
const { cleanup } = launchChrome('about:blank', { port: CDP })
const c = await connect({ port: CDP })
const js = async e => { const r = await c.evalJS(e); if (r.err) throw new Error(r.err); return r.val }
const until = async (f, ms) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await f()) return true; await sleep(100) } return false }
const key = (k, code, down) => c.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) })
await c.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const M = window.__m = { ev: [], blocks: [] }, o = AudioNode.prototype.connect
  const now = () => performance.now() / 1000   // wall clock: headless Chrome may not advance ctx.currentTime at all (the diag line says)
  AudioNode.prototype.connect = function (d, ...a) {
    const r = o.call(this, d, ...a)
    if (d instanceof AudioDestinationNode && !this.__t) {
      this.__t = 1; const cx = window.__ctx = this.context, sp = cx.createScriptProcessor(256, 1, 1)
      sp.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0); let p = 0; for (let i = 0; i < x.length; i++) p += x[i] * x[i]; M.blocks.push([now(), p / x.length]) }
      o.call(this, sp); o.call(sp, cx.destination)
    }
    return r
  }
  const s = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (w = 0, ...r) { if (this.buffer && this.buffer.duration < 2) M.ev.push(['start ' + Math.round(this.buffer.duration * 1000) + 'ms buf' + (this.loop ? ' loop' : ''), now(), w - (window.__ctx ? window.__ctx.currentTime : 0)]); return s.call(this, w, ...r) }
  addEventListener('keydown', e => { if (e.code === 'KeyI' && !e.repeat) { M.ev.push(['keydown', now()]); const c = window.__ctx; M.ev.push(['diag ctx ' + (c && c.state) + ' t=' + (c && c.currentTime.toFixed(3)) + ' blocks so far ' + M.blocks.length, now()]) } }, true)
  let last = null
  const poll = () => { const st = window.__vs && window.__vs.ignition && window.__vs.ignition.state; if (st !== last) { last = st; M.ev.push(['ign ' + st, now()]) } requestAnimationFrame(poll) }
  requestAnimationFrame(poll)
})()` })
const dB = p => 10 * Math.log10(p + 1e-12)
async function run (label, port, warm) {
  await c.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?nomenu=1&seed=6` })
  await until(() => js('window.__rsReady === true').catch(() => false), 120000)
  await sleep(1500)
  if (warm) { await key('Shift', 'ShiftLeft', true); await key('Shift', 'ShiftLeft', false); await sleep(4000) }
  if (await js('window.__vs.ignition?.state') === 'running') {   // nomenu spawns running: a tap kills it (cold: this tap is the first gesture)
    await key('i', 'KeyI', true); await sleep(150); await key('i', 'KeyI', false)
    await until(() => js('window.__vs.ignition?.state === "off"'), 4000); await sleep(warm ? 4000 : 300)
  }
  await js('window.__m.ev.length = 0; window.__m.blocks.length = 0')
  await key('i', 'KeyI', true)
  const ok = await until(() => js('window.__vs.ignition?.state === "running"'), 8000)
  await sleep(500)
  await key('i', 'KeyI', false)
  const m = await js('window.__m'), kd = m.ev.find(e => e[0] === 'keydown')?.[1]
  const base = Math.max(-120, ...m.blocks.filter(b => b[0] < kd && b[0] > kd - 0.5).map(b => dB(b[1])))
  const hot = m.blocks.find(b => b[0] >= kd && dB(b[1]) > Math.max(base + 6, -90))
  const ms = t => ((t - kd) * 1000).toFixed(0).padStart(6)
  console.log(`\n== ${label} ${warm ? 'WARM' : 'COLD'} (caught: ${ok}); output baseline before the key ${base.toFixed(1)} dBFS`)
  for (const e of m.ev) console.log(`  ${ms(e[1])} ms  ${e[0]}${e[2] ? ' (scheduled +' + (e[2] * 1000).toFixed(0) + ' ms)' : ''}`)
  console.log(hot ? `  ${ms(hot[0])} ms  FIRST OUTPUT ENERGY ${dB(hot[1]).toFixed(1)} dBFS (> baseline + 6 dB)` : '  no output energy')
  const cr = m.ev.find(e => e[0] === 'ign cranking')?.[1], ca = m.ev.find(e => e[0] === 'start 1625ms buf')?.[1]
  if (cr != null && ca != null) {
    const mean = (a, b) => { const x = m.blocks.filter(q => q[0] >= a && q[0] < b); return dB(x.reduce((s, q) => s + q[1], 0) / Math.max(1, x.length)) }
    console.log(`  level at the output: crank window ${(ca - cr) * 1000 | 0} ms ${mean(cr, ca).toFixed(1)} dBFS rms, catch first 100 ms ${mean(ca, ca + 0.1).toFixed(1)} dBFS rms`)
  } else console.log('  (no catch take started: no level comparison)')
  console.log('  blocks from keydown (5.8 ms each, dBFS): ' + m.blocks.filter(b => b[0] >= kd).slice(0, 90).map(b => dB(b[1]).toFixed(0)).join(' '))
}
let n = 0
try {
  for (const [label, dir] of ROOTS) {
    if (n && WAIT) await until(() => existsSync(WAIT), 40 * 60000)
    const port = HTTP + n++
    const vite = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'ignore', cwd: dir })
    process.on('exit', () => vite.kill())
    for (let i = 0; i < 100 && !(await fetch(`http://localhost:${port}/`).then(r => r.ok, () => false)); i++) await sleep(200)
    try { await run(label, port, false); await run(label, port, true) } finally { vite.kill() }
  }
} finally { cleanup() }
process.exit(0)
