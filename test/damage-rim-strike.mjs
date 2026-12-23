// test/damage-rim-strike.mjs — SM-3 gate: what bends a rim, and what does not.
//
// Two events, no continuous wear: a CRASH that reaches the wheel through the armor, thresholded so
// a light knock bends nothing, and a RIM STRIKE — the wheel's rigid core meeting something.
//
// THE SIGNAL IS THE ENGINE'S OWN CONTACT IMPULSE ON THE WHEEL HARD CORE, and that is the thing this
// gate protects, because three plausible proxies were tried first and every one of them failed:
//
//   tire deflection / bump-stop force / strut acceleration — all vertical load through some filter,
//     and vertical load ranks the owner's two captures BACKWARDS: hard cornering peaked a tire at
//     34.5 kN while a 50 mph rock strike peaked at 15.5 kN. Carrying load is the tire's job.
//   off-axis contact force — ranks those two right, but goes QUIET on the case that matters most,
//     because the tire ENVELOPING factor (suspension.js) deliberately attenuates small hard
//     objects. The more rim-threatening the rock, the less force the soft path reports.
//
// The rigid core sidesteps all of it. QUAL-25 already puts a sphere per wheel at
// wheelRadius − WHEEL_SOFT_BAND on the chassis, riding the strut-derived hub and colliding with
// debris only: the outer band IS the rubber and the core IS the rim. So "the rubber ran out" needs
// no threshold — it is the condition that the core reports a contact at all, and Box3D solves that
// with proper impulse exchange rather than a penalty spring of ours.
//
// The enveloping factor then points the right way round for free: a boulder envelops little so the
// tire resists and rides over with the core untouched; a small hard rock envelops a lot so the
// carcass wraps it and the hub sinks until the core meets it.

import { DamageModel, DAMAGE_PARAMS as D, MPH } from '../src/damage.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const DT = 0.004
const STATIC = DamageModel.staticWheelLoad(P)
const YIELD = D.rimYieldMult * STATIC
const fresh = () => new DamageModel({ params: P })
// BUG-160: the yields are the wheel's under a FLAT tire (an inflated one holds them rimInflatedMult higher,
// §6), so the yield mechanics in §1 and §4 are pinned through a flat.
const flatTires = () => { const d = fresh(); d.flat.fill(true); return d }

/** Drive one strike event: `n` newtons of core contact force for a few steps, then clear. */
function strike (d, n, corner = 0, steps = 3) {
  const vs = { rimForce: [0, 0, 0, 0] }
  for (let i = 0; i < steps; i++) { vs.rimForce[corner] = n; d.step(vs, P, DT) }
  vs.rimForce[corner] = 0
  d.step(vs, P, DT)
}

console.log(`§1 yield — below it the rim springs back (static ${(STATIC / 1000).toFixed(1)} kN, yield ${(YIELD / 1000).toFixed(1)} kN)`)
{
  const under = flatTires(); strike(under, YIELD * 0.99, 0, 400)
  ok(under.get('wheelFL') === 1,
    'a load just under yield, held for 400 steps, bends nothing — elastic is elastic however long you hold it')
  const over = flatTires(); strike(over, YIELD * 3)
  ok(over.get('wheelFL') < 1, '...and a load past yield does take a permanent set')

  // Damage is the OVERLOAD, not the total load: only the excess goes into plastic work.
  const a = flatTires(); strike(a, YIELD + 10000)
  const b = flatTires(); strike(b, YIELD + 20000)
  const ratio = (1 - b.get('wheelFL')) / (1 - a.get('wheelFL'))
  ok(Math.abs(ratio - Math.pow(2, D.rimStrikeExp)) < 0.05,
    `doubling the OVERLOAD raises the damage by 2^${D.rimStrikeExp} (x${ratio.toFixed(2)}) — plastic work, not total load`)
}

console.log('\n§2 measured: the two sources are priced on their OWN scales')
{
  // Running over a rock does not reach the rim (peak core force 3.2-5.1 kN measured 11-55 mph in the
  // pre-R-02 last-substep reading; x16 = the whole-step reading the core force uses now).
  for (const [mph, kN] of [[11, 51.2], [34, 62.4], [55, 81.6]]) {
    const d = fresh(); strike(d, kN * 1000)
    const lost = (1 - d.get('wheelFL')) * 100
    console.log(`  ${mph} mph over a rock peaks the core at ${kN} kN → ${lost.toFixed(2)}% of the wheel`)
    ok(lost < 1, '...which leaves the rim essentially intact, as a real tire would')
  }
  // Landing and curb loads come through the ROAD path and are an order of magnitude larger, so they
  // get their own yield and overload scale. Owner's target (2026-11-11): the tire protects the wheel
  // from everything softer than a 7 m drop (BUG-158). Since BUG-160 the inflated tire pops first at about
  // that load and the wheel under it bends only from twice it, so a 10 m drop marks it rather than writing it off.
  // Peak road rim loads measured headless on the real stepPhysics (src/damage.js rimYieldRoadMult).
  const road = (d, n, corner = 0, steps = 3) => {
    const vs = { rimForce: [0, 0, 0, 0], rimForceRoad: [0, 0, 0, 0] }
    for (let i = 0; i < steps; i++) { vs.rimForceRoad[corner] = n; d.step(vs, P, DT) }
    vs.rimForceRoad[corner] = 0
    d.step(vs, P, DT)
  }
  const lostAt = (n, d = fresh()) => { road(d, n); return (1 - d.get('wheelFL')) * 100 }
  for (const [what, kN] of [['a 5 m drop', 1.8], ['a 15 cm kerb at 45 mph, straight on', 79.2],
                            ['a 15 cm kerb at 30 mph, any angle', 9.1], ['a 7 m drop', 80.9], ['an 8 m drop', 128.8]]) {
    const lost = lostAt(kN * 1000)
    ok(lost === 0, `${what} puts ${kN} kN on the rim → ${lost.toFixed(1)}% of the wheel: the inflated tire protects it`)
  }
  // BUG-160: through air the wheel takes a 10 m drop as a heavy mark, not a write-off (it was, before the tire went first).
  const lost10 = lostAt(261000)
  ok(lost10 > 30 && lost10 < 55, `a 10 m drop (261 kN) bends the wheel under an inflated tire without writing it off: ${lost10.toFixed(1)}%`)
  // The BUG-158 load anchors, now read through a FLAT tire (the yields are the flat-tire yields).
  const lost7 = lostAt(80900, flatTires())
  ok(lost7 > 0 && lost7 < 0.1, `through a flat, 80.9 kN is the onset: ${lost7.toFixed(2)}% of the wheel`)
  const lost8 = lostAt(128800, flatTires())
  ok(lost8 > 5 && lost8 < 30, `through a flat, 128.8 kN marks the rim without writing it off: ${lost8.toFixed(1)}%`)
  const lostF = lostAt(261000, flatTires())
  ok(lostF > 99, `through a flat, 261 kN writes the wheel off: ${lostF.toFixed(1)}%`)
}

console.log('\n§3 nothing but a core contact can bend a rim')
{
  // The cores collide with DEBRIS ONLY (see createVehicleChassis), so terrain, roads and static
  // props can never produce this signal at all. Everything else the model integrates is hammered
  // here for a simulated minute with the cores untouched.
  // BUG-160 (DEC-169): the hard bottoming now bends the wheel too, through the bump-stop path. The twin runs the same
  // bump stops alone, so whatever else the rim takes is what this section forbids.
  const d = fresh(), twin = fresh()
  const vs = { rimForce: [0, 0, 0, 0], tireFlat: [8000, 8000, 8000, 8000], bumpForce: [0, 0, 0, 0],
               strutCompVel: [3, 3, 3, 3], slipVel: [10, 10, 10, 10] }
  const vb = { bumpForce: [0, 0, 0, 0] }
  for (let i = 0; i < 60 / DT; i++) {
    // Cycle the bump stops so they bank real landings rather than resting on them (a steady load
    // deliberately never banks — see the decay rule).
    const on = (i % 250) < 8
    // Well past the alignment floor: the point of this line is that the OTHER tracks all move, so
    // the rim staying pristine is a real result and not an inert state. The floor rose with the
    // progressive carcass (18 -> 60 kN), so 20 kN no longer reaches alignment.
    for (let k = 0; k < 4; k++) vs.bumpForce[k] = vb.bumpForce[k] = on ? 120000 : 0
    d.step(vs, P, DT); twin.step(vb, P, DT)
  }
  ok(d.get('wheelFL') === twin.get('wheelFL'), `a minute of max cornering load and full wheelspin bends no rim; only the hard bottoming does (${((1 - d.get('wheelFL')) * 100).toFixed(1)} %, BUG-160)`)
  ok(d.get('tireFL') < 1 && d.get('springFront') < 1 && d.get('damperFront') < 1,
    '...while the tracks those signals DO feed all moved, so the state was not simply inert')
  ok(d.get('alignFL') < 1, '...including the alignment those hard bumps threw out — the crosstalk still fires')
}

console.log('\n§4 priced past yield, banked as one event, on the corner that struck')
{
  const kill = flatTires(); strike(kill, YIELD + D.rimFullMult * STATIC)
  ok(kill.get('wheelFL') <= 0.001, `${((YIELD + D.rimFullMult * STATIC) / 1000).toFixed(0)} kN writes the wheel off in one strike`)

  const brief = flatTires(); strike(brief, YIELD * 4, 0, 2)
  const long  = flatTires(); strike(long,  YIELD * 4, 0, 400)
  ok(Math.abs(brief.get('wheelFL') - long.get('wheelFL')) < 1e-12,
    'a core resting against what it hit costs the same as striking it — an event, not a dwell')
  const d = flatTires(); strike(d, YIELD * 4, 2)
  ok(d.get('wheelRL') < 1 && d.get('wheelFL') === 1 && d.get('wheelRR') === 1, 'only the corner that struck is bent')

  // The headroom the owner asked for: one bad strike must not be a write-off.
  const one = flatTires(); strike(one, YIELD * 4)
  ok(one.get('wheelFL') > 0.7, 'a load four times yield still leaves most of the wheel — headroom, as asked')
}

console.log('\n§5 a crash bends the rim, but only past a threshold')
{
  const impulseAt = (mph) => P.mass * mph * MPH
  const tap = new DamageModel({ params: P }); tap.set('armorFront', 0)   // armor gone: worst case
  tap.applyImpact('front', impulseAt(D.impactWheel.floorMph - 3), P.mass)
  ok(tap.get('wheelFL') === 1, `a ${D.impactWheel.floorMph - 3} mph knock bends no rim even with the bumper destroyed`)
  const crash = new DamageModel({ params: P }); crash.set('armorFront', 0)
  crash.applyImpact('front', impulseAt(45), P.mass)
  ok(crash.get('wheelFL') < 1, 'a 45 mph collision does')
  ok(crash.get('wheelRL') === 1, '...and only the wheels in that region — a front hit leaves the rears alone')
}

console.log('\n§6 BUG-160: the inflated tire goes first, the wheel only well past it; a flat leaves the wheel fragile')
{
  // Owner, 2026-11-11: "a wheel with a tire on it should be quite resilient. It's only after the puncture
  // that it should be relatively fragile."
  const road = (d, n) => {
    const vs = { rimForce: [0, 0, 0, 0], rimForceRoad: [0, 0, 0, 0] }
    for (let i = 0; i < 3; i++) { vs.rimForceRoad[0] = n; d.step(vs, P, DT) }
    vs.rimForceRoad[0] = 0
    d.step(vs, P, DT)
    return d
  }
  const pinchN = D.rimPinchRoadMult * STATIC
  const under = road(fresh(), pinchN * 0.99)
  ok(!under.flat[0] && under.get('wheelFL') === 1, `${(pinchN * 0.99 / 1000).toFixed(0)} kN on the road: the tire holds, the wheel is untouched`)
  const pop = road(fresh(), pinchN * 1.01)
  ok(pop.flat[0] && pop.popped.includes(0), `${(pinchN * 1.01 / 1000).toFixed(0)} kN pinch-flats a FRESH tire (condition 100%), with the bang queued`)
  ok(pop.get('wheelFL') === 1, '...and the strike that popped it leaves the wheel untouched')
  // Sweep: whenever the tire survives, so does the wheel; the wheel's first loss sits well past the pop.
  let firstPop = Infinity, firstBend = Infinity, order = true
  for (let n = 1000; n <= 400000; n += 1000) {
    const d = road(fresh(), n)
    if (d.flat[0]) firstPop = Math.min(firstPop, n)
    if (d.get('wheelFL') < 1) { firstBend = Math.min(firstBend, n); if (!d.flat[0]) order = false }
  }
  ok(order, 'no road strike bends a wheel whose tire it did not pop')
  // 1.5 → 1.3: the pop moved up 24 → 36 (DEC-847, draft), the wheel's own inflated yield (2 × 24) did not.
  ok(firstBend >= 1.3 * firstPop, `the wheel's first loss (${(firstBend / 1000).toFixed(0)} kN) is ≥ 1.3× the pop (${(firstPop / 1000).toFixed(0)} kN): a clear margin`)
  // On a flat the same strike that the inflated wheel shrugs off bends it.
  const mid = (pinchN + D.rimInflatedMult * D.rimYieldRoadMult * STATIC) / 2
  const air = road(fresh(), mid), flat = road(flatTires(), mid)
  ok(air.get('wheelFL') === 1 && flat.get('wheelFL') < 1,
    `${(mid / 1000).toFixed(0)} kN: under air the wheel is untouched, under a flat it loses ${((1 - flat.get('wheelFL')) * 100).toFixed(1)}%`)
  // Rocks: the rim used to yield (rimYieldMult) below the hazard pop. Under air it now holds past it.
  const hazN = D.hazardPunctureMult * STATIC
  const rockAir = fresh(); strike(rockAir, hazN)
  const rockFlat = flatTires(); strike(rockFlat, hazN)
  ok(rockAir.get('wheelFL') === 1 && rockFlat.get('wheelFL') < 1,
    `a ${(hazN / 1000).toFixed(0)} kN rock strike on the core (the hazard pop) leaves an inflated wheel whole and bends a flat one`)
}

console.log(fail ? '\nFAIL — the rim damage model has drifted' : '\nPASS — rims are bent by the core striking something, and by real crashes')
process.exit(fail)
