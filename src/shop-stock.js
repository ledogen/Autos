// ── SM-3 / FEAT-137 / FEAT-378: the shelves — what each vendor has in stock right now ─────────────────
//
// The numbers and the intent are data/shop-stock.js (what each vendor sells and in which role: STOCK, VENDOR, SOLD);
// the auto shop's pool weights, data/stock-weights.js. This runs them. A shelf is, in order:
//   • its random slots (VENDOR slots), `{ id, cond, expiresAt } | null`. Every whole game hour each EMPTY slot rolls
//     its vendor's pool (an expired item empties its slot first, the same hour). A roll is a pure function of (run seed,
//     shop POI id, game hour, slot) — mulberry32 over seedFor — so a revisit agrees and the gate is reproducible.
//     Lazy: a query rolls every hour from the shop's last rolled hour up to now, capped at the longest shelf life
//     (anything older would have expired anyway); a shop looked at for the first time is already stocked.
//   • its upgrades (FEAT-378 / DEC-665, generalising FEAT-371's rotation): one place per T1/T2/T3 row it sells, null
//     unless the tier schedule has put that row here (schedule below).
//   • its staples — new, never expiring, never emptied.
// Buying empties a slot or an upgrade's place (take()). Fixed positions keep a cart's indices good while it is open.
//
// Run-layer state (SM-INV-12: run-layer randomness stays free) is a plain module object beside
// runEconomy / runInventory, so it follows them into any save. main.js rolls the run seed at run start
// (onRegionLive, as it does the jalopy's). Pure: no THREE, no DOM.

import { PARTS, BEAD } from '../data/parts.js'
import { ITEMS } from '../data/items.js'
import { P_FILL, LIFE_H, P_NEW, USED_COND, ITEM_PRICE, TIER, VENDOR, SOLD } from '../data/shop-stock.js'
import { STOCK_WEIGHT } from '../data/stock-weights.js'
import { mulberry32, seedFor, hash32 } from './seed.js'

export const runShelves = {
    seed: 0,
    rot: {},        // FEAT-378: `${vendor kind}:${item}:${window}` → the shop that took it (one shop per kind, item and window)
    shops: {},      // POI id → { slots: [entry | null], tier: { id: entry | null }, rolledTo: whole game hour }
}

const CATCH_UP_H = LIFE_H[1]
const row = (id) => Object.freeze({ id, cond: PARTS[id] ? 1 : null, expiresAt: Infinity })   // an item has no condition (rollSlot)

/** Per vendor kind: its staples (rows), its pool ([id, weight]) and its upgrades ([id, tier]), from data/shop-stock.js SOLD.
 *  The auto shop's pool rolls at data/stock-weights.js; a storefront's evenly (DEC-666). */
const KINDS = Object.fromEntries(Object.entries(SOLD).map(([v, sold]) => {
    const rows = Object.entries(sold)
    return [v, { staples: rows.filter(([, r]) => r.includes('staple')).map(([id]) => row(id)),
                 pool: rows.filter(([, r]) => r.includes('pool')).map(([id]) => [id, VENDOR[v].weighted ? STOCK_WEIGHT[id] : 1]),
                 tiers: rows.filter(([, r]) => r in TIER.days) }]
}))
/** The POI types that sell: the auto shop and the storefronts. */
export const SHOP_TYPES = new Set(Object.keys(KINDS))
/** How many random slots a shelf of `type` has (the auto shop's is a debug slider). */
export const slotsOf = (type) => KINDS[type].pool.length ? VENDOR[type].slots ?? 0 : 0

const pick = (pairs, r) => {
    r *= pairs.reduce((a, [, w]) => a + w, 0)
    return pairs.find(([, w]) => (r -= w) < 0)?.[0] ?? pairs.at(-1)[0]
}
const span = ([lo, hi], rand) => lo + (hi - lo) * rand()
const condOf = (id, rand) => PARTS[id] ? (rand() < P_NEW ? 1 : span(USED_COND, rand)) : null

/** One slot's roll at whole hour `h` at a shop of `type`: what turns up, or null (most hours). */
export function rollSlot (poiId, h, slot, type = 'autoShop') {
    const rand = mulberry32(seedFor(runShelves.seed, 'shelf', hash32(String(poiId)), h, slot))
    if (rand() >= P_FILL) return null
    const id = pick(KINDS[type].pool, rand())
    return { id, cond: condOf(id, rand), expiresAt: h + span(LIFE_H, rand) }
}

/** A new run: a new seed, every shelf unseen. */
export function startShelves (seed) {
    runShelves.seed = seed >>> 0
    runShelves.shops = {}
    runShelves.rot = {}
}

/** FEAT-378's tier clock for an upgrade `id` of `tier` at vendor kind `type`: its window length W (h), how long it stays,
 *  and the seeded hour it comes due in window `w` — inside the window's first (1 − stay), so its stay ends in the window. */
const tierClock = (type, id, tier) => {
    const v = VENDOR[type], W = 24 * TIER.days[tier] * (v.period ?? 1), stay = (v.stay ?? TIER.stay) * W
    return { W, stay, due: (w) => w * W + (W - stay) * mulberry32(seedFor(runShelves.seed, 'tier', hash32(type), hash32(id), w))() }
}

/** FEAT-378 / DEC-665 (generalises FEAT-371's rotation): each upgrade a vendor kind sells is on SOME shop of that kind
 *  from its seeded due hour for its stay, once per window, at a seeded condition. Shelves build lazily, so the shop is the
 *  first of its kind looked at during that stay: a shelf the player can see. Another seed (or another route) puts it on
 *  another shop. Anchored at the due hour, not at the look, so what is out at any hour does not depend on how often
 *  anyone looks (the census counts hold for a visitor too). */
function schedule (poiId, s, nowH, type) {
    for (const [id, tier] of KINDS[type].tiers) {
        const { W, stay, due } = tierClock(type, id, tier), w = Math.floor(nowH / W), key = `${type}:${id}:${w}`, at = due(w)
        if (runShelves.rot[key] !== undefined || nowH < at || nowH >= at + stay) continue
        runShelves.rot[key] = poiId
        s.tier[id] = { id, cond: condOf(id, mulberry32(seedFor(runShelves.seed, 'tierCond', hash32(key)))), expiresAt: at + stay }
    }
}

/** Shop `poiId`'s shelf at game time `nowH` (daySystem.clockH): its random slots, its upgrades' places (null = empty or
 *  not here now), then its staples (expiresAt Infinity). */
export function shelf (poiId, nowH, type = 'autoShop') {
    const H = Math.floor(nowH), n = slotsOf(type)
    let s = runShelves.shops[poiId]
    if (!s || s.rolledTo < H - CATCH_UP_H) s = runShelves.shops[poiId] = { slots: [], tier: {}, rolledTo: H - CATCH_UP_H }
    s.tier ??= {}   // a save from before FEAT-378
    while (s.slots.length < n) s.slots.push(null)
    s.slots.length = n   // the random-slots slider
    for (let h = s.rolledTo + 1; h <= H; h++) {
        for (let i = 0; i < n; i++) {
            if (s.slots[i]?.expiresAt <= h) s.slots[i] = null
            s.slots[i] ??= rollSlot(poiId, h, i, type)
        }
    }
    s.rolledTo = Math.max(s.rolledTo, H)
    schedule(poiId, s, nowH, type)
    const live = (e) => e && e.expiresAt > nowH ? e : null
    return [...s.slots.map(live), ...KINDS[type].tiers.map(([id]) => live(s.tier[id])), ...KINDS[type].staples]
}

/**
 * GAME-FEEL REVIEW 2026-10-24 (R-24, owner: "a new stock timer … don't want them to wait for an empty
 * roll"): the game hour the NEXT item lands on this shelf, or null when nothing is due within
 * CATCH_UP_H. The rolls are a pure function of (seed, shop, hour, slot), so the future is readable:
 * walk each slot forward from the first hour it is empty (now, or when its item expires) to the first
 * hour that rolls something. Exact unless a purchase empties a slot early — then the real answer is sooner.
 */
export function nextStockH (poiId, nowH, type = 'autoShop') {
    const H = Math.floor(nowH)
    const slots = shelf(poiId, nowH, type)
    let best = null
    for (let i = 0; i < slotsOf(type); i++) {
        const from = slots[i] ? Math.ceil(slots[i].expiresAt) : H + 1
        for (let h = from; h <= H + CATCH_UP_H && (best === null || h < best); h++) {
            if (rollSlot(poiId, h, i, type)) { best = h; break }
        }
    }
    // FEAT-378: an upgrade comes due — this window's if it is still ahead (shelf() just placed any that were out), else
    // the next window's. The first shop of the kind looked at then gets it.
    for (const [id, tier] of KINDS[type].tiers) {
        const { W, due } = tierClock(type, id, tier), w = Math.floor(nowH / W)
        const h = Math.ceil(due(w) > nowH ? due(w) : due(w + 1))
        if (h <= H + CATCH_UP_H && (best === null || h < best)) best = h
    }
    return best
}

/** Bought: a slot empties (and rolls again from the next hour), an upgrade is gone. A staple stays. */
export function take (poiId, i, type = 'autoShop') {
    const s = runShelves.shops[poiId], up = KINDS[type].tiers[i - (s?.slots.length ?? 0)]
    if (!s) return
    if (i < s.slots.length) s.slots[i] = null
    else if (up) s.tier[up[0]] = null
}

/** A shelf item's price before the day tier: a part's price × its condition (new = 1), or the item's. */
/** A used part costs its price × condition. A mounted tire is priced as its parts (owner, 2026-10-23):
 *  the tire at its condition, a new wheel, and the bead job that mounted them. */
export const shelfPrice = (e) => {
    const m = PARTS[e.id]?.mounted
    if (m) return PARTS[m.tire].price * e.cond + PARTS[m.wheel].price + BEAD.price
    return PARTS[e.id] ? PARTS[e.id].price * e.cond : ITEM_PRICE[e.id]
}

/** What is on sale now, read without looking at a shelf (shelf() hands an unplaced upgrade to the shop looked at, so a price
 *  hint must never call it): every line some vendor sells, new, and every live entry on the shelves already seen. */
const CATALOG = [...new Set(Object.values(SOLD).flatMap(s => Object.keys(s)))].map(row)
export const onSale = (nowH) => [...CATALOG,
    ...Object.values(runShelves.shops).flatMap(s => [...s.slots, ...Object.values(s.tier ?? {})]).filter(e => e && e.expiresAt > nowH)]

/** How the shelf names an item. */
export const shelfName = (e) => PARTS[e.id]?.name ?? ITEMS[e.id].name
