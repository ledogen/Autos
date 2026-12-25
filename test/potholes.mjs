// GATE (FEAT-423 slice 4, DEC-846): potholes, stamped into the finished asphalt at discrete spots.
//   1. the field: the same holes from a fresh network and from an adopted copy, other holes on another seed; none on new asphalt,
//      sparse on aged, frequent on old; none on gravel or dirt, a pad or its mouth, a bore, a stream's culvert, a tutorial drive;
//   2. MESH == PHYSICS: every vertex put in a hole stands at the height the tires read there; the ribbon's own vertices are the
//      unstamped ribbon's, bit for bit; no crack (the same open edges), no fold (every new triangle faces up), the dirt stays under;
//   3. the real truck over each kind at 30, 60 and 90 km/h: a table; the wide kind never reaches the rim, and the deep one stays
//      under the pinch that pops a sound tire at 60 km/h.
//   node test/potholes.mjs [--seed=N]
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RoadMeshSystem } from '../src/road-mesh.js'
import { TerrainSystem, CHUNK_SIZE, GRID_SAMPLES } from '../src/terrain.js'
import { holesBetween, holeDepth } from '../src/road-potholes.js'
import { roadQuality } from '../src/road-quality.js'
import { stepPhysics } from '../src/physics.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { makeVehicleState } from '../src/vehicle-state.js'
import { makeQueryContacts } from '../src/world-contacts.js'
import { DamageModel, DAMAGE_PARAMS } from '../src/damage.js'
import { RUNNING } from '../src/ignition.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { asphaltOf, HOLE_KINDS } from '../data/road-surface.js'
import { TUTORIAL } from '../data/tutorial.js'
import { parseWorldSeed } from '../src/seed.js'
import { wirePondNoGo } from './lib/pond-no-go.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { makeEngineCtx } from './lib/engine-ctx.mjs'
import { check, done } from './lib/check.mjs'

const SEED = process.argv.find(a => a.startsWith('--seed='))?.slice(7) ?? '2468999461'
const P = RANGER_PARAMS, R = 1400

// ── 1. the field ──────────────────────────────────────────────────────────────────────────────
function world (s) {
  const seed = parseWorldSeed(s), road = new RoadSystem(seed, P), water = wirePondNoGo(road, seed, P)
  road.setRadius(R); road.update(new THREE.Vector3(0, 0, 0)); road._detectNodeJunctions()
  return { seed, road, water }
}
const runEnd = (e) => e.polyCum.at(-1) - (e.arcOrigin ?? 0)
const fieldOf = (road) => { const out = []; for (const [k, e] of road._network) for (const h of holesBetween(road, k, -(e.arcOrigin ?? 0), runEnd(e))) out.push([k, h]); return out }
const { seed, road, water } = world(SEED), field = fieldOf(road)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
check(`seed ${SEED}: a fresh network has the same ${field.length} holes`, field.length > 30 && same(field, fieldOf(world(SEED).road)))
const copy = new RoadSystem(seed, P)
copy.streamAt = road.streamAt
copy.setRadius(R); copy.adoptNetwork(structuredClone(road.exportNetwork()))
check('an adopted copy (the network Worker\'s export) has them too', same(field, fieldOf(copy)))
const other = fieldOf(world(SEED === '918273645' ? '77' : '918273645').road)
check(`another seed has its own (${other.length})`, other.length > 0 && !same(field, other))

const tiers = { new: [0, 0], aged: [0, 0], old: [0, 0] }   // [m of road, holes]
for (const [k, e] of road._network) for (let s = 1; s < runEnd(e); s += 2) tiers[asphaltOf(roadQuality(s, k, seed)).id][0] += 2
for (const [k, h] of field) tiers[asphaltOf(roadQuality(h.s, k, seed)).id][1]++
const per = (t) => t[1] / t[0] * 1000
console.table(Object.fromEntries(Object.entries(tiers).map(([k, t]) => [k, { 'road km': +(t[0] / 1000).toFixed(1), holes: t[1], 'holes / km': +per(t).toFixed(1) }])))
check('none on new asphalt, sparse on aged, frequent on old', tiers.new[1] === 0 && tiers.aged[1] > 0 && per(tiers.old) > 4 * per(tiers.aged) && per(tiers.old) > 15)
const kinds = field.reduce((m, [, h]) => (m[h.kind]++, m), { chipped: 0, sunk: 0 })
check(`both kinds are there (${kinds.chipped} chipped, ${kinds.sunk} sunk)`, kinds.sunk > 5 && kinds.chipped > kinds.sunk)

let onPad = 0, inBore = 0, onStream = 0
for (const [k, h] of field) {
  for (let a = 0; a < 6.28; a += 0.785) if (road._junctionPadCarve(h.x + h.reach * Math.cos(a), h.z + h.reach * Math.sin(a), 0, -Infinity)?.padTopY != null) { onPad++; break }
  for (const j of road._junctionCarveArcs.get(k) ?? []) if (Math.abs(h.s - j.arc) < (j.mouth ?? j.cutback ?? road.junctionCutbackDist()) + h.reach + 2) onPad++
  if (road.tunnelSpanAt(k, h.s, -2)) inBore++
  if (water.streamChannelAt(h.x, h.z).stream) onStream++
}
check('none on a junction pad or its mouth', onPad === 0, `${onPad}`)
check('none in a bore or over a stream', inBore + onStream === 0, `${inBore} ${onStream}`)
const [k0] = field[0]
copy.setSurfaces([{ key: k0, surface: 'gravel' }])
check('none on a gravel road', fieldOf(copy).every(([k]) => k !== k0))
{ // the tutorial's drives: ask every cell of a long road under each drive's key, and under as many keys that are no drive's
  const e = [...road._network.values()].sort((a, b) => b.polyCum.at(-1) - a.polyCum.at(-1))[0], fake = Object.create(road)
  const count = (key) => {
    Object.assign(fake, { _worldSeed: parseWorldSeed(TUTORIAL.seed), _network: new Map([[key, { ...e, tunnelSpans: null, surface: undefined, _holes: null, _holesRev: -1 }]]),
      _runProfileCache: new Map(), _junctionCarveArcs: new Map(), _detectNodeJunctions () {}, _resolveRoadSurface: () => ({ runKey: key }), _junctionPadCarve: () => null, streamAt: null })
    return holesBetween(fake, key, 0, runEnd(e)).length
  }
  const sum = (keys) => keys.reduce((n, k) => n + count(k), 0), pairs = TUTORIAL.paved.map(p => p.split('|'))
  const on = sum(pairs.map(([a, b]) => `e:${b}:${a}`)), off = sum(pairs.map(([a, b]) => `e:${b}9:${a}`))
  check(`none on the tutorial's ${pairs.length} drives (${on}; the same road under other names has ${off})`, on === 0 && off > 0)
}

// ── 2. mesh == physics ────────────────────────────────────────────────────────────────────────
const terr = makeTerrainHeadless(seed, P, road)
function build (stamped) {
  const mesh = new RoadMeshSystem({ add () {}, remove () {} }, road, null, P, seed), geos = new Map(), sweep = mesh.sweepRibbon
  mesh._getTunnelMaterial = mesh._getPortalMaterial = () => null
  if (!stamped) mesh._stampHoles = () => null
  let key, ms = 0
  mesh.sweepRibbon = function (...a) { const g = sweep.apply(this, a); (geos.get(key) ?? geos.set(key, []).get(key)).push(g); return g }
  const each = []
  for (key of [...road._tiles.keys()].sort()) { const [x, z] = key.split(',').map(Number), t = performance.now(); mesh._buildRoadTile(x, z, key); each.push(performance.now() - t); ms += each.at(-1) }
  return { geos, ms, each }
}
build(false)   // warm the caches both timings share
const plain = build(false), cut = build(true)
/** Edges not shared by two triangles, by position (the strip's open border); a hole's rim is two rings in one place. */
function openEdges (g) {
  const n = new Map(), p = g.attributes.position.array, at = new Map()
  const ix = Array.from(g.index.array, i => { const k = `${p[3 * i]},${p[3 * i + 1]},${p[3 * i + 2]}`; if (!at.has(k)) at.set(k, i); return at.get(k) })
  for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) { const a = ix[t + e], b = ix[t + (e + 1) % 3], k = a < b ? a * 1e6 + b : b * 1e6 + a; n.set(k, (n.get(k) ?? 0) + 1) }
  return [...n].filter(([, c]) => c !== 2).map(([k, c]) => `${k}:${c}`).sort().join()
}
let verts = 0, worst = 0, worstAt = '', moved = 0, cracks = 0, folds = 0, added = []
const dirtGap = [], tables = new Map()
/** The drawn dirt at (x, z): the terrain chunk's own vertices, on its own triangles. */
function dirtAt (x, z) {
  const S = CHUNK_SIZE, N = GRID_SAMPLES, cx = Math.floor(x / S), cz = Math.floor(z / S), d = S / (N - 1)
  const at = (i, j) => { const wx = cx * S + i * d, wz = cz * S + j * d, k = `${wx},${wz}`; if (!tables.has(k)) tables.set(k, dirt(wx, wz)); return tables.get(k) }
  const fx = (x - cx * S) / d, fz = (z - cz * S) / d, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
  const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), e = at(i + 1, j)   // PlaneGeometry's cell: (a, b, e) (b, c, e)
  return u + v <= 1 ? a + (e - a) * u + (b - a) * v : c + (b - c) * (1 - u) + (e - c) * (1 - v)
}
// The dirt vertex: the carve without the asphalt on it. On a run's own open deck that is the run's cross-section.
const dirt = (x, z) => { const raw = terr.rawHeightWorld(x, z), nr = road._resolveRoadSurface(x, z), dx = x - nr.point.x, dz = z - nr.point.z
  const cs = road._carveCrossSectionBlended(nr, dx * nr.tangent.z - dz * nr.tangent.x, nr.arcS + dx * nr.tangent.x + dz * nr.tangent.z, raw, undefined, x, z)
  return cs ? raw + (cs.gradeY - raw) * cs.blendW : raw }
for (const [key, list] of cut.geos) {
  let extra = 0
  list.forEach((g, n) => {
    const g0 = plain.geos.get(key)[n], p = g.attributes.position.array, p0 = g0.attributes.position.array
    for (let i = 0; i < p0.length; i++) if (p[i] !== p0[i]) moved++
    if (p.length === p0.length) { if (!g.index.array.every((v, i) => v === g0.index.array[i])) moved++; return }
    extra += (g.index.count - g0.index.count) / 3
    if (openEdges(g) !== openEdges(g0)) cracks++
    const ix = g.index.array, V = p0.length / 3
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3]
      if (Math.max(ix[t], ix[t + 1], ix[t + 2]) >= V && (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) <= 0) folds++
    }
    for (let i = V; i < p.length / 3; i++) {
      const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2], ph = road._sampleCarveWorld(x, z, terr.rawHeightWorld(x, z), undefined, y + 0.3).gradeY
      verts++; if (Math.abs(ph - y) > worst) { worst = Math.abs(ph - y); worstAt = `${x.toFixed(1)}, ${z.toFixed(1)}` }
      dirtGap.push(y - dirtAt(x, z))
    }
  })
  added.push(extra)
}
const drawn = verts / 61   // 5 rings of 12 and the middle
check(`every hole is drawn (${drawn} of ${field.length})`, drawn === field.length)
check(`the ${verts} vertices put in holes stand where the tires do (worst ${(worst * 1000).toFixed(1)} mm)`, worst < 0.005, worstAt)
check("the strip's own vertices, and every slice without a hole, are bit-identical", moved === 0, `${moved}`)
check('no crack and no fold', cracks === 0 && folds === 0, `${cracks} slices with other open edges, ${folds} triangles face down`)
dirtGap.sort((a, b) => a - b)
check(`the drawn dirt stays under every hole (closest ${(dirtGap[0] * 100).toFixed(1)} cm)`, dirtGap[0] > 0)
const holed = added.filter(Boolean), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
console.log(`  triangles added: ${mean(holed).toFixed(0)} a tile on the ${holed.length} tiles with a hole, worst ${Math.max(...added)}; a plain ribbon tile has ${mean([...plain.geos.values()].map(l => l.reduce((s, g) => s + g.index.count / 3, 0))).toFixed(0)}`)
console.log(`  road tile build: ${(plain.ms / plain.each.length).toFixed(2)} ms before, ${(cut.ms / cut.each.length).toFixed(2)} ms after; worst ${Math.max(...plain.each).toFixed(1)} and ${Math.max(...cut.each).toFixed(1)} ms (reported only)`)

// ── 3. the truck over one hole ────────────────────────────────────────────────────────────────
/** Coast at `kmh` with the left wheels over the middle of `hole` (null: flat road); the worst wheel's numbers. */
async function pass (hole, kmh, dmgAt, phase) {
  const Q = { ...P, _tireFz: [0, 0, 0, 0], _suspForceAccum: [0, 0, 0, 0], _hubNormalXZ: [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 })) }
  const vs = makeVehicleState(Q, RUNNING), eq = computeStaticEquilibrium(Q), DT = 1 / 60, v = kmh / 3.6
  vs.position.set(0, eq.bodyY, 0); vs.strutComp = [...eq.strutComp]
  const H = hole && { ...hole, x: -Q.trackFront / 2, z: -60 }
  const h = (x, z) => H ? -holeDepth(H, x, z) : 0
  const n = (x, z) => { const e = 0.02, dx = (h(x + e, z) - h(x - e, z)) / (2 * e), dz = (h(x, z + e) - h(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz); return { x: -dx / l, y: 1 / l, z: -dz / l } }
  const ctx = await makeEngineCtx(vs, Q, { groundFn: () => 0, extent: 256, cell: 8 }), q = makeQueryContacts({ params: Q, groundH: h, groundN: n })
  const dmg = new DamageModel({ params: Q }); dmg.setAll(dmgAt); dmg.publish(Q)
  for (let i = 0; i < 120; i++) stepPhysics(vs, Q, DT, q, ctx)
  vs.position.z = -60 + Q.wheelbase + v * (0.6 + phase * DT); vs.velocity.set(0, 0, -v)
  ctx.engine.setBodyTransform?.(ctx.chassis.body, vs.position, vs.quaternion)
  for (let i = 0; i < 4; i++) vs.wheelOmega[i] = v / Q.wheelRadius
  const o = { load: 0, travel: 0, unload: 0, rim: 0, stop: 0, pops: 0, tire: 0 }, comp0 = [...vs.strutComp], off = [0, 0, 0, 0]
  const tires = () => ['tireFL', 'tireFR', 'tireRL', 'tireRR'].map(k => dmg.get(k)), t0 = tires()
  for (let i = 0; i < 120; i++) {
    stepPhysics(vs, Q, DT, q, ctx); dmg.step(vs, Q, DT)
    for (let w = 0; w < 4; w++) {
      o.load = Math.max(o.load, Q._tireFz[w]); o.rim = Math.max(o.rim, vs.rimForceRoad[w]); o.stop = Math.max(o.stop, vs.bumpForce?.[w] ?? 0)
      o.travel = Math.max(o.travel, Math.abs(vs.strutComp[w] - comp0[w])); if (Q._tireFz[w] < 0.1 * P.mass * 9.81 / 4) off[w] += DT
    }
  }
  o.unload = Math.max(...off); o.pops = dmg.flat.filter(Boolean).length; o.tire = Math.max(...tires().map((t, i) => t0[i] - t)); o.kmh = -vs.velocity.z * 3.6
  ctx.dispose()
  return o
}
/** The worst of eight passes, each a fraction of a step later: at speed a wheel crosses a hole in a few steps. */
async function drive (hole, kmh, dmgAt = 1) {
  const all = []
  for (let k = 0; k < 8; k++) all.push(await pass(hole, kmh, dmgAt, k / 8))
  return Object.fromEntries(Object.keys(all[0]).map(k => [k, Math.max(...all.map(o => o[k]))]))
}
// The worst of each kind: the widest and the deepest, round.
const worstOf = (K) => ({ r: K.r[1], reach: K.r[1] * 1.12, flat: K.flat, depth: K.depth[1], p2: 0, p3: 0 })
const pinch = DAMAGE_PARAMS.rimPinchRoadMult * DamageModel.staticWheelLoad(P), table = {}, got = {}
for (const kind of ['chipped', 'sunk']) for (const kmh of [30, 60, 90]) {
  const o = got[kind + kmh] = await drive(worstOf(HOLE_KINDS[kind]), kmh)
  table[`${kind} ${kmh} km/h`] = { 'peak wheel load kN': +(o.load / 1000).toFixed(1), 'strut travel cm': +(o.travel * 100).toFixed(1), 'tire unloaded ms': Math.round(o.unload * 1000), 'bump stop kN': +(o.stop / 1000).toFixed(1), 'rim kN': +(o.rim / 1000).toFixed(1), pops: o.pops, 'tire wear %': +(o.tire * 100).toFixed(4) }
}
const flat = await drive(null, 60)
console.log(`  flat road at 60 km/h: peak wheel load ${(flat.load / 1000).toFixed(1)} kN, still rolling at ${flat.kmh.toFixed(0)} km/h; the pinch that pops a sound tire is ${(pinch / 1000).toFixed(0)} kN`)
console.table(table)
check('the truck really drove (it still rolls), and every hole is felt', Object.values(got).every(o => o.kmh > 20 && o.load > flat.load * 1.15))
check('the wide kind never reaches the rim', [30, 60, 90].every(v => got['chipped' + v].rim === 0))
check('the deep kind at 60 km/h stays under the pinch on a sound tire, and pops nothing', got.sunk60.rim < pinch && got.sunk60.pops === 0)
const worn = await drive(worstOf(HOLE_KINDS.sunk), 60, 0.6)
console.log(`  the deep kind at 60 km/h on a truck at 60 %: rim ${(worn.rim / 1000).toFixed(1)} kN, ${worn.pops} popped, ${(worn.tire * 100).toFixed(4)} % of a tire`)
done()
