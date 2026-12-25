/**
 * Gate: BUG-190 — the whip antenna must not stretch when the truck is teleported (new game, load, reset, tow).
 * Steps the real createAntenna, jumps the base 1 km, and asserts the tip stays within its mast length (plus
 * the bend) every frame afterwards and settles back to rest.
 * BUG-356: at a steady speed the whip must hold still, whatever the frame rate, the frame's own work time or a long frame.
 * FEAT-439: it lays back with speed, by the table below, and forward in reverse.
 */
import * as THREE from 'three'
import { createAntenna } from '../src/vehicle-model.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'

const a = DEFAULT_VEHICLE_MODEL.antenna
const L = new THREE.Vector3(...a.tip).sub(new THREE.Vector3(...a.base)).length()
let { mesh, step } = createAntenna(a, new THREE.MeshBasicMaterial())
const state = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }
let clock = 0
performance.now = () => clock
const frame = () => { clock += 16; step(state, clock / 1000) }
let arr = mesh.geometry.attributes.position.array
const tip = () => { const n = arr.length; return [arr[n - 9], arr[n - 8], arr[n - 7]] }   // a top-cap vertex
let fail = 0
const check = (ok, msg) => { if (!ok) { fail++; console.error('FAIL ' + msg) } }

for (let i = 0; i < 120; i++) { state.position.x += 0.4; frame() }   // cruising
let worst = 0
state.position.set(1000, 0, 1000)                                  // the teleport
for (let i = 0; i < 300; i++) { frame(); worst = Math.max(worst, Math.hypot(...tip())) }
check(worst < 1.3 * L, `tip reached ${worst.toFixed(2)} m with a ${L.toFixed(2)} m mast after a 1 km jump`)
const t = tip()
check(Math.hypot(t[0], t[1] - L, t[2]) < 0.03 + a.radius, `tip not at rest after settling (${t.map(x => x.toFixed(3))})`)

// The game's own frame: poses at 60 Hz on a gently rolling road, drawn between the last two steps. `performance.now` is the
// wall clock AFTER the frame's physics and streaming, so it wanders `work` ms against the pose; the whip must not see it.
const DT = 1 / 60
let seed = 7
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647
function drive (kmh, { fps = 60, work = 3, long = 0 } = {}) {
  ({ mesh, step } = createAntenna(a, new THREE.MeshBasicMaterial())); arr = mesh.geometry.attributes.position.array
  const n = arr.length, rest = [arr[n - 9], arr[n - 7]], v = kmh / 3.6, X = [], Z = [], q = new THREE.Quaternion(), p = new THREE.Vector3(), ax = new THREE.Vector3(1, 0, 0)
  const pose = (i, P, Q) => { const s = v * i * DT; P.set(0, 0.02 * Math.sin(s / 6), -s); Q.setFromAxisAngle(ax, 0.003 * Math.sin(s / 6)) }
  for (let t = 1, k = 0; t < 31; k++) {
    t += long && k % (fps * 5) === 0 ? long : 1 / fps
    const i = Math.floor(t / DT), al = t / DT - i
    pose(i - 1, state.position, state.quaternion); pose(i, p, q)
    state.position.lerp(p, al); state.quaternion.slerp(q, al)
    clock = 1000 * t + work * rnd()
    step(state, (i - 1 + al) * DT)
    if (t > 13) { X.push(arr[n - 9] - rest[0]); Z.push(arr[n - 7] - rest[1]) }
  }
  const mean = (x) => x.reduce((s, y) => s + y, 0) / x.length, mx = mean(X), mz = mean(Z)
  return { lean: mz, sway: Math.max(...Z.map((z, i) => Math.hypot(z - mz, X[i] - mx))) }
}
for (const o of [{}, { fps: 30 }, { fps: 75 }, { fps: 165 }, { long: 0.1 }, { long: 0.24 }]) {
  const { sway } = drive(100, o)
  check(sway < 0.03, `steady 100 km/h ${JSON.stringify(o)}: the tip swings ${(100 * sway).toFixed(1)} cm off its lean`)
}
const lean = Object.fromEntries([-30, 0, 30, 60, 100, 130].map(k => [k, drive(k).lean]))   // m, + = back
console.log('lay-back, cm at the tip: ' + Object.entries(lean).map(([k, z]) => `${k} km/h ${(100 * z).toFixed(1)}`).join(' · '))
check(Math.abs(lean[0]) < 0.005, 'not upright at rest')
check(lean[30] > 0.005 && lean[30] < 0.04, `30 km/h should barely show: ${lean[30]}`)
check(lean[-30] < -0.005, `reversing should bend it forward: ${lean[-30]}`)
check(lean[60] > 2 * lean[30] && lean[100] > 0.15 && lean[130] > lean[100], 'the lay-back should grow with speed')
check(lean[130] < 0.6 * L, `130 km/h folds it: ${lean[130]}`)
console.log(fail ? 'antenna-teleport: FAIL' : 'antenna-teleport: PASS')
process.exit(fail ? 1 : 0)
