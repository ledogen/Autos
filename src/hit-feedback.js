/**
 * FEAT-367 (DEC-651) — how a hit FEELS on screen: a small camera shake and a pale edge flash.
 *
 * Fed by the same events that already play the hit sounds and the pad rumble (contact-audio.js bump stop and
 * landing, main.js landed impact and blowout), each with a severity `s` 0..1. Nothing here detects a hit.
 * The shake is an offset main.js puts on the camera for the world render only and takes off again after it,
 * so the camera module's follow state and the physics never see it.
 */

const SHAKE_S = 0.35          // shake decays to nothing in this long [s]
const FLASH_S = 0.65          // the edge flash fades in this long [s]
export const SHAKE_POS_M = 0.04      // camera offset at severity 1 [m] (a few cm)
export const SHAKE_ROLL_DEG = 0.4    // camera roll at severity 1 [deg]
export const FLASH_MIN = 0.12        // edge opacity of the faintest hit
export const FLASH_MAX = 0.5         // edge opacity cap (severity 1): readable, never blinding
const SHAKE_HZ = 22

/** Edge-flash peak opacity for a severity 0..1. */
export const flashPeak = (s) => FLASH_MIN + (FLASH_MAX - FLASH_MIN) * clamp01(s)
const clamp01 = (x) => (x > 1 ? 1 : x > 0 ? x : 0)

let shake = 0, flash = 0, shakeOn = true, t = 0, el = null

export function setShakeOn (on) { shakeOn = !!on; if (!shakeOn) shake = 0 }

/** A hit of severity `s` 0..1 landed. A bigger one replaces a smaller one still fading; it never stacks past 1. */
export function noteHit (s) {
  s = clamp01(s)
  if (s <= 0) return
  shake = Math.max(shake, shakeOn ? s : 0)
  flash = Math.max(flash, flashPeak(s))
}

/** Advance the decay; returns the camera offset to apply this frame: { x, y, roll } (metres in the camera's own axes, radians). */
export function stepHitFeedback (dt) {
  t += dt
  const a = shake
  shake = Math.max(0, shake - dt / SHAKE_S)
  flash = Math.max(0, flash - dt * FLASH_MAX / FLASH_S)
  _paint()
  const w = t * SHAKE_HZ * 2 * Math.PI
  return { x: a * SHAKE_POS_M * Math.sin(w), y: a * SHAKE_POS_M * Math.sin(w * 1.31 + 1.7),
    roll: a * SHAKE_ROLL_DEG * Math.PI / 180 * Math.sin(w * 0.87 + 0.6) }
}

// The overlay: an inset glow in the paper token (--r-paper), full screen, clicks pass through. z 86 = the world-chrome
// band's floor (UI-STYLE §6), so every HUD element draws over it.
function _paint () {
  if (typeof document === 'undefined') return
  if (!el) {
    if (!flash) return
    el = document.createElement('div')
    el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:86;opacity:0;box-shadow:inset 0 0 14vmin 3vmin var(--r-paper)'
    document.body.appendChild(el)
  }
  const o = flash.toFixed(3)
  if (el.style.opacity !== o) el.style.opacity = o
}
