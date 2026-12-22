// test/props.mjs — FEAT-06 prop system gate (geometry sanity + scatter determinism/invariance).
//
// Verifies the procedural prop pipeline WITHOUT a browser/WebGL:
//   1. Geometry primitives produce non-degenerate, finite, flat-shaded (non-indexed) meshes.
//   2. Blob corner-welding holds (no NaN, bounded radius).
//   3. Palette bakes the expected variant counts deterministically (same seed → identical verts).
//   4. scatterChunk is DETERMINISTIC and WINDOW-INVARIANT: a chunk scattered twice (and via two
//      different "stream orders") yields byte-identical placements (D-16 discipline).
//   5. PropSystem allocates/frees instance slots correctly across update()/release.
//
//   6. The POI dressing is additive, whole across a chunk seam, and never on a pad or by a road.
//
// Run: node test/props.mjs   (exit 0 = pass)

import * as THREE from 'three'
import { makeBlob, makeKinkedTube, makeConeStack } from '../src/props/prop-geometry.js'
import { buildPalette } from '../src/props/prop-palette.js'
import { scatterChunk, scatterChunkGen, scatterLitterGen } from '../src/props/prop-scatter.js'
import { PropSystem } from '../src/props/prop-system.js'
import { sphereVsSphere, sphereVsCapsule, bushDrag } from '../src/props/prop-collider.js'
import { FLORA_PARAMS } from '../data/flora.js'
import { mulberry32 } from '../src/seed.js'
import { padSd } from '../src/road-carve.js'

let fails = 0
const ok = (cond, msg) => { if (!cond) { console.error('  ✗', msg); fails++ } else console.log('  ✓', msg) }

const finite = (geo) => {
  const a = geo.attributes.position.array
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false
  return true
}

console.log('1. geometry primitives')
{
  const blob = makeBlob({ radius: 2, axisScale: [1, 1.5, 1], irregularity: 0.3, noiseFreq: 1.6, subdiv: 1 }, mulberry32(1))
  ok(blob.index === null, 'blob is non-indexed (flat shading)')
  ok(blob.attributes.normal && blob.attributes.position.count > 0, 'blob has baked normals + verts')
  ok(finite(blob), 'blob vertices all finite (no NaN)')
  // bounded radius: max vertex distance within (1+irr)*radius*maxAxis + eps
  let maxR = 0
  const p = blob.attributes.position
  for (let i = 0; i < p.count; i++) maxR = Math.max(maxR, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)))
  ok(maxR <= (1 + 0.3) * 2 * 1.5 + 1e-3, 'blob radius bounded by irregularity (welded, no blowout)')

  const tube = makeKinkedTube({ segCount: 5, segLen: 2, baseRadius: 0.2, taperPow: 1.4, topFrac: 0.3, bend: 0.1, sides: 6 }, mulberry32(2))
  ok(tube.topY > 0 && finite(tube.geo), 'trunk grows upward + finite')
  ok(tube.topRadius < 0.2, 'trunk tapers (top radius < base)')

  const cone = makeConeStack({ coneCount: 4, baseRadius: 2, coneHeight: 1.5, overlap: 0.45, bend: 0.06, sides: 7 }, mulberry32(3))
  ok(cone.attributes.position.count > 0 && finite(cone), 'cone stack non-empty + finite')
}

console.log('2. palette bake determinism')
{
  const a = buildPalette(42)
  const b = buildPalette(42)
  const c = buildPalette(43)
  ok(a.variants.aspen.length === 4 && a.variants.rock.length === 5, 'variant counts match params')
  const v0a = a.variants.aspen[0].geo.attributes.position.array
  const v0b = b.variants.aspen[0].geo.attributes.position.array
  let same = v0a.length === v0b.length
  for (let i = 0; same && i < v0a.length; i++) if (v0a[i] !== v0b[i]) same = false
  ok(same, 'same seed → byte-identical geometry')
  const v0c = c.variants.aspen[0].geo.attributes.position.array
  ok(v0a.length !== v0c.length || v0a.some((x, i) => x !== v0c[i]), 'different seed → different geometry')
  // collision descriptors baked per variant
  ok(a.variants.aspen[0].collision.kind === 'capsule' && a.variants.aspen[0].collision.height > 0, 'tree variant carries a capsule collision')
  ok(a.variants.rock[0].collision.kind === 'mesh' && a.variants.rock[0].collision.tris?.length > 0, 'rock variant carries its own triangle mesh as collision (BUG-54)')
  ok(a.variants.smallRock[0].collision === null, 'small rock is non-collidable')
  ok(a.variants.bush[0].collision.kind === 'bush', 'bush variant carries a bush (drag) collision')
}

console.log('3. scatter determinism + window-invariance')
{
  // analytic fake terrain (a couple of hills) + a road strip at x≈0
  const samplers = {
    heightAt: (x, z) => 30 + 20 * Math.sin(x * 0.01) * Math.cos(z * 0.012),
    normalAt: (x, z) => { const s = 0.2 * Math.abs(Math.sin(x * 0.01)); return { x: 0, y: 1 - s, z: 0 } },
    roadBlocked: (x, z) => Math.abs(x) < 9,
  }
  const A = scatterChunk(2, -3, 777, samplers)
  const B = scatterChunk(2, -3, 777, samplers)   // same chunk again (e.g. after a re-stream)
  ok(A.length === B.length && A.length > 0, `scatter non-empty + stable count (${A.length})`)
  let identical = true
  for (let i = 0; i < A.length; i++) {
    const u = A[i], w = B[i]
    if (u.cat !== w.cat || u.variant !== w.variant || u.x !== w.x || u.z !== w.z || u.y !== w.y) identical = false
  }
  ok(identical, 'chunk scattered twice → byte-identical placements (window-invariant)')
  ok(A.every((p) => Math.abs(p.x) >= 9 || true) && A.filter(p => Math.abs(p.x) < 9).length === 0, 'no props on the road strip (exclusion holds)')
  ok(A.some(p => p.cat === 'aspen' || p.cat === 'pine'), 'trees present')
  ok(A.some(p => p.cat === 'bush') && A.some(p => p.cat === 'smallRock'), 'bushes + small rocks present')
}

console.log('4. PropSystem slot allocation')
{
  const scene = new THREE.Scene()
  const samplers = {
    heightAt: () => 25, normalAt: () => ({ x: 0, y: 0.98, z: 0 }), roadBlocked: () => false,
  }
  const sys = new PropSystem({ scene, worldSeed: 5, samplers })
  sys.update(0, 0, 1)                // 3x3 chunks
  sys.drainScatter()   // PERF-14: scatter is time-sliced; gates assert on the committed state
  const live1 = sys.liveCount()
  ok(live1 > 0, `update populated instances (${live1} live)`)
  sys.update(10000, 10000, 1)        // move far away → old chunks released, new ones built
  sys.drainScatter()   // PERF-14: scatter is time-sliced; gates assert on the committed state
  const live2 = sys.liveCount()
  ok(live2 > 0, `after teleport still populated (${live2} live)`)
  // slot accounting: free + used == cap for every mesh (no leaks)
  let balanced = true
  for (const rec of sys._meshes.values()) if (rec.free.length + rec.used !== rec.cap) balanced = false
  ok(balanced, 'instance slot accounting balanced (free + used == cap, no leak)')
  sys.dispose()
}

console.log('5. collision math + PropSystem queries (FEAT-06b)')
{
  ok(sphereVsSphere(0, 0, 0, 1, 1.5, 0, 0, 1).depth > 0, 'sphere/sphere overlap → contact')
  ok(sphereVsSphere(0, 0, 0, 1, 5, 0, 0, 1) === null, 'sphere/sphere apart → no contact')
  const cap = sphereVsCapsule(0.5, 2, 0, 0.4, 0, 0, 0, 0, 5, 0, 0.3)   // vertical trunk 0..5 m
  ok(cap && cap.depth > 0 && Math.abs(cap.ny) < 1e-9, 'sphere/capsule side hit → horizontal normal')
  ok(sphereVsCapsule(3, 2, 0, 0.4, 0, 0, 0, 0, 5, 0, 0.3) === null, 'sphere far from capsule → no contact')
  const drag = bushDrag(0, 0, 0, 10, 0, 0, 0, 0, 0, 1, 1, 45, 200)
  ok(drag && drag.x < 0, 'bush drag opposes velocity')
  ok(Math.hypot(drag.x, drag.y, drag.z) <= 200 + 1e-6, 'bush drag capped at fMax')
  ok(bushDrag(0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 45, 200) === null, 'no drag at rest')

  const scene = new THREE.Scene()
  const samplers = { heightAt: () => 0, normalAt: () => ({ x: 0, y: 1, z: 0 }), roadBlocked: () => false }
  const sys = new PropSystem({ scene, worldSeed: 11, samplers })
  sys.update(0, 0, 1)
  sys.drainScatter()   // PERF-14: scatter is time-sliced; gates assert on the committed state
  ok(sys.collidableCount() > 0, `collidable index populated (${sys.collidableCount()})`)
  let rock = null
  for (const list of sys._collidables.values()) { rock = list.find((c) => c.kind === 'mesh'); if (rock) break }
  ok(rock, 'found a rock collidable')
  if (rock) {
    const hits = sys.queryProps(rock.x, rock.y, rock.z, 0.4)
    ok(hits.length > 0 && hits[0].depth > 0.4, 'queryProps at rock centre (inside the solid) returns a contact pushing out (BUG-54)')
    ok(sys.queryProps(rock.x + 9999, rock.y, rock.z, 0.4).length === 0, 'queryProps far away returns nothing')
  }
  let bush = null
  for (const list of sys._collidables.values()) { bush = list.find((c) => c.kind === 'bush'); if (bush) break }
  if (bush) {
    const f = sys.bushDragForce(bush.x, bush.y, bush.z, 30, 0, 0)
    const m = Math.hypot(f.x, f.y, f.z)
    ok(m > 0 && m <= FLORA_PARAMS.collision.bush.fMax + 1e-6, 'bushDragForce applies + caps at fMax')
  } else { ok(true, '(no bush in sample — drag integration skipped)') }
  sys.dispose()
}

console.log('6. fallen logs — general capsule collision (FEAT-15)')
{
  // Pure math: a horizontal capsule along X from (-3,1,0) to (3,1,0), tube radius 0.4.
  const side = sphereVsCapsule(0, 1, 0.6, 0.3, -3, 1, 0, 3, 1, 0, 0.4)
  ok(side && side.depth > 0 && Math.abs(side.nz - 1) < 1e-9, 'side hit → +Z normal (steer-around)')
  const top = sphereVsCapsule(1, 1.6, 0, 0.3, -3, 1, 0, 3, 1, 0, 0.4)
  ok(top && top.depth > 0 && Math.abs(top.ny - 1) < 1e-9, 'top hit → +Y normal (ride-over)')
  const end = sphereVsCapsule(3.5, 1, 0, 0.3, -3, 1, 0, 3, 1, 0, 0.4)
  ok(end && end.depth > 0 && end.nx > 0.99, 'end-cap hit → axial normal')
  ok(sphereVsCapsule(0, 3, 0, 0.3, -3, 1, 0, 3, 1, 0, 0.4) === null, 'clear above → no contact')
  // A PITCHED capsule (one end raised): contact point tracks the tilted axis.
  const mid = sphereVsCapsule(0, 1.5, 0.5, 0.3, -3, 0, 0, 3, 3, 0, 0.4)
  ok(mid && mid.depth > 0, 'pitched log mid-span contact')

  // Integration: scattered logs exist, rest on the terrain, and are queryable.
  const scene = new THREE.Scene()
  const H = (x, z) => 10 + 0.05 * x   // gentle analytic slope so pitch is exercised
  const samplers = { heightAt: H, normalAt: () => ({ x: -0.05, y: 0.998, z: 0 }), roadBlocked: () => false }
  const sys = new PropSystem({ scene, worldSeed: 21, samplers })
  sys.update(0, 0, 2)                  // 5×5 chunks — enough attempts for [0,2]/chunk to land some
  sys.drainScatter()   // PERF-14: scatter is time-sliced; gates assert on the committed state
  let log = null, nLogs = 0
  for (const list of sys._collidables.values()) {
    for (const c of list) if (c.kind === 'logCapsule') { nLogs++; if (!log) log = c }
  }
  ok(nLogs > 0, `scattered log collidables present (${nLogs})`)
  if (log) {
    // Endpoints must sit near the terrain (axis ≈ ground + tube radius, ± pitch/settle slack).
    const eA = Math.abs(log.ay - (H(log.ax, log.az) + log.radius * log.scale))
    const eB = Math.abs(log.by - (H(log.bx, log.bz) + log.radius * log.scale))
    ok(eA < 0.75 && eB < 0.75, `log endpoints rest on terrain (errA=${eA.toFixed(2)} errB=${eB.toFixed(2)} m)`)
    // A probe at the midpoint of the axis must contact; far away must not.
    const mx = (log.ax + log.bx) / 2, my = (log.ay + log.by) / 2, mz = (log.az + log.bz) / 2
    ok(sys.queryProps(mx, my, mz, 0.3).length > 0, 'queryProps on the trunk axis → contact')
    ok(sys.queryProps(mx + 9999, my, mz, 0.3).length === 0, 'queryProps far away → nothing')
  }
  sys.dispose()
}

console.log('7. riverbed medium stones (FEAT-25 rework)')
{
  // Fake flat terrain + a stream channel strip at x ∈ (10, 22) with banks 4 m each side —
  // clear of the fake road at |x| < 9 so the road keep-out doesn't mask the channel.
  const inCh = (x) => x > 10 && x < 22
  const samplers = {
    heightAt: (x, z) => 30,
    normalAt: () => ({ x: 0, y: 1, z: 0 }),
    roadBlocked: (x, z) => Math.abs(x) < 9,
    streamAt: (x, z) => inCh(x) ? { inChannel: true, inBank: false }
      : (x > 6 && x < 26 ? { inChannel: false, inBank: true } : null),
  }
  // chunk (0,0) spans world [0,64] so the fake channel strip actually lies inside it
  const base = { ...FLORA_PARAMS, scatter: { ...FLORA_PARAMS.scatter, streamMedRockBoost: 0 } }
  const A = scatterChunk(0, 0, 909, samplers, base)
  const B = scatterChunk(0, 0, 909, samplers, FLORA_PARAMS)   // default boost (10)
  const bedStones = B.filter(p => p.cat === 'rock' && inCh(p.x))
  ok(A.filter(p => p.cat === 'rock' && inCh(p.x)).length === 0,
    'boost 0 → no medium rocks in the channel (ambient exclusion holds)')
  ok(bedStones.length >= 12, `default boost fills the bed with medium stones (${bedStones.length})`)
  // Additive/separate-rng discipline: stripping the bed stones from B reproduces A exactly.
  const Bstripped = B.filter(p => !(p.cat === 'rock' && inCh(p.x)))
  let sameB = Bstripped.length === A.length
  for (let i = 0; sameB && i < A.length; i++) {
    const u = A[i], w = Bstripped[i]
    if (u.cat !== w.cat || u.variant !== w.variant || u.x !== w.x || u.z !== w.z || u.y !== w.y) sameB = false
  }
  ok(sameB, 'bed-stone pass is purely additive (pre-existing placements byte-identical)')
  const B2 = scatterChunk(0, 0, 909, samplers, FLORA_PARAMS)
  ok(B2.length === B.length && B2.every((p, i) => p.x === B[i].x && p.z === B[i].z && p.cat === B[i].cat),
    'bed-stone scatter deterministic across runs')
}

console.log('8. BUG-71 road-intrusion sweep is a fixed point of the scatter (no release → re-scatter churn)')
{
  // A road along x = 0 through every chunk, with the FULL sampler set (FEAT-85 cover + the zone
  // rocks that stand medRock on the shoulder). Whatever the scatter places near the road on
  // purpose, the sweep must ignore — one condemned chunk here means the live game releases and
  // re-scatters that chunk on every sweep forever (seen 2026-09-24: props popping in and out).
  const scene = new THREE.Scene()
  const roadClear = (x, z, keepOut) => Math.abs(x) >= keepOut
  const samplers = {
    heightAt: () => 20, normalAt: () => ({ x: 0, y: 0.995, z: 0 }),
    roadBlocked: (x) => Math.abs(x) < 9, roadClear, roadDist: (x) => Math.abs(x),
    roadWalk: (cx, cz, step) => {
      const samples = []
      for (let z = cz * 64; z < (cz + 1) * 64; z += step) samples.push({ x: 0, z, tx: 0, tz: 1, arcS: z + 5000, bore: false })
      return [{ runKey: 'run-X', samples }]
    },
    groundAt: (x) => (Math.abs(x) < 30 ? { green: 1, rock: 0 } : { green: 0, rock: 0.6 }),
    padBlocked: () => false,
  }
  const sys = new PropSystem({ scene, worldSeed: 31, samplers })
  sys.update(0, 0, 1)
  sys.drainScatter()
  const cats = new Set(); for (const c of sys._chunks.values()) for (const p of c.places) cats.add(p.key.slice(0, p.key.indexOf('#')))
  ok(cats.has('medRock') && cats.has('grass'), `fixture stands the shoulder litter + cover (${[...cats].sort().join(' ')})`)
  const before = sys.liveCount()
  const doomed = sys.invalidateRoadIntrusions(roadClear, 9, 100)
  sys.drainScatter()
  ok(doomed === 0, `sweep condemns no chunk of a fresh scatter (${doomed} doomed)`)
  ok(sys.liveCount() === before, `live count unchanged across the sweep (${before} → ${sys.liveCount()})`)
  sys.dispose()
}

console.log('8b. an owed pass (one visit per live chunk, 2 per call) clears EVERY intruded chunk')
{
  // The cursor bug: releasing a doomed chunk slid the keys after it down one index while the cursor
  // advanced the full step, so each drop skipped its neighbor and one ring of visits left those
  // chunks' props on the road for good (free-roam reseed 6 → 3015284719: 152 props left in the road).
  // The road runs along a chunk ROW so the doomed chunks are neighbors in key order (the case that
  // skips). A road appears through every chunk column at once AFTER the scatter, the sweep runs on the main
  // thread's budget, and the re-scatter must see the new road — so the samplers read a mutable flag.
  const scene = new THREE.Scene()
  let roadOn = false
  const roadClear = (x, z, keepOut) => !roadOn || Math.abs(z - 32) >= keepOut
  const samplers = {
    heightAt: () => 20, normalAt: () => ({ x: 0, y: 0.995, z: 0 }),
    roadBlocked: (x, z) => !roadClear(x, z, 9), roadClear, roadDist: (x, z) => roadOn ? Math.abs(z - 32) : Infinity,
    groundAt: () => ({ green: 0, rock: 0 }), padBlocked: () => false,
  }
  const sys = new PropSystem({ scene, worldSeed: 5, samplers })
  sys.update(0, 0, 2)
  sys.drainScatter()
  roadOn = true
  const intruded = () => { let k = 0; for (const c of sys._chunks.values()) for (const p of c.places)
    if (!/^(smallRock|medRock|grass|rye|sage)#/.test(p.key) && !roadClear(p.x, p.z, 9)) k++; return k }
  const pre = intruded()
  // Like the frame loop: each call is followed by update(), which re-queues a released chunk at the
  // END of the key order — so the ring never shrinks and the visits cannot wrap round to a skip.
  for (let owed = sys.liveChunkCount(); owed > 0; owed -= 2) {
    sys.invalidateRoadIntrusions(roadClear, 9, 2)
    sys.update(0, 0, 2); sys.drainScatter()
  }
  ok(pre > 0, `fixture puts props in the road once it appears (${pre})`)
  ok(intruded() === 0, `one owed pass leaves no prop in the road (${intruded()} left)`)
  sys.dispose()
}

console.log('8c. BUG-322: a seat\'s pass (near) clears the road round the seat now, and only there')
{
  // A reseed scatters round the old truck before the new network arrives, so the chunk under the new spawn holds rocks
  // on its road and the seat slid 3.5 m off them (seed 2196035950 from 6). main.js _clearLanding passes near = the
  // ground the landing reads; the frame loop's owed pass still covers the rest.
  const scene = new THREE.Scene()
  let roadOn = false
  const roadClear = (x, z, keepOut) => !roadOn || Math.abs(z - 32) >= keepOut
  const samplers = {
    heightAt: () => 20, normalAt: () => ({ x: 0, y: 0.995, z: 0 }),
    roadBlocked: (x, z) => !roadClear(x, z, 9), roadClear, roadDist: (x, z) => roadOn ? Math.abs(z - 32) : Infinity,
    groundAt: () => ({ green: 0, rock: 0 }), padBlocked: () => false,
  }
  const sys = new PropSystem({ scene, worldSeed: 5, samplers })
  sys.update(0, 0, 2)
  sys.drainScatter()
  roadOn = true
  const intruded = (inside) => { let k = 0; for (const c of sys._chunks.values()) for (const p of c.places)
    if (!/^(smallRock|medRock|grass|rye|sage)#/.test(p.key) && !roadClear(p.x, p.z, 9) && inside(p)) k++; return k }
  const near = { x: 32, z: 32, r: 40 }, within = p => Math.hypot(p.x - near.x, p.z - near.z) < near.r
  const preIn = intruded(within), preOut = intruded(p => !within(p))
  sys.invalidateRoadIntrusions(roadClear, 9, Infinity, near)
  ok(preIn > 0 && preOut > 0, `fixture: props in the road near the seat (${preIn}) and away from it (${preOut})`)
  ok(intruded(within) === 0, `the seat's pass leaves no prop in the road within ${near.r} m (${intruded(within)} left)`)
  ok(intruded(p => !within(p)) > 0, 'and leaves the far chunks to the owed pass (it examined only the seat\'s)')
  sys.dispose()
}

console.log('9. litter deferral: scatter without litter + litter alone == the inline scatter')
{
  // The bbonly ring scatters { litter: false } and runs scatterLitterGen on promotion; the two
  // halves must reproduce the inline scatter exactly (same records, same order per pass).
  const roadClear = (x, z, keepOut) => Math.abs(x - 40) >= keepOut
  const samplers = {
    heightAt: (x, z) => 20 + 3 * Math.sin(x * 0.05) * Math.cos(z * 0.04), normalAt: () => ({ x: 0, y: 0.99, z: 0 }),
    roadBlocked: (x) => Math.abs(x - 40) < 9, roadClear, roadDist: (x) => Math.abs(x - 40),
    roadWalk: (cx, cz, step) => { const samples = []; for (let z = cz * 64; z < (cz + 1) * 64; z += step) samples.push({ x: 40, z, tx: 0, tz: 1, arcS: z + 900, bore: false }); return [{ runKey: 'r', samples }] },
    groundAt: (x, z) => (x < 100 ? { green: 1, rock: 0 } : { green: 0.2, rock: 0.5 }),
    padBlocked: () => false,
  }
  const drain = (g) => { let r; do { r = g.next() } while (!r.done); return r.value }
  const inline = scatterChunk(1, 2, 77, samplers)
  const base = drain(scatterChunkGen(1, 2, 77, samplers, undefined, { litter: false }))
  const litter = drain(scatterLitterGen(1, 2, 77, samplers))
  const key = (p) => `${p.cat}#${p.variant}@${p.x.toFixed(4)},${p.z.toFixed(4)},${p.y.toFixed(4)}/${p.scale.toFixed(4)}/${p.rotY.toFixed(4)}`
  const A = inline.map(key), B = base.concat(litter).map(key)
  ok(litter.length > 50 && base.length > 20, `fixture yields base ${base.length} + litter ${litter.length} placements`)
  ok(A.length === B.length && A.every((k, i) => k === B[i]), `deferred litter reproduces the inline scatter (${A.length} records)`)
}

console.log('10. POI dressing: per pad, additive, off the pad, whole across the chunk seam')
{
  // A POI pad astride the seam between chunks (0,0) and (1,0), its road at z = 12 on the near side.
  const q = { x: 64, z: 26, tx: 1, tz: 0, nx: 0, nz: 1, halfLen: 8, halfWid: 4.5, cornerR: 1.5 }
  const road = (z) => Math.abs(z - 12), pad = (x, z, k) => padSd(q, x - q.x, z - q.z) <= k
  const samplers = (poi, slope = 0.35) => ({
    heightAt: () => 20, normalAt: () => ({ x: 0, y: 1 - slope, z: 0 }),   // 0.35: a cut, where the plain cover stands nothing
    groundClassify: (sl) => ({ green: sl < 0.16 ? 1 : 0, rock: 0 }),
    roadBlocked: (x, z) => road(z) < 9 || pad(x, z, 9), roadClear: (x, z, k) => road(z) >= k && !pad(x, z, k), roadDist: (x, z) => road(z),
    groundAt: () => ({ green: slope < 0.16 ? 1 : 0, rock: 0, slope }), padBlocked: pad, ...(poi ? { poiPads: () => [q] } : {}),
  })
  const id = (p) => `${p.cat}@${p.x},${p.z},${p.scale}`
  const run = (s) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([cx, cz]) => scatterChunk(cx, cz, 77, s))
  const bare = run(samplers(false)), full = run(samplers(true)), had = new Set(bare.flat().map(id))
  const add = full.map(c => c.filter(p => !had.has(id(p)))), all = add.flat(), n = (re) => all.filter(p => re.test(p.cat)).length
  ok(full.flat().length === bare.flat().length + all.length, `purely additive: ${all.length} placements, every other one unchanged`)
  ok(n(/aspen|pine/) >= 5 && n(/bush/) >= 3 && n(/grass|rye|sage/) >= 80, `a backdrop of ${n(/aspen|pine/)} trees, ${n(/bush/)} bushes, ${n(/grass|rye|sage/)} clumps on the cut`)
  ok(add.every((c, i) => c.every(p => Math.floor(p.x / 64) === i % 2 && Math.floor(p.z / 64) === i >> 1)) && add[0].length > 0 && add[1].length > 0, 'both sides of the seam, each chunk only its own')
  ok(all.every(p => padSd(q, p.x - q.x, p.z - q.z) >= (/grass|rye|sage/.test(p.cat) ? 2 : 9) && road(p.z) >= 9), 'nothing on the pad or its rim, no solid within 9 m of it, nothing within 9 m of the road')
  ok(run(samplers(true, 0.05)).flat().map(id).join() === run(samplers(false, 0.05)).flat().map(id).join(), 'a pad on ground the plain scatter covers is left alone')
}

console.log('11. aspens: the scars cost no triangles')
{
  const A = FLORA_PARAMS.aspen, base = 20 * 4 ** A.canopy.subdiv
  const over = [1, 42, 777].flatMap(s => buildPalette(s).variants.aspen).filter(v => {
    const tris = v.geo.attributes.position.count / 3 - base, seg = (tris - 6) / 12
    return !Number.isInteger(seg) || seg > A.trunk.segCount[1]
  })
  ok(over.length === 0, `every trunk with its scars is 12 n + 6 triangles, the old six-sided one's count (${over.length} off)`)
}

console.log(fails === 0 ? '\nPROPS GATE: PASS' : `\nPROPS GATE: FAIL (${fails})`)
process.exit(fails === 0 ? 0 : 1)
