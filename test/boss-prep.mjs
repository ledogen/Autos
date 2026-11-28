// test/boss-prep.mjs — FEAT-326 slice 11 gate: the preparation card's list (src/boss-prep.js) reads live state.
// Run: node test/boss-prep.mjs
import { prepLines, PREP } from '../src/boss-prep.js'
import { PARTS } from '../data/parts.js'

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const cond = (v = 1) => Object.fromEntries(['tireFL', 'tireFR', 'tireRL', 'tireRR', 'engine', 'armorFront', 'armorLeft', 'armorRight', 'armorRear'].map(k => [k, v]))
const base = { fitted: {}, cond: cond(), fuelGal: 16, bossKm: 9, legKm: 2, fedLeftH: 8, energyH: 16, hour: 6.5, startH: 6.5, nightH: 20.3, finishH: 8.5, charges: 18 }
const by = (rows) => Object.fromEntries(rows.map(r => [r.id, r]))

console.log('§1 stock truck, full tank, fed and rested')
{
  const r = by(prepLines(base))
  ok(r.suspension.met === false && r.lift.met === false && r.tires.met === false, 'stock suspension, no lift, stock tires: not met')
  ok(r.tireCond.met && r.engine.met && r.body.met && r.fuel.met && r.food.met && r.rest.met, 'condition, fuel, food, rest met')
  ok(r.charges.met === null && r.charges.text.includes('18'), 'the charges row is information, names 18')
  ok(prepLines(base).length === 10, 'ten rows')
}
console.log('§2 parts read from the fitted ids')
{
  const hdSprings = Object.keys(PARTS).find(k => PARTS[k].slot === 'springs' && PARTS[k].family === 'hd')
  const hdDampers = Object.keys(PARTS).find(k => PARTS[k].slot === 'dampers' && PARTS[k].family === 'hd')
  const fitted = { springsFront: hdSprings, springsRear: hdSprings, dampersFront: hdDampers, dampersRear: hdDampers, lift: 'liftKit', tireFL: 'tireOffroad', tireFR: 'tireOffroad', tireRL: 'tireOffroad', tireRR: 'tireOffroad' }
  const r = by(prepLines({ ...base, fitted }))
  ok(r.suspension.met && r.lift.met && r.tires.met, 'HD springs + shocks, lift kit, four all-terrain tires: met')
  const one = by(prepLines({ ...base, fitted: { ...fitted, tireRR: 'tireStandard' } }))
  ok(one.tires.met === false && one.tires.note.includes('1'), 'one stock tire: not met, names 1')
}
console.log('§3 condition, fuel, food, rest thresholds')
{
  ok(by(prepLines({ ...base, cond: { ...cond(), tireRL: PREP.condMin - 0.01 } })).tireCond.met === false, 'the worst tire under the threshold: not met')
  ok(by(prepLines({ ...base, cond: { ...cond(), engine: PREP.condMin } })).engine.met === true, 'engine exactly at the threshold: met')
  ok(by(prepLines({ ...base, cond: cond(0.3) })).body.met === false, 'worn body: not met')
  const need = (2 * 9 + 2) / PREP.kmPerGal + PREP.reserveGal
  ok(by(prepLines({ ...base, fuelGal: need + 0.01 })).fuel.met && !by(prepLines({ ...base, fuelGal: need - 0.01 })).fuel.met, 'fuel flips at the computed need')
  ok(!by(prepLines({ ...base, fedLeftH: 1 })).food.met, 'little food left: not met')
  ok(!by(prepLines({ ...base, energyH: 1.5 })).rest.met, 'less energy than the run needs: not met')
  ok(by(prepLines({ ...base, hour: 5, energyH: 16 })).rest.met, 'full energy waiting 1.5 h to the start hour: still met')
  ok(!by(prepLines({ ...base, hour: 0.5, energyH: 7 })).rest.met, 'waiting 6 h to the start hour eats the energy: not met')
}
process.exit(fail)
