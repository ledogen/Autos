// GATE (FEAT-33): the ignition switch + starter — the key state machine and the drivetrain gating
// it drives. Pure math, no world: stepIgnition is a state machine and stepDrivetrain is called
// directly with a hand-built vehicleState, so this runs in milliseconds.
//
// What it locks down:
//   1. Hold-to-crank catches after ignitionCatchTime, and NOT before.
//   2. Releasing early aborts and DISCARDS the crank progress (the whole "crank it again" feel).
//   3. Catch time scales with engineHealth — the seam the SM-3 wear model plugs into.
//   4. A tap while RUNNING kills the engine, and HOLDING the key through that shutoff does not
//      immediately restart it (entering CRANKING needs a fresh press, not a held key).
//   5. Drivetrain gating: OFF/CRANKING make no drive torque, a killed engine in gear DRAGS
//      (retarding torque opposing the wheels) and that drag fades out toward a stop.
//   6. THE DEFAULT: a vehicleState with NO ignition field behaves exactly like today's drivetrain.
//      Every other headless gate relies on this, so it is asserted here rather than assumed.
//   7. FEAT-120 start transient (drivetrain.js stepStart): from rest the engine reaches a cranking
//      speed; the catch flares above idle and settles to the idle target, then hands back to the
//      quasi-static model; a cold engine fast-idles, a warm one does not; no drive torque throughout.
//
// Run: node test/ignition-starter.mjs        (self-checking; exits non-zero on failure)

import { TRANSMISSIONS } from '../data/transmissions.js'
import { stepIgnition, keyPosition, makeIgnitionState, OFF, CRANKING, RUNNING } from '../src/ignition.js'
import { stepDrivetrain } from '../src/drivetrain.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { ENGINES } from '../data/engines.js'

const DT = 1 / 60
let failures = 0
const fail = (msg) => { console.log(`  ✗ ${msg}`); failures++ }
const pass = (msg) => { console.log(`  ✓ ${msg}`) }
const check = (cond, msg) => (cond ? pass(msg) : fail(msg))

const P = { ...RANGER_PARAMS }

/** Hold the key for `secs` from a fresh state; returns the state and how long it took to catch. */
function crankFor (secs, health = 1) {
  const vs = { ignition: makeIgnitionState(OFF), engineHealth: health }
  let caught = null
  for (let t = 0; t < secs - 1e-9; t += DT) {
    stepIgnition(vs, P, DT, true)
    if (vs.ignition.event === 'catch' && caught === null) caught = t + DT
  }
  return { vs, caught }
}

console.log('\n── 1. hold-to-crank catches at ignitionCatchTime ─────────────────────────────')
{
  const nominal = P.ignitionCatchTime
  const short = crankFor(nominal * 0.6)
  check(short.caught === null && short.vs.ignition.state === CRANKING,
    `still cranking at ${(nominal * 0.6).toFixed(2)}s (< catch time ${nominal}s), state=${short.vs.ignition.state}`)

  const full = crankFor(nominal + 4 * DT)
  check(full.vs.ignition.state === RUNNING, 'engine RUNNING after a full crank')
  // Tolerance is 2 steps: one for the fixed-step quantization of the catch threshold itself, one
  // for this loop's own float drift accumulating t += DT. Not slack in the model.
  const err = Math.abs(full.caught - nominal)
  check(err <= 2 * DT + 1e-9, `caught at ${full.caught.toFixed(3)}s vs nominal ${nominal}s (within two steps)`)
}

console.log('\n── 2. releasing early aborts and discards the crank ──────────────────────────')
{
  const vs = { ignition: makeIgnitionState(OFF) }
  const almost = P.ignitionCatchTime * 0.9
  for (let t = 0; t < almost; t += DT) stepIgnition(vs, P, DT, true)
  stepIgnition(vs, P, DT, false)                       // let go one beat short
  check(vs.ignition.state === OFF && vs.ignition.event === 'abort', 'released early → OFF with an abort event')
  check(vs.ignition.crank === 0, 'crank progress discarded on release')
  // Crank again for the same not-quite-enough time: if progress had carried over it would fire.
  for (let t = 0; t < almost; t += DT) stepIgnition(vs, P, DT, true)
  check(vs.ignition.state === CRANKING, 'a second partial crank does NOT inherit the first one and start the engine')
}

console.log('\n── 3. catch time scales with engine health (the SM-3 wear seam) ──────────────')
{
  // Linear 0.25 s → ignitionCatchTimeWorn as health → 0: a worn engine still starts (owner, 2026-10-22,
  // "otherwise we don't have a game"). At exactly 0 it has SEIZED and never catches (FEAT-162, owner
  // approved 2026-11-06 — the tow and recovery give that a game now).
  const dead = crankFor(10, 0)
  check(dead.caught === null, 'health 0 is a seized engine: ten seconds of cranking never catch it')
  const nearDead = crankFor(P.ignitionCatchTimeWorn + 4 * DT, 0.02)
  const nearWorn = P.ignitionCatchTime + 0.98 * (P.ignitionCatchTimeWorn - P.ignitionCatchTime)
  check(Math.abs(nearDead.caught - nearWorn) <= 2 * DT + 1e-9,
    `health 0.02 catches at ${nearDead.caught.toFixed(2)}s ≈ ${nearWorn.toFixed(2)}s (just shy of ignitionCatchTimeWorn ${P.ignitionCatchTimeWorn}s)`)
  const half = crankFor(P.ignitionCatchTimeWorn + 4 * DT, 0.5)
  const mid = 0.5 * (P.ignitionCatchTime + P.ignitionCatchTimeWorn)
  check(Math.abs(half.caught - mid) <= 2 * DT + 1e-9, `health 0.5 catches at ${half.caught.toFixed(2)}s ≈ midpoint ${mid.toFixed(2)}s`)
  const missing = crankFor(P.ignitionCatchTime + 4 * DT, undefined)
  check(Math.abs(missing.caught - P.ignitionCatchTime) <= 2 * DT + 1e-9, 'ABSENT engineHealth reads as 1 (nominal catch time)')
}

console.log('\n── 4. tap kills it; holding through the shutoff does not restart it ──────────')
{
  const vs = { ignition: makeIgnitionState(RUNNING) }
  stepIgnition(vs, P, DT, true)
  check(vs.ignition.state === OFF && vs.ignition.event === 'shutoff', 'tap while RUNNING → OFF (shutoff event)')
  // Keep the finger DOWN for far longer than any catch time.
  for (let t = 0; t < P.ignitionCatchTimeWorn * 2; t += DT) stepIgnition(vs, P, DT, true)
  check(vs.ignition.state === OFF, 'still OFF after holding the key down past every catch time — no accidental restart')
  stepIgnition(vs, P, DT, false)                        // release
  const re = crankFor(P.ignitionCatchTime + 4 * DT)     // fresh press restarts normally
  check(re.vs.ignition.state === RUNNING, 'a fresh press after releasing cranks and catches normally')
}

console.log('\n── 5. key position: OFF 10 o’clock, ON 12, START 2 (held past the catch) ─────')
{
  check(keyPosition(makeIgnitionState(OFF)) === 'off', 'OFF ⇒ off detent')
  check(keyPosition(makeIgnitionState(RUNNING)) === 'on', 'RUNNING ⇒ on detent')
  check(keyPosition(undefined) === 'on', 'absent ignition ⇒ on detent (the RUNNING default)')
  const vs = { ignition: makeIgnitionState(OFF) }
  stepIgnition(vs, P, DT, true)
  check(keyPosition(vs.ignition) === 'start', 'cranking ⇒ start detent')
  for (let t = 0; t < P.ignitionCatchTime + 4 * DT; t += DT) stepIgnition(vs, P, DT, true)
  check(vs.ignition.state === RUNNING && keyPosition(vs.ignition) === 'start',
    'caught but still held ⇒ key STAYS at start until released')
  stepIgnition(vs, P, DT, false)
  check(keyPosition(vs.ignition) === 'on', 'released after the catch ⇒ key springs back to on')
}

console.log('\n── 6. drivetrain gating ──────────────────────────────────────────────────────')
{
  // Rolling at ~20 m/s in top gear, foot flat — the case that must differ most between states.
  const omega = 20 / (P.wheelRadius || 0.368)
  const mkState = (ignition) => ({
    throttle: 1, brake: 0, wheelOmega: [omega, omega, omega, omega],
    drivetrain: { engineRPM: 2000, gear: 4, shiftTimer: 0, activeGear: 4, SR: 0, TR: 1 },
    ...(ignition ? { ignition: makeIgnitionState(ignition) } : {}),
  })
  const run = (vs, params) => { stepDrivetrain(vs, params, DT, 20); return params._driveTorque.slice() }

  const pRun = { ...P }; const tRun = run(mkState(RUNNING), pRun)
  const pNone = { ...P }; const tNone = run(mkState(null), pNone)
  check(tRun.every((v, i) => v === tNone[i]),
    `a vehicleState with NO ignition field == RUNNING (rear torque ${tNone[2].toFixed(1)} N·m) — the headless-gate default`)
  check(tRun[2] > 0, 'RUNNING at full throttle makes positive drive torque')

  const pCrank = { ...P }; const vsCrank = mkState(CRANKING)
  const tCrank = run(vsCrank, pCrank)
  check(tCrank.every(v => v === 0), 'CRANKING makes NO drive torque at any wheel')
  check(vsCrank.drivetrain.engineRPM > 0 && vsCrank.drivetrain.engineRPM < 2000,
    `CRANKING drags a spinning engine down toward cranking speed (${vsCrank.drivetrain.engineRPM.toFixed(0)} rpm, falling from 2000)`)

  const pOff = { ...P }; const vsOff = mkState(OFF)
  const tOff = run(vsOff, pOff)
  check(tOff[2] < 0 && tOff[3] < 0, `OFF in gear DRAGS the wheels (${tOff[2].toFixed(1)} N·m per rear wheel, opposing +ω)`)
  check(tOff[0] === 0 && tOff[1] === 0, 'the drag lands on the driven axle only')

  // …and that drag fades out as the converter decouples near a stop.
  const slow = 1.2                                     // m/s — barely rolling
  const wSlow = slow / (P.wheelRadius || 0.368)
  const pSlow = { ...P }
  const vsSlow = { ...mkState(OFF), wheelOmega: [wSlow, wSlow, wSlow, wSlow] }
  stepDrivetrain(vsSlow, pSlow, DT, slow)
  check(Math.abs(pSlow._driveTorque[2]) < Math.abs(tOff[2]) * 0.2,
    `key-off drag fades toward a stop (${Math.abs(pSlow._driveTorque[2]).toFixed(2)} N·m at ${slow} m/s vs ${Math.abs(tOff[2]).toFixed(1)} at 20 m/s)`)

  // Reversed rotation ⇒ reversed drag. A retarding torque must always oppose the wheels, or a
  // key-off roll backwards down a hill would be ACCELERATED by the dead engine.
  const pRev = { ...P }
  const vsRev = { ...mkState(OFF), wheelOmega: [-omega, -omega, -omega, -omega] }
  stepDrivetrain(vsRev, pRev, DT, -20)
  check(pRev._driveTorque[2] > 0, `rolling backwards, the drag flips sign (${pRev._driveTorque[2].toFixed(1)} N·m) — always retarding`)
}

console.log('\n── 7. start transient (FEAT-120) ──────────────────────────────────────────────')
for (const engine of ['vulcan30', 'duratec23']) for (const box of ['auto', 'm5odr1']) {
  // the debug menu's engine and gearbox swaps are the same Object.assign; the manual starts in neutral
  const P = { ...RANGER_PARAMS, ...ENGINES[engine], ...(box === 'auto' ? {} : TRANSMISSIONS[box]) }
  console.log(`  [${engine} · ${box}]`)
  // Key held from rest at tempC; catch time stretched so the crank reaches steady speed first.
  // Returns the per-step rpm trace plus the step the engine caught on.
  const start = (tempC, catchS, holdS = catchS + 0.1, secs = 5) => {
    const p = { ...P, ignitionCatchTime: catchS }
    const vs = { throttle: 0, brake: 0, clutch: 1, wheelOmega: [0, 0, 0, 0], engineTempC: tempC,
      ignition: makeIgnitionState(OFF), drivetrain: { engineRPM: 0, gear: 1, shiftTimer: 0, mGear: 0 } }
    const rpm = [], torque = []; let caughtAt = -1
    for (let i = 0; i < secs / DT; i++) {
      stepIgnition(vs, p, DT, i * DT < holdS)
      if (vs.ignition.event === 'catch') caughtAt = i
      stepDrivetrain(vs, p, DT, 0)
      rpm.push(vs.drivetrain.engineRPM); torque.push(Math.max(...p._driveTorque.map(Math.abs)))
    }
    return { vs, rpm, torque, caughtAt }
  }
  const win = (a, i0, i1) => a.slice(i0, i1)
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length

  // Cranking: a 2 s crank, steady part 1.0–2.0 s.
  const m = mean(win(start(25, 2.0).rpm, Math.round(1.0 / DT), Math.round(2.0 / DT)))
  // Real cranking is 120–400 rpm; the owner set 450 (2026-10-22) so the starter doesn't sound like
  // it is barely turning over, hence the 500 ceiling.
  check(m > 120 && m < 500, `cranks at ${m.toFixed(0)} rpm (real cranking 120–400; owner's 450)`)

  // Catch, flare, settle — at the healthy catch time.
  for (const [T, idleT] of [[25, P.idleColdRPM], [95, P.engineIdleRPM]]) {
    const { vs, rpm, torque, caughtAt } = start(T, P.ignitionCatchTime)
    const peak = Math.max(...rpm.slice(caughtAt))
    check(caughtAt >= 0 && peak > idleT + 150 && peak < 2200, `${T} °C: the catch flares to ${peak.toFixed(0)} rpm (idle ${idleT} + 150 … 2200)`)
    const settledAt = rpm.findIndex((r, i) => i > caughtAt + 6 && rpm.slice(i).every(x => Math.abs(x - idleT) < 30))   // ±30: the manual's P-only idle valve holds ~+20
    check(settledAt > 0 && (settledAt - caughtAt) * DT < 3, `${T} °C: settles to ${idleT} rpm in ${((settledAt - caughtAt) * DT).toFixed(2)} s (< 3 s)`)
    check(vs.drivetrain.starting === false, `${T} °C: the flare ends and hands back to the running model`)
    check(torque.every(t => t === 0), `${T} °C: no drive torque at any wheel from key-on to idle`)
  }
}

console.log('\n── 8. bump start (FEAT-258): already turning above ignitionBumpStartRPM, the press starts it ─')
{
  const at = (rpm, extra = {}) => ({ ignition: makeIgnitionState(OFF), drivetrain: { engineRPM: rpm }, ...extra })
  const a = at(P.ignitionBumpStartRPM + 50)
  stepIgnition(a, P, DT, true)
  check(a.ignition.state === RUNNING && a.ignition.event === 'catch', `${P.ignitionBumpStartRPM + 50} rpm at the press: RUNNING on that step (event ${a.ignition.event})`)
  const b = at(P.ignitionBumpStartRPM - 50)
  stepIgnition(b, P, DT, true)
  check(b.ignition.state === CRANKING, `${P.ignitionBumpStartRPM - 50} rpm: it cranks as usual (${b.ignition.state})`)
  const c = at(1200, { engineHealth: 0 })
  stepIgnition(c, P, DT, true)
  check(c.ignition.state !== RUNNING, `a seized engine does not bump start (${c.ignition.state})`)
  const d = at(1200, { fuel: { gal: 0 } })
  stepIgnition(d, P, DT, true)
  check(d.ignition.state !== RUNNING, `an empty tank does not bump start (${d.ignition.state})`)
  // The starter's own spin is not a bump start: crank a worn engine, let go, press again at once with the
  // engine still at crank speed (450 > 300) — it must crank again, not start (or a tap-tap beats the catch time).
  const e = at(0, { engineHealth: 0.2 })
  for (let t = 0; t < 0.5; t += DT) { stepIgnition(e, P, DT, true); e.drivetrain.engineRPM = P.ignitionCrankRPM }
  stepIgnition(e, P, DT, false)
  check(e.ignition.event === 'abort', 'worn engine: let go before the catch')
  stepIgnition(e, P, DT, true)
  check(e.ignition.state === CRANKING, `re-pressed at ${P.ignitionCrankRPM} rpm of starter spin: cranks again (${e.ignition.state})`)
  // …but once that spin has died below the threshold, a later driveline spin counts again.
  stepIgnition(e, P, DT, false); e.drivetrain.engineRPM = 100; stepIgnition(e, P, DT, false)
  e.drivetrain.engineRPM = 900; stepIgnition(e, P, DT, true)
  check(e.ignition.state === RUNNING, `spin died, then 900 rpm off the wheels: bump starts (${e.ignition.state})`)
}

// 9. FEAT-364: the cluster's warning lamps show the real fault in EVERY key position (the key off no longer
// blanks them); BRAKE and CHECK ENGINE keep their momentary bulb check at START only.
console.log('\n── 9. cluster lamps by key position (FEAT-364) + the gear (DEC-862) ─')
{
  // The lamp senders are plain fields, so a canvas that swallows every call is enough to build the cluster.
  const ctx = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 8 }) : ctx), apply: () => ctx, set: () => true })
  const canvas = () => ({ style: {}, getContext: () => ctx, addEventListener () {} })
  globalThis.window = { devicePixelRatio: 1 }
  globalThis.document = { createElement: canvas }
  const { GaugeCluster } = await import('../src/cluster.js')
  const cl = new GaugeCluster(canvas())
  const lamps = () => [cl._lowLit(), cl._flatLit(), cl._brakeLit(), cl._checkEngineLit(), cl._overheatLit()]
  for (const pos of ['off', 'on', 'start']) {
    cl.setIgnition(pos)
    cl.setLowFuel(false); cl.setFlat(false); cl.setParkBrake(false); cl.setCheckEngine(false); cl.setOverheat(false)
    const bulb = pos === 'start'
    check(lamps().join() === [false, false, bulb, bulb, false].join(), `${pos}: no fault, ${bulb ? 'BRAKE+CE bulb check only' : 'all dark'}`)
    cl.setLowFuel(true); cl.setFlat(true); cl.setParkBrake(true); cl.setCheckEngine(true); cl.setOverheat(true)
    check(lamps().every(Boolean), `${pos}: every fault lights its lamp`)
    const drawn = []   // DEC-862: the gear is drawn in every key position, a manual's and an automatic's
    const rec = new Proxy({}, { get: (_, k) => k === 'fillText' ? (s) => drawn.push(s) : () => {}, set: () => true })
    for (const g of ['R', 'N', '5', 'D3']) { cl.setGear(g); cl._drawGear(rec) }
    check(drawn.join() === 'R,N,5,D3', `${pos}: the gear shows (${drawn.join(' ')})`)
  }
}

// 10. DEC-864: what of the cluster glows on the cockpit's dash. Every solid color the cluster paints, through the shader's own
// thresholds: the markings, needles, gear and lit lamps glow, the plastic and the unlit lenses do not.
console.log('\n── 10. the dash cluster at night (DEC-864) ─')
{
  const { GaugeCluster, DASH_GLOW, DASH_METAL, DASH_LAMPS, dashGlowShader } = await import('../src/cluster.js')
  const used = new Set()
  const ctx = new Proxy(function () {}, { apply: () => ctx, get: (t, k) => (k === 'measureText' ? () => ({ width: 8 }) : ctx),
    set: (t, k, v) => { if ((k === 'fillStyle' || k === 'strokeStyle') && typeof v === 'string' && v[0] === '#') used.add(v); return true } })
  const canvas = () => ({ style: {}, getContext: () => ctx, addEventListener () {} })
  globalThis.document = { createElement: canvas }
  const cl = new GaugeCluster(canvas())
  for (const on of [false, true]) {
    cl.setLowFuel(on); cl.setFlat(on); cl.setParkBrake(on); cl.setCheckEngine(on); cl.setOverheat(on)
    for (const [mode, dead] of [[0, false], [1, false], [2, false], [1, true]]) for (const g of ['R', '3']) { cl.setHeadlights(mode, dead); cl.setGear(g); cl.update(0.02, 9, 2000) }
  }
  const glow = (hex) => {
    const L = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
    const t = Math.max(0, Math.min(1, (Math.max(...L) - DASH_GLOW[0]) / (DASH_GLOW[1] - DASH_GLOW[0])))
    return t * t * (3 - 2 * t)
  }
  const lit = [...used].filter((c) => glow(c) === 1).sort(), dark = [...used].filter((c) => glow(c) === 0)
  check(lit.join() === ['#3d84ff', '#3fd45e', '#d8402c', '#e8e6e0', '#e8e8e0', '#f2f0ea', '#ff3a26', '#ff9a1f'].join(), `glow: the white, the red, needles, gear, lit lamps (${lit.join(' ')})`)
  check(lit.length + dark.length === used.size && dark.includes('#575049') && dark.includes('#1a1613'), `${dark.length} plastic, face and unlit-lens colors do not, none in between`)
  const { ShaderLib } = await import('three')
  const fs = dashGlowShader(ShaderLib.standard.fragmentShader)
  check(fs.includes('float dashK') && fs.indexOf('mix(gl_FragColor.rgb, dashLit') > fs.indexOf('<tonemapping_fragment>'), 'the shader hooks are in place')
  check(DASH_METAL.u > 0.5 && DASH_METAL.u < 1 && DASH_METAL.v > 0 && DASH_METAL.v < 0.5, 'the key metal cut-out sits bottom right')
  // FEAT-434: the markings glow by the headlight switch's uniform, a lit lamp without it; and the row of lamps clears the steering
  // wheel's hub from the driver's eye. Heights and depths in the model's frame: the eye is camera.js COCKPIT_EYE_LOCAL, the hub
  // ranger.py SW_AT, tilted 66 degrees, its pad's top edge 44 mm up it and 14 mm in front to 30 mm behind.
  check(fs.startsWith('uniform float uDashBulbs;') && fs.includes('? 1.0 : uDashBulbs)'), 'the markings follow the headlights, a lit lamp does not')
  const { VEHICLE_MODELS } = await import('../data/vehicle-models.js')
  const c = VEHICLE_MODELS.ranger.cluster, tilt = 66 * Math.PI / 180, eye = { y: 1.40, z: 0.32 }
  const over = Math.max(...[0.014, -0.030].map((d) => {
    const y = 1.018 + 0.044 * Math.sin(tilt) + d * Math.cos(tilt), z = -(0.261 + 0.044 * Math.cos(tilt) - d * Math.sin(tilt))
    return eye.y + (y - eye.y) * (c.z - eye.z) / (z - eye.z)
  }))
  const foot = c.y0 + (c.y1 - c.y0) * (DASH_LAMPS[0].v - DASH_LAMPS[0].dv)
  check(foot > over, `the warning lamps stand clear of the steering wheel's hub (${((foot - over) * 1000).toFixed(1)} mm)`)
}

console.log(`\n${'═'.repeat(64)}`)
if (failures) { console.log(`IGNITION GATE: ${failures} FAILURE(S)`); process.exit(1) }
console.log('IGNITION GATE: all checks passed ✓')
