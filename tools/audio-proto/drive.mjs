// tools/audio-proto/drive.mjs — render a SUSTAINED src/*-audio.js voice offline: an OfflineAudioContext suspended every 1/60 s so the
// scenario's tick() runs like the game's frame loop. performance.now follows the offline clock so
// audioClockLive() reads the clock as live.   node drive.mjs <scenario.js> <out.wav>   (PORT = a Vite serving this checkout, default 3990)
// A scenario file is a function body returning { secs, async setup(), tick(t, state) }; see FEAT-345 / the FEAT-120 2026-11-30 takes.
import { launchChrome, connect, sleep } from '../../test/lib/cdp.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
const [scnFile, outWav] = process.argv.slice(2)
const scn = readFileSync(scnFile, 'utf8')
const SR = 48000
const { cleanup } = launchChrome(`http://localhost:${process.env.PORT || 3990}/package.json`, { port: 9375 })
try {
  const c = await connect({ port: 9375 }); await sleep(500)
  const m = await c.cmd('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `(async () => {
    const S = (() => { ${scn} })()                       // returns { secs, setup: async () => ctxState, tick: (t, st) => {} }
    const off = new OfflineAudioContext(2, Math.ceil(${SR} * S.secs), ${SR})
    const prox = new Proxy(off, { get: (t, k) => k === 'state' ? 'running' : typeof t[k] === 'function' ? t[k].bind(t) : t[k] })
    window.AudioContext = function () { return prox }
    performance.now = () => off.currentTime * 1000
    const st = await S.setup()
    const F = Math.floor(S.secs * 60) - 1
    for (let k = 1; k <= F; k++) off.suspend(k / 60).then(() => { S.tick(k / 60, st); off.resume() })
    S.tick(0, st)
    const buf = await off.startRendering()
    const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length
    let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
    const b = new DataView(new ArrayBuffer(44 + n * 4))
    const w = (o, s) => [...s].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)))
    w(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true)
    b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, ${SR}, true)
    b.setUint32(28, ${SR} * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true)
    w(36, 'data'); b.setUint32(40, n * 4, true)
    for (let i = 0; i < n; i++) { b.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true); b.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true) }
    let s = ''; const u = new Uint8Array(b.buffer)
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
    return { peak, wav: btoa(s) }
  })()` })
  const R = m.result || {}
  if (R.exceptionDetails) { console.error('render failed:', R.exceptionDetails.exception?.description || R.exceptionDetails.text); process.exitCode = 1 }
  else { writeFileSync(outWav, Buffer.from(R.result.value.wav, 'base64')); console.log(outWav, 'peak', (20 * Math.log10(R.result.value.peak)).toFixed(1), 'dBFS') }
  c.close()
} finally { cleanup() }
