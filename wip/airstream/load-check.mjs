// ASSET-10 load check: node GLTFLoader.parse (the ASSET-93 way) + size, seat, forward, materials.
//   node wip/airstream/load-check.mjs
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
const buf = readFileSync('assets/models/airstream-trailer.glb')
const gltf = await new Promise((res, rej) =>
  new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), '', res, rej))
gltf.scene.updateMatrixWorld(true)
let meshes = 0, tris = 0, tex = 0
const mats = new Set()
const v = new THREE.Vector3()
let jackZ = Infinity   // the tongue end: lowest z among points near the ground
gltf.scene.traverse(o => {
  if (!o.isMesh) return
  meshes++
  const g = o.geometry
  tris += (g.index ? g.index.count : g.attributes.position.count) / 3
  for (const m of [o.material].flat()) {
    mats.add(m.name); if (m.map) tex++
  }
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)
    if (v.y < 0.6 && Math.abs(v.x) < 0.2) jackZ = Math.min(jackZ, v.z)
  }
})
const b = new THREE.Box3().setFromObject(gltf.scene), s = b.getSize(new THREE.Vector3())
const fails = []
const ok = (c, m) => { if (!c) fails.push(m) }
ok(Math.abs(b.min.y) < 1e-4, `base not seated: min y ${b.min.y}`)
ok(Math.abs(b.min.z + b.max.z) < 1e-3 && Math.abs(b.min.x + b.max.x) < 1e-3, 'footprint not centred')
ok(jackZ < -3.5, `tongue not on -Z (lowest tongue point z ${jackZ.toFixed(2)})`)
ok(tex === 0, `${tex} textures`)
ok(tris <= 1800, `${tris} tris over budget`)
console.log(`meshes ${meshes}, tris ${tris}, textures ${tex}, materials ${[...mats].join(' ')}`)
console.log(`size x ${s.x.toFixed(3)} y ${s.y.toFixed(3)} z ${s.z.toFixed(3)} m; tongue tip z ${jackZ.toFixed(2)}`)
console.log(fails.length ? 'FAIL ' + fails.join('; ') : 'PASS')
process.exit(fails.length ? 1 : 0)
