// src/job-card.js — the job offer / result card's HTML, as strings: the offer card's band and body, the result card's
// rows, the expired / abandoned cards, the ACCEPTED stamp and the reveal that runs on the rows (QUAL-38 step 2).
//
// Moved out of main.js unchanged. Reads only imports and its arguments, never main.js state, so the pure-node gate
// test/job-card.mjs can build a card. `_payRows` (reads the run's economySystem) and `_runEndWhy` (the damage model and
// recovery state) stay in main.js, which still owns the DOM wiring that calls these.

import { FAMILY_COLOR, FAMILY_LABEL, EMPTY_DIAMOND_COLOR } from '../data/map-icons.js'
import { formatMoney } from './economy.js'
import { formatDue } from './offer-board.js'
import { playSample } from './sample-audio.js'
import { playStinger, playClack } from './result-audio.js'
import { formatTime } from './par.js'
import { RANK_COLOR } from './ui-colors.js'
import { runParts } from './parts.js'
import { PARTS } from '../data/parts.js'
import { portraitUrl } from './portraits.js'
import { jalopyStart } from './jalopy.js'

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
/** GAME-05: the one innerHTML escaper (also safe inside a `data-key="…"` attribute). */
export const _esc = (t) => String(t).replace(/[&<>"]/g, c => ESC[c])
/** FEAT-274: the job type's map diamond (family color, its letters inside), set on the job card's band (FEAT-342, DEC-421). */
export function _familyDiamond (family, badge) {
  return `<svg class="mp-diamond" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 1L39 20L20 39L1 20Z" fill="${FAMILY_COLOR[family] ?? EMPTY_DIAMOND_COLOR}" stroke="rgba(0,0,0,0.85)" stroke-width="1.5"/>`
    + (badge ? `<text x="20" y="21" text-anchor="middle" dominant-baseline="middle">${badge}</text>` : '') + '</svg>'
}
/** FEAT-342 (DEC-554): the job card's band, "JOB OFFER" and the job type with its diamond. */
export const _jobBand = (family, badge) => `<span class="jc-t">JOB OFFER</span><span class="jc-type">${_familyDiamond(family, badge)}${family === 'papers' ? 'PAPER ROUTE' : FAMILY_LABEL[family] ?? family.toUpperCase()}</span>`
/** An item with more to say: a dotted underline, a small + box, its detail opening on hover or a controller's rest (menu-nav.js). */
export const _expand = (html, detail, glyph = '+') => detail ? `<span class="jc-x" data-expand>${html}<i class="jc-plus" aria-hidden="true">${glyph}</i><span class="jc-detail">${_esc(detail)}</span></span>` : html
/** A row's value breaks between its facts, never inside one: a pay range and "1/2 at 14+" stay whole. */
const _whole = (t) => t.replace(/ – |1\/2 at /g, m => m.replaceAll(' ', '\u00a0')).replace(/[–−]/g, '$&\u2060')   // a line may still break after a dash: the word joiner holds it
/** DEC-872: what moves a pay row, right of its range: "− damage" on a fragile job. */
export const _moves = (r) => (r.moves ?? []).map(t => ` <i class="jc-mv${t[0] === '−' ? ' jc-fx-bad' : ''}">${_esc(t)}</i>`).join('')
/** FEAT-342 (DEC-554): the job card's body from OfferBoard.card() — giver sentence, the table, the modifier(s), then the card's own notes. */
export function _jobCardHtml (card, notes = '') {
  const mods = (card.traits ?? []).map(t => _expand(`<b class="jc-mod-name">${_esc(t.split(':')[0].toUpperCase())}</b>`, t, '?'))   // FEAT-405 (row 4): a modifier tag wears '?' and a dotted underline — the hover is invited, not hidden
  if (card.deedChip) mods.push(`<b class="jc-chip">${_esc(card.deedChip)}</b>`)   // DEC-822: the deed's exception, all the card says about it
  return (card.portrait ? `<img class="dlg-icon jc-face" alt="" src="${portraitUrl(card.portrait.name, card.portrait.sex)}">` : '')
    + (card.flavor != null ? `<div class="jc-flavor">&ldquo;${_esc(card.flavor)}&rdquo;</div>` : '')
    + `<div class="jc-sentence">${card.sentence.map(r => r.b ? `<b>${_esc(r.t)}</b>` : _esc(r.t)).join('')}</div>`
    + `<div class="jc-table">${card.rows.map(r => `<div class="jc-row${r.lead ? ' jc-lead' : ''}"><span class="jc-l">${_esc(r.label)}</span>`
      + `<span class="jc-v">${_expand(_esc(_whole(r.value)), r.detail)}${_moves(r)}${(r.effects ?? []).map(t => `<i class="jc-fx${t[0] === '−' ? ' jc-fx-bad' : ''}">${_esc(t)}</i>`).join('')}</span></div>`).join('')}</div>`
    + notes
    + (mods.length ? `<div class="jc-mod"><span class="jc-l">Modifier</span> ${mods.join(' ')}</div>` : '')
}

/** FEAT-342 (DEC-554), FEAT-424 (DEC-851): the ACCEPTED rubber stamp, inked for a moment on the JOB CARD at the bottom left. It is
 *  a child of that card, so it can never stand on screen without it: accepted on the open map or in a shop, it waits (index.html:
 *  not drawn, so its animation has not begun) and is inked when the card shows. */
export function _stampAccepted () {
  const el = document.getElementById('accept-stamp')
  if (!el) return
  el.classList.remove('on'); void el.offsetWidth   // restart the animation if a second accept follows at once
  el.classList.add('on')
  el.onanimationend = () => el.classList.remove('on')
}

/** FEAT-103: a requisition line's result rows — the load, then whether the camp counted it. PLACEHOLDER words. */
export function _lineRows (r) {
  const L = r.line
  return (r.loaded ? `<br><span class="mp-dim">Firewood delivered</span> <span class="mp-pay">${r.aboard} / ${r.loaded}</span>` : '')
    + (r.targets != null ? `<br><span class="mp-dim">Smashed</span> <span class="mp-pay">${r.smashed} / ${r.targets}</span>` : '')
    + (L.delivered ? `<br><span class="mp-deed">Requisition ${L.done} / ${L.of}</span>`
      + (L.supply ? `<br><span class="mp-dim">The camp sends back</span> <span class="mp-pay">${L.supply}</span>` : '')   // PLACEHOLDER words
      : `<br><span class="mp-bad">not counted &mdash; back on the list</span> <span class="mp-dim">(needed ${L.need})</span>`)
}

/** The result card's sum, under its money lines: what the job put in the wallet (settle's `payout`). Counts up with the tip. */
export const _totalLine = (total) => `<br><b>Total</b> <span class="mp-pay mp-total" data-countup="${total}">$${formatMoney(total)}</span>`

/**
 * N-04: run the result card's reveal on the rows _payRows just wrote: each `data-countup` amount counts
 * up over 0.5–1.4 s by its size once its row has landed (an ease-out, so the last cents settle), and each `data-tally`
 * flips from the old total to the new half a second after its row. Idempotent per render — a re-render
 * writes fresh rows and the stale timers find theirs disconnected.
 */
const COUNTUP_FULL = 20   // $ — a tip this big counts up for the longest (1.4 s) [DEFAULT]: day 1's S tip is $5
export function _revealResult (body, letter = null) {
  const t0 = performance.now()
  const delayOf = (el) => (parseFloat(el.closest('.mp-reveal')?.style.animationDelay) || 0) * 1000
  // FEAT-120 / FEAT-131 P1: a coin as each money row that paid lands, then the grade's stinger a beat
  // after the last row — the grade is heard, never printed.
  const rows = [...body.querySelectorAll('.mp-reveal')]
  for (const el of rows) {
    const pay = el.querySelector('.mp-pay:not(.mp-bad, .mp-total)')   // money only: counts and conditions share the class; the total is no payment of its own
    const amt = pay && (pay.dataset.countup != null || pay.textContent.includes('$'))
      ? parseFloat(pay.dataset.countup ?? pay.textContent.replace(/[^0-9.]/g, '')) : 0
    if (amt > 0) setTimeout(() => { if (el.isConnected) playSample('money/paid') }, delayOf(el))
    // …and the missed line nudges once just after: "no deed", an item missed, a load that never arrived (not a cost)
    const miss = el.querySelector('.mp-bad:not(.mp-pay), [data-miss]')
    if (miss) {
      miss.style.animationDelay = `${delayOf(el) + 350}ms`
      miss.classList.add('mp-nudge')
    }
  }
  // P2: a full deed warms the box's border as its row lands — re-armed on every reveal (the box outlives it)
  const box = body.closest('#mission-panel, #paper-panel'), full = body.querySelector('[data-full]')
  box?.classList.remove('mp-warm')
  if (box && full) setTimeout(() => { if (full.isConnected) box.classList.add('mp-warm') }, delayOf(full))
  if (rows.length && letter) setTimeout(() => { if (body.isConnected) playStinger(letter) }, delayOf(rows.at(-1)) + 450)
  for (const el of body.querySelectorAll('[data-countup]')) {
    const target = parseFloat(el.dataset.countup), delay = delayOf(el)
    // P2: a bigger tip takes visibly longer — 0.5 s, up to 1.4 s at COUNTUP_FULL and over
    const dur = 500 + 900 * Math.min(1, target / COUNTUP_FULL)
    el.textContent = '$0.00'
    const tick = (t) => {
      if (!el.isConnected) return
      const k = Math.min(1, Math.max(0, (t - t0 - delay) / dur))
      el.textContent = `$${formatMoney(target * (1 - Math.pow(1 - k, 3)))}`
      if (k < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  for (const el of body.querySelectorAll('[data-tally]')) {
    setTimeout(() => {
      if (!el.isConnected) return
      if (el.textContent !== `· ${el.dataset.tally}`) playClack()   // a tally that moved; "no deed" stays put
      el.textContent = `· ${el.dataset.tally}`
      el.classList.add('mp-tick')
    }, delayOf(el) + 500)
  }
}

/**
 * FEAT-113: the result card of a job signed off past its deadline (POI job and paper route alike). DEC-403: a demolition
 * job (`site` = { smashed, of }) keeps the shares its hits paid (`kept`), and gets no tip.
 */
export function _expiredCard (dueH, site = null, kept = 0, cleanupH = 0) {
  // BUG-335: taking a strapped load off costs clock time (CLEANUP_H); the card says so instead of the clock just jumping.
  const clean = cleanupH > 0 ? `<br><span class="mp-dim">${cleanupH} h to unstrap the load</span>` : ''
  if (!site) return `<span class="mp-big">Expired</span><br><span class="mp-dim">was due ${formatDue(dueH)} &mdash; no pay</span>` + clean
  return `<span class="mp-big">Expired</span><br><span class="mp-dim">was due ${formatDue(dueH)} &mdash; no tip</span>` + clean
    + `<br><span class="mp-dim">Smashed</span> <span class="mp-pay">${site.smashed} / ${site.of}</span>`
    + `<br><span class="mp-dim">Paid per target</span> <span class="mp-pay${kept > 0 ? '' : ' mp-bad'}">$${formatMoney(kept)}</span>`
    + ` <span class="mp-dim">yours to keep</span>`
}
/**
 * The abandoned job's card (owner, 2026-10-15): the word, the time, what became of the cargo, and $0.
 * `cargo` is _abandonCargo's read; `extra` is any mission-specific line (the paper route's count).
 */
export function _abandonedCard (r, extra = '') {
  const dim = (t) => `<br><span class="mp-dim">${t}</span>`
  const c = r.cargo
  const cargo = !c ? ''
    : c.kind === 'haul' ? (c.aboard > 0
      ? dim(`Firewood remaining</span> <span class="mp-pay">${c.aboard} / ${c.loaded}`)
      : '<br><span class="mp-bad">Firewood all lost</span>')
    : c.kind === 'fragile' ? (c.health > 0
      ? dim(`Cargo condition</span> <span class="mp-pay">${Math.round(c.health * 100)}%`)
      : '')   // the heading says it (FEAT-405)
    : dim('Cargo remaining</span> <span class="mp-pay">1 / 1')
  // FEAT-114 §5b: the stock was bought at accept and is not refunded.
  const bought = c?.bought > 0 ? `<br><span class="mp-dim">Stock bought</span> <span class="mp-pay mp-bad">&minus;$${formatMoney(c.bought)}</span>` : ''
  const lost = c?.kind === 'fragile' && !(c.health > 0)   // FEAT-405: the word says what happened to the load
  return `<span class="mp-big mp-bad">${lost ? 'Cargo destroyed' : 'Abandoned'}</span>`
    + ` &nbsp;<span class="mp-dim">·</span>&nbsp; <span class="mp-big">${formatTime(r.elapsed)}</span>`
    + extra + cargo + bought
    // DEC-403: a demolition job's hits already paid their shares (r.payout), and they stay paid.
    + (r.payout > 0 ? `<br><span class="mp-dim">Paid per target</span> <span class="mp-pay">$${formatMoney(r.payout)}</span> <span class="mp-dim">yours to keep</span>`
      : `<br><span class="mp-dim">Pay</span> <span class="mp-pay mp-bad">$${formatMoney(0)}</span>`)
}

/** The truck's upgrades — the five most valuable parts fitted this run, or "stock" (owner, 2026-10-31). */
export function _upgradeRows (row) {
  const n = {}
  for (const [socket, id] of Object.entries(runParts.fitted)) if (PARTS[id] && id !== jalopyStart(socket) && PARTS[id].price > 0 && PARTS[id].family !== 'old') n[id] = (n[id] || 0) + 1   // a $0 "none" part is a removal, an old part counts as stock (owner, 2026-10-31)
  const ups = Object.keys(n).sort((a, b) => PARTS[b].price - PARTS[a].price).slice(0, 5)
  if (!ups.length) return row('truck', 'stock', true)
  return ups.map((id, i) => row(i ? '' : 'truck', PARTS[id].name + (n[id] > 1 ? ` ×${n[id]}` : ''), !i)).join('')
}

/** FEAT-400 (finding 8): the person at the door, over a result card's figures: `d` = { who, sex, text } (src/story-beats.js doorLine), or
 *  null. Nobody named (a roadside drop): the words alone. */
export const _doorRow = (d) => !d ? '' : `<div class="jc-door">${d.who ? `<img class="dlg-icon" alt="" src="${portraitUrl(d.who, d.sex)}">` : ''}`
  + `<div><div class="jc-flavor">&ldquo;${_esc(d.text)}&rdquo;</div>${d.who ? `<b>${_esc(d.who)}</b>` : ''}</div></div>`

/** FEAT-405 (DEC-768): the rank as the scroller's own coloured cell, ahead of the time on a result card. */
export const _rankChip = (letter) => RANK_COLOR[letter] ? `<span class="mp-big mp-rank" style="background:${RANK_COLOR[letter]}">${letter}</span> &nbsp;` : ''
