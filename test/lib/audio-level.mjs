// test/lib/audio-level.mjs — BUG-294: pure-node level measurement of the shipped audio takes.
// Decodes assets/audio/**.flac with ffmpeg (a dev tool, not a dependency of the game), returns
// per-channel float arrays, rms/peak in dBFS, and the engine chain's muffler convolution (the stock IR,
// unnormalised, exactly as engine-audio.js loads it).
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const AUDIO = join(dirname(fileURLToPath(import.meta.url)), '../../assets/audio/')

/** @returns {{sr:number, ch:Float32Array[]}} */
export function decode (name) {
  const f = AUDIO + name + '.flac'
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=channels,sample_rate', '-of', 'csv=p=0', f]).toString().trim().split(',')
  const sr = +probe[0], n = +probe[1]
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const len = all.length / n, ch = Array.from({ length: n }, () => new Float32Array(len))
  for (let i = 0; i < len; i++) for (let c = 0; c < n; c++) ch[c][i] = all[i * n + c]
  return { sr, ch }
}
const db = x => 20 * Math.log10(Math.max(x, 1e-12))
/** rms (mean power over channels) and sample peak, dBFS. */
export function level (ch) {
  let p = 0, pk = 0, n = 0
  for (const c of ch) for (let i = 0; i < c.length; i++) { p += c[i] * c[i]; pk = Math.max(pk, Math.abs(c[i])); n++ }
  return { rms: db(Math.sqrt(p / n)), peak: db(pk) }
}
function fft (re, im, inv) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(a * k), wi = Math.sin(a * k), u = i + k, v = u + len / 2
      const xr = re[v] * wr - im[v] * wi, xi = re[v] * wi + im[v] * wr
      re[v] = re[u] - xr; im[v] = im[u] - xi; re[u] += xr; im[u] += xi
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}
/** Linear convolution of x with h (WebAudio ConvolverNode with normalize = false). */
export function convolve (x, h) {
  let n = 1; while (n < x.length + h.length) n <<= 1
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n)
  ar.set(x); br.set(h); fft(ar, ai, false); fft(br, bi, false)
  for (let i = 0; i < n; i++) { const r = ar[i] * br[i] - ai[i] * bi[i]; ai[i] = ar[i] * bi[i] + ai[i] * br[i]; ar[i] = r }
  fft(ar, ai, true)
  return Float32Array.from(ar.subarray(0, x.length))   // a looping source: the steady state is the first x.length samples
}
