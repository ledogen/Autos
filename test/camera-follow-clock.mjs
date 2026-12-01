// test/camera-follow-clock.mjs — BUG-102 / BUG-282: the chase camera trails the truck by the same distance at any load.
//
// The real updateCamera (src/camera.js) behind a truck holding 25 m/s, on these frame schedules:
//   a. 60 fps — the reference every other schedule is held to (±1 %, and a spread under 5 cm);
//   b. steady 20 fps and 8 fps, the sim keeping up (BUG-282);
//   c. uneven 16 ms / 80 ms frames, alternating (BUG-282: the owner's "left behind, catches up" under heavy load);
//   d. bursty — 16 ms frames with a clamped 250 ms frame every half second, the sim catching up in full;
//   e. PERF-32 slow motion — 15 fps of wall time carrying one physics step each (the sim at a quarter speed);
//   f. slow motion and recovery, alternating every 2 s — the trail must not jump when the frame rate comes back.
// BUG-102: the chase follow runs on the DRAWN truck's sim clock (main.js passes it); on the wall clock (the old call,
// updateCamera(cam, vs, dt)) schedule e pulls in tight and f drops back on every recovery. Printed for contrast.
// BUG-282: the follow integrates its lag exactly for a goal moving steadily across the frame. The old step lerped
// toward the goal's END-of-frame position, so the trail shrank with frame length (25 m/s: 4.79 m of lag at 60 fps,
// 4.40 m at 20 fps, 3.59 m at 8 fps, 3.12 m right after a 250 ms frame) and pumped on uneven frames.
//
// Pure node: three + a one-line `document` stub (camera.js registers its input listeners at load).
globalThis.document ??= { addEventListener () {}, querySelector: () => null, exitPointerLock () {} }
const THREE = await import('three')
const { updateCamera, snapCamera, setAimMode } = await import('../src/camera.js')

let fails = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fails++ }
const V = 25, STEP = 1 / 60

/** Drive `secs` of frames from `schedule(i) → { wall, sim }`; returns the horizontal trail per frame. */
function run (schedule, secs, { wallClock = false } = {}) {
  const cam = new THREE.PerspectiveCamera()
  const vs = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(0, 0, -V),
    angularVelocity: new THREE.Vector3(), throttle: 0.5, brake: 0 }
  snapCamera(); updateCamera(cam, vs, STEP, STEP)
  const trail = [], still = []
  for (let i = 0, t = 0; t < secs; i++) {
    const { wall, sim } = schedule(i)
    vs.position.z -= V * sim
    const before = cam.position.clone()
    updateCamera(cam, vs, wall, wallClock ? wall : sim)
    trail.push(Math.hypot(cam.position.x - vs.position.x, cam.position.z - vs.position.z))
    if (sim > 0 && cam.position.distanceTo(before) < 1e-4) still.push(i)
    t += wall
  }
  return { trail, still }
}
const settled = (r) => { const s = r.trail.slice(Math.floor(r.trail.length / 2)); return { lo: Math.min(...s), hi: Math.max(...s) } }

const SCHED = {
  '20 fps': () => ({ wall: 0.05, sim: 0.05 }),
  '8 fps': () => ({ wall: 0.125, sim: 0.125 }),
  'uneven 16 / 80 ms frames': (i) => (i % 2 ? { wall: 0.08, sim: 0.08 } : { wall: 0.016, sim: 0.016 }),
  'bursty (a clamped 250 ms frame every 0.5 s)': (i) => (i % 30 === 29 ? { wall: 0.25, sim: 0.25 } : { wall: STEP, sim: STEP }),
  'PERF-32 slow motion (15 fps wall, one step each)': () => ({ wall: 1 / 15, sim: STEP }),
  'slow motion ↔ recovery every 2 s': (i) => (Math.floor(i / 60) % 2 ? { wall: 1 / 15, sim: STEP } : { wall: STEP, sim: STEP }),
}
const base = settled(run(() => ({ wall: STEP, sim: STEP }), 10))
console.log(`60 fps trail: ${base.lo.toFixed(2)}–${base.hi.toFixed(2)} m behind the truck at ${V} m/s`)
const band = (r) => r.lo > base.lo * 0.99 && r.hi < base.hi * 1.01 && r.hi - r.lo < 0.05
ok(base.hi - base.lo < 0.01, `60 fps holds a steady trail (spread ${(base.hi - base.lo).toFixed(3)} m)`)

for (const [name, sched] of Object.entries(SCHED)) {
  const now = run(sched, 16), n = settled(now)
  const msg = `${name}: ${n.lo.toFixed(2)}–${n.hi.toFixed(2)} m (spread ${(n.hi - n.lo).toFixed(2)} m), never still while the truck moves`
  if (!name.includes('slow motion')) { ok(band(n) && !now.still.length, msg); continue }
  const o = settled(run(sched, 16, { wallClock: true }))
  ok(band(n) && !now.still.length, `${msg} (the wall-clock follow: ${o.lo.toFixed(2)}–${o.hi.toFixed(2)} m)`)
  ok(!band(o), `…the wall-clock follow leaves the band there, as the owner saw`)   // the gate has teeth
}

// DEC-256 (owner, 2026-11-15): the speed-based trail keeps tracking while the player ORBITS (aim mode = the drag orbit's
// state), so recentring after a speed change does not jump. 10 m/s → orbit → 25 m/s for 4 s → release: the orbit radius
// must have grown to the follow trail, and the first follow frames move the camera by under 0.5 m beyond the truck's own step.
{
  const cam = new THREE.PerspectiveCamera()
  const vs = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(0, 0, -10),
    angularVelocity: new THREE.Vector3(), throttle: 0.5, brake: 0 }
  const go = (v, secs) => { vs.velocity.z = -v; for (let i = 0; i < secs * 60; i++) { vs.position.z -= v * STEP; updateCamera(cam, vs, STEP, STEP) } }
  const dist = () => cam.position.distanceTo(vs.position)
  snapCamera(); updateCamera(cam, vs, STEP, STEP); go(10, 4)
  const slow = dist(); setAimMode(true, 0, 0); go(10, 0.5); go(25, 4)
  const orbiting = dist(); setAimMode(false); const before = cam.position.clone(); vs.position.z -= 25 * STEP; updateCamera(cam, vs, STEP, STEP)
  const jump = cam.position.distanceTo(before) - 25 * STEP
  ok(orbiting > slow + 1 && Math.abs(jump) < 0.5, `orbit tracks speed: ${slow.toFixed(2)} m at 10 m/s → ${orbiting.toFixed(2)} m at 25 m/s while orbiting, recentre step off by ${jump.toFixed(2)} m`)
}

// FEAT-337: the right stick swung the view 120° round; on release the chase cam is back behind the truck within ~0.5 s (the position lerp, 5 s⁻¹, trails the yaw)
// (orbitReturn 0.25 s) — the old capped swing-back (2 rad/s, orbitHold 2 s) needs > 3 s. orbitReturn 0 restores that.
{
  const { pad, PAD_PARAMS } = await import('../src/gamepad.js')
  const trial = (gain) => {
    PAD_PARAMS.orbitHold = 0; PAD_PARAMS.orbitReturnGain = gain   // DEC-575: gain 1 + no wait = FEAT-337; gain 0 = the capped swing-back
    const cam = new THREE.PerspectiveCamera()
    const vs = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(0, 0, -10),
      angularVelocity: new THREE.Vector3(), throttle: 0.5, brake: 0 }
    const step = () => { vs.position.z -= 10 * STEP; updateCamera(cam, vs, STEP, STEP) }
    snapCamera(); step()
    pad.lookX = 1; for (let i = 0; i < 60 * 1.05; i++) step()   // orbitRate 2 rad/s ≈ 120°
    const swung = Math.abs(cam.position.x - vs.position.x)
    pad.lookX = 0; for (let i = 0; i < 30; i++) step()           // 0.5 s after release
    return { swung, off: Math.abs(cam.position.x - vs.position.x) }
  }
  const eased = trial(1), capped = trial(0)
  ok(eased.swung > 3 && eased.off < 1, `stick release: ${eased.swung.toFixed(1)} m round → ${eased.off.toFixed(2)} m off the heading 0.5 s later`)
  ok(capped.off > 1.5, `orbitReturnGain 0 keeps the capped swing-back (${capped.off.toFixed(2)} m off after 0.5 s)`)
  PAD_PARAMS.orbitHold = 2; PAD_PARAMS.orbitReturnGain = 0   // back to the defaults
}

console.log(fails ? `\n${fails} FAILED` : '\ncamera-follow-clock: ALL OK')
process.exit(fails ? 1 : 0)
