// src/menu-nav.js — keyboard + pad navigation of the menus (FEAT-41 / FEAT-125).
//
// ONE code path for both devices: the arrows move a highlight over the visible items of whichever
// menu or card owns the screen — SPATIALLY, to the nearest item that way, so a row of buttons and
// the inventory grid work like a list does (FEAT-133); off the end, ↑/↓ wrap round the list. ←/→
// cycle a ◂ value ▸ selector (or step a range slider) when the highlighted item is one. Enter activates. The pad reaches
// it through gamepad.js's menu key map (D-pad / left stick → arrows, A → Enter, B → Escape), so there
// is no pad-specific menu code at all. Escape is never consumed here: the menus' own Esc handling
// (back / resume / cancel) is the same for both devices already.
//
// The highlight is a class (.nav-focus, drawn like hover), NOT DOM focus: the menu buttons refuse
// focus on purpose, because a focused button turns Space — the brake — into a click. Inputs are the
// exception: highlighting one focuses it so it takes typing.
//
// The menus that count: the run's end (FEAT-146), the pause menu (or the settings page inside it),
// the story refusal dialog, and the main-menu page on the stage. A menu holds the truck (gamepad.js
// zeroes the pedals) — except the pause menu (FEAT-319, DEC-477): there the stick and triggers still drive.
//
// FEAT-133: the in-game CARDS are navigated the same way — the offer / result cards, the paper
// route, the scenario finish, camp, the fuel recovery card, and the inventory and damage screens.
// A card does NOT hold the truck: the pad keeps driving, and only its A / X / B / D-pad change role
// (gamepad.js CARD_KEYS). A dialogue card on top owns every key ("press any key"), so no card
// counts while one is showing — unless it waits for an action (DEC-359): that one owns no key.

import { pad, PAD_PARAMS } from './gamepad.js'
import { allowsEl } from './tut-gate.js'

const $ = (id) => document.getElementById(id)

/** The element holding the live menu's items, or null when no menu owns the screen. */
function menuContainer () {
  const re = $('run-end')   // FEAT-146: a Story card, but nothing behind it is in play — it holds the truck like a menu
  if (re?.style.display === 'block') return re
  const tc = $('towel-card')   // FEAT-146: the towel's confirm card stands in for the pause menu
  if (tc?.style.display === 'flex') return tc
  const tu = $('tut-card')   // FEAT-184: the intro's card (play / skip) holds the truck like a menu
  if (tu?.style.display === 'flex') return tu
  const pm = $('pause-menu')
  if (pm?.style.display === 'flex') return pm.classList.contains('settings') ? $('mm-settings-panel') : pm
  const ss = $('story-seed-modal')
  if (ss?.style.display === 'flex') return ss
  const mm = $('main-menu')
  if (mm && mm.style.display !== 'none' && document.body.classList.contains('stage-on')) {
    for (const page of ['setup', 'settings']) if (mm.classList.contains(page)) return $(`mm-${page}-panel`)
    return $('mm-root')
  }
  return null
}

/** FEAT-133: the live in-game card, or null. Screens first: the camp card opens the inventory over itself. */
function cardContainer () {
  const dp = $('dialogue-panel')   // DEC-359: a card that waits for an action owns no key, so the card under it stays live
  if (dp?.style.display === 'block' && !dp.classList.contains('dlg-waits')) return null
  for (const id of ['inv-screen', 'dmg-screen', 'svc-screen']) { const el = $(id); if (el?.classList.contains('open')) return el }
  for (const id of ['camp-panel', 'mission-panel', 'paper-panel', 'scenario-panel', 'recovery-card']) {
    const el = $(id)
    if (el?.style.display === 'block') return el
  }
  return null
}

// The inventory's slots are divs; BUG-109: so are the damage screen's list rows, and its pictogram parts are SVG.
const ITEMS = 'button, input, .jc-x[data-expand], .inv-slot[data-slot], .inv-slot[data-packslot], .inv-slot[data-ground], #dmg-screen .ds-part[data-track], #dmg-screen .ds-row[data-track]'
/** The items the arrows can land on: every one showing. DEC-443 (owner, 2026-11-19): a tutorial lesson never fences the
 *  highlight; what it locks (src/tut-gate.js) is refused when PRESSED — the click is caught there — so a wrong one does nothing. */
const live = (c) => [...c.querySelectorAll(c.classList.contains('picking') ? PICK_ITEMS : ITEMS)].filter(el => el.offsetParent !== null && el.checkVisibility({ visibilityProperty: true }))   // BUG-296: a visibility:hidden row keeps its line but is not a stop
/** FEAT-336 (owner, 2026-11-28): while a roadside job picks its tire, the arrows reach ONLY the picker column (the four
 *  corners, the loose tires, the confirm), never the pictogram's other parts or the card's close. B still backs out. */
const PICK_ITEMS = '.ds-pick button:not(:disabled)'

let cur = null   // the highlighted item
// FEAT-133: where it was, so a card that re-renders its innerHTML (the inventory, on every change)
// keeps the highlight's place instead of starting over: the old node is DETACHED, not hidden.
let curIdx = -1, curBox = null
/** FEAT-342 (DEC-554): an expandable item (data-expand) opens its detail once the cursor has rested on it (.nav-rest). */
let restTimer = 0
const REST_MS = 500

/** The nearest ancestor of `el` that really scrolls (taller inside than showing, overflow-y not visible), or null. */
function scrollParent (el) {
  for (let b = el?.parentElement; b; b = b.parentElement) {
    if (b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY)) return b
  }
  return null
}

/** BUG-312: bring the highlighted item into view with ONE row of lookahead on the side it moves toward, and the
 *  list's own top / bottom edge when it is the first / last item (so the header above the first row shows again). */
function scrollToItem (el) {
  const box = scrollParent(el)
  if (!box) return el.scrollIntoView?.({ block: 'nearest' })
  const items = live(box)
  const i = items.indexOf(el)
  if (i === 0) return void (box.scrollTop = 0)
  if (i === items.length - 1) return void (box.scrollTop = box.scrollHeight)
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect(), pad = r.height, cs = getComputedStyle(box)
  const top = b.top + (parseFloat(cs.scrollPaddingTop) || 0), bottom = b.bottom - (parseFloat(cs.scrollPaddingBottom) || 0)   // a band or a button row that stays put over the list
  if (r.top - pad < top) box.scrollTop -= top - (r.top - pad)
  else if (r.bottom + pad > bottom) box.scrollTop += r.bottom + pad - bottom
}

/** Move the highlight. `focus` (keys) also hands typing to an input; the mouse only moves the class. `scroll`: bring it into view. */
function highlight (el, focus = true, scroll = focus) {
  cur?.classList.remove('nav-focus', 'nav-rest')
  clearTimeout(restTimer)
  if (focus && cur?.tagName === 'INPUT' && cur !== el) cur.blur()
  cur = el
  if (!el) return
  el.classList.add('nav-focus')
  if (el.hasAttribute('data-expand')) restTimer = setTimeout(() => el.classList.add('nav-rest'), REST_MS)
  if (focus && el.tagName === 'INPUT') el.focus()
  if (scroll) scrollToItem(el)
  // BUG-109: a screen that answers HOVER (the damage screen's part info card) gets the hover the
  // mouse would give it, at the item's center — one code path, so the pad needs no screen of its own.
  if (focus) {
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }))
  }
}

/** Click an item. An SVG element (the damage screen's parts) has no click(); send it the event. */
const press = (el) => typeof el.click === 'function' ? el.click() : el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

/** BUG-109: the card's tab buttons (the service shop's), or none. */
const tabsOf = (c) => c ? [...c.querySelectorAll('[data-act="tab"]')].filter(el => el.offsetParent !== null) : []

/** Drop a highlight left on an item that is no longer showing (its page closed). FEAT-336: an SVG shape (the damage screen's
 *  drawing) has no offsetParent at all, so it never read as gone and the screen reopened wherever the cursor was last left. */
function sync () {
  if (cur && cur.isConnected && (cur.ownerSVGElement ? !cur.checkVisibility() : cur.offsetParent === null)) highlight(null)
}

/** The nearest item from `from` in direction (dx, dy) ACROSS THE SCREEN (FEAT-424, owner: "the menu selection should always just
 *  go in the direction across the screen that you point the stick"); null if none. Read off the on-screen rectangles, never the
 *  page's order: how far that way, plus twice the clear gap to one side of the way (0 while the two still overlap), plus a
 *  little of the centers' offset to settle a tie.
 *  FEAT-327 (owner 2026-11-23: camp's two button rows, left / right "jumps down sometimes"): a sideways step stays IN THE ROW while the
 *  row has more that way. A row is the items whose vertical span holds the highlight's center line or the other way round.
 *  Off the row's end it crosses to another column, but never drops to a row stacked under or over its own. Up / down always leave
 *  the row. A drawing's shapes (SVG: the damage screen's pictogram) are laid out freely, not in rows. */
export function nearest (items, from, dx, dy) {
  const box = (el) => { const q = el.getBoundingClientRect(); return { el, x0: q.x, x1: q.x + q.width, y0: q.y, y1: q.y + q.height, cx: q.x + q.width / 2, cy: q.y + q.height / 2 } }
  const inRow = (a, b) => !a.el.ownerSVGElement && !b.el.ownerSVGElement && ((b.y0 <= a.cy && a.cy <= b.y1) || (a.y0 <= b.cy && b.cy <= a.y1))
  const r = box(from), all = items.filter(el => el !== from).map(box), mates = all.filter(q => inRow(r, q))
  const cost = (q) => {
    const ox = q.cx - r.cx, oy = q.cy - r.cy, along = ox * dx + oy * dy
    const gap = dx ? Math.max(0, q.y0 - r.y1, r.y0 - q.y1) : Math.max(0, q.x0 - r.x1, r.x0 - q.x1)
    return along <= 1 ? Infinity : along + 2 * gap + 0.25 * Math.abs(dx ? oy : ox)
  }
  const pick = (qs) => { let best = null, d = Infinity; for (const q of qs) { const c = cost(q); if (c < d) { d = c; best = q.el } } return best }
  if (dy) return pick(all.filter(q => !mates.includes(q)))
  const stacked = (q) => [q, ...all.filter(o => inRow(q, o))].some(o => o.x0 < r.x1 && r.x0 < o.x1)
  return pick(mates) ?? pick(mates.length ? all.filter(q => !stacked(q)) : all)
}

function onKey (e) {
  const c = menuContainer() ?? cardContainer()
  if (!c) return
  // BUG-109: typing only into a field SHOWING in this menu. The new-game page's seed field kept DOM focus
  // after the run started, hidden; every later menu then read A / Enter as typing and dropped it — the
  // pad could move the highlight on the give-up card but never press.
  const ae = document.activeElement
  const typing = ae?.tagName === 'INPUT' && ae.type !== 'range' && c.contains(ae) && ae.offsetParent !== null
  if (e.key === 'Escape') { requestAnimationFrame(sync); return }
  // BUG-109: Q / E step a tabbed card's tabs, wrapping like the map's offers — the pad's LB / RB
  // (gamepad.js CARD_TAB_KEYS). Parked at the shop, they have no gear to shift.
  const tabs = typing ? [] : tabsOf(c)
  if ((e.key === 'q' || e.key === 'e') && tabs.length > 1) {
    e.preventDefault(); e.stopPropagation()
    const i = Math.max(0, tabs.findIndex(t => t.classList.contains('on')))
    tabs[(i + (e.key === 'e' ? 1 : -1) + tabs.length) % tabs.length].click()
    requestAnimationFrame(sync)
    return
  }
  // A text field keeps its own ←/→ (caret) and Enter (start).
  if (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter')) return
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const items = live(c)
  if (!items.length) return
  if (!items.includes(cur)) {
    // Re-rendered under the highlight (same card, fresh nodes): resume at its index and act on this
    // press. Otherwise the first press only places the highlight.
    if (cur && !cur.isConnected && curBox === c) highlight(items[Math.min(curIdx, items.length - 1)])
    // FEAT-133: a card's first press lands on its MAIN action (`data-primary`: accept / continue),
    // not on whatever row happens to come first — the calibration form, Larry's route sizes.
    else { highlight(items.includes(document.activeElement) ? document.activeElement : items.find(el => el.hasAttribute('data-primary')) ?? items[0]); curBox = c; curIdx = items.indexOf(cur); return }
  }
  curIdx = items.indexOf(cur)
  if (e.key === 'Enter') {
    press(cur)
    // A card that re-renders on the press (the shop's rows) detached the highlighted node: put the highlight back on
    // the same place, else it vanishes and the next D-pad press has to find it (owner, 2026-11-15).
    if (!cur.isConnected && (menuContainer() ?? cardContainer()) === c) {
      const now = live(c)
      // FEAT-336: a pick that revealed the confirm button puts the highlight on it, so pick + confirm is two presses.
      if (now.length) highlight(c.classList.contains('picking') && now.find(el => el.hasAttribute('data-primary')) || now[Math.min(curIdx, now.length - 1)])
    }
    requestAnimationFrame(sync)
    return
  }
  const sel = e.key === 'ArrowLeft' ? cur.querySelector('.sel-prev') : e.key === 'ArrowRight' ? cur.querySelector('.sel-next') : null
  if (sel) { sel.click(); return }
  // A range slider (the camp card's sleep hours) takes ←/→ itself. Done here, not left to the browser:
  // the pad's D-pad arrives as synthetic key events, which never move a native slider (owner,
  // 2026-10-20: the sleep slider would not budge on a pad).
  if (cur.type === 'range' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    if (!allowsEl(cur)) return   // DEC-443: a slider the lesson locks takes no step (no click passes through the gate here)
    e.key === 'ArrowLeft' ? cur.stepDown() : cur.stepUp()
    cur.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
  // FEAT-196: a card may order its own items along a line (the damage screen's axles) — `navStep(el, dx, dy)`
  // on the container returns the next item, or nothing to fall back to the spatial nearest.
  const next = c.navStep?.(cur, dx, dy) ?? nearest(items, cur, dx, dy)
  if (next) highlight(next)
  else if (dy) highlight(items[(items.indexOf(cur) + dy + items.length) % items.length])
  curIdx = items.indexOf(cur)
}

/** A MENU opens with its highlight already on the first item, so Enter / A acts at once (owner,
 *  2026-10-25: "story mode" took a wake-up press, "new game" four). Menus only — a CARD appears
 *  while driving, and the pad's first A on one must place the highlight, never fire a button.
 *  FEAT-254 (owner, 2026-11-17: a button is always selected, the main menu aside): the cards the player OPENS
 *  parked — camp, inventory, damage, the shop — wake too (WAKE_CARDS), on the card's main action. The cards that
 *  appear while driving (offers, papers, results, the scenario, recovery) keep the first-press-places rule. */
const WAKE_CARDS = ['camp-panel', 'inv-screen', 'dmg-screen', 'svc-screen']
function wakeMenu () {
  const c = menuContainer() ?? (WAKE_CARDS.includes(cardContainer()?.id) ? cardContainer() : null)
  if (!c) return
  const items = live(c)
  if (!items.length || (cur?.isConnected && c.contains(cur))) return
  if (c === menuContainer()) { if (!items.includes(cur)) { highlight(items[0]); curBox = c; curIdx = 0 }; return }
  // A card that re-rendered under the highlight keeps its place; a fresh one starts on its primary button (never a text field: it would take the typing).
  const first = (f) => items.findIndex(f)
  const i = cur && !cur.isConnected && curBox === c ? Math.min(curIdx, items.length - 1)
    : [first(el => el.hasAttribute('data-primary')), first(el => !(el.tagName === 'INPUT' && el.type !== 'range')), 0].find(k => k >= 0)
  // BUG-255: never scroll here. A card that re-renders on a click (the shop's rows) keeps its own scroll (DEC-455), and this
  // re-highlight is of a stale index — scrolling to it threw the list back to the top on every open.
  highlight(items[i], true, false); curBox = c; curIdx = i
}

/** Install once. gamepad.js asks pad.menuActive() each poll to pick its menu key map. */
export function initMenuNav () {
  window.addEventListener('keydown', onKey, true)   // capture: ahead of the game's own key handlers
  // ponytail: a poll, not a hook in every menu opener; 100 ms is under a key repeat. BUG-109: it also drops a
  // highlight whose card has closed — the paper panel's start button IS its result card's continue, so a highlight
  // left on it from the offer came back with the result and A pressed continue instead of shifting.
  setInterval(() => { sync(); wakeMenu() }, 100)
  // The mouse and the highlight agree: pointing at an item moves the highlight to it.
  // BUG: a list that scrolls under a resting pointer (the highlight stepping up the shop's list) makes the browser
  // fire pointerover for whatever slid under it, which snapped the highlight to that — the bottom, by the pointer.
  // Only a pointer that actually MOVED counts: pointerover arrives before its pointermove, so px / py are the old spot.
  let px = NaN, py = NaN
  document.addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY }, true)
  document.addEventListener('pointerover', (e) => {
    if (e.clientX === px && e.clientY === py) return
    if (!pad.mouseLive) return   // FEAT-255: pad mode — a mouse left resting on the UI does not take the highlight
    const c = menuContainer() ?? cardContainer()
    const el = e.target.closest?.(ITEMS)
    if (c && el && c.contains(el)) { highlight(el, false); curBox = c; curIdx = live(c).indexOf(el) }   // its place too: a click that re-renders the card keeps the highlight on what was clicked
  })
  pad.menuActive = () => menuContainer() !== null
  // FEAT-369: the right stick scrolls the panel under the pad's focus (else the open panel's own scroller) — the view only,
  // never the selection. gamepad.js asks for the box only while the stick is off its deadzone.
  pad.scrollBox = () => {
    const c = menuContainer() ?? cardContainer()
    if (!c) return null
    if (cur?.isConnected && c.contains(cur)) { const b = scrollParent(cur); if (b) return b }
    return [c, ...c.querySelectorAll('*')].find(b => b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY)) ?? null
  }
  let lastT = 0
  const scrollFrame = (t) => {
    const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t
    if (pad.scrollY) pad.scrollBox()?.scrollBy(0, pad.scrollY * PAD_PARAMS.scrollRate * dt)
    requestAnimationFrame(scrollFrame)
  }
  requestAnimationFrame(scrollFrame)
  // FEAT-319 (DEC-477): the pause menu, its settings page and the give-up card hold nothing — the truck still drives.
  pad.menuDrives = () => { const c = menuContainer(); return !!c && (c.id === 'towel-card' || !!c.closest('#pause-menu')) }
  pad.cardActive = () => cardContainer() !== null
  // BUG-109: a card with tabs takes the bumpers for them; a RESULT card (data-result, main.js) lets
  // the pad drive through it — shifts, clutch, handbrake — until the D-pad puts its highlight on it.
  pad.cardTabs = () => tabsOf(cardContainer()).length > 1
  pad.cardDrive = () => { const c = cardContainer(); return !!c?.hasAttribute('data-result') && !(cur?.isConnected && c.contains(cur)) }
}
