/**
 * src/gearbox-audio.js — FEAT-126: the gear grind of a missed shift (a shift forced with the clutch in,
 * which the sim rejects — src/drivetrain.js stepManual, drivetrain.missShift).
 *
 * What it is physically: the engaging sleeve's dog teeth meeting a gear still spinning at a different
 * speed, so they skate across each other's faces instead of meshing — a train of metal-on-metal
 * clicks at the tooth-passing rate, heard as a harsh buzzing rasp. Synthesized, three layers:
 *   CLASH  — a short broadband noise hit: the first contact.
 *   RASP   — bandpassed noise chopped by a pulse train at the tooth rate: the teeth skating. The rate
 *            follows engine speed (the mismatch the teeth see) and sags a little as the sleeve is
 *            pushed back out.
 *   BUZZ   — the pulse train itself, bandpassed, under the rasp: the tone of the grind.
 * About 0.4 s in all. Shares the one AudioContext (engine-audio.js); fire-and-forget voices.
 *
 * FEAT-345: the REVERSE WHINE lives here too (second half of the file) — the reverse gear's straight-cut
 * reverse idler, a sustained voice.
 */

import { getAudioContext, getWorldBus, whiteNoiseBuffer, audioClockLive } from './engine-audio.js'
import { REVERSE_WHINE } from '../data/audio.js'

const LEVEL = 0.09     // overall peak gain — 20 % of the first cut (owner, 2026-10-19)
const DUR_S = 0.42     // s — the whole grind
const TEETH = 8        // tooth passes per engine revolution, for the rasp rate (rpm/60 × TEETH)

let _noise = null
const _noiseBuf = (ctx) => (_noise ??= whiteNoiseBuffer(ctx, 0.5))

/** The grind. `rpm` (engine speed at the miss) sets the rasp rate. Silent unless audio is running. */
export function playGearGrind (rpm = 2000) {
  const ctx = getAudioContext(false)
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  const rate = Math.max(140, Math.min(700, rpm / 60 * TEETH))   // Hz — 2000 rpm → ~270 Hz
  const out = ctx.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(LEVEL, t + 0.008)
  out.gain.setValueAtTime(LEVEL * 0.8, t + DUR_S * 0.6)
  out.gain.exponentialRampToValueAtTime(0.0001, t + DUR_S)
  out.connect(getWorldBus())

  // The tooth-passing pulse train: a square wave, sagging ~20 % over the grind.
  const pulse = ctx.createOscillator()
  pulse.type = 'square'
  pulse.frequency.setValueAtTime(rate, t)
  pulse.frequency.linearRampToValueAtTime(rate * 0.8, t + DUR_S)

  // RASP — noise gated by the pulse: a gain node whose gain is 0.5 ± 0.5 at the tooth rate.
  const noise = ctx.createBufferSource()
  noise.buffer = _noiseBuf(ctx)
  noise.loop = true
  const nf = ctx.createBiquadFilter()
  nf.type = 'bandpass'; nf.frequency.value = 2600; nf.Q.value = 1.2
  const chop = ctx.createGain()
  chop.gain.value = 0.5
  const depth = ctx.createGain()
  depth.gain.value = 0.5
  pulse.connect(depth); depth.connect(chop.gain)
  noise.connect(nf); nf.connect(chop); chop.connect(out)

  // BUZZ — the pulse train itself, bandpassed so it reads as metal, not a synth.
  const bf = ctx.createBiquadFilter()
  bf.type = 'bandpass'; bf.frequency.value = 1400; bf.Q.value = 2
  const bg = ctx.createGain()
  bg.gain.value = 0.25
  pulse.connect(bf); bf.connect(bg); bg.connect(out)

  // CLASH — the first contact.
  const clash = ctx.createBufferSource()
  clash.buffer = _noiseBuf(ctx)
  const cf = ctx.createBiquadFilter()
  cf.type = 'highpass'; cf.frequency.value = 1200
  const cg = ctx.createGain()
  cg.gain.setValueAtTime(0.9, t)
  cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
  clash.connect(cf); cf.connect(cg); cg.connect(out)

  pulse.start(t); noise.start(t, Math.random() * 0.4); clash.start(t, Math.random() * 0.4)
  for (const s of [pulse, noise, clash]) s.stop(t + DUR_S + 0.02)
}

// ── FEAT-345: the reverse whine ──────────────────────────────────────────────────────────────────────
// What it is physically: the M5OD's reverse is straight-cut (not helical) gearing, so every tooth meets
// its mate as a square-on impact and the box sings at the tooth-mesh rate. The 25-tooth reverse gear
// sits on the countershaft, which turns at REV_CS_RATIO x the input shaft, so the mesh rate is
// 25 x 0.68 = 17 events per input-shaft revolution (800 rpm = 227 Hz, 2800 rpm = 793 Hz). Slight
// eccentricity of that gear loads the mesh once per countershaft revolution: a shallow wobble at
// mesh / 25. Both boxes whine (owner, 2026-12-01, DEC-584: "should be in the auto box too"); a real automatic's helical
// planetary reverse barely does, so this is a chosen sound, driven by the automatic's own reverse ratio.
// The input-shaft speed is read off the WHEELS (axle x final drive x reverse ratio, the shaft the
// reverse gears actually turn with), so a rolling truck with the clutch in still whines and a parked
// one is silent; with the clutch out it equals the engine speed.
// The timbre was fitted to the owner's reference (FEAT-120, ear and spectrum only; nothing of it ships):
// a full harmonic series, i.e. a SAWTOOTH (1/k), flat against 1/k up to ~1.1 kHz, then falling away
// (-4 dB at 1.6 kHz, -9 at 3.2, -16 at 4.5): a 2nd-order lowpass, grid-fitted at 2.3 kHz, Q 0.7.
// ponytail: the 25 teeth and 0.68 are the FEAT-120 card's figures; data/ holds only the box's overall
// reverseRatio (3.40), which drives the shaft speed. Tooth counts become data if a second manual box arrives.

const REV_TEETH = 25                 // teeth on the reverse gear (mesh events per countershaft revolution)
const REV_CS_RATIO = 0.68            // countershaft speed / input shaft speed
const REV_LEVEL = 0.1                // master peak gain, before the engine-volume scale
const REV_LP_HZ = 2300               // lowpass corner, Q 0.7 (least-squares fit to the reference's harmonic levels)
const REV_WOBBLE = 0.12              // depth of the once-per-countershaft-rev amplitude wobble (reference: ~1 dB)
const RPM_PER_RAD = 60 / (2 * Math.PI)

/** Tooth-mesh frequency [Hz] of the reverse gear at an input-shaft speed [rpm]. */
export const reverseMeshHz = (inputRpm) => inputRpm / 60 * REV_TEETH * REV_CS_RATIO

/**
 * What the whine should do this frame: { hz, level 0..1 }. `axleOmega` the mean rear wheel speed [rad/s] (pitch),
 * `axleTorque` the torque at the rear axle [N m] (throttle AND engine braking both load the gears) and `speed` the
 * truck's speed [m/s]. BUG-304: level = peak x smoothstep(|torque|) x smoothstep(|speed|), so it is zero at rest and with
 * no torque (curves in data/audio.js). Level 0 unless `inReverse`. `out` is reused each call (no per-frame allocation).
 */
export function reverseWhineDrive (out, inReverse, axleOmega, reverseRatio, finalDrive, axleTorque, speed) {
  const rpm = Math.abs(axleOmega) * finalDrive * reverseRatio * RPM_PER_RAD
  out.hz = reverseMeshHz(rpm)
  out.level = inReverse
    ? REVERSE_WHINE.peak * smooth01(Math.abs(axleTorque) / REVERSE_WHINE.torqueRefNm) * smooth01(Math.abs(speed) / REVERSE_WHINE.speedRefMps)
    : 0
  return out
}
const smooth01 = (x) => { const s = Math.max(0, Math.min(1, x)); return s * s * (3 - 2 * s) }

let wOsc = null, wLfo = null, wGain = null, wEnabled = true, wVolume = 0.5
const _drive = { hz: 0, level: 0 }

/** Build the whine voice (first user gesture, with the other ensure*Audio). Idempotent. */
export function ensureReverseWhine () {
  if (wOsc) return
  const ctx = getAudioContext()
  if (!ctx) return
  wOsc = ctx.createOscillator()
  wOsc.type = 'sawtooth'
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'; lp.frequency.value = REV_LP_HZ; lp.Q.value = 0.7
  const wob = ctx.createGain()
  wob.gain.value = 1
  wLfo = ctx.createOscillator()
  const depth = ctx.createGain()
  depth.gain.value = REV_WOBBLE
  wLfo.connect(depth); depth.connect(wob.gain)
  wGain = ctx.createGain()
  wGain.gain.value = 0
  wOsc.connect(lp); lp.connect(wob); wob.connect(wGain); wGain.connect(getWorldBus())
  wOsc.start(); wLfo.start()
}

export function setReverseWhine (on, vol) { wEnabled = !!on; wVolume = vol }

/** Per render frame. Fades with a 40 ms time constant, so engaging/leaving reverse never clicks. */
export function updateReverseWhine (inReverse, axleOmega, reverseRatio, finalDrive, axleTorque, speed) {
  if (!wOsc || !audioClockLive()) return
  const d = reverseWhineDrive(_drive, inReverse, axleOmega, reverseRatio, finalDrive, axleTorque, speed)
  const t = wOsc.context.currentTime
  wOsc.frequency.setTargetAtTime(Math.max(1, d.hz), t, 0.03)
  wLfo.frequency.setTargetAtTime(Math.max(0.1, d.hz / REV_TEETH), t, 0.03)
  wGain.gain.setTargetAtTime(wEnabled ? REV_LEVEL * wVolume * d.level : 0, t, 0.04)
}
