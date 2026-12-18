// src/contact-shadow.js — FEAT-402 brick 3 (DEC-770): a soft contact shadow under the truck.
//
// The part of screen-space AO the owner liked ("a soft contact shadow under the truck") without the pass (DEC-516
// stands): one soft-edged dark quad on the ground under the body. It lies on the plane through the four tire contact
// points (hub minus the wheel radius along body-down), so it follows the road deck, the terrain and a prop alike, and
// it is aligned with the truck's heading on that plane. Its opacity follows how many wheels carry load (smoothed per
// frame), so it fades as the truck takes off or rolls over. It does not reach into the bed or the arches, which was
// the complaint about the baked AO.
//
// Program set: the quad is in the scene from load and is never hidden; off is opacity 0 (one quad, no recompile).
// ponytail: the wheel-load smoothing is per render frame, not per second; fine at 30–120 fps.
import * as THREE from 'three'

export const CONTACT_SHADOW = {
  enabled: true,
  opacity: 0.55,   // darkness at the centre with all four wheels loaded
  padW: 0.3,       // m added each side of the track
  padL: 0.75,      // m added front and back of the wheelbase
}

/** The soft footprint: a rounded rectangle, full inside 45 % of each half-extent, falling to 0 at the edge. */
function footprintTexture () {
  const N = 64, data = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = Math.abs((i + 0.5) / N * 2 - 1), v = Math.abs((j + 0.5) / N * 2 - 1)
    const qx = Math.max(u - 0.45, 0), qy = Math.max(v - 0.45, 0), d = Math.min(1, Math.hypot(qx, qy) / 0.55)
    const s = 1 - d * d * (3 - 2 * d)
    data[(j * N + i) * 4 + 3] = Math.round(255 * s * s)
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

export function createContactShadow (scene) {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)   // in XZ, normal +Y, local −Z = the truck's forward
  const mat = new THREE.MeshBasicMaterial({ color: 0x000000, map: footprintTexture(), transparent: true, opacity: 0,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'contact-shadow'
  mesh.userData.params = CONTACT_SHADOW   // test/feat402-shots.mjs flips `enabled` through the scene graph
  mesh.matrixAutoUpdate = false
  scene.add(mesh)
  let load = 0
  const c = new THREE.Vector3(), n = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3()
  const fw = new THREE.Vector3(), rt = new THREE.Vector3(), bk = new THREE.Vector3(), m = new THREE.Matrix4()

  /**
   * @param {THREE.Vector3[]} pts  the four tire contact points, world (0 FL, 1 FR, 2 RL, 3 RR)
   * @param {number} loaded        how many of the four carry load (0..4)
   * @param {THREE.Vector3} fwd    the truck's forward, world
   * @param {number} track, wheelbase  m
   */
  function update (pts, loaded, fwd, track, wheelbase) {
    const p = CONTACT_SHADOW
    load += (loaded / 4 - load) * 0.15
    mat.opacity = p.enabled ? p.opacity * load : 0
    c.copy(pts[0]).add(pts[1]).add(pts[2]).add(pts[3]).multiplyScalar(0.25)
    n.crossVectors(d1.subVectors(pts[1], pts[2]), d2.subVectors(pts[0], pts[3]))
    if (n.y < 0) n.negate()
    if (n.lengthSq() < 1e-12) n.set(0, 1, 0)
    n.normalize()
    fw.copy(fwd).addScaledVector(n, -fwd.dot(n))
    if (fw.lengthSq() < 1e-12) fw.set(0, 0, -1)
    fw.normalize()
    bk.copy(fw).negate()
    rt.crossVectors(n, bk)
    m.makeBasis(rt, n, bk)
    m.scale(d1.set(track + 2 * p.padW, 1, wheelbase + 2 * p.padL))
    m.setPosition(c.addScaledVector(n, 0.02))
    mesh.matrix.copy(m)
    mesh.matrixWorldNeedsUpdate = true
  }
  return { mesh, update }
}
