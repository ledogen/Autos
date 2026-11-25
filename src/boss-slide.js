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
 * triangles for the wheels through wheelContacts (main.js queryContacts `extra`, prop-collider.js sphereVsMeshInstance) —
 * MESH == PHYSICS. The engine instance is HANDED in (as terrain-physics.js is); nothing here imports the adapter. A throw
 * waits BOSS.cooldownS after the last one.
 */

import * as THREE from 'three'
import { rockGeo, runAt, runNear, SLIDE } from './rockslide.js'
import { thinHull } from './debris.js'
import { mulberry32 } from './seed.js'
import { sphereVsMeshInstance } from './props/prop-collider.js'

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
  shoulderN: 3,                     // [DEFAULT] per shoulder at least: asphalt edge → ~13 m out
  shoulderMax: 8,                   // [DEFAULT] and on, while the ground past the last one is open, up to this many (~22 m out)
  shoulderInM: 0.6,                 // the first one's road face this far inside the asphalt edge (the pile thins at the edge);
                                    // the heap drops this much narrower, so no loose rock is born inside one
  shoulderGrade: Math.tan(30 * Math.PI / 180),   // ground this steep within 2 m past the last rock closes the way round
  shoulderSinkM: 0.25,              // set this far into the lowest ground under it, so no edge floats on a cross slope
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
    this.shoulders = []        // [{ x, y, z, c, nx, nz, hx, rotY, tris, R, mesh, p0 }] the static shoulder rocks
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
      const h = sphereVsMeshInstance(cx, cy, cz, r, k.tris, k.x, k.y, k.z, k.rotY, 1)
      if (!h) continue
      const t = r - h.depth
      hits.push({ normal: new THREE.Vector3(h.nx, h.ny, h.nz), depth: h.depth, contactPoint: new THREE.Vector3(cx - h.nx * t, cy - h.ny * t, cz - h.nz * t) })
    }
  }

  /** Is the ground within 2 m outward of lateral offset `c` (side `sg`) drivable, i.e. never as steep as shoulderGrade? */
  _openPast (q, nx, nz, c, sg) {
    let h0 = this._heightAt(q.x + nx * c, q.z + nz * c)
    for (let d = 0.5; d <= 2; d += 0.5) {
      const cc = c + sg * d, h = this._heightAt(q.x + nx * cc, q.z + nz * cc)
      if (Math.abs(h - h0) / 0.5 >= this.P.shoulderGrade) return false
      h0 = h
    }
    return true
  }

  /**
   * The static rocks on both shoulders at arc `s` of run `e`: from the asphalt edge outward, long axis across the road,
   * each sunk into the lowest ground under its footprint; shoulderN of them, then more while the ground past the last
   * is open (no hillside face or drop to close the way round), up to shoulderMax. One static body; each rock a triangle mesh of its drawn faces.
   */
  _buildShoulders (e, s, rng) {
    const P = this.P, half = P.widthM / 2
    const q = runAt(e.points, e.polyCum, s), nx = -q.tz, nz = q.tx   // the road's left normal
    const rotY = Math.atan2(-nz, nx)                                  // local +x (the long axis) → the normal
    this.shoulderBody = this._eng.createBody({ type: 'static', position: { x: 0, y: 0, z: 0 }, userData: { kind: 'prop' } })
    const cy = Math.cos(rotY), sy = Math.sin(rotY)
    for (const sg of [1, -1]) {
      let c = sg * (half - P.shoulderInM), prev = 0
      for (let k = 0; k < P.shoulderMax && (k < P.shoulderN || this._openPast(q, nx, nz, c + sg * prev, sg)); k++) {
        const geo = rockGeo(P.shoulderR, rng, P.axisScale)
        const bb = geo.boundingBox, hx = (bb.max.x - bb.min.x) / 2, hy = (bb.max.y - bb.min.y) / 2, hz = (bb.max.z - bb.min.z) / 2
        c += sg * (k ? 0.7 * (prev + hx) : hx); prev = hx
        const ts = (rng() - 0.5) * 0.6, p = runAt(e.points, e.polyCum, s + ts)
        const x = p.x + nx * c, z = p.z + nz * c
        let g = Infinity
        for (const [a, b] of [[0, 0], [hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz]]) g = Math.min(g, this._heightAt(x + nx * a + q.tx * b, z + nz * a + q.tz * b))
        const y = g + hy - P.shoulderSinkM
        const tris = geo.attributes.position.array, n = tris.length / 3
        const pos = new Float32Array(tris.length), idx = new Uint32Array(n)
        for (let i = 0; i < n; i++) {   // local → world exactly as sphereVsMeshInstance and the mesh's rotation.y do
          const lx = tris[i * 3], ly = tris[i * 3 + 1], lz = tris[i * 3 + 2]
          pos[i * 3] = x + lx * cy + lz * sy; pos[i * 3 + 1] = y + ly; pos[i * 3 + 2] = z - lx * sy + lz * cy
          idx[i] = i
        }
        this._eng.addMesh(this.shoulderBody, pos, idx, { friction: 0.8, restitution: 0 })   // terrain-physics.js PropPhysics' granite
        const mesh = new THREE.Mesh(geo, this._mat)
        mesh.position.set(x, y, z); mesh.rotation.y = rotY
        mesh.receiveShadow = true   // as the loose rocks (debris.js): shaded, casting none
        this._scene.add(mesh)
        this.shoulders.push({ x, y, z, c, nx, nz, hx, rotY, tris, R: Math.hypot(hx, hy, hz), mesh, p0: mesh.position.clone() })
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
    this.clear()
    const road = this._road(), on = runNear(road, { x: truck.x, z: truck.z, vx: truck.fx, vz: truck.fz })
    if (!on) return null
    const { e, dir } = on
    const P = this.P, rng = mulberry32(seed)
    const tot = P.sizeW.reduce((a, b) => a + b, 0)
    const picks = Array.from({ length: P.rocks }, () => { let u = rng() * tot; let i = 0; while ((u -= P.sizeW[i]) >= 0 && i < 6) i++; return i })
    // Heap length from the bounding spheres' volume over width × depth (the research's heap).
    const len = Math.max(3, picks.reduce((a, i) => a + 4.19 * P.sizeR[i] ** 3, 0) / (P.widthM * P.depthM))
    const s0 = on.s + dir * P.aheadM, placed = []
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
