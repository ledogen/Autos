/**
 * src/charge-audio.js — FEAT-341 (FEAT-326 PROTOTYPE): the blasting charge, heard. Two sounds, synthesized:
 *
 *   FUSE   a sizzle riding on the charge from the throw to the blast. One looped buffer, built once: highpassed
 *          hiss with sparse crackle clicks (≈ 70/s, each a ~1.5 ms decaying impulse) and a slow sputter in its level.
 *          Positional: each frame its gain is level · min(1, FUSE_REF / d), d the camera → charge distance
 *          (the inverse-distance law WebAudio's PannerNode uses, done as one gain), and a lowpass closes with
 *          distance (air takes the top end first), so the sizzle fades as the charge flies away. No panning.
 *   BLAST  cartoony, not a real bang (owner 2026-11-28: "cute cartoony explosion. fun playful video game vibes"):
 *          a bright POP, a round POMF (a sine dropping 170 → 42 Hz), a broad PUFF (noise under a lowpass sweeping
 *          shut, FEAT-345) and a PITTER-PATTER of rubble ticks landing over the next second. Same distance law, FAR
 *          reference (BLAST_REF), so a blast across the slide is still a blast.
 *
 * Shares the one AudioContext and the world bus (engine-audio.js), like glass-audio.js: fixed levels, no setting.
 * Fire-and-forget nodes are stopped on a schedule and left for GC.
 */

import { getAudioContext, getWorldBus, whiteNoiseBuffer } from './engine-audio.js'

const FUSE_LEVEL = 0.22     // [DEFAULT] peak gain at FUSE_REF or closer
const FUSE_REF = 2.5        // [DEFAULT] m — full level inside this; half at 2×, a tenth at 10×
const BLAST_LEVEL = 0.75    // [DEFAULT]
const BLAST_REF = 12        // [DEFAULT] m
const OPEN_HZ = 16000, FAR_HZ = 2500, FAR_M = 60   // the distance lowpass: OPEN_HZ near → FAR_HZ at FAR_M and on

const _att = (d, ref) => Math.min(1, ref / Math.max(1e-3, d))
const _lpHz = d => OPEN_HZ * (FAR_HZ / OPEN_HZ) ** Math.min(1, d / FAR_M)

let _fuseBuf = null, _noise = null
/** 2 s of fuse: hiss + crackle + sputter, looped. Built once (one AudioContext). */
function _fuse (ctx) {
  if (_fuseBuf) return _fuseBuf
  const n = Math.floor(ctx.sampleRate * 2), sr = ctx.sampleRate
  _fuseBuf = ctx.createBuffer(1, n, sr)
  const d = _fuseBuf.getChannelData(0)
  let crack = 0, sput = 1
  const decay = Math.exp(-1 / (0.0015 * sr)), pCrack = 70 / sr
  for (let i = 0; i < n; i++) {
    if (Math.random() < pCrack) crack = (0.5 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1)
    crack *= decay
    if (i % 512 === 0) sput = 0.55 + Math.random() * 0.45   // the sputter: the hiss level hops ~90×/s
    d[i] = 0.35 * sput * (Math.random() * 2 - 1) + crack * (Math.random() * 0.6 + 0.4)
  }
  return _fuseBuf
}

const _voices = new Map()   // flight object (boss-slide.js `flights` entry) → { src, lp, g }

/**
 * Per render frame: one fuse voice per charge in the air. `flights` [{ p: {x,y,z} }] (BossSlide.flights),
 * `ear` the camera position, `live` false while the sim is held (every fuse goes quiet). A flight that has left the
 * list (gone off, or cleared) has its voice stopped here.
 */
export function stepFuseAudio (flights, ear, live = true) {
  const ctx = getAudioContext(false)
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  for (const f of flights) {
    if (!f.p || _voices.has(f)) continue
    const src = ctx.createBufferSource()
    src.buffer = _fuse(ctx); src.loop = true
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = OPEN_HZ
    const g = ctx.createGain(); g.gain.value = 0
    src.connect(hp); hp.connect(lp); lp.connect(g); g.connect(getWorldBus())
    src.start(t, Math.random() * 2)
    _voices.set(f, { src, lp, g })
  }
  for (const [f, v] of _voices) {
    if (!flights.includes(f)) {
      v.g.gain.setTargetAtTime(0, t, 0.01); v.src.stop(t + 0.08)
      _voices.delete(f)
      continue
    }
    const d = Math.hypot(f.p.x - ear.x, f.p.y - ear.y, f.p.z - ear.z)
    v.g.gain.setTargetAtTime(live ? FUSE_LEVEL * _att(d, FUSE_REF) : 0, t, 0.03)
    v.lp.frequency.setTargetAtTime(_lpHz(d), t, 0.03)
  }
}

/** A charge going off `d` m from the camera. Silent unless the shared AudioContext is running. */
export function playBlast (d) {
  const ctx = getAudioContext(false)
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = _lpHz(d)
  const out = ctx.createGain(); out.gain.value = BLAST_LEVEL * _att(d, BLAST_REF)
  lp.connect(out); out.connect(getWorldBus())
  const noise = (_noise ??= whiteNoiseBuffer(ctx, 1))

  const env = (node, t0, peak, attack, dur) => {
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    node.connect(g); g.connect(lp)
  }

  // POP — a 40 ms square chirp 900 → 260 Hz: the cartoon edge on the front.
  const pop = ctx.createOscillator(); pop.type = 'square'
  pop.frequency.setValueAtTime(900, t); pop.frequency.exponentialRampToValueAtTime(260, t + 0.04)
  env(pop, t, 0.25, 0.002, 0.06)
  pop.start(t); pop.stop(t + 0.07)

  // POMF — the round body.
  const pomf = ctx.createOscillator(); pomf.type = 'sine'
  pomf.frequency.setValueAtTime(170, t); pomf.frequency.exponentialRampToValueAtTime(42, t + 0.4)
  env(pomf, t, 0.8, 0.006, 0.7)
  pomf.start(t); pomf.stop(t + 0.72)

  // PUFF — noise under a lowpass sweeping 5 kHz → 400 Hz. FEAT-345 (owner: "sounds like a tom drum"): louder and longer, so the blast is broadband.
  const puff = ctx.createBufferSource(); puff.buffer = noise
  const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.Q.value = 1.2
  pf.frequency.setValueAtTime(5000, t); pf.frequency.exponentialRampToValueAtTime(400, t + 0.8)
  puff.connect(pf); env(pf, t, 1.1, 0.01, 1.0)
  puff.start(t); puff.stop(t + 1.0)

  // PITTER-PATTER — rubble landing: ~11 short bandpassed ticks, thinning out over 0.25 → 1.3 s.
  for (let i = 0; i < 11; i++) {
    const r = Math.random(), t0 = t + 0.25 + 1.05 * r * r
    const s = ctx.createBufferSource(); s.buffer = noise
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5
    bp.frequency.value = 600 + Math.random() * 1400
    s.connect(bp); env(bp, t0, 0.35 * (1 - 0.6 * r), 0.002, 0.04 + Math.random() * 0.03)
    s.start(t0, Math.random() * 0.8); s.stop(t0 + 0.08)
  }
}
