// test/contact-shadow.mjs — FEAT-402 brick 3: the truck's contact shadow lies on the plane of its four tire contacts,
// aligned with the heading on that plane, sized from track + wheelbase, and fades with the wheels that carry load.
//
//   node test/contact-shadow.mjs
import * as THREE from 'three'
import { createContactShadow, CONTACT_SHADOW } from '../src/contact-shadow.js'

let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; console.log('FAIL', msg) } }
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol

const scene = new THREE.Scene(), cs = createContactShadow(scene)
check(scene.children.includes(cs.mesh), 'the quad is in the scene from load')
// A 12° cross-slope (falls to +x) under a truck heading 30° off −Z; contacts at track 1.45, wheelbase 2.85.
const slope = 12 * Math.PI / 180, head = 30 * Math.PI / 180, T = 1.45, WB = 2.85
const n = new THREE.Vector3(Math.sin(slope), Math.cos(slope), 0)
const fwd0 = new THREE.Vector3(-Math.sin(head), 0, -Math.cos(head)), fwd = fwd0.clone().addScaledVector(n, -fwd0.dot(n)).normalize()
const right = new THREE.Vector3().crossVectors(fwd, n).normalize(), base = new THREE.Vector3(40, 3, -12)
const at = (side, ahead) => base.clone().addScaledVector(right, side * T / 2).addScaledVector(fwd, ahead * WB / 2)
const pts = [at(-1, 1), at(1, 1), at(-1, -1), at(1, -1)]
for (let i = 0; i < 60; i++) cs.update(pts, 4, fwd0, T, WB)
const m = cs.mesh.matrix, X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3()
m.extractBasis(X, Y, Z); P.setFromMatrixPosition(m)
check(near(Y.clone().normalize().dot(n), 1), `normal ${Y.clone().normalize().toArray()} vs the slope's ${n.toArray()}`)
check(near(Z.clone().normalize().dot(fwd), -1), 'long axis on the heading (local −Z = forward)')
check(near(X.length(), T + 2 * CONTACT_SHADOW.padW) && near(Z.length(), WB + 2 * CONTACT_SHADOW.padL), `size ${X.length()} × ${Z.length()}`)
check(P.distanceTo(base.clone().addScaledVector(n, 0.02)) < 1e-6, `centre ${P.toArray()} vs ${base.toArray()} + 2 cm`)
check(near(cs.mesh.material.opacity, CONTACT_SHADOW.opacity, 1e-3), `all four loaded: opacity ${cs.mesh.material.opacity}`)
for (let i = 0; i < 60; i++) cs.update(pts, 0, fwd0, T, WB)
check(cs.mesh.material.opacity < 0.01, `airborne: opacity ${cs.mesh.material.opacity} fades out`)
CONTACT_SHADOW.enabled = false
cs.update(pts, 4, fwd0, T, WB)
check(cs.mesh.material.opacity === 0 && cs.mesh.visible, 'off = opacity 0, still drawn (no recompile)')
CONTACT_SHADOW.enabled = true

console.log(fails ? `FAIL: ${fails} check(s)` : 'PASS')
process.exit(fails ? 1 : 0)
