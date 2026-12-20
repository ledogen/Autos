/**
 * The controller's icon menu (owner, 2026-10-21): hold B (RB in the Ventura Highway pad layout, DEC-431 — gamepad.js
 * drives it either way) and the action symbols (index.html #hud-icons, the side column under the top-right status block, DEC-629) widen into a
 * list. D-pad ↑/↓ walks it, releasing B opens the highlighted row, and a quick tap opens the pre-selected
 * one. DEC-570: in the Roamer HUD the row "Close menu" (#close-icon, the "hold B" row at rest) and the pre-selection:
 * releasing B on it closes with no action. DEC-573: with any window open (main.js _topWindowClose) the row reads "Back" and its pick closes the topmost window, so a B tap always backs out. gamepad.js drives it through pad.hudMenu (open / move / select / cancel). The keyboard never
 * walks it too since DEC-570 (main.js: B held opens, ↑/↓ move, B released picks; the mouse's hover opens the same words as body.hud-list); Tab / V / Z / X / J / N stay direct.
 *
 * It owns no actions. Every row is a .hud-icon whose click handler already does its job, so selecting is a click().
 * FEAT-351 (DEC-579, DEC-581): the Roamer list is two-direction, top to bottom Job details (while a job is in hand), Truck, Inventory,
 * Close menu, Camp, Tow, and the job's "abandon job" button LAST (DEC-557's outcome). The cursor STARTS on Close menu: up is "look at
 * something", down is "do something". Grayed rows (the park zone locked, or abandon unparked) stay on the list, dimmed with "park first",
 * and the cursor STOPS on them so a row is always the same number of presses away; a release on one only pulses the PARK stencil.
 * The list STOPS at its ends (DEC-560: no wrap). Nothing but Close menu can act → the stencil pulses on open.
 *
 * FEAT-125 pad audit (2026-11-06) [DEFAULT]: the job in hand's "abandon job" button (main.js #job-cancel — a mouse-only
 * control until then, and the only way to clear an expired job) is the menu's LAST entry while it can act (parked). It is never
 * the pre-selection, even alone, so no B tap can arm it: the D-pad has to walk to it. Its own two-press confirm stands; DEC-574: the
 * confirm is never B. Armed, the pad's A (gamepad.js) or the keyboard's J / Enter confirms, and a B press cancels the arm.
 */

import { pad } from './gamepad.js'
import { hintPark } from './park-badge.js'

let sel = null   // the highlighted icon

/** The job's abandon button while a job is in hand (parked or not: DEC-581, the cursor stops on it either way), else null. */
const abandon = () => { const b = document.getElementById('job-cancel'); return b && b.style.display !== 'none' ? b : null }   // hidden by CSS but for the open list, so not offsetParent

/** DEC-581: a row that cannot act now (the park zone is locked, or the abandon button is unparked). The cursor STOPS on it; a release there only shows the park hint. */
const greyed = el => el.id === 'job-cancel' ? el.classList.contains('unparked')
  : !!el.closest('#camp-row[style*="none"], #recovery-row[style*="none"]') ||   // DEC-588: main.js hides these where they do not apply; the CSS keeps the row, grayed
    (!!el.closest('#park-zone.locked') && !el.matches('#inv-icon.ready'))
/** The park hint is truthful only when PARKING is what is missing (body.rolling) for a row that needs it; a camp with no site, or a tow where none is offered, shows nothing. */
const needsPark = el => document.body.classList.contains('rolling') && (el.id === 'job-cancel' || !!el.closest('#park-zone')) && !el.closest('#camp-row')   // FEAT-350: Inventory opens moving

/** Every row of the list, top to bottom as drawn (DEC-579 + DEC-806: Headlights on top, then Job details, Truck, Inventory, Close menu, Camp, Tow; index.html `order`),
 *  then the abandon button. Grayed rows are walked too (DEC-581), so a row is always the same number of presses away.
 *  Close menu is a row in a story run's list only (body.story-run; the paper look is the base CSS, DEC-637): outside one
 *  the hint shows with a pad and the cursor starts on the top pick. */
const usable = () => [...document.querySelectorAll('#hud-icons .hud-icon')]
  .filter(el => el.offsetParent !== null && (el.id !== 'close-icon' || document.body.classList.contains('story-run')))
  .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
  .concat(abandon() ?? [])
/** DEC-443 (FEAT-305): the menu walks every usable icon, in the tutorial too; one its lesson locks is refused when picked
 *  (the click, src/tut-gate.js), so a wrong pick does nothing. */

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
    const list = usable()
    if (!list.length) { close(); hintPark(); return }
    if (list.every(el => el.id === 'close-icon' || greyed(el))) hintPark()   // DEC-570: nothing but Close menu can act (Roamer): the list still opens, and the PARK stencil pulses
    // Never the abandon button: the D-pad walks to it. DEC-574: a B press while it is ARMED cancels the arm (B never confirms;
    // the pad's A and the keyboard's J / Enter do).
    const ab = abandon()
    ab?.dispatchEvent(new Event('disarm'))
    mark(list.find(el => el.id === 'close-icon') ?? list.find(el => el !== ab && el.id !== 'lights-icon') ?? null)   // DEC-579: the cursor starts on Close menu, mid-list (the top row in the old HUD, which has none)
  },
  move (d) {
    const list = usable(), i = list.indexOf(sel)
    if (i >= 0) mark(list[Math.min(list.length - 1, Math.max(0, i + d))])   // stops at the ends
    else if (list.length) mark(list[0])   // the pick dropped out under the hold (the zone locked)
  },
  select () {
    const el = sel
    close()
    if (el && greyed(el)) { if (needsPark(el)) hintPark() }   // DEC-581/588: a release on a grayed row does nothing, but shows the park hint when parking is what is missing
    else if (el && usable().includes(el)) el.click()
  },
  cancel: close,
}
