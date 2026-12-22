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
import { MUFFLER_GAIN_DB, ENGINE_TRIM_DB, EXTERIOR_TRIM_DB, GROUND_DELAY_S, GROUND_GAIN, COMP_THRESHOLD_DB } from '../src/engine-audio.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { convolve } from './lib/audio-level.mjs'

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
// DEC-709 ceiling: headers <= +4.5 dB worst loop over stock (was 1.25 x = +1.94). Which rung is loudest is judged at the
// OUTPUT below (DEC-762), not here: the compressor and the clips after this stage reorder the IR-level means.
if (hdrWorst > 4.5) { console.log(`FAIL: headers worst ${hdrWorst.toFixed(1)} dB`); process.exitCode = 1 } else console.log(`PASS: headers worst ${hdrWorst.toFixed(1)} dB <= 4.5`)

// ── FEAT-397 (DEC-762): the OUTPUT level, after the whole chain, per exhaust. The volume ladder stock < sport < race < open.
// Chain (src/engine-audio.js, its exported constants, the truck's default sliders from data/ranger.js): loop × its dynamics
// lift → muffler (loop ⊛ IR) → listener path (exterior = the default chase camera: 800 Hz high shelf, 120 Hz low shelf,
// the ground reflection, EXTERIOR_TRIM_DB; cabin = the hood camera: the muffler output as is) → trim (ENGINE_TRIM_DB −
// MUFFLER_GAIN_DB) → compressor (2:1 above COMP_THRESHOLD_DB, 6 dB knee; its makeup is divided back out) → WaveShaper
// (driveCurve) → Engine Volume 0.5 → the −3 dBFS safety limiter's INPUT, where the levels below are read.
// ponytail: the compressor is its static curve applied to the loop's rms (it rides the level: 20 ms attack, 300 ms release),
// not WebAudio's peak detector; a browser OfflineAudioContext render is the exact check if the steps ever look off by ear.
// Distortion = the residual after the best linear fit of the shaped signal on the unshaped one (energy ratio, %).
const R = RANGER_PARAMS, VOL = R.engineAudioVolume, DYN = R.engineAudioDynamics, RATIO = R.engineAudioCompRatio
const ROUND4 = { drive: 3.5, driveNeg: 6, driveDb: 6 }   // DEC-751's headers stage, the owner's "sounds pretty good" anchor
const LADDER = [['stock', 'exhaustStock'], ['sport', 'exhaustMod'], ['race', 'exhaustRace'], ['open', 'exhaustHeaders']]
const peakDb = {}
for (const e of ['vulcan30', 'duratec23']) {
  const man = JSON.parse(readFileSync(DIR + `manifest-${e}.json`, 'utf8'))
  peakDb[e] = { loudest: Math.max(...man.loops.map(l => l.peakDbfs)), loop: Object.fromEntries(man.loops.map(l => [l.file, l.peakDbfs])) }
}
const shape = (y, curve) => !curve ? y : Float64Array.from(y, v => {
  const u = Math.max(-1, Math.min(1, v)), f = (u + 1) * 1024, i = Math.min(2047, Math.floor(f)); return curve[i] + (curve[i + 1] - curve[i]) * (f - i)
})
const thd = (lin, out) => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < lin.length; i++) { xy += lin[i] * out[i]; xx += lin[i] * lin[i]; yy += out[i] * out[i] } return 100 * Math.max(0, yy - xy * xy / xx) / yy }
/** WebAudio's shelf biquads (Audio EQ Cookbook, S = 1), run in place over `y`. */
function shelf (y, fs, type, f0, gDb) {
  const A = Math.pow(10, gDb / 40), w = 2 * Math.PI * f0 / fs, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, s = 2 * Math.sqrt(A) * al
  const hi = type === 'high' ? 1 : -1
  const b0 = A * ((A + 1) + hi * (A - 1) * c + s), b1 = -2 * hi * A * ((A - 1) + hi * (A + 1) * c), b2 = A * ((A + 1) + hi * (A - 1) * c - s)
  const a0 = (A + 1) - hi * (A - 1) * c + s, a1 = 2 * hi * ((A - 1) - hi * (A + 1) * c), a2 = (A + 1) - hi * (A - 1) * c - s
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < y.length; i++) { const x0 = y[i], o = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x0; y2 = y1; y1 = o; y[i] = o }
}
const dbOf = (x) => Math.pow(10, x / 20)
/** The compressor's static gain [dB] at input level L dB: 2:1 above T, quadratic 6 dB knee. */
function compDb (L) {
  const T = COMP_THRESHOLD_DB, W = 6
  const out = L < T - W / 2 ? L : L > T + W / 2 ? T + (L - T) / RATIO : L + (1 / RATIO - 1) * Math.pow(L - T + W / 2, 2) / (2 * W)
  return out - L
}
/** One loop through the chain with exhaust `id`; returns the limiter-input signal and its pre-shaper twin (for distortion). */
const loops = {}
function chain (engine, loop, id, path, spec = PARTS[id].ir) {
  const L = (loops[loop] ??= load(loop + '.flac')), N = L.x.length, xx = new Float32Array(2 * N)
  xx.set(L.x); xx.set(L.x, N)                       // two laps: the second is the looping source's steady state
  let y = Float64Array.from(convolve(xx, irs[ids.indexOf(id)]))
  y = y.map(v => v * dbOf(DYN * (peakDb[engine].loudest - peakDb[engine].loop[loop + '.flac'])))
  if (path === 'ext') {
    shelf(y, L.fs, 'high', 800, R.engineChaseBrightDb); shelf(y, L.fs, 'low', 120, R.engineChaseBoomDb)
    const d = GROUND_DELAY_S * L.fs, di = Math.floor(d), fr = d - di, g = Float64Array.from(y)
    for (let i = di + 1; i < y.length; i++) y[i] += GROUND_GAIN * (g[i - di] * (1 - fr) + g[i - di - 1] * fr)
    y = y.map(v => v * dbOf(EXTERIOR_TRIM_DB))
  }
  y = y.subarray(N).map(v => v * dbOf(ENGINE_TRIM_DB[engine] - MUFFLER_GAIN_DB))
  const cg = dbOf(compDb(db(rms(y))))
  y = y.map(v => v * cg)
  const out = shape(y, driveCurve(spec)).map(v => v * VOL)
  return { out, lin: y.map(v => v * VOL), fs: L.fs }
}
const peak = (y) => db(y.reduce((m, v) => Math.max(m, Math.abs(v)), 0))
const LOADS = { idle: '750_off', cruise: '2340_part', wot: '4140_full' }
const WOT_PEAK = ['3110_full', '4140_full', '5500_full']   // the limiter check: the loud end of the map
const fail = [], tab = {}
for (const e of ['vulcan30', 'duratec23']) for (const path of ['ext', 'cab']) {
  console.log(`\nOutput at the limiter input, ${e} ${path === 'ext' ? 'exterior (chase cam, default)' : 'cabin (hood cam)'}, Engine Volume ${VOL}, dBFS`)
  console.log('exhaust'.padEnd(9) + 'idle rms'.padStart(10) + 'WOT rms'.padStart(10) + 'step'.padStart(7) + 'WOT peak'.padStart(10) + 'WOT dist'.padStart(10) + 'bass'.padStart(7))
  let prev = null
  for (const [tag, id] of LADDER) {
    const idle = chain(e, `${e}_${LOADS.idle}`, id, path), wot = chain(e, `${e}_${LOADS.wot}`, id, path)
    const pk = Math.max(...WOT_PEAK.map(l => peak(chain(e, `${e}_${l}`, id, path).out)))
    // bass: the WOT output's 60–250 Hz over its 250–4000 Hz (the tilt), dB relative to stock's (the sport exhaust's "a little bassier")
    const c = { idle: db(rms(idle.out)), wot: db(rms(wot.out)), pk, dist: thd(wot.lin, wot.out), bass: 10 * Math.log10(band(wot.out, wot.fs, 60, 250) / band(wot.out, wot.fs, 250, 4000)) }
    c.step = prev ? c.wot - prev.wot : 0
    ;(tab[e + path] ??= {})[tag] = c
    console.log(tag.padEnd(9) + c.idle.toFixed(1).padStart(10) + c.wot.toFixed(1).padStart(10) + (prev ? (c.step >= 0 ? '+' : '') + c.step.toFixed(1) : '').padStart(7)
      + c.pk.toFixed(1).padStart(10) + (c.dist.toFixed(1) + '%').padStart(10)
      + ((v) => (v >= 0 ? '+' : '') + v.toFixed(1))(c.bass - (prev ? tab[e + path].stock.bass : c.bass)).padStart(7))
    if (pk > -3) fail.push(`${e} ${path} ${tag}: WOT peak ${pk.toFixed(1)} dBFS, the -3 dBFS limiter acts at the default volume`)
    prev = c
  }
  const t = tab[e + path], tags = LADDER.map(([k]) => k)
  for (let i = 1; i < tags.length; i++) {
    for (const k of ['wot', 'idle']) if (e === 'vulcan30' && t[tags[i]][k] <= t[tags[i - 1]][k]) fail.push(`${e} ${path} ${k}: ${tags[i]} not louder than ${tags[i - 1]}`)
  }
  // Equal dB steps at WOT (the owner's "distribute equally"): every step within ±40 % of the mean step, on the truck's own V6
// and the default camera; the order on the V6 at both cameras. The I4 swap is report-only: its WOT runs ~3.5 dB hotter into
// the compressor and the clips, which squeeze its ladder into ~2.5 dB (a level-dependent makeup would fix it; nobody asked).
  const steps = tags.slice(1).map(k => t[k].step), mean = steps.reduce((a, b) => a + b) / steps.length
  if (e === 'vulcan30' && path === 'ext' && steps.some(s => Math.abs(s - mean) > 0.4 * mean)) fail.push(`${e} ext: WOT steps ${steps.map(s => s.toFixed(1)).join(' / ')} not roughly equal`)
}
// Open = round 4 + 1.4 dB (DEC-762, "10% louder" read as +10 % perceived loudness: 10·log2(1.1) = +1.4 dB), WOT, default path.
const r4 = db(rms(chain('vulcan30', 'vulcan30_' + LOADS.wot, 'exhaustHeaders', 'ext', { ...PARTS.exhaustHeaders.ir, ...ROUND4 }).out))
const lift = tab.vulcan30ext.open.wot - r4
console.log(`\nopen vs round 4 at WOT (V6, chase): ${lift >= 0 ? '+' : ''}${lift.toFixed(2)} dB (want +1.4)`)
if (Math.abs(lift - 1.4) > 0.3) fail.push(`open is ${lift.toFixed(2)} dB over round 4, want +1.4 ± 0.3`)
// Distortion: stock and sport clean, race some (below open's), open the most; idle clearly cleaner than WOT.
const d = tab.vulcan30ext
if (driveCurve(PARTS.exhaustStock.ir) || driveCurve(PARTS.exhaustMod.ir)) fail.push('stock or sport has a drive')
if (d.sport.bass < 1.5) fail.push(`sport only ${d.sport.bass.toFixed(1)} dB bassier than stock (60-250 over 250-4000 Hz), want >= 1.5`)
if (!(d.race.dist > 0.5 && d.race.dist < 0.7 * d.open.dist)) fail.push(`race distortion ${d.race.dist.toFixed(1)}% not between 0.5% and 0.7 x open's ${d.open.dist.toFixed(1)}%`)
console.log(fail.length ? 'FAIL: ' + fail.join('; ') : 'PASS: stock < sport < race < open at idle and WOT (V6, both cameras), sport bassier, equal-ish WOT steps, open +1.4 dB over round 4, limiter idle at volume 0.5')
if (fail.length) process.exitCode = 1

// --takes=<dir>: the owner's A/B clips (Sounds tab): 3 s of the V6 loops through the whole chain, chase camera, per exhaust.
const tk = process.argv.find(a => a.startsWith('--takes='))
if (tk) {
  const dir = tk.slice(8); mkdirSync(dir, { recursive: true })
  const wav = (file, y, fs) => {
    const b = Buffer.alloc(44 + 2 * y.length); b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * y.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
    b.writeUInt32LE(fs, 24); b.writeUInt32LE(2 * fs, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * y.length, 40)
    y.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + 2 * i)); writeFileSync(join(dir, file), b)
  }
  for (const [tag, id] of LADDER) for (const [ld, l] of Object.entries(LOADS)) {
    const { out, fs } = chain('vulcan30', 'vulcan30_' + l, id, 'ext'), y = new Float64Array(3 * fs)
    for (let i = 0; i < y.length; i++) y[i] = out[i % out.length]
    wav(`r5-${tag}-${ld}.wav`, y, fs)
  }
  console.log('takes written to ' + dir)
}
rmSync(tmp, { recursive: true })
