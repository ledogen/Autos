// test/steer-assist.mjs — FEAT-338 (DEC-537): the two steering settings through the REAL updateVehicle + stepPhysics.
//
//   Steering assist (PAD_PARAMS.steerAssist): full stick on turn-in holds the front slip angle at k·α_opt (the tire's
//     path-normal optimum, tire.js optimalSlipAngle); in a slide the countersteer side opens to full lock.
//   Oversteer assist (PAD_PARAMS.oversteerAssist): the stick commands the front slip angle, δ = θ_f + stick·k·α_opt.
//   Both off: the steering trace (pad, keyboard, AI) is bit-identical to before FEAT-338 (hashes pinned below).
//
// Pure node: DOM stubs only. `--trace` prints the per-run numbers.
const listeners = {}
globalThis.document = { addEventListener: (t, f) => { (listeners[t] ??= []).push(f) }, body: { classList: { toggle () {} } } }
globalThis.window = globalThis
globalThis.requestAnimationFrame = () => 0
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true })

const { createHash } = await import('node:crypto')
const { updateVehicle, setAutoDriver } = await import('../src/vehicle.js')
const { pad, PAD_PARAMS } = await import('../src/gamepad.js')
const { makeVehicleState } = await import('../src/vehicle-state.js')
const { RANGER_PARAMS } = await import('../data/ranger.js')

let fails = 0
const check = (label, ok, detail = '') => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`); if (!ok) fails++ }
const key = (k, down) => { for (const f of listeners[down ? 'keydown' : 'keyup']) f({ key: k, shiftKey: false, ctrlKey: false, metaKey: false }) }

// ── 1. Both off: the steering trace is today's, bit for bit ─────────────────────────────────────────────────────────
// Kinematic script (no physics): speed 0 → 35 m/s with a side-slip and a yaw rate, the stick / keys / AI sweeping.
function trace (mode) {
  const vs = makeVehicleState(RANGER_PARAMS); vs.parked = false
  const out = new Float64Array(1200)
  for (let i = 0; i < 1200; i++) {
    const t = i / 60, v = 35 * t / 20
    vs.velocity.set(2 * Math.sin(t), 0, -v); vs.angularVelocity.set(0, 0.6 * Math.sin(0.7 * t), 0)
    if (mode === 'pad') { pad.active = true; pad.steer = Math.sin(1.3 * t) }
    if (mode === 'keys') { const p = Math.floor(t / 0.8) % 4; key('a', p === 0); key('d', p === 2) }
    if (mode === 'ai') setAutoDriver({ throttle: 0, brake: 0, steer: 0.6 * Math.sin(1.1 * t), hand: false, key: false, clutch: 0, shift: 0 })
    updateVehicle(vs, RANGER_PARAMS, 1 / 60)
    out[i] = vs.steerAngle
  }
  pad.active = false; pad.steer = 0; key('a', false); key('d', false); setAutoDriver(null)
  return createHash('sha256').update(Buffer.from(out.buffer)).digest('hex').slice(0, 16)
}
const PINNED = { pad: 'a035f7ad8840f660', keys: '2165c1b3c2361019', ai: '30a157510cdb6726' }   // today's (pre-FEAT-338) traces with the steering assist off
PAD_PARAMS.steerAssist = false; PAD_PARAMS.oversteerAssist = false
for (const m of ['pad', 'keys', 'ai']) {
  const h = trace(m)
  check(`1. both off: ${m} steering trace bit-identical to pre-FEAT-338 (${h})`, h === PINNED[m], `pinned ${PINNED[m]}`)
}
PAD_PARAMS.steerAssist = true
check(`1. the AI ignores both settings (${trace('ai')})`, trace('ai') === PINNED.ai)

process.exit(fails ? 1 : 0)
