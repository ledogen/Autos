// GATE (FEAT-67): the mission board — slots, timers, seeded rolls, names, the card view-model.
//
// Pure: no network, no terrain. The board (src/offer-board.js) is a function of (seed, POI list,
// clock, completion/cancel log), so a synthetic roster exercises all of it. The route half (a board
// offer planned into a mission) lives in test/story-poi.mjs, which has a real region.
//
// What is pinned, and why each matters:
//   1. DETERMINISM — same seed, same board, down to every name and every roll. Different seed, a
//      different board.
//   2. SLOTS — always-on sources have exactly their SOURCES slots; BUDGET_JOBS budget slots are
//      spread over budget givers within their caps; non-givers (mom) hold nothing.
//   3. BOARD SIZE (FEAT-101) — with no player, every slot is live at every time: 12 budget jobs +
//      food 2–3 + yard 2 + Larry 1 = 17–18, and no giver ever exceeds its cap.
//   4. EXPIRY NOISE — every lifetime is inside center ± 30 % (range centers rolled per POI); Larry's
//      offer never expires.
//   5. DESYNC — no two of a POI's own slots share an expiry at world start, and the starting age /
//      life fraction is uniform over 2000 seeds (the L/2 line-up is the thing to avoid).
//   6. LAZY == STEPPED — one 30 h jump and 1800 one-minute steps land on the identical board, with a
//      completion interleaved (the budget's coupled events replay in global time order).
//   7. THE LOCK RULE — a completion locks for a FRESH full life from that moment; a locked budget
//      slot stays parked and its place takes no new budget job until it clears; finishing a job
//      never brings the next budget offer sooner (200 seeds, against an untouched twin). Larry never
//      expires, shows no timer, and is unavailable 12 h after a round.
//   8. CANCEL locks exactly as a completion does — including a cancel after expiry.
//   9. TAKEN offers are hidden and do not count toward the turnover timer.
//  10. Every family in THINGS appears on the boards. FEAT-65: demolition rolls
//      only where a thing pools it (farms, work sites), always roadside, carrying its site's dressing;
//      its card counts the targets and states the deed as a share smashed.
//  11. NAMES — deduplicated within a region; a 'home' giver is "the <last> place", a 'person'
//      giver is one person and no place name.
//  12. THE CARD — base pay equals economy.basePay at the offer's multiplier (0.5× on a bonus
//      offer), the gate reads "X or better" / "S only", and the terms state distance, weight, board
//      expiry and the delivery window.
//  13. BONUS SHARE ≈ BONUS_CHANCE where the source has rewards; never where it has none. FEAT-168: no
//      helical LSD (minDay 3) on an offer born before day 3, every pool alike.
//  16. DEADLINES (FEAT-113) — every thing resolves a deadline slack (its own or the family's);
//      take() stamps dueH = take + par × (1 + slack) (60 real s of par = one game hour); no par → no
//      deadline; a taken slot still in hand at dueH locks AT dueH (always-on and budget alike), and a
//      late complete/cancel is then a no-op.
//  14. IMPORT DISCIPLINE — the board imports only its tables, requisition.js and economy.js, and never
//      reads Math.random.
import { readFileSync } from 'node:fs'
import { OfferBoard, gateText, formatGameDuration, formatDue, personLabel, stockPrice, gateLine, giverLine, REWARD_LIST, pickReward, rewardsIn, itemCost, itemPrice, deedRule, rewardValue, windowPick, PAY_DOWN, PAY_SITE, DEED_CARE } from '../src/offer-board.js'
import { ITEMS } from '../data/items.js'
import { STOCK_WEIGHT } from '../data/stock-weights.js'
import { GIVER_LINES, GIVER_LINE_P, THINGS, REWARD_CATS, RARE_PULL, BONUS_CHANCE, TRAITS, TRAIT_COUNT_WEIGHTS, DEADLINE_SLACK, SOURCES, BUDGET_JOBS, EXPIRY_NOISE, HAUL_STOCK, HAUL_STOCK_PRICE, HAUL_BUNDLE_KG, HAUL_PAY_PER_BUNDLE, HAUL_PAR_SLACK, ITEM_COST_FRAC, REWARD_WINDOW_LO, REWARD_WINDOW_HI } from '../data/offers.js'
import { formatDistance, formatMass, formatSpeed, formatVolume, setUnits } from '../src/units.js'
import { portraitUrl } from '../src/portraits.js'
import { basePay, payRange, splitPayout, formatMoney, rankTable, dockLines, EconomySystem, runEconomy } from '../src/economy.js'
import { logBoard } from '../src/save.js'
import { TUT_JOB } from '../data/tutorial.js'
import { NAME_FORMS, HOUSEHOLDS, BUSINESS_TYPES, POI_ADJECTIVES, PLACE_NOUNS } from '../data/offer-names.js'

// Could POI `q`'s rolled name have come from one of its class's forms? Each form becomes a regex
// with the slots opened up: {first}/{last} are the POI's first person, the rest their word lists.
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const alt = (list) => `(?:${list.map(esc).join('|')})`
function fromForms (type, name, p) {
    return (NAME_FORMS[type] || []).some(f => new RegExp('^' + f.split(/(\{\w+\})/).map(t =>
        t === '{first}' ? esc(p.first) : t === '{last}' ? esc(p.last)
        : t === '{the}' ? '(?:The )?' : t === '{adj}' ? `(?:${alt(POI_ADJECTIVES)} )?`
        : t === '{biz}' ? alt(BUSINESS_TYPES[type]) : esc(t)).join('') + '$').test(name))
}

let fails = 0
const check = (label, ok, detail = '') => {
    console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
    if (!ok) fails++
}

// A full roster in the shape PoiSystem.list() hands over (ids + types + model keys).
const POIS = [
    { id: 'poi:1|2',   type: 'momsHouse',    modelKey: 'trailerHomeA' },
    { id: 'poi:3|4',   type: 'larrysHouse',  modelKey: 'trailerHomeA' },
    { id: 'poi:5|6',   type: 'gasStation' },
    { id: 'poi:7|8',   type: 'gasStation' },
    { id: 'poi:9|10',  type: 'autoShop' },
    { id: 'poi:11|12', type: 'autoShop' },
    { id: 'poi:13|14', type: 'foodVendor' },
    { id: 'poi:15|16', type: 'generalStore' },
    { id: 'poi:17|18', type: 'tackleShop' },
    { id: 'poi:19|20', type: 'residence', modelKey: 'trailerHomeA' },
    { id: 'poi:21|22', type: 'residence', modelKey: 'winnebago' },
    { id: 'poi:23|24', type: 'strandedMotorist', modelKey: 'brokenCar' },
    { id: 'poi:25|26', type: 'residence', modelKey: 'trailerHomeA' },
    { id: 'poi:27|28', type: 'residence', modelKey: 'winnebago' },
    { id: 'poi:29|30', type: 'firewoodYard' },
    { id: 'poi:31|32', type: 'workSite' },
    { id: 'poi:33|34', type: 'residence', modelKey: 'trailerHomeA' },
    { id: 'poi:35|36', type: 'farm' },
    { id: 'poi:37|38', type: 'farm' },
    { id: 'poi:39|40', type: 'farm' },
    { id: 'poi:41|42', type: 'office' },
    { id: 'poi:43|44', type: 'school' },
    { id: 'poi:45|46', type: 'doctor' },
]
const T0 = 6   // dayStartHour: the clock a run opens on
const make = (seed, nowH = T0) => new OfferBoard({ seed, pois: POIS, nowH })
const slotsOf = (b, id) => b._always.get(id) || []            // a POI's OWN (always-on) slots
const hosted = (b, id) => b._budget.filter(s => s.poiId === id && s.state !== 'idle')
const snapshot = (b) => b._slots.map(s => `${s.slot}:${s.poiId}:${s.offer?.id}@${s.offer?.expiresH.toFixed(9)}:${s.state}:${s.until}`).join('|')
const ofType = (t) => POIS.filter(q => q.type === t).map(q => q.id)

// ── 1. determinism ──────────────────────────────────────────────────────────────────────────────
{
    const a = make(6), b = make(6), c = make(7)
    const dump = (x) => x.sources().map(id => [x.poiName(id), JSON.stringify(x.people(id)),
        ...x.offers(id, T0).map(o => JSON.stringify(x.spec(o)))].join(';')).join('\n') + snapshot(x)
    check('same seed → identical board (names, people, specs, timers)', dump(a) === dump(b))
    check('different seed → a different board', dump(a) !== dump(c))
}

// ── 2. slot counts ──────────────────────────────────────────────────────────────────────────────
{
    const b = make(6)
    const bad = POIS.filter(q => {
        const src = SOURCES[q.type], n = slotsOf(b, q.id).length
        if (!src || src.cap) return n !== 0
        return Array.isArray(src.slots) ? !(n >= src.slots[0] && n <= src.slots[1]) : n !== src.slots
    })
    check('always-on sources have exactly their own slots; nobody else has any', bad.length === 0,
        bad.map(q => `${q.type} ${slotsOf(b, q.id).length}`).join(', '))
    check(`${BUDGET_JOBS} budget jobs are live at world start`, b._budget.filter(s => s.state === 'live').length === BUDGET_JOBS)
    const off = POIS.filter(q => !SOURCES[q.type]?.cap && hosted(b, q.id).length)
    check('only budget givers host budget jobs (never mom)', off.length === 0,
        off.map(q => q.type).join(', '))
    check('isGiver: every source, and no one else', POIS.every(q =>
        b.isGiver(q.id) === !!SOURCES[q.type]), POIS.filter(q => b.isGiver(q.id) !== !!SOURCES[q.type]).map(q => q.type).join(', '))
    const budgetOnly = ofType('residence')[0]
    check('a budget giver schedules no "next offer" — where the budget refills is a roll',
        b.nextTurnoverH(budgetOnly, T0) === null)
}

// ── 3. board size ───────────────────────────────────────────────────────────────────────────────
{
    let lo = Infinity, hi = 0, overCap = 0, notFull = 0, everHost = new Set()
    for (const seed of [11, 12, 13]) {
        const b = make(seed)
        const own = b._slots.length - BUDGET_JOBS
        for (let t = T0; t < T0 + 24 * 10; t += 0.37) {
            b.advance(t)
            let live = 0
            for (const id of b.sources()) {
                live += b.offers(id, t).length
                const src = SOURCES[b._pois.get(id).type]
                if (src.cap && hosted(b, id).length > src.cap) overCap++
                if (hosted(b, id).length) everHost.add(`${seed}:${id}`)
            }
            if (live !== own + BUDGET_JOBS) notFull++
            lo = Math.min(lo, live); hi = Math.max(hi, live)
        }
    }
    check('with no player the whole board is live, always (10 days × 3 seeds)', notFull === 0, `${notFull} samples short`)
    check('…and it holds 16–17 jobs (the yard posts one at a time, owner 2026-10-22)', lo >= 16 && hi <= 17, `${lo}–${hi}`)
    check('no budget giver ever holds more than its cap', overCap === 0, `${overCap}`)
    const givers = POIS.filter(q => SOURCES[q.type]?.cap).length
    check('every budget giver hosts work at some point (the refill is uniform, not sticky)',
        everHost.size === 3 * givers, `${everHost.size}/${3 * givers}`)
}

// ── 4. expiry noise ─────────────────────────────────────────────────────────────────────────────
{
    let bad = 0, n = 0
    for (let seed = 1; seed <= 40; seed++) {
        const b = make(seed)
        b.advance(T0 + 24 * 6)
        for (const s of b._slots) {
            if (s.state === 'idle') continue
            const src = SOURCES[s.type]
            n++
            if (src.expiryH == null) { if (isFinite(s.offer.lifeH)) bad++; continue }
            const lo = (Array.isArray(src.expiryH) ? src.expiryH[0] : src.expiryH) * (1 - EXPIRY_NOISE)
            const hi = (Array.isArray(src.expiryH) ? src.expiryH[1] : src.expiryH) * (1 + EXPIRY_NOISE)
            if (!(s.offer.lifeH >= lo - 1e-9 && s.offer.lifeH <= hi + 1e-9)) bad++
        }
        // A range center is rolled ONCE per POI: all its offers sit within ±30 % of it.
        for (const q of POIS.filter(p => p.type === 'residence')) {
            const lifes = []
            for (let k = 0; k < 20; k++) lifes.push(b._lifeH(q.id, q.type, 0, k))
            const c = lifes.reduce((x, y) => x + y) / lifes.length
            if (Math.max(...lifes) / Math.min(...lifes) > (1 + EXPIRY_NOISE) / (1 - EXPIRY_NOISE) + 1e-9) bad++
            if (!(c >= 24 * 0.7 && c <= 72 * 1.3)) bad++
        }
    }
    check('every lifetime is inside centre ± 30 % (range: one centre per POI); Larry never expires', bad === 0, `${bad} of ${n}`)
}

// ── 5. desync ───────────────────────────────────────────────────────────────────────────────────
{
    let shared = 0
    const bins = new Array(10).fill(0)
    let samples = 0
    for (let seed = 1; seed <= 2000; seed++) {
        const b = make(seed)
        for (const id of b.sources()) {
            const ex = slotsOf(b, id).filter(s => isFinite(s.offer.lifeH)).map(s => s.offer.expiresH)
            if (new Set(ex.map(x => x.toFixed(6))).size !== ex.length) shared++
        }
        for (const s of b._slots) {
            if (s.state !== 'live' || !isFinite(s.offer.lifeH)) continue
            const f = (T0 - s.offer.bornH) / s.offer.lifeH
            bins[Math.min(9, Math.floor(f * 10))]++; samples++
        }
    }
    check('no two of a POI\'s own slots share an expiry at world start (2000 seeds)', shared === 0, `${shared}`)
    const worst = Math.max(...bins.map(c => Math.abs(c / samples - 0.1)))
    check('starting age / life is uniform over 2000 seeds (every decile 10 % ± 1.5 %)', worst < 0.015,
        bins.map(c => (100 * c / samples).toFixed(1)).join(' '))
}

// ── 6. lazy == stepped ──────────────────────────────────────────────────────────────────────────
{
    const a = make(21), b = make(21)
    // The same completion in both, at the same clock: the budget's coupling must not care how the
    // clock got there.
    const act = (x) => {
        const s = x._budget[0], o = s.offer
        x.take(o.id, T0 + 1); x.complete(o.id, T0 + 2)
    }
    a.advance(T0 + 1); act(a); a.advance(T0 + 30)
    for (let i = 1; i <= 1800; i++) { b.advance(T0 + i / 60); if (i === 60) act(b) }
    check('one 30 h jump == 1800 one-minute steps, a completion interleaved (ids, expiries, states, hosts)',
        snapshot(a) === snapshot(b))
    // …and the lazy offer CONTENT does not depend on when it was first read.
    const idA = a.sources()[0], oA = a.offers(idA, T0 + 30)[0], oB = b.offers(idA, T0 + 30)[0]
    check('an offer rolls the same content whenever it is first read',
        JSON.stringify(a.spec(oA)) === JSON.stringify(b.spec(oB)))
}

// ── 7. the lock rule ────────────────────────────────────────────────────────────────────────────
{
    const b = make(31)
    const s = b._budget[0], o = s.offer, host = s.poiId
    const t = T0 + 0.5
    check('take removes a live offer from the board', !!b.take(o.id, t) && !b.offers(host, t).some(x => x.id === o.id))
    const fin = t + 0.1
    b.complete(o.id, fin)
    check('a completed budget job locks for a FRESH full life from the completion, parked on its place',
        s.state === 'locked' && s.poiId === host && Math.abs(s.until - (fin + o.lifeH)) < 1e-9)
    let intruded = 0
    for (let u = fin; u < s.until - 1e-6; u += 0.25) { b.advance(u); if (b._budget.some(x => x !== s && x.poiId === host && x.offer?.bornH > fin)) intruded++ }
    check('…and its place takes no new budget job until the lock clears', intruded === 0, `${intruded}`)
    const until = s.until
    b.advance(until + 1e-6)
    check('…then the slot refills, born at the lock\'s end', s.state === 'live' && s.offer.k === o.k + 1
        && Math.abs(s.offer.bornH - until) < 1e-9)
    check('completing twice is a no-op', b.complete(o.id, until + 1) === false)

    // Finishing never brings the next budget offer sooner — against an untouched twin. Take the
    // slot's first offer at a seeded moment, finish it halfway to its expiry, and compare when the
    // slot next refills with the twin that left it alone.
    let sooner = 0
    for (let seed = 1; seed <= 200; seed++) {
        const i = seed % BUDGET_JOBS
        const x = make(seed), y = make(seed), sx = x._budget[i], sy = y._budget[i], ox = sx.offer
        const tk = T0 + (ox.expiresH - T0) * ((seed * 0.618) % 1)
        x.take(ox.id, tk); x.complete(ox.id, tk + (ox.expiresH - tk) * 0.5)
        const refillX = sx.until, refillY = sy.offer.expiresH   // locked until / untouched expiry
        if (refillX < refillY - 1e-9) sooner++
    }
    check('finishing a job never brings the next budget offer sooner (200 seeds, vs an untouched twin)', sooner === 0, `${sooner}`)

    // Always-on: the haul yard locks the same way and re-rolls in its own slot.
    const yard = ofType('firewoodYard')[0], ys = slotsOf(b, yard)[0], yo = ys.offer
    const yt = Math.max(until + 2, yo.bornH)
    b.advance(yt)
    const yo2 = ys.offer
    b.take(yo2.id, yt); b.complete(yo2.id, yt + 1)
    check('an always-on slot locks for a fresh full life too', ys.state === 'locked'
        && Math.abs(ys.until - (yt + 1 + yo2.lifeH)) < 1e-9)

    // Larry: never expires, no timer, 12 h after a round (owner, 2026-10-07).
    const larry = ofType('larrysHouse')[0], ls = slotsOf(b, larry)[0], lo = ls.offer
    b.advance(T0 + 24 * 30)
    check("Larry's offer never expires (still the first one after 30 days)", ls.offer === lo && !isFinite(lo.expiresH))
    const card = b.card(lo, { nowH: T0 + 24 * 30 })
    check("…and his card shows no timer", !card.times.some(x => x.startsWith('expires')), card.times.join(' | '))
    check("…nor does the map schedule a turnover there", b.nextTurnoverH(larry, T0 + 24 * 30) === null)
    const lf = T0 + 24 * 30 + 1
    b.take(lo.id, lf - 1); b.complete(lo.id, lf)
    check("after a round Larry is unavailable for exactly 12 h", ls.state === 'locked' && Math.abs(ls.until - (lf + 12)) < 1e-9
        && b.nextTurnoverH(larry, lf) === lf + 12)
    b.advance(lf + 12 + 1e-6)
    check('…then a fresh offer appears', ls.state === 'live' && ls.offer.k === lo.k + 1)
}

// ── 8. cancel ───────────────────────────────────────────────────────────────────────────────────
{
    const b = make(41)
    const food = ofType('foodVendor')[0]
    const o = b.offers(food, T0)[0]
    b.take(o.id, T0)
    const t = T0 + 0.2
    b.abandon(o.id, t)
    const s = slotsOf(b, food)[o.slot]
    check('cancel locks the slot for the full life from the cancel',
        s.state === 'locked' && Math.abs(s.until - (t + o.lifeH)) < 1e-9)

    // Cancel AFTER the original expiry: still the full life (the retired formula gave 0).
    b.advance(s.until + 1e-6)
    const o2 = b.offers(food, s.until + 1e-6).find(x => x.slot === o.slot)
    b.take(o2.id, o2.bornH)
    const late = o2.expiresH + 5
    b.abandon(o2.id, late)
    check('a cancel after expiry is NOT free — locked for the full life from the cancel',
        s.state === 'locked' && Math.abs(s.until - (late + o2.lifeH)) < 1e-9)
    check('cancel of an offer that is not taken is refused', b.abandon(b.offers(food, late)[0]?.id, late) === false)
}

// ── 9. taken offers are hidden ──────────────────────────────────────────────────────────────────
{
    const b = make(51)
    const food = ofType('foodVendor')[0]
    const before = b.offers(food, T0)
    const o = before[0]
    b.take(o.id, T0)
    const after = b.offers(food, T0)
    check('a taken offer disappears from offers()', after.length === before.length - 1 && !after.some(x => x.id === o.id))
    check('isLive is false for a taken offer', !b.isLive(o.id, T0))
    const others = slotsOf(b, food).filter(s => s.state === 'live').map(s => s.offer.expiresH)
    check('the turnover timer ignores the taken slot', b.nextTurnoverH(food, T0) === Math.min(...others))
    check('a taken offer cannot be taken twice', b.take(o.id, T0) === null)
}

// ── 10. every family rolls ──────────────────────────────────────────────────────────────────────
{
    const seen = new Set()
    for (let seed = 1; seed <= 60; seed++) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 5; t += 3) for (const id of b.sources()) for (const o of b.offers(id, t)) seen.add(b.spec(o).family)
    }
    check('every family appears', [...new Set(THINGS.map(t => t.family))].every(f => seen.has(f)), [...seen].join(','))
    // FEAT-65
    let demo = 0, wrong = 0, card = null
    for (let seed = 1; seed <= 20; seed++) {
        const b = make(seed)
        for (const id of b.sources()) for (const o of b.offers(id, T0)) {
            const sp = b.spec(o)
            if (sp.family !== 'demolition') continue
            demo++
            if (!['farm', 'workSite'].includes(o.type) || sp.destKind !== 'roadside' || !sp.targets?.length) wrong++
            card ??= b.card(o, { nowH: T0, route: { par: 300, distance: 3000, targets: new Array(10) } })
        }
    }
    check('FEAT-342: a demolition card leads with its Targets row, with a detail', card.rows[0].label === 'Targets' && card.rows[0].lead && card.rows[0].value === '10 targets' && !!card.rows[0].detail, JSON.stringify(card.rows[0]))
    check('demolition rolls only at farms and work sites, always roadside, with a site dressing', demo > 0 && wrong === 0, `${demo} rolled, ${wrong} wrong`)
    // FEAT-267 (DEC-399): a hurried job — its deed and gate are courier's letters on time, and its deadline is par × (1 + 1.25).
    check('a demolition card names its count in the sentence, no smash line (FEAT-256), states no deed line (DEC-822) and the gate as a time letter (FEAT-267), its time limit is par × 2.25, and its pay line says the base is paid per target, the tip on time (DEC-403)',
        /needs \d+ /.test(card?.sentence.map(x => x.t).join('')) && !/\{n\}/.test(card?.sentence.map(x => x.t).join(''))
            && !card.facts.some(t => /smash/.test(t)) && card.deed === null   // DEC-822: the bar draws the rule
            && /^\$[\d.]+ – \$[\d.]+$/.test(card.rows.find(r => r.label === 'Pays')?.value) && card.rows.find(r => r.label === 'Pays').effects.join() === PAY_SITE   // DEC-403
            && /^\d+ targets$/.test(card.facts[0]) && /^pays: \$[\d.]+ – \$[\d.]+$/.test(card.facts[1]) && card.facts[2] === PAY_SITE.slice(2)   // FEAT-359
            && gateLine('B', 'demolition', 1) === 'if B or better' && DEADLINE_SLACK.demolition === 1.25,
        JSON.stringify(card && { facts: card.facts, deed: card.deed, rows: card.rows }))
}

// ── 11. names ───────────────────────────────────────────────────────────────────────────────────
{
    let dupPoi = 0, dupPerson = 0, formBad = 0, personBad = 0, houseBad = 0, dupHouse = 0, bareBiz = 0
    const formOff = new Set()
    for (let seed = 1; seed <= 300; seed++) {
        const b = make(seed)
        // Fixed placeholder names (the two gas stations) are exempt — they are not rolled.
        const FIXED = new Set(["Larry's", "Mom's", 'the gas station'])
        const names = POIS.map(q => b.poiName(q.id)).filter(n => n && !FIXED.has(n))
        if (new Set(names).size !== names.length) dupPoi++
        const full = POIS.flatMap(q => b.people(q.id)).filter(p => p.last).map(p => `${p.first} ${p.last}`)
        if (new Set(full).size !== full.length) dupPerson++
        for (const q of POIS.filter(p => (SOURCES[p.type] || NAME_FORMS[p.type]) && p.type !== 'larrysHouse')) {
            const ppl = b.people(q.id)
            if (NAME_FORMS[q.type]) {
                if (BUSINESS_TYPES[q.type]?.includes(b.poiName(q.id))) { bareBiz++; formOff.add(`${q.type}: ${b.poiName(q.id)}`) }
                if (!fromForms(q.type, b.poiName(q.id) ?? '', ppl[0])) { formBad++; formOff.add(`${q.type}: ${b.poiName(q.id)}`) }
            } else if (FIXED.has(b.poiName(q.id))) {
                // a fixed-name source (the gas station) keeps its placeholder name
            } else if (b.poiName(q.id) !== null || ppl.length !== 1
                || b.placeLabel(q.id) !== personLabel(ppl[0])) personBad++
            if (HOUSEHOLDS.includes(q.type) && ppl.some(p => p.last !== ppl[0].last)) houseBad++
        }
        const surnames = POIS.filter(q => HOUSEHOLDS.includes(q.type)).map(q => b.people(q.id)[0].last)
        if (new Set(surnames).size !== surnames.length) dupHouse++
    }
    check('POI names are unique within a region (300 seeds)', dupPoi === 0, `${dupPoi}`)
    check('people are unique within a region (300 seeds)', dupPerson === 0, `${dupPerson}`)
    check('every source is named by its class\'s forms (300 seeds)', formBad === 0,
        `${formBad}: ${[...formOff].slice(0, 5).join(' · ')}`)
    check('no POI is named by its bare business word — never just "Radiator" (300 seeds)', bareBiz === 0, `${bareBiz}`)
    check('a class with no forms is ONE person, no place name — just the person', personBad === 0, `${personBad}`)
    check('a household shares one last name', houseBad === 0, `${houseBad}`)
    check('no two households in a region share a surname (300 seeds)', dupHouse === 0, `${dupHouse}`)
    check('no roadside place noun promises a farm, quarry or dairy, or reads as a farm\'s name',
        !PLACE_NOUNS.some(n => ['farm', 'quarry', 'dairy', 'ranch', 'orchard', 'acres', 'homestead'].includes(n)))
    // FEAT-102: the motorist posts exactly three jobs — a ride to an auto shop, or a FETCH of a spare
    // tire (from an auto shop) or a jerry can (from a gas station) — and the card says which.
    const motorist = POIS.find(q => q.type === 'strandedMotorist').id
    const seenM = new Map()
    for (let seed = 1; seed <= 80 && seenM.size < 3; seed++) {
        const mb = make(seed)
        for (let t = T0; t < T0 + 24 * 6; t += 2) for (const o of mb.offers(motorist, t)) {
            const sp = mb.spec(o)
            if (seenM.has(sp.thingId)) continue
            const dest = POIS.find(q => q.type === (sp.thingId === 'jerryCan' ? 'gasStation' : 'autoShop')).id
            const line = mb.card(o, { nowH: t, route: { par: 300, distance: 2000, endPoiId: dest } }).sentence.map(r => r.t).join('')
            seenM.set(sp.thingId, { shape: sp.shape, from: sp.from, line, want: `${personLabel(mb.people(motorist)[0])} needs ${sp.phrase}`
                + `${sp.thingId === 'motoristRide' ? ' to ' : ' fetched from '}${mb.placeLabel(dest)}.` })
        }
    }
    check('the motorist posts exactly a ride, a spare-tire fetch and a jerry-can fetch',
        [...seenM.keys()].sort().join() === 'jerryCan,motoristRide,spareTire', [...seenM.keys()].join())
    check('…shaped and sourced right (ride = courier to an auto shop; tire ← auto shop; can ← gas station)',
        seenM.get('motoristRide')?.shape === 'courier' && seenM.get('spareTire')?.shape === 'fetch'
        && seenM.get('spareTire').from.join() === 'autoShop' && seenM.get('jerryCan')?.from.join() === 'gasStation')
    check('…and each card reads right ("needs a ride to …" / "needs … fetched from …")',
        [...seenM.values()].every(v => v.line === v.want), [...seenM.values()].map(v => v.line).join(' | '))
    const b = make(6)
    const larry = POIS.find(q => q.type === 'larrysHouse').id
    const p = { first: 'Earl', nick: 'Two-Tone', last: 'Pruitt' }
    check('a person reads by the full grammar: first "nick" last', personLabel(p) === 'Earl "Two-Tone" Pruitt'
        && personLabel({ first: 'Deb', nick: null, last: 'Hadley' }) === 'Deb Hadley')
    check('Larry is just "Larry" at "Larry\'s"', b.poiName(larry) === "Larry's"
        && b.people(larry).length === 1 && b.people(larry)[0].first === 'Larry')
}

// ── 12. the card ────────────────────────────────────────────────────────────────────────────────
{
    const b = make(6)
    const route = { par: 360, distance: 2400, endPoiId: null }
    let plain = null, bonused = null
    for (let t = T0; t < T0 + 24 * 30 && !(plain && bonused); t += 1) {
        for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o)
            if (sp.family !== 'delivery' || sp.traits?.length) continue   // FEAT-142: an untraited card
            if (sp.bonus && !bonused) bonused = { o, t }
            if (!sp.bonus && !plain) plain = { o, t }
        }
    }
    const cp = b.card(plain.o, { nowH: plain.t, payTier: 1.52, route })
    const pr = payRange(360, 1.52)
    check('a plain offer quotes the whole line and nothing right of it (R-03, DEC-872 as amended)',
        cp.rows.find(r => r.label === 'Pays')?.value === `$${formatMoney(pr.base)} – $${formatMoney(pr.max)}`
        && !cp.rows.find(r => r.label === 'Pays').moves
        && cp.facts[1] === `pays: $${formatMoney(pr.base)} – $${formatMoney(pr.max)}`, JSON.stringify([cp.rows, cp.facts]))   // FEAT-359: the map card's line
    check('DEC-822: a courier card has no deed line, sentence or chip', cp.deed === null && cp.deedChip === null && !JSON.stringify(cp).includes('or better'), cp.deed)
    // FEAT-342 (DEC-554): the Roamer card's table — additive rows, the same words as the old fields.
    const rl = Object.fromEntries(cp.rows.map(r => [r.label, r.value]))
    check('FEAT-342: a courier card has rows Pays · Distance · Load · Time limit',
        cp.rows.map(r => r.label).join() === `Pays,Distance,Load,${cp.times.length > 1 ? 'Available for,' : ''}Time limit`
        && cp.rows.every(r => r.value) && !cp.rows.some(r => r.lead), JSON.stringify(cp.rows))
    // DEC-821 / DEC-822 / DEC-823: the fragile card and the deed chip, in every offer the corpus rolls.
    {
        let frag = 0, chips = 0, bad = '', eg = ''
        for (let t = T0; t < T0 + 24 * 20; t += 6) for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o), r = { par: 360, distance: 2400, endPoiId: null }
            if (sp.line || ['papers', 'haul', 'freight'].includes(sp.family)) continue
            const c = b.card(o, { nowH: t, route: r }), text = JSON.stringify([c.rows, c.facts, c.deed]), want = sp.deeds === 'none' ? 'no deed' : sp.deeds === 'extraHalf' ? '+1/2 deed' : null
            if (c.deedChip !== want || c.deed !== want || c.rows.some(x => x.label === 'Deed') || /Deed: 1|1\/2 at/.test(text)) bad ||= `deed: ${text}`
            if (want) chips++
            if (sp.family !== 'fragile') continue
            frag++
            const p = payRange(360, 1, sp.payMult, sp.tipMult ?? 1, dockLines(sp.fragile.tier, 2.4)), pays = c.rows.find(x => x.label === 'Pays')
            if (pays.value !== `$${formatMoney(p.min)} – $${formatMoney(p.max)}` || pays.moves.join() !== PAY_DOWN || c.facts[1] !== `pays: $${formatMoney(p.min)} – $${formatMoney(p.max)} − damage` || c.facts[1].length > 46 || !(p.min < p.base) || /docks the base/.test(text)) bad ||= `pay: ${text}`
            if (c.bonus && /intact/.test(c.bonus)) bad ||= c.bonus
            if ((c.rows[0].effects?.join() === DEED_CARE) !== (sp.deeds !== 'none')) bad ||= `care line: ${JSON.stringify(c.rows[0])}`   // DEC-848
            eg ||= `${pays.value} | ${pays.moves.join(' ')}`
        }
        check('DEC-821..823: a fragile card prints the true range with "− damage" right of it (DEC-872); a letter job\'s deed is only its exception chip', frag > 0 && chips > 0 && !bad, bad || `${frag} fragile, ${chips} chips; e.g. ${eg}`)
        console.log(`       ${eg}`)
    }
    const cb = b.card(bonused.o, { nowH: bonused.t, payTier: 1.52, route })
    check('a bonus offer quotes the same whole line as a plain one (FEAT-199: its item is optional, off the cash)',
        cb.rows.find(r => r.label === 'Pays').value === rl.Pays && cb.facts[1] === cp.facts[1], cb.facts[1])
    const bw = b.spec(bonused.o).bonus
    check('FEAT-199: the card says "Optional item: <gate>: <item>, −$N" (FEAT-435), N = itemCost = the item\'s value × ITEM_COST_FRAC',
        cb.bonus === `Optional item: ${gateText(bw.gate).replace(' ', ' rank ')}: ${bw.name}, −$${formatMoney(itemCost(bw.rewardId))}`
        && itemCost(bw.rewardId) === Math.round(rewardValue(bw.rewardId) * ITEM_COST_FRAC * 100) / 100, cb.bonus)
    // The CAP (owner, 2026-11-13): N never exceeds what the job paid, so where the pay can come in under N the card
    // says "at most" — and only there (a pay floor above N keeps the owner's plain "−$N").
    const lo = b.card(bonused.o, { nowH: bonused.t, payTier: 0.01, route }), hi = b.card(bonused.o, { nowH: bonused.t, payTier: 1e4, route })
    check('DEC-254: the card always prints plain "−$N", never "at most"',
        !lo.bonus.includes('at most') && lo.bonus.endsWith(`, −$${formatMoney(itemPrice(b.spec(bonused.o), route.par, 0.01))}`) && hi.bonus.endsWith(`, −$${formatMoney(itemCost(bw.rewardId))}`),
        `${lo.bonus} | ${hi.bonus}`)
    check('FEAT-199 cap: itemCost(id, paid) is min(price, paid) — the result card\'s charge never exceeds the pay',
        REWARD_LIST.every(w => itemCost(w.id, 1.23) === Math.min(1.23, itemCost(w.id)) && itemCost(w.id, 1e6) === itemCost(w.id)))
    check('FEAT-199: every reward has a cost above $0 (nothing is free by omission)', REWARD_LIST.every(w => itemCost(w.id) > 0),
        REWARD_LIST.filter(w => !(itemCost(w.id) > 0)).map(w => w.id).join(', '))
    check('FEAT-332 (DEC-519): distances read in miles, feet under 0.1 mi',
        formatDistance(2400) === '1.5 mi' && formatDistance(100) === '330 ft' && formatDistance(161) === '0.1 mi' && !/\bkm\b/.test(cp.dist))
    check('gate text: "S only" / "X or better"', gateText('S') === 'S only' && gateText('B') === 'B or better')
    // FEAT-408 (DEC-743): the one units setting converts every formatter; imperial is the default.
    check('units: imperial default (lb/mph/gal/mi), metric flips every formatter (kg/km/h/L/km), then back',
        formatMass(100) === '220 lb' && formatSpeed(20) === '45 mph' && formatVolume(2) === '2.0 gal'
        && (setUnits('metric'), formatMass(100) === '100 kg' && formatSpeed(20) === '72 km/h' && formatVolume(1) === '3.8 L' && formatDistance(2400) === '2.4 km' && formatDistance(50) === '50 m')
        && (setUnits('imperial'), formatDistance(2400) === '1.5 mi'))
    check('the card states distance, then weight and pay, then "available for:" and "mission timer:" on their own row (R-10; FEAT-359)',
        cp.dist === '1.5 mi' && /^[\d.]+ lb$/.test(cp.facts[0]) && /^pays: /.test(cp.facts[1]) && cp.times.length === 2
        && cp.times[0] === `available for: ${formatGameDuration(plain.o.expiresH - plain.t)}`
        && cp.times[1] === `mission timer: ${formatGameDuration(b.deadlineH(plain.o, route.par))}`, [cp.dist, ...cp.facts, ...cp.times].join(' | '))
    // The look review of 2026-12-25: one job, one wording. Both cards print the same range and limit, a softened time included, and no "0 lb".
    { let bad = '', soft = 0
      for (let t = T0; t < T0 + 24 * 10; t += 6) for (const id of b.sources()) for (const o of b.offers(id, t)) {
        const sp = b.spec(o); if (sp.line || sp.family === 'papers') continue
        const c = b.card(o, { nowH: t, route: { par: 360, softPar: sp.fragile ? 450 : null, distance: 2400, endPoiId: null } }), row = (l) => c.rows.find(r => r.label === l)?.value
        const limit = `mission timer: ${row('Time limit')}`, range = /\$[\d.]+ – \$[\d.]+/.exec(c.facts.join('|'))?.[0]
        if (!c.times.includes(limit) || limit !== `mission timer: ${formatGameDuration(b.deadlineH(o, sp.fragile ? 450 : 360))}`) bad ||= `limit: ${c.times} / ${limit}`
        if (!range || (!sp.stock && !row('Pays').startsWith(range))) bad ||= `range: ${c.facts}`
        if (/"0 lb|\b0 lb|""/.test(JSON.stringify([c.rows, c.facts]))) bad ||= `weight: ${JSON.stringify([c.rows, c.facts])}`
        if (sp.fragile) soft++
      }
      const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
      check('the map card and the giver\'s card state one time limit and one pay range; a weightless load states no weight', soft > 0 && !bad && /customers: papers \?/.test(main) && /\n      route,   \/\/ whole/.test(main), bad || `${soft} fragile`) }
    check('a roadside drop names its rolled place', cp.sentence.some(r => r.t === b.spec(plain.o).placeName))
    const dest = POIS.find(q => q.type === 'gasStation').id
    const cd = b.card(plain.o, { nowH: plain.t, route: { ...route, endPoiId: dest } })
    check('a POI drop names the destination POI', cd.sentence.some(r => r.t === b.placeLabel(dest)))
}

// ── 12d. FEAT-168 reward categories: every giver rewards, every part and camp item is a reward ──
{
    const noCats = Object.keys(SOURCES).filter(k => !REWARD_CATS[k]?.cats.length)
    check('FEAT-168: every source type lists at least one reward category', noCats.length === 0, noCats.join())
    const used = new Set(REWARD_LIST.map(w => w.cat))
    const deadCat = Object.values(REWARD_CATS).flatMap(c => [...c.cats, ...(c.rare ?? [])]).filter(c => !used.has(c))
    check('FEAT-168: every category a giver names holds a reward', deadCat.length === 0, deadCat.join())
    const given = new Set(Object.entries(REWARD_CATS).filter(([k]) => k !== 'larrysHouse').flatMap(([, c]) => [...c.cats, ...(c.rare ?? [])]))
    // FEAT-325 (arc trial): the engines are never rewards (weight 0: the V6 is a shop row, the I4 the jalopy's).
    const want = Object.entries(ITEMS).filter(([id, it]) => (it.kind === 'part' || it.kind === 'camp') && id !== 'bedroll' && STOCK_WEIGHT[id] !== 0).map(([id]) => id)
    const orphan = want.filter(id => !given.has(REWARD_LIST.find(w => w.id === id)?.cat))
    check(`FEAT-168: every part and camp item (${want.length}, the bedroll aside) is a reward at some giver besides Larry`, orphan.length === 0, orphan.join())
}

// ── 13. bonus share ─────────────────────────────────────────────────────────────────────────────
{
    const count = { foodVendor: [0, 0], doctor: [0, 0], larrysHouse: [0, 0] }
    const lsd = { early: 0, late: 0 }   // helical-LSD bonuses on offers born before / from day 3
    const catOf = Object.fromEntries(REWARD_LIST.map(w => [w.id, w.cat]))
    const home = { bonus: 0, garage: 0 }, lunch = { school: 0, elsewhere: 0 }   // FEAT-168 off-list pulls
    for (let seed = 1; seed <= 800; seed++) {   // 800: an LSD offer is a few per hundred worlds now that the packs and power mods share its pools
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 6; t += 2) for (const q of POIS) {   // 6 days: with the packs and power mods in the pools, 4 days sampled no LSD at all
            for (const o of b.offers(q.id, t)) {
                const bonus = b.spec(o).bonus
                if (bonus?.rewardId === 'diffLSD') lsd[o.bornH < 72 ? 'early' : 'late']++
                if (bonus?.rewardId === 'schoolLunch') lunch[q.type === 'school' ? 'school' : q.type === 'larrysHouse' ? 'larry' : 'elsewhere']++
                if (bonus && q.type === 'residence') {
                    home.bonus++; if (REWARD_CATS.residence.rare.includes(catOf[bonus.rewardId])) home.garage++
                }
                if (!count[q.type]) continue
                count[q.type][1]++; if (b.spec(o).bonus) count[q.type][0]++
            }
        }
    }
    const share = count.foodVendor[0] / count.foodVendor[1]
    check(`bonus share ≈ ${BONUS_CHANCE * 100} % where the source has rewards`, Math.abs(share - BONUS_CHANCE) < 0.03, share.toFixed(3))
    check(`FEAT-168: no helical LSD reward on an offer born before day 3 (${lsd.early} early, ${lsd.late} from day 3)`,
        lsd.early === 0 && lsd.late > 0)
    // FEAT-168 reward categories: every giver rewards now, the doctor included. Below the common share:
    // half its posts are freight, and a light load carries no item (R-18).
    const doc = count.doctor[0] / count.doctor[1]
    check(`FEAT-168: the doctor posts bonuses now (${(doc * 100).toFixed(1)} % of its offers)`, doc > 0.1, doc.toFixed(3))
    const garage = home.garage / home.bonus
    check(`FEAT-168: ≈ ${RARE_PULL * 100} % of a residence's bonuses are a garage part (${home.garage}/${home.bonus})`,
        Math.abs(garage - RARE_PULL) < 0.03, garage.toFixed(3))
    check(`FEAT-168: the school lunch comes only from the school (or Larry): ${lunch.school} at the school`,
        lunch.school > 0 && lunch.elsewhere === 0, JSON.stringify(lunch))
    // Larry rolls from (nearly) every reward since 2026-10-31 (owner: "give him every item") — the same share as any source.
    const larry = count.larrysHouse[0] / count.larrysHouse[1]
    check('Larry rolls a bonus at the common share', Math.abs(larry - BONUS_CHANCE) < 0.1, larry.toFixed(3))
}

// ── 13b. no two offers at a POI are the same job ────────────────────────────────────────────────
// Owner, 2026-09-27: two identical takeout orders to the gas station. A fake planner that ALWAYS
// wants the same destination (unless told to avoid it) forces the collision planDistinct must break.
{
    const food = POIS.find(q => q.type === 'foodVendor').id   // 3 slots, takeout only
    const sigOf = (b, o) => `${b.spec(o).thingId}|${b.spec(o).bonus?.rewardId ?? ''}|${o.route?.endPoiId ?? 'road:' + o.route?.placeName}`
    let dupPoi = 0, dupRoad = 0, older = 0, n = 0
    for (let seed = 1; seed <= 60; seed++) {
        // (a) POI destinations: every offer wants the gas station first, then the next in a list.
        const b = make(seed)
        const prefs = ['poi:5|6', 'poi:7|8', 'poi:17|18', 'poi:1|2']
        const planPoi = (o, ex) => ({ par: 300, distance: 2000, endPoiId: prefs.find(id => !ex.has(id)) ?? null })
        const live = b.offers(food, T0)
        const firstWant = live.map(() => null)
        for (const o of live) b.planDistinct(o, planPoi)
        const sig = live.map(o => sigOf(b, o))
        if (new Set(sig).size !== sig.length) dupPoi++
        // The OLDEST offer keeps its first choice — only newcomers yield.
        const oldest = [...live].sort((x, y) => x.bornH - y.bornH || x.slot - y.slot)[0]
        if (oldest.route.endPoiId !== prefs[0]) older++
        // (b) roadside: every offer is a roadside drop with the SAME rolled name.
        const b2 = make(seed)
        const live2 = b2.offers(food, T0)
        for (const o of live2) b2.spec(o).placeName = 'the drop point'
        for (const o of live2) b2.planDistinct(o, () => ({ par: 300, distance: 2000, endPoiId: null }))
        const sig2 = live2.map(o => sigOf(b2, o))
        if (new Set(sig2).size !== sig2.length) dupRoad++
        n++
    }
    check('forced POI collisions: siblings never share a destination', dupPoi === 0, `${dupPoi}/${n}`)
    check('forced roadside collisions: a clashing place name re-rolls until it differs', dupRoad === 0, `${dupRoad}/${n}`)
    check('the oldest offer keeps its destination — only the newcomer yields', older === 0, `${older}/${n}`)
    // BUG-88 (owner, 2026-10-16): a different reward no longer makes it a different job — the
    // destination still may not repeat.
    const b = make(3)
    const live = b.offers(food, T0)
    b.spec(live[0]).bonus = null
    b.spec(live[1]).bonus = { rewardId: 'coffee', name: 'Coffee', gate: 'C' }
    const prefs = ['poi:5|6', 'poi:7|8']
    const first = (o, ex) => ({ par: 300, distance: 2000, endPoiId: prefs.find(id => !ex.has(id)) ?? null })
    b.planDistinct(live[0], first); b.planDistinct(live[1], first)
    check('a different reward does not let the destination repeat', live[0].route.endPoiId !== live[1].route.endPoiId)

    // BUG-88: two offers at a multi-thing source. A repeated thing, or a strict wish left with no
    // candidate (seed 6's two fetches from the one general store), CYCLES to a new job.
    let pairs = 0, dupThing = 0, dead = 0
    for (let seed = 1; seed <= 200; seed++) {
        const bb = make(seed)
        for (let t = T0; t < T0 + 24 * 3; t += 6) for (const id of bb.sources()) {
            if (POIS.find(q => q.id === id).type !== 'tackleShop') continue
            const lv = bb.offers(id, t)
            if (lv.length < 2) continue
            pairs++
            // Force the worst case: the newcomer rolled the elder's thing.
            const [old, nu] = [...lv].sort((x, y) => x.bornH - y.bornH || String(x.slot).localeCompare(String(y.slot)))
            if (old.route === undefined && nu.route === undefined) {
                nu._spec = { ...bb.spec(old) }
            }
            // A planner with ONE pickup for every fetch: a second fetch has nowhere left to go.
            const one = (o, ex) => bb.spec(o).shape === 'fetch' && ex.has('store')
                ? null : { par: 300, distance: 2000, endPoiId: bb.spec(o).shape === 'fetch' ? 'store' : null }
            for (const o of lv) bb.planDistinct(o, one)
            if (bb.spec(lv[0]).thingId === bb.spec(lv[1]).thingId) dupThing++
            if (lv.some(o => !o.route)) dead++
        }
    }
    check('BUG-88: siblings at a multi-thing source never share a thing (the newcomer cycles)', pairs > 0 && dupThing === 0,
        `${dupThing}/${pairs}`)
    check('BUG-88: a newcomer with no destination left cycles to a job that has one', pairs > 0 && dead === 0, `${dead}/${pairs}`)

    // FEAT-42: a saved job re-plans as the SAME job on a fresh board — replan() replays offer.planned
    // (through a JSON round trip, as the save stores it) with none of its siblings planned at all.
    // The planner has ONE pickup and ONE destination POI, so siblings genuinely force cycles.
    let replays = 0, cycled = 0, drift = 0
    const planner = bb => (o, ex) => bb.spec(o).shape === 'fetch'
        ? (ex.has('store') ? null : { par: 300, distance: 2000, endPoiId: 'store' })
        : { par: 300, distance: 2000, endPoiId: ex.has('poi:5|6') ? null : 'poi:5|6' }
    const job = (bb, o) => `${bb.spec(o).thingId}|${o.route?.endPoiId ?? 'road:' + o.route?.placeName}`
    for (let seed = 1; seed <= 120; seed++) {
        const bb = make(seed)
        for (let t = T0; t < T0 + 24 * 2; t += 6) for (const id of bb.sources()) {
            const type = POIS.find(q => q.id === id).type
            if (type !== 'tackleShop' && type !== 'foodVendor') continue
            for (const o of bb.offers(id, t)) {
                if (!bb.planDistinct(o, planner(bb))) continue
                const fresh = make(seed), fo = fresh.offers(id, t).find(x => x.id === o.id)
                fresh.replan(fo, JSON.parse(JSON.stringify(o.planned)), planner(fresh))
                replays++
                if (o.planned.n) cycled++
                if (job(fresh, fo) !== job(bb, o)) drift++
            }
        }
    }
    check('FEAT-42: a taken offer re-plans as the same job on a fresh board', replays > 0 && cycled > 0 && drift === 0,
        `${drift}/${replays} drifted (${cycled} had cycled)`)
}

// ── 13c. the receiver's half of the bonus (owner, 2026-10-20; items.md) ──────────────────────────
// The receiver hands the item over, and the pool is a 50/50 roll between the giver's and the
// destination's. The gate stays the spec's; on the receiver's half the item comes from the
// destination's rewards at that gate. A fetch or a roadside drop keeps the giver's item, and a replan
// on a fresh board lands on the same item (FEAT-42 resume).
{
    const shop = 'poi:9|10'   // the auto shop: rewards at every gate
    const atShop = (g) => rewardsIn(REWARD_CATS.autoShop.cats, 24 * 30).filter(w => w.gates.includes(g))
    let eligible = 0, swapped = 0, offPool = 0, gateMoved = 0, keptFetch = 0, fetches = 0, keptRoad = 0, roads = 0, drift = 0, replays = 0
    for (let seed = 1; seed <= 150; seed++) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 3; t += 4) for (const id of b.sources()) {
            if (id === shop) continue
            for (const o of b.offers(id, t)) {
                const sp = b.spec(o)
                if (!sp?.bonus || sp.family === 'papers' || o.route !== undefined) continue
                const road = sp.shape === 'courier' && seed % 3 === 0   // a third of the couriers drop roadside
                const m = b.planDistinct(o, () => ({ par: 300, distance: 2000, endPoiId: road ? null : shop }))
                if (!m) continue
                const now = b.spec(o)
                if (!now.bonus) continue   // a cycled attempt (BUG-88) may carry none
                if (now.bonus.gate !== now.giverBonus.gate) gateMoved++
                if (now.shape === 'fetch') { fetches++; if (now.bonus === now.giverBonus) keptFetch++; continue }
                if (now.shape !== 'courier') continue
                if (road) { roads++; if (now.bonus === now.giverBonus) keptRoad++; continue }
                if (!atShop(now.bonus.gate).length) continue
                eligible++
                if (now.bonus !== now.giverBonus) {
                    swapped++
                    if (!atShop(now.bonus.gate).some(w => w.id === now.bonus.rewardId)) offPool++
                }
                if (m.bonus !== now.bonus) offPool++   // the mission carries what the card shows
                const fresh = make(seed), fo = fresh.offers(id, t).find(x => x.id === o.id)
                fresh.replan(fo, JSON.parse(JSON.stringify(o.planned)), () => ({ par: 300, distance: 2000, endPoiId: shop }))
                replays++
                if (fresh.spec(fo).bonus.rewardId !== now.bonus.rewardId) drift++
            }
        }
    }
    const share = swapped / eligible
    check("receiver's half: about half the courier bonuses come from the receiver's pool", eligible > 100 && share > 0.4 && share < 0.6,
        `${swapped}/${eligible} = ${share.toFixed(3)}`)
    check("a receiver's item is from the receiver's rewards at the SAME gate, and rides the mission", offPool === 0 && gateMoved === 0,
        `${offPool} off-pool, ${gateMoved} gate moved`)
    check("a fetch and a roadside drop keep the giver's item", fetches + roads > 0 && keptFetch === fetches && keptRoad === roads,
        `fetch ${keptFetch}/${fetches}, roadside ${keptRoad}/${roads}`)
    check('a replan on a fresh board lands on the same bonus item', replays > 0 && drift === 0, `${drift}/${replays}`)
}

// ── 15. haul (FEAT-88; stock + picker FEAT-114) ──────────────────────────────────────────────────
{
    let wrongPlace = 0, badCount = 0, badMass = 0, badPay = 0, badGate = 0, n = 0, gated = 0
    const counts = new Set()
    const S = rankTable('haul', 1, 'firewood')
    for (let seed = 1; seed <= 60; seed++) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 5; t += 3) for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o)
            if (sp.family !== 'haul') { if (sp.stock != null) badCount++; continue }
            n++
            if (o.type !== 'firewoodYard') wrongPlace++
            if (!Number.isInteger(sp.stock) || sp.stock < HAUL_STOCK[0] || sp.stock > HAUL_STOCK[1]) badCount++
            counts.add(sp.stock)
            if (sp.massKg !== sp.stock * HAUL_BUNDLE_KG) badMass++
            // PER PIECE: the pick multiplies it at accept (main.js), so the card quotes a rate.
            // FEAT-142: the giver's traits move the rate (pay × per-piece) and the tip pool.
            const tr = (k) => (sp.traits ?? []).reduce((m, id) => m * (TRAITS.find(x => x.id === id)[k] ?? 1), 1)
            const want = HAUL_PAY_PER_BUNDLE / HAUL_PAR_SLACK * tr('pay') * tr('perPiece')   // R-04: no bonus cut
            const card = b.card(o, { nowH: t, route: { par: 300, distance: 3000 } })
            const pr = payRange(300, 1, want, sp.tipMult ?? 1)
            // R-20: a haul reads as a trade — what a bundle costs, what it sells for.
            const cost = stockPrice(300, 1, want)
            const wantFacts = `${sp.stock} bundles · cost: $${formatMoney(cost)}|profit: $${formatMoney(pr.base - cost)} – $${formatMoney(pr.max - cost)}`   // FEAT-359; FEAT-199: a bonus haul quotes the range too
            if (Math.abs(sp.payMult - want) > 1e-12
                || card.facts.join('|') !== wantFacts
                || card.dist !== '1.9 mi'
                || card.times.join('|') !== `new stock: ${formatGameDuration(o.expiresH - t)}|mission timer: ${formatGameDuration(b.deadlineH(o, 300))}`) badPay++   // BUG-162; FEAT-272: the yard's stock clock reads "new stock" (FEAT-359)
            // §6: a gate the stock can't meet never rolls; the card prints the count behind it.
            if (sp.bonus) {
                gated++
                if (sp.stock < S[sp.bonus.gate] || !card.bonus.startsWith(`Optional item: ${S[sp.bonus.gate]}+ bundles delivered: `)) badGate++
            }
        }
    }
    check('haul rolls, and only at the firewood yard', n > 0 && wrongPlace === 0, `${n} hauls, ${wrongPlace} elsewhere`)
    check(`every haul stocks ${HAUL_STOCK[0]}..${HAUL_STOCK[1]} bundles (and only hauls have a stock)`, badCount === 0)
    check('the whole range rolls', counts.size === HAUL_STOCK[1] - HAUL_STOCK[0] + 1, [...counts].sort((a, b) => a - b).join(','))
    check('the offer weight is the whole stock × the bundle mass', badMass === 0)
    check('pay is per bundle; the card is the rate, the cost, the distance, the stock, and both timers like every job (BUG-162)', badPay === 0)
    check('a haul bonus gate is always reachable on the stock, and prints as a count', gated > 0 && badGate === 0
        && gateLine('B', 'haul', 1) === `if ${S.B}+ bundles delivered` && gateLine('A', 'freight', 1) === 'upon delivery'
        && gateLine('A', null, 1) === `if ${gateText('A')}`, `${badGate}/${gated} haul bonuses`)
    // Owner, 2026-10-05: 10 bundles pays a courier job. The haul's par is HAUL_PAR_SLACK longer and
    // pay rides par, so on the haul's own (longer) par the 10-bundle multiplier must undo it.
    check('10 bundles on the haul par pays exactly a courier job on the route par',
        Math.abs(basePay(300 * HAUL_PAR_SLACK, 1, 10 * HAUL_PAY_PER_BUNDLE / HAUL_PAR_SLACK) - basePay(300, 1, 1)) < 1e-9)
    // §5b: a piece costs HAUL_STOCK_PRICE of its base pay, to the cent — so a delivered piece always nets more than it cost.
    {
        const pm = HAUL_PAY_PER_BUNDLE / HAUL_PAR_SLACK, bp = basePay(330, 1.3, pm), price = stockPrice(330, 1.3, pm)
        check('a bundle costs half its base pay, to the cent', Math.abs(price - Math.round(HAUL_STOCK_PRICE * bp * 100) / 100) < 1e-9
            && Math.round(price * 100) === price * 100 && price < bp, `$${price} vs base $${bp}`)
    }
    // Freight (owner, 2026-10-22): the tier is internal — only items the load's kg can reach roll,
    // and the card says the bonus comes on delivery.
    {
        const F = rankTable('freight', 1)
        let bad = 0, fg = 0
        for (let seed = 1; seed <= 60; seed++) {
            const b = make(seed)
            for (let t = T0; t < T0 + 24 * 5; t += 3) for (const id of b.sources()) for (const o of b.offers(id, t)) {
                const sp = b.spec(o)
                if (sp.family !== 'freight' || !sp.bonus) continue
                fg++
                const card = b.card(o, { nowH: t })
                if (sp.massKg < F[sp.bonus.gate] || !card.bonus.startsWith('Optional item: Upon delivery: ')) bad++
            }
        }
        check('a freight bonus is always reachable on the load (tier internal, owner 2026-10-22) and reads "on delivery"', bad === 0, `${bad}/${fg} freight bonuses`)
    }

    // The stock is drawn on its OWN stream: adding the yard must not move any other offer.
    const without = POIS.filter(q => q.type !== 'firewoodYard')
    const key = (sp) => JSON.stringify([sp.family, sp.thingId, sp.massKg, sp.bonus, sp.payMult, sp.destKind, sp.destPick, sp.placeName])
    let moved = 0
    for (let seed = 1; seed <= 30; seed++) {
        const a = make(seed), b = new OfferBoard({ seed, pois: without, nowH: T0 })
        for (const q of without) for (const o of b.offers(q.id, T0)) {
            const o2 = a.offers(q.id, T0).find(x => x.id === o.id)
            if (!o2 || key(a.spec(o2)) !== key(b.spec(o))) moved++
        }
    }
    check('adding the yard leaves every other offer unchanged', moved === 0, `${moved} moved`)
}

// ── 16. to-tags (FEAT-100) ──────────────────────────────────────────────────────────────────────
// A thing with a `to` asks the planner for a POI of a listed class, strictly; a generic thing keeps
// the DEST_POI_CHANCE roll and may go roadside. PoiSystem leads every POI's tags with its type.
{
    // FEAT-50: a lone gas pump stands in the roster too — and must never be anyone's drop-off.
    const tagged = [...POIS, { id: 'poi:91|92', type: 'gasPump' }]
        .map(q => ({ ...q, tags: [q.type, ...(q.type === 'momsHouse' ? ['residence', 'mom'] : [])] }))
    let taggedN = 0, taggedBad = 0, genericStrict = 0, roadside = 0, fetchN = 0, fetchBad = 0, roadN = 0, roadBad = 0, roadKinds = new Set(), pumpDest = 0, poiDest = 0
    for (let seed = 1; seed <= 60; seed++) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 4; t += 3) for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o)
            if (sp.family === 'papers') continue
            const w = b.destWish(o, tagged, new Set())
            if (w.kind === 'poi') { poiDest++; if (w.pois.some(q => q.type === 'gasPump')) pumpDest++ }
            if (sp.to?.includes('roadside')) {
                // BUG-88: a matching POI or a roadside spot — never strict, never another class.
                roadN++; roadKinds.add(w.kind)
                if (w.strict || (w.kind === 'poi' && !w.pois.every(q => q.id !== o.poiId && sp.to.some(x => q.tags.includes(x))))) roadBad++
            } else if (sp.to) {
                taggedN++
                if (w.kind !== 'poi' || !w.strict || !w.pois.length
                    || !w.pois.every(q => q.id !== o.poiId && sp.to.some(x => q.tags.includes(x)))) taggedBad++
            } else if (sp.shape === 'fetch') {
                fetchN++
                if (w.kind !== 'poi' || !w.strict || !w.fetch || !w.pois.length
                    || !w.pois.every(q => q.id !== o.poiId && sp.from.some(x => q.tags.includes(x)))) fetchBad++
            } else {
                if (w.strict) genericStrict++
                if (w.kind === 'roadside') roadside++
            }
        }
    }
    check('a tagged thing asks for a matching POI only, strictly (never roadside)', taggedN > 0 && taggedBad === 0,
        `${taggedBad}/${taggedN}`)
    check('a generic thing is never strict, and may still go roadside', genericStrict === 0 && roadside > 0)
    check('no offer ever wishes for a gas pump as its destination (FEAT-50 NOT_A_DESTINATION)', poiDest > 0 && pumpDest === 0,
        `${pumpDest}/${poiDest}`)
    check('a fetch asks strictly for its PICKUP class, and says it is a fetch (FEAT-102)', fetchN > 0 && fetchBad === 0,
        `${fetchBad}/${fetchN}`)
    check("a `to` naming 'roadside' goes to a matching POI or roadside, never strictly (BUG-88)",
        roadN > 0 && roadBad === 0 && roadKinds.size === 2, `${roadBad}/${roadN}, kinds ${[...roadKinds]}`)
    check('the tackle shop posts fetches of general-store sundries, and its own goods to homes or roadside',
        THINGS.filter(t => t.pools.includes('tackleShop') || t.fetchBy?.includes('tackleShop'))
            .every(t => t.fetchBy?.includes('tackleShop') ? t.pools.join() === 'generalStore'
                : t.pools.join() === 'tackleShop' && t.to.join() === 'residence,roadside'))
    check('every fetchBy / fetchFrom names a real class',
        THINGS.every(t => [...(t.fetchBy ?? []), ...(t.fetchFrom ?? [])].every(x => POIS.some(q => q.type === x))))
    check('THINGS name only real classes in `to` (or the planned sawmill/quarry)',
        THINGS.every(t => !t.to || t.to.every(x => SOURCES[x] || POIS.some(q => q.type === x)
            || ['sawmill', 'quarry', 'roadside'].includes(x))))
}

// ── 16. deadlines (FEAT-113) ────────────────────────────────────────────────────────────────────
{
    const missing = THINGS.filter(t => !((t.deadlineSlack ?? DEADLINE_SLACK[t.family]) >= 0))
    check('every thing resolves a deadline slack (own or family default)', !missing.length,
        missing.map(t => t.id).join(', '))
    const slack = (id) => THINGS.find(t => t.id === id).deadlineSlack ?? DEADLINE_SLACK[THINGS.find(t => t.id === id).family]
    check('owner slacks: takeout +50 %, courier +100 %, haul and fragile +200 %, freight +300 %',
        slack('takeout') === 0.5 && slack('groceries') === 1 && slack('firewood') === 2 && slack('eggs') === 2
        && slack('tomatoes') === 3)

    // take() stamps the deadline from par; past it the always-on slot locks AT the deadline.
    const PAR = 180   // s — 3 game hours
    const b = make(61)
    const food = ofType('foodVendor')[0]
    const o = b.offers(food, T0)[0]
    b.take(o.id, T0 + 0.1, PAR)
    check('take stamps dueH = take + par × (1 + slack)', Math.abs(o.dueH - (T0 + 0.1 + 3 * (1 + b.spec(o).deadlineSlack))) < 1e-9,
        `${o.dueH}`)
    const s = slotsOf(b, food)[o.slot]
    b.advance(o.dueH - 1e-6)
    check('...still taken just before the deadline', s.state === 'taken')
    b.advance(o.dueH + 1e-6)
    check('a taken slot still in hand at its deadline locks AT the deadline',
        s.state === 'locked' && Math.abs(s.until - (o.dueH + o.lifeH)) < 1e-9, `state=${s.state} until=${s.until}`)
    check('...and a late completion is a no-op on the board', b.complete(o.id, o.dueH + 1e-6) === false)

    // No par handed over → no deadline (the old behavior: taken never expires).
    const n = make(63), nf = n.offers(food, T0)[0]
    n.take(nf.id, T0)
    check('a take with no par carries no deadline', nf.dueH === Infinity)

    // The budget's coupled replay takes the same deadline.
    const bb = make(62)
    const bs = bb._budget.find(x => x.state === 'live')
    const bo = bs.offer
    bb.take(bo.id, T0, PAR)
    bb.advance(bo.dueH + 1e-6)
    check('a taken BUDGET slot locks at its deadline too',
        bs.state === 'locked' && Math.abs(bs.until - (bo.dueH + (SOURCES[bs.type].lockH ?? bo.lifeH))) < 1e-9,
        `state=${bs.state}`)
    check('...and a cancel after the deadline is refused (already locked)', bb.abandon(bo.id, bo.dueH + 1) === false)
}

// ── 14. import discipline ───────────────────────────────────────────────────────────────────────
{
    const src = readFileSync(new URL('../src/offer-board.js', import.meta.url), 'utf8')
    const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]).sort()
    // R-07: parts.js and shop-stock.js (both data) price a reward for the card's "Tip: Compressor ($20)".
    const allowed = ['../data/offer-names.js', '../data/offers.js', '../data/parts.js', '../data/shop-stock.js', '../data/stock-weights.js', './day-params.js', './demolition-count.js', './economy.js', './portraits.js', './requisition.js', './units.js']
    check('offer-board.js imports only its tables (stock-weights.js: the reward pick, 2026-10-22; parts.js + shop-stock.js: reward prices, R-07), requisition.js (its seeded streams, INFRA-19), economy.js day-params.js (the clock unit) units.js (FEAT-332: the miles formatter) and demolition-count.js (FEAT-256: the card rolled count)',
        JSON.stringify(imports) === JSON.stringify(allowed), imports.join(', '))
    check('offer-board.js never reads Math.random', !/Math\.random/.test(src.replace(/\/\/.*$/gm, '')))
}

// ── FEAT-142: giver traits ──────────────────────────────────────────────────────────────────────
{
    const byId = Object.fromEntries(TRAITS.map(t => [t.id, t]))
    const tr = (sp, k) => (sp.traits ?? []).reduce((m, id) => m * (byId[id][k] ?? 1), 1)
    const counts = [0, 0, 0], seen = new Set()
    let lines = 0, badLine = 0, lineEg = ''
    let n = 0, opposed = 0, wrongFamily = 0, papersTraited = 0, tipOnBonus = 0, badTerms = 0, drift = 0, whole = 0, wholeBad = 0
    for (let seed = 1; seed <= 60; seed++) {
        const b = make(seed), b2 = make(seed)
        for (let t = T0; t < T0 + 24 * 30; t += 6) for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o), ids = sp.traits ?? []
            const o2 = b2.offers(id, t).find(x => x.id === o.id)
            if (JSON.stringify(b2.spec(o2).traits) !== JSON.stringify(sp.traits)) drift++
            if (sp.family === 'papers') { if (ids.length) papersTraited++; continue }
            n++; counts[ids.length]++
            ids.forEach(x => seen.add(x))
            for (const x of ids) {
                if (!byId[x].families.includes(sp.family)) wrongFamily++
                if (ids.some(y => byId[x].not.includes(y))) opposed++
                if (byId[x].tip && sp.bonus) tipOnBonus++
            }
            const thing = THINGS.find(th => th.id === sp.thingId)
            const slack0 = thing.deadlineSlack ?? DEADLINE_SLACK[thing.family]
            if (Math.abs(sp.deadlineSlack - slack0 * tr(sp, 'deadline')) > 1e-12 || Math.abs(sp.tipMult - tr(sp, 'tip')) > 1e-12
                || sp.thresholdScale !== (['delivery', 'demolition'].includes(sp.family) ? tr(sp, 'thresholds') : 1)   // FEAT-267: demolition is hurried
                || sp.deeds !== (ids.map(x => byId[x].deeds).find(Boolean) ?? null)) badTerms++
            if (ids.includes('wholesale')) { whole++; if (sp.stock !== HAUL_STOCK[1]) wholeBad++ }
            // The card prints the trait's EFFECT on its line (owner, 2026-11-01), in this offer's numbers.
            if (ids.length && !sp.line) {
                const t = byId[ids[0]], line = b.card(o, { nowH: t + 0, route: { par: 300, distance: 2000 } })?.traits?.[0] ?? ''
                lines++
                const payM = (t.pay ?? 1) * (t.perPiece ?? 1)
                const want = [payM !== 1 && (payM > 1 ? '+$' : '−$'), t.deadline && 'deadline ', t.thresholds && (['delivery', 'demolition'].includes(sp.family) ? 'rank times ' : t.id === 'impatient' && 'on the clock'),   // QUAL-36: thresholdScale is 1 off delivery
                              t.floors && 'load ', t.tip && 'tip', t.deeds && 'deed', t.stockFull && `the whole yard: ${HAUL_STOCK[1]}`].filter(Boolean)
                if (!line.startsWith(`${t.name}: `) || !want.every(w => line.includes(w))) { badLine++; lineEg ||= `${t.id}: "${line}"` }
                else if (!lineEg && payM !== 1 && t.deadline) lineEg = `"${line}"`
            }
        }
    }
    const share = counts.map(c => c / n), W = TRAIT_COUNT_WEIGHTS, Wt = W[0] + W[1]
    check('FEAT-142: same seed, same traits (their own stream — SM-INV-12)', drift === 0, `${drift} drifted`)
    check('FEAT-142: ONE trait at most (owner 2026-11-01: no stacking), shares near the weights',
        counts[2] === 0 && [0, 1].every(k => Math.abs(share[k] - W[k] / Wt) < 0.04), share.map(x => x.toFixed(2)).join(' / '))
    check('FEAT-142: the card prints each trait\'s effect on its line, in the offer\'s numbers', lines > 0 && badLine === 0,
        `${badLine} of ${lines} — ${lineEg}`)
    console.log(`       e.g. ${lineEg}`)
    check('FEAT-142: opposed pairs never together, and every trait only on its families', opposed === 0 && wrongFamily === 0, `${opposed} opposed, ${wrongFamily} off-family`)
    check('FEAT-142: Larry\'s papers carry no trait; Big tipper never rides a bonus offer (its tip is the item)', papersTraited === 0 && tipOnBonus === 0)
    check('FEAT-142: every trait rolls somewhere in the corpus', TRAITS.every(t => seen.has(t.id)), [...TRAITS.map(t => t.id)].filter(x => !seen.has(x)).join(','))
    check('FEAT-142: the terms move as tabled — deadline, tip pool, courier thresholds, deeds', badTerms === 0, `${badTerms} of ${n}`)
    check('FEAT-142: Wholesale stocks the whole yard', whole > 0 && wholeBad === 0, `${whole} wholesale, ${wholeBad} short`)
}

// ── BUG-136: the clock reads on day 0 too — the opening's evening, before the clock's zero ──────────────────────
{
    const want = { [-6]: 'Day 0, 6:00 pm', [-2]: 'Day 0, 10:00 pm', [-0.5]: 'Day 0, 11:30 pm', [-0.01]: 'Day 0, 11:59 pm',
        [-24]: 'Day 0, 12:00 am', [-25]: 'Day -1, 11:00 pm', 0: 'Day 1, 12:00 am', 1: 'Day 1, 1:00 am', 7: 'Day 1, 7:00 am',
        23.5: 'Day 1, 11:30 pm', 47.9999: 'Day 3, 12:00 am' }
    const bad = Object.entries(want).filter(([h, w]) => formatDue(+h) !== w).map(([h, w]) => `${h} → "${formatDue(+h)}" (want "${w}")`)
    check('BUG-136: the clock reads either side of midnight, day 0 included (no negative hours)', bad.length === 0, bad.join('; '))
}

// ── FEAT-148: the giver's line — a generic first line, a second keyed on the thing, 70 % each ──────────
{
    const ids = Array.from({ length: 4000 }, (_, i) => `poi:${i}#b${i % 12}#${i % 5}`)
    // The shipped words: every thing a card quotes has a line; [name] is filled or its line is not said.
    const bare = THINGS.filter(t => t.family !== 'papers' && !GIVER_LINES.byThing[t.id]?.length).map(t => t.id)
    check('FEAT-148: every thing has a giver line', bare.length === 0, bare.join(', '))
    const stray = Object.keys(GIVER_LINES.byThing).filter(id => !THINGS.some(t => t.id === id))
    check('FEAT-148: every giver line names a real thing', stray.length === 0, stray.join(', '))
    check('FEAT-148: no receiver → a line without the name', ids.every(id => { const l = giverLine(id, 'groceries'); return l && !/\[|null/.test(l) }))
    const deb = ids.map(id => giverLine(id, 'groceries', false, 'Deb'))
    check('FEAT-148: a receiver fills [name]', deb.some(l => l.includes('Deb ordered')) && deb.every(l => !l.includes('[')))
    const shipped = { first: GIVER_LINES.first, byThing: GIVER_LINES.byThing }
    GIVER_LINES.first = []; GIVER_LINES.byThing = {}
    check('FEAT-148: no line written → no quote (null), never a stub', ids.every(id => giverLine(id, 'note') === null))
    GIVER_LINES.first.push('F1', 'F2'); GIVER_LINES.byThing.note = ['S1', 'S2', 'S3']
    const lines = ids.map(id => giverLine(id, 'note'))
    const both = lines.filter(l => /^F\d S\d$/.test(l)).length / ids.length
    const second = lines.filter(l => /^S\d$/.test(l)).length / ids.length
    const first = lines.filter(l => /^F\d$/.test(l)).length / ids.length
    const P = GIVER_LINE_P
    check(`FEAT-148: both ${(both * 100).toFixed(0)} % · second only ${(second * 100).toFixed(0)} % · first only ${(first * 100).toFixed(0)} % ≈ ${(P * P * 100).toFixed(0)} / ${(P * (1 - P) * 100).toFixed(0)} / ${((1 - P) * 100).toFixed(0)}`,
        Math.abs(both - P * P) < 0.03 && Math.abs(second - P * (1 - P)) < 0.03 && Math.abs(first - (1 - P)) < 0.03 && both + second + first === 1)
    check('FEAT-148: a revisit says the same thing (the offer\'s own stream)', ids.every((id, i) => giverLine(id, 'note') === lines[i]))
    check('FEAT-148: a thing with no second lines gets a first line every time', ids.every(id => /^F\d$/.test(giverLine(id, 'takeout'))))
    Object.assign(GIVER_LINES, shipped)
    // QUAL-36 (DEC-179): an Impatient giver always says one of the owner's impatient lines.
    check('QUAL-36: an impatient giver says an impatient line, every time', ids.slice(0, 200).every(id => GIVER_LINES.impatient.includes(giverLine(id, 'note', true))))
    check('QUAL-36: haul stock floor is the 1-deed line (18)', HAUL_STOCK[0] === 18)
}

// ── DEC-204: the reward price window ────────────────────────────────────────────────────────────
{
    const at = REWARD_LIST.filter(w => w.gates.includes('A'))
    const c = (x) => itemCost(x.id)
    // FEAT-325 (arc trial): $40 is gone — its only A-gate part in the window was the stock engine, now a shop row, never a reward.
    for (const top of [8, 15]) {
        const lo = top * REWARD_WINDOW_LO, hi = top * REWARD_WINDOW_HI
        const ok = [0.01, 0.3, 0.6, 0.99].every(u => { const w = windowPick(at, u, top); return c(w) >= lo && c(w) <= hi })
        check(`DEC-204: top $${top}: every draw lands inside ${REWARD_WINDOW_LO}-${REWARD_WINDOW_HI}x`, ok)
    }
    const lo = 1e4 * REWARD_WINDOW_LO
    check('DEC-204: nothing in the window -> a cheaper item', [0.01, 0.5, 0.99].every(u => c(windowPick(at, u, 1e4)) < lo))
    check('DEC-204: nothing cheaper either -> the cheapest there is', c(windowPick(at, 0.5, 0.001)) === Math.min(...at.map(c)))
    check('DEC-204: no top figure -> the plain weighted pick', windowPick(at, 0.37, 0) === pickReward(at, 0.37))
    check('DEC-204: the cap min(cost, paid) stays', itemCost('engineStock', 3) === 3)
    // On a real board: every planned bonus is priced inside the window of its OWN card's top figure (or falls back
    // cheaper / cheapest) and keeps its gate.
    let n = 0, bad = 0, moved = 0
    for (const seed of [1, 2, 3, 6, 11, 99]) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 5; t += 3) for (const q of POIS) for (const o of b.offers(q.id, t)) {
            if (!b.spec(o)?.bonus) continue
            const par = 300, m = b.planDistinct(o, () => ({ par, distance: 2000, endPoiId: null }))
            const sp = b.spec(o)
            if (!m || !sp.bonus) continue
            n++
            const top = payRange(par, 1, sp.payMult, sp.tipMult ?? 1).max
            const cost = itemCost(sp.bonus.rewardId), lo = top * REWARD_WINDOW_LO, hi = top * REWARD_WINDOW_HI
            const cat = REWARD_LIST.find(w => w.id === sp.bonus.rewardId).cat   // fallback is the cheapest of the pool it was drawn from: at least no dearer than its own category's cheapest at the gate
            const pool = REWARD_LIST.filter(w => w.cat === cat && w.gates.includes(sp.bonus.gate)).map(w => itemCost(w.id))
            if (!(cost >= lo && cost <= hi) && !(cost < lo) && cost !== Math.min(...pool)) bad++
            if (sp.bonus.gate !== sp.rawBonus.gate) bad++
            if (sp.bonus.rewardId !== sp.rawBonus.rewardId) moved++
            if (m.bonus !== sp.bonus) bad++
        }
    }
    check(`DEC-204: ${n} planned bonuses, none outside the rule (${moved} re-picked by the window)`, n > 50 && bad === 0, `bad ${bad}`)
}

// FEAT-116 (owner, 2026-10-22): who rewards the cargo pads, and at which gates.
{
  const giversOf = (id) => Object.entries(REWARD_CATS).filter(([k, c]) => k !== 'larrysHouse' && c.cats.includes(REWARD_LIST.find(r => r.id === id).cat)).map(([k]) => k).sort().join()
  const row = (id) => REWARD_LIST.find(r => r.id === id)
  check('DEC-514: every pad is one pool (one reward category)', ['bubbleWrap', 'furniturePad', 'heavyDutyPad'].every(id => row(id).cat === 'protPad'))
  check('DEC-514: bubble wrap and the heavy-duty pad are A-S rewards, the furniture pad B-A', row('bubbleWrap').gates.join() === 'A,S' && row('heavyDutyPad').gates.join() === 'A,S' && row('furniturePad').gates.join() === 'B,A')
  check('DEC-514: the pool is rewarded by the work site, the general store and residences, nowhere else', ['bubbleWrap', 'furniturePad', 'heavyDutyPad'].every(id => giversOf(id) === 'generalStore,residence,workSite'))
}

// FEAT-395 part 1 (DEC-713): the tutorial's fixed job at mom's — posted once, invisible to the board's own readers, its spec
// never rolled (a re-plan keeps it), its card quoting TUT_JOB.pay, its plan wish Larry's alone; it survives a save's replay
// (postTutorial is a logged op) through take and complete; and mom's top-up brings the wallet to a line, never down.
{
  const mom = POIS.find(q => q.type === 'momsHouse'), larry = POIS.find(q => q.type === 'larrysHouse')
  const spec = { ...TUT_JOB.spec, pay: TUT_JOB.pay }
  const b = make(7), log = logBoard(b, T0)
  check('FEAT-395: postTutorial posts once', b.postTutorial(mom.id, larry.id, spec, T0) && !b.postTutorial(mom.id, larry.id, spec, T0))
  const o = b.tutOffer()
  check('FEAT-395: the tutorial offer is hidden from the board (no offers(), no slot states)', !!o && !b.offers(mom.id, T0).length && !b.slotStates(mom.id, T0).length)
  const w = b.destWish(o, POIS, new Set())
  check("FEAT-395: its plan wish is Larry's alone, strict", w.kind === 'poi' && w.strict && w.pois.length === 1 && w.pois[0].id === larry.id)
  const card = b.card(o, { nowH: T0, route: { par: 120, distance: 1500 } })
  check('FEAT-395: the card quotes TUT_JOB.pay, D to S, and names no place for mom', card.rows.some(r => r.label === 'Pays' && r.value.startsWith(`$${formatMoney(TUT_JOB.pay.D)} – $${formatMoney(TUT_JOB.pay.S)}`))
    && card.sentence.map(x => x.t).join('').startsWith('Mom needs'), JSON.stringify(card.sentence))
  b.replan(o, { n: 3, exclude: [] }, () => ({ par: 120 }))
  check('FEAT-395: a re-plan keeps its fixed spec', b.spec(o).tut && b.spec(o).destId === larry.id)
  check('FEAT-395: take, then complete', !!b.take(o.id, T0 + 0.1, 120) && !b.tutOffer() && b.complete(o.id, T0 + 0.5))
  const r = make(7), rl = logBoard(r, log.t0H, JSON.parse(JSON.stringify(log.events)))
  check('FEAT-395: a save replays post, take and complete', rl.events.length === log.events.length && !r.tutOffer() && !r.taken(o.id) && r._tutSlot?.state === 'locked')
  const e = new EconomySystem(); e.withholdPaycheck(2.5)
  check('FEAT-395: topUp gives the difference, as pocket money, and never takes', e.topUp(5) === 2.5 && runEconomy.money === 5 && runEconomy.pocket === 5 && e.topUp(3) === 0 && runEconomy.money === 5)
}

// ── FEAT-400: the item's one price, the deed's rule, one face = one opener ─────────────────────────
{
    // The radiator: −$11.00 on the offer, −$9.39 on the result of a drive that paid $9.39. Whatever letter wins it, the charge is the card's.
    let n = 0, off = 0, over = 0, choice = 0, eg = ''
    for (let seed = 1; seed <= 12; seed++) {
        const b = make(seed)
        for (let t = T0; t < T0 + 24 * 5; t += 6) for (const id of b.sources()) for (const o of b.offers(id, t)) {
            const sp = b.spec(o)
            if (!sp.bonus) continue
            for (const par of [90, 300]) {
                const c = b.card(o, { nowH: t, route: { par, distance: 2000 } }), row = c.rows.find(r => r.label === 'Optional item')
                const price = itemPrice(sp, par), pay = sp.family === 'haul' ? Infinity : splitPayout(par, sp.family === 'freight' ? 9 : rankTable('time', 1)[sp.bonus.gate], 1, sp.payMult, sp.tipMult ?? 1).total
                n++
                if (!row.value.endsWith(`, −$${formatMoney(price)}`) || c.bonus !== `Optional item: ${row.value}`) { off++; eg ||= row.value }
                if (price > pay + 1e-9 || price > itemCost(sp.bonus.rewardId)) { over++; eg ||= `${row.value} on $${pay}` }
                if (/^([ABC] rank or better|S rank only|\d+\+ bundles delivered|Upon delivery): /.test(row.value) && row.detail == null) choice++   // FEAT-435: a fact, never an expandable
            }
        }
    }
    // the crew's-list tag: on the item the caller says is wanted, on both cards' fields, and nowhere else
    let tags = 0, miss = 0
    { const b = make(3)
      for (let t = T0; t < T0 + 24 * 5; t += 6) for (const id of b.sources()) for (const o of b.offers(id, t)) for (const want of [true, false]) {
          const sp = b.spec(o), c = b.card(o, { nowH: t, route: { par: 90, distance: 2000 }, wanted: (x) => want && x === sp.bonus?.rewardId ? 'tag' : null }), row = c.rows.find(r => r.label === 'Optional item')
          const on = !!(sp.bonus && want); tags += on
          if (!!c.bonusTag !== on || !!row?.effects !== on) miss++
      } }
    check(`the offer card tags an optional item on the crew's list, and only that (${tags} tagged)`, tags > 5 && !miss, `${miss} wrong`)
    const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
    check(`FEAT-400: the offer prints one price for its item, never more than the least a drive that wins it is paid, says what earns it and has nothing to open (FEAT-435, ${n} cards)`, n > 50 && !off && !over && choice === n, `${off} off, ${over} over, ${eg}`)
    check('FEAT-400: the result card charges that same figure', main.includes('m.bonus = s.bonus && { ...s.bonus, cost: itemPrice(s, m.par, ') && main.includes('s.award.cost = Math.min(s.payout, mission.bonus.cost ?? '))
    check('FEAT-400: a short deed states the rule (pointsFor: C a half, B a whole)', deedRule(null) === 'a C earns 1/2, a B earns 1' && deedRule('haul') === '14 bundles earn 1/2, 18 earn 1'
        && /or more earns 1$/.test(deedRule('freight')) && deedRule(null, 'extraHalf') === 'a C earns 1, a B earns 1.5' && deedRule('fragile') === 'a C earns 1/2, a B earns 1; care adds 1/2')

    // One face, one opener: over every pair of people on a board who share a portrait, no first line can come from both.
    let pairs = 0, same = 0
    for (let seed = 1; seed <= 30; seed++) {
        const b = make(seed), by = new Map()
        for (const id of b.sources()) for (const p of b.people(id)) {
            const face = portraitUrl(personLabel(p), p.sex), share = b._faceShare.get(personLabel(p))
            const says = new Set(Array.from({ length: 200 }, (_, i) => giverLine(`o${i}`, 'nothing', false, null, share)))
            for (const other of by.get(face) ?? []) { pairs++; if ([...says].some(l => other.has(l))) same++ }
            by.set(face, [...(by.get(face) ?? []), says])
        }
    }
    check(`FEAT-400: no two givers share a face and an opener (${pairs} pairs with one face, 30 boards)`, pairs > 20 && same === 0, `${same} do`)
    check('FEAT-400: the card opens on the share of the giver', readFileSync(new URL('../src/offer-board.js', import.meta.url), 'utf8').includes('receiver, this._faceShare.get(personLabel(sp.person)))'))
}

console.log(fails ? `\n${fails} FAILED` : '\nall offer-board checks passed')
process.exit(fails ? 1 : 0)
