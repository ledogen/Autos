// GATE: FEAT-97 fragile — a strapped load scored on the shocks it feels.
//
// The load rides welded in the bed (FEAT-96). Each step the strap's force on it ÷ its mass, plus
// gravity, is the g it feels (src/fragile.js feltG); a burst above its floor is one event, priced
// square-law on its peak. What must hold:
//   1. the data joins up — every fragile thing names a load, a tolerance with floor < break, a sound,
//      and a shipper that posts fragile;
//   2. the pay and the letter (owner, 2026-12-22, DEC-822 / DEC-823): the letter is a courier's, on time, whatever the
//      damage, and the deed follows it; the pay is a courier's line, then 10 % of the whole per dock line the condition
//      is below; destroyed pays 0; the offer's range is what can settle; a burst prices once;
//   3. the calibration table (the ticket's, on the freight-strap rig): paved driving costs nothing,
//      washboard nibbles very fragile and costs sturdy pieces little, a 1 m crest landing destroys
//      very fragile and costs sturdy pieces most of it, a rollover destroys everything;
//   4. the felt g at rest is ~0 (gravity is removed, not counted), and the same run twice gives the
//      same health (SM-INV-12).

import * as THREE from 'three'
import { RANGER_PARAMS } from '../data/ranger.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'
import { THINGS, SOURCES } from '../data/offers.js'
import { ITEM_PRICE } from '../data/shop-stock.js'
import { FREIGHT } from '../data/freight.js'
import { createPhysicsEngine, GROUP_TERRAIN, GROUP_DEBRIS } from '../src/physics-engine.js'
import { stepPhysics, createVehicleChassis } from '../src/physics.js'
import { makeVehicleState } from '../src/vehicle-state.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { RUNNING } from '../src/ignition.js'
import { strapPose } from '../src/debris.js'
import { splitPayout, payRange, pointsFor, EconomySystem, dockLines, missionDockLines, dockAt, ECONOMY_PARAMS } from '../src/economy.js'
import { gradeRun, clockPar, ROUGH_V, WAVE_G } from '../src/par.js'
import { potholeNoise } from '../src/road-carve.js'
import { readFileSync } from 'node:fs'
import { gateLine } from '../src/offer-board.js'
import { ITEMS } from '../data/items.js'
import { protectRow, padWarning, makeFragile, makeKnock, makePianoRing, feltG, shockCost, onePctG, tenPctG, meterPos } from '../src/fragile.js'

const DT = 1 / 60
const BED = DEFAULT_VEHICLE_MODEL.bed
let fail = 0
const ok = (cond, msg) => { console.log(`  ${cond ? '✓' : '✗'} ${msg}`); if (!cond) fail = 1 }

// ── 1. the data ──────────────────────────────────────────────────────────────────────────────
console.log('data:')
const fragile = THINGS.filter(t => t.family === 'fragile')
ok(fragile.length > 0 && fragile.every(t => FREIGHT[t.load]), `every fragile thing (${fragile.length}) names a load in data/freight.js`)
ok(fragile.every(t => t.shockFloorG >= 1 && t.onePctG > t.shockFloorG && t.breakG > t.onePctG && ['glass', 'thud', 'piano'].includes(t.sound)),
  'every fragile thing has a floor ≥ 1 g (free fall is free), a break above it, and a sound')
ok(fragile.every(t => t.pools.length > 0 && t.pools.every(k => SOURCES[k]?.families.includes('fragile'))),
  'every fragile thing has a shipper, and each shipper posts fragile')

// ── 2. pay, letter, events ───────────────────────────────────────────────────────────────────
console.log('knock (FEAT-400):')
{ const row = THINGS.find(t => t.id === 'vase')
  // a drive's felt g by step, through the real health and the knock watcher: what was said
  const said = (gs, { mps = () => 26.8, air = () => false } = {}) => { const h = makeFragile(row), k = makeKnock(), out = []
    gs.forEach((g, i) => { const ev = h.step(g), r = k.step(DT, ev, h.health, mps(i), air(i)); if (r) out.push(r) }); return out }
  const quiet = (n) => Array(n).fill(0.2), blow = [2, 4.8, 3, 0.5]
  const one = said([...quiet(60), ...blow, ...quiet(120)])
  ok(one.length === 1 && one[0].from === 1 && one[0].from - one[0].to >= 0.1 && Math.round(one[0].mps) === 27 && !one[0].landing, `one big knock is said once (100% to ${one.map(k => k.to.toFixed(2))})`)
  ok(said([...quiet(9), ...blow, ...quiet(6), ...blow, ...quiet(120)]).length === 1, 'its rebound a tenth of a second later is the same knock')
  ok(said(Array.from({ length: 1200 }, (_, i) => i % 20 === 0 ? 1.6 : 0.3)).length === 0, 'small ticks say nothing, however many')
  ok(said([...quiet(60), ...blow, ...quiet(60)], { air: i => i > 30 && i < 60 })[0].landing, 'after a flight it is a landing')
  ok(said([...quiet(60), ...blow, ...quiet(60)], { mps: i => i < 60 ? 26.8 : 0 })[0].mps > 25, 'a crash reads the speed it was met at')
  ok(said([...quiet(9), 30, 0.5])[0]?.to === 0, 'the blow that destroys it is said at once') }

console.log('pay:')
const S = ECONOMY_PARAMS.RANK_TABLE.time[0].S, SLOW = 1.5   // a ratio at the whole tip, and one past the tip's end
const TIER_IDS = ['veryFragile', 'fragile', 'sturdy']
const cents = (v) => Math.round(v * 100)
const eco = new EconomySystem()
const job = (tier, km = 0) => ({ terms: eco.terms(), fragile: { tier }, distance: km * 1000 })
// one settled drive, lettered as mission.js letters every job (gradeRun on the frozen thresholds)
const settle = (tier, ratio, health, km = 0, par = 180) => { const j = job(tier, km), g = gradeRun(ratio * par, par, j.terms.thresholds); return { letter: g.letter, ...eco.settle({ par, ...g, health }, j) } }
const courier = (r, par = 180) => splitPayout(par, r, 1)
{
  const T = ECONOMY_PARAMS.RANK_TABLE.time[0], RATIOS = [['S', T.S], ['A', T.A], ['B', T.B], ['C', T.C], ['D', 1.2]]
  // DEC-883: the softened time moves the letter; the pay of the same drive stays the plain par's, to the cent, whatever its letter.
  ok([1.05, 1.34, 1.73].every(soft => [100, 126, 150, 180, 230, 400].every(t => [1, 0.88, 0.5].every(h => {
    const run = (softPar) => { const j = { ...job('fragile', 2), par: 180, softPar }, par = clockPar(j), g = gradeRun(t, par, j.terms.thresholds); return { l: g.letter, ...eco.settle({ elapsed: t, par, ...g, health: h }, j) } }
    const a = run(null), b = run(180 * soft)
    return b.l === gradeRun(t / soft, 180, eco.terms().thresholds).letter && ['payout', 'base', 'tip', 'dock', 'care'].every(k => a[k] === b[k]) }))),
    'old asphalt: the letter reads the softened time, the pay does not move by a cent')
  ok(RATIOS.every(([L, r]) => [1, 0.88, 0.5, 0.01].every((h, i) => { const p = settle('sturdy', r, h), by = pointsFor(L)
    return p.letter === L && p.points === [Math.min(1, by + 0.5), by, Math.min(0.5, by), Math.min(0.5, by)][i] })),
    'DEC-822 / DEC-848: the letter is the clock\'s at any condition; the deed is the letter\'s, one step up cared for, at most 1/2 smashed')
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  ok(!/result\.letter = [^\n]*(health|fragile)/i.test(main), 'main.js never re-letters a fragile job on its condition')
}
ok(TIER_IDS.every(t => dockLines(t, 0).every((line, i) => {
  const on = settle(t, S, line), under = settle(t, S, line - 0.001)
  return on.dockPct === i * 10 && under.dockPct === (i + 1) * 10
    && cents(under.dock) === Math.round(cents(courier(S).total) * (i + 1) / 10) })),
  'DEC-823: on each of a tier\'s four lines no more is docked, just under it 10 % more of the WHOLE pay (10 / 20 / 30 / 40 %), every tier')
ok(['S', 'A', 'C'].every(k => { const r = ECONOMY_PARAMS.RANK_TABLE.time[0][k], p = settle('sturdy', r, 1), c = courier(r); return p.dock === 0 && p.base === c.base && p.tip === c.tip && cents(p.payout) === cents(c.total) + Math.round(cents(c.total) / 10) }),
  `no dock at or over the top line: a courier's base and tip, and 10 % of them for care ($${courier(S).total} at S)`)
ok(TIER_IDS.every(t => [0, SLOW].every(r => { const p = settle(t, r, 0); return p.payout === 0 && p.base === 0 && p.tip === 0 && p.dock === 0 && p.care === 0 })), 'destroyed pays $0')
{
  let bad = 0
  for (let par = 60; par < 500; par += 7.3) for (const r of [0.5, 0.7, 0.75, 0.95, 1.2, SLOW]) for (const h of [1, 0.96, 0.93, 0.88, 0.81, 0.75, 0.6, 0.1]) {
    const p = settle('sturdy', r, h, 1.3, par), c = courier(r, par)
    if (cents(p.base) + cents(p.tip) + cents(p.care) - cents(p.dock) !== cents(p.payout) || p.base !== c.base || p.tip !== c.tip) bad++
  }
  ok(bad === 0, `base + tip + care − dock === total to the cent, base and tip a courier's (${bad} off)`)
}
// The card never lies: both ends of the range are a drive that can settle, and none settles outside it.
ok(TIER_IDS.every(t => { const L = dockLines(t, 2), pr = payRange(180, 1, 1, 1, L)
  return settle(t, 0.5, 1, 2).payout === pr.max && settle(t, SLOW, L[3] - 0.01, 2).payout === pr.min
    && [0.5, 0.7, 0.75, 0.9, 1.2, SLOW].every(r => [1, 0.9, 0.8, 0.7, 0.5, 0.01].every(h => { const v = settle(t, r, h, 2).payout; return v >= pr.min && v <= pr.max })) }),
  `the offer's range: top = S with the care bonus, bottom = no tip and every dock, both reachable, nothing outside ($${payRange(180, 1, 1, 1, dockLines('sturdy', 2)).min} – $${payRange(180, 1, 1, 1, dockLines('sturdy', 2)).max})`)
ok(payRange(180, 1).min === payRange(180, 1).base, 'a job with nothing to dock bottoms out at its base, as before')
{
  const L = dockLines('sturdy', 0)
  ok(dockAt(1, L).next === 0.95 && dockAt(0.95, L).next === 0.95 && dockAt(0.95, L).pct === 0 && dockAt(0.949, L).next === 0.90 && dockAt(0.7, L).pct === 40 && dockAt(0.7, L).next === null,
    'the HUD\'s next dock line: 95, then 90 once it is under 95, none left under 80')
  ok(JSON.stringify(missionDockLines({ fragile: { tier: 'fragile' }, distance: 2400 })) === JSON.stringify(dockLines('fragile', 2.4)) && missionDockLines({ distance: 2400 }) === null,
    'the HUD and the settle read the card\'s own lines (same tier, same route km); any other job has none')
}
ok(gateLine('B', 'fragile') === 'if B or better' && gateLine('S', 'fragile') === 'if S only', 'DEC-822: a fragile job\'s item is won on the letter, as a courier\'s')
// FEAT-139 (owner, 2026-10-23): the tier moves the line — the harder cargo gets the easier one — and
// every line eases dockLinePerKm per km of route, in whole percents.
{
  const P = ECONOMY_PARAMS.dockLinePerKm
  ok(JSON.stringify(TIER_IDS.map(t => dockLines(t, 0))) === '[[0.8,0.72,0.64,0.56],[0.9,0.83,0.77,0.7],[0.95,0.9,0.85,0.8]]', 'the lines are the owner\'s numbers: very fragile < fragile < sturdy')
  ok(P.veryFragile > P.fragile && P.fragile > P.sturdy && P.sturdy > 0, 'the harder the cargo, the faster its line eases per km')
  ok(TIER_IDS.every(t => dockLines(t, 5).every((x, i) => Math.abs(x - (dockLines(t, 0)[i] - 5 * P[t])) < 1e-9))
    && dockLines('fragile', 3.7).every(x => Number.isInteger(Math.round(x * 1e6) / 1e4)),
    `a longer route eases every line by its tier's points/km, in whole percents (top line at 5 km: ${TIER_IDS.map(t => dockLines(t, 5)[0]).join(' / ')})`)
  ok(fragile.every(t => ECONOMY_PARAMS.DOCK_LINES[t.tier] && t.tierName), 'every fragile thing names a tier with a line row and a card word')
}

console.log('events:')
const tier = { shockFloorG: 1, breakG: 3 }
const burst = makeFragile(tier), evs = []
for (const g of [0.2, 1.5, 2.0, 1.8, 0.9, 0.2]) { const e = burst.step(g); if (e) evs.push(e) }
ok(evs.length === 1 && Math.abs(evs[0].peakG - 2) < 1e-9 && Math.abs(burst.health - (1 - shockCost(2, tier))) < 1e-12,
  `a burst above the floor is ONE event priced on its peak (cost ${(evs[0]?.cost * 100).toFixed(0)} %)`)
const calm = makeFragile(tier)
for (let i = 0; i < 600; i++) calm.step(0.95 * Math.abs(Math.sin(i)))
ok(calm.health === 1, 'chatter below the floor is free')
const smash = makeFragile(tier); smash.step(3.2); smash.step(0)
ok(smash.health === 0 && smash.step(5) === null, 'one hit at break destroys it, and health never goes below 0 or back up')

// ── 3–4. physics: the calibration table ──────────────────────────────────────────────────────
console.log('physics:')
// The light vase stands for very fragile: mass is real, and 240 kg of panes damps the bed so much that
// the same washboard reaches it at ~1.06 g against the vase's ~1.34 (logged as `panes`, not asserted).
const TIERS = {
  veryFragile: THINGS.find(t => t.id === 'ornateVase'),
  panes: THINGS.find(t => t.id === 'glassPanes'),
  fragile: THINGS.find(t => t.id === 'framedArtwork'),
  sturdy: THINGS.find(t => t.id === 'uprightPiano'),
}
// One scenario, one tier: the truck on a flat ground box (the chassis's crash surface) with the
// wheels on an analytic road; a load of the tier's real mass welded at strapPose.
async function run (thing, { amp = 0, speed = 0, drop = 0, roll = 0, steer = 0, wall = 0, steps = 300, worn = false }) {
  const P = { ...RANGER_PARAMS }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 } })
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  // BUG-166: a rigid wall `wall` m ahead of the truck, for a body strike (the chassis's own contact, not a tire's).
  if (wall) engine.addBox(engine.createBody({ type: 'static', position: { x: 0, y: 1.5, z: 1000 - wall } }),
    { x: 5, y: 1.5, z: 0.5 }, { friction: 0.9, group: GROUP_TERRAIN })
  const vs = makeVehicleState(P, RUNNING), eq = computeStaticEquilibrium(P)
  vs.position.set(0, eq.bodyY + drop, 1000)
  vs.strutComp = [...eq.strutComp]
  if (roll) vs.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll)
  const chassis = createVehicleChassis(engine, vs, P, { bed: BED })
  const gy = (x, z) => worn ? potholeNoise(x, z, 0, P) : amp * (Math.sin(z * 1.7) + 0.7 * Math.sin(z * 0.53 + x * 0.9))
  const road = (cx, cy, cz, r) => {
    const d = gy(cx, cz) + r - cy
    return d > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: d, contactPoint: new THREE.Vector3(cx, gy(cx, cz), cz) }] : []
  }
  const kg = thing.massKg[0], L = { x: 0.3, y: 0.3, z: 0.3 }, lp = strapPose(BED, L)
  const p = new THREE.Vector3(lp.x, lp.y, lp.z).applyQuaternion(vs.quaternion).add(vs.position)
  const b = engine.createBody({ type: 'dynamic', position: p, quaternion: vs.quaternion })
  engine.addBox(b, L, { density: kg / (8 * L.x * L.y * L.z), group: GROUP_DEBRIS })
  const joint = engine.createWeldJoint(chassis, b, p)
  vs.velocity.set(0, 0, -speed)
  vs.wheelOmega = [0, 1, 2, 3].map(() => speed / P.wheelRadius)
  const load = makeFragile(thing), v0 = { x: 0, y: 0, z: 0 }, v1 = { x: 0, y: 0, z: 0 }, w = { x: 0, y: 0, z: 0 }
  const ring = makePianoRing(thing), notes = []   // DEC-820
  let peak = 0, g = 0
  for (let i = 0; i < steps; i++) {
    vs.throttle = speed ? 0.3 : 0
    if (steer) { const a = steer * Math.sin(i * DT * 2 * Math.PI / 3); vs.wheelSteerAngles = [a, a, 0, 0] }
    engine.getVelocity(b, v0, w)
    stepPhysics(vs, P, DT, road, { engine, chassis })
    engine.getVelocity(b, v1, w)
    // The load's own Δv / dt, as main.js _fragileStep (BUG-166). Step 0 is not read: this rig spawns the
    // load at rest under a moving truck and the weld yanks it up to speed (main.js spawns it at the bed's
    // velocity). Starting it at speed instead moves the calibration (a piano's 1 m crest 75 % → 62 %).
    g = i ? feltG(v0, v1, DT) : 0
    peak = Math.max(peak, g)
    load.step(g)
    const n = ring.step(g)
    if (n) notes.push({ ...n, i })
  }
  engine.dispose()
  return { health: load.health, peak, last: g, notes }
}
const pct = (h) => `${(h * 100).toFixed(0)} %`
const SCEN = {
  rest:     { steps: 120 },
  paved:    { speed: 20, steer: 0.08 },             // 45 mph slalom, ~0.6 g lateral
  washboard: { speed: 15, amp: 0.04 },              // ±4 cm at 34 mph
  crest:    { speed: 15, drop: 1 },                 // a 1 m crest landing
  rollover: { speed: 10, drop: 1, roll: 1.4 },      // tipped onto its side from 1 m
  strike:   { speed: 10, wall: 6, steps: 120 },       // BUG-166: a 22 mph head-on into a rigid wall
}
// DEC-883: par's reference (src/par.js WAVE_G) is this truck on the waviest road there is: a kilometer's hardest jolt, so 330 m of it is a little under.
{
  const at = 18, want = WAVE_G[ROUGH_V.indexOf(at)], { peak } = await run(TIERS.veryFragile, { speed: at, worn: true, steps: 1100 })
  ok(peak > 0.7 * want && peak < 1.2 * want, `on worn-out waviness at ${(at * 3.6).toFixed(0)} km/h the load feels ${peak.toFixed(2)} g, and par's table says ${want}`)
}
const res = {}
for (const [tk, thing] of Object.entries(TIERS)) {
  res[tk] = {}
  for (const [sk, sc] of Object.entries(SCEN)) res[tk][sk] = await run(thing, sc)
  console.log(`    ${tk.padEnd(9)} ` + Object.entries(res[tk]).map(([sk, r]) => `${sk} ${pct(r.health)} (${r.peak.toFixed(2)} g)`).join(' · '))
}
const all = Object.values(res)
// DEC-820: the piano rings quietly on a bump that costs nothing, crashes on a hard hit, and pads soften it.
{
  const p = res.sturdy, n = p.washboard.notes
  for (const [k, r] of Object.entries(p)) console.log(`    piano ${k}: ` + (r.notes.map(x => `${x.hard ? 'CRASH' : 'plink'} ${x.level.toFixed(2)} @${(x.i * DT).toFixed(2)}s`).join(', ') || 'silent'))
  ok(p.rest.notes.length === 0 && p.paved.notes.length === 0, 'a piano is silent at rest and on smooth pavement')
  ok(n.length > 0 && n.every(x => !x.hard && x.level < 0.2) && p.washboard.health === 1, 'a light bump plinks quietly and costs nothing')
  ok(p.crest.notes.some(x => x.hard) && p.strike.notes.some(x => x.hard && x.level === 1), 'a hard landing and a wall hit play the crash, the wall at full level')
  const note = (row, g) => { const r = makePianoRing(row); r.step(g); return r.step(0) }
  const wrapped = protectRow(TIERS.sturdy, [{ thr: 2 }]).row
  ok(note(TIERS.sturdy, 4).hard && !note(wrapped, 4).hard && note(wrapped, 4).level < note(TIERS.sturdy, 4).level, 'a padded piano rings softer')
}
ok(all.every(r => r.rest.last < 0.01 && r.rest.health === 1), `settled at rest the load feels ~0 g (${res.veryFragile.rest.last.toFixed(4)}) — gravity is removed, and the spawn settle costs nothing`)
ok(all.every(r => r.paved.health === 1), 'paved driving at pace costs nothing, any tier')
// Washboard NIBBLES very fragile rather than eating it — a floor at 1 g took damage constantly (owner,
// 2026-10-15) — and the tiers stay in order: very fragile loses the most, sturdy the least.
const wb = (t) => res[t].washboard.health
// DEC-845: 0.95 → 0.92. The body on the springs is 15 % lighter, so 4 Hz washboard shakes it harder (1.19 → 1.48 g at the vase).
ok(wb('veryFragile') < 1 && wb('veryFragile') > 0.92, `5 s of washboard nibbles very fragile (${(100 * (1 - wb('veryFragile'))).toFixed(1)} % lost)`)
ok(wb('veryFragile') <= wb('fragile') && wb('fragile') <= wb('sturdy') && res.fragile.crest.health <= res.sturdy.crest.health,
  'the tiers stay in order: very fragile ≤ fragile ≤ sturdy on washboard and on the crest')
ok(res.sturdy.washboard.health > 0.95, `washboard costs a sturdy piece little (${pct(res.sturdy.washboard.health)})`)
// Breaks raised 1.5× with the 1 % g held (owner, 2026-10-24): a crest no longer destroys any tier.
// BUG-140 (2026-11-09): the body now moves within the step, which stopped the bump-stop landing pumping
// energy — the vase's crest peak fell 4.58 → 3.91 g, its health 43 → 60 %. Re-fitting the break to the old
// 43 % would undo most of the 1.5× raise above, so the line reads the data comment's "roughly half".
ok(res.veryFragile.crest.health > 0.3 && res.veryFragile.crest.health < 0.65, `a 1 m crest landing costs very fragile cargo roughly half (keeps ${pct(res.veryFragile.crest.health)}; 30–65 %)`)
ok(res.sturdy.crest.health > 0.5 && res.sturdy.crest.health < 0.85, `a 1 m crest landing costs a sturdy piece about a third (${pct(res.sturdy.crest.health)})`)
// BUG-166 (owner 2026-11-14, "yes, a crash breaks it"): a body strike is felt. The weld's joint force (last substep
// only) read a sturdy piano at 0.53 g in this 22 mph wall hit; its own Δv / dt reads ~55 g.
ok(all.every(r => r.strike.peak >= 40 && r.strike.health === 0),
  `a 22 mph head-on into a wall is felt (≥ 40 g: ${all.map(r => r.strike.peak.toFixed(0)).join(' / ')} g) and breaks every tier`)
ok(['veryFragile', 'fragile', 'sturdy'].every(t => Math.abs(shockCost(tenPctG(TIERS[t]), TIERS[t]) - 0.1) < 1e-9 && Math.abs(meterPos(tenPctG(TIERS[t]), TIERS[t].breakG * 1.2) - 0.5) < 0.04),
  'FEAT-237: tenPctG costs 10 %, and the log meter puts every tier\'s 10 % tick within 4 points of halfway up')
ok(['veryFragile', 'fragile', 'sturdy'].every(t => Math.abs(shockCost(onePctG(TIERS[t]), TIERS[t]) - 0.01) < 1e-12),
  'one hit at a tier\'s 1 % g costs exactly 1 %')
ok(all.every(r => r.rollover.health === 0), 'a rollover destroys every tier')
const again = await run(TIERS.veryFragile, SCEN.washboard)
ok(again.health === res.veryFragile.washboard.health, 'same run, same health (SM-INV-12)')

// ── 5. FEAT-116 cargo protection (owner, 2026-10-22: every effect proportional) ────────────────────
{
  const P = (id) => ITEMS[id].protect, base = TIERS.fragile, close = (a, b) => Math.abs(a - b) < 1e-9
  const bub = protectRow(base, [P('bubbleWrap')]), fur = protectRow(base, [P('furniturePad')])
  const hvy = protectRow(base, [P('heavyDutyPad')])
  ok(close(bub.row.shockFloorG, base.shockFloorG * 2) && close(bub.row.breakG, base.breakG * 2) && close(bub.row.onePctG, base.onePctG * 2) && bub.red === 0,
    'bubble wrap: thresholds x2 (floor, 1 % line and break together), no damage reduction')
  ok(close(fur.row.breakG, base.breakG * 1.3) && close(fur.red, 0.25), 'furniture pad: thresholds x1.3 and 25 % less damage')
  ok(hvy.row.breakG === base.breakG && close(hvy.red, 0.5), 'heavy-duty pad: 50 % less damage, thresholds unchanged')
  ok(['bubbleWrap', 'furniturePad', 'heavyDutyPad'].map(i => ITEMS[i].uses).join() === '1,3,3', 'uses: 1 / 3 / 3')
  const hit = (r) => { const f = makeFragile(r.row, r.red); f.step(3); return f.step(0).cost }
  const c0 = hit({ row: base, red: 0 })
  ok(close(hit(hvy), c0 * 0.5), 'a heavy-duty pad halves what the same hit costs')
  ok(hit(bub) < c0 * 0.2, 'bubble wrap: the same 3 g hit costs a fraction of its unprotected cost')
  const big = makeFragile(bub.row, bub.red); big.step(bub.row.breakG * 1.01); big.step(0)
  ok(big.health === 0, 'bubble wrap: a hit at the new break still destroys the load (proportional, not immunity)')
}

// FEAT-116 (DEC-514): the mission card's warning, in the owner's words; the pad price.
{
  const w = (held, applied) => padWarning(held, applied, ITEMS)
  ok(w(['bubbleWrap'], []) === 'consider using your Bubble wrap for this fragile cargo', 'warning: the owner\'s words with the item\'s display name')
  ok(w(['bubbleWrap'], ['bubbleWrap']) === null && w([], []) === null, 'warning: nothing when the pad is applied or none is held')
  ok(w(['furniturePad'], []) !== null, 'warning: the furniture pad is suggested for any fragile cargo (DEC-522)')
  ok(w(['bubbleWrap', 'heavyDutyPad'], ['bubbleWrap']) === 'consider using your Heavy-duty pad for this fragile cargo', 'warning: names only the pads not yet applied')
  ok(w(['coffee'], []) === null, 'warning: ignores items that are not pads')
  ok(ITEM_PRICE.furniturePad === 10 && ITEM_PRICE.bubbleWrap === 4, 'prices: furniture pad $10, bubble wrap $4 (DEC-514)')
  }

console.log(fail ? '\nFRAGILE-CARGO: FAIL' : '\nFRAGILE-CARGO: all checks passed')
process.exit(fail)
