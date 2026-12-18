/**
 * src/rockslide-audio.js — FEAT-379: a rock slide, heard. Recorded takes (Sonniss, DEC-209) through sample-audio.js,
 * two kinds: the regular roadside slide (rockslide.js) and the boss run's blasting slides (boss-slide.js).
 *
 *   BED     a rumble loop, the body of the fall. Its gain follows how much rock is MOVING: each rock above MOVE_MS
 *           counts its mass share, attenuated by its own distance from the camera (min(1, ref/d)), summed, and
 *           saturated at 1. The boss bed is a heavier take, louder, with a lowpassed thunder tail under it.
 *   IMPACT  one one-shot per rock hit, from four takes. A hit is a rock's velocity change between two visits that
 *           gravity does not explain (impulse = m·Δv, the same number the engine's contact solver applies; reading
 *           velocity avoids polling every body's contact manifold). Gain by Δv, pitch down for the boss's bigger
 *           rocks, panned to where the rock is, at most VOICES alive at once.
 *   BLAST   the boss charge's detonation: one recorded crack, layered under charge-audio.js's cartoon blast.
 *
 * Bodies are visited round-robin, VISIT per frame, so a slide of 150 rocks is read every ~4 frames. Rocks farther than
 * FAR_M are silent and skipped. Audio only READS the slides (debris.pose / debris.velocity): physics is untouched.
 */

import * as THREE from 'three'
import { playSample, setBed } from './sample-audio.js'

const FAR_M = 140         // [DEFAULT] m — nothing beyond this is heard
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
        const v = playSample(IMPACTS, { gain, rate: K.rate, pan: panOf(ear, _p.x, _p.z) })
        if (v) voices.push(clock + v.dur)
      }
    }
    const speed = Math.hypot(_lin.x, _lin.y, _lin.z)
    seen.set(h, { vx: _lin.x, vy: _lin.y, vz: _lin.z, t: clock, w: speed > MOVE_MS ? att(d, K.ref) * (g.mass?.(h) ?? 1) : 0 })
  }
  if (!n) seen.clear()
  const sum = { regular: 0, boss: 0 }
  for (const [h, g] of all) sum[g.kind] += seen.get(h)?.w ?? 0
  for (const kind in KIND) {
    const K = KIND[kind]
    setBed(K.bed, live ? K.bedLevel * Math.min(1, sum[kind] / K.bedFull) : 0, 0.25)
  }
}

/** The boss charge's recorded crack, `c` the blast point (world), under charge-audio.js's cartoon blast. */
export function playRockBlast (c, ear) {
  const d = Math.hypot(c.x - ear.x, c.y - ear.y, c.z - ear.z)
  playSample('rockslide/blast', { gain: 0.6 * att(d, 15), pan: panOf(ear, c.x, c.z) })
}
