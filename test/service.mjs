// test/service.mjs — SM-3 service center gate (owner rulings 2026-10-20, repair rules 2026-10-22).
//
//   1. Repair targets: REPAIR_STEP multiples above the condition, up to REPAIR_CAP; nothing at or
//      above the cap; none for a replace-only class (tire, brake, filter, headlights); alignment only
//      straight. Quotes pro rata on the gap repaired, × the day tier; a part-priced class uses the
//      fitted part's price.
//   2. repair(): charges, sets the target (never past the cap), adds the labor hours; refuses a
//      target off the list; straightening zeroes the bent geometry; a wallet that can't cover it
//      changes nothing. The shop patches a flat: air back in, condition unchanged.
//   3. Buy & fit off the shelf: priced by condition × tier (buyQuote, the Shop tab's price and hours), charges, empties the slot, bolts the part on
//      with its condition, adds the socket's labor; the old part goes straight into the inventory WITH
//      its wear and its puncture (owner 11-04: no sell / keep prompt) and sells from there (half price ×
//      condition); exchanging it back on brings that wear back, on any corner for a tire. A flat tire
//      won't go on.
//   4. The live preview: fit a shelf item for a look, revert EXACTLY (params, conditions, durability,
//      the fitted map, the flats); nothing charged or clocked; closing reverts too.
//   5. A massless stock part (no lift) puts nothing in the inventory.
//   6. A part in inventory follows the same rules: a flat tire is patched (wear kept), a worn one has
//      no repair; a worn spring pair is re-arched up to the cap.
//   7. A shelf item bought to carry goes into the inventory with its condition; a part you own sells
//      for half price × condition; only parts sell.
//   8. A mounted pair (the spare, or the flat pair a roadside swap left) swaps with a corner's tire and
//      wheel for two hub swaps; the corner's pair takes its place, still mounted. A flat pair won't go on.
//   1b. FEAT-162: a collapsed wheel (at 0) is scrap, never straightened; a seized engine (at 0) is rebuilt
//      only whole, to the cap, at SEIZED_REPAIR_X × the full-wear price.
//   9. Tire work is bead jobs and hub swaps (owner, 2026-10-23): a loose tire onto a corner is 2 hub +
//      2 bead, charged with the shelf price; split and combine are one bead job each, every part keeping
//      its wear and the tire its puncture; split needs a free slot; only a loose tire meets a loose wheel.
//  11. FEAT-202: the oil change — a flat price × tier, straight back to new oil, its hours on the clock; no
//      job on new oil or past the wallet. A run save written before the oil track loads with new oil.
//  10. FEAT-196: a corner swap trades two corners' mounted pairs (each part's wear, the puncture with its tire) for
//      four hub swaps; a mounted pair's wheel in the inventory is straightened on the bench, still mounted.
//  12. FEAT-212: the cart — queued jobs show on the truck at once and pay at checkout exactly what they cost one by one,
//      once, the clock run once; discard is exact; taking a line out replays the rest (a line that needed it comes out
//      too); short of the wallet the jobs queue and checkout waits; the free repair and mom's tire are used once.
//
// Pure node: no THREE, no DOM.
import { ServiceCenter } from '../src/service.js'
import { PartsSystem } from '../src/parts.js'
import { DamageModel } from '../src/damage.js'
import { InventorySystem, runInventory } from '../src/inventory.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { PARTS, SLOTS, socketsFor, REPAIRS, REPAIR_SETUP as SU, REPAIR_CAP, SEIZED_REPAIR_X, PATCH, OIL_CHANGE, BEAD, HUB } from '../data/parts.js'
import { repairTargets, goalOf, nextPart } from '../src/service.js'
import { runShelves } from '../src/shop-stock.js'
import { ITEM_PRICE } from '../data/shop-stock.js'
import { readFileSync } from 'node:fs'
import { worstUnder, ServiceScreen, where, fitNotes, haveLine, noRoomLine } from '../src/service-screen.js'
import { DamageScreen } from '../src/damage-screen.js'
import { applyRules } from '../src/difficulty.js'
import { CLASSIC_RULES } from '../data/difficulty.js'
import { runLog } from '../src/run-log.js'
import { dayTier } from '../src/economy.js'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const near = (a, b) => Math.abs(a - b) < 1e-9

const params = { ...RANGER_PARAMS }
const damage = new DamageModel({ params })
const parts = new PartsSystem({ params, damage })
const inventory = new InventorySystem({ slotCap: () => 8 })
let wallet = 100, hours = 0, tier = 1
// The shop's shelf (src/shop-stock.js in the game): set by hand here, one item per slot.
let shelf = []
const stock = (...items) => { shelf = items.map(([id, cond = 1]) => ({ id, cond: PARTS[id] ? cond : null, expiresAt: 1e9 })) }
const svc = new ServiceCenter({
  stock: () => shelf, unstock: (i) => { shelf[i] = null },
  damage, parts, inventory, tier: () => tier,
  money: () => wallet,
  spend: ($) => { if ($ > wallet + 1e-9) return false; wallet -= $; return true },
  earn: ($) => { wallet += $ },
  advanceHours: (h) => { hours += h },
})
parts.start(); inventory.start()

// ── 1. Targets and quotes ─────────────────────────────────────────────────────────────────────
check('targets: 5% steps above, up to the cap', repairTargets('spring', 0.43).join() === '0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8')
check('targets: on a step, the next one', repairTargets('engine', 0.5)[0] === 0.55)
check('targets: at or above the cap, nothing', repairTargets('engine', REPAIR_CAP).length === 0 && repairTargets('wheel', 0.95).length === 0)
check('replace-only classes never repair', ['tire', 'brake', 'filter', 'headlights'].every(c => repairTargets(c, 0.1).length === 0))
check('alignment goes only straight', repairTargets('alignment', 0.4).join() === '1' && repairTargets('alignment', 0.99).length === 0)
damage.set('engine', 0.5)
let q = svc.repairQuote('engine', 0.7)
check('engine 50 → 70%: the setup, then a fifth of the price and hours', near(q.price, SU.price + REPAIRS.engine.price * 0.2) && near(q.hours, SU.hours + REPAIRS.engine.hours * 0.2), JSON.stringify(q))
check('default quote runs to the cap', near(svc.repairQuote('engine').price, SU.price + REPAIRS.engine.price * 0.3))
tier = 1.5
check('…× the day tier', near(svc.repairQuote('engine', 0.7).price, (SU.price + REPAIRS.engine.price * 0.2) * 1.5))
tier = 1
damage.set('springRear', 0)
check('a spring pair is priced at the spring rate (FEAT-285)', near(svc.repairQuote('springRear', 0.8).price, SU.price + REPAIRS.spring.price * 0.8))
check('worn brakes: nothing to repair', (damage.set('brakeFront', 0.2), svc.targets('brakeFront').length === 0))
check('a collapsed wheel is replaced, never straightened', repairTargets('wheel', 0).length === 0 && repairTargets('wheel', 0.01)[0] === 0.05)
damage.set('engine', 0)
check('a seized engine is rebuilt whole, to the cap, never a cheap first step', svc.targets('engine').join() === String(REPAIR_CAP))
check('a seized engine rebuilds at 3× the full-wear price', SEIZED_REPAIR_X === 3
  && near(svc.repairQuote('engine').price, (SU.price + REPAIRS.engine.price * REPAIR_CAP) * 3), JSON.stringify(svc.repairQuote('engine')))
damage.set('engine', 0.01)
check('…a hair above 0 is an ordinary rebuild', near(svc.repairQuote('engine', 0.05).price, SU.price + REPAIRS.engine.price * 0.04))
damage.set('engine', 0.5)

// ── 2. repair() ───────────────────────────────────────────────────────────────────────────────
wallet = 100; hours = 0
check('a target off the list is refused', !svc.repair('engine', 0.9) && !svc.repair('engine', 0.52) && wallet === 100)
check('repair engine to 70%', svc.repair('engine', 0.7) && damage.get('engine') === 0.7 && near(wallet, 100 - SU.price - REPAIRS.engine.price * 0.2)
  && near(hours, SU.hours + REPAIRS.engine.hours * 0.2), `${wallet} ${hours}`)
svc.repair('engine')
check('…and on to the cap, never past it', near(damage.get('engine'), REPAIR_CAP) && svc.targets('engine').length === 0)
damage.flat[1] = true; damage.set('tireFR', 0.6); wallet = 100; hours = 0
check('the shop patches a flat: air back, wear kept', svc.patch('tireFR') && !damage.flat[1] && damage.get('tireFR') === 0.6
  && near(wallet, 100 - PATCH.price) && near(hours, PATCH.hours))
check('no flat, no patch', !svc.patch('tireFR'))
// FEAT-167: alignment is ONE job for all four corners — a flat price, one setup plus each corner's gap.
check('straight: no alignment job', !svc.bent() && !svc.align())
damage.set('alignFL', 0.4); damage.toeOffsetDeg[0] = 0.3; damage.camberOffsetDeg[0] = -1
damage.set('alignRR', 0.9); damage.toeOffsetDeg[3] = 0.1
wallet = 100; hours = 0
check('a corner on its own is refused', !svc.repair('alignFL', 1) && wallet === 100)
check('align: one flat price, one setup + every gap', svc.align() && near(wallet, 100 - REPAIRS.alignment.price)
  && near(hours, SU.hours + REPAIRS.alignment.hours * (0.6 + 0.1)), `${wallet} ${hours}`)
check('…all four straight, geometry zeroed', ['alignFL', 'alignFR', 'alignRL', 'alignRR'].every(id => damage.get(id) === 1)
  && damage.toeOffsetDeg.every(x => x === 0) && damage.camberOffsetDeg.every(x => x === 0) && !svc.bent())
wallet = 0.5; damage.set('radiator', 0)
check('can\'t afford: refused, nothing changes', !svc.repair('radiator', 0.8) && damage.get('radiator') === 0 && wallet === 0.5)
damage.setAll(1)

// ── 3. Buy off the shelf, fit, sell / keep ────────────────────────────────────────────────────
wallet = 100; hours = 0
damage.set('damperRear', 0.2)
stock(['dampersHD'], ['tireSport', 0.5], ['tirePlugKit'])
check('a used part is priced by its condition, × tier', near(svc.shelfPrice(1), PARTS.tireSport.price * 0.5)
  && (tier = 2, near(svc.shelfPrice(1), PARTS.tireSport.price)) && (tier = 1) && svc.shelfPrice(2) > 0)
// BUG-263: a new Standard tire on a late day: the shelf figure, the carry quote and the fitted quote all carry the day tier,
// part AND labor; the fitted quote is exactly the shelf figure plus the fitting.
stock(['tireStandard'])
check('BUG-263: Standard tire on day 5 (tier 1.21): shelf, carry and fit quotes all scaled, fit = shelf + labour',
  [1, 1.21].every(t => (tier = t, near(svc.shelfPrice(0), PARTS.tireStandard.price * t) && near(svc.buyQuote(0).price, svc.shelfPrice(0))
    && near(svc.buyQuote(0, 'tireFL').price, svc.shelfPrice(0) + svc.fitLabour('tireStandard', 'tireFL').price)
    && svc.fitLabour('tireStandard', 'tireFL').price > 0)) && (tier = 1))
stock(['dampersHD'], ['tireSport', 0.5], ['tirePlugKit'])
check('FEAT-212: the Shop tab\'s quotes — to carry is the shelf price in no time; fitted adds the fitting\'s price and hours',
  near(svc.buyQuote(0).price, PARTS.dampersHD.price) && svc.buyQuote(0).hours === 0
  && near(svc.buyQuote(0, 'dampersRear').price, PARTS.dampersHD.price + SU.price) && svc.buyQuote(0, 'dampersRear').hours === 0.75)
check('buy heavy-duty rear shocks, fitted for the shop\'s minimum charge', svc.buyAndFit(0, 'dampersRear') && near(wallet, 100 - PARTS.dampersHD.price - SU.price)
  && params.suspensionDampingRear === PARTS.dampersHD.patch.suspensionDampingRear && damage.get('damperRear') === 1)
check('…the slot is empty now', shelf[0] === null && !svc.buyAndFit(0, 'dampersRear'))
check('the socket\'s labour is on the clock', hours === 0.75, hours)
// BUG-213 / FEAT-285: the labour (the setup charge) scales with the tier exactly as the part does; a spring or damper rebuild's part rate is $4.
check('FEAT-285: spring and damper repair rate $4; labour and part both ride the tier (BUG-213)', REPAIRS.spring.price === 4 && REPAIRS.damper.price === 4
  && [1, 2].every(t => (tier = t, near(svc.fitLabour('springsHD', 'springsFront').price, SU.price * t)
    && near(svc.repairQuote('springFront', 1, 0.5).price, (SU.price + 4 * 0.5) * t))) && (tier = 1))
check('an exchange off the tires pays the minimum charge too, × tier', svc.fitLabour('springsHD', 'springsFront').price === SU.price
  && (tier = 2, svc.fitLabour('springsHD', 'springsFront').price === 2 * SU.price) && (tier = 1))
check('the air filter fits for a sixth of the minimum charge, in 5 min (owner, 2026-11-06; halved by DEC-482; DEC-950)',
  svc.fitLabour('airFilterStock', 'airFilter').price === Math.round(SU.price / 6 * 100) / 100 && svc.fitLabour('airFilterStock', 'airFilter').hours === 1 / 12)
check('DEC-950: a loose tire onto a corner is 15 min, a mounted one 5, the oil and a patch 15',
  near(svc.fitLabour('tireStandard', 'tireFL').hours * 60, 15) && near(svc.fitLabour('spareTire', 'tireFL').hours * 60, 5)
  && svc.oilQuote().hours * 60 === 15 && svc.patchQuote().hours * 60 === 15)
// BUG-213 / DEC-475: labor rides the difficulty's cost row exactly as the part does, "off" included (day 12 = day 1).
{
  const labour = () => [svc.fitLabour('springsHD', 'springsFront').price, svc.fitLabour('airFilterStock', 'airFilter').price,
    svc.beadQuote().price, svc.oilQuote().price], part = () => svc.sellValue('dampersOEM')
  const at = (lv, day) => { applyRules({ ...CLASSIC_RULES, cost: lv }); tier = dayTier(day); return { l: labour(), p: part(), t: tier } }
  const rows = ['off', 'low', 'normal'].map(lv => ({ lv, d1: at(lv, 1), d12: at(lv, 12) }))
  applyRules(CLASSIC_RULES); tier = 1
  for (const r of rows) console.log(`  cost ${r.lv}: tier day12 ${r.d12.t}; labour day1 ${r.d1.l} → day12 ${r.d12.l}; part ${r.d1.p} → ${r.d12.p}`)
  check('BUG-213: every labour line scales day 1 → day 12 by the same ratio as the part, per cost level; "off" holds day-1 prices',
    rows.every(r => r.d12.l.every((x, i) => Math.abs(x / r.d1.l[i] / (r.d12.p / r.d1.p) - 1) < 0.02))
    && rows[0].d12.l.every((x, i) => x === rows[0].d1.l[i]) && rows[2].d12.t > rows[1].d12.t && rows[1].d12.t > 1)
}
{
  const w0 = wallet, h0 = hours
  damage.set('oil', 0.3); tier = 2
  check('FEAT-202: the oil change is a flat price × tier, its hours on the clock, straight to new oil',
    near(svc.oilQuote().price, OIL_CHANGE.price * 2) && svc.changeOil() && damage.get('oil') === 1
    && near(w0 - wallet, OIL_CHANGE.price * 2) && near(hours - h0, OIL_CHANGE.hours))
  tier = 1
  const w1 = wallet; wallet = OIL_CHANGE.price - 0.01; damage.set('oil', 0.3)
  check('…no job on new oil, nor past the wallet', !svc.changeOil() && damage.get('oil') === 0.3 && (damage.set('oil', 1), wallet = w1, !svc.changeOil()) && wallet === w1)
  const snap = parts.snapshot(); delete snap.condition.oil; damage.set('oil', 0.2); parts.restore(snap)
  check('…and a save from before the oil track loads with new oil', damage.get('oil') === 1)
}
const oldShocks = inventory.list().find(r => r.id === 'dampersOEM')
check('the old shocks go straight into the inventory with their wear', !!oldShocks && oldShocks.cond === 0.2, JSON.stringify(oldShocks))
const before = wallet
check('…and sell from there for half price × condition', svc.sellOwned(oldShocks.index) && near(wallet - before, PARTS.dampersOEM.price * 0.5 * 0.2), wallet - before)

check('a tire needs a corner', !svc.buyAndFit(1, 'tire') && !svc.buyAndFit(1, 'wheelFL'))
damage.set('tireFL', 0.3); damage.flat[0] = true
check('a used tire goes on with its wear', svc.buyAndFit(1, 'tireFL') && damage.get('tireFL') === 0.5 && !damage.flat[0])
const kept = inventory.list().find(r => r.id === 'tireStandard')
check('the flat comes off and is kept, flat, with its wear', !!kept && kept.flat && kept.cond === 0.3, JSON.stringify(kept))
check('a flat tire won\'t go on', !svc.fitFromInventory(kept.index, 'tireRR') && !svc.exchangeOptions('tireRR').some(r => r.index === kept.index))
stock(['tireOld'], ['liftKit'], ['spareTire', 0.6], ['tirePlugKit'])
svc.buyAndFit(0, 'tireFL')
const idx = inventory.list().findIndex(r => r.id === 'tireSport')
check('the worn sport tire is in inventory', idx >= 0 && inventory.list()[idx].cond === 0.5 && !inventory.list()[idx].flat)
hours = 0
check('exchange: offered for any corner, fitted with its wear', svc.exchangeOptions('tireRR').some(r => r.index === idx)
  && !svc.exchangeOptions('wheelRR').some(r => r.index === idx) && svc.exchange(idx, 'tireRR')
  && parts.fitted('tireRR') === 'tireSport' && damage.get('tireRR') === 0.5 && !inventory.list().some(r => r.id === 'tireSport'))
check('…for 2 hub swaps and 2 bead jobs, the old tire into the inventory', near(hours, 2 * HUB.hours + 2 * BEAD.hours)
  && inventory.list().filter(r => r.id === 'tireStandard').length === 2)
svc.close()

// ── 4. The live preview ───────────────────────────────────────────────────────────────────────
// Fit a shelf item for a look, then revert: params, conditions, durability, the fitted map and the
// flats come back EXACTLY, and nothing is charged or clocked.
damage.flat[2] = true; damage.set('tireRL', 0.42)
const state = () => JSON.stringify([params, parts.snapshot(), wallet, hours, shelf])
const at = state()
check('preview the lift kit: it is on', svc.preview(1, 'lift') && parts.fitted('lift') === 'liftKit'
  && params.suspensionBodyOffsetFront === PARTS.liftKit.patch.suspensionBodyOffsetFront)
svc.unpreview()
check('…and off again, exactly', state() === at)
svc.preview(0, 'tireRL'); svc.preview(1, 'lift')
check('a tire on the worst corner, then another item: one at a time', parts.fitted('tireRL') !== 'tireOld' && parts.fitted('lift') === 'liftKit')
svc.close()
check('closing reverts the preview exactly', state() === at)
check('nothing to preview off an empty slot or the wrong socket', !svc.preview(5, 'lift') && !svc.preview(0, 'lift') && state() === at)
damage.flat[2] = false

// ── 5. Nothing comes off ──────────────────────────────────────────────────────────────────────
const carried = inventory.list().length
svc.buyAndFit(1, 'lift')
check('no lift puts nothing in the inventory', inventory.list().length === carried)

// ── 6. Repairing a part as its own item ───────────────────────────────────────────────────────
let owned = svc.ownedRepairRows()
const flat = owned.find(r => r.flat)
check('the flat tire in the inventory is on the list, to patch only', !!flat && flat.targets.length === 0, JSON.stringify(owned))
wallet = 100; hours = 0
check('patch it', svc.patchOwned(flat.index) && near(wallet, 100 - PATCH.price) && near(hours, PATCH.hours))
check('…holding air, wear kept', inventory.list()[flat.index].flat === false && inventory.list()[flat.index].cond === 0.3)
check('a worn tire isn\'t on the list', !svc.ownedRepairRows().some(r => r.index === flat.index))
inventory.grant('springsHD', 1, { cond: 0.4 })
owned = svc.ownedRepairRows()
const spr = owned.find(r => r.id === 'springsHD')
check('a worn spring pair is, up to the cap', spr?.targets.at(-1) === REPAIR_CAP)
wallet = 100; hours = 0
check('re-arch it to the cap: priced at the spring rate (FEAT-285)', svc.repairOwned(spr.index, REPAIR_CAP) && near(wallet, 100 - SU.price - REPAIRS.spring.price * 0.4)
  && near(hours, REPAIRS.spring.hours * 0.4)   // off the truck: no access time
  && near(inventory.list()[spr.index].cond, REPAIR_CAP))
inventory.take(spr.index)

// ── 7. Off the shelf to carry; selling what you own ───────────────────────────────────────────
wallet = 100
const spares = () => inventory.list().filter(r => r.id === 'spareTire')
check('buy a used spare to carry: charged, worn, in the inventory', svc.buyToInventory(2) && near(wallet, 100 - (PARTS.tireStandard.price * 0.6 + PARTS.wheelSteel.price + BEAD.price))
  && spares().length === 1 && spares()[0].cond === 0.6 && shelf[2] === null)
check('a plug kit too: no condition', svc.buyToInventory(3) && inventory.list().some(r => r.id === 'tirePlugKit' && r.cond === null))
const sold = inventory.list().find(r => r.id === 'tireStandard')
wallet = 0
check('sell a part from the inventory: half price × condition', svc.sellOwned(sold.index) && near(wallet, PARTS.tireStandard.price * 0.5 * sold.cond))
check('a mounted tire sells as its tire plus its wheel', near(svc.ownedValue({ id: 'spareTire', tire: 'tireSport', cond: 0.5, wheel: 'wheelSteel', wheelCond: 0.25 }),
  PARTS.tireSport.price * 0.5 * 0.5 + PARTS.wheelSteel.price * 0.5 * 0.25))
check('only parts sell', !svc.sellOwned(inventory.list().find(r => r.id === 'tirePlugKit').index))

// ── 8. Swapping a mounted pair ────────────────────────────────────────────────────────────────
svc.close(); inventory.start(); hours = 0; wallet = 100   // FEAT-325: §7's sale of a $10 tire no longer covers the labor
const sp = () => inventory.list().find(r => r.id === 'spareTire')
inventory.grant('spareTire', 1, { cond: 0.7, flat: true, tire: 'tireSport', wheel: 'wheelSteel', wheelCond: 0.5 })
check('a flat pair won\'t go on', !svc.swapPair(sp().index, 0))
inventory.amend(sp().index, { flat: false })
const was = { tire: parts.fitted('tireFL'), cond: damage.get('tireFL') }
check('swap the pair onto a corner: its tire, wear and wheel', svc.swapPair(sp().index, 0) && parts.fitted('tireFL') === 'tireSport'
  && damage.get('tireFL') === 0.7 && damage.get('wheelFL') === 0.5 && near(hours, 2 * HUB.hours))
check('…and the corner\'s pair takes its place, mounted', sp().tire === was.tire && sp().cond === was.cond
  && sp().wheelCond === 1, JSON.stringify(sp()))

// ── 9. Bead jobs and hub swaps ────────────────────────────────────────────────────────────────
svc.close(); inventory.start(); wallet = 100; hours = 0
stock(['tireOffroad'])
check('buy & fit a tire: the part plus 2 hub + 2 bead', svc.buyAndFit(0, 'tireRL')
  && near(wallet, 100 - PARTS.tireOffroad.price - 2 * HUB.price - 2 * BEAD.price), wallet)
inventory.start(); wallet = 100; hours = 0
inventory.grant('spareTire', 1, { cond: 0.6, flat: true, tire: 'tireSport', wheel: 'wheelSteel', wheelCond: 0.4 })
check('split: a tire and a wheel, each with its wear, the puncture on the tire', svc.split(sp().index)
  && !sp() && inventory.list().some(r => r.id === 'tireSport' && r.cond === 0.6 && r.flat)
  && inventory.list().some(r => r.id === 'wheelSteel' && r.cond === 0.4)
  && near(wallet, 100 - BEAD.price) && near(hours, BEAD.hours), JSON.stringify(inventory.list()))
const ti = inventory.list().find(r => r.id === 'tireSport').index, wi = inventory.list().find(r => r.id === 'wheelSteel').index
check('a tire is offered the wheel, and only loose ones', svc.combineOptions(ti).map(r => r.index).join() === String(wi)
  && svc.combineOptions(wi).map(r => r.index).join() === String(ti))
check('combine: one mounted tire, both wears kept', svc.combine(wi, ti) && inventory.list().filter(r => r.kind === 'part').length === 1
  && sp()?.tire === 'tireSport' && sp().cond === 0.6 && sp().flat && sp().wheel === 'wheelSteel' && sp().wheelCond === 0.4
  && near(wallet, 100 - 2 * BEAD.price), JSON.stringify(inventory.list()))
check('a mounted tire combines with nothing', svc.combineOptions(sp().index).length === 0)
const full = new InventorySystem({ slotCap: () => inventory.slotsUsed() })   // the pack + the spare: no room
const tight = new ServiceCenter({ ...svc, inventory: full, off: null })
const si = full.list().findIndex(r => r.id === 'spareTire')
check('split needs a free slot', si >= 0 && !tight.split(si) && full.list()[si].id === 'spareTire', JSON.stringify(full.list().map(r => r.id)))

// ── 10. FEAT-196: corner swap at the shop, and a mounted pair's wheel on the bench ───────────────
{
    damage.setAll(1); damage.flat.fill(false)
    damage.set('tireFL', 0.3); damage.flat[0] = true; damage.set('wheelFL', 0.5); damage.set('tireRR', 0.9)
    const fl = parts.fitted('tireFL'), rr = parts.fitted('tireRR')
    wallet = 100; hours = 0
    check('a corner swap is four hub swaps', near(svc.cornerSwapQuote().price, 4 * HUB.price) && near(svc.cornerSwapQuote().hours, 4 * HUB.hours))
    check('a corner can\'t swap with itself', !svc.swapCorners(0, 0) && wallet === 100)
    check('swap FL ↔ RR: tire and wheel move with their wear, the flat with its tire', svc.swapCorners(0, 3)
      && near(damage.get('tireRR'), 0.3) && damage.flat[3] && near(damage.get('wheelRR'), 0.5) && near(damage.get('tireFL'), 0.9) && !damage.flat[0]
      && parts.fitted('tireRR') === fl && parts.fitted('tireFL') === rr && near(wallet, 100 - 4 * HUB.price) && near(hours, 4 * HUB.hours),
      JSON.stringify({ rr: damage.get('tireRR'), fl: damage.get('tireFL'), w: wallet, h: hours }))
    wallet = 0
    check('…refused short of the wallet', !svc.swapCorners(0, 3) && near(damage.get('tireRR'), 0.3))
    damage.setAll(1); damage.flat.fill(false)

    inventory.grant('spareTire', 1, { cond: 0.7, wheelCond: 0.4 })
    const mi = inventory.list().findLastIndex(r => r.id === 'spareTire' && r.wheelCond === 0.4)
    check('a mounted pair\'s wheel has the bench\'s targets', svc.ownedWheelTargets(mi).join() === '0.45,0.5,0.55,0.6,0.65,0.7,0.75,0.8', String(svc.ownedWheelTargets(mi)))
    wallet = 100; hours = 0
    const wq = svc.ownedQuote(mi, 0.8, true)
    check('…priced as a wheel off the truck (the charge, no access time)', near(wq.price, SU.price + REPAIRS.wheel.price * 0.4) && near(wq.hours, REPAIRS.wheel.hours * 0.4), JSON.stringify(wq))
    check('…straightened, still mounted, the tire untouched', svc.repairOwned(mi, 0.8, true) && inventory.list()[mi].id === 'spareTire'
      && near(inventory.list()[mi].wheelCond, 0.8) && near(inventory.list()[mi].cond, 0.7) && near(wallet, 100 - wq.price) && near(hours, wq.hours),
      JSON.stringify(inventory.list()[mi]))
    check('…a target off the list is refused', !svc.repairOwned(mi, 0.9, true))
    inventory.amend(mi, { wheelCond: 0 })
    check('…a collapsed one is scrap', svc.ownedWheelTargets(mi).length === 0)
    inventory.take(mi)
}

// expedition-rewards option 2: the crew's line owes one repair — $0 while it is held, the labor still on the clock, one use.
{
    let owed = 1, w = 100, h = 0
    const dm = damage
    const free = new ServiceCenter({ ...svc, money: () => w, spend: ($) => { if ($ > w + 1e-9) return false; w -= $; return true },
        advanceHours: (x) => { h += x }, freeRepairs: () => owed, useFreeRepair: () => { owed-- } })
    dm.set('engine', 0.5)
    const fq = free.repairQuote('engine', 0.7)
    check('a free repair quotes $0 and keeps its hours', fq.price === 0 && fq.hours > 0, JSON.stringify(fq))
    check('…the repair takes nothing from the wallet and uses it up', free.repair('engine', 0.7) && w === 100 && owed === 0 && h > 0)
    dm.set('engine', 0.5)
    check('…and the next one is paid again', free.repairQuote('engine', 0.7).price > 0)
}

// FEAT-184 (DEC-151): the tutorial's tire is on mom — the part once, its fitting once; the next of each is paid.
{
    let w = 0
    const owes = { part: true, labour: true }
    const mom = new ServiceCenter({ ...svc, money: () => w, spend: ($) => { if ($ > w + 1e-9) return false; w -= $; return true },
        onMom: (id, k) => id === 'spareTire' && owes[k], useMom: (id, k) => { owes[k] = false } })
    stock(['spareTire'], ['spareTire'])
    check('on mom: the mounted tire and its fitting quote $0', mom.shelfPrice(0) === 0 && mom.fitLabour('spareTire', 'tireFL').price === 0)
    check('…a broke player buys it, and the part is used up', mom.buyToInventory(0) && w === 0 && !owes.part && owes.labour)
    check('…the next tire is paid again', mom.shelfPrice(1) > 0 && !mom.buyToInventory(1))
    const i = inventory.list().findIndex(r => r.id === 'spareTire' && !r.flat)
    check('…and fitting it is free, once', mom.swapPair(i, 0) && w === 0 && !owes.labour && mom.fitLabour('spareTire', 'tireFL').price > 0)
}

// ── 12. FEAT-212: the cart ────────────────────────────────────────────────────────────────────
// Queued jobs change the truck and the inventory at once and the wallet, the clock and the shelf only at checkout, which
// charges exactly what the same jobs one by one would have. Discard puts back EXACTLY what was there; taking a line out
// replays the rest, and a line whose part only the removed one brought comes out with it. Short of the wallet, the jobs
// still queue and checkout waits.
{
    const truck = () => JSON.stringify([parts.snapshot(), damage.toeOffsetDeg, damage.camberOffsetDeg, inventory.snapshot()])
    const world = () => JSON.stringify([wallet, hours, shelf])
    const setup = () => {
        svc.discard()
        damage.setAll(1); damage.flat.fill(false); parts.start(); inventory.start()
        damage.set('engine', 0.5); damage.set('oil', 0.4); damage.set('tireFL', 0.3); damage.flat[0] = true; damage.set('wheelRR', 0.5)
        damage.toeOffsetDeg[1] = 0.6; damage.set('alignFR', 0.7)
        inventory.grant('dampersHD', 1, { cond: 0.6 })
        stock(['tireSport', 0.8], ['springsHD'], ['tirePlugKit'])
        wallet = 1000; hours = 0
    }
    const flatTire = () => inventory.list().find(r => r.flat)?.index
    // Each job's args are read when it runs (the inventory moves under them).
    const JOBS = {
        swap: () => ['swapCorners', [0, 3]],               // FL's flat tire goes to RR, RR's bent wheel to FL…
        wheel: () => ['repair', ['wheelFL', 0.8]],         // …which is then straightened where it is now
        oil: () => ['changeOil', []],
        align: () => ['align', []],
        plug: () => ['buyToInventory', [2]],
        tire: () => ['buyAndFit', [0, 'tireRR']],          // the flat comes off into the inventory…
        shocks: () => ['exchange', [inventory.list().findIndex(r => r.id === 'dampersHD'), 'dampersFront']],
        sell: () => ['sellOwned', [flatTire()]],           // …and is sold
    }
    const run = (names) => names.every(n => { const [m, a] = JOBS[n](); return svc[m](...a) })
    const queue = (names) => names.every(n => { const [m, a] = JOBS[n](); return svc.queue(m, a, n) })
    const ALL = Object.keys(JOBS)

    setup()
    const s0 = truck(), w0 = world()
    check('cart: the jobs one by one all go through', run(ALL), JSON.stringify(inventory.list().map(r => r.id)))
    const s1 = truck(), paid = 1000 - wallet, worked = hours, shelf1 = JSON.stringify(shelf)
    setup()
    check('cart: …and the same jobs queue', truck() === s0 && queue(ALL) && svc.cart.length === ALL.length)
    check('…the truck and the inventory show them at once', truck() === s1)
    check('…the wallet, the clock and the shelf wait', world() === w0 && svc.pending())
    check('…the subtotal is what they cost one by one, money and hours', near(svc.total().price, paid) && near(svc.total().hours, worked),
        JSON.stringify({ total: svc.total(), paid, worked }))
    check('checkout pays it once and runs the clock once', svc.checkout() && near(1000 - wallet, paid) && near(hours, worked) && JSON.stringify(shelf) === shelf1
        && truck() === s1 && !svc.cart.length && !svc.pending(), JSON.stringify({ wallet, hours }))

    // BUG-288: a cart line logs its fit/grant once, at checkout; a line removed before paying logs nothing.
    setup()
    runLog.on = true; runLog._buf.length = 0
    const logged = () => runLog._buf.map(l => JSON.parse(l)).filter(e => e.e === 'fit' || (e.e === 'item' && e.act === 'grant'))
    svc.queue('buyAndFit', [0, 'tireRR'], 'tire'); svc.queue('changeOil', [], 'oil')
    svc.remove(0)
    check('BUG-288: nothing logs while the cart is open, a removed line never does', logged().length === 0, JSON.stringify(logged()))
    svc.queue('buyAndFit', [0, 'tireRR'], 'tire'); svc.checkout()
    check('BUG-288: one fit and its grant per purchased line, logged once at checkout', logged().filter(e => e.e === 'fit').length === 1 && logged().length === 2, JSON.stringify(logged()))
    runLog.on = false; runLog._buf.length = 0

    setup()
    queue(ALL)
    svc.discard()
    check('discard puts back exactly what was there', truck() === s0 && world() === w0 && !svc.cart.length)

    const without = (n) => { setup(); run(ALL.filter(x => x !== n)); return truck() }
    for (const n of ['oil', 'plug', 'align']) {   // 'plug' moves every later inventory row up one: found again by what it is
        const want = without(n)
        setup(); queue(ALL)
        const dropped = svc.remove(ALL.indexOf(n))
        check(`taking "${n}" out: the rest replayed, as if it had never been queued`, dropped === 0 && truck() === want && svc.cart.length === ALL.length - 1
            && world() === w0, `dropped ${dropped}, ${svc.cart.map(l => l.label)}`)
    }
    setup(); queue(ALL)
    check('taking the tire out takes the sale of the tire it took off with it', svc.remove(ALL.indexOf('tire')) === 1
        && svc.cart.map(l => l.label).join() === ALL.filter(n => n !== 'tire' && n !== 'sell').join() && world() === w0)
    setup(); queue(ALL)
    check('taking the corner swap out takes the wheel repair (that wheel is not on FL now) and the sale (the flat never comes off)',
        svc.remove(ALL.indexOf('swap')) === 2 && svc.cart.map(l => l.label).join() === 'oil,align,plug,tire,shocks' && damage.get('wheelFL') === 1 && damage.get('wheelRR') === 0.5)
    svc.discard()
    check('…and a discard after it is still exact', truck() === s0 && world() === w0)

    setup(); wallet = 10
    check('short of the wallet: the job still queues', svc.queue('repair', ['engine', 0.7], 'engine') && svc.short() > 0)
    check('…checkout waits, nothing paid or clocked', !svc.checkout() && wallet === 10 && hours === 0 && svc.cart.length === 1)
    svc.discard()
    check('…and a discard is exact', truck() === s0 && damage.get('engine') === 0.5)

    setup(); wallet = 0
    const d0 = inventory.list().findIndex(r => r.id === 'dampersHD')
    check('a sale in the cart pays for the work beside it', svc.queue('sellOwned', [d0], 'sell') && svc.queue('patch', ['tireFL'], 'patch')
        && svc.short() === 0 && svc.checkout() && near(wallet, PARTS.dampersHD.price * 0.5 * 0.6 - PATCH.price) && near(hours, PATCH.hours), wallet)

    setup()
    svc.preview(0, 'tireFL')
    check('a shelf item fitted for a look is pending too (no autosave)', svc.pending())
    svc.unpreview()

    // The free repair and mom's tire are used once across the cart, and only by its checkout.
    setup()
    let owed = 1
    const owes = { part: true, labour: true }
    const once = new ServiceCenter({ ...svc, freeRepairs: () => owed, useFreeRepair: () => { owed-- },
        onMom: (id, k) => PARTS[id]?.slot === 'tire' && owes[k], useMom: (id, k) => { owes[k] = false } })
    damage.set('radiator', 0.5)
    check('cart: the free repair covers the first repair only', once.queue('repair', ['engine', 0.7], 'e') && once.queue('repair', ['radiator', 0.7], 'r')
        && once.cart[0].price === 0 && once.cart[1].price > 0 && owed === 1)
    check('…mom\'s tire is free once in the cart', once.shelfPrice(0) === 0 && once.queue('buyAndFit', [0, 'tireFL'], 't') && once.cart[2].price === 0
        && once.fitLabour('tireSport', 'tireFL').price > 0 && owes.part && owes.labour)
    once.discard()
    check('…a discard owes them again', owed === 1 && owes.part && once.shelfPrice(0) === 0)
    once.queue('repair', ['engine', 0.7], 'e'); once.queue('buyAndFit', [0, 'tireFL'], 't')
    check('…a checkout uses them', once.checkout() && owed === 0 && !owes.part && !owes.labour)
    svc.discard()

    // BUG-197 (owner, 2026-11-17): re-selecting a repair already on the cart corrects that line, never adds a second.
    // The bar edits from where the part began (the line's `from`), so a nudge left from the queued target is offered.
    setup()
    const p70 = svc.repairQuote('engine', 0.7), p60 = svc.repairQuote('engine', 0.6)
    svc.queueRepair('repair', ['engine', 0.7], 'Repair engine to 70%')
    check('BUG-197: the queued line remembers where the part began', svc.cart.length === 1 && svc.repairLine('repair', 'engine')?.from === 0.5)
    check('…the bar still offers the steps below the queued target', svc.targets('engine', svc.repairLine('repair', 'engine').from).includes(0.6)
        && near(svc.repairQuote('engine', 0.6, 0.5).price, p60.price))
    svc.queueRepair('repair', ['engine', 0.6], 'Repair engine to 60%')
    check('…re-selected at 60 %: still one line, at the 60 % price, the engine at 60 %', svc.cart.length === 1 && near(svc.cart[0].price, p60.price)
        && damage.get('engine') === 0.6 && svc.cart[0].label.endsWith('60%'), JSON.stringify(svc.cart.map(l => [l.label, l.price])))
    svc.queue('changeOil', [], 'oil')
    svc.queueRepair('repair', ['engine', 0.7], 'Repair engine to 70%')
    check('…the other lines stay, the corrected one goes last', svc.cart.map(l => l.m).join() === 'changeOil,repair' && near(svc.total().price, svc.cart[0].price + p70.price))
    const hd = inventory.list().findIndex(r => r.id === 'dampersHD')
    svc.queueRepair('repairOwned', [hd, 0.7], 'a'); svc.queueRepair('repairOwned', [hd, 0.65], 'b')
    check('…same for a part in the inventory', svc.cart.filter(l => l.m === 'repairOwned').length === 1 && inventory.list()[hd].cond === 0.65)
    svc.discard()
    check('…and a discard puts the engine back', damage.get('engine') === 0.5)

    // FEAT-400, the A2 audit. F1: nothing is used over an unpaid cart, by key or by button (main.js wires `locked` to the cart).
    let gal = 0
    const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
    const keyed = new InventorySystem({ slotCap: () => 8, effects: { gas: () => { gal += 2 } }, locked: () => svc.cart.length > 0 })
    setup(); stock(['emergencyGas']); wallet = 0
    svc.queue('buyToInventory', [0], 'gas')
    keyed.grant('emergencyGas')   // binds its quick key (the shop's own inventory here has no effects)
    const key = runInventory.quick.indexOf('emergencyGas')
    check('F1: a quick key over an unpaid cart uses nothing', key >= 0 && !keyed.useQuick(key) && gal === 0 && main.includes('locked: () => serviceCenter.cart.length > 0'))
    svc.discard(); keyed.grant('emergencyGas')
    check('…and works again once the cart is empty', keyed.useQuick(runInventory.quick.indexOf('emergencyGas')) && gal === 2)
    // F7: the condition screen's roadside work is not offered over a cart, whose discard would undo it and keep its hours.
    const shown = (cart, flat = false) => {
        const el = {}, fake = { model: { flat: [flat] }, _urge: DamageScreen.prototype._urge, _tabs: [], parts: [], onSwap: () => {}, spare: () => true, workOk: () => !cart, _job: null, screen: { querySelector: (q) => (el[q] ??= { style: {}, on: [], classList: { toggle: (c, on) => { el[q].on = on ? [c] : [] } }, toggleAttribute (a, on) { this[a] = on } }) } }
        DamageScreen.prototype._setTab.call(fake, 0, false)
        if (flat) return el['.ds-spare'].on.join() + '|' + el['.ds-spare']['data-primary']
        return el['.ds-swap'].style.display + '|' + el['.ds-spare'].style.display
    }
    check('FEAT-424 (DEC-858): a flat and a spare aboard: "Fit the spare" stands out and takes the cursor; not over a cart', shown(false, true) === 'ds-urge|true' && shown(true, true) === '|false')
    check('F7: "Swap two wheels" and "Fit the spare" hide over an unpaid cart', shown(false) === '|' && shown(true) === 'none|none'
        && main.includes('damageScreen.workOk = () => !serviceCenter.cart.length'))
}

// FEAT-232: the dinner meal — bought and eaten on the spot, in the cart, never stowed
{
    let fed = 0, w = 100, h0 = hours
    const meal = new ServiceCenter({ ...svc, money: () => w, spend: ($) => { if ($ > w + 1e-9) return false; w -= $; return true }, eat: (x) => { fed += x } })
    stock(['dinnerMeal'])
    const slots = inventory.slotsUsed()
    check('dinner meal: quote is its price and 30 min', meal.buyQuote(0).price === 3.2 && meal.buyQuote(0).hours === 0.5)
    check('dinner meal: cannot be stowed', !meal.buyToInventory(0) && inventory.slotsUsed() === slots)
    // FEAT-400 A2-F8: the row carries the inventory's too-full warning, and counts the meals already in the cart
    const row = () => { const v = Object.create(ServiceScreen.prototype); v.service = meal; return v._buyOpts({ id: 'dinnerMeal', cond: null }, 0) }
    meal.mealNote = (h) => h > 12 ? 'TOO FULL' : null
    meal.stock = () => shelf   // the row is read with its slot in the cart
    check('F8: "Eat here" warns once the cart would overfill him', !row().includes('TOO FULL') && meal.queue('buyAndEat', [0], 'eat') && row().includes('TOO FULL'))
    meal.discard()
    check('dinner meal: queued, nothing eaten or paid until checkout', meal.queue('buyAndEat', [0], 'eat') && fed === 0 && w === 100 && inventory.slotsUsed() === slots)
    check('dinner meal: a discard eats nothing', (meal.discard(), fed === 0 && w === 100))
    meal.queue('buyAndEat', [0], 'eat')
    check('dinner meal: checkout pays $3.20 (DEC-656), runs 30 min, holds hunger 8 h, stows nothing', meal.checkout() && near(w, 96.8) && fed === 8 && hours - h0 === 0.5 && inventory.slotsUsed() === slots)
}

// FEAT-400: every "Fit on the truck" button has a name: the springs' and the shocks' two read "undefined"
{
    const names = Object.keys(PARTS).map(id => socketsFor(id)).filter(k => k.length > 1).map(k => k.map(where))
    check('fit buttons: every many-socket part names each socket, no two alike', names.length > 0 && names.every(n => n.every(x => /^(FL|FR|RL|RR|front|rear|left|right)$/.test(x)) && new Set(n).size === n.length), JSON.stringify(names))
    check('fit buttons: the springs go front or rear, a headlight left or right', socketsFor('springsSport').map(where).join() === 'front,rear' && socketsFor('headlightStock').map(where).join() === 'left,right')
}

// FEAT-400: a fit row compares condition with condition, and names the non-stock part it takes off
{
    const fitted = { springsFront: 'springsOEM', springsRear: 'springsHD', exhaust: 'exhaustRace', tireFL: 'tireOld', tireFR: 'tireOld', tireRL: 'tireOld', tireRR: 'tireOld' }
    const cond = { springsFront: 0.62, springsRear: 0.71, tireFL: 0.5, tireFR: 0.6, tireRL: 0.7, tireRR: 0.8 }
    let bag = []
    const v = Object.create(ServiceScreen.prototype)
    v.service = { damage: { flat: [true, false, false, false] }, parts: { fitted: (k) => fitted[k], condOf: (k) => cond[k] ?? 1 }, condNow: ServiceCenter.prototype.condNow, betterTire: ServiceCenter.prototype.betterTire, inventory: { list: () => bag } }
    const text = (id, c) => v._against({ id, cond: c }, socketsFor(id)).replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ').trim()
    check('fit row: springs, both axles against this one, and the heavy-duty pair it would replace', text('springsSport', 0.41) === 'On the truck: front 62% rear 71% · this one 41% More worn than the one on the truck. Replaces the heavy-duty springs.', text('springsSport', 0.41))
    check('fit row: worse than the rear pair alone says so', text('springsSport', 0.65).includes('More worn than your rear.'), text('springsSport', 0.65))
    check('fit row: a tire, four corners, a flat one says so', text('tireSport', 0.8) === 'On the truck: FL flat FR 60% RL 70% RR 80% · this one 80%', text('tireSport', 0.8))
    check('fit row: open headers over a race exhaust say what goes (no wear to compare)', text('exhaustHeaders', 1) === 'Replaces the race exhaust.', text('exhaustHeaders', 1))
    fitted.exhaust = 'exhaustStock'
    check('fit row: over the stock exhaust there is nothing to say', text('exhaustHeaders', 1) === '')
    // FEAT-400: the review's 43 % tire bought with a 72 % spare aboard
    bag = [{ id: 'tireOld', name: 'Old tire', cond: 0.5 }, { id: 'spareTire', name: 'Mounted tire', cond: 0.72 }, { id: 'tireSport', cond: 0.9, flat: true }]
    check('fit row: a carried tire less worn than this one is named, a flat one never', text('tireStandard', 0.43).endsWith('Your spare is less worn: 72%.') && !/less worn/.test(text('tireStandard', 0.8)) && !/less worn/.test(text('springsSport', 0.1)), text('tireStandard', 0.43))
    bag = bag.slice(0, 1)
    check('fit row: a loose one by its name', text('tireStandard', 0.43).endsWith('The Old tire in your inventory is less worn: 50%.'), text('tireStandard', 0.43))
    // a shop row for the part already on the truck (cams bought twice at "±0 hp")
    Object.assign(fitted, { cams: 'camsMod', springsFront: 'springsSport', springsRear: 'springsSport' })
    check('fit row: a part already fitted, with no wear to compare: you have this', text('camsMod', 0.65) === 'You have this.', text('camsMod', 0.65))
    check('fit row: the same springs, less worn than the fitted: a replacement', text('springsSport', 0.9).includes('You have this. This one is less worn.'), text('springsSport', 0.9))
    check('fit row: the same springs, more worn: you have this', /You have this\.(?! This)/.test(text('springsSport', 0.4)), text('springsSport', 0.4))
    v.service.cart = [{ fits: ['springsFront', 'springsRear'] }]
    check('fit row: in the cart, not paid for: it says so, and nothing of the truck', text('springsSport', 0.9) === 'This is in your cart.', text('springsSport', 0.9))
    v.service.cart = []
    fitted.springsRear = 'springsHD'
    check('fit row: on one axle only, it names the axle', text('springsSport', 0.4).includes('You have this on the front.'), text('springsSport', 0.4))
    check('fit row: a part that is not on the truck says nothing of it', !text('dampersHD', 1).includes('You have') && haveLine(['a'], [], () => true) === '')
    check('fit row: the light flywheel says it does nothing on an automatic, nothing on a manual', text('flywheelLight', 1) === 'It does nothing with your automatic gearbox, only with a manual.'
      && (v.service.damage.manualBox = true, text('flywheelLight', 1) === ''), text('flywheelLight', 1))
}

// FEAT-400: the cart says where the part it takes off goes and sells it from there; the checkout says what each fit changed
{
    const dm = new DamageModel({ params: { ...RANGER_PARAMS } }), ps = new PartsSystem({ params: { ...RANGER_PARAMS }, damage: dm })
    let slots = 8, w = 200
    const inv = new InventorySystem({ slotCap: () => slots }); inv.start(); ps.start()
    const c = new ServiceCenter({ ...svc, damage: dm, parts: ps, inventory: inv, money: () => w, spend: ($) => { w -= $; return true }, earn: ($) => { w += $ }, onChange: null })
    ps.fit('tireOld', 0.39, 'tireFL')
    const base = inv.slotsUsed()
    stock(['tireStandard', 0.72])
    c.queue('buyAndFit', [0, 'tireFL'], 'tire')
    const row = c.offRow(c.cart[0])
    check('FEAT-400: the cart line knows the tire it took off is in the inventory', row?.id === 'tireOld' && row.cond === 0.39 && inv.slotsUsed() === base + 1, JSON.stringify(row))
    const d = fitNotes(c.fitDiff(), false)
    check('FEAT-400: the fit note: which corner, before and after, and the new kind\'s own line', d.length === 1 && d[0].cond === 'FL 39% → 72%' && d[0].text === PARTS.tireStandard.feel, JSON.stringify(d))
    c.queue('sellOwned', [row.index], 'sell')
    check('FEAT-400: sold from the cart, the line has nothing left to say and the slot is free', c.offRow(c.cart[0]) === null && inv.slotsUsed() === base && c.cart[1].earn > 0)
    c.discard(); slots = base
    stock(['tireStandard', 0.72]); c.queue('buyAndFit', [0, 'tireFL'], 'tire')
    // FEAT-431 (DEC-970): the counter never hands over more than fits, and never leaves the swap prompt standing
    const foot = (v = { service: c, store: false, outlook: () => null, done: [] }) => { Object.setPrototypeOf(v, ServiceScreen.prototype); return v._cart().join('') }
    const canPay = () => !/data-act="checkout"[^>]* disabled/.test(foot())
    check('FEAT-431: full, the tire coming off has no slot: checkout refuses, nothing charged, nothing waits at a prompt',
        c.noRoom.map(r => r.id).join() === 'tireOld' && !canPay() && !c.checkout() && c.cart.length === 1 && w === 200 && inv.pending() === null)
    check('FEAT-431: the screen names it and offers to sell it', foot().includes('No room in inventory: Old tire. Sell a part or take something out of the cart.')
        && foot().includes('no room in inventory: Old tire, 39%') && /data-act="sellOff"/.test(foot()), foot())
    c.queue('sellOwned', [c.offRow(c.cart[0]).index], 'sell')
    check('FEAT-431: sold on the spot, checkout opens', c.noRoom.length === 0 && canPay())
    c.remove(1)
    check('FEAT-431: the sale taken back out, it is shut again', c.noRoom.length === 1 && !canPay())
    c.discard()
    check('FEAT-431: discarded: no more than before, and nothing waiting', inv.slotsUsed() === base && inv.pending() === null && c.noRoom.length === 0)
    stock(['zipTies']); c.queue('buyToInventory', [0], 'z')
    check('FEAT-431: an item bought to carry waits for a slot the same way', c.noRoom.map(r => r.id).join() === 'zipTies' && !c.checkout())
    c.remove(0); check('FEAT-431: its line taken out, nothing is over', c.noRoom.length === 0 && !c.pending())
    dm.flat[0] = true; c.queue('patch', ['tireFL'], 'p')
    check('FEAT-431: work that hands over nothing checks out with a full inventory', c.checkout())
    slots = base - 1; dm.flat[0] = true; c.queue('patch', ['tireFL'], 'p')   // one over before the cart (a rotted stack splits)
    check('FEAT-431: over the limit before the cart is not the cart\'s doing', c.noRoom.length === 0 && c.checkout())
    slots = base; inv.grant('tent', 1, null, 'job:supply')
    c.queue('patch', ['tireFL'], 'p'); c.discard()
    check('FEAT-431: away from the counter a grant with no room still waits at the prompt, and a cart leaves it alone', inv.pending()?.id === 'tent' && !inv.overfill)
    inv.leavePending()
    check('FEAT-431: the line names repeats once; a storefront buys nothing back', noRoomLine([{ name: 'Tent' }, { name: 'Tent' }, { name: 'Old tire', flat: true }], true) === 'No room in inventory: Tent ×2, Old tire (flat). Take something out of the cart.')
    check('FEAT-433: the shop patches a flat for less than its plug kit costs', PATCH.price === 4.5 && PATCH.price < ITEM_PRICE.tirePlugKit)
    slots = 8
    stock(['springsOEM', 0.9], ['flywheelLight'], ['exhaustMod'])
    c.queue('buyAndFit', [0, 'springsRear'], 's'); c.queue('buyAndFit', [1, 'flywheel'], 'f'); c.queue('buyAndFit', [2, 'exhaust'], 'x')
    const n = fitNotes(c.fitDiff(), false), m = fitNotes(c.fitDiff(), true)
    check('FEAT-400: the same kind again is its condition alone; the flywheel tells the truth for each gearbox; power is off the dyno curve', n[0].cond === 'rear 100% → 90%' && n[0].text === ''
      && /nothing with your automatic/.test(n[1].text) && m[1].text === PARTS.flywheelLight.feel && /^A little more pull at every rpm\..* Peak power (\d+) → (\d+) hp\.$/.test(n[2].text)
      && ((a, b) => b > a)(...n[2].text.match(/\d+/g).map(Number)), JSON.stringify(n))
    check('FEAT-400: a checkout pays and clears it', c.checkout() && c.cart.length === 0 && c.fitDiff() === null)
}

// BUG-347: a mounted tire says which tire it is, on the shelf's open row and in My items
{
    const v = Object.create(ServiceScreen.prototype), text = (h) => h.replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ').trim()
    v.paths = {}; v.tab = 'shop'; v.target = {}; v.nowH = () => 0; v.store = true; v.path = ['0']
    v.service = { stock: () => [{ id: 'spareTire', cond: 0.7, expiresAt: Infinity }], shelfPrice: () => 12.69, buyQuote: () => ({ price: 12.69, hours: 0 }), betterTire: () => null, cart: [], parts: { fitted: () => null }, damage: { flat: [] } }
    const row = text(v._shop())
    check('shelf row: a mounted tire names its tire, and open its tire and its wheel', /Mounted tire Standard T 70% W 100%/.test(row) && /Tire · Standard tire 70% Wheel · Steel wheel 100%/.test(row), row)
}

// BUG-345: a shelf tire's look holds one corner. Judged off the previewed truck, the worst corner moved on every frame.
{
    const cond = { tireFL: 0.45, tireFR: 0.43, tireRL: 0.46, tireRR: 0.49 }, slot = { dataset: { slot: '0' } }
    const s = Object.create(ServiceCenter.prototype)
    Object.assign(s, { _preview: null, stock: () => [{ id: 'tireOffroad', cond: 1 }], damage: { flat: [false, false, false, false] }, parts: { condOf: (k) => cond[k],
        snapshot: () => ({ condition: { ...cond }, flat: [false, false, false, false] }), restore: (p) => Object.assign(cond, p.condition), fit: (id, c, k) => { cond[k] = c } } })
    const v = Object.create(ServiceScreen.prototype)
    v.service = s; v._mouse = false; v.card = { querySelector: () => ({ closest: (q) => q === '[data-slot]' ? slot : null }) }
    const seen = []
    for (let f = 0; f < 6; f++) { const w = v._previewWant(); seen.push(w.socket); s.preview(w.slot, w.socket) }
    check('a shelf tire highlighted: the look stays on the worst corner, frame after frame', seen.every(k => k === 'tireFR'), seen.join())
}

// FEAT-438 (DEC-996): a swap that undoes an earlier one in the cart cancels it; A to B to C keeps one swap. Always: the truck and
// the inventory end exactly as the stacked lines would leave them.
{
    const dm = new DamageModel({ params: { ...RANGER_PARAMS } }), ps = new PartsSystem({ params: { ...RANGER_PARAMS }, damage: dm })
    let slots = 12, w = 200
    const inv = new InventorySystem({ slotCap: () => slots }); inv.start(); ps.start()
    const owes = { labour: false }
    const c = new ServiceCenter({ ...svc, damage: dm, parts: ps, inventory: inv, money: () => w, spend: ($) => { w -= $; return true }, earn: ($) => { w += $ }, onChange: null,
        onMom: (id, k) => PARTS[id]?.slot === 'tire' && owes[k], useMom: (id, k) => { owes[k] = false } })
    for (const [t, v] of [['springFront', 0.63], ['damperFront', 0.71], ['tireFL', 0.39], ['tireFR', 0.8], ['tireRL', 0.52], ['oil', 0.5]]) dm.set(t, v)
    for (let i; (i = inv.list().findIndex(r => PARTS[r.id])) >= 0;) inv.take(i)
    for (const [id, v] of [['springsHD', 0.9], ['springsSport', 0.8], ['dampersHD', 0.6], ['tireSport', 0.7], ['tireOffroad', 0.75], ['spareTire', 0.95]]) inv.grant(id, 1, { cond: v })
    const s0 = c._state(), at = (id, cond) => inv.list().findLast(r => r.id === id && (cond == null || r.cond === cond))?.index
    const swap = (id, socket, cond) => c.queue('exchange', [at(id, cond), socket], `Fit ${id}`)
    const labels = () => c.cart.map(l => l.label).join()
    const empty = () => !c.cart.length && !c.pending() && c._state() === s0 && c.total().price === 0 && c.total().hours === 0
    const oem = ps.fitted('springsFront'), one = c.fitLabour('springsHD', 'springsFront')

    for (const [sock, id] of [['springsFront', 'springsHD'], ['dampersFront', 'dampersHD'], ['tireFL', 'tireSport'], ['tireFL', 'spareTire']]) {
        const off = id === 'spareTire' ? id : ps.fitted(sock), cond = ps.condOf(sock)
        const queued = swap(id, sock) && c.cart.length === 1 && c.total().price > 0 && c._state() !== s0
        check(`FEAT-438: ${id} onto ${sock}, then the old one back: the cart is empty`, queued && swap(off, sock, cond) && empty(), labels())
    }
    swap('springsHD', 'springsFront'); swap('springsSport', 'springsFront')
    check('FEAT-438: A to B to C: one line, C on, A and B carried, one fitting charge', labels() === 'Fit springsSport' && ps.fitted('springsFront') === 'springsSport'
        && near(c.total().price, one.price) && near(c.total().hours, one.hours) && at(oem, 0.63) >= 0 && at('springsHD') >= 0 && c.offRow(c.cart[0])?.id === oem, labels())
    check('FEAT-438: …and back to A empties it', swap(oem, 'springsFront', 0.63) && empty(), labels())
    swap('tireSport', 'tireFL'); swap('tireOffroad', 'tireFL')
    check('FEAT-438: the same on a corner, tire to tire to tire', labels() === 'Fit tireOffroad' && ps.fitted('tireFL') === 'tireOffroad', labels())
    c.discard()
    c.queue('swapCorners', [0, 1], 'x'); c.queue('swapCorners', [1, 0], 'y')
    check('FEAT-438: the same two corners swapped twice cancel', empty(), labels())
    c.queue('swapCorners', [0, 1], 'x'); c.queue('swapCorners', [0, 2], 'y')
    check('FEAT-438: two different corner swaps are both work', labels() === 'x,y', labels())
    c.discard()

    swap('springsHD', 'springsFront'); c.queue('changeOil', [], 'oil'); swap('dampersHD', 'dampersFront'); c.queue('sellOwned', [at('tireSport')], 'sell'); swap(oem, 'springsFront', 0.63)
    check('FEAT-438: the lines beside it stay', labels() === 'oil,Fit dampersHD,sell' && ps.fitted('springsFront') === oem, labels())
    c.discard()
    swap('springsHD', 'springsFront'); c.queue('sellOwned', [at(oem, 0.63)], 'sell'); swap('springsSport', 'springsFront')
    check('FEAT-438: the old part sold in between stays sold', labels() === 'Fit springsSport,sell' && c.cart[1].earn > 0 && at(oem, 0.63) === undefined, labels())
    c.discard()
    // the parked truck wears by a hair between two presses (the loop runs under the open shop)
    const wear = () => { for (const t of ['tireFL', 'tireFR', 'springFront', 'oil', 'engine']) dm.set(t, dm.get(t) - 1e-4) }
    for (const [sock, id] of [['springsFront', 'springsHD'], ['tireFL', 'tireSport']]) {
        const off = ps.fitted(sock)
        c.queue('align', [], 'a'); c.queue('changeOil', [], 'oil'); wear(); swap(id, sock); wear(); swap(off, sock); wear()
        check(`FEAT-438: ${sock}: a hair of wear between the presses is still a swap back`, labels() === 'oil' && ps.fitted(sock) === off, labels())
        c.discard()
    }
    inv.amend(at('springsHD'), { cond: 0.5 })
    swap('springsHD', 'springsFront'); c.queue('repair', ['springFront', 0.8], 'repair'); swap(oem, 'springsFront', 0.63)
    check('FEAT-438: the new part repaired in between: the repair is not lost, both swaps stay', c.cart.length === 3 && at('springsHD', 0.8) >= 0, labels())
    c.discard(); inv.amend(at('springsHD'), { cond: 0.9 })
    check('FEAT-438: …and a discard is exact', empty())

    stock(['springsSport', 1])
    c.queue('buyAndFit', [0, 'springsFront'], 'Buy Sport springs · fit front springs'); swap(oem, 'springsFront', 0.63)
    check('FEAT-438: a bought part taken off again stays bought, its fitting goes', labels() === 'Buy Sport springs' && near(c.total().price, c.buyQuote(0)?.price ?? PARTS.springsSport.price * tier)
        && c.total().hours === 0 && ps.fitted('springsFront') === oem && at('springsSport', 1) >= 0, labels())
    c.discard()

    // Mom's free fitting: the first swap uses it, it is free again once that is cancelled, and A to B to C is one use of it
    owes.labour = true
    const old = ps.fitted('tireFL')
    swap('tireSport', 'tireFL')
    check('FEAT-438: Mom pays the first fitting', c.total().price === 0 && c.fitLabour('tireSport', 'tireFL').price > 0)
    swap(old, 'tireFL', 0.39)
    check('FEAT-438: …cancelled, her free one is back', empty() && owes.labour && c.fitLabour('tireSport', 'tireFL').price === 0, labels())
    swap('tireSport', 'tireFL'); swap('tireOffroad', 'tireFL')
    check('FEAT-438: …and A to B to C is one free fitting', c.cart.length === 1 && c.total().price === 0, labels())
    c.discard()

    // DEC-970: full, with a bought part's old one over the limit: put the old one back and the bought one is what has no slot
    slots = inv.slotsUsed()
    check('FEAT-438: full, a swap and its undo never wait for room', swap('springsHD', 'springsFront') && c.noRoom.length === 0 && swap(oem, 'springsFront', 0.63) && c.noRoom.length === 0 && empty())
    c.queue('buyAndFit', [0, 'springsFront'], 'Buy Sport springs · fit front springs')
    const over = c.noRoom.map(r => r.id).join()
    swap(oem, 'springsFront', 0.63)
    check('FEAT-438: …the room check follows what the cart really leaves', over === oem && c.noRoom.map(r => r.id).join() === 'springsSport' && !c.checkout(), `${over} / ${c.noRoom.map(r => r.id)}`)
    c.discard()
    inv.start()   // one run inventory for every InventorySystem: leave it as a new run has it
}

// FEAT-400: mom's tire says it is free and from her on the closed row; every other row keeps its price
{
    const v = Object.create(ServiceScreen.prototype)
    v.service = { onMom: (id) => id === 'tireStandard', shelfPrice: () => 8.16 }
    const text = (id) => v._shelfInfo({ id, cond: 1, expiresAt: Infinity }, 0, 0).replace(/<[^>]*>/g, ' ').replace(/ +/g, ' ').trim()
    check("shelf row: mom's tire is free, from Mom", text('tireStandard') === '100% free from Mom' && text('wheelSteel') === '100% $8.16 always', text('tireStandard'))
}

// FEAT-403 slice 12 (DEC-805): the optional goals' classifier, and the ticks land at checkout only (never on queue or discard)
{
    check('goals: food carried or eaten ticks eat, a camp item ticks camp', goalOf('buyToInventory', 'bagOfPeanuts') === 'eat'
      && goalOf('buyAndEat', 'dinnerMeal') === 'eat' && goalOf('buyToInventory', 'bedroll') === 'camp')
    check('goals: a tire that is not Old, fitted (bought or from the inventory), ticks tires, a stock one too (DEC-830); an old tire does not',
      goalOf('buyAndFit', 'tireSport') === 'tires' && goalOf('exchange', 'tireOffroad') === 'tires'
      && goalOf('buyAndFit', 'tireStandard') === 'tires' && goalOf('buyAndFit', 'tireOld') === null && goalOf('swapPair', 'spareTire') === 'tires')
    check('goals: any other better part fitted ticks truck; a part carried, a repair, a stock part do not',
      goalOf('buyAndFit', 'springsHD') === 'truck' && goalOf('fitFromInventory', 'turbo') === 'truck'
      && goalOf('buyToInventory', 'turbo') === null && goalOf('repair', 'engine') === null && goalOf('buyAndFit', 'dampersOEM') === null)
    // FEAT-400: after "upgrade the truck" the list names the next part: the V6 until it is in or aboard, then the cheapest real step up
    { const was = runShelves.shops; runShelves.shops = {}
      const jal = { engine: 'engineI4', exhaust: 'exhaustMod', springs: 'springsOEM', brakesFront: 'brakesFrontSport', brakesRear: 'brakesRearOEM' }
      const first = nextPart(jal, [], 10), v6 = { ...jal, engine: 'engineStock' }, then = nextPart(v6, [], 10)
      check('goals: the next part is the V6 for a truck on the four-cylinder, and buying it counts as an upgrade', first?.id === 'engineStock' && goalOf('buyAndFit', 'engineStock') === 'truck', first?.id)
      check('goals: with the V6 in, or in the bed, the cheapest part better than its socket holds, never one owned', then && then.id !== 'engineStock' && PARTS[then.id].slot !== 'exhaust'
        && nextPart(jal, ['engineStock'], 10).id === then.id && nextPart(v6, [then.id], 10)?.id !== then.id, then?.id)
      runShelves.shops = was }
    const ticks = [], said = []
    let w = 100
    const g = new ServiceCenter({ ...svc, money: () => w, spend: ($) => { if ($ > w + 1e-9) return false; w -= $; return true }, goal: (k) => ticks.push(k), paid: (lines, spend) => said.push([lines.map(l => l.id).join("+"), spend]) })
    stock(['bagOfPeanuts'], ['tireSport'], ['bedroll'])
    g.queue('buyToInventory', [0], 'peanuts'); g.queue('buyAndFit', [1, 'tireFL'], 'tire')
    check('goals: nothing ticks on queue, nor on a discard', ticks.length === 0 && (g.discard(), ticks.length === 0))
    stock(['bagOfPeanuts'], ['tireSport'], ['blanket'])
    g.queue('buyToInventory', [0], 'peanuts'); g.queue('buyAndFit', [1, 'tireFL'], 'tire'); g.queue('buyToInventory', [2], 'bed')
    check('goals: checkout ticks each paid line\'s goal', g.checkout() && ticks.join() === 'eat,tires,camp', ticks.join())
    // FEAT-400: the review's springs (sport at 45 % over 63 %): no tick, the line says so; from 80 % the same part ticks
    { const line = (cond, was) => { for (const t of SLOTS.springsFront.tracks) g.damage.set(t, was); stock(['springsSport', cond]); g.queue('buyAndFit', [0, 'springsFront'], 'springs'); const l = g.cart[0]; g.discard(); return l }
      const bad = line(0.45, 0.63), good = line(0.8, 0.63)
      check('goals: a better kind in worse condition ticks nothing and is marked; in better condition it ticks', bad?.worse === true && bad.goal === null && good?.worse === false && good.goal === 'truck', JSON.stringify([bad, good])) }
    check('FEAT-396: the shopkeeper hears one paid cart: what was in it and what it cost', said.length === 1 && said[0][0] === 'bagOfPeanuts+tireSport+blanket' && near(said[0][1], 100 - w), JSON.stringify(said))
}

// FEAT-244: every level of the Maintenance tree wears the worst condition under it — a flat tire (0) reaches its
// corner and its category, a clean sibling does not hide it, a node with nothing that wears has none.
{
  const tire = { c: worstUnder(0, []) }, wheel = { c: worstUnder(0.9, []) }
  const corner = { c: worstUnder(Math.min(0, 0.9), [tire, wheel, '<html row>']) }
  const cat = { c: worstUnder(null, [corner, { c: worstUnder(0.95, []) }, { c: worstUnder(null, ['x']) }]) }
  check('FEAT-244: a flat tire is 0 at the tire, its corner and its category', tire.c === 0 && corner.c === 0 && cat.c === 0)
  check('FEAT-244: the worst sibling wins, a node with nothing that wears is null', worstUnder(null, [{ c: 0.7 }, { c: 0.4 }, { c: null }]) === 0.4 && worstUnder(null, ['row']) === null)
}

console.log(fails ? `\n${fails} FAILED` : '\nservice gate: ALL OK')
process.exit(fails ? 1 : 0)
