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
import { engineFor } from './parts.js'
import { formatVolume } from './units.js'   // FEAT-408

/** DEC-532: the load the truck carries from the take: a data/freight.js key (its massKg, 300, is the owner's number). */
export const BOSS_LOAD = 'expeditionLoad'

/** [DEFAULT] thresholds. */
export const PREP = {
  condMin: 0.6,       // a tire, the engine, the body (mean of the four armor panels): at or above this is "met" (DEC-529: "feels good")
  fuelFrac: 0.75,     // DEC-529: "three-quarter tank or more" (the km/gal estimate it replaces was 6x off: 7.2 gal one way)
  fedMinH: 4,         // hours of food left that read "full" (DAY_PARAMS.hungerWords) (DEC-529: "feels good")
}

/** Peak power of an engineFor() entry, hp: max over its curve of torque · ω (N·m · rad/s → W → hp). */
export const peakHp = (eng) => Math.max(...eng.engineTorqueCurve.map(([rpm, nm]) => nm * rpm * Math.PI / 30)) / 745.7
/** DEC-529's power line: "at least as much power as the V6 engine provides" — the stock V6, unmodded. */
export const V6_HP = peakHp(engineFor({ engine: 'engineStock' }))

/** PLACEHOLDER wording (the owner's to rewrite). `{x}` slots are filled by prepLines. met: true = ticked, false = not. */
export const PREP_TEXT = {
  title: 'before the run',
  intro: 'the run leaves at {start} and the crew calls it at {end}. the crew\'s list, against your truck:',
  window: 'come back between midnight and {start}',   // DEC-529: "It should say come back between midnight and 6:30" (the start hour, DEC-527)
  suspension: { rec: 'heavy-duty or off-road springs and shocks: the load is heavy', met: 'fitted', not: 'stock suspension' },
  power: { rec: 'at least the V6\'s power ({hp} hp)', met: '{have} hp', not: '{have} hp' },
  lift: { rec: 'a lift kit: the rubble is rough', met: 'fitted', not: 'not fitted' },
  tires: { rec: 'all-terrain tires, all four', met: 'fitted', not: '{n} of 4 are not' },
  tireCond: { rec: 'tires in good shape', met: 'good', not: 'the worst is at {pct}%' },
  engine: { rec: 'an engine in good shape', met: 'good', not: 'at {pct}%' },
  body: { rec: 'a body in good shape', met: 'good', not: 'at {pct}%' },
  fuel: { rec: 'at least three-quarters of a tank', met: '{gal} aboard', not: '{gal} aboard, want {need}' },
  food: { rec: 'a full stomach', met: 'fed', not: 'hungry soon' },
  rest: { rec: 'rest for the whole run', met: 'rested', not: 'tired' },
  charges: { rec: 'charges: the crew issues {n} when you take the run' },
  go: 'go',
  back: 'not yet',
}

const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k])
const tough = (id) => PARTS[id]?.family === 'hd' || PARTS[id]?.family === 'offroad'   // DEC-529: "off-road ... or the heavy-duty"

/**
 * @param {object} s  { fitted (socket → part id; unset = stock), cond (track → 0..1), fuelGal, tankGal, fedLeftH,
 *   energyH, startH, endH, charges }
 * @returns {{ id, met: boolean|null, text, note }[]}  met null = information only (no mark)
 */
export function prepLines (s, P = PREP, T = PREP_TEXT) {
  const part = (socket) => s.fitted[socket] ?? stockPart(socket)
  const row = (id, met, rec, note = '') => ({ id, met, text: rec, note })
  const pct = (c) => Math.round(c * 100)
  const rows = []
  const sus = ['springsFront', 'springsRear', 'dampersFront', 'dampersRear'].every(k => tough(part(k)))
  rows.push(row('suspension', sus, T.suspension.rec, sus ? T.suspension.met : T.suspension.not))
  const lift = part('lift') === 'liftKit'
  rows.push(row('lift', lift, T.lift.rec, lift ? T.lift.met : T.lift.not))
  // DEC-529: the truck's own figure, so an upgraded I4 that reaches the V6's passes.
  const hp = peakHp(engineFor({ ...s.fitted, engine: part('engine') })), strong = hp >= V6_HP - 0.5
  rows.push(row('power', strong, fill(T.power.rec, { hp: Math.round(V6_HP) }), fill(strong ? T.power.met : T.power.not, { have: Math.round(hp) })))
  const T4 = ['tireFL', 'tireFR', 'tireRL', 'tireRR'], notAT = T4.filter(k => PARTS[part(k)]?.family !== 'offroad').length
  rows.push(row('tires', notAT === 0, T.tires.rec, notAT ? fill(T.tires.not, { n: notAT }) : T.tires.met))
  const worst = Math.min(...T4.map(k => s.cond[k] ?? 1))
  rows.push(row('tireCond', worst >= P.condMin, T.tireCond.rec, worst >= P.condMin ? T.tireCond.met : fill(T.tireCond.not, { pct: pct(worst) })))
  const eng = s.cond.engine ?? 1
  rows.push(row('engine', eng >= P.condMin, T.engine.rec, eng >= P.condMin ? T.engine.met : fill(T.engine.not, { pct: pct(eng) })))
  const armor = ['armorFront', 'armorLeft', 'armorRight', 'armorRear'].map(k => s.cond[k] ?? 1), body = armor.reduce((a, b) => a + b, 0) / 4
  rows.push(row('body', body >= P.condMin, T.body.rec, body >= P.condMin ? T.body.met : fill(T.body.not, { pct: pct(body) })))
  const need = P.fuelFrac * s.tankGal
  rows.push(row('fuel', s.fuelGal >= need, T.fuel.rec,
    fill(s.fuelGal >= need ? T.fuel.met : T.fuel.not, { gal: formatVolume(s.fuelGal), need: formatVolume(need) })))
  const fed = s.fedLeftH >= P.fedMinH
  rows.push(row('food', fed, T.food.rec, fed ? T.food.met : T.food.not))
  // DEC-529: energy is frozen through the wait to the start hour (main.js _bossTake), so the row reads today's energy.
  const rested = s.energyH >= s.endH - s.startH   // [DEFAULT] not run dry by the end (the +sleepy margin would top the 16 h tank on a 12 h run)
  rows.push(row('rest', rested, T.rest.rec, rested ? T.rest.met : T.rest.not))
  rows.push(row('charges', null, fill(T.charges.rec, { n: s.charges })))
  return rows
}
