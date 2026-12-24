// GATE (BUG-135): every story start seats the truck clear of anything solid.
//
// Owner, 2026-11-07: "I just spawned into the story mode, skipped the tutorial, and found my truck parked over the
// cinder block fire pit. I was literally completely immobilized because I couldn't drive off of it." The skip seated
// the truck on mom's pad, 2.8 m in from its center, which is her trailer's YARD: the lawn furniture's strips either
// side of the door path. poi.js startSeat now parks it in the road's near lane in front of any POI with a yard.
//
// The starts (poi.js startSeat, which main.js _seatAt seats): the burger joint (a played opening: the run starts
// there), mom's (a skipped opening: the night at hers), Larry's (the paper scenario). For each, on story regions
// built as story entry builds them, the truck's plan footprint (the Ranger's 1.86 x 5.15 m body, grown to 2.0 x 5.4)
// overlaps:
//   1. no POI solid: a marker's collision boxes (Larry's van is one of his), and every yard satellite (satSolid: the
//      fire pit, the grill, the chairs). Exact rectangle overlap in plan, so a hit names what it is.
//   2. no solid prop (trees, rocks, boulders, logs, bushes), scattered with main.js's samplers (the
//      fingerprint-world copy) over the chunks under the seat.
//   3. THE RULER SEES THE BUG: on REPORT (a seed with the report's shape) the old seat, mom's pad strip,
//      stands on her fire pit, and this test says so. On every other seed the old seat's hits are reported. Over 12
//      random seeds (2026-11-07) the old seat was blocked on 4: twice her fire pit, twice her propane tank.
//
//   4. FEAT-318 (DEC-474): every POI that answers the brake (a job giver, mom's) has a parking spot, never a circle; each
//      SHOULDER STRIP is at least 2.5 Ranger lengths by 2 widths, no point of it (a 0.5 m grid) is inside the travel
//      lanes of ANY road (< roadHalfWidth from its centerline), and it overlaps no POI solid and no solid prop — the
//      first three start seats now stand in their strips.
//
//   5. BUG-330 (DEC-689): the burger joint's road (poi.js mouthGrade: the steepest 8 m chord within 50 m either way of its
//      mouth) is under 15 % on the pinned seeds, and under 20 % (the ruling's fallback) on the random ones. Census of 25
//      seeds, 2026-12-12 (test/joint-grade-census.mjs): before, 10 over 15 % and 5 over 20 % (worst 27.4 %); after, none.
//
//   6. DEC-836: the people (src/people.js). Everyone the place has (data/people.js AT_POI, the offer board's people) stands
//      there, wearing the face of their card, solid (their box is in q.collision, so 1 and 4 above see them too), on the
//      pad, and clear of every ground the truck is put on or driven over: the parking spot, the drop zone, a pump lane, a
//      lot, the driveway, the tow's seat. Their feet are on what the model draws there (its .glb, rays down over the
//      footprint): the pad, or a step whose height data/people.js UNDERFOOT gives, with nothing of the model through them.
//
// Seeds: the tutorial's, the report's shape, 1701194613 (the old seat on her propane tank), 1 and 1780111592, plus three RANDOM seeds
// per run, printed so a miss replays. No default seed: seed 6 is not in the sample.
// Heavy: builds a full story region per seed (~25 s each).
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { FLORA_PARAMS } from '../data/flora.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { WaterSystem } from '../src/water.js'
import { TerrainSystem } from '../src/terrain.js'
import { PoiSystem, POI_PARAMS, satSolid, startSeat, towSeat, dropZoneWorld, mouthGrade } from '../src/poi.js'
import { whoAt, standPeople } from '../src/people.js'
import { portraitUrl } from '../src/portraits.js'
import { AT_POI } from '../data/people.js'
import { TUTORIAL } from '../data/tutorial.js'
import { OfferBoard } from '../src/offer-board.js'
import { padSd, driveAt } from '../src/road-carve.js'
import { scatterChunk } from '../src/props/prop-scatter.js'
import { buildPalette, blobRadii } from '../src/props/prop-palette.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'

/** The model's surfaces below 1.7 m over a figure's footprint at (x, z), model frame: their heights, 0 for the bare pad. */
globalThis.self ??= globalThis
const glbs = new Map(), rc = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0)
async function underfoot (key, x, z) {
  if (!glbs.has(key)) {
    const b = readFileSync(new URL(`../${PROP_MODELS[key].url}`, import.meta.url)), warn = console.error
    console.error = () => {}   // three cannot decode a .glb's image in node; the geometry is all that is read
    const { scene } = await new Promise((res, rej) => new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '', res, rej))
    console.error = warn
    scene.updateMatrixWorld(true)
    scene.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) m.side = THREE.DoubleSide })
    glbs.set(key, scene)
  }
  const out = []
  for (const dx of [-0.25, 0, 0.25]) for (const dz of [-0.18, 0, 0.18]) {
    rc.set(new THREE.Vector3(x + dx, 1.7, z + dz), DOWN)
    out.push(Math.max(0, rc.intersectObject(glbs.get(key), true)[0]?.point.y ?? 0))
  }
  return out
}

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}

const HALF_W = 1.0, HALF_L = 2.7   // m — the truck's plan footprint, a little generous
const SOLID_PROPS = new Set(['aspen', 'pine', 'rock', 'boulder', 'log', 'bush'])

// ── plan-view rectangles: { x, z, hx, hz, yaw } with the model frame's mapping (local x → (cos, −sin), z → (sin, cos))
const axes = (r) => { const c = Math.cos(r.yaw), s = Math.sin(r.yaw); return [[c, -s], [s, c]] }
const overlap = (a, b) => {
  for (const [ux, uz] of [...axes(a), ...axes(b)]) {
    const reach = (r) => { const [ax, bx] = axes(r); return r.hx * Math.abs(ax[0] * ux + ax[1] * uz) + r.hz * Math.abs(bx[0] * ux + bx[1] * uz) }
    if (Math.abs((a.x - b.x) * ux + (a.z - b.z) * uz) > reach(a) + reach(b)) return false
  }
  return true
}
/** The truck at a seat: forward (−sin h, −cos h) is the rectangle's local −z, so its yaw is the heading. */
const truck = (seat) => ({ x: seat.x, z: seat.z, hx: HALF_W, hz: HALF_L, yaw: seat.heading })
/** A marker's (or a satellite's solid record's) boxes in plan. */
function boxesOf (q, cube) {
  const c = q.collision, yaw = q.modelYaw ?? q.yaw ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw)
  const ox = q.modelX ?? q.x, oz = q.modelZ ?? q.z
  return (c?.boxes ?? [{ c: null, s: c?.size ?? [cube, cube, cube] }]).map(b => {
    const bx = b.c ? b.c[0] : 0, bz = b.c ? b.c[2] : 0
    return { x: ox + bx * cs + bz * sn, z: oz - bx * sn + bz * cs, hx: b.s[0] / 2, hz: b.s[2] / 2, yaw }
  })
}
/** Everything solid of the POI system's, named. */
function poiSolids (poi) {
  const out = []
  for (const q of poi.list()) {
    if (q.hidden) continue
    for (const r of boxesOf(q, POI_PARAMS.poiCubeSize)) out.push({ ...r, what: `${q.type}'s ${q.modelKey ?? 'marker'}` })
    for (const sat of q.satellites ?? []) {
      const s = satSolid(sat)
      if (s) for (const r of boxesOf(s, 0)) out.push({ ...r, what: `${q.type}'s ${sat.key}`, key: sat.key })
    }
  }
  return out
}

function region (s) {
  const { seed, C, road, rep } = buildRoadRegion(s)
  const terr = makeTerrainHeadless(seed, P, road), water = new WaterSystem(seed, P, (x, z) => terr.rawHeightWorld(x, z))
  const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terr, getSeed: () => seed, getParams: () => P })
  poi.build(C, REGION_RADIUS_M, rep.mainNodes)
  const board = new OfferBoard({ seed, pois: poi.list(), nowH: 24, region: 1 })
  for (const q of poi.list()) standPeople(q, whoAt(q, board.people(q.id)))   // as main.js does at go-live
  // main.js makePropSamplers, as test/fingerprint-world.mjs copies it.
  const T = { ...terr, _params: P, groundClassify: TerrainSystem.prototype.groundClassify }
  const ex = FLORA_PARAMS.scatter.roadExclusion
  const samplers = {
    heightAt: (x, z) => terr.analyticHeight(x, z),
    normalAt: (x, z) => terr.analyticNormal(x, z),
    roadBlocked: (x, z) => !!road.queryNearest(x, z, ex) || road.poiPadBlocked(x, z, ex),
    roadClear: (x, z, k) => !road.queryNearest(x, z, k) && !road.poiPadBlocked(x, z, k),
    roadDist: (x, z) => { const nr = road.queryNearest(x, z, 25); return nr ? Math.hypot(x - nr.point.x, z - nr.point.z) : Infinity },
    waterAt: (x, z) => water.pondSkirtAt(x, z),
    streamAt: (x, z) => water.streamChannelAt(x, z),
    waterNear: (a, b, c, d) => water.waterNearBBox(a, b, c, d),
    roadWalk: (tx, tz, st) => road.walkTileRoads(tx, tz, st),
    groundAt: (x, z) => TerrainSystem.prototype.groundAt.call(T, x, z),
    groundClassify: (sl, y) => T.groundClassify(sl, y),
    padBlocked: (x, z, k) => road.poiPadBlocked(x, z, k) || road.junctionPadBlocked(x, z, k), poiPads: () => road._poiPads ?? [],
    blobRadius: blobRadii(buildPalette(seed).variants),
  }
  const chunks = new Map(), size = FLORA_PARAMS.chunkSize
  /** The solid props within `r` of (x, z), scattered once per chunk. */
  const propsNear = (x, z, r) => {
    const out = []
    for (let cx = Math.floor((x - r) / size); cx <= Math.floor((x + r) / size); cx++)
      for (let cz = Math.floor((z - r) / size); cz <= Math.floor((z + r) / size); cz++) {
        const k = `${cx},${cz}`
        if (!chunks.has(k)) chunks.set(k, scatterChunk(cx, cz, seed, samplers))
        for (const p of chunks.get(k)) if (SOLID_PROPS.has(p.cat) && Math.hypot(p.x - x, p.z - z) < r) out.push(p)
      }
    return out
  }
  return { poi, propsNear, road, board }
}

/** What blocks a seat (or any plan rectangle `t`): POI solids by exact overlap; a solid prop whose center is within its
 *  own radius of the footprint. */
function blockers (solids, propsNear, seat, t = truck(seat)) {
  const hits = solids.filter(r => overlap(t, r)).map(r => r.what)
  for (const p of propsNear(seat.x, seat.z, Math.max(t.hx, t.hz) + 8)) {
    const r = (p.cat === 'aspen' || p.cat === 'pine' ? 0.5 : 1.0) * (p.scale ?? 1) * (p.cat === 'boulder' ? 3 : 1)
    if (overlap(t, { x: p.x, z: p.z, hx: r, hz: r, yaw: 0 })) hits.push(`a ${p.cat}`)
  }
  return hits
}

const rand = () => { let s; do s = String((Math.random() * 2 ** 32) >>> 0); while (s === '6'); return s }
const REPORT = '1'   // a seed whose old seat stands on mom's fire pit, as the owner's did. A change to the yard pool deals the yards
// again, so re-pick it then (DEC-837's eight new yard props moved it off 3752065126's)
const PINNED = [REPORT, '3752065126', TUTORIAL.seed, '1701194613', '1780111592']
const SEEDS = process.argv.length > 2 ? process.argv.slice(2) : [...PINNED, rand(), rand(), rand()]
const START = { foodVendor: 'the burger joint (a played opening)', momsHouse: "mom's (a skipped opening)", larrysHouse: "Larry's (the paper scenario)" }
let oldHits = 0
const MIN_LEN = 2.5 * P.bodyLength, MIN_W = 2 * P.bodyWidth, LANE = P.roadHalfWidth ?? 5
for (const s of SEEDS) {
  const t0 = Date.now(), { poi, propsNear, road, board } = region(s), solids = poiSolids(poi)
  // 4. FEAT-318: the parking spots.
  const noSpot = poi.list().filter(q => (q.jobs || q.type === 'momsHouse') && !q.drop && !q.park).map(q => q.type)
  check('every POI that answers the brake has a parking spot', noSpot.length === 0, noSpot.join(', '))
  let strips = 0, minLane = Infinity
  for (const q of poi.list().filter(q => q.park?.strip)) {
    strips++
    const b = dropZoneWorld(q, q.park), L = 2 * Math.max(b.halfX, b.halfZ), W = 2 * Math.min(b.halfX, b.halfZ)
    const rect = { x: b.x, z: b.z, hx: b.halfX, hz: b.halfZ, yaw: b.yaw }
    const [[ax, az], [bx, bz]] = axes(rect)
    let lane = Infinity
    for (let u = -b.halfX; u <= b.halfX + 1e-6; u += 0.5) for (let v = -b.halfZ; v <= b.halfZ + 1e-6; v += 0.5) {
      const x = b.x + ax * u + bx * v, z = b.z + az * u + bz * v, nr = road.queryNearest(x, z, LANE + 2)
      if (nr?.point) lane = Math.min(lane, Math.hypot(nr.point.x - x, nr.point.z - z))
    }
    minLane = Math.min(minLane, lane)
    const hits = blockers(solids, propsNear, { x: b.x, z: b.z }, rect)
    check(`${q.type} (${q.modelKey ?? 'cube'}): its ${L.toFixed(1)} x ${W.toFixed(1)} m strip is clear and off the lanes`,
      L >= MIN_LEN && W >= MIN_W && lane >= LANE - 1e-3 && hits.length === 0,
      `size ${L.toFixed(2)} x ${W.toFixed(2)} (min ${MIN_LEN.toFixed(2)} x ${MIN_W.toFixed(2)}), nearest centreline ${lane.toFixed(2)} m (lane edge ${LANE}), ${hits.join(', ')}`)
  }
  console.log(`       ${strips} shoulder strips; the closest point to any centreline is ${minLane.toFixed(2)} m (lane edge ${LANE} m)`)
  console.log(`seed ${s}`)
  for (const [type, label] of Object.entries(START)) {
    const q = poi.list().find(p => p.type === type)
    if (!q) { check(`${label}: the POI exists`, false, 'none in the region'); continue }
    const hits = blockers(solids, propsNear, startSeat(q, P.roadWidth))
    check(`${label}: the start seat is clear`, hits.length === 0, hits.join(', '))
  }
  // 5. BUG-330 (DEC-689): the joint's road at its mouth.
  const joint = poi.list().find(p => p.type === 'foodVendor')
  if (joint) {
    const g = mouthGrade(road, joint), max = PINNED.includes(s) ? 0.15 : 0.20
    check(`the burger joint's road within 50 m of its mouth is under ${max * 100} % (DEC-689)`, g < max, `${(g * 100).toFixed(1)} %`)
    console.log(`       the joint's road: ${(g * 100).toFixed(2)} % at most`)
  }
  // 6. DEC-836: the people.
  let stood = 0
  for (const q of poi.list()) {
    const want = [...(AT_POI[q.type] ?? []).map(p => p.name), ...(q.jobs ? board.people(q.id) : [])], got = q.people ?? []
    stood += got.length
    const at = (b) => { const w = dropZoneWorld(q, b); return { x: w.x, z: w.z, hx: w.halfX, hz: w.halfZ, yaw: w.yaw } }
    const spec = PROP_MODELS[q.modelKey], used = [['its parking spot', q.park], ['its drop zone', q.drop], ['its lot', spec?.lot], ...(q.pumpZones ?? []).map(b => ['a pump lane', b])]
      .filter(([, b]) => b).map(([what, b]) => [what, at(b)]).concat([['the tow', truck(towSeat(q))]])
    const boxes = got.length ? boxesOf(q, POI_PARAMS.poiCubeSize).slice(-got.length) : [], bad = []
    if (['autoShop', 'gasStation', 'generalStore', 'tackleShop'].includes(q.type) && got.length > 1) bad.push('more than one person on duty')   // FEAT-424 (DEC-857)
    if (got.length !== want.length) bad.push(`${got.length} of ${want.length} people stand there`)
    got.forEach((p, i) => {
      const w = at({ x: p.x, z: p.z, halfX: 0, halfZ: 0 }), b = boxes[i]
      if (!b || Math.hypot(b.x - w.x, b.z - w.z) > 0.01 || q.collision.boxes.at(i - got.length).s[1] !== 1.8) bad.push(`${p.name} is not solid`)
      if (p.key.split('-')[1] !== portraitUrl(p.name, p.sex).match(/(\w+)\.png/)[1]) bad.push(`${p.name} is ${p.key}, not the face on the card`)
      if (padSd(q, w.x - q.x, w.z - q.z) > -0.3) bad.push(`${p.name} is off the pad`)
      if ((driveAt(q, w.x - q.x, w.z - q.z)?.sd ?? 9) < 0.6) bad.push(`${p.name} stands in the driveway`)
      for (const [what, r] of used) if (!(what === 'its lot' && p.y > 0) && overlap(b, r))   // FEAT-424: up on a step (the station's walk) no truck comes
        bad.push(`${p.name} stands in ${what}`)
    })
    for (const p of got) {
      const ys = q.modelKey ? await underfoot(q.modelKey, p.x, p.z) : [0]
      if (ys.some(y => Math.abs(y - p.y) > 0.04)) bad.push(`${p.name} stands at ${p.y} m where the model is at ${ys.map(y => y.toFixed(2)).join(' ')}`)
    }
    const own = boxesOf({ ...q, collision: { boxes: q.collision?.boxes?.slice(0, -got.length || undefined) ?? [] } }, 0)
    if (got.length && boxes.some(b => own.some(o => overlap(b, o)))) bad.push('someone stands in the model')
    if (want.length || bad.length) check(`${q.type} (${q.modelKey ?? 'cube'}): ${got.map(p => p.name).join(', ')} in clear ground`, !bad.length, bad.join('; '))
    if (process.env.PEOPLE_DUMP) for (const p of got) console.log(`       ${q.modelKey} set-back ${(q.setback ?? 0).toFixed(1)} ${q.drive?.fit ?? '-'} park ${JSON.stringify([q.park?.x, q.park?.z].map(v => v && +v.toFixed(1)))} ${p.name} at ${p.x.toFixed(2)}, ${p.y}, ${p.z.toFixed(2)} yaw ${(p.yaw * 57.3).toFixed(0)}`)
  }
  console.log(`       ${stood} people stand at ${poi.list().filter(q => q.people?.length).length} places`)
  // 3. the ruler: the old seat on mom's pad strip.
  const mom = poi.list().find(p => p.type === 'momsHouse')
  if (mom) {
    const old = blockers(solids, propsNear, { x: mom.x - mom.nx * 2.8, z: mom.z - mom.nz * 2.8, heading: Math.atan2(-mom.tx, -mom.tz) })
    if (old.length) { oldHits++; console.log(`       the old seat on mom's pad strip: ${old.join(', ')}`) }
    if (s === REPORT) check('the ruler sees the report: the old seat stands on mom\'s fire pit', old.some(w => /firePit/.test(w)), old.join(', ') || 'clear')
  }
  console.log(`       ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
console.log(`  the old seat (mom's pad strip) was blocked on ${oldHits} of ${SEEDS.length} seeds`)

console.log(fails ? `\n${fails} FAILED` : '\nstory-start-clear: ALL OK')
process.exit(fails ? 1 : 0)
