// src/hints.js — FEAT-395 (DEC-692, DEC-694): first-time hints, shown once when a feature first becomes relevant.
//
// One at a time, queued, never blocking input. Remembered per PLAYER in its own localStorage key beside the settings
// (settings.js), never in the save slot, so a new run does not repeat them. A hint retires when the player USES the
// feature (use). One shown but never used comes back ONCE, RETURN_RUNS runs later, then never again. Storage can be
// missing or blocked: every access is wrapped and the game plays identically without it.
import { HINTS } from '../data/hints.js'
import { keycap } from './park-badge.js'
import { padRoleName } from './gamepad.js'

const KEY = 'autos-hints/1'
const RETURN_RUNS = 3      // a dismissed-but-unused hint returns once, this many runs later
const SHOW_MS = 6000

let _st = { runs: 0, h: {} }   // h[id] = { n: times shown, run: runs count when last shown, used: true }
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s.runs === 'number' && s.h && typeof s.h === 'object') _st = s } catch { /* → fresh */ }
const _save = () => { try { localStorage.setItem(KEY, JSON.stringify(_st)) } catch { /* blocked → this session only */ } }

const _byId = Object.fromEntries(HINTS.map(h => [h.id, h]))
const _queue = []
let _enabled = () => true, _el = null, _busy = false

/** The hint's line as HTML: its words, then its keycaps (the device that last drove shows its own half). */
const _pad = (p) => typeof p === 'string' && p[0] === '@' ? padRoleName(p.slice(1)) : p
const _html = (h) => h.text + (h.keys ? ' ' + h.keys.map(k => Array.isArray(k) ? keycap(k[0], _pad(k[1])) : keycap(k)).join(' ') : '')

function _next () {
  const h = _queue.shift()
  if (!h) { _busy = false; return }
  _busy = true
  _el.innerHTML = _html(h)
  _el.classList.add('on')
  setTimeout(() => { _el.classList.remove('on'); setTimeout(_next, 600) }, SHOW_MS)
}

/** Wire the toast element and the settings switch. Call once at boot. */
export function initHints (el, enabled) { _el = el; _enabled = enabled }

/** Count a run (called when a story run starts): the clock the "comes back once" rule runs on. */
export function hintsNewRun () { _st.runs++; _save() }

/** The game event for hint `id` happened: queue it unless it is off, used, shown twice, or shown too recently. */
export function hintFire (id) {
  const h = _byId[id], r = _st.h[id]
  if (!h || !_el || !_enabled() || r?.used || _queue.includes(h)) return
  if (r && (r.n >= 2 || _st.runs - r.run < RETURN_RUNS)) return
  _st.h[id] = { n: (r?.n ?? 0) + 1, run: _st.runs }
  _save()
  _queue.push(h)
  if (!_busy) _next()
}

/** The player used the feature: retire hint `id` for good (even before it was ever shown). */
export function hintUse (id) {
  if (!_byId[id] || _st.h[id]?.used) return
  _st.h[id] = { ...(_st.h[id] ?? { n: 0, run: _st.runs }), used: true }
  _save()
}

/** The tutorial was played through: what it taught is known. */
export function hintsTaught () { for (const h of HINTS) if (h.taught) hintUse(h.id) }

/** The how-to page's list: every hint seen, as HTML lines. */
export const hintsSeen = () => HINTS.filter(h => _st.h[h.id]?.n).map(_html)

/** The settings page's "reset hints". */
export function hintsReset () { _st = { runs: _st.runs, h: {} }; _save() }
