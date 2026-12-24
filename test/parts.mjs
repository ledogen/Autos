// test/parts.mjs — SM-3 parts gate.
//
// Pins the parts system's contract (data/parts.js, src/parts.js):
//   1. Catalog shape: every kind of part has exactly one STOCK part, and its patch equals RANGER_PARAMS
//      — so swapping back to stock restores the factory truck exactly. Every part of a kind patches the
//      same keys; no two kinds share a key (or one socket's fit would clobber another's). Every socket
//      covers at most one damage track — a part is what the durability system tracks (owner, 2026-10-20).
//   2. start() fits stock in every socket, new.
//   3. fit() lays the patch over params, returns what came off with its wear, sets the socket's track
//      to the incoming part's condition (new = 1, used = carried), and sets its family's durability —
//      a heavy-duty spring loses half as much to the same insult. A part refuses a socket it doesn't fit.
//      One spring (shock) part fits either axle and writes only that axle's values (FEAT-176).
//      The spare is carried, never fitted as itself: what it is mounted on must fit.
//   4. Tires are single, per corner: one sport tire changes that wheel's grip only, goes on holding
//      air, and the tire that came off reports its puncture.
//   5. Load ratings: the weakest part sets the limits, so one heavy-duty axle or three load-range
//      tires move nothing and the full §3f package does.
//   6. Ride height: sport springs sit 30 mm under stock with 30 mm less bump travel at rest, and stack
//      with the lift kit instead of overwriting it (owner, 2026-10-22).
//
// Pure node: no THREE, no DOM.
import { readFileSync } from 'node:fs'
import { stepDrivetrain, engineTorqueAt, revLimiterCut } from '../src/drivetrain.js'
import { PARTS, SLOTS, FAMILY_DURABILITY, takes, socketsFor, partChoices, stockPart } from '../data/parts.js'
import { REWARD_LIST, rewardsIn } from '../src/offer-board.js'
import { REWARD_CATS } from '../data/offers.js'
import { SOLD, TIER } from '../data/shop-stock.js'   // FEAT-378: what the auto shop sells, and how
import { RARITY_COLOR } from '../src/ui-colors.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'
import { PartsSystem, runParts, engineFor } from '../src/parts.js'
import { dynoHtml, dynoCurve, dynoScale, isPowerMod, hpFigure, peakHp, DYNO_BOX, DYNO_STEP_RPM } from '../src/dyno.js'
import { NM_TO_LBFT, KW_TO_HP } from '../src/units.js'
import { DamageModel } from '../src/damage.js'
import { truckConfig, massLimits } from '../src/load-verdict.js'
import { ENGINES } from '../data/engines.js'
import { putTruck, loadTruck } from '../src/save.js'
import { makeIgnitionState, RUNNING } from '../src/ignition.js'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const keys = (id) => Object.keys(PARTS[id].patch).sort().join()

// ── 1. Catalog shape ──────────────────────────────────────────────────────────────────────────
const owner = {}
for (const kind of new Set(Object.keys(SLOTS).map(takes))) {
  const ids = Object.keys(PARTS).filter(id => PARTS[id].slot === kind)
  const stock = ids.filter(id => PARTS[id].stock)
  check(`${kind}: exactly one stock part`, stock.length === 1, stock.join())
  const off = stock[0] && Object.entries(PARTS[stock[0]].patch).filter(([k, v]) => RANGER_PARAMS[k] !== v)
  check(`${kind}: stock patch equals RANGER_PARAMS`, off && off.length === 0, JSON.stringify(off))
  const odd = ids.filter(id => keys(id) !== keys(ids[0]))
  check(`${kind}: every part patches the same keys`, odd.length === 0, odd.join())
  for (const k of Object.keys(PARTS[ids[0]].patch)) {
    check(`key ${k} belongs to one kind`, !owner[k] || owner[k] === kind, `${owner[k]} and ${kind}`)
    owner[k] = kind
  }
}
for (const [s, def] of Object.entries(SLOTS)) check(`${s}: at most one track`, def.tracks.length <= 1)
for (const [id, p] of Object.entries(PARTS)) {
  // The mounted spare fits nothing as itself: its tire and its wheel each must.
  const fits = p.mounted ? Object.values(p.mounted).every(m => socketsFor(m).length > 0) : socketsFor(id).length > 0
  check(`${id}: fits a socket, known family and rarity`, fits && p.family in FAMILY_DURABILITY && p.rarity in RARITY_COLOR)
  check(`${id}: a tire carries grip, nothing else does`, (p.slot === 'tire') === (typeof p.grip === 'number'))
  check(`${id}: desc carries no digit (SM-INV-10)`, !/\d/.test(p.desc), p.desc)
  // FEAT-400: a real part that can replace another kind says what fitting it changes
  const kinds = Object.values(PARTS).filter(q => q.slot === p.slot && !q.mounted).length
  check(`${id}: a feel line exactly where fitting it can change something, no digits`, !!p.feel === (p.price > 0 && !p.mounted && kinds > 1) && !/\d/.test(p.feel ?? ''), p.feel)
}
{
  // FEAT-400: the flywheel's `manualOnly` is the drivetrain's truth: the automatic step never reads the engine's inertia
  const dt = readFileSync(new URL('../src/drivetrain.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''), at = dt.indexOf('function stepManual')
  check('flywheelLight: only the manual box reads engineInertia', at > 0 && !dt.slice(0, at).includes('engineInertia') && dt.slice(at).includes('engineInertia') && Object.entries(PARTS).every(([, p]) => !!p.manualOnly === !!(p.inertiaX && !p.torque)))
}

// ── 2. start() ────────────────────────────────────────────────────────────────────────────────
const params = { ...RANGER_PARAMS }
const damage = new DamageModel({ params })
let changes = 0
const parts = new PartsSystem({ params, damage, onChange: () => { changes++ } })
damage.set('springFront', 0.3)
parts.start()
check('start(): stock tires on every corner, stock grip', ['tireFL', 'tireFR', 'tireRL', 'tireRR'].every(c => runParts.fitted[c] === 'tireStandard')
  && params._tireGrip.every(g => g === 1))
check('start(): every socket filled with its stock part', Object.keys(SLOTS).every(s => PARTS[runParts.fitted[s]]?.stock))
check('start(): tracks new', damage.get('springFront') === 1)
check('start(): one onChange', changes === 1, changes)

// ── 3. fit() ──────────────────────────────────────────────────────────────────────────────────
damage.set('springRear', 0.4)
const off = parts.fit('springsHD', null, 'springsRear')
check('fit: patch lands on params', params.suspensionStiffnessRear === 52000 && params.suspensionStiffnessFront === 33000)
check('fit: returns the outgoing part with its wear', off.id === 'springsOEM' && off.cond === 0.4, JSON.stringify(off))
check('fit: the new part is new', damage.get('springRear') === 1)
damage.wear('springRear', 0.1, 1)
check('fit: heavy-duty durability halves the wear', Math.abs(damage.get('springRear') - (1 - 0.1 / FAMILY_DURABILITY.hd)) < 1e-12,
  damage.get('springRear'))
parts.fit('springsOEM', off.cond, 'springsRear')
check('fit: a used part brings its wear back', damage.get('springRear') === 0.4)
check('fit: back to stock restores the factory rate', params.suspensionStiffnessRear === RANGER_PARAMS.suspensionStiffnessRear)
check('fit: unknown id refused', parts.fit('nope') === null)
check('fit: a spring needs its axle named', parts.fit('springsHD') === null)
check('fit: a spring refuses a shock socket', parts.fit('springsHD', null, 'dampersFront') === null)
parts.fit('springsHD', null, 'springsFront')
check('fit: the same spring on the front writes the front rate only (FEAT-176)', params.suspensionStiffnessFront === 46000
  && params.suspensionStiffnessRear === RANGER_PARAMS.suspensionStiffnessRear, `${params.suspensionStiffnessFront} / ${params.suspensionStiffnessRear}`)
parts.fit('springsOEM', null, 'springsFront')
check('fit: a tire needs its corner', parts.fit('tireSport') === null)

// ── 4. One tire, one corner ───────────────────────────────────────────────────────────────────
damage.flat[2] = true; damage.set('tireRL', 0.5)
const tire = parts.fit('tireSport', null, 'tireRL')
check('the flat comes off as itself, flat, with its wear', tire.id === 'tireStandard' && tire.flat && tire.cond === 0.5, JSON.stringify(tire))
check('the sport tire holds air, new', !damage.flat[2] && damage.get('tireRL') === 1)
check('only that wheel grips harder', params._tireGrip.join() === [1, 1, PARTS.tireSport.grip, 1].join(), params._tireGrip.join())
damage.publish(params)
check('…and physics sees it', params._tireMuScale[2] > params._tireMuScale[0], params._tireMuScale.join())

// ── 5. Load ratings — the weakest part sets the limits ────────────────────────────────────────
const limits = () => massLimits(truckConfig(DEFAULT_VEHICLE_MODEL, parts.loadUpgrades()))
parts.start()
const stock = limits()
check('stock limits are the manufacturer\'s', stock.softKg === 570 && stock.hardKg === 820, JSON.stringify(stock))
for (const s of ['springsFront', 'springsRear']) parts.fit('springsHD', null, s)
for (const s of ['dampersFront', 'dampersRear']) parts.fit('dampersHD', null, s)
for (const c of ['tireFL', 'tireFR', 'tireRL']) parts.fit('tireLT', null, c)
check('three load-range tires move nothing', limits().softKg === 570, JSON.stringify(limits()))
parts.fit('tireLT', null, 'tireRR')
check('the full package raises both limits', limits().softKg === 800 && limits().hardKg === 1100, JSON.stringify(limits()))
parts.fit('dampersOEM', null, 'dampersRear')
check('one stock shock axle pulls them back', limits().softKg === 570, JSON.stringify(limits()))

// ── 6. Ride height — lowering springs stack with the lift ─────────────────────────────────────
// Static ride per axle (suspension.js computeStaticEquilibrium's geometry, the terms that change).
const sag = (ax) => params.mass * params['weight' + ax] / 2 * 9.81 / params['suspensionStiffness' + ax] + params['suspensionSpringFree' + ax]
const ride = (ax) => params['suspensionRestLength' + ax] - sag(ax) - params['suspensionBodyOffset' + ax]
const bump = (ax) => params['suspensionTravel' + ax] - sag(ax)
parts.start()
const at = (f) => ({ Front: f('Front'), Rear: f('Rear') })
const stockRide = at(ride), stockBump = at(bump)
parts.fit('springsSport', null, 'springsFront'); parts.fit('springsSport', null, 'springsRear')
for (const ax of ['Front', 'Rear']) {
  check(`sport springs: ${ax} sits 30 mm low`, Math.abs(stockRide[ax] - ride(ax) - 0.03) < 0.001, (stockRide[ax] - ride(ax)).toFixed(4))
  check(`sport springs: ${ax} has 30 mm less bump travel`, Math.abs(stockBump[ax] - bump(ax) - 0.03) < 0.001, (stockBump[ax] - bump(ax)).toFixed(4))
}
parts.fit('liftKit')
check('lift kit over sport springs: both count', params.suspensionTravelFront === PARTS.liftKit.patch.suspensionTravelFront - PARTS.springsSport.drop.Front
  && params.suspensionRestLengthRear === PARTS.liftKit.patch.suspensionRestLengthRear - PARTS.springsSport.drop.Rear)
parts.fit('springsOEM', null, 'springsFront'); parts.fit('springsOEM', null, 'springsRear'); parts.fit('liftNone')
check('back to stock restores the factory geometry', ['RestLength', 'Travel', 'BodyOffset'].every(k =>
  ['Front', 'Rear'].every(ax => params['suspension' + k + ax] === RANGER_PARAMS['suspension' + k + ax])))

// FEAT-331 (DEC-518): the off-road springs are softer at factory height; the off-road shocks add droop only, and stack
// with the lift. Static droop = the strut's compression at rest (sag here: full extension is 0).
{
  const both = (id) => { parts.fit(id, null, PARTS[id].slot + 'Front'); parts.fit(id, null, PARTS[id].slot + 'Rear') }
  const droop = (ax) => sag(ax)
  both('springsOffroad')
  const springDroop = at(droop)   // the shocks' droop is measured on the springs they come with
  check('off-road springs: off-road family, the softer rate on both axles', PARTS.springsOffroad.family === 'offroad'
    && params.suspensionStiffnessFront === 28000 && params.suspensionStiffnessRear === 28000
    && params.suspensionStiffnessFront < RANGER_PARAMS.suspensionStiffnessFront)
  for (const ax of ['Front', 'Rear']) {
    check(`off-road springs: ${ax} keeps the factory ride height and bump travel`, Math.abs(ride(ax) - stockRide[ax]) < 0.001
      && Math.abs(bump(ax) - stockBump[ax]) < 0.001, `${(ride(ax) - stockRide[ax]).toFixed(4)}`)
    check(`off-road springs: ${ax} preloaded at full droop`, params['suspensionSpringFree' + ax] === -PARTS.springsOffroad.freeLength[ax])
  }
  both('dampersOffroad')
  check('off-road shocks: off-road family, their valving', PARTS.dampersOffroad.family === 'offroad'
    && params.suspensionDampingFront === PARTS.dampersOffroad.patch.suspensionDampingFront
    && params.suspensionDampingRear === PARTS.dampersOffroad.patch.suspensionDampingRear)
  for (const ax of ['Front', 'Rear']) {
    const d = PARTS.dampersOffroad.droop[ax]
    check(`off-road shocks: ${ax} adds its droop and nothing else`, Math.abs(droop(ax) - springDroop[ax] - d) < 1e-9
      && Math.abs(ride(ax) - stockRide[ax]) < 0.001 && Math.abs(bump(ax) - stockBump[ax]) < 0.001, `${(droop(ax) - springDroop[ax]).toFixed(4)}`)
  }
  parts.fit('liftKit')
  check('lift kit over the off-road pair: the lift\'s bump travel and the shocks\' droop both count',
    ['Front', 'Rear'].every(ax => Math.abs(bump(ax) - stockBump[ax] - (PARTS.liftKit.patch['suspensionTravel' + ax] - PARTS.liftNone.patch['suspensionTravel' + ax])) < 0.001
      && Math.abs(droop(ax) - springDroop[ax] - PARTS.dampersOffroad.droop[ax]) < 1e-9))
  const snap = parts.snapshot()
  both('springsOEM'); parts.restore(snap)
  check('a shop preview put back restores the springs\' free length', params.suspensionSpringFreeFront === PARTS.dampersOffroad.droop.Front - PARTS.springsOffroad.freeLength.Front)
  both('springsOEM'); both('dampersOEM'); parts.fit('liftNone')
  check('off-road pair and lift off: back to the factory truck exactly', ['StiffnessFront', 'StiffnessRear', 'DampingFront', 'DampingRear',
    'RestLengthFront', 'RestLengthRear', 'TravelFront', 'TravelRear', 'BodyOffsetFront', 'BodyOffsetRear', 'SpringFreeFront', 'SpringFreeRear']
    .every(k => params['suspension' + k] === RANGER_PARAMS['suspension' + k]))
}

// ── 5. FEAT-207: the axle ratio reaches the drivetrain through `finalDrive`, wheel torque scales with it ─────
{
  const torque = () => {   // wheel speed ∝ 1/ratio keeps engine rpm (so engine torque) identical across ratios
    const w = 40 * 3.73 / params.finalDrive
    const vs = { throttle: 1, brake: 0, wheelOmega: [w, w, w, w], drivetrain: { engineRPM: 4000, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 1 } }
    stepDrivetrain(vs, params, 1 / 60, w * params.wheelRadius)
    return params._driveTorque[2] + params._driveTorque[3]
  }
  check('axle: the stock ratio is the factory 3.73', params.finalDrive === RANGER_PARAMS.finalDrive && params.finalDrive === 3.73)
  const t0 = torque()
  parts.fit('axle410', null, 'axle')
  check('axle: 4.10 sets finalDrive and saves with the truck', params.finalDrive === 4.10 && runParts.fitted.axle === 'axle410')
  check('axle: wheel torque scales by 4.10 / 3.73', Math.abs(torque() / t0 - 4.10 / 3.73) < 1e-3, `${torque() / t0}`)
  parts.fit('axle373', null, 'axle')
  check('axle: back to stock restores 3.73', params.finalDrive === 3.73)
}

// ── 7. FEAT-222: the debug part selector fits through the same fit() — every choice is accepted ─────
{
  parts.start()
  let bad = ''
  for (const socket of Object.keys(SLOTS)) for (const id of partChoices(socket)) {
    const off = parts.fit(id, 1, socket)   // exactly the call debug.js makes
    const patched = Object.entries(PARTS[id].patch).every(([k, v]) => params[k] === v || /(Front|Rear)$/.test(k))
    if (!off || runParts.fitted[socket] !== id || !patched) bad += ` ${socket}:${id}`
  }
  check('debug selector: every offered part fits its socket like the shop', !bad, bad)
  const offered = new Set(Object.keys(SLOTS).flatMap(partChoices))
  const missing = Object.keys(PARTS).filter(id => !PARTS[id].mounted && !offered.has(id))
  check('debug selector: every fittable part is offered', !missing.length, missing.join())
  parts.start()
}

// ── 8. FEAT-325 (arc trial): the engine is a fitted part, the power mods carry over a swap, a save keeps both ─────
{
  const peak = () => Math.max(...params.engineTorqueCurve.map(([, t]) => t))
  const at = (rpm) => engineTorqueAt(rpm, params.engineTorqueCurve)
  parts.start()
  check('engine: the stock part is the V6, its curve untouched', params.engine === 'vulcan30' && peak() === 250
    && params.engineInertia === ENGINES.vulcan30.engineInertia)
  parts.fit('engineI4', null, 'engine')
  check('engine: the I4 fits, detuned 10 % (209 → 188.1 N·m)', params.engine === 'duratec23' && params.cylinders === 4
    && Math.abs(peak() - 209 * 0.9) < 1e-9, `${peak()}`)
  for (const id of ['exhaustMod', 'chipTune', 'flywheelLight']) parts.fit(id)
  const i4 = at(3750)
  check('mods: exhaust × chip compound on the I4 (+5 % × +5 %)', Math.abs(i4 - 209 * 0.9 * 1.05 * 1.05) < 1e-9, `${i4}`)
  parts.fit('engineStock', null, 'engine')
  check('mods: they carry over the V6 swap', runParts.fitted.exhaustMod === undefined && runParts.fitted.exhaust === 'exhaustMod'
    && Math.abs(at(3750) - 250 * 1.05 * 1.05) < 1e-9 && Math.abs(params.engineInertia - ENGINES.vulcan30.engineInertia * 0.75) < 1e-12, `${at(3750)}`)
  parts.fit('turbo')
  check('turbo: nothing at 1500 rpm, +30 % from 3000', Math.abs(at(1500) / engineTorqueAt(1500, ENGINES.vulcan30.engineTorqueCurve) - 1.05 * 1.05) < 1e-9
    && Math.abs(at(3750) - 250 * 1.05 * 1.05 * 1.30) < 1e-9)
  const want = JSON.stringify([params.engine, params.engineTorqueCurve, params.engineInertia, params.engineRedlineRPM])
  const mem = new Map(), st = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) }
  putTruck({ parts: parts.snapshot(), gearbox: 'auto' }, st)
  const p2 = { ...RANGER_PARAMS }, ps2 = new PartsSystem({ params: p2, damage: new DamageModel({ params: p2 }) })
  ps2.start(); ps2.restore(loadTruck(0, st).parts)
  check('save: a saved truck restores its engine and its mods (the chip tune\'s limiter too, 5850)', p2.engineRedlineRPM === 5850
    && JSON.stringify([p2.engine, p2.engineTorqueCurve, p2.engineInertia, p2.engineRedlineRPM]) === want)
  parts.start()
  check('engine: back to stock puts the V6 curve back exactly', JSON.stringify(params.engineTorqueCurve.filter(([r]) => ENGINES.vulcan30.engineTorqueCurve.some(([q]) => q === r)))
    === JSON.stringify(ENGINES.vulcan30.engineTorqueCurve))
}

// ── 9. FEAT-189: the exhaust ladder's last two rungs and the race ECU — shelf, gates, one per socket, peak power ─────
{
  const SPEC = {   // owner, 2026-11-08 (FEAT-189's table): gain at the peak, price, rank gates
    exhaustHeaders: { slot: 'exhaust', gain: 0.08, price: 15, gates: 'C,B' },
    exhaustRace:    { slot: 'exhaust', gain: 0.12, price: 35, gates: 'A,S' },
    chipRace:       { slot: 'chip',    gain: 0.08, price: 35, gates: 'A,S' },
  }
  const RPM_STEP = 10
  // Peak power of the fitted curve, idle to redline (the limiter cuts above): { kW, hp, rpm }.
  const peakPower = () => {
    let best = { kW: 0, rpm: 0 }
    for (let r = params.engineIdleRPM; r <= params.engineRedlineRPM; r += RPM_STEP) {
      const kW = engineTorqueAt(r, params.engineTorqueCurve) * r * Math.PI / 30 / 1000
      if (kW > best.kW) best = { kW, rpm: r }
    }
    return { ...best, hp: best.kW / 0.7457 }
  }
  const row = (label, p, base) => console.log(`       ${label.padEnd(34)} ${p.hp.toFixed(1).padStart(6)} hp @ ${p.rpm} rpm  ×${(p.kW / base.kW).toFixed(4)}`)
  for (const [engine, part] of [['V6', 'engineStock'], ['I4', 'engineI4']]) {
    parts.start(); parts.fit(part, null, 'engine')
    const base = peakPower()
    console.log(`       ── ${engine} peak power (measured, ${RPM_STEP} rpm grid) ──`)
    row('stock', base, base)
    for (const [id, s] of Object.entries(SPEC)) {
      parts.fit(id)
      const p = peakPower()
      row(PARTS[id].name, p, base)
      if (engine === 'V6') check(`${id}: peak power ×${1 + s.gain} on the stock V6`, Math.abs(p.kW / base.kW - (1 + s.gain)) < 1e-9, `${p.kW / base.kW}`)
      parts.fit(stockPart(s.slot))
    }
    // The best stack the sockets allow: race exhaust, intake, cams, race ECU, turbo (the light flywheel adds no power).
    const stack = ['exhaustRace', 'intakeMod', 'camsMod', 'chipRace', 'turbo']
    for (const id of stack) parts.fit(id)
    const p = peakPower()
    row('best stack (' + stack.length + ' mods)', p, base)
    if (engine === 'V6') check('best stack: the gains multiply at the peak (1.12 × 1.04 × 1.08 × 1.08 × 1.30)',
      Math.abs(p.kW / base.kW - 1.12 * 1.04 * 1.08 * 1.08 * 1.30) < 1e-9, `${p.kW / base.kW}`)
  }
  parts.start()
  for (const [id, s] of Object.entries(SPEC)) {
    const p = PARTS[id]
    check(`${id}: in the ${s.slot} socket, $${s.price}`, p?.slot === s.slot && p.price === s.price && SLOTS[s.slot].mod)
    const w = REWARD_LIST.find(r => r.id === id)
    check(`${id}: a reward at ${s.gates}, power-mod category`, w?.gates.join() === s.gates && w.cat === 'powerMod', JSON.stringify(w))
    check(`${id}: on the auto shop's shelf (FEAT-378: an upgrade)`, SOLD.autoShop[id] in TIER.days)
  }
  // DEC-595 (owner 2026-12-02): "office should not provide power mods. gas station auto shop residence motorist and larry yes".
  // Every power mod (a part with a torque gain or an inertia factor) is given by exactly those five, the residence as its garage pull.
  const mods = Object.keys(PARTS).filter(id => (PARTS[id].torque || PARTS[id].inertiaX) && REWARD_LIST.some(w => w.id === id))
  const giversOf = (id) => Object.entries(REWARD_CATS).filter(([, c]) => rewardsIn([...c.cats, ...(c.rare ?? [])], 24 * 30).some(w => w.id === id)).map(([k]) => k).sort().join()
  const WANT = 'autoShop,gasStation,larrysHouse,residence,strandedMotorist'
  const wrong = mods.filter(id => giversOf(id) !== WANT)
  check(`DEC-595: all ${mods.length} power mods are given by ${WANT} and nobody else (not the office)`, mods.length === 10 && !wrong.length,
    wrong.map(id => id + ': ' + giversOf(id)).join('; '))
  check('DEC-595: the office still gives its other engine-bay rewards (stop-leak, air filter, radiator, headlight)',
    ['stopLeak', 'airFilterStock', 'radiatorStock', 'headlightStock'].every(id => giversOf(id).split(',').includes('office')))
  // One exhaust, one ECU: a fit swaps out what the socket held.
  parts.fit('exhaustMod'); const offE = parts.fit('exhaustHeaders'); const offE2 = parts.fit('exhaustRace')
  parts.fit('chipTune'); const offC = parts.fit('chipRace')
  check('one exhaust at a time: sport → headers → race each swap the last out', offE.id === 'exhaustMod' && offE2.id === 'exhaustHeaders'
    && runParts.fitted.exhaust === 'exhaustRace')
  check('one ECU at a time: the race ECU swaps the chip tune out', offC.id === 'chipTune' && runParts.fitted.chip === 'chipRace')
  check('one ECU at a time: only its gain is in the curve', Math.abs(engineTorqueAt(3750, params.engineTorqueCurve) - 250 * 1.08 * (1 + engineTorqueAt(3750, PARTS.exhaustRace.torque))) < 1e-9)
  parts.start()
}

// ── 10. FEAT-189 (DEC-595): the per-mod redline — chip tune +350, cams +250, race ECU +750 on the engine's limiter ─────────
{
  const SPEC = { chipTune: 350, camsMod: 250, chipRace: 750 }   // owner, 2026-11-08 (FEAT-189's table)
  for (const [id, up] of Object.entries(SPEC)) check(`${id}: redline +${up} rpm`, PARTS[id].redlineRpm === up)
  parts.start()
  check('stock V6: the limiter at 5500, untouched', params.engineRedlineRPM === 5500 && params.engineRedlineRPM === ENGINES.vulcan30.engineRedlineRPM)
  parts.fit('chipTune')
  check('chip tune: V6 limiter 5850', params.engineRedlineRPM === 5850)
  parts.fit('chipRace'); parts.fit('camsMod')
  check('race ECU + cams: V6 limiter 6500 (one ECU: the chip tune\'s +350 went with it)', params.engineRedlineRPM === 6500, `${params.engineRedlineRPM}`)
  // The drivetrain's limiter reads it: full torque at the new redline, half 100 rpm past it, none 200 past.
  const T = (r) => engineTorqueAt(r, params.engineTorqueCurve) * revLimiterCut(r, params.engineRedlineRPM)
  check('limiter: the extended curve is read to 6500, cut to half at 6600 and to nothing at 6700',
    T(6500) > 0 && Math.abs(T(6600) / engineTorqueAt(6600, params.engineTorqueCurve) - 0.5) < 1e-12 && T(6700) === 0)
  check('extended curve: the V6 past 5800 is the carried-on fall (× the mods), not flat',
    Math.abs(engineTorqueAt(6250, params.engineTorqueCurve) / engineTorqueAt(6250, ENGINES.vulcan30.engineTorqueCurve) - 1.08 * 1.08) < 1e-9
    && engineTorqueAt(6250, ENGINES.vulcan30.engineTorqueCurve) < 150)
  parts.fit('engineI4', null, 'engine')
  check('I4 with race ECU + cams: limiter 7250', params.engineRedlineRPM === 7250)
  parts.start()
  check('back to stock: the limiter back to 5500', params.engineRedlineRPM === 5500)
}

// ── 11. FEAT-189 (DEC-595), FEAT-411: the shop's dyno sheet plots the drivetrain's own torque — read the plotted points back.
//        "now" is the whole fitted set and "with this part" is the SAME part fitted through PartsSystem.fit (the game's path):
//        every plotted point must equal engineTorqueAt on the params that fit leaves, × revLimiterCut at that limiter. ─────
{
  const { W, H, L, R, T, B } = DYNO_BOX
  check('dyno: drawn for the torque and redline mods, not the light flywheel or the stock parts',
    isPowerMod('chipRace') && isPowerMod('exhaustHeaders') && isPowerMod('turbo') && !isPowerMod('flywheelLight') && !isPowerMod('exhaustStock'))
  const fitAll = (set) => { parts.start(); for (const [sk, id] of Object.entries(set)) parts.fit(id, null, sk) }
  const game = (set) => { fitAll(set); return { curve: params.engineTorqueCurve, red: params.engineRedlineRPM, idle: params.engineIdleRPM } }
  const mods = Object.keys(PARTS).filter(isPowerMod)
  const cases = [...mods.map(id => [id, { engine: 'engineStock' }]), ...mods.map(id => [id, { engine: 'engineI4' }]),
    ['chipRace', { engine: 'engineStock', intake: 'intakeMod', cams: 'camsMod' }], ['exhaustHeaders', { engine: 'engineStock', exhaust: 'exhaustRace' }]]
  let bad = [], total = 0
  for (const [id, now] of cases) {
    const runs = { cur: game(now), mod: game({ ...now, [PARTS[id].slot]: id }) }
    const { xMax, yMax } = dynoScale([dynoCurve(now), dynoCurve({ ...now, [PARTS[id].slot]: id })])
    const html = dynoHtml(id, now)
    const lines = [...html.matchAll(/<polyline class="(tq|hp) (cur|mod)" points="([^"]+)"\/>/g)]
    let worst = 0, span = true
    for (const [, q, which, pts] of lines) {
      const e = runs[which]
      const xy = pts.split(' ').map(s => s.split(',').map(Number))
      const rpmAt = (px) => Math.round((px - L) / (W - L - R) * xMax / DYNO_STEP_RPM) * DYNO_STEP_RPM
      span &&= rpmAt(xy[0][0]) === e.idle && rpmAt(xy.at(-1)[0]) === e.red + 200 && xy.length === (e.red + 200 - e.idle) / DYNO_STEP_RPM + 1
      for (const [px, py] of xy) {
        const rpm = rpmAt(px)
        const nm = engineTorqueAt(rpm, e.curve) * revLimiterCut(rpm, e.red)   // the drivetrain's own, on the params the fit left
        const want = q === 'tq' ? nm * NM_TO_LBFT : nm * rpm * Math.PI / 30 / 1000 * KW_TO_HP
        worst = Math.max(worst, Math.abs((1 - (py - T) / (H - T - B)) * yMax - want)); total++
      }
    }
    const red = [...html.matchAll(/<line class="red (cur|mod)" x1="([\d.]+)"/g)].map(m => Math.round((+m[2] - L) / (W - L - R) * xMax / 10) * 10)
    // The SVG rounds to 0.1 unit: 0.05 of a ~190-unit-tall box is under 0.25 lb·ft or hp at these scales.
    if (!(lines.length === 4 && span && worst < 0.25 && red.at(-1) === runs.mod.red)) bad.push(`${id} on ${JSON.stringify(now)}: ${lines.length} lines, span ${span}, worst ${worst.toFixed(3)}, limiter ${red.join()}`)
  }
  parts.start()
  check(`dyno: ${cases.length} sheets (${mods.length} power parts on the V6 and the I4, two on a modded truck), ${total} plotted points within 0.25 of the torque/power the game's fit leaves, idle to the limiter's cut`,
    !bad.length, bad.join('; '))
  check('dyno race ECU on the stock V6: the key peaks read 157 / 170 hp and 184 / 199 lb·ft',
    (k => />power<\/span><span>157 hp<\/span><span>170 hp</.test(k) && />torque<\/span><span>184 lb·ft<\/span><span>199 lb·ft</.test(k) && !/redline/.test(k))(dynoHtml('chipRace', { engine: 'engineStock' })))
  check('power figure: race ECU on the stock V6 reads +13 hp; the part already fitted reads ±0 hp',
    hpFigure('chipRace', { engine: 'engineStock' }) === '+13 hp' && hpFigure('chipRace', { engine: 'engineStock', chip: 'chipRace' }) === '±0 hp',
    hpFigure('chipRace', { engine: 'engineStock' }))
  check('power figure: peakHp agrees with the sheet\'s own peak label', Math.round(peakHp({ engine: 'engineStock' })) === 157)
}

// ── 12. FEAT-189 (owner 2026-12-03): the automatic's upshift follows the limiter (DEC-608), wear reads the STOCK limiter
//        (DEC-611), the open headers are a torque shape and a sound only (DEC-610) ──────────────────────────────────────────
{
  // DEC-608: floor it in an automatic from rest; every WOT upshift lands at the fitted shiftUpRPM — 5400 stock, 6150 with the race ECU.
  const DT = 1 / 60
  const upshifts = (P) => {
    const vs = { throttle: 1, brake: 0, wheelOmega: [0, 0, 0, 0], ignition: makeIgnitionState(RUNNING) }, rpms = []
    let g = 1
    for (let i = 0; i * DT < 150; i++) {   // test/shift-schedule.mjs's ramp: 1 mph per second to 150 mph (the race ECU's 3→4 locked up, DEC-749: ~143)
      const v = i * DT * 0.44704
      vs.wheelOmega.fill(v / P.wheelRadius)
      const before = vs.drivetrain?.coupledRPM ?? 0
      stepDrivetrain(vs, P, DT, v)
      if (vs.drivetrain.gear !== g) { rpms.push(before); g = vs.drivetrain.gear }
    }
    return rpms
  }
  parts.start()
  check('DEC-608: stock V6 upshifts at 5400, 100 under its 5500 limiter', params.shiftUpRPM === 5400 && params.shiftUpRPM === ENGINES.vulcan30.shiftUpRPM)
  const stockUp = upshifts({ ...params, transmissionType: 'automatic' })
  parts.fit('chipRace')
  check('DEC-608: race ECU (+750) moves the upshift to 6150, still 100 under its 6250 limiter', params.shiftUpRPM === 6150 && params.engineRedlineRPM === 6250)
  const raceUp = upshifts({ ...params, transmissionType: 'automatic' })
  check(`DEC-608: floored automatic, stock: every upshift at ~5400 (${stockUp.map(Math.round).join(', ')})`,
    stockUp.length >= 3 && stockUp.every(r => Math.abs(r - 5400) < 60))
  check(`DEC-608: floored automatic, race ECU: every upshift at ~6150 (${raceUp.map(Math.round).join(', ')})`,
    raceUp.length === stockUp.length && raceUp.every(r => Math.abs(r - 6150) < 60))
  parts.fit('engineI4', null, 'engine')
  check('DEC-608: I4 + race ECU upshifts at 6750 (its own 6000 + 750)', params.shiftUpRPM === ENGINES.duratec23.shiftUpRPM + 750)

  // DEC-611: the engine-wear insult at the same rpm and load is the same with the race ECU as stock (the STOCK limiter).
  const wearAt = (rpm) => {
    const d = new DamageModel({ params }), got = []
    d.wear = (id, amt) => { if (id === 'engine') got.push(amt) }
    d.step({ throttle: 1, brake: 0, wheelOmega: [0, 0, 0, 0], drivetrain: { engineRPM: rpm } }, params, 1 / 60)
    return got.reduce((a, b) => a + b, 0)
  }
  parts.start()
  const stockW = wearAt(5000)
  parts.fit('chipRace')
  const raceW = wearAt(5000)
  check(`DEC-611: engine wear at 5000 rpm WOT equal with the race ECU (${raceW.toExponential(4)}) and stock (${stockW.toExponential(4)})`,
    stockW > 0 && raceW === stockW && params.engineStockRedlineRPM === 5500 && params.engineRedlineRPM === 6250)

  // DEC-610: the open headers change exactly two things on the engine — the torque curve and the exhaust's sound.
  const st = engineFor({ engine: 'engineStock' }), hd = engineFor({ engine: 'engineStock', exhaust: 'exhaustHeaders' })
  const diff = Object.keys({ ...st, ...hd }).filter(k => JSON.stringify(st[k]) !== JSON.stringify(hd[k])).sort()
  check(`DEC-610: headers change only the torque curve and the exhaust IR, no heat term (${diff.join(', ')})`,
    diff.join() === 'engineTorqueCurve,exhaustIr' && !Object.keys(PARTS.exhaustHeaders).some(k => /heat|cool|therm/i.test(k)))
  parts.start()
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed')
process.exit(fails ? 1 : 0)
