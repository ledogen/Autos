// GATE (run-all): node test/head-cam.mjs [--table]
// FEAT-425 (DEC-861): the cockpit view's head on its neck (src/head-cam.js), scripted g pulses and the real physics.
//   1. direction and size: thrown out of a corner, forward under braking; the lean per held g is g / ω²; a few cm at most;
//   2. a long corner drifts further than it first leans, and the head is back within about a second of its end;
//   3. a rough road rocks the view about a third as much as the cab; a crash and a rollover stay inside the limits;
//   4. zero at rest, on a slope too; the same path whatever the step length; the hood view never moves;
//   5. FEAT-436: reversing turns the head to look out the back by the chase's reverse rule, a steered look on top of it.
// --table prints the response numbers the levels were set by.
globalThis.document ??= { _k: [], addEventListener (t, f) { if (t === 'keydown') this._k.push(f) }, querySelector: () => null, exitPointerLock () {} }
const THREE = await import('three')
const { createHead, stepHead, headPose, HEAD_PARAMS } = await import('../src/head-cam.js')
const { updateCamera, stepCockpitHead, snapCamera, getCameraMode } = await import('../src/camera.js')
const { pad, PAD_PARAMS } = await import('../src/gamepad.js')
const { drive } = await import('./lib/flat-drive.mjs')

let fails = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fails++ }
const G = 9.81, EYE = { x: -0.355, y: 0.749, z: 0.32 }, cm = x => (x * 100).toFixed(2), DEG = 180 / Math.PI

/** The cab under a scripted acceleration `acc(t)` → [right, up, back] in g, no rotation. Returns the samples. */
function shake (acc, secs, dt = 1 / 60) {
  const h = createHead(), cab = { velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3(), quaternion: new THREE.Quaternion() }, out = []
  stepHead(h, cab, EYE, dt)
  for (let i = 0; i * dt < secs - 1e-9; i++) {
    const a = acc((i + 0.5) * dt); cab.velocity.x += a[0] * G * dt; cab.velocity.y += a[1] * G * dt; cab.velocity.z += a[2] * G * dt
    stepHead(h, cab, EYE, dt)
    out.push({ t: (i + 1) * dt, p: [...h.now], r: [...h.rot] })
  }
  return out
}
const at = (s, t) => s.reduce((b, q) => (Math.abs(q.t - t) < Math.abs(b.t - t) ? q : b))
const peak = (s, i) => s.reduce((b, q) => Math.max(b, Math.abs(q.p[i])), 0)
/** Seconds after t0 until axis i stays under `lim` m. */
const backBy = (s, t0, i, lim) => (s.filter(q => q.t > t0 && Math.abs(q.p[i]) > lim).at(-1)?.t ?? t0) - t0

const step = shake(t => [t < 4 ? 0.5 : 0, 0, 0], 7)
const long = shake(t => [t < 8 ? 0.6 : 0, 0, 0], 11)
const brake = shake(t => [0, 0, t < 2 ? 1 : 0], 5)
const pull = shake(t => [0, 0, t < 3 ? -0.4 : 0], 6)
// a pothole: the wheel drops and strikes. 3 g down for 40 ms, then 4 g up for 50 ms, and the rest of it given back over 0.2 s
const hole = shake(t => [0, t < 0.04 ? -3 : t < 0.09 ? 4 : t < 0.29 ? -0.4 : 0, 0], 2)

if (process.argv.includes('--table')) {
  const row = (n, s, i, ts, end) => console.log(n.padEnd(26), ts.map(t => `${t}s ${cm(at(s, t).p[i])}`).join('  '), ` peak ${cm(peak(s, i))} cm`, end == null ? '' : ` under 0.5 cm ${backBy(s, end, i, 0.005).toFixed(2)} s after it ends`)
  row('0.5 g to the right, 4 s', step, 0, [0.1, 0.2, 0.5, 1, 2, 4], 4)
  row('0.6 g to the right, 8 s', long, 0, [0.2, 0.5, 1, 2, 4, 8], 8)
  row('1 g brake, 2 s', brake, 2, [0.1, 0.2, 0.5, 1, 2], 2)
  row('0.4 g launch, 3 s', pull, 2, [0.2, 0.5, 1, 3], 3)
  row('pothole, up / down', hole, 1, [0.05, 0.1, 0.15, 0.2, 0.3, 0.5], 0.09)
}
const lean = 9.81 / (2 * Math.PI * HEAD_PARAMS.hz) ** 2
ok(at(step, 1).p[0] < 0 && at(brake, 1).p[2] < 0 && at(pull, 1).p[2] > 0, 'thrown out of the corner, forward under braking, back into the seat pulling away')
ok(peak(step, 0) > 0.012 && peak(step, 0) < 0.03, `0.5 g sideways: ${cm(peak(step, 0))} cm at most (${cm(lean)} cm of lean per g before the drift)`)
ok(-at(long, 8).p[0] > -at(long, 0.6).p[0] * 1.4, `a long 0.6 g corner drifts on: ${cm(at(long, 0.6).p[0])} cm at 0.6 s, ${cm(at(long, 8).p[0])} cm at 8 s`)
ok([[step, 4, 0], [long, 8, 0], [brake, 2, 2]].every(([s, t, i]) => backBy(s, t, i, 0.005) < 1.1), `the head is back (under 5 mm) ${backBy(long, 8, 0, 0.005).toFixed(2)} s after the long corner ends`)
ok(peak(long, 0) < 0.045 && peak(brake, 2) < 0.05, `nothing past a few cm: long corner ${cm(peak(long, 0))}, 1 g brake ${cm(peak(brake, 2))}`)
ok(!long.some(q => q.t > 8 && q.p[0] > 1e-3), 'it comes back without swinging past centre')
const crash = shake(t => [t < 0.05 ? 30 : 0, t < 0.05 ? 20 : 0, t < 0.05 ? -30 : 0], 2)
ok(peak(crash, 0) <= 0.06 && peak(crash, 1) <= 0.035 && peak(crash, 2) <= 0.02, `a 30 g crash moves the eye ${[0, 1, 2].map(i => cm(peak(crash, i))).join(' / ')} cm at most`)
{   // a rough road, 6 Hz: the cab rocks ±1° in roll, the view about a third of it
  const w = 2 * Math.PI * 6, A = 1 / DEG, h = createHead(), cab = { velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3(), quaternion: new THREE.Quaternion() }
  let view = 0
  for (let i = 0; i < 180; i++) {
    const t = (i + 1) / 60; cab.angularVelocity.z = A * w * Math.cos(w * (t - 1 / 120)); cab.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), A * Math.sin(w * t))
    stepHead(h, cab, { x: 0, y: 0, z: 0 }, 1 / 60)
    if (t > 1.5) view = Math.max(view, Math.abs(A * Math.sin(w * t) + h.rot[2]))
  }
  ok(view * DEG < 0.4, `a ±1.00° rock at 6 Hz turns the view ±${(view * DEG).toFixed(2)}°`)
}
{   // the same corner at 60 and 240 steps a second
  const a = shake(t => [0.6 * Math.sin(t), 0, 0], 6, 1 / 60), b = shake(t => [0.6 * Math.sin(t), 0, 0], 6, 1 / 240)
  const worst = Math.max(...a.map(q => Math.abs(q.p[0] - at(b, q.t).p[0])))
  ok(worst < 1e-4, `the path does not depend on the step: 60 against 240 a second differ by ${(worst * 1000).toFixed(3)} mm at most`)
}

// ── the real truck ─────────────────────────────────────────────────────────────
const h = createHead(), D = []
let t = 0, st = 0
await drive({ v0: 60 / 3.6, tMax: 12, input: (tt, vs) => {   // 60 km/h: straight, a 0.5 g right-hander to 8 s, straight again
  const v = Math.hypot(vs.velocity.x, vs.velocity.z), want = tt > 2 && tt < 8 ? 0.5 : 0
  st = Math.max(-0.5, Math.min(0.5, st + (want + v * vs.angularVelocity.y / G) * -0.012))   // −steer = right here
  return { steer: st, throttle: Math.max(0, Math.min(1, (60 / 3.6 - v) * 0.6 + 0.1)) }
}, onStep: (vs, P, dt) => { t += dt; stepHead(h, vs, EYE, dt); D.push({ t, p: [...h.now], r: [...h.rot], yaw: vs.angularVelocity.y }) } })
const mid = D.filter(q => q.t > 4 && q.t < 8)   // yaw < 0 = turning right, so the head goes left (x < 0)
ok(mid.every(q => q.p[0] * q.yaw > 0), `on the real truck the head leans out of the corner (${cm(at(D, 7.9).p[0])} cm, yaw rate ${(mid.at(-1).yaw).toFixed(2)} rad/s)`)
const rot = [0, 1, 2].map(i => Math.max(...D.map(q => Math.abs(q.r[i]))) * DEG)
ok(rot.every(r => r < 1.5), `and its view trails the cab by ${rot.map(r => r.toFixed(2)).join(' / ')}° at most (pitch / yaw / roll)`)

// ── the camera ────────────────────────────────────────────────────────────────
{
  const cam = new THREE.PerspectiveCamera(), press = () => { for (const f of document._k) f({ key: 'c', shiftKey: false }) }
  const vs = { position: new THREE.Vector3(3, 2, 1), velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3(), throttle: 0, brake: 0,
    quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.7, 0.1)) }
  const eyeOf = () => cam.position.clone().sub(vs.position).applyQuaternion(vs.quaternion.clone().invert())
  const frames = (n, f = () => {}) => { for (let i = 0; i < n; i++) { f(); stepCockpitHead(vs, 1 / 60); updateCamera(cam, vs, 1 / 60, 1 / 60, 1) } }
  const gx = () => { vs.velocity.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(vs.quaternion), 0.5 * G / 60) }
  snapCamera(); press(); frames(5); const hood = eyeOf(); frames(60, gx)
  ok(getCameraMode() === 'hood' && eyeOf().distanceTo(hood) < 1e-6, 'the hood view stays bolted to the truck at 0.5 g')
  vs.velocity.set(0, 0, 0); press(); frames(5); const rest = eyeOf()
  ok(getCameraMode() === 'cockpit' && rest.distanceTo(new THREE.Vector3(EYE.x, EYE.y, EYE.z)) < 1e-6, 'at rest on a slope the eye is exactly on its mark')
  frames(60, gx); const moved = eyeOf().sub(rest)
  ok(moved.x < -0.012 && Math.abs(moved.y) < 1e-3 && Math.abs(moved.z) < 1e-3, `the cockpit eye leans ${cm(moved.x)} cm at 0.5 g`)
  vs.velocity.set(0, 0, 0); snapCamera(); updateCamera(cam, vs, 1 / 60, 1 / 60, 1); frames(1)
  ok(eyeOf().distanceTo(rest) < 1e-6, 'a teleport (snapCamera) puts the head back at once')
}
// ── FEAT-436: reversing looks out the back, on the chase's own reverse rule ──────
{
  const cam = new THREE.PerspectiveCamera(), dt = 1 / 60
  const vs = { position: new THREE.Vector3(), velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3(), throttle: 0.5, brake: 0, quaternion: new THREE.Quaternion() }
  const yaw = () => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); return Math.atan2(-f.x, -f.z) * DEG }   // + = left
  let fastest = 0
  const run = (v, s) => { vs.velocity.set(0, 0, -v); for (let i = 0; i < s * 60; i++) { const y0 = yaw(); vs.position.addScaledVector(vs.velocity, dt); updateCamera(cam, vs, dt, dt, 1); fastest = Math.max(fastest, Math.abs(yaw() - y0)) } }
  const BACK = -HEAD_PARAMS.backYaw, near = (a, b, e = 0.5) => Math.abs(a - b) < e
  PAD_PARAMS.orbitHold = 1
  snapCamera(); run(0, 0.1); run(-1.5, 2)
  ok(getCameraMode() === 'cockpit' && near(yaw(), 0), 'rolling back at 1.5 m/s the view stays forward')
  fastest = 0; run(-2.5, 0.1); const t1 = yaw(); run(-2.5, 0.65); const t2 = yaw(); run(-2.5, 1)
  ok(t1 > -40 && near(t2 / BACK, 0.95, 0.03) && near(yaw(), BACK) && fastest < 7, `backing up it turns over the right shoulder: ${t1.toFixed(0)}° at 0.1 s, ${t2.toFixed(0)}° at 0.75 s, ${yaw().toFixed(0)}° held, ${fastest.toFixed(1)}° a frame at most`)
  ok(near(cam.position.x - EYE.x, HEAD_PARAMS.backLean, 1e-3), `the shoulders lean ${cm(cam.position.x - EYE.x)} cm to the middle`)
  pad.lookX = -1; run(-2.5, 0.5); const steered = yaw(); pad.lookX = 0; run(-2.5, 0.5)
  ok(steered > BACK + 40 && near(yaw(), steered), `the stick turns it from there (${steered.toFixed(0)}°) and it is held for the re-centre time`)
  run(-2.5, 2.5); ok(near(yaw(), BACK), 'let go, it returns to the back, not to the front')
  run(0.3, 1); ok(near(yaw(), BACK), 'nearly stopped it still looks back')
  run(1, 2); ok(near(yaw(), 0), 'driving forward it looks forward again')
  pad.lookX = 1; run(1, 0.5); const own = yaw(); run(-2.5, 0); pad.lookX = 1e-6; run(-2.5, 1)
  ok(near(yaw(), own), `a look held as the truck starts back is not moved (${own.toFixed(0)}°)`); pad.lookX = 0; run(-2.5, 3)
  ok(near(yaw(), BACK), 'and goes to the back once released')
  run(1, 2); run(-2.5, 0.25); const half = yaw(); vs.throttle = 0; run(0, 2); vs.throttle = 0.5
  ok(half > BACK + 30 && near(yaw(), BACK), 'stopping halfway round finishes the turn')
  run(1, 2); PAD_PARAMS.reverseFlip = false; run(-2.5, 3); ok(near(yaw(), 0), 'with the setting off it stays forward'); PAD_PARAMS.reverseFlip = true
}
console.log(fails ? `\n${fails} FAILED` : '\nhead-cam: ALL OK')
process.exit(fails ? 1 : 0)
