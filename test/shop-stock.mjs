// test/shop-stock.mjs — SM-3 / FEAT-137 rotating shelf gate (owner, 2026-10-22).
//
//   1. Rolls over many shop-hours: the fill rate, and each item's share of the fills following its
//      data/stock-weights.js weight; nothing outside the table, never a massless 'none' part, and
//      every stocked id sellable (a part, or an item with a price). Mission rewards share the table:
//      over many draws a source's bonus rewards follow the same weights (unlisted = 1).
//   2. Condition: new at P_NEW, otherwise used inside USED_COND; non-part items carry none.
//   3. Lifetimes inside LIFE_H.
//   4. Mean occupancy of a shelf run hour by hour (reported; checked against the two-state estimate).
//   5. Same seed → same shelf; another seed → another.
//   6. Buying empties the slot; an item is gone once its time is up.
//   7. FEAT-165/168: every shop, every hour, ends its shelf with the ALWAYS rows (old tire, air filter,
//      plug kit), new; buying one leaves it. The standard tire is back in the rotation.
//   8. FEAT-104: the storefronts. Every line is a priced item (no part); a store that rolls nothing has no
//      slots, only its always rows, every hour; the gas station's jerry can turns up on the auto shop's
//      scale; the prices moved off REWARD_VALUE still read the same on a reward card.
//
// Pure node: no THREE, no DOM.
import { rollSlot, startShelves, shelf, take, shelfPrice, runShelves } from '../src/shop-stock.js'
import { SHELF_SLOTS, P_FILL, LIFE_H, P_NEW, USED_COND, ITEM_PRICE, ALWAYS, STOREFRONT, ROTATION, ROTATION_DAYS } from '../data/shop-stock.js'
import { STOCK_WEIGHT, REWARD_ONLY } from '../data/stock-weights.js'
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
const SHELF = Object.fromEntries(Object.entries(STOCK_WEIGHT).filter(([id]) => !REWARD_ONLY.has(id)))
const bad = Object.keys(SHELF).filter(id => !ITEMS[id] || !(PARTS[id] ? PARTS[id].massKg > 0 : ITEM_PRICE[id] > 0))
check('every stocked id is a carried part or a priced item', bad.length === 0, bad.join())
startShelves(12345)
const fills = []
let rolls = 0
for (let shop = 0; shop < 40; shop++) {
  for (let h = 0; h < 20000; h++) {
    rolls++
    const e = rollSlot(`autoShop:${shop}`, h, h % SHELF_SLOTS)
    if (e) fills.push(e)
  }
}
const pFill = fills.length / rolls
check(`fill rate ${pFill.toFixed(4)} ≈ P_FILL ${P_FILL}`, Math.abs(pFill - P_FILL) < 0.003)
const W = Object.values(SHELF).reduce((a, w) => a + w, 0)
const n = {}
for (const e of fills) n[e.id] = (n[e.id] ?? 0) + 1
check('nothing outside the table, nothing reward-only', Object.keys(n).every(id => SHELF[id] > 0))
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
const rotation = ROTATION.splice(0)   // FEAT-371: the weighted fill only; the rotation has its own check (9)
let filled = 0, samples = 0
for (let h = 0; h < 40000; h++) {
  filled += shelf('occ', h + 0.5).slice(0, SHELF_SLOTS).filter(Boolean).length
  samples++
}
ROTATION.push(...rotation)
const occ = filled / samples
// Two-state estimate: an empty slot waits (1 − p)/p hours on average (the roll the hour it empties
// counts); a fill lasts the mean life rounded up to the next whole hour (expiry is checked hourly).
const life = (LIFE_H[0] + LIFE_H[1]) / 2 + 0.5, wait = (1 - P_FILL) / P_FILL
const est = SHELF_SLOTS * life / (life + wait)
console.log(`       mean occupancy ${occ.toFixed(2)} of ${SHELF_SLOTS} slots (estimate ${est.toFixed(2)})`)
check('mean occupancy as the numbers imply', Math.abs(occ - est) < 0.15)
check('DEC-408: a shelf carries 4.5 rotating items on average (owner, 2026-11-17; was ~3, FEAT-168)', Math.abs(occ - 4.5) < 0.25)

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
let t = 200, s = shelf('buy', t).slice(0, SHELF_SLOTS)
while (!s.some(Boolean)) s = shelf('buy', ++t).slice(0, SHELF_SLOTS)
const i = s.findIndex(Boolean), e = s[i]
take('buy', i)
check('buying empties the slot', shelf('buy', t)[i] === null && runShelves.shops.buy.slots[i] === null)
startShelves(9)
s = shelf('buy', t)
check('…and the same shelf without the purchase still has it', s[i]?.id === e.id)
check('still there just before its time is up', shelf('buy', e.expiresAt - 0.01)[i]?.expiresAt === e.expiresAt)
check('gone once it is', shelf('buy', e.expiresAt)[i]?.expiresAt !== e.expiresAt)

// ── 7. What every shop always has (FEAT-165/168) ───────────────────────────────────────────────
let always = true
for (const seed of [1, 2, 3, 4, 5]) {
  startShelves(seed)
  for (const shop of ['autoShop:a', 'autoShop:b', 'autoShop:c']) for (let h = 0; h < 24 * 12; h += 0.5) {
    const tail = shelf(shop, h).slice(SHELF_SLOTS)
    if (tail.length !== ALWAYS.length || tail.some((e, k) => e?.id !== ALWAYS[k] || e.cond !== (PARTS[e.id] ? 1 : null))) always = false
  }
}
check(`every shop, every half hour of 12 days × 5 seeds, has ${ALWAYS.join(' and ')}, new`, always)
check('arc trial: the standard tire and the air filter are always stocked; the old tire is not',
  ALWAYS.includes('tireStandard') && ALWAYS.includes('airFilterStock') && !ALWAYS.includes('tireOld') && STOCK_WEIGHT.tireStandard === 15)   // DEC-408 (owner: 15)
check('DEC-408: the old tire is a reward weight only (arc trial: it is no longer on the shelf); its reward share about equals the standard tire\'s',
  REWARD_ONLY.has('tireOld') && STOCK_WEIGHT.tireOld === 30)
startShelves(3)
const at = shelf('autoShop:a', 50).length - 1
take('autoShop:a', at)
check('buying one leaves it on the shelf', shelf('autoShop:a', 50)[at]?.id === ALWAYS.at(-1) && runShelves.shops['autoShop:a'].slots.length === SHELF_SLOTS)

// ── 8. The storefronts (FEAT-104) ────────────────────────────────────────────────────────────────
const linesOf = s => [...s.always, ...Object.keys(s.weights ?? {})]
const lines = Object.entries(STOREFRONT).filter(([k]) => k !== 'expeditionCamp').flatMap(([, s]) => linesOf(s))
const unpriced = lines.filter(id => !ITEMS[id] || PARTS[id] || !(ITEM_PRICE[id] > 0))
check('every storefront line is an item with a price, never a part', unpriced.length === 0, unpriced.join())
// FEAT-326 PROTOTYPE (DEC-511): the expedition camp's shelf "mainly ... performance upgrades": parts, or priced items.
const campBad = linesOf(STOREFRONT.expeditionCamp).filter(id => !PARTS[id] && !(ITEMS[id] && ITEM_PRICE[id] > 0))
check('the expedition camp sells parts and priced items (DEC-511)', campBad.length === 0, campBad.join())
check('the storefronts are the general store, farm, gas station, food vendor and tackle shop (FEAT-230: the coolers), and the expedition camp (DEC-511)',
  Object.keys(STOREFRONT).join() === 'generalStore,farm,gasStation,foodVendor,tackleShop,expeditionCamp')
let stores = true
for (const seed of [1, 2, 3]) {
  startShelves(seed)
  for (const type of ['foodVendor']) for (let h = 0; h < 24 * 12; h += 0.5) {
    const s = shelf(`${type}:a`, h, type)
    if (s.length !== STOREFRONT[type].always.length || s.some((e, k) => e.id !== STOREFRONT[type].always[k] || e.cond !== null || e.expiresAt !== Infinity)) stores = false
  }
}
check('a store that rolls nothing lists only its always rows, every half hour of 12 days × 3 seeds', stores)
startShelves(3)
take('foodVendor:a', 0)
check('buying from a store leaves the line', shelf('foodVendor:a', 50, 'foodVendor')[0]?.id === STOREFRONT.foodVendor.always[0]
  && runShelves.shops['foodVendor:a'].slots.length === 0)
// FEAT-348: the ratified rows the FEAT-121 table listed as buildable were already built; pin them
{ const R = id => rewardsIn(Object.values(REWARD_CATS).flatMap(c => c.cats), 24 * 30).find(r => r.id === id)
  check('FEAT-348: the packed lunch is a B-A reward row, the peanuts a C-B one, the peanuts stack 3',
    R('packedLunch')?.gates.join() === 'B,A' && R('bagOfPeanuts')?.gates.join() === 'C,B' && ITEMS.bagOfPeanuts.stack === 3) }
check('FEAT-348: the deluxe sleeping pad is a 0.25-weight roll on the general store', STOREFRONT.generalStore.weights.deluxeSleepingPad === 0.25)
// FEAT-121: the general store rolls the deluxe pad and the Rucksack, and has the four bed rungs below the top always
const gsw = STOREFRONT.generalStore
check('the general store always has the blanket, air mattress, sleeping pad and sleeping bag',
  ['blanket', 'airMattress', 'sleepingPad', 'sleepingBag'].every(id => gsw.always.includes(id)))
check('the general store rolls only the deluxe pad, the Ice King, the Daypack, the Duffel and the Frame pack (DEC-503)', Object.keys(gsw.weights).join() === 'deluxeSleepingPad,iceKing,daypack,duffel,framePack')
let gen = true, seen = new Set()
for (const seed of [1, 2, 3]) {
  startShelves(seed)
  for (let h = 0; h < 24 * 12; h += 0.5) {
    const s = shelf('generalStore:a', h, 'generalStore')
    s.slice(0, SHELF_SLOTS).forEach(e => { if (e) seen.add(e.id); if (e && !(e.id in gsw.weights)) gen = false })
    if (s.length !== SHELF_SLOTS + gsw.always.length || s.slice(SHELF_SLOTS).some((e, k) => e.id !== gsw.always[k] || e.cond !== null)) gen = false
  }
}
check('a general store lists its slots (only its rolled lines) then its always rows; the pad, the Daypack, the Duffel and the Frame pack turn up in 12 days × 3 seeds', gen && seen.has('deluxeSleepingPad') && seen.has('daypack') && seen.has('duffel') && seen.has('framePack'), [...seen].join())
startShelves(12345)
let gsRolls = 0, cans = 0, other = 0
for (let shop = 0; shop < 40; shop++) for (let h = 0; h < 20000; h++) {
  gsRolls++
  const e = rollSlot(`gasStation:${shop}`, h, h % SHELF_SLOTS, 'gasStation')
  if (e?.id === 'jerryCan') cans++; else if (e) other++
}
check('the gas station rolls nothing but its jerry can', other === 0)
share('gas station jerry can per roll, as a Rarely part at an auto shop (P_FILL × 1 / the shelf\'s scale)', cans, gsRolls, P_FILL * STOREFRONT.gasStation.weights.jerryCan / W)
const gs = shelf('gasStation:a', 500, 'gasStation')
check('a gas station has its slots, then its always rows', gs.length === SHELF_SLOTS + STOREFRONT.gasStation.always.length
  && gs.slice(SHELF_SLOTS).every((e, k) => e.id === STOREFRONT.gasStation.always[k]))
let kings = 0, junk = 0
for (const type of ['tackleShop']) for (let h = 0; h < 20000; h++) {
  const e = rollSlot(`${type}:k`, h, h % SHELF_SLOTS, type)
  if (e?.id === 'iceKing') kings++; else if (e) junk++
}
check('FEAT-230: the tackle shop rolls nothing but the Ice King; it and the general store a quarter as often as the jerry can',
  junk === 0 && kings > 0 && STOREFRONT.tackleShop.weights.iceKing === STOREFRONT.gasStation.weights.jerryCan / 4
  && STOREFRONT.generalStore.weights.iceKing === STOREFRONT.gasStation.weights.jerryCan / 4)
const before = { coffee: 3, energyDrink: 4, chiliDog: 4.64, ductTape: 8, emergencyGas: 8 }   // data/offers.js REWARD_VALUE before FEAT-104; the chili dog re-priced by DEC-377 ($5 → $3.50), then DEC-407 ($5.80)
check('a reward card reads the same price as before FEAT-104', Object.entries(before).every(([id, v]) => rewardValue(id) === v),
  JSON.stringify(Object.keys(before).map(id => [id, rewardValue(id)])))

// FEAT-116 (owner, 2026-10-22): the cargo pads. Bubble wrap and the furniture pad are general-store lines ($4 [DEFAULT] under $5, $10); the heavy-duty pad is never sold.
check('FEAT-116: general store sells bubble wrap ($4) and the furniture pad ($10); the heavy-duty pad is on no shelf',
  ['bubbleWrap', 'furniturePad'].every(i => STOREFRONT.generalStore.always.includes(i)) && ITEM_PRICE.bubbleWrap < 5 && ITEM_PRICE.furniturePad === 10
  && !ITEM_PRICE.heavyDutyPad && !Object.values(STOREFRONT).some(s => [...s.always, ...Object.keys(s.weights ?? {})].includes('heavyDutyPad')) && REWARD_ONLY.has('heavyDutyPad'))
check('FEAT-116: the heavy-duty pad reads $20 on a reward card (the middle of $10-30)', rewardValue('heavyDutyPad') === 20)

// FEAT-121 (owner, 2026-12-02): the tent is always on the general store's shelf, $15.
check('FEAT-121: the tent is a general-store always-line at $15',
  STOREFRONT.generalStore.always.includes('tent') && ITEM_PRICE.tent === 15)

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

// 9. FEAT-371 / DEC-655: the rotation. 200 seeds x 9 days, 4 auto shops looked at every 6 h in a seeded order: every
//    ROTATION item is on some shelf in every ROTATION_DAYS window, and never on one shop all nine days.
{
  const SHOPS = ['s1', 's2', 's3', 's4'], W = 24 * ROTATION_DAYS
  let missed = 0, fixed = 0
  const DAYS = 9
  for (let seed = 1; seed <= 200; seed++) {
    startShelves(seed)
    const order = mulberry32(seed * 7 + 1)
    const seen = {}, hold = {}   // `${id}:${window}` seen; `${id}:${shop}` → days it was on that shop
    for (let t = 0; t < 9 * 24; t += 6) {
      for (const p of [...SHOPS].sort(() => order() - 0.5)) {
        for (const e of shelf(p, t)) if (e && ROTATION.includes(e.id)) { seen[`${e.id}:${Math.floor(t / W)}`] = 1; (hold[`${e.id}:${p}`] ??= new Set()).add(t) }
      }
    }
    for (const id of ROTATION) { const ws = [...new Set(Object.keys(seen).filter(k => k.startsWith(id + ':')))]; if (ws.length < 3) missed++; if (SHOPS.some(p => hold[`${id}:${p}`]?.size === 9 * 4)) fixed++ }
  }
  check(`FEAT-371: ${ROTATION.length} rotation items on a shelf in every ${ROTATION_DAYS}-day window (200 seeds x 9 days)`, missed === 0, `${missed} misses`)
  check('FEAT-371: no rotation item always on one fixed shop', fixed === 0, `${fixed} fixed`)
}

console.log(fails ? `\n${fails} FAILED` : '\nshop-stock gate: ALL OK')
process.exit(fails ? 1 : 0)
