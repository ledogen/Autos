/**
 * SM-3 — the service center screen. Opens when the parking brake latches at an auto shop (main.js
 * _updateParkTriggers); closes on Esc, the ×, or the brake coming off. While it is open the camera
 * holds a front three-quarter view of the truck (main.js, through `onView`) — it's a modification
 * game, and the player should see the truck — so the card docks to the side, and the HUD hides
 * behind it (FEAT-167: the card carries the wallet and the clock). Tabs (owner, 2026-10-22):
 *   Maintenance — FEAT-212 (owner, 2026-11-13): the owner's outline as a tree (TREE below; the outline,
 *                line by line, is in the ticket). One item open per level; selecting an open item closes
 *                it and everything under it, so the top level again collapses everything. Every item
 *                starts closed, and every label wears the band of the worst part under it (FEAT-167, FEAT-244).
 *                Its leaves: REPAIR (a repairable class: set how far with ◀ ▶, ←/→ or the D-pad, in 5%
 *                steps up to the bench's cap; price and hours follow live), SWAP WITH INVENTORY (only a
 *                part you carry that fits: never shop stock), a corner's SWAP WITH CORNER (FEAT-196: the
 *                two mounted pairs trade), ALIGN ALL (one job, four corners), PATCH, OIL CHANGE and the
 *                clutch LSD's CHANGE CLUTCHES — each with its price and its hours. "Vehicle Diagnostics"
 *                opens the V-key damage screen over this one.
 *   Shop       — FEAT-212 (owner, 2026-11-13: "just a list of parts"): ONLY this shop's shelf right now
 *                (src/shop-stock.js), as one level of the Maintenance tree's rows. Closed, a row is its name,
 *                its condition (a mounted tire: its tire's and its wheel's), its price and how long before
 *                it's gone; open, the two-line description and its options, each with its price and hours
 *                (ServiceCenter.buyQuote): buy & fit (a tire or wheel names its corner) and buy to carry.
 *                One row open at a time. Hovering — or pad-focusing — an item fits it on the truck for a look
 *                (ServiceCenter.preview), on the corner under the pointer or else the worst one; moving off
 *                puts back exactly what was there.
 *                My Items, below it: sell the parts you carry, and repair or patch them as their own items
 *                (a mounted pair's wheel too, FEAT-196).
 *   Jobs       — a BUTTON at the top, not a tab (FEAT-252, owner 2026-11-17), only while the shop has live
 *                offers (it still posts work; FEAT-197). It closes the screen and hands over to the offers
 *                (the offer card over the map); declining them comes back to this screen.
 * THE CART (FEAT-212, owner 2026-11-13): every button that costs money or time queues its job (ServiceCenter.queue) —
 * the truck shows it at once, the money and the clock wait for "check out" on the card's foot; "discard" puts it all
 * back; a line's × takes one out. With work in the cart, leaving (Esc / B, back, go to jobs, the brake) asks first.
 * FEAT-384: the cart is a column beside the list (lines + subtotal + check out, always in view); ← / → hop between the columns.
 * Add to cart keeps its row open and the highlight on it, so each further press adds one more.
 * A part that comes off goes straight into My Items (owner 11-04: no sell / keep prompt).
 *
 * FEAT-104: a storefront (general store, gas station, food vendor) opens the same screen as a STORE:
 * the Shop tab and the Jobs button, nothing else. It is buy only (owner, 2026-10-07): no My Vehicle, no My
 * Items, no selling, and the camera stays where it was, since there is nothing on the truck to look at.
 *
 * Described, never scored (SM-INV-10): parts are names, prices are money, conditions are color bars
 * with their percentage (wear is a state, not a score: owner, 2026-10-22),
 * rarity is the tint behind the icon (src/ui-colors.js RARITY_COLOR). Rules live in src/service.js; this
 * reads it and the DOM only (the inventory-screen.js layout).
 */

import { PARTS, SLOTS, REPAIRS, REPAIR_CAP, socketsFor, stockPart } from '../data/parts.js'
import { RARITY_COLOR } from './ui-colors.js'
import { ITEMS } from '../data/items.js'
import { TRACKS, DAMAGE_PARAMS } from './damage.js'
import { infoHtml } from '../data/component-info.js'
import { formatMoney } from './economy.js'
import { bandColor } from './damage-screen.js'
import { formatGameDuration, formatDue } from './offer-board.js'
import { shelfName } from './shop-stock.js'
import { BACK_BUTTON } from './park-badge.js'
import { runParts } from './parts.js'
import { isPowerMod, dynoHtml, hpFigure, peakHp, DYNO_BOX } from './dyno.js'

// UI-STYLE.md: a Story card (the shop talking) — tokens only, square panel, story buttons. The screen
// itself lets the pointer through, so a drag on the world still orbits the camera round the truck.
const CSS = `
#svc-screen { display: none; position: fixed; top: 0; right: 0; bottom: 0; z-index: 95; pointer-events: none;
  align-items: flex-start; padding: 0 16px; font-family: var(--font); color: var(--text-body); }
#svc-screen.open { display: flex; }   /* DEC-444, DEC-455: top-aligned, so a section opening never moves the row the eye is on */
body.map-open #svc-screen { visibility: hidden; }
body:has(#dmg-screen.open) #svc-screen { visibility: hidden; }   /* FEAT-212: Vehicle Diagnostics opens over it */
/* FEAT-167 (owner, 2026-11-05): no HUD behind the shop — the card carries the wallet and the clock. The
   dock comes back over the map, where the run HUD lifts above it. */
body:has(#svc-screen.open) #quickjob-btn, body:has(#svc-screen.open) #cluster,
body:has(#svc-screen.open:not(.store)):not(.map-open) #hud-dock { visibility: hidden; }
/* FEAT-300 (owner 11-19: "at the joint it should show your hunger, sleep and the time"): a storefront's shop is where you
   choose what to eat, so the dock (energy, hunger, the wallet's clock) stays. DEC-573: in its own corner, the card below it. */
#svc-screen.store { --svc-top: max(10%, var(--dock-b, 108px)); }   /* DEC-573: the dock stays in the corner (above the card, z 96); the card starts beneath it. BUG-307: at the dock's MEASURED bottom (main.js setDockB --dock-b); the old fixed 108 px assumed a 100 px dock, and FEAT-356's four-line block reaches ~157 px, over the card's head (its jobs button) */
body:has(#svc-screen.open.store):not(.map-open) #hud-dock { z-index: 96; }
/* …only the readouts: the icon column (park badge, hold-B hint) and the start-the-truck hint are off; the card has its own Back. */
body:has(#svc-screen.open.store):not(.map-open) #hud-icons, body:has(#svc-screen.open.store) #ignition-hint { display: none !important; }
#svc-screen .sv-card { pointer-events: auto; background: var(--card-bg); border: 1px solid var(--line-card);
  padding: 12px 16px 14px; width: min(860px, var(--win-w) - 32px); max-height: calc(100% - var(--svc-top, 10%) - 32px); position: relative; top: var(--svc-top, 10%);   /* BUG-247 (DEC-455): the top is pinned, a node that opens grows the card downwards */ box-sizing: border-box;
  display: flex; flex-direction: column; }
/* FEAT-288 P3b: max-height in %, not vh — under Big's zoom (FEAT-248) a vh is zoomed with the card, so 100vh ran 1.5 screens
   tall and the wallet, the cart's check out and back fell off a short screen; % of the full-height screen box stays one. */
/* FEAT-212: the list scrolls; the head and tabs stay above it (BUG-355), the cart's subtotal and the back button on the card's foot, below it */
/* BUG-170: the rows bleed 6 px each side (margin 0 -6px) so their hover bar reaches past the text; the scrolling body
   carries that 6 px as padding (and gives it back as margin), else the row's right edge overhung it and scrolled sideways. */
/* BUG (owner 2026-12-01, DEC-573): a scroller clips what is outside its box, and the cursor ring (2 px line + 2 px offset, index.html .nav-focus)
   is outside its row's: the last row's ring lost its bottom and sides, the first its top. The scroller keeps 4 px of air on all four sides
   (padding, handed back as a negative margin, so nothing moves); .nav-focus's scroll-margin keeps the same 4 px when it scrolls a row into view. */
/* FEAT-384: the cart is a column beside the list, always in view (its lines scroll, its subtotal and checkout stay on its foot). */
#svc-screen .sv-cols { display: flex; gap: 14px; min-height: 0; flex: 1 1 auto; }
#svc-screen .sv-main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; min-height: 0; }
#svc-screen .sv-side { flex: 0 0 310px; display: flex; flex-direction: column; min-height: 0; padding-left: 14px; border-left: 1px solid var(--line); }
#svc-screen .sv-clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#svc-screen .sv-side .sv-cost { width: auto; }
#svc-screen .sv-cartlines { overflow-y: auto; min-height: 0; padding: 4px 10px; margin: -4px -10px; flex: 1 1 auto; }
@media (max-width: 700px) { #svc-screen .sv-cols { flex-direction: column; } #svc-screen .sv-side { flex: 0 0 auto; max-height: 40%; padding: 8px 0 0; border-left: 0; border-top: 1px solid var(--line); } }
#svc-screen .sv-body { overflow-y: auto; min-height: 0; padding: 4px 10px; margin: -4px -10px; }
#svc-screen .sv-card.choose { width: min(360px, var(--win-w) - 32px); top: 0; }   /* FEAT-394: the Shop / Jobs chooser */
/* FEAT-430 (DEC-700): the chooser is the one thing to answer, so it sits in the middle of the screen; the shelf behind it keeps DEC-444's place.
   The box shrinks to the card: tut-gate.js placeCard reads its rect to keep a lesson card off it. */
#svc-screen:has(> .choose) { left: 0; margin: auto; width: max-content; height: max-content; }
#svc-screen .sv-btn.sv-big { display: block; width: 100%; margin: 6px 0; padding: 14px 0; font-size: 16px; }   /* .sv-btn too: alone it lost to the plain button rule below (12 px, thin) */
@media (max-height: 760px) { #svc-screen .sv-btn.sv-big { padding: 8px 0; } }   /* at 140 % on 720 px the taller card ran 13 px into the tutorial's lesson card above it */
#svc-screen .sv-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
#svc-screen .sv-title { flex: 1; font-size: 16px; font-weight: 800; text-transform: capitalize; color: var(--text-bright); }   /* DEC-573: regular ink bold, not the story-blue caps */
#svc-screen .sv-wallet { font-size: 14px; color: var(--money); text-align: right; }
#svc-screen .sv-clock { font-size: 12px; color: var(--text-dim); }
#svc-screen .sv-tabs { display: flex; gap: 4px; margin-bottom: 10px; border-bottom: 1px solid var(--line); }
#svc-screen .sv-tab { font: 14px var(--font); color: var(--text-dim); background: transparent; border: 0;
  border-bottom: 2px solid transparent; padding: 4px 10px; cursor: pointer; transition: color 0.1s; }
#svc-screen .sv-tab:hover { color: var(--text-bright); }
#svc-screen .sv-tab.on { color: var(--text-bright); border-bottom-color: var(--accent-story); }
#svc-screen .sv-row { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 14px; }
/* FEAT-196 (owner, 2026-11-14: "a little less cramped … you only need to be looking at 12 or so entries"): one pitch for
   every row, tree or shelf, sized so about 12 fit the card's body (the card's head, tabs, list head and foot take ~260 px
   of the window); never tighter than the item icon's 28 px + 12 (40 px), never looser than 56 px. */
#svc-screen .sv-line { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 6px; margin: 0 -6px;
  min-height: clamp(28px, calc((100vh - 260px) / 12 - 12px), 44px);
  box-sizing: content-box; font: 14px var(--font); color: var(--text-body); text-align: left; background: transparent;
  border: 0; cursor: pointer; transition: background 0.1s; }
#svc-screen .sv-line:hover, #svc-screen .sv-line.on { background: rgba(255,255,255,0.09); color: var(--text-bright); }
#svc-screen .sv-line:not(.sv-ibtn) { border-bottom: 1px solid var(--r-rule); }   /* DEC-573: a faint rule between entries */
#svc-screen .sv-name { flex: 1; min-width: 0; }
#svc-screen .sv-row:has(> [data-act=exchange]) { flex-wrap: wrap; justify-content: flex-end; }   /* a part's name never runs into its condition bar: no room for its longest word and the button takes the next line */
#svc-screen .sv-row:has(> [data-act=exchange]) > .sv-name { min-width: min-content; }
/* A narrow list (Big UI on a small window): the name takes the first line whole, its numbers the next, so no name is cut to a letter. */
#svc-screen .sv-main { container-type: inline-size; }
@container (max-width: 440px) {
  #svc-screen .sv-line[data-slot] { flex-wrap: wrap; justify-content: flex-end; }
  #svc-screen .sv-line[data-slot] > .sv-name { flex-basis: 100%; }
  #svc-screen .sv-row:has(> [data-act=exchange]) > .sv-name { flex-basis: calc(100% - 36px); }
}
#svc-screen .sv-acts { flex-basis: 100%; display: flex; justify-content: flex-end; gap: 4px; }
#svc-screen .sv-desc { font-size: 12px; color: var(--text-dim); line-height: 1.35; }
#svc-screen .sv-flat { font-size: 12px; color: var(--bad-text); }
#svc-screen .sv-warn { font-size: 12px; color: var(--warn-text); }
#svc-screen .sv-bar { width: 60px; height: 6px; background: var(--line); overflow: hidden; flex: none; }
#svc-screen .sv-bar i { display: block; height: 100%; }
#svc-screen .sv-pct { width: 36px; text-align: right; color: var(--text-dim); font-size: 12px; flex: none; }
#svc-screen .sv-cost { width: 112px; text-align: right; color: var(--text-dim); font-size: 12px; flex: none; }
#svc-screen .sv-btn { font: 12px var(--font); color: var(--text-body); background: transparent; border: 1px solid var(--line-control);
  border-radius: 3px; padding: 2px 8px; cursor: pointer; flex: none; transition: background 0.1s, border-color 0.1s; }
#svc-screen .sv-btn:hover:not(:disabled) { background: rgba(255,255,255,0.09); border-color: var(--line-hover); color: var(--text-bright); }
#svc-screen .sv-btn:disabled { opacity: 0.35; cursor: default; }
#svc-screen .sv-btn.ok { border-color: var(--accept); color: var(--accept-text); }
#svc-screen .sv-btn.bad { border-color: var(--bad-line); color: var(--bad-text); }
#svc-screen .sv-foot { margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--line); }
#svc-screen .sv-total { color: var(--text-bright); }
#svc-screen .sv-step { display: flex; align-items: center; gap: 8px; margin: 4px 0; padding: 4px 6px; background: transparent;
  border: 1px solid var(--line-control); border-radius: 3px; color: var(--text-body); font: 14px var(--font); cursor: default; }
#svc-screen .sv-step i { font-style: normal; cursor: pointer; padding: 0 4px; }
#svc-screen .sv-step i:hover { color: var(--text-bright); }
#svc-screen .sv-hbar { position: relative; width: 200px; height: 10px; background: var(--line); }
#svc-screen .sv-hbar > * { position: absolute; top: 0; bottom: 0; }
#svc-screen .sv-hbar .now { left: 0; }
#svc-screen .sv-hbar .gain { opacity: 0.45; }
#svc-screen .sv-hbar .tgt { top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--text-bright); }
#svc-screen .sv-hbar .cap { width: 1px; background: var(--text-faint); }
#svc-screen .sv-slot { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--line); }
#svc-screen .sv-slot:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
#svc-screen .sv-slothead { font-size: 12px; letter-spacing: 2px; text-transform: uppercase; color: var(--text-faint); margin-bottom: 2px; }
#svc-screen button.sv-slothead { display: block; width: 100%; padding: 2px 6px; margin: 0 -6px 2px; box-sizing: content-box;
  font: 12px var(--font); letter-spacing: 2px; text-align: left; background: transparent; border: 0; cursor: pointer; transition: background 0.1s; }
#svc-screen button.sv-slothead:hover { background: rgba(255,255,255,0.09); }
#svc-screen .sv-clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
/* FEAT-212: a closed shelf row's fixed columns (condition, price, time left), so they line up down the list */
#svc-screen .sv-cond.sv-ccol { width: 104px; flex: none; justify-content: flex-end; gap: 8px; }
#svc-screen .sv-each { width: 56px; flex: none; text-align: right; }
#svc-screen .sv-free { color: var(--money); }
#svc-screen .sv-left { width: 88px; flex: none; text-align: right; white-space: nowrap; }
#svc-screen .sv-line[data-slot] .sv-name { display: flex; align-items: center; min-width: 0; }   /* the icon, then the clipped name box */
#svc-screen .sv-clipbox { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* FEAT-411: hovered, an overflowing name slides (Web Animations in update(): 40 px/s, 0.5 s hold, snap back); the ellipsis is off while it does.
   Specificity matches the rule above on purpose, it must win. */
#svc-screen .sv-clipbox.sv-scroll { text-overflow: clip; }
#svc-screen .sv-clipbox.sv-scroll > .sv-slide { display: inline-block; }
#svc-screen .sv-sub { display: block; white-space: normal; }
#svc-screen .sv-name .sv-chip { display: inline-block; vertical-align: middle; margin-right: 4px; }
#svc-screen .sv-cond { display: flex; align-items: center; gap: 4px; }
#svc-screen .sv-chip { width: 28px; height: 28px; border-radius: 3px; flex: none; background-size: contain;
  background-repeat: no-repeat; background-position: center; }
#svc-screen .sv-i { color: var(--accent-story); }   /* FEAT-213 */
/* Owner, 2026-11-15: the part's info is an (i) icon's hover. The pad's highlight (.nav-focus) is that hover — the icon is a
   button, so D-pad / stick reach it, and the text shows while it is highlighted; no click, no hidden gesture. */
#svc-screen .sv-ibtn { width: auto; min-height: 0; margin: 0; padding: 2px 6px; }
#svc-screen .sv-info { display: none; font-size: 12px; line-height: 1.45; color: var(--text-body); padding: 4px 8px 6px; }
#svc-screen .sv-ibtn:hover + .sv-info, #svc-screen .sv-ibtn.nav-focus + .sv-info { display: block; }
#svc-screen .sv-kids { margin-left: 6px; padding-left: 6px; border-left: 2px solid var(--accent-story); }   /* FEAT-212: one level in */
#svc-screen .sv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; padding: 4px 0; font-size: 14px; }
#svc-screen .sv-empty { font-size: 14px; color: var(--text-faint); padding: 4px 0; }
/* FEAT-189 (DEC-595), FEAT-411: a power item's dyno sheet (src/dyno.js) in its own panel LEFT of the card ("a dyno graph that sits
   to the left of the shopping menu but only on power items", owner 2026-12-17) — now in ink (the token nearest black), with the
   part in olive (the dark green, "good"); power solid, torque dashed, each limiter a thin red rule. A direct child of the card
   (position: relative), so the scrolling body does not clip it; its width is what is left of the screen beside the card:
   --svc-free, the card's measured left edge in the card's own px (update(); a vw is not, under the UI size's zoom, which
   clipped the panel off the screen at 140 %), less the 12 px gap and a 16 px gutter. Under 220 px of room: under its columns. */
#svc-screen .sv-dypanel { position: absolute; top: 0; right: calc(100% + 12px); width: min(340px, calc(var(--svc-free, 368px) - 28px));
  box-sizing: border-box; background: var(--card-bg); border: 1px solid var(--line-card); padding: 10px 12px 12px; }
#svc-screen.dy-under .sv-dypanel { position: static; width: auto; margin-top: 8px; flex: none; }   /* no room beside the card: under its columns */
#svc-screen .sv-dyno { display: block; width: 100%; height: auto; margin: 2px 0 4px; }
#svc-screen .sv-dyno text { fill: var(--text-dim); font-family: var(--font); }   /* size: the svg's own font-size, set in update() so a tick reads 12 px as drawn (UI-STYLE floor) whatever the panel's width */
#svc-screen .sv-dyno .g { stroke: var(--line); stroke-width: 1; }
#svc-screen .sv-dyno .axis { stroke: var(--line-control); stroke-width: 1; }
#svc-screen .sv-dyno polyline { fill: none; stroke-width: 1.5; stroke-linejoin: round; }
#svc-screen .sv-dyno .tq { stroke-dasharray: 7 4; }
#svc-screen .sv-dyno .cur { stroke: var(--text-bright); }
#svc-screen .sv-dyno .mod { stroke: var(--accept); }
#svc-screen .sv-dyno .red { stroke: var(--bad); stroke-width: 1; }
#svc-screen .sv-dyno .red.cur { opacity: 0.5; }
#svc-screen .sv-dykey { display: grid; grid-template-columns: auto 1fr 1fr; gap: 2px 14px; font-size: 12px; color: var(--text-dim); }
#svc-screen .sv-dykey .h { color: var(--text); }
#svc-screen .sv-dykey i { display: inline-block; width: 14px; height: 0; border-top: 2px solid var(--text-dim); margin-right: 6px; vertical-align: middle; }
#svc-screen .sv-dykey i.cur { border-top-color: var(--text-bright); border-top-width: 3px; }
#svc-screen .sv-dykey i.mod { border-top-color: var(--accept); border-top-width: 3px; }
#svc-screen .sv-dykey i.tq { border-top-style: dashed; }
#svc-screen .sv-dyax { font-size: 12px; color: var(--text-dim); margin-top: 2px; }
`

/** Condition, colored by the damage screen's bands (the palette's one owner, UI-STYLE.md §3). */
const bar = (c, flat = false) => `<span class="sv-bar"><i style="width:${Math.round(c * 100)}%;background:${bandColor(flat ? 0 : c)}"></i></span>`
  + `<span class="sv-pct">${Math.round(c * 100)}%</span>`
/** The repair bar: where the part is now, what the repair adds, the target marker, the bench's cap. */
const pct = (x) => `${(x * 100).toFixed(1)}%`
const hbar = (c, t) => `<span class="sv-hbar"><span class="now" style="width:${pct(c)};background:${bandColor(c)}"></span>`
  + `<span class="gain" style="left:${pct(c)};width:${pct(t - c)};background:${bandColor(t)}"></span>`
  + `<span class="cap" style="left:${pct(REPAIR_CAP)}"></span><span class="tgt" style="left:${pct(t)}"></span></span>`
const rarity = (id) => PARTS[id]?.rarity ?? ITEMS[id]?.rarity
const chip = (id) => `<span class="sv-chip" style="background-color:${rarity(id) ? RARITY_COLOR[rarity(id)] + '55' : 'transparent'};`
  + `background-image:url(assets/items/${ITEMS[id]?.thumb ?? id}.png)"></span>`
const btn = (act, label, enabled = true, data = '', cls = '') =>
  `<button class="sv-btn${cls}" data-act="${act}" ${data}${enabled ? '' : ' disabled'}>${label}</button>`
/** FEAT-372 [DEFAULT]: the one warning line under the cart's subtotal, only when a job leaves energy tired/exhausted or hunger
 *  peckish/hungry (the worst two bands of each), plus any food that will spoil in its hours. `o` is DaySystem.outlookAfter,
 *  `spoil` InventorySystem.spoilingIn. Null when nothing is bad. */
export function outlookLine (o, spoil = []) {
  const bad = []
  if (o.hungerWord === 'hungry') bad.push('starving'); else if (o.hungerWord === 'peckish') bad.push('hungry')
  if (o.energyStage === 'exhausted' || o.energyStage === 'tired') bad.push(o.energyStage)
  const parts = []
  if (bad.length) parts.push(`you'll come out ${bad.join(' and ')}`)
  const n = spoil.reduce((a, s) => a + s.n, 0)
  if (n) parts.push(`${spoil.length === 1 ? `your ${spoil[0].n > 1 ? spoil[0].n + ' ' : ''}${ITEMS[spoil[0].id].name.toLowerCase()}${spoil[0].n > 1 ? 's' : ''}` : `${n} of your foods`} will spoil`)
  return parts.length ? parts.join(' · ') : null
}
/** DEC-970 [DEFAULT]: why checkout waits, naming what has no slot, and how to make room here (a storefront buys nothing back). */
export function noRoomLine (rows, store = false) {
  const n = new Map()
  for (const r of rows) { const k = r.name + (r.flat ? ' (flat)' : ''); n.set(k, (n.get(k) ?? 0) + 1) }
  return `No room in inventory: ${[...n].map(([k, c]) => k + (c > 1 ? ` ×${c}` : '')).join(', ')}. ${store ? 'Take something out of the cart.' : 'Sell a part or take something out of the cart.'}`
}
const cost = (price, hours) => `${price < 0 ? '−' : ''}$${formatMoney(Math.abs(price))} · ${formatGameDuration(hours)}`   // a sale reads −$
/** A many-socket part's button names where it goes: a corner (FL…RR), else the side its socket's own name starts with
 *  (data/parts.js SLOTS: "Front springs", "Left headlight"), so a new socket is named too. */
export const where = (sk) => /^(tire|wheel)/.test(sk) ? sk.slice(-2) : SLOTS[sk].name.split(' ')[0].toLowerCase()
const dim = (t) => `<div class="sv-empty">${t}</div>`
/** Maintenance node id → COMPONENT_INFO key (depth ≥ 1; the 'engine' section at depth 0 is not the part). */
const NODE_INFO = { tire: 'tires', wheel: 'wheels', brakes: 'brakes', springs: 'springs', dampers: 'dampers', filter: 'filter',
  radiator: 'radiator', engine: 'engine', trans: 'transmission', lights: 'lights', panels: 'panels' }
/** A shelf part the truck already wears: "You have this.", naming the sockets when it is not on all of them; where the fitted one is more worn it is
 *  a real replacement and says so. `same`: the sockets that hold it now; `better(socket)`: this one is in better condition. '' when none does. */
export function haveLine (sockets, same, better) {
  const up = same.filter(better), at = up.length ? up : same
  return !at.length ? '' : `You have this${at.length < sockets.length ? ` on the ${at.map(where).join(', ')}` : ''}.${up.length ? ' This one is less worn.' : ''}`
}
/** FEAT-400: a carried tire less worn than the one on sale, in one line. `r`: ServiceCenter.betterTire's row. */
export const spareLine = (r) => `${PARTS[r.id].mounted ? 'Your spare is' : `The ${r.name} in your inventory is`} less worn: ${Math.round((r.cond ?? 1) * 100)}%.`
/**
 * FEAT-400: what the fits just paid for changed, a note per part: its name, each socket's condition before and after, the part's own
 * `feel` line (data/parts.js, written from what the physics reads) when it is another kind than the one it replaced, and the
 * truck's peak power when an engine or a power mod moved it. `d` is ServiceCenter.fitDiff's; `manual`: the truck has the manual box.
 */
export function fitNotes (d, manual) {
  if (!d) return []
  const pc = (x) => `${Math.round(x * 100)}%`, hp = (f) => peakHp({ ...f, engine: f.engine ?? stockPart('engine') })
  const notes = [...new Set(d.sockets.map(k => d.now.fitted[k]))].map(id => {
    const at = d.sockets.filter(k => d.now.fitted[k] === id), many = socketsFor(id).length > 1
    const cond = at.filter(k => d.now.cond[k] != null && pc(d.was.cond[k]) !== pc(d.now.cond[k]))
      .map(k => `${many ? where(k) + ' ' : ''}${pc(d.was.cond[k])} → ${pc(d.now.cond[k])}`).join(', ')
    const part = PARTS[id], other = at.some(k => d.was.fitted[k] !== id)
    return { id, name: part.name, cond, text: !other ? '' : part.manualOnly && !manual ? AUTO_NOTHING : part.feel ?? '' }
  })
  const power = notes.findLast(n => n.text && (isPowerMod(n.id) || PARTS[n.id].slot === 'engine'))
  if (power) power.text += ` Peak power ${Math.round(hp(d.was.fitted))} → ${Math.round(hp(d.now.fitted))} hp.`
  return notes
}
/** The light flywheel's inertia is only in the manual gearbox's engine-speed state (drivetrain.js stepManual). */
const AUTO_NOTHING = 'It does nothing with your automatic gearbox, only with a manual.'
/** BUG-347: which tire a mounted one is, dim after its name on a closed row as the corner lines do (DEC-384), less the word "tire" (the row clips); '' for any other part. */
const mountedTire = (r) => { const m = PARTS[r.id]?.mounted; return m ? ` <span class="sv-desc">${PARTS[r.tire ?? m.tire].name.replace(/ tire$/, '')}</span>` : '' }
/** A mounted tire's two parts, each with its own wear (owner, 2026-10-23): a shelf's or My items' (a shelf's wheel is new). */
const pairRows = (r) => {
  const m = PARTS[r.id].mounted
  return `<div class="sv-row"><span class="sv-name sv-desc">Tire · ${PARTS[r.tire ?? m.tire].name}</span>${r.flat ? '<span class="sv-flat">flat</span>' : ''}${bar(r.cond ?? 1, r.flat)}</div>`
    + `<div class="sv-row"><span class="sv-name sv-desc">Wheel · ${PARTS[r.wheel ?? m.wheel].name}</span>${bar(r.wheelCond ?? 1)}</div>`
}
const isFlat = (d, track) => TRACKS[track]?.cls === 'tire' && d.flat[TRACKS[track].wheel]

const CORNERS = [['FL', 'Front left'], ['FR', 'Front right'], ['RL', 'Rear left'], ['RR', 'Rear right']]
const AXLES = ['Front', 'Rear']
/** FEAT-244: the ONE "worst condition under this node": its own condition (a part's, a flat counting as 0) and
 *  every kid's, whichever exist; null when nothing under it wears. Used at every level of the tree. */
export const worstUnder = (own, kids) => {
  const cs = [own, ...kids.map(k => k.c)].filter(x => x != null)
  return cs.length ? Math.min(...cs) : null
}
/** A Maintenance tree item: `kids` (items, or a row's HTML) show under it while it is open. `c`, the
 *  condition its label is banded by, is the worst under it (its own `c`, if given, included). Ids are unique among siblings. */
const node = (id, label, kids, info = '', c) => ({ id, label, kids, info, c: worstUnder(c, kids) })
/** "T 80%" in its band's colour: the corner line's two conditions (owner: "W:xx% T:xx%, stay minimal"). */
const pctIn = (label, c, flat = false) => `<span class="sv-desc" style="color:${bandColor(flat ? 0 : c)}">${label} ${Math.round(c * 100)}%</span>`

/** BUG-346: the next line's button for ↑ / ↓ (`dy`), or undefined off the end. Buttons side by side in one row (FL FR RL RR; check
 *  out, discard) are ONE line: ← / → walk them (menu-nav), ↑ / ↓ pass over the rest of them. */
export const lineStep = (items, el, dy) => {
  const row = (b) => b.closest('.sv-row') ?? b, i = items.indexOf(el), at = row(el)
  return i < 0 ? undefined : dy > 0 ? items.slice(i + 1).find(b => row(b) !== at) : items.slice(0, i).findLast(b => row(b) !== at)
}

export class ServiceScreen {
  /**
   * @param {import('./service.js').ServiceCenter} service
   * @param {object} vehicleState - read-only; the brake coming off closes the screen
   * @param {object} o
   * @param {() => object[]} o.jobs - this shop's live offers (the Shop / Jobs chooser opens first while there are any (FEAT-394))
   * @param {() => void} o.openJobs - hand the brake to the offers; their decline reopens this screen (FEAT-197)
   * @param {() => number} o.nowH - the game clock (daySystem.clockH): the shelf's time left
   * @param {(open:boolean) => void} o.onView - the screen opened / closed (main.js: the camera)
   * @param {() => void} o.openDiagnostics - Maintenance's "Vehicle Diagnostics": the V-key damage screen over this one
   * @param {(id: string|null) => void} [o.eatPreview] - FEAT-362: the shelf item under the pointer / pad highlight, or null (main.js:
   *   the hunger strip shows the post-meal level for a food, the inventory's eat hover rule, DEC-438)
   * @param {(text:string) => void} [o.say] - FEAT-400: a line on the road view, for a checkout that closes the screen
   * @param {(hours:number) => string|null} [o.outlook] - FEAT-372: the cart's hours → the hunger/energy ghosts on the run HUD and the
   *   warning line (outlookLine) or null; called with 0 to clear them
   */
  constructor (service, vehicleState, { jobs, openJobs, nowH, onView, openDiagnostics, eatPreview = () => {}, outlook = () => null, say = () => {} }) {
    this.service = service
    this.vehicleState = vehicleState
    Object.assign(this, { jobs, openJobs, nowH, onView, openDiagnostics, eatPreview, outlook, say })
    this.isOpen = false
    this.tab = 'maint'
    this.name = ''
    this.store = false    // FEAT-104: a storefront's shop, not a service center
    this.paths = {}       // FEAT-212: per tab, the open tree item per level, by id (`this.path`)
    this.target = {}      // repair key → the chosen target condition
    this._eatId = null    // FEAT-362: the shelf item last handed to eatPreview
    this._pv = null       // the live preview's `slot:socket`, or null
    this._mouse = true    // the last input was the pointer (else keys / the pad, which move .nav-focus)
    this.leaving = null   // FEAT-212: asked to leave with a full cart — what to do once it is checked out or discarded
    this.note = 0         // FEAT-212: lines that came out with the one just removed
    this.done = []        // FEAT-400: fitNotes of the last checkout, in the empty cart until the next line or the next visit

    const style = document.createElement('style')
    style.textContent = CSS
    document.head.appendChild(style)
    this.screen = document.createElement('div')
    this.screen.id = 'svc-screen'
    this.screen.innerHTML = '<div class="sv-card"></div>'
    document.body.appendChild(this.screen)
    this.card = this.screen.firstChild
    // mousedown preventDefault keeps focus off the buttons: Space is the parking brake.
    this.screen.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault() })
    this.screen.addEventListener('click', (e) => this._onClick(e))
    // FEAT-212: ↑ / ↓ walk the lines in list order (menu-nav's navStep; BUG-346: a row of buttons is one line). The tree's indents sent the spatial nearest
    // from the map button straight to the back button, past every row. The tabs are LB / RB's (and ← / →).
    // FEAT-384: the cart is a column beside the list: ↑ / ↓ walk one column at a time, linearly (DEC-246). ← / → are menu-nav's
    // own, across the screen (FEAT-424: a hop of this card's own went from back to the cart's top ×, not to check out).
    this.screen.navStep = (el, dx, dy) => {
      const vis = (r) => [...r.querySelectorAll('button:not(.sv-tab)')].filter(b => b.offsetParent !== null)
      if (this.choosing) { const b = vis(this.card), j = b.indexOf(el); return dy ? b[j + dy] ?? el : null }   // BUG-339: the chooser has no columns (.sv-main / .sv-side are null: the press threw and nothing moved)
      if (!dy) return null
      const main = this.card.querySelector('.sv-main'), side = this.card.querySelector('.sv-side')
      const items = vis(side.contains(el) ? side : main)
      return lineStep(items, el, dy) ?? (items.includes(el) ? el : null)   // the ends hold (owner, 2026-11-15): ↑ at the top never wraps to the bottom
    }
    // isTrusted: menu-nav's highlight sends the item a synthetic mousemove (BUG-109) — that is the pad, not the pointer.
    this.screen.addEventListener('mousemove', (e) => { if (e.isTrusted) this._mouse = true })
    window.addEventListener('keydown', () => { this._mouse = false }, true)
  }

  /** The open tree item per level on this tab: Maintenance's and the Shop's are kept apart. */
  get path () { return this.paths[this.tab] ?? [] }
  set path (p) { this.paths[this.tab] = p }

  /** `name` is the shop's sign (POI name); `store` opens a storefront's shop (FEAT-104). */
  open (name, store = false) {
    this.isOpen = true
    this.name = name
    this.store = store
    this.tab = store ? 'shop' : 'maint'
    this.target = {}
    this.paths = {}
    this.leaving = null
    this.note = 0
    this.done = []
    this.choosing = this.jobs().length > 0   // FEAT-394 (DEC-700): live offers → the Shop / Jobs chooser first; none → the shop as ever
    this.screen.classList.add('open')
    this.screen.classList.toggle('store', !!store)
    if (!store) this.onView(true)
    this.render()
  }

  close () {
    if (!this.isOpen) return
    this.isOpen = false
    this._pv = null
    this.leaving = null
    this.msg = false; clearTimeout(this._msgTimer)
    this.service.close()   // a cart still full here (the truck towed off) is discarded
    this.screen.classList.remove('open')
    this.eatPreview(this._eatId = null)
    this.outlook(0)
    if (!this.store) this.onView(false)
  }

  /** Per frame: driving off closes it; the shelf item under the pointer (or the pad's highlight) is
   *  previewed on the truck, and moving off it puts the truck back. */
  update () {
    if (!this.isOpen) return
    if (!this.vehicleState.parked) { this.close(); return }
    if (this._head !== this._headHtml()) this.render()   // FEAT-400: the wallet or the clock moved under the open card (the last paycheck)
    // FEAT-411: the room left of the card, for the dyno panel (CSS above). Rects are viewport px; / the zoom (rect over layout
    // width) gives the card's own px. On change only: no style write per frame.
    const r = this.card.getBoundingClientRect(), free = Math.round(r.left / (r.width / (this.card.offsetWidth || r.width || 1)))
    if (free !== this._free) { this._free = free; this.screen.style.setProperty('--svc-free', `${free}px`); this.screen.classList.toggle('dy-under', free - 28 < 280) }
    // FEAT-411: the dyno's viewBox is scaled to the panel, so its ticks are sized in viewBox units to land at 12 px as drawn
    const dy = this.card.querySelector('.sv-dyno'), dyW = dy?.clientWidth
    if (dyW) { const fs = `${(Math.ceil(1200 * DYNO_BOX.W / dyW) / 100)}px`; if (dy.style.fontSize !== fs) dy.style.fontSize = fs }
    // FEAT-411: a shelf name wider than its row slides while hovered / pad-highlighted (CSS .sv-scroll; distance measured here)
    const rowEl = (this.tab === 'shop' ? (this._mouse ? [...this.card.querySelectorAll(':hover')].at(-1) : this.card.querySelector('.nav-focus')) : null)?.closest('.sv-line[data-slot]')
    if (rowEl !== this._slideRow) {
      const was = this._slideRow?.querySelector('.sv-clipbox')
      if (was) { was.classList.remove('sv-scroll'); was.querySelector('.sv-slide')?.getAnimations().forEach(x => x.cancel()) }
      this._slideRow = rowEl
      const nm = rowEl?.querySelector('.sv-clipbox'), over = nm ? nm.scrollWidth - nm.clientWidth : 0
      if (over > 0) {
        const move = over / 40, total = move + 0.5   // seconds
        nm.classList.add('sv-scroll')
        nm.querySelector('.sv-slide').animate([{ transform: 'translateX(0)', offset: 0 }, { transform: `translateX(-${over}px)`, offset: move / total }, { transform: `translateX(-${over}px)`, offset: 1 }],
          { duration: total * 1000, iterations: Infinity, easing: 'linear' })
      }
    }
    // FEAT-362: any shelf row under the pointer / highlight, food or not (the callback shows nothing for a non-food)
    const el = this.tab === 'shop' ? (this._mouse ? [...this.card.querySelectorAll(':hover')].at(-1) : this.card.querySelector('.nav-focus')) : null
    const eatId = el?.closest('[data-item]')?.dataset.item ?? null
    if (eatId !== this._eatId) this.eatPreview(this._eatId = eatId)   // on change only: the inventory's own hover shares the strip
    const want = this.tab === 'shop' ? this._previewWant() : null
    const key = want ? `${want.slot}:${want.socket}` : null
    if (key === this._pv) return
    this._pv = key
    if (want) this.service.preview(want.slot, want.socket)
    else this.service.unpreview()
  }

  /** The shelf item to preview and where: the corner button under the pointer / highlight, else the
   *  item's one socket, else (a tire or wheel) its worst corner. */
  _previewWant () {
    const el = this._mouse ? [...this.card.querySelectorAll(':hover')].at(-1) : this.card.querySelector('.nav-focus')
    const row = el?.closest('[data-slot]')
    const e = row && this.service.stock()[+row.dataset.slot]
    const sockets = e ? socketsFor(e.id) : []
    if (!sockets.length) return null
    return { slot: +row.dataset.slot, socket: el.closest('[data-socket]')?.dataset.socket ?? this._worst(sockets) }
  }

  /** The socket in the worst shape (a flat reads as nothing left). BUG-345: by condNow, the truck WITHOUT the previewed item. Read
   *  off the previewed truck, the corner just fitted was no longer the worst, so the look jumped to the next one and back, every frame. */
  _worst (sockets) {
    const c = (s) => this.service.condNow(s)
    return sockets.reduce((a, b) => c(b) < c(a) ? b : a)
  }

  /** The repair targets behind a repair key: `v:<track>` on the truck, `i:<index>` in the inventory. */
  _targets (key) {
    const [k, v] = key.split(':'), from = this._line(key)?.from
    if (k === 'w') return this.service.ownedWheelTargets(+v, from)   // FEAT-196: a mounted pair's wheel
    return k === 'v' ? this.service.targets(v, from) : this.service.ownedTargets(+v, from)
  }

  /** BUG-197: the cart line already repairing the part behind a repair key, or null. The bar then edits that line: it
   *  starts from the line's `from` and its select replaces the line (ServiceCenter.queueRepair). */
  _line (key) {
    const [k, v] = key.split(':')
    return k === 'v' ? this.service.repairLine('repair', v) : this.service.repairLine('repairOwned', +v, k === 'w')
  }

  /** The chosen target, kept on the list (default: as far as the bench goes). */
  _target (key) {
    const ts = this._targets(key)
    return ts.includes(this.target[key]) ? this.target[key] : ts.at(-1)
  }

  _onClick (e) {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const s = this.service
    s.unpreview()   // a real action never lands on a previewed truck
    this._pv = null
    const key = b.dataset.key
    this.note = 0
    // FEAT-212: every job goes on the cart (ServiceCenter.queue), named for its line. `inv(i)`: the inventory row's name.
    const inv = (i) => s.inventory.list()[+i]?.name, q = (m, args, label) => s.queue(m, args, label)
    const shelfItem = () => shelfName(s.stock()[+b.dataset.slot])
    switch (b.dataset.act) {
      case 'close': this.back(); return
      case 'jobs': this.leave(() => this.openJobs()); return
      case 'shop': this.choosing = false; this.render(); return   // FEAT-394: the chooser's Shop / Service & parts
      case 'checkout': {
        const done = fitNotes(s.fitDiff(), s.damage.manualBox)
        if (s.checkout()) {
          this.done = done; this.paths.shop = []; this._left()
          if (!this.isOpen && done.length) this.say(done.map(n => [n.name, n.cond, n.text].filter(Boolean).join(': ')).join(' '))
        }
        break
      }   // FEAT-384: quick add keeps the row open while adding; checking out closes it (the tutorial's locked send-off shelf relies on a shut row)
      case 'discard': s.discard(); this.paths.shop = []; this._left(); break
      case 'unqueue': this.note = s.remove(+b.dataset.line); if (/^\d+$/.test(this.paths.shop?.[0] ?? '') && !s.stock()[+this.paths.shop[0]]) this.paths.shop = []; break   // FEAT-384: the list's open row stays (× is the cart's); only a shelf slot that is gone has no row to keep
      case 'tab': this.tab = b.dataset.tab; break
      case 'node': { const d = +b.dataset.d; this.path = this.path[d] === b.dataset.id ? this.path.slice(0, d) : [...this.path.slice(0, d), b.dataset.id]; break }
      case 'diag': this.openDiagnostics(); return
      case 'align': q('align', [], 'Align all'); break
      case 'oil': q('changeOil', [], 'Oil change'); break
      case 'step': {
        const d = e.target.closest('.sel-prev') ? -1 : e.target.closest('.sel-next') ? 1 : 0
        const ts = this._targets(key)
        this.target[key] = ts[Math.max(0, Math.min(ts.length - 1, ts.indexOf(this._target(key)) + d))]
        break
      }
      case 'repair': {
        const [k, v] = key.split(':'), t = this._target(key), to = `to ${Math.round(t * 100)}%`
        // BUG-197: one line per part — a repair already on the cart is corrected, never doubled.
        if (k === 'v') s.queueRepair('repair', [v, t], v === 'diff' ? 'Change clutches' : `Repair ${TRACKS[v].label} ${to}`)
        else s.queueRepair('repairOwned', [+v, t, k === 'w'], `Repair ${inv(v)}${k === 'w' ? ' wheel' : ''} ${to}`)
        break
      }
      case 'patch': q('patch', [b.dataset.track], `Patch ${TRACKS[b.dataset.track].label}`); break
      case 'patchOwned': q('patchOwned', [+b.dataset.index], `Patch ${inv(b.dataset.index)}`); break
      case 'exchange': q('exchange', [+b.dataset.index, b.dataset.socket], `Fit ${inv(b.dataset.index)} · ${SLOTS[b.dataset.socket].name.toLowerCase()}`); break
      case 'swap': {   // the open path follows the tire to its new corner
        const [a, c] = [CORNERS[+b.dataset.a][0], CORNERS[+b.dataset.b][0]]
        if (q('swapCorners', [+b.dataset.a, +b.dataset.b], `Swap corners ${a} ↔ ${c}`)) this.path = this.path.map(id => id === a ? c : id)
        break
      }
      case 'sellOff': q('sellOwned', [+b.dataset.index], `Sell ${inv(b.dataset.index)}`); break   // FEAT-400: from the cart; the list's open row stays
      case 'sellOwned': q('sellOwned', [+b.dataset.index], `Sell ${inv(b.dataset.index)}`); this.path = []; break
      case 'split': q('split', [+b.dataset.index], `Split ${inv(b.dataset.index)}`); this.path = []; break
      case 'combine': q('combine', [+b.dataset.index, +b.dataset.with], `Mount ${inv(b.dataset.index)} + ${inv(b.dataset.with)}`); this.path = []; break
      case 'buy': q('buyAndFit', [+b.dataset.slot, b.dataset.socket], `Buy ${shelfItem()} · fit ${SLOTS[b.dataset.socket].name.toLowerCase()}`); this._keepOpen(b); break
      case 'eat': q('buyAndEat', [+b.dataset.slot], `Eat ${shelfItem()} here`); this._keepOpen(b); break
      case 'stow': q('buyToInventory', [+b.dataset.slot], `Buy ${shelfItem()}`); this._keepOpen(b); break
    }
    this.render()
  }

  /** FEAT-384: the cart's lines for DISPLAY, identical ones merged (same label, price and hours) with a count; the cart itself
   *  stays one entry per press, so checkout and the money see every unit. `last`: the newest entry's index (× takes that one out).
   *  A plain "Buy <item>" drops its verb: the cart is what you are buying. */
  _cartGroups () {
    const out = new Map()
    this.service.cart.forEach((l, j) => {
      const k = `${l.label}|${l.price - l.earn}|${l.hours}`, g = out.get(k) ?? { label: l.label, name: l.label.replace(/^Buy (?!.* · )/, ''), worse: l.worse, spare: l.spare, n: 0, price: 0, hours: 0 }
      g.n++; g.price += l.price - l.earn; g.hours += l.hours; g.last = j; g.off = this.service.offRow(l) ?? g.off
      out.set(k, g)
    })
    return [...out.values()]
  }

  /** FEAT-384 (quick add): after Add to cart the row stays open, so the next press adds another. A one-off item that sold
   *  out (the shelf slot is empty now) has no row left to hold open: the open path is dropped, never left to re-open on a new roll. */
  _keepOpen (b) { if (!this.service.stock()[+b.dataset.slot]) this.path = [] }

  /** FEAT-212: the player's way out — Esc / B, the back button, "go to jobs", the brake (main.js). With work in the cart
   *  it asks first: check out or discard, and `then` runs once one of them is done (no silent loss, no silent charge). */
  leave (then = () => {}, toChooser = false) {
    if (!this.isOpen) return
    if (!this.service.cart.length) {
      if (toChooser) { this.choosing = true; this.render() } else { this.close(); then() }
      return
    }
    this.leaving = then
    this._toChooser = toChooser
    // BUG-188: the line is a message, not a toggle — every press (re)shows it and it hides itself ~1 s later
    this.msg = true
    clearTimeout(this._msgTimer)
    this._msgTimer = setTimeout(() => { this.msg = false; this.render() }, 1000)
    this.render()
  }

  /** Esc / pad B: leaves, or with work in the cart re-shows the ask (never hides it early). */
  back () {
    // FEAT-394 (DEC-700): Back from the shop returns to the chooser (when there are offers); from the chooser it closes.
    this.leave(undefined, !this.choosing && this.jobs().length > 0)
  }

  /** The cart was checked out or discarded: an ask in progress finishes leaving. */
  _left () {
    const then = this.leaving
    if (!then) return
    this.leaving = null
    if (this._toChooser) { this._toChooser = false; this.choosing = true; this.render(); return }
    this.close(); then()
  }

  /** The card head's wallet and clock. */
  _headHtml () { return `$${formatMoney(this.service.money())}<br><span class="sv-clock">${formatDue(Math.floor(this.nowH() * 60) / 60)}</span>` }

  render () {
    if (!this.isOpen) return
    const s = this.service
    this._head = this._headHtml()
    const jobs = this.jobs()
    this.card.classList.toggle('choose', !!this.choosing)
    if (this.choosing) {
      // FEAT-394 (DEC-700): two big buttons. The count is the takeable offers; the auto shop names its shelf "Service & parts".
      this.card.innerHTML = `<div class="sv-head"><span class="sv-title">${this.name}</span></div>`
        + btn('shop', this.store ? 'Shop' : 'Service &amp; parts', true, '', ' sv-big') + btn('jobs', `Jobs (${jobs.length})`, true, '', ' sv-big') + BACK_BUTTON
      return
    }
    const tab = (id, label) => `<button class="sv-tab${this.tab === id ? ' on' : ''}" data-act="tab" data-tab="${id}">${label}</button>`
    const [lines, foot] = this._cart(), top = this.card.querySelector('.sv-body')?.scrollTop ?? 0, cartTop = this.card.querySelector('.sv-cartlines')?.scrollTop ?? 0
    this.card.innerHTML = `<div class="sv-cols"><div class="sv-main">`
      // BUG-355 (DEC-165): the head and the tabs sit above the scroller, never in it: the wallet is always in view, and the list's
      // first row is its scroller's first button again, so the pad's walk up ends at the list's very top (menu-nav.js scrollToItem).
      + `<div class="sv-head"><span class="sv-title">${this.name}${this.store ? '' : ' · service'}</span>`
      + `<span class="sv-wallet">${this._head}</span>`
      + `</div>`
      + `<div class="sv-tabs">${this.store ? tab('shop', 'Shop') : tab('maint', 'Maintenance') + tab('shop', 'Shop')}</div>`
      + `<div class="sv-body">` + (this.tab === 'maint' ? this._maintenance() : this._shop())
      + `</div>`
      + BACK_BUTTON   // the card's way out (owner, 2026-10-21: replaces the corner ×)
      + `</div><div class="sv-side"><div class="sv-cartlines">${lines}</div>${foot}</div></div>`
      + this._dynoPanel()
    this.card.querySelector('.sv-cartlines').scrollTop = cartTop
    this.card.querySelector('.sv-body').scrollTop = top   // a click re-renders the body: it stays where it was scrolled
  }

  /** FEAT-411: the truck's fitted set as the dyno reads it (an empty engine socket is the stock engine). */
  _fittedNow () { return { ...runParts.fitted, engine: runParts.fitted.engine ?? stockPart('engine') } }

  /** FEAT-411: the dyno panel left of the card, while the Shop tab's open shelf row is a power item; else nothing. */
  _dynoPanel () {
    if (this.tab !== 'shop' || this.path[0] == null) return ''
    const id = this.service.stock()[+this.path[0]]?.id
    return isPowerMod(id) ? `<div class="sv-dypanel">${dynoHtml(id, this._fittedNow())}</div>` : ''
  }

  // ── The cart (FEAT-212) ────────────────────────────────────────────────────────────────────────

  /** Under every tab while it holds work: each line with its price and hours and its × (take it out), then — pinned to
   *  the card's foot, below the scrolling body, so a long tree never scrolls it away — the subtotal in money and time and
   *  the two ways out of it. Short of the wallet, or with something that has no slot (DEC-970), checkout waits (adding never does). Returns [the lines, the foot]. */
  _cart () {
    const s = this.service
    if (!s.cart.length) { this.outlook(0); return [`<div class="sv-slot"><div class="sv-slothead">Cart</div>${this.done.length ? '' : dim('Nothing yet.')}</div>` + this._doneHtml(), ''] }
    this.done = []
    const t = s.total(), short = s.short(), warn = this.outlook(t.hours)
    return [`<div class="sv-slot"><div class="sv-slothead">Cart <span class="sv-desc">· paid and done at checkout</span></div>`
      + this._cartGroups().map(g => `<div class="sv-row"><span class="sv-name" title="${g.label}">${g.name}${g.n > 1 ? ` ×${g.n}` : ''}</span>`
        + `<span class="sv-cost">${cost(g.price, g.hours)}</span>`
        + btn('unqueue', '×', true, `data-line="${g.last}" title="${g.n > 1 ? 'take one out' : 'take it out'}"`) + `</div>`
        + (g.worse ? `<div class="sv-row"><span class="sv-name sv-warn">more worn than the one it replaces</span></div>` : '')
        + (g.spare ? `<div class="sv-row"><span class="sv-name sv-warn">${spareLine(g.spare)}</span></div>` : '')
        + this._offHtml(g.off)).join('')
      + (this.note ? dim(`${this.note} more came out with it: ${this.note > 1 ? 'they' : 'it'} needed it.`) : '') + `</div>`,
      `<div class="sv-foot"><div class="sv-row"><span class="sv-name">Subtotal</span><span class="sv-cost sv-total">${cost(t.price, t.hours)}</span></div>`
      + (warn ? `<div class="sv-flat">${warn}</div>` : '')
      + (short > 0 ? `<div class="sv-flat">$${formatMoney(short)} short</div>` : '')
      + (s.noRoom?.length ? `<div class="sv-flat">${noRoomLine(s.noRoom, this.store)}</div>` : '')
      + (this.leaving && this.msg ? `<div class="sv-desc">Check out or discard before you leave.</div>` : '')
      + `<div class="sv-row"><span class="sv-acts">${btn('checkout', 'check out', short <= 0 && !s.noRoom?.length, '', ' ok')}${btn('discard', 'discard', true, '', ' bad')}</span></div></div>`]
  }

  /** FEAT-400: the part a cart line takes off goes in the inventory (owner 11-04: no prompt): the cart says so, and sells it in one press. */
  _offHtml (r) {
    if (!r) return ''
    const full = this.service.noRoom?.some(x => x.index === r.index)   // DEC-970: it has no slot; the sell button is the way through
    return `<div class="sv-row"><span class="sv-name ${full ? 'sv-warn' : 'sv-desc'}">${full ? 'no room in inventory' : 'goes in your inventory'}: ${r.name}${r.flat ? ', flat' : `, ${Math.round((r.cond ?? 1) * 100)}%`}</span>`
      + (this.store ? '' : btn('sellOff', `sell $${formatMoney(this.service.ownedValue(r))}`, true, `data-index="${r.index}"`)) + `</div>`
  }

  /** FEAT-400: what the last checkout's fits changed (fitNotes), where the cart was. */
  _doneHtml () {
    if (!this.done.length) return ''
    return `<div class="sv-slot"><div class="sv-slothead">Fitted</div>` + this.done.map(n =>
      `<div class="sv-row"><span class="sv-name">${n.name}</span><span class="sv-desc">${n.cond}</span></div>`
      + (n.text ? `<div class="sv-desc">${n.text}</div>` : '')).join('') + `</div>`
  }

  // ── Maintenance (FEAT-212) ─────────────────────────────────────────────────────────────────────

  /** The tree, in the owner's outline order (the ticket's plan maps each line). Hidden until the game has
   *  it: a tire-only or wheel-only corner swap, the cold air intake's clean. */
  _maintenance () {
    const s = this.service, d = s.damage
    const sw = ['swap'], sr = ['swap', 'repair'], rs = ['repair', 'swap']
    const oil = s.oilQuote(), clutch = s.repairQuote('diff', 1)
    const tree = [
      `<button class="sv-line" data-act="diag"><span class="sv-name">▸ Vehicle Diagnostics</span></button>`,
      node('twbs', 'Tires, Wheels, Brakes and Suspension', [
        node('tw', 'Tires and Wheels', [this._alignment(), ...CORNERS.map((_, i) => this._corner(i))]),
        node('brakes', 'Brakes', AXLES.map(a => this._part(a, a, { socket: 'brakes' + a, track: 'brake' + a, acts: sw }))),
        node('susp', 'Suspension', [
          node('springs', 'Springs', AXLES.map(a => this._part(a, a, { socket: 'springs' + a, track: 'spring' + a, acts: sr }))),
          node('dampers', 'Dampers', AXLES.map(a => this._part(a, a, { socket: 'dampers' + a, track: 'damper' + a, acts: sr }))),
          node('arb', 'Roll bars', AXLES.map(a => this._part(a, a, { socket: 'arb' + a, acts: sw }))),
          this._part('lift', 'Lift', { socket: 'lift', acts: sw }),
        ]),
      ]),
      node('engine', 'Engine and Cooling', [
        this._part('filter', 'Air filter', { socket: 'airFilter', track: 'airFilter', acts: sw }),
        this._part('radiator', 'Radiator', { socket: 'radiator', track: 'radiator', acts: rs }),
        this._part('engine', 'Engine', { socket: 'engine', track: 'engine', acts: rs, c: Math.min(d.get('engine'), d.get('oil')),   // old oil bands its section
          sub: pctIn('air filter life', d.get('airFilter')) + ' · ' + pctIn('oil life', d.get('oil')),   // own line under the title; the row's bar is the engine's condition
          pre: [this._act('Oil change', oil, btn('oil', 'change', d.get('oil') < 1, '', ' ok'))] }),
        // FEAT-325: the power mods, every socket data/parts.js marks `mod` (the Bolt-ons pattern).
        node('mods', 'Power mods', Object.keys(SLOTS).filter(k => SLOTS[k].mod).map(k => this._part(k, SLOTS[k].name, { socket: k, acts: sw })),
          `<span class="sv-desc">${Math.round(peakHp(this._fittedNow()))} hp</span>`),   // FEAT-411: the truck's peak power as it stands
      ]),
      node('drive', 'Drivetrain', [
        // The outline lists no action under the transmission; its rebuild stays, or synchro wear could never be fixed.
        ...(d.manualBox ? [this._part('trans', 'Transmission', { track: 'transmission', acts: ['repair'] })] : []),
        this._part('diff', 'Rear differential', { socket: 'diff', track: d.clutchDiff ? 'diff' : null, acts: sw,
          pre: d.clutchDiff ? [this._act('Change clutches', clutch, btn('repair', 'change', s.targets('diff').length > 0, 'data-key="v:diff"', ' ok'))] : [] }),
        this._part('axle', 'Final drive', { socket: 'axle', acts: sw }),
      ]),
      node('body', 'Headlights and Body Panels', [
        node('lights', 'Headlights', [['L', 'Left'], ['R', 'Right']].map(([k, l]) => this._part(k, l, { socket: 'headlight' + k, track: 'headlight' + k, acts: sw }))),
        node('panels', 'Body Panels', ['Front', 'Left', 'Right', 'Rear'].map(k => this._part(k, k, { track: 'armor' + k, acts: ['repair'] }))),
      ]),
      // FEAT-204: the bolt-ons, every socket data/parts.js marks `bolton`.
      node('boltons', 'Bolt-ons', Object.keys(SLOTS).filter(k => SLOTS[k].bolton).map(k => this._part(k, SLOTS[k].name, { socket: k, acts: sw }))),
    ]
    return `<div class="sv-tree">${this._level(tree, 0)}</div>`
  }

  /** One level of the tree: each item a single button (one pad stop), the open one's kids under it. Every
   *  label wears the band of the worst part under it (FEAT-244). */
  _level (items, depth) {
    return items.map(n => {
      if (typeof n === 'string') return n
      const open = this.path[depth] === n.id
      const band = n.c != null ? ` style="color:${bandColor(n.c)}"` : ''
      return `<button class="sv-line${open ? ' on' : ''}" data-act="node" data-d="${depth}" data-id="${n.id}"${n.attrs ?? ''}>`
        + `<span class="sv-name"${band}>${open ? '▾' : '▸'} ${n.label}</span>${n.info}</button>`
        + (open ? `<div class="sv-kids">${depth && NODE_INFO[n.id] ? this._infoRow(NODE_INFO[n.id]) : ''}${this._level(n.kids, depth + 1)}</div>` : '')
    }).join('')
  }

  /** FEAT-213: the (i) button of an open part (a pad stop), and its text under it while it is hovered or highlighted. */
  _infoRow (k) {
    return `<button class="sv-line sv-ibtn" aria-label="About"><span class="sv-i">(i)</span></button><div class="sv-info">${infoHtml(k, DAMAGE_PARAMS)}</div>`
  }

  /** An action row: what it does, its price and hours, its one button. */
  _act (name, q, button) {
    return `<div class="sv-row"><span class="sv-name">${name}</span><span class="sv-cost">${cost(q.price, q.hours)}</span>${button}</div>`
  }

  /** A part on the truck: its bar when it wears (a flat reads as nothing left), the fitted part's name when
   *  it isn't factory, then `pre` rows and its `acts` in order ('swap' with inventory, 'repair'). */
  _part (id, label, { socket = null, track = null, acts = [], pre = [], info = '', sub = '', c = null }) {
    const d = this.service.damage, flat = !!track && isFlat(d, track), part = socket && this.service.parts.fitted(socket)
    const name = part && (!PARTS[part].stock || !track) ? ` <span class="sv-desc">${PARTS[part].name}</span>` : ''   // no bar: the name is the state
    const kids = [...pre, ...acts.map(a => a === 'swap' ? this._swapNode(socket) : this._repairNode(track)).filter(Boolean)]
    return node(id, label + name + (sub ? `<span class="sv-sub">${sub}</span>` : ''), kids, (flat ? '<span class="sv-flat">flat</span>' : '') + info + (track ? bar(d.get(track), flat) : ''), c ?? (track ? (flat ? 0 : d.get(track)) : null))
  }

  /** Repair, for a repairable class; none for a replace-only one or a collapsed (scrap) wheel. */
  _repairNode (track) {
    const s = this.service, cls = TRACKS[track].cls
    if (!REPAIRS[cls] || (cls === 'wheel' && s.damage.get(track) <= 0)) return null
    const from = this._line(`v:${track}`)?.from ?? s.damage.get(track)   // BUG-197: a queued repair is edited from where it began
    return node('repair', 'Repair', [this._repair(`v:${track}`, from, (t) => s.repairQuote(track, t, from))])
  }

  /** Swap with inventory: the parts you carry that fit `socket` (never shop stock). `loose`: a wheel takes
   *  only a loose wheel; on a tire a mounted pair swaps whole. None: the owner's line. */
  _swapNode (socket, loose = false) {
    const s = this.service
    const opts = s.exchangeOptions(socket).filter(r => !loose || !PARTS[r.id]?.mounted)
    return node('swap', 'Swap with inventory', opts.length ? opts.map(r => {
      const q = s.fitLabour(r.id, socket)
      return `<div class="sv-row">${chip(r.id)}<span class="sv-name">${r.name}${mountedTire(r)}</span>${bar(r.cond ?? 1)}<span class="sv-cost">${cost(q.price, q.hours)}</span>`
        + btn('exchange', 'swap', true, `data-index="${r.index}" data-socket="${socket}"`) + `</div>`
    }) : [dim('No appropriate replacement in inventory.')])   // owner's words, 2026-11-13
  }

  /** Alignment: the four corners in a 2×2 chart (as they sit on the truck), then the one job for all four. */
  _alignment () {
    const s = this.service, q = s.alignQuote(), cs = CORNERS.map(([c]) => s.damage.get('align' + c)), worst = Math.min(...cs)
    return node('align', 'Alignment', [
      `<div class="sv-grid">${CORNERS.map(([c], i) => `<span class="sv-cond"><span class="sv-name">${c}</span>${bar(cs[i])}</span>`).join('')}</div>`,
      this._act('Align all', q, btn('align', 'align', s.bent(), '', ' ok')),
    ], bar(worst), worst)
  }

  /** A corner: its tire's and wheel's conditions on one line (a flat, a collapsed wheel), then Swap with
   *  corner (FEAT-196: the two mounted pairs trade), its Tire and its Wheel. */
  _corner (i) {
    const s = this.service, d = s.damage, [c, label] = CORNERS[i]
    const tire = 'tire' + c, wheel = 'wheel' + c, flat = d.flat[i], tc = d.get(tire), wc = d.get(wheel)
    const swap = s.cornerSwapQuote(), patch = s.patchQuote()
    const tag = (flat ? '<span class="sv-flat">flat</span>' : '') + (wc <= 0 ? '<span class="sv-flat">wheel failed</span>' : '')
    // FEAT-262 (owner, 2026-11-17): the corner line names the tire on it, the part's own name (Old / Standard / Sport / ...), stock or not.
    const fitted = s.parts.fitted(tire)
    return node(c, label + (fitted ? ` <span class="sv-desc">${PARTS[fitted].name}</span>` : ''), [
      node('corner', 'Swap with corner', CORNERS.flatMap(([o, ol], to) => to === i ? [] : [
        `<div class="sv-row"><span class="sv-name">${ol}</span>${pctIn('T', d.get('tire' + o), d.flat[to])}${pctIn('W', d.get('wheel' + o))}`
        + `<span class="sv-cost">${cost(swap.price, swap.hours)}</span>` + btn('swap', 'swap', true, `data-a="${i}" data-b="${to}"`) + `</div>`])),
      node('tire', 'Tire', [this._swapNode(tire),
        ...(flat ? [this._act('Patch <span class="sv-desc">the hole, not the wear</span>', patch, btn('patch', 'patch', true, `data-track="${tire}"`, ' ok'))] : [])],
        (flat ? '<span class="sv-flat">flat</span>' : '') + bar(tc, flat), flat ? 0 : tc),
      node('wheel', 'Wheel', [this._swapNode(wheel, true), this._repairNode(wheel)].filter(Boolean),
        (wc <= 0 ? '<span class="sv-flat">failed</span>' : '') + bar(wc), wc),
    ], tag + pctIn('T', tc, flat) + pctIn('W', wc), Math.min(flat ? 0 : tc, wc))
  }

  /** The repair stepper: ◀ bar ▶ (←/→ and the D-pad step it through menu-nav's .sel-prev / .sel-next),
   *  then the live price and the confirm button. Nothing to do at or above the bench's cap. */
  _repair (key, cond, quote) {
    if (!this._targets(key).length) return dim(`Cannot repair above ${Math.round(REPAIR_CAP * 100)}%.`)   // owner's words, 2026-11-05
    const t = this._target(key), q = quote(t)
    return `<button class="sv-step" data-act="step" data-key="${key}" title="← → set how far">`
      + `<i class="sel-prev">◀</i>${hbar(cond, t)}<i class="sel-next">▶</i>`
      + `<span class="sv-pct">${Math.round(cond * 100)}% → ${Math.round(t * 100)}%</span></button>`
      + `<div class="sv-row"><span class="sv-name sv-desc">You can only repair to ${Math.round(REPAIR_CAP * 100)}%, otherwise fit a new component.</span>`
      + `<span class="sv-cost">${cost(q.price, q.hours)}</span>`
      + btn('repair', 'repair', true, `data-key="${key}"`, ' ok') + `</div>`
  }

  // ── Shop (FEAT-212) ────────────────────────────────────────────────────────────────────────────

  /** The shelf as one level of the tree: a row per item (one pad stop), open = its description and its options. */
  _shop () {
    const s = this.service, now = this.nowH()
    // R-24 (owner, 2026-10-24): "For sale", and when the next item lands.
    const nxt = s.nextStock?.()
    // "Just a list of parts" (owner, 2026-11-13): an empty slot is no row; the head says when the next item lands.
    const rows = s.stock().flatMap((e, i) => !e ? []
      : [Object.assign(node(String(i), chip(e.id) + '<span class="sv-clipbox"><span class="sv-slide">' + shelfName(e) + mountedTire(e) + (isPowerMod(e.id) ? ` <span class="sv-desc">${hpFigure(e.id, this._fittedNow())}${this._replaces(e.id) ? `, replaces the ${this._replaces(e.id)}` : ''}</span>` : '') + '</span>'
        + (this.service.wanted?.(e.id) ? `<span class="sv-sub sv-desc sv-free">${this.service.wanted(e.id)}</span>` : '') + '</span>', [this._buyOpts(e, i)], this._shelfInfo(e, i, now)), { attrs: ` data-slot="${i}" data-item="${e.id}"` })])   // data-item: the tutorial's shop lesson (FEAT-288 P3b)
    return `<div class="sv-slot"><div class="sv-slothead">For sale${nxt ? ` <span class="sv-desc">· new stock in ${nxt}</span>` : ''}</div>`
      + this._level(rows, 0) + `</div>` + (this.store ? '' : this._myItems())
  }

  /** A closed shelf row's columns (owner, 2026-11-13): condition (a mounted tire: its tire's and its wheel's, the
   *  wheel new), price, how long before it's gone. An item with no condition leaves its column blank. */
  _shelfInfo (e, i, now) {
    const cond = e.cond === null ? '' : PARTS[e.id]?.mounted ? pctIn('T', e.cond) + pctIn('W', 1) : bar(e.cond)
    // the tutorial's tire (FEAT-184): free, and who pays, in the price's and the time's columns; never a bare $0.00
    if (this.service.onMom?.(e.id, 'part')) return `<span class="sv-cond sv-ccol">${cond}</span><b class="sv-desc sv-each sv-free">free</b><b class="sv-desc sv-left sv-free">from Mom</b>`
    return `<span class="sv-cond sv-ccol">${cond}</span><span class="sv-desc sv-each">$${formatMoney(this.service.shelfPrice(i))}</span>`
      + `<span class="sv-desc sv-left">${e.expiresAt === Infinity ? 'always' : `${formatGameDuration(e.expiresAt - now)} left`}</span>`
  }

  /** FEAT-400: what fitting shelf entry `e` takes off, condition against condition ("On the truck: front 62% rear 71% · this
   *  one 41%"), then the part it replaces when that is not the stock one. An untracked socket has no wear to compare. */
  _against (e, all) {
    const s = this.service, d = s.damage, many = all.length > 1
    // a cart line is on the truck already, unpaid: those sockets say nothing of the truck
    const sockets = all.filter(k => !(s.parts.fitted(k) === e.id && s.cart?.some(l => l.fits?.includes(k))))
    if (all.length && !sockets.length) return `<div class="sv-row"><span class="sv-name sv-desc">This is in your cart.</span></div>`
    const worn = sockets.filter(k => SLOTS[k].tracks.length)
    const have = haveLine(sockets, sockets.filter(k => s.parts.fitted(k) === e.id), k => SLOTS[k].tracks.length > 0 && (e.cond ?? 1) > s.condNow(k))
    const spare = s.betterTire(e.id, e.cond), swaps = this._replaces(e.id), less = worn.filter(k => (e.cond ?? 1) < s.condNow(k))
    return (worn.length ? `<div class="sv-row"><span class="sv-name sv-desc">On the truck: ${worn.map(k => { const t = SLOTS[k].tracks[0], n = many ? where(k) : ''
      return isFlat(d, t) ? `<span class="sv-flat">${n} flat</span>` : pctIn(n, s.parts.condOf(k)) }).join(' ')} · ${pctIn('this one', e.cond ?? 1)}</span></div>` : '')
      + (less.length ? `<div class="sv-row"><span class="sv-name sv-warn">${less.length < worn.length ? `More worn than your ${less.map(where).join(', ')}.` : 'More worn than the one on the truck.'}</span></div>` : '')   // FEAT-400
      + (have ? `<div class="sv-row"><span class="sv-name sv-warn">${have}</span></div>` : '')
      + (spare ? `<div class="sv-row"><span class="sv-name sv-warn">${spareLine(spare)}</span></div>` : '')
      + (PARTS[e.id]?.manualOnly && !d.manualBox ? `<div class="sv-row"><span class="sv-name sv-warn">${AUTO_NOTHING}</span></div>` : '')
      + (swaps ? `<div class="sv-row"><span class="sv-name sv-desc">Replaces the ${swaps}.</span></div>` : '')
  }

  /** The non-stock part (or parts, an axle each) that fitting `id` would take off, by name, or ''. A tire's corners say theirs
   *  on the Maintenance tab; the same part again replaces nothing. */
  _replaces (id) {
    const sockets = socketsFor(id)
    if (sockets.length > 2) return ''
    const names = sockets.map(k => this.service.parts.fitted(k)).filter(f => f && f !== id && !PARTS[f].stock && PARTS[f].price > 0).map(f => PARTS[f].name.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()))
    return [...new Set(names)].join(' or the ')
  }

  /** An open shelf row: the two-line description, then each way to buy it with its price and hours. Landing 3 (the
   *  cart) swaps these buttons' action for "add to cart"; until then they buy as they are pressed. `data-slot`:
   *  the pointer anywhere on it keeps the preview on. */
  _buyOpts (e, i) {
    const s = this.service, sockets = socketsFor(e.id)
    const fitQ = sockets.length && s.buyQuote(i, sockets[0]), carry = s.buyQuote(i)
    const why = s.locked?.(e) ?? null, ok = !why   // DEC-356: a row the shop will not sell now (main.js says why), its buttons off
    // The inventory's too-full warning (BUG-211), counting the meals already in the cart: they are eaten in one go.
    const meal = ITEMS[e.id]?.eatIn ? s.mealNote?.(ITEMS[e.id].satiety + s.cart.reduce((h, l) => h + l.eat, 0)) : null
    return `<div data-slot="${i}" data-item="${e.id}"><div class="sv-row"><span class="sv-name sv-desc sv-clamp">${PARTS[e.id]?.desc ?? ITEMS[e.id].desc}</span></div>`   // the row's padding: as My items' first line
      + (why ? `<div class="sv-row"><span class="sv-name sv-desc">${why}</span></div>` : '')
      + (PARTS[e.id]?.mounted ? pairRows(e) : '')
      + this._against(e, sockets)
      + (sockets.length ? this._act('Fit on the truck', fitQ, sockets.length > 1   // a tire or wheel names its corner
        ? sockets.map(sk => btn('buy', where(sk), ok, `data-slot="${i}" data-socket="${sk}"`)).join(' ')
        : btn('buy', 'add to cart', ok, `data-slot="${i}" data-socket="${sockets[0]}"`, ' ok')) : '')
      + (meal ? `<div class="sv-row"><span class="sv-name sv-desc">${meal}</span></div>` : '')
      + (ITEMS[e.id]?.eatIn ? this._act('Eat here', carry, btn('eat', 'add to cart', ok, `data-slot="${i}"`, ' ok'))
        : this._act('Into the inventory', carry, btn('stow', 'add to cart', ok, `data-slot="${i}"`, sockets.length ? '' : ' ok'))) + `</div>`
  }

  /** My Items (owner, 2026-11-14: "match what you did on the maintenance tab"): the parts you carry as rows of the same
   *  tree, sharing the shelf's one open row. Closed: name and condition (a mounted pair: T and W). Open: the pair's two
   *  parts, then sell, split, combine (the partners), repair (FEAT-196: a mounted pair's wheel too) and patch. */
  _myItems () {
    const s = this.service
    const owned = s.inventory.list().filter(r => r.kind === 'part')
    const head = `<div class="sv-slot"><div class="sv-slothead">My items</div>`
    if (!owned.length) return head + dim('You carry no parts.') + `</div>`
    const bq = s.beadQuote()
    const rows = owned.map(r => {
      const key = `i:${r.index}`, cond = r.cond ?? 1, m = PARTS[r.id].mounted, wc = r.wheelCond ?? 1
      const fromI = this._line(key)?.from ?? cond, fromW = this._line(`w:${r.index}`)?.from ?? wc   // BUG-197
      const flat = r.flat ? '<span class="sv-flat">flat</span>' : ''
      const partners = s.combineOptions(r.index)
      const kids = [
        // A mounted tire shows its two parts, each with its own wear (owner, 2026-10-23).
        ...(m ? [pairRows(r)] : []),
        this._act('Sell it to the shop', { price: -s.ownedValue(r), hours: 0 }, btn('sellOwned', 'sell', true, `data-index="${r.index}"`)),
        ...(m ? [this._act('Split into tire and wheel', bq, btn('split', 'split', true, `data-index="${r.index}"`, ' ok'))] : []),
        ...(partners.length ? [node('combine', 'Combine', partners.map(p => `<div class="sv-row">${chip(p.id)}<span class="sv-name">${p.name}</span>`
          + (p.flat ? '<span class="sv-flat">flat</span>' : '') + bar(p.cond ?? 1, p.flat) + `<span class="sv-cost">${cost(bq.price, bq.hours)}</span>`
          + btn('combine', 'combine', true, `data-index="${r.index}" data-with="${p.index}"`, ' ok') + `</div>`))] : []),
        ...(this._targets(key).length ? [node('repair', 'Repair', [this._repair(key, fromI, (t) => s.ownedQuote(r.index, t, false, fromI))])] : []),
        ...(m && this._targets(`w:${r.index}`).length ? [node('wheel', 'Repair the wheel', [this._repair(`w:${r.index}`, fromW, (t) => s.ownedQuote(r.index, t, true, fromW))])] : []),
        ...(r.flat ? [this._act('Patch the flat', s.patchQuote(), btn('patchOwned', 'patch', true, `data-index="${r.index}"`, ' ok'))] : []),
      ]
      return node('i' + r.index, chip(r.id) + r.name + mountedTire(r), kids, m ? pctIn('T', cond, r.flat) + pctIn('W', wc) : flat + bar(cond, r.flat), Math.min(r.flat ? 0 : cond, m ? wc : 1))
    })
    return head + this._level(rows, 0) + `</div>`
  }
}
