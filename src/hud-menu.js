/**
 * The controller's icon menu (owner, 2026-10-21): hold B (RB in the Ventura Highway pad layout, DEC-431 — gamepad.js
 * drives it either way) and the action symbols (index.html #hud-icons, the side column left of the Roamer job panel, DEC-568) widen into a
 * list. D-pad ↑/↓ walks it, releasing B opens the highlighted row, and a quick tap opens the pre-selected
 * one. DEC-570: in the Roamer HUD the top row is "Close menu" (#close-icon, the "hold B" row at rest) and the pre-selection:
 * releasing B on it closes with no action. DEC-573: with any window open (main.js _topWindowClose) the row reads "Back" and its pick closes the topmost window, so a B tap always backs out. gamepad.js drives it through pad.hudMenu (open / move / select / cancel). The keyboard never
 * walks it too since DEC-570 (main.js: B held opens, ↑/↓ move, B released picks; the mouse's hover opens the same words as body.hud-list); Tab / V / Z / X / J / N stay direct.
 *
 * It owns no actions. Every row is a .hud-icon whose click handler already does its job, so selecting is a click().
 * FEAT-342 (DEC-553, DEC-556, DEC-557): the list reads Job details (while a job is in hand), Inventory, Truck, Recovery, Make
 * camp, and the job's "abandon job" button LAST. Only what can be used now is walked: the park zone's rows stay on the list,
 * dimmed with "park first", while it is locked (unparked, or the brake belongs to a POI), but the cursor skips them. The list
 * STOPS at its ends (DEC-560: no wrap). Nothing usable → no menu, the PARK stencil pulses instead (Roamer: the list opens on Close menu alone and the stencil pulses too). The pre-selection is always
 * the top row (owner, 2026-10-22; was recovery, then camp, then the last pick).
 *
 * FEAT-125 pad audit (2026-11-06) [DEFAULT]: the job in hand's "abandon job" button (main.js #job-cancel — a mouse-only
 * control until then, and the only way to clear an expired job) is the menu's LAST entry while it can act (parked). It is never
 * the pre-selection, even alone, so no B tap can arm it: the D-pad has to walk to it. Its own two-press confirm stands; DEC-574: the
 * confirm is never B. Armed, the pad's A (gamepad.js) or the keyboard's J / Enter confirms, and a B press cancels the arm.
 */

import { pad } from './gamepad.js'
import { hintPark } from './park-badge.js'

let sel = null   // the highlighted icon

/** The job's abandon button when it can act, else null. */
const abandon = () => { const b = document.getElementById('job-cancel'); return b && b.style.display !== 'none' && !b.classList.contains('unparked') ? b : null }   // hidden by CSS but for the open list, so not offsetParent

/** The column's usable icons, top to bottom as drawn (CSS `order` puts inventory first), then the abandon button. */
const usable = () => [...document.querySelectorAll('#hud-icons .hud-icon')]
  .filter(el => el.offsetParent !== null && (!el.closest('#park-zone.locked') || el.matches('#inv-icon.ready')) &&   // FEAT-350: Inventory opens moving
     (el.id !== 'close-icon' || document.body.classList.contains('roamer')))
  .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
  .concat(abandon() ?? [])
/** DEC-443 (FEAT-305): the menu walks every usable icon, in the tutorial too; one its lesson locks is refused when picked
 *  (the click, src/tut-gate.js), so a wrong pick does nothing. */
const items = usable

function mark (el) {
  sel?.classList.remove('menu-sel')
  sel = el
  el?.classList.add('menu-sel')   // no pick (abandon alone, not yet walked to): nothing lit
}

function close () {
  mark(null)
  document.body.classList.remove('hud-menu-on')
}

pad.hudMenu = {
  open () {
    document.body.classList.add('hud-menu-on')   // first: the list's rows (job details, abandon) show only while it is open
    const list = items()
    if (!list.length) { close(); hintPark(); return }
    if (!list.some(el => el.id !== 'close-icon')) hintPark()   // DEC-570: only Close menu is walkable (Roamer): the list still opens, and the PARK stencil pulses
    // Never the abandon button: the D-pad walks to it. DEC-574: a B press while it is ARMED cancels the arm (B never confirms;
    // the pad's A and the keyboard's J / Enter do).
    const ab = abandon()
    ab?.dispatchEvent(new Event('disarm'))
    mark(list.find(el => el !== ab) ?? null)   // DEC-570: the top row, Close menu, in the Roamer HUD
  },
  move (d) {
    const list = items(), i = list.indexOf(sel)
    if (i >= 0) mark(list[Math.min(list.length - 1, Math.max(0, i + d))])   // stops at the ends
    else if (list.length) mark(list[0])   // the pick dropped out under the hold (the zone locked)
  },
  select () {
    const el = sel
    close()
    if (el && items().includes(el)) el.click()   // not if it locked under the hold
  },
  cancel: close,
}
