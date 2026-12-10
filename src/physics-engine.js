/**
 * src/physics-engine.js — the FEAT-48 physics engine ADAPTER SEAM.
 *
 * The one module allowed to import the vendored Box3D bindings (vendor/box3d/).
 * Everything else — physics.js, terrain colliders, debris, gates — talks to the
 * PhysicsEngine class below. NO engine type may leak past this file: bodies are
 * opaque integer handles, vectors are plain {x,y,z} objects, quaternions plain
 * {x,y,z,w}. That containment is the whole point (the chosen backend is v0.1.x —
 * being wrong about it must cost a week of adapter work, not a rewrite; swapping
 * to Rapier touches only this file). Verifiable by grep: `b3` appears nowhere
 * outside this module and its vendored import.
 *
 * The adapter is also the documentation: there is no LLM training data for
 * Box3D, so every method states its engine-call mapping inline.
 *
 * Lifecycle: `await createPhysicsEngine()` once (async — WASM init, ~15 ms);
 * every call after that is synchronous, which is what keeps the pure-node gates'
 * synchronous stepPhysics loops working.
 *
 * Units: SI (m, kg, s). Y-up, same world frame as the rest of the game.
 * Determinism: worker count is pinned to 0 (single-threaded stepping) — the
 * Phase 0 hash (test/box3d-determinism.expected) was recorded that way.
 */

import Box3DFactory from '../vendor/box3d/dist/box3d.mjs'

/** Collision groups (categoryBits). Filters are plain bigints at the seam. */
export const GROUP_TERRAIN = 1n << 0n   // streamed heightfield tiles + lab ground
export const GROUP_CHASSIS = 1n << 1n   // the vehicle body
export const GROUP_DEBRIS  = 1n << 2n   // dynamic props (barrels, rocks)
export const GROUP_STATIC  = 1n << 3n   // static props / POI solids
export const GROUP_ROAD    = 1n << 4n   // the road deck: ribbon tiles, pads, bores (FEAT-193: the body grips it at its own μ)
export const GROUP_ALL     = 0xffffffffffffffffn

/** Category bits as a 32-bit number. Every real group is a single low bit and GROUP_ALL is all
 *  ones, so the low half is exact — and `&` on numbers is far cheaper than on BigInts, which
 *  matters in the per-shape filter test below. */
function _group32 (group) { return Number(BigInt.asUintN(32, group ?? GROUP_STATIC)) }

/** Obstacle size reported to the tire model as `sizeR`. NOT the same thing as _specReach: this is
 *  a feel parameter the tire envelope consumes, so a sphere reports its own radius and ignores any
 *  body-local offset, and shapes with no pair test wired report nothing (contactSphere falls back
 *  to 0.3). Changing these values changes how the tire climbs obstacles. */
function _specSizeR (spec) {
  if (!spec) return undefined
  switch (spec.shape) {
    case 'sphere': return spec.radius
    case 'cylinder': return Math.hypot(spec.radius, spec.height / 2 + Math.abs(spec.yOffset))
    case 'hull': {
      let m = 0
      const p = spec.positions
      for (let i = 0; i < p.length; i += 3) m = Math.max(m, Math.hypot(p[i], p[i + 1], p[i + 2]))
      return m
    }
    default: return undefined
  }
}

/** Bounding radius of a collider about its BODY origin — the cheap reject in contactSphere. */
function _specReach (spec) {
  if (!spec) return Infinity
  switch (spec.shape) {
    case 'box': return Math.hypot(spec.halfExtents.x, spec.halfExtents.y, spec.halfExtents.z)
    case 'sphere': return spec.radius + Math.hypot(spec.offset.x, spec.offset.y, spec.offset.z)
    case 'capsule': return spec.radius +
      Math.max(Math.hypot(spec.p1.x, spec.p1.y, spec.p1.z), Math.hypot(spec.p2.x, spec.p2.y, spec.p2.z))
    case 'cylinder': return Math.hypot(spec.radius, spec.height / 2 + Math.abs(spec.yOffset))
    case 'hull': {
      let m = 0
      const p = spec.positions
      for (let i = 0; i < p.length; i += 3) m = Math.max(m, Math.hypot(p[i], p[i + 1], p[i + 2]))
      return m
    }
    default: return Infinity   // mesh / heightfield — contactSphere skips those bodies outright
  }
}

/** A collider's extent along the BODY-LOCAL unit direction l, about the body origin, into _span
 *  ([min, max]) — contactSphere's slab test (BUG-165) — and the body-local points that reach each
 *  end into _spanLo / _spanHi, where a sidewall contact lands (BUG-176). Only the shapes that query
 *  has a pair test for; a cylinder is bounded by its round section (its polygon never reaches past
 *  it, so its extreme point is the circle's, at most 3.5 % outside a 12-gon's). */
const _span = [0, 0], _spanLo = { x: 0, y: 0, z: 0 }, _spanHi = { x: 0, y: 0, z: 0 }
function _specSpan (spec, l) {
  switch (spec.shape) {
    case 'sphere': {
      const o = spec.offset, r = spec.radius
      const c = o.x * l.x + o.y * l.y + o.z * l.z
      _span[0] = c - r; _span[1] = c + r
      _spanLo.x = o.x - r * l.x; _spanLo.y = o.y - r * l.y; _spanLo.z = o.z - r * l.z
      _spanHi.x = o.x + r * l.x; _spanHi.y = o.y + r * l.y; _spanHi.z = o.z + r * l.z
      return _span
    }
    case 'cylinder': {   // axis = local y, from yOffset to yOffset + height
      const c = (spec.yOffset + spec.height / 2) * l.y
      const sxz = Math.sqrt(Math.max(0, 1 - l.y * l.y))
      const e = spec.height / 2 * Math.abs(l.y) + spec.radius * sxz
      _span[0] = c - e; _span[1] = c + e
      const kx = sxz > 1e-9 ? spec.radius * l.x / sxz : 0, kz = sxz > 1e-9 ? spec.radius * l.z / sxz : 0
      const yTop = spec.yOffset + spec.height, yBot = spec.yOffset
      _spanHi.x = kx; _spanHi.y = l.y >= 0 ? yTop : yBot; _spanHi.z = kz
      _spanLo.x = -kx; _spanLo.y = l.y >= 0 ? yBot : yTop; _spanLo.z = -kz
      return _span
    }
    case 'hull': {   // the points it was built from span what their hull spans
      const p = spec.positions
      let lo = Infinity, hi = -Infinity, iLo = 0, iHi = 0
      for (let i = 0; i < p.length; i += 3) {
        const d = p[i] * l.x + p[i + 1] * l.y + p[i + 2] * l.z
        if (d < lo) { lo = d; iLo = i }
        if (d > hi) { hi = d; iHi = i }
      }
      _span[0] = lo; _span[1] = hi
      _spanLo.x = p[iLo]; _spanLo.y = p[iLo + 1]; _spanLo.z = p[iLo + 2]
      _spanHi.x = p[iHi]; _spanHi.y = p[iHi + 1]; _spanHi.z = p[iHi + 2]
      return _span
    }
    default:   // no pair test either — contactSphere skips it after this
      _span[0] = -Infinity; _span[1] = Infinity
      return _span
  }
}

let _b3 = null            // the loaded engine module — module-private, never exported

// How far a welded body may drift off its weld before _projectWelds puts it back [m]. The weld holds 1.6 mm
// over road dips at speed; only the swept-collision clamp drifts it by centimeters. [DEFAULT]
const WELD_SLOP = 0.01

// maxContactImpulse's no-contact answer: shared and frozen, so a step with nothing touching allocates nothing.
const NO_CONTACT = Object.freeze({ impulse: 0, point: null, normal: null })

// BUG-317: the step runs as this many collide+solve passes of dt/SPLIT_PASSES while a loose body is near a sweeper
// (step()). Measured on the wedge harness: 4 passes lose 0.0–0.8 steps of travel per prop hit, 2 passes 0.8–2.2,
// one pass (no split) 1.1–3.9. [DEFAULT]
const SPLIT_PASSES = 4
// How far beyond its own travel this step a sweeper looks for a loose body [m]: one step of a prop closing at
// 15 m/s. A body arriving faster than this costs at most one unsplit step's park, as before the split. [DEFAULT]
const SPLIT_MARGIN = 0.25

/**
 * Rotate a plain {x,y,z} by a quaternion given as [x,y,z,w]. Local to this module so the adapter
 * stays dependency-free (it imports nothing but the engine); the standard v' = q·v·q* expanded.
 */
function _rotateByQuat (v, q) {
  const [qx, qy, qz, qw] = q
  const ix =  qw * v.x + qy * v.z - qz * v.y
  const iy =  qw * v.y + qz * v.x - qx * v.z
  const iz =  qw * v.z + qx * v.y - qy * v.x
  const iw = -qx * v.x - qy * v.y - qz * v.z
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  }
}

// The IN-FLIGHT load, not just the finished one. `if (!_b3) _b3 = await Box3DFactory()` is idempotent
// for SEQUENTIAL callers and quietly broken for CONCURRENT ones: both see _b3 null, both instantiate
// the module, and the second assignment replaces the instance the first caller's world was created
// in. Every later _b3.* call then addresses the wrong module — bodies vanish from their world, ids
// resolve to garbage, and b3World_Step spins on it. FEAT-41's menu stage is the first thing to call
// this concurrently with main.js's own boot, which is how it surfaced. Cache the PROMISE so both
// callers await one load and end up on one module.
let _b3Loading = null

/** Load the engine WASM once. Idempotent, including under concurrent callers. */
export async function initPhysicsEngine () {
  if (!_b3) {
    _b3Loading ??= Box3DFactory()
    _b3 = await _b3Loading
  }
  return true
}

/**
 * A physics world. Construct via `createPhysicsEngine()` (async) — the class
 * itself is synchronous and assumes the WASM module is loaded.
 */
export class PhysicsEngine {
  constructor ({ gravity = { x: 0, y: -9.81, z: 0 } } = {}) {
    if (!_b3) throw new Error('physics-engine: call initPhysicsEngine() first')
    const wd = _b3.b3DefaultWorldDef()
    wd.gravity = [gravity.x, gravity.y, gravity.z]
    wd.workerCount = 0                     // determinism: single-threaded solver
    // Below this approach speed contacts are fully plastic (no bounce) — carries the tuned
    // BUG-27-era REST_VEL_THRESHOLD (physics.js) into the engine so resting contact can't jitter.
    wd.restitutionThreshold = 1.0
    this._world = _b3.b3CreateWorld(wd)

    this._bodies = new Map()               // handle → { id (b3BodyId), shapes: b3ShapeId[], userData }
    this._dynamic = new Map()              // the isDynamic subset of _bodies, same records and order
    this._movers = new Map()               // _bodyKey(id) → record, every non-static body: step()'s move events land here
    this._shapeToHandle = new Map()        // shapeId.index1<<21|generation-ish key → body handle
    this._nextHandle = 1
    this._welds = new Map()                // weld joint → [handleA, handleB, B's position and rotation in A's frame] (destroyBody clears both)
    this._carriers = new Set()             // BUG-279: body records with riders (ride()): step() carries them through a swept-collision park
    this._sweepers = new Set()             // BUG-317: dynamic bodies created as bullets (the chassis): step() splits near them
    this._forces = []                      // BUG-317: this step's applied forces and torques, replayed on each split pass
    this._passMoved = []                   // BUG-317: the bodies one split pass moved (its move events)
    this._passPts = new Map()              // BUG-317: body record → Map(point key → contact point) of the earlier passes
    this._split = false                    // BUG-317: the last step ran in passes: the contact readers add _passPts
    this._ptPool = []; this._pts = []      // _contactPoints' reused point objects and its answer
    this._sFilter = _b3.b3DefaultQueryFilter()   // _looseNearSweeper's broad phase (its own: _qFilter's bits stay put)
    this._heightfields = new Map()         // handle → b3HeightFieldData (owned, freed on destroy)
    this._meshDatas = new Map()            // handle → b3MeshData[] (owned, freed on destroy)
    // Hull data and the tire size hint live on the BODY RECORD, indexed by shape slot — they used
    // to be shapeKey-keyed Maps, which is precisely the surface BUG-60/61/62 all failed on: entries
    // outliving their shape, or colliding with a recycled slot's key. Per-slot storage dies with the
    // body and cannot alias. (_shapeToHandle has to stay a Map: engine contact callbacks hand us a
    // shape id and nothing else.)

    // Scratch out-params — the bindings write into caller-provided arrays; reuse
    // to keep the per-frame allocation at zero on the hot read paths.
    this._v = [0, 0, 0]; this._w = [0, 0, 0]
    this._rev = 0                          // bumped on body create/destroy — debug viz change detection
    this._events = _b3.createEventsBuffer()   // refilled every step (getEvents): its body move events bump poseRev
    this._moveEv = _b3.createBodyMoveEvent()
    // FEAT-326: contactSphere's broad phase. One filter and one callback, reused: the query lists shape ids into _cand.
    this._qFilter = _b3.b3DefaultQueryFilter()
    this._qFilter.categoryBits = GROUP_ALL     // the engine also tests shape.maskBits & query.categoryBits: pass every shape
    this._qBox = [0, 0, 0, 0, 0, 0]
    this._cand = []
    this._candCb = (shapeId) => {
      const h = this._shapeToHandle.get(this._shapeKey(shapeId))
      if (h !== undefined) this._cand.push(h)
      return true
    }
  }

  /**
   * Advance the world by dt with the given solver substep count. Synchronous.
   *
   * BUG-317: while a loose body is near a sweeper (the chassis, a bullet), the step runs as SPLIT_PASSES
   * collide+solve passes of dt/SPLIT_PASSES, the substeps shared out between them. The sweeper's swept collision
   * parks it at the moment it would hit a loose body and drops the rest of the step; against a prop it parks
   * again on each of the next 1–3 steps (measured: 1.1–3.9 steps of travel lost per hit, the truck standing still
   * on screen, the owner's micro-stutter). The sweep stays on for every body (exempting a touching prop lets the
   * truck sink 4–6 cm into a tipping drum and run it over), so a park now costs at most one pass, and the contact
   * between the two is re-detected four times as often.
   * Per pass: the forces applied since the last step are applied again (the engine clears them after each step),
   * each pass's move events bump poseRev, riders are carried and welds projected, and each earlier pass's contact
   * impulses are kept so maxContactImpulse / contactImpulseOn report the whole step (_contactPoints).
   * Our vehicle model (tires, struts) still runs once per step, its forces held over the step as before.
   * Nothing near: one pass, bit for bit the engine's step.
   */
  step (dt, substeps = 4) {
    const n = this._sweepers.size && this._looseNearSweeper(dt) ? SPLIT_PASSES : 1
    this._split = n > 1
    this._passPts.clear()
    for (let pass = 0; pass < n; pass++) {
      if (pass) this._replayForces()
      if (n === 1) _b3.b3World_Step(this._world, dt, substeps)
      else _b3.b3World_Step(this._world, dt / n, Math.max(1, Math.round(substeps / n)))
      // FEAT-326: the engine lists every body that moved this step (each awake body, plus the step one falls asleep in).
      // Only those poses are stale (see _bodyXf), so a resting pile costs no per-body work here or in debris.js.
      _b3.getEvents(this._events, this._world)
      const keep = pass < n - 1
      if (keep) this._passMoved.length = 0
      for (let i = 0, m = _b3.getNumBodyMoveEvents(this._events); i < m; i++) {
        const ev = _b3.getBodyMoveEventAt(this._moveEv, this._events, i)
        const rec = this._movers.get(this._bodyKey(ev.bodyId))
        if (!rec) continue
        rec.poseRev++
        if (keep) this._passMoved.push(rec)
        // BUG-279: the move event holds the pose the step SOLVED, before the swept-collision park (measured: a parked
        // chassis' event is the full step, its GetTransform the park). A carrier keeps it for _carryRiders.
        if (rec.riders) { rec.fullP[0] = ev.position[0]; rec.fullP[1] = ev.position[1]; rec.fullP[2] = ev.position[2]
          rec.fullQ[0] = ev.rotation[0]; rec.fullQ[1] = ev.rotation[1]; rec.fullQ[2] = ev.rotation[2]; rec.fullQ[3] = ev.rotation[3]
          rec.fullRev = rec.poseRev }
      }
      if (this._carriers.size) this._carryRiders()
      if (this._welds.size) this._projectWelds()
      if (keep) for (const rec of this._passMoved) this._keepPassPoints(rec)
    }
    this._forces.length = 0
  }

  /**
   * BUG-317: is a loose body (dynamic, not a bullet, not welded to it, and colliding with it by filter) inside a
   * sweeper's box grown by its travel this step plus SPLIT_MARGIN? Read-only: the engine state is untouched, so an
   * unsplit step stays bit for bit. Bed cargo is a bullet (debris.js flagCargo) and a bullet never sweeps a bullet,
   * so it never splits the step; the wheel cores' filter does not see the chassis.
   */
  _looseNearSweeper (dt) {
    const box = this._qBox, f = this._sFilter, cand = this._cand
    for (const s of this._sweepers) {
      if (!s.bullet) continue
      _b3.b3Body_ComputeAABB(box, s.id)
      _b3.b3Body_GetLinearVelocity(this._v, s.id); _b3.b3Body_GetAngularVelocity(this._w, s.id)
      const r = 0.5 * Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2])
      const g = (Math.hypot(this._v[0], this._v[1], this._v[2]) + Math.hypot(this._w[0], this._w[1], this._w[2]) * r) * dt + SPLIT_MARGIN
      box[0] -= g; box[1] -= g; box[2] -= g; box[3] += g; box[4] += g; box[5] += g
      f.categoryBits = s.cat; f.maskBits = s.mask
      cand.length = 0
      _b3.b3World_OverlapAABB(this._world, box, f, this._candCb)
      for (const h of cand) {
        const o = this._dynamic.get(h)
        if (o && o !== s && !o.bullet && !s.weldedTo?.has(h)) return true
      }
    }
    return false
  }

  /** BUG-317: apply this step's recorded forces and torques again for the next split pass (step()). A force at a
   *  point goes on at the same BODY-LOCAL point, wherever the pass left the body. Asleep: left asleep, as the engine
   *  would have it. */
  _replayForces () {
    const q = this._forces
    for (let i = 0; i < q.length; i += 3) {
      const id = q[i].id, f = q[i + 1], p = q[i + 2]
      if (p === null) _b3.b3Body_ApplyForceToCenter(id, f, false)
      else if (p === 'torque') _b3.b3Body_ApplyTorque(id, f, false)
      else _b3.b3Body_ApplyForce(id, f, _b3.b3Body_GetWorldPoint(this._w, id, p), false)
    }
  }

  /** BUG-317: add one split pass's contact points of `rec` to _passPts, summing a point's impulse across passes
   *  (keyed by its shape pair and feature) and keeping its latest geometry. */
  _keepPassPoints (rec) {
    let kept = this._passPts.get(rec)
    for (const p of this._contactPoints(rec, true)) {
      if (!kept) this._passPts.set(rec, kept = new Map())
      const k = kept.get(p.key)
      const e = k ? Object.assign(k, p, { J: k.J + p.J }) : { ...p }
      e.mf = NaN   // its own manifold group in contactImpulseOn (NaN equals nothing)
      if (!k) kept.set(p.key, e)
    }
  }

  /**
   * Every manifold point of `rec`'s contacts, as reused objects: `mf` (which manifold), `other` (handle), `si` (our shape slot), `sg`
   * (−1 when we are shape A: the manifold normal points A→B), `nx..nz` the manifold normal, `ax..az` our anchor
   * (an offset from our centre, world axes), `J` the point's normal impulse this step. BUG-317: after a split step
   * each point's impulse is the sum over the passes and a point only an earlier pass saw is listed too, so the
   * readers see the whole step's impulses (a drum launched in pass 1 still lands its hit). `raw`: the engine's
   * last pass only, with a `key` per point (_keepPassPoints).
   */
  _contactPoints (rec, raw = false) {
    const out = this._pts, pool = this._ptPool
    out.length = 0
    if (!this._contactsBuf) this._contactsBuf = _b3.createContactsBuffer()
    const buf = _b3.getBodyContactData(this._contactsBuf, rec.id)
    const kept = raw || !this._split ? null : this._passPts.get(rec)
    const keyed = raw || kept
    const contact  = this._contactScratch  || (this._contactScratch  = _b3.createContact())
    const manifold = this._manifoldScratch || (this._manifoldScratch = _b3.createManifold())
    let mf = 0
    for (let i = 0, n = _b3.getNumContacts(buf); i < n; i++) {
      _b3.getContactAt(contact, buf, i)
      const kA = this._shapeKey(contact.shapeIdA), kB = this._shapeKey(contact.shapeIdB)
      // Which side of the pair is US: anchors are measured from that body, so the wrong one would offset
      // every point by the gap between the two bodies' centres.
      const aIsSelf = this._bodies.get(this._shapeToHandle.get(kA)) === rec
      const selfKey = aIsSelf ? kA : kB
      const other = this._shapeToHandle.get(aIsSelf ? kB : kA)
      let si = -1
      for (let s = 0; s < rec.shapes.length; s++) if (this._shapeKey(rec.shapes[s]) === selfKey) { si = s; break }
      for (let m = 0; m < contact.manifoldCount; m++) {
        _b3.getManifoldAt(manifold, contact, m)
        const nv = manifold.normal
        mf++
        for (let k = 0; k < manifold.pointCount; k++) {
          const pt = manifold.points[k], a = aIsSelf ? pt.anchorA : pt.anchorB
          const p = pool[out.length] || (pool[out.length] = {})
          p.mf = mf; p.other = other; p.si = si; p.sg = aIsSelf ? -1 : 1
          p.nx = nv[0] ?? nv.x; p.ny = nv[1] ?? nv.y; p.nz = nv[2] ?? nv.z
          p.ax = a[0] ?? a.x; p.ay = a[1] ?? a.y; p.az = a[2] ?? a.z
          p.J = pt.totalNormalImpulse
          p.key = keyed ? `${kA}:${kB}:${pt.featureId}:${pt.triangleIndex}` : null
          if (kept) { const e = kept.get(p.key); if (e) { p.J += e.J; e.used = true } }
          out.push(p)
        }
      }
    }
    if (kept) for (const e of kept.values()) { if (e.used) e.used = false; else out.push(e) }
    return out
  }

  /**
   * BUG-279: bodies riding a carrier lose the time the carrier's swept collision takes from it.
   *
   * The engine's swept (continuous) collision parks a fast body at its moment of impact inside the step and keeps
   * its velocity: the rest of the step is simply not traveled. Every other body travels the whole step. When the
   * chassis is parked (a belly strike on a crest, a bumper on a ditch lip, a landing), the loose load in the bed
   * travels on by the step the bed did not: measured headless at 27 m/s over a 0.5 m hump, 19 parked steps in a
   * row (the truck stood still on screen) while all 12 firewood bundles flew forward out of the bed, and the truck
   * then drove into them (the owner's report: "the car momentarily froze but the firewood in the bed kept moving").
   *
   * A rider is moved by the carrier's park: its pose goes from the solved carrier frame to the parked one, so it
   * ends the step where it sits in the bed after the solved step. Velocities are untouched (the engine keeps the
   * carrier's too). APPROXIMATION: the riders lose the same slice of time the engine's park takes from the carrier
   * — gravity's action on them over that slice (g·τ·dt, under 3 mm/s² of drift at τ = dt) and their own rotation
   * relative to the bed over it are dropped with it. Without a park the two poses are equal and nothing moves,
   * so an unparked step is bit-for-bit the engine's.
   */
  _carryRiders () {
    for (const c of this._carriers) {
      if (c.fullRev !== c.poseRev) continue   // the carrier did not move this step (asleep / disabled)
      this._bodyXf(c)
      const [fx, fy, fz] = c.fullP, [px, py, pz] = c.xfP
      const fq = c.fullQ, pq = c.xfQ
      if (fx === px && fy === py && fz === pz && fq[0] === pq[0] && fq[1] === pq[1] && fq[2] === pq[2] && fq[3] === pq[3]) continue
      // d = parked · solved⁻¹ (rotation part: pq · conj(fq))
      const [ax, ay, az, aw] = pq, bx = -fq[0], by = -fq[1], bz = -fq[2], bw = fq[3]
      const d = [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
      for (const r of c.riders) {
        this._bodyXf(r)
        const o = _rotateByQuat({ x: r.xfP[0] - fx, y: r.xfP[1] - fy, z: r.xfP[2] - fz }, d)
        const [rx, ry, rz, rw] = r.xfQ, [dx, dy, dz, dw] = d
        _b3.b3Body_SetTransform(r.id, [px + o.x, py + o.y, pz + o.z], [dw * rx + dx * rw + dy * rz - dz * ry,
          dw * ry - dx * rz + dy * rw + dz * rx, dw * rz + dx * ry - dy * rx + dz * rw, dw * rw - dx * rx - dy * ry - dz * rz])
        r.poseRev++
      }
    }
  }

  /**
   * BUG-279: `handle` rides `carrier` (a body handle) — or rides nothing (null). A rider is carried through the
   * carrier's swept-collision parks (_carryRiders). debris.js sets it on the cargo in the open bed, with the bullet flag.
   */
  ride (handle, carrier) {
    const r = this._bodies.get(handle), c = carrier == null ? null : this._bodies.get(carrier) ?? null
    if (!r || r.carrier === c) return
    if (r.carrier) { r.carrier.riders.delete(r); if (!r.carrier.riders.size) this._carriers.delete(r.carrier) }
    r.carrier = c
    if (!c) return
    if (!c.riders) { c.riders = new Set(); c.fullP = [0, 0, 0]; c.fullQ = [0, 0, 0, 1]; c.fullRev = -1 }
    c.riders.add(r); this._carriers.add(c)
  }

  /**
   * BUG-161: a weld is rigid, so B goes back where the weld holds it on A once it has drifted past WELD_SLOP.
   *
   * The engine's swept (continuous) collision treats the two bodies apart. The truck's chassis is a bullet:
   * when its sweep meets the ground inside a step (a body strike in a spin), the engine parks it at the moment
   * of impact with its velocity kept, while the welded load, swept on its own and touching nothing, makes the
   * whole step. The joint then reels it in over ~3 steps. Measured on the cargo soak (220 kg statue, chassis
   * sideways at 13 m/s, parked at 0.21 of its step): 174 mm off the seat, then 60, 20, 6. The load was drawn
   * jumping out of the bed, and the reel spread the strike's deceleration over 3 steps, so the fragile load
   * felt 3.3 g of it.
   *
   * Driven over dips the weld holds within 1.6 mm, so the slop never trips there. Velocity is left alone,
   * because the clamp keeps it too. A is the anchor: main.js welds the chassis as A and the load as B.
   */
  _projectWelds () {
    for (const w of this._welds.values()) {
      const a = this._bodies.get(w[0]), b = this._bodies.get(w[1])
      this._bodyXf(a); this._bodyXf(b)
      const r = _rotateByQuat(w[2], a.xfQ)
      const x = a.xfP[0] + r.x, y = a.xfP[1] + r.y, z = a.xfP[2] + r.z
      if ((x - b.xfP[0]) ** 2 + (y - b.xfP[1]) ** 2 + (z - b.xfP[2]) ** 2 < WELD_SLOP * WELD_SLOP) continue
      const [ax, ay, az, aw] = a.xfQ, [bx, by, bz, bw] = w[3]   // A's rotation · B's in A's frame
      _b3.b3Body_SetTransform(b.id, [x, y, z], [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])
      b.poseRev++
    }
  }

  // ── Bodies ────────────────────────────────────────────────────────────────

  /**
   * Create a body. type: 'static' | 'kinematic' | 'dynamic'.
   * Returns an opaque integer handle. `userData` is any JS value (never sent
   * to the engine) — retrieve with getUserData(handle).
   */
  createBody ({ type = 'dynamic', position = { x: 0, y: 0, z: 0 }, quaternion = { x: 0, y: 0, z: 0, w: 1 },
                linearVelocity = null, angularVelocity = null, linearDamping = 0, angularDamping = 0,
                canSleep = true, bullet = false, gravityScale = 1, userData = null } = {}) {
    const bd = _b3.b3DefaultBodyDef()
    bd.type = type === 'static' ? _b3.b3BodyType.b3_staticBody
      : type === 'kinematic' ? _b3.b3BodyType.b3_kinematicBody
        : _b3.b3BodyType.b3_dynamicBody
    bd.position = [position.x, position.y, position.z]
    bd.rotation = [quaternion.x, quaternion.y, quaternion.z, quaternion.w]
    if (linearVelocity) bd.linearVelocity = [linearVelocity.x, linearVelocity.y, linearVelocity.z]
    if (angularVelocity) bd.angularVelocity = [angularVelocity.x, angularVelocity.y, angularVelocity.z]
    bd.linearDamping = linearDamping
    bd.angularDamping = angularDamping
    bd.enableSleep = canSleep
    bd.isBullet = bullet
    bd.gravityScale = gravityScale
    const id = _b3.b3CreateBody(this._world, bd)
    const handle = this._nextHandle++
    // isStatic / isDynamic are fixed at creation (the adapter has no set-type call), so the
    // per-query filters read them here instead of asking the engine across the WASM boundary.
    const rec = { id, shapes: [], specs: [], userData,
      isStatic: type === 'static', isDynamic: type !== 'static' && type !== 'kinematic',
      groups: [], reach: [], hulls: [], sizeR: [],
      xfP: [0, 0, 0], xfQ: [0, 0, 0, 1], xfRev: -1, poseRev: 0,   // poseRev: bumped whenever the pose may have changed
      weldedTo: null, carrier: null, riders: null,   // Set of the handles welded to this one (createWeldJoint) — contactSphere's skipWeldedTo
      bullet, cat: 0n, mask: 0n }                   // BUG-317: the bullet flag, and the OR of its shapes' filter bits (_looseNearSweeper)
    this._bodies.set(handle, rec)
    if (bullet && rec.isDynamic) this._sweepers.add(rec)
    if (rec.isDynamic) this._dynamic.set(handle, rec)
    if (!rec.isStatic) this._movers.set(this._bodyKey(id), rec)
    this._rev++
    return handle
  }

  /** Destroy a body and everything attached to it. */
  destroyBody (handle) {
    const rec = this._bodies.get(handle)
    if (!rec) return
    this._rev++
    // BUG-60: a stale _shapeToHandle entry is a live shape's slot waiting to be misattributed once
    // Box3D recycles it. BUG-62: the body owns its hull copies, so they go with it — this used to
    // be the only reclaim path and it was dispose(), i.e. never during play.
    for (let i = 0; i < rec.shapes.length; i++) {
      this._shapeToHandle.delete(this._shapeKey(rec.shapes[i]))
      this._freeHull(rec.hulls[i])
    }
    _b3.b3DestroyBody(rec.id)              // destroys attached shapes with it (and its joints)
    if (rec.weldedTo) {
      for (const h of rec.weldedTo) this._bodies.get(h)?.weldedTo?.delete(handle)
      for (const [j, w] of this._welds) if (w[0] === handle || w[1] === handle) this._welds.delete(j)
    }
    const hf = this._heightfields.get(handle)
    if (hf) { _b3.b3DestroyHeightField(hf); this._heightfields.delete(handle) }
    const mds = this._meshDatas.get(handle)
    if (mds) { for (const m of mds) _b3.b3DestroyMesh(m); this._meshDatas.delete(handle) }
    this.ride(handle, null)
    if (rec.riders) { for (const r of rec.riders) r.carrier = null; rec.riders.clear(); this._carriers.delete(rec) }
    this._bodies.delete(handle)
    this._dynamic.delete(handle)
    this._sweepers.delete(rec)
    this._movers.delete(this._bodyKey(rec.id))
  }

  getUserData (handle) { return this._bodies.get(handle)?.userData ?? null }

  /** True if the handle refers to a dynamic body. */
  isDynamic (handle) { return !!this._bodies.get(handle)?.isDynamic }

  // ── Colliders ─────────────────────────────────────────────────────────────

  _shapeDef ({ friction = 0.6, restitution = 0, density = 1000, group = GROUP_STATIC, collidesWith = GROUP_ALL,
               rollingResistance = 0, hitEvents = false, updateBodyMass = true } = {}) {
    const sd = _b3.b3DefaultShapeDef()
    sd.baseMaterial.friction = friction
    sd.baseMaterial.restitution = restitution
    sd.baseMaterial.rollingResistance = rollingResistance
    sd.density = density
    sd.filter.categoryBits = group
    sd.filter.maskBits = collidesWith
    sd.enableHitEvents = hitEvents        // per-contact impact events (wear-model seam)
    // Adding a shape RE-DERIVES the body's mass from its shapes' densities by default. Bodies whose
    // mass was pinned with setMassData (the chassis) must opt out, or a shape swap silently throws
    // the pinned mass and inertia away — which reads as the truck no longer settling on flat ground.
    sd.updateBodyMass = updateBodyMass
    return sd
  }

  /** Shape identity for _shapeToHandle. The multiplier MUST exceed any reachable `generation`:
   *  Box3D recycles shape slots and bumps the generation each time, and updateWheelRims rebuilds
   *  a wheel-core hull whenever its strut has moved ≥ 4 mm (RIM_REBUILD_M; ~55/s per wheel while
   *  the suspension works), so a slot passed
   *  the old 0x10000 multiplier in ~20 minutes of driving and slot n aliased slot n+1 (BUG-61).
   *  2**32 keeps the product exact for index1 up to ~2M slots, well inside Number.MAX_SAFE_INTEGER. */
  _shapeKey (shapeId) { return shapeId.index1 * 4294967296 + shapeId.generation }
  _bodyKey (bodyId) { return bodyId.index1 * 4294967296 + bodyId.generation }

  /** spec: a plain descriptor of the shape as CREATED (body-local geometry) — the debug
   *  wireframe source of truth (physics-debug.js). Never read by the engine. */
  _register (handle, shapeId, spec, material = {}, hull = null) {
    const rec = this._bodies.get(handle)
    rec.shapes.push(shapeId)
    rec.specs.push(spec)
    rec.groups.push(_group32(material.group))
    rec.cat |= material.group ?? GROUP_STATIC; rec.mask |= material.collidesWith ?? GROUP_ALL   // _shapeDef's defaults
    rec.reach.push(_specReach(spec))
    rec.hulls.push(hull)                   // BUG-62: this body owns it; freed with the slot
    rec.sizeR.push(_specSizeR(spec))
    this._shapeToHandle.set(this._shapeKey(shapeId), handle)
    return shapeId
  }

  /**
   * Release one slot's hull (BUG-62). Safe because the world COPIES hull data into its own database
   * on shape creation — vendor/box3d README: "safe — world keeps its own copy" — so the copy we
   * hold exists only for OUR narrow-phase in contactSphere. Mesh and heightfield data are NOT
   * copied and are freed on their own paths; do not follow this pattern for those.
   *
   * b3DestroyHull and the handle's own .delete() are ALTERNATIVES, not a pair. Calling both is a
   * double free that corrupts the WASM allocator, and it does not fail where you would notice it:
   * 60 000 standalone hulls took both calls without complaint, but through this method the next
   * b3CreateHull went out of bounds on the FIFTH wheel-core rebuild. Destroy only.
   */
  _freeHull (hull) {
    if (!hull) return
    _b3.b3DestroyHull(hull)
  }

  /** Cached body transform. The bindings' GetTransform is a WASM call; contactSphere reads the
   *  pose of every candidate and runs ~20x per step, so fetching per call cost more than the query
   *  itself. getTransform reads through the same cache. A pose changes only when the step moves the
   *  body (its move event) or setTransform runs; both bump poseRev, so a body at rest is fetched once. */
  _bodyXf (rec) {
    if (rec.xfRev === rec.poseRev) return
    _b3.b3Body_GetTransform(rec.xfP, rec.xfQ, rec.id)
    rec.xfRev = rec.poseRev
  }

  /** FEAT-326: a number that changes whenever the body's pose may have changed (a step moved it, or
   *  setTransform). Equal across two reads = the pose is the same, so a caller can skip re-reading it. */
  poseRev (handle) { return this._bodies.get(handle).poseRev }

  /** Box collider. halfExtents {x,y,z}; centered on the body origin. */
  addBox (handle, halfExtents, material = {}) {
    const rec = this._bodies.get(handle)
    this._register(handle, _b3.b3CreateBoxShape(rec.id, this._shapeDef(material),
      halfExtents.x, halfExtents.y, halfExtents.z), { shape: 'box', halfExtents: { ...halfExtents } }, material)
  }

  /** Sphere collider at local offset (default body origin). Returns the shape INDEX on the
   *  body (stable — shapes are only ever appended), and stays valid across replaceHullLocal. */
  addSphere (handle, radius, material = {}, offset = { x: 0, y: 0, z: 0 }) {
    const rec = this._bodies.get(handle)
    this._register(handle, _b3.b3CreateSphereShape(rec.id, this._shapeDef(material),
      { center: [offset.x, offset.y, offset.z], radius }), { shape: 'sphere', radius, offset: { ...offset } }, material)
    return rec.shapes.length - 1
  }

  /** How many collider shapes a body currently has — callers hold indices into this. */
  shapeCount (handle) { return this._bodies.get(handle).shapes.length }

  /**
   * Replace an existing hull shape in place, keeping its shape INDEX stable.
   *
   * Box3D can mutate a sphere (b3Shape_SetSphere) and a capsule, but a hull has no setter — its
   * points are baked at creation. A hull that has to MOVE within its body therefore has to be
   * rebuilt, and a destroy+add would append the replacement at the end. Callers hold shape indices
   * (the wheel cores do), so the new shape takes the old one's slot instead.
   *
   * Body mass is NOT recomputed on either half: this project sets chassis mass explicitly with
   * setMassData after construction, and letting a shape swap re-derive it from densities would
   * silently overwrite that.
   */
  replaceHullLocal (handle, shapeIndex, positions, material = {}) {
    const rec = this._bodies.get(handle)
    const oldId = rec.shapes[shapeIndex]
    const oldHull = rec.hulls[shapeIndex]
    this._shapeToHandle.delete(this._shapeKey(oldId))
    _b3.b3DestroyShape(oldId, false)
    const hull = _b3.b3CreateHull(positions)
    const shapeId = _b3.b3CreateHullShape(rec.id, this._shapeDef(material), hull)
    rec.shapes[shapeIndex] = shapeId
    rec.specs[shapeIndex] = { shape: 'hull', positions: Array.from(positions) }
    rec.groups[shapeIndex] = _group32(material.group)
    rec.reach[shapeIndex] = _specReach(rec.specs[shapeIndex])
    rec.hulls[shapeIndex] = hull
    rec.sizeR[shapeIndex] = _specSizeR(rec.specs[shapeIndex])
    this._shapeToHandle.set(this._shapeKey(shapeId), handle)
    // BUG-62: the shape this hull built is gone, so its copy goes too. This runs on every wheel-core
    // rebuild (up to every step per wheel while the suspension works) — retaining them leaked
    // ~1.5 KB a rebuild for as long as the player kept driving.
    this._freeHull(oldHull)
    this._rev++
    return shapeId
  }

  /** Capsule collider between two local points. */
  addCapsule (handle, p1, p2, radius, material = {}) {
    const rec = this._bodies.get(handle)
    this._register(handle, _b3.b3CreateCapsuleShape(rec.id, this._shapeDef(material),
      { center1: [p1.x, p1.y, p1.z], center2: [p2.x, p2.y, p2.z], radius }),
    { shape: 'capsule', p1: { ...p1 }, p2: { ...p2 }, radius }, material)
  }

  /**
   * Upright cylinder collider (a convex hull under the hood — the engine has no
   * native cylinder shape). height along local Y, BASE at yOffset — the shape
   * spans yOffset … yOffset + height, it is not centered there.
   *
   * (Measured 2026-09-22: dropped with yOffset 0, a cylinder rests with its body
   * origin at ground level, not half a height up. The docstring said "centered"
   * and callers placing a cylinder by its center were silently half a height out
   * — pass yOffset = −height/2 to center it on the body origin.)
   */
  addCylinder (handle, height, radius, material = {}, yOffset = 0, sides = 12) {
    const rec = this._bodies.get(handle)
    const hull = _b3.b3CreateCylinder(height, radius, yOffset, sides)
    this._register(handle, _b3.b3CreateHullShape(rec.id, this._shapeDef(material), hull),
      { shape: 'cylinder', height, radius, yOffset, sides }, material, hull)
  }

  /** Convex hull collider from a flat [x0,y0,z0, x1,…] position array. */
  addHull (handle, positions, material = {}) {
    const rec = this._bodies.get(handle)
    const hull = _b3.b3CreateHull(positions)
    this._register(handle, _b3.b3CreateHullShape(rec.id, this._shapeDef(material), hull),
      { shape: 'hull', positions: Array.from(positions) }, material, hull)
  }

  /**
   * Static triangle-mesh collider from world/local-space geometry (positions
   * Float32Array [x,y,z,…], indices Uint32Array). For streamed static surfaces
   * whose exact shape matters — the road ribbon, tunnel bores, junction pads.
   * Mesh data is owned by the body and freed with it. Best kept on STATIC
   * bodies (trimesh-vs-trimesh dynamics is not a thing engines do well).
   */
  addMesh (handle, positions, indices, material = {}) {
    const rec = this._bodies.get(handle)
    const mesh = _b3.b3CreateMesh(positions, indices)
    if (!mesh) return false
    let list = this._meshDatas.get(handle)
    if (!list) this._meshDatas.set(handle, list = [])
    list.push(mesh)
    this._register(handle, _b3.b3CreateMeshShape(rec.id, this._shapeDef(material), mesh, [1, 1, 1]),
      { shape: 'mesh', positions, indices }, material)   // references, not copies — same arrays the caller owns
    return true
  }

  /** addMesh for ground: the terrain's collision group, like a heightfield (BUG-81 item 4's bore lid). */
  addTerrainMesh (handle, positions, indices, material = {}) {
    return this.addMesh(handle, positions, indices, { group: GROUP_TERRAIN, ...material })
  }

  /** The road deck's triangles (terrain-physics.js RoadPhysics), in GROUP_ROAD — so the chassis'
   *  flank hulls can grip asphalt and dirt at different μ (FEAT-193). */
  addRoadMesh (handle, positions, indices, material = {}) {
    return this.addMesh(handle, positions, indices, { group: GROUP_ROAD, ...material })
  }

  /**
   * Heightfield collider. `heights` is a Float32Array of countX·countZ meters,
   * row-major over Z then X, sampled on a grid of `cellSize` meters. The field's
   * LOCAL origin is its (x0, z0) corner — position the owning static body there.
   * One heightfield per body (the field data is freed with the body).
   */
  addHeightfield (handle, heights, countX, countZ, cellSize, material = {}) {
    const rec = this._bodies.get(handle)
    const hf = _b3.b3CreateHeightField(heights, countX, countZ, [cellSize, 1, cellSize])
    this._heightfields.set(handle, hf)
    this._register(handle, _b3.b3CreateHeightFieldShape(rec.id, this._shapeDef({ group: GROUP_TERRAIN, ...material }), hf),
      { shape: 'heightfield' }, { group: GROUP_TERRAIN, ...material })   // viz skips these — the terrain mesh IS the collider
  }

  // ── State access ──────────────────────────────────────────────────────────

  /** Read body transform into out objects (THREE.Vector3/Quaternion compatible). */
  getTransform (handle, outPos, outQuat) {
    const rec = this._bodies.get(handle)
    this._bodyXf(rec)        // shares contactSphere's per-step cache: one WASM fetch per body per step
    const p = rec.xfP, q = rec.xfQ
    outPos.x = p[0]; outPos.y = p[1]; outPos.z = p[2]
    outQuat.x = q[0]; outQuat.y = q[1]; outQuat.z = q[2]; outQuat.w = q[3]
  }

  setTransform (handle, position, quaternion) {
    const rec = this._bodies.get(handle)
    _b3.b3Body_SetTransform(rec.id, [position.x, position.y, position.z],
      [quaternion.x, quaternion.y, quaternion.z, quaternion.w])
    rec.poseRev++            // the cached transform is stale
  }

  getVelocity (handle, outLin, outAng) {
    const rec = this._bodies.get(handle)
    _b3.b3Body_GetLinearVelocity(this._v, rec.id)
    _b3.b3Body_GetAngularVelocity(this._w, rec.id)
    outLin.x = this._v[0]; outLin.y = this._v[1]; outLin.z = this._v[2]
    outAng.x = this._w[0]; outAng.y = this._w[1]; outAng.z = this._w[2]
  }

  setVelocity (handle, linear, angular) {
    const rec = this._bodies.get(handle)
    if (linear) _b3.b3Body_SetLinearVelocity(rec.id, [linear.x, linear.y, linear.z])
    if (angular) _b3.b3Body_SetAngularVelocity(rec.id, [angular.x, angular.y, angular.z])
  }

  /** Velocity of the body-attached point at a WORLD position (for groundVel). */
  getPointVelocity (handle, worldPoint, out) {
    const rec = this._bodies.get(handle)
    _b3.b3Body_GetWorldPointVelocity(this._v, rec.id, [worldPoint.x, worldPoint.y, worldPoint.z])
    out.x = this._v[0]; out.y = this._v[1]; out.z = this._v[2]
    return out
  }

  /** Apply a linear impulse [N·s] at a WORLD point (BUG-99: the tire's whole-step push on a rock). */
  applyImpulse (handle, impulse, worldPoint) {
    _b3.b3Body_ApplyLinearImpulse(this._bodies.get(handle).id, [impulse.x, impulse.y, impulse.z],
      [worldPoint.x, worldPoint.y, worldPoint.z], true)
  }

  applyForce (handle, force, worldPoint = null) {
    const rec = this._bodies.get(handle)
    const f = [force.x, force.y, force.z], p = worldPoint && [worldPoint.x, worldPoint.y, worldPoint.z]
    if (p) _b3.b3Body_ApplyForce(rec.id, f, p, true)
    else _b3.b3Body_ApplyForceToCenter(rec.id, f, true)
    this._forces.push(rec, f, p && _b3.b3Body_GetLocalPoint([0, 0, 0], rec.id, p))   // BUG-317: replayed per split pass
  }

  applyTorque (handle, torque) {
    const rec = this._bodies.get(handle)
    const t = [torque.x, torque.y, torque.z]
    _b3.b3Body_ApplyTorque(rec.id, t, true)
    this._forces.push(rec, t, 'torque')   // BUG-317: replayed per split pass
  }

  /**
   * Override mass + diagonal rotational inertia (about the local center given).
   * This is how the chassis keeps the TUNED params.inertiaRoll/Yaw/Pitch instead
   * of the shape-derived tensor — the driving feel is calibration, not geometry.
   */
  setMassData (handle, mass, inertiaDiag, localCenter = { x: 0, y: 0, z: 0 }) {
    const rec = this._bodies.get(handle)
    _b3.b3Body_SetMassData(rec.id, {
      mass,
      center: [localCenter.x, localCenter.y, localCenter.z],
      inertia: {
        cx: [inertiaDiag.x, 0, 0],
        cy: [0, inertiaDiag.y, 0],
        cz: [0, 0, inertiaDiag.z],
      },
    })
  }

  getMass (handle) { return _b3.b3Body_GetMass(this._bodies.get(handle).id) }

  /** Live-update friction/restitution on a body's shapes (debug sliders): every shape, or only
   *  the shape indices in `only` when a body mixes materials (the chassis does). */
  setMaterial (handle, { friction = null, restitution = null } = {}, only = null) {
    const shapes = this._bodies.get(handle).shapes
    for (let i = 0; i < shapes.length; i++) {
      if (only && !only.includes(i)) continue
      if (friction != null) _b3.b3Shape_SetFriction(shapes[i], friction)
      if (restitution != null) _b3.b3Shape_SetRestitution(shapes[i], restitution)
    }
  }

  isAwake (handle) { return _b3.b3Body_IsAwake(this._bodies.get(handle).id) }
  /** Toggle continuous (swept) collision against other dynamic bodies. A bullet never sweeps
   *  against another bullet — the lever debris.js flagCargo() pulls for cargo riding the truck. */
  setBullet (handle, flag) { const rec = this._bodies.get(handle); rec.bullet = flag; _b3.b3Body_SetBullet(rec.id, flag) }
  sleep (handle) { _b3.b3Body_SetAwake(this._bodies.get(handle).id, false) }
  wake (handle) { _b3.b3Body_SetAwake(this._bodies.get(handle).id, true) }
  /** Take a body out of the world — no contacts, no motion, its pose kept — or put it back. A body far
   *  from the truck must not fall through ground that streamed out under it (FEAT-144). */
  setEnabled (handle, on) {
    const id = this._bodies.get(handle).id
    if (on) _b3.b3Body_Enable(id)
    else _b3.b3Body_Disable(id)
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  /**
   * Closest ray hit. origin/dir plain {x,y,z}; dir need not be normalized —
   * the ray spans origin → origin + dir·maxDist.
   * Returns null or { body, point:{x,y,z}, normal:{x,y,z}, fraction, distance }.
   */
  castRay (origin, dir, maxDist, { collidesWith = GROUP_ALL } = {}) {
    const f = _b3.b3DefaultQueryFilter()
    f.maskBits = collidesWith
    const r = _b3.b3World_CastRayClosest(this._world,
      [origin.x, origin.y, origin.z],
      [dir.x * maxDist, dir.y * maxDist, dir.z * maxDist], f)
    if (!r.hit) return null
    return {
      body: this._shapeToHandle.get(this._shapeKey(r.shapeId)) ?? null,
      point: { x: r.point[0], y: r.point[1], z: r.point[2] },
      normal: { x: r.normal[0], y: r.normal[1], z: r.normal[2] },
      fraction: r.fraction,
      distance: r.fraction * maxDist,
    }
  }

  /**
   * EXACT sphere-vs-debris contact query using the engine's own narrow-phase pair tests
   * (b3CollideSpheres / b3CollideHullAndSphere) — penetration depth is CONTINUOUS through
   * full containment and the normal never degenerates, unlike a closest-point probe (which
   * jumps to full radius and inverts once the query center enters a hull — the source of the
   * 2026-08-15 rock-contact defect family). Convention out: normal points OUT of the solid
   * toward the sphere center; depth > 0 is penetration.
   *
   * CANDIDATES ARE ENUMERATED HERE, NOT BY b3World_OverlapShape (BUG-60, 2026-09-07).
   * The engine's world query intermittently stops reporting a perfectly healthy shape while
   * shapes are being created and destroyed near it — and updateWheelRims does exactly that,
   * rebuilding a wheel-core hull whenever its strut moves ≥ 4 mm (a hull has no setter): up to
   * four create/destroy pairs a step while the suspension works. (At the time of BUG-60 it rebuilt
   * all four every step, ~500 pairs a second.) On the FEAT-41 menu stage that dropped the static rock out of
   * this query for whole runs at a time and the wheel settled INSIDE it, at ground height, with
   * the rock still drawn around it. Measured at every failing sample: the rock's body transform,
   * shape id, hull data, a per-body b3Body_OverlapShape and the raw b3CollideHullAndSphere were
   * ALL correct — only the world broad phase disagreed, and only for wheel-sized query spheres
   * (a 2 m one still found it). So the geometry was never the casualty; the spatial index was.
   *
   * Walking our own bodies is not the downgrade it looks like. The reject is a sphere test about
   * the body origin against `rec.reach[]` (each shape's bounding radius, computed once at
   * registration), body poses are cached per step by _bodyXf, and heightfield/mesh bodies are
   * skipped before they cost anything. Measured 1.6 us/call at 14 bodies and 3.6 us at 126,
   * against a flat ~2.4 us for the engine query it replaces — i.e. faster in the small worlds
   * this runs in and ~0.23 ms per 60 Hz frame at 126 bodies. Group filtering matches the engine's
   * rule (shape.categoryBits & query.maskBits), on 32-bit numbers rather than BigInts.
   * Gate: test/collider-seam-churn.mjs.
   *
   * Manifold conventions (probed empirically 2026-08-15):
   *   b3CollideSpheres(A, B, xfB)        → normal A→B, separation = −penetration
   *   b3CollideHullAndSphere(hull, s, xf) → hull is at IDENTITY (its own frame); normal
   *                                         hull→sphere; results in hull-local coordinates.
   *
   * slab (BUG-165): `{ axis, halfWidth }` makes the query the sphere CUT to the slab
   * |(x − center)·axis| ≤ halfWidth — the wheel's, a tire as wide as its tread. A shape whose
   * extent along the axis misses the slab is no contact: the axis separates them, exactly.
   * BUG-176: a shape that crosses the slab is tested on TWO axes, as any separating-axis
   * narrow phase does, and the shallower wins: the sphere's own manifold (the tread, radial), and
   * the slab's face (the SIDEWALL) — overlap = how far the shape reaches past the face plane, along
   * ±axis, landing at the shape's point deepest past it. Until then a crossing shape kept the
   * sphere's manifold alone, and beside the tire that is the depth to a 0.37 m ball where the tire
   * is 0.12 m half-wide: a rock 1 mm over the sidewall plane read up to 25 cm deep at once, and the
   * tire spring fired it, v ≈ d·√(k/m) (7.4 m/s off a 4 mph rub, measured). The face depth grows
   * from 0 at the plane, so the contact is continuous. Approximations (flagged): the sphere stands
   * in for the cylinder's radial side (it falls ≤ 2 cm short at the tread edges, BUG-165), and a
   * shape that touches the sphere only beyond the slab yet crosses the face plane outside the
   * tire's disk still reads the face overlap.
   */
  /**
   * FEAT-326: the dynamic bodies a sphere query could touch, as [handle, record] in creation order
   * (the order the walk over _dynamic had, so the hits come back in the same order).
   *
   * dynamicOnly (every wheel query, 20×/step) used to walk every dynamic body; a 1600-rock slide made
   * that 1.8–2.8 ms a step at rest. Now the engine's broad phase (its dynamic AABB tree, the same one
   * it pairs bodies with) lists only the shapes whose box overlaps the query sphere's box. The box is
   * a superset of anything the exact tests below can hit, so the hits are unchanged. A DISABLED body
   * has no box in the tree and is no longer a candidate: it was never a surface either (main.js and
   * rockslide.js disable only bodies far from the truck).
   *
   * BUG-60's broad-phase fault (the world query losing a static shape) was a STATIC shape under
   * ~1000 shape rebuilds a second; nothing rebuilds shapes per step now, and statics never come
   * through here (the stage rock's GROUP_STATIC query still walks _bodies).
   */
  _nearDynamic (center, radius, collidesWith) {
    const box = this._qBox, cand = this._cand
    box[0] = center.x - radius; box[1] = center.y - radius; box[2] = center.z - radius
    box[3] = center.x + radius; box[4] = center.y + radius; box[5] = center.z + radius
    this._qFilter.maskBits = collidesWith
    cand.length = 0
    _b3.b3World_OverlapAABB(this._world, box, this._qFilter, this._candCb)
    cand.sort((a, b) => a - b)      // handles grow with creation, so ascending = _dynamic's order
    const out = []
    for (let i = 0; i < cand.length; i++) {
      if (cand[i] === cand[i - 1]) continue   // one entry per body, however many of its shapes hit
      const rec = this._dynamic.get(cand[i])
      if (rec) out.push([cand[i], rec])
    }
    return out
  }

  contactSphere (center, radius, { collidesWith = GROUP_ALL, dynamicOnly = false, skipWeldedTo = null, slab = null } = {}) {
    const hits = []
    const mask = _group32(collidesWith)
    for (const [handle, rec] of dynamicOnly ? this._nearDynamic(center, radius, collidesWith) : this._bodies) {
      // Heightfields and meshes have no sphere pair test wired (the analytic terrain query owns
      // those surfaces), so skip them before paying for a transform.
      if (this._heightfields.has(handle) || this._meshDatas.has(handle)) continue
      // skipWeldedTo (BUG-161): a body welded to that one is part of it — the wheel query asks with
      // the chassis, so a strapped load is never a surface the truck's own tire can press on.
      if (skipWeldedTo !== null && rec.weldedTo?.has(skipWeldedTo)) continue
      this._bodyXf(rec)
      const bp = rec.xfP, bq = rec.xfQ
      const dx = center.x - bp[0], dy = center.y - bp[1], dz = center.z - bp[2]
      const d2 = dx * dx + dy * dy + dz * dz
      // The slab's axis in the body's frame, and the query center's place along it from the body origin.
      let la = null, s0 = 0
      let fPlus = Infinity, fMinus = Infinity, fx = 0, fy = 0, fz = 0   // this shape's face overlaps + deepest point (body-local)
      for (let si = 0; si < rec.shapes.length; si++) {
        if ((rec.groups[si] & mask) === 0) continue
        const span = radius + rec.reach[si]
        if (d2 > span * span) continue          // cheap reject about the body origin
        if (slab !== null) {
          if (la === null) {
            la = _rotateByQuat(slab.axis, [-bq[0], -bq[1], -bq[2], bq[3]])
            s0 = dx * slab.axis.x + dy * slab.axis.y + dz * slab.axis.z
          }
          const sp = _specSpan(rec.specs[si], la)
          if (sp[0] > s0 + slab.halfWidth || sp[1] < s0 - slab.halfWidth) continue
          // The face axis (BUG-176): overlap if the shape is pushed out along +axis (it sits on the
          // + side, the wheel goes −axis) or along −axis. Kept for the test after the manifold.
          fPlus = s0 + slab.halfWidth - sp[0]; fMinus = sp[1] - (s0 - slab.halfWidth)
          const lo = fPlus <= fMinus ? _spanLo : _spanHi
          fx = lo.x; fy = lo.y; fz = lo.z
        }
        // What kind of shape this slot holds is known from how it was registered: a sphere spec is
        // an engine sphere, and a slot that owns hull data (addHull / addCylinder / replaceHullLocal)
        // is an engine hull. Boxes and capsules own no hull data and fall through.
        const hull = rec.hulls[si]
        let manifold = null
        let hullLocal = false   // hull results come back hull-local — rotate/translate out
        if (rec.specs[si].shape === 'sphere') {
          const sph = _b3.b3Shape_GetSphere(rec.shapes[si])
          manifold = _b3.b3CollideSpheres({ center: [center.x, center.y, center.z], radius }, sph,
            { position: [bp[0], bp[1], bp[2]], quaternion: [bq[0], bq[1], bq[2], bq[3]] })
          // normal is A→B = wheel→solid; our convention wants solid→wheel
          if (manifold && manifold.points.length) {
            manifold = { normal: [-manifold.normal[0], -manifold.normal[1], -manifold.normal[2]], points: manifold.points }
          }
        } else if (hull) {
          // Express the sphere in the hull's (= body's) local frame: l = q⁻¹·(c − p)
          const l = _rotateByQuat({ x: dx, y: dy, z: dz }, [-bq[0], -bq[1], -bq[2], bq[3]])
          manifold = _b3.b3CollideHullAndSphere(hull, { center: [0, 0, 0], radius },
            { position: [l.x, l.y, l.z], quaternion: [0, 0, 0, 1] })
          hullLocal = true
        } else {
          continue   // debris is spheres and hulls today; other types have no pair test wired
        }
        if (!manifold || !manifold.points.length) continue
        // Deepest manifold point carries the contact
        let deep = manifold.points[0]
        for (const pt of manifold.points) if (pt.separation < deep.separation) deep = pt
        if (deep.separation >= 0) continue
        let n  = { x: manifold.normal[0], y: manifold.normal[1], z: manifold.normal[2] }
        let cp = { x: deep.point[0], y: deep.point[1], z: deep.point[2] }
        let depth = -deep.separation
        const face = slab !== null ? Math.min(fPlus, fMinus) : Infinity
        if (face < depth) {
          // The sidewall is the shallower axis: push along the axle, at the shape's point deepest past the face.
          depth = face
          const sg = fPlus <= fMinus ? -1 : 1
          n = { x: sg * slab.axis.x, y: sg * slab.axis.y, z: sg * slab.axis.z }
          cp = _rotateByQuat({ x: fx, y: fy, z: fz }, bq)
          cp.x += bp[0]; cp.y += bp[1]; cp.z += bp[2]
        } else if (hullLocal) {
          n  = _rotateByQuat(n, bq)
          cp = _rotateByQuat(cp, bq)
          cp.x += bp[0]; cp.y += bp[1]; cp.z += bp[2]
        }
        hits.push({
          body: handle,
          normal: n,
          depth,
          contactPoint: cp,
          sizeR: rec.sizeR[si] ?? 0.3,   // obstacle size for tire enveloping
        })
      }
    }
    return hits
  }

  /**
   * Per-body contact readout: the hardest normal impulse currently on the body's manifolds,
   * WITH where it landed — in the body's own frame, so callers never touch engine types.
   *
   * The SM-3 wear model subscribes here (FEAT-36's causesDamage flag gates the REPORT, not the
   * contact). It needs the location as well as the magnitude: front/left/right/rear armor can only
   * be told apart by where the hit is, and a ground contact under the truck is not an armor hit
   * at all. Both are returned for the SAME manifold point — the hardest one — so magnitude and
   * position always describe one event.
   *
   * Frame notes: `anchorA`/`anchorB` are world-space OFFSETS from their body's center of mass, and
   * this project seats the chassis body origin AT the CG, so rotating the anchor by the body's
   * inverse rotation lands directly in body-local coordinates. The manifold normal is world-space
   * and its SIGN depends on which shape the engine picked as A, so callers must use magnitudes
   * only — see classifyImpactRegion in physics.js.
   *
   * Box3D's two impulse fields, MEASURED (0.6 m cube dropped 2.2 m onto a static box, 8 substeps):
   * `normalImpulse` is the LAST SUBSTEP's impulse — it read 0.00 on the landing step and 1.10 N·s at
   * rest, and halving the substeps doubled it. `totalNormalImpulse` is the whole STEP's impulse,
   * summed over the substeps (and their relax passes): 573 N·s on the landing step, a constant
   * 17.66 N·s at rest. It does NOT accumulate across steps while a contact persists.
   *
   * @param {*} handle - body handle.
   * @param {Float64Array|Array} [outByShape] - if given, filled with the peak per-point
   *   `totalNormalImpulse` (this step's, see above) on EACH of the body's shapes (indexed as they
   *   were added); divided by dt it is the step-mean contact FORCE, which is what a yield criterion
   *   needs. Lets a caller tell a wheel-core hit from a body hull hit without the engine knowing
   *   what either means. Allocation-free: reused by the caller. (Until review-2 R-02 this read the
   *   last substep's normalImpulse — ~1/16 of the step at rest, and 0 on the step a hit lands.)
   * @param {Float64Array|Array} [hazardByShape] - if given, the same per-shape peak counting ONLY
   *   contacts with bodies whose userData carries `hazard` (FEAT-93: rocks a tire can split on).
   * @returns {{impulse: number, point: {x,y,z}|null, normal: {x,y,z}|null}}
   *   impulse = the hardest point's `totalNormalImpulse` this step (what point/normal describe);
   *   point/normal body-local.
   */
  maxContactImpulse (handle, outByShape = null, hazardByShape = null) {
    const rec = this._bodies.get(handle)
    if (outByShape) outByShape.fill(0)
    if (hazardByShape) hazardByShape.fill(0)
    const pts = this._contactPoints(rec)
    if (pts.length === 0) return NO_CONTACT
    let max = 0, anchor = null, worldN = null
    for (const pt of pts) {
      // A body flagged `noDamage` (haul cargo riding in the bed, FEAT-88) is invisible to this
      // readout: its contacts are real, but it is not something the truck collides WITH — a
      // bundle sliding into the bedside is not a side impact. The REPORT is gated, never the contact.
      const otherData = pt.other !== undefined ? this._bodies.get(pt.other)?.userData : null
      if (otherData?.noDamage) continue
      const hazard = hazardByShape && otherData?.hazard
      // Per-SHAPE peak, when the caller wants attribution. The chassis is a QUAL-25 compound —
      // four body hulls plus four wheel hard cores — and which shape took a hit is the whole
      // difference between "the bumper hit a tree" and "the rim hit a rock".
      // The whole step's impulse (see the docstring for what each field holds).
      const si = pt.si
      if (outByShape && si >= 0 && pt.J > outByShape[si]) outByShape[si] = pt.J
      if (hazard && si >= 0 && pt.J > hazardByShape[si]) hazardByShape[si] = pt.J
      if (pt.J <= max) continue
      max = pt.J
      anchor = { x: pt.ax, y: pt.ay, z: pt.az }
      worldN = { x: pt.nx, y: pt.ny, z: pt.nz }
    }
    if (max === 0 || !anchor) return NO_CONTACT
    // World → body frame. b3Body_GetLocalPoint would add the body TRANSLATION, which the anchor
    // does not carry (it is already an offset), so rotate by the inverse rotation instead.
    const q = [0, 0, 0, 1]
    _b3.b3Body_GetRotation(q, rec.id)
    const inv = [-(q[0] ?? q.x), -(q[1] ?? q.y), -(q[2] ?? q.z), (q[3] ?? q.w)]
    return { impulse: max, point: _rotateByQuat(anchor, inv), normal: _rotateByQuat(worldN, inv) }
  }

  /**
   * This body's touching contacts with STATIC bodies — the ground it lies on — one entry per
   * manifold point: the normal pointing INTO this body, the point as an offset from this body's
   * center of mass (world axes). BUG-99: the tire moves a rock within our step before the engine sees it, and
   * that rock must be held by the ground it is on the way the engine will hold it. Read from the
   * engine's own contact list (last step's manifolds), so a rock lying on the road is held by the
   * road and a rock in the air is free, with no rule about either.
   * `mu` is the pair's friction as the engine mixes it — the geometric mean √(μa·μb), measured
   * (a box sliding on the ground: 0.4 on 0.9 decelerates at 0.600 g).
   * @returns {Array<{nx,ny,nz,rx,ry,rz,mu}>} empty for a body touching nothing static.
   */
  staticSupports (handle) {
    const rec = this._bodies.get(handle)
    if (!this._contactsBuf) this._contactsBuf = _b3.createContactsBuffer()
    const buf = _b3.getBodyContactData(this._contactsBuf, rec.id)
    const n = _b3.getNumContacts(buf)
    const out = []
    if (n === 0) return out
    const contact  = this._contactScratch  || (this._contactScratch  = _b3.createContact())
    const manifold = this._manifoldScratch || (this._manifoldScratch = _b3.createManifold())
    for (let i = 0; i < n; i++) {
      _b3.getContactAt(contact, buf, i)
      const aIsSelf = this._shapeToHandle.get(this._shapeKey(contact.shapeIdA)) === handle
      const other = this._shapeToHandle.get(this._shapeKey(aIsSelf ? contact.shapeIdB : contact.shapeIdA))
      if (other === undefined || !this._bodies.get(other)?.isStatic) continue
      const mu = Math.sqrt(_b3.b3Shape_GetFriction(contact.shapeIdA) * _b3.b3Shape_GetFriction(contact.shapeIdB))
      for (let m = 0; m < contact.manifoldCount; m++) {
        _b3.getManifoldAt(manifold, contact, m)
        // The manifold normal points from shape A to shape B, so it points into us when we are B.
        const nv = manifold.normal, sg = aIsSelf ? -1 : 1
        for (let k = 0; k < manifold.pointCount; k++) {
          const pt = manifold.points[k], a = aIsSelf ? pt.anchorA : pt.anchorB
          out.push({ nx: sg * (nv[0] ?? nv.x), ny: sg * (nv[1] ?? nv.y), nz: sg * (nv[2] ?? nv.z),
            rx: a[0] ?? a.x, ry: a[1] ?? a.y, rz: a[2] ?? a.z, mu })
        }
      }
    }
    return out
  }

  /**
   * World center of mass and world-frame INVERSE inertia tensor (row-major 3×3) of a body, for a
   * caller that predicts how it answers an impulse within a step (BUG-99's rock proxy).
   * @returns {{com:{x,y,z}, invI:Array<number>}}
   */
  massProperties (handle) {
    const id = this._bodies.get(handle).id
    const c = _b3.b3Body_GetWorldCenterOfMass([0, 0, 0], id)
    const M = _b3.b3Body_GetWorldInverseRotationalInertia(id)
    const col = (v) => [v[0] ?? v.x, v[1] ?? v.y, v[2] ?? v.z]
    const x = col(M.cx), y = col(M.cy), z = col(M.cz)
    return { com: { x: c[0] ?? c.x, y: c[1] ?? c.y, z: c[2] ?? c.z },
      invI: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]] }
  }

  /**
   * The total contact impulse [N·s] this body RECEIVED this step, as a world vector: each manifold
   * point's whole-step normal impulse along the manifold normal (signed so it pushes on this body).
   * BUG-99: what debris did to a wheel core, read directly. Normal impulses only — a rim's grip on
   * a rock is negligible beside the push.
   * @param {bigint} [only] - collision-group mask: count only contacts with bodies whose shapes are
   *   in these groups (default: all).
   */
  contactImpulseOn (handle, out, only = GROUP_ALL) {
    out.x = 0; out.y = 0; out.z = 0
    const pts = this._contactPoints(this._bodies.get(handle))
    const mask = _group32(only)
    // Per manifold: its points' impulses summed, then along its normal. The manifold normal points A→B: it
    // pushes B along +n and A along −n.
    for (let i = 0; i < pts.length;) {
      const p0 = pts[i]
      let J = 0
      do J += pts[i++].J; while (i < pts.length && pts[i].mf === p0.mf)
      const orec = p0.other !== undefined ? this._bodies.get(p0.other) : null
      if (only !== GROUP_ALL && !(orec && orec.groups.some(g => (g & mask) !== 0))) continue
      out.x += p0.sg * J * p0.nx; out.y += p0.sg * J * p0.ny; out.z += p0.sg * J * p0.nz
    }
    return out
  }

  // ── Joints ──────────────────────────────────────────────────────────────

  /**
   * Rigid weld holding two bodies at their CURRENT relative pose (FEAT-96 strapped cargo). Hertz 0
   * on both axes = rigid. Joined bodies stop colliding with each other, so a load welded in the bed
   * never fights the bed floor. Destroying either body destroys the joint with it.
   */
  createWeldJoint (handleA, handleB, worldAnchor) {
    const frame = (id) => {
      const lp = [0, 0, 0], q = [0, 0, 0, 1]
      _b3.b3Body_GetLocalPoint(lp, id, [worldAnchor.x, worldAnchor.y, worldAnchor.z])
      _b3.b3Body_GetRotation(q, id)
      // Frame rotation = the body's inverse, so both frames line up with the world axes now.
      return { position: lp, quaternion: [-(q[0] ?? q.x), -(q[1] ?? q.y), -(q[2] ?? q.z), (q[3] ?? q.w)] }
    }
    const jd = _b3.b3DefaultWeldJointDef()
    jd.base.bodyIdA = this._bodies.get(handleA).id
    jd.base.bodyIdB = this._bodies.get(handleB).id
    jd.base.localFrameA = frame(jd.base.bodyIdA)
    jd.base.localFrameB = frame(jd.base.bodyIdB)
    jd.linearHertz = 0
    jd.angularHertz = 0
    const joint = _b3.b3CreateWeldJoint(this._world, jd)
    const a = this._bodies.get(handleA), b = this._bodies.get(handleB)
    ;(a.weldedTo ??= new Set()).add(handleB)
    ;(b.weldedTo ??= new Set()).add(handleA)
    // B's pose in A's frame, for _projectWelds: position qA⁻¹·(pB − pA), rotation qA⁻¹·qB.
    this._bodyXf(a); this._bodyXf(b)
    const [ax, ay, az, aw] = a.xfQ, [bx, by, bz, bw] = b.xfQ
    const rel = _rotateByQuat({ x: b.xfP[0] - a.xfP[0], y: b.xfP[1] - a.xfP[1], z: b.xfP[2] - a.xfP[2] }, [-ax, -ay, -az, aw])
    this._welds.set(joint, [handleA, handleB, rel, [aw * bx - ax * bw - ay * bz + az * by, aw * by + ax * bz - ay * bw - az * bx,
      aw * bz - ax * by + ay * bx - az * bw, aw * bw + ax * bx + ay * by + az * bz]])
    return joint
  }

  /** Monotonic revision — bumps on body create/destroy (debug-viz change detection). */
  get revision () { return this._rev }

  /** Snapshot of every body for the debug wireframes: opaque handle + what was created. */
  debugBodies () {
    const out = []
    for (const [handle, rec] of this._bodies) {
      out.push({ handle, userData: rec.userData, dynamic: this.isDynamic(handle), specs: rec.specs })
    }
    return out
  }

  /** Counters for the debug HUD / perf harness. */
  counters () {
    const c = _b3.b3World_GetCounters(this._world)
    return { bodies: c.bodyCount, shapes: c.shapeCount, joints: c.jointCount, contacts: c.contactCount, awakeContacts: c.awakeContactCount }
  }

  dispose () {
    if (this._contactsBuf) { _b3.destroyContactsBuffer(this._contactsBuf); this._contactsBuf = null }
    _b3.b3DestroyWorld(this._world)
    for (const hf of this._heightfields.values()) _b3.b3DestroyHeightField(hf)
    this._heightfields.clear()
    for (const list of this._meshDatas.values()) for (const m of list) _b3.b3DestroyMesh(m)
    this._meshDatas.clear()
    for (const rec of this._bodies.values()) for (const h of rec.hulls) this._freeHull(h)
    this._bodies.clear()
    this._dynamic.clear()
    this._movers.clear()
    this._shapeToHandle.clear()
    _b3.destroyEventsBuffer(this._events)
  }
}

/** One-call convenience: load WASM (idempotent) and construct a world. */
export async function createPhysicsEngine (opts) {
  await initPhysicsEngine()
  return new PhysicsEngine(opts)
}
