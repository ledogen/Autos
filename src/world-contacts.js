// src/world-contacts.js — the contact query stepPhysics is handed: what the wheels and the body touch in the world.
//
// ONE definition, built from the world's systems. main.js builds the game's from its live systems; the headless drive
// soak (test/drive-soak.mjs) builds one from the same systems constructed headless — so the soak drives on exactly the
// surfaces the game does, with no copy of this function to drift (physics-replay.mjs's terrain-only query predates it).
//
// The ground is resolved PER SAMPLE (the caller's groundH / groundN take each sample's own x, z), never once at the
// wheel centre: a center still off the road would resolve every sample against bare terrain and the tire could not
// feel a road edge until its center crossed it (owner, 2026-08-22). The query's own height rides along (`y`), so a
// bore span or a bridge answers for the level the wheel is on (FEAT-40).

import * as THREE from 'three'
import { tireContact } from './tire-contact.js'

/**
 * @param {object} w
 *   params            RANGER_PARAMS (wheelFootprint, wheelWidth)
 *   groundH(x, z, y, hint)  the surface height at (x, z) for a query at height y; `hint` is a road resolve to use in
 *                           place of resolving at (x, z) (undefined: resolve it there)
 *   groundN(x, z, y, hint)  its unit normal {x, y, z}
 *   patchAt(x, z, y, out)  the road's surface patch at a hub (roadSystem.surfacePatch), shared by one tire's
 *                     samples, filled into `out`; optional
 *   props()           the PropSystem whose hard props collide (queryProps), or null
 *   pois()            the PoiSystem whose marker cubes are solid (queryContact), or null
 *   tunnelWall(cx, cy, cz, r)   a bore wall hit {normal, depth, contactPoint}, or null
 *   extra(cx, cy, cz, r, hits)  any further contacts appended in place (the lab's ramp, the barrel cube's kick)
 * @returns {(cx, cy, cz, r, footprint?, axle?) => Array<{normal, depth, contactPoint, surface?}>}
 */
export function makeQueryContacts (w) {
  let qy = 0, qh   // the query's height, and the surface patch shared by one tire's samples (undefined = none)
  const patch = {}
  const gH = (x, z) => w.groundH(x, z, qy, qh), gN = (x, z) => w.groundN(x, z, qy, qh)
  const tire = {}
  return function queryContacts (cx, cy, cz, r, footprint = false, axle = undefined) {
    const hits = []
    qy = cy

    // FEAT-70: a wheel is solved as the tire CYLINDER it is (src/tire-contact.js) — the surface point closest to the
    // axle across three lines of the tread, depth along the radial line, the ground's own normal at the pressure center
    // (PERF-39: never radial at an edge, that popped tires) — so a curb ahead lifts the wheel continuously and ground
    // BESIDE the tire lifts nothing.
    if (footprint && axle && r > 0 && w.params.wheelFootprint !== false) {
      // PERF-43: ONE surface patch for the whole tire, at its hub — the road context every tread and normal sample
      // within 1 m shares (road.js surfacePatch); each sample then does only its own local maths, and its height is
      // what a fresh evaluation there gives (test/hint-reuse.mjs). PERF-39 shared one road resolve the same way.
      qh = w.patchAt?.(cx, cz, cy, patch)
      const c = tireContact(gH, gN, cx, cy, cz, r, w.params.wheelWidth, axle, tire)
      const surface = qh?.surface   // FEAT-423: what the tire stands on (road.js surfaceAt); undefined in the lab
      qh = undefined
      if (c) hits.push({ normal: new THREE.Vector3(c.nx, c.ny, c.nz), depth: c.depth, contactPoint: new THREE.Vector3(c.px, c.py, c.pz), surface })
    } else {
      const h = gH(cx, cz), gd = h + r - cy
      if (gd > 0) {
        const n = gN(cx, cz)
        hits.push({ normal: new THREE.Vector3(n.x, n.y, n.z), depth: gd, contactPoint: new THREE.Vector3(cx, h, cz) })
      }
    }

    w.extra?.(cx, cy, cz, r, hits)
    const solidFrom = hits.length

    // FEAT-06b: prop hard contacts (trunks = capsule, rocks/boulders = their mesh) from the per-chunk collidable grid
    // — bushes are not here (soft drag, once per step). Same {normal, depth, contactPoint} shape.
    w.props?.()?.queryProps(cx, cy, cz, r, hits)   // appends in place (S-49)

    // FEAT-46: the POI marker cube is SOLID — a marker you drive through reads as scenery.
    const poiHit = w.pois?.()?.queryContact(cx, cy, cz, r)
    if (poiHit) {
      const t = r - poiHit.depth   // query center back along −normal to the solid's surface
      hits.push({
        normal: new THREE.Vector3(poiHit.nx, poiHit.ny, poiHit.nz),
        depth: poiHit.depth,
        contactPoint: new THREE.Vector3(cx - poiHit.nx * t, cy - poiHit.ny * t, cz - poiHit.nz * t),
      })
    }

    // BUG-185: the props and the POI cube answer a SPHERE of the wheel's radius, which stands 0.37 m out from the hub
    // where the tire's sidewall stands 0.12 m. A trunk beside the rear wheel was felt 25 cm outboard of the tire, 23 cm
    // outboard of the body's flank (0.85 m), and "past the soft band" (on the rim) while still 10 cm clear of the
    // sidewall: a 15 mph side hit pinch-flatted the tire before the body ever touched the tree. A wheel query re-measures
    // each of these hits as the tire CYLINDER along the same normal n: the cylinder reaches r·√(1 − (n·A)²) + (w/2)·|n·A|
    // from the hub where the sphere reaches r, so the overlap along n is the sphere's less the difference. A hit on the
    // tread (n ⟂ A) is unchanged. The bore wall below keeps the sphere: it has no engine mirror for the body to meet.
    // ponytail: one axis (the sphere's normal), not the cylinder's full contact — exact for a trunk square beside or
    // square ahead of the tire, never drops a real contact (no overlap on one axis is a separation), at worst a few mm of
    // phantom at the tread's corner.
    if (footprint && axle && r > 0) {
      const hw = w.params.wheelWidth / 2
      let k = solidFrom
      for (let i = solidFrom; i < hits.length; i++) {
        const h = hits[i], c = Math.abs(h.normal.x * axle.x + h.normal.y * axle.y + h.normal.z * axle.z)
        h.depth -= r - r * Math.sqrt(Math.max(0, 1 - c * c)) - hw * c
        if (h.depth > 0) hits[k++] = h
      }
      hits.length = k
    }

    // BUG-37: a bore's curved WALL — the ground above resolves only its floor.
    const wallHit = w.tunnelWall?.(cx, cy, cz, r)
    if (wallHit) hits.push(wallHit)

    return hits
  }
}

/** Sphere-vs-triangle contacts for a list of [[x,y,z]×3] triangles — the lab ramp and the kick ramp. */
export function _triContacts (tris, cx, cy, cz, r, hits) {
  for (const [[ax, ay, az], [bx, by, bz], [ex, ey, ez]] of tris) {
    const cp = closestPointOnTriangle(cx, cy, cz, ax, ay, az, bx, by, bz, ex, ey, ez)
    const dx = cx - cp.x, dy = cy - cp.y, dz = cz - cp.z
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
    const depth = r - dist
    if (depth <= 0) continue
    // WR-05: skip degenerate contacts where sphere center lies exactly on the triangle surface.
    // inv = 0 would produce a zero-length normal; applying it gives Fn*zero = no force despite
    // positive depth, allowing the object to penetrate silently. Use triangle face normal as
    // fallback only when we can safely recover it — for now, skip and rely on adjacent contacts.
    if (dist < 1e-8) continue
    const inv = 1 / dist
    hits.push({
      normal: new THREE.Vector3(dx * inv, dy * inv, dz * inv),
      depth,
      contactPoint: cp
    })
  }
}

/**
 * Closest point on a filled triangle ABC to query point P.
 * Algorithm: Ericson "Real-Time Collision Detection" §5.1.5 — barycentric-coordinate clamping.
 * All arithmetic on plain scalars; returns a new THREE.Vector3.
 */
export function closestPointOnTriangle (px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  // Edge vectors
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const acx = cx - ax, acy = cy - ay, acz = cz - az

  // P − A
  const apx = px - ax, apy = py - ay, apz = pz - az

  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  if (d1 <= 0 && d2 <= 0) return new THREE.Vector3(ax, ay, az)  // vertex A

  // P − B
  const bpx = px - bx, bpy = py - by, bpz = pz - bz
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return new THREE.Vector3(bx, by, bz)  // vertex B

  // P − C
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return new THREE.Vector3(cx, cy, cz)  // vertex C

  // Edge AB
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return new THREE.Vector3(ax + v * abx, ay + v * aby, az + v * abz)
  }

  // Edge AC
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return new THREE.Vector3(ax + w * acx, ay + w * acy, az + w * acz)
  }

  // Edge BC
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6))
    return new THREE.Vector3(bx + w * (cx - bx), by + w * (cy - by), bz + w * (cz - bz))
  }

  // Interior
  const denom = 1 / (va + vb + vc)
  const v = vb * denom, w = vc * denom
  return new THREE.Vector3(ax + v * abx + w * acx, ay + v * aby + w * acy, az + v * abz + w * acz)
}
