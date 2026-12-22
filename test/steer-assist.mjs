// test/steer-assist.mjs — FEAT-338 (DEC-537): the two steering settings through the REAL updateVehicle + stepPhysics.
//
//   Steering assist (PAD_PARAMS.steerAssist): full stick on turn-in holds the front slip angle at k·α_opt (the tire's
//     path-normal optimum, tire.js optimalSlipAngle); in a slide the countersteer side opens to full lock.
//   Oversteer assist (PAD_PARAMS.oversteerAssist): δ = G·θ_f + stick·k·α_opt, G = oversteerGain (DEC-585: 0.5, half the
//     first build's self-countersteer, which made a tank slapper — § 6 pins both).
//   DEC-585: with the steering assist on the stick runs through the turning-force map (tire.js turnForceStick, § 5) and
//     center softening is off; off, softening applies (gamepad.js, the root of pad.steer).
//   Both off: the steering trace (pad, keyboard, AI) is bit-identical to before FEAT-338 (hashes pinned below).
//
// Pure node: DOM stubs only. `--trace` prints the per-run numbers.
const listeners = {}
globalThis.document = { addEventListener: (t, f) => { (listeners[t] ??= []).push(f) }, body: { classList: { toggle () {} } } }
globalThis.window = globalThis
let raf = null   // gamepad.js's poll loop, run by hand in § 5
globalThis.requestAnimationFrame = (f) => { raf = f; return 0 }
let pads = []
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true })

const { createHash } = await import('node:crypto')
const { updateVehicle, setAutoDriver } = await import('../src/vehicle.js')
const { pad, PAD_PARAMS } = await import('../src/gamepad.js')
const { makeVehicleState } = await import('../src/vehicle-state.js')
const { RANGER_PARAMS } = await import('../data/ranger.js')

let fails = 0
const check = (label, ok, detail = '') => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`); if (!ok) fails++ }
const key = (k, down) => { for (const f of listeners[down ? 'keydown' : 'keyup']) f({ key: k, shiftKey: false, ctrlKey: false, metaKey: false }) }

// ── 1. Both off: the steering trace is today's, bit for bit ─────────────────────────────────────────────────────────
// The hash is of steerAngle quantised to 1 µrad: Windows x64 vs Apple ARM float math differs by ~1e-13 (INFRA-01), and a 1-ulp
// input nudge moves the pad/ai traces by only ~1.5e-14 rad (measured), so a 1e-6 grid (flip chance ~1e-4 per run) absorbs it
// while any real behaviour change (≫ 5e-5°) still moves the hash.
// Kinematic script (no physics): speed 0 → 35 m/s with a side-slip and a yaw rate, the stick / keys / AI sweeping.
function trace (mode) {
  const vs = makeVehicleState(RANGER_PARAMS); vs.parked = false
  const out = new Int32Array(1200)   // steerAngle in µrad, rounded (INFRA-01: absorbs cross-machine ulp drift)
  for (let i = 0; i < 1200; i++) {
    const t = i / 60, v = 35 * t / 20
    vs.velocity.set(2 * Math.sin(t), 0, -v); vs.angularVelocity.set(0, 0.6 * Math.sin(0.7 * t), 0)
    if (mode === 'pad') { pad.active = true; pad.steer = Math.sin(1.3 * t) }
    if (mode === 'keys') { const p = Math.floor(t / 0.8) % 4; key('a', p === 0); key('d', p === 2) }
    if (mode === 'ai') setAutoDriver({ throttle: 0, brake: 0, steer: 0.6 * Math.sin(1.1 * t), hand: false, key: false, clutch: 0, shift: 0 })
    updateVehicle(vs, RANGER_PARAMS, 1 / 60)
    out[i] = Math.round(vs.steerAngle * 1e6)
  }
  pad.active = false; pad.steer = 0; key('a', false); key('d', false); setAutoDriver(null)
  return createHash('sha256').update(Buffer.from(out.buffer)).digest('hex').slice(0, 16)
}
const PINNED = { pad: 'c0251563bee69850', keys: '14c3210a49fd6988', ai: 'd74a9ac50ee08d97' }   // today's (pre-FEAT-338) traces with the steering assist off, µrad-quantised (the old raw-float pins verified identical on the Mac before quantising)
PAD_PARAMS.steerAssist = false; PAD_PARAMS.oversteerAssist = false
for (const m of ['pad', 'keys', 'ai']) {
  const h = trace(m)
  check(`1. both off: ${m} steering trace identical (µrad) to pre-FEAT-338 (${h})`, h === PINNED[m], `pinned ${PINNED[m]}`)
}
PAD_PARAMS.steerAssist = true; PAD_PARAMS.oversteerAssist = true
check(`1. the AI ignores both settings (${trace('ai')})`, trace('ai') === PINNED.ai)

// ── The real truck on flat ground, μ 0.8 ────────────────────────────────────────────────────────────────────────────
const THREE = await import('three')
const { stepPhysics } = await import('../src/physics.js')
const { frontAxleTravel } = await import('../src/vehicle.js')
const { optimalSlipAngle } = await import('../src/tire.js')
const { makeEngineCtx } = await import('./lib/engine-ctx.mjs')
const TRACE = process.argv.includes('--trace')
const DT = 1 / 60, D = 180 / Math.PI
const P = { ...RANGER_PARAMS, frictionCoeff: 0.8 }
P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]; P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
const FULL = P.maxSteerAngle, CAP = PAD_PARAMS.steerSlipFrac * optimalSlipAngle(P)
const queryContacts = (cx, cy, cz, r) => {
  const gd = r - cy
  return gd > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: gd, contactPoint: new THREE.Vector3(cx, 0, cz) }] : []
}
const SET = { off: [false, false], steer: [true, false], over: [false, true], both: [true, true] }

/**
 * One run: the truck at V0 m/s (body slip `beta` rad, + = traveling to the right of the nose; yaw rate `r0`), the
 * controls from `drive(t, vs)` → { stick (pad, + right like the hardware), keys ('a' | 'd' | ''), ai (road-wheel rad) }.
 * Coasting: a speed loop on the throttle power-oversteers this RWD truck mid-corner whatever the steering does, which
 * would test the foot, not the hands. Returns one sample per step.
 */
async function run ({ set, V0, beta = 0, r0 = 0, T = 3, drive }) {
  ;[PAD_PARAMS.steerAssist, PAD_PARAMS.oversteerAssist] = SET[set]
  const vs = makeVehicleState(P); vs.parked = false
  vs.velocity.set(V0 * Math.sin(beta), 0, -V0 * Math.cos(beta)); vs.angularVelocity.set(0, r0, 0)
  vs.wheelOmega.fill(V0 / P.wheelRadius)
  const ctx = await makeEngineCtx(vs, P, { groundFn: () => 0, extent: 256, cell: 4 })
  const out = []
  for (let i = 0, n = Math.round(T / DT); i < n; i++) {
    const t = i * DT, c = drive(t, vs)
    const v = Math.hypot(vs.velocity.x, vs.velocity.z)
    const thr = 0
    pad.active = c.stick != null; pad.steer = c.stick ?? 0; pad.throttle = thr; pad.brake = 0
    key('a', c.keys === 'a'); key('d', c.keys === 'd'); key('w', c.stick == null && c.ai == null && thr > 0.3)
    setAutoDriver(c.ai != null ? { throttle: thr, brake: 0, steer: c.ai, hand: false, key: false, clutch: 0, shift: 0 } : null)
    updateVehicle(vs, P, DT)
    stepPhysics(vs, P, DT, queryContacts, ctx)
    const f = frontAxleTravel(vs, P)
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(vs.quaternion), left = new THREE.Vector3(-1, 0, 0).applyQuaternion(vs.quaternion)
    const psi = Math.atan2(-vs.velocity.x, -vs.velocity.z)   // the PATH's heading: lateral g = v·dψ/dt (a spin's yaw is not)
    const dpsi = out.length ? Math.atan2(Math.sin(psi - out.at(-1).psi), Math.cos(psi - out.at(-1).psi)) : 0
    out.push({ t, steer: vs.steerAngle, thetaF: vs.steerSlipTheta, alphaF: vs.steerAngle - f.theta, v, yaw: f.yaw, psi,
      beta: Math.atan2(-vs.velocity.dot(left), vs.velocity.dot(fwd)), latG: v * dpsi / DT / 9.81 })
  }
  ctx.dispose(); pad.active = false; pad.steer = 0; key('a', false); key('d', false); key('w', false); setAutoDriver(null)
  return out
}
const after = (s, t0) => s.filter(x => x.t >= t0)
const max = (a) => Math.max(...a), min = (a) => Math.min(...a), mean = (a) => a.reduce((p, c) => p + c, 0) / a.length
const fmt = (x, d = 1) => x.toFixed(d)
console.log(`α_opt ${fmt(optimalSlipAngle(P) * D, 2)}°, cap k·α_opt ${fmt(CAP * D, 2)}°, full lock ${fmt(FULL * D)}°`)

// ── 2. Turn-in: full stick left from straight, held 3 s, coasting. While the wheel is turned left (the cap not floored by
// a spin, § 3), the steering assist holds α_f ≤ cap against the filtered θ_f it steers by; against the raw θ_f the
// low-pass lag (steerSlipTau × a body slip growing ~20°/s) reads up to ~1.3° over, so 1.5° there (the proposal's band).
for (const V0 of [15, 20, 25, 30]) {
  const rows = {}
  for (const [name, set, drive] of [
    ['steer', 'steer', () => ({ stick: -1 })], ['over', 'over', () => ({ stick: -1 })], ['both', 'both', () => ({ stick: -1 })],
    ['off (full lock)', 'off', () => ({ stick: -1 })], ['old envelope', 'off', () => ({ ai: FULL })],
    ['keys steer', 'steer', () => ({ keys: 'a' })], ['keys old', 'off', () => ({ keys: 'a' })]]) {
    const s = await run({ set, V0, drive }), turnIn = s.filter(x => x.t <= 1)
    const turned = turnIn.filter(x => x.steer > 0.5 / D)
    const r = rows[name] = { aMax: max(turned.map(x => x.alphaF)), aCmd: max(turned.map(x => x.steer - x.thetaF)), a05: s[30].alphaF,
      g: max(turnIn.map(x => x.latG)), dv: V0 - s.at(-1).v, beta: max(s.map(x => Math.abs(x.beta))) }
    if (TRACE) console.log(`   ${V0} m/s ${name.padEnd(16)} α_f @0.5 s ${fmt(r.a05 * D)}°, max ${fmt(r.aMax * D)}°  peak lat ${fmt(r.g, 2)} g  speed lost in 3 s ${fmt(r.dv)} m/s  |β| max ${fmt(r.beta * D)}°`)
    if (name === 'steer' || name === 'both' || name === 'keys steer')
      check(`2. ${V0} m/s ${name}: full stick on turn-in holds the front slip at the cap — against the filtered θ_f ${fmt(r.aCmd * D, 2)}° ≤ ${fmt(CAP * D, 2)}°, measured ${fmt(r.aMax * D, 2)}° (+1.5° for the low-pass lag)`,
        r.aCmd <= CAP + 1e-9 && r.aMax <= CAP + 1.5 / D)
  }
  check(`2. ${V0} m/s oversteer assist: full stick puts the front at the cap (${fmt(rows.over.a05 * D, 2)}° at 0.5 s, within 1.5° of ${fmt(CAP * D, 2)}°)`, Math.abs(rows.over.a05 - CAP) < 1.5 / D)
  check(`2. ${V0} m/s: the steering assist carries more speed than full lock (lost ${fmt(rows.steer.dv)} vs ${fmt(rows['off (full lock)'].dv)} m/s)`, rows.steer.dv < rows['off (full lock)'].dv)
}

// ── 3. Slides. A big one (20 m/s, 30° body slip, yawing left 1 rad/s) and a small one (10°, 0.8 rad/s), where θ_f + cap
// alone would stop the countersteer at ~23°: only the steering assist's oversteer unlock reaches full lock there.
const BIG = { V0: 20, beta: 30 / D, r0: 1.0, T: 1 }, SMALL = { V0: 20, beta: 10 / D, r0: 0.8, T: 0.5 }
const slewT = FULL / PAD_PARAMS.steerSlewRate
for (const [slide, sl] of [['big', BIG], ['small', SMALL]]) for (const set of ['steer', 'both', 'over']) {
  const s = await run({ ...sl, set, drive: () => ({ stick: 1 }) })   // full countersteer (stick right)
  // Owner 2026-12-22, slew 4.8 → 2.0 rad/s: with both assists on, the SMALL slide is caught (the unlock closes) at ~27° of the
  // 29.8° lock, before slower hands arrive. So that one case asks for 85 % of lock, still past the ~23° no-unlock envelope.
  const need = slide === 'small' && set === 'both' ? 0.85 : 0.99
  const tFull = s.find(x => x.steer <= -need * FULL)?.t ?? Infinity
  if (set === 'over' && slide === 'small') console.log(`   (oversteer assist alone, no unlock, small slide: full lock at ${fmt(tFull, 2)} s, as the slide grows)`)
  else check(`3. ${slide} slide, ${set}: full countersteer reaches ${need < 0.99 ? '85 % of ' : ''}full lock (${fmt(tFull, 2)} s; the slew alone needs ${fmt(slewT, 2)} s)`, tFull <= slewT + 0.05)
}
{
  const s = await run({ ...BIG, set: 'steer', drive: () => ({ stick: -1 }) })   // into the spin (stick left)
  const deep = s.filter(x => x.thetaF < -CAP - 1 / D && x.t > 0.05)
  const m = max(deep.map(x => x.steer))
  check(`3. steering assist: full stick INTO the spin adds no left lock while θ_f is past the cap (${deep.length} steps, max δ ${fmt(m * D, 2)}°)`, deep.length > 5 && m <= 0.5 / D)
}
{
  const s = await run({ ...BIG, set: 'over', drive: () => ({ stick: 0 }) })   // hands off
  const m = min(s.map(x => x.steer)), sOff = await run({ ...BIG, set: 'off', drive: () => ({ stick: 0 }) })
  check(`3. oversteer assist: hands off in the slide the wheels countersteer by themselves (δ ${fmt(m * D)}°, off ${fmt(min(sOff.map(x => x.steer)) * D)}°)`, m < -10 / D)
}
{
  const s = await run({ ...SMALL, set: 'steer', T: 1, drive: () => ({ keys: 'd' }) })   // keyboard countersteer
  const sOld = await run({ ...SMALL, set: 'off', T: 1, drive: () => ({ keys: 'd' }) })
  const m = -min(s.map(x => x.steer)), mOld = -min(sOld.map(x => x.steer))
  check(`3. keyboard + steering assist: D held in the small slide countersteers past the old envelope (${fmt(m * D)}° vs ${fmt(mOld * D)}°)`, m > mOld)
}

// ── 4. High-speed step, 40 m/s full stick: REPORT ONLY. This truck oversteers at the limit (the rear lets go first, § 2's
// |β|), so with the fronts at their best the step spins it with or without an assist; neither assist pushes a countersteer.
for (const [name, set, drive] of [['steer', 'steer', () => ({ stick: -1 })], ['both', 'both', () => ({ stick: -1 })],
  ['old envelope', 'off', () => ({ ai: FULL })]]) {
  const s = await run({ set, V0: 40, T: 3, drive })
  console.log(`   4. 40 m/s full stick, ${name}: |β| max ${fmt(max(s.map(x => Math.abs(x.beta))) * D)}°, peak lat ${fmt(max(s.filter(x => x.t <= 1).map(x => x.latG)), 2)} g`)
}

// ── 5. DEC-585: the stick → force map, and center softening only with the steering assist off ─────────────────────────
{
  const { computeTireForces, turnForceStick } = await import('../src/tire.js')
  const force = (p) => { const L = p.tireRelaxationLength, sB = p.tireBreakawaySlip * p.tireSlipVelRef
    return (a) => computeTireForces(0, Math.min(L * Math.tan(a), sB), 3400, p).Flat * Math.cos(a) }
  for (const [name, p] of [['shipped tire', P], ['B × 0.8 (a softer tire)', { ...P, pacejkaB: P.pacejkaB * 0.8 }], ['grip × 1.1 (sport tire μ)', { ...P, frictionCoeff: 0.88 }]]) {
    const aOpt = optimalSlipAngle(p), f = force(p), fPk = f(aOpt)
    let prev = -1, mono = true, err = 0
    for (let i = 0; i <= 40; i++) {
      const x = i / 40, a = turnForceStick(p, x, aOpt) * aOpt
      if (a <= prev) mono = false
      prev = a; err = Math.max(err, Math.abs(f(a) / fPk - x))
    }
    check(`5. force map, ${name}: monotonic, full stick at the force peak (${fmt(turnForceStick(p, 1, aOpt) * aOpt * D, 2)}° = α_opt ${fmt(aOpt * D, 2)}°), equal force steps (worst |F/F_pk − x| ${err.toFixed(4)} ≤ 0.005)`,
      mono && Math.abs(turnForceStick(p, 1, aOpt) - 1) < 1e-9 && err <= 0.005)
  }
  const gp = { mapping: 'standard', index: 0, axes: [0.55, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
  pads = [gp]
  const read = (assist) => { PAD_PARAMS.steerAssist = assist; raf(); return pad.steer }
  const lin = (0.55 - PAD_PARAMS.stickDeadzone) / (1 - PAD_PARAMS.stickDeadzone), on = read(true), off = read(false)
  check(`5. centre softening: steering assist on, the stick is linear (${fmt(on, 3)} = ${fmt(lin, 3)}); off, softened (${fmt(off, 3)} = ${fmt(lin ** (1 + PAD_PARAMS.steerShape), 3)})`,
    Math.abs(on - lin) < 1e-9 && Math.abs(off - lin ** (1 + PAD_PARAMS.steerShape)) < 1e-9)
  pads = []; raf(); pad.active = false; pad.steer = 0
}

// ── 6. DEC-585: the oversteer assist at half strength. A 30 m/s slide (20° body slip, yawing 0.8 rad/s), hands off: at the
// first build's full strength (G = 1) it is a tank slapper (body slip 25 → −24 → 21 → −17 → 11°, each half cycle 0.67–0.95 of
// the last, still swinging at 5 s); at G = 0.5 one reversal, the overshoot under 0.2 of the slide.
{
  check(`6. oversteer assist strength default ${PAD_PARAMS.oversteerGain} (DEC-585: half)`, PAD_PARAMS.oversteerGain === 0.5)
  const slap = async (G) => {
    PAD_PARAMS.oversteerGain = G
    const s = await run({ V0: 30, beta: 20 / D, r0: 0.8, T: 5, set: 'over', drive: () => ({ stick: 0 }) })
    const ext = []
    for (let i = 1; i < s.length - 1; i++) {
      const [a, b, c] = [s[i - 1].beta, s[i].beta, s[i + 1].beta]
      if ((b - a) * (c - b) <= 0 && Math.abs(b) > 1 / D) {
        if (ext.length && Math.sign(ext.at(-1)) === Math.sign(b)) { if (Math.abs(b) > Math.abs(ext.at(-1))) ext[ext.length - 1] = b } else ext.push(b)
      }
    }
    return { rev: ext.length - 1, ratio: max(ext.slice(1).map((e, i) => Math.abs(e / ext[i])).concat(0)), ext }
  }
  const full = await slap(1), half = await slap(0.5)
  PAD_PARAMS.oversteerGain = 0.5
  const show = (r) => r.ext.map(e => fmt(e * D)).join(' → ') + '°'
  check(`6. G = 1 reproduces the tank slapper (${show(full)}: ${full.rev} reversals, worst ratio ${fmt(full.ratio, 2)})`, full.rev >= 3 && full.ratio > 0.6)
  check(`6. G = 0.5 catches it in one (${show(half)}: ${half.rev} reversal, overshoot ratio ${fmt(half.ratio, 2)} ≤ 0.2)`, half.rev <= 1 && half.ratio <= 0.2)
}

process.exit(fails ? 1 : 0)
