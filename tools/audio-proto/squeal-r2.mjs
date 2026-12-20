// tools/audio-proto/squeal-r2.mjs — FEAT-398 round 2 (DEC-712: tearing + sliding, not a sung tone). Pure node.
//   node tools/audio-proto/squeal-r2.mjs <outDir> [control.wav]
// Writes r2-<technique>-<sweep>.wav for technique ∈ grain | brush | hybrid and sweep ∈ breakaway | slide.
// Inputs a game would drive, per wheel: slip speed v = |(vLong, vLat)| (m/s), normal load Fz (N), wheel
// surface speed Vw (m/s, sets how fast tread blocks pass through the patch), and a SURFACE row.
// Level: each technique gets ONE gain, set so its slide take matches the control's RMS over 3-5 s; the
// breakaway take uses the same gain, so breakaway-vs-slide loudness is the model's own, not re-matched.
// ponytail: offline renderer only; a picked take is re-voiced in src/tire-audio.js, not imported.
import { writeFileSync, readFileSync } from 'node:fs'
const SR = 48000, SECS = 7, N = SR * SECS, TAU = 2 * Math.PI, DT = 1 / SR
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), sm = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x) }
let seed = 398; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296   // [0,1)
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(TAU * rnd())

// SURFACE rows (only asphalt is rendered; the others are the proposed mapping, untested).
//  mus/muc: static (peak) and sliding friction; vs: Stribeck speed (friction falls from mus to muc over ~vs);
//  texture: spread of the static friction an element catches on each re-stick (road asperities);
//  beta: slope of the slide bed's roughness spectrum (FoleyAutomatic's fractal surface, power ∝ f^-beta).
const SURF = {
  asphalt:  { mus: 1.15, muc: 0.80, vs: 0.5, texture: 0.18, beta: 0.8 },
  // concrete: { mus: 1.05, muc: 0.80, vs: 0.6, texture: 0.10, beta: 0.6 },  // smoother: more regular snaps, brighter bed
  // wet:      { mus: 0.75, muc: 0.60, vs: 0.3, texture: 0.08, beta: 1.2 },  // small mus-muc gap: few snaps, mostly hiss
}

// ── Sweeps: per-sample slip speed v, load Fz, wheel surface speed Vw ─────────────────────────
const FZ0 = 3900                                                // N, Ranger rear wheel static (mass·g/4)
// slide: the round-1 sweep (0 → 12 m/s over 1..2.5 s, hold, back to 0 by 6 s), car at 10 m/s.
const slide = t => { const v = 12 * clamp((t - 1) / 1.5, 0, 1) * clamp((6 - t) / 1, 0, 1) * (t > 1 && t < 6); return [v, FZ0, 10 + v] }
// breakaway: slow pull-away. 0.5-3.0 s: discrete wheelspin chirps (raised-cosine slip humps) that catch to
// ~0 between, spacing 300 → 120 ms, peak 0.8 → 2.5 m/s, axle load rising on each catch; 3.0-5.0 s: the
// chirps merge into a steady spin 2.5 → 5 m/s; 5.0-6.2 s: it hooks up. Car speed 0 → 4 m/s.
const HUMPS = []; for (let t = 0.5, k = 0; t < 3.0; k++) { const u = (t - 0.5) / 2.5; HUMPS.push([t, 0.06 + 0.05 * u, 0.8 + 1.7 * u]); t += 0.30 - 0.18 * u }
const breakaway = t => {
  let v = 0, hop = 0
  for (const [t0, w, pk] of HUMPS) { const x = (t - t0) / w; if (x > 0 && x < 1) v = Math.max(v, pk * 0.5 * (1 - Math.cos(TAU * x))); if (x >= 1 && x < 1.6) hop = Math.max(hop, Math.sin(Math.PI * (x - 1) / 0.6)) }
  if (t >= 3.0 && t < 6.2) {
    const steady = t < 5 ? 2.5 + 1.25 * (t - 3) : 5 * (1 - sm((t - 5) / 1.2))
    const catchDepth = 0.6 * clamp(1 - (t - 3) / 1.5, 0, 1)          // residual catch, gone by 4.5 s
    v = Math.max(v, steady * (1 - catchDepth * 0.5 * (1 + Math.cos(TAU * 9 * (t - 3)))))
  }
  return [v, FZ0 * (1 + 0.18 * hop), Math.min(4, 0.6 * t) + v]
}

// ── Shared DSP ──────────────────────────────────────────────────────────────────────────────
const bp = (f, Q) => { let b0, a1, a2, x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const fn = x => { const y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y }
  fn.set = (f, Q) => { const w = TAU * f / SR, al = Math.sin(w) / (2 * Q), a0 = 1 + al; b0 = al / a0; a2 = (1 - al) / a0; a1 = -2 * Math.cos(w) / a0 }   // retune in place, state kept
  fn.set(f, Q); return fn }
const lp1 = hz => { const a = Math.exp(-TAU * hz / SR); let y = 0; return x => (y = a * y + (1 - a) * x) }
const hp1 = hz => { const a = Math.exp(-TAU * hz / SR); let x1 = 0, y = 0; return x => (y = a * (y + x - x1), x1 = x, y) }
// tilted noise ≈ f^-beta: white minus a blend of pink (Kellet's 3-pole) — beta 0 = white, 1 = pink
const tilted = beta => { let b0 = 0, b1 = 0, b2 = 0; return () => { const w = gauss(); b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913
  const pink = (b0 + b1 + b2 + w * 0.1848) * 0.25; return (1 - beta) * w * 0.5 + beta * pink } }

// Tear grain: a short noise burst, fast attack, exponential tail, through a wide bandpass at a random
// centre (log-uniform 0.7-6 kHz). Length from slip speed: long ragged tears at low v, short ticks at high v.
const grainLen = v => 0.003 + 0.030 / (1 + v / 0.5)                     // s: 24 ms @0.2, 13 @1, 6 @4, 4 @12 m/s
function renderGrains (events, out) {                                    // events: [sampleIndex, amp, lenSeconds]
  for (const [i0, a, len] of events) {
    const f = bp(700 * Math.pow(6000 / 700, rnd()), 0.9 + 0.6 * rnd()), n = Math.min(N - i0, Math.ceil(len * 4 * SR)), tau = len / 2.5
    for (let j = 0; j < n; j++) { const t = j * DT; out[i0 + j] += a * f(gauss()) * (1 - Math.exp(-t / 0.0004)) * Math.exp(-t / tau) }
  }
}
// Slide bed: FoleyAutomatic's scrape — fractal noise through a broad resonance whose centre moves with
// contact speed (Q 0.7: a hump, not a pitch), plus a subtle UNSTABLE tonal sliver (narrow band of the same
// noise at a wandering centre, -16 dB) that only shows at hard slide. Level ∝ sqrt(v·Fz) (frictional power).
function renderBed (sweep, surf, mergeOf, out, level) {
  const src = tilted(surf.beta), hp = hp1(250)
  let w = 0, fcS = 1200, f1 = bp(1500, 0.7), f2 = bp(1300, 6)
  for (let i = 0; i < N; i++) {
    const [v, Fz] = sweep(i * DT), m = mergeOf(v); if (m <= 0) continue
    w = 0.9995 * w + 0.0005 * gauss() * 30
    const fc = 1100 + 120 * v; fcS += (fc - fcS) * 0.001
    if (i % 64 === 0) { f1.set(fcS, 0.7); f2.set((0.9 + 0.006 * v) * fcS * (1 + 0.04 * w), 6) }
    const x = src(); out[i] += level * m * Math.sqrt(v * Fz / FZ0) * hp(f1(x) + 0.16 * sm(v / 8) * 3 * f2(x))
  }
}

// ── Technique 1: grain — Poisson tear events + slide bed ──────────────────────────────────────
// Event rate λ = 60/s per m/s of slip ·(Fz/Fz0) (patch length ∝ load), Poisson timing (Farnell: a REGULAR impulse train sounds
// pitched, random timing does not). Per-grain amp so total power ∝ v·Fz. Bed fades in as grains overlap.
function techGrain (sweep, surf) {
  const out = new Float32Array(N), ev = []
  let next = 0
  for (let i = 0; i < N; i++) {
    const [v, Fz] = sweep(i * DT); if (v < 0.02) { next = i + 1; continue }
    const lam = 60 * v * Fz / FZ0
    if (i >= next) {
      const len = grainLen(v), big = Math.min(4, Math.pow(rnd() + 0.06, -0.5))           // a few big tears, many small
      ev.push([i, big * Math.sqrt(v * Fz / FZ0 / (lam * len)) * 1.0, len])   // 1.0: grains ≈ bed power where they merge (measured)
      next = i + Math.max(1, Math.round(-Math.log(rnd() + 1e-9) / lam * SR))
    }
  }
  renderGrains(ev, out)
  renderBed(sweep, surf, v => sm((60 * v * grainLen(v) - 1) / 3), out, 0.9)
  return { out, nEvents: ev.length }
}

// ── Technique 2: brush — a stick-slip brush tyre model at audio rate ──────────────────────────
// The tread is M blocks (tip mass m on a shear spring k to the belt, damping ζ). The belt slides over the
// road at the slip speed v. A stuck block's spring charges at v until k·d exceeds its static grip μs·Ni;
// it then snaps loose against Stribeck friction μ(u) = muc + (μs-muc)·exp(-(u/vs)²), rings at its own
// frequency, and re-sticks when its tip velocity u returns to 0 — catching a NEW asphalt asperity (μs drawn
// again, ±texture); while sliding, the asphalt's asperities (~0.8 mm apart) jiggle μ by ±25 %. Blocks enter the patch at the front, cross it at the wheel surface speed and leave
// unloaded (brush model). Ni follows the parabolic patch pressure. Sound = Σ tip accelerations (the block
// snaps are what radiate), high-passed. Higher load ⇒ bigger, rarer snaps (lower rate, louder) — the same
// trend the Sega patent tunes by hand. Records every snap (time, released spring energy) for the hybrid.
function brushModel (sweep, surf, M = 10) {
  const out = new Float32Array(N), snaps = [], hp = hp1(300), B = []
  const newBlock = (s) => { const f = 900 * Math.pow(4, rnd()), k = 1.6e5 * (0.75 + 0.5 * rnd()); const m = k / (TAU * f) ** 2
    return { s, k, m, c: 2 * 0.10 * Math.sqrt(k * m), d: 0, u: 0, r: 0, stuck: true, mus: surf.mus * (1 + surf.texture * gauss() * 0.5) } }
  for (let j = 0; j < M; j++) B.push(newBlock(j / M))
  const SUB = 4, h = DT / SUB                                            // 192 kHz inner step: blocks ring at 0.9-3.6 kHz
  for (let i = 0; i < N; i++) {
    const [v, Fz, Vw] = sweep(i * DT), L = 0.09 * Fz / FZ0             // patch length ∝ load (constant pressure)
    let acc = 0
    for (let b = 0; b < M; b++) {
      const e = B[b]
      e.s += Vw * DT / L; if (e.s >= 1) { B[b] = newBlock(e.s - 1 - 0.35 * rnd()); continue }   // variable tread pitch (as tyre makers do, against tread whine)
      if (e.s < 0) continue                                             // not yet in the patch
      const Ni = Fz / M * 1.5 * 4 * e.s * (1 - e.s)                     // parabolic pressure, mean = Fz/M
      for (let q = 0; q < SUB; q++) {
        const Fs = e.k * e.d + e.c * (v - e.u)                           // spring+damper force on the tip, toward the belt
        if (e.stuck) {
          e.d += v * h
          if (Fs > e.mus * Ni) { e.stuck = false; snaps.push([i, 0.5 * e.k * e.d * e.d]) }
        } else {
          if (rnd() < Math.abs(e.u) * h / 0.0008) e.r = gauss()            // sliding over a new asperity (~0.8 mm apart)
          const mu = (surf.muc + (e.mus - surf.muc) * Math.exp(-((e.u / surf.vs) ** 2))) * (1 + 0.25 * e.r)
          const a = (Fs - mu * Ni * Math.sign(e.u || 1)) / e.m
          const u0 = e.u; e.u += a * h; e.d += (v - e.u) * h; acc += a / SUB
          if (u0 > 0 && e.u <= 0 && Math.abs(e.k * e.d) < e.mus * Ni) { e.u = 0; e.stuck = true; e.mus = surf.mus * (1 + surf.texture * gauss() * 0.5) }
        }
      }
    }
    out[i] = hp(acc * 1e-6)
  }
  return { out, snaps }
}
function techBrush (sweep, surf) { const { out, snaps } = brushModel(sweep, surf); return { out, nEvents: snaps.length } }

// ── Technique 3: hybrid — the brush model's snaps TIME the tears; each snap fires a noise grain ──────
// (amp ∝ sqrt(released energy), half the grain length: snaps are dense, so shorter tears keep the grit), plus the same slide bed as grain. Physics decides when a
// tear happens (load, surface, catch), noise decides what it sounds like (broadband, not the block's ring).
function techHybrid (sweep, surf) {
  const { snaps } = brushModel(sweep, surf), out = new Float32Array(N)
  renderGrains(snaps.map(([i, E]) => [i, Math.sqrt(E) * 0.35, 0.5 * grainLen(sweep(i * DT)[0])]), out)
  renderBed(sweep, surf, v => sm((v - 2) / 5), out, 0.9)
  return { out, nEvents: snaps.length }
}

// ── Render + level-match ─────────────────────────────────────────────────────────────────────
const rms = (a, t0, t1) => { let e = 0; const i0 = t0 * SR, i1 = t1 * SR; for (let i = i0; i < i1; i++) e += a[i] * a[i]; return Math.sqrt(e / (i1 - i0)) }
function wav (path, mono) {
  const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40)
  for (let i = 0; i < N; i++) { const v = clamp(mono[i], -1, 1) * 32767; b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4) }
  writeFileSync(path, b)
}
const [outDir, ctl] = process.argv.slice(2)
if (!outDir) { console.error('usage: squeal-r2.mjs <outDir> [control.wav]'); process.exit(2) }
let target = 0.1
if (ctl) { const c = readFileSync(ctl), a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = c.readInt16LE(44 + i * 4) / 32768; target = rms(a, 3, 5) }
const only = process.env.ONLY
for (const [name, fn] of [['grain', techGrain], ['brush', techBrush], ['hybrid', techHybrid]]) {
  if (only && only !== name) continue
  seed = 398; const s = fn(slide, SURF.asphalt); seed = 1398; const b = fn(breakaway, SURF.asphalt)
  for (const r of [s, b]) { const l1 = lp1(8000), l2 = lp1(8000); for (let i = 0; i < N; i++) r.out[i] = l2(l1(r.out[i])) }   // tyre at a distance: little above ~8 kHz
  let k = target / rms(s.out, 3, 5), pk = 0
  for (const a of [s.out, b.out]) for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(a[i] * k))
  if (pk > 0.98) k *= 0.98 / pk                                          // one gain per technique, never clip
  for (const [sw, r] of [['slide', s], ['breakaway', b]]) {
    for (let i = 0; i < N; i++) r.out[i] *= k
    wav(`${outDir}/r2-${name}-${sw}.wav`, r.out)
    console.log(`r2-${name}-${sw}`, 'rms(3-5s)', rms(r.out, 3, 5).toFixed(3), 'events', r.nEvents)
  }
}
