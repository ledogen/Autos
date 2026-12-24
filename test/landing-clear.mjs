// GATE (BUG-286): every put-down lands the truck clear of every prop collider.
//
// Owner, 2026-11-30: spawned into story mode with a road sign through the bed, the sign clinging to the truck. "Clear
// the spawn area, all tow resets and any other teleports." main.js seats every put-down through one step,
// src/landing.js clearLanding: the seat slides to the nearest spot where the truck's plan box (physics.js
// CHASSIS_PROFILE, grown by LANDING_MARGIN_M) meets no blocker. This gate builds story regions the way story entry
// builds them (test/lib/story-region.mjs, the route houses, placeRoadSigns) and puts the truck down at every seat a
// headless build can name:
//   spawn   the region's spawn point (spawnDecision), along its road
//   start   poi.js startSeat at the burger joint, mom's and Larry's (a new run, a skipped opening, the paper scenario)
//   tow     poi.js towSeat at every fuel seller and auto shop
//   edge    poi.js returnPoint at every return spot (the edge fade's teleport back inside)
//   road    the nearest road point to every road sign, mailbox and barricade (R in the tutorial, a map double-click:
//           both snap to the road) — the adversarial set, a seat right beside the knockables that stand at roads
//   resume  a saved pose parked where one of those stood (knocked, then restood on the resume, DEC-473)
// Blockers: the POI markers' and route houses' boxes (PoiPhysics), every yard satellite, mailbox, road sign and
// barricade (a knockable by its own mesh's plan reach, loaded from the shipped .glb; a solid one by its collider).
// Not here: trees and rocks (the scatter keeps them off roads and pads; story-start-clear gates the start seats against
// them), live debris bodies and the free-cam teleport, which need the running game.
//
// Each seat is checked twice. RAW is the seat as main seated it before BUG-286 (the ruler: it must find the bug
// somewhere in the sample, or the gate is not looking). CLEARED is clearLanding's: the truck's exact plan box (no
// margin) overlaps nothing. Seeds: seed 6 (the test seed), the report's shape (REPORT, below) and one random seed per
// run, printed so a miss replays.
// Heavy: a full story region per seed (~30 s each).
//
// Run: node test/landing-clear.mjs [seed …]
import fs from 'node:fs'
import * as THREE from 'three'

// model-service loads GLBs by relative URL; headless, hand the loader the shipped file as a data: URL (lawn-knock.mjs).
// The signs carry a baked face texture: a 1 px stand-in bitmap (only the geometry's extent is read here).
globalThis.ProgressEvent ??= class extends Event { constructor (t, o = {}) { super(t); Object.assign(this, o) } }
globalThis.self ??= globalThis
globalThis.createImageBitmap ??= async () => ({ width: 1, height: 1, close () {} })
THREE.DefaultLoadingManager.setURLModifier(u => /^(data|blob):/.test(u) ? u
  : 'data:application/octet-stream;base64,' + fs.readFileSync(new URL('../' + u, import.meta.url)).toString('base64'))

const { RANGER_PARAMS: P } = await import('../data/ranger.js')
const { REGION_RADIUS_M } = await import('../src/story.js')
const { POI_PARAMS, startSeat, towSeat } = await import('../src/poi.js')
const { placeRoadSigns } = await import('../src/road-signs.js')
const { placeRoadside } = await import('../src/roadside.js')
const { parseWorldSeed } = await import('../src/seed.js')
const { getModel } = await import('../src/model-service.js')
const { PROP_MODELS } = await import('../data/prop-models.js')
const { CHASSIS_PROFILE } = await import('../src/physics.js')
const { clearLanding, truckRect, rectsOverlap, solidRects, placedRects, placedRect, modelHalf, restoodInside, TRUCK_TOP_M } = await import('../src/landing.js')
const { buildStoryRegion } = await import('./lib/story-region.mjs')

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}

const halves = new Map(), lows = new Map()
async function loadHalves (keys) {
  for (const k of keys) if (!halves.has(k)) {
    const rec = await getModel(k)
    if (rec.failed) { check(`model ${k} loads`, false, 'pink-cube fallback'); continue }
    halves.set(k, modelHalf(rec.template)); lows.set(k, modelHalf(rec.template, TRUCK_TOP_M))
  }
}

const rand = () => { let s; do s = String((Math.random() * 2 ** 32) >>> 0); while (s === '6'); return s }
// A random seed with the owner's sighting's shape: a skipped opening seats the truck at mom's, and a grade sign stands
// inside it (found 2026-11-30 in a sample of two random seeds; the owner's own seed is not known).
const REPORT = '3434494790'
const SEEDS = process.argv.length > 2 ? process.argv.slice(2) : ['6', REPORT, rand()]
const hit = (seat, blockers) => { const t = truckRect(seat.x, seat.z, seat.heading, CHASSIS_PROFILE); return blockers.filter(b => rectsOverlap(t, b)) }
let rawHits = 0, total = 0
for (const s of SEEDS) {
  const t0 = Date.now()
  const reg = buildStoryRegion(s), poi = reg.poi
  const road = poi._d.getRoad(), terr = poi._d.getTerrain(), water = poi._d.getWater()
  poi.buildHouses(reg.C, REGION_RADIUS_M, reg.rep.mainNodes)
  const isWater = (x, z) => !!water.pondAt(x, z) || !!water.streamChannelAt(x, z).inChannel
  const signs = placeRoadSigns(road, { height: terr.analyticHeight, isWater, region: { x: reg.C.x, z: reg.C.z, r: REGION_RADIUS_M } }).signs
  signs.push(...placeRoadside(road, { seed: parseWorldSeed(s), height: terr.analyticHeight, isWater, region: { x: reg.C.x, z: reg.C.z, r: REGION_RADIUS_M }, farms: poi.list().filter(q => q.type === 'farm'),   // DEC-837, as main.js does
    avoid: [...signs, ...poi.mailboxes(), ...poi.barricades(), ...poi.list().flatMap(q => q.satellites ?? [])] }))
  const sats = [...poi.list().flatMap(q => q.satellites ?? []), ...poi.mailboxes(), ...signs]
  const bars = poi.barricades()
  await loadHalves(new Set([...sats.map(t => t.key), 'roadBarrier']))
  const halfOf = k => halves.get(k)
  // What main.js _landingBlockers hands clearLanding, minus what needs the running game.
  const blockers = []
  for (const q of [...poi.list().filter(q => !q.hidden), ...poi.routeHouses()]) for (const r of solidRects([q], POI_PARAMS.poiCubeSize)) blockers.push({ ...r, what: `${q.type ?? 'a route house'}'s box` })
  for (const t of sats) for (const r of placedRects([t], halfOf)) blockers.push({ ...r, what: t.key })
  for (const b of bars) blockers.push({ ...placedRect(b, halfOf('roadBarrier')), what: 'a barricade' })

  const seats = []
  const along = (x, z, label) => {
    const nr = road.queryNearest(x, z, 40)
    if (nr?.point) seats.push({ kind: 'road', label, x: nr.point.x, z: nr.point.z, heading: Math.atan2(-nr.tangent.x, -nr.tangent.z) })
  }
  { const nr = road.queryNearest(reg.C.x, reg.C.z, 50); if (nr?.point) seats.push({ kind: 'spawn', label: 'the spawn', x: reg.C.x, z: reg.C.z, heading: Math.atan2(-nr.tangent.x, -nr.tangent.z) }) }
  for (const type of ['foodVendor', 'momsHouse', 'larrysHouse']) {
    const q = poi.list().find(p => p.type === type)
    if (q) seats.push({ kind: 'start', label: type, ...startSeat(q, P.roadWidth) })
  }
  for (const q of poi.list().filter(q => q.pumpZones || q.type === 'autoShop')) seats.push({ kind: 'tow', label: `${q.type} ${q.id}`, ...towSeat(q) })
  const back = new Map()
  for (const r of poi._returns ?? []) { const b = poi.returnPoint(r.x, r.z); if (b) back.set(`${b.x},${b.z}`, b) }
  for (const b of back.values()) seats.push({ kind: 'edge', label: 'return spot', ...b })
  const roadside = [...sats.filter(t => /^sign|mailbox/i.test(t.key) || t.onRoad), ...bars]
  for (const t of roadside) along(t.x, t.z, `beside ${t.key ?? 'a barricade'}`)
  // A resumed run seats the saved pose verbatim. Park where a knocked sign or mailbox stood, save, and the resume
  // stands it again (DEC-473: a knocked prop stands again when its area restreams) right inside the truck.
  for (const t of roadside) {
    const nr = road.queryNearest(t.x, t.z, 40)
    if (nr?.point) seats.push({ kind: 'resume', label: `parked on ${t.key ?? 'a barricade'}`, x: t.x, z: t.z, heading: Math.atan2(-nr.tangent.x, -nr.tangent.z) })
  }

  // A saved pose stays put unless something stands inside the truck again: parked with 5 cm of air to a standing sign it
  // resumed 0.91 m away (the put-down test counts the board overhead and a 0.3 m margin). Parked ON one's spot, it still moves.
  let beside = 0, slid = 0, movedBeside = 0, missedOn = 0
  const low = k => lows.get(k)
  for (const t of [...roadside.filter(t => PROP_MODELS[t.key]?.knockable), ...bars.map(b => ({ ...b, key: 'roadBarrier' }))]) {
    const nr = road.queryNearest(t.x, t.z, 40), h = low(t.key)
    if (!nr?.point || !h) continue
    const heading = Math.atan2(-nr.tangent.x, -nr.tangent.z), off = CHASSIS_PROFILE.slabHalfW + Math.hypot(h.hx, h.hz) + 0.05
    const by = { x: t.x - Math.cos(heading) * off, z: t.z + Math.sin(heading) * off, heading }
    beside++
    if (restoodInside(by, [t], low, CHASSIS_PROFILE)) movedBeside++
    if (clearLanding(by, [placedRect(t, halfOf(t.key))], CHASSIS_PROFILE).moved) slid++
    if (!restoodInside({ x: t.x, z: t.z, heading }, [t], low, CHASSIS_PROFILE)) missedOn++
  }
  check(`saved pose: beside each of ${beside} standing knockables it resumes where it was (the put-down test slid ${slid})`, beside > 0 && slid > 0 && movedBeside === 0, `${movedBeside} moved`)
  check('a warning sign below the roof line is its post (89 mm), not its 1.15 m board', !lows.has('signTee') || lows.get('signTee').hx < 0.1, JSON.stringify(lows.get('signTee')))
  check("saved pose: parked on a knocked one's spot it is still moved clear", missedOn === 0, `${missedOn} missed`)

  console.log(`seed ${s}: ${blockers.length} blockers (${signs.length} signs, ${sats.length} placed models, ${bars.length} barricades), ${seats.length} seats`)
  const byKind = {}
  let maxMove = 0, stuck = 0
  for (const seat of seats) {
    const k = byKind[seat.kind] ??= { n: 0, raw: 0, bad: [] }
    k.n++; total++
    const raw = hit(seat, blockers)
    if (raw.length) {
      k.raw++; rawHits++
      if (seat.kind !== 'road' && seat.kind !== 'resume') console.log(`       raw ${seat.kind} seat ${seat.label}: ${raw.map(b => b.what).join(', ')}`)
    }
    const c = clearLanding(seat, blockers, CHASSIS_PROFILE)
    const left = hit(c, blockers)
    if (left.length) { k.bad.push(`${seat.label} @ ${seat.x.toFixed(1)},${seat.z.toFixed(1)}`); stuck++ }
    maxMove = Math.max(maxMove, Math.hypot(c.x - seat.x, c.z - seat.z))
  }
  for (const [kind, k] of Object.entries(byKind)) {
    console.log(`       ${kind.padEnd(5)} ${String(k.n).padStart(4)} seats, raw blocked ${k.raw}`)
    check(`${kind}: every cleared seat is clear`, k.bad.length === 0, k.bad.slice(0, 5).join('; '))
  }
  console.log(`       furthest slide ${maxMove.toFixed(1)} m · ${((Date.now() - t0) / 1000).toFixed(0)} s`)
}
console.log(`  RAW (the seat before BUG-286): ${rawHits} of ${total} seats had a prop inside the truck`)
check('the ruler sees the bug: some raw seat in the sample is blocked', rawHits > 0, 'no raw seat blocked: the gate is not looking')
// BUG-287 moved the grade sign out of mom's parking spot, so the report seed's raw start seat is clear now; the seed stays in the sample.

console.log(fails ? `\n${fails} FAILED` : '\nlanding-clear: ALL OK')
process.exit(fails ? 1 : 0)
