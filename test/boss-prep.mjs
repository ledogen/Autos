// test/boss-prep.mjs — FEAT-326 slice 11 gate: the preparation card's list (src/boss-prep.js) reads live state.
// Run: node test/boss-prep.mjs
import { prepLines, PREP, V6_HP, peakHp, BOSS_LOAD } from '../src/boss-prep.js'
import { FREIGHT } from '../data/freight.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { existsSync } from 'node:fs'
import { engineFor } from '../src/parts.js'
import { PARTS } from '../data/parts.js'

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const cond = (v = 1) => Object.fromEntries(['tireFL', 'tireFR', 'tireRL', 'tireRR', 'engine', 'armorFront', 'armorLeft', 'armorRight', 'armorRear'].map(k => [k, v]))
const base = { fitted: {}, cond: cond(), fuelGal: 16, tankGal: 16.5, fedLeftH: 8, energyH: 16, startH: 8.5, endH: 21.3, charges: 18 }
const by = (rows) => Object.fromEntries(rows.map(r => [r.id, r]))

console.log('§1 stock truck, full tank, fed and rested')
{
  const r = by(prepLines(base))
  ok(r.suspension.met === false && r.lift.met === false && r.tires.met === false, 'stock suspension, no lift, stock tires: not met')
  ok(r.tireCond.met && r.engine.met && r.body.met && r.fuel.met && r.food.met && r.rest.met, 'condition, fuel, food, rest met')
  ok(r.power.met === true && Math.abs(V6_HP - 157) < 5, `the stock V6 meets the power row (${V6_HP.toFixed(0)} hp)`)
  ok(r.charges.met === null && r.charges.text.includes('18'), 'the charges row is information, names 18')
  ok(prepLines(base).length === 11, 'eleven rows')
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
  const offS = Object.keys(PARTS).find(k => PARTS[k].slot === 'springs' && PARTS[k].family === 'offroad')
  const offD = Object.keys(PARTS).find(k => PARTS[k].slot === 'dampers' && PARTS[k].family === 'offroad')
  ok(by(prepLines({ ...base, fitted: { springsFront: offS, springsRear: offS, dampersFront: offD, dampersRear: offD } })).suspension.met, 'DEC-529: off-road springs + shocks: met')
}
console.log('§2b DEC-529 power: the truck own figure against the V6')
{
  const i4 = by(prepLines({ ...base, fitted: { engine: 'engineI4' } }))
  ok(i4.power.met === false, `the stock I4 (${peakHp(engineFor({ engine: 'engineI4' })).toFixed(0)} hp) falls short`)
  const boost = Object.keys(PARTS).filter(k => PARTS[k].torque && PARTS[k].slot)
  const sockets = {}; for (const k of boost) sockets[PARTS[k].slot] ??= k
  const up = { engine: 'engineI4', ...sockets }, hp = peakHp(engineFor(up))
  ok(by(prepLines({ ...base, fitted: up })).power.met === (hp >= V6_HP - 0.5), `an upgraded I4 (${hp.toFixed(0)} hp) is judged on its own figure`)
  ok(hp >= V6_HP, 'an I4 with every power mod reaches the V6')
}
console.log('§3 condition, fuel, food, rest thresholds')
{
  ok(by(prepLines({ ...base, cond: { ...cond(), tireRL: PREP.condMin - 0.01 } })).tireCond.met === false, 'the worst tire under the threshold: not met')
  ok(by(prepLines({ ...base, cond: { ...cond(), engine: PREP.condMin } })).engine.met === true, 'engine exactly at the threshold: met')
  ok(by(prepLines({ ...base, cond: cond(0.3) })).body.met === false, 'worn body: not met')
  const need = PREP.fuelFrac * base.tankGal
  ok(by(prepLines({ ...base, fuelGal: need + 0.01 })).fuel.met && !by(prepLines({ ...base, fuelGal: need - 0.01 })).fuel.met, 'DEC-529: fuel flips at three-quarters of the tank')
  ok(!by(prepLines({ ...base, fedLeftH: 1 })).food.met, 'little food left: not met')
  ok(!by(prepLines({ ...base, energyH: 1.5 })).rest.met, 'less energy than the run needs: not met')
  ok(by(prepLines({ ...base, energyH: 12.9 })).rest.met && !by(prepLines({ ...base, energyH: 12.7 })).rest.met, 'DEC-529: energy (frozen through the wait) against the run, start to 21:18')
}
console.log('§4 DEC-532: the boss run\'s load')
{
  const row = FREIGHT[BOSS_LOAD], pm = row && PROP_MODELS[row.model]
  ok(row?.massKg === 300, `the load is 300 kg (${row?.massKg})`)
  ok(!!pm && existsSync(new URL(`../${pm.url}`, import.meta.url)) && pm.floorSeated === true, `its model ${pm?.url} is on disk, floor-seated around the wheelhouses`)
}
process.exit(fail)
