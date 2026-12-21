// test/lib/autoplay-needs.mjs — FEAT-393 stage 2 (DEC-691): the needs the AI answers (fuel, food, sleep) and the recorder that
// logs them. PURE: no browser, no files, no Node imports, so test/autoplay.mjs loads it in Node (the recorder) and in the
// page (needPlan, via Vite) alike. `node test/lib/autoplay-needs.mjs` runs the self-check.

/** When a need is due. Knobs, not rulings: measure a run, then move them. */
export const NEED = {
  fuelFrac: 0.25,   // refuel below this share of a full tank (a 16.5 gal tank: ~4 gal, ~40 km at the truck's burn)
  fedLeftH: 1,      // eat when the last meal's hold has under this many hours left (it goes hungry at 0, DAY_PARAMS.hungerGraceH)
  energyH: 3,       // sleep at or below this energy (DAY_PARAMS.sleepyAtH is 4, tiredAtH 2: sleep before TIRED)
  minMeal$: 2,      // less money than this and no food aboard: the meal cannot be bought (a finding, not a chore)
  minFuel$: 3,      // likewise for a pump
  minService$: 20,  // an oil change costs a few dollars: below this the visit is not tried
  jobFedLeftH: 0.15, // FEAT-400: with a job in hand a meal waits until the hold is about to run out (finish the job first)
  jobEnergyH: 1,    // likewise sleep: only at the last step with a job in hand (tiredAtH is 2, empty is 0)
  duskFromH: 19,    // FEAT-400: no job, evening (19:00 to 05:00) and energy at or under duskEnergyH: sleep like a person, until morning
  duskEnergyH: 12,
  serviceOil: 0.5,  // FEAT-400: once, with no job in hand, an oil level under this (1 = new) is taken to the auto shop's Service & parts. Run 12-20T23-16-57 fix 5: the game's own "the oil is dirty" alert (src/alerts.js wearLevel, ≤ 50 %); 80 % was a level no player acts on
  shelfMs: 1500,    // FEAT-400: on a shelf (the row open) this long before the buy, so a frame (one per 15 s) and the eye can hold it
  fullEnergyH: 16,  // DAY_PARAMS.fullEnergyH: a full tank of energy (run 4 fix 12)
  dinnerBelowH: 3,  // run 4 fix 15: the dinner invitation is accepted only with under this many hours of food left
  wakeH: 6,         // the morning a dusk sleep runs to
  stockH: 24,       // run 2 fix 6: hours of food bought in one stop between jobs (a day's)
  bedM: 250,        // run 2 fix 4: the bed is within this of the truck (the camp search radius); a job's drop nearer than that is finished first
  benchAfter: 2,    // run 3 fix 8: this many failures of one chore in a row bench it...
  benchedMs: 600000, // ...for this long (10 min), then it is tried again
  forceSleepH: 0.3, // ...unless the energy is this low: then the job waits
}

/** Hour of the day, 0 to 24, from the run clock's hours. */
const hourOf = clockH => ((clockH % 24) + 24) % 24
const isDusk = (clockH, th) => clockH != null && (hourOf(clockH) >= th.duskFromH || hourOf(clockH) < 5)
/** How many hours to sleep: to the morning when it is evening or night, else the truck's old 8 h. Whole hours, 1..14 (the slider's range). */
export function sleepHours (clockH, th = NEED, energyH = null, rate = 1) {
  const morning = isDusk(clockH, th) ? Math.ceil((th.wakeH - hourOf(clockH) + 24) % 24) : 8
  // Run 4 fix 12: also the hours the energy needs to be FULL (a truck night at rate 1 slept 8 h from 3 h left and was due again at dusk, 11:10 pm)
  const full = energyH == null ? 0 : Math.ceil(Math.max(0, th.fullEnergyH - energyH) / rate)
  return Math.max(1, Math.min(14, Math.max(morning, full)))
}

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
  if (s.fuelFrac < th.fuelFrac && s.money >= th.minFuel$ && on('fuel')) return 'fuel'
  if (s.fedLeftH < (s.job ? th.jobFedLeftH : th.fedLeftH) && (s.hasFood || s.money >= th.minMeal$) && on('eat')) return 'eat'
  if (sleepWaits(s, th)) return null   // (the rules below, but the meal and fuel, need no job)
  if (s.energyH <= (s.job ? th.jobEnergyH : th.energyH) && on('sleep')) return 'sleep'
  if (!s.job && s.energyH <= th.duskEnergyH && isDusk(s.clockH, th) && on('sleep')) return 'sleep'
  if (!s.serviced && on('service') && ((!s.job && s.oil != null && s.oil < th.serviceOil && s.money >= th.minService$) || s.look)) return 'service'   // look (run 3 fix 16): the Power mods tab is opened once REGARDLESS of job and money (the sim fan's best screen was missed)   // look: run 2 fix 20, the shop's Power mods tab is opened once
  return null
}

/** Run 4 fix 15: the result card's button. "stay for dinner (30 min, -$x)" is taken only when the next meal is near (fed under dinnerBelowH hours left);
 *  fed, it is declined (drive on). → 'accept' | 'decline' */
export const dinnerChoice = (acceptText, fedLeftH, th = NEED) => /^stay for dinner/i.test(acceptText ?? '') && fedLeftH >= th.dinnerBelowH ? 'decline' : 'accept'

/**
 * Run 3 fix 1: which food row buyFood clicks. The pick used to sit inside a `//` comment (a swallowed `.sort(...)[0]`), so it lives
 * here, in pure code with a self-check. rows: [{ it: { satiety }, price }]; the best satiety per dollar that the budget allows.
 */
export const pickFoodRow = (rows, budget) => rows.filter(x => x.price <= budget).sort((a, b) => b.it.satiety / b.price - a.it.satiety / a.price)[0]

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
    else if (e.e === 'purchase') { n.purchase.n++; n.purchase.$ += e.spend ?? 0; n.purchase.earn += e.earn ?? 0; emit({ ...x, kind: 'purchase', spend: e.spend ?? 0, earn: e.earn ?? 0, lines: (e.lines ?? []).map(l => l.label ?? l.m) }) }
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
    return { samples: rows.length, hungryH: r2(hungryH), minFuelGal: r2(minFuel), minEnergyH: r2(minEnergy), minFedLeftH: r2(minFed), money: { start: f?.money ?? null, end: l?.money ?? null, min: r2(minMoney) },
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
  R.logLine({ e: 'sleep', hours: 8, vibe: 'truck', energyH0: 2, energyH1: 14, real: 3 }); R.logLine({ e: 'purchase', spend: 5.5, earn: 0, lines: [{ label: 'Burger' }], real: 4 })
  R.chore({ t: 5, kind: 'eat', ok: true, ms: 9000 }); R.chore({ t: 6, kind: 'fuel', ok: false, why: 'no pump', ms: 100, ui: { cards: ['pump'] } }); R.noteBlocked('eat')
  const s = R.summary()
  const ok = plan({}) === null && plan({ fuelFrac: 0.2 }) === 'fuel' && plan({ fuelFrac: 0.2, money: 1 }) === null && needBlocked({ ...base, fuelFrac: 0.2, money: 1 }) === 'fuel' &&
    plan({ fedLeftH: 0.5 }) === 'eat' && plan({ fedLeftH: 0.5, money: 0, hasFood: true }) === 'eat' && plan({ fedLeftH: 0.5, money: 0 }) === null &&
    needBlocked({ ...base, fedLeftH: 0.5, money: 0 }) === 'eat' && plan({ energyH: 3 }) === 'sleep' && plan({ energyH: 3.1 }) === null &&
    plan({ fuelFrac: 0.1, fedLeftH: 0, energyH: 0 }) === 'fuel' && plan({ fedLeftH: 0, energyH: 0 }) === 'eat' &&
    s.samples === 10 && s.hungryH === 2.5 && s.minFuelGal === 7 && s.minEnergyH === 3 && s.money.end === 11 && s.refuels.n === 1 && s.refuels.gal === 10 && s.refuels.$ === 30 &&
    s.meals.n === 1 && s.meals.uses.burger === 1 && s.sleeps.hours === 8 && s.sleeps.energyGainedH === 12 && s.purchases.spend === 5.5 &&
    s.chores.eat.ok === 1 && s.chores.fuel.why['no pump'] === 1 && s.blockedPolls.eat === 1 &&
    ['refuel', 'ate', 'slept', 'purchase', 'eat', 'fuelFailed'].every(k => ev.some(e => e.kind === k)) && ev.length === 6
  // pressUntil: a key that only lands on the 3rd press (a poll behind it), one that never lands, one already satisfied
  let presses = 0, up = false
  const fast = () => Promise.resolve()
  const a = await pressUntil(() => { if (++presses === 3) up = true }, () => up, { tries: 5, gapMs: 100 }, fast)
  const b = presses === 3
  let p2 = 0; const c = await pressUntil(() => { p2++ }, () => false, { tries: 4, gapMs: 100 }, fast)
  let p3 = 0; const d = await pressUntil(() => { p3++ }, () => true, {}, fast)
  // FEAT-400 fixes 1 and 6: a job in hand waits (meal and sleep only at the last step); dusk with no job sleeps to the morning
  const jb = o => plan({ job: true, ...o })
  const ok3 = jb({ fedLeftH: 0.5 }) === null && jb({ fedLeftH: 0.1 }) === 'eat' && jb({ energyH: 2.5 }) === null && jb({ energyH: 1 }) === 'sleep' &&
    jb({ fuelFrac: 0.1 }) === 'fuel' && jb({ clockH: 21, energyH: 8 }) === null &&
    plan({ clockH: 21, energyH: 8 }) === 'sleep' && plan({ clockH: 21, energyH: 14 }) === null && plan({ clockH: 12, energyH: 8 }) === null &&
    plan({ clockH: 24 * 3 + 3, energyH: 8 }) === 'sleep' &&
    sleepHours(20) === 10 && sleepHours(24 + 22.5) === 8 && sleepHours(2) === 4 && sleepHours(13) === 8 && sleepHours(19) === 11
  // run 4 fix 12: the 2:50 pm truck sleep from 3 h left. The old 8 h woke at 10:50 pm with 11 h, which dusk sent to bed again; the hours-needed sleep wakes full
  const h12 = sleepHours(14.83, NEED, 3, 1), wake = 14.83 + h12, eAfter = Math.min(16, 3 + h12 * 1)
  const old = plan({ clockH: 14.83 + 8, energyH: 3 + 8 }), fix = plan({ clockH: wake, energyH: eAfter })
  const ok12 = h12 === 13 && old === 'sleep' && fix === null && sleepHours(14.83, NEED, 3, 2) === 8 && sleepHours(14.83) === 8 && sleepHours(2, NEED, 16) === 4
  // run 4 fix 15: fed (4.5 h left, both stays in run 4) declines; hungry stays; any other card's button is accepted
  const okDinner = dinnerChoice('stay for dinner (30 min, −$3.00)', 4.5) === 'decline' && dinnerChoice('stay for dinner (30 min, −$3.00)', 1) === 'accept' && dinnerChoice('continue', 8) === 'accept' && dinnerChoice(undefined, 8) === 'accept'
  const near = o => jb({ energyH: 0.8, clockH: 14, ...o })   // run 2 fix 4
  const ok5 = near({}) === 'sleep' && near({ dropM: 120 }) === null && near({ dropM: 900 }) === 'sleep' && near({ dueH: 16 }) === null && near({ dueH: 40 }) === 'sleep' &&
    near({ dropM: 120, energyH: 0.2 }) === 'sleep' && plan({ energyH: 2, dropM: 100, dueH: 15, clockH: 14 }) === 'sleep'
  const ok6 = plan({ look: true }) === 'service' && plan({ look: true, serviced: true }) === null && jb({ look: true }) === 'service' && plan({ look: true, money: 5 }) === 'service'
  const ok4 = ok6 && plan({ oil: 0.4 }) === 'service' && plan({ oil: 0.76 }) === null && plan({ oil: 0.4, serviced: true }) === null && jb({ oil: 0.4 }) === null &&
    plan({ oil: 0.4, money: 5 }) === null && plan({ oil: 0.4, energyH: 2 }) === 'sleep'
  // fix 9: a slot click toggles: selected already + button hidden (a click would deselect) ends with the button up after the retry
  let sel = true, shown9 = false; const click9 = () => { sel = !sel; shown9 = sel }
  const t9 = await pressUntil(click9, () => shown9, { tries: 3, gapMs: 100 }, fast) && sel
  // run 3 fix 1: the food row pick; fix 8: a benched chore sits out and the next need answers
  const pk = pickFoodRow([{ it: { satiety: 8 }, price: 8 }, { it: { satiety: 8 }, price: 4 }, { it: { satiety: 24 }, price: 40 }], 10)
  const okPk = pk?.price === 4 && pickFoodRow([{ it: { satiety: 8 }, price: 8 }], 3) === undefined
  const okBench = plan({ fedLeftH: 0.5, benched: ['eat'] }) === null && plan({ fedLeftH: 0.5, energyH: 2, benched: ['eat'] }) === 'sleep' && plan({ fedLeftH: 0.5, benched: ['fuel'] }) === 'eat'
  // lint: no `//` comment in the page strings may carry code (run 2 fix 6: `// ... wallet.sort((a, b) => ...)[0]` swallowed the pick)
  const { readFileSync } = await import('node:fs'), here = new URL('../', import.meta.url)
  const lint = ['autoplay.mjs', 'lib/playtest.mjs'].flatMap(f => readFileSync(new URL(f, here), 'utf8').split('\n').map((l, i) => [f + ':' + (i + 1), l]))
    .filter(([, l]) => /\/\/[^\n]*(\.sort\(|\)\[0\])/.test(l.replace(/'[^'\n]*'|"[^"\n]*"|`[^`\n]*`/g, '')))
  if (lint.length) console.log('LINT: code inside a // comment:', lint.map(x => x[0]).join(' '))
  const ui = ev.find(e => e.kind === 'fuelFailed')?.ui?.cards?.[0] === 'pump'
  const ok2 = okPk && okBench && !lint.length && ok5 && ok12 && okDinner && t9 && ok && ok3 && ok4 && NEED.shelfMs >= 1000 && NEED.shelfMs <= 2500 && a && b && !c && p2 === 4 && d && p3 === 0 && ui
  console.log(JSON.stringify(s)); console.log(ok2 ? 'PASS' : 'FAIL'); process.exit(ok2 ? 0 : 1)
}
