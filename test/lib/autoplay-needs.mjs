// test/lib/autoplay-needs.mjs — FEAT-393 stage 2 (DEC-691): the needs the AI answers (fuel, food, sleep) and the recorder that
// logs them. PURE: no browser, no files, no Node imports, so test/autoplay.mjs loads it in Node (the recorder) and in the
// page (needPlan, via Vite) alike. `node test/lib/autoplay-needs.mjs` runs the self-check.

/** When a need is due. Knobs, not rulings: measure a run, then move them. */
export const NEED = {
  fuelFrac: 0.25,   // refuel below this share of a full tank (a 16.5 gal tank: ~4 gal, ~40 km at the truck's burn)
  fedLeftH: 2,      // eat when the last meal's hold has under this many hours left (it goes hungry at 0, DAY_PARAMS.hungerGraceH). Run 5g fix 11: 2 = the 'peckish' word's band (0..2), so a reader sees it (was 1, and 7 between jobs: nine meals at 3 to 6.8 h left, no hunger word ever)
  energyH: 3,       // sleep at or below this energy (DAY_PARAMS.sleepyAtH is 4, tiredAtH 2: sleep before TIRED)
  minMeal$: 2,      // less money than this and no food aboard: the meal cannot be bought (a finding, not a chore)
  minFuel$: 3,      // likewise for a pump
  minWear$: 10,     // 12-22 fix 9: a worn tire (about $7), a filter or an oil change is mended from this wallet up
  upgrade$: 30,     // 12-22 fix 9: one upgrade a run, bought between jobs once the wallet holds this (lane H5: was 40, the wallet peaked at $38.31; the cheapest power part is $9)...
  upgradeKeep$: 20, // ...and leaves this much: a 2 km tow ($10 + $2/km) and a tire ($7)
  upgrades: 2,      // lane H6 fix 5: parts bought a run, each by the two rules above
  upgradeAgainMs: 600000, // a shelf with no upgrade in reach: looked at again after this
  patch$: 5, tire$: 10, wheel$: 20,   // a flat: about what the auto shop asks per corner (data/parts.js: a patch 5; a tire 5 to 8 and a wheel, each + 2 of labor)
  limpMs: 8,        // m/s on a flat (29 km/h): the tire is gone after 27800 m2/s of v2 dt (DAMAGE_PARAMS.durFlatTire), so about 3.5 km of limping
  minService$: 20,  // an oil change costs a few dollars: below this the visit is not tried
  jobFedLeftH: 2,   // run 5a fix 2 made this 0 (a mid-job stop runs the rank clock: seven of them in run 5a); run 5j item 2: 2 again, the bag opens while rolling, and 0 ate at 0.04 h left with the HUD red "hungry"
  preJobFedH: 2,    // run 5a fix 2 (7), run 5g fix 11 (2: peckish): BETWEEN jobs (jobs mode) eat under this many hours left
  minFreshH: 16,    // run 5c fix 6: food bought has at least this long to spoil when a row like it exists (a salad has 12 h)
  dayLengthSec: 1440, // DAY_PARAMS.dayLengthSec: 1 s of par = 1 game minute (a par is REAL seconds: run 5c fix 4 read it as game seconds)
  preJobFuelFrac: 0.4, // run 5a fix 3: likewise the pump: between jobs, below this share (a job in hand refuels only at jobFuelFrac)
  boardEnergyH: 7,  // lane H6 fix 4: between jobs, sleep at or under this BEFORE a board is read (two rounds of boards were read, then slept on)
  typicalParS: 300, // ...and a nap by day is long enough for a job of this par (parGameH: 5 h)
  jobFuelFrac: 0.06, // run 5a fix 3: mid-job the pump is the last resort (a dry tank strands the run)
  jobEnergyFit: 1.3, // run 5a fix 6: a job's par in hours x this must fit in the energy left (less jobEnergyH), else sleep first
  jobLateH: 21,     // run 5a fix 6: ...and its start + that must end before this hour (a 7 h job at 6:46 pm drove into the night)
  wakeEnergyH: 13,  // run 5a fix 5: a sleep buys energy up to this, not to full (3 h left slept 13 h, every sleep 12 to 14 h); above duskEnergyH so dusk does not send it back to bed
  jobEnergyH: 1,    // likewise sleep: only at the last step with a job in hand (tiredAtH is 2, empty is 0)
  duskFromH: 19,    // FEAT-400: no job, evening (19:00 to 05:00) and energy at or under duskEnergyH: sleep like a person, until morning
  duskEnergyH: 12,
  serviceOil: 0.5,  // FEAT-400: once, with no job in hand, an oil level under this (1 = new) is taken to the auto shop's Service & parts. Run 12-20T23-16-57 fix 5: the game's own "the oil is dirty" alert (src/alerts.js wearLevel, ≤ 50 %); 80 % was a level no player acts on
  shelfMs: 1500,    // FEAT-400: on a shelf (the row open) this long before the buy, so a frame (one per 15 s) and the eye can hold it
  fullEnergyH: 16,  // DAY_PARAMS.fullEnergyH: a full tank of energy (run 4 fix 12)
  dinnerBelowH: 3,  // run 4 fix 15: the dinner invitation is accepted only with under this many hours of food left
  wakeH: 6,         // the morning a dusk sleep runs to
  stockH: 15,       // run 2 fix 6: hours of food kept aboard, topped up in one stop between jobs (lane H5: was 24 on top of what was there: ten loaves in half an hour)
  poiReachM: 60,    // run 5i fix 1: a camp site nearer than this to a POI's park spot hides the tent icon (the poi prompt answers first)
  bedM: 2000,       // run 5c fix 5 (was 250, run 2 fix 4): a job's drop nearer than this is delivered before sleeping (13 h asleep 1.1 km from the drop lost the rank)
  benchAfter: 2,    // run 3 fix 8: this many failures of one chore in a row bench it...
  benchedMs: 600000, // ...for this long (10 min), then it is tried again
  wearAt: { oil: 0.5, airFilter: 0.5, tireFL: 0.4, tireFR: 0.4, tireRL: 0.4, tireRR: 0.4 },   // run 5b fix 4: the machine-word wear alerts' levels (src/alerts.js wearLevel / tireWornLevel): at or under it the part has a toast
  wearCoolMs: 600000, // ...a part's fix is tried once per this (success or not): no repeat loop on a part the shop could not mend
  forceSleepH: 0.3, // ...unless the energy is this low: then the job waits
}

/** Run 5b fix 4: the worn parts to mend now. cond: { id: 0..1 }, tried: { id: wall ms the part may be tried again } (a part tried lately is left). */
export const wornParts = (cond, tried = {}, now = 0, th = NEED) => Object.keys(th.wearAt).filter(id => cond[id] != null && cond[id] <= th.wearAt[id] && !((tried[id] ?? 0) > now))

/** What one corner needs of the shop: a flat with tread left is patched (the cheapest cure), a dead tire replaced, a failed wheel too. */
export const flatFix = (flat, tireCond, collapsed) => [...(collapsed ? ['wheel'] : []), ...(tireCond <= 0 ? ['tire'] : flat ? ['patch'] : [])]
/** ...and about what the four corners cost (0 = nothing flat). corners: [flatFix(…) × 4]. */
export const flatCost = (corners, th = NEED) => corners.flat().reduce((k, w) => k + th[w + '$'], 0)
/** A flat is taken to the shop between jobs, once the wallet covers it; till then the truck limps on it, as a player can (a flat still drives). */
// Lane H4: with a job in hand too once the tire itself is gone (0 %): from there every metre eats the wheel.
export const flatDue = s => (!s.job || !!s.deadTire) && s.flat$ > 0 && s.money >= s.flat$

/** Hours in the Recovery card's words ("4h 13m on the hook") → 4.22. */
export const cardHours = text => (+(/(\d+)\s*h/.exec(text ?? '')?.[1] ?? 0)) + (+(/(\d+)\s*m/.exec(text ?? '')?.[1] ?? 0)) / 60
/** Does the tire service leave the job its deadline? dropM: metres still to drive, at a slow 10 m/s on roads a third longer than the crow's line. */
export const serviceFits = ({ clockH, waitH, dueH, dropM }, th = NEED) => dueH == null || clockH + waitH + parGameH((dropM ?? 0) * 1.3 / 10, th) <= dueH

/** Hour of the day, 0 to 24, from the run clock's hours. */
const hourOf = clockH => ((clockH % 24) + 24) % 24
const isDusk = (clockH, th) => clockH != null && (hourOf(clockH) >= th.duskFromH || hourOf(clockH) < 5)
/** How many hours to sleep: to the morning when it is evening or night, else the truck's old 8 h. Whole hours, 1..14 (the slider's range). */
export function sleepHours (clockH, th = NEED, energyH = null, rate = 1) {
  // Run 5g: from 16:50 too (8 h from 16:50 woke at 00:50, not dawn; lane H6: from 15:00, whose 14 h, the slider's most, end at 5 am). Run 5d fix 3: a sleep that starts from 17:00 runs to the morning too (8 h from 18:59 woke at 2:59 am: nine minutes with no job, in the dark)
  const morning = (hourOf(clockH) >= 15 || hourOf(clockH) < 5) ? Math.ceil((th.wakeH - hourOf(clockH) + 24) % 24) : 8
  // Run 4 fix 12: also the hours the energy needs to be FULL (a truck night at rate 1 slept 8 h from 3 h left and was due again at dusk, 11:10 pm)
  const full = energyH == null ? 0 : Math.ceil(Math.max(0, th.wakeEnergyH - energyH) / rate)
  return Math.max(1, Math.min(14, Math.max(morning, full)))
}

/** Run 5d fix 3: hours until the first daylight hour (05:00, as jobFits reads it) when it is dark now (before 05:00 or from jobLateH), else 0. */
export const untilDawnH = (clockH, th = NEED) => { const h = hourOf(clockH); return h < 5 || h >= th.jobLateH ? (5 - h + 24) % 24 : 0 }
/** Run 5d fix 4: the camp hunt is on with the tent row showing and no camp card open: Z turns it off (Z does nothing while the row is hidden). */
export const strayHunt = ({ row, on, panel }) => !!row && !!on && !panel
/** Run 5d fix 1: a row already open (its slot) is stowed from again, never clicked: a second click shuts it and the loop stopped after one loaf. */
export const rowNeedsOpen = (openSlot, slot) => openSlot == null || openSlot !== slot
/** Run 5d fix 2: the shop rows ({ price, text }) that could mend a worn part, cheapest first, within the budget. The caller opens each until one has a fit button. */
export const wearRows = (rows, id, budget) => rows.filter(r => (id === 'airFilter' ? /filter/i : /^wheel/.test(id) ? /wheel/i : /tire/i).test(r.text) && r.price <= budget).sort((a, b) => a.price - b.price)
/** 12-22 fix 9: the shelf rows ({ id, price }) that are an upgrade (a sport part; never one odd tire or wheel) the wallet can take, the dearest first. PARTS: data/parts.js. Lane H5: a power part before the others (the one a player feels). */
const POWER = ['intake', 'cams', 'exhaust', 'induction', 'chip', 'flywheel']
export const upgradeRows = (rows, PARTS, money, th = NEED) => rows.filter(r => { const p = PARTS[r.id]; return p && !p.stock && p.family === 'sport' && !['tire', 'wheel'].includes(p.slot) && r.price <= money - th.upgradeKeep$ }).sort((a, b) => POWER.includes(PARTS[b.id].slot) - POWER.includes(PARTS[a.id].slot) || b.price - a.price)
/** Run 5d fix 2: a visit worked when any part it came for is no longer worn (not when the COUNT fell: two other tires stayed worn and a real fit read FAILED). */
export const mended = (ids, left) => ids.some(i => !left.includes(i))

/**
 * The one need to answer now, or null. Order: fuel (a dry tank strands the run), then food (hunger drains energy faster), then sleep,
 * then (once per run) the worn part's service.
 * @param s { fuelFrac, fedLeftH, energyH, money, hasFood, job?: a job is in hand, clockH?: the run clock's hours, oil?: 0..1, serviced?: done once }
 * @returns {'fuel'|'eat'|'sleep'|'service'|null}
 * @returns {'fuel'|'eat'|'sleep'|null}
 */
export const sleepWaits = (s, th = NEED) => !!s.job && s.energyH > th.forceSleepH &&
  ((s.dropM != null && s.dropM < th.bedM) || (s.dueH != null && s.clockH != null && s.dueH < s.clockH + sleepHours(s.clockH, th)))   // a job in hand: not while the drop is nearer than the bed, nor when it falls due before the wake
export function needPlan (s, th = NEED) {
  const on = k => !s.benched?.includes(k)   // run 3 fix 8: a chore that failed twice in a row sits out (benchedMs), so jobs and the other needs go through
  const pre = !s.job && s.jobs   // between jobs, in jobs mode: top up now so no job needs a stop
  if (s.fuelFrac < (s.job ? th.jobFuelFrac : pre ? th.preJobFuelFrac : th.fuelFrac) && s.money >= th.minFuel$ && on('fuel')) return 'fuel'
  if (s.fedLeftH < (s.job ? th.jobFedLeftH : pre ? th.preJobFedH : th.fedLeftH) && (s.hasFood || (!s.job && s.money >= th.minMeal$)) && on('eat')) return 'eat'   // 12-22 fix 2: with a job in hand only from the bag, where the truck stands: no stop, no shop seat
  if (flatDue(s) && on('service')) return 'service'
  if (sleepWaits(s, th)) return null   // (the rules below, but the meal and fuel, need no job)
  if (s.energyH <= (s.job ? th.jobEnergyH : th.energyH) && on('sleep')) return 'sleep'
  if (pre && s.energyH <= th.boardEnergyH && on('sleep')) return 'sleep'
  if (!s.job && s.sleepFirst && s.energyH < th.fullEnergyH - 1 && on('sleep')) return 'sleep'   // run 5a fix 6: a job did not fit the energy left
  if (!s.job && s.energyH <= th.duskEnergyH && isDusk(s.clockH, th) && on('sleep')) return 'sleep'
  if (!s.job && s.wear?.length && s.money >= th.minWear$ && on('service')) return 'service'   // run 5b fix 4: a wear toast is answered at the auto shop BETWEEN jobs, never mid-job
  if (!s.job && s.upgrade && s.money >= th.upgrade$ && on('service')) return 'service'   // 12-22 fix 9
  if (!s.job && on('service') && (s.look || (!s.serviced && s.oil != null && s.oil < th.serviceOil && s.money >= th.minService$))) return 'service'   // look (run 2 fix 20, run 3 fix 16): the shop's Power mods tab is opened once, whatever the money; 12-22 fix 1: between jobs, no seat with cargo aboard for it
  return null
}

/** Run 5a fix 6: does a job of `parS` seconds fit the energy and the light left? A job in hand is not stopped for sleep, so it is not taken short of either. */
/** A par (real seconds) as game hours. */
export const parGameH = (parS, th = NEED) => (parS ?? 0) * 24 / th.dayLengthSec
/** Run 5a fix 6, run 5c fixes 3 and 4: does a job of `parS` real seconds fit the energy, the light and the food left? A job in hand is not stopped for sleep or a meal, so it
 *  is not taken short of any. The par is in game hours (402 s = 6.7 h, which run 5c read as 0.11 h). foodH: hours of food aboard (the hold + the bag), when known. */
export const jobFits = (...a) => jobMiss(...a) === null
/** Lane H5: ...and what it does not fit: 'energy' | 'light' | 'food', or null (it fits). The board's "left" line says it. */
export const jobMiss = (parS, energyH, clockH, th = NEED, foodH = null) => {
  const par = parGameH(parS, th)
  return par * th.jobEnergyFit > energyH - th.jobEnergyH ? 'energy' : clockH != null && !(hourOf(clockH) >= 5 && hourOf(clockH) + par <= th.jobLateH) ? 'light' : foodH != null && par > foodH ? 'food' : null
}
/** Lane H5: the hours to nap so that a job of `parS` fits the energy, when it is then still done by jobLateH; null: no such nap (the night's sleep, sleepHours). rate: energy per hour asleep. */
export const napHours = (parS, energyH, clockH, rate = 1, th = NEED) => {
  if (parS == null) return null
  const par = parGameH(parS, th), h = Math.max(2, Math.ceil((par * th.jobEnergyFit + th.jobEnergyH - energyH) / rate))
  return h <= 8 && hourOf(clockH) >= 5 && hourOf(clockH) + h + par <= th.jobLateH ? h : null
}
/** ...and whether the miss is the energy's (sleep first) rather than the light's (that job is left for another). */
export const jobMissIsEnergy = (parS, energyH, th = NEED) => parGameH(parS, th) * th.jobEnergyFit > energyH - th.jobEnergyH

/** Run 5i fix 1: true when the point is farther than `m` from every POI. */
export const clearOfPois = (p, pois, m) => pois.every(q => Math.hypot(q.x - p.x, q.z - p.z) > m)

/** Run 5c fix 6: eat what spoils soonest first (spoilH null = never), then the bigger meal. */
export const eatOrder = (a, b) => (a.spoil ?? Infinity) - (b.spoil ?? Infinity) || b.sat - a.sat

/** Run 4 fix 15: the result card's button. "stay for dinner (30 min, -$x)" is taken only when the next meal is near (fed under dinnerBelowH hours left);
 *  fed, it is declined (drive on). → 'accept' | 'decline' */
export const dinnerChoice = (acceptText, fedLeftH, th = NEED) => /^stay for dinner/i.test(acceptText ?? '') && fedLeftH >= th.dinnerBelowH ? 'decline' : 'accept'

/** Run 5h: the hours of food aboard. An inventory row is a STACK ({ n }): summing one satiety per row read five loaves as one, so the
 *  stock never reached the restock line (43 loaves bought, 8 eaten, $47 on bread, money $15 → $6.41). */
export const foodAboardH = rows => rows.reduce((k, f) => k + (f.sat ?? 0) * Math.max(1, f.n ?? 1), 0)

/**
 * Run 3 fix 1: which food row buyFood clicks. The pick used to sit inside a `//` comment (a swallowed `.sort(...)[0]`), so it lives
 * here, in pure code with a self-check. rows: [{ it: { satiety }, price }]; the best satiety per dollar that the budget allows.
 */
export const pickFoodRow = (rows, budget, minFreshH = 0) => { const ok = rows.filter(x => x.price <= budget), fresh = ok.filter(x => (x.it.freshH ?? Infinity) >= minFreshH); return (fresh.length ? fresh : ok).sort((a, b) => b.it.satiety / b.price - a.it.satiety / a.price)[0] }

/** Why a need is due but unanswerable (it shows in the summary as `broke`), or null. */
export function needBlocked (s, th = NEED) {
  if (s.fuelFrac < th.fuelFrac && s.money < th.minFuel$) return 'fuel'
  if (s.fedLeftH < th.fedLeftH && !s.hasFood && s.money < th.minMeal$) return 'eat'
  return null
}

/**
 * Press until it took: `press()` (a no-op when `ok()` already holds), then poll `ok` for gapMs, up to `tries` presses. For keys that
 * answer only some of the time (Tab behind a card, a 10 Hz poll): one press and a long wait cannot tell "refused" from "not yet".
 */
export async function pressUntil (press, ok, { tries = 5, gapMs = 800 } = {}, wait = ms => new Promise(r => setTimeout(r, ms))) {
  for (let i = 0; i < tries; i++) {
    if (ok()) return true
    press()
    for (let t = 0; t < gapMs && !ok(); t += 100) await wait(100)
  }
  return ok()
}

/**
 * The needs recorder. Feed it the page's 10 s rows, the run log's lines, and each chore's outcome; summary() reads it back.
 * @param o.emit (event) => void — { t, rec: 'need', kind, … } for each chore and each purchase
 */
export function createNeedsRec ({ emit = () => {} } = {}) {
  const rows = []   // { t, money, gal, tank, fedLeftH, energyH, clockH }
  const n = { fuel: { n: 0, gal: 0, $: 0 }, eat: { n: 0, byItem: {} }, sleep: { n: 0, h: 0, gained: 0 }, purchase: { n: 0, $: 0, earn: 0 }, drink: 0, camp: 0 }
  const chores = {}   // kind → { ok, fail, why: { reason: count } }
  const blocked = {}
  const buys = []   // { t, net }: every purchase, so money.start can add back what was spent before the first sample
  let hungryH = 0, minFuel = Infinity, minEnergy = Infinity, minMoney = Infinity, minFed = Infinity
  function sample (r) {
    const p = rows.at(-1)
    if (p && r.fedLeftH < 0) hungryH += Math.max(0, Math.min(r.clockH - p.clockH, 2))   // game hours; a sleep's skip is capped (the hold does not run asleep)
    rows.push(r)
    minFuel = Math.min(minFuel, r.gal); minEnergy = Math.min(minEnergy, r.energyH); minMoney = Math.min(minMoney, r.money); minFed = Math.min(minFed, r.fedLeftH)
  }
  /** One run-log line (the game's own record of what happened). */
  function logLine (e) {
    const x = { t: e.real, rec: 'need', capture: false }
    if (e.e === 'fuel' && e.act !== 'pourCan') { n.fuel.n++; n.fuel.gal += e.gal; n.fuel.$ += e.sale; emit({ ...x, kind: 'refuel', gal: e.gal, sale: e.sale, pricePerGal: e.pricePerGal }) }
    else if (e.e === 'eat') { n.eat.n++; emit({ ...x, kind: 'ate', satietyH: e.satietyH, fedLeftH0: e.fedLeftH0, hungry: e.hungry }) }
    else if (e.e === 'item' && e.act === 'use') n.eat.byItem[e.id] = (n.eat.byItem[e.id] ?? 0) + 1   // every use, food or not: the table reads it with `ate`
    else if (e.e === 'sleep') { n.sleep.n++; n.sleep.h += e.hours; n.sleep.gained += e.energyH1 - e.energyH0; emit({ ...x, kind: 'slept', hours: e.hours, vibe: e.vibe, energyH0: e.energyH0, energyH1: e.energyH1 }) }
    else if (e.e === 'purchase') { n.purchase.n++; n.purchase.$ += e.spend ?? 0; n.purchase.earn += e.earn ?? 0; buys.push({ t: e.real, net: (e.spend ?? 0) - (e.earn ?? 0) }); emit({ ...x, kind: 'purchase', spend: e.spend ?? 0, earn: e.earn ?? 0, lines: (e.lines ?? []).map(l => l.label ?? l.m) }) }
    else if (e.e === 'drink') n.drink++
    else if (e.e === 'camp' && e.act === 'make') n.camp++
  }
  /** A chore's outcome from the page: { t, kind, ok, why?, ms } — kind fuel | eat | sleep. */
  function chore (c) {
    const k = chores[c.kind] ??= { ok: 0, fail: 0, why: {} }
    if (c.ok) k.ok++; else { k.fail++; k.why[c.why] = (k.why[c.why] ?? 0) + 1 }
    emit({ t: c.t, rec: 'need', kind: `${c.kind}${c.ok ? '' : 'Failed'}`, why: c.why, ms: c.ms, ...(c.ui ? { ui: c.ui } : {}), capture: false })
  }
  const noteBlocked = k => { blocked[k] = (blocked[k] ?? 0) + 1 }
  function summary () {
    const f = rows[0], l = rows.at(-1), r2 = x => Math.round(x * 100) / 100
    return { samples: rows.length, hungryH: r2(hungryH), minFuelGal: r2(minFuel), minEnergyH: r2(minEnergy), minFedLeftH: r2(minFed), money: { start: f ? r2(f.money + buys.filter(b => b.t <= f.t).reduce((a, b) => a + b.net, 0)) : null,   // run 5g fix 22: the wallet at the run's start, not after the first purchase
      end: l?.money ?? null, min: r2(minMoney) },
      refuels: { n: n.fuel.n, gal: r2(n.fuel.gal), $: r2(n.fuel.$) }, meals: { n: n.eat.n, uses: n.eat.byItem }, sleeps: { n: n.sleep.n, hours: n.sleep.h, energyGainedH: r2(n.sleep.gained) },
      purchases: { n: n.purchase.n, spend: r2(n.purchase.$), earn: r2(n.purchase.earn) }, drinks: n.drink, camps: n.camp, chores, blockedPolls: blocked }
  }
  return { sample, logLine, chore, noteBlocked, summary, rows }
}

// ── self-check ──────────────────────────────────────────────────────────────────────────────────────────────────────────
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('autoplay-needs.mjs') && import.meta.url.endsWith('autoplay-needs.mjs')) {
  const base = { fuelFrac: 0.8, fedLeftH: 5, energyH: 10, money: 20, hasFood: false }
  const plan = o => needPlan({ ...base, ...o })
  const ev = [], R = createNeedsRec({ emit: e => ev.push(e) })
  for (let i = 0; i < 10; i++) R.sample({ t: i * 10000, money: 20 - i, gal: 16 - i, tank: 16.5, fedLeftH: 2 - i * 0.5, energyH: 12 - i, clockH: 7 + i * 0.5 })   // fedLeftH crosses 0 at i=4: 5 hungry steps of 0.5 h
  R.logLine({ e: 'fuel', gal: 10, sale: 30, pricePerGal: 3, real: 1 }); R.logLine({ e: 'fuel', act: 'pourCan', gal: 2 })   // a can pour is not a refuel
  R.logLine({ e: 'eat', satietyH: 8, fedLeftH0: -1, hungry: true, real: 2 }); R.logLine({ e: 'item', act: 'use', id: 'burger' })
  R.logLine({ e: 'sleep', hours: 8, vibe: 'truck', energyH0: 2, energyH1: 14, real: 3 }); R.logLine({ e: 'purchase', spend: 5.5, earn: 0, lines: [{ label: 'Burger' }], real: 4 }); R.logLine({ e: 'purchase', spend: 1.5, earn: 0, lines: [], real: -5 })   // a buy before the first sample (t 0): the start adds it back
  R.chore({ t: 5, kind: 'eat', ok: true, ms: 9000 }); R.chore({ t: 6, kind: 'fuel', ok: false, why: 'no pump', ms: 100, ui: { cards: ['pump'] } }); R.noteBlocked('eat')
  const s = R.summary()
  const ok = plan({}) === null && plan({ fuelFrac: 0.2 }) === 'fuel' && plan({ fuelFrac: 0.2, money: 1 }) === null && needBlocked({ ...base, fuelFrac: 0.2, money: 1 }) === 'fuel' &&
    plan({ fedLeftH: 0.5 }) === 'eat' && plan({ fedLeftH: 0.5, money: 0, hasFood: true }) === 'eat' && plan({ fedLeftH: 0.5, money: 0 }) === null &&
    needBlocked({ ...base, fedLeftH: 0.5, money: 0 }) === 'eat' && plan({ energyH: 3 }) === 'sleep' && plan({ energyH: 3.1 }) === null &&
    plan({ fuelFrac: 0.1, fedLeftH: 0, energyH: 0 }) === 'fuel' && plan({ fedLeftH: 0, energyH: 0 }) === 'eat' &&
    plan({ jobs: true, energyH: 6.9 }) === 'sleep' && plan({ jobs: true, energyH: 7.1 }) === null && plan({ jobs: true, job: true, energyH: 6.9 }) === null && plan({ energyH: 6.9 }) === null &&   // lane H6 fix 4: slept before the board is read...
    napHours(NEED.typicalParS, 6.9, 10) === 2 && napHours(NEED.typicalParS, 3, 10) === 5 && napHours(NEED.typicalParS, 6.9, 15) === null && sleepHours(15.2) === 14 &&   // ...a nap that is enough for a job by day, the night from 3 pm
    s.samples === 10 && s.hungryH === 2.5 && s.minFuelGal === 7 && s.minEnergyH === 3 && s.money.end === 11 && s.money.start === 21.5 && s.refuels.n === 1 && s.refuels.gal === 10 && s.refuels.$ === 30 &&
    s.meals.n === 1 && s.meals.uses.burger === 1 && s.sleeps.hours === 8 && s.sleeps.energyGainedH === 12 && s.purchases.spend === 7 &&
    s.chores.eat.ok === 1 && s.chores.fuel.why['no pump'] === 1 && s.blockedPolls.eat === 1 &&
    ['refuel', 'ate', 'slept', 'purchase', 'eat', 'fuelFailed'].every(k => ev.some(e => e.kind === k)) && ev.length === 7
  // run 5b fix 4: a worn part sends the truck to the shop between jobs only, with money, benched or tried-lately parts left alone
  const cond = { oil: 0.9, airFilter: 0.45, tireFL: 0.5, tireRR: 0.3 }, w1 = wornParts(cond, {}, 0), w2 = wornParts(cond, { airFilter: 600000 }, 1000)
  const okWear = w1.join() === 'airFilter,tireRR' && w2.join() === 'tireRR' && wornParts(cond, { airFilter: 500, tireRR: 500 }, 1000).join() === 'airFilter,tireRR' &&
    plan({ wear: w1 }) === 'service' && plan({ wear: w1, job: true }) === null && plan({ wear: w1, money: 5 }) === null && plan({ wear: [] }) === null && plan({ wear: w1, benched: ['service'] }) === null && plan({ wear: w1, energyH: 2 }) === 'sleep'
  // a flat: patched between jobs when the wallet has it; short of it or with a job in hand the truck limps on (no shop, no tow)
  const okFlat = flatFix(true, 0.5, false).join() === 'patch' && flatFix(true, 0, false).join() === 'tire' && flatFix(true, 0, true).join() === 'wheel,tire' && !flatFix(false, 0.3, false).length &&
    flatCost([['patch'], [], ['wheel', 'tire'], []]) === 35 && plan({ flat$: 5, money: 12.43 }) === 'service' && plan({ flat$: 5, money: 3.4 }) === null && plan({ flat$: 5, job: true }) === null && plan({ flat$: 10, job: true, deadTire: true }) === 'service' && plan({ flat$: 30, job: true, deadTire: true }) === null && plan({ flat$: 0 }) === null && plan({ flat$: 5, benched: ['service'] }) === null
  const okService = Math.abs(cardHours('4h 13m to come out and fit it') - 4.217) < 0.01 && Math.abs(cardHours('4 h 13 m') - 4.217) < 0.01 && cardHours('45m') === 0.75 &&
    serviceFits({ clockH: 11.63, waitH: 4.22, dueH: 16.84, dropM: 300 }) && !serviceFits({ clockH: 11.63, waitH: 4.22, dueH: 15.5, dropM: 300 }) && !serviceFits({ clockH: 11.63, waitH: 4.22, dueH: 16.84, dropM: 5000 })   // the 12-22 job: it fitted
  if (!okService) console.log('FAIL\n  the tire service')
  if (!okFlat) console.log('FAIL\n  the flat')
  // 12-22 fixes 2, 3, 9: with a job in hand no shop seat for a meal and no pump above 6 %; before one, the pump at 40 %; one upgrade between jobs with the wallet for it
  const PT = { a: { family: 'sport', slot: 'exhaust' }, b: { family: 'sport', slot: 'brakesFront' }, t: { family: 'sport', slot: 'tire' }, s: { family: 'oem', slot: 'exhaust', stock: true } }
  const ok1222 = plan({ job: true, fedLeftH: 0.5 }) === null && plan({ job: true, fedLeftH: 0.5, hasFood: true }) === 'eat' && plan({ jobs: true, fuelFrac: 0.35 }) === 'fuel' && plan({ jobs: true, job: true, fuelFrac: 0.1 }) === null &&
    plan({ upgrade: true, money: 69 }) === 'service' && plan({ upgrade: true, money: 29 }) === null && plan({ upgrade: true, money: 31.56 }) === 'service' && plan({ upgrade: true, money: 69, job: true }) === null && plan({ upgrade: false, money: 69 }) === null && plan({ wear: ['tireRR'], money: 12 }) === 'service' &&
    upgradeRows([{ id: 'b', price: 18 }, { id: 'a', price: 9 }, { id: 'a', price: 15 }, { id: 't', price: 15 }, { id: 's', price: 1 }, { id: 'a', price: 60 }, { id: 'x', price: 2 }], PT, 69).map(r => r.price).join() === '15,9,18' && upgradeRows([{ id: 'a', price: 9 }, { id: 'a', price: 12 }], PT, 31.56).map(r => r.price).join() === '9'
  if (!ok1222) console.log('FAIL\n  12-22 fixes 2, 3, 9')
  // pressUntil: a key that only lands on the 3rd press (a poll behind it), one that never lands, one already satisfied
  let presses = 0, up = false
  const fast = () => Promise.resolve()
  const a = await pressUntil(() => { if (++presses === 3) up = true }, () => up, { tries: 5, gapMs: 100 }, fast)
  const b = presses === 3
  let p2 = 0; const c = await pressUntil(() => { p2++ }, () => false, { tries: 4, gapMs: 100 }, fast)
  let p3 = 0; const d = await pressUntil(() => { p3++ }, () => true, {}, fast)
  // FEAT-400 fixes 1 and 6: a job in hand waits (meal and sleep only at the last step); dusk with no job sleeps to the morning
  const jb = o => plan({ job: true, hasFood: true, ...o })
  const ok3 = jb({ fedLeftH: 2.5 }) === null && jb({ fedLeftH: 1.9 }) === 'eat' && jb({ fedLeftH: -0.1 }) === 'eat' && jb({ energyH: 2.5 }) === null && jb({ energyH: 1 }) === 'sleep' &&
    jb({ fuelFrac: 0.1 }) === null && jb({ fuelFrac: 0.05 }) === 'fuel' && jb({ clockH: 21, energyH: 8 }) === null &&
    plan({ clockH: 21, energyH: 8 }) === 'sleep' && plan({ clockH: 21, energyH: 14 }) === null && plan({ clockH: 12, energyH: 8 }) === null &&
    plan({ clockH: 24 * 3 + 3, energyH: 8 }) === 'sleep' &&
    sleepHours(20) === 10 && sleepHours(24 + 22.5) === 8 && sleepHours(2) === 4 && sleepHours(13) === 8 && sleepHours(19) === 11
  // run 4 fix 12: the 2:50 pm truck sleep from 3 h left. The old 8 h woke at 10:50 pm with 11 h, which dusk sent to bed again; the hours-needed sleep wakes full
  const h12 = sleepHours(14.83, NEED, 3, 1), wake = 14.83 + h12, eAfter = Math.min(16, 3 + h12 * 1)
  const old = plan({ clockH: 14.83 + 8, energyH: 3 + 8 }), fix = plan({ clockH: wake, energyH: eAfter })
  const ok12 = h12 === 10 && old === 'sleep' && fix === null && sleepHours(14.83, NEED, 3, 2) === 8 && sleepHours(14.83) === 8 && sleepHours(16.83) + 16.83 >= 24 + 6 && sleepHours(16.83) <= 14 && sleepHours(2, NEED, 16) === 4
  // run 5a fixes 2, 3, 5, 6: eat and fuel BETWEEN jobs; a job's fit; a sleep that stops at 13 h, not full
  const pj = o => plan({ jobs: true, ...o }), Jq = (par, e, c) => jobFits(par, e, c)
  const okPre = pj({ fedLeftH: 1.9 }) === 'eat' && pj({ fedLeftH: 2.1 }) === null && pj({ fedLeftH: 3 }) === null && plan({ fedLeftH: 1.9 }) === 'eat'   // run 5g fix 11: peckish, never earlier && pj({ fedLeftH: 9, fuelFrac: 0.35 }) === 'fuel' && pj({ fedLeftH: 9, fuelFrac: 0.45 }) === null &&
    plan({ fedLeftH: 3.5 }) === null && jb({ jobs: true, fedLeftH: 0.5, fuelFrac: 0.3 }) === null   // the old thresholds without jobs mode; never mid-job until out
  const okFit = Jq(60, 6, 9) && !Jq(420, 6, 9) && !Jq(60, 6, 20.5) && !Jq(60, 6, 2) && Jq(60, 6, 5) && !Jq(60, 1.5, 9) &&
    jobMissIsEnergy(420, 6) && !jobMissIsEnergy(60, 6) && !jobMissIsEnergy(300, 20) &&
    // run 5c fix 4: the table (par 402 s = 6.7 h) at 16:15 with 5.9 h of energy and 4 h of light is refused (it was taken: par read as 0.11 h); in time and energy it is not; fix 3: nor with 5 h of food
    !jobFits(402, 5.9, 16.25) && parGameH(402) > 6.6 && parGameH(402) < 6.8 && jobFits(402, 12, 8) && !jobFits(402, 12, 8, NEED, 5) && jobFits(402, 12, 8, NEED, 8)   // 4:10 pm + 5 h = past the light but not an energy miss
  // lane H5: why a job does not fit; the nap that makes it fit: 1 pm with 5.6 h for a 402 s job (6.7 h) naps, at 5:15 pm it does not (the night), a 3 h job at 4 h left naps 2 h at a camp's double rate
  const okNap = jobMiss(420, 6, 9) === 'energy' && jobMiss(60, 6, 20.5) === 'light' && jobMiss(402, 12, 8, NEED, 5) === 'food' && jobMiss(60, 6, 9) === null &&
    napHours(402, 5.6, 9, 1) === 5 && jobFits(402, 5.6 + 5, 14) && napHours(402, 5.6, 17.25, 2) === null && napHours(180, 4, 12, 2) === 2 && napHours(null, 5, 12) === null && napHours(402, 5.6, 2) === null
  const okFirst = okNap && plan({ sleepFirst: true, energyH: 8, clockH: 13 }) === 'sleep' && plan({ sleepFirst: true, energyH: 16, clockH: 7 }) === null && jb({ sleepFirst: true, energyH: 8 }) === null &&
    sleepHours(13, NEED, 5) === 8 && sleepHours(13, NEED, 1) === 12 && sleepHours(20, NEED, 6) === 10 && sleepHours(10, NEED, 12.5) === 8   // never the 12 to 14 h of run 5a for a 3 h sleeper
  // run 4 fix 15: fed (4.5 h left, both stays in run 4) declines; hungry stays; any other card's button is accepted
  const okDinner = dinnerChoice('stay for dinner (30 min, −$3.00)', 4.5) === 'decline' && dinnerChoice('stay for dinner (30 min, −$3.00)', 1) === 'accept' && dinnerChoice('continue', 8) === 'accept' && dinnerChoice(undefined, 8) === 'accept'
  const near = o => jb({ energyH: 0.8, clockH: 14, ...o })   // run 2 fix 4
  const ok5 = near({}) === 'sleep' && near({ dropM: 120 }) === null && near({ dropM: 1900 }) === null && near({ dropM: 2100 }) === 'sleep' && near({ dueH: 16 }) === null && near({ dueH: 40 }) === 'sleep' &&
    near({ dropM: 120, energyH: 0.2 }) === 'sleep' && plan({ energyH: 2, dropM: 100, dueH: 15, clockH: 14 }) === 'sleep'
  const ok6 = plan({ look: true }) === 'service' && jb({ look: true }) === null && plan({ look: true, money: 5 }) === 'service'
  const ok4 = ok6 && plan({ oil: 0.4 }) === 'service' && plan({ oil: 0.76 }) === null && plan({ oil: 0.4, serviced: true }) === null && jb({ oil: 0.4 }) === null &&
    plan({ oil: 0.4, money: 5 }) === null && plan({ oil: 0.4, energyH: 2 }) === 'sleep'
  // fix 9: a slot click toggles: selected already + button hidden (a click would deselect) ends with the button up after the retry
  let sel = true, shown9 = false; const click9 = () => { sel = !sel; shown9 = sel }
  const t9 = await pressUntil(click9, () => shown9, { tries: 3, gapMs: 100 }, fast) && sel
  // run 3 fix 1: the food row pick; fix 8: a benched chore sits out and the next need answers
  const pk = pickFoodRow([{ it: { satiety: 8 }, price: 8 }, { it: { satiety: 8 }, price: 4 }, { it: { satiety: 24 }, price: 40 }], 10)
  const okPk = pk?.price === 4 && pickFoodRow([{ it: { satiety: 8 }, price: 8 }], 3) === undefined
  // run 5c fix 6: a salad (12 h) is passed over for a loaf (72 h) of poorer value; no fresh row: the salad is still bought; spoiling first is eaten first
  const fr = [{ it: { satiety: 4, freshH: 12 }, price: 1 }, { it: { satiety: 5, freshH: 72 }, price: 3 }]
  const okFresh = pickFoodRow(fr, 10, 16).it.freshH === 72 && pickFoodRow(fr.slice(0, 1), 10, 16).it.freshH === 12 && pickFoodRow(fr, 10).it.freshH === 12 &&
    [{ id: 'a', sat: 8, spoil: 70 }, { id: 'b', sat: 4, spoil: 7 }, { id: 'c', sat: 5 }].sort(eatOrder).map(f => f.id).join('') === 'bac'
  const okBench = plan({ fedLeftH: 0.5, benched: ['eat'] }) === null && plan({ fedLeftH: 0.5, energyH: 2, benched: ['eat'] }) === 'sleep' && plan({ fedLeftH: 0.5, benched: ['fuel'] }) === 'eat'
  // run 5d fixes 1 to 3, each against its own failure mode
  const wr = wearRows([{ text: 'Mounted tire', price: 3 }, { text: 'Load-range E tire 66%', price: 10.7 }, { text: 'Standard tire 100%', price: 7.2 }, { text: 'Air filter', price: 5 }, { text: 'Tire pricey', price: 90 }], 'tireRL', 40)
  const ok5d = rowNeedsOpen('7', '7') === false && rowNeedsOpen('7', '8') && rowNeedsOpen(null, '7') &&   // fix 1: the open row is stowed from, not clicked
    mended(['tireRL'], ['tireFL', 'tireRR']) && !mended(['tireRL'], ['tireRL', 'tireRR']) && !mended(['tireRL', 'tireRR'], ['tireRL', 'tireRR']) &&   // fix 2: judged by the part, not the count
    wr.map(r => r.price).join() === '3,7.2,10.7' && wearRows([{ text: 'Air filter', price: 5 }], 'airFilter', 4).length === 0 &&
    strayHunt({ row: true, on: true, panel: false }) && !strayHunt({ row: false, on: true, panel: false }) && !strayHunt({ row: true, on: false, panel: false }) && !strayHunt({ row: true, on: true, panel: true }) &&
    sleepHours(18.98) === 12 && sleepHours(18.98) + 18.98 >= 24 + 6 && sleepHours(17.5) === 13 && sleepHours(14.83) === 8 && sleepHours(13) === 8 &&   // fix 3: from 18:59 to 6:59, never 2:59
    untilDawnH(2.98) > 2 && untilDawnH(2.98) < 2.1 && untilDawnH(22) === 7 && untilDawnH(12) === 0 && untilDawnH(5) === 0 && untilDawnH(20.9) === 0
  // lint: no `//` comment in the page strings may carry code (run 2 fix 6: `// ... wallet.sort((a, b) => ...)[0]` swallowed the pick)
  const { readFileSync } = await import('node:fs'), here = new URL('../', import.meta.url)
  const lint = ['autoplay.mjs', 'lib/playtest.mjs'].flatMap(f => readFileSync(new URL(f, here), 'utf8').split('\n').map((l, i) => [f + ':' + (i + 1), l]))
    .filter(([, l]) => /\/\/[^\n]*(\.sort\(|\)\[0\])/.test(l.replace(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`/g, '')))
  // the page scripts are template strings, so node --check never parses them: each is parsed here, its ${…} parts blanked
  { const whole = readFileSync(new URL('autoplay.mjs', here), 'utf8')
    for (const m of whole.matchAll(/^const (PAGE|PT_PAGE) = [^\n]*?String\.raw`([^`]*)`/gm)) try { new Function(m[2].replace(/\$\{[^}]*\}/g, '0')) } catch (e) { lint.push([m[1] + ' does not parse: ' + e.message]) }
    if ([...whole.matchAll(/^const (PAGE|PT_PAGE) = /gm)].length !== 2) lint.push(['PAGE / PT_PAGE not found']) }
  if (lint.length) console.log('LINT: code inside a // comment:', lint.map(x => x[0]).join(' '))
  // run 5a: the in-page fixes cannot run here, so each is pinned in the source: a revert of any one fails this
  const src = readFileSync(new URL('autoplay.mjs', here), 'utf8'), has = r => r.test(src)
  const halt = /const halt = \(\) => HL\.halt\([^\n]*\n/.exec(src)?.[0] ?? ''
  const okStack = foodAboardH([{ sat: 5, n: 5 }, { sat: 3 }]) === 28 && foodAboardH([{ sat: 5, n: 5 }]) > 12 && foodAboardH([]) === 0   // run 5h: 5 loaves = 25 h, not 5
  if (!okStack) console.log('FAIL\n  run 5h: food aboard counts each stack by its count')
  const pin = [['run 5e: pt.click dispatches a click on an element without .click() (an SVG part on the Vehicle condition screen)', has(/if \(e\.click\) e\.click\(\); else e\.dispatchEvent\(new MouseEvent\('click'/)],
    ['fix 1: every seat is drop 0 (the wrapper)', has(/window\.__teleport = \(x, z, h, d = 0, \.\.\.r\) =>/)],
    ['5g fix 10: the camp is the best vibe of the first 6 flat sites, and the made camp is framed', has(/found < 6/) && has(/if \(g\.vibe > best\) \{ best = g\.vibe; site = q \}/) && has(/frame\('the camp made', 1500\)/)],
    ['5g fix 9: each offer card framed once, every new modifier opened (a style rule) on film', has(/framedOffers\.add\(cd\.id\)/) && has(/!modSeen\.has\(x\.textContent\)/) && has(/\.jc-detail \{ display: inline-block !important/) && has(/frame\('a modifier opened: '/)],
    ['lane H6 fix 1: the fast driver by the deeds and the IMPATIENT card, the last deed first, the camp again with 6', has(/JB\.fastPick\(pick, A\.nTaken \?\? 0, FASTN, deeds\(\)\)/) && has(/JB\.forLastDeed\(cands\.filter\(fits\), deeds\(\)\)/) && has(/deeds\(\) >= 6 && !A\.campIn/) && has(/ts: sp\?\.thresholdScale \?\? 1/)],
    ['5g fixes 13, 14, 19: the toast frame waits 300 ms, a frame waits 2.5 s after a seat, a hidden-knowledge frame waits out a typing card', has(/if \(why === 'toast'\) await sleep\(300\)/) && has(/\(Date\.now\(\) - \(window\.__ptSeatAt \?\? 0\) < 2500 \|\| /) && has(/i < 8 && S && frameWaits\(S\)/)],
    ['12-20T23 fix 3: a key the screen named earlier stays named', has(/keyNamed\(label, S, seen\)/) && has(/noteSeen\(seen, S\)/)],
    ['5g fix 20: the card after an arrival is framed once the seat window has passed', has(/the first card after the arrival #/)],
    ['5h fix 6: no "screens" frame on the result card\'s first frame', has(/why === 'screens' && S\.result\) \{ prev = S; return \}/)],
    ['5h fix 1: a reseat only on a driving stall', has(/stallAction\(S\.gps, stallReseats, 4, !drivingStall\(S\)\)/)],
    ['5g fixes 2 to 5: heldFrame (handbrake) on both result cards, the tow framed twice, no restore under --playtest, the wear row looks before it opens and skips a disabled buy', has(/heldFrame\('the result card', 2000\); await resultGo\(\); await wait\(600\)/) && has(/heldFrame\('the result card', 2000\); await resultGo\(\); await wait\(500\)/) && has(/frame\('the Recovery card, before the choice'/) && has(/frame\('the tow confirm/) && has(/if \(!PT\) restore\(\)/) && has(/\[data-act=buy\]:not\(\[disabled\]\)\[data-slot=/) && has(/if \(svQ\('\[data-act=checkout\]:not\(\[disabled\]\)'\)\) return true/)],
    ['5g fix 7: every seat writes its cut onto the timeline and waits out the spawn-point toast', has(/A\.tl\.push\('cut: the drive to the '/) && has(/!\/spawn point\/i\.test\(document\.body\.innerText\)/) && has(/for \(const w of d\.tl \?\? \[\]\)/)],
    ['5g fix 8: with no job taken the truck waits parked (idle), the Driving AI does not roam', has(/const idle = PT && !A\.job && !r\.dark && !r\.more/) && has(/\(r\.dark && !A\.job\) \|\| idle/) && has(/A\.job \|\| r\.dark \|\| idle \? 0/)],
    ['5g item 0: the page reports S.picking', has(/S\.picking = !!document\.querySelector\('#dmg-screen\.picking'\)/)],
    ['5g fix 12: the first dinner is taken under --playtest', has(/!A\.dinner1\) \{ c = 'accept'/)],
    ['5g fix 6: the drive presses a key-only card once', has(/keyToPress\(S\.dlg\?\.live \? null : S\.dlg, drive\.pressed \?\?= new Set\(\)\)/)],
    ['5g fix 1: slowAI / halt pass rollingBack + the handbrake to the stop (a truck rolling backward is never footbraked)', has(/HL\.slowStop\(\{[^}]*back: rollingBack, hand: handKey/) && has(/HL\.halt\(\{[^}]*back: rollingBack/)],
    ['5c fix 1: halt brakes on the foot brake first (HL.halt: Space only under HAND_MAX), never a teleport; chore / startJob / endJob stop the AI through stopAI', /HL\.halt/.test(halt) && !/__teleport/.test(halt) && has(/const stopAI = async \(\) => \{ await slowAI\(\); AD\.setOn\(false\)/) && !has(/A\.mode = 'chore'; AD\.setOn\(false\)/) && has(/A\.slow\) \{ c\.throttle = 0; c\.brake = 1/)],
    ['5c fix 2: the job route takes its way from routeFacing, and resume seats a backward truck', has(/dir: rf\.dir/) && has(/if \(rf\.wrong\) \{ await window\.__teleport\(rf\.x, rf\.z, rf\.h\)/)],
    ['fix 7: sleep waits for the midnight card and the camp fade', has(/midnight-card[^\n]*\n[^\n]*await cu\(clear, 8000\)\n\s*document\.getElementById\('cp-sleep'\)\.click\(\)/)],
    ['fix 8: the sleep chore is a try/finally that disarms Z', has(/const chSleep = async \(\) => \{ try \{ return await chSleepIn\(\) \} finally \{[^\n]*key\('z', 'KeyZ'\)/)],
    ['fix 9: the loop guard does not backdate the stall', !has(/121000/)],
    ['5b: the drive release reads the brake live', has(/release: async \(\) => \{ if \(!await js\('!!window\.__vs\.parked'\)\) return;/)],
    ['5b: a failed reseat does not skip while reseats remain', has(/if \(stallReseats < 4\) \{ await sleep\(1500\); continue \}/)],
    ['5b: rings carry inv', has(/inv: !!e\.closest\('#inv-screen'\)/)],
    ['fix 10: the mods row is at depth 2', has(/data-d="2"\]:not\(\.on\)'\)\?\.click\(\); await wait\(500\)/)],
    ['fix 14: service seats on the road', has(/kind === 'service'\) await nearestRoad\(\)/)],
    ['fix 15: the readers\' job line carries no rank', !/delivered it: rank|\$\{j\.grade\}/.test(/const jobWords[^\n]*\n[^\n]*\n/.exec(src)?.[0] ?? 'x')],
    ['5b fix 6: the result choice is framed after its click', has(/click\(\); if \(!\/\^continue\/i\.test\(a\.textContent\)\) await frame\(/) && !has(/[^t] resultGo\(\); await wait/)],
    ['5b fix 4: a wear shop visit only through the planner', has(/service: chServiceOrWear \}/) && has(/A\.wearTried\[id\] = Date\.now\(\) \+ NP\.NEED\.wearCoolMs/)],
    ['5b fix 1: the line end seats at once', has(/'at the line\\'s end with nothing asked'/)],
    ['5b fix 2: both tutorial returns drain the disarm', has(/await drainDisarm\(\); return skipped/) && has(/await drainDisarm\(\); return 'stuck'/)],
    ['5c fixes 3 to 6: food-aware fit, fill to the job, the near-drop sleep, eat order, fresh rows', has(/NP\.NEED, foodH\)/) && has(/if \(d\.fedLeftH\(\) >= NP\.NEED\.fedLeftH\) break/) && has(/A\.job && \(needState\(\)\.dropM \?\? 1e9\) < NP\.NEED\.bedM \? 1/) && has(/\.sort\(NP\.eatOrder\)/) && has(/NP\.NEED\.minFreshH\)/)],
    ['5c fixes 10, 11: the click is repeated once, a key-only card does not stop the drive', has(/clickAgain\(S\.sig, S2\.sig, a\.i, clickSeen\)/) && has(/cardStopsDrive\(S\.dlg\?\.live \? null : S\.dlg\)/)],
    ['5i fixes 1 to 3: screens closed and POIs avoided before the camp search; a job drive is labelled; every board left says why', has(/await closeCards\(\)   \/\/ run 5i fix 1/) && has(/NP\.clearOfPois\(q\.point, pois, NP\.NEED\.poiReachM\)/) && has(/the AI driving the job route \(/) && has(/board: ' \+ \(cands\.length \? 'none of its '/) && has(/board: nothing takeable and it is dark/) && has(/board: a deed here is held/) && has(/board: a job is there but its par/) && has(/'wear visit: ' \+ ids\.map/) && has(/the camp key was not offered here/) && !has(/'no tent \(camp row hidden\)'/)],
    ['12-22 fix 1: the tutorial\'s seats are drop 0 too', has(/window\.__teleport = \(x, z, h, d = 0, \.\.\.r\) => \{ window\.__ptSeatAt/)],
    ['12-22 fix 4: a drive closes the stall it ends', has(/if \(drive\) \{[^\n]*\n\s*endStall\(S\)/)],
    ['12-22 fix 5: the cards are turned before the Driving AI is let go and in the brake\'s hold, which keeps taking frames', has(/await turnCards\(\)\n\s*await js\('window\.__pt\.lineStop\(\)'\)/) && has(/holdUntil\('S'/) && has(/holdUntil\('Space'/) && has(/if \(cardTurns\(S2\?\.dlg\)\)/)],
    ['12-22 fix 6: the chores say what they did', has(/choreWords\(c\)/) && has(/did: A\.did/) && !has(/CHORE_WORDS/)],
    ['12-22 fix 7: the ram line drives a demolition site', has(/if \(A\.job\.site && JB\.ramDue\(/) && has(/A\.job\?\.pass \? JB\.RAM_DRIVER/) && has(/A\.ramV = A\.job\?\.pass \?/) && has(/A\.job && !A\.job\.pass && A\.mode === 'drive'/)],
    ['12-22 fix 8: the giver pick knows the visited ones', has(/JB\.pickGiver\([^\n]*visitedGivers\)/) && has(/visitedGivers\.add\(q\.id\)/)],
    ['12-22 fix 9, lane H6 fixes 5, 6: two upgrades a run, the flat spare patched on every shop visit', has(/NP\.upgradeRows\(/) && has(/A\.nUp\+\+/) && has(/upgrade: PT && A\.nUp < NP\.NEED\.upgrades/) && (src.match(/await mendSpare\(\)/g) ?? []).length === 2],
    ['lane H6 fix 2: a frame waits for its picture, one at a time; the harness acknowledges it after the shot', has(/window\.__pt\.got === w, 20000/) && has(/frameQ = frameQ\.then/) && has(/await shot\(why, S, [^\n]*cardMissing[^\n]*\n[^\n]*got = S\.want/)],
    ['lane H6 fixes 8, 9: the three views on the first free drive, one roadside stop and one paper round a run', has(/!A\.viewsDone && spd\(\) > 5\) views\(\)/) && has(/PT && !A\.roadDone \? JB\.roadsideStop\(/) && has(/if \(paperDue\(\)\)/) && has(/JB\.paperPitch\(/) && has(/JB\.porchDue\(/) && has(/JB\.pastPorch\(/)],
    ['lane H6 fix 3: no stop to eat with a job in hand', has(/if \(kind === 'eat' && A\.job && foods\(\)\.length\) return eatRolling\(\)\n[^\n]*await stopAI\(\)/)],
    ['12-22 fix 10: a playtest drives one courier with the touge preset by default', has(/arg\('fastjob', PLAYTEST \? 'touge' : null\)/)],
    ['12-22 fix 11: a frame waits for the ground after a seat', has(/!window\.__pt\.ground\(\)/) && has(/S\.seated = [^\n]*!pt\.ground\(\)/)],
    ['12-22 fix 12: a flat frame is taken again once and the timeline says whether it stayed flat', has(/flatFrame\(buf\.length\)/) && has(/extra\.flat = /)],
    ['12-22 blind spot 12: the seats\' "spawn point set" toast is not shown', has(/#spawn-toast \{ display: none !important \}/)],
    ['lane H5: a toast\'s key is pressed from the one place that reads the screen in both phases', has(/sayKey\(S, sayT\)/)],
    ['lane H5: a pickup\'s leg is driven, parked and turned home', has(/m\.pickupPoiId\(\)/) && has(/A\.jobPoly = routeOf\(m\)/)],
    ['lane H5: the expedition camp is seen once a run', has(/PT && A\.nDone && \(!A\.campSeen \|\|/)],
    ['5j item 3: the run log is saved on a timer too', has(/tDrain - logAt > RUNLOG_EVERY_MS\) \{ logAt = tDrain; await saveRunLog\(\)/)],
    ['5j item 4: a wall-clock jump or a boot failed after frames ends a playtest; a sleep is not a hang', has(/PLAYTEST && napped\.n > nap0\) \{ why = 'the machine slept'; over = true/) && has(/if \(!slept\) status\.hung\+\+/) && has(/\(slept \|\| pt\.tl\.frames > 0\)\) over = true/) && has(/!over\) \{\n    boots\+\+/)],
    ['5j item 14: the tutorial ends when it is decided, its seats are counted', has(/pt\.tally\.tutEndMs \?\?= Date\.now\(\)/) && has(/\(pt\.tally\.tutEndMs \?\? Date\.now\(\) - tutT0\)|\(\(pt\.tally\.tutEndMs \?\? Date\.now\(\)\) - tutT0\)/) && has(/sum\.tutorialSeats = pt\.tally\.seats/)],
    ['5j item 9: the tutorial return waits 3 s for the tent row, the free-roam tick takes it on', has(/DISARM_WAIT_MS = 3000/) && has(/Date\.now\(\) - t0d < DISARM_WAIT_MS/)],
    ['5j item 11: the polls after a seat are tallied apart from driving', has(/postSeat: Date\.now\(\) - \(window\.__ptSeatAt \?\? 0\) < \$\{SEAT_PERF_MS\}/) && has(/const T0 = p\.postSeat \? seatTot : perfTot/) && has(/postSeat: \{ note:/)],
    ['5j item 12: an offer the rule does not take is remembered and its giver is not seated at again', has(/if \(!JB\.ruleOk\(cd, JB\.JOB, tookFam\)\) ruleSkipped\.add\(cd\.id\)/) && has(/filter\(o => !ruleSkipped\.has\(o\.id\)\)/)],
    ['5j: the stray camp hunt is switched off whether or not the map was opened', has(/if \(!PT \|\| A\.mode !== 'drive' \|\| n % 10 !== 1\) return/)],
    ['fix 6: takeJob filters by fit and sets sleepFirst', has(/NP\.jobMiss\(c\.parS/) && has(/A\.sleepFirst = true/) && has(/if \(kind === 'sleep'\) A\.sleepFirst = false/)]].filter(([, v]) => !v)
  if (pin.length) console.log('PIN FAILED:', pin.map(x => x[0]).join('; '))
  const ui = ev.find(e => e.kind === 'fuelFailed')?.ui?.cards?.[0] === 'pump'
  const okPoi = clearOfPois({ x: 100, z: 0 }, [{ x: 0, z: 0 }], NEED.poiReachM) && !clearOfPois({ x: 30, z: 0 }, [{ x: 0, z: 0 }], NEED.poiReachM) && clearOfPois({ x: 1, z: 1 }, [], 60)   // run 5i fix 1
  const ok2 = okFlat && okService && ok1222 && okPoi && okStack && ok5d && okWear && !pin.length && okPre && okFit && okFirst && okPk && okFresh && okBench && !lint.length && ok5 && ok12 && okDinner && t9 && ok && ok3 && ok4 && NEED.shelfMs >= 1000 && NEED.shelfMs <= 2500 && a && b && !c && p2 === 4 && d && p3 === 0 && ui
  console.log(JSON.stringify(s)); console.log(ok2 ? 'PASS' : 'FAIL'); process.exit(ok2 ? 0 : 1)
}
