// src/model-service.js — hand-modeled asset import service (FEAT-59).
//
// The gap this closes: only vehicles could load GLBs (src/vehicle-model.js); everything else in
// the world is procedural. This service turns a registry key (data/prop-models.js) into a
// ready-to-place Object3D for any consumer — mission items now (the thrown newspaper roll),
// static POI dressing later, dynamic physics props eventually (the record carries the authored
// collision metadata verbatim so nothing re-plumbs).
//
// Contract:
//   getModel(key)   → Promise<record>. One fetch per key ever — concurrent callers share the
//                     in-flight promise, later callers get a cache hit. NEVER rejects: a missing
//                     key or failed fetch logs and resolves to a pink-cube fallback record with
//                     failed: true, so downstream code has one code path.
//   spawnModel(key, { variant }) → THREE.Group, returned SYNCHRONOUSLY so callers can position/parent it
//                     immediately without stalling the frame loop; the model meshes backfill into
//                     the group when the load resolves (pink 0.5 m cube if it never does).
//                     The group is empty for the first few frames of a cold spawn — by design.
//
// Loader is the bare GLTFLoader — no Draco/KTX2 decoder attached (ASSETS.md: assets are exported
// plain). Model-local convention: base-seated (lowest point at y=0), forward = -Z.

import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { PEOPLE } from '../data/people.js'
import { cutFigure } from './people-rig.js'

const _records = new Map()   // key → Promise<record>; the promise IS the dedup + cache
const _loaded = new Map()    // key → record, once its load resolved (FEAT-278: spawnModel clones those synchronously)

/**
 * Build the curated recolor pool declared by spec.palette (data/prop-models.js).
 *
 * *** THE TRAP THIS EXISTS TO AVOID ***  Object3D.clone() copies the scene graph but SHARES
 * geometry and materials by reference, which is exactly why spawning is cheap. So calling
 * `.color.set()` on a spawned model's material recolors EVERY instance of that model in the
 * world, including ones already standing in the scene. Per-spawn recolor has to swap the
 * material OBJECT, never mutate the shared one.
 *
 * Cloning a material per spawn would work and is wrong: with a curated pool there are only ever a
 * handful of distinct colors, so we build each ONCE here, at load, and every spawn of variant n
 * points at the same shared material. A hundred gnomes cost three coat materials, not a hundred.
 * (Draw calls are unaffected either way — these models are cloned, not instanced, so each spawn
 * already submits one draw per material.)
 *
 * Variant 0 reuses the authored material untouched; test/model-palette.mjs asserts the palette's
 * first entry still matches the .glb, so "authored" and "variant 0" cannot drift apart.
 *
 * @returns {{byName: Map<string, THREE.Material[]>, count: number} | null}
 */
export function buildPalette (template, spec) {
  const decl = spec?.palette
  if (!decl) return null
  const keys = Object.keys(decl)
  const byName = new Map()
  let count = 0
  template.traverse((o) => {
    if (!o.isMesh) return
    for (const mat of (Array.isArray(o.material) ? o.material : [o.material])) {
      if (!mat || byName.has(mat.name)) continue
      const key = keys.find(k => mat.name.includes(k))   // substring, as ASSETS.md specifies
      if (!key) continue
      const colours = decl[key]
      count = Math.max(count, colours.length)
      byName.set(mat.name, colours.map(([r, g, b], i) => {
        if (i === 0) return mat
        const v = mat.clone()
        v.name = `${mat.name}#${i}`
        // LINEAR, matching glTF baseColorFactor and the palette declaration. Passing sRGB here is
        // the classic way to get a washed-out variant next to a correct default.
        v.color.setRGB(r, g, b, THREE.LinearSRGBColorSpace)
        return v
      }))
    }
  })
  if (!byName.size) {
    console.warn(`[model-service] '${spec.url}' declares a palette for [${keys}] but no material ` +
                 'name matched — a material was probably renamed on re-export.')
    return null
  }
  return { byName, count }
}

/** Point a freshly cloned model's meshes at the chosen variant's shared materials. */
function _applyVariant (root, palette, variant) {
  const pick = (mat) => {
    const list = palette.byName.get(mat?.name)
    if (!list) return mat
    return list[((variant % list.length) + list.length) % list.length]   // negatives too
  }
  root.traverse((o) => {
    if (!o.isMesh) return
    o.material = Array.isArray(o.material) ? o.material.map(pick) : pick(o.material)
  })
}

/** DEC-836: a person is 10 to 14 flat materials that differ only in color: one mesh with vertex colors, so one draw call each.
 *  FEAT-427: beside that mesh ('whole'), the same figure cut into parts that turn ('rig', hidden), which src/people-rig.js moves near the camera. */
export function mergeFigure (scene, spec = {}) {
  const geos = [], ends = []   // ends: [first vertex past it, its material's name]
  let name = ''
  scene.updateMatrixWorld(true)
  scene.traverse((o) => {
    if (!o.isMesh) return
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld), n = g.attributes.position.count
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k)
    const c = o.material.color
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3))
    geos.push(g)
    name = o.material.name
    ends.push([(ends.at(-1)?.[0] ?? 0) + n, name])
  })
  const root = new THREE.Group()
  const whole = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ name, vertexColors: true, roughness: 0.9, metalness: 0 }))
  whole.name = 'whole'
  root.add(whole)
  const rig = spec.still ? null : cutFigure(whole.geometry, (i) => ends.find(e => i < e[0])[1], whole.material)
  if (rig) { rig.visible = false; root.add(rig) }
  return root
}

// Failure fallback (ratified 2026-08-03): a 0.5 m pink cube — loud in-world, never a silent
// no-op, never null. Base-seated like a real asset so placement code behaves identically.
function _fallbackTemplate () {
  const geo = new THREE.BoxGeometry(0.5, 0.5, 0.5)
  geo.translate(0, 0.25, 0)
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff00ff }))
  mesh.name = 'model-fallback'
  const group = new THREE.Group()
  group.add(mesh)
  return group
}

function _finish (m) {
  if (m.side === THREE.DoubleSide) m.shadowSide = THREE.BackSide
  if (!m.transparent && !m.alphaTest) m.alphaToCoverage = true   // the built-edge dissolve (sky.js)
  return m
}

/**
 * BUG-344: every KIND of material the shipped .glbs hold (two-sided, see-through, textured, vertex-colored). A kind is what a shader
 * program is keyed on, so one stand-in of each (main.js _standIns) builds the shaders of a model that loads in the middle of a
 * run, a job's cargo above all, behind the loading screen. Gate light-states reads the .glbs against this list.
 */
export const MODEL_KINDS = ['', '2', 'c', '2c', 'm', '2m', 'mc', 'b', '2b', 'bc']   // 2 sides, b(lend), m(ap), c(olors)
let _kindMats = null   // kept: a program lives as long as a material that uses it
export function kindMaterials () {
  if (_kindMats) return _kindMats
  const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
  map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true
  return (_kindMats = MODEL_KINDS.map(k => _finish(new THREE.MeshStandardMaterial({
    side: k.includes('2') ? THREE.DoubleSide : THREE.FrontSide, transparent: k.includes('b'), depthWrite: !k.includes('b'),
    map: k.includes('m') ? map : null, vertexColors: k.includes('c'),
  }))))
}

export const loadedModels = () => [..._loaded.values()]   // the records loaded so far (BUG-344: main.js warms their shaders)
export const modelsPending = () => _loaded.size < _records.size

/**
 * Resolve a registry key to a cached model record.
 * @param {string} key — a key of PROP_MODELS or PEOPLE
 * @returns {Promise<{key, spec, template: THREE.Group, collision, failed: boolean}>}
 *   template is the SHARED master — clone it (spawnModel does); never add it to a scene directly.
 */
export function getModel (key) {
  let promise = _records.get(key)
  if (promise) return promise

  const spec = PROP_MODELS[key] ?? PEOPLE[key]
  promise = new Promise((resolve) => {
    if (!spec) {
      console.warn(`[model-service] unknown model key '${key}'; pink-cube fallback`)
      resolve({ key, spec: null, template: _fallbackTemplate(), collision: null, failed: true })
      return
    }
    new GLTFLoader().load(spec.url, (gltf) => {
      if (PEOPLE[key]) gltf.scene = mergeFigure(gltf.scene, PEOPLE[key])
      // A doubleSided glTF material casts from BOTH faces, so the sunlit outer wall writes its own
      // depth into the shadow map and self-shadows: sun-angle-dependent stripes ("corduroy") on
      // trailer-home-a / winnebago. Cast from back faces only — closed shells, so the silhouette
      // is unchanged. Set before buildPalette so variant clones inherit it.
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return
        for (const m of [].concat(o.material)) _finish(m)
      })
      resolve({
        key, spec, template: gltf.scene, collision: spec.collision ?? null, failed: false,
        palette: buildPalette(gltf.scene, spec),
      })
    }, undefined, (err) => {
      console.warn(`[model-service] '${key}' GLB load failed; pink-cube fallback:`, err)
      resolve({ key, spec, template: _fallbackTemplate(), collision: spec.collision ?? null, failed: true })
    })
  })
  _records.set(key, promise)
  promise.then((rec) => { _loaded.set(key, rec) })
  return promise
}

/**
 * Clone a loaded record's template and dress it in palette variant `variant` (BUG-43). Split out of
 * spawnModel so test/model-variant.mjs runs the exact clone + material-swap path headless, on a
 * GLTFLoader.parse() of the shipped .glb, without a fetch.
 */
export function instantiate (rec, variant = 0) {
  const inst = rec.template.clone(true)
  if (rec.palette && variant) _applyVariant(inst, rec.palette, variant)
  return inst
}

/**
 * Spawn an instance of a registered model.
 * Returns a Group synchronously (dressed at once when the model is already loaded, else empty until the shared load
 * resolves, then backfilled — clones share geometry/materials with the template, so per-spawn cost is scene-graph
 * nodes only).
 * @param {string} key — a key of PROP_MODELS
 * @param {{castShadow?: boolean, receiveShadow?: boolean, variant?: number}} [opts]
 *   `onReady(inst)` runs once the clone is in the group (the spawn itself is async). Shadow flags are per-spawn (default cast, don't receive: right for small items; a static POI
 *   prop may want both). `variant` selects from the model's curated palette if it declares one —
 *   ANY integer, taken modulo the palette length, so callers pass a raw hash and never track the
 *   count. THE CALLER OWNS DETERMINISM: derive it from the seed the way poi.js derives modelKey
 *   (hash32(`...:${seed}:${id}`)), never Math.random(). Default 0 = the authored color.
 * @returns {THREE.Group} — origin at the model's base (y=0), forward = -Z.
 *   userData.collision / userData.failed are set when the load resolves.
 */
export function spawnModel (key, opts = {}) {
  const { castShadow = true, receiveShadow = false, variant = 0, onReady = null } = opts
  const root = new THREE.Group()
  root.name = `model:${key}`
  // FEAT-278: an already-loaded model clones NOW, inside the caller's frame budget (the clutter stream), never as a
  // microtask burst after it.
  const dress = (rec) => {
    const inst = instantiate(rec, variant)
    inst.traverse((o) => {
      if (o.isMesh) { o.castShadow = castShadow; o.receiveShadow = receiveShadow }
    })
    root.add(inst)
    root.userData.collision = rec.collision
    root.userData.failed = rec.failed
    onReady?.(inst)   // FEAT-214: callers that need the model's materials (night lamps) hook here
  }
  const rec = _loaded.get(key)
  if (rec) dress(rec)
  else getModel(key).then(dress)
  return root
}
