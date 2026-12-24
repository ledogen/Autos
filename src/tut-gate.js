// src/tut-gate.js — FEAT-288 P2 (DEC-422, DEC-359): the tutorial's lock and highlight, in ONE place.
//
// "Lock the player out of every action that doesn't teach them a lesson" (owner, 2026-11-18). The STEP is what main.js
// says is on now (initTutGate's `stepOf`): null outside the tutorial, else the dialogue card up (or a step of its own
// between cards). A step is data, read straight off the card in data/dialogue.js:
//   allow  BINDINGS action names (gamepad.js) it unlocks out of LOCKED, plus CSS selectors of the card / screen
//          elements it unlocks (an element matches when it or an ancestor does: '#dmg-screen' frees the whole screen).
//          A step that HAS `allow` locks every other button, slot and row of the in-game cards (ZONES); a step without
//          one leaves the cards free. main.js hands stepFor(): a card's own step, or BETWEEN when no card is up.
//   hi     CSS selectors drawn with .tut-hi (index.html): the control or menu entry the card is about.
// The base lock — every tutorial step — refuses LOCKED; driving, the brake, the key, lights, looking, the map, pause,
// back, the skip hold and the tutorial's reset are never in it, so nothing here can strand the truck.
//
// Enforced at three hooks and nowhere else: keys (a capture-phase listener here; the pad's buttons arrive as synthetic
// keys, gamepad.js sendKey), clicks (a capture-phase listener here: the mouse, the B menu's pick and the card walk's A all
// press by click), and a locked slider's arrow steps (menu-nav.js). DEC-443 (owner, 2026-11-19): "always allow the player
// to navigate the entire UI … If they try to interact with the wrong option, nothing should happen" — the highlight and
// the B menu walk everything, a refused press does nothing at all (no nudge), and the lesson's own control wears .tut-hi,
// an outline of its own, quieter than the highlight's (index.html).
//
// No state of its own: every call reads stepOf(), so a skip, the tutorial's end, a run end or a reload (stepOf() → null)
// unlocks everything on the next look, and the 10 Hz paint wipes its classes (BUG-183). Inactive, every hook is one
// early return.

import { BINDINGS } from './gamepad.js'
import { TUT } from '../data/dialogue.js'

/** The actions a tutorial step refuses unless its `allow` names them. */
export const LOCKED = ['inventory', 'damage screen', 'camp', 'recovery', 'abandon job (parked; twice)', 'map: drop / clear the waypoint']
const KEY_ACT = Object.fromEntries(BINDINGS.filter(b => LOCKED.includes(b.action)).map(b => [b.key.replace(/ \(.*\)$/, '').toLowerCase(), b.action]))
/** The HUD icons (and the job's abandon button, and the camp card's inventory button) that ARE those actions: a click or a
 *  B-menu pick of one is the action. */
export const ICON_ACT = { 'inv-icon': 'inventory', 'dmg-icon': 'damage screen', 'camp-icon': 'camp', 'recovery-icon': 'recovery', 'job-cancel': 'abandon job (parked; twice)', 'cp-item': 'inventory' }
/** The in-game cards and the icon column: the only places an element is ever locked (pause, settings, the intro's
 *  play / skip and the run's end are outside them, so they are always live). */
export const ZONES = '#hud-icons, #inv-screen, #dmg-screen, #svc-screen, #camp-panel, #mission-panel, #recovery-card'
const LOCKABLE = 'button, input, .inv-slot, .ds-part, .ds-row, .hud-icon, #job-cancel'
const BACK = '[data-act="close"]'   // a screen's back button (park-badge.js BACK_BUTTON): leaving is always allowed
export const isSelector = (q) => /^[#.[]/.test(q)

let stepOf = () => null

/** FEAT-288 P3a: between cards the shop, the camp / mom's card, the job card and the tow stay free (their lessons are their
 *  own cards'); the inventory and the damage screen do not — left open as a lesson ends, they are not a way to eat the
 *  food or swap the wheels. */
export const BETWEEN = { allow: ['#svc-screen', '#camp-panel', '#mission-panel', '#recovery-card'] }
/** While the worst day's flat waits for its tow: recovery stays open, or a recovery card closed by mistake would strand the
 *  truck — and of its options only the tow to the shop (P3a: the gas station's or the tire service's would skip the shop's lesson). */
export const TUT_TOW = { allow: ['recovery', '#camp-panel', '#recovery-card [data-act="towShop"]', '#recovery-card [data-act="towGo"]', '#recovery-card [data-act="towBack"]'],
  hi: ['#recovery-card [data-act="towShop"]', '#recovery-card [data-act="towGo"]'] }   // FEAT-307: the confirm is part of the lesson
/** P5: while the pack is the stop (tossed, or fallen off on the way to Larry's) it wears the quest mark between cards too. */
export const TUT_PACK = { ...BETWEEN, quest: 'pack' }
const plus = (...a) => ({ allow: [...BETWEEN.allow, ...a] })
const TUT_FLAT = plus(...TUT['tut-damage'][0].allow), TUT_CAMP = plus('camp'), TUT_EAT = plus(...TUT['tut-campmade'][0].allow)
/** The step with no card up, from where the tutorial stands. A card plays once, and a resume, a reset or a closed screen can
 *  leave its stop undone with the card gone: so whatever action the stop still needs is allowed here too, or it is a dead end.
 *  `stop` main.js _dayStop · `flat` the flat still owed · `place` on a POI's ground (the shop the tow went to) · `camped` a
 *  made camp is up · `has(key)` the card was heard. */
export function betweenFor ({ stop, flat, place, camped, has }) {
  if (flat) return !has('tut-spareflat') ? TUT_FLAT : place ? BETWEEN : TUT_TOW
  if (stop === 'pack') return TUT_PACK
  if (stop === 'camp' && has('tut-ranch')) return camped ? TUT_EAT : TUT_CAMP
  return BETWEEN
}
/** FEAT-424 (DEC-849): on the firing day the gas station's store is shut, its parking spot's halo hidden with it, but while the
 *  peanuts are the stop: at the fill-up only the pumps are lit. One rule for the shop (main.js _serviceInReach) and its halo. */
export const storeShut = (stop) => stop !== 'snack'
/** The step for `card` (the dialogue card up, or null): a lesson card is its own step; a press-any-key card locks every
 *  card element under it (the click that turns it must not also press what lies beneath: break camp under Katie's talk,
 *  sleep under mom's), and keeps its `hi`; no card, `between`. FEAT-424 (DEC-855): a live card owns no key and holds nothing, so it
 *  locks nothing more than no card does: Katie says "make camp", and make camp works while she says it. */
export const stepFor = (card, between = BETWEEN) => !card ? between : card.allow ? card : card.live ? { ...between, hi: card.hi } : { ...card, allow: [] }

/** May the player do `action` (a BINDINGS action name) under step `s`? */
export const allows = (action, s = stepOf()) => !s || !LOCKED.includes(action) || !!s.allow?.includes(action)

/** May the player press `el` under step `s`? */
export function allowsEl (el, s = stepOf()) {
  if (!s) return true
  const act = ICON_ACT[el.id]
  if (act) return allows(act, s)
  if (!s.allow || !el.closest(ZONES)) return true
  return el.matches(BACK) || s.allow.some(q => isSelector(q) && el.closest(q))
}

/** A card that waits for any key owns every key (main.js), so the gate leaves keys to it. */
const cardOwnsKeys = () => { const dp = document.getElementById('dialogue-panel'); return dp?.style.display === 'block' && !dp.classList.contains('dlg-waits') }
const typing = (t) => (t?.tagName === 'INPUT' && t.type !== 'range') || t?.tagName === 'TEXTAREA'

let painted = false, ringed = ''
/** Mark .tut-hi / .tut-locked to match the step; clears them when the step goes. dialogue-view.js also calls it as a card comes up. */
export function paintGate () {
  const s = stepOf()
  if (!s && !painted) { placeCard(null, []); return }   // FEAT-400: every card is placed, after the tutorial too
  painted = !!s
  const hi = new Set(s?.hi?.flatMap(q => [...document.querySelectorAll(q)]) ?? [])
  const lock = new Set(s ? [...document.querySelectorAll(`:is(${ZONES}) :is(${LOCKABLE}), #job-cancel`)].filter(el => !allowsEl(el, s)) : [])
  for (const [cls, want] of [['tut-hi', hi], ['tut-locked', lock]]) {
    for (const el of document.querySelectorAll('.' + cls)) if (!want.has(el)) el.classList.remove(cls)
    for (const el of want) el.classList.add(cls)
  }
  // FEAT-424: a ring below the fold of the shop's list or the condition screen's is brought into view, once as it moves on.
  const rows = [...hi].filter(e => e.closest('#svc-screen, #dmg-screen') && e.checkVisibility()), sig = rows.map(e => Object.values(e.dataset).join(':')).join()
  if (sig !== ringed) { ringed = sig; rows.at(-1)?.scrollIntoView({ block: 'nearest' }) }
  placeCard(s, hi)
}

/** FEAT-403 s8: ONE placement rule for the lesson card. It never covers what it teaches: the ringed controls (`hi`) and the
 *  screen each sits in (the offer panel round Accept, the shop round its rows, the gauge cluster). Tries the default spot,
 *  then slid sideways, then the top of the screen; every spot is fully in view (8 px gutter) and the least-overlap one wins. The skip badge is an obstacle too, and so is every open screen and the status block. Rects are viewport px; a card inside the --ui-zoom layer takes
 *  its translate in zoomed px, so the shift divides by z = rect width / offsetWidth. */
const FILLS = 0.6   // a screen this much of the viewport (the map, the shop at Big) cannot be cleared
const ROWS = '#mission-panel'
const SCREEN = '#mission-panel, #svc-screen, #inv-screen, #dmg-screen, #map-window, #camp-panel, #recovery-card'
let _shift = [0, 0]   // viewport px the card is now moved by (so the next look measures where it WOULD sit)
const _hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
function placeCard (s, hi) {
  const dp = document.getElementById('dialogue-panel')
  if (dp && !s && dp.style.display !== 'block' && (_shift[0] || _shift[1])) { _shift = [0, 0]; dp.style.translate = '' }   // the tutorial's last spot is not the first call's
  if (!dp || dp.style.display !== 'block' || dp.getAnimations().length) return
  const me = dp.getBoundingClientRect()
  if (!me.width) return
  const z = me.width / dp.offsetWidth
  const home = { left: me.left - _shift[0], right: me.right - _shift[0], top: me.top - _shift[1], bottom: me.bottom - _shift[1] }
  const rings = s?.hi ? [...hi] : []
  const fills = e => { const r = e.getBoundingClientRect(); return r.width * r.height >= FILLS * innerWidth * innerHeight }
  // Obstacles: what the card teaches, and what is drawn over a card (the skip badge). The offer panel's rows (title, pays, accept) are
  // read as a whole, so they count even when the panel fills the view.
  const parts = e => e.matches(ROWS) && fills(e) ? [...e.children] : [e]
  const teach = [...new Set([...rings, ...rings.map(e => e.closest(SCREEN))].filter(Boolean))]
    .filter(e => e.checkVisibility() && (rings.includes(e) || !fills(e) || e.matches(ROWS))).flatMap(e => rings.includes(e) ? [e] : parts(e))
    .map(e => e.getBoundingClientRect())
  // FEAT-400: nor any open screen it is not about (the camp card), nor the status block at the top right.
  const open = [...document.querySelectorAll(SCREEN)].filter(e => e.checkVisibility() && !fills(e)).map(e => e.getBoundingClientRect())
  // In free play the job box, the gauges and the place's prompt too: a call is read at the wheel, and on a narrow screen the default spot lies over them.
  const prot = teach.concat(open, ['skip-hint', 'hint-toast', 'run-hud', ...(s ? [] : ['jb-panel', 'cluster', 'poi-prompt'])].map(id => document.getElementById(id)).filter(e => e?.checkVisibility() && getComputedStyle(e).opacity > 0.1).map(e => e.getBoundingClientRect()))
  const g = 8, gap = 12, w = home.right - home.left, h = home.bottom - home.top   // g: gutter to the viewport edge, gap: to anything it must not cover
  const clamp = ([dx, dy]) => [Math.min(Math.max(dx, g - home.left), innerWidth - g - w - home.left), Math.min(Math.max(dy, g - home.top), innerHeight - g - h - home.top)]
  const cost = ([dx, dy]) => prot.reduce((n, p) => n + Math.max(0, Math.min(home.right + dx, p.right + gap) - Math.max(home.left + dx, p.left - gap)) * Math.max(0, Math.min(home.bottom + dy, p.bottom + gap) - Math.max(home.top + dy, p.top - gap)), 0)
  // Every candidate lies fully in view; the least-overlap one wins, the earlier on a tie (the default spot first). The top
  // spot also comes slid clear of the skip badge (centred at the top) and under it.
  let to = [[0, 0]]
  if (prot.length) {   // free play: a card already clear stays put (a prompt that comes and goes on the way past a place must not make it hop)
    if (!s && _shift.every((v, i) => v === clamp(_shift)[i]) && !cost(_shift)) return
    const by = teach.length ? teach : open.length ? open : prot
    const L = Math.min(...by.map(p => p.left)), R = Math.max(...by.map(p => p.right)), B = document.getElementById('skip-hint')?.getBoundingClientRect()
    to = [[0, 0], [L - gap - home.right, 0], [R + gap - home.left, 0], [0, g - home.top]]
    const H = document.getElementById('run-hud')?.getBoundingClientRect()
    if (H?.width) to.push([H.left - gap - home.right, g - home.top])   // the top, left of the status block
    if (B?.width) to.push([0, B.bottom + gap - home.top], [B.left - gap - home.right, g - home.top], [B.right + gap - home.left, g - home.top])
  }
  to = to.map(clamp).reduce((best, c) => cost(c) < cost(best) ? c : best)
  if (to[0] === _shift[0] && to[1] === _shift[1]) return
  _shift = to
  dp.style.translate = to[0] || to[1] ? `${to[0] / z}px ${to[1] / z}px` : ''
}

/** Install once. `getStep()` → null (no tutorial: nothing locked) or the step ({ allow?, hi? }). `onRefuse(action)`: a locked action
 *  was tried, by its key or its icon (FEAT-424: mom answers an abandon; DEC-443's "nothing should happen" stands for the rest). */
export function initTutGate (getStep, onRefuse = () => {}) {
  stepOf = getStep
  window.addEventListener('keydown', (e) => {
    const s = stepOf()
    if (!s) return
    const act = KEY_ACT[e.key.toLowerCase()]
    if (!act || allows(act, s) || typing(e.target) || cardOwnsKeys()) return
    e.preventDefault(); e.stopImmediatePropagation()
    if (!e.repeat) onRefuse(act)
  }, true)
  window.addEventListener('click', (e) => {
    const s = stepOf()
    if (!s) return
    const el = e.target.closest?.(LOCKABLE)
    if (!el || allowsEl(el, s)) return
    e.preventDefault(); e.stopImmediatePropagation()
    if (ICON_ACT[el.id]) onRefuse(ICON_ACT[el.id])
  }, true)
  setInterval(paintGate, 100)   // ponytail: a poll, like menu-nav's; a card that re-renders its rows is re-marked within 100 ms
}
