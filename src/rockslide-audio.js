/**
 * src/rockslide-audio.js — FEAT-379: a rock slide, heard. Recorded takes (Sonniss, DEC-209) through sample-audio.js,
 * two kinds: the regular roadside slide (rockslide.js) and the boss run's blasting slides (boss-slide.js).
 *
 *   BED     a rumble loop, the body of the fall, heard FROM the slide (DEC-763). Its gain = how much rock is MOVING
 *           (the mass shares of the rocks above MOVE_MS, saturated at bedFull) × how far away it is (the mass-weighted
 *           mean of min(1, ref/d) over those rocks: 1/d past ref m), panned to their loudness-weighted centre. The
 *           distance term comes AFTER the saturation, so a big slide far off is quiet, not full (the r1 cut summed
 *           attenuated rocks first and saturated a 30-rock slide at 60 m). The boss bed is a heavier take, louder, with a
 *           lowpassed thunder tail under it.
 *   IMPACT  one one-shot per rock hit, from four takes. A hit is a rock's velocity change between two visits that
 *           gravity does not explain (impulse = m·Δv, the same number the engine's contact solver applies; reading
 *           velocity avoids polling every body's contact manifold). Gain by Δv, pitch down for the boss's bigger
 *           rocks, panned to where the rock is, at most VOICES alive at once.
 *   BLAST   the boss charge's detonation: one recorded crack, layered under charge-audio.js's cartoon blast.
 *   LOW-PASS everything above plays through one LOWPASS_HZ low-pass (DEC-763, owner: "It just doesn't seem reasonable to be
 *           able to hear like the little pebbles from a truck blasting down the road"): the rumble and the thuds stay,
 *           the pebble clicks (2-6 kHz) go. The charge's cartoon blast (charge-audio.js) is not on it and stays bright.
 *
 * Bodies are visited round-robin, VISIT per frame, so a slide of 150 rocks is read every ~4 frames. Rocks farther than
 * FAR_M are silent and skipped. Audio only READS the slides (debris.pose / debris.velocity): physics is untouched.
 */

import * as THREE from 'three'
import { playSample, setBed } from './sample-audio.js'
import { liveContext, getWorldBus } from './engine-audio.js'

const FAR_M = 200         // [DEFAULT] m — nothing beyond this is heard (1/d has the bed at −24 dB of its level here)
const LOWPASS_HZ = 500    // [DEFAULT] Hz — DEC-763's heavy low-pass: one 12 dB/oct biquad, −24 dB at 2 kHz, −36 dB at 4 kHz
const MOVE_MS = 2         // [DEFAULT] m/s — a rock faster than this is "moving" (bed)
const HIT_DV = 2.5        // [DEFAULT] m/s — an unexplained velocity change this big is an impact
const VOICES = 6          // cap on impact voices alive at once
const VISIT = 40          // bodies read per frame
const KIND = {
  regular: { ref: 12, bed: 'rockslide/bed', bedLevel: 0.5, bedFull: 5, hit: 0.8, rate: 1 },
  boss: { ref: 20, bed: 'rockslide/bed-boss', bedLevel: 0.75, bedFull: 40, hit: 1, rate: 0.82 },
}
const IMPACTS = [1, 2, 3, 4].map(i => `rockslide/impact-${i}`)
const G = 9.81

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _lin = { x: 0, y: 0, z: 0 }, _ang = { x: 0, y: 0, z: 0 }
const seen = new Map()      // handle → { vx, vy, vz, t, w } at its last visit (w: its bed weight now)
const voices = []           // end times [s] of the live impact voices
let cursor = 0, clock = 0
let lp = null             // BiquadFilterNode — the slide bus (LOW-PASS above), → the world bus
const bedPan = {}         // kind → StereoPannerNode, its bed's place

/** The slide bus, built on the first live frame (null until the AudioContext runs). */
function bus () {
  const ctx = liveContext()
  if (!ctx) return null
  if (!lp) {
    lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = LOWPASS_HZ; lp.Q.value = Math.SQRT1_2
    lp.connect(getWorldBus())
    for (const k in KIND) { bedPan[k] = ctx.createStereoPanner(); bedPan[k].connect(lp) }
  }
  return lp
}

const att = (d, ref) => Math.min(1, ref / Math.max(1e-3, d))
/** Stereo position −1…1 of a world point for an ear { x, z, rx, rz } (rx, rz: the camera's right vector). */
const panOf = (ear, x, z) => {
  const dx = x - ear.x, dz = z - ear.z, h = Math.hypot(dx, dz)
  return h < 3 ? 0 : 0.8 * (dx * ear.rx + dz * ear.rz) / h
}

/**
 * One frame. `groups` = [{ kind: 'regular'|'boss', bodies: Iterable<handle>, mass?: (handle) => number }] — the live
 * slides' rocks; `ear` = { x, y, z, rx, rz }; `live` false (held, paused) silences the beds.
 */
export function stepRockSlideAudio (debris, groups, ear, dt, live = true) {
  clock += dt
  const out = bus()
  while (voices.length && voices[0] <= clock) voices.shift()
  const all = []
  for (const g of groups) for (const h of g.bodies) all.push([h, g])
  const n = all.length
  for (let k = 0, m = Math.min(n, VISIT); k < m; k++) {
    const [h, g] = all[cursor++ % n], K = KIND[g.kind]
    debris.pose(h, _p, _q)
    const d = Math.hypot(_p.x - ear.x, _p.y - ear.y, _p.z - ear.z)
    if (d > FAR_M || !debris.velocity(h, _lin, _ang)) { seen.delete(h); continue }
    const s = seen.get(h)
    if (s) {
      const t = clock - s.t, dv = Math.hypot(_lin.x - s.vx, _lin.y - s.vy + G * t, _lin.z - s.vz)
      if (dv > HIT_DV && t > 0 && voices.length < VOICES) {
        const gain = K.hit * att(d, K.ref) * Math.min(1, dv / 10) ** 0.7
        const v = playSample(IMPACTS, { gain, rate: K.rate, pan: panOf(ear, _p.x, _p.z), out })
        if (v) voices.push(clock + v.dur)
      }
    }
    const speed = Math.hypot(_lin.x, _lin.y, _lin.z)
    seen.set(h, { vx: _lin.x, vy: _lin.y, vz: _lin.z, t: clock, w: speed > MOVE_MS ? (g.mass?.(h) ?? 1) : 0, a: att(d, K.ref), x: _p.x, z: _p.z })
  }
  if (!n) seen.clear()
  const sum = {}
  for (const kind in KIND) sum[kind] = { m: 0, a: 0, x: 0, z: 0 }
  for (const [h, g] of all) {
    const s = seen.get(h), S = sum[g.kind]
    if (!s?.w) continue
    const wa = s.w * s.a
    S.m += s.w; S.a += wa; S.x += wa * s.x; S.z += wa * s.z
  }
  for (const kind in KIND) {
    const K = KIND[kind], S = sum[kind]
    const level = bedGain(kind, S)
    if (S.a && bedPan[kind]) bedPan[kind].pan.setTargetAtTime(panOf(ear, S.x / S.a, S.z / S.a), out.context.currentTime, 0.25)
    setBed(K.bed, live ? level : 0, 0.25, bedPan[kind] ?? null)
  }
}

/** A bed's gain (BED above): `S.m` the moving rocks' mass shares, `S.a` the sum of each one's share × min(1, ref/d). */
export const bedGain = (kind, S) => S.m ? KIND[kind].bedLevel * Math.min(1, S.m / KIND[kind].bedFull) * S.a / S.m : 0

/** The boss charge's recorded crack, `c` the blast point (world), under charge-audio.js's cartoon blast. */
export function playRockBlast (c, ear) {
  const d = Math.hypot(c.x - ear.x, c.y - ear.y, c.z - ear.z)
  playSample('rockslide/blast', { gain: 0.6 * att(d, 15), pan: panOf(ear, c.x, c.z), out: bus() })
}
