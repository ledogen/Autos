// test/tire-squeal-skip.mjs — FEAT-398 round 4: the screech's threshold stick/slip process (src/tire-audio.js skipStep,
// skipStrength). Skips fully at the screech floor, sustains from SKIP_END up, and the sounding share and chirp rate
// follow the dwell means. Pure; the takes themselves: tools/audio-proto/squeal-r4-render.mjs.
import { skipStep, skipStrength } from '../src/tire-audio.js'

let a = 1; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
const run = (n, frames = 3600, dt = 1 / 60) => {
  const s = { on: true, left: 0 }, secs = frames * dt; let on = 0, edges = 0, last = 1, sum = 0
  for (let f = 0; f < frames; f++) { const g = skipStep(s, n, dt, rnd); on += g === 1; edges += (g === 1) !== (last === 1); last = g; sum += g }
  return { share: on * dt / secs, perS: edges / secs / 2, mean: sum * dt / secs }
}
const fail = []
if (skipStrength(1.0) !== 1 || skipStrength(0.5) !== 1) fail.push('strength not 1 at/below the floor')
if (skipStrength(6) !== 0 || skipStrength(12) !== 0) fail.push('strength not 0 at/above SKIP_END')
if (!(skipStrength(3) > 0 && skipStrength(3) < 1)) fail.push('strength not between at 3 m/s')
const held = run(0)
if (held.share !== 1) fail.push('n = 0 is not sustained')
const full = run(1), half = run(0.5)
// n = 1: sounding mean 60 ms, caught 50 ms -> share 0.55, ~9 chirps/s (frame-quantised, so loose bounds)
if (full.share < 0.4 || full.share > 0.7) fail.push(`n=1 sounding share ${full.share.toFixed(2)} not ~0.55`)
if (full.perS < 4 || full.perS > 12) fail.push(`n=1 ${full.perS.toFixed(1)} chirps/s not 4..12`)
if (!(half.share > full.share && half.mean > full.mean)) fail.push('weaker skip does not sound more')
console.log(`n=1: sounding ${(100 * full.share).toFixed(0)} %, ${full.perS.toFixed(1)} chirps/s · n=0.5: sounding ${(100 * half.share).toFixed(0)} %, ${half.perS.toFixed(1)}/s, mean gate ${half.mean.toFixed(2)} · n=0: sustained`)
console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'PASS: screech skips at the threshold and sustains above it')
if (fail.length) process.exitCode = 1
