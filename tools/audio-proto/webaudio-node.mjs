// tools/audio-proto/webaudio-node.mjs — a minimal Web Audio graph in pure node (FEAT-398 round 4), so a src/*-audio.js module
// renders OFFLINE without Chrome (DEC-630: lanes never start a browser). It implements only what src/tire-audio.js builds:
// GainNode, BiquadFilterNode (lowpass / highpass / bandpass, the spec's cookbook formulas: lowpass Q in dB, bandpass Q linear),
// OscillatorNode (sine / triangle / periodic wave), AudioBufferSourceNode (looped), AudioParams with .value,
// setTargetAtTime and node outputs summed into them (a-rate). Pull-based, one sample at a time, memoised per sample.
// Not a spec implementation: no channel mixing (mono), no k-rate params, filter coefficients refreshed every 16 samples.

class Param {
  constructor (v) { this.v = v; this.ev = null; this.ins = []; this.i = -1; this.out = v }
  get value () { return this.v }
  set value (x) { this.v = x; this.ev = null }
  setTargetAtTime (target, t0, tc) { this.ev = { target, t0, tc } }
  _at (i, ctx) {
    if (this.i === i) return this.out
    this.i = i
    const e = this.ev
    if (e && i / ctx.sampleRate >= e.t0) this.v += (e.target - this.v) * (1 - Math.exp(-1 / (e.tc * ctx.sampleRate)))
    let s = this.v
    for (const n of this.ins) s += n._at(i)
    return (this.out = s)
  }
}

class Node {
  constructor (ctx) { this.ctx = ctx; this.ins = []; this.i = -1; this.y = 0 }
  connect (dst) { dst.ins.push(this); return dst }
  disconnect () {}
  _in (i) { let s = 0; for (const n of this.ins) s += n._at(i); return s }
  _at (i) { if (this.i !== i) { this.i = i; this.y = this._run(i) } return this.y }
}

class Gain extends Node {
  constructor (ctx) { super(ctx); this.gain = new Param(1) }
  _run (i) { return this._in(i) * this.gain._at(i, this.ctx) }
}

class Biquad extends Node {
  constructor (ctx) { super(ctx); this.type = 'lowpass'; this.frequency = new Param(350); this.Q = new Param(1); this.x1 = this.x2 = this.y1 = this.y2 = 0 }
  _coef (f, q) {
    const fs = this.ctx.sampleRate, w = 2 * Math.PI * Math.max(10, Math.min(f, fs / 2 - 10)) / fs, c = Math.cos(w), s = Math.sin(w)
    let b0, b1, b2, a0, a1, a2
    if (this.type === 'lowpass') {
      const a = s / (2 * Math.pow(10, q / 20)); b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a
    } else if (this.type === 'highpass') {   // FEAT-398 scrub bed; Q in dB like lowpass
      const a = s / (2 * Math.pow(10, q / 20)); b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a
    } else {   // bandpass, constant 0 dB peak gain
      const a = s / (2 * Math.max(1e-4, q)); b0 = a; b1 = 0; b2 = -a; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a
    }
    this.k = [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
  }
  _run (i) {
    const f = this.frequency._at(i, this.ctx), q = this.Q._at(i, this.ctx)
    if (!this.k || (i & 15) === 0) this._coef(f, q)
    const [b0, b1, b2, a1, a2] = this.k, x = this._in(i)
    const y = b0 * x + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y
    return y
  }
}

class Osc extends Node {
  constructor (ctx) { super(ctx); this.type = 'sine'; this.frequency = new Param(440); this.ph = 0; this.on = false }
  setPeriodicWave (w) { this.type = 'custom'; this.wave = w }
  start () { this.on = true }
  stop () { this.on = false }
  _run (i) {
    if (!this.on) return 0
    const p = this.ph
    this.ph = (p + this.frequency._at(i, this.ctx) / this.ctx.sampleRate) % 1
    if (this.ph < 0) this.ph += 1
    if (this.type === 'sine') return Math.sin(2 * Math.PI * p)
    if (this.type === 'triangle') return 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5)
    return this.wave.at(p)
  }
}

class Source extends Node {
  constructor (ctx) { super(ctx); this.buffer = null; this.loop = false; this.pos = -1 }
  start (when = 0, offset = 0) { this.pos = Math.floor(offset * this.buffer.sampleRate) }
  stop () { this.pos = -1 }
  _run () {
    if (this.pos < 0) return 0
    const d = this.buffer._d, y = d[this.pos % d.length]
    this.pos++
    if (!this.loop && this.pos >= d.length) this.pos = -1
    return y
  }
}

export class NodeAudioContext {
  constructor (sampleRate = 48000) { this.sampleRate = sampleRate; this.n = 0; this.state = 'running'; this.destination = new Gain(this) }
  get currentTime () { return this.n / this.sampleRate }
  createGain () { return new Gain(this) }
  createBiquadFilter () { return new Biquad(this) }
  createOscillator () { return new Osc(this) }
  createBufferSource () { return new Source(this) }
  createBuffer (ch, n, sr) { const d = new Float32Array(n); return { _d: d, length: n, sampleRate: sr, duration: n / sr, numberOfChannels: 1, getChannelData: () => d } }
  createPeriodicWave (real, imag) {   // normalised to peak 1, like the spec's default
    const N = 2048, tab = new Float32Array(N)
    let pk = 1e-9
    for (let j = 0; j < N; j++) { let s = 0; for (let k = 1; k < real.length; k++) s += real[k] * Math.cos(2 * Math.PI * k * j / N) + imag[k] * Math.sin(2 * Math.PI * k * j / N); tab[j] = s; pk = Math.max(pk, Math.abs(s)) }
    for (let j = 0; j < N; j++) tab[j] /= pk
    return { at: p => tab[Math.floor(p * N) % N] }
  }
  /** Render `secs` into a Float32Array, calling `tick(t)` every `1/fps` s (the game's per-frame update). */
  render (secs, fps, tick) {
    const out = new Float32Array(Math.round(secs * this.sampleRate)), step = Math.round(this.sampleRate / fps)
    for (let i = 0; i < out.length; i++) { this.n = i; if (i % step === 0) tick(i / this.sampleRate); out[i] = this.destination._at(i) }
    return out
  }
}

/** A seeded Math.random (mulberry32), so a take renders the same every run. */
export function seedRandom (seed) {
  let a = seed >>> 0
  Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** 16-bit stereo WAV (the same mono signal on both channels, like the r3 takes). Returns {rms, peak} in dBFS. */
export function wav16 (y, sr) {
  const n = y.length, pcm = Buffer.alloc(n * 4), h = Buffer.alloc(44)
  let e = 0, pk = 0
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, y[i])), q = Math.round(v * 32767); e += y[i] * y[i]; pk = Math.max(pk, Math.abs(y[i])); pcm.writeInt16LE(q, i * 4); pcm.writeInt16LE(q, i * 4 + 2) }
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22)
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return { buf: Buffer.concat([h, pcm]), rms: 10 * Math.log10(e / n + 1e-20), peak: 20 * Math.log10(pk + 1e-20) }
}
