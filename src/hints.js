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

/** A line's {tokens} as keycaps. Pad lines draw the pad glyph (round for A/B/X/Y); '@role' is the layout's role button. */
const _line = (str, pad) => str.replace(/\{([^}]+)\}/g, (_, t) => pad
  ? (t[0] === '@' ? keycap(padRoleName(t.slice(1)), padRoleName(t.slice(1))) : keycap(t, t))
  : keycap(t, null))
/** The hint as HTML: a kb line and a pad line (body.pad-on picks one, index.html .h-kb/.h-pad); one plain line when it has no button. */
const _html = (h) => {
  const kb = h.kb ?? h.text
  if (!h.pad) return h.kb ? `<span class="h-kb">${_line(kb)}</span>` : _line(kb)
  return (kb ? `<span class="h-kb">${_line(kb)}</span>` : '') + `<span class="h-pad">${_line(h.pad, true)}</span>`
}

/** Anchored hint: ABOVE the element (left-aligned), else right, else below; the first spot that is on screen and clear of the dash
 *  (#cluster), the job block and the place's prompt. An anchor inside the job block is placed against the block's edge (the hint never covers its rows).
 *  No box (hidden / not built) → null. Rects are viewport px; the toast lives in the --ui-zoom layer, so left/top divide by z. */
const _hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
function _place (sel) {
  const t = document.querySelector(sel), me = _el.getBoundingClientRect()
  const jb = document.getElementById('job-block'), box = (jb?.contains(t) ? jb : t)?.getBoundingClientRect()
  if (!box || !box.width || !me.width) return null
  const z = me.width / _el.offsetWidth, w = me.width, hh = me.height, g = 8
  const dlg = document.getElementById('dialogue-panel')?.getBoundingClientRect()
  const prompt = document.getElementById('poi-prompt'), pp = prompt?.getBoundingClientRect()
  const avoid = [document.getElementById('cluster'), jb, { getBoundingClientRect: () => dlg }, prompt].map(e => e?.getBoundingClientRect()).filter((r, i) => r?.width && !(i === 1 && jb.contains(t)))
  const x0 = Math.min(Math.max(g, box.left), innerWidth - w - g)
  const spots = [[x0, box.top - hh - g], [box.right + g, box.top], [x0, box.bottom + g]]
  if (dlg?.width) spots.push([x0, dlg.top - hh - g])   // over the card that is up
  if (pp?.width) spots.push([x0, pp.top - hh - g])      // …or the place's prompt, beside an open job block
  const ok = ([x, y]) => x >= 0 && y >= 0 && x + w <= innerWidth && y + hh <= innerHeight &&
    !avoid.some(r => _hit({ left: x, right: x + w, top: y, bottom: y + hh }, r))
  const at = spots.find(ok)
  return at ? [at[0] / z, at[1] / z] : null   // nowhere clear (Big UI, small window): the plain bottom-left toast
}

/** (Re)place the showing hint. Its left/top are viewport px frozen at show time, so a resize or a UI-scale change must redo them
 *  (cdp-smoke uiscale: a hint shown at 1920 sat at x = 1721 after the window went to 1280). */
let _cur = null
export function placeHint () {
  if (!_cur) return
  _el.style.left = _el.style.top = _el.style.bottom = ''   // measure at the default spot: a box parked at the right edge shrink-wraps narrow and tall
  const at = _place(_cur.anchor ?? '#job-block')   // no anchor of its own: over the objective it used to cover (no block up: bottom left)
  if (at) { _el.style.left = at[0] + 'px'; _el.style.top = at[1] + 'px'; _el.style.bottom = 'auto'; return }
  // Bottom left lies on an open window's card (Big UI, a small screen): over the card instead, when there is room.
  const me = _el.getBoundingClientRect(), g = 8
  const card = [...document.querySelectorAll('.open > :is(.is-card, .ds-card), #mission-panel, #paper-panel')].find(e => e.checkVisibility())?.getBoundingClientRect()
  if (card && _hit(me, card) && me.height + 2 * g <= card.top) { _el.style.top = g * _el.offsetWidth / me.width + 'px'; _el.style.bottom = 'auto' }
}

function _next () {
  const h = _queue.shift()
  if (!h) { _busy = false; return }
  _busy = true
  _el.innerHTML = _html(h)
  _el.dataset.on = h.on ?? ''
  _cur = h
  placeHint()
  _el.classList.add('on')
  setTimeout(() => { _el.classList.remove('on'); setTimeout(_next, 600) }, SHOW_MS)
}

/** FEAT-403 slice 1 (DEC-746): one hint line for the loading screen, never the same one twice running (but a new player's first load holds one line). Anchored hints ("this meter")
 *  point at HUD that is not up yet, a noLoad row needs its moment, and a pad-only / kb-only row is skipped for the other device. Returns HTML, or '' when none fit. */
let _lastLoad = -1
export function hintLoadingHtml (pad) {
  const ok = HINTS.map((h, i) => [h, i]).filter(([h]) => !h.anchor && !h.noLoad && (h.text || (pad ? h.pad : h.kb)))
  if (!ok.length) return ''
  const pool = ok.length > 1 ? ok.filter(([, i]) => i !== _lastLoad) : ok
  const cam = _st.runs <= 1 && ok.find(([h]) => h.id === 'camera')   // a new player's first load, every stage of it: the one line that needs nothing learned yet
  const [h, i] = cam || pool[Math.floor(Math.random() * pool.length)]
  _lastLoad = i
  return _html(h)
}

/** Wire the toast element and the settings switch. Call once at boot. */
export function initHints (el, enabled) {
  _el = el; _enabled = enabled
  const again = () => _el.classList.contains('on') && placeHint()
  globalThis.window?.addEventListener('resize', again)
  // FEAT-400: 'due' fires at the accept, a beat before the job block is on screen: with no box to stand by it took the bottom-left
  // corner, and the block then came up under it. The block changing size (shown, details open or shut) places it again.
  if (!globalThis.ResizeObserver) return
  const ro = new ResizeObserver(again)
  for (const id of ['job-block', 'camp-panel', 'poi-prompt']) ro.observe(document.getElementById(id))
}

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


/** The how-to page's list: every hint seen, as HTML lines. */
export const hintsSeen = () => HINTS.filter(h => _st.h[h.id]?.n).map(_html)

/** The settings page's "reset hints". */
export function hintsReset () { _st = { runs: _st.runs, h: {} }; _save() }
