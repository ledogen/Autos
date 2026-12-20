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
 *  1) SCREECH (asphalt): tire squeal is STICK-SLIP oscillation — the tread block grips, deflects,
 *     releases and snaps back at an audible rate, the same physics family as a bowed string. So it
 *     is a TONAL sound: one pitched note ~600-1300 Hz with harmonically related partials, not a
 *     dissonant clash. We build f0 (triangle) + 2·f0 + 3·f0 so they FUSE into a single squeal, then
 *     sell it with the two things that make real squeal recognisable: the pitch is never steady
 *     (vibrato LFO + a slow random wander → the waver/chirp) and the amplitude judders fast and
 *     irregularly (~28 Hz AM). Pitch rises with slip and drops slightly under load. A resonant
 *     bandpass gives it a body/formant; a lowpass keeps it from getting shrill.
 *     BUT the tone alone is a SUNG note — it read as an opera "oooohh", because a shallow steady
 *     vibrato on a harmonic stack is exactly a trained voice. So the tone is mixed at half level
 *     against a noise bed that carries most of the energy: a brown-noise SCRUB (rubber dragging over
 *     aggregate) whose cutoff breathes on two very slow sweeps. The vibrato is correspondingly
 *     shallow; the irregular random walk carries the pitch instability now. (A white-noise SIZZLE
 *     band sat on top until 2026-10-02; it had been silenced for diagnosis and was never brought
 *     back, so it is gone.)
 *     ROUND 4 (FEAT-398, owner 2026-12-17: keep the sustained squeal, but it "sings a little too much"; what is missing is
 *     "that chaotic skipping at the thresholds" and a timbre of "tearing and sliding", not pure harmonics):
 *       · THRESHOLD: ROUND 5 (owner 2026-12-18, DEC-764: round 4's random on/off skipping "sounds like static"; "the
 *         soundform has to be continuous ... the tire carcass breaking free and hooking up at high frequency") replaced
 *         the gate with a continuous carcass stick-slip cycle (stickSlipHz: 18 Hz at 1 m/s rising with slip, lower with
 *         load) that swings the level and pitch smoothly, never to silence. Its strength n is 1 at the screech floor and
 *         0 by SKIP_END, so breakaway and recovery judder while a held slide is the sustained squeal.
 *       · ROUGH TIMBRE, on the same harmonic stack: audio-rate noise FM on the partials (each partial smears into a band,
 *         the higher ones most: a hoarse voice, not a sung one), noise AM in place of the 28 Hz sine judder (a sine
 *         tremolo IS a singer's vibrato), and the breath band widened into a TEAR band over the upper partials.
 *       The earlier rounds threw the tone away (round 2: tearing noise only; round 3: recorded skids) or swapped it for
 *       another tone (round 1: formants / inharmonic lines). Round 4 keeps the stock tone and roughens it.
 *  2) DIRT (loose surface): looped brown noise (white through a leaky integrator, normalized) →
 *     lowpass whose cutoff opens with slip = a low roar that gets angrier, plus a quiet bandpassed
 *     white-noise "spray" layer for thrown-gravel texture.
 *
 * GATING: per-wheel combined slip |(vLong, vLat)| is silent below SLIP_FLOOR and ramps (smoothstep)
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

// ── Gating constants (user spec) ──────────────────────────────────────────────────────────
const SLIP_FLOOR = 4.0     // m/s — combined slip below this is silent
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

// ── Screech voicing (stick-slip squeal) ───────────────────────────────────────────────────
const SCREECH_F0     = 750     // Hz — stick-slip fundamental at the slip floor
const SCREECH_F_RISE = 300     // Hz — added at full slip (bigger slip angle ⇒ more aggressive tone)
const SCREECH_F_MIN  = 600     // Hz — clamp: squeal energy lives in ~500-1500 Hz
const SCREECH_F_MAX  = 1300
const SCREECH_LOAD_PULL = 0.10 // heavier tire ⇒ LOWER pitch; max 10% down at full load
const SCREECH_TILT   = 3800    // Hz — anti-shrill lowpass above the formant
// Vibrato is deliberately SHALLOW and slightly slow. A 7 Hz / 18 Hz-deep sine on a harmonic stack is
// literally the recipe for an operatic vibrato, and that is what it sounded like. The waver a real
// squeal has is irregular, so most of the instability budget now goes to the random walk below.
const VIB_HZ         = 5.2     // Hz — pitch-instability LFO (the waver in a real squeal)
const VIB_DEPTH      = 7       // Hz peak deviation on f0 (×2, ×3 on the partials → stays harmonic)
const WANDER_MAX     = 45      // Hz — slow random-walk pitch drift, ± this
const WANDER_STEP    = 6.0     // Hz per frame — random-walk increment
// ── Screech noise bed ─────────────────────────────────────────────────────────────────────
// The tonal stick-slip note is only PART of a squeal — the rest is the tread scrubbing the road, and
// with the tone alone the voice read as a sung "oooohh". So the tone is now mixed at SCREECH_TONE_MIX
// against a noise layer that carries most of the energy:
//   · SCRUB — brown noise through a resonant lowpass: the gritty body of rubber dragging over
//     aggregate. Its cutoff breathes on two very slow LFOs — held static at first, which made it read
//     as undifferentiated "noise"; a surface needs motion to be identifiable. Named SCRUB rather than
//     "tear" so it is never confused with the dirt-slip tear (DIRT_LP) below.
const SCREECH_TONE_MIX = 0.5   // tonal core level into the screech bus (was implicitly 1.0)
const SCRUB_LP       = 700     // Hz — center of the scrub lowpass
const SCRUB_Q        = 1.6     // up from 0.9: enough resonance that the moving corner below is
                               // AUDIBLE. A flat lowpass on brown noise sweeps inaudibly — it just
                               // gets duller and brighter, which reads as "noise", not as a surface.
const SCRUB_HP       = 300     // Hz — FEAT-398 (owner 2026-12-20: "a low frequency noise on the new tire screeches… if it's part
                               // of the tire screech we should remove it"): brown noise is +6 dB/oct downward, so the lowpass alone
                               // left a rumble ~23 dB hotter at 50 Hz than at 700 Hz that read as rolling / wind. 2nd-order HP cuts it.
const SCRUB_MIX      = 0.85    // relative to the screech level. This bed sits UNDER the voice.
// The scrub cutoff moves on two very slow incommensurate sweeps and nothing else: no random walk, no
// level AM. Everything is sub-0.3 Hz, so it CANNOT shudder by construction — the band breathes over
// seconds, it does not flutter. (Three stacked modulators on one filter read as shudder — that was
// the retired sizzle band's failure.)
const SCRUB_SWEEP_A_HZ = 0.23  // Hz \ incommensurate, so the pair never settles into a loop
const SCRUB_SWEEP_B_HZ = 0.11  // Hz /
const SCRUB_SWEEP_A    = 180   // Hz — depth of the slow sweep
const SCRUB_SWEEP_B    = 110   // Hz — depth of the slower one (±290 Hz total ⇒ ~410-990 Hz)
// ── Screech round 4 (FEAT-398): stick-slip at the threshold (round 5) + rough timbre — see the header ─────────────────────────
const SCREECH_FLOOR  = 1.0     // m/s — the screech's own floor (dirt keeps SLIP_FLOOR): squeal starts at breakaway
const SCREECH_FULL   = 6.0     // m/s — screech at full level (smoothstep between); = SKIP_END: the stick-slip ends at full voice
const SKIP_END       = 6.0     // m/s — stick-slip strength n: 1 at SCREECH_FLOOR, 0 here and above (a held slide sustains)
// Round 5 (FEAT-398, owner 2026-12-18, DEC-764): the threshold is a CONTINUOUS carcass stick-slip oscillation, not a gate.
const SS_DEPTH       = 0.7     // AM depth at n = 1 (level swings 1 ± 0.7, never to 0: the note is never cut)
const SS_CHIRP       = 0.05    // fraction of f — pitch swing at n = 1, in phase with the AM (breaks free = louder AND higher)
const SS_RATE_JIT    = 0.30    // rms fraction of the cycle rate — the hook-ups are quasi-periodic, not metered
const SS_RATE_LP     = 12      // Hz — bandwidth of that rate wander
const SS_HZ_MIN      = 10      // Hz \ clamp on the cycle rate v / (2·d) (stickSlipHz)
const SS_HZ_MAX      = 110     // Hz /
const SCREECH_JIT    = 0.035   // fraction of f — rms noise FM on the partials (×1, ×2, ×3: the upper ones smear most)
const JIT_LP         = 250     // Hz — bandwidth of that FM noise
const SHIMMER_DEPTH  = 0.30    // fraction of current level — rms noise AM (replaces the 28 Hz sine judder); ≤ 0.3 so it crosses zero < 0.3 % of the time (DEC-764)
const SHIMMER_LP     = 90      // Hz — bandwidth of the AM noise
const TEAR_MULT      = 2.2     // × f — centre of the tear band (the breath band, widened)
const TEAR_Q         = 0.9
const TEAR_GAIN      = 0.25    // tear band level into the tilt (the breath band was 0.07, into the formant)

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
// screech chain
let osc1 = null, osc2 = null, osc3 = null   // f0, 2·f0, 3·f0 — one fused squeal note
let screechBp = null                        // resonant body/formant, tracks f0
let tearBp = null                           // the tear band: wide noise band over the upper partials, tracks f0
let screechGain = null                      // level (the shimmer noise AM sums into this AudioParam)
let shimmerDepth = null                     // GainNode — noise AM depth, set per frame to a fraction of the level
let jitDepth = null                         // [GainNode ×3] — noise FM depth into osc1..3 frequency, set per frame ∝ f
let ssOsc = null                            // the carcass stick-slip cycle (round 5): one smooth periodic wave
let ssAm = null, ssFm = null, ssRateJit = null // GainNodes: its AM into the level, FM into osc1..3, rate wander into ssOsc
let scrubGain = null                        // steady brown grit bed (deliberately off the shimmer bus)
let _wander = 0                             // Hz — smoothed random-walk pitch drift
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

  // ── Screech: tonal core (f0 + 2f0 + 3f0) + the scrub noise bed → gain ──
  const white = whiteNoiseBuffer(ctx, NOISE_SECONDS)
  const brown = _brownNoise(ctx)

  screechGain = ctx.createGain()
  screechGain.gain.value = 0
  screechGain.connect(master)

  // The tonal core is only half the voice now — it lands on the bus at SCREECH_TONE_MIX, with the
  // noise bed (built after the oscillators) making up the rest.
  const toneMix = ctx.createGain()
  toneMix.gain.value = SCREECH_TONE_MIX
  toneMix.connect(screechGain)

  const tilt = ctx.createBiquadFilter()
  tilt.type = 'lowpass'
  tilt.frequency.value = SCREECH_TILT
  tilt.Q.value = 0.7
  tilt.connect(toneMix)

  screechBp = ctx.createBiquadFilter()     // body/formant — resonant, sits just above f0
  screechBp.type = 'bandpass'
  screechBp.frequency.value = SCREECH_F0 * 1.2
  screechBp.Q.value = 2.5
  screechBp.connect(tilt)

  // Harmonic core. Triangle f0 carries the note; sine partials at exactly 2× and 3× (−8 dB, −14 dB)
  // thicken it without adding a second pitch — they must fuse, not beat.
  osc1 = ctx.createOscillator(); osc1.type = 'triangle'; osc1.frequency.value = SCREECH_F0
  osc2 = ctx.createOscillator(); osc2.type = 'sine';     osc2.frequency.value = SCREECH_F0 * 2
  osc3 = ctx.createOscillator(); osc3.type = 'sine';     osc3.frequency.value = SCREECH_F0 * 3
  const g1 = ctx.createGain(); g1.gain.value = 0.55
  const g2 = ctx.createGain(); g2.gain.value = 0.22     // ≈ −8 dB rel f0
  const g3 = ctx.createGain(); g3.gain.value = 0.11     // ≈ −14 dB rel f0
  osc1.connect(g1); g1.connect(screechBp)
  osc2.connect(g2); g2.connect(screechBp)
  osc3.connect(g3); g3.connect(screechBp)
  osc1.start(); osc2.start(); osc3.start()

  // Pitch instability, half 1: a vibrato LFO summed into each osc's frequency AudioParam. Depths are
  // scaled ×1/×2/×3 so the partials stay locked to the fundamental while it wavers.
  const vib = ctx.createOscillator(); vib.type = 'sine'; vib.frequency.value = VIB_HZ
  for (const [osc, mult] of [[osc1, 1], [osc2, 2], [osc3, 3]]) {
    const d = ctx.createGain(); d.gain.value = VIB_DEPTH * mult
    vib.connect(d); d.connect(osc.frequency)
  }
  vib.start()

  // Round 4 (header): one looped white source feeds three things. (1) SHIMMER: lowpassed noise summed into the level
  // param, depth set per frame to a fraction of the level, so silence stays silent (depth 0 ⇒ no offset). (2) JITTER:
  // lowpassed noise summed into each partial's frequency, depth ∝ f × the partial's number. (3) the TEAR band.
  // _lpNorm: 1 / the rms of uniform white noise (0.577) through a 2-pole lowpass at fc (noise bandwidth ≈ π/2 · fc), so a
  // depth constant is an rms fraction.
  const air = loopNoise(ctx, white)
  const _lpNorm = fc => 1 / (0.577 * Math.sqrt(Math.PI * fc / ctx.sampleRate))
  const lp = fc => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = fc; f.Q.value = -3; air.connect(f); return f }
  const shimmerLp = lp(SHIMMER_LP), jitLp = lp(JIT_LP)
  shimmerDepth = ctx.createGain(); shimmerDepth.gain.value = 0; shimmerDepth._norm = _lpNorm(SHIMMER_LP)
  shimmerLp.connect(shimmerDepth); shimmerDepth.connect(screechGain.gain)
  jitDepth = [osc1, osc2, osc3].map(osc => { const d = ctx.createGain(); d.gain.value = 0; jitLp.connect(d); d.connect(osc.frequency); return d })
  jitDepth._norm = _lpNorm(JIT_LP)

  // TEAR: the old breath band (Q 5 at f0, ≈ −18 dB, into the formant) widened over the upper partials and routed past
  // the formant, so it is a band of torn rubber noise under the note rather than a second voice of it.
  tearBp = ctx.createBiquadFilter()
  tearBp.type = 'bandpass'
  tearBp.frequency.value = SCREECH_F0 * TEAR_MULT
  tearBp.Q.value = TEAR_Q
  const tearGain = ctx.createGain(); tearGain.gain.value = TEAR_GAIN
  air.connect(tearBp)
  tearBp.connect(tearGain)
  tearGain.connect(tilt)

  // Round 5 (DEC-764): the carcass stick-slip cycle. ONE smooth periodic wave (two Fourier terms, sin φ + 0.35 sin 2φ:
  // a quick break-free, a slower hook-up; continuous with a continuous slope, so it can carry no click) drives BOTH the
  // level (AM, summed into the screech gain like the shimmer) and the pitch of every partial (FM), in phase: the tread
  // breaking free is louder and chirps up, hooking up is quieter and sags. Its rate wanders on lowpassed noise so the
  // cycles are quasi-periodic. Every depth and rate is an AudioParam moved at TC — nothing in this chain steps.
  ssOsc = ctx.createOscillator()
  ssOsc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, 0, 0]), new Float32Array([0, 1, 0.35])))
  ssOsc.frequency.value = SS_HZ_MIN
  ssRateJit = ctx.createGain(); ssRateJit.gain.value = 0; ssRateJit._norm = _lpNorm(SS_RATE_LP)
  lp(SS_RATE_LP).connect(ssRateJit); ssRateJit.connect(ssOsc.frequency)
  ssAm = ctx.createGain(); ssAm.gain.value = 0
  ssOsc.connect(ssAm); ssAm.connect(screechGain.gain)
  ssFm = [osc1, osc2, osc3].map(osc => { const d = ctx.createGain(); d.gain.value = 0; ssOsc.connect(d); d.connect(osc.frequency); return d })
  ssOsc.start()

  // ── Screech noise bed, layer 1: SCRUB — brown grit under the tone. Bypasses the formant/tilt so
  // it is broad grit rather than another voice of the note, and — importantly — it goes to MASTER
  // rather than to screechGain. On the screech bus it inherited the judder AM (28 Hz, rate re-rolled
  // at random), which is life on a tonal squeal but pure shudder on a low brown bed. Its level is
  // driven directly per frame instead, so this layer is the one steady thing in the voice.
  scrubGain = ctx.createGain()
  scrubGain.gain.value = 0
  scrubGain.connect(master)
  const scrubLp = ctx.createBiquadFilter()
  scrubLp.type = 'lowpass'
  scrubLp.frequency.value = SCRUB_LP
  scrubLp.Q.value = SCRUB_Q
  scrubLp.connect(scrubGain)
  const scrubHp = ctx.createBiquadFilter()
  scrubHp.type = 'highpass'
  scrubHp.frequency.value = SCRUB_HP
  scrubHp.Q.value = -3.01   // Web Audio reads lowpass/highpass Q in dB: −3.01 dB = linear 0.707, a flat Butterworth corner
  scrubHp.connect(scrubLp)
  loopNoise(ctx, brown).connect(scrubHp)

  // Two very slow sweeps summed into the cutoff. Deliberately LFOs only — a random walk on a
  // filter cutoff is what reads as twitching, so there is none here.
  for (const [hz, depth] of [[SCRUB_SWEEP_A_HZ, SCRUB_SWEEP_A], [SCRUB_SWEEP_B_HZ, SCRUB_SWEEP_B]]) {
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = hz
    const d = ctx.createGain(); d.gain.value = depth
    lfo.connect(d); d.connect(scrubLp.frequency)
    lfo.start()
  }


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
  // Same LFO-summed-into-the-gain-param trick the screech shimmer uses — see the note on _muteAll.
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
  const u = (slip - SLIP_FLOOR) / (SLIP_MAX - SLIP_FLOOR)
  if (u <= 0) return 0
  if (u >= 1) return 1
  return u * u * (3 - 2 * u)
}

/** Screech level ramp: smoothstep from SCREECH_FLOOR to SCREECH_FULL (round 4; dirt keeps _slipRamp). */
function _screechRamp (slip) {
  const u = (slip - SCREECH_FLOOR) / (SCREECH_FULL - SCREECH_FLOOR)
  return u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u)
}

/** Stick-slip strength n at combined slip `slip`: 1 at SCREECH_FLOOR, 0 at SKIP_END and above (4b's threshold window). */
export function stickSlipStrength (slip) {
  const u = (slip - SCREECH_FLOOR) / (SKIP_END - SCREECH_FLOOR)
  return u <= 0 ? 1 : u >= 1 ? 0 : 1 - u * u * (3 - 2 * u)
}

/**
 * Carcass stick-slip cycle rate, Hz (round 5, DEC-764). While the patch is hooked up the carcass winds up until its
 * spring force reaches the friction limit, i.e. over a deflection d = μ·Fn / k; it then breaks free and slides back
 * through it at the slip speed. One cycle ≈ 2·d of travel at `slip` m/s, so f = slip / (2·d): faster with slip, slower
 * with load. Ranger static (Fn 3.4 kN, μ 0.8, k 100 kN/m): d = 27 mm, 18 Hz at 1 m/s, 55 Hz at 3, 110 at 6.
 * APPROXIMATION: k is the sim's RADIAL carcass rate (tireCarcassStiffness) standing in for the lateral one (no
 * lateral rate exists in the model; a radial tire's is the same order), and μ is the asphalt peak, not gripLoad(Fn).
 */
export function stickSlipHz (slip, fn, params) {
  const d = (params.frictionCoeff ?? 0.8) * Math.max(fn, 1) / (params.tireCarcassStiffness ?? 1e5)
  const f = slip / (2 * d)
  return f < SS_HZ_MIN ? SS_HZ_MIN : f > SS_HZ_MAX ? SS_HZ_MAX : f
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

  let screechLvl = 0, dirtLvl = 0, maxSlip = 0, fnSum = 0, ssFn = 0
  let rollPaved = 0, rollLoose = 0                   // rolling noise, summed per wheel then averaged
  let grindLvl = 0, grindRev = 0                     // the loudest wheel down to its rim, and its rev/s

  for (let i = 0; i < 4; i++) {
    const wd = vehicleState.wheelDebug?.[i]
    if (!wd) continue
    const fn = wd.fn || 0
    if (fn <= FN_MIN) continue                       // airborne ⇒ no contact noise
    fnSum += fn                                      // total tire load — pulls squeal pitch down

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
    const ramp = _slipRamp(slip), sRamp = _screechRamp(slip)
    if (sRamp <= 0) continue                         // the screech floor is the lower one (round 4)
    if (slip > maxSlip) { maxSlip = slip; ssFn = fn }

    if (sRamp * load * paved > screechLvl) screechLvl = sRamp * load * paved
    if (ramp * load * loose > dirtLvl) dirtLvl = ramp * load * loose
  }
  rollPaved *= 0.25
  rollLoose *= 0.25

  // Road speed drives both rolling engines. XZ ground speed (not the 3-D airspeed wind-audio.js
  // uses): what a tire hears is how fast the contact patch is traveling over the surface.
  const roadSpeed = Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z)
  let ru = (roadSpeed - ROLL_V_FLOOR) / (ROLL_V_REF - ROLL_V_FLOOR)
  if (ru < 0) ru = 0
  else if (ru > 1) ru = 1
  const roll = Math.pow(ru, ROLL_EXP)

  // ── Screech: stick-slip note. Pitch climbs with the worst slipping wheel and is pulled DOWN by
  // total tire load (a loaded tread block sticks longer ⇒ slower slip cycle). Clamped to the band
  // where real squeal energy lives.
  const t = _slipRamp(maxSlip)
  const loadNorm = fnSum / (params.mass * LOAD_REF_G)              // 1.0 ≈ static weight on 4 wheels
  const pull = 1 - SCREECH_LOAD_PULL * Math.min(1, Math.max(0, (loadNorm - 0.8) / 0.8))

  // Pitch instability, half 2: a slow mean-reverting random walk on top of the vibrato LFO. This is
  // the chirp/waver that stops the squeal reading as a synth tone. setTargetAtTime smooths the steps.
  _wander = _wander * 0.97 + (Math.random() * 2 - 1) * WANDER_STEP
  if (_wander > WANDER_MAX) _wander = WANDER_MAX
  else if (_wander < -WANDER_MAX) _wander = -WANDER_MAX

  let f = (SCREECH_F0 + SCREECH_F_RISE * _screechRamp(maxSlip)) * pull + _wander
  if (f < SCREECH_F_MIN) f = SCREECH_F_MIN
  else if (f > SCREECH_F_MAX) f = SCREECH_F_MAX
  setT(osc1.frequency, f, now, TC)
  setT(osc2.frequency, f * 2, now, TC)
  setT(osc3.frequency, f * 3, now, TC)
  setT(screechBp.frequency, f * 1.2, now, TC)            // formant rides just above f0
  setT(tearBp.frequency, f * TEAR_MULT, now, TC)
  const jit = SCREECH_JIT * f * jitDepth._norm
  for (let k = 0; k < 3; k++) setT(jitDepth[k].gain, jit * (k + 1), now, TC)

  // 0.26 → 0.20: the bus now carries the noise bed as well as the tone, so the per-voice coefficient
  // comes down to keep the tuned loudness roughly where it was.
  const scLevel = screechVol * 0.20 * screechLvl
  // Round 5: the stick-slip cycle at strength n swings the note and its tear band (the screech bus) continuously; the
  // shimmer gives way to it as n rises, so the two AMs never stack past the level (the sum must not cross zero: an
  // over-modulated gain flips the waveform's sign, which is a crackle).
  const n = screechLvl > 0 ? stickSlipStrength(maxSlip) : 0
  const ssHz = stickSlipHz(maxSlip, ssFn, params)
  setT(ssOsc.frequency, ssHz, now, TC)
  setT(ssRateJit.gain, SS_RATE_JIT * ssHz * ssRateJit._norm, now, TC)
  setT(ssAm.gain, SS_DEPTH * n * scLevel, now, TC)
  for (let k = 0; k < 3; k++) setT(ssFm[k].gain, SS_CHIRP * n * f * (k + 1), now, TC)
  setT(screechGain.gain, scLevel, now, TC)
  setT(shimmerDepth.gain, SHIMMER_DEPTH * shimmerDepth._norm * scLevel * (1 - n), now, TC) // AM depth follows the level
  // The scrub bed tracks the same level but is NOT on the shimmer bus — see the note in the build.
  setT(scrubGain.gain, SCRUB_MIX * scLevel, now, TC)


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

/** Ramp every voice to silence. shimmerDepth MUST go to 0 too, or the AM noise keeps swinging the
 *  screech gain around zero (i.e. it would still be audible at a 0 base level). */
function _muteAll (now) {
  setT(screechGain.gain, 0, now, TC)
  setT(shimmerDepth.gain, 0, now, TC)
  setT(ssAm.gain, 0, now, TC)        // same rule: a live stick-slip AM depth would keep swinging the gain
  setT(scrubGain.gain, 0, now, TC)   // now its own bus, so it needs its own mute
  setT(dirtGain.gain, 0, now, TC)
  setT(sprayGain.gain, 0, now, TC)
  setT(rollDirtGain.gain, 0, now, TC)
  setT(roadHumGain.gain, 0, now, TC)
  setT(roadSlamGain.gain, 0, now, TC)
  setT(slamDepth.gain, 0, now, TC)   // same rule as shimmerDepth: a live AM depth would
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
