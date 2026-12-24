// src/dialogue-view.js — the dialogue card's DOM: paint, word stream, speaker slide (QUAL-38 step 3).
//
// Moved out of main.js unchanged. It owns the card's private state (_dlg and its timers). What it needs from main.js
// arrives once through initDialogueView: the DialogueSystem, the two screens a card shuts, and setCardHold (main.js
// owns _cardHold, which gates the sim; _renderDialogue clears it when no card is up).

import { cardSlide, soundCue, DLG_WORD_MS } from './dialogue.js'
import { keycap } from './park-badge.js'
import { pad, padRoleName } from './gamepad.js'
import { portraitUrl } from './portraits.js'
import { paintGate } from './tut-gate.js'
import { playBlip } from './result-audio.js'
import { playRing, stopRing, playPhoneShut } from './phone-audio.js'

let dialogueSystem, damageScreen, inventoryScreen, setCardHold
export function initDialogueView (deps) { ({ dialogueSystem, damageScreen, inventoryScreen, setCardHold } = deps) }

/**
 * Paint the dialogue card. Called on every state change rather than per-frame: a card is static
 * until a key advances it, so there is nothing for the frame loop to do here.
 *
 * innerHTML is correct and safe on .dlg-text — cards are authored constants in data/dialogue.js
 * carrying <span class="dlg-key"> glyphs, never player input. See the note there.
 */
// THE WORD STREAM (owner, 2026-11-06, feat120-blip: "word by word text stream in where a keypress skips to the
// whole card filled. blip at the end."). A new card is laid out whole with every word hidden, so it never
// reflows as it fills, then shown a word per DLG_WORD_MS (dialogue.js) on the wall clock — a card that holds the sim still
// streams. The first press fills it (the advance handlers below), the next one turns it; one blip when full.
const _DLG_PAD_KEYS = new Set(['w', 's', 'm', 'v', 'tab', 'space', 'x'])   // FEAT-125: see _renderDialogue; FEAT-184: X (recovery)
const _dlg = { card: null, words: null, n: 0, t0: 0, timer: 0, anims: [], delay: 0 }
// FEAT-288 P8 (DEC-426 Q2): a change of speaker slides, the same speaker's next card cycles in place (dialogue.js cardSlide).
// The card going out is a copy of the panel (.dlg-ghost: no ids, takes no pointer) that leaves to the right (FEAT-305);
// the live panel, ALREADY the new card (so the tutorial gate, menu-nav and every check read the card that is up), comes in
// from the left once the copy is gone. Web Animations on `translate` (composited by the browser; no per-frame JS).
// A press mid-slide lands it at once, filled, and is spent (_dlgFill): no card is ever turned unread, none is lost.
// prefers-reduced-motion (the browser's "avoid motion" accessibility setting): an instant swap.
const DLG_OUT_MS = 150, DLG_IN_MS = 200   // [DEFAULT] short: 350 ms door to door on a change of speaker, 200 ms for a first card
const _dlgOff = (s, el) => `${s < 0 ? 'calc(-100vw - 100%)' : 'calc(100vw + 100%)'} ${el.style.translate.split(' ')[1] ?? '0px'}`   // past the screen's edge from anywhere on it, level with the card's place
/** The way out and the stream's delay; returns the way in, to run once the card is filled and placed: it lands where tut-gate.js placeCard put it (no
 *  end keyframe), instead of over the gauges with a jump to its place a moment later. */
function _dlgSlide (panel, prev, next) {
  for (const a of _dlg.anims) a.finish()   // a slide still running lands first
  const m = cardSlide(prev, next)
  _dlg.anims = []; _dlg.delay = 0
  if (!m.out && !m.in || matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  if (m.out) {
    const g = panel.cloneNode(true)
    for (const n of [g, ...g.querySelectorAll('[id]')]) n.removeAttribute('id')
    g.classList.add('dlg-ghost')
    panel.after(g)
    const a = g.animate([{ translate: _dlgOff(m.out, g) }], { id: 'dlg-out', duration: DLG_OUT_MS, easing: 'cubic-bezier(.5, 0, 1, 1)', fill: 'forwards' })
    a.onfinish = () => g.remove()
    _dlg.anims.push(a)
  }
  if (!m.in) return null
  _dlg.delay = m.out ? DLG_OUT_MS : 0
  return () => {
    paintGate()
    _dlg.anims.push(panel.animate([{ translate: _dlgOff(m.in, panel), offset: 0 }], { id: 'dlg-in', duration: DLG_IN_MS, delay: _dlg.delay, easing: 'cubic-bezier(0, 0, .2, 1)', fill: 'backwards' }))
  }
}
/** Wrap every word of `el` (text nodes, inside .dlg-key spans too) in a hidden span; returns them in order.
 *  FEAT-174: the other input's half of a line (kc-kb / kc-pad) is left whole, so the stream spends no time on
 *  words that are not shown, and a switch mid-card shows that half at once. */
function _hideWords (el) {
  const words = []
  const off = document.body.classList.contains('pad-on') ? 'kc-kb' : 'kc-pad'
  const walk = (node) => {
    for (const c of [...node.childNodes]) {
      if (c.nodeType !== Node.TEXT_NODE) { if (!c.classList?.contains(off)) walk(c); continue }
      const frag = document.createDocumentFragment()
      for (const part of c.textContent.split(/(\s+)/)) {
        if (!part) continue
        if (/^\s+$/.test(part)) { frag.append(part); continue }
        const w = document.createElement('span'); w.textContent = part; w.style.visibility = 'hidden'
        frag.append(w); words.push(w)
      }
      c.replaceWith(frag)
    }
  }
  walk(el)
  return words
}
/** Show the card's first n words; at the last, stop and blip. */
function _dlgShow (n) {
  const d = _dlg
  if (!d.words) return
  for (; d.n < Math.min(n, d.words.length); d.n++) d.words[d.n].style.visibility = ''
  if (d.n < d.words.length) return
  clearInterval(d.timer); d.timer = 0; d.words = null
  playBlip(d.card.speaker)
}
/** The press that lands on a card still filling fills it, and is spent. */
export function _dlgFill () {
  if (_dlg.anims.some(a => a.playState === 'running')) {   // FEAT-288 P8: mid-slide, the press lands the card, whole
    for (const a of _dlg.anims) a.finish()
    _dlg.anims = []; _dlgShow(Infinity); return true
  }
  if (!_dlg.words) return false
  _dlgShow(Infinity)
  return true
}

export function _renderDialogue () {
  const panel = document.getElementById('dialogue-panel')
  if (!panel) return
  const card = dialogueSystem.waiting ? null : dialogueSystem.current()   // FEAT-400: a call under an offer or a result card is off the screen until that closes
  // FEAT-305 (owner: the inventory stayed open under Katie's talk, and B could not shut it): a card that owns every key
  // shuts the screens under it first — nothing can work them while it is up (Katie's talk, after the peanuts; mom's
  // send-off, after breakfast).
  if (card && card !== _dlg.card && !card.until && !card.live) { damageScreen.close(); inventoryScreen.close() }   // this order: a pick's close goes back to the inventory
  const slideIn = card !== _dlg.card ? _dlgSlide(panel, _dlg.card, card) : null   // before the paint: the copy that leaves carries the card that was up
  panel.style.display = card ? 'block' : 'none'
  panel.classList.toggle('dlg-waits', !!(card?.until || card?.live))   // DEC-359: menu-nav.js lets the pad work the card under a waiting one (FEAT-403: or a live one)
  if (card !== _dlg.card && _dlg.card?.hangs) playPhoneShut()   // DEC-835: the caller hangs up as her last card goes
  if (card?.call !== 'ring' && !card?.rings) stopRing()   // FEAT-288 P7: any other card, or none (skip, pause, run end), ends the ringer
  if (!card) { if (!dialogueSystem.active) setCardHold(false); clearInterval(_dlg.timer); Object.assign(_dlg, { card: null, words: null, timer: 0 }); return }
  const sp = document.getElementById('dlg-speaker')
  const tx = document.getElementById('dlg-text')
  if (sp) sp.textContent = card.speaker
  if (tx && card !== _dlg.card) {   // a new card streams in; a repaint of the same one leaves it be
    if (card.call === 'ring' || card.rings) playRing(); else if (card.call === 'click') playPhoneShut()   // FEAT-288 P7
    const cue = soundCue(card.text)   // DEC-354's <click>: a stage direction, not a line (the panel's dlg-cue hides the name)
    panel.classList.toggle('dlg-cue', !!cue)
    document.getElementById('dlg-face').src = portraitUrl(card.speaker, card.sex)   // DEC-832; a cue hides it with the name
    tx.innerHTML = cue ? `<i class="dlg-cue">${cue}</i>` : card.text
    // FEAT-125: a key a card names reads the pad's button while the pad drives — the prompts' keycap(). Only keys the
    // pad has ONE button for: A / D (the stick steers) and F (the stick aims, RB throws) need the card's own pad words,
    // and a grade or a phrase (B, "ten good deeds") is emphasis, never a key. FEAT-305: a key inside a pad half (kc-pad) is
    // already the pad's button — its X (the map's Shopping tab) is not the keyboard's X (recovery, held B).
    for (const k of tx.querySelectorAll('.dlg-key')) if (!k.closest('.kc-pad') && _DLG_PAD_KEYS.has(k.textContent.trim().toLowerCase())) k.innerHTML = keycap(k.textContent.trim())
    for (const k of tx.querySelectorAll('[data-pad]')) k.textContent = padRoleName(k.dataset.pad)   // DEC-431: a pad half's driving button, in the layout
    clearInterval(_dlg.timer)
    Object.assign(_dlg, { card, words: _hideWords(tx), n: 0, t0: performance.now() + _dlg.delay })   // P8: streams as it slides in
    _dlg.timer = setInterval(() => _dlgShow(Math.floor((performance.now() - _dlg.t0) / DLG_WORD_MS) + 1), DLG_WORD_MS / 2)
    _dlgShow(1)
  }
  paintAdvance()
  slideIn?.()
}

/** FEAT-424 (DEC-870; owner: "print the dialogue skip button somewhere on the card"): the count, and the button that turns the
 *  card by the device in use: on the pad A, or B where A is taken (gamepad.js cardButton, pad.cardKey). Also on the HUD poll: a map or a
 *  camp card opened under a live card moves it to B. A card that waits for an action says the action itself. */
let _more = ''
export function paintAdvance () {
  const p = dialogueSystem.progress(), card = dialogueSystem.current()
  const html = !p || !card ? '' : `<span>${p.n} / ${p.of}</span>${card.until ? '' : `<span class="dlg-next">press ${keycap(!card.live ? 'any key' : pad.cardUnder() ? 'Esc' : 'Enter', pad.cardKey())}to ${card.live ? 'skip' : 'continue'}</span>`}`
  if (html !== _more) { _more = html; const mo = document.getElementById('dlg-more'); if (mo) mo.innerHTML = html }
}
