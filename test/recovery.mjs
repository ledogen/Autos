// test/recovery.mjs — SM-3 Recovery card gate.
//
//   1. Can't continue = dry with no gas can. A flat is not, and nor is a worn engine (it starts).
//   2. The card is the tows (owner, 2026-10-20 — the gas can and the spare are inventory uses):
//      the fuel tow only when dry, the service-center tow any time, each priced against the wallet.
//   3. The run can end only when stuck AND nothing that cures it is affordable.
//   3b. FEAT-162: also stuck — the engine seized; a wheel collapsed with no spare to put on; on its side
//      or roof with no hi-lift. Each option cures only its own: the shop tow anything, the fuel tow the
//      tank (and the roll), the tire service the wheels — and a set of them can cure it between them.
//      Parked at a shop, the 0 km tow there cures only a roll: its bench and shelf are the cure [DEFAULT,
//      the orchestrator's reading of the owner's rule].
//   3c. The mobile tire service (amendment 5): new stock parts where a tire or wheel is dead, a patch on
//      a sound flat; (parts + the shop's labor) × 1.5 + the call-out, × the tier; the tow's wait, then
//      the fitting. Nothing to fix, or no shop, no quote.
//   4. The spare (fitSpare, on the corner the player picks): an ordinary inventory part (owner,
//      2026-10-21). It is a mounted pair, so its tire goes on with its wear and its wheel with its own
//      (a bent rim there is gone); the flat is gone. The corner's pair comes off STILL MOUNTED,
//      remembering its tire, wear, wheel and puncture, into the room the spare left — so a full
//      inventory still has room. Plugged, it goes back on as itself. Any corner, flat or not (owner,
//      2026-10-22); a flat spare never goes on.
//   5. The plug kit (owner, 2026-10-21): one plug per kit, on the flat the player picks — a corner or a
//      tire in the inventory; the hole is fixed, the wear is not. The stop is 2 h by hand, 30 min with
//      a compressor, and the compressor is only offered when one is aboard. Nothing is spent when
//      nothing happens.
//   6. A part you swap by hand (the spare air filter, items.md): it goes on with its wear for the
//      part's by-hand time (15 min); the old one comes off into the inventory with its own. Anything else
//      is refused.
//   7. Field repairs (items.md §7): zip ties +10% on a panel or lamp, never the radiator; duct tape +20% on a
//      panel only; 15 min a use, never past REPAIR_CAP; a pack's uses run down before the next opens.
//   8. The jerry can: pours what the tank takes and stays, lighter; empty or into a full tank, nothing.
//
// Pure node: no THREE, no DOM.
import { readFileSync } from 'node:fs'
import { recoveryCard, tireServiceQuote, tireService, fitSpare, plugTire, plugMethods, spareFitHours, swapCorners, swapCornerHours, fitRoadside, fieldRepair, pourCan } from '../src/recovery.js'
import { REPAIR_CAP, PARTS, PATCH, HUB, BEAD } from '../data/parts.js'
import { towPrice, towHours, fuelDeliveryQuote } from '../src/fuel-stop.js'
import { ECONOMY_PARAMS } from '../src/economy.js'
import { InventorySystem } from '../src/inventory.js'
import { PartsSystem } from '../src/parts.js'
import { DamageModel } from '../src/damage.js'
import { RANGER_PARAMS } from '../data/ranger.js'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const near = (a, b) => Math.abs(a - b) < 1e-9
const tow = (price) => ({ price, km: 2, hours: 1 })
const base = { dry: false, gasCan: false, seized: false, rolled: 0, hiLift: false, flats: [], collapsed: [], spares: 0,
  money: 20, fuelTow: tow(14), shopTow: tow(16), tireService: null, atShop: null }
const acts = (c) => c.opts.map(o => o.act + (o.enabled ? '' : '-')).join()

// ── 1–3. The card ─────────────────────────────────────────────────────────────────────────────
let c = recoveryCard(base)
check('a sound parked truck: roadside, not stuck, the shop tow only', c.head === 'roadside' && !c.stuck && acts(c) === 'towShop')
c = recoveryCard({ ...base, flats: [2] })
check('a flat is not stuck, and the card is still just the tow', c.head === 'flat tire' && !c.stuck && acts(c) === 'towShop')
c = recoveryCard({ ...base, dry: true, gasCan: true })
check('dry with a can: not stuck, both tows', !c.stuck && acts(c) === 'towFuel,towShop')
c = recoveryCard({ ...base, dry: true, money: 15 })
check('dry, no can: stuck, fuel tow affordable, shop tow not', c.stuck && acts(c) === 'towFuel,towShop-' && !c.canEnd)
c = recoveryCard({ ...base, dry: true, money: 5 })
check('dry and broke: the run can end', c.stuck && c.canEnd)
c = recoveryCard({ ...base, dry: true, gasCan: true, money: 0 })
check('dry and broke with a can: the can is the way out, never the end', !c.canEnd)

// ── 3b. FEAT-162: what else strands it ─────────────────────────────────────────────────────────
c = recoveryCard({ ...base, seized: true })
check('a seized engine is stuck; the shop tow is the way out', c.stuck && c.why.join() === 'seized' && c.head === 'the engine seized' && !c.canEnd)
c = recoveryCard({ ...base, seized: true, money: 5 })
check('…and broke, the run ends; the cure it fell short of is the shop tow', c.canEnd && c.cure?.acts.join() === 'towShop')
c = recoveryCard({ ...base, collapsed: [2], spares: 1 })
check('a collapsed wheel with a spare aboard is not stuck', !c.stuck && c.head === 'a wheel gave out')
c = recoveryCard({ ...base, collapsed: [2, 3], spares: 1 })
check('…two collapsed and one spare is', c.stuck && c.why.join() === 'wheel')
c = recoveryCard({ ...base, collapsed: [2], money: 13, tireService: tow(12) })
check('no spare: the tire service cures it when the shop tow is out of reach', c.stuck && !c.canEnd && c.cure?.acts.join() === 'tireService'
  && acts(c) === 'towShop-,tireService')
c = recoveryCard({ ...base, collapsed: [2], seized: true, money: 13, tireService: tow(12) })
check('…but not a seized engine as well: the run ends', c.canEnd && c.why.join() === 'seized,wheel' && c.cure?.acts.join() === 'towShop')
c = recoveryCard({ ...base, rolled: 2, money: 0 })
check('on its roof with no hi-lift and no money: the end', c.canEnd && c.head === 'on its roof')
check('on its side with a hi-lift aboard: not stuck', !recoveryCard({ ...base, rolled: -1, hiLift: true }).stuck)
c = recoveryCard({ ...base, rolled: 1, dry: true, money: 15 })
check('dry and on its side: the pump\'s tow truck sets it upright too', !c.canEnd && c.cure?.acts.join() === 'towFuel' && c.head === 'out of fuel')
c = recoveryCard({ ...base, dry: true, seized: true, money: 15 })
check('dry and seized: it takes both tows, so the run ends', c.canEnd && c.cure?.acts.join() === 'towFuel,towShop')
c = recoveryCard({ ...base, dry: true, collapsed: [1], money: 27, shopTow: tow(30), tireService: tow(12) })
check('dry with a collapsed wheel: the fuel tow and the tire service between them', !c.canEnd
  && c.cure?.acts.join() === 'towFuel,tireService' && near(c.cure.price, 26))
const shop = { seized: 207, wheel: 14 }
c = recoveryCard({ ...base, seized: true, money: 50, shopTow: { price: 10, km: 0, hours: 3 }, atShop: shop })
check('seized AT the shop: the 0 km tow cures nothing; short of the rebuild, the run ends', c.canEnd
  && c.cure?.acts.join() === 'shopFix' && c.cure.price === 207)
check('…with the rebuild in the wallet it goes on', !recoveryCard({ ...base, seized: true, money: 210, atShop: shop }).canEnd)
c = recoveryCard({ ...base, collapsed: [0, 1], spares: 1, money: 13, atShop: shop })
check('a wheel short at the shop: one wheel and its fitting', c.canEnd && c.cure?.price === 14)
c = recoveryCard({ ...base, rolled: 2, money: 12, shopTow: { price: 10, km: 0, hours: 3 }, atShop: shop })
check('…but on its roof at the shop, the tow truck still sets it on its wheels', !c.canEnd && c.cure?.acts.join() === 'towShop')
check('a sound truck at the shop: nothing to cure', recoveryCard({ ...base, money: 0, atShop: shop }).cure === null)

// ── 3d. The A2 audit (FEAT-400) ────────────────────────────────────────────────────────────────
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
check('F3: dry, the shop tow is no cure (no fuel there), even when it is all the wallet covers',
  recoveryCard({ ...base, dry: true, fuelTow: tow(30), money: 20 }).canEnd && main.includes('no fuel there'))
// F2: `call` keeps the chip up on a POI's ground (main.js _updateRecovery).
const call = (s) => recoveryCard({ ...base, ...s }).call
check('F2: stuck with the money for a call (dry, seized, rolled, a wheel gone; dry on the lift): the card stays up on a POI\'s ground',
  [{ dry: true }, { seized: true }, { rolled: 2 }, { collapsed: [1] }, { dry: true, atShop: shop }, { seized: true, atPump: { price: 0.02 } }].every(call)
  && /_atPoi\(\) \|\| (\(_flatOwed\(\) && !_eveTowed\) \|\| )?recoveryCard\(_recoveryState\(\)\)\.call/.test(main))   // FEAT-424: the lesson's owed tow keeps the chip up too
check('…not for a sound truck, a broke one, or one its own bench or pump cures',
  ![{}, { dry: true, money: 1 }, { seized: true, money: 300, atShop: shop }, { dry: true, atPump: { price: 0.02 } }].some(call))
check('…and on the lift the 0 km shop tow is not sold to a truck on its wheels', acts(recoveryCard({ ...base, dry: true, atShop: shop })) === 'towFuel')
const pump = { price: 0.02 }
check('F5: dry at a pump with any fuel in the wallet: no ending; with none, the ending', !recoveryCard({ ...base, dry: true, money: 5, atPump: pump }).canEnd
  && recoveryCard({ ...base, dry: true, money: 0, atPump: pump }).canEnd && recoveryCard({ ...base, dry: true, seized: true, money: 5, atPump: pump }).canEnd
  && main.includes('atPump: pump &&'))
check('F4: the confirm step says what the wallet will hold after', main.includes('you will have $${formatMoney(money - ask.tow.price)} left'))

// ── 4. The spare ──────────────────────────────────────────────────────────────────────────────
const params = { ...RANGER_PARAMS }
const damage = new DamageModel({ params })
const parts = new PartsSystem({ params, damage })
const inv = new InventorySystem({ slotCap: () => 2 })
parts.start(); inv.start()
const spare = () => inv.list().find(r => r.id === 'spareTire')
const fit = (corner) => fitSpare(parts, damage, inv, spare()?.index ?? -1, corner)
inv.grant('spareTire', 1, { cond: 0.9 })
check('no such corner: the spare stays', fit(4) === -1 && spare()?.cond === 0.9)
parts.fit('tireSport', 0.35, 'tireRL'); damage.flat[2] = true; damage.set('wheelRL', 0.4)
check('the spare goes on the picked corner with the inventory full', inv.slotsUsed() === inv.slotCap() && fit(2) === 2)
check('…its tire on the flat corner, with its wear, holding air', parts.fitted('tireRL') === 'tireStandard' && damage.get('tireRL') === 0.9 && !damage.flat[2])
check('…on its own wheel, new', parts.fitted('wheelRL') === 'wheelSteel' && damage.get('wheelRL') === 1)
const off = spare()
check('the flat pair takes the spare\'s slot, still mounted: its tire, wear and wheel', off?.flat
  && off.tire === 'tireSport' && off.cond === 0.35 && off.wheel === 'wheelSteel' && off.wheelCond === 0.4
  && inv.pending() === null, JSON.stringify(off))
damage.flat[0] = true
check('a flat spare is never fitted', fit(0) === -1 && damage.flat[0] && spare()?.flat)
inv.amend(spare().index, { flat: false })   // a plug kit's work (section 5)
check('plugged, it goes back on as itself', fit(0) === 0 && parts.fitted('tireFL') === 'tireSport'
  && damage.get('tireFL') === 0.35 && damage.get('wheelFL') === 0.4 && !damage.flat[0])
damage.set('tireRR', 0.5)
check('a sound corner swaps too, and its pair comes off holding air', spare().flat && (inv.amend(spare().index, { flat: false }), fit(3) === 3)
  && damage.get('tireRR') === 1 && !spare().flat && spare().cond === 0.5, JSON.stringify(spare()))


// ── 3c. The tire service ──────────────────────────────────────────────────────────────────────
const shopTow = { price: 16, km: 2, hours: 4 }
damage.flat.fill(false)
for (const t of ['tireFL', 'tireFR', 'tireRL', 'tireRR', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR']) damage.set(t, 1)
check('nothing to fix: no quote', tireServiceQuote(damage, shopTow, 1, ECONOMY_PARAMS) === null)
damage.flat[0] = true; damage.set('tireFL', 0.6)
let ts = tireServiceQuote(damage, shopTow, 1.2, ECONOMY_PARAMS)
check('a sound flat: the patch × 1.5 + the call-out, × the tier; the wait, then the patch', ts && near(ts.price, (PATCH.price * 1.5 + 10) * 1.2)
  && near(ts.hours, 4 + PATCH.hours) && ts.jobs.length === 1, JSON.stringify(ts))
check('no shop in the region: no service', tireServiceQuote(damage, null, 1, ECONOMY_PARAMS) === null)
damage.set('tireRL', 0); damage.set('wheelRL', 0)
ts = tireServiceQuote(damage, shopTow, 1, ECONOMY_PARAMS)
const fitRL = PARTS.tireStandard.price + PARTS.wheelSteel.price + 2 * HUB.price + 2 * BEAD.price
check('…and a collapsed corner: a new tire and wheel at the shop\'s prices + its labour', damage.collapsed(2)
  && near(ts.price, ((PATCH.price + fitRL) * 1.5 + 10)) && near(ts.hours, 4 + PATCH.hours + 2 * HUB.hours + 2 * BEAD.hours), JSON.stringify(ts))
tireService(parts, damage, ts)
check('done: the corner stands on a new stock pair, the flat holds air, the worn tire kept', !damage.collapsed(2)
  && parts.fitted('tireRL') === 'tireStandard' && parts.fitted('wheelRL') === 'wheelSteel' && damage.get('tireRL') === 1
  && !damage.flat[0] && damage.get('tireFL') === 0.6 && tireServiceQuote(damage, shopTow, 1, ECONOMY_PARAMS) === null)

const tools = new InventorySystem({ slotCap: () => 8 }); tools.start()
check('the spare takes 2 h with the factory jack', spareFitHours(tools) === 2)
tools.grant('compressor')
check('…and a compressor changes nothing (FEAT-203)', spareFitHours(tools) === 2)
tools.grant('quickJack')
check('…1 h with the floor jack alone', spareFitHours(tools) === 1)
tools.grant('tireIron')
check('…30 min with both', spareFitHours(tools) === 0.5)
const swapBoth = swapCornerHours(tools)   // before a fresh inventory resets the one run inventory
const ironOnly = new InventorySystem({ slotCap: () => 8 }); ironOnly.start(); ironOnly.grant('tireIron')   // start() resets the one run inventory: last
check('…1 h 30 with the tire iron alone', spareFitHours(ironOnly) === 1.5)

// ── 4b. The corner swap (FEAT-177): two corners trade wheels, no spare, twice a tire change ────────────────────
const sw = new PartsSystem({ params, damage })
sw.start(); damage.flat.fill(false)
sw.fit('tireSport', 0.35, 'tireFL'); damage.set('wheelFL', 0.6); damage.flat[0] = true
damage.set('tireRR', 0.8); damage.set('wheelRR', 0.9); damage._bendWheel(3, 0.2)
const toeRR = damage.toeOffsetDeg[3]
check('swap FL and RR', swapCorners(sw, damage, 0, 3))
check('…the sport tire, its wear and its puncture moved to RR', sw.fitted('tireRR') === 'tireSport' && damage.get('tireRR') === 0.35
  && damage.flat[3] && params._tireGrip[3] === PARTS.tireSport.grip)
check('…RR\'s tire and wheel came to FL, holding air', sw.fitted('tireFL') === 'tireStandard' && damage.get('tireFL') === 0.8
  && damage.get('wheelFL') === 0.9 && !damage.flat[0] && params._tireGrip[0] === 1)
check('…FL\'s wheel went with its tire', damage.get('wheelRR') === 0.6)
check('…the bent hub stays where it is', damage.toeOffsetDeg[3] === toeRR && toeRR !== 0)
check('a corner with itself, or no such corner: nothing', !swapCorners(sw, damage, 1, 1) && !swapCorners(sw, damage, 0, 4))
const bare = new InventorySystem({ slotCap: () => 8 }); bare.start()
check('the swap is two tire changes: 4 h with the factory jack, 1 h with both tools', swapCornerHours(bare) === 4 && swapBoth === 1)

// ── 5. The plug kit ───────────────────────────────────────────────────────────────────────────
const inv2 = new InventorySystem({ slotCap: () => 8 })
inv2.start()
const kits = () => inv2.list().find(r => r.id === 'tirePlugKit')?.n ?? 0
damage.flat.fill(false)
check('no kit, nothing happens', plugTire(damage, inv2, 'pump', { corner: 1 }) === -1)
inv2.grant('tirePlugKit', 2)
check('a tire holding air spends no plug', plugTire(damage, inv2, 'pump', { corner: 1 }) === -1 && kits() === 2)
check('the pump is always there; no compressor, no compressor', plugMethods(inv2).join() === 'pump'
  && plugTire(damage, inv2, 'compressor', { corner: 1 }) === -1)
damage.flat[1] = true; damage.set('tireFR', 0.6)
inv2.grant('quickJack')
check('by hand, floor jack aboard: the whole stop is still two hours (FEAT-203)', plugTire(damage, inv2, 'pump', { corner: 1 }) === 2)
check('…the hole is fixed, the wear is not, one plug spent', !damage.flat[1] && damage.get('tireFR') === 0.6 && kits() === 1)
inv2.grant('compressor'); inv2.grant('tireSport', 1, { cond: 0.7, flat: true })
const looseTire = inv2.list().find(r => r.id === 'tireSport')
check('a compressor aboard offers both', plugMethods(inv2).join() === 'pump,compressor')
check('a flat tire in the inventory, with the compressor: half an hour', plugTire(damage, inv2, 'compressor', { index: looseTire.index }) === 0.5)
const plugged = inv2.list().find(r => r.id === 'tireSport')
check('…it holds air, keeps its wear, and the last kit is gone', !plugged.flat && plugged.cond === 0.7 && kits() === 0)

// ── 6. The spare air filter ───────────────────────────────────────────────────────────────────
damage.set('airFilter', 0.15)
inv2.grant('airFilterStock', 1, { cond: 0.9 })
const filt = () => inv2.list().find(r => r.id === 'airFilterStock')
check('a part with no roadside fit is refused', fitRoadside(parts, inv2, inv2.list().findIndex(r => r.id === 'compressor')) === -1)
check('the filter goes on in 15 min, with its wear', fitRoadside(parts, inv2, filt().index) === 0.25 && damage.get('airFilter') === 0.9)
check('…and the clogged one comes off into the inventory', filt()?.cond === 0.15, JSON.stringify(filt()))

// ── 7. Field repairs ──────────────────────────────────────────────────────────────────────────
const fr = new InventorySystem({ slotCap: () => 8 }); fr.start()
fr.grant('zipTies', 2); fr.grant('ductTape')
const zips = () => fr.list().find(r => r.id === 'zipTies')
damage.set('headlightL', 0.3); damage.set('armorLeft', 0.75); damage.set('radiator', 0.5)
check('zip ties on a lamp: +10%, instant (FEAT-325)', fieldRepair(damage, fr, 'zipTies', 'headlightL') === 0
  && Math.abs(damage.get('headlightL') - 0.4) < 1e-9)
check('…one use of the open pack is spent', zips().n === 2 && zips().left === 4, JSON.stringify(zips()))
check('zip ties on the radiator are refused (owner, 2026-11-13: stop-leak only)', fieldRepair(damage, fr, 'zipTies', 'radiator') === -1 && damage.get('radiator') === 0.5)
check('duct tape on a lamp is refused, nothing spent', fieldRepair(damage, fr, 'ductTape', 'headlightL') === -1
  && fr.list().find(r => r.id === 'ductTape').left === 3)
check('duct tape on a panel stops at the cap, instant (FEAT-325)', fieldRepair(damage, fr, 'ductTape', 'armorLeft') === 0 && damage.get('armorLeft') === REPAIR_CAP)
check('…and a part at the cap is refused', fieldRepair(damage, fr, 'zipTies', 'armorLeft') === -1)
for (let i = 0; i < 4; i++) { damage.set('headlightR', 0.1); fieldRepair(damage, fr, 'zipTies', 'headlightR') }
check('the fifth use finishes the pack and the next opens full', zips().n === 1 && zips().left === 5, JSON.stringify(zips()))
for (let i = 0; i < 5; i++) { damage.set('headlightR', 0.1); fieldRepair(damage, fr, 'zipTies', 'headlightR') }
check('…and the last pack is gone with its last use', !zips() && fieldRepair(damage, fr, 'zipTies', 'headlightR') === -1)

// ── 8. The jerry can ──────────────────────────────────────────────────────────────────────────
const jc = new InventorySystem({ slotCap: () => 8 }); jc.start()
const kg0 = jc.stowedKg()
jc.grant('jerryCan')
const can = () => jc.list().find(r => r.id === 'jerryCan')
check('a jerry can comes full: 5 gal, 16 kg', can().gal === 5 && Math.abs(jc.stowedKg() - kg0 - 16.1) < 0.01, `${(jc.stowedKg() - kg0).toFixed(2)} kg`)
const tank = { gal: 14.5, dry: false }
check('it pours what the tank takes', pourCan(tank, 16.5, jc, can().index) === 2 && tank.gal === 16.5 && can().gal === 3)
check('…and stays, lighter', Math.abs(jc.stowedKg() - kg0 - 2 - 3 * 2.82) < 0.01)
check('into a full tank, nothing moves', pourCan(tank, 16.5, jc, can().index) === 0 && can().gal === 3)
const dry = { gal: 0, dry: true }
check('a dry tank takes the rest', pourCan(dry, 16.5, jc, can().index) === 3 && !dry.dry && can().gal === 0)
check('an empty can pours nothing', pourCan({ gal: 0, dry: true }, 16.5, jc, can().index) === 0)

// ── 9. FEAT-370 (DEC-654): the fuel delivery — fills the tank in place, cures only 'dry', under both tows ──
const dlv = { price: 12.3, km: 2, hours: 1, gal: 16.5 }
c = recoveryCard({ ...base, dry: true, fuelDelivery: dlv })
check('dry: the delivery is offered beside both tows, and is the cheapest cure', acts(c) === 'fuelDelivery,towFuel,towShop' && c.cure.acts.join() === 'fuelDelivery' && near(c.cure.price, 12.3))
c = recoveryCard({ ...base, fuelDelivery: dlv })
check('not dry: no delivery', !acts(c).includes('fuelDelivery'))
c = recoveryCard({ ...base, dry: true, fuelDelivery: null })
check('no seller known: no delivery', !acts(c).includes('fuelDelivery'))
c = recoveryCard({ ...base, dry: true, seized: true, fuelDelivery: dlv })
check('dry AND seized: the delivery cures dry only, the shop tow the engine', c.cure.acts.join() === 'fuelDelivery,towShop')
c = recoveryCard({ ...base, dry: true, rolled: 2, fuelDelivery: dlv })
check('dry on its roof: the delivery does not set it up, the fuel tow does', c.cure.acts.join() === 'towFuel')
c = recoveryCard({ ...base, dry: true, money: 12.3, fuelDelivery: dlv })
check('the wallet covers only the delivery: it is the way out', !c.canEnd && c.opts[0].enabled && !c.opts[1].enabled)
let worst = Infinity, n = 0, bad = 0
for (let tier = 1; tier <= 5; tier++) for (const d of [0.5, 1, 2, 5, 10, 20, 30]) for (const shopKm of [0.5, 3, 30]) for (const f of [0.95, 1.05]) {
  const ft = { km: d, hours: towHours(d, ECONOMY_PARAMS) }, caps = [towPrice(d, tier, ECONOMY_PARAMS), towPrice(shopKm, tier, ECONOMY_PARAMS)]
  const q = fuelDeliveryQuote(16.5, RANGER_PARAMS.fuelPricePerGal * f, ft, caps, tier, ECONOMY_PARAMS)
  worst = Math.min(worst, Math.min(...caps) - q.price); n++
  if (!(q.price < Math.min(...caps) && q.price > 0 && q.hours === ft.hours)) bad++
}
check(`delivery price < both tows over ${n} cases (km 0.5-30, tiers 1-5); closest margin $${worst.toFixed(2)}`, !bad && worst > 0)
check('day 1, 2 km, a full 16.5 gal tank: $12.31 against the $14 tow', fuelDeliveryQuote(16.5, 0.5, { km: 2, hours: 4 }, [14, 16], 1, ECONOMY_PARAMS).price === 12.31)

console.log(fails ? `\n${fails} FAILED` : '\nrecovery gate: ALL OK')
process.exit(fails ? 1 : 0)
