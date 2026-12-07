/**
 * src/contact-audio.js — FEAT-120: the truck's contact one-shots. All synthesized, on the one shared
 * AudioContext and the world bus (engine-audio.js). The owner kept each take on 2026-11-02 ("cheap but
 * acceptable for now"). The prototypes are tools/audio-proto/proto.js.
 *
 *   bump-stop clunk — a strut bottoming on its rubber stop: one recorded take (FEAT-344; low / med / high by
 *                     the peak force, each already carrying the synth thump under the recording).
 *                     One per contact.
 *   collision hit   — FEAT-344: a landed impact (the damage model's feedContact) as one of two recorded
 *                     metal hits per size (small / med / big by its Δv); big hits add a debris take.
 *   landing thud    — after air, once per landing (not per wheel): a kick body 120 → 38 Hz, level
 *                     from the vertical speed at touchdown, then a few suspension-rattle ticks.
 * The brake squeal is gone (owner, 2026-11-07: "seems to trigger at random times and is way too loud.
 * remove it for now"). Its take stays in tools/audio-proto/proto.js.
 *
 * stepContactAudio runs on the FIXED physics step (main.js, after the damage step) because the
 * signals it reads — vehicleState.bumpForce and the per-wheel tire loads — are per-step peaks.
 * Every voice creates its nodes per event and lets them stop (one-shots; FEAT-120 allows it).
 */

import { noteHit } from './hit-feedback.js'   // FEAT-367
import { padHit } from './pad-rumble.js'   // FEAT-247: the same two events, felt
import { getAudioContext, getWorldBus, whiteNoiseBuffer } from './engine-audio.js'
import { playSample } from './sample-audio.js'

let enabled = true
let volume = 0.6          // 0..1, the bump stop and the landing
let noise = null

const BUMP_QUIET_N = 2000     // a bump-stop contact under this peak is silent
const BUMP_FULL_N = 30000     // full clunk at this peak (the damage model's front no-harm floor is 12 kN)
const AIR_MIN_S = 0.25        // all four wheels off this long before a touchdown counts as a landing
const LAND_QUIET_MS = 1       // vertical speed at touchdown [m/s]: silent below …
const LAND_FULL_MS = 8        // … full above

const bumpPeak = [0, 0, 0, 0]
const bumpState = [0, 0, 0, 0]   // per corner: 0 off the stop · 1 force rising · 2 clunked (until it lets go)
let airS = 0

/** Debug-menu controls, read every frame by main.js. */
export function setContactAudio (on, vol) {
  enabled = !!on
  volume = vol
}

const clamp01 = x => Math.max(0, Math.min(1, x))
const jit = pct => 1 + (Math.random() * 2 - 1) * pct     // playback variety: pitch / gain jitter
const live = () => { const c = getAudioContext(false); return enabled && c && c.state === 'running' ? c : null }
function out (ctx, g) { const o = ctx.createGain(); o.gain.value = g; o.connect(getWorldBus()); return o }

/** A sine partial with a near-instant attack and an exponential decay, optionally swept to f1. */
function tone (ctx, dest, t, f, g, decay, f1 = null, sweep = 0) {
  const o = ctx.createOscillator()
  o.frequency.setValueAtTime(f, t)
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + sweep)
  const e = ctx.createGain()
  e.gain.setValueAtTime(0.0001, t)
  e.gain.exponentialRampToValueAtTime(Math.max(0.0002, g), t + 0.003)
  e.gain.exponentialRampToValueAtTime(0.0001, t + decay)
  o.connect(e); e.connect(dest)
  o.start(t); o.stop(t + decay + 0.02)
}

/** A filtered noise burst with an exponential decay. */
function noiseHit (ctx, dest, t, dur, type, freq, q, g) {
  const s = ctx.createBufferSource()
  s.buffer = (noise ??= whiteNoiseBuffer(ctx, 1))
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q
  const e = ctx.createGain()
  e.gain.setValueAtTime(Math.max(0.0002, g), t)
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  s.connect(f); f.connect(e); e.connect(dest)
  s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.01)
}

/** Bump-stop clunk; `s` 0..1 = how hard the strut hit its stop. */
export function playBumpStop (s = 0.6) {
  if (!live()) return
  playSample(s < 0.33 ? 'bump/low' : s < 0.66 ? 'bump/med' : 'bump/high', { gain: volume * (0.5 + 0.5 * s) })
}

const HIT_MED_MS = 2.5    // Δv [m/s] of a landed impact: small below this …
const HIT_BIG_MS = 7      // … med below this, big from here (45 mph full scale = 20 m/s, main.js padHit)
const HIT_NAMES = {
  small: ['hits/small-1', 'hits/small-2'], med: ['hits/med-1', 'hits/med-2'], big: ['hits/big-1', 'hits/big-2'],
}
const HIT_DEBRIS = ['hits/debris-1', 'hits/debris-2']

/** A landed collision; `v` = its Δv [m/s] (damage.js feedContact's `landed.v`). */
export function playImpact (v) {
  if (!live()) return
  const gain = volume * (0.6 + 0.4 * clamp01(v / 20))
  playSample(v < HIT_MED_MS ? HIT_NAMES.small : v < HIT_BIG_MS ? HIT_NAMES.med : HIT_NAMES.big, { gain })
  if (v >= HIT_BIG_MS) playSample(HIT_DEBRIS, { gain: gain * 0.7, at: 0.15 })
}

/** Landing thud; `s` 0..1 = vertical speed at touchdown, normalized. */
export function playLanding (s = 0.6) {
  const ctx = live(); if (!ctx) return
  const t = ctx.currentTime, p = jit(0.05), o = out(ctx, volume * (0.2 + 0.7 * s) * jit(0.15))
  tone(ctx, o, t, 120 * p, 0.9, 0.35, 38 * p, 0.08)
  noiseHit(ctx, o, t, 0.03, 'lowpass', 1200, 0.7, 0.35)
  noiseHit(ctx, o, t, 0.045, 'highpass', 400, 0.7, 0.3 + 0.5 * s)   // FEAT-345: the rubber slap, broadband, fast decay
  const n = 2 + Math.round(4 * s)
  for (let i = 0; i < n; i++) {
    const dt = 0.05 + i * (0.035 + Math.random() * 0.03)
    noiseHit(ctx, o, t + dt, 0.02, 'bandpass', 900 + Math.random() * 900, 2, 0.25 * (1 - i / n))
  }
}

/**
 * One fixed physics step. `tireFz` = the step's per-wheel tire loads (≤ 0 = that wheel is in the
 * air, physics.js D-14).
 */
export function stepContactAudio (vehicleState, tireFz, dt) {
  // Bump stops: ONE clunk per contact, sized by its peak — played the step the force stops rising.
  // A truck settling and bouncing on its stops without letting go does not clunk again.
  // ponytail: a harder hit while still resting on the stop is silent; re-arm on peak × 1.5 if missed.
  const bf = vehicleState.bumpForce
  for (let i = 0; bf && i < 4; i++) {
    const f = bf[i] || 0
    if (f <= 0) { bumpState[i] = 0; bumpPeak[i] = 0; continue }
    if (bumpState[i] === 2) continue
    if (f > bumpPeak[i]) { bumpPeak[i] = f; bumpState[i] = 1; continue }
    bumpState[i] = 2
    if (bumpPeak[i] > BUMP_QUIET_N) {
      const s = clamp01((bumpPeak[i] - BUMP_QUIET_N) / (BUMP_FULL_N - BUMP_QUIET_N))
      playBumpStop(s); padHit('bump', s); noteHit(s)
    }
  }

  // Landing: the first wheel back down after AIR_MIN_S with all four off.
  let down = 0
  for (let i = 0; i < 4; i++) if ((tireFz?.[i] || 0) > 0) down++
  if (!down) airS += dt
  else {
    if (airS >= AIR_MIN_S) {
      const vy = -(vehicleState.velocity?.y ?? 0)
      if (vy > LAND_QUIET_MS) {
        const s = clamp01((vy - LAND_QUIET_MS) / (LAND_FULL_MS - LAND_QUIET_MS))
        playLanding(s); padHit('land', s); noteHit(s)
      }
    }
    airS = 0
  }
}
