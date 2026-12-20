// tools/audio-proto/squeal-synth.mjs — FEAT-398 tire-squeal takes, pure node (no Chrome, no deps).
//   node tools/audio-proto/squeal-synth.mjs <outDir> [control.wav]
// Both voices are driven by the SAME slip sweep as tools/audio-proto/scenarios/screech-current.js
// (combined slip speed 0 → 12 m/s over t=1..2.5 s, hold, back to 0 by t=6 s; the gate is today's
// SLIP_FLOOR 4 / SLIP_MAX 12 smoothstep) so they A/B against the in-game voice. 7 s, 48 kHz stereo 16-bit.
// ponytail: offline renderer only; if a take is picked it is re-voiced in src/tire-audio.js, not imported.
import { writeFileSync, readFileSync } from 'node:fs'
const SR = 48000, SECS = 7, N = SR * SECS, TAU = 2 * Math.PI
const FLOOR = 4, MAX = 12
const sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x) }
const slip = t => 12 * Math.min(1, Math.max(0, (t - 1) / 1.5)) * Math.min(1, Math.max(0, (6 - t) / 1)) * (t > 1 && t < 6)
const gate = s => sm((s - FLOOR) / (MAX - FLOOR))
let seed = 1398; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 * 2 - 1
// one-pole smoothed noise (a slow random wander); rate in Hz
const wander = hz => { let y = 0; const a = Math.exp(-TAU * hz / SR); return () => (y = a * y + (1 - a) * rnd() * 3.5) }
// RBJ biquad bandpass (constant 0 dB peak)
const bp = (f, Q) => { const w = TAU * f / SR, al = Math.sin(w) / (2 * Q), a0 = 1 + al, b0 = al / a0, a2 = (1 - al) / a0, a1 = -2 * Math.cos(w) / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  return x => { const y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y } }
const lp1 = hz => { const a = Math.exp(-TAU * hz / SR); let y = 0; return x => (y = a * y + (1 - a) * x) }

// Voice A — stick-slip relaxation oscillator (Helmholtz-like saw: slow stick ramp, fast slip snap) at f0,
// through FIXED tread/belt resonances (1.25 / 2.1 / 3.2 kHz): the excitation pitch slides, the formant peaks stay.
function synthA () {
  const out = new Float32Array(N), jit = wander(7), jit2 = wander(1.3), amj = wander(2.5), onset = wander(40)
  const F = [[bp(1250, 9), 1], [bp(2100, 11), .6], [bp(3200, 7), .3]]
  const scrub = bp(2300, 1.4), rumble = lp1(380), rumble2 = lp1(380)
  let ph = 0, last = 0
  for (let i = 0; i < N; i++) {
    const t = i / SR, s = slip(t), g = gate(s), rising = s > last; last = s
    // onset chirp: the squeal breaks in from a low growl and snaps up to pitch over ~0.12 s
    const since = g > 0.02 ? 1 : 0
    const f0 = (780 + 330 * g) * (1 + 0.012 * jit() + 0.006 * jit2() + 0.004 * Math.sin(TAU * 5.3 * t)) * (rising && g < 0.25 ? 0.8 + 0.8 * g : 1)
    ph += f0 / SR; ph -= Math.floor(ph)
    const saw = 2 * ph - 1, ex = saw + 0.35 * Math.sign(saw) * saw * saw       // asymmetric: sharper snap
    let y = 0; for (const [f, a] of F) y += a * f(ex)
    const env = g * (0.75 + 0.25 * Math.max(-1, Math.min(1, amj()))) * (1 + 0.15 * Math.sin(TAU * 27 * t))
    const sc = scrub(rnd()) * (0.10 + 0.30 * Math.abs(y)) * g          // scrub follows the tone's own envelope
    const rb = rumble(rumble2(rnd())) * 9 * sm(s / MAX) * 0.5           // low rubber rumble ~ slip speed
    out[i] = since * (y * env * 0.9 + sc * 0.5) + rb
  }
  return out
}

// Voice B — modal lines: 3 non-harmonic sine lines (what real spectrograms show: 1-3 narrow lines that hop
// and beat), each with its own slow level wander and FM jitter; whole thing AM'd by wheel rev (~5 Hz at
// 10 m/s) and tread-block passing (~110 Hz) = the rough, sandpapery texture; scrub noise under it.
function synthB () {
  const out = new Float32Array(N)
  const L = [[1180, 1], [1530, .7], [2330, .4]].map(([f, a]) => ({ f, a, ph: 0, fm: wander(9), lv: wander(1.1), hop: wander(0.5) }))
  const scrub = bp(2800, 1.4), rumble = lp1(300), rumble2 = lp1(300)
  for (let i = 0; i < N; i++) {
    const t = i / SR, s = slip(t), g = gate(s)
    let y = 0
    for (const l of L) {
      const f = l.f * (1 + 0.10 * g + 0.02 * l.hop()) * (1 + 0.006 * l.fm())
      l.ph += f / SR; l.ph -= Math.floor(l.ph)
      const lv = sm(0.5 + 0.5 * l.lv() * 0.9)                             // line drifts in and out
      y += l.a * lv * Math.sin(TAU * l.ph)
    }
    const am = (1 + 0.25 * Math.sin(TAU * 5.0 * t)) * (1 + 0.22 * Math.sin(TAU * 110 * t + 2 * Math.sin(TAU * 5 * t)))
    const sc = scrub(rnd()) * (0.12 + 0.2 * Math.abs(y)) * g
    const rb = rumble(rumble2(rnd())) * 9 * sm(s / MAX) * 0.5
    out[i] = g * y * am * 0.55 + sc * 0.5 + rb
  }
  return out
}

const rms = (a, t0, t1) => { let e = 0; const i0 = t0 * SR, i1 = t1 * SR; for (let i = i0; i < i1; i++) e += a[i] * a[i]; return Math.sqrt(e / (i1 - i0)) }
function wav (path, mono) {
  const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40)
  for (let i = 0; i < N; i++) { const v = Math.max(-1, Math.min(1, mono[i])) * 32767; b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4) }
  writeFileSync(path, b)
}
const [outDir, ctl] = process.argv.slice(2)
let target = 0.1                                                           // RMS over the full-slide hold, 3-5 s
if (ctl) { const c = readFileSync(ctl), a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = c.readInt16LE(44 + i * 4) / 32768; target = rms(a, 3, 5) }
for (const [name, fn] of [['synth-a-stickslip-formants', synthA], ['synth-b-modal-lines', synthB]]) {
  const a = fn(), k = target / rms(a, 3, 5); for (let i = 0; i < N; i++) a[i] *= k
  let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(a[i]))
  if (pk > 0.98) { for (let i = 0; i < N; i++) a[i] *= 0.98 / pk }
  wav(`${outDir}/${name}.wav`, a); console.log(name, 'rms(3-5s)', rms(a, 3, 5).toFixed(3), 'peak', Math.min(pk, 0.98).toFixed(2))
}
