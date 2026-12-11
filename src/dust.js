/**
 * src/dust.js — AUTOS wheel dust trails (FEAT — visual polish)
 *
 * Dirt-cheap, self-contained dust/dirt kick-up behind the wheels. Stylized soft
 * billboard puffs drawn from a fixed pool — no per-frame allocation, one shared
 * procedural texture (no image assets — matches the project's D-01 "procedural
 * vertex color only" discipline in road-mesh.js / terrain.js).
 *
 * RENDERING (PERF-21): ONE InstancedMesh of camera-facing quads — a custom shader
 * billboards each instance in view space. The previous implementation used one
 * THREE.Sprite (+ its own SpriteMaterial) per puff: up to 180 separate transparent
 * draw calls, the largest draw-call block in the game after props. Now it is 1 draw
 * call and a ~6 KB dynamic attribute upload per frame. Per-instance state (position,
 * scale, spin, tint, opacity) rides in instanced attributes packed from the live
 * pool each frame; count = live puffs, so dead slots cost nothing. Within-cloud
 * blend order is unsorted (sprites were per-object sorted) — invisible at the
 * 0.22-peak-alpha haze this system draws.
 *
 * Design goals (per request):
 *  - Cheap: fixed pool (POOL_SIZE), recycled. No GC churn, one draw call,
 *    depthWrite:false so puffs never disturb the depth buffer.
 *  - Honest colour: puffs are tinted to the dirt we're driving on (params.dustColor,
 *    defaulting near the terrain warm-brown / roadDirtColor family). Catches a little
 *    light (slightly lifted toward white) so airborne dust reads brighter than ground.
 *  - Self-sourcing: update() derives wheel ground positions from vehicleState +
 *    params alone (no suspension.js / terrain.js import) so the main.js hook is a
 *    single call. Ground height comes from an injected sampler closure.
 *
 * Emission intensity is mostly a ground-speed term: the slip term reads wheelDebug[i].sa, which the
 * friction circle clamps at ≈0.06, so it barely moves (see the note in update()). Rear (driven)
 * wheels kick harder. Real wheelspin shows up elsewhere: the raw contact-patch slip speed (vLong)
 * kicks each puff out backward, and slipVel lets a burnout at rest raise dust below SPEED_FLOOR.
 * No dust when a wheel is airborne or the truck is crawling without slip.
 *
 * TWO KINDS, ONE POOL, ONE DRAW CALL: a per-particle `kind` flag selects the integrator and fade.
 * Puffs (kind 0) are the soft drifting haze described above. Grit (kind 1) is a slice of the same
 * emission budget spawned as small opaque ballistic grains — material a ROLLING tire lifts and
 * drops, which is what keeps the no-slip trail from being pure haze. That slice scales with the
 * surface (GRIT_FRACTION_PAVED → _LOOSE): least on tarmac, more on dirt, and always well short of
 * the wheelspin case, which is dirt-spray.js's job. Grit is deliberately NOT a dirt-spray clod:
 * nothing is being flung here, so the throw is a small hop up, a small drift out the back and a
 * sideways scatter — and it barely fades on tarmac, where the haze all but vanishes.
 *
 * Conventions: wheel index 0=FL 1=FR 2=RL 3=RR (GLOSSARY.md §Wheel Index).
 * Car forward = -Z, left = -X (GLOSSARY.md §Coordinate System).
 */

import * as THREE from 'three'

// ── Pool / tuning constants ──────────────────────────────────────────────────
const POOL_SIZE      = 180     // max simultaneous puffs across all four wheels
const MAX_RATE       = 75      // puffs/sec emitted by a single wheel at full intensity
const LIFE_MIN       = 0.55    // s — puff lifetime (scaled up slightly by intensity)
const LIFE_MAX       = 1.25    // s
const SCALE_MIN      = 0.40    // m — initial billboard size
const SCALE_MAX      = 0.85    // m
const SCALE_GROW     = 2.3     // puff grows to (1 + SCALE_GROW) × its initial size over life
const RISE_MIN       = 0.45    // m/s — initial upward drift
const RISE_MAX       = 1.20    // m/s
const SPREAD         = 1.1     // m/s — random lateral scatter
const SETTLE         = 0.55    // m/s² — gentle downward settle (dust is light, not gravity)
const DRAG           = 4.0     // 1/s — horizontal velocity damping (high: kills the slip kick fast,
                               // vertical rise/settle is undamped so puffs still end up floating)
const PEAK_OPACITY   = 0.38    // alpha at a puff's strongest, before intensity/road scaling
const CONTACT_BAND   = 0.28    // m — wheel-bottom within this of the ground counts as in-contact
const SPEED_FLOOR    = 1.6     // m/s — below this a rolling wheel makes no dust
const SLIP_KICK       = 0.5    // fraction of contact-patch slip velocity the puff is kicked out backward

// ── Grit: opaque specks lifted by a ROLLING tire ─────────────────────────────
// A slice of the emission budget spawns solid little grains instead of haze, so the no-slip
// on-road trail has something crisp in it. These are NOT dirt-spray clods (dirt-spray.js) —
// nothing is being flung by a spinning tire here, the tread is just picking loose surface
// material up and dropping it, so the throw is a fraction of a clod's and mostly straight up.
// Share of dust spawns that come out as grit instead of a puff, lerped by surface: tarmac has only
// the loose scatter lying on it, dirt is loose material all the way down, so a rolling tire lifts
// far more of it. The loose end stays well under dirt-spray.js's 90 clods/s/wheel — grit is a tire
// picking material up, wheelspin is a tire digging it out, and they must not read as the same event.
const GRIT_FRACTION_PAVED = 0.15
const GRIT_FRACTION_LOOSE = 0.35
const GRIT_SCALE_MIN = 0.020   // m — grains, smaller than dirt-spray clods
const GRIT_SCALE_MAX = 0.045   // m
const GRIT_LIFE_MIN  = 0.35    // s — short: they arc up and land
const GRIT_LIFE_MAX  = 0.80    // s
const GRIT_RISE_MIN  = 0.55    // m/s — the whole lift a rolling tire gives
const GRIT_RISE_MAX  = 1.40    // m/s
const GRIT_BACK_MIN  = 0.40    // m/s — trailing off the back of the contact patch
const GRIT_BACK_MAX  = 1.30    // m/s
const GRIT_LAT       = 0.85    // m/s — random sideways kick along the wheel's lateral axis, signed
                               // per grain: without it the whole stream reads as one flat plane
const GRIT_JITTER    = 0.20    // m/s — small isotropic noise on top so the lateral spread isn't
                               // a clean two-sided fan
const GRIT_SPAWN_R   = 0.22    // m — grains spawn anywhere in this disc around the contact patch
                               // (uniform by area), not at the wheel centerline — a point source
                               // reads as a fountain, and a real contact patch is a footprint
const GRIT_GRAVITY   = 9.8     // m/s² — ballistic, no drag
const GRIT_OPACITY   = 0.92    // near-solid: the point of these is that they read as material
const GRIT_TINT      = 0.72    // multiplier on dustColor — grains are darker than airborne haze
const GRIT_PAVED_KEEP = 0.6    // grit only fades this far on tarmac (haze fades to dustPavedFactor):
                               // loose grit sits on asphalt too, it just isn't a dust cloud

const KIND_PUFF = 0
const KIND_GRIT = 1

/**
 * The soft round puff texture, built once on a small canvas (procedural — no asset file) and shared
 * by all three billboard systems (dust, smoke.js, dirt-spray.js). White radial gradient, fully
 * transparent at the rim, so the per-instance tint colors it and per-instance opacity fades it out.
 * Never mutated after build. Lazy: headless gates import this module without a `document`.
 */
let _puffTex = null
function puffTexture () {
  if (_puffTex) return _puffTex
  const S = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  // Soft, slightly grainy falloff — opaque core, long transparent tail (stylized puff).
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)')
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)')
  g.addColorStop(0.7, 'rgba(255,255,255,0.18)')
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, S, S)
  _puffTex = new THREE.CanvasTexture(ctx.getImageData(0, 0, S, S))   // BUG-182: the pixels, not the canvas: a GPU reset blanks 2D canvases, and three re-uploads from texture.image
  _puffTex.colorSpace = THREE.SRGBColorSpace
  return _puffTex
}

/**
 * FEAT-243: the terrain's shade on the particles, read from the sun's FAR shadow map (main.js `sunFar`, ±256 m,
 * terrain casts, the truck is hidden from it) that the GPU already holds — no readback, no main-thread work. ONE
 * uniform set shared by reference by all three sheets, so main.js points it once per frame for all of them:
 *  · uSunShadow / uSunShadowMatrix — `sunFar.shadow.map.depthTexture` / `sunFar.shadow.matrix`. The map is null until
 *    the first shadow pass and replaced when a quality tier resizes it, so main.js re-points it every frame.
 *  · uSunShadowOn — 0 when there is no usable map (Low tier, sun shadows off, the lab): every puff reads as lit.
 *  · uSunDir — unit vector toward the sun (SUN_SHADE_LIFT below).
 *  · uShadeTint — the fully-shaded light against the sunlit one (SkySystem.particleShadeTint(0)): fill only.
 * The VERTEX shader does one depth compare at the puff CENTRE (aPos), so a puff has one shade — no gradient across
 * the billboard — and changes shade as it drifts across a shadow edge. three r184 builds that depth texture with a
 * compare function for PCFShadowMap (WebGLShadowMap:263, LessEqual — this renderer has no reversed depth), so it MUST
 * be a `sampler2DShadow`; texture() then returns 1 = lit, 0 = shadowed (bilinear PCF between).
 * SUN_SHADE_LIFT: the center is moved 2 m toward the sun before the compare. Along the light's ray that changes only
 * depth, so it is a depth bias in meters: a puff sitting on the ground never reads as shaded by the ground under it
 * (at a grazing sun one 0.25 m texel spans meters of depth), while a hill's shadow, cast from tens of meters away,
 * still lands. Outside the map's 0..1 box reads as lit.
 */
export const SUN_SHADE_UNIFORMS = {
  uSunShadow: { value: null },
  uSunShadowMatrix: { value: new THREE.Matrix4() },
  uSunShadowOn: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uShadeTint: { value: new THREE.Color(1, 1, 1) },
}
export const SUN_SHADE_VERT = /* glsl */`
        uniform sampler2DShadow uSunShadow;
        uniform mat4 uSunShadowMatrix;
        uniform float uSunShadowOn;
        uniform vec3 uSunDir;
        uniform vec3 uShadeTint;
        varying vec3 vShade;   // light multiplier: uShadeTint in full shade … 1 in sun
        const float SUN_SHADE_LIFT = 2.0;
        vec3 sunShade (vec3 p) {
          if (uSunShadowOn < 0.5) return vec3(1.0);
          vec4 c = uSunShadowMatrix * vec4(p + uSunDir * SUN_SHADE_LIFT, 1.0);
          c.xyz /= c.w;
          if (any(lessThan(c.xyz, vec3(0.0))) || any(greaterThan(c.xyz, vec3(1.0)))) return vec3(1.0);
          return mix(uShadeTint, vec3(1.0), texture(uSunShadow, c.xyz));
        }`

/**
 * Build one billboard sheet (PERF-21 — see header) and add it to the scene: ONE InstancedMesh of
 * camera-facing quads on the shared puff texture, shared by dust, smoke.js and dirt-spray.js (QUAL-34).
 * Only the GLSL differs between them, so each caller passes its own shader strings verbatim; the
 * material options and draw order are common. Constructed in the same order the three systems used
 * inline (geometry → attributes → material → Mesh → scene.add), so every Mesh id — which breaks
 * renderOrder ties between the three sheets — is unchanged.
 *
 * @param {THREE.Scene} scene
 * @param {number} pool        instance capacity (the caller's POOL_SIZE)
 * @param {boolean} withShape  add the `aShape` attribute (0 = soft puff, 1 = crisp disc)
 * @param {string} vertexShader
 * @param {string} fragmentShader
 * @returns {{mesh: THREE.Mesh, aPos, aParam, aColor, aShape?}} the instanced attributes:
 *          aPos world position · aParam (scale m, rotation rad, opacity) · aColor tint
 */
export function makeBillboardMesh (scene, pool, withShape, vertexShader, fragmentShader) {
  // Base quad in [-0.5, 0.5]²; instanced attributes carry per-puff pose/tint/alpha.
  const base = new THREE.PlaneGeometry(1, 1)
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = base.index
  geo.setAttribute('position', base.getAttribute('position'))
  geo.setAttribute('uv', base.getAttribute('uv'))
  const mk = (itemSize) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(pool * itemSize), itemSize)
    a.setUsage(THREE.DynamicDrawUsage)
    return a
  }
  const attrs = { aPos: mk(3), aParam: mk(3), aColor: mk(3) }
  if (withShape) attrs.aShape = mk(1)
  for (const k in attrs) geo.setAttribute(k, attrs[k])
  geo.instanceCount = 0

  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uMap: { value: puffTexture() },
      // Day/night irradiance multiplier (SkySystem.particleLight, pushed via setLight each frame).
      // These puffs are UNLIT — no normals, no light loop — so without this they keep their full
      // daytime albedo after dark and read as glowing blobs. 1,1,1 = the shipped daylight look.
      uLight: { value: new THREE.Color(1, 1, 1) },
      uLightA: { value: 1 },
    }])
  Object.assign(uniforms, SUN_SHADE_UNIFORMS)   // FEAT-243: by reference, AFTER merge (merge clones)
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,   // transparent puffs must not write depth (no haloing)
    depthTest: true,     // but terrain/road still occlude them
    fog: true,           // fade into scene.fog like everything else
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false   // positions ride with the truck; cull math not worth it
  mesh.renderOrder = 2         // after terrain (0) and water/road decals (1)
  scene.add(mesh)
  return { mesh, ...attrs }
}

export class DustSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {object} params  RANGER_PARAMS — reads dustEnabled / dustColor / dustAmount + vehicle geometry live
   */
  constructor (scene, params) {
    this._params = params
    // Single instanced billboard mesh (PERF-21 — see header).
    const { mesh, aPos, aParam, aColor, aShape } = makeBillboardMesh(scene, POOL_SIZE, true, /* glsl */`
        attribute vec3 aPos;
        attribute vec3 aParam;   // scale, rotation, opacity
        attribute vec3 aColor;
        attribute float aShape;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vOpacity;
        varying float vShape;
        #include <fog_pars_vertex>
        ${SUN_SHADE_VERT}
        void main () {
          vUv = uv;
          vColor = aColor;
          vOpacity = aParam.z;
          vShade = sunShade(aPos);   // FEAT-243: the terrain's shade at the puff centre
          vShape = aShape;
          float c = cos(aParam.y), s = sin(aParam.y);
          vec2 corner = mat2(c, s, -s, c) * (position.xy * aParam.x);   // spin, then scale
          vec4 mvPosition = viewMatrix * vec4(aPos, 1.0);               // mesh sits at the origin
          mvPosition.xy += corner;                                      // view-space billboard
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`, /* glsl */`
        uniform sampler2D uMap;
        uniform vec3 uLight;
        uniform float uLightA;
        varying vec3 vShade;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vOpacity;
        varying float vShape;
        #include <fog_pars_fragment>
        void main () {
          vec4 tex = texture2D(uMap, vUv);
          // Grit wants a solid grain, haze the soft radial falloff — one material, blended by the
          // per-instance shape flag (same trick as dirt-spray.js) rather than a second draw call.
          float d = length(vUv - 0.5) * 2.0;
          float disc = 1.0 - smoothstep(0.72, 1.0, d);
          float a = mix(tex.a, disc, vShape);
          if (a < 0.01) discard;
          // Day/night: dim the COLOUR and the ALPHA. Colour alone only greys the puff out, and a
          // grey puff on a black road is still obvious — what sells "unlit smoke at night" is the
          // thing becoming transparent. uLightA is luminance(uLight) shaped by its own curve.
          gl_FragColor = vec4(vColor * mix(tex.rgb, vec3(1.0), vShape) * uLight * vShade, a * vOpacity * uLightA);
          // ShaderMaterial does NOT auto-append these (built-ins do): keep dust inside the same
          // ACES + colour pipeline as the SpriteMaterial it replaced, fog last like the built-ins.
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
          #include <dithering_fragment>   // BUG-228: last, after fog (main.js)
        }`)
    this._mesh = mesh
    this._aPos = aPos; this._aParam = aParam; this._aColor = aColor; this._aShape = aShape
    this._attrs = [aPos, aParam, aColor, aShape]   // upload set, built once (no per-frame array)

    // Parallel particle state (pure JS — no per-puff THREE objects).
    this._p = []
    for (let i = 0; i < POOL_SIZE; i++) {
      this._p.push({
        active: false,
        kind: KIND_PUFF,
        age: 0,
        life: 1,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        gy: 0,             // ground height at spawn — grit dies when it falls back to it
        scale0: 0.5,
        rot: 0,
        r: 1, g: 1, b: 1,
        peak: PEAK_OPACITY,
      })
    }
    this._cursor = 0                 // round-robin allocation pointer
    this._emitAccum = [0, 0, 0, 0]   // per-wheel fractional puff accumulator
    this._dustColor = new THREE.Color()
    this._tmpColor = new THREE.Color()
  }

  /** Show/hide the dust sheet (FEAT-31 testing-lab teardown — visibility only). */
  setVisible (visible) { this._mesh.visible = visible }

  /**
   * Spawn one opaque grain lifted (not flung) by the rolling tire. Ballistic and short-lived:
   * a small hop up and a small drift out the back, then it lands and is gone.
   * @param {number} rgtX,rgtZ  world-space unit vector along the wheel's lateral (body +X) axis
   */
  _spawnGrit (x, groundY, z, intensity, backX, backZ, rgtX, rgtZ, opacityScale) {
    const part = allocSlot(this)
    const p = this._params

    this._dustColor.set(p.dustColor ?? 0xc9b79a)
    const jitter = 0.8 + Math.random() * 0.35
    this._tmpColor.copy(this._dustColor).multiplyScalar(GRIT_TINT * jitter)
    part.r = this._tmpColor.r; part.g = this._tmpColor.g; part.b = this._tmpColor.b

    part.active = true
    part.kind = KIND_GRIT
    part.age = 0
    part.life = GRIT_LIFE_MIN + (GRIT_LIFE_MAX - GRIT_LIFE_MIN) * Math.random()
    part.scale0 = GRIT_SCALE_MIN + (GRIT_SCALE_MAX - GRIT_SCALE_MIN) * Math.random()
    part.rot = Math.random() * Math.PI * 2
    // Barely fades on tarmac (unlike the haze) — grit lying on the road is still grit.
    part.peak = GRIT_OPACITY * Math.min(1, 0.5 + intensity)
              * (GRIT_PAVED_KEEP + (1 - GRIT_PAVED_KEEP) * (opacityScale ?? 1))
    part.gy = groundY

    // Spawn anywhere in a disc around the contact patch. sqrt() on the radius makes it uniform by
    // AREA — without it grains bunch at the center and the point-source look survives the change.
    const sr = GRIT_SPAWN_R * Math.sqrt(Math.random())
    const sa = Math.random() * Math.PI * 2
    part.x = x + Math.cos(sa) * sr
    part.y = groundY + 0.03 + Math.random() * 0.05
    part.z = z + Math.sin(sa) * sr

    // Velocity: back + up + a signed sideways kick along the wheel's own lateral axis (so the
    // spread stays lateral through a turn, not stuck to world X/Z), plus a little isotropic noise.
    const back = GRIT_BACK_MIN + (GRIT_BACK_MAX - GRIT_BACK_MIN) * Math.random()
    const lat = (Math.random() - 0.5) * 2 * GRIT_LAT
    part.vx = backX * back + rgtX * lat + (Math.random() - 0.5) * GRIT_JITTER
    part.vy = GRIT_RISE_MIN + (GRIT_RISE_MAX - GRIT_RISE_MIN) * Math.random()
    part.vz = backZ * back + rgtZ * lat + (Math.random() - 0.5) * GRIT_JITTER
  }

  _spawn (x, y, z, intensity, slipV, backX, backZ, opacityScale) {
    const part = allocSlot(this)
    const p = this._params

    part.kind = KIND_PUFF

    // Color: dirt we're driving on, lifted toward white so airborne dust catches light.
    // Per-puff brightness jitter keeps a stylized cloud from reading as a flat decal.
    this._dustColor.set(p.dustColor ?? 0xc9b79a)
    const jitter = 0.85 + Math.random() * 0.3
    this._tmpColor.copy(this._dustColor).lerp(WHITE, 0.18).multiplyScalar(jitter)
    part.r = this._tmpColor.r; part.g = this._tmpColor.g; part.b = this._tmpColor.b
    part.rot = Math.random() * Math.PI * 2

    part.active = true
    part.age = 0
    part.life = LIFE_MIN + (LIFE_MAX - LIFE_MIN) * (0.4 + 0.6 * intensity) * (0.8 + Math.random() * 0.4)
    part.scale0 = SCALE_MIN + (SCALE_MAX - SCALE_MIN) * Math.random()
    // Opacity scales with how hard the tire works AND the road factor (faint on tarmac) — density
    // is left untouched so on-road dust stays a full-coverage thin haze rather than sparse pops.
    part.peak = PEAK_OPACITY * Math.min(1, 0.35 + intensity) * (opacityScale ?? 1)

    // Spawn just above the contact patch with a little random offset so puffs don't stack.
    part.x = x + (Math.random() - 0.5) * 0.3
    part.y = y + 0.08 + Math.random() * 0.12
    part.z = z + (Math.random() - 0.5) * 0.3

    // Velocity: upward billow + lateral scatter + a kick out behind the truck (opposite its
    // forward heading) at half the contact-patch slip speed — a wheelspinning-at-standstill
    // truck now throws dust backward even though ground speed is ~0. High DRAG (above) bleeds
    // the kick off quickly; RISE/SETTLE below are undamped so the puff still ends up floating
    // up same as before.
    const kick = slipV * SLIP_KICK
    part.vx = (Math.random() - 0.5) * SPREAD + backX * kick
    part.vy = RISE_MIN + (RISE_MAX - RISE_MIN) * Math.random()
    part.vz = (Math.random() - 0.5) * SPREAD + backZ * kick
  }

  /**
   * FEAT-341: a blast's dust, from the same pool and integrator. `n` big puffs thrown out flat across the ground
   * (DRAG bleeds the throw, so they stop near `R` m out) and n/2 grit grains flung up and out, landing within ~2R.
   * Integrated and packed by the next update(), like the wheels' own.
   */
  burst (x, groundY, z, R, n = 36) {
    if (this._params.dustEnabled === false) return
    for (let i = 0; i < n; i++) {
      this._spawn(x, groundY, z, 1, 0, 0, 0, 1)
      const part = this._p[(this._cursor + POOL_SIZE - 1) % POOL_SIZE]
      const a = Math.random() * Math.PI * 2, v = DRAG * R * (0.3 + 0.7 * Math.random())
      part.vx = Math.cos(a) * v; part.vz = Math.sin(a) * v
      part.vy = 0.5 + 2 * Math.random()
      part.scale0 *= 2.6; part.life *= 2.2; part.peak = 0.6
    }
    for (let i = 0; i < n / 2; i++) {
      this._spawnGrit(x, groundY, z, 1, 0, 0, 0, 0, 1)
      const part = this._p[(this._cursor + POOL_SIZE - 1) % POOL_SIZE]
      const a = Math.random() * Math.PI * 2, v = 2 + 4 * Math.random()
      part.vx = Math.cos(a) * v; part.vz = Math.sin(a) * v
      part.vy = 3 + 4 * Math.random()
      part.scale0 *= 2.5; part.life = 2
    }
  }

  /** Pack live puffs into the instanced attributes and upload only the used prefix. */
  _pack () {
    const pos = this._aPos.array, par = this._aParam.array, col = this._aColor.array
    const shp = this._aShape.array
    let n = 0
    for (let i = 0; i < POOL_SIZE; i++) {
      const part = this._p[i]
      if (!part.active) continue
      const t = part.age / part.life
      const j3 = n * 3
      pos[j3] = part.x; pos[j3 + 1] = part.y; pos[j3 + 2] = part.z
      if (part.kind === KIND_GRIT) {
        // Grit holds its size and stays solid, then blinks out over the last quarter of life.
        par[j3] = part.scale0
        par[j3 + 2] = part.peak * Math.min(1, (1 - t) * 4)
        shp[n] = 1
      } else {
        const fade = (1 - t) * (1 - t)
        const rampIn = Math.min(1, t * 6)  // quick fade-in over first ~1/6 of life
        par[j3] = part.scale0 * (1 + SCALE_GROW * t)
        par[j3 + 2] = part.peak * fade * rampIn
        shp[n] = 0
      }
      par[j3 + 1] = part.rot
      col[j3] = part.r; col[j3 + 1] = part.g; col[j3 + 2] = part.b
      n++
    }
    uploadPacked(this._mesh, this._attrs, n)
  }

  /** Day/night light (see setParticleLight). */
  setLight (c, alpha) { setParticleLight(this._mesh, c, alpha) }

  /**
   * Advance + emit. Call once per render frame, after syncMeshesToState so vehicleState
   * holds the interpolated render pose (puffs spawn at the rendered wheel position).
   *
   * @param {number} dt          render frame time [s]
   * @param {object} vehicleState
   * @param {object} params      RANGER_PARAMS
   * @param {(x:number,z:number)=>number} groundYAt  ground surface height sampler
   * @param {((x:number,z:number)=>number)} [onRoadFactorAt]  optional 0..1 dust multiplier by
   *        position — < 1 on the paved ribbon so on-road dust is reduced (defaults to 1 = full).
   */
  update (dt, vehicleState, params, groundYAt, onRoadFactorAt) {
    if (dt <= 0) return
    if (dt > 0.1) dt = 0.1  // clamp after a tab-stall so puffs don't teleport
    const enabled = params.dustEnabled !== false
    const amount = params.dustAmount ?? 1.0

    // ── Integrate live puffs ──────────────────────────────────────────────────
    for (let i = 0; i < POOL_SIZE; i++) {
      const part = this._p[i]
      if (!part.active) continue
      part.age += dt
      if (part.age >= part.life) { part.active = false; continue }
      if (part.kind === KIND_GRIT) {
        // Ballistic grain: full gravity, no drag, dies on landing rather than sinking through.
        part.vy -= GRIT_GRAVITY * dt
        part.x += part.vx * dt
        part.y += part.vy * dt
        part.z += part.vz * dt
        if (part.vy < 0 && part.y <= part.gy) part.active = false
        continue
      }
      // Settle + horizontal drag.
      part.vy -= SETTLE * dt
      const dragF = Math.max(0, 1 - DRAG * dt)
      part.vx *= dragF
      part.vz *= dragF
      part.x += part.vx * dt
      part.y += part.vy * dt
      part.z += part.vz * dt
    }

    // ── Emit from wheels in ground contact ────────────────────────────────────
    if (!enabled) { this._pack(); return }

    const speed = Math.hypot(vehicleState.velocity.x, vehicleState.velocity.z)
    if (speed < SPEED_FLOOR && !_anySlip(vehicleState)) { this._pack(); return }

    const px = vehicleState.position.x
    const py = vehicleState.position.y
    const pz = vehicleState.position.z

    // World-space body axes from the quaternion's rotation matrix: body +Z (which is REARWARD —
    // model forward is −Z) is the third column (2(xz+wy), ·, 1−2(x²+y²)); body +X (right) is the
    // first column (1−2(y²+z²), ·, 2(xz−wy)). Dust is kicked out behind the truck's TAIL rather than
    // behind its (possibly sideways, mid-slide) velocity vector.
    const q = vehicleState.quaternion
    const backX = 2 * (q.x * q.z + q.y * q.w)
    const backZ = 1 - 2 * (q.x * q.x + q.y * q.y)
    const rgtX = 1 - 2 * (q.y * q.y + q.z * q.z)
    const rgtZ = 2 * (q.x * q.z - q.y * q.w)

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2
      const r = wheelHubOffset(i, params, q)
      const wx = px + r.x, wy = py + r.y, wz = pz + r.z

      const groundY = groundYAt ? groundYAt(wx, wz) : 0
      // In contact if the tire bottom is within CONTACT_BAND of the ground.
      const wheelBottom = wy - (params._wheelRadius?.[i] ?? params.wheelRadius)   // FEAT-330: this corner's tire
      if (wheelBottom - groundY > CONTACT_BAND) { this._emitAccum[i] = 0; continue }

      // Intensity from slip + speed; driven (rear) wheels weighted up. (sa is a friction-circle-
      // clamped value hard-capped at ≈0.06 — see smoke.js's note on the same field — so this
      // term barely moves; intensity here is mostly the speed term. Left as-is: this is the
      // already-tuned/accepted dust look, unrelated to the backward slip-kick below.)
      const slipVIntensity = (vehicleState.wheelDebug?.[i]?.sa) || 0
      const driven = isFront ? 1.0 : 1.45
      let intensity = (slipVIntensity * 0.55 + Math.max(0, speed - SPEED_FLOOR) * 0.045) * driven * amount
      // Real (unclamped) contact-patch slip speed — drives the backward kick below, which needs
      // the actual wheelspin magnitude, not the friction-circle-limited value above.
      const slipVKick = Math.abs((vehicleState.wheelDebug?.[i]?.vLong) || 0)
      if (intensity <= 0.02) { this._emitAccum[i] = 0; continue }
      if (intensity > 1) intensity = 1

      // Reduce dust on the paved ribbon by fading the PUFFS, not thinning them — density stays full
      // (a thin haze), only opacity drops. Cheap: the sampler reuses the memoized road carveHint.
      const opacityScale = onRoadFactorAt ? onRoadFactorAt(wx, wz) : 1

      // Normalize that factor to a 0 (paved) → 1 (off-road) surface blend. It arrives as
      // looseSurfaceFactor, which bottoms out at dustPavedFactor rather than 0, so the raw value
      // would leave the paved end slightly hot — rescale against the same floor main.js uses.
      const pavedFloor = params.dustPavedFactor ?? 0.1
      let loose01 = (opacityScale - pavedFloor) / (1 - pavedFloor)
      if (loose01 < 0) loose01 = 0
      else if (loose01 > 1) loose01 = 1
      const gritFraction = GRIT_FRACTION_PAVED + (GRIT_FRACTION_LOOSE - GRIT_FRACTION_PAVED) * loose01

      // Accumulate fractional puffs; spawn whole ones at the contact patch.
      this._emitAccum[i] += intensity * MAX_RATE * dt
      let budget = 6  // per-wheel per-frame cap (guards against dt spikes)
      while (this._emitAccum[i] >= 1 && budget-- > 0) {
        this._emitAccum[i] -= 1
        // A surface-dependent slice of the SAME budget comes out as opaque grains instead of haze —
        // the rate (and so the pool/upload cost) is unchanged, part of it just reads as material.
        if (Math.random() < gritFraction) this._spawnGrit(wx, groundY, wz, intensity, backX, backZ, rgtX, rgtZ, opacityScale)
        else this._spawn(wx, groundY, wz, intensity, slipVKick, backX, backZ, opacityScale)
      }
      if (this._emitAccum[i] > 2) this._emitAccum[i] = 2  // don't bank a backlog
    }

    this._pack()
  }
}

const WHITE = new THREE.Color(0xffffff)

// Rotate a body-local vector by a quaternion without allocating a THREE.Vector3 each call. Shared by
// dust, smoke and dirt-spray (tire-audio keeps a copy — see there). Returns ONE scratch object, overwritten by the next call —
// read it before rotating again. NOT Vector3.applyQuaternion: that uses the t = 2·q×v form, which
// rounds differently.
const _qv = { x: 0, y: 0, z: 0 }
export function rotateByQuat (x, y, z, q) {
  const ix = q.w * x + q.y * z - q.z * y
  const iy = q.w * y + q.z * x - q.x * z
  const iz = q.w * z + q.x * y - q.y * x
  const iw = -q.x * x - q.y * y - q.z * z
  _qv.x = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y
  _qv.y = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z
  _qv.z = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  return _qv
}

// ── Shared by dust, smoke and dirt-spray (QUAL-40 WORLD-04) ──────────────────────────────────

// Wheel i's hub (0 FL, 1 FR, 2 RL, 3 RR), body-local → rotated into world, relative to the body
// origin: add vehicleState.position for the world point. Same geometry as main.js
// wheelLocalOffsets, recomputed here so the particle modules stay import-light. Y is the
// level-stance hub height; the quaternion carries pitch/roll, plenty for a stylized spawn.
// Returns rotateByQuat's scratch object: read it before rotating again.
export function wheelHubOffset (i, params, q) {
  const isFront = i < 2
  const isLeft = i === 0 || i === 2
  const tF = params.trackFront / 2, tR = params.trackRear / 2
  const lx = isLeft ? -(isFront ? tF : tR) : (isFront ? tF : tR)
  const lz = isFront ? -(params.wheelbase * params.weightRear) : (params.wheelbase * params.weightFront)
  return rotateByQuat(lx, params.wheelRadius - params.cgHeight, lz, q)
}

// Grab the next pool slot after `sys._cursor` (round-robin over `sys._p`). Saturated: steal the
// cursor's slot (the oldest is overwritten) so heavy emission still cycles.
export function allocSlot (sys) {
  const p = sys._p, N = p.length
  for (let n = 0; n < N; n++) {
    const idx = (sys._cursor + n) % N
    if (!p[idx].active) { sys._cursor = (idx + 1) % N; return p[idx] }
  }
  const idx = sys._cursor
  sys._cursor = (idx + 1) % N
  return p[idx]
}

// Tail of every _pack(): draw the first n packed instances and upload only that prefix.
// Hidden (testing lab) → no upload: three clears updateRanges only when it uploads, and it never
// uploads an invisible mesh, so the ranges would pile up until the lab exits. The first visible
// frame re-packs every live particle from scratch anyway.
export function uploadPacked (mesh, attrs, n) {
  mesh.geometry.instanceCount = n
  if (n > 0 && mesh.visible) {
    for (const a of attrs) {
      a.addUpdateRange(0, n * a.itemSize)
      a.needsUpdate = true
    }
  }
}

// Push the day/night irradiance multiplier (SkySystem.particleLight) into a billboard shader. Called
// once per render frame from main.js — these billboards are unlit, so this is their only light source.
// c: linear RGB multiplier (1,1,1 = the authored daylight look); alpha: opacity multiplier for the
// same reason (see the shader note).
export function setParticleLight (mesh, c, alpha) {
  const u = mesh.material.uniforms
  u.uLight.value.copy(c)
  u.uLightA.value = alpha
}

// Any wheel sliding fast enough to kick dust even at a standstill (e.g. brake-stand wheelspin).
// Reads slipVel, the raw contact-patch sliding speed in m/s. (It used to read wheelDebug.sa, the
// relaxation-filtered slip DISPLACEMENT, which the friction circle clamps to ~0.06 m — so the
// test could never pass and a burnout at rest raised no dust.)
function _anySlip (vehicleState) {
  const sv = vehicleState.slipVel
  if (!sv) return false
  for (let i = 0; i < 4; i++) if (sv[i] > 1.0) return true
  return false
}
