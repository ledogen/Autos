// test/people-rig.mjs — FEAT-427: the people's idle, wave and card poses (src/people-rig.js), on the shipped figures.
//   (a) every figure cuts into its seven parts, and at rest the parts are the whole: same triangles, same places
//   (b) every `pose` in data/dialogue.js is a data/people.js GESTURES name, on an in-person card
//   (c) the idle is a pure function of the person and the time, and two people are not in step
//   (d) ten minutes of idling, waving and posing end within a millimetre of a person who starts then
//   (e) a pose keeps every arm out of the chest's middle, and no foot leaves the ground
// Prints the cost: the cut (once per model, at load) and one person's frame. Wall clock is report-only.
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { PEOPLE, GESTURES } from '../data/people.js'
import * as DIALOGUE from '../data/dialogue.js'
import { mergeFigure } from '../src/model-service.js'
import { Puppet, idleAt, phaseOf, WAVE_S } from '../src/people-rig.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
let failed = 0
const check = (ok, msg) => { if (!ok) { console.error(`[FAIL] ${msg}`); failed++ } }

const load = async (key) => {
  const b = readFileSync(join(ROOT, PEOPLE[key].url))
  return (await new Promise((res, rej) => new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', res, rej))).scene
}
/** Every vertex of a figure's parts, in the model's frame, as they stand now. */
const vertsOf = (root) => {
  const out = []
  root.updateMatrixWorld(true)
  root.traverse(o => { if (o.isMesh) for (let i = 0, p = o.geometry.attributes.position; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)) })
  return out
}

// (a)
const rigs = {}
let cutMs = 0
for (const key of Object.keys(PEOPLE).filter(k => !PEOPLE[k].still)) {
  const scene = await load(key), t0 = performance.now(), root = mergeFigure(scene, PEOPLE[key])
  cutMs += performance.now() - t0
  const rig = root.getObjectByName('rig'), whole = root.getObjectByName('whole')
  if (!rig) { check(false, `${key} does not cut`); continue }
  rigs[key] = root
  const W = vertsOf(whole), R = vertsOf(rig), at = new Set(R.map(v => v.toArray().map(x => Math.round(x * 1e3)).join()))
  check(R.length === W.length + 120, `${key}: the parts have ${R.length / 3} triangles, the whole ${W.length / 3} and two elbows' 40`)
  const near = (v) => { const [x, y, z] = v.toArray().map(c => Math.round(c * 1e3)); for (const a of [0, -1, 1]) for (const b of [0, -1, 1]) for (const c of [0, -1, 1]) if (at.has(`${x + a},${y + b},${z + c}`)) return true; return false }
  check(W.every(near), `${key}: a part is not where it was modeled`)
  const tris = Object.fromEntries(['legs', 'chest', 'head', 'arm0', 'fore0', 'arm1', 'fore1'].map(n => [n, rig.getObjectByName(n).children[0].geometry.attributes.position.count / 3]))
  check(Object.values(tris).every(n => n > 30), `${key}: a part is all but empty: ${JSON.stringify(tris)}`)
  for (const [s, e, w] of rig.userData.joints.arms) {
    const d = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), u = d(s, e), f = d(e, w)
    check(u > 0.23 && u < 0.32 && f > 0.21 && f < 0.29, `${key}: an arm of ${u.toFixed(3)} + ${f.toFixed(3)} m`)
  }
  const box = new THREE.Box3().setFromObject(rig.getObjectByName('head')), sz = box.getSize(new THREE.Vector3())
  check(sz.y > 0.2 && sz.y < 0.45 && sz.x < 0.5, `${key}: a head ${sz.toArray().map(x => x.toFixed(2))}`)
}

// (b)
const walk = (v, f) => { if (v && typeof v === 'object') { if (v.speaker) f(v); Object.values(v).forEach(x => walk(x, f)) } }
let posed = 0
walk(DIALOGUE, c => { if (c.pose === undefined) return; posed++
  check(!!GESTURES[c.pose] && c.pose !== 'wave', `the card "${c.text.slice(0, 40)}" wants pose '${c.pose}'`)
  check(!c.phone, `the card "${c.text.slice(0, 40)}" is a phone call: nobody is there to pose`) })
check(posed > 0, 'no card has a pose')

// (c)
const A = phaseOf('Mom'), same = JSON.stringify(idleAt(A, 123.4))
idleAt(A, 9); idleAt(0.5, 123.4)
check(JSON.stringify(idleAt(A, 123.4)) === same, 'the idle depends on more than the person and the time')
const ph = Array.from({ length: 200 }, (_, i) => phaseOf(`Name ${i}`))
check(ph.every(p => p >= 0 && p < 1) && new Set(ph.map(p => Math.floor(p * 20))).size === 20, 'the phases are not spread')

// (d), with the frame's cost
let frames = 0, ms = 0
for (const key of ['person-mom-stand', 'person-larry-stand', 'person-katie-sit', 'person-m3-stand']) {
  const a = new Puppet(rigs[key].clone(true), key), b = new Puppet(rigs[key].clone(true), key), dt = 1 / 60, N = 600 * 60
  const names = [null, ...Object.keys(GESTURES).filter(g => g !== 'wave')], home = vertsOf(a.rig)
  let t = 5000
  const t0 = performance.now()
  for (let i = 0; i < N; i++, t += dt) {
    if (i < N - 600) { if (i % 400 === 0) a.pose(names[(i / 400) % names.length]); if (i % 1100 === 0) a.wave(); a.lookAt(i % 900 < 300 ? 0.5 : null) } else { a.pose(null); a.lookAt(null) }
    a.update(t, dt)
  }
  ms += performance.now() - t0; frames += N
  for (let i = 0; i < 600; i++) b.update(t - (600 - i) * dt, dt)
  const va = vertsOf(a.rig), vb = vertsOf(b.rig), off = Math.max(...va.map((v, i) => v.distanceTo(vb[i]))), far = Math.max(...va.map((v, i) => v.distanceTo(home[i])))
  check(off < 0.001, `${key}: after ten minutes ${(off * 1000).toFixed(2)} mm from where it could start`)
  check(far < 0.10, `${key}: the idle moves a part ${(far * 100).toFixed(1)} cm off the model`)
  console.log(`  ${key}: ${(off * 1000).toFixed(4)} mm off after ten minutes; the idle reaches ${(far * 100).toFixed(1)} cm`)
}

// (e)
for (const [key, root] of Object.entries(rigs)) {
  const p = new Puppet(root.clone(true), key), j = p.joints
  for (const g of Object.keys(GESTURES)) {
    if (g === 'neutral') continue
    if (g === 'wave') p.wave(); else p.pose(g)
    let low = 9, deep = 9
    for (let i = 0; i < WAVE_S * 30; i++) {
      p.update(i / 30, 1 / 30); p.rig.updateMatrixWorld(true)
      if (i < 15 || g === 'wave') continue
      low = Math.min(low, new THREE.Box3().setFromObject(p.rig.getObjectByName('legs')).min.y)
      for (const k of [0, 1]) if (GESTURES[g][k ? 'left' : 'right']?.chest) {   // a folded wrist lies in front of the chest
        const w = new THREE.Vector3(...j.arms[k][2]).sub(new THREE.Vector3(...j.arms[k][1])).applyMatrix4(p.limbs[2 * k + 1].matrixWorld)
        deep = Math.min(deep, j.front - w.z)
      }
    }
    check(low > -0.006 || low === 9, `${key} ${g}: a foot ${(low * 100).toFixed(1)} cm under the ground`)
    check(deep > 0.02, `${key} ${g}: a wrist ${(-deep * 100).toFixed(1)} cm inside the chest`)
    if (g !== 'wave') { p.pose(null) }
  }
}

console.log(`  ${Object.keys(rigs).length} figures, ${(cutMs / Object.keys(rigs).length).toFixed(2)} ms each to merge and cut (at load); ${(ms / frames * 1000).toFixed(1)} µs per person per frame; ${posed} posed cards`)
if (failed) { console.error(`\n[FAIL] people-rig: ${failed} problem(s)`); process.exit(1) }
console.log('[PASS] people-rig: every figure cuts, idles in place and strikes only real poses')
