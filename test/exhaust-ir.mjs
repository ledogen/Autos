// FEAT-189 (DEC-595) — rainy-day script, not a gate (macOS: it decodes the FLACs with afconvert). Measures each exhaust's
// IR (src/exhaust-ir.js) against the stock one through the REAL engine loops: the RMS level at the muffler's output in dB
// relative to stock, and its top: the level of the 1–4 kHz band relative to stock's (character, where the muffler acts).
// Run after changing an exhaust's `ir` or the generator:  node test/exhaust-ir.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PARTS } from '../data/parts.js'
import { exhaustIr, driveCurve } from '../src/exhaust-ir.js'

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

// ── FEAT-397 round 3 (DEC-722): the distortion stage, after the IR. Chain model: loop ⊛ IR, a fixed gain (the engine's trim +
// compressor, approximated as the one gain that puts the stock I4 full-throttle loop at -6 dB rms, the comment's figure in
// engine-audio.js), then the WaveShaper (driveCurve, linear interpolation like WebAudio). Distortion = the residual after the
// best linear fit of the shaped signal on the unshaped one (energy ratio, %): pitch-independent, 0 for a linear stage.
const ROUND2 = { drive: 2 }                        // DEC-709's headers: symmetric tanh, k 2
const ROUND3 = { drive: 2.6, driveNeg: 4 }         // DEC-722's: asymmetric, no makeup (full throttle 3 dB under round 2)
const hdr = PARTS.exhaustHeaders.ir
const shape = (y, curve, g) => {
  if (!curve) return Float64Array.from(y, v => v * g)
  return Float64Array.from(y, v => { const u = Math.max(-1, Math.min(1, v * g)), f = (u + 1) * 1024, i = Math.min(2047, Math.floor(f)); return curve[i] + (curve[i + 1] - curve[i]) * (f - i) })
}
const thd = (lin, out) => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < lin.length; i++) { xy += lin[i] * out[i]; xx += lin[i] * lin[i]; yy += out[i] * out[i] } return 100 * Math.max(0, yy - xy * xy / xx) / yy }
const hIr = irs[ids.indexOf('exhaustHeaders')]
const duraFull = load('duratec23_4140_full.flac')
const G = 0.5 / rms(render(duraFull.x, stock.x, Math.round(0.3 * duraFull.fs)))
const STAGES = [['idle', 'duratec23_750_off'], ['cruise', 'duratec23_2340_part'], ['full', 'duratec23_4140_full']]
const res = {}
console.log('\nDistortion stage (headers IR, I4 loops): round 2 (k 2 symmetric) / round 3 (2.6 / 4) -> today (drive ' + hdr.drive + ' / neg ' + (hdr.driveNeg ?? hdr.drive) + ' / makeup ' + (hdr.driveDb ?? 0) + ' dB)')
for (const [tag, name] of STAGES) {
  const { x, fs } = load(name + '.flac'), n = Math.round(0.3 * fs), lin = render(x, hIr, n)
  const y2 = shape(lin, driveCurve(ROUND2), G), y3 = shape(lin, driveCurve(hdr), G), yr3 = shape(lin, driveCurve(ROUND3), G)
  res[tag] = { thd2: thd(lin, y2), thdr3: thd(lin, yr3), thd3: thd(lin, y3), dB: db(rms(y3) / rms(y2)), dB3: db(rms(y3) / rms(yr3)), top: 10 * Math.log10(band(y3, fs, 1000, 4000) / band(y2, fs, 1000, 4000)), x, fs, lin }
  console.log(`${tag.padEnd(8)} distortion ${res[tag].thd2.toFixed(2)}% / ${res[tag].thdr3.toFixed(2)}% -> ${res[tag].thd3.toFixed(2)}%   level ${res[tag].dB >= 0 ? '+' : ''}${res[tag].dB.toFixed(2)} dB vs round 2, ${res[tag].dB3 >= 0 ? '+' : ''}${res[tag].dB3.toFixed(2)} vs round 3   1-4 kHz ${res[tag].top >= 0 ? '+' : ''}${res[tag].top.toFixed(1)} dB`)
}
// Other exhausts: no drive at all, so the chain's stage is the pass-through they had; and their IRs do not read `drive`.
const others = ids.filter(id => id !== 'exhaustHeaders' && PARTS[id].ir)
const untouched = others.every(id => driveCurve(PARTS[id].ir) === null) && driveCurve(null) === null
const fail = []
if (!untouched) fail.push('a non-header exhaust has a drive')
if (res.full.thd3 < 1.3 * res.full.thdr3) fail.push(`full-throttle distortion ${res.full.thd3.toFixed(2)}% not >= 1.3x round 3's ${res.full.thdr3.toFixed(2)}%`)
if (res.idle.thd3 > 0.5 * res.full.thd3) fail.push('idle distortion not clearly below full throttle')
// Card feat397-listen-3: "more distortion and more volume", full throttle back to round 2's level or a little over.
if (res.full.dB < 0 || res.full.dB > 1.5) fail.push(`full throttle ${res.full.dB.toFixed(2)} dB vs round 2, want 0..+1.5`)
if (!hdr.driveNeg || hdr.driveNeg <= hdr.drive) fail.push('clip is not asymmetric (driveNeg <= drive)')
console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'PASS: headers distort more than round 3 at full throttle, asymmetric, full throttle at round 2 level or over; stock/sport/race have no drive (output identical)')
if (fail.length) process.exitCode = 1

// --takes=<dir>: the owner's A/B clips (Sounds tab): 3 s of the I4 loops through the headers chain, r4 (today) idle/cruise/full
// beside round 3's and round 2's full.
const tk = process.argv.find(a => a.startsWith('--takes='))
if (tk) {
  const dir = tk.slice(8); mkdirSync(dir, { recursive: true })
  const wav = (file, y, fs) => {
    const b = Buffer.alloc(44 + 2 * y.length); b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * y.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
    b.writeUInt32LE(fs, 24); b.writeUInt32LE(2 * fs, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * y.length, 40)
    y.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + 2 * i)); writeFileSync(join(dir, file), b)
  }
  const long = (r) => { const n = 3 * r.fs, y = render(r.x, hIr, n); return y }
  for (const tag of ['idle', 'cruise', 'full']) {
    const y = long(res[tag]); wav(`r4-headers-${tag}.wav`, shape(y, driveCurve(hdr), G), res[tag].fs); wav(`r3-headers-${tag}.wav`, shape(y, driveCurve(ROUND3), G), res[tag].fs)
  }
  wav('r2-headers-full.wav', shape(long(res.full), driveCurve(ROUND2), G), res.full.fs)
  console.log('takes written to ' + dir)
}
rmSync(tmp, { recursive: true })
