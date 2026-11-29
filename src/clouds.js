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
 *   - Depth: the vertex keeps its true screen position, but past REMAP_NEAR (behind every drawn terrain chunk,
 *     ≤ ~780 m on Ultra) its depth is rewritten: log(view depth) from REMAP_NEAR to REMAP_FAR spread over the
 *     whole depth-buffer band from REMAP_NEAR's depth to just short of 1.0 (the sky box and the moon sit AT 1.0).
 *     So nothing is clipped by the far plane, clouds sort behind all terrain and in front of the sky and moon,
 *     and the ~2100 depth steps of that band (24-bit buffer) give ~0.12 % of the distance a step: 2 m at 1.5 km,
 *     11 m at 9 km. Plain far-plane compression gave 400 steps, and the blobs' intersections z-fought.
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
import { createNoise2D } from 'simplex-noise'
import { seedFor, mulberry32 } from './seed.js'

// Tunables (debug panel → Clouds (FEAT-335)). Every default is an agent [DEFAULT], awaiting the owner's look.
export const CLOUD_PARAMS = {
  enabled: true,     // [DEFAULT] the quality preset writes it (Low = off); the checkbox overrides
  altitude: 1200,    // [DEFAULT] m, world height of the lowest cloud bases (terrain tops out ~340 m)
  thickness: 250,    // [DEFAULT] m, the band the bases are spread over, above `altitude`
  cover: 0.4,        // [DEFAULT] 0–1, share of cells holding a cloud before the clump noise
  sizeMin: 300,      // [DEFAULT] m, cloud width
  sizeMax: 900,      // [DEFAULT] m
  drift: 4,          // [DEFAULT] m/s, wind speed (direction from the seed)
}
const SIZE_MAX_LIMIT = 2000   // the sizeMax slider's top: the cell loop's reach is sized for it
const CELL = 700              // m, grid cell; at most one cloud a cell
const RANGE = 9000            // m, horizontal: fully faded here
const FADE_START = 0.3        // × RANGE: the fade toward the sky colour begins
const CLUMP = 0.55            // how far the cover noise swings the per-cell chance
const CLUMP_SCALE = 7000      // m, wavelength of the cover noise
const REMAP_NEAR = 790        // m, view depth past every drawn terrain chunk (see header)
const REMAP_FAR = 12000       // m, the furthest view depth a cloud vertex can have
const SHAPE_COUNT = 6
const REACH = Math.ceil((RANGE + CELL * Math.SQRT1_2 + SIZE_MAX_LIMIT * 0.6) / CELL)   // cells each side
const CAPACITY = (2 * REACH + 1) ** 2

/** One cumulus: a row of overlapping lumpy blobs, biggest in the middle, a tower or two on top, all clipped flat at
 *  the base and scaled to unit width. A triangle buried inside another blob is dropped (never seen, and it would
 *  z-fight the surface over it). Non-indexed with face normals: it shades faceted. */
function buildShape (rnd) {
  const blobs = []
  const n = 4 + Math.floor(rnd() * 4)
  for (let b = 0; b < n; b++) {
    const t = b / (n - 1) - 0.5                       // −0.5 … 0.5 along the cloud
    const mid = 1 - Math.abs(2 * t)                     // 1 in the middle, 0 at the ends
    const r = 0.13 + 0.12 * mid + 0.05 * rnd()
    blobs.push([t * 0.75 + (rnd() - 0.5) * 0.08, r * (0.25 + 0.35 * rnd()) + 0.05 * mid, (rnd() - 0.5) * 0.25, r])
  }
  const towers = 1 + Math.floor(rnd() * 2)
  for (let k = 0; k < towers; k++) blobs.push([(rnd() - 0.5) * 0.3, 0.17 + 0.08 * rnd(), (rnd() - 0.5) * 0.12, 0.15 + 0.07 * rnd()])
  const wav = Array.from({ length: 3 }, () => [rnd() * 30 - 15, rnd() * 30 - 15, rnd() * 30 - 15, rnd() * 6.28])
  const out = []
  const v = new THREE.Vector3()
  blobs.forEach(([x, y, z, r], bi) => {
    const pos = new THREE.IcosahedronGeometry(r, 1).attributes.position
    const tri = []
    for (let i = 0; i < pos.count; i++) {
      // Lumps: a smooth function of POSITION, so the copies of a shared corner move together (no cracks), ≤ ±12 %.
      v.fromBufferAttribute(pos, i)
      let d = 0
      for (const [ax, ay, az, ph] of wav) d += Math.sin((v.x + x) * ax + (v.y + y) * ay + (v.z + z) * az + ph)
      v.multiplyScalar(1 + 0.04 * d)
      // The flat base, snapped from 2 % of the width so no near-flat sliver lies a few metres off the base plane.
      tri.push(v.x + x, v.y + y < 0.02 ? 0 : v.y + y, v.z + z)
      if (tri.length < 9) continue
      // Buried = all three corners inside another blob's sphere shrunk by the lumps' 12 %: surely under its surface.
      // Base triangles stay: the base plane is every blob's outer surface (coplanar copies shade identically).
      const buried = (tri[1] || tri[4] || tri[7]) && blobs.some(([ox, oy, oz, or], oi) => {
        if (oi === bi) return false
        for (let c = 0; c < 9; c += 3) if ((tri[c] - ox) ** 2 + (tri[c + 1] - oy) ** 2 + (tri[c + 2] - oz) ** 2 >= (or * 0.88) ** 2) return false
        return true
      })
      if (!buried) out.push(...tri)
      tri.length = 0
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  geo.computeBoundingBox()
  const bb = geo.boundingBox, k = 1 / (bb.max.x - bb.min.x)
  geo.translate(-(bb.min.x + bb.max.x) / 2, 0, -(bb.min.z + bb.max.z) / 2)
  geo.scale(k, k, k)
  geo.computeVertexNormals()   // non-indexed: one normal a face
  return geo
}

// Wrapped diffuse (half-Lambert): a face edge-on to the sun still gets half its light. A cloud is not an opaque
// matte ball, light scatters through it, and plain Lambert left the sun-side flanks of every cloud slate grey.
const LAMBERT_WRAP = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  'saturate( dot( geometryNormal, directLight.direction ) )', 'saturate( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 )')
// The hemisphere fill reads the SKY colour on every face: a cloud's underside sees more sky than ground (the ground
// colour, warm brown bounce, painted the bases mud brown).
const SKY_FILL = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal )', 'getHemisphereLightIrradiance( hemisphereLights[ i ], hemisphereLights[ i ].direction )')

const VERT_PARS = /* glsl */`
uniform vec2 cloudRemap;   // x: REMAP_NEAR, y: 1 / ln(REMAP_FAR / REMAP_NEAR)
`
// After project_vertex and fog_vertex: rewrite the depth of a far vertex (see the header).
const VERT_REMAP = /* glsl */`
{
  float dz = -mvPosition.z;
  if (dz > cloudRemap.x) {
    float zA = -projectionMatrix[2][2] + projectionMatrix[3][2] / cloudRemap.x;   // NDC depth at REMAP_NEAR
    float t = min(log(dz / cloudRemap.x) * cloudRemap.y, 1.0);
    gl_Position.z = gl_Position.w * mix(zA, 1.0 - 1e-6, t);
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
    this._uRemap = { value: new THREE.Vector2(REMAP_NEAR, 1 / Math.log(REMAP_FAR / REMAP_NEAR)) }
    this._uFade = { value: new THREE.Vector2(FADE_START * RANGE, RANGE) }
    // Albedo above 1 on purpose: a cloud is lit by the whole sky and by light scattered through it, so it reads
    // brighter than any ground under the same sun. It still scales with the lights, so it goes dark at night.
    this.material = new THREE.MeshLambertMaterial()
    this.material.color.setRGB(2.1, 2.15, 2.25)
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.cloudRemap = this._uRemap
      sh.uniforms.cloudFade = this._uFade
      sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_REMAP)
      sh.fragmentShader = FRAG_PARS + sh.fragmentShader.replace('#include <fog_fragment>', FRAG_FOG)
        .replace('#include <lights_lambert_pars_fragment>', LAMBERT_WRAP)
        .replace('#include <lights_fragment_begin>', SKY_FILL)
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
    const keep = RANGE + CELL * Math.SQRT1_2 + P.sizeMax * 0.6   // anything nearer can reach within RANGE of the camera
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
