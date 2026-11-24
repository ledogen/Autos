// test/boss-slide-proof.mjs — FEAT-326 slice 1 rainy-day proof (NOT a gate): the boss slide's step cost.
//
// One real world (test/lib/rockslide-hit.mjs hitWorld), the real DebrisSystem and src/boss-slide.js BossSlide: the
// 150-rock slide built 40 m ahead of the parked truck on a straight road, settled; then one charge thrown at the
// face's middle, then three more down the road's centre line, then the truck driven through at 20 km/h.
// Each step runs what main.js runs: debris.beforeStep → stepPhysics → debris.update, plus boss.update per step.
// Reported per state (ms/step, p50 / p99): total step, and "slide" = engine step (b3World_GetProfile) + debris JS.
// The truck's own share is the no-rock base (node's ground query is uncached, so the base is not the game's).
//
// Run: node test/boss-slide-proof.mjs [--reps=3] [--seed=1828043085]

import { registerHooks } from 'node:module'
registerHooks({
  load (url, ctx, next) {
    const r = next(url, ctx)
    if (url.endsWith('/src/physics-engine.js')) r.source = String(r.source) + '\nexport const __b3 = () => _b3\n'
    return r
  },
})

const THREE = await import('three')
const { hitWorld } = await import('./lib/rockslide-hit.mjs')
const { __b3 } = await import('../src/physics-engine.js')
const { stepPhysics } = await import('../src/physics.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { runAt } = await import('../src/rockslide.js')
const { BossSlide, BOSS } = await import('../src/boss-slide.js')
const { DEFAULT_VEHICLE_MODEL } = await import('../data/vehicle-models.js')
const { ackermann } = await import('./lib/physics-replay.mjs')

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const REPS = +arg('reps', 3), SEED = +arg('seed', 1828043085)
const DT = 1 / 60, BED = DEFAULT_VEHICLE_MODEL.bed ?? null
const q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))] }
const st = a => `${q(a, 0.5).toFixed(3)} / ${q(a, 0.99).toFixed(3)}`

const { w, debris, heightAt } = await hitWorld(SEED)
const b3 = __b3(), E = w.engine, P = w.P, vs = w.vs
const boss = new BossSlide({ debris, scene: new THREE.Scene(), road: () => w.road, heightAt })
await Promise.all([...boss._kinds, 'bossCharge'].map(k => debris.load(k)))

// A straight road stretch near the origin (the rigid-body-ceiling harness's pick): < 6° heading change over 90 m.
let run = null
for (const [, e] of w.road._network) {
  if (!e.points || e.points.length < 2 || !e.polyCum || e.polyCum.at(-1) < 200) continue
  for (let s = 60; s < e.polyCum.at(-1) - 120 && !run; s += 10) {
    const a = runAt(e.points, e.polyCum, s), b = runAt(e.points, e.polyCum, s + 80), c = runAt(e.points, e.polyCum, s + 40)
    if (Math.hypot(c.x, c.z) < 1000 && Math.acos(Math.min(1, a.tx * b.tx + a.tz * b.tz)) < 6 * Math.PI / 180) run = { e, s }
  }
  if (run) break
}
if (!run) throw new Error('no straight road stretch')
const at = s => runAt(run.e.points, run.e.polyCum, s)
w.stream(at(run.s + 40).x, at(run.s + 40).z)
const deckY = (x, z) => w.road.sampleRoadTopY(x, z) ?? heightAt(x, z)

function park (s) {
  const eq = computeStaticEquilibrium(P), p = at(s)
  vs.position.set(p.x, deckY(p.x, p.z) + eq.bodyY + 0.05, p.z)
  vs.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-p.tx, -p.tz))
  vs.velocity.set(0, 0, 0); vs.angularVelocity.set(0, 0, 0)
  vs.strutComp = [...eq.strutComp]; vs.strutCompVel = [0, 0, 0, 0]; vs.wheelOmega = [0, 0, 0, 0]
  vs.steerAngle = 0; vs.wheelSteerAngles = ackermann(0, P); vs.throttle = 0; vs.brake = 0; vs.handbrake = true   // brake at rest is reverse on the auto box
}
const fwd = new THREE.Vector3()
let sNear = 0
function pursue (v) {
  let best = Infinity, sb = sNear
  for (let ds = -6; ds <= 6; ds++) { const p = at(sNear + ds), d = Math.hypot(p.x - vs.position.x, p.z - vs.position.z); if (d < best) { best = d; sb = sNear + ds } }
  sNear = sb
  const look = Math.max(8, 0.9 * v), tg = at(sNear + look), fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const al = Math.atan2(tg.x - vs.position.x, tg.z - vs.position.z) - Math.atan2(fw.x, fw.z), a = Math.atan2(Math.sin(al), Math.cos(al))
  const want = Math.max(-P.maxSteerAngle, Math.min(P.maxSteerAngle, Math.atan2(2 * P.wheelbase * Math.sin(a), look)))
  vs.steerAngle += Math.max(-4.8 * DT, Math.min(4.8 * DT, want - vs.steerAngle)); vs.wheelSteerAngles = ackermann(vs.steerAngle, P)
  const vf = vs.velocity.dot(fw)
  vs.throttle = Math.max(0, Math.min(1, (v - vf) * 0.5)); vs.brake = Math.max(0, Math.min(1, (vf - v) * 0.5))
}
function step () {
  const t0 = performance.now()
  debris.beforeStep(w.chassis, BED)
  const t1 = performance.now()
  stepPhysics(vs, P, DT, w.queryContacts, w.ctx)
  const t2 = performance.now()
  debris.update(1); boss.update(DT)
  const t3 = performance.now()
  return { total: t3 - t0, slide: b3.b3World_GetProfile(E._world).step + (t1 - t0) + (t3 - t2) }
}
function rec (n, fn) { const r = { total: [], slide: [] }; for (let k = 0; k < n; k++) { fn?.(k); const s = step(); r.total.push(s.total); r.slide.push(s.slide) } return r }
const asleep = () => { let n = 0; for (const h of boss.rocks.keys()) if (!E.isAwake(h)) n++; return n / boss.rocks.size }
// A lob that lands on `t` in T s from the truck's throw point (main.js _throwRoll: 1.6 m up, 1.6 m out).
function throwAt (t, T = 0.9) {
  const fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const p = { x: vs.position.x + fw.x * 1.6, y: vs.position.y + 1.6, z: vs.position.z + fw.z * 1.6 }
  return boss.throwCharge(p, { x: (t.x - p.x) / T, y: (t.y - p.y) / T + 9.81 * T / 2, z: (t.z - p.z) / T })
}

const out = []
for (let rep = 0; rep < REPS; rep++) {
  park(run.s); for (let k = 0; k < 60; k++) step()
  const base = rec(120)
  const fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const sl = boss.build({ x: vs.position.x, z: vs.position.z, fx: fw.x, fz: fw.z }, rep + 1)
  let k = 0; for (; k < 40 * 60; k++) { step(); if (k % 30 === 29 && asleep() === 1) break }
  const settleS = (k + 1) / 60
  const rest = rec(300)
  // Charge 1 at the face's middle, thrown from 12 m short of it.
  const face = at(sl.s0), faceY = deckY(face.x, face.z) + 0.8
  park(sl.s0 - 12); for (let i = 0; i < 30; i++) step()
  const blasts0 = boss.blasts
  throwAt({ x: face.x, y: faceY, z: face.z })
  const after = rec(180), sleep = {}
  for (let i = 180; i < 900; i++) { step(); if (i === 299) sleep['5s'] = asleep() }
  sleep['15s'] = asleep()
  // Three more down the centre line, 2 m apart into the pile, 4 s between.
  for (let c = 1; c <= 3; c++) {
    const t = at(sl.s0 + 1.5 * c); throwAt({ x: t.x, y: deckY(t.x, t.z) + 0.6, z: t.z }, 1.0)
    for (let i = 0; i < 240; i++) step()
  }
  const hit = boss.blasts - blasts0
  // Drive through from 20 m short at 20 km/h for 12 s.
  park(sl.s0 - 20); sNear = sl.s0 - 20
  for (let i = 0; i < 30; i++) step()
  const v = 20 / 3.6
  vs.handbrake = false
  vs.velocity.copy(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion).multiplyScalar(v)); vs.wheelOmega = [0, 1, 2, 3].map(() => v / P.wheelRadius)
  const drive = rec(720, () => pursue(v))
  const past = sNear - (sl.s0 + sl.len)   // m past the slide's far end (heap length) at the end
  const r = { rep, rocks0: sl.n, rocksEnd: boss.rocks.size, len: +sl.len.toFixed(1), settleS, chargesHit: hit, chargesLeft: boss.charges, sleep, past: +past.toFixed(1),
    base: q(base.total, 0.5), rest, after, drive }
  out.push(r)
  console.log(`rep ${rep}: rocks ${r.rocks0} → ${r.rocksEnd}, heap ${r.len} m, settle ${settleS.toFixed(1)} s, charges went off ${hit}/4 (left ${r.chargesLeft}) | base ${r.base.toFixed(3)} | slide ms rest ${st(rest.slide)} · 3 s after charge ${st(after.slide)} · drive ${st(drive.slide)} | total rest ${st(rest.total)} · after ${st(after.total)} · drive ${st(drive.total)} | asleep 5 s ${sleep['5s'].toFixed(2)} 15 s ${sleep['15s'].toFixed(2)} | truck ${r.past} m past the far end`)
  boss.clear(); for (let i = 0; i < 10; i++) step()
}
const med = f => { const a = out.map(f).sort((x, y) => x - y); return `${a[a.length >> 1].toFixed(3)} (${a[0].toFixed(3)}–${a.at(-1).toFixed(3)})` }
console.log(`median (spread) of ${REPS}: slide ms p50 rest ${med(r => q(r.rest.slide, 0.5))} · after charge ${med(r => q(r.after.slide, 0.5))} · drive ${med(r => q(r.drive.slide, 0.5))}`)
console.log(`  slide ms p99 rest ${med(r => q(r.rest.slide, 0.99))} · after charge ${med(r => q(r.after.slide, 0.99))} · drive ${med(r => q(r.drive.slide, 0.99))}`)
console.log(`  total ms p50 base ${med(r => r.base)} · rest ${med(r => q(r.rest.total, 0.5))} · after ${med(r => q(r.after.total, 0.5))} · drive ${med(r => q(r.drive.total, 0.5))}`)
console.log(`  asleep 5 s ${med(r => r.sleep['5s'])} · 15 s ${med(r => r.sleep['15s'])} · settle s ${med(r => r.settleS)} · past far end m ${med(r => r.past)}`)
w.dispose()
process.exit(0)
