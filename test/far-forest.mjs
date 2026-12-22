// test/far-forest.mjs — PERF-59 option F (DEC-732) gate: the far forest (terrain-far.js farTreesOfChunk, the terrain
// Worker's 'farTrees' message, PropSystem's far-forest bookkeeping).
//
// Part 1, the records, on three pinned random seeds (never the test seed 6):
//   identity  every far tree is the near scatter's tree (scatterChunk on the same raw ground): same count, x, z, scale,
//             tint, species and variant, bit-exact — the near samplers off any road/water ARE these (normalAt checked
//             against TerrainSystem.analyticNormal);
//   base      y is the far ring's own drawn triangle under the trunk (buildFarRing's mesh), less groundSink;
//   blobs     its rocks, bushes, boulders and zone rocks are the near scatter's too (x, z, scale, tint, yaw, variant), seated
//             on the same drawn land by the near record's own height above ground;
//   axis      the trunk axis is the instance matrix's +Y column as prop-system _buildPlaces composes it (THREE);
//   shell     the far ring's canopy attribute: rise = forest share × (CANOPY_H ± CANOPY_JIT), bare land never lifts.
// Part 2, Worker parity: src/terrain-worker.js itself (stub `self`) answers 'farTrees' with the same records.
// Part 3, PropSystem (fake billboard pools, synchronous source) on a 640 m drive: a chunk's far trees never draw while
//   the near system holds it; every wanted chunk is drawn by one or the other in EVERY frame (the hand-off has no gap);
//   past FAR_THIN_R ± hysteresis a chunk keeps its even trees at ×1.2, inside it all at ×1; road keep-out applied;
//   the zone rocks alone stand over a near chunk that has not got its litter, on the near ground, and leave when it lands;
//   no far rock or bush is under the size floor, and none stands past the blob band; pool slots add up.
import * as THREE from 'three'
import { height, makeTerrainNoise, CHUNK_SIZE as C } from '../src/terrain-height.js'
import { buildFarRing, farLook, farSpacing, farTreesOfChunk, FAR_TREE_STRIDE as ST, FAR_CATS, CANOPY_H, CANOPY_JIT } from '../src/terrain-far.js'
import { scatterChunk, scatterLitterGen } from '../src/props/prop-scatter.js'
import { buildPalette, blobRadii } from '../src/props/prop-palette.js'
import { FLORA_PARAMS } from '../data/flora.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'

let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; if (fails < 30) console.log('  FAIL ' + msg) } }
const SEEDS = [2654449719, 1172941705, 3913390307]
const f32 = Math.fround
const sink = FLORA_PARAMS.scatter.groundSink

console.log('Part 1: the records')
globalThis.Worker = class { constructor () { this.onmessage = null } postMessage () {} }
const { TerrainSystem } = await import('../src/terrain.js')
let nTrees = 0, nBlobs = 0, nZone = 0, maxBase = 0
for (const seed of SEEDS) {
  const n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
  const ts = new TerrainSystem({ add () {}, remove () {} }, P, seed)   // no road, no water carve: analytic == raw
  const normalAt = (x, z) => ts.analyticNormal(x, z)
  const blobRadius = blobRadii(buildPalette(seed, FLORA_PARAMS).variants)
  const samplers = { heightAt: (x, z) => ts.analyticHeight(x, z), normalAt, roadBlocked: () => false, blobRadius }
  const ground = { groundAt: (x, z) => ts.groundAt(x, z), groundClassify: (a, b) => ts.groundClassify(a, b) }
  const noCover = { ...FLORA_PARAMS, scatter: { ...FLORA_PARAMS.scatter, cover: null } }
  const litterOf = (cx, cz) => { const g = scatterLitterGen(cx, cz, seed, { ...samplers, ...ground }, noCover); let r; do { r = g.next() } while (!r.done); return r.value }
  // A Normal far ring around (0, 0); the trees of chunks just outside its hole, read against its mesh.
  const k = 3, s = farSpacing(k)
  const ring = buildFarRing(h, { hx: 0, hz: 0, k, E: 600, s, seed, look: farLook(P) })
  // The canopy shell's per-vertex [rise, share]: rise = share × (CANOPY_H ± CANOPY_JIT), so bare land never lifts; some forest rises.
  { const nv = ring.pos.length / 3
    check(ring.can.length === nv * 2, `seed ${seed}: canopy attribute ${ring.can.length} for ${nv} vertices`)
    let bad = 0, risen = 0
    for (let v = 0; v < nv; v++) { const r = ring.can[2 * v], f = ring.can[2 * v + 1]
      if (!(f >= 0 && f <= 1) || r < f * (CANOPY_H - CANOPY_JIT) - 1e-4 || r > f * (CANOPY_H + CANOPY_JIT) + 1e-4) bad++
      if (r > 1) risen++ }
    check(bad === 0, `seed ${seed}: ${bad} canopy vertices off share × (${CANOPY_H} ± ${CANOPY_JIT})`)
    check(risen > nv * 0.02, `seed ${seed}: only ${risen} of ${nv} far vertices carry canopy`)
    if (seed === SEEDS[0]) console.log(`  canopy shell: ${(100 * risen / nv).toFixed(0)} % of far-ring vertices rise`) }
  const tri = new Map()   // cell "i,j" (world / s) → its two triangles' vertex indices
  for (let t = 0; t < ring.idx.length; t += 3) {
    const v = [ring.idx[t], ring.idx[t + 1], ring.idx[t + 2]]
    if (v.some(q => ring.pos[q * 3 + 1] !== f32(h(ring.ox + ring.pos[q * 3], ring.oz + ring.pos[q * 3 + 2])))) continue   // skirt
    const cxm = (ring.pos[v[0] * 3] + ring.pos[v[1] * 3] + ring.pos[v[2] * 3]) / 3 + ring.ox
    const czm = (ring.pos[v[0] * 3 + 2] + ring.pos[v[1] * 3 + 2] + ring.pos[v[2] * 3 + 2]) / 3 + ring.oz
    const key = Math.floor(cxm / s) + ',' + Math.floor(czm / s)
    if (!tri.has(key)) tri.set(key, [])
    tri.get(key).push(v)
  }
  const meshY = (x, z) => {   // barycentric on the drawn triangle containing (x, z)
    for (const v of tri.get(Math.floor(x / s) + ',' + Math.floor(z / s)) ?? []) {
      const p = v.map(q => [ring.pos[q * 3] + ring.ox, ring.pos[q * 3 + 1], ring.pos[q * 3 + 2] + ring.oz])
      const d = (p[1][2] - p[2][2]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][2] - p[2][2])
      const a = ((p[1][2] - p[2][2]) * (x - p[2][0]) + (p[2][0] - p[1][0]) * (z - p[2][2])) / d
      const b = ((p[2][2] - p[0][2]) * (x - p[2][0]) + (p[0][0] - p[2][0]) * (z - p[2][2])) / d
      if (a < -1e-6 || b < -1e-6 || a + b > 1 + 1e-6) continue
      return a * p[0][1] + b * p[1][1] + (1 - a - b) * p[2][1]
    }
    return null
  }
  for (const [cx, cz] of [[4, 0], [-4, 2], [1, -5], [5, 5], [-6, -3], [0, 4]]) {
    const far = farTreesOfChunk(h, cx, cz, seed, s, { ...FLORA_PARAMS, blobRadius, groundLook: farLook(P) })
    const base = scatterChunk(cx, cz, seed, samplers, FLORA_PARAMS), isTree = p => p.cat === 'aspen' || p.cat === 'pine'
    const near = base.filter(isTree), zone = litterOf(cx, cz)
    const blobs = base.concat(zone).filter(p => !isTree(p) && FAR_CATS.includes(p.cat))
    const tag = `seed ${seed} chunk ${cx},${cz}`
    check(far.length / ST === near.length + blobs.length, `${tag}: ${far.length / ST} far records vs ${near.length} near trees + ${blobs.length} rocks and bushes`)
    blobs.forEach((b, i) => {
      const o = (near.length + i) * ST, kind = far[o + 8]
      nBlobs++; if (kind >= 128) nZone++
      check(far[o] === f32(b.x) && far[o + 2] === f32(b.z) && far[o + 3] === f32(b.scale) && far[o + 4] === f32(b.y - b.gy) && far[o + 5] === f32(b.tint[0])
        && far[o + 7] === f32(b.tint[2]) && far[o + 9] === f32(b.rotY) && FAR_CATS[(kind & 127) >> 4] === b.cat && (kind & 15) === b.variant
        && (kind >= 128) === zone.includes(b), `${tag} ${b.cat} ${i}: not the near one`)
      const inHole = b.x > -k * C && b.x < (k + 1) * C && b.z > -k * C && b.z < (k + 1) * C
      if (!inHole) check(Math.abs(far[o + 1] - meshY(b.x, b.z)) < 1e-3, `${tag} ${b.cat} ${i}: base off the drawn far land`)
    })
    near.forEach((t, i) => {
      const o = i * ST
      nTrees++
      check(far[o] === f32(t.x) && far[o + 2] === f32(t.z) && far[o + 3] === f32(t.scale) && far[o + 4] === f32(t.tint[0])
        && far[o + 8] === (t.cat === 'pine' ? 16 : 0) + t.variant, `${tag} tree ${i}: not the near tree`)
      // A cluster spills up to its radius past its chunk, so a few trees stand inside the hole (on near land): skip those.
      const inHole = t.x > -k * C && t.x < (k + 1) * C && t.z > -k * C && t.z < (k + 1) * C
      const my = inHole ? undefined : meshY(t.x, t.z)
      if (my === undefined) { /* inside the hole */ } else if (my !== null) {
        const e = Math.abs(far[o + 1] + sink - my)
        maxBase = Math.max(maxBase, e)
        check(e < 1e-3, `${tag} tree ${i}: base ${(far[o + 1] + sink).toFixed(3)} off the drawn far land ${my.toFixed(3)}`)
      } else check(false, `${tag} tree ${i}: no far-ring triangle under it`)
      // The near instance matrix: yaw rotY after a lean of tilt about (cos tiltAz, 0, sin tiltAz).
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t.rotY, 0))
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(t.tiltAz), 0, Math.sin(t.tiltAz)), t.tilt))
      const m = new THREE.Matrix4().compose(new THREE.Vector3(), q, new THREE.Vector3(t.scale, t.scale, t.scale)).elements
      const al = Math.hypot(m[4], m[5], m[6])
      check(Math.abs(far[o + 5] - m[4] / al) < 1e-6 && Math.abs(far[o + 6] - m[5] / al) < 1e-6 && Math.abs(far[o + 7] - m[6] / al) < 1e-6,
        `${tag} tree ${i}: trunk axis off the instance matrix`)
    })
  }
}
check(nZone > 50, `only ${nZone} zone rocks`)
console.log(`  ${nTrees} trees, ${nBlobs} rocks and bushes (${nZone} of them zone rocks): identical to the near scatter; base on the drawn far land (max ${maxBase.toExponential(1)} m)`)

console.log('Part 2: Worker parity')
{
  const out = []
  globalThis.self = { postMessage: (m) => out.push(m) }
  await import('../src/terrain-worker.js')
  const seed = SEEDS[1], n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
  self.onmessage({ data: { type: 'init', worldSeed: seed, params: P } })
  const list = [7, -2, -3, 9, 12, 12]
  self.onmessage({ data: { type: 'farTrees', seq: 5, chunks: new Int32Array(list), params: structuredClone(FLORA_PARAMS), s: 16 } })
  const r = out.pop()
  check(r && r.type === 'farTrees' && r.seq === 5, 'no farTrees reply')
  for (let c = 0; c < 3; c++) {
    const a = farTreesOfChunk(h, list[2 * c], list[2 * c + 1], seed, 16, FLORA_PARAMS), b = r.data.subarray(r.offs[c], r.offs[c + 1])
    check(a.length === b.length && a.every((v, i) => v === b[i]), `Worker records for chunk ${list[2 * c]},${list[2 * c + 1]} differ`)
  }
  console.log(`  ${r.data.length / ST} trees over 3 chunks: Worker == main thread`)
}

console.log('Part 3: PropSystem hand-off, thinning, keep-out')
{
  const { PropSystem } = await import('../src/props/prop-system.js')
  const seed = SEEDS[2], n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
  const normalAt = (x, z) => {
    const nx = -(h(x + 0.5, z) - h(x - 0.5, z)), nz = -(h(x, z + 0.5) - h(x, z - 0.5)), l = Math.hypot(nx, 1, nz)
    return { x: nx / l, y: 1 / l, z: nz / l }
  }
  const road = (x, z) => Math.abs(z - 100) < 9   // a straight road along z = 100
  const sys = new PropSystem({ scene: new THREE.Scene(), worldSeed: seed, samplers: { heightAt: h, normalAt, roadBlocked: road, groundLook: () => farLook(P) } })
  // Fake billboard pools in place of setImpostors (which needs a renderer): the slot bookkeeping is all that runs.
  const attr = (n) => ({ array: new Float32Array(n), addUpdateRange () {}, needsUpdate: false })
  sys._impMeshes = new Map()
  for (const cat of ['aspen', 'pine', 'rock', 'bush']) for (let v = 0; v < FLORA_PARAMS[cat].variants; v++) {
    const cap = 4000, free = []
    for (let i = cap - 1; i >= 0; i--) free.push(i)
    sys._impMeshes.set(`${cat}#${v}`, { mesh: { geometry: { instanceCount: 0 } }, aPos: attr(cap * 3), aSize: attr(cap), aTint: attr(cap * 3),
      aAxis: attr(cap * 3), size: cat === 'rock' || cat === 'bush' ? 2.2 : 10, free, occ: new Uint8Array(cap), top: 0, cap, dirtyLo: Infinity, dirtyHi: -1 })
  }
  sys.setLodRing(0)
  const reach = 420, s = 8
  sys.setFarForest((chunks, params, cb) => {
    const parts = [], offs = new Int32Array(chunks.length / 2 + 1)
    for (let c = 0; c < chunks.length / 2; c++) { parts.push(farTreesOfChunk(h, chunks[2 * c], chunks[2 * c + 1], seed, s, params)); offs[c + 1] = offs[c] + parts[c].length }
    const data = new Float32Array(offs.at(-1)); parts.forEach((a, c) => data.set(a, offs[c]))
    cb(chunks, offs, data)
  }, reach)
  const RING = 1, bbRING = 2   // ring 2 is billboard-only: near chunks without litter
  let frames = 0, gapFrames = 0, doubles = 0, thinBad = 0, blobBad = 0, maxZone = 0, roadTrees = 0, slotBad = 0, maxShown = 0
  const audit = (wx, wz, settled) => {
    const F = sys._far, ccx = Math.floor(wx / C), ccz = Math.floor(wz / C)
    let gaps = 0, zoneShown = 0
    for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
      const ck = (ccx + dx) + ',' + (ccz + dz), fc = F.chunks.get(ck), shown = !!fc?.owned.length
      if (Math.max(Math.abs(dx), Math.abs(dz)) < RING || Math.hypot(dx, dz) * C > reach + C * Math.SQRT1_2) continue
      const nc = sys._chunks.get(ck)
      if (shown && nc && (nc.litter || fc.owned.some((q, i) => !(i & 1) && /aspen|pine|boulder/.test(q ?? '')))) doubles++
      if (!shown && !sys._chunks.has(ck) && !F.pending.has(ck)) gaps++
    }
    if (gaps) gapFrames++
    let farSlots = 0, far3d = 0
    for (const fc of F.chunks.values()) {
      if (!fc.owned.length) continue
      const d = Math.hypot((fc.cx + 0.5) * C - wx, (fc.cz + 0.5) * C - wz)
      if (settled && (d > 316 && !fc.thin || d < 284 && fc.thin)) thinBad++
      for (let i = 0; i < fc.owned.length; i += 2) {
        if (fc.owned[i] === null) continue
        farSlots++
        const irec = sys._impMeshes.get(fc.owned[i]), slot = fc.owned[i + 1]
        if (!irec) { farSlots--; far3d++; continue }   // a boulder: a 3D slot
        if (/rock|bush/.test(fc.owned[i])) {
          const bx = irec.aPos.array[slot * 3], bz = irec.aPos.array[slot * 3 + 2]
          const q = fc.trees.find(q => q.key === fc.owned[i] && f32(q.x) === bx && f32(q.z) === bz), nc = sys._chunks.get(fc.cx + ',' + fc.cz)
          if (!q || (nc && !q.zone) || irec.aSize.array[slot] < 2 || Math.abs(irec.aPos.array[slot * 3 + 1] - (nc ? h(q.x, q.z) : q.y) - q.seat) > 1e-3
            || Math.abs(bz - 100) < 9 || (settled && d > sys._blobEdge.value.y + C * Math.SQRT1_2 + 16)) blobBad++
          if (nc) zoneShown++
          continue
        }
        if (road(irec.aPos.array[slot * 3], irec.aPos.array[slot * 3 + 2])) roadTrees++
        const size = irec.aSize.array[slot], t = fc.trees.find(q => q.key === fc.owned[i] && q.x === irec.aPos.array[slot * 3])
        if (!t || (fc.thin ? t.odd || Math.abs(size - 10 * t.scale * 1.2) > 1e-3 : Math.abs(size - 10 * t.scale) > 1e-3)) thinBad++
      }
    }
    maxShown = Math.max(maxShown, farSlots); maxZone = Math.max(maxZone, zoneShown)
    let nearSlots = 0, occ = 0, near3d = 0, occ3d = 0
    for (const ch of sys._chunks.values()) for (const o of ch.owned) o.imp ? nearSlots++ : near3d++
    for (const rec of sys._meshes.values()) occ3d += rec.used
    for (const irec of sys._impMeshes.values()) for (let i = 0; i < irec.cap; i++) occ += irec.occ[i]
    if (occ !== nearSlots + farSlots || occ3d !== near3d + far3d) slotBad++
  }
  for (let x = 0; x <= 640; x += 16) {
    sys.update(x, 30, RING, null, null, bbRING); frames++
    audit(x, 30, false)
    sys.drainScatter()
    for (let i = 0; i < 80 && (sys._far.inbox.length || sys._far.pending.size); i++) { sys.update(x, 30, RING, null, null, bbRING); frames++; audit(x, 30, false) }
    sys.update(x, 30, RING, null, null, bbRING); frames++
    audit(x, 30, true)
  }
  check(doubles === 0, `${doubles} chunk-frames drew both near and far trees`)
  check(gapFrames === 0, `${gapFrames} frames had a wanted chunk drawn by neither (a hand-off gap)`)
  check(thinBad === 0, `${thinBad} thinning errors`)
  check(blobBad === 0, `${blobBad} far rocks or bushes off their record, under the size floor, on the road or past their band`)
  check(maxZone > 50, `only ${maxZone} zone rocks stood over the billboard-only ring`)
  check(roadTrees === 0, `${roadTrees} far trees on the road`)
  check(slotBad === 0, `${slotBad} frames where billboard slots did not add up`)
  check(maxShown > 500, `only ${maxShown} far trees drawn`)
  console.log(`  ${frames} frames, up to ${maxShown} far billboards drawn (${maxZone} zone rocks over near chunks); ${sys.farForestStats().chunks} far chunks held at the end`)
}

console.log(fails ? `FAIL: ${fails} checks failed` : 'PASS: far forest — near-identical records, Worker parity, gap-free hand-off, thinning, keep-out')
process.exit(fails ? 1 : 0)
