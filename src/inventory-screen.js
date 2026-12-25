/**
 * FEAT-122 — the player's inventory screen, its icon in the park zone, and quick keys 1–4.
 *
 * Owner rulings (2026-10-16) that shape it:
 *   - FEAT-350 (DEC-578, supersedes the parked-only ruling): Tab or a click on the icon opens it moving too, and eating
 *     works moving (no game time). Every other action (tools, drop, pack, equip, pick up) still needs the parking brake and
 *     is grayed moving. `isBlocked` (a POI owns the brake here) keeps it shut. I is the ignition, hence Tab.
 *   - THE PARK ZONE (index.html #park-zone) boxes this icon with the damage icon under the PARK badge.
 *     update() owns its .locked flag (the damage screen's; this icon opts out in index.html and hud-menu.js). Camp stays outside the zone.
 *   - Keys 1–4 use the item bound to that quick slot ANY time, driving included (items.md §1c).
 *   - The truck's slots are drawn as a grid — every slot, empty ones too — each item as its
 *     rendered thumbnail (assets/items/<id>.png; the name stands in until the art exists).
 *   - Backpacks (items.md §2c): hover a pack to see its slots; click it to open it and pack or
 *     unpack. Counts may show (×3); mass and effects never do (SM-INV-10).
 *   - FEAT-200 (owner, 2026-11-12): a camp item can be DRAGGED onto any backpack to pack it (native HTML
 *     drag-and-drop). A pack it won't go into refuses the drop (the no-drop cursor). Select → pack stays: the pad's path.
 *   - A grant that doesn't fit shows here first as the swap prompt.
 *   - A part shows its wear (owner, 2026-10-22): a spare is a tire on a wheel, so both, and whether
 *     it holds air. condLine() — the roadside tire picker (damage-screen.js) shows the same line.
 *   - The clock: runs on the road; held at camp by the frame loop's `_campUi` gate (main.js).
 *
 * Layout follows damage-screen.js (one class, own CSS, own DOM). Reads/writes only the
 * InventorySystem, vehicleState.parked and the DOM.
 */

import { keycap, BACK_BUTTON, placeTip } from './park-badge.js'
import { ITEMS } from '../data/items.js'
import { formatGameDuration } from './offer-board.js'
import { PARTS } from '../data/parts.js'
import { RARITY_COLOR } from './ui-colors.js'

const THUMB = (id) => `assets/items/${ITEMS[id]?.thumb ?? id}.png`

const CSS = `
#inv-screen { display: none; position: fixed; inset: 0; z-index: 95; background: rgba(6,8,10,0.45);
  align-items: center; justify-content: center; font-family: var(--font); color: var(--text); }
#inv-screen.open { display: flex; }
/* FEAT-342 (DEC-567 W6): the Roamer palette: a paper card with an ink border, an olive band for the title, the double rule under it
   (as shadows, the band's own width), bordered square buttons. Its rarity tints (inline) stay. */
#inv-screen .is-card { background: var(--r-paper); border: 2px solid var(--r-ink); border-radius: 0;
  padding: 0 0 14px; width: 320px; color: var(--r-ink); }
#inv-screen .is-head { margin: 0 0 calc(var(--r-dr-gap) + 7px + 14px); padding: 8px 16px; background: var(--r-olive);
  box-shadow: 0 3px 0 var(--r-paper), 0 6px 0 var(--r-ink), 0 calc(6px + var(--r-dr-gap)) 0 var(--r-paper), 0 calc(7px + var(--r-dr-gap)) 0 var(--r-ink); }
#inv-screen .is-title { font-size: 14px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: var(--r-white); }
#inv-screen .is-pending { padding: 7px 9px; margin-bottom: 10px; border-radius: 0;
  border: 2px solid var(--r-ink); background: none; font-size: 12px; line-height: 1.5; }
#inv-screen .is-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.inv-slot { position: relative; aspect-ratio: 1; border-radius: 0; box-sizing: border-box;
  background: none; border: 1px dashed var(--r-dim); }
.inv-slot.full { border: 2px solid var(--r-ink); background: color-mix(in srgb, var(--r-ink) 6%, transparent); cursor: pointer; }
.inv-slot.full:hover { border-color: var(--r-olive); }
.inv-slot.sel { border-color: var(--r-ink); box-shadow: 0 0 0 3px var(--r-olive); }
.inv-slot.worn { border-color: var(--r-mustard); }
.inv-slot.drop { border-color: var(--r-olive); box-shadow: 0 0 0 3px var(--r-olive); }
.inv-slot img { position: absolute; inset: 6%; width: 88%; height: 88%; object-fit: contain; pointer-events: none; }
.inv-slot .sl-name { display: none; position: absolute; inset: 0; align-items: center; justify-content: center;
  text-align: center; font-size: 12px; line-height: 1.2; color: var(--r-ink); padding: 3px; pointer-events: none; }
.inv-slot.noimg .sl-name { display: flex; }
.inv-slot .sl-n { position: absolute; right: 3px; bottom: 1px; font-size: 12px; color: var(--r-ink);
  pointer-events: none; }
.inv-slot :is(.sl-n, .sl-spoil) { -webkit-text-stroke: 3px var(--r-paper); paint-order: stroke; }   /* a paper edge round the ink: legible on any picture */
.inv-slot .keycap { position: absolute; left: -5px; top: -6px; margin: 0; font-size: 12px; }
/* FEAT-310 (DEC-479): food shows the time until its soonest unit spoils, as text along the thumbnail's bottom edge, no bar */
.inv-slot .sl-spoil { position: absolute; left: 0; right: 0; bottom: 1px; text-align: center; font-size: 12px; color: var(--r-ink);
  white-space: nowrap; pointer-events: none; }
.inv-slot .sl-spoil + .sl-n { bottom: 14px; }   /* the count sits above the time, clear of the key badge at the top left */
/* FEAT-230 (DEC-338): a cooler's ice bar at 6 o'clock over the thumbnail, full when fresh, empty when gone */
.inv-slot .sl-fresh { position: absolute; left: 30%; width: 40%; bottom: 4px; height: 5px; box-sizing: border-box;
  border: 1px solid var(--r-ink); border-radius: 2px; background: var(--r-paper); pointer-events: none; }
.inv-slot .sl-fresh i { display: block; height: 100%; background: var(--r-ink); }
#inv-screen .is-sub { display: block; margin: 12px 0 6px; color: var(--r-dim); }
#inv-screen .is-strip { margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--r-ink); min-height: 52px; }
#inv-screen .st-name { font-size: 14px; font-weight: 700; }
#inv-screen .st-tag { font-size: 12px; color: var(--r-mustard); margin-left: 6px; }
#inv-screen .st-cond, #inv-tip .tp-cond { font-size: 12px; color: var(--r-dim); margin-top: 2px; }
#inv-screen .st-desc { font-size: 12px; line-height: 1.4; color: var(--r-dim); margin: 3px 0 7px; }
#inv-screen .st-pack { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 8px; }
#inv-screen .st-hint { font-size: 12px; color: var(--r-dim); }
#inv-screen .is-btn { font: 700 12px var(--font); color: var(--r-ink); background: var(--r-paper); border: 2px solid var(--r-ink);
  border-radius: 0; padding: 2px 8px; cursor: pointer; margin-right: 4px; }
#inv-screen .is-btn:hover:not(:disabled) { background: var(--r-olive); border-color: var(--r-ink); color: var(--r-white); }
#inv-screen .is-btn:disabled { opacity: 0.35; cursor: default; }
#inv-screen .st-acts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
#inv-screen .st-acts .is-btn { display: flex; align-items: center; gap: 6px; padding: 4px 8px; margin: 0; }
#inv-screen .st-acts img { width: 28px; height: 28px; object-fit: contain; }
#inv-tip { display: none; position: fixed; z-index: 96; pointer-events: none; width: 210px;
  background: var(--r-paper); border: 2px solid var(--r-ink); border-radius: 0; padding: 6px 9px;
  font: 12px/1.45 var(--font); color: var(--r-ink); }
#inv-tip .tp-desc { color: var(--r-dim); font-size: 12px; }
#inv-tip .tp-pack { display: grid; grid-template-columns: repeat(4, 44px); gap: 5px; margin-top: 6px; }
`

// A canvas duffel bag: body, handles, zip line.
const ICON = '<svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="#c8d2dc" stroke-width="2" stroke-linejoin="round">'
  + '<path d="M8,16 h24 a3,3 0 0 1 3,3 v11 a3,3 0 0 1 -3,3 h-24 a3,3 0 0 1 -3,-3 v-11 a3,3 0 0 1 3,-3 z"/>'
  + '<path d="M14,16 v-3 a3,3 0 0 1 3,-3 h6 a3,3 0 0 1 3,3 v3"/>'
  + '<path d="M9,22 h22" stroke-width="1.5"/>'
  + '</svg>'

const btn = (act, label, enabled = true, data = '') =>
  `<button class="is-btn" data-act="${act}" ${data}${enabled ? '' : ' disabled'}>${label}</button>`

/**
 * A part's wear as the player reads it, a can's fill, a pack's uses ('' for anything else): a spare's tire and wheel, a tire's air.
 * `air: false` leaves the air out, for a row that flags a flat on its own (the tire picker).
 */
export function condLine (r, { air: withAir = true } = {}) {
  if (r.gal != null) return `${r.gal.toFixed(1)} of ${r.capGal} gal`
  if (r.uses) return `${r.left} of ${r.uses} uses left` + (r.n > 1 ? ' in the open one' : '')
  if (r.spoilH != null) return `spoils in ${formatGameDuration(r.spoilH)}`   // FEAT-310 (DEC-449) [DEFAULT]
  if (r.kind !== 'part') return ''
  const pct = (c) => Math.round((c ?? 1) * 100) + '%'
  const air = withAir && PARTS[r.id]?.slot === 'tire' ? (r.flat ? ' · flat' : ' · holding air') : ''
  if (r.id !== 'spareTire') return `Condition ${pct(r.cond)}${air}`
  const tire = r.tire && r.tire !== 'tireStandard' ? PARTS[r.tire].name : 'Tire'
  return `${tire} ${pct(r.cond)} · wheel ${pct(r.wheelCond)}${air}`
}

/** One slot square. `it` is a catalog row (+ n/key/equipped for truck entries), or null for empty. */
function slotHtml (it, attrs = '', cls = '') {
  if (!it) return `<div class="inv-slot ${cls}" ${attrs}></div>`
  // A part's rarity tints the slot behind its shared per-slot icon (src/ui-colors.js RARITY_COLOR).
  const tint = it.rarity ? ` style="background:${RARITY_COLOR[it.rarity]}40"` : ''
  return `<div class="inv-slot full${it.equipped ? ' worn' : ''} ${cls}" data-id="${it.id}" ${attrs}${tint}>`   // data-id: FEAT-288 P2's lesson selectors
    + `<img src="${THUMB(it.id)}" alt="" onerror="this.parentNode.classList.add('noimg'); this.remove()">`
    + `<span class="sl-name">${it.name}</span>`
    + (it.spoilH != null ? `<span class="sl-spoil">${formatGameDuration(it.spoilH)}</span>` : '')   // FEAT-310 (DEC-479): the time, not a bar
    + (it.n > 1 ? `<span class="sl-n">&times;${it.n}</span>` : '')
    + (it.fresh != null && it.spoilH == null ? `<span class="sl-fresh"><i style="width:${(it.fresh * 100).toFixed(1)}%"></i></span>` : '')
    + (it.key ? keycap(it.key, false) : '')   // the quick-slot keys: the pad walks the slots instead
    + `</div>`
}

/** A pack's slots: its contents, then empty squares up to packSlots. */
function packSlotsHtml (row, attrsFor = () => '', selSlot = -1) {
  let h = ''
  for (let i = 0; i < row.packSlots; i++) h += slotHtml(row.contents[i] ?? null, attrsFor(i), i === selSlot ? 'sel' : '')
  return h
}

const actsKey = (acts) => acts.map(a => `${a.label}|${a.enabled ?? true}`).join('\n')

export class InventoryScreen {
  /**
   * @param {import('./inventory.js').InventorySystem} inventory
   * @param {object} vehicleState - read-only; `parked` gates the screen.
   * @param {object} [o]
   * @param {() => boolean} [o.isSuppressed] - the menu stage owns the screen (Tab and 1–4 inert).
   * @param {() => boolean} [o.isBlocked] - the brake belongs to something else here (a POI).
   * @param {(row) => Array<{label: string, icon?: string, enabled?: boolean, run: () => void}>} [o.actions] - extra choices
   *   for the selected item, each a confirm button (main.js: plugging a tire — by hand or compressor).
   * @param {{list: () => Array<{it: object, row: object}>, pick: (it) => void}} [o.ground] - FEAT-143: the items
   *   lying in reach of the truck ("Nearby on the ground") and picking one up into a free slot.
   * @param {(id: string|null) => void} [o.eatPreview] - FEAT-283: the food whose "eat" button is hovered or pad-highlighted
   *   (null when none): main.js draws the hunger it recovers on the hunger bar.
   */
  constructor (inventory, vehicleState, { isSuppressed = () => false, isBlocked = () => false, actions = () => [],
    ground = { list: () => [], pick: () => {} }, eatPreview = () => {}, onOpen = () => {}, onQuick = () => {} } = {}) {
    this.eatPreview = eatPreview
    this.onOpen = onOpen   // FEAT-395: the first-time hints' hooks (the screen opened / a quick key used)
    this.onQuick = onQuick
    this.inventory = inventory
    this.vehicleState = vehicleState
    this.isSuppressed = isSuppressed
    this.isBlocked = isBlocked
    this.actions = actions
    this.ground = ground
    this.isOpen = false
    this.sel = null       // selected truck entry index
    this.packSel = -1     // selected slot inside the selected pack
    this.groundSel = null // FEAT-143: the selected world item (its object — the list reorders as things settle)

    const style = document.createElement('style')
    style.textContent = CSS
    document.head.appendChild(style)

    this.zone = document.getElementById('park-zone')
    this.dock = document.createElement('div')
    this.dock.id = 'inv-dock'
    this.dock.className = 'hud-row'
    this.dock.dataset.name = 'Inventory'   // FEAT-342: the Roamer hold-B list's row name
    this.dock.innerHTML = `<div id="inv-icon" class="hud-icon" title="inventory (Tab)">${ICON}${keycap('Tab')}</div>`
    ;(this.zone || document.getElementById('hud-icons') || document.body).appendChild(this.dock)
    this.iconEl = this.dock.querySelector('#inv-icon')
    // mousedown preventDefault keeps focus off: Space is the parking brake (damage-screen.js).
    this.iconEl.addEventListener('mousedown', (e) => e.preventDefault())
    this.iconEl.addEventListener('click', () => this.request())

    this.screen = document.createElement('div')
    this.screen.id = 'inv-screen'
    this.screen.innerHTML = '<div class="is-card"></div>'
    document.body.appendChild(this.screen)
    this.card = this.screen.firstChild
    this.tip = document.createElement('div')
    this.tip.id = 'inv-tip'
    document.body.appendChild(this.tip)

    // A draggable slot keeps its mousedown: preventDefault there would stop the drag starting (FEAT-200). A div takes
    // no focus, so Space still reaches the brake.
    this.screen.addEventListener('mousedown', (e) => { if (e.target.closest('button, .inv-slot:not([draggable])')) e.preventDefault() })
    // FEAT-200: drag a camp item onto a backpack in the grid. dragover's preventDefault is what accepts a drop.
    this._drag = null
    const packAt = (e) => e.target.closest('.inv-slot.full[data-slot]')
    const unmark = () => this.card.querySelector('.inv-slot.drop')?.classList.remove('drop')
    this.screen.addEventListener('dragstart', (e) => {
      const s = e.target.closest?.('.inv-slot[draggable][data-slot]')
      if (!s) return
      this._drag = +s.dataset.slot
      e.dataTransfer.effectAllowed = 'move'
      this.tip.style.display = 'none'
    })
    this.screen.addEventListener('dragover', (e) => {
      const t = this._drag != null && packAt(e)
      const ok = t && this.inventory.canPack(this._drag, +t.dataset.slot)
      if (t?.classList.contains('drop') && ok) { e.preventDefault(); return }
      unmark()
      if (ok) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; t.classList.add('drop') }
    })
    this.screen.addEventListener('drop', (e) => {
      e.preventDefault()
      const t = packAt(e)
      if (this._drag != null && t && this.inventory.packItem(this._drag, +t.dataset.slot)) { this.sel = null; this.packSel = -1 }
      this._drag = null
      this.render()
    })
    this.screen.addEventListener('dragend', () => { this._drag = null; unmark() })
    this.screen.addEventListener('click', (e) => this._onClick(e))
    this.screen.addEventListener('mousemove', (e) => this._onHover(e))
    this.screen.addEventListener('mouseleave', () => { this.tip.style.display = 'none'; this.eatPreview(null) })

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (e.key === 'Tab') { e.preventDefault(); this.request(); return }
      const slot = '1234'.indexOf(e.key)
      if (slot >= 0 && !this.isSuppressed()) { this.inventory.useQuick(slot); this.onQuick() }
    })
  }

  /** FEAT-350 (DEC-578): the screen opens moving; only a POI / cart that owns the brake shuts it. */
  _locked () { return this.isBlocked() }

  /** FEAT-350 (DEC-578): every action but eating needs the truck parked (the ONE moving gate: _strip grays the
   *  buttons, _onClick refuses them). Eating costs no game time (day.js eat() only moves the satiety counter). */
  _canAct (row) { return !!this.vehicleState.parked || row?.use === 'eat' }

  /** Tab, the icon, or the camp button: open, or close if open. */
  request () {
    if (this.isOpen) { this.close(); return }
    if (this.isSuppressed() || this.isBlocked()) return
    this.open()
  }

  open () {
    this.isOpen = true
    this.sel = null
    this.packSel = -1
    this.groundSel = null
    this.screen.classList.add('open')
    this.iconEl.classList.add('on')
    this.render()
    this.onOpen()   // last: a hint it fires is placed clear of the card
  }

  close () {
    if (!this.isOpen) return
    this.isOpen = false
    this.screen.classList.remove('open')
    this.iconEl.classList.remove('on')
    this.tip.style.display = 'none'
    this.eatPreview(null)
  }

  /** Per frame: the park zone's lock, the icon state, and closing when the truck drives off. */
  update () {
    const locked = this._locked()
    // The park zone's lock is still the DAMAGE screen's (parked only); the inventory row opts out of it (index.html).
    this.zone?.classList.toggle('locked', locked || !this.vehicleState.parked)
    this.iconEl.classList.toggle('ready', !locked)
    if (this.isOpen && (locked || this.isSuppressed())) this.close()
    // FEAT-138 (owner, 11-07): a selected item's choices can change with the clock (the hi-lift's
    // cooldown) — re-read them once a second and redraw when a label moved, so the menu needn't reopen.
    const t = performance.now()
    if (this.isOpen && this.sel != null && t - (this._actsAt ?? 0) >= 1000) {
      this._actsAt = t
      const r = this.inventory.list()[this.sel]
      if (r && (this._actsKey !== actsKey(this.actions(r)) || this._note !== r.note)) this.render()   // BUG-211: hunger moved
    }
  }

  _onClick (e) {
    if (e.target === this.screen) { this.close(); return }
    const inv = this.inventory
    const b = e.target.closest('button[data-act]')
    if (b && !['close', 'take', 'leave'].includes(b.dataset.act) && !this._canAct(this.sel != null ? inv.list()[this.sel] : null)) return   // FEAT-350: moving
    const s = e.target.closest('.inv-slot.full')
    if (b) {
      switch (b.dataset.act) {
        case 'close': this.close(); return
        case 'take': inv.takePending(); break
        case 'leave': inv.leavePending(); break
        case 'use': inv.use(inv.list()[this.sel].id, this.sel); break
        case 'drop': inv.drop(this.sel); this.sel = null; break
        case 'pack': inv.packItem(this.sel); this.sel = null; break
        case 'equip': inv.equip(this.sel); break
        case 'unpack': inv.unpackItem(this.sel, this.packSel); this.packSel = -1; break
        case 'action': this.actions(inv.list()[this.sel])[+b.dataset.i]?.run(); break
        case 'pick': this.ground.pick(this.groundSel); this.groundSel = null; break
      }
    } else if (s?.dataset.ground != null) {
      const it = this.ground.list()[+s.dataset.ground]?.it ?? null
      this.groundSel = this.groundSel === it ? null : it
      this.sel = null
      this.packSel = -1
    } else if (s?.dataset.slot != null) {
      const i = +s.dataset.slot
      this.sel = this.sel === i ? null : i
      this.packSel = -1
      this.groundSel = null
    } else if (s?.dataset.packslot != null) {
      const i = +s.dataset.packslot
      this.packSel = this.packSel === i ? -1 : i
    } else return
    this.render()
  }

  _onHover (e) {
    const eat = e.target.closest('.is-btn[data-act="use"]')   // FEAT-283: the pad's highlight sends this same mousemove
    this.eatPreview(eat && this.sel != null ? this.inventory.list()[this.sel]?.id : null)
    const s = e.target.closest('.inv-slot.full[data-slot]')
    const row = s && this.inventory.list()[+s.dataset.slot]
    if (!row || +s.dataset.slot === this.sel) { this.tip.style.display = 'none'; return }   // the chosen item's info is the strip under the grid
    if (this.tip.dataset.for !== s.dataset.slot) {
      this.tip.dataset.for = s.dataset.slot
      this.tip.innerHTML = `<div>${row.name}${row.equipped ? ' <span style="color:#c9a24a">equipped</span>' : ''}</div>`
        + (condLine(row) ? `<div class="tp-cond">${condLine(row)}</div>` : '')
        + `<div class="tp-desc">${row.desc}</div>`
        + (row.contents ? `<div class="tp-pack">${packSlotsHtml(row)}</div>` : '')
    }
    this.tip.style.display = 'block'
    placeTip(this.tip, e)   // FEAT-327: Big-zoom safe
  }

  /** Redraw the card. Cheap; called on open and on every inventory change. */
  render () {
    if (!this.isOpen) return
    const inv = this.inventory
    const rows = inv.list()
    if (this.sel != null && !rows[this.sel]) { this.sel = null; this.packSel = -1 }
    this.tip.dataset.for = ''
    const p = inv.pending()
    let grid = ''
    for (let i = 0; i < Math.max(inv.slotCap(), rows.length); i++) {
      grid += slotHtml(rows[i] ?? null, rows[i] ? `data-slot="${i}"${rows[i].kind === 'camp' ? ' draggable="true"' : ''}` : '',
        i === this.sel ? 'sel' : '')
    }
    const ground = this.ground.list()
    if (!ground.some(g => g.it === this.groundSel)) this.groundSel = null
    this.card.innerHTML =
      `<div class="is-head"><span class="is-title">Inventory</span></div>`
      + (p
        ? `<div class="is-pending">No room for <b>${inv.nameOf(p.id)}</b>. Drop something to make room.<br>`
          + btn('take', 'take it', inv.fits(p.id, p.n)) + btn('leave', 'leave it') + `</div>`
        : '')
      + `<div class="is-grid">${grid}</div>`
      + (ground.length ? `<span class="is-title is-sub">Nearby on the ground</span><div class="is-grid">`
        + ground.map((g, k) => slotHtml(g.row, `data-ground="${k}"`, g.it === this.groundSel ? 'sel' : '')).join('') + `</div>` : '')
      + `<div class="is-strip">${this.groundSel ? this._groundStrip(ground) : this._strip(rows)}</div>`
      + BACK_BUTTON
  }

  /** FEAT-143: a selected item on the ground — what it is, and picking it up (only into a free slot). */
  _groundStrip (ground) {
    const r = ground.find(g => g.it === this.groundSel).row
    return `<div class="st-name">${r.name}</div>`
      + (condLine(r) ? `<div class="st-cond">${condLine(r)}</div>` : '')
      + `<div class="st-desc">${r.desc}</div>`
      + btn('pick', 'pick up', this.inventory.fits(r.id, r.n) && !!this.vehicleState.parked)
      + (this.inventory.fits(r.id, r.n) ? '' : `<div class="st-hint">No room. Drop something to make room.</div>`)
  }

  /** What you can do with the selected item. */
  _strip (rows) {
    const r = this.sel != null ? rows[this.sel] : null
    if (!r) return `<div class="st-hint">Click an item to use it, drop it, or open a pack. Drag camp gear onto a pack to pack it.</div>`
    const inv = this.inventory
    const head = `<div class="st-name">${r.name}${r.equipped ? '<span class="st-tag">equipped</span>' : ''}${r.applied ? '<span class="st-tag">applied</span>' : ''}</div>`
      + (condLine(r) ? `<div class="st-cond">${condLine(r)}</div>` : '')
      + `<div class="st-desc">${r.desc}</div>`
    const still = !!this.vehicleState.parked   // FEAT-350: moving, only eating is live
    const acts = this.actions(r)
    this._actsKey = actsKey(acts)   // update() redraws when these change
    this._note = r.note
    if (r.contents) {
      const packed = r.contents[this.packSel]
      const canUnpack = packed && !(r.equipped && packed.bed === 'bedding') && inv.slotsUsed() < inv.slotCap()
      return head
        + `<div class="st-pack">${packSlotsHtml(r, (i) => r.contents[i] ? `data-packslot="${i}"` : '', this.packSel)}</div>`
        + (packed ? btn('unpack', `unpack ${packed.name.toLowerCase()}`, canUnpack && still) : '')
        + (r.equipped ? '' : btn('equip', 'equip', still) + btn('drop', 'drop', !r.contents.length && still))
    }
    const eq = rows.find(x => x.equipped)
    const swap = r.bed && eq?.contents.some(c => c.bed === r.bed)   // FEAT-171: one item per bed layer
    const canPack = inv.canPack(this.sel)
    return head
      + (acts.length ? `<div class="st-acts">${acts.map((a, i) => btn('action',
        (a.icon ? `<img src="${THUMB(a.icon)}" alt="">` : '') + a.label, (a.enabled ?? true) && still, `data-i="${i}"`)).join('')}</div>` : '')
      + (r.usable && !acts.length ? btn('use', r.kind === 'food' ? 'eat' : 'use', this._canAct(r)) : '')
      + (r.usable && r.note ? `<div class="st-hint">${r.note}</div>` : '')   // BUG-211: what eating now would waste
      + (r.kind === 'camp' ? btn('pack', swap ? 'swap into pack' : 'pack', canPack && still) : '')
      + btn('drop', 'drop', still)
  }
}
