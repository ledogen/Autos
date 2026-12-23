// test/camera-orbit.mjs — FEAT-353 (DEC-583): the chase camera is an orbit about the truck that always looks AT it.
//
//   a. the view axis passes through the truck at every frame of a look-back and its release (the re-centre swing), at
//      5, 15 and 30 m/s. Main before FEAT-353, same script: worst 52.7° at 30 m/s (default settings), 125.8° with
//      FEAT-337's ease — the camera swung round a point ~v/5 m behind the truck.
//   b. the steady trail matches main's curve: 6 + v/5 m horizontally (8.00 / 10.00 / 12.00 m at 10 / 20 / 30 m/s).
//   c. re-centre time "never": a look's yaw offset from behind the truck does not decay over 30 s, through a turn.
//   d. the swing's peak yaw rate is the re-centre speed (two settings), and it never overshoots.
//   e. reverse flip off: backing up never flips the camera to the front (on: it does).
//   f. over a bumpy profile, at every look yaw and pitch, through a re-centre and the reverse flip, the camera never
//      goes below ground + the boom's clearance (the real boomFreeFraction as the probe).
//   g. BUG-301 the float: parked, a 30° heading step reaches the camera in 0.333 s (63 %) / 0.733 s (95 %) and a 2 Hz
//      ±3° heading wobble at 0.368 of its size — the pre-FEAT-353 camera's numbers (FEAT-353 had 0.150 / 0.233 s, 0.995).
//   h. FEAT-420 (DEC-796): parked, a look holds until the truck is driven. The pure rule, then the REAL updateCamera fed a
//      left-mouse drag through camera.js's own listeners: held through 5 s at rest with the brake down, or the handbrake
//      and park latch set, and let go by the throttle; the hood cam's drag-look likewise. Before the 2026-12-22 fix a held
//      brake (the manual's foot brake at every stop) broke the hold.
//
// Pure node: three + a `document` stub that keeps camera.js's input listeners (registered at load), so h can drag.
const _on = {}, _canvas = { requestPointerLock () {} }
const fire = (t, e) => { for (const f of _on[t] ?? []) f(e) }
globalThis.document ??= { addEventListener (t, f) { (_on[t] ??= []).push(f) }, querySelector: (q) => (q === 'canvas' ? _canvas : null),
  exitPointerLock () {}, body: { classList: { contains: () => false } } }
const THREE = await import('three')
const { updateCamera, snapCamera, setCameraBoomProbe, getCameraMode, setAimMode } = await import('../src/camera.js')
const { createOrbit, orbitLook, stepOrbit, lookParked } = await import('../src/camera-orbit.js')
const { boomFreeFraction, BOOM_CLEARANCE } = await import('../src/camera-boom.js')
const { pad, PAD_PARAMS } = await import('../src/gamepad.js')
const { ORBIT_HOLD_NEVER } = await import('../src/settings.js')

let fails = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fails++ }
const STEP = 1 / 60, DEG = 180 / Math.PI
const DEFAULTS = { ...PAD_PARAMS }

/** A truck at the origin heading −Z at v m/s (yaw 0 = −Z; positive yaw turns left, three's convention). */
function truck (v = 0) {
  return { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(0, 0, -v),
    angularVelocity: new THREE.Vector3(), throttle: 0.5, brake: 0, yaw: 0, v }
}
const _f = new THREE.Vector3()
/** One frame: the truck moves along its heading at its speed, then the camera updates. */
function frame (cam, vs, ground = null) {
  vs.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), vs.yaw)
  _f.set(0, 0, -1).applyQuaternion(vs.quaternion)
  vs.velocity.copy(_f).multiplyScalar(vs.v)
  vs.position.addScaledVector(vs.velocity, STEP)
  if (ground) vs.position.y = ground(vs.position.x, vs.position.z) + 0.9
  updateCamera(cam, vs, STEP, STEP)
}
/** Degrees between the camera's view axis and the line from the camera to the truck. */
const lookErr = (cam, vs) => {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
  return Math.acos(Math.min(1, f.dot(vs.position.clone().sub(cam.position).normalize()))) * DEG
}
/** The camera's bearing round the truck relative to directly behind it, degrees (−180…180). */
const offBehind = (cam, vs) => {
  _f.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const b = Math.atan2(cam.position.x - vs.position.x, cam.position.z - vs.position.z), behind = Math.atan2(-_f.x, -_f.z)
  return Math.atan2(Math.sin(b - behind), Math.cos(b - behind)) * DEG
}
const reset = () => { Object.assign(PAD_PARAMS, DEFAULTS); pad.lookX = pad.lookY = 0 }

// FEAT-400: aiming a paper (F held) out of the side window, up at the lob a porch needs: the cab is under the middle of the
// view, so the porch beyond it and the reticle (a quarter down) are clear, and the camera is off the ground.
{
  reset()
  const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 100), vs = truck(0); vs.throttle = 0
  const ray = () => { cam.updateMatrixWorld(); return Math.asin(new THREE.Vector3(0, 0.5, 0.5).unproject(cam).sub(cam.position).normalize().y) * DEG }
  snapCamera(); frame(cam, vs)
  setAimMode(true, 0, 0)
  pad.lookX = 1; for (let i = 0; i < 300 && Math.abs(offBehind(cam, vs)) < 90; i++) frame(cam, vs)
  pad.lookX = 0; pad.lookY = 1; for (let i = 0; i < 300 && ray() < 20; i++) frame(cam, vs)
  if (ray() < 20) { pad.lookY = -1; for (let i = 0; i < 300 && ray() < 20; i++) frame(cam, vs) }
  pad.lookY = 0; for (let i = 0; i < 120; i++) frame(cam, vs)
  const roof = Math.max(...[-0.8, 0.8].flatMap(x => [-0.6, 0.9].map(z => new THREE.Vector3(x, 1.1, z).project(cam).y)))
  ok(ray() > 19 && roof < 0 && cam.position.y > -0.5, `aiming: the throw ${ray().toFixed(0)}° up, the cab roof at ${roof.toFixed(2)} of the half screen (< 0), camera ${cam.position.y.toFixed(2)} m over the truck's origin`)
  setAimMode(false); vs.throttle = 1; vs.v = 5; for (let i = 0; i < 600; i++) frame(cam, vs)
  ok(lookErr(cam, vs) < 0.1, `let go and driven off: looking at the truck again (${lookErr(cam, vs).toFixed(3)}°)`)
}

// a. look back (full stick ≈ 1.6 s at 2 rad/s), release with no wait, 6 s of re-centre.
for (const v of [5, 15, 30]) {
  reset(); PAD_PARAMS.orbitHold = 0
  const cam = new THREE.PerspectiveCamera(), vs = truck(v)
  snapCamera(); frame(cam, vs); for (let i = 0; i < 180; i++) frame(cam, vs)
  let worst = 0, far = 0
  pad.lookX = 1; for (let i = 0; i < 95; i++) { frame(cam, vs); worst = Math.max(worst, lookErr(cam, vs)); far = Math.max(far, Math.abs(offBehind(cam, vs))) }
  pad.lookX = 0; for (let i = 0; i < 360; i++) { frame(cam, vs); worst = Math.max(worst, lookErr(cam, vs)) }
  ok(worst < 0.1 && far > 170 && Math.abs(offBehind(cam, vs)) < 0.5,
    `${v} m/s: looked ${far.toFixed(0)}° round, back behind after release (${offBehind(cam, vs).toFixed(2)}°); view axis ≤ ${worst.toFixed(3)}° off the truck throughout (main: 52.7° at 30 m/s)`)
}

// b. steady trail vs speed (main: exactly 6 + v/5 m behind, 2.5 m up).
for (const v of [10, 20, 30]) {
  reset()
  const cam = new THREE.PerspectiveCamera(), vs = truck(v)
  snapCamera(); for (let i = 0; i < 600; i++) frame(cam, vs)
  const d = cam.position.clone().sub(vs.position), h = Math.hypot(d.x, d.z), want = 6 + v / 5
  ok(Math.abs(h / want - 1) < 0.01 && Math.abs(d.y - 2.5) < 0.01, `${v} m/s trails ${h.toFixed(2)} m behind, ${d.y.toFixed(2)} m up (main: ${want.toFixed(2)} m, 2.50 m)`)
}

// c. re-centre time "never": look 90° to the side, release, drive 30 s with a 90° turn in the middle.
{
  reset(); PAD_PARAMS.orbitHold = ORBIT_HOLD_NEVER
  const cam = new THREE.PerspectiveCamera(), vs = truck(15)
  snapCamera(); frame(cam, vs)
  pad.lookX = 1; for (let i = 0; i < 47; i++) frame(cam, vs); pad.lookX = 0
  for (let i = 0; i < 60; i++) frame(cam, vs)   // let the follow settle behind the stick's last frame
  const o0 = offBehind(cam, vs)
  let drift = 0
  // Not measured during the turn and its first second after: there the camera floats behind the heading (BUG-301, g).
  for (let i = 0; i < 60 * 30; i++) { if (i > 600 && i < 900) vs.yaw += 0.3 * STEP; frame(cam, vs); if (i <= 600 || i > 960) drift = Math.max(drift, Math.abs(offBehind(cam, vs) - o0)) }
  ok(Math.abs(o0) > 80 && drift < 3, `never: looked ${o0.toFixed(0)}° off behind, still within ${drift.toFixed(2)}° after 30 s and a 90° turn`)
}

// d. the swing (pure camera-orbit.js): peak yaw rate = the set speed, no overshoot, eased at both ends.
for (const speedDeg of [60, 300]) {
  const s = createOrbit(), w = speedDeg / DEG
  const inp = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 }, vel: { x: 0, y: 0, z: 0 }, spinY: 0, upY: 1, looking: true, snap: true, speed: w, flip: true }
  stepOrbit(s, inp, STEP); inp.snap = false
  orbitLook(s, Math.PI * 0.9, 0); stepOrbit(s, inp, STEP)   // 162° round, the stick still held
  inp.looking = false
  let peak = 0, prev = s.yawOff, over = false, firstRate = null, lastRate = 0, t = 0
  while (s.yawOff !== 0 && t < 30) {
    stepOrbit(s, inp, STEP); t += STEP
    const rate = (prev - s.yawOff) / STEP
    if (firstRate === null) firstRate = rate
    if (s.yawOff !== 0) lastRate = rate
    peak = Math.max(peak, rate); if (s.yawOff < 0) over = true; prev = s.yawOff
  }
  // Eased: the first frame runs at acc·dt (acc = speed / 0.2 s), and the braking curve v = √(2·acc·angle left) ends
  // within ~3·acc·dt of zero on the last frame (a discrete √ curve cannot land at exactly zero speed).
  ok(Math.abs(peak / w - 1) < 0.01 && !over && firstRate < w * 0.1 && lastRate < w / 4,
    `${speedDeg} °/s: peak ${(peak * DEG).toFixed(1)} °/s, 162° in ${t.toFixed(2)} s, no overshoot, starts at ${(firstRate * DEG).toFixed(1)} and stops from ${(lastRate * DEG).toFixed(1)} °/s`)
}

// e. reverse flip: backing up at 4 m/s for 4 s — off stays behind, on swings to the front.
for (const flip of [false, true]) {
  reset(); PAD_PARAMS.reverseFlip = flip
  const cam = new THREE.PerspectiveCamera(), vs = truck(-4)
  snapCamera(); let worst = 0
  for (let i = 0; i < 240; i++) { frame(cam, vs); worst = Math.max(worst, Math.abs(offBehind(cam, vs))) }
  const end = Math.abs(offBehind(cam, vs))
  ok(flip ? end > 179 : worst < 0.5, flip ? `flip on: the camera swings to the front (${end.toFixed(1)}° off behind)` : `flip off: the camera stays behind the body while reversing (≤ ${worst.toFixed(2)}°)`)
}

// f. terrain: rolling bumps (2 m, 25 m wavelength) and a ridge; full look round, pitch hard down, re-centre, reverse.
{
  reset(); PAD_PARAMS.orbitHold = 0
  const ground = (x, z) => 2 * Math.sin(x / 4) * Math.cos(z / 4) + 3 * Math.max(0, 1 - Math.abs(z + 60) / 8)
  setCameraBoomProbe((pivot, want) => boomFreeFraction(pivot, want, ground))
  const cam = new THREE.PerspectiveCamera(), vs = truck(12)
  snapCamera(); let worst = Infinity, n = 0
  const check = () => { worst = Math.min(worst, cam.position.y - ground(cam.position.x, cam.position.z) - BOOM_CLEARANCE); n++ }
  const run = (frames, fn = () => {}) => { for (let i = 0; i < frames; i++) { fn(i); frame(cam, vs, ground); check() } }
  run(120)
  pad.lookX = 1; pad.lookY = 1; run(200); pad.lookY = -1; run(60); pad.lookX = -1; run(150)   // round, down, up, back
  pad.lookX = pad.lookY = 0; run(300, (i) => { vs.yaw += 0.2 * STEP })                       // the re-centre swing in a turn
  vs.v = -4; run(300)                                                                         // the reverse flip
  vs.v = 12; run(300)                                                                         // and back
  setCameraBoomProbe(null)
  ok(worst > -0.05, `bumpy profile: ${n} frames, the camera stays ≥ ground + ${BOOM_CLEARANCE} m clearance (worst margin ${worst.toFixed(3)} m)`)
}

// g. BUG-301: the camera's bearing round a parked truck under a heading step and a heading wobble (pure camera-orbit.js).
{
  const bearing = (yawAt, seconds) => {
    const s = createOrbit(), out = []
    const inp = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 }, vel: { x: 0, y: 0, z: 0 }, spinY: 0, upY: 1, looking: false, snap: true, speed: 1, flip: true }
    for (let i = 0; i < seconds / STEP; i++) {
      const y = yawAt(i * STEP); inp.fwd = { x: -Math.sin(y), y: 0, z: -Math.cos(y) }
      const p = stepOrbit(s, inp, STEP); inp.snap = false
      out.push(Math.atan2(p.x, p.z) * DEG)
    }
    return out
  }
  const step = bearing((t) => (t >= 1 ? 30 / DEG : 0), 4)
  const reach = (f) => (step.findIndex((b, i) => i >= 60 && b >= 30 * f) - 60) * STEP
  const wob = bearing((t) => 3 / DEG * Math.sin(4 * Math.PI * t), 10).slice(300)
  const ratio = (Math.max(...wob) - Math.min(...wob)) / 6
  ok(Math.abs(reach(0.632) - 0.333) < 0.02 && Math.abs(reach(0.95) - 0.733) < 0.02 && Math.abs(ratio - 0.368) < 0.02,
    `heading float: 30° step 63 % in ${reach(0.632).toFixed(3)} s, 95 % in ${reach(0.95).toFixed(3)} s; 2 Hz ±3° wobble at ${ratio.toFixed(3)} (before FEAT-353: 0.333 / 0.733 s, 0.368)`)
}

// h. FEAT-420 (DEC-796): the look holds while parked, releases on the throttle or > 0.5 m/s. The brake does not release it.
ok(lookParked(0, 0, 0) && lookParked(0.3, 0.3, 0.05) && !lookParked(0, 0, 0.06) && !lookParked(0.5, 0, 0),
  'look hold: parked = < 0.5 m/s and throttle <= 0.05; the throttle or 0.5 m/s releases')
{
  const o = createOrbit(), tr = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 }, vel: { x: 0, y: 0, z: 0 }, spinY: 0, upY: 1, snap: true, speed: Math.PI / 2, flip: true }
  stepOrbit(o, { ...tr, looking: false }, STEP); orbitLook(o, 1, 0.1)
  for (let k = 0; k < 600; k++) stepOrbit(o, { ...tr, snap: false, looking: lookParked(0, 0, 0) }, STEP)
  ok(o.yawOff === 1, 'parked 10 s: the dragged yaw offset does not move')
  for (let k = 0; k < 180; k++) stepOrbit(o, { ...tr, snap: false, looking: lookParked(0, 0, 0.5) }, STEP)
  ok(Math.abs(o.yawOff) < 0.01, `throttle pressed: swings back straight (${o.yawOff.toFixed(4)} rad left after 3 s)`)
}
// The real updateCamera, a real drag: press on the canvas, move `px` left (0.005 rad/px: 300 px = 86°), release.
const drag = (px) => { fire('mousedown', { button: 0, target: _canvas, clientX: 0, clientY: 0 }); fire('mousemove', { clientX: -px, clientY: 0 }); fire('mouseup') }
const keyC = () => fire('keydown', { key: 'c', shiftKey: false })   // C: chase ↔ hood
for (const [name, at] of [['the brake held', { brake: 1 }], ['the handbrake + park latch', { handbrake: true, parked: true }], ['no pedal', {}]]) {
  reset()
  const cam = new THREE.PerspectiveCamera(), vs = Object.assign(truck(0), { throttle: 0, brake: 0 }, at)
  snapCamera(); for (let i = 0; i < 60; i++) frame(cam, vs)
  drag(300); frame(cam, vs)
  const o0 = offBehind(cam, vs)
  for (let i = 0; i < 300; i++) frame(cam, vs)
  const o5 = offBehind(cam, vs)
  vs.throttle = 0.5; for (let i = 0; i < 180; i++) frame(cam, vs)
  ok(getCameraMode() === 'chase' && Math.abs(o0) > 80 && Math.abs(o5 - o0) < 0.1 && Math.abs(offBehind(cam, vs)) < 0.5,
    `real updateCamera at rest, ${name}: dragged ${o0.toFixed(1)}°, ${o5.toFixed(1)}° after 5 s; throttle → ${offBehind(cam, vs).toFixed(2)}° (behind)`)
}
{
  reset(); keyC()
  const cam = new THREE.PerspectiveCamera(), vs = Object.assign(truck(0), { throttle: 0, brake: 1 })
  const yaw = () => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); return Math.atan2(-f.x, -f.z) * DEG }
  snapCamera(); for (let i = 0; i < 60; i++) frame(cam, vs)
  drag(200); frame(cam, vs); const y0 = yaw()
  for (let i = 0; i < 300; i++) frame(cam, vs)
  const y5 = yaw()
  vs.throttle = 0.5; for (let i = 0; i < 180; i++) frame(cam, vs)
  ok(getCameraMode() === 'hood' && Math.abs(y0) > 50 && Math.abs(y5 - y0) < 0.1 && Math.abs(yaw()) < 0.5,
    `hood look at rest, the brake held: ${y0.toFixed(1)}°, ${y5.toFixed(1)}° after 5 s; throttle → ${yaw().toFixed(2)}°`)
  keyC()
}

reset()
console.log(fails ? `\n${fails} FAILED` : '\ncamera-orbit: ALL OK')
process.exit(fails ? 1 : 0)
