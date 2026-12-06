/**
 * src/birds-fade.js — FEAT-360: the birds' speed factor. Pure: state in, factor out (test/reverse-whine.mjs).
 * 1 at or below fadeStartMph, falling linearly to 0 at fadeEndMph. Fading OUT follows the speed at once; fading IN is
 * held: the factor may only rise once the speed has been below fadeEndMph for holdS real seconds, then it follows the
 * ramp as the truck keeps slowing ("it takes a second to parse the soundscape once the wind chills").
 */
import { BIRDS_FADE } from '../data/audio.js'

const MPS_PER_MPH = 0.44704

export const makeBirdsFade = () => ({ f: 1, below: 0 })

/** Advance `st` by `dt` real seconds at `speedMps`; returns the factor 0..1. */
export function stepBirdsFade (st, speedMps, dt, p = BIRDS_FADE) {
  const mph = speedMps / MPS_PER_MPH
  const target = Math.max(0, Math.min(1, (p.fadeEndMph - mph) / (p.fadeEndMph - p.fadeStartMph)))
  st.below = mph < p.fadeEndMph ? st.below + dt : 0
  if (target <= st.f || st.below >= p.holdS) st.f = target
  return st.f
}
