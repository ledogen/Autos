// BUG-286 — a put-down never lands the truck inside a prop.
//
// Owner, 2026-11-30, after spawning into story mode with a road sign through the bed: "clear the spawn area, all tow
// resets and any other teleports". Every seat goes through main.js _reseatTruckAtSpawnInner (the spawn, a tow, R, the
// tutorial's reset to the road, a map or free-cam teleport, the edge return, a resumed run, the lab) or
// _reseatOnRegionGround (story entry's re-fit), and both ask clearLanding here for the nearest spot where the
// truck's plan box, grown by LANDING_MARGIN_M, overlaps no blocker.
//
// THE SEAT MOVES, THE PROPS STAY. A building, a tree or the fire pit cannot be cleared away, so moving the seat is
// the one rule that holds for every kind of thing; and it holds the same for a sign that is still only a placement
// (its model streams in later, its body spawns on the 10 Hz poll) as for a body already live. Nothing is deleted on
// the player's behalf: not a sign (DEC-473 stands it again on restream anyway), not an item they dropped.
//
// Plan view only: a footprint test with heights ignored (conservative under a bridge deck). Pure apart from
// THREE.Box3 in modelHalf.
import * as THREE from 'three'
import { PROP_MODELS } from '../data/prop-models.js'
import { satSolid, rectsOverlap } from './poi.js'

export const LANDING_MARGIN_M = 0.3   // m round the chassis: the mirrors, and a body's settle on the seat's 0.3–0.5 m drop
export const LANDING_REACH_M = 15     // m along the heading the seat may slide (2.5 truck lengths: a road seat stays on its road)
const LANDING_SIDE_M = 3              // m across it (a lane, not into the ditch)
const LANDING_STEP_M = 0.5

// Plan rectangles here are poi.js's `{ x, z, hw, hd, sn, cs }`, tested by its rectsOverlap (re-exported for the gate).
export { rectsOverlap }

/** `{ x, z, hw, hd }` at `yaw` → a plan rectangle. */
const planRect = (x, z, hw, hd, yaw) => ({ x, z, hw, hd, cs: Math.cos(yaw), sn: Math.sin(yaw) })

/** The truck's plan box at a seat. `plan` = physics.js CHASSIS_PROFILE (slabHalfW, noseZ, tailZ: the widest body
 *  point and the bumper faces, body frame, +Z backward); the seat's forward is (−sin h, −cos h), so yaw = heading. */
export function truckRect (x, z, heading, plan, margin = 0) {
  const cz = (plan.noseZ + plan.tailZ) / 2
  return planRect(x + Math.sin(heading) * cz, z + Math.cos(heading) * cz,
    plan.slabHalfW + margin, (plan.tailZ - plan.noseZ) / 2 + margin, heading)
}

/** The boxes terrain-physics.js PoiPhysics.sync builds for each entry of `list` (markers, their yards' solid things,
 *  the route houses), in plan: collision.boxes, else one collision.size box, else the placeholder cube. */
export function solidRects (list, cube, out = []) {
  for (const q of list) {
    const c = q.collision, yaw = q.modelYaw ?? q.yaw ?? 0, cs = Math.cos(yaw), sn = Math.sin(yaw)
    const ox = q.modelX ?? q.x, oz = q.modelZ ?? q.z
    for (const b of c?.boxes ?? [{ s: c?.size ?? [cube, cube, cube] }]) {
      const bx = b.c?.[0] ?? 0, bz = b.c?.[2] ?? 0
      out.push({ x: ox + bx * cs + bz * sn, z: oz - bx * sn + bz * cs, hw: b.s[0] / 2, hd: b.s[2] / 2, cs, sn })
    }
  }
  return out
}

/** A model template's plan half extents about its own origin ({ hx, hz }): the reach of a knockable placed at a
 *  satellite's (x, z). Its debris body stands over that origin (main.js _updateOrnaments), and the hull is the mesh. */
export function modelHalf (template, belowY = Infinity) {
  const b = new THREE.Box3()
  if (belowY === Infinity) b.setFromObject(template)
  else {   // each face clipped at `belowY`: a sign is its post there, its board hangs above
    template.updateMatrixWorld(true)
    template.traverse(o => {
      if (!o.isMesh) return
      const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count
      for (let i = 0; i < n; i += 3) {
        const tri = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(o.matrixWorld))
        tri.forEach((v, k) => {
          const w = tri[(k + 1) % 3]
          if (v.y <= belowY) b.expandByPoint(v)
          if ((v.y - belowY) * (w.y - belowY) < 0) b.expandByPoint(v.clone().lerp(w, (belowY - v.y) / (w.y - v.y)))
        })
      }
    })
    if (b.isEmpty()) return { hx: 0, hz: 0 }
  }
  return { hx: Math.max(-b.min.x, b.max.x), hz: Math.max(-b.min.z, b.max.z) }
}

/** A placed model ({ x, z, yaw }) with plan half extents `half` → its plan rectangle. */
export const placedRect = (p, half) => planRect(p.x, p.z, half.hx, half.hz, p.yaw ?? 0)

/** Placed models (yard satellites, mailboxes, road signs; `yaw`, `key`): a knockable one by its mesh's reach
 *  `halfOf(key)` (it turns into a body right there), a solid one by its collider (poi.js satSolid, what PoiPhysics
 *  builds for it); one with no collider blocks nothing. */
export function placedRects (sats, halfOf, out = []) {
  for (const s of sats) {
    if (PROP_MODELS[s.key]?.knockable) { const h = halfOf(s.key); if (h) out.push(placedRect(s, h)) }
    else { const solid = satSolid(s); if (solid) solidRects([solid], 0, out) }
  }
  return out
}

export const TRUCK_TOP_M = 1.55   // m: the roof over the ground (physics.js roofY 0.97 on a body origin 0.55 up). What hangs higher does not touch a parked truck.

/** A SAVED pose needs moving only when a knockable stands inside the truck again: it was knocked before the save (DEC-473). Anything
 *  else was there when the truck parked, so the truck was clear of it, however close. The body itself, no margin; `lowHalfOf(key)` is
 *  modelHalf below TRUCK_TOP_M, `placed` the knockables ({ key, x, z, yaw }). The put-down test (margin, whole plan reach) slid a
 *  truck parked beside a standing sign 1 m on resume. */
export function restoodInside (seat, placed, lowHalfOf, plan) {
  const t = truckRect(seat.x, seat.z, seat.heading, plan)
  return placed.some(s => { const h = lowHalfOf(s.key); return !!h && rectsOverlap(t, placedRect(s, h)) })
}

/** prop-system.js collidables (a trunk or log capsule, a rock's mesh) → plan rectangles. Bushes have no collider. */
export function propRects (cols, trunkScale = 1, out = []) {
  for (const c of cols) {
    if (c.kind === 'capsule' || c.kind === 'logCapsule') {
      const r = c.radius * c.scale * trunkScale, dx = c.bx - c.ax, dz = c.bz - c.az
      out.push(planRect((c.ax + c.bx) / 2, (c.az + c.bz) / 2, r, Math.hypot(dx, dz) / 2 + r, Math.atan2(dx, dz)))
    } else if (c.kind === 'mesh') {
      const r = c.radius * c.scale
      out.push({ x: c.x, z: c.z, hw: r, hd: r, cs: 1, sn: 0 })
    }
  }
  return out
}

/**
 * The nearest clear landing to `seat` ({ x, z, heading }): the seat itself when nothing in `blockers` overlaps the
 * truck's plan box grown by LANDING_MARGIN_M, else the closest offset on a grid along the heading (±LANDING_REACH_M)
 * and across it (±LANDING_SIDE_M), sliding along the road first (a sideways meter costs as much as two along). The
 * heading never changes. Nothing clear in reach → the seat unchanged (`moved` false): never a worse spot.
 * @returns {{ x, z, heading, moved: boolean }}
 */
export function clearLanding (seat, blockers, plan) {
  const { x, z, heading } = seat
  const near = blockers.filter(b => Math.hypot(b.x - x, b.z - z) < LANDING_REACH_M + 2 * LANDING_SIDE_M + Math.hypot(b.hw, b.hd))
  const clear = (px, pz) => { const t = truckRect(px, pz, heading, plan, LANDING_MARGIN_M); return !near.some(b => rectsOverlap(t, b)) }
  if (clear(x, z)) return { x, z, heading, moved: false }
  const fx = -Math.sin(heading), fz = -Math.cos(heading)   // forward; right is (−fz, fx)
  const offs = []
  for (let v = -LANDING_REACH_M; v <= LANDING_REACH_M; v += LANDING_STEP_M)
    for (let u = -LANDING_SIDE_M; u <= LANDING_SIDE_M; u += LANDING_STEP_M) offs.push([u, v, v * v + 4 * u * u])
  offs.sort((a, b) => a[2] - b[2])
  for (const [u, v] of offs) {
    const px = x + fx * v - fz * u, pz = z + fz * v + fx * u
    if (clear(px, pz)) return { x: px, z: pz, heading, moved: true }
  }
  return { x, z, heading, moved: false }
}
