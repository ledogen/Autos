// test/measure-start-stop-levels.mjs — BUG-294 rainy-day script (not a gate; needs ffmpeg): the level, in dBFS at
// the world bus (default Engine Volume 0.5, before the cab lowpass and master), of the starter take, the key-off
// take and, for reference, the engine at idle and at 3000 rpm under light load, replaying engine-audio.js's mix
// (lift 0.55, stock muffler IR, per-engine trim, cab path). Re-run after a re-bake or a gain change.
import { STARTER_GAIN_DB, KEYOFF_GAIN_DB } from '../src/engine-audio.js'
import { decode, level, convolve } from './lib/audio-level.mjs'
const f = x => x.toFixed(1)
const VOL = 0.5
const g = (lin) => 20 * Math.log10(lin)
const E = 'engine/'
const ir = decode(E + 'muffler-stock').ch[0]
// engine voice after muffler, trim, at the cabin path
const TRIM = 10 ** ((-2.5 - 35) / 20), DYN = 0.55, LOUDEST = -3.0
const voice = (file, peak) => {
  const d = decode(E + file).ch[0]
  // steady state of a loop: tile 3x, convolve, take the last copy
  const t = new Float32Array(d.length * 3); for (let k = 0; k < 3; k++) t.set(d, k * d.length)
  const y = convolve(t, ir).subarray(2 * d.length)
  const lift = 10 ** (DYN * (LOUDEST - peak) / 20)
  return Float32Array.from(y, v => v * lift * TRIM * VOL)
}
const idle = voice('vulcan30_idle_free', -55.78)
console.log('idle   ', JSON.stringify(level([idle])))
// 3000 rpm, throttle 0.15 (light): weights sqrt(w) rows 2340/3110, loads off/part
const r = 3000, wr = Math.log(r / 2340) / Math.log(3110 / 2340), t = 0.15, wl = [1 - t / 0.3, t / 0.3]
let P = 0
for (const [row, wRow, peaks] of [['2340', 1 - wr, [-33.77, -18.21]], ['3110', wr, [-28.34, -15.61]]])
  ['off', 'part'].forEach((ld, i) => { const v = voice(`vulcan30_${row}_${ld}`, peaks[i]); const l = level([v]).rms; P += wRow * wl[i] * 10 ** (l / 10) })
const L = 10 * Math.log10(P)
// static compressor 2:1 above -14 dBFS (knee ignored)
const comp = L > -14 ? -14 + (L + 14) / 2 : L
console.log('3000 rpm light load rms', f(L), 'after compressor', f(comp))
// crank motoring row (engine-sim) at 200 rpm: crank_dry, peak -63.15, rows by motor list; fade=1
for (const [file, pk] of [['vulcan30_crank_dry', -63.15], ['vulcan30_crank500_dry', -62.86]]) { const v = voice(file, pk); console.log(file, JSON.stringify(level([v])), 'rms dB, voice at full weight') }
const OLD_DB = 20 * Math.log10(0.8), v = 20 * Math.log10(VOL)
for (const n of ['keyoff', 'starter-1-crank-head', 'starter-2-chugs', 'starter-3-catch']) {
  const l = level(decode(E + n).ch), now = n === 'keyoff' ? KEYOFF_GAIN_DB : STARTER_GAIN_DB
  console.log(n.padEnd(22), 'rms before', f(l.rms + OLD_DB + v), 'after', f(l.rms + now + v), '| peak before', f(l.peak + OLD_DB + v), 'after', f(l.peak + now + v))
}
