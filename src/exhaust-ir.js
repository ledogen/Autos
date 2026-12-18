// ── FEAT-189 (DEC-595: "each exhaust should get its own IR"): an exhaust part's impulse response ─────────────────────
//
// An impulse response (IR) is the short filter a ConvolverNode (WebAudio's convolution node) colors a sound with: the
// engine's dry loops run through it in src/engine-audio.js (the muffler). Built here in code from the part's pipe, never
// from an audio file. Pure, no imports: engine-audio.js swaps it in, test/exhaust-ir.mjs measures it.
//
// The stock IR (assets/audio/engine/muffler-stock.flac, engine-sim's own) is the factory pipes AND the body shell the cab
// hears through, and it reproduces the sim's stock sound within ±1 dB per octave band. A mod is a CHANGE to that system,
// so its IR is stock ⊛ h (⊛ = convolution), with h = δ (the stock path) + the muffler's missing loss + the pipe's modes:
//   shelf  a muffler's transmission loss rises with frequency, so taking muffling out is a high shelf (a filter lifting
//          everything above its corner): + open × SHELF_DB above SHELF_HZ, built as G·(δ − a one-pole low-pass at SHELF_HZ).
//          `open` 0 = a factory-grade muffler, 1 = no muffler at all.
//   modes  a pipe closed at the valves and open at the tail rings at its quarter-wave modes, f_n = (2n − 1)·c / 4L_eff,
//          c = 500 m/s (exhaust gas near 620 K), L_eff = L + 0.6·r (the open end's end correction). Each mode is a damped
//          sine with Q = Q_PER_25MM·r/25 mm (wall friction loses less in a wider pipe) and amplitude modeGain/(2n − 1).
// Level: the result is scaled so its energy (Σ x², what white noise through it would carry) is the stock IR's ×
// 10^(louderDb/10). A mod changes the character, not the level, unless the part says louder (the open headers, "the
// loudest"). test/exhaust-ir.mjs measures the RMS through the real engine loops.

const C_GAS = 500            // m/s — speed of sound in exhaust gas at ~620 K (20.05·√T)
const Q_PER_25MM = 3         // [-] a mode's Q in a 25 mm-radius (2 in bore) pipe [DEFAULT]
const MODE_TOP_HZ = 4000     // modes above this sit where the body shell (the stock IR) has already taken ~50 dB
const SHELF_HZ = 400         // Hz — the shelf's corner: where a factory muffler's loss starts to climb [DEFAULT]
const SHELF_DB = 12          // dB — the lift at open = 1, no muffler at all [DEFAULT]
const H_LEN_S = 0.06         // s — h's length: the slowest mode (Q 4.6 at 62 Hz, τ 24 ms) is down 22 dB by then

/** h for `spec` at sample rate `fs`: δ + shelf + modes (unscaled). */
export function exhaustKernel (spec, fs) {
  const h = new Float64Array(Math.round(H_LEN_S * fs))
  h[0] = 1
  const G = spec.open * (Math.pow(10, SHELF_DB / 20) - 1), p = Math.exp(-2 * Math.PI * SHELF_HZ / fs)
  h[0] += G
  for (let i = 0, e = G * (1 - p); i < h.length; i++, e *= p) h[i] -= e
  // FEAT-397 bass (DEC-762, the sport exhaust "a little bassier"): a low shelf, + bassDb below bassHz, built like the high
  // shelf above as Gb·(a one-pole low-pass at bassHz) added to δ, Gb = 10^(bassDb/20) − 1. Exhausts without bassDb skip it.
  if (spec.bassDb) {
    const Gb = Math.pow(10, spec.bassDb / 20) - 1, pb = Math.exp(-2 * Math.PI * spec.bassHz / fs)
    for (let i = 0, e = Gb * (1 - pb); i < h.length; i++, e *= pb) h[i] += e
  }
  const r = spec.boreMm / 2000, Leff = spec.pipeM + 0.6 * r, Q = Q_PER_25MM * r / 0.025
  for (let k = 1; ; k += 2) {
    const f = k * C_GAS / (4 * Leff)
    if (f > MODE_TOP_HZ) break
    const a = spec.modeGain / k, decay = Math.exp(-Math.PI * f / (Q * fs)), w = 2 * Math.PI * f / fs
    for (let i = 0, e = 1; i < h.length; i++, e *= decay) h[i] += a * e * Math.sin(w * i)
  }
  // FEAT-397 rasp: one broad (Q 1.5) damped-sine bump at raspHz, amplitude raspGain — "boost certain frequencies", the muffler's
  // inverse. Linear, so the level match below caps its loudness exactly. Stock/other exhausts omit raspHz.
  if (spec.raspHz) {
    const w = 2 * Math.PI * spec.raspHz / fs, decay = Math.exp(-Math.PI * spec.raspHz / (1.5 * fs))
    for (let i = 0, e = 1; i < h.length; i++, e *= decay) h[i] += spec.raspGain * e * Math.sin(w * i)
  }
  return h
}

/**
 * FEAT-397 distortion: the WaveShaper curve for `spec.drive` kp (positive half) and `spec.driveNeg` kn (negative half, default kp):
 * y = tanh(k·x)/k with k = kp for x > 0 and kn for x < 0 (null when the exhaust has no drive). Gain 1 for small x, |y| <= |x|
 * everywhere: it can only take level away, so it never breaks the loudness cap, and it bites only on the loud peaks (full
 * throttle), not at idle. kn > kp is an asymmetric clip (DEC-722): the rarefaction half-cycle clips harder, which adds even
 * harmonics, the crackle of an open header. engine-audio.js puts it after the compressor. `spec.driveDb` (default 0) is a
 * makeup gain on the curve's output, y = m·tanh(k·x)/k with m = 10^(driveDb/20): the clip takes level off the loud end, the
 * makeup gives it back (owner, card feat397-listen-3: "more distortion and more volume"). It is after the compressor, so it
 * lifts every throttle by the same dB, idle included.
 */
export function driveCurve (spec) {
  if (!spec?.drive) return null
  const c = new Float32Array(2049), kn = spec.driveNeg ?? spec.drive, m = Math.pow(10, (spec.driveDb ?? 0) / 20)
  for (let i = 0; i < c.length; i++) { const x = i / 1024 - 1, k = x < 0 ? kn : spec.drive; c[i] = m * Math.tanh(k * x) / k }
  return c
}

const energy = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return s }

/**
 * The exhaust's IR: `stock` (Float32Array, the stock IR at `fs`) ⊛ exhaustKernel(spec), level-matched (header). Direct
 * convolution: stock 0.227 s × h 0.06 s at 48 kHz is ~31 M multiply-adds, ~30 ms once per exhaust (engine-audio caches it).
 */
export function exhaustIr (stock, spec, fs) {
  const h = exhaustKernel(spec, fs)
  const out = new Float32Array(stock.length + h.length - 1)
  for (let j = 0; j < h.length; j++) {
    const hj = h[j]
    if (hj === 0) continue
    for (let i = 0; i < stock.length; i++) out[i + j] += stock[i] * hj
  }
  const g = Math.sqrt(energy(stock) / energy(out) * Math.pow(10, (spec.louderDb ?? 0) / 10))
  for (let i = 0; i < out.length; i++) out[i] *= g
  return out
}
