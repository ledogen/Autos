// test/boss-prep.mjs — FEAT-326 slice 11 gate: the preparation card's list (src/boss-prep.js) reads live state.
// Run: node test/boss-prep.mjs
import { prepLines, partRows, crewRows, onCrewList, PREP, PREP_TEXT, V6_HP, peakHp, BOSS_LOAD } from '../src/boss-prep.js'
import { FREIGHT } from '../data/freight.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { existsSync } from 'node:fs'
import { engineFor } from '../src/parts.js'
import { PARTS, SLOTS, stockPart, socketsFor } from '../data/parts.js'
import { readFileSync } from 'node:fs'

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
console.log('§5 the list is told early: on every visit, and in the corner box after the first')
{
  const i4 = { engine: 'engineI4' }, at = (offer, fitted = i4, seen = true) => ({ seen, offer, fitted })
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  ok(main.includes("['deeds', 'offer'].includes(_campOffer()) ? _prepHtml(false) : ''"), 'the camp card draws the list below six deeds and at six')
  ok(/without/.test(PREP_TEXT.advice) && main.includes('${T.advice}'), `the card says the list is advice: "${PREP_TEXT.advice}"`)
  ok(/any engine/.test(PREP_TEXT.power.rec) && by(prepLines({ ...base, fitted: i4 })).power.text.includes('157 hp'), `DEC-529: "${by(prepLines({ ...base, fitted: i4 })).power.text}"`)
  ok(main.includes("+ '</div>'\n    + (foot ? "), 'the window line and the deeds still needed stand under the list, never in it')
  for (const o of ['deeds', 'offer']) ok(crewRows(at(o)).filter(r => !r.met).length === 4 && crewRows(at(o)).every(r => r.short && !/[{}$]/.test(r.short)), `the box holds the four unmet rows with the camp at "${o}", no price: ${crewRows(at(o)).map(r => r.short).join(' | ')}`)
  ok(crewRows(at('deeds', i4, false)).length === 0 && crewRows(at('taken')).length === 0 && crewRows(at('done')).length === 0, 'none before the first visit, none once the run is taken')
  ok(main.includes("if (!goal || o === 'taken' || o === 'done' || _tutDrive()) return ''") && main.includes("+ _crewHtml() + '</span>'"), 'the sixth deed no longer blanks the box')
  ok(crewRows(at('offer')).map(r => r.met).join() === prepLines({ ...base, fitted: i4 }).slice(0, 4).map(r => r.met).join(), 'the box and the card read one rule')
}
console.log('§6 the tag agrees with the list, for every part on several trucks')
{
  const D = { springsFront: 'springsOffroad', springsRear: 'springsHD', dampersFront: 'dampersOffroad', dampersRear: 'dampersOffroad' }, T4 = ['tireFL', 'tireFR', 'tireRL', 'tireRR']
  const trucks = [{ engine: 'engineI4' }, { engine: 'engineI4', cams: 'camsMod', springsFront: 'springsHD', tireFL: 'tireOffroad' }, { ...D, lift: 'liftKit' }, { ...D, engine: 'engineI4', chip: 'chipRace', exhaust: 'exhaustRace', cams: 'camsMod', intake: 'intakeMod' }]
  const hp = (f) => peakHp(engineFor({ ...f, engine: f.engine ?? 'engineStock' }))
  let n = 0, tagged = 0; const bad = []
  for (const f of trucks) for (const id of Object.keys(PARTS)) {
    const c = { seen: true, offer: 'deeds', fitted: f }, was = prepLines({ ...base, fitted: f }).slice(0, 4), tag = onCrewList(id, c)
    const p = PARTS[id], unmet = Object.fromEntries(was.map(r => [r.id, !r.met])), rough = ['hd', 'offroad'].includes(p.family)
    const empty = socketsFor(id).some(k => !['hd', 'offroad'].includes(PARTS[f[k] ?? stockPart(k)].family)), noAT = socketsFor(id).some(k => PARTS[f[k] ?? stockPart(k)].family !== 'offroad')
    const want = (unmet.suspension && ['springs', 'dampers'].includes(p.slot) && rough && empty) || (unmet.lift && id === 'liftKit')
      || (unmet.tires && p.slot === 'tire' && p.family === 'offroad' && !p.mounted && noAT) || (unmet.power && SLOTS[p.slot] && socketsFor(id).length === 1 && hp({ ...f, [p.slot]: id }) > hp(f))
    const flips = socketsFor(id).some(k => prepLines({ ...base, fitted: { ...f, [k]: id } }).slice(0, 4).some((r, i) => r.met && !was[i].met))
    n++; if (tag) tagged++
    if (tag !== !!want || (flips && !tag)) bad.push(`${id} on ${JSON.stringify(f)}: tag ${tag}, wanted ${!!want}, flips ${flips}`)
    if (onCrewList(id, { ...c, seen: false }) || onCrewList(id, { ...c, offer: 'taken' })) bad.push(`${id}: tagged before the first visit or after the run is taken`)
  }
  ok(!bad.length && tagged > 10, `${n} part-and-truck pairs, ${tagged} tagged, ${bad.length} disagree ${bad.slice(0, 3).join('; ')}`)
  ok(onCrewList('engineStock', { seen: true, offer: 'deeds', fitted: trucks[0] }) && !onCrewList('camsMod', { seen: true, offer: 'deeds', fitted: trucks[1] }), 'the V6 is tagged on the four-cylinder; cams already fitted are not')
}
process.exit(fail)
