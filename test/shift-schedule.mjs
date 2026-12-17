// GATE (FEAT-124, owner 2026-10-19 — ONE schedule, no modes): the automatic's shift points follow a
// time-weighted throttle average.
//
// Drives stepDrivetrain alone with the rear wheels PINNED to a slow road-speed ramp (the fuel-map gate's
// method), so the shift logic is measured with nothing else in the loop:
//   1. floored = today's schedule: every upshift at shiftUpRPM (both engines, both boxes);
//   2. a light foot short-shifts: first upshift far below shiftUpRPM, top gear by 60 mph;
//   3. a keyboard feathering W through the real ramps shifts like a pad held at the same average,
//      and neither hunts;
//   4. kickdown: a floor held kickdownDelay drops a gear, a feathered tap does not.
//
// Run: node test/shift-schedule.mjs   (self-checking; exits non-zero on failure)

import { stepDrivetrain } from '../src/drivetrain.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { ENGINES } from '../data/engines.js'
import { TRANSMISSIONS } from '../data/transmissions.js'
import { makeIgnitionState, RUNNING } from '../src/ignition.js'

const DT = 1 / 60, MS_PER_MPH = 0.44704
let failures = 0
const check = (ok, msg) => { console.log(`  ${ok ? '✓' : '✗'} ${msg}`); if (!ok) failures++ }

// Ramp road speed from 0 at `mphPerS`, the pedal given per step by pedalAt(t, P). Returns every shift
// as { t, mph, from, to, rpm } (rpm = the coupled rpm it shifted at).
function ramp (P, pedalAt, { mphPerS = 1, toMph = 110 } = {}) {
  const vs = { throttle: 0, brake: 0, wheelOmega: [0, 0, 0, 0], ignition: makeIgnitionState(RUNNING) }
  const shifts = []
  let g = 1
  for (let i = 0; ; i++) {
    const t = i * DT, mph = t * mphPerS
    if (mph > toMph) break
    const v = mph * MS_PER_MPH
    vs.throttle = pedalAt(t, P)
    vs.wheelOmega.fill(v / P.wheelRadius)
    const before = vs.drivetrain?.coupledRPM ?? 0
    stepDrivetrain(vs, P, DT, v)
    if (vs.drivetrain.gear !== g) { shifts.push({ t, mph, from: g, to: vs.drivetrain.gear, rpm: before }); g = vs.drivetrain.gear }
  }
  return { shifts, vs }
}
// A keyboard: W held for `duty` of every second, through the game's own press/release ramps.
const feather = (duty) => {
  let s = 0, last = -1
  return (t, P) => {
    if (t !== last) { s = (t % 1) < duty ? Math.min(1, s + P.throttleRampRate * DT) : Math.max(0, s - P.releaseRampRate * DT); last = t }
    return s
  }
}
// No gear visited, left and re-entered within 1.5 s.
const hunts = (shifts) => shifts.filter((s, i) => i >= 2 && s.to === shifts[i - 2].to && s.t - shifts[i - 2].t < 1.5).length

const boxes = [
  ['V6 + 4R44E', { ...RANGER_PARAMS }],
  ['V6 + 5R55E', { ...RANGER_PARAMS, ...TRANSMISSIONS['5r55e'] }],
  ['I4 + 5R55E', { ...RANGER_PARAMS, ...ENGINES.duratec23, ...TRANSMISSIONS['5r55e'] }],
]

console.log('1. floored = today: every upshift at shiftUpRPM')
for (const [name, P] of boxes) {
  const { shifts } = ramp(P, () => 1, { toMph: 145 })   // the I4's 4→5 at 6000 rpm is ~138 mph locked up (DEC-749; a pinned ramp, not a top speed)
  const n = P.gearRatios.length - 1
  check(shifts.length === n && shifts.every(s => s.to === s.from + 1 && Math.abs(s.rpm - P.shiftUpRPM) < 60),
    `${name}: ${n} upshifts, each at ~${P.shiftUpRPM} rpm (${shifts.map(s => `${Math.round(s.rpm)}@${s.mph.toFixed(0)}mph`).join(', ')})`)
}

console.log('\n2. a light foot short-shifts into the low-rpm cells')
for (const [name, P] of boxes) {
  // The 1→2 point is set by the anti-hunt band, not shiftUpLightRPM: 2nd must land a band above its
  // own downshift point, and the 4R44E's 2.47→1.47 step is 1.68×, so ~3200 rpm on the V6 box.
  const { shifts } = ramp(P, () => 0.25, { toMph: 60 })
  const top = P.gearRatios.length
  check(shifts.length && shifts[0].rpm < 0.65 * P.shiftUpRPM && shifts.at(-1).to === top && hunts(shifts) === 0,
    `${name} at 25 %: first upshift ${Math.round(shifts[0]?.rpm)} rpm (< 65 % of ${P.shiftUpRPM}), top gear ${top} by 60 mph (${shifts.map(s => `${s.from}→${s.to}@${s.mph.toFixed(0)}`).join(' ')})`)
}

console.log('\n3. keyboard feathering shifts like a pad held at the same average')
for (const [name, P] of boxes) {
  const keys = ramp(P, feather(0.4), { toMph: 70 })
  // The keyboard's mean pedal, measured over the same run, held constant on the "pad".
  let sum = 0, n = 0; const f = feather(0.4)
  for (let i = 0; i * DT * 1 <= 70; i++) { sum += f(i * DT, P); n++ }
  const pad = ramp(P, () => sum / n, { toMph: 70 })
  const pairs = pad.shifts.map(p => keys.shifts.find(k => k.from === p.from && k.to === p.to))
  const worst = Math.max(...pad.shifts.map((p, i) => pairs[i] ? Math.abs(pairs[i].mph - p.mph) : Infinity))
  check(hunts(keys.shifts) === 0 && hunts(pad.shifts) === 0 && worst <= 6,
    `${name}, mean ${(sum / n).toFixed(2)}: same upshifts within ${worst.toFixed(1)} mph (≤ 6), no hunting — keys ${keys.shifts.map(s => `${s.from}→${s.to}@${s.mph.toFixed(0)}`).join(' ')} / pad ${pad.shifts.map(s => `${s.from}→${s.to}@${s.mph.toFixed(0)}`).join(' ')}`)
}

console.log('\n4. kickdown: a held floor drops a gear, a feathered tap does not')
{
  const P = { ...RANGER_PARAMS }
  // Cruise 40 mph on a light foot (3rd, ~2000 rpm — under kickdownRPM), then floor it or tap it once.
  const run = (tapS) => {
    const v = 40 * MS_PER_MPH
    const vs = { throttle: 0.2, brake: 0, wheelOmega: [0, 0, 0, 0].fill(v / P.wheelRadius), ignition: makeIgnitionState(RUNNING) }
    for (let i = 0; i < 20 / DT; i++) stepDrivetrain(vs, P, DT, v)
    const g0 = vs.drivetrain.gear
    let downAt = null
    for (let i = 0; i < 3 / DT; i++) {
      vs.throttle = i * DT < tapS ? 1 : 0.2
      stepDrivetrain(vs, P, DT, v)
      if (downAt === null && (vs.drivetrain.shifting ? vs.drivetrain.shiftTo : vs.drivetrain.gear) < g0) downAt = i * DT   // the decision
    }
    return { g0, downAt }
  }
  const floor = run(3), tap = run(0.3)
  check(floor.downAt !== null && floor.downAt >= P.kickdownDelay - DT && floor.downAt < P.kickdownDelay + 0.2,
    `floored from gear ${floor.g0} at 40 mph: kicks down after ${floor.downAt?.toFixed(2)} s (kickdownDelay ${P.kickdownDelay} s)`)
  check(tap.downAt === null, `a 0.3 s tap at the floor does not (gear ${tap.g0} held)`)
}

console.log('\n5. a shift takes time (owner 2026-11-20: "the shifts are too instantaneous"): drive is cut for autoShiftTime')
{
  const P = { ...RANGER_PARAMS }
  // Floored from rest on the ramp: from the step 1→2 is decided to the step it lands, no drive torque reaches the axle.
  const vs = { throttle: 1, brake: 0, wheelOmega: [0, 0, 0, 0], ignition: makeIgnitionState(RUNNING) }
  let t0 = null, t1 = null, maxT = 0
  for (let i = 0; i < 30 / DT && t1 === null; i++) {
    const v = 5 * i * DT * MS_PER_MPH   // 5 mph/s: past 1st's floored upshift by ~7 s
    vs.wheelOmega.fill(v / P.wheelRadius)
    const inFlight = !!vs.drivetrain?.shifting   // a shift was in flight coming into this step
    stepDrivetrain(vs, P, DT, v)
    const d = vs.drivetrain
    if (t0 === null && d.shifting) t0 = i * DT
    if (inFlight && d.gear === 1) maxT = Math.max(maxT, Math.abs(P._driveTorque[2]) + Math.abs(P._driveTorque[3]))
    if (t0 !== null && d.gear === 2) t1 = i * DT
  }
  const dur = t1 - t0
  check(P.autoShiftTime > 0 && t0 !== null && t1 !== null && Math.abs(dur - P.autoShiftTime) <= 1.5 * DT && maxT === 0,
    `1→2 takes ${dur.toFixed(3)} s (autoShiftTime ${P.autoShiftTime} s), drive torque ${maxT} N·m throughout`)
}

console.log('\n6. FEAT-388 (DEC-749): lock-up, the WOT kickdown to 1st, and the schedule on the driver\'s demand')
{
  const P = { ...RANGER_PARAMS }
  // Held at a road speed in a gear at a pedal for `s` seconds; demand (optional) is the asked pedal ahead of a trim.
  const hold = (mph, gear, throttle, s, demand) => {
    const v = mph * MS_PER_MPH
    const vs = { throttle, throttleDemand: demand, brake: 0, wheelOmega: [0, 0, 0, 0].fill(v / P.wheelRadius), ignition: makeIgnitionState(RUNNING),
      drivetrain: { engineRPM: P.engineIdleRPM, gear, shiftTimer: 0 } }
    let first = null
    for (let i = 0; i < s / DT; i++) { stepDrivetrain(vs, P, DT, v); const d = vs.drivetrain; if (first === null && d.shifting) first = d.shiftTo }
    const d = vs.drivetrain, turb = v / P.wheelRadius * P.gearRatios[d.gear - 1] * P.finalDrive * 30 / Math.PI
    return { d, turb, first }
  }
  const cruise = hold(55, 4, 0.2, 3)
  check(cruise.d.gear === 4 && Math.abs(cruise.d.engineRPM - cruise.turb) < 1, `55 mph in 4th, light foot: locked, engine ${cruise.d.engineRPM.toFixed(0)} = turbine ${cruise.turb.toFixed(0)} rpm`)
  const off = hold(55, 4, 0.2, 3), offP = { ...P, lockupRPM: 0 }
  { const v = 55 * MS_PER_MPH, vs = { throttle: 0.2, brake: 0, wheelOmega: [0, 0, 0, 0].fill(v / P.wheelRadius), ignition: makeIgnitionState(RUNNING), drivetrain: { engineRPM: P.engineIdleRPM, gear: 4, shiftTimer: 0 } }
    for (let i = 0; i < 3 / DT; i++) stepDrivetrain(vs, offP, DT, v)
    check(Math.abs(vs.drivetrain.engineRPM - off.turb / P.converterCouplingSR) < 1, `lockupRPM 0: unlocked, engine ${vs.drivetrain.engineRPM.toFixed(0)} = turbine / ${P.converterCouplingSR}`) }
  const first = hold(15, 1, 0.5, 2)
  check(first.d.lock === 0 && first.d.engineRPM > first.turb, `1st never locks (engine ${first.d.engineRPM.toFixed(0)} over turbine ${first.turb.toFixed(0)})`)
  // 2nd, accelerating 6 mph/s from 16 mph at a third of the pedal, then floored: 1st lands in the band. It kicks to 1st; the
  // projection alone refused that (1st on the WOT point within shiftLookahead at that acceleration; main 2026-12-17: held 2nd).
  let kick = null
  { let v = 16 * MS_PER_MPH
    const vs = { throttle: 0.3, brake: 0, wheelOmega: [0, 0, 0, 0].fill(v / P.wheelRadius), ignition: makeIgnitionState(RUNNING), drivetrain: { engineRPM: P.engineIdleRPM, gear: 2, shiftTimer: 0 } }
    for (let i = 0; i < 3.2 / DT; i++) {
      v += 6 * MS_PER_MPH * DT; vs.wheelOmega.fill(v / P.wheelRadius); vs.throttle = i * DT < 2 ? 0.3 : 1
      stepDrivetrain(vs, P, DT, v); if (kick === null && vs.drivetrain.shifting) kick = vs.drivetrain.shiftTo
    } }
  check(kick === 1, `floored in 2nd at ~28 mph, accelerating: kicks down to 1st (${kick ?? 'held'})`)
  // A launch trimmed to 0.75 by the driver's traction foot, asking for the floor: revs 1st out to the WOT point.
  const shiftAt = (demand) => {
    const vs = { throttle: 0.75, throttleDemand: demand, brake: 0, wheelOmega: [0, 0, 0, 0], ignition: makeIgnitionState(RUNNING) }
    for (let i = 0; i < 30 / DT; i++) {
      const v = 5 * i * DT * MS_PER_MPH; vs.wheelOmega.fill(v / P.wheelRadius)
      const before = vs.drivetrain?.coupledRPM ?? 0
      stepDrivetrain(vs, P, DT, v)
      if (vs.drivetrain.shifting) return before
    }
  }
  const asked = shiftAt(1), trimmed = shiftAt(undefined)
  check(Math.abs(asked - P.shiftUpRPM) < 100 && trimmed < P.shiftUpRPM - 600, `pedal 0.75 asking for the floor: 1→2 at ${asked.toFixed(0)} rpm (the pedal alone: ${trimmed.toFixed(0)})`)
}

console.log(`\nSHIFT-SCHEDULE GATE: ${failures ? `${failures} FAILURE(S)` : 'all checks passed ✓'}`)
process.exit(failures ? 1 : 0)
