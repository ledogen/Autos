/**
 * src/clouds.js — FEAT-335: low-poly cumulus, real geometry, out to the horizon for a handful of draw calls.
 *
 * THE TRICK. SHAPE_COUNT cloud shapes are built once at load (merged, displaced icospheres, flat-bottomed,
 * faceted). Each shape is ONE InstancedMesh (instancing: the GPU draws every copy of one mesh in a single draw
 * call, each copy with its own transform), so the whole sky is SHAPE_COUNT draw calls whatever the cover.
 * Placement is a pure hash of a world grid cell (seedFor(seed, 'clouds', i, j)): each cell holds at most one
 * cloud, its position jittered over the WHOLE cell, its size, yaw, height, squash and shape all drawn from the
 * same hash, and it exists only if a second draw beats a low-frequency cover noise (clumps and gaps). So the
 * sky is the same every visit to a place, endless, and has no lattice to see. The instance list is rewritten
 * only when the camera crosses into a new cell (~ every 20 s at road speed): no per-frame geometry work.
 *
 * DRIFT. The grid lives in a frame that slides with ONE wind vector (direction from the seed, speed a slider):
 * the group is offset by wind·t, and the cells are picked around the camera's position in that frame.
 *
 * FAR PLANE (camera.far = 1000 m) and THE FOG. The world's fog reaches 100 % at the drawn terrain edge
 * (184 m on Normal), which would erase every cloud, and the clouds stand out to RANGE (9 km). So:
 *   - Depth: in the vertex shader a vertex further than REMAP_NEAR (past all drawn terrain, ≤ ~780 m on Ultra) is
 *     slid along its own ray from the eye to a depth compressed into [REMAP_NEAR, 0.985·far]. A point moved along
 *     its eye ray projects to the same pixel, so the cloud looks exactly as at its true distance; it is just
 *     never clipped, sorts behind all terrain, and keeps its order against other clouds (~20 m of true depth per
 *     depth-buffer step at the far end).
 *   - Fog: the clouds replace the fog chunk with their own fade, horizontal distance from FADE_START·RANGE to
 *     RANGE, toward the same fog cube the world fades to (sky.js THE FOG CUBE: the sky's colour in that
 *     direction). Fully faded fragments are discarded, so a cloud past the edge never hides the sun disc or the
 *     stars. Cells enter and leave beyond RANGE, where nothing is drawn: the swap is invisible.
 * LIGHT: MeshLambertMaterial under the scene's own sun / sunFar / hemisphere lights, which sky.js drives, so the
 * clouds take the sun's colour at dusk and go dark at night like the land. No shadows cast or received.
 *
 * NOT BUILT: cloud shadows on the ground. They would need either the far shadow cascade (sunFar) to cover km and
 * take the clouds as casters (texel size collapses) or a separate top-down cloud-mask texture sampled by the
 * terrain/road/prop shaders (a second render of the clouds into a ~512² map each cell change, plus a fetch in
 * every ground fragment). The mask is the right road if the owner wants them.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createNoise2D } from 'simplex-noise'
import { seedFor, mulberry32 } from './seed.js'

// Tunables (debug panel → Clouds (FEAT-335)). Every default is an agent [DEFAULT], awaiting the owner's look.
export const CLOUD_PARAMS = {
  enabled: true,     // [DEFAULT] the quality preset writes it (Low = off); the checkbox overrides
  altitude: 1000,    // [DEFAULT] m, world height of the lowest cloud bases (terrain tops out ~340 m)
  thickness: 250,    // [DEFAULT] m, the band the bases are spread over, above `altitude`
  cover: 0.4,        // [DEFAULT] 0–1, share of cells holding a cloud before the clump noise
  sizeMin: 350,      // [DEFAULT] m, cloud width
  sizeMax: 1100,     // [DEFAULT] m
  drift: 4,          // [DEFAULT] m/s, wind speed (direction from the seed)
}
const SIZE_MAX_LIMIT = 2000   // the sizeMax slider's top: the cell loop's reach is sized for it
const CELL = 700              // m, grid cell; at most one cloud a cell
const RANGE = 9000            // m, horizontal: fully faded here
const FADE_START = 0.3        // × RANGE: the fade toward the sky colour begins
const CLUMP = 0.55            // how far the cover noise swings the per-cell chance
const CLUMP_SCALE = 7000      // m, wavelength of the cover noise
const REMAP_NEAR = 790        // m, view depth past every drawn terrain chunk (see header)
const SHAPE_COUNT = 6
const REACH = Math.ceil((RANGE + CELL * Math.SQRT1_2 + SIZE_MAX_LIMIT / 2) / CELL)   // cells each side
const CAPACITY = (2 * REACH + 1) ** 2

/** One cumulus: a row of overlapping blobs, biggest in the middle, a tower or two on top, displaced and
 *  clipped flat at y = 0. Unit width (x ≈ −0.5…0.5). Non-indexed with face normals, so it shades faceted. */
function buildShape (rnd) {
  const parts = []
  const n = 5 + Math.floor(rnd() * 4)
  const blob = (x, y, z, r) => {
    const g = new THREE.IcosahedronGeometry(r, 1)
    g.translate(x, y, z)
    parts.push(g)
  }
  for (let b = 0; b < n; b++) {
    const t = b / (n - 1) - 0.5                       // −0.5 … 0.5 along the cloud
    const mid = 1 - Math.abs(2 * t)                     // 1 in the middle, 0 at the ends
    const r = 0.11 + 0.13 * mid + 0.05 * rnd()
    blob(t * 0.72 + (rnd() - 0.5) * 0.06, r * (0.15 + 0.35 * rnd()) + 0.06 * mid, (rnd() - 0.5) * 0.22, r)
  }
  const towers = 1 + Math.floor(rnd() * 2)
  for (let k = 0; k < towers; k++) {
    const r = 0.13 + 0.06 * rnd()
    blob((rnd() - 0.5) * 0.3, 0.22 + 0.1 * rnd(), (rnd() - 0.5) * 0.12, r)
  }
  const geo = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  // Lumpy surface: a smooth function of POSITION, so the copies of a shared corner move together (no cracks).
  const a = Array.from({ length: 3 }, () => [rnd() * 40 - 20, rnd() * 40 - 20, rnd() * 40 - 20, rnd() * 6.28])
  const pos = geo.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    let d = 0
    for (const [ax, ay, az, ph] of a) d += Math.sin(v.x * ax + v.y * ay + v.z * az + ph)
    v.multiplyScalar(1 + 0.035 * d)
    pos.setXYZ(i, v.x, Math.max(v.y, 0), v.z)   // the flat base
  }
  geo.computeVertexNormals()   // non-indexed: one normal a face
  geo.deleteAttribute('uv')
  return geo
}

const VERT_PARS = /* glsl */`
uniform vec3 cloudRemap;   // x: view depth where the remap starts, y: depth the furthest cloud lands at, z: true depth span
`
// After fog_vertex (which keeps the TRUE view position in vFogView): slide the vertex along its eye ray.
const VERT_REMAP = /* glsl */`
{
  float dz = -mvPosition.z;
  if (dz > cloudRemap.x) {
    float z2 = cloudRemap.x + (cloudRemap.y - cloudRemap.x) * min((dz - cloudRemap.x) / cloudRemap.z, 1.0);
    gl_Position = projectionMatrix * vec4(mvPosition.xyz * (z2 / dz), 1.0);
  }
}
`
const FRAG_PARS = /* glsl */`
uniform vec2 cloudFade;    // horizontal distance (m): fade start, fully faded
`
const FRAG_FOG = /* glsl */`
{
  vec3 fogW = vFogView * mat3(viewMatrix);
  float f = smoothstep(cloudFade.x, cloudFade.y, length(fogW.xz));
  if (f > 0.995) discard;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(textureCube(skyFogCube, fogW).rgb, 1.0)).rgb, f);
}
`

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

export class CloudSystem {
  constructor (scene, worldSeed) {
    this.group = new THREE.Group()
    this.group.name = 'clouds'
    this._uRemap = { value: new THREE.Vector3(REMAP_NEAR, 985, RANGE) }
    this._uFade = { value: new THREE.Vector2(FADE_START * RANGE, RANGE) }
    this.material = new THREE.MeshLambertMaterial({ color: 0xeef1f5 })
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.cloudRemap = this._uRemap
      sh.uniforms.cloudFade = this._uFade
      sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_REMAP)
      sh.fragmentShader = FRAG_PARS + sh.fragmentShader.replace('#include <fog_fragment>', FRAG_FOG)
    }
    this.meshes = []
    this._ci = this._cj = NaN
    this._wind = new THREE.Vector2()
    this._off = new THREE.Vector2()
    scene.add(this.group)
    this.setSeed(worldSeed)
  }

  /** A new world: new shapes, new wind direction, new cover field. Rebuilds the shapes (once per seed). */
  setSeed (worldSeed) {
    this._seed = worldSeed >>> 0
    const rnd = mulberry32(seedFor(this._seed, 'cloudShapes'))
    for (const m of this.meshes) { this.group.remove(m); m.geometry.dispose(); m.dispose() }
    this.meshes = []
    for (let k = 0; k < SHAPE_COUNT; k++) {
      const m = new THREE.InstancedMesh(buildShape(rnd), this.material, CAPACITY)
      m.count = 0
      m.frustumCulled = false   // instances span 18 km; the GPU clips what is off screen
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      this.group.add(m)
      this.meshes.push(m)
    }
    const a = rnd() * Math.PI * 2
    this._wind.set(Math.cos(a), Math.sin(a))
    this._noise = createNoise2D(mulberry32(seedFor(this._seed, 'cloudCover')))
    this._counts = new Int32Array(SHAPE_COUNT)
    this.invalidate()
  }

  /** Re-place on the next update (a slider moved). */
  invalidate () { this._ci = NaN }

  update (camera, dt) {
    const P = CLOUD_PARAMS
    this.group.visible = P.enabled
    if (!P.enabled) return
    this._off.addScaledVector(this._wind, P.drift * dt)
    this.group.position.set(this._off.x, 0, this._off.y)
    this._uRemap.value.y = 0.985 * camera.far
    const ci = Math.floor((camera.position.x - this._off.x) / CELL)
    const cj = Math.floor((camera.position.z - this._off.y) / CELL)
    if (ci !== this._ci || cj !== this._cj) this._place(ci, cj)
  }

  /** Fill the instance lists for the cells around cell (ci, cj) of the drifting frame. */
  _place (ci, cj) {
    this._ci = ci; this._cj = cj
    const P = CLOUD_PARAMS
    const counts = this._counts.fill(0)
    const cx = (ci + 0.5) * CELL, cz = (cj + 0.5) * CELL
    const keep = RANGE + CELL * Math.SQRT1_2 + P.sizeMax / 2   // anything nearer can reach within RANGE of the camera
    for (let i = ci - REACH; i <= ci + REACH; i++) {
      for (let j = cj - REACH; j <= cj + REACH; j++) {
        const rnd = mulberry32(seedFor(this._seed, 'clouds', i, j))
        const x = (i + rnd()) * CELL, z = (j + rnd()) * CELL
        if ((x - cx) ** 2 + (z - cz) ** 2 > keep * keep) continue
        const chance = P.cover + CLUMP * this._noise(x / CLUMP_SCALE, z / CLUMP_SCALE)
        if (rnd() >= chance) continue
        const w = P.sizeMin + (P.sizeMax - P.sizeMin) * rnd() ** 1.5
        _q.setFromAxisAngle(_up, rnd() * Math.PI * 2)
        _p.set(x, P.altitude + P.thickness * rnd(), z)
        _s.set(w, w * (0.75 + 0.5 * rnd()), w * (0.8 + 0.4 * rnd()))
        const k = Math.floor(rnd() * SHAPE_COUNT)
        this.meshes[k].setMatrixAt(counts[k]++, _m.compose(_p, _q, _s))
      }
    }
    for (let k = 0; k < SHAPE_COUNT; k++) {
      this.meshes[k].count = counts[k]
      this.meshes[k].instanceMatrix.needsUpdate = true
    }
  }

  /** lil-gui folder, same convention as sky.js / moon.js. The checkbox listens: the quality preset writes it too. */
  addGui (gui) {
    const f = gui.addFolder('Clouds (FEAT-335)')
    f.close()
    const re = () => this.invalidate()
    f.add(CLOUD_PARAMS, 'enabled').name('clouds on').listen()
    f.add(CLOUD_PARAMS, 'altitude', 400, 3000, 10).name('base altitude (m)').onChange(re)
    f.add(CLOUD_PARAMS, 'thickness', 0, 1000, 10).name('band thickness (m)').onChange(re)
    f.add(CLOUD_PARAMS, 'cover', 0, 1, 0.01).name('cover').onChange(re)
    f.add(CLOUD_PARAMS, 'sizeMin', 50, SIZE_MAX_LIMIT, 10).name('size min (m)').onChange(re)
    f.add(CLOUD_PARAMS, 'sizeMax', 50, SIZE_MAX_LIMIT, 10).name('size max (m)').onChange(re)
    f.add(CLOUD_PARAMS, 'drift', 0, 30, 0.5).name('drift (m/s)')
    return f
  }
}
