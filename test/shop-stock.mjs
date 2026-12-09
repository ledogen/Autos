// test/shop-stock.mjs — SM-3 / FEAT-137 rotating shelf gate (owner, 2026-10-22).
//
//   1. Rolls over many shop-hours: the fill rate, and each item's share of the fills following its
//      data/stock-weights.js weight; nothing outside the table, never a massless 'none' part, and
//      every stocked id sellable (a part, or an item with a price). Mission rewards share the table:
//      over many draws a source's bonus rewards follow the same weights (unlisted = 1).
//   2. Condition: new at P_NEW, otherwise used inside USED_COND; non-part items carry none.
//   3. Lifetimes inside LIFE_H.
//   4. Mean occupancy of the auto shop's random slots run hour by hour (reported; checked against the two-state estimate).
//   5. Same seed → same shelf; another seed → another.
//   6. Buying empties the slot; an item is gone once its time is up.
//   7. FEAT-165/168: every shop, every hour, ends its shelf with its staples (standard tire, air filter,
//      plug kit, ... the V6), new; buying one leaves it. The standard tire rolls in the pool too.
//   8. FEAT-104 / FEAT-378: the storefronts. Every line is a priced item (no part); a store with no pool has no
//      slots; a storefront's pool rolls only its own lines; the prices moved off REWARD_VALUE still read the same.
//   9. FEAT-378 / DEC-665: every upgrade (T1/T2/T3) of every vendor kind is out in every one of its windows.
//
// Pure node: no THREE, no DOM.
import { rollSlot, startShelves, shelf, take, shelfPrice, runShelves, slotsOf, SHOP_TYPES } from '../src/shop-stock.js'
import { P_FILL, LIFE_H, P_NEW, USED_COND, ITEM_PRICE, SOLD, VENDOR, TIER } from '../data/shop-stock.js'
import { STOCK_WEIGHT } from '../data/stock-weights.js'
import { PARTS } from '../data/parts.js'
import { ITEMS } from '../data/items.js'
import { REWARD_CATS, TIRE_REWARD_X } from '../data/offers.js'
import { pickReward, rewardsIn, rewardValue } from '../src/offer-board.js'
import { mulberry32 } from '../src/seed.js'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
/** |got − want| inside 4 standard errors of a binomial share over n draws. */
const share = (label, hits, n, want) => {
  const got = hits / n, sd = Math.sqrt(want * (1 - want) / n)
  check(`${label}: ${(got * 100).toFixed(2)}% ≈ ${(want * 100).toFixed(2)}%`, Math.abs(got - want) < 4 * sd + 1e-4)
}

// ── 1. Roll statistics ────────────────────────────────────────────────────────────────────────
const SLOTS = slotsOf('autoShop')
const roles = (type, f) => Object.entries(SOLD[type]).filter(([, r]) => f(r)).map(([id]) => id)
const STAPLES = (type) => roles(type, r => r.includes('staple'))
const SHELF = Object.fromEntries(roles('autoShop', r => r.includes('pool')).map(id => [id, STOCK_WEIGHT[id]]))
const bad = [...new Set(Object.values(SOLD).flatMap(Object.keys))].filter(id => !ITEMS[id] || !(PARTS[id] ? PARTS[id].massKg > 0 : ITEM_PRICE[id] > 0))
check('every sold id is a carried part or a priced item', bad.length === 0, bad.join())
check('every role is staple, pool, staple+pool or a tier', Object.values(SOLD).flatMap(Object.values).every(r => ['staple', 'pool', 'staple+pool'].includes(r) || r in TIER.days))
check('the auto shop\'s pool rolls at the stock weights (all above nothing)', Object.values(SHELF).every(w => w > 0))
check('DEC-653: the turbo and the supercharger are on no shelf', !Object.values(SOLD).some(s => 'turbo' in s || 'supercharger' in s))
startShelves(12345)
const fills = []
let rolls = 0
for (let shop = 0; shop < 40; shop++) {
  for (let h = 0; h < 20000; h++) {
    rolls++
    const e = rollSlot(`autoShop:${shop}`, h, h % SLOTS)
    if (e) fills.push(e)
  }
}
const pFill = fills.length / rolls
check(`fill rate ${pFill.toFixed(4)} ≈ P_FILL ${P_FILL}`, Math.abs(pFill - P_FILL) < 0.003)
const W = Object.values(SHELF).reduce((a, w) => a + w, 0)
const n = {}
for (const e of fills) n[e.id] = (n[e.id] ?? 0) + 1
check('nothing outside the pool', Object.keys(n).every(id => SHELF[id] > 0))
for (const [id, w] of Object.entries(SHELF)) share(`shelf ${id}`, n[id] ?? 0, fills.length, w / W)

// Rewards: every source's pool at every gate, drawn many times, follows the same weights.
for (const [src, { cats }] of Object.entries(REWARD_CATS)) {
  for (const gate of ['C', 'B', 'A', 'S']) {
    const at = rewardsIn(cats, 24 * 30).filter(r => r.gates.includes(gate))
    if (at.length < 2) continue
    const rand = mulberry32(7), N = 40000, got = {}
    for (let i = 0; i < N; i++) { const id = pickReward(at, rand()).id; got[id] = (got[id] ?? 0) + 1 }
    const w = (id) => (STOCK_WEIGHT[id] ?? 1) * (PARTS[id]?.slot === 'tire' ? TIRE_REWARD_X : 1)   // FEAT-325: tires × TIRE_REWARD_X
    const tw = at.reduce((a, r) => a + w(r.id), 0)
    for (const r of at) share(`reward ${src}/${gate} ${r.id}`, got[r.id] ?? 0, N, w(r.id) / tw)
  }
}

// ── 2. Condition ──────────────────────────────────────────────────────────────────────────────
const partFills = fills.filter(e => PARTS[e.id])
const pNew = partFills.filter(e => e.cond === 1).length / partFills.length
check(`new ${(pNew * 100).toFixed(1)}% ≈ ${P_NEW * 100}%`, Math.abs(pNew - P_NEW) < 0.02)
const used = partFills.filter(e => e.cond !== 1).map(e => e.cond)
check(`used condition inside ${USED_COND.join('–')}`, used.every(c => c >= USED_COND[0] && c < USED_COND[1]))
const mean = used.reduce((a, b) => a + b, 0) / used.length
check(`used condition evenly spread (mean ${mean.toFixed(3)})`, Math.abs(mean - (USED_COND[0] + USED_COND[1]) / 2) < 0.01)
check('non-part items carry no condition, and a price', fills.filter(e => !PARTS[e.id]).every(e => e.cond === null && shelfPrice(e) === ITEM_PRICE[e.id]))
const p = partFills.find(e => e.cond !== 1)
check('a used part costs its price × condition', Math.abs(shelfPrice(p) - PARTS[p.id].price * p.cond) < 1e-9)

// ── 3. Lifetimes ──────────────────────────────────────────────────────────────────────────────
let lifeOk = true
for (let h = 0; h < 200000; h++) {
  const e = rollSlot('life', h, 0)
  if (e && !(e.expiresAt - h >= LIFE_H[0] && e.expiresAt - h <= LIFE_H[1])) lifeOk = false
}
check(`lifetimes inside ${LIFE_H.join('–')} h`, lifeOk)

// ── 4. Occupancy ──────────────────────────────────────────────────────────────────────────────
startShelves(777)
let filled = 0, samples = 0
for (let h = 0; h < 40000; h++) {
  filled += shelf('occ', h + 0.5).slice(0, SLOTS).filter(Boolean).length
  samples++
}
const occ = filled / samples
// Two-state estimate: an empty slot waits (1 − p)/p hours on average (the roll the hour it empties
// counts); a fill lasts the mean life rounded up to the next whole hour (expiry is checked hourly).
const life = (LIFE_H[0] + LIFE_H[1]) / 2 + 0.5, wait = (1 - P_FILL) / P_FILL
const est = SLOTS * life / (life + wait)
console.log(`       mean occupancy ${occ.toFixed(2)} of ${SLOTS} slots (estimate ${est.toFixed(2)})`)
check('mean occupancy as the numbers imply', Math.abs(occ - est) < 0.15)
check('FEAT-378 (DEC-665): 3 random slots carry 2.25 items on average (DEC-408\'s 0.75 a slot; was 6 slots, 4.5)', SLOTS === 3 && Math.abs(occ - 2.25) < 0.15)

// ── 5. Determinism ────────────────────────────────────────────────────────────────────────────
const snap = (seed) => { startShelves(seed); return JSON.stringify([100, 130, 175.5].map(t => shelf('shopA', t))) }
check('same seed, same shelf', snap(42) === snap(42))
check('another seed, another shelf', snap(42) !== snap(43))
startShelves(42); shelf('shopA', 100)
const revisit = JSON.stringify(shelf('shopA', 130))
startShelves(42); shelf('shopA', 100); shelf('shopA', 110); shelf('shopA', 120)
check('a revisit agrees however often it was looked at in between', JSON.stringify(shelf('shopA', 130)) === revisit)

// ── 6. Buying and expiry ──────────────────────────────────────────────────────────────────────
startShelves(9)
let t = 200, s = shelf('buy', t).slice(0, SLOTS)
while (!s.some(Boolean)) s = shelf('buy', ++t).slice(0, SLOTS)
const i = s.findIndex(Boolean), e = s[i]
take('buy', i)
check('buying empties the slot', shelf('buy', t)[i] === null && runShelves.shops.buy.slots[i] === null)
startShelves(9)
s = shelf('buy', t)
check('…and the same shelf without the purchase still has it', s[i]?.id === e.id)
check('still there just before its time is up', shelf('buy', e.expiresAt - 0.01)[i]?.expiresAt === e.expiresAt)
check('gone once it is', shelf('buy', e.expiresAt)[i]?.expiresAt !== e.expiresAt)

// ── 7. What every shop always has (FEAT-165/168) ───────────────────────────────────────────────
const AUTO = STAPLES('autoShop')
let always = true
for (const seed of [1, 2, 3, 4, 5]) {
  startShelves(seed)
  for (const shop of ['autoShop:a', 'autoShop:b', 'autoShop:c']) for (let h = 0; h < 24 * 12; h += 0.5) {
    const tail = shelf(shop, h).slice(-AUTO.length)
    if (tail.some((e, k) => e?.id !== AUTO[k] || e.cond !== (PARTS[e.id] ? 1 : null) || e.expiresAt !== Infinity)) always = false
  }
}
check(`every shop, every half hour of 12 days × 5 seeds, has ${AUTO.join(' and ')}, new`, always)
check('arc trial: the standard tire (rolling too), the air filter, the brakes, the plug kit, the steel wheel and the V6 (DEC-663) are staples; the old tire is not sold',
  AUTO.join() === 'tireStandard,wheelSteel,tirePlugKit,brakesFrontStd,brakesRearStd,airFilterStock,engineStock' && SOLD.autoShop.tireStandard === 'staple+pool'
  && !('tireOld' in SOLD.autoShop) && STOCK_WEIGHT.tireStandard === 15)   // DEC-408 (owner: 15)
check('DEC-408: the old tire is a reward weight only (arc trial: it is no longer on the shelf); its reward share about equals the standard tire\'s',
  !Object.values(SOLD).some(s => 'tireOld' in s) && STOCK_WEIGHT.tireOld === 30)
startShelves(3)
const at = shelf('autoShop:a', 50).length - 1
take('autoShop:a', at)
check('buying one leaves it on the shelf', shelf('autoShop:a', 50)[at]?.id === AUTO.at(-1) && runShelves.shops['autoShop:a'].slots.length === SLOTS)

// ── 8. The storefronts (FEAT-104, FEAT-378) ──────────────────────────────────────────────────────
const lines = Object.entries(SOLD).filter(([k]) => !['autoShop', 'expeditionCamp'].includes(k)).flatMap(([, s]) => Object.keys(s))
const unpriced = lines.filter(id => !ITEMS[id] || PARTS[id] || !(ITEM_PRICE[id] > 0))
check('every storefront line is an item with a price, never a part', unpriced.length === 0, unpriced.join())
check('the sellers are the auto shop, the general store, gas station, food vendor, farm, tackle shop (FEAT-230: the coolers) and the expedition camp (DEC-511)',
  [...SHOP_TYPES].join() === 'autoShop,generalStore,gasStation,foodVendor,farm,tackleShop,expeditionCamp')
check('DEC-511/530: the camp\'s staples are the all-terrain tire, the lift kit, beans, coffee, potato and emergency gas; the rest of its shelf is upgrades',
  STAPLES('expeditionCamp').sort().join() === 'cannedBeans,coffee,emergencyGas,liftKit,potato,tireOffroad'
  && Object.values(SOLD.expeditionCamp).every(r => r === 'staple' || r in TIER.days) && slotsOf('expeditionCamp') === 0)
let stores = true
for (const seed of [1, 2, 3]) {
  startShelves(seed)
  for (const type of ['farm']) for (let h = 0; h < 24 * 12; h += 0.5) {
    const s = shelf(`${type}:a`, h, type)
    if (s.length !== STAPLES(type).length || s.some((e, k) => e.id !== STAPLES(type)[k] || e.cond !== null || e.expiresAt !== Infinity)) stores = false
  }
}
check('a store with no pool and no upgrades lists only its staples, every half hour of 12 days × 3 seeds', stores)
startShelves(3)
const fv = shelf('foodVendor:a', 50, 'foodVendor'), fvAt = fv.length - 1
take('foodVendor:a', fvAt, 'foodVendor')
check('buying from a store leaves the staple', shelf('foodVendor:a', 50, 'foodVendor')[fvAt]?.id === STAPLES('foodVendor').at(-1)
  && runShelves.shops['foodVendor:a'].slots.length === 0)
check('owner (DEC-665): the food vendor\'s burger and dinner (and coffee) always, the chili dog and fried chicken T1',
  STAPLES('foodVendor').sort().join() === 'burger,coffee,dinnerMeal' && SOLD.foodVendor.chiliDog === 'T1' && SOLD.foodVendor.friedChicken === 'T1')
check('DEC-666: the general store\'s food staples potato, apple, beans, bread and groceries; pool salad, deli sandwich, cookies, jerky',
  ['potato', 'apple', 'cannedBeans', 'bread', 'groceries'].every(id => SOLD.generalStore[id] === 'staple')
  && roles('generalStore', r => r === 'pool').sort().join() === 'beefJerky,cookies,deliSandwich,salad')
check('DEC-666: the gas station\'s food staples peanuts and candy bar; pool gummy worms, spicy chips, jerky, burrito; coffee, energy drinks and the supplies stay staples',
  ['bagOfPeanuts', 'candyBar', 'coffee', 'energyDrink', 'stopLeak', 'emergencyGas', 'ice'].every(id => SOLD.gasStation[id] === 'staple')
  && roles('gasStation', r => r === 'pool').sort().join() === 'beefJerky,breakfastBurrito,gummyWorms,spicyChips')
// FEAT-348 / FEAT-121: the bedding ladder below the top always; the deluxe pad, the tent and the packs are upgrades now (DEC-665)
check('the general store always has the blanket, air mattress, sleeping pad, sleeping bag, cooler, ice and the Rucksack (DEC-503)',
  ['blanket', 'airMattress', 'sleepingPad', 'sleepingBag', 'cooler', 'ice', 'rucksack'].every(id => SOLD.generalStore[id] === 'staple'))
check('DEC-665: the deluxe pad, the tent, the Daypack and the Duffel are T1 at the general store, the Frame pack T2, the Ice King T3',
  ['deluxeSleepingPad', 'tent', 'daypack', 'duffel'].every(id => SOLD.generalStore[id] === 'T1') && SOLD.generalStore.framePack === 'T2' && SOLD.generalStore.iceKing === 'T3')
for (const type of ['generalStore', 'gasStation']) {
  let only = true, seen = new Set()
  for (const seed of [1, 2, 3]) {
    startShelves(seed)
    for (let h = 0; h < 24 * 12; h += 0.5) shelf(`${type}:a`, h, type).slice(0, slotsOf(type)).forEach(e => { if (e) { seen.add(e.id); if (SOLD[type][e.id] !== 'pool') only = false } })
  }
  check(`a ${type}'s slots roll only its pool lines, and every one turns up in 12 days × 3 seeds`, only && roles(type, r => r === 'pool').every(id => seen.has(id)), [...seen].join())
}
let poolN = 0, poolHits = 0
startShelves(12345)
for (let h = 0; h < 40000; h++) { poolN++; if (shelf('gasStation:half', h + 0.5, 'gasStation').slice(0, slotsOf('gasStation')).some(e => e?.id === 'gummyWorms')) poolHits++ }
check(`DEC-666: a storefront pool line is out about half the hours (gummy worms ${(poolHits / poolN * 100).toFixed(0)} %)`, poolHits / poolN > 0.35 && poolHits / poolN < 0.65)
check('the jerry can is a T3 at the gas station, the Ice King a T3 at the tackle shop beside its cooler',
  SOLD.gasStation.jerryCan === 'T3' && SOLD.tackleShop.iceKing === 'T3' && SOLD.tackleShop.cooler === 'staple')
const before = { coffee: 3, energyDrink: 4, chiliDog: 4.64, ductTape: 8, emergencyGas: 8, quilt: 8 }   // data/offers.js REWARD_VALUE before FEAT-104 (the quilt before FEAT-378); the chili dog re-priced by DEC-377 ($5 → $3.50), then DEC-407 ($5.80)
check('a reward card reads the same price as before FEAT-104', Object.entries(before).every(([id, v]) => rewardValue(id) === v),
  JSON.stringify(Object.keys(before).map(id => [id, rewardValue(id)])))

// FEAT-116 (owner, 2026-10-22): the cargo pads. Bubble wrap and the furniture pad are general-store lines ($4 [DEFAULT] under $5, $10); the heavy-duty pad is never sold.
check('FEAT-116: general store sells bubble wrap ($4) and the furniture pad ($10); the heavy-duty pad is on no shelf',
  ['bubbleWrap', 'furniturePad'].every(i => SOLD.generalStore[i] === 'staple') && ITEM_PRICE.bubbleWrap < 5 && ITEM_PRICE.furniturePad === 10
  && !ITEM_PRICE.heavyDutyPad && !Object.values(SOLD).some(s => 'heavyDutyPad' in s))
check('FEAT-116: the heavy-duty pad reads $20 on a reward card (the middle of $10-30)', rewardValue('heavyDutyPad') === 20)
check('FEAT-121: the tent is $15', ITEM_PRICE.tent === 15)

// BUG-302: the shop's tools (stepShopAmbience) play at the auto shop only; every other POI type, storefronts and
// homesteads (farm / residence) included, stays silent. Old interval 1.5 + U(0,3.5) = mean 3.25 s; new = x1.5 = 4.875 s.
{
  const { shopAmbienceAt, SHOP_WAIT_S } = await import('../src/sample-audio.js')
  const { POI_ROSTER, CAMP_SLOT } = await import('../src/poi.js')
  const types = [...new Set([...POI_ROSTER, CAMP_SLOT].map(s => s.type))]
  const plays = types.filter(shopAmbienceAt)
  check(`BUG-302: only autoShop plays the shop tools (of ${types.length} POI types: ${plays.join(',')})`,
    plays.length === 1 && plays[0] === 'autoShop' && ['farm', 'residence', 'generalStore'].every(t => types.includes(t) && !shopAmbienceAt(t)))
  const mean = SHOP_WAIT_S[0] + SHOP_WAIT_S[1] / 2
  check(`BUG-302: mean tool interval ${mean} s = old 3.25 s x 1.5`, Math.abs(mean - 3.25 * 1.5) < 1e-9)
}

// 9. FEAT-378 / DEC-665 (generalises FEAT-371's check): 100 seeds x 10 days, every shop of the region (2 auto shops, one of
//    each other kind) looked at every hour in a seeded order: every upgrade of every kind is out in every one of its
//    whole windows, and the two auto shops share the upgrades (each takes about half its windows).
{
  const SHOPS = [['a1', 'autoShop'], ['a2', 'autoShop'], ...[...SHOP_TYPES].filter(t => t !== 'autoShop').map(t => [t, t])]
  const DAYS = 10, ups = SHOPS.flatMap(([, t]) => Object.entries(SOLD[t]).filter(([, r]) => r in TIER.days).map(([id, r]) => [t, id, r]))
  const winOf = (t, r) => 24 * TIER.days[r] * (VENDOR[t].period ?? 1)
  let missed = 0, windows = 0, onA1 = 0, onAuto = 0
  for (let seed = 1; seed <= 100; seed++) {
    startShelves(seed)
    const order = mulberry32(seed * 7 + 1), seen = new Set(), on = {}   // `${t}:${id}:${w}`; `${id}:${w}` → auto shop
    for (let h = 0; h < DAYS * 24; h++) {
      for (const [p, t] of [...SHOPS].sort(() => order() - 0.5)) {
        for (const e of shelf(p, h + 0.5, t)) if (e && SOLD[t][e.id] in TIER.days) {
          const w = Math.floor((h + 0.5) / winOf(t, SOLD[t][e.id]))
          seen.add(`${t}:${e.id}:${w}`)
          if (t === 'autoShop') on[`${e.id}:${w}`] = p
        }
      }
    }
    for (const [t, id, r] of ups) for (let w = 0; w < Math.floor(DAYS * 24 / winOf(t, r)); w++) { windows++; if (!seen.has(`${t}:${id}:${w}`)) missed++ }
    for (const p of Object.values(on)) { onAuto++; if (p === 'a1') onA1++ }
  }
  check(`FEAT-378: ${ups.length} upgrades out in every window, ${windows} windows (100 seeds x ${DAYS} days)`, missed === 0, `${missed} misses`)
  check(`FEAT-378: the two auto shops share the upgrades (${(onA1 / onAuto * 100).toFixed(1)} % on the first)`, Math.abs(onA1 / onAuto - 0.5) < 0.03)
  check('DEC-665: the tiers are 2 / 3 / 5 days, an upgrade stays a quarter of its window; the camp runs them three times as fast',
    TIER.days.T1 === 2 && TIER.days.T2 === 3 && TIER.days.T3 === 5 && TIER.stay === 0.25 && Math.abs(VENDOR.expeditionCamp.period - 1 / 3) < 1e-9)
}

console.log(fails ? `\n${fails} FAILED` : '\nshop-stock gate: ALL OK')
process.exit(fails ? 1 : 0)
