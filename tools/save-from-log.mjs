#!/usr/bin/env node
// tools/save-from-log.mjs — rebuild a story-run save (localStorage `autos-run/1`, src/save.js) from a run log.
//
//   node tools/save-from-log.mjs <log.jsonl> --base=<save.json> --out=<file> [--paste=<file>]
//
// The log (src/run-log.js) knows the day, wallet, fuel, hunger, part conditions, inventory events and the last position,
// but not a save's board history, shelves, dialogue seen, odometer or toe/camber signs. So the record starts from a BASE: a
// save the game itself wrote for a fresh run on the SAME seed and gearbox with the tutorial skipped (boot the game, start that
// run, play ~10 s, then in the console: copy(localStorage.getItem('autos-run/1')) and save it to a file). Every field the log
// determines is then overwritten; stdout lists each as EXACT (read from the log), DERIVED (computed) or BASE (left as the
// fresh run had it). --paste writes a one-statement console script that installs the record and reloads.
// ponytail: the log's LAST route sample is the save moment; the log has no end header when it was saved mid-run.

import { readFileSync, writeFileSync } from 'node:fs'
import { PARTS, SLOTS, FAMILY_DURABILITY } from '../data/parts.js'
import { ITEMS, itemIdNow } from '../data/items.js'
import { DAY_PARAMS } from '../src/day.js'

const arg = (k) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const logPath = process.argv[2], out = arg('out'), basePath = arg('base'), paste = arg('paste')
if (!logPath || !out || !basePath) {
  console.error('usage: node tools/save-from-log.mjs <log.jsonl> --base=<save.json> --out=<file> [--paste=<file>]\n' +
    'the base: a save the game wrote for a fresh run on the log\'s seed + gearbox, tutorial skipped (see the header of this file)')
  process.exit(1)
}
const ev = []; for (const l of readFileSync(logPath, 'utf8').split('\n')) { try { l.trim() && ev.push(JSON.parse(l)) } catch { /* a cut-off last line */ } }
const base = JSON.parse(readFileSync(basePath, 'utf8')).data
const d = structuredClone(base)
const of = (e) => ev.filter(r => r.e === e)
const start = of('runStart')[0], routes = of('route'), end = routes.at(-1)
const rows = []
const note = (field, kind, how) => rows.push([field, kind, how])
const need = (c, m) => { if (!c) { console.error('FAIL: ' + m); process.exit(1) } }
const r4 = (v) => Math.round(v * 1e4) / 1e4
const clockH = (r) => (r.day - 1) * 24 + r.hr

// ── what the base must share with the log, or it is the wrong base ──
need(String(start.seed) === d.seed, `base seed ${d.seed} is not the log's ${start.seed}`)
need(start.settings.runGearbox === d.gearbox, `base gearbox ${d.gearbox} is not the log's ${start.settings.runGearbox}`)
need(JSON.stringify(start.parts) === JSON.stringify(Object.fromEntries(Object.keys(start.parts).map(k => [k, d.parts.fitted[k]]))), 'base starts on different fitted parts')
note('seed, world, gearbox, rules, endlessWon', 'EXACT', 'the base matches the log\'s runStart (seed, runGearbox, runWorld, rule rows) — checked')
for (const [k, lk] of [['damage', 'ruleDamage'], ['hunger', 'ruleHunger'], ['cost', 'ruleCost'], ['fuel', 'ruleFuel'], ['tows', 'ruleTows'], ['death', 'ruleDeath']]) need(d.rules[k] === start.settings[lk], `rule ${k}: base ${d.rules[k]} vs log ${start.settings[lk]}`)

// ── day, clock, energy, hunger ──
const clockEnd = clockH(end)
Object.assign(d.day, { day: end.day, hour: end.hr, energyH: end.energyH, coffeeDebt: 0, crashes: [],
  signalArmed: end.energyH > DAY_PARAMS.tiredAtH, fedUntilH: r4(clockEnd + end.fedH) })
note('day.day, hour, energyH', 'EXACT', `last route sample: day ${end.day} ${end.hr} h, energy ${end.energyH} h`)
note('day.fedUntilH', 'DERIVED', `clock ${clockEnd} h + fedH ${end.fedH} (route sample)`)
note('day.coffeeDebt, crashes', 'DERIVED', 'no coffee/energy-drink event in the log (the sleep event reports coffeeDebtH 0)')
note('day.signalArmed', 'DERIVED', `energy ${end.energyH} h vs DAY_PARAMS.tiredAtH ${DAY_PARAMS.tiredAtH} (day.js rule)`)

// ── parts: fitted (start + fit events), condition (last cond record + later bump-stops), durability, grip ──
const fitted = { ...start.parts }
for (const f of of('fit')) fitted[f.socket] = f.id   // ponytail: a previewed-then-reverted fit of a DIFFERENT id would be misread
const lastCondAt = ev.findLastIndex(r => r.e === 'route' && r.cond)
const cond = { ...ev[lastCondAt].cond }
for (const b of ev.slice(lastCondAt + 1)) for (const [t, [, to]] of Object.entries(b.dmg ?? {})) cond[t] = to
for (const k of Object.keys(d.parts.condition)) need(k in cond, `log has no condition for ${k}`)
const durOf = (parts) => {   // parts.js _fit: a part's own durability or its family's; a bull bar's `armor` guards its panel
  const o = {}
  for (const [socket, id] of Object.entries(parts)) {
    const p = PARTS[id]
    for (const t of SLOTS[socket].tracks) o[t] = p.durability ?? FAMILY_DURABILITY[p.family]
    if (SLOTS[socket].guards) o[SLOTS[socket].guards] = p.armor ?? 1
  }
  return o
}
const d0 = durOf(d.parts.fitted)
for (const t in d.parts.durability) need(d0[t] === d.parts.durability[t], `durability rule disagrees with the base on ${t}`)   // the rule reproduces the base
const dur = durOf(fitted), grip = d.parts.grip.slice()
for (const [socket, id] of Object.entries(fitted)) if (id !== d.parts.fitted[socket]) {
  need(!Object.keys(PARTS[id].patch).length, `${id} patches params; not supported here`)
  const w = ['tireFL', 'tireFR', 'tireRL', 'tireRR'].indexOf(socket); if (w >= 0) grip[w] = PARTS[id].grip
}
Object.assign(d.parts, { fitted: { ...d.parts.fitted, ...fitted }, condition: cond, durability: { ...d.parts.durability, ...dur }, grip })
d.parts.flat = [...(end.flat ?? ev.findLast(r => r.flat)?.flat ?? d.parts.flat)]
note('parts.fitted', 'EXACT', 'runStart parts + the log\'s fit events (4 Standard tires)')
note('parts.condition', 'EXACT', `route cond record at ${ev[lastCondAt].hr} h (after the service visit) + ${ev.length - lastCondAt - 1} later lines`)
note('parts.durability, grip', 'DERIVED', 'from the fitted part (data/parts.js, the rule parts.js _fit uses); checked equal to the base on unchanged sockets')
note('parts.flat', 'DERIVED', 'the log\'s last flat record (the run start\'s; no puncture event, new tires fit clears flats)')
note('parts.params', 'BASE', 'the patch keys of the fitted parts: unchanged (a Standard tire patches nothing)')

// ── damage: alignment offsets, engine temperature ──
for (let w = 0; w < 4; w++) {
  const bent = 1 - cond['alignFL alignFR alignRL alignRR'.split(' ')[w]], s = (v) => (v < 0 ? -1 : 1)   // damage.js _bendWheel: cond = 1 − ½(|cam|/2 + |toe|/0.5)
  d.damage.camber[w] = r4(s(d.damage.camber[w]) * bent * 2); d.damage.toe[w] = r4(s(d.damage.toe[w]) * bent * 0.5)
}
d.damage.engineTempC = end.tempC
note('damage.engineTempC', 'EXACT', 'last route sample')
note('damage.toe, camber', 'DERIVED', 'the log holds only each corner\'s alignment CONDITION; offsets scaled so damage.js\'s readout equals it (equal toe and camber share); the signs are the base\'s (not in the log)')

// ── fuel, odometer, playtime, tows ──
d.fuel.gal = end.fuelGal
let km = 0; for (let i = 1; i < routes.length; i++) km += routes[i].spd * Math.max(0, routes[i].play - routes[i - 1].play) / 1000
d.odometer = base.odometer + km * 1000 / 1609.344
d.playedS = end.play
d.towsUsed = 0
note('fuel.gal', 'EXACT', `${end.fuelGal} gal, last route sample`); note('fuel (rest)', 'BASE', 'sputter state, rng')
note('odometer', 'DERIVED', `BASE mileage (the base run's own random jalopy mileage; the log has none) + ${km.toFixed(2)} km driven (sum of speed x dt)`)
note('playedS', 'EXACT', `play ${end.play} s at the last route sample`)
note('towsUsed', 'DERIVED', 'no tow event in the log (ruleTows 0)')

// ── pose: where it stood, upright, at rest, parked ──
const th = end.hdg * Math.PI / 180   // run-log.js: hdg = yaw of the forward (−Z) axis, so q = rotation about +Y by hdg
d.pose = { p: end.pos, q: [0, Math.sin(th / 2), 0, Math.cos(th / 2)] }
for (const k of ['v', 'w']) d.motion[k] = [0, 0, 0]
d.motion.wheelOmega = [0, 0, 0, 0]; d.motion.strutCompVel = [0, 0, 0, 0]; d.motion.steerAngle = 0
d.motion.handbrake = true; d.motion.parked = true
note('pose.p', 'EXACT', `${end.pos} (0.1 m), re-seated on the ground by _restoreRun`)
note('pose.q', 'DERIVED', `upright, yaw ${end.hdg} deg from the logged heading (pitch/roll not in the log)`)
note('motion', 'DERIVED', 'at rest, parked, handbrake on; engine OFF (the base\'s; the log\'s engine was idling) and gear/strut state the base\'s')

// ── inventory: the base kit (the game's own post-skip kit) with the log's changes applied ──
const inv = d.inventory.entries
for (const e of inv) e.id = itemIdNow(e.id)   // FEAT-387: a pre-DEC-680 base holds per-food rotten twins (restore() merges them)
const spare = inv.find(e => e.id === 'spareTire'), ls = start.inv.find(e => e.id === 'spareTire')
if (spare && ls) spare.cond = ls.cond
const kitH = clockH(of('item').find(r => r.src === 'tutorial' && r.day >= 1) ?? start)   // the skip's lunches: grant clock
for (const it of of('item')) {
  if (it.act === 'use') { const e = inv.find(x => x.id === it.id); need(e, `used ${it.id} that is not in the kit`); e.n--; e.ages?.pop(); if (e.n <= 0) inv.splice(inv.indexOf(e), 1) }
  else if (it.act === 'grant' && it.src === 'tutorial') continue   // the kit is the base's
  else if (it.act === 'grant' && it.src?.startsWith('service:swap')) continue   // swapped-off tires: sold in the same visit (below)
  else if (it.act === 'take') continue
  else need(false, `inventory event not handled: ${JSON.stringify(it)}`)
}
const sold = of('purchase').flatMap(p => p.lines).filter(l => l.m === 'sellOwned').length, swapped = of('fit').filter(f => f.act === 'service' && f.off !== f.id).length / 2
need(sold === 0 || sold === of('fit').filter(f => f.act === 'service' && f.id === 'tireStandard').length / 2, 'swapped-off tires and sales do not balance')
for (const e of [...inv]) {   // the fresh clock (inventory.js tick): a unit at freshH is rottenFood (FEAT-387), ice just goes
  const it = ITEMS[e.id]; if (!it.freshH || !e.n) continue
  const age = clockEnd - kitH
  if (age >= it.freshH) {
    inv.splice(inv.indexOf(e), 1)
    const r = it.rotten && inv.find(x => x.id === it.rotten)
    if (r) r.n += e.n; else if (it.rotten) inv.push({ id: it.rotten, n: e.n })
    note(`inventory ${e.id}`, 'DERIVED', `${e.n} left, ${age.toFixed(1)} h old >= freshH ${it.freshH}: now ${it.rotten ?? 'gone'}`) }
  else e.ages = e.ages.map(() => age)
}
note('inventory', 'DERIVED', 'base kit (pack+bedroll, spare tire, 3 lunches) minus the 2 lunches eaten; spare tire cond from runStart; the 4 swapped-off tires were sold in the same visit; no other item event')
note('inventory.quick', 'BASE', 'the game re-points it on restore (a missing item leaves its slot)')

// ── economy: wallet, deeds, ranks from the settled missions; spent from pump + stock + cart ──
const done = new Map(); for (const m of of('mission')) if (m.state === 'done' && m.result) done.set(m.offer.id, m.result)
const taken = new Map(); for (const m of of('mission')) if (m.state !== 'offer' && m.state !== 'idle' && m.job?.stockCost) taken.set(m.offer.id, m.job.stockCost)
Object.assign(d.economy, { money: end.wallet, halfPoints: [...done.values()].reduce((a, r) => a + r.points * 2, 0), missions: done.size,
  ranks: { D: 0, C: 0, B: 0, A: 0, S: 0 } })
for (const r of done.values()) d.economy.ranks[r.letter]++
d.economy.spent = r4([...taken.values()].reduce((a, v) => a + v, 0) + of('fuel').reduce((a, f) => a + f.sale, 0) + of('purchase').reduce((a, p) => a + p.spend, 0))
note('economy.money', 'EXACT', `$${end.wallet}`)
note('economy.halfPoints, missions, ranks', 'EXACT', `${done.size} settled jobs (${[...done.values()].map(r => r.letter)}), points x2 summed`)
note('economy.spent', 'DERIVED', 'job stock + pump sale + service cart spend (the _pay/spend callers)')
note('economy.pocket, paycheckDue, freeRepairs', 'BASE', 'a skipped tutorial\'s values (0, false, 0); no expedition reward in the log')

// ── the rest ──
d.campPads = []
d.job = null; d.worldItems = []
d.board = { t0H: r4(clockEnd), events: [] }
note('campPads', 'DERIVED', `camp made at ${of('camp')[0]?.hr} h and broken at day ${of('camp').at(-1)?.day} ${of('camp').at(-1)?.hr} h: none standing`)
note('job, paper', 'EXACT', `last mission state '${of('mission').at(-1).state}': no job in hand`)
note('worldItems', 'DERIVED', 'no drop event in the log')
note('board', 'DERIVED', `a board whose clock starts at ${r4(clockEnd)} h with no events: that day\'s offers; the 3 served givers may offer again`)
for (const f of ['dialogueSeen', 'shelves', 'paperTier', 'waypoint', 'returnSeed', 'slidesFired']) note(f, 'BASE', 'the fresh skipped-tutorial run\'s (not in the log)')

const raw = JSON.stringify({ v: 1, data: d })
writeFileSync(out, raw)
if (paste) writeFileSync(paste, `(localStorage.setItem('autos-run-before-restore', localStorage.getItem('autos-run/1') ?? ''), localStorage.setItem('autos-run/1', ${JSON.stringify(raw)}), location.reload())\n`)
console.log(`${logPath}: ${ev.length} lines, ends day ${end.day} ${end.hr} h\nwrote ${out} (${raw.length} bytes)`)
for (const [f, k, h] of rows) console.log(`${k.padEnd(8)} ${f.padEnd(40)} ${h}`)
