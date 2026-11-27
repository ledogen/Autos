/**
 * src/boss-slide.js — FEAT-326 slice 1, PROTOTYPE: one boss rock slide closing the road, broken with thrown charges.
 *
 * The physical core only (no route, clock, retry or mission wiring): the debug panel builds ONE slide on the road ahead
 * of the truck, the throw key (F, hold to aim, release to throw) throws charges while it stands, and each charge goes
 * off where it lands. Built against handles like rockslide.js: every body goes through DebrisSystem, the road and the
 * ground through what main.js hands in. No engine types here (CLAUDE.md § Import seams).
 *
 * Owner-fixed (DEC-491 and the FEAT-326 ticket): ~150 rocks a slide; oblong, stackable rocks in 7 sizes; a boss rock's
 * physics shape is a 12-point convex hull while the drawn rock is unchanged (the one MESH == PHYSICS exception);
 * 12 charges; "split large rocks into smaller rocks. Then if it hits a small rock directly it just deletes it"; rocks
 * sleep until disturbed (the engine's own sleep, nothing added). The live slide's round rocks (rockslide.js) are
 * untouched. Every number marked [DEFAULT] is the prototype's simplest pick, listed in the ticket's Open questions.
 *
 * Slice 2 (DEC-496, the owner's drive): static rocks close both shoulders beside the slide, "a little bigger than the
 * largest rigid body rock" so they read as immovable. They are the game's static prop rocks (terrain-physics.js
 * PropPhysics): one static engine body of triangle meshes built from the drawn rocks' own triangles, and the same
 * triangles for the wheels through wheelContacts (main.js queryContacts `extra`, prop-collider.js sphereVsMesh) —
 * MESH == PHYSICS. The engine instance is HANDED in (as terrain-physics.js is); nothing here imports the adapter. A throw
 * waits BOSS.cooldownS after the last one.
 */

import * as THREE from 'three'
import { rockGeo, runAt, runNear, faceAt, lineClear, SLIDE } from './rockslide.js'
import { thinHull } from './debris.js'
import { mulberry32 } from './seed.js'
import { sphereVsMesh } from './props/prop-collider.js'
import { buildGraphAdj, graphDijkstra } from './mission.js'

export const BOSS = {
  rocks: 150,                       // DEC-491
  // Seven sizes: long semi-axis 0.25 → 1.2 m in a ×1.30 ladder, drawn 30:24:18:12:8:5:3 (the FEAT-326 research mix:
  // oblong granite ≈ 65 kg … 7.2 t, the biggest 2.4 × 1.2 × 1.6 m). The smallest is today's slide-rock size.
  sizeR: Array.from({ length: 7 }, (_, i) => 0.25 * (1.2 / 0.25) ** (i / 6)),
  sizeW: [30, 24, 18, 12, 8, 5, 3],
  axisScale: [1, 0.5, 0.65],        // long : tall : wide — the owner's "oblong, somewhat stackable"
  hullPts: 12,                      // DEC-491: the physics shape, the drawn rock's 12 most spread-out vertices
  aheadM: 40,                       // [DEFAULT] the slide's near face, this far ahead along the road
  widthM: 10,                       // across the road: the asphalt, edge to edge (road.js roadHalfWidth 5); the shoulders are rock
  depthM: 2.5,                      // [DEFAULT] mean fill height of the drop heap (it settles lower); DEC-496 "does not block
                                    // the road enough": 1.5 settled to a 0.62–0.75 m crest. Same rocks, shorter and taller heap
  charges: 12,                      // owner: "more like 12"
  chargeKg: 2.5,                    // [DEFAULT] a thrown bundle
  armS: 0.15, fuseS: 4,             // [DEFAULT] impact fuse, live after armS; goes off at fuseS whatever it touched
  directR: 1.2,                     // [DEFAULT] m from the charge to a rock's surface: a "direct hit" (split / delete)
  smallMax: 1,                      // [DEFAULT] sizes 0..smallMax are "small": a direct hit deletes them
  blastR: 4,                        // [DEFAULT] m, the push reaches this far (to the rock's surface)
  blastK: 5000,                     // [DEFAULT] N·s/m²: impulse = K · πr² · (1 − d/blastR), r the rock's long semi-axis
  cooldownS: 3,                     // DEC-496: "a painfully slow delay between throws ... 3 seconds"
  // DEC-496 static shoulder rocks: long semi-axis ×1.25 the largest loose rock's (sizeR[6] = 1.2 m), the same blob and
  // axisScale, so 3.0 × 1.5 × 1.95 m before the blob's noise. Long axis across the road, laid side by side outward
  // from just inside the asphalt edge; their tapered ends overlap deep (centres 0.7 of the two half-spans apart), or the
  // junctions left 1.8 m gaps under 0.35 m (the proof's map).
  shoulderR: 1.5,
  // [DEFAULT] per shoulder: asphalt edge → ~22 m out. Not "until the hillside closes it": the proof drove the truck past
  // a slide along ground steeper than 30° beside the third rock, so the line runs on up the hill or down the drop.
  shoulderN: 8,
  shoulderInM: 0.6,                 // the first one's road face this far inside the asphalt edge (the pile thins at the edge);
                                    // the heap drops this much narrower, so no loose rock is born inside one
  shoulderSinkM: 0.25,              // sunk this far into the ground under it, along its tilt
}

/**
 * Slice 3, the ROUTE PICK: where on a leg the boss slide may stand. Pure: the road, a height callback, the leg.
 * A site is a station of a run (the heap's middle) where
 *   (a) SOURCE — the live slide finder's own face measure (rockslide.js faceAt, SLIDE's 35° over ≥ 4 m) holds on at
 *       least one side somewhere beside the heap: a hillside the rocks came down;
 *   (b) NO BYPASS — on BOTH sides, at every station from marginM before the heap to marginM past it, the ground outward
 *       from the asphalt edge meets a WALL (rising) or a DROP (falling) within bandM of the centre line: consecutive 1 m
 *       steps each at least wallDeg steep, wallH in all. The shoulder rocks then close the open ground between the asphalt
 *       and that wall; past bandM is the bypass guard's (25 m off the road edge for 5 s calls the attempt off);
 *   (c) CLEAR — no tunnel, no junction or POI pad, no stream (a causeway), within the staging + window; endClearM from
 *       the run's ends (the live finder's rule: junction mouths and nodes);
 *   (d) STAGING — stageM of the same run before the heap, from which the eye (eyeH above the centre line) sees the heap's
 *       near face 1 m above the deck every 10 m.
 * Every number marked [DEFAULT] is the prototype's pick, listed in the ticket's Open questions.
 */
export const SITE = {
  stepM: 5,           // station spacing along the leg
  stageM: 100,        // [DEFAULT] m of seen road before the heap (stopping sight at 60 km/h is 48 m)
  bandM: 24,          // the shoulder rock wall's reach from the centre line (8 rocks a side; the proof's band)
  wallDeg: 45,        // [DEFAULT] a wall or drop: every 1 m step at least this steep (the proof's GRADE_BLOCK; the truck drove along 30°)
  wallH: 2,           // [DEFAULT] m of such steps in a row (over five wheel radii)
  marginM: 15,        // [DEFAULT] the walls hold this far before and past the heap (the proof's PRE_M)
  spacingM: 200,      // sites at least this far apart along the leg
  keepM: 10,          // m clear of a junction or POI pad
}

/** Mean heap length [m] along the road: build()'s length for the mean rock mix. */
export const heapLenM = (P = BOSS) => {
  const W = P.sizeW.reduce((a, b) => a + b, 0)
  return Math.max(3, P.rocks * P.sizeR.reduce((a, r, i) => a + P.sizeW[i] * 4.19 * r ** 3, 0) / W / (P.widthM * P.depthM))
}

/**
 * The wall or drop on one side of station `c` (runAt), or null: walking out from `halfW` in 1 m steps, the first run of
 * same-sign steps each ≥ wallDeg that adds up to wallH, starting within bandM of the centre line.
 * @returns {null | { d: number, h: number, kind: 'wall'|'drop' }} d = the centre line to its foot (wall) or lip (drop) [m]
 */
export function wallAt (heightAt, c, side, halfW = 5, S = SITE) {
  const nx = -c.tz * side, nz = c.tx * side, tan = Math.tan(S.wallDeg * Math.PI / 180)
  let start = -1, acc = 0, sign = 0, hPrev = heightAt(c.x + nx * halfW, c.z + nz * halfW)
  for (let d = halfW; d < S.bandM + S.wallH / tan + 2; d++) {
    const hn = heightAt(c.x + nx * (d + 1), c.z + nz * (d + 1)), dh = hn - hPrev, sg = Math.sign(dh)
    hPrev = hn
    if (Math.abs(dh) >= tan && (sg === sign || start < 0)) {
      if (start < 0) { if (d >= S.bandM) return null; start = d; sign = sg; acc = 0 }
      acc += Math.abs(dh)
      if (acc >= S.wallH) return { d: start, h: acc, kind: sign > 0 ? 'wall' : 'drop' }
    } else if (start >= 0) {
      start = -1; acc = 0; sign = 0
      if (Math.abs(dh) >= tan) { if (d >= S.bandM) return null; start = d; sign = sg; acc = Math.abs(dh) }
    }
  }
  return null
}

/**
 * Boss sites on a leg, best first, at least spacingM apart. `leg` = [{ e, key, s0, s1 }] in travel order (a run of
 * road._network, driven from arc s0 to s1; s1 < s0 = backwards). `isWater(x, z)` = a stream channel or bank there.
 * @returns {Array<{ key, e, s, dir, legS, len, gap: [number, number], wallH: [number, number], kind: [string, string],
 *   face: object, x, z }>} gap = the widest open ground between the asphalt edge and the wall on that side over the
 *   window [m], left then right of the travel direction; wallH its lowest wall or drop.
 */
export function bossSites (road, heightAt, leg, { isWater = () => false, S = SITE, P = BOSS } = {}) {
  const len = heapLenM(P), half = P.widthM / 2, win = len / 2 + S.marginM, out = []
  let legS = 0
  for (const sp of leg) {
    const e = sp.e, pts = e.points, cum = e.polyCum, L = cum[cum.length - 1], dir = sp.s1 >= sp.s0 ? 1 : -1
    const span = Math.abs(sp.s1 - sp.s0)
    for (let u = 0; u <= span; u += S.stepM) {
      const s = sp.s0 + dir * u, sA = s - dir * (len / 2 + S.stageM), sB = s + dir * win
      if (Math.min(sA, sB) < SLIDE.endClearM || Math.max(sA, sB) > L - SLIDE.endClearM) continue
      const lo = Math.min(sA, sB), hi = Math.max(sA, sB)
      if (e.tunnelSpans?.some(t => t.s1 > lo - 20 && t.s0 < hi + 20)) continue
      const c = runAt(pts, cum, s)
      const w0 = [wallAt(heightAt, c, dir, half, S), wallAt(heightAt, c, -dir, half, S)]
      if (!w0[0] || !w0[1]) continue   // cheap test first
      // (b) the walls hold over the whole window, both sides (side +dir = left of travel)
      const gap = [0, 0], wH = [Infinity, Infinity], kind = w0.map(o => o.kind)
      let ok = true
      for (let k = -win; k <= win && ok; k += 3) {
        const q = runAt(pts, cum, s + dir * k)
        for (const [i, side] of [[0, dir], [1, -dir]]) {
          const wl = wallAt(heightAt, q, side, half, S)
          if (!wl) { ok = false; break }
          gap[i] = Math.max(gap[i], wl.d - half); wH[i] = Math.min(wH[i], wl.h)
        }
      }
      if (!ok) continue
      // (a) a source face beside the heap
      let face = null
      for (let k = -len / 2; k <= len / 2 && !face; k += len / 2) {
        const q = runAt(pts, cum, s + dir * k)
        face = faceAt(heightAt, q, 1, half) ?? faceAt(heightAt, q, -1, half)
      }
      if (!face) continue
      // (c) pads and water over the staging and the window
      let clear = true
      for (let k = -(len / 2 + S.stageM); k <= win && clear; k += 5) {
        const q = runAt(pts, cum, s + dir * k)
        if (road?.junctionPadBlocked?.(q.x, q.z, S.keepM) || road?.poiPadBlocked?.(q.x, q.z, S.keepM)) clear = false
        else if (k >= -win && (isWater(q.x, q.z) || isWater(q.x - q.tz * half, q.z + q.tx * half) || isWater(q.x + q.tz * half, q.z - q.tx * half))) clear = false
      }
      if (!clear) continue
      // (d) the heap's near face seen from every 10 m of the staging
      const nf = runAt(pts, cum, s - dir * len / 2), tgt = { x: nf.x, y: nf.y + 1, z: nf.z }
      for (let k = 10; k <= S.stageM && clear; k += 10) {
        const q = runAt(pts, cum, s - dir * (len / 2 + k))
        clear = lineClear(heightAt, { x: q.x, y: q.y + SLIDE.eyeH, z: q.z }, tgt)
      }
      if (!clear) continue
      out.push({ key: sp.key, e, s, dir, legS: legS + u, len, gap, wallH: wH, kind, face, x: c.x, z: c.z })
    }
    legS += span
  }
  // Best first: the narrowest worst-side gap (the least open ground the rocks must close), then the higher source face.
  out.sort((a, b) => Math.max(...a.gap) - Math.max(...b.gap) || b.face.dropM - a.face.dropM)
  const kept = []
  for (const o of out) if (kept.every(k => Math.abs(k.legS - o.legS) >= S.spacingM)) kept.push(o)
  return kept
}

/**
 * [DEFAULT] The boss leg: the road route from the region's centre (the run's spawn) to the expedition camp, the shortest
 * by road metres over the planners' graph (the region's main piece inside the wall: mission.js buildGraphAdj + graphDijkstra),
 * then the camp's own run (FEAT-103's connector) from its inner node to the camp. `region` = story.js region() ({x, z, nodes}),
 * `wallR` the planners' wall radius, `camp` the camp POI (aId, bId, roadX, roadZ). [] when the camp is unreachable.
 * @returns {Array<{ e, key, s0, s1 }>}
 */
export function legToCamp (road, region, wallR, camp) {
  const g = road.networkGraph(), inside = p => Math.hypot(p.x - region.x, p.z - region.z) <= wallR
  const { posOf, adj } = buildGraphAdj(g, inside, region.nodes)
  const byPair = new Map(g.edges.map(ed => [`${g.key(ed[0])}|${g.key(ed[1])}`, ed]))
  const span = (ka, kb) => {
    const ed = byPair.get(`${ka}|${kb}`) ?? byPair.get(`${kb}|${ka}`), e = ed && road._network.get(ed[2])
    if (!e?.points || !e.polyCum) return null
    const L = e.polyCum[e.polyCum.length - 1], fwd = g.key(e.cellA) === ka
    return { e, key: ed[2], s0: fwd ? 0 : L, s1: fwd ? L : 0 }
  }
  const ka = g.key(camp.aId), kb = g.key(camp.bId), inner = adj.has(ka) ? ka : adj.has(kb) ? kb : null
  if (!inner) return []
  let start = null, best = Infinity
  for (const [k, p] of posOf) { const d = Math.hypot(p.x - region.x, p.z - region.z); if (d < best) { best = d; start = k } }
  const { prev } = graphDijkstra(adj, start)
  if (inner !== start && !prev.has(inner)) return []
  const path = [inner]
  while (path[0] !== start) path.unshift(prev.get(path[0]))
  const leg = []
  for (let i = 1; i < path.length; i++) { const sp = span(path[i - 1], path[i]); if (sp) leg.push(sp) }
  const con = span(inner, inner === ka ? kb : ka)
  if (con) {   // the connector, to the camp's own stop on it
    const pts = con.e.points, cum = con.e.polyCum
    let bd = Infinity, sc = con.s1
    for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i].x - camp.roadX, pts[i].z - camp.roadZ); if (d < bd) { bd = d; sc = cum[i] } }
    leg.push({ ...con, s1: sc })
  }
  return leg
}

/** Volume [m³] of a closed triangle mesh (non-indexed): the signed tetrahedra to the origin, summed. */
function meshVolume (geo) {
  const a = geo.attributes.position.array
  let v = 0
  for (let i = 0; i < a.length; i += 9) {
    v += a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) - a[i + 1] * (a[i + 3] * a[i + 8] - a[i + 5] * a[i + 6]) + a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6])
  }
  return Math.abs(v) / 6
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0)

export class BossSlide {
  /** @param {{debris, scene, road: () => object, heightAt: (x:number, z:number) => number}} deps */
  constructor ({ debris, engine, scene, road, heightAt }, params = BOSS) {
    this._debris = debris; this._eng = engine; this._scene = scene; this._road = road; this._heightAt = heightAt; this.P = params
    this._mat = null
    const rng = mulberry32(0xb055)
    const mat = this._mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
    this._kinds = params.sizeR.map((r, i) => {
      const geo = rockGeo(r, rng, params.axisScale)
      const kind = `bossRock${i}`
      // The mass is the DRAWN rock's (granite × its volume), not the 12-point hull's (which sits inside it, 75–100 % of it).
      debris.load(kind, { template: new THREE.Mesh(geo, mat), hull: thinHull(geo.attributes.position.array, params.hullPts),
        massKg: SLIDE.density * meshVolume(geo), friction: SLIDE.friction, restitution: SLIDE.restitution, hazard: true })
      return kind
    })
    debris.load('bossCharge', { template: new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.12),
      new THREE.MeshLambertMaterial({ color: 0xc8321e, flatShading: true })), massKg: params.chargeKg, friction: 0.6, restitution: 0.1 })
    this.rocks = new Map()     // body → size index
    this.flights = []          // [{ body, t }] charges in the air
    this.charges = 0
    this.blasts = 0
    this.cooldown = 0          // s until the next throw is allowed (DEC-496)
    this.shoulders = []        // [{ x, y, z, c, nx, nz, hx, tris (world), R, mesh, p0 }] the static shoulder rocks
    this.shoulderBody = null   // their one static engine body
    this._flash = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, depthWrite: false }))
    this._flash.visible = false; this._flashT = 0
    scene.add(this._flash)
  }

  get active () { return this.rocks.size > 0 || this.flights.length > 0 }

  /** Wheel contacts with the shoulder rocks, appended to `hits` (main.js queryContacts `extra`; prop-system.js's shape). */
  wheelContacts (cx, cy, cz, r, hits) {
    for (const k of this.shoulders) {
      const dx = cx - k.x, dy = cy - k.y, dz = cz - k.z, cull = r + k.R
      if (dx * dx + dy * dy + dz * dz >= cull * cull) continue
      const h = sphereVsMesh(cx, cy, cz, r, k.tris)   // world-space triangles: the rock may be tilted
      if (!h) continue
      const t = r - h.depth
      hits.push({ normal: new THREE.Vector3(h.nx, h.ny, h.nz), depth: h.depth, contactPoint: new THREE.Vector3(cx - h.nx * t, cy - h.ny * t, cz - h.nz * t) })
    }
  }

  /**
   * The static rocks on both shoulders at arc `s` of run `e`: from the asphalt edge outward, long axis across the road,
   * shoulderN a side. Each lies ON the ground's slope (tilted to the plane through its footprint, then lowered until no
   * corner of that footprint is under it, and sunk shoulderSinkM): set level, one on a steep bank was buried whole by
   * its own low corner (the proof's map). One static body; each rock a triangle mesh of its drawn faces, in world space.
   */
  _buildShoulders (e, s, rng) {
    const P = this.P, half = P.widthM / 2, H = this._heightAt
    const q = runAt(e.points, e.polyCum, s), nx = -q.tz, nz = q.tx, tx = q.tx, tz = q.tz   // the road's left normal, tangent
    const yaw = new THREE.Quaternion().setFromAxisAngle(_y, Math.atan2(-nz, nx))            // local +x (the long axis) → the normal
    this.shoulderBody = this._eng.createBody({ type: 'static', position: { x: 0, y: 0, z: 0 }, userData: { kind: 'prop' } })
    const up = new THREE.Vector3(), v = new THREE.Vector3()
    for (const sg of [1, -1]) {
      let c = sg * (half - P.shoulderInM), prev = 0
      for (let k = 0; k < P.shoulderN; k++) {
        const geo = rockGeo(P.shoulderR, rng, P.axisScale)
        const bb = geo.boundingBox, hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2
        c += sg * (k ? 0.7 * (prev + hx) : hx); prev = hx
        const p = runAt(e.points, e.polyCum, s + (rng() - 0.5) * 0.6)
        const x = p.x + nx * c, z = p.z + nz * c, g0 = H(x, z)
        const at = (a, b) => H(x + nx * a + tx * b, z + nz * a + tz * b)
        const sn = (at(hx, 0) - at(-hx, 0)) / (2 * hx), st = (at(0, hz) - at(0, -hz)) / (2 * hz)   // the footprint's plane
        let drop = 0
        for (const [a, b] of [[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) drop = Math.min(drop, at(a, b) - (g0 + sn * a + st * b))
        up.set(-(sn * nx + st * tx), 1, -(sn * nz + st * tz)).normalize()
        const rot = new THREE.Quaternion().setFromUnitVectors(_y, up).multiply(yaw)
        const ctr = new THREE.Vector3(x, g0 + drop, z).addScaledVector(up, hy - P.shoulderSinkM)
        const loc = geo.attributes.position.array, n = loc.length / 3
        const tris = new Float32Array(loc.length), idx = new Uint32Array(n)
        for (let i = 0; i < n; i++) {   // local → world, as the mesh's own quaternion and position do
          v.fromArray(loc, i * 3).applyQuaternion(rot).add(ctr).toArray(tris, i * 3)
          idx[i] = i
        }
        this._eng.addMesh(this.shoulderBody, tris, idx, { friction: 0.8, restitution: 0 })   // terrain-physics.js PropPhysics' granite
        const mesh = new THREE.Mesh(geo, this._mat)
        mesh.position.copy(ctr); mesh.quaternion.copy(rot)
        mesh.receiveShadow = true   // as the loose rocks (debris.js): shaded, casting none
        this._scene.add(mesh)
        this.shoulders.push({ x: ctr.x, y: ctr.y, z: ctr.z, c, nx, nz, hx, tris, R: Math.hypot(hx, hy, hz), mesh, p0: ctr.clone() })
      }
    }
  }

  /**
   * Build the slide on the road ahead of `truck` ({x, z, fx, fz}: position and forward on the ground plane) and issue the
   * charges. Any earlier slide is cleared first. Rocks drop from a sphere-stacked heap and settle under gravity.
   * @returns {{x:number,z:number,tx:number,tz:number,s0:number,len:number,n:number,e:object,dir:number}|null} the slide's centre and road
   *   tangent, its run `e` and travel sense `dir` along it (s0 and len are on that run's arc), or null off-road.
   */
  build (truck, seed = 1) {
    const on = runNear(this._road(), { x: truck.x, z: truck.z, vx: truck.fx, vz: truck.fz })
    return on && this.buildOn(on.e, on.s + on.dir * this.P.aheadM, on.dir, seed)
  }

  /** The slide with its near face at arc `s0` of run `e`, its heap running on in travel sense `dir` (build()'s result). */
  buildOn (e, s0, dir, seed = 1) {
    this.clear()
    const road = this._road(), P = this.P, rng = mulberry32(seed)
    const tot = P.sizeW.reduce((a, b) => a + b, 0)
    const picks = Array.from({ length: P.rocks }, () => { let u = rng() * tot; let i = 0; while ((u -= P.sizeW[i]) >= 0 && i < 6) i++; return i })
    // Heap length from the bounding spheres' volume over width × depth (the research's heap).
    const len = Math.max(3, picks.reduce((a, i) => a + 4.19 * P.sizeR[i] ** 3, 0) / (P.widthM * P.depthM))
    const placed = []
    this._buildShoulders(e, s0 + dir * len / 2, rng)
    for (const i of picks) {
      const r = P.sizeR[i], along = rng() * len, across = (rng() - 0.5) * (P.widthM - 2 * P.shoulderInM - 2 * r)
      const q = runAt(e.points, e.polyCum, s0 + dir * along)
      const x = q.x - q.tz * across, z = q.z + q.tx * across
      let y = (road.sampleRoadTopY?.(x, z) ?? this._heightAt(x, z)) + r * P.axisScale[1] + 0.02
      for (const o of placed) {   // sit on whatever is already below (bounding spheres)
        const d2 = (o.x - x) ** 2 + (o.z - z) ** 2, rr = o.r + r + 0.02
        if (d2 < rr * rr) y = Math.max(y, o.y + Math.sqrt(rr * rr - d2))
      }
      placed.push({ x, y, z, r })
      _q.setFromAxisAngle(_y, rng() * Math.PI * 2)   // lying flat (tall axis up), any yaw
      this._spawnRock(i, { x, y, z }, { x: 0, y: 0, z: 0 }, _q)
    }
    this.charges = P.charges
    const m = runAt(e.points, e.polyCum, s0 + dir * len / 2)
    return { x: m.x, z: m.z, tx: m.tx * dir, tz: m.tz * dir, s0, len, n: this.rocks.size, e, dir }
  }

  _spawnRock (size, p, v, q) {
    const h = this._debris.spawn(this._kinds[size], p, v, { spin: { x: 0, y: 0, z: 0 }, quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, pinned: true })
    if (h) this.rocks.set(h, size)
    return h
  }

  /** Throw one charge from `p` at velocity `v` (world, m and m/s). False when none are left, no slide stands, or the
   *  last throw was under BOSS.cooldownS ago (`cooldown` says how long is left). */
  throwCharge (p, v) {
    if (this.charges <= 0 || !this.rocks.size || this.cooldown > 0) return false
    const body = this._debris.spawn('bossCharge', p, v, { pinned: true })
    if (!body) return false
    this.charges--
    this.cooldown = this.P.cooldownS
    this.flights.push({ body, t: 0 })
    return true
  }

  /** One frame: charges in flight go off on their first touch (once armed) or at the fuse; the flash fades. */
  update (dt) {
    this.cooldown = Math.max(0, this.cooldown - dt)
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]
      f.t += dt
      if (!(f.t >= this.P.fuseS || (f.t >= this.P.armS && this._debris.touching(f.body)))) continue
      this._debris.pose(f.body, _p, _q)
      this._debris.remove([f.body])
      this.flights.splice(i, 1)
      this.detonate({ x: _p.x, y: _p.y, z: _p.z })
    }
    if (this._flash.visible) {
      this._flashT += dt
      const k = this._flashT / 0.3
      this._flash.scale.setScalar(this.P.blastR * Math.min(1, 0.3 + k))
      this._flash.material.opacity = Math.max(0, 1 - k)
      if (k >= 1) this._flash.visible = false
    }
  }

  /**
   * A charge goes off at `c`. Distances are to a rock's SURFACE (centre distance − its long semi-axis).
   * Within directR: a small rock is deleted, a large one splits into two of the next size down along its long axis.
   * Then every rock within blastR (the new pieces too) takes an impulse K · πr² · (1 − d/blastR) away from `c`:
   * pressure on its cross-section, so a big rock moves less than a small one.
   */
  detonate (c) {
    const P = this.P
    this.blasts++
    const near = []
    for (const [h, size] of this.rocks) {
      this._debris.pose(h, _p, _q)
      const d = Math.hypot(_p.x - c.x, _p.y - c.y, _p.z - c.z) - P.sizeR[size]
      if (d < P.blastR) near.push({ h, size, d, p: _p.clone(), q: _q.clone() })
    }
    const pushed = []
    for (const r of near) {
      if (r.d >= P.directR) { pushed.push(r); continue }
      this._debris.remove([r.h]); this.rocks.delete(r.h)
      if (r.size <= P.smallMax) continue
      // ponytail: the two pieces overlap inside the parent's outline; the engine pushes them apart as part of the burst.
      _ax.set(P.sizeR[r.size] / 2, 0, 0).applyQuaternion(r.q)
      for (const s of [1, -1]) {
        const p = { x: r.p.x + s * _ax.x, y: r.p.y + s * _ax.y, z: r.p.z + s * _ax.z }
        const h = this._spawnRock(r.size - 1, p, { x: 0, y: 0, z: 0 }, r.q)
        if (h) pushed.push({ h, size: r.size - 1, d: Math.max(0, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z) - P.sizeR[r.size - 1]), p: new THREE.Vector3(p.x, p.y, p.z) })
      }
    }
    for (const r of pushed) {
      const dx = r.p.x - c.x, dy = r.p.y - c.y, dz = r.p.z - c.z, l = Math.hypot(dx, dy, dz) || 1
      const J = P.blastK * Math.PI * P.sizeR[r.size] ** 2 * Math.max(0, 1 - r.d / P.blastR) / l
      this._debris.impulse(r.h, { x: J * dx, y: J * dy, z: J * dz }, r.p)
    }
    this._flash.position.set(c.x, c.y, c.z); this._flash.visible = true; this._flashT = 0
    this._flash.scale.setScalar(P.blastR * 0.3); this._flash.material.opacity = 1
  }

  /** Every rock and charge gone. */
  clear () {
    this._debris.remove([...this.rocks.keys(), ...this.flights.map(f => f.body)])
    this.rocks.clear(); this.flights.length = 0; this.charges = 0; this.cooldown = 0; this._flash.visible = false
    if (this.shoulderBody !== null) this._eng.destroyBody(this.shoulderBody)
    for (const k of this.shoulders) { this._scene.remove(k.mesh); k.mesh.geometry.dispose() }
    this.shoulders = []; this.shoulderBody = null
  }
}
