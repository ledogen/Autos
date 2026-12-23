// ── SM-3: the Recovery card — what you can do about the truck from where it stands ───────────────
//
// DESIGN.md "Death & the tow decision": a survivable breakdown is a PREDICAMENT, not a fail state —
// fix it here, limp it to a shop, or pay for a tow. Only can't-continue AND can't-afford ends the run
// (SM-INV-1, "you broke down").
//
//   CAN'T CONTINUE  FEAT-162 (owner, 2026-11-06), any of:
//                   · out of fuel with no gas can aboard;
//                   · the engine seized (its track at exactly 0, ignition.js seized) — a worn one
//                     still starts, gutless;
//                   · a wheel collapsed (damage.js collapsed) and no spare left to put on it — a flat
//                     still drives (FEAT-94) until its rim gives out;
//                   · on its side or roof with no hi-lift jack aboard.
//   OPTIONS         the tows (owner, 2026-10-20): to the nearest gas station when dry, to the nearest
//                   service center any time, each with its distance and cost; and the mobile tire
//                   service (FEAT-162 amendment 5) for a flat, a ruined tire or a collapsed wheel.
//                   Pouring the gas can, fitting the spare and plugging a tire are the inventory screen's.
//   THE END         can't continue, and no option that cures it is affordable: the run ends by itself
//                   ("You broke down.", SM-INV-1) — main.js, once the truck is at rest.
//
// Roadside tire work (owner, 2026-10-21; the factory jack and the bike pump are always aboard):
//   SPARE   2 h, less with tools (spareFitHours). The spare goes on the corner the player picks, tire AND wheel (it is a mounted
//           pair, carried in the inventory). Any corner, flat or not (owner, 2026-10-22: "swap any
//           tire for any reason at any time"); the pair that comes off goes into the inventory still
//           mounted, flat if it was.
//   PLUG    one plug per kit, on a flat corner or a flat tire in the inventory, whichever the player
//           picks. It fixes the hole, not the wear: the tire keeps its condition. Then the air: 2 h
//           by hand with the pump, 30 min with a compressor — each the WHOLE stop, plug included.
//   SWAP    two corners trade wheels, no spare: twice a spare change (swapCorners, FEAT-177), from the damage screen.
//   The player picks on the damage screen's pictogram (DamageScreen.pick), which shows each corner's
//   tire, wheel and flat, and the time, before a confirm.
//
// Field repairs (items.md §7, owner 2026-10-20/21): zip ties and duct tape, each use a 15 min stop on
// one part picked the same way (FIELD_REPAIR). The jerry can pours like the emergency gas (pourCan).
//
// The chip shows whenever the truck is parked in a story run — a tow is a phone call, not an event —
// and the card lists what fits the moment. Pure: main.js supplies the state and owns the DOM.


import { PARTS, SLOTS, REPAIR_CAP, HUB, BEAD, PATCH, stockPart } from '../data/parts.js'
import { ITEMS } from '../data/items.js'
import { TIRE_IDS, WHEEL_IDS } from './damage.js'
import { runLog } from './run-log.js'   // FEAT-242: the opt-in run log (every hook is behind runLog.on)

/**
 * Hours to change a tire for the spare (FEAT-203, DEC-105): 2 h with the factory jack and wrench; the
 * tire iron takes 30 min off and the floor jack (quickJack) 1 h (owner, 2026-11-15) — 30 min with both. Neither
 * the jack nor the compressor shortens a plug: "you don't need to jack to plug" (owner).
 */
export const spareFitHours = (inventory) => {
  const has = (id) => inventory.list().some(r => r.id === id)
  return 2 - (has('tireIron') ? 0.5 : 0) - (has('quickJack') ? 1 : 0)
}
export const PLUG_H = { pump: 2, compressor: 0.5 }          // the whole stop, by how the tire is aired up

/**
 * @param {object} s
 *   dry, gasCan, seized, hiLift   booleans
 *   rolled                    0 on its wheels, ±1 on a side, 2 on its roof (hilift.js basin)
 *   flats, collapsed          corner indices (0=FL 1=FR 2=RL 3=RR): the flat tires, the collapsed wheels
 *   spares                    mounted tires aboard that can go on (a sound wheel; air, or a plug kit for it)
 *   money                     the wallet
 *   fuelDelivery              { price, km, hours } of a fill-in-place, cheaper than both tows, or null
 *   fuelTow, shopTow          { price, km, hours } to the nearest gas station / service center, or null
 *   tireService               tireServiceQuote(), or null
 *   atShop                    parked at a service center: { seized, wheel }, the least its bench or shelf
 *                             charges to cure a seized engine, and to put on one wheel; else null
 *   atPump                    in an open pump's zone: { price }, the least fuel worth pumping; else null
 * @returns {{ head: string, why: string[], stuck: boolean, opts: Array<{act, enabled, tow}>, canEnd: boolean, cure: object|null, call: boolean }}
 *   why     what strands the truck: 'dry' · 'seized' · 'wheel' · 'rolled' (empty: it can go on)
 *   cure    the cheapest set of options that between them cure every `why`: { acts, price }, or null
 *   canEnd  stuck, and the wallet can't cover `cure`
 *   call    stuck, and the affordable cure takes a phone call (not only the bench or the pump it stands at): the card stays
 *           up on a POI's ground too, or a truck stuck there would have neither a way out nor an ending
 */
export function recoveryCard (s) {
  const why = []
  if (s.dry && !s.gasCan) why.push('dry')
  if (s.seized) why.push('seized')
  if (s.collapsed.length > s.spares) why.push('wheel')
  if (s.rolled && !s.hiLift) why.push('rolled')
  const words = { dry: 'out of fuel', seized: 'the engine seized', wheel: 'a wheel gave out', rolled: s.rolled === 2 ? 'on its roof' : 'on its side' }
  const head = words[why[0]] ?? (s.dry ? words.dry : s.collapsed.length ? words.wheel : s.flats.length ? 'flat tire' : 'roadside')
  // What each one cures: the service center takes anything but a dry tank (it sells no fuel), the pump only the tank, the tire service
  // only the wheels — and a tow truck sets a rolled truck back on its wheels wherever it takes it.
  const opts = []
  const opt = (act, tow, cures) => opts.push({ act, tow, cures, enabled: s.money + 1e-9 >= tow.price })
  if (s.dry && s.fuelDelivery) opt('fuelDelivery', s.fuelDelivery, ['dry'])   // FEAT-370 (DEC-654): the tank only, the truck stays
  if (s.dry && s.fuelTow) opt('towFuel', s.fuelTow, ['dry', 'rolled'])
  // Parked at the shop already, the "tow" there is 0 km and cures nothing but a roll; its own bench and
  // shelf are the cure [DEFAULT — the orchestrator's reading of the owner's rule, 2026-11-06; the owner can
  // overrule]. So on the lift it is offered to a rolled truck only.
  if (s.shopTow && !(s.atShop && !s.rolled)) opt('towShop', s.shopTow, s.atShop ? ['rolled'] : ['seized', 'wheel', 'rolled'])
  if (s.tireService) opt('tireService', s.tireService, ['wheel'])
  const wheels = Math.max(0, s.collapsed.length - s.spares)
  if (s.atShop && (s.seized || wheels)) opt('shopFix', { price: (s.seized ? s.atShop.seized : 0) + wheels * s.atShop.wheel }, ['seized', 'wheel'])
  if (s.dry && s.atPump && s.money + 1e-9 >= s.atPump.price) opt('pump', s.atPump, ['dry'])   // only when it can be bought: broke, the ending names the delivery
  // Between them: dry with a collapsed wheel is the fuel tow AND the tire service. A handful of options — try every set.
  let cure = null
  for (let m = 1; m < 1 << opts.length; m++) {
    const set = opts.filter((_, i) => m >> i & 1)
    if (!why.every(w => set.some(o => o.cures.includes(w)))) continue
    const price = set.reduce((a, o) => a + o.tow.price, 0)
    if (!cure || price < cure.price) cure = { acts: set.map(o => o.act), price }
  }
  const stuck = why.length > 0, canEnd = stuck && !(cure && s.money + 1e-9 >= cure.price)
  return { head, why, stuck, opts, canEnd, cure: stuck ? cure : null, call: stuck && !canEnd && cure.acts.some(a => a !== 'shopFix' && a !== 'pump') }
}

/**
 * FEAT-162 amendment 5 (owner, 2026-11-05): the mobile tire service — a call-out that fixes, on the spot,
 * every corner with a flat, a ruined tire (at 0) or a collapsed wheel, no spare needed. A dead tire or
 * wheel is replaced with the stock part, new; a sound tire with no air is patched. Dearer than the shop
 * [DEFAULT]: (the shop's price for the same parts + its labor) × roadsideMarkup, plus the tow's
 * call-out, all × the day tier. The time [DEFAULT]: the tow's wait from the nearest shop (`shopTow`),
 * then the fitting. The dead parts go with the service — each sells for half its price × 0.
 * Returns { price, km, hours, jobs: [{ corner, tire, wheel }] }, or null (nothing to fix, no shop).
 */
export function tireServiceQuote (damage, shopTow, tier, params) {
  if (!shopTow) return null
  let price = 0, hours = 0
  const jobs = []
  for (let c = 0; c < 4; c++) {
    const tire = damage.get(TIRE_IDS[c]) <= 0, wheel = damage.collapsed(c)
    if (tire || wheel) {   // the shop's fitLabour for a loose tire or wheel: 2 hub swaps, 2 bead jobs
      price += (tire ? PARTS[stockPart(TIRE_IDS[c])].price : 0) + (wheel ? PARTS[stockPart(WHEEL_IDS[c])].price : 0) + 2 * HUB.price + 2 * BEAD.price
      hours += 2 * HUB.hours + 2 * BEAD.hours
    }
    if (!tire && damage.flat[c]) { price += PATCH.price; hours += PATCH.hours }
    if (tire || wheel || damage.flat[c]) jobs.push({ corner: c, tire, wheel })
  }
  if (!jobs.length) return null
  return { price: Math.round((price * params.roadsideMarkup + params.towFlat) * tier * 100) / 100,
           km: shopTow.km, hours: shopTow.hours + hours, jobs }
}

/** Do quoted tire service `q`: the new parts on, every flat holding air. The wallet and the clock are the caller's. */
export function tireService (parts, damage, q) {
  runLog.on && runLog.event('tire', { act: 'tireService', jobs: q.jobs, price: q.price, hours: q.hours, old: q.jobs.map(j => damage.get(TIRE_IDS[j.corner])) })
  for (const { corner, tire, wheel } of q.jobs) {
    if (tire) parts.fit(stockPart(TIRE_IDS[corner]), 1, TIRE_IDS[corner])
    if (wheel) parts.fit(stockPart(WHEEL_IDS[corner]), 1, WHEEL_IDS[corner])
    damage.flat[corner] = false
  }
}

/**
 * Bolt the spare at inventory entry `index` onto `corner` (0=FL 1=FR 2=RL 3=RR). A spare is a tire
 * mounted on a wheel, so both go on: its tire with its wear, its wheel with its own (a new spare is
 * data/parts.js `mounted`: a standard tire on a new steel wheel) — a bent rim there is gone with it.
 * The corner's pair comes off STILL MOUNTED, as a spare that remembers its tire, wear, wheel and
 * puncture (owner, 2026-10-20: roadside swaps keep the old part), into the room the spare left — one
 * entry, so there is always room. A plug kit or the service center makes a flat one a spare again.
 * Returns the corner, or -1 with nothing changed (not a spare, a flat spare, no such corner). The
 * caller puts spareFitHours() on the clock.
 */
export function fitSpare (parts, damage, inventory, index, corner) {
  const r = inventory.list()[index]
  if (r?.id !== 'spareTire' || r.flat || !(corner >= 0 && corner < 4)) return -1
  runLog.on && runLog.event('tire', { act: 'fitSpare', corner, spareCond: r.cond ?? null, offCond: damage.get(TIRE_IDS[corner]), offFlat: damage.flat[corner] })
  inventory.grant('spareTire', 1, parts.fitMounted(inventory.take(index), corner), 'roadside')
  return corner
}

/**
 * FEAT-177 (owner, 2026-11-06: "allow players to just perform a Corner Swap for 2x the time that it takes to change a
 * tire"): corners `a` and `b` (0=FL … 3=RR) trade their mounted pairs, no spare needed — each tire and each wheel with
 * its wear, the tire with its puncture. The alignment stays: it is the hub's bent geometry, not the wheel's. Returns
 * false with nothing changed for a bad pair. The caller puts swapCornerHours() on the clock.
 */
export function swapCorners (parts, damage, a, b) {
  if (a === b || !(a >= 0 && a < 4 && b >= 0 && b < 4)) return false
  const pair = (c) => ({ tire: parts.fitted(TIRE_IDS[c]), cond: parts.condOf(TIRE_IDS[c]),
    wheel: parts.fitted(WHEEL_IDS[c]), wheelCond: parts.condOf(WHEEL_IDS[c]), flat: damage.flat[c] })
  const B = pair(b)
  const A = parts.fitMounted(B, a)   // fit() puts air in a tire going on: the punctures go back after
  parts.fitMounted(A, b)
  damage.flat[a] = B.flat
  damage.flat[b] = A.flat
  return true
}
/** Two tire changes' time (FEAT-177): the same jack and the same tools, twice. */
export const swapCornerHours = (inventory) => 2 * spareFitHours(inventory)

/**
 * Fit a part the player can swap by hand (`roadside: true` in data/parts.js — the spare air filter,
 * items.md, ratified): the part at inventory entry `index` goes on its socket with its wear, and the one
 * that comes off takes the room it left, with its own. Returns the labor hours (the socket's), or -1
 * with nothing changed.
 */
export function fitRoadside (parts, inventory, index) {
  const r = inventory.list()[index], p = PARTS[r?.id]
  if (!p?.roadside) return -1
  const off = parts.fit(r.id, r.cond, p.slot)
  if (!off) return -1
  inventory.take(index)
  runLog.on && runLog.event('fit', { act: 'roadside', slot: p.slot, id: r.id, cond: r.cond ?? null, off: off.id, offCond: off.cond })
  if (off.id && PARTS[off.id].massKg > 0) inventory.grant(off.id, 1, { cond: off.cond }, 'roadside')
  return SLOTS[p.slot].hours
}

/** How a plugged tire can be aired up now: the pump always, the compressor if one is aboard. */
export function plugMethods (inventory) {
  return inventory.list().some(r => r.id === 'compressor') ? ['pump', 'compressor'] : ['pump']
}

/**
 * Plug a puncture and air the tire up `how` ('pump' | 'compressor'), spending one plug kit. The tire
 * is the truck's `corner`, or the tire at inventory entry `index`. Its condition is untouched. Returns
 * the hours the stop takes, or -1 with nothing spent (no kit, no compressor for 'compressor', or that
 * tire isn't flat).
 */
export function plugTire (damage, inventory, how, { corner = null, index = null }) {
  const owned = inventory.list()
  if (!owned.some(r => r.id === 'tirePlugKit') || !plugMethods(inventory).includes(how)) return -1
  if (corner != null) {
    if (!damage.flat[corner]) return -1
    damage.flat[corner] = false
  } else {
    if (!owned[index]?.flat) return -1
    inventory.amend(index, { flat: false })
  }
  inventory.consume('tirePlugKit')
  runLog.on && runLog.event('tire', { act: 'plug', how, corner, index })
  return PLUG_H[how]
}

/**
 * What each field repair mends, by how much, and how long a use takes. Zip ties: a headlight or a body
 * panel, never the radiator, which is stop-leak's (owner, 2026-11-13); duct tape: a body panel only. Neither takes a part past REPAIR_CAP, the
 * service center's own ceiling [DEFAULT — no field cap was ruled].
 */
const PANELS = ['armorFront', 'armorLeft', 'armorRight', 'armorRear']
// FEAT-325 (arc trial, owner 2026-11-23: "We might want to make them instant use" — "everywhere"): no time cost (was 15 min).
export const FIELD_REPAIR = {
  zipTies:  { gain: 0.10, hours: 0, tracks: [...PANELS, 'headlightL', 'headlightR'] },
  ductTape: { gain: 0.20, hours: 0, tracks: PANELS },
}
export const fieldRepairable = (damage, track) => damage.get(track) < REPAIR_CAP - 1e-9
export const fieldRepairTo = (damage, id, track) => Math.min(REPAIR_CAP, damage.get(track) + FIELD_REPAIR[id].gain)

/**
 * One use of field repair `id` on `track`: the part gains its share up to the cap, and one use is spent.
 * Returns the hours the stop takes, or -1 with nothing spent (none aboard, not its part, at the cap).
 */
export function fieldRepair (damage, inventory, id, track) {
  const fr = FIELD_REPAIR[id]
  if (!fr?.tracks.includes(track) || !fieldRepairable(damage, track) || !inventory.list().some(r => r.id === id)) return -1
  runLog.on && runLog.event('repair', { act: 'field', id, track, from: damage.get(track), to: fieldRepairTo(damage, id, track) })
  damage.set(track, fieldRepairTo(damage, id, track))
  inventory.consume(id)
  return fr.hours
}

/**
 * Pour the can at inventory entry `index` into the tank: as much as it holds or the tank takes. The
 * can stays, lighter. Returns the gallons poured, or 0 with nothing moved (not a can, empty, tank full).
 */
export function pourCan (fuel, tankGal, inventory, index) {
  const r = inventory.list()[index]
  if (!ITEMS[r?.id]?.capGal) return 0
  const g = Math.min(r.gal, tankGal - fuel.gal)
  if (g < 0.05) return 0
  runLog.on && runLog.event('fuel', { act: 'pourCan', gal: g })
  fuel.gal += g
  fuel.dry = false
  inventory.amend(index, { gal: r.gal - g })
  return g
}
