// GATE (PERF-50): a junction pad's spline surface is reused across a network adopt only when its inputs did not change.
//
// _buildPadSurface caches the last surface per node key and returns it when every TPS sample (x, z, height), the centre,
// r1 and each leg's through/cutback came out bit-identical. Check on seed 6 (test seed):
//   1. nothing changed: a rev bump (an adopt of the same network) hands every pad back the SAME surface object;
//   2. the reused surface reads the same as a fresh build (cache cleared) at points across the pad;
//   3. one leg moved: shift the run's polyline 0.5 m sideways near that leg's mouth, bump the rev: that pad is rebuilt
//      (a new object, different heights), and every pad the moved run does not touch is still reused.
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS } from '../data/ranger.js'

const road = new RoadSystem(6, RANGER_PARAMS)
road.update(new THREE.Vector3(0, 0, 0))
const ringNodes = () => [...road._detectNodeJunctions().entries()].filter(([, n]) => n.ring && n.legs && n.legs.length >= 3)
const build = () => { const m = new Map(); for (const [k, n] of ringNodes()) { road._nodeSurfaceTop(n, n.pos.x, n.pos.z); m.set(k, n) } return m }
const probe = (n) => { const out = []; for (let a = 0; a < 12; a++) { const r = 2 + a; out.push(road._nodeSurfaceTop(n, n.pos.x + r * Math.cos(a), n.pos.z + r * Math.sin(a))) } return out }
let fails = 0
const fail = (m) => { fails++; console.log('FAIL ' + m) }

const A = build()
if (A.size < 3) fail(`only ${A.size} ring pads at the origin`)
const before = new Map([...A].map(([k, n]) => [k, n.padSurf]))
const yA = new Map([...A].map(([k, n]) => [k, probe(n)]))

// 1. nothing changed
road._networkRev++
const B = build()
for (const [k, n] of B) if (!n.padSurf || n.padSurf !== before.get(k)) fail(`unchanged pad ${k} was rebuilt`)
// 2. reuse == fresh build
road._padSurfCache.clear(); road._networkRev++
const C = build()
for (const [k, n] of C) {
  if (n.padSurf === before.get(k)) fail(`cache clear did not rebuild ${k}`)
  const y = probe(n), y0 = yA.get(k)
  for (let i = 0; i < y.length; i++) if (y[i] !== y0[i]) { fail(`pad ${k} reused ≠ fresh at probe ${i}: ${y0[i]} vs ${y[i]}`); break }
}
// 3. one leg moved
const after = new Map([...C].map(([k, n]) => [k, n.padSurf]))
const [mk, mn] = [...C].find(([, n]) => n.padSurf)
const leg = mn.legs.find(l => !l.through) ?? mn.legs[0]
const e = road._network.get(leg.runKey)
const L = e.polyCum[e.polyCum.length - 1], atStart = leg.arc < 1e-6
const touched = new Set()   // nodes whose pad samples may read this run: every node with a leg on it
for (const [k, n] of C) if (n.legs.some(l => l.runKey === leg.runKey)) touched.add(k)
for (let i = 0; i < e.points.length; i++) {
  const s = atStart ? e.polyCum[i] : L - e.polyCum[i]
  if (s > 4 && s < 30) { e.points[i] = e.points[i].clone(); e.points[i].x += 0.5 }
}
road._networkRev++
const D = build()
const moved = D.get(mk)
if (!moved || moved.padSurf === after.get(mk)) fail(`pad ${mk} with a moved leg was reused`)
else if (probe(moved).every((y, i) => y === yA.get(mk)[i])) fail(`pad ${mk} with a moved leg reads unchanged heights`)
let reused = 0
for (const [k, n] of D) if (!touched.has(k)) { if (n.padSurf !== after.get(k)) fail(`pad ${k} (run not moved) was rebuilt`); else reused++ }
console.log(`${A.size} pads; unchanged adopt reused all; moved leg on ${leg.runKey} rebuilt ${mk}, ${reused} untouched pads reused`)
if (fails) { console.log(`${fails} FAIL`); process.exit(1) }
console.log('PASS')
