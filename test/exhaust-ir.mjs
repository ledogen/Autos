// FEAT-189 (DEC-595) — rainy-day script, not a gate (macOS: it decodes the FLACs with afconvert). Measures each exhaust's
// IR (src/exhaust-ir.js) against the stock one through the REAL engine loops: the RMS level at the muffler's output in dB
// relative to stock, and its top: the level of the 1–4 kHz band relative to stock's (character, where the muffler acts).
// Run after changing an exhaust's `ir` or the generator:  node test/exhaust-ir.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PARTS } from '../data/parts.js'
import { exhaustIr } from '../src/exhaust-ir.js'

const DIR = new URL('../assets/audio/engine/', import.meta.url).pathname
const tmp = mkdtempSync(join(tmpdir(), 'exhaust-ir-'))
/** A FLAC → { fs, x: Float32Array } (mono, 16-bit PCM WAV via afconvert). */
function load (file) {
  const wav = join(tmp, file + '.wav')
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16', DIR + file, wav])
  const b = readFileSync(wav)
  let o = 12, fs = 0, x = null
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4)
    if (id === 'fmt ') fs = b.readUInt32LE(o + 12)
    if (id === 'data') { x = new Float32Array(n / 2); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(o + 8 + 2 * i) / 32768 }
    o += 8 + n + (n & 1)
  }
  return { fs, x }
}
const db = (v) => 20 * Math.log10(v)
const rms = (y) => Math.sqrt(y.reduce((s, v) => s + v * v, 0) / y.length)
/** Energy of `y` between lo and hi Hz (a plain radix-2 FFT over the first 2^k samples, Hann window). */
function band (y, fs, lo, hi) {
  let n = 1; while (n * 2 <= y.length) n *= 2
  const re = new Float64Array(n), im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = y[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n))
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] } }
  for (let len = 2; len <= n; len *= 2) {
    const a = -2 * Math.PI / len
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k), u = i + k, v = u + len / 2
      const tr = re[v] * c - im[v] * s, ti = re[v] * s + im[v] * c
      re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti
    }
  }
  let e = 0
  for (let k = Math.ceil(lo * n / fs); k <= Math.floor(hi * n / fs); k++) e += re[k] * re[k] + im[k] * im[k]
  return e
}
/** The loop through `ir`, steady state: circular convolution (the loops are seamless), the first `n` output samples. */
function render (x, ir, n) {
  const y = new Float64Array(n), N = x.length
  for (let k = 0; k < ir.length; k++) { const h = ir[k]; for (let i = 0; i < n; i++) y[i] += h * x[((i - k) % N + N) % N] }
  return y
}

const stock = load('muffler-stock.flac')
const ids = ['exhaustStock', ...Object.keys(PARTS).filter(id => PARTS[id].ir)]
const t0 = performance.now()
const irs = ids.map(id => PARTS[id].ir ? exhaustIr(stock.x, PARTS[id].ir, stock.fs) : stock.x)
console.log(`IR build: ${((performance.now() - t0) / (ids.length - 1)).toFixed(0)} ms each at ${stock.fs} Hz; lengths `
  + ids.map((id, i) => `${id} ${(irs[i].length / stock.fs * 1000).toFixed(0)} ms`).join(', '))
console.log('loop'.padEnd(24) + ids.map(id => id.padStart(26)).join(''))
const sum = ids.map(() => 0)
let hdrWorst = -99 // DEC-709: open headers' worst loop vs stock, dB
const LOOPS = ['vulcan30_750_off', 'vulcan30_2340_part', 'vulcan30_4140_full', 'duratec23_750_off', 'duratec23_2340_part', 'duratec23_4140_full']
for (const name of LOOPS) {
  const { x, fs } = load(name + '.flac')
  if (fs !== stock.fs) throw new Error(`${name}: ${fs} Hz, the IR is ${stock.fs}`)
  const n = Math.round(0.3 * fs)
  const cells = irs.map((ir, i) => {
    const y = render(x, ir, n), r = rms(y)
    return { r, top: band(y, fs, 1000, 4000) }
  })
  cells.forEach((c, i) => { sum[i] += db(c.r / cells[0].r) })
  hdrWorst = Math.max(hdrWorst, db(cells[ids.indexOf('exhaustHeaders')].r / cells[0].r))
    const sg = (v) => (v >= 0 ? '+' : '') + v.toFixed(1)
  console.log(name.padEnd(24) + cells.map(c => `${sg(db(c.r / cells[0].r))} dB top ${sg(10 * Math.log10(c.top / cells[0].top))}`.padStart(26)).join(''))
}
console.log('mean'.padEnd(24) + sum.map(s => `${(s / LOOPS.length >= 0 ? '+' : '') + (s / LOOPS.length).toFixed(1)} dB`.padStart(26)).join(''))
console.log('target'.padEnd(24) + ids.map(id => `${(PARTS[id].ir?.louderDb ?? 0) >= 0 ? '+' : ''}${PARTS[id].ir?.louderDb ?? 0} dB`.padStart(26)).join(''))
// DEC-709 ceiling: headers <= +4.5 dB worst loop over stock (was 1.25 x = +1.94), and the loudest rung by mean (DEC-609).
const means = sum.map(s => s / LOOPS.length), hm = means[ids.indexOf('exhaustHeaders')]
if (hdrWorst > 4.5 || means.some((m, i) => ids[i] !== 'exhaustHeaders' && m >= hm)) { console.log(`FAIL: headers worst ${hdrWorst.toFixed(1)} dB / mean ${hm.toFixed(1)}`); process.exitCode = 1 } else console.log(`PASS: headers worst ${hdrWorst.toFixed(1)} dB <= 4.5, loudest rung`)
rmSync(tmp, { recursive: true })
