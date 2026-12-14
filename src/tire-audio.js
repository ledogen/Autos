/**
 * src/tire-audio.js — procedural tire audio: slip (screech / dirt tear) + rolling road noise.
 *
 * Always-running generators whose gains are driven by per-wheel state; nothing is ever created or
 * stopped per frame (see QUALITY notes below) — we only modulate AudioParams.
 *
 * TWO FAMILIES. The SLIP voices below need the tire to be sliding. The ROLLING voices need only
 * contact and road speed, and are what you hear cruising: a blacktop engine (low body + tread-block
 * impacts, its own chain) and a dirt engine that is literally the wheelspin roar turned down — see
 * the ROLL_ and ROAD_ constants. Rolling level is computed PER WHEEL (load × the surface under that wheel, averaged),
 * so straddling the shoulder splits the level across the two engines instead of flipping between
 * them. Airspeed-driven wind noise is a separate module: src/wind-audio.js.
 *
 *  1) SQUEAL (asphalt, FEAT-398 / DEC-723): RECORDED skids, not synthesis. Three mono loops from the Sonniss
 *     GDC 2018 Part 5 tarmac takes (assets/audio/tire/, cut by tools/audio-proto/squeal-r3-cut.mjs, credited in
 *     assets/audio/CREDITS.md) play on every wheel and are crossfaded by that wheel's combined slip speed:
 *     BREAKAWAY (chirp, catch, chirp: low slip), SLIDE (the steady scrub) and SQUEAL (the tonal peak).
 *     squealLayers() holds the curves; the playback rate follows road speed. Every studio writeup found blends
 *     recorded samples by slip; DEC-712 asked for tearing and sliding, not a sung tone.
 *  2) DIRT (loose surface): looped brown noise (white through a leaky integrator, normalized) →
 *     lowpass whose cutoff opens with slip = a low roar that gets angrier, plus a quiet bandpassed
 *     white-noise "spray" layer for thrown-gravel texture.
 *
 * GATING: the dirt tear: per-wheel combined slip |(vLong, vLat)| is silent below DIRT_SLIP_FLOOR and ramps (smoothstep)
 * to full at SLIP_MAX, weighted by wheel load, and split by a paved weight per wheel — a wheel half
 * on the shoulder feeds both generators. Every param moves via setTargetAtTime so nothing clicks.
 *
 * NOTE: wheelDebug[i].sa is friction-circle-CLAMPED at ≈0.06 (BUG-20 break-away clamp) and is NOT a
 * slip magnitude — vLong/vLat are the real contact-patch slip speeds. Same gotcha as smoke.js update().
 *
 * Shares the AudioContext with engine-audio.js (getAudioContext) but keeps its own master gain
 * into the world bus (getWorldBus), so tire volume is independent of engine volume.
 */

import { getAudioContext, getWorldBus, whiteNoiseBuffer, loopNoise, audioClockLive, setT } from './engine-audio.js'
import { wheelRadiusOf } from './suspension.js'
import { loopSample } from './sample-audio.js'

// ── Gating constants (user spec) ──────────────────────────────────────────────────────────
const DIRT_SLIP_FLOOR = 4.0 // m/s — the dirt tear is silent below this combined slip
const SLIP_MAX   = 12.0    // m/s — combined slip at/above this is full volume
const FN_MIN     = 50      // N — normal force below this ⇒ wheel airborne (fn is 0 in the air)
// Per-wheel load → volume weight, shared by EVERY voice (slip and rolling, both surfaces). Was a
// plain min(1, fn/fzRef): linear, and clamped at the static load so weight transfer could only ever
// make a wheel quieter, never louder. Now it curves and is allowed past 1, so a compressed tire
// genuinely shouts and an unloaded one nearly drops out. Normalized at fn = fzRef → exactly 1, so
// the tuned cruise balance is unchanged; only the DYNAMICS around it grow. This is most obvious
// off-road, where the surface is constantly loading and unloading each corner.
const LOAD_EXP   = 1.7     // >1 ⇒ light wheels fade faster, loaded wheels push harder
const LOAD_CAP   = 1.8     // ceiling on that push (landings can spike fn well past static)
const LOAD_REF_G = 9.81    // m/s² — nominal static per-wheel load = mass·g/4
const TC         = 0.06    // s — setTargetAtTime time constant for every modulated param

// ── Squeal voicing (recorded loops; FEAT-398) ──────────────────────────────────────────────
const SQUEAL_FLOOR = 0.3       // m/s — combined slip where the breakaway chirps start (was 4.0 for the synth)
const SQUEAL_FILES = ['tire/breakaway', 'tire/slide', 'tire/squeal']
const SQUEAL_GAIN = [0.4, 0.28, 0.15]   // per wheel and layer at screechVol 1, full load; r3-donut matches the old synth RMS on the same slip trace
const SQUEAL_RATE_LO = 0.85    // playback rate at a standstill
const SQUEAL_RATE_HI = 1.25    // ... at SQUEAL_V_REF road speed (faster tarmac = higher, quicker scrub)
const SQUEAL_V_REF = 40        // m/s

/** The player constants, for the offline renderer (tools/audio-proto/squeal-r3-render.mjs). */
export const SQUEAL_PLAYER = { GAIN: SQUEAL_GAIN, RATE_LO: SQUEAL_RATE_LO, RATE_HI: SQUEAL_RATE_HI, V_REF: SQUEAL_V_REF }
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u) }
/** Layer levels 0..1 for a combined slip speed (m/s): [breakaway, slide, squeal]. The crossfade, in one place. */
export function squealLayers (slip) {
  return [smooth(SQUEAL_FLOOR, 1.2, slip) * (1 - smooth(3, 7, slip)), smooth(1.5, 6, slip), smooth(5, 12, slip)]
}

// ── Dirt voicing ──────────────────────────────────────────────────────────────────────────
// The sweep sits deliberately LOW. Opening the cutoff toward ~1.3 kHz made a spinning tire get
// brighter, which reads as spraying/hissing; a tire tearing into dirt is a low RIP, so the top of
// the sweep is bass-shifted and the filter is given enough Q to growl at the corner instead.
const DIRT_LP_BASE = 170       // Hz — lowpass cutoff at the slip floor (low roar)
const DIRT_LP_RISE = 520       // Hz — cutoff added at full slip (opens to ~690 Hz, not ~1320)
const DIRT_LP_Q    = 1.2       // resonance at the corner — the growl that keeps the tear defined
const DIRT_SLIP_GAIN = 0.68    // level at full slip. Up from 0.55: a lower cutoff throws away real
                               // energy, so holding the old gain would have made the tear quieter
                               // as well as bassier.
const SPRAY_F      = 1500      // Hz — thrown-grit band. Pulled down with the roar (was 2600, which
                               // now floated above it as a separate bright layer).
const SPRAY_GAIN   = 0.05
const NOISE_SECONDS = 3        // looped buffer length; long enough to hide the loop period

// ── Rolling road noise (no slip required) ─────────────────────────────────────────────────
// Level is per wheel: a wheel only contributes while it is loaded and in contact, and its surface
// is sampled at ITS OWN contact patch — so two wheels on the shoulder and two on tarmac genuinely
// feed the two engines separately, and a wheel in the air contributes nothing.
const ROLL_V_FLOOR = 1.0       // m/s — below this a rolling tire is silent
const ROLL_V_REF   = 30.0      // m/s (~108 km/h) — speed at which the roll curve reaches 1
const ROLL_EXP     = 1.4       // level = (v/ROLL_V_REF)^this — rolling noise builds faster than linear
// Blacktop engine: its OWN voicing, not a re-tint of the dirt roar, and NOT a noise bed. A tire on
// tarmac is a series of IMPACTS — each tread block slams the road and the carcass rings — so this is
// built as a low resonant body plus a hard amplitude modulation at the block-passage rate. Two
// deliberate choices carry the weight:
//   · brown noise for BOTH layers, no white anywhere. White noise is flat to 20 kHz and reads as
//     hiss/static however you filter it; brown falls at 6 dB/octave, so what survives is mass.
//   · SLAM is AM'd by a band-limited pulse at a few impacts per wheel revolution — at a crawl you
//     hear the individual hits, at speed they fuse into a growl. A steady gain cannot do that.
const ROAD_LP_BASE = 90        // Hz — body cutoff at the floor (was 140: still too papery)
const ROAD_LP_RISE = 250       // Hz — added at ROLL_V_REF
const ROAD_SLAM_F    = 135     // Hz — carcass ring the impacts excite
const ROAD_SLAM_RISE = 90      // Hz — added at ROLL_V_REF
const ROAD_SLAM_Q    = 3.0     // resonant: it should ring, not shush
const ROAD_HUM_GAIN  = 0.34    // level of the body bus at full roll, before the user volume
const ROAD_SLAM_GAIN = 0.30    // level of the impact bus
const SLAM_PER_REV   = 3       // impacts per wheel revolution — not a real tread count (that would
                               // land in the hundreds of Hz and buzz); tuned so the rate reads as
                               // repeated slams across the usable speed range
const SLAM_HZ_MIN    = 4       // clamp the AM rate: below this it flutters, above it turns tonal
const SLAM_HZ_MAX    = 60
const SLAM_DEPTH     = 0.85    // fraction of the current level swung by the AM — deep, so the gaps
                               // between impacts are real gaps. Scales WITH level, so 0 stays 0.
// The AM wave USED to be a raw sawtooth, which is exactly what it sounds like: the reset edge is a
// step discontinuity in a gain, i.e. a click, once per cycle. Below ~15 Hz that reads as the intended
// individual slams; above it (≈55 km/h and up, where the rate passes into the teens) it turned into
// the soft popping. Two fixes, both here:
//   · the wave is now a band-limited pulse — a short sum of cosine harmonics with a Gaussian taper,
//     so it still has a punchy peak per cycle but is CONTINUOUS (no edge ⇒ no click).
//   · depth tapers as the rate climbs, which is what the design note always claimed happened: at
//     speed the impacts fuse into a growl, so they should stop being individually carved out.
const SLAM_HARMONICS = 6       // partials in the pulse — more = sharper peak, but keep it band-limited
const SLAM_SIGMA     = 2.2     // Gaussian width over harmonic index (the taper that kills the edge)
const SLAM_FUSE_LO   = 12      // Hz — below this the slams are individual, full depth
const SLAM_FUSE_HI   = 40      // Hz — at/above this they have fused; depth is down to (1 − FUSE_CUT)
const SLAM_FUSE_CUT  = 0.6     // fraction of depth removed once fused
// Dirt engine: the SAME brown-noise generator as the wheelspin roar, just turned down — driving on
// dirt and spinning on dirt are the same material making the same noise at different energies.
// It gets its OWN filter tap rather than sharing the slip chain's. It shared it at first, and that
// was wrong: the tear's sweep is deliberately bass-heavy (170 Hz at rest), so rolling — which only
// cracks the cutoff open a little — sat entirely under ~290 Hz and was inaudible on normal speakers
// while metering at the same level as the blacktop bus. Bass-shifting the tear made it worse still.
// Its own band puts rolling gravel where gravel actually lives, and decouples the two voicings so
// tuning the tear can never silence it again.
const ROLL_DIRT_LP_BASE = 320  // Hz — rolling-gravel cutoff at the floor
const ROLL_DIRT_LP_RISE = 780  // Hz — added at full roll (opens to ~1.1 kHz: crunch, not rumble)
const ROLL_DIRT_Q = 1.0
const ROAD_DIRT_GAIN = 0.55    // against the slip layer's DIRT_SLIP_GAIN — still clearly the
                               // "quieter version", now in a band you can actually hear

// ── Rim grind (FEAT-94): a flat run until the tire is gone puts the steel rim on the road ──────
// Noise through a resonant band whose center climbs with road speed (steel dragging on aggregate),
// pulsed once per wheel revolution because a rim run flat is no longer round — it bites once a turn.
// Asphalt is the bright full-level case; on dirt it is duller and quieter.
const GRIND_F      = 900       // Hz — band center at a crawl
const GRIND_F_RISE = 1800      // Hz — added at ROLL_V_REF
const GRIND_Q      = 6
const GRIND_GAIN   = 0.45      // level at ROLL_V_REF on asphalt, before the road volume
const GRIND_DIRT   = 0.35      // fraction of that on loose ground
const GRIND_DEPTH  = 0.5       // fraction of the level swung by the once-a-turn pulse

let ctx = null
let started = false
let enabled = true
let screechVol = 0.5
let dirtVol = 0.3
let roadVol = 0.4

let master = null
// squeal: 4 wheels x 3 recorded loops, created once the samples have decoded
let squealVoices = null
// dirt chains — same brown-noise source, one tap for the slip tear and one for rolling gravel
let dirtLp = null, dirtGain = null, sprayGain = null
let rollDirtLp = null, rollDirtGain = null
// blacktop rolling chain (its own engine — see ROAD_ constants)
let roadLp = null, roadHumGain = null
let roadSlamBp = null, roadSlamGain = null, slamLfo = null, slamDepth = null
let grindBp = null, grindGain = null, grindLfo = null, grindDepth = null   // FEAT-94 rim grind

/** Fill an AudioBuffer with brown (1/f²) noise: white through a leaky integrator, peak-normalized. */
function _brownNoise (ac) {
  const n = Math.floor(ac.sampleRate * NOISE_SECONDS)
  const buf = ac.createBuffer(1, n, ac.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0, peak = 1e-6
  for (let i = 0; i < n; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
    d[i] = last
    if (Math.abs(last) > peak) peak = Math.abs(last)
  }
  const k = 0.95 / peak
  for (let i = 0; i < n; i++) d[i] *= k
  return buf
}

/**
 * A band-limited pulse: harmonics 1..N with a Gaussian taper. Continuous (unlike a sawtooth) so
 * using it as an amplitude modulator produces a punch per cycle, not a click. See the SLAM_ notes.
 */
function _pulseWave (ac) {
  const n = SLAM_HARMONICS + 1
  const real = new Float32Array(n), imag = new Float32Array(n)
  for (let k = 1; k < n; k++) real[k] = Math.exp(-(k * k) / (2 * SLAM_SIGMA * SLAM_SIGMA))
  return ac.createPeriodicWave(real, imag)   // auto-normalized to ±1
}

/** Build + start the tire-audio graph (idempotent). Must be reached from a user gesture. */
export function ensureTireAudio () {
  if (started) return
  ctx = getAudioContext()
  if (!ctx) return

  master = ctx.createGain()
  master.gain.value = 1
  master.connect(getWorldBus())

  const brown = _brownNoise(ctx)
  const white = whiteNoiseBuffer(ctx, NOISE_SECONDS)

  // ── Dirt: brown noise → lowpass (cutoff tracks slip) → gain; + bandpassed white "spray" ──
  const dirtBrown = brown
  dirtGain = ctx.createGain()
  dirtGain.gain.value = 0
  dirtGain.connect(master)
  dirtLp = ctx.createBiquadFilter()
  dirtLp.type = 'lowpass'
  dirtLp.frequency.value = DIRT_LP_BASE
  dirtLp.Q.value = DIRT_LP_Q
  dirtLp.connect(dirtGain)
  loopNoise(ctx, dirtBrown).connect(dirtLp)

  // Rolling gravel: the same brown noise, its own (higher, independently swept) lowpass and gain.
  rollDirtGain = ctx.createGain()
  rollDirtGain.gain.value = 0
  rollDirtGain.connect(master)
  rollDirtLp = ctx.createBiquadFilter()
  rollDirtLp.type = 'lowpass'
  rollDirtLp.frequency.value = ROLL_DIRT_LP_BASE
  rollDirtLp.Q.value = ROLL_DIRT_Q
  rollDirtLp.connect(rollDirtGain)
  loopNoise(ctx, dirtBrown).connect(rollDirtLp)   // same buffer, own source node

  sprayGain = ctx.createGain()
  sprayGain.gain.value = 0
  sprayGain.connect(master)
  const sprayBp = ctx.createBiquadFilter()
  sprayBp.type = 'bandpass'
  sprayBp.frequency.value = SPRAY_F
  sprayBp.Q.value = 0.7
  sprayBp.connect(sprayGain)
  loopNoise(ctx, white).connect(sprayBp)       // same buffer, own source node — grit on top of the roar

  // ── Blacktop rolling: a low BODY + a resonant IMPACT bus, both off brown noise (no white) ──
  const roadBrown = _brownNoise(ctx)

  roadHumGain = ctx.createGain()
  roadHumGain.gain.value = 0
  roadHumGain.connect(master)
  roadLp = ctx.createBiquadFilter()
  roadLp.type = 'lowpass'
  roadLp.frequency.value = ROAD_LP_BASE
  roadLp.Q.value = 1.4                     // a little resonance = the weight under the impacts
  roadLp.connect(roadHumGain)
  loopNoise(ctx, roadBrown).connect(roadLp)

  // Impact bus: a resonant band around the carcass ring, hard-AM'd by the block-passage pulse.
  // Same LFO-summed-into-the-gain-param trick as the rim grind below — see the note on _muteAll.
  roadSlamGain = ctx.createGain()
  roadSlamGain.gain.value = 0
  roadSlamGain.connect(master)
  roadSlamBp = ctx.createBiquadFilter()
  roadSlamBp.type = 'bandpass'
  roadSlamBp.frequency.value = ROAD_SLAM_F
  roadSlamBp.Q.value = ROAD_SLAM_Q
  roadSlamBp.connect(roadSlamGain)
  loopNoise(ctx, roadBrown).connect(roadSlamBp)   // same buffer, own source node

  // A band-limited pulse, not a sawtooth and not a sine: peaky enough to read as a slam, continuous
  // enough not to click. (The sawtooth's reset edge WAS the popping heard above ~55 km/h.)
  slamLfo = ctx.createOscillator()
  slamLfo.setPeriodicWave(_pulseWave(ctx))
  slamLfo.frequency.value = SLAM_HZ_MIN
  slamDepth = ctx.createGain(); slamDepth.gain.value = 0
  slamLfo.connect(slamDepth); slamDepth.connect(roadSlamGain.gain)
  slamLfo.start()

  grindGain = ctx.createGain()
  grindGain.gain.value = 0
  grindGain.connect(master)
  grindBp = ctx.createBiquadFilter()
  grindBp.type = 'bandpass'
  grindBp.frequency.value = GRIND_F
  grindBp.Q.value = GRIND_Q
  grindBp.connect(grindGain)
  loopNoise(ctx, white).connect(grindBp)
  grindLfo = ctx.createOscillator()
  grindLfo.setPeriodicWave(_pulseWave(ctx))
  grindLfo.frequency.value = 1
  grindDepth = ctx.createGain(); grindDepth.gain.value = 0
  grindLfo.connect(grindDepth); grindDepth.connect(grindGain.gain)
  grindLfo.start()

  started = true
}

// Rotate a body-local vector by a quaternion without allocating — a copy of dust.js rotateByQuat,
// kept here on purpose: this module must stay three-free, because the dashboard's Sounds tab
// imports it raw (no bundler) and dust.js's bare 'three' import cannot resolve there.
const _qv = { x: 0, y: 0, z: 0 }
function rotateByQuat (x, y, z, q) {
  const ix = q.w * x + q.y * z - q.z * y
  const iy = q.w * y + q.z * x - q.x * z
  const iz = q.w * z + q.x * y - q.y * x
  const iw = -q.x * x - q.y * y - q.z * z
  _qv.x = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y
  _qv.y = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z
  _qv.z = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  return _qv
}

/** 0 below floor, 1 above max, smoothstep between — the user-specified slip gate. */
function _slipRamp (slip) {
  const u = (slip - DIRT_SLIP_FLOOR) / (SLIP_MAX - DIRT_SLIP_FLOOR)
  if (u <= 0) return 0
  if (u >= 1) return 1
  return u * u * (3 - 2 * u)
}

/** The 12 loops start once their takes have decoded (sample-audio.js); each wheel at its own offset so the four never phase-lock. */
function _ensureSquealVoices () {
  if (squealVoices) return
  const w = []
  for (let i = 0; i < 4; i++) {
    const row = SQUEAL_FILES.map(n => loopSample(n, { gain: 0, from: Math.random() * 5 }))
    if (row.includes(null)) { for (const v of row) v?.src.stop(); return }   // not decoded yet: try again next frame
    w.push(row)
  }
  squealVoices = w
}

/** One wheel's squeal: layer levels from its slip (squealLayers), the weight carries load x paved, the rate follows road speed. */
function squealWheel (i, slip, weight, roadSpeed, now) {
  const v = squealVoices?.[i]
  if (!v) return
  const lv = squealLayers(slip)
  const rate = SQUEAL_RATE_LO + (SQUEAL_RATE_HI - SQUEAL_RATE_LO) * Math.min(1, roadSpeed / SQUEAL_V_REF)
  for (let k = 0; k < 3; k++) {
    setT(v[k].gain.gain, screechVol * SQUEAL_GAIN[k] * lv[k] * weight, now, TC)
    setT(v[k].src.playbackRate, rate, now, TC)
  }
}

/**
 * Per-frame update. `pavedFactorAt(x, z)` returns ~0 on asphalt … 1 off-road (the same helper the
 * dust system uses); the paved WEIGHT for screech is 1 − that, so a wheel on the shoulder blends.
 */
export function updateTireAudio (vehicleState, params, pavedFactorAt) {
  if (!started || !audioClockLive()) return          // no-op until the keydown gesture builds the graph (autoplay gate)
  const now = ctx.currentTime

  if (!enabled) { _muteAll(now); return }

  const px = vehicleState.position.x, pz = vehicleState.position.z   // only XZ matters for the road test
  const L = params.wheelbase
  const tF = params.trackFront / 2, tR = params.trackRear / 2
  const hubY = params.wheelRadius - params.cgHeight
  const fzRef = (params.mass * LOAD_REF_G) / 4

  const roadSpeed = Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z)
  _ensureSquealVoices()
  let dirtLvl = 0, maxSlip = 0
  let rollPaved = 0, rollLoose = 0                   // rolling noise, summed per wheel then averaged
  let grindLvl = 0, grindRev = 0                     // the loudest wheel down to its rim, and its rev/s

  for (let i = 0; i < 4; i++) {
    const wd = vehicleState.wheelDebug?.[i]
    if (!wd) continue
    const fn = wd.fn || 0
    if (fn <= FN_MIN) continue                       // airborne ⇒ no contact noise

    // Load weight — see LOAD_EXP/LOAD_CAP. Feeds the slip voices AND the rolling voices below.
    const load = Math.min(LOAD_CAP, Math.pow(fn / fzRef, LOAD_EXP))

    // Surface under THIS wheel. Sampled before the slip gate below, because rolling noise exists
    // whether or not the tire is slipping — this is the only per-wheel term road noise has.
    const isFront = i < 2
    const lx = (i === 0 || i === 2) ? -(isFront ? tF : tR) : (isFront ? tF : tR)
    const lz = isFront ? -(L * params.weightRear) : (L * params.weightFront)
    const r = rotateByQuat(lx, hubY, lz, vehicleState.quaternion)
    const loose = pavedFactorAt ? pavedFactorAt(px + r.x, pz + r.z) : 1   // 1 = dirt, ~0 = asphalt
    const paved = 1 - loose

    // Rolling contribution SUMS across wheels (÷4 below) rather than taking the max the slip voices
    // use: four wheels on tarmac should be louder than one, and straddling the shoulder should
    // genuinely split the level between the two engines.
    rollPaved += load * paved
    rollLoose += load * loose

    if (vehicleState.rimOnRoad?.[i]) {
      const g = load * (paved + GRIND_DIRT * loose)
      if (g > grindLvl) { grindLvl = g; grindRev = Math.abs(vehicleState.wheelOmega?.[i] || 0) / (2 * Math.PI) }
    }

    const vLong = wd.vLong || 0, vLat = wd.vLat || 0
    const slip = Math.hypot(vLong, vLat)
    squealWheel(i, slip, load * paved, roadSpeed, now)

    const ramp = _slipRamp(slip)
    if (ramp <= 0) continue
    if (slip > maxSlip) maxSlip = slip
    if (ramp * load * loose > dirtLvl) dirtLvl = ramp * load * loose
  }
  rollPaved *= 0.25
  rollLoose *= 0.25

  // Road speed drives both rolling engines. XZ ground speed (not the 3-D airspeed wind-audio.js
  // uses): what a tire hears is how fast the contact patch is traveling over the surface.
  let ru = (roadSpeed - ROLL_V_FLOOR) / (ROLL_V_REF - ROLL_V_FLOOR)
  if (ru < 0) ru = 0
  else if (ru > 1) ru = 1
  const roll = Math.pow(ru, ROLL_EXP)

  const t = _slipRamp(maxSlip)

  // ── Dirt slip: the tear. Low sweep + resonance — see the DIRT_ constants.
  setT(dirtLp.frequency, DIRT_LP_BASE + DIRT_LP_RISE * t, now, TC)
  setT(dirtGain.gain, dirtVol * DIRT_SLIP_GAIN * dirtLvl, now, TC)
  setT(sprayGain.gain, dirtVol * SPRAY_GAIN * dirtLvl * t, now, TC)   // thrown grit: slip only

  // ── Dirt rolling: same generator, own band, swept by road speed rather than slip.
  setT(rollDirtLp.frequency, ROLL_DIRT_LP_BASE + ROLL_DIRT_LP_RISE * roll, now, TC)
  setT(rollDirtGain.gain, roadVol * ROAD_DIRT_GAIN * roll * rollLoose, now, TC)

  // ── Blacktop rolling: low body + tread-block impacts.
  setT(roadLp.frequency, ROAD_LP_BASE + ROAD_LP_RISE * roll, now, TC)
  setT(roadSlamBp.frequency, ROAD_SLAM_F + ROAD_SLAM_RISE * roll, now, TC)
  const pavedRoll = roadVol * roll * rollPaved
  setT(roadHumGain.gain, ROAD_HUM_GAIN * pavedRoll, now, TC)

  // Impact rate rides ACTUAL wheel revolutions (v / 2πr), not the speed ramp — so the slams stay
  // locked to how fast the tire is turning and slow down honestly as the truck rolls to a stop.
  const rRoll = 0.25 * (wheelRadiusOf(0, params) + wheelRadiusOf(1, params) + wheelRadiusOf(2, params) + wheelRadiusOf(3, params))   // FEAT-330
  const rev = roadSpeed / (2 * Math.PI * Math.max(0.1, rRoll))
  let slamHz = SLAM_PER_REV * rev
  if (slamHz < SLAM_HZ_MIN) slamHz = SLAM_HZ_MIN
  else if (slamHz > SLAM_HZ_MAX) slamHz = SLAM_HZ_MAX
  setT(slamLfo.frequency, slamHz, now, TC)
  const slamLevel = ROAD_SLAM_GAIN * pavedRoll
  setT(roadSlamGain.gain, slamLevel, now, TC)
  // Depth follows the level AND fades as the impacts fuse — carving deep gaps at 25+ slams/second is
  // what made cruising buzz/pop rather than growl.
  let fuse = (slamHz - SLAM_FUSE_LO) / (SLAM_FUSE_HI - SLAM_FUSE_LO)
  if (fuse < 0) fuse = 0
  else if (fuse > 1) fuse = 1
  setT(slamDepth.gain, SLAM_DEPTH * (1 - SLAM_FUSE_CUT * fuse) * slamLevel, now, TC)

  // ── Rim grind: pitch on road speed, one bite per wheel turn — see the GRIND_ constants.
  setT(grindBp.frequency, GRIND_F + GRIND_F_RISE * roll, now, TC)
  setT(grindLfo.frequency, Math.max(0.5, grindRev), now, TC)
  const grindLevel = roadVol * GRIND_GAIN * Math.sqrt(ru) * grindLvl
  setT(grindGain.gain, grindLevel, now, TC)
  setT(grindDepth.gain, GRIND_DEPTH * grindLevel, now, TC)
}

/** Ramp every voice to silence. The AM depth gains (slamDepth, grindDepth) MUST go to 0 too, or their LFOs
 *  keep swinging the level around zero (i.e. still audible at a 0 base level). */
function _muteAll (now) {
  if (squealVoices) for (const w of squealVoices) for (const v of w) setT(v.gain.gain, 0, now, TC)
  setT(dirtGain.gain, 0, now, TC)
  setT(sprayGain.gain, 0, now, TC)
  setT(rollDirtGain.gain, 0, now, TC)
  setT(roadHumGain.gain, 0, now, TC)
  setT(roadSlamGain.gain, 0, now, TC)
  setT(slamDepth.gain, 0, now, TC)   // same rule as grindDepth: a live AM depth would
                                               // keep swinging the impact gain around zero
  setT(grindGain.gain, 0, now, TC)
  setT(grindDepth.gain, 0, now, TC)
}

/**
 * One-shot tire BLOWOUT — a short, loud burst of noise with a fast decay, filtered so it reads as a
 * carcass letting go rather than a gunshot. Fired by the SM-3 damage model when a tire punctures;
 * nothing else in the audio graph is one-shot, so it builds and discards its own tiny chain.
 */
export function playTireBlowout () {
  if (!ctx || !master || !enabled) return
  const now = ctx.currentTime
  const src = ctx.createBufferSource()
  src.buffer = whiteNoiseBuffer(ctx, 0.35)
  // Band-passed: the crack is mid, not treble, and the body of it is the air leaving.
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'; bp.frequency.value = 320; bp.Q.value = 0.8
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, now)
  g.gain.exponentialRampToValueAtTime(0.9, now + 0.004)   // near-instant attack: it is a burst
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.30)
  src.connect(bp); bp.connect(g); g.connect(master)
  src.start(now); src.stop(now + 0.35)
}

export function setTireAudioEnabled (on) {
  if (enabled === !!on) return   // called every frame; while off, updateTireAudio holds the mute
  enabled = !!on
  if (!on && started) _muteAll(ctx.currentTime)
}

export function setTireAudioVolumes (screech, dirt, road) {
  screechVol = Math.min(1, Math.max(0, screech))
  dirtVol = Math.min(1, Math.max(0, dirt ?? 0.3))
  roadVol = Math.min(1, Math.max(0, road ?? 0.4))
}
