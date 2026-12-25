/**
 * Gate: the out-of-round tire MESH agrees with the out-of-round CONTACT RADIUS.
 *
 * params.wheelRunout is modeled twice, on purpose:
 *   - suspension.js effectiveWheelRadius() — the radius the contact query uses, R + A·sin(phase + φc)
 *   - vehicle-model.js applyWheelRunout()  — tread vertices displaced by carcassRadialOffset(psi)
 *
 * If those two disagree in phase the tire visibly bulges somewhere other than where the truck is
 * hopping — and a 180° error reads as inverted (tire smallest exactly when the body is highest).
 * So this walks the REAL mesh transform chain numerically instead of trusting the derivation:
 *
 *   build frame (spin axis +X, vertex at psi = atan2(z, y))
 *     -> left-side assembly mirror, rotation.y = PI          : (y, z) -> (y, -z)
 *     -> wheel group spin about +X by -phase                 : psi -> psi - phase
 *     -> lowest point of the ring is the contact patch
 *
 * ...then compares the lowest point's ground clearance to effectiveWheelRadius() at the same phase.
 *
 * The two do not agree exactly, and should not: once the tire is out of round its lowest point is
 * no longer at carcass angle PI, so the mesh clears the ground by a shade MORE than the radius the
 * physics evaluates AT that angle. That gap is second order, ~(nA)²/2R, so the tolerance is (nA)²/R
 * and the sign of the gap is asserted too. Any phase or sign error would be ~2A — 20 to 50 mm, two
 * orders of magnitude above the tolerance.
 *
 * The last check pins the SHAPE: the carcass must have exactly RUNOUT_HARMONIC high spots per
 * revolution, at the stated peak-to-peak. Everything above would pass just as happily on the wrong
 * harmonic, since it only ever compares the mesh to the physics — and those two share n.
 *
 * BUG-357: the built tire must also be CLOSED. Every edge of its carcass is shared by two triangles, except the
 * outboard bead, which must sit on the rim's barrel. Checked on the real meshes, for every size and bend a tire can take.
 */
import * as THREE from 'three'
import { createVehicleModel } from '../src/vehicle-model.js'
import { VEHICLES } from '../data/vehicles.js'
import { PARTS } from '../data/parts.js'
import { carcassRadialOffset, effectiveWheelRadius, RUNOUT_HARMONIC } from '../src/suspension.js'
import { RANGER_PARAMS } from '../data/ranger.js'

const R    = RANGER_PARAMS.wheelRadius
const N    = 20000            // ring samples; min-y search resolution
let fails  = 0

function contactClearance (corner, phase, runout) {
  // Tread ring in the build frame, displaced by the carcass offset, pushed through the chain.
  const left = (corner === 0 || corner === 2)
  let lowest = Infinity
  for (let k = 0; k < N; k++) {
    const psi = (k / N) * Math.PI * 2
    const r   = R + carcassRadialOffset(corner, psi, runout)
    let y = r * Math.cos(psi)
    let z = r * Math.sin(psi)
    if (left) z = -z                                   // assembly.rotation.y = PI
    const c = Math.cos(-phase), s = Math.sin(-phase)   // spinQ: about +X by -phase
    const yS = y * c - z * s
    if (yS < lowest) lowest = yS
  }
  return -lowest                                       // hub height above the contact patch
}

for (const runout of [0, 0.005, 0.020, 0.050]) {
  const params = { ...RANGER_PARAMS, wheelRunout: runout }
  for (let corner = 0; corner < 4; corner++) {
    for (let k = 0; k < 16; k++) {
      const phase = (k / 16) * Math.PI * 2
      const mesh    = contactClearance(corner, phase, runout)
      const physics = effectiveWheelRadius(corner, { wheelPhase: [phase, phase, phase, phase] }, params)
      const A   = 0.5 * runout * RUNOUT_HARMONIC
      const tol = (A * A) / R + 1e-6            // second-order contact-point offset + search noise
      const err = mesh - physics                // signed: the eccentric mesh must clear by MORE
      if (!(err >= -1e-9 && err <= tol)) {
        fails++
        console.log(`FAIL runout=${runout} corner=${corner} phase=${phase.toFixed(3)} ` +
                    `mesh=${mesh.toFixed(5)} physics=${physics.toFixed(5)} ` +
                    `err=${err.toExponential(2)} tol=${tol.toExponential(2)}`)
      }
    }
  }
}

// Shape check: the carcass must swing the full peak-to-peak, and cross zero exactly 2n times per
// revolution — n high spots and n low spots. n=1 is an eccentric (egg) tire, n=2 an oval one.
for (let corner = 0; corner < 4; corner++) {
  const M = 4096
  const swing = [...Array(M)].map((_, k) => carcassRadialOffset(corner, (k / M) * Math.PI * 2, 0.020))
  const pp = Math.max(...swing) - Math.min(...swing)
  if (Math.abs(pp - 0.020) > 1e-6) {
    fails++
    console.log(`FAIL corner=${corner} peak-to-peak carcass swing ${pp.toFixed(6)} m, expected 0.020 m`)
  }
  let crossings = 0
  for (let k = 0; k < M; k++) if (swing[k] < 0 !== swing[(k + 1) % M] < 0) crossings++
  if (crossings !== 2 * RUNOUT_HARMONIC) {
    fails++
    console.log(`FAIL corner=${corner} carcass has ${crossings / 2} high spots per revolution, ` +
                `expected RUNOUT_HARMONIC = ${RUNOUT_HARMONIC}`)
  }
}

// BUG-357: the closed carcass (docblock).
THREE.DefaultLoadingManager.setURLModifier(() => 'data:,')   // headless: the wheels are procedural and built at once; the body never loads
const TOL = 1e-6                                            // 1 µm: float32 noise, not geometry
const RADII = [null, ...new Set(Object.values(PARTS).map((p) => p.radius).filter(Boolean))]   // null = the stock size
let built = 0
for (const [name, car] of Object.entries(VEHICLES)) for (const radius of RADII) for (const runout of [0, 0.05]) {
  const { wheelMeshes } = createVehicleModel(new THREE.Scene(), { ...car, _wheelRadius: Array(4).fill(radius), wheelRunout: runout }, undefined, { keyBindings: false })
  wheelMeshes.forEach((wheel, corner) => {
    const [tire, rim] = wheel.children[0].children.map((m) => m.geometry.attributes.position.array)
    const key = (v) => [0, 1, 2].map((k) => Math.round(tire[3 * v + k] / 1e-5)).join()
    const inboard = -car.wheelWidth / 2, edges = new Map()
    for (let t = 0; t < tire.length / 3; t += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(tire, 3 * (t + k)))
      const nx = y.clone().sub(x).cross(z.clone().sub(x)).x
      if (nx > 0 && [x, y, z].every((p) => Math.abs(p.x - inboard) < TOL)) continue   // the disc seen through the rim's holes: a liner, not carcass
      if (new Set([t, t + 1, t + 2].map(key)).size < 3) continue   // the lathe's zero-area triangles on the axle
      for (const [a, b] of [[t, t + 1], [t + 1, t + 2], [t + 2, t]]) {
        const ka = key(a), kb = key(b), rev = `${kb}|${ka}`
        if (edges.has(rev)) edges.delete(rev); else edges.set(`${ka}|${kb}`, a)
      }
    }
    built++
    for (const v of edges.values()) {   // an open edge: how far is the nearest rim vertex?
      let d = Infinity
      for (let r = 0; r < rim.length; r += 3) d = Math.min(d, Math.hypot(rim[r] - tire[3 * v], rim[r + 1] - tire[3 * v + 1], rim[r + 2] - tire[3 * v + 2]))
      if (d > TOL && fails++ < 5) console.log(`FAIL ${name} radius=${radius ?? 'stock'} runout=${runout} corner=${corner}: open tire edge at x=${tire[3 * v].toFixed(4)}, ${(d * 1000).toFixed(2)} mm off the rim`)
    }
  })
}

console.log(fails === 0
  ? `PASS wheel-runout-mesh: harmonic ${RUNOUT_HARMONIC} (${RUNOUT_HARMONIC === 1 ? 'eccentric' : 'oval'}); ` +
    'tire mesh and contact radius agree in phase (4 runouts x 4 corners x 16 phases); ' +
    `${built} built tires closed`
  : `FAIL wheel-runout-mesh: ${fails} mismatches`)
process.exit(fails === 0 ? 0 : 1)
