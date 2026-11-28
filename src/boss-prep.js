/**
 * src/boss-prep.js — FEAT-326 slice 11, PROTOTYPE: the preparation card's recommended list (DEC-511, owner spec:
 * "Before the mission, a card compares the truck's parts and condition, and the player's food and rest, against a
 * recommended list. The player may go regardless.").
 *
 * Pure: state in, rows out. main.js reads the live state (fitted parts, damage conditions, fuel, hunger, energy, the boss
 * clock) and paints the rows; nothing here touches the DOM or the game. The recommendation is derived from data the game
 * already has (part families in data/parts.js, damage tracks, the day clock); the only new numbers are PREP's, all [DEFAULT].
 * Every string the player reads is in PREP_TEXT, ONE table, so the owner rewrites the wording in one place (all PLACEHOLDER).
 */

import { PARTS, stockPart } from '../data/parts.js'

/** [DEFAULT] thresholds. */
export const PREP = {
  condMin: 0.6,       // a tire, the engine, the body (mean of the four armour panels): at or above this is "met"
  kmPerGal: 9,        // loaded and off-road, a slow estimate (a 16.5 gal tank is ~150 km)
  reserveGal: 3,      // left in the tank at the end: the dash's low-fuel lamp (RANGER_PARAMS.fuelLowLightGal)
  fedMinH: 4,         // hours of food left that read "full" (DAY_PARAMS.hungerWords)
}

/** PLACEHOLDER wording (the owner's to rewrite). `{x}` slots are filled by prepLines. met: true = ticked, false = not. */
export const PREP_TEXT = {
  title: 'before the run',
  intro: 'the run leaves at {start} and nightfall ({night}) ends it. the crew\'s list, against your truck:',
  suspension: { rec: 'heavy-duty springs and shocks: the load is heavy', met: 'fitted', not: 'stock suspension' },
  lift: { rec: 'a lift kit: the rubble is rough', met: 'fitted', not: 'not fitted' },
  tires: { rec: 'all-terrain tires, all four', met: 'fitted', not: '{n} of 4 are not' },
  tireCond: { rec: 'tires in good shape', met: 'good', not: 'the worst is at {pct}%' },
  engine: { rec: 'an engine in good shape', met: 'good', not: 'at {pct}%' },
  body: { rec: 'a body in good shape', met: 'good', not: 'at {pct}%' },
  fuel: { rec: 'fuel for {km} mi out, back and the leg home', met: '{gal} gal aboard', not: '{gal} gal aboard, want {need}' },
  food: { rec: 'a full stomach', met: 'fed', not: 'hungry soon' },
  rest: { rec: 'rest for the whole run', met: 'rested', not: 'tired' },
  charges: { rec: 'charges: the crew issues {n} when you take the run' },
  go: 'go',
  back: 'not yet',
}

const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
const hd = (id) => PARTS[id]?.family === 'hd'

/**
 * @param {object} s  { fitted (socket → part id; unset = stock), cond (track → 0..1), fuelGal, bossKm, legKm, fedLeftH,
 *   energyH, hour, startH, nightH, finishH, charges, hm (hour → text) }
 * @returns {{ id, met: boolean|null, text, note }[]}  met null = information only (no mark)
 */
export function prepLines (s, P = PREP, T = PREP_TEXT) {
  const part = (socket) => s.fitted[socket] ?? stockPart(socket)
  const row = (id, met, rec, note = '') => ({ id, met, text: rec, note })
  const pct = (c) => Math.round(c * 100)
  const rows = []
  const sus = ['springsFront', 'springsRear', 'dampersFront', 'dampersRear'].every(k => hd(part(k)))
  rows.push(row('suspension', sus, T.suspension.rec, sus ? T.suspension.met : T.suspension.not))
  const lift = part('lift') === 'liftKit'
  rows.push(row('lift', lift, T.lift.rec, lift ? T.lift.met : T.lift.not))
  const T4 = ['tireFL', 'tireFR', 'tireRL', 'tireRR'], notAT = T4.filter(k => PARTS[part(k)]?.family !== 'offroad').length
  rows.push(row('tires', notAT === 0, T.tires.rec, notAT ? fill(T.tires.not, { n: notAT }) : T.tires.met))
  const worst = Math.min(...T4.map(k => s.cond[k] ?? 1))
  rows.push(row('tireCond', worst >= P.condMin, T.tireCond.rec, worst >= P.condMin ? T.tireCond.met : fill(T.tireCond.not, { pct: pct(worst) })))
  const eng = s.cond.engine ?? 1
  rows.push(row('engine', eng >= P.condMin, T.engine.rec, eng >= P.condMin ? T.engine.met : fill(T.engine.not, { pct: pct(eng) })))
  const armor = ['armorFront', 'armorLeft', 'armorRight', 'armorRear'].map(k => s.cond[k] ?? 1), body = armor.reduce((a, b) => a + b, 0) / 4
  rows.push(row('body', body >= P.condMin, T.body.rec, body >= P.condMin ? T.body.met : fill(T.body.not, { pct: pct(body) })))
  const km = 2 * s.bossKm + s.legKm, need = km / P.kmPerGal + P.reserveGal
  rows.push(row('fuel', s.fuelGal >= need, fill(T.fuel.rec, { km: Math.ceil(2 * s.bossKm / 1.609) }),
    fill(s.fuelGal >= need ? T.fuel.met : T.fuel.not, { gal: s.fuelGal.toFixed(1), need: need.toFixed(1) })))
  const fed = s.fedLeftH >= P.fedMinH
  rows.push(row('food', fed, T.food.rec, fed ? T.food.met : T.food.not))
  // ponytail: waiting to the start hour drains 1 h of energy per hour (hunger's extra drain ignored); no sleep on the way.
  const energyAtStart = s.energyH - Math.max(0, s.startH - s.hour), needE = Math.max(0, s.finishH - s.startH)   // [DEFAULT] not run dry by the par finish (the +sleepy margin would top the 16 h tank on a 12 h run)
  const rested = energyAtStart >= needE
  rows.push(row('rest', rested, T.rest.rec, rested ? T.rest.met : T.rest.not))
  rows.push(row('charges', null, fill(T.charges.rec, { n: s.charges })))
  return rows
}
