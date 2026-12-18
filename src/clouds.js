/**
 * src/clouds.js — FEAT-335: low-poly cumulus, real geometry, out to the horizon for a handful of draw calls.
 *
 * THE TRICK. SHAPE_COUNT cloud shapes are built once at load (merged, displaced icospheres, squashed
 * below the base, faceted). Each shape is ONE InstancedMesh (instancing: the GPU draws every copy of one mesh in a single draw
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
 * (184 m on Normal), which would erase every cloud, and the clouds stand out to 9 km. So:
 *   - Depth, in two steps at the very start of the opaque pass (the group's renderOrder puts them before
 *     everything, the map occluder included):
 *     1. The clouds draw with a depth of THEIR OWN: a perspective depth for near CLOUD_NEAR / far CLOUD_FAR
 *        (the vertex keeps its true screen position, only gl_Position.z is replaced). Their order among
 *        themselves gets the whole 24-bit depth buffer: a depth step is ~5 cm at 9 km, ~1 mm at 1.5 km.
 *     2. One full-screen depth-only quad (`_flatten`, depthFunc GREATER) then rewrites every cloud pixel to
 *        FLAT_DEPTH, just short of 1.0: behind every terrain fragment, in front of the sky box and the moon
 *        (both AT 1.0, both depth-tested). Bare-sky pixels (still 1.0) are left alone.
 *     So the world draws over the clouds wherever it stands, the sky shades only the bare sky, the moon hides
 *     behind clouds, and nothing is clipped by the far plane.
 *     BUG (the owner's 11-29 look, "jittering between two layers"): before this the clouds shared the world's
 *     depth buffer, their depth log-remapped into the band behind the terrain. With near = 0.1 that band is
 *     only 1 − depth(790 m) ≈ 1.3e-4 wide, ~2100 steps of the 24-bit buffer: 2 m a step at 1.5 km, 11 m at
 *     9 km. Where two blobs of a cloud cross, their surfaces lie closer than a step over a wide seam, and as
 *     the wind moved the cloud the winner flipped frame to frame (wip/feat-335/flicker.mjs measures it).
 *   - Fog: the clouds replace the fog chunk with their own fade, horizontal distance from FADE_START·fadeEnd to
 *     fadeEnd (CLOUD_PARAMS, set by the quality preset), toward the same fog cube the world fades to (sky.js THE
 *     FOG CUBE: the sky's color in that direction). Fully faded fragments are discarded, so a cloud past the
 *     edge never hides the sun disc or the stars. Cells enter and leave beyond RANGE, where nothing is drawn.
 * LIGHT: MeshLambertMaterial under the scene's own sun / sunFar / sky light probe, which sky.js drives, so the
 * clouds take the sun's color at dusk. Those lights carry the LAND's eye; after dark the albedo is scaled by
 * SkySystem.cloudLight onto the night SKY's (FEAT-419), so a cloud is never a lamp over a dark sky. No shadows cast or received.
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
  fadeEnd: 6000,     // [DEFAULT] m, horizontal distance where a cloud has sunk fully into the haze; the quality
                     // preset writes it (cloudFade). Was 9000 on every preset until the owner's 11-29 look.
}
const SIZE_MAX_LIMIT = 2000   // the sizeMax slider's top: the cell loop's reach is sized for it
const CELL = 700              // m, grid cell; at most one cloud a cell
const RANGE = 9000            // m, horizontal: the furthest fadeEnd (the slider's top); the cell loop's reach
const FADE_START = 0.3        // × fadeEnd: the fade toward the sky color begins
const CLUMP = 0.55            // how far the cover noise swings the per-cell chance
const CLUMP_SCALE = 7000      // m, wavelength of the cover noise
const CLOUD_NEAR = 100        // m, the clouds' own depth near plane: a visible cloud is ≥ ~850 m away from the ground
const CLOUD_FAR = 12000       // m, beyond the furthest cloud vertex (RANGE + reach + size, all past the fade)
const FLAT_DEPTH = 1 - 2e-6   // NDC z of the flattened cloud pixels: ~16 steps short of the sky box's 1.0, behind
                              // every terrain fragment (≤ ~780 m on Ultra sits at depth ≤ 1 − 1.3e-4)
const SHAPE_COUNT = 6
// Albedo above 1 on purpose: a cloud is lit by the whole sky and by light scattered through it, so it reads brighter
// than any ground under the same sun. Exported for test/feat419-cloud-night.mjs.
export const CLOUD_ALBEDO = 2.15
const BASE_SQUASH = 0.3       // [DEFAULT] the underside's depth below the base plane, × the unsquashed blobs' (top: 1)
const REACH = Math.ceil((RANGE + CELL * Math.SQRT1_2 + SIZE_MAX_LIMIT * 0.6) / CELL)   // cells each side
const CAPACITY = (2 * REACH + 1) ** 2

/** One cumulus: a row of overlapping lumpy blobs, biggest in the middle, a tower or two on top, scaled to unit width.
 *  A triangle buried inside another blob is dropped (never seen, and it would z-fight the surface over it). The part
 *  of every blob below the base plane (y = 0) is squashed by BASE_SQUASH: a real cumulus base is flatter than its top
 *  but not a plane, so the underside is a row of shallow faceted domes, one per blob, creased where they cross.
 *  BUG (the owner's 11-30 look, "the bottoms are flat"): the base used to be clipped to y = 0, one plane, one shade.
 *  Non-indexed with face normals: it shades faceted. */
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
      tri.push(v.x + x, v.y + y, v.z + z)
      if (tri.length < 9) continue
      // Buried = all three corners inside another blob's sphere shrunk by the lumps' 12 %: surely under its surface.
      // Tested before the squash, which maps all of space the same way, so inside stays inside.
      const buried = blobs.some(([ox, oy, oz, or], oi) => {
        if (oi === bi) return false
        for (let c = 0; c < 9; c += 3) if ((tri[c] - ox) ** 2 + (tri[c + 1] - oy) ** 2 + (tri[c + 2] - oz) ** 2 >= (or * 0.88) ** 2) return false
        return true
      })
      if (!buried) for (let c = 0; c < 9; c += 3) out.push(tri[c], tri[c + 1] < 0 ? tri[c + 1] * BASE_SQUASH : tri[c + 1], tri[c + 2])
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
// matte ball, light scatters through it, and plain Lambert left the sun-side flanks of every cloud slate gray.
const LAMBERT_WRAP = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  'saturate( dot( geometryNormal, directLight.direction ) )', 'saturate( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 )')
// The sky fill reads the ROOF's fill on every face: a cloud's underside sees more sky than ground (the ground
// color, warm brown bounce, painted the bases mud brown). FEAT-402: the fill is the sky's light probe, read straight up
// (view-space up; getLightProbeIrradiance turns it back to world).
const SKY_FILL = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getLightProbeIrradiance( lightProbe, geometryNormal )', 'getLightProbeIrradiance( lightProbe, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz )')
if (SKY_FILL === THREE.ShaderChunk.lights_fragment_begin) console.warn('[clouds] lights_fragment_begin shape changed — sky fill not read straight up')

const VERT_PARS = /* glsl */`
uniform vec2 cloudDepth;   // the clouds' own perspective depth: clip z = x · view z + y (see the header)
`
// After project_vertex and fog_vertex: the vertex keeps its screen position (x, y, w), only its depth is the clouds' own.
const VERT_DEPTH = /* glsl */`
gl_Position.z = cloudDepth.x * mvPosition.z + cloudDepth.y;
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
    const n = CLOUD_NEAR, f = CLOUD_FAR
    this._uDepth = { value: new THREE.Vector2(-(f + n) / (f - n), -2 * f * n / (f - n)) }
    this._uFade = { value: new THREE.Vector2() }
    this.material = new THREE.MeshLambertMaterial()
    this._albedo = new THREE.Color().setRGB(CLOUD_ALBEDO - 0.05, CLOUD_ALBEDO, CLOUD_ALBEDO + 0.1)   // a touch blue
    this.material.color.copy(this._albedo)
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.cloudDepth = this._uDepth
      sh.uniforms.cloudFade = this._uFade
      sh.vertexShader = VERT_PARS + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_DEPTH)
      sh.fragmentShader = FRAG_PARS + sh.fragmentShader.replace('#include <fog_fragment>', FRAG_FOG)
        .replace('#include <lights_lambert_pars_fragment>', LAMBERT_WRAP)
        .replace('#include <lights_fragment_begin>', SKY_FILL)
    }
    this.meshes = []
    // Step 2 of the depth (header): after the clouds, before the map occluder and the world.
    this._flatten = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      vertexShader: `void main () { gl_Position = vec4(position.xy, ${FLAT_DEPTH}, 1.0); }`,
      fragmentShader: 'void main () { gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthFunc: THREE.GreaterDepth, toneMapped: false, fog: false,
    }))
    this._flatten.frustumCulled = false
    this._flatten.renderOrder = 1     // inside the group: after the cloud meshes (0)
    this.group.renderOrder = -2e9     // a Group's renderOrder sorts its children before every ungrouped object
    this.group.add(this._flatten)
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

  /** `light`: SkySystem.cloudLight, the night sky's scale against the land's (1 by day; FEAT-419). A uniform, no recompile. */
  update (camera, dt, light = 1) {
    const P = CLOUD_PARAMS
    this.group.visible = P.enabled
    if (!P.enabled) return
    this.material.color.copy(this._albedo).multiplyScalar(light)
    this._off.addScaledVector(this._wind, P.drift * dt)
    this.group.position.set(this._off.x, 0, this._off.y)
    this._uFade.value.set(FADE_START * P.fadeEnd, P.fadeEnd)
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
    f.add(CLOUD_PARAMS, 'fadeEnd', 2000, RANGE, 100).name('haze: gone at (m)').listen()
    return f
  }
}
