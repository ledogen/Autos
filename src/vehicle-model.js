/**
 * src/vehicle-model.js — Vehicle visual model (low-poly 2002 Ford Ranger).
 *
 * Owns ALL of the car's appearance and per-frame mesh sync. Extracted out of
 * main.js so the visual model can evolve without colliding with the terrain /
 * road / streaming code that also lives in main.js.
 *
 * Public surface:
 *   createVehicleModel(scene, params) -> { carGroup, wheelMeshes, syncMeshesToState, syncDashCluster, setBodyColor,
 *     addLightGui, setNightFactor, setHeadlightMode, prewarmLightPrograms }
 *
 *   - carGroup            parent Object3D; position/quaternion driven each frame
 *   - wheelMeshes         [FL, FR, RL, RR] wheel Groups (tire + steelie rim children)
 *   - syncMeshesToState(state)  call once per render frame; updates transforms + lights, and
 *                         re-bakes any tire whose runout (slider or SM-3 wheel condition) moved
 *
 * Coordinate frame (carGroup local space): origin = CG, forward = -Z, right = +X,
 * up = +Y. Ground sits at y = -params.cgHeight. Car forward is -Z (GLOSSARY.md).
 *
 * Lights are BOTH emissive lens panels (the visible glow) AND real Three.js SpotLights that cast
 * into the scene (FEAT-14). The cast beams matter now that QUAL-02 added a day/night cycle — they
 * read as subtle by day, dramatic at night. Lights are children of carGroup, so the beams move and
 * turn with the vehicle. Perf budget (iGPU floor): a FIXED count of 6 spots (2 headlight + 2 brake +
 * 2 reverse, one per lens corner — not centered), no spotlight shadows by default (GUI-toggleable),
 * and lights are dimmed to intensity 0 when off rather than removed from the scene (removal
 * recompiles the shader and hitches).
 *   - Headlights: 'L' cycles off → low beam → high beam → off (default low). Low beam is a HALF cone
 *     (a projected cookie masks the top, giving a real low-beam "beltline" cutoff); high beam is a
 *     full cone. Forward beam.
 *   - Taillights: dim red rearward pool when lights on, brighter red under brake.
 *   - Reverse lights: white rearward pool, on when the truck is actually moving backward.
 *
 * Tunables for the casters (intensity/distance/angle/decay/shadows) live in HEAD_TUNE / REAR_TUNE
 * and are exposed via addLightGui() (wired in main.js).
 */

import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DEFAULT_VEHICLE_MODEL } from '../data/vehicle-models.js'
import { PARCELS, parcelSpots } from '../data/freight.js'
import { spawnModel } from './model-service.js'
import { CHUNK_SIZE } from './terrain-height.js'   // FEAT-223: the prop-shadow atlas tiles one chunk each
import { camberLean, toeOffset } from './alignment.js'
import { carcassRadialOffset, wheelRunoutOf, runoutAtContact, wheelRadiusOf } from './suspension.js'
import { createContactShadow, CONTACT_SHADOW } from './contact-shadow.js'
import { REV_THRESHOLD } from './drivetrain.js'
import { dashGlowShader } from './cluster.js'   // FEAT-425: which of the dash's cluster glows
import { gateSunInBore } from './shadow-fade.js'   // BUG-259: no sun deep in a bore

// The body is the imported GLB (described by a spec from data/vehicle-models.js). Until it loads there is
// no body, only the procedural wheels, and a failed load leaves it that way (QUAL-40 PHYS-13, DEC-683).

// ── Palette ────────────────────────────────────────────────────────────────
const COLOR_BODY    = 0x2f6da4   // body panels (medium blue)
const COLOR_TIRE    = 0x111111
const COLOR_RIM     = 0x8d9297   // steelie wheel disc (plain steel gray, no chrome)

// Emissive light colors
const TAIL_DIM  = 0x7a0000   // running-light red — bright enough to read against daylight (was 0x330000)
const TAIL_BRK  = 0xff1111
const REV_ON    = 0xffffff

// ── Cast-light tunables (FEAT-14) ────────────────────────────────────────────
// SpotLight units are physical (candela) with distance falloff `decay`; values are authored against
// the ACES-tone-mapped scene (sun ≈ 0.7–4.8). Editable live via addLightGui(). aimY/aimZ are the
// target offsets in carGroup-local space (forward = -Z), which set the beam's pitch and length.
export const HEAD_TUNE = {
  // Stock 2002 Ranger lamps are 9007 dual-filament halogens, ≈3300 K — the blackbody sRGB for that
  // temperature. Both filaments burn at the same temperature, so low and high share it.
  color: 0xffbe7d,
  // Both beams aim LEVEL (target at lamp height, lamp y = 0.10): the beam SHAPE, including the low
  // beam's aim below the horizon, lives in the cookie (drawCookie), which is authored in degrees
  // off this level axis. aimY then works as the aiming screw — tilting it tilts the whole pattern.
  // lowAngle/highAngle are the outer envelope that holds the pattern, not the beam width.
  lowIntensity: 4000, lowDistance: 120, lowAngle: 0.80, lowPenumbra: 0.25, lowAimY: 0.10, lowAimZ: -28,
  highIntensity: 1900, highDistance: 200, highAngle: 1.00, highPenumbra: 0.30, highAimY: 0.10, highAimZ: -65,
  // emissiveIntensity of the headlight LENS (the visible glow), low vs high. BUG-180: a lit lamp is the brightest
  // thing in its frame, so its radiance sits high on the ACES shoulder and reads white (warm) at ANY exposure the
  // live meter picks, down to its 2-stop floor at night (k = 0.25: 248,236,213 low, 251,243,228 high). At the old
  // 1.4 / 2.2 it sat mid-curve, read tan at k = 1 (199,157,103) and medium gray-brown when the meter stopped down
  // (98,63,32). The damage dim and flicker still scale it linearly, so a weak lamp reads yellower, a dead one dark.
  lensLow: 30, lensHigh: 45,
  // SM-3 damage flicker, cued by the jolt the front of the body feels (see stepLampFlicker). Jolt
  // is in g at the front axle, as the deviation of its suspension load from rest: below flickerDeadG a
  // damaged lamp burns steady, at flickerFullG it is fully agitated, and a spike is held with a
  // flickerHoldS decay so the lamp keeps stuttering while the body rings. flickerRate is dropouts
  // per second for a fully agitated lamp at full flicker; each lasts flickerMinS + rand · flickerSpanS.
  // flickerDebounceS is the least time a lamp holds either state before it may switch again: without
  // it a run of one-frame dropouts reads as a strobe, not a loose connection (owner, 2026-10-15).
  flickerDeadG: 0.10, flickerFullG: 0.55, flickerHoldS: 0.25,
  // flickerFadeS is the ramp time between on and a cut-out, so it dims rather than snaps, and
  // flickerLow is how far a cut-out falls, as a fraction of the lamp's lit output (owner, 2026-10-15).
  flickerRate: 30, flickerMinS: 0.02, flickerSpanS: 0.06, flickerDebounceS: 0.10, flickerFadeS: 0.08,
  flickerLow: 0.30,
  // Beam patterns, in degrees off the level aim axis (see drawCookie). Low beam = ECE asymmetric:
  // flat cutoff at lowCutoffDeg on the oncoming side, a 15° kick-up on the curb side, hot spot just
  // under the elbow. lowSoftDeg is how far the cutoff is smeared (a crisp ECE lamp is ~0.2°; a
  // weathered 2002 reflector with a hazed lens is sloppier). highCoreDeg is the radius of the high
  // beam's main disk (the old full-cone look). spill is the scatter outside the main pattern as a
  // fraction of peak, spread as a Gaussian of width haloDeg — the "sloppy" halo of a real reflector.
  // highCoreDownDeg (BUG-210) is that disk's radius BELOW the axis: a real high beam's vertical spread
  // is a few degrees, and the ground 1–3 m ahead sits 12–30° down, so the round disk (and its halo)
  // poured peak candela into the near field at 1/d²: the ground by the bumper read 10–70× the road at
  // 10 m, cut off by the 57° cone edge in 0.2 m of ground (0 → 78 between 0.5 and 0.7 m ahead of the
  // lamp, 400 per meter; wip/bugs-pcl/beam-profile.mjs). At 11° the near field ramps like the low
  // beam's (≤ 16 per meter) and the pattern from 5 m out is unchanged.
  lowCutoffDeg: -0.57, lowSoftDeg: 0.6, highCoreDeg: 28, highCoreDownDeg: 11, spill: 0.05, haloDeg: 22,
  // SpotLight shadows are expensive (see addLightGui); keep the map small + frustum tight when used.
  shadowMapSize: 512, shadowFar: 50,
  decay: 1.8, shadows: false,
}
const REAR_TUNE = {
  tailRunIntensity: 18, tailBrakeIntensity: 120, tailDistance: 16, tailAngle: 0.95, tailPenumbra: 1.0,
  reverseIntensity: 90, reverseDistance: 22, reverseAngle: 1.0, reversePenumbra: 1.0,
  // emissiveIntensity of the rear LENS panels per state. The reverse lens is a white lamp: on the shoulder like the
  // headlight lens (BUG-180), else it grays when the meter stops down. Tail red is saturated and reads at any k.
  lensRun: 1.4, lensBrake: 3.0, lensReverse: 20,
  decay: 2, aimY: -2.0, aimZ: 14,
}
const TAIL_RED = 0xff1a1a

// Day/night response for the CAST beams (not the lens emissive). The pools are dimmed toward `dayScale`
// in full daylight and ramp to full strength at night, so headlights read as subtle by day and bright
// at night. nightFactor (0=day, 1=night) is supplied from the sky system each frame (setNightFactor).
const LIGHT_ENV = { dayScale: 0.1 }

// Split a mesh's triangles into front-left, front-right and rear geometry groups by triangle
// centroid (model-local: Z for front/rear, X sign for the side, forward = −Z so left = −X), each
// with its own cloned material. The shared white-lens material spans BOTH headlight lenses and the
// rear lens (reverse) across the truck; splitting lets each be lit independently, and per side so a
// damaged lamp can flicker on its own. Returns { frontMats: [left, right], rearMat }, or null if no
// rear triangles were found.
function splitRearGroup (mesh, rearZ) {
  const geom = mesh.geometry
  const pos = geom.attributes.position
  const index = geom.index
  const idxAt = (k) => (index ? index.getX(k) : k)
  const triCount = (index ? index.count : pos.count) / 3
  const frontL = [], frontR = [], rear = []
  for (let t = 0; t < triCount; t++) {
    const a = idxAt(t * 3), b = idxAt(t * 3 + 1), c = idxAt(t * 3 + 2)
    const zc = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3
    const xc = pos.getX(a) + pos.getX(b) + pos.getX(c)
    ;(zc > rearZ ? rear : xc < 0 ? frontL : frontR).push(a, b, c)
  }
  if (rear.length === 0) return null
  geom.setIndex(frontL.concat(frontR, rear))
  geom.clearGroups()
  geom.addGroup(0, frontL.length, 0)
  geom.addGroup(frontL.length, frontR.length, 1)
  geom.addGroup(frontL.length + frontR.length, rear.length, 2)
  // Own clones so only these faces light. userData.lamp says which headlight a lens belongs to.
  const lens = (lamp) => { const m = mesh.material.clone(); m.emissive = new THREE.Color(0x000000); m.userData.lamp = lamp; return m }
  const frontMats = [lens(0), lens(1)]
  const rearMat = lens(-1)
  mesh.material = [...frontMats, rearMat]    // groups 0/1 → left/right headlight, 2 → rear (reverse)
  return { frontMats, rearMat }
}

// ── Whip antenna ─────────────────────────────────────────────────────────────
// The mast's first bending mode as a damped oscillator on its tip displacement d (2D, perpendicular
// to the mast): d'' = -w^2 d - 2 zeta w d' - 1.545 f_perp, where f is the mount's specific force
// (acceleration minus gravity) in the mast frame. 1.545 is the uniform cantilever's own ratio:
// static tip deflection wL^4/8EI over w1^2 = 12.36 EI/(m'L^4) gives d_static = 1.545 f / w^2, so
// hz and zeta are the only knobs. f comes from the mount's WORLD position differenced twice, so body
// roll/pitch about the CG drives it too, not just CG acceleration. At 1.8 Hz a 1 g corner leans the
// tip ~0.12 m (8°). FEAT-236: air drag is one more specific-force term (dragK·|v|·v on the mount's own
// velocity, so reversing and sideways slip bend it the other way for free). The bend follows the uniform-load deflection curve (6ξ² − 4ξ³ + ξ⁴)/3.
// Visual only — never reaches physics or a replay.
const ANTENNA_TUNE = {
  hz: 1.8, zeta: 0.06,
  segments: 6, tipRadius: 0.45,   // ring count along the mast; tip radius as a fraction of the base's
  dragK: 0.025,                   // 1/m: air drag on the whip, a = dragK·|v|·v (FEAT-236); tip lean ≈ 3.8° / 15° / 31° at 30 / 60 / 90 mph
  maxAccel: 60,                   // m/s², clamps a teleport's (reset, story entry) one-frame spike
}

// Headlight beam patterns (relative candela at azimuth/elevation in degrees off the level aim axis), read by
// drawCookie below; exported for test/headlamp-near-field.mjs (BUG-210).
const gauss = (x, sx, y, sy) => Math.exp(-0.5 * ((x / sx) ** 2 + (y / sy) ** 2))
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
// ECE R112-style asymmetric low beam for right-hand traffic (curb side = right).
export function lowBeam (az, el) {
  const T = HEAD_TUNE
  const cut = T.lowCutoffDeg + Math.min(Math.max(0, az) * 0.268, 1.8)   // tan 15° kick-up, flat shoulder
  const lit = smooth(cut + T.lowSoftDeg, cut - T.lowSoftDeg, el)        // 1 under the cutoff
  const hot  = gauss(az - 2, 5, el + 1.3, 1.6)                          // hot spot under the elbow (75R/50R)
  const mid  = 0.40 * gauss(az, 14, el + 1.8, 2.2)                      // road spread
  const wide = 0.12 * gauss(az, 35, el + 4, 8)                          // foreground + verges
  const fringe = 2 * T.spill * Math.exp(-Math.max(0, el - cut) / 1.2) * gauss(az, 20, 0, 1)  // fuzz above cutoff
  return lit * (hot + mid + wide) + (1 - lit) * fringe + T.spill * gauss(az, T.haloDeg, el + 2, 0.6 * T.haloDeg)
}
// High beam: the old full-cone disk, plus the same scatter halo outside it, both squashed below the
// axis to highCoreDownDeg (BUG-210: no bright near-field pool with a hard edge at the bumper).
export function highBeam (az, el) {
  const T = HEAD_TUNE
  const v = el + 1.2
  const r = Math.hypot(az, v < 0 ? v * T.highCoreDeg / T.highCoreDownDeg : v)
  return smooth(T.highCoreDeg, 0.5 * T.highCoreDeg, r) + 3 * T.spill * gauss(r, T.haloDeg * 1.5, 0, 1)
}
export function createAntenna (a, material) {
  const base = new THREE.Vector3(...a.base)
  const axis = new THREE.Vector3(...a.tip).sub(base)
  const L = axis.length()
  // Built along +Y with its origin at the base; the mesh quaternion stands it on the real mast line.
  const rest = [], shape = []
  const ring = (k) => {
    const xi = k / ANTENNA_TUNE.segments
    const r = a.radius * (1 - (1 - ANTENNA_TUNE.tipRadius) * xi)
    return [[r, 0], [0, r], [-r, 0], [0, -r]].map(([x, z]) => [x, xi * L, z, xi])
  }
  const push = (...vs) => { for (const v of vs) { rest.push(v[0], v[1], v[2]); shape.push((6 * v[3] ** 2 - 4 * v[3] ** 3 + v[3] ** 4) / 3) } }
  for (let k = 0; k < ANTENNA_TUNE.segments; k++) {
    const lo = ring(k), hi = ring(k + 1)
    for (let s = 0; s < 4; s++) {
      const s1 = (s + 1) % 4
      push(lo[s], lo[s1], hi[s1], lo[s], hi[s1], hi[s])
    }
  }
  const top = ring(ANTENNA_TUNE.segments)
  push(top[0], top[1], top[2], top[0], top[2], top[3])
  // Non-indexed, so computeVertexNormals gives flat facets like the rest of the model.
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(rest, 3))
  geom.computeVertexNormals()
  const mesh = new THREE.Mesh(geom, material)
  mesh.position.copy(base)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize())
  mesh.castShadow = true
  mesh.frustumCulled = false     // the rest-pose bounding sphere does not hold once it bends

  const d = new THREE.Vector2(), dv = new THREE.Vector2()
  const pPrev = new THREE.Vector3(), vPrev = new THREE.Vector3()
  const p = new THREE.Vector3(), v = new THREE.Vector3(), f = new THREE.Vector3(), qInv = new THREE.Quaternion()
  let tPrev = -1, primed = false
  const step = (state) => {
    const now = performance.now()
    const dt = tPrev < 0 ? 0 : Math.min(0.05, (now - tPrev) / 1000)
    tPrev = now
    p.copy(base).applyQuaternion(state.quaternion).add(state.position)
    if (dt <= 0) { pPrev.copy(p); return }
    // BUG-190: a base jump of more than a few mast lengths is a teleport (spawn, load, reset, tow), not motion.
    // Differencing it gives a 10^4 m/s velocity and a drag force that flings the tip; snap to rest instead.
    if (p.distanceTo(pPrev) > 5 * L) { pPrev.copy(p); d.set(0, 0); dv.set(0, 0); primed = false; geom.attributes.position.array.set(rest); geom.attributes.position.needsUpdate = true; geom.computeVertexNormals(); return }
    v.subVectors(p, pPrev).divideScalar(dt)
    pPrev.copy(p)
    if (!primed) { vPrev.copy(v); primed = true; return }   // the first velocity has nothing to difference against
    f.subVectors(v, vPrev).divideScalar(dt).clampLength(0, ANTENNA_TUNE.maxAccel)
    vPrev.copy(v)
    f.y += 9.81
    f.addScaledVector(v, ANTENNA_TUNE.dragK * v.length())   // drag decelerates the mast along -v, so its specific force gains +dragK|v|v; the spring does the rest
    f.applyQuaternion(qInv.copy(state.quaternion).multiply(mesh.quaternion).invert())   // into the mast frame
    const w = 2 * Math.PI * ANTENNA_TUNE.hz
    // Semi-implicit Euler: stable while w·dt < 2 (0.57 at the 50 ms dt cap).
    dv.x += (-w * w * d.x - 2 * ANTENNA_TUNE.zeta * w * dv.x - 1.545 * f.x) * dt
    dv.y += (-w * w * d.y - 2 * ANTENNA_TUNE.zeta * w * dv.y - 1.545 * f.z) * dt
    d.addScaledVector(dv, dt)
    const pos = geom.attributes.position
    for (let i = 0; i < shape.length; i++) {
      pos.setXYZ(i, rest[3 * i] + shape[i] * d.x, rest[3 * i + 1], rest[3 * i + 2] + shape[i] * d.y)
    }
    pos.needsUpdate = true
    geom.computeVertexNormals()
  }
  return { mesh, step }
}

// ── The light states (BUG-344) ────────────────────────────────────────────────────────────────────
// A lit material's shader program is keyed on how MANY lights are in the scene, so every count the lamps can reach must be
// one of these, compiled at load. One that is not recompiles every material in view inside one frame: 27 programs, 3.5 to
// 3.8 s on Windows (Direct3D's compiler), leaving a tunnel with the headlights on. Pinned by test/light-states.mjs.
/** The lamp pairs in the scene in each warmed state: [headlights, tails, reverse]. */
export const WARM_LAMPS = [
  [0, 0, 0],   // everything off (daytime coasting)
  [0, 1, 0],   // braking after dark, lamps off (reverse alone by day is the same count)
  [0, 1, 1],   // braking while reversing
  [1, 0, 0],   // lamps on by day (the tails throw nothing: DEC-748's pool is a night thing), so leaving a tunnel
  [1, 1, 0],   // lamps on after dark, or in a bore
  [1, 1, 1],   // lamps on + reversing
]
/** Is a pair of lamps in the scene? A PAIR goes together: one dead or flickering headlight would be a count of its own. */
export const pairLit = (a, b) => Math.max(a, b) > 1e-4

/**
 * Build the vehicle model and attach it to `scene`.
 * @param {THREE.Scene} scene
 * @param {object} params  RANGER_PARAMS (read live for slider-driven geometry)
 * @param {object} [spec]  visual spec from data/vehicle-models.js (model file, alignment, lights).
 *                         Defaults to the project default vehicle; pass another to swap models.
 * @param {object} [opts]
 * @param {boolean} [opts.keyBindings] - bind 'L' to cycle the headlights. True for the player's
 *   truck; FEAT-41's menu stage builds a SECOND model in its own scene and passes false, or one
 *   keypress would toggle the lamps on both trucks at once.
 */
export function createVehicleModel (scene, params, spec = DEFAULT_VEHICLE_MODEL, { keyBindings = true } = {}) {
  // carGroup: parent Object3D for body + wheels — wheels inherit body pitch/roll (Bug 5 fix).
  // syncMeshesToState drives carGroup.position and carGroup.quaternion; children follow automatically.
  const carGroup = new THREE.Object3D()
  scene.add(carGroup)
  const contactShadow = createContactShadow(scene)   // FEAT-402: on the ground, not a carGroup child
  const _contacts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], _csFwd = new THREE.Vector3()

  // ── Headlight beam cookies (SpotLight.map) ─────────────────────────────────
  // A projected grayscale texture multiplies the spot's output, so the cookie IS the beam's intensity
  // distribution (candela relative to `intensity`, which is the peak). three projects it through the
  // spot's shadow camera — a square perspective frustum of half-angle `angle` — so a texel at uv
  // (−1..1) points along (u·tan(angle), v·tan(angle), 1); canvas row 0 is up, column 0 is left.
  // Each texel is converted to azimuth/elevation (deg, + = right / up) off the level aim axis and the
  // pattern is evaluated there. The cone attenuation (angle + penumbra) still clips the inscribed
  // circle, so the pattern must fit inside the envelope angle. Texels are stored sRGB-encoded so the
  // ~3% spill keeps 8-bit precision after the GPU decodes to linear. BOTH headlights always carry a
  // cookie so numSpotLightMaps never changes → low↔high never recompiles. Skipped headless.
  function drawCookie (ctx, S, kind) {
    const beam = kind === 'low' ? lowBeam : highBeam
    const tanA = Math.tan(kind === 'low' ? HEAD_TUNE.lowAngle : HEAD_TUNE.highAngle)
    const vals = new Float32Array(S * S)
    let peak = 0
    for (let y = 0; y < S; y++) {
      const ty = (1 - 2 * (y + 0.5) / S) * tanA
      for (let x = 0; x < S; x++) {
        const tx = (2 * (x + 0.5) / S - 1) * tanA
        const az = Math.atan(tx) * 57.2958
        const el = Math.atan2(ty, Math.hypot(1, tx)) * 57.2958
        const v = beam(az, el)
        vals[y * S + x] = v
        if (v > peak) peak = v
      }
    }
    const img = ctx.createImageData(S, S)
    const d = img.data
    for (let i = 0; i < S * S; i++) {
      const v = vals[i] / peak
      const c = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
      d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = c; d[4 * i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }
  function makeCookie (kind) {
    if (typeof document === 'undefined') return { tex: null, redraw: () => {} }
    const S = 256   // ≈0.45°/texel over the low beam's 2·tan(0.8) field — enough for the cutoff edge
    const cv = document.createElement('canvas'); cv.width = cv.height = S
    const ctx = cv.getContext('2d')
    drawCookie(ctx, S, kind)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    const redraw = () => { drawCookie(ctx, S, kind); tex.needsUpdate = true }
    cv.addEventListener('contextrestored', redraw)   // BUG-182: a GPU reset blanks the canvas; three re-uploads from it
    return { tex, redraw }
  }
  const lowCookie = makeCookie('low')
  const highCookie = makeCookie('high')

  // ── Cast lighting (real SpotLights, parented to carGroup) ──────────────────
  // One spot per lens, at the lens corner (NOT centered) so the cast pool emanates from where the
  // lamp visibly is. Headlights aim forward (-Z) and slightly down; rear lamps aim back (+Z) for a
  // wide soft pool. Positions/targets are carGroup children so the beams track the body. All six
  // stay in the scene at intensity 0 when off (toggling intensity, not scene membership, avoids a
  // shader recompile). Shadows default off for the iGPU budget — addLightGui() can enable them.
  const headlightSpots = []
  for (const sx of [-1, 1]) {
    const s = new THREE.SpotLight(HEAD_TUNE.color, 0, HEAD_TUNE.lowDistance, HEAD_TUNE.lowAngle, HEAD_TUNE.lowPenumbra, HEAD_TUNE.decay)
    s.position.set(sx * 0.60, 0.10, -2.22)               // at the headlight lens, front face
    s.target.position.set(sx * 0.60, HEAD_TUNE.lowAimY, HEAD_TUNE.lowAimZ)
    s.map = lowCookie.tex                                 // default low beam → half-cone cookie
    s.castShadow = false
    // Shadows (opt-in) kept cheap: small map + tight frustum — see addLightGui() for the cost notes.
    s.shadow.mapSize.set(HEAD_TUNE.shadowMapSize, HEAD_TUNE.shadowMapSize)
    s.shadow.camera.near = 0.5
    s.shadow.camera.far = HEAD_TUNE.shadowFar
    s.shadow.bias = -0.0005
    carGroup.add(s, s.target)
    headlightSpots.push(s)
  }

  // Brake/running casters: one red spot at each tail-lens corner (sx*0.66, matching the tail panels).
  const tailSpots = []
  for (const sx of [-1, 1]) {
    const s = new THREE.SpotLight(TAIL_RED, 0, REAR_TUNE.tailDistance, REAR_TUNE.tailAngle, REAR_TUNE.tailPenumbra, REAR_TUNE.decay)
    s.position.set(sx * 0.66, -0.02, 2.25)
    s.target.position.set(sx * 0.66, REAR_TUNE.aimY, REAR_TUNE.aimZ)
    carGroup.add(s, s.target)
    tailSpots.push(s)
  }
  // Reverse casters: one white spot at each reverse-lens corner (sx*0.40, matching the reverse panels).
  const reverseSpots = []
  for (const sx of [-1, 1]) {
    const s = new THREE.SpotLight(0xffffff, 0, REAR_TUNE.reverseDistance, REAR_TUNE.reverseAngle, REAR_TUNE.reversePenumbra, REAR_TUNE.decay)
    s.position.set(sx * 0.40, -0.10, 2.25)
    s.target.position.set(sx * 0.40, REAR_TUNE.aimY, REAR_TUNE.aimZ)
    carGroup.add(s, s.target)
    reverseSpots.push(s)
  }

  // GLB headlight lens materials (front split of the shared white-lens material); populated on load.
  // Declared here so applyHeadlights() (called just below) can reference it without a TDZ error.
  const modelHeadMats = []
  // FEAT-204: the bolt-on light bar's `LightBarReflector` materials, lit with the headlights (setMods loads them).
  const modReflectorMats = []

  // Day/night factor for the CAST beams: 0 = full day (pools dimmed toward LIGHT_ENV.dayScale),
  // 1 = night (full strength). Fed from the sky system each frame via setNightFactor().
  let nightFactor = 0

  // Headlight mode: 0 = off, 1 = low beam, 2 = high beam. 'L' cycles off→low→high→off.
  // Default OFF (owner, 2026-10-20: the truck spawns with its lights off; was low beam), and every
  // fresh run starts off again (main.js _startStory / _startFreeRoam). applyHeadlights() syncs the emissive LENS panels and
  // the beam SHAPE (distance/angle/aim) to the mode; the cast INTENSITY is set per-frame in
  // syncMeshesToState so it can scale with the day/night factor (and pick up GUI edits live).
  let headlightMode = 0

  // SM-3 damage flicker. damage.js publishes params._headlightFlicker = [left, right], 0 = steady,
  // 1 = worst. A damaged lamp is a loose connection: it burns steady at rest and on smooth road, and
  // cuts out when the body is JOLTED (owner, 2026-10-15). The lamps are at the front, so the jolt is
  // the FRONT axle's vertical load in g (its two strut forces, which physics already applies along
  // body-up, over its static share m·g·weightFront) minus the at-rest value cos(tilt) = up.y.
  // Measured headless: 0.000 at rest on the flat, ≤ 0.011 parked on a ±10° slope (the along-slope
  // load enters at hub height, so there is next to no fore-aft transfer to correct for), 0 in a
  // steady 15 m/s cruise, and +1.0 / −0.6 g as the front wheels cross a 6 cm bump. A bump under the
  // rear wheels barely registers, as it should for lamps on the nose.
  // Visual only, so Math.random is fine: it never reaches physics or a replay.
  const lampOut = [1, 1]          // each lamp's switched state: 1 on, 0 cut out (to flickerLow)
  const lampLevel = [1, 1]        // rendered output, slewing toward lampOut over flickerFadeS
  const lampDrop = [0, 0]         // seconds left in each lamp's current dropout
  const lampLock = [0, 0]         // seconds left before each lamp may switch state (debounce)
  let lampT = -1                  // performance.now() of the last flicker step
  let joltHeld = 0                // g above the dead band, peak-held with a flickerHoldS decay
  const stepLampFlicker = (state) => {
    const now = performance.now()
    const dt = lampT < 0 ? 0 : Math.min(0.1, (now - lampT) / 1000)
    lampT = now
    const f = params._headlightFlicker
    if (!f || (f[0] === 0 && f[1] === 0)) { lampOut[0] = lampOut[1] = lampLevel[0] = lampLevel[1] = 1; joltHeld = 0; return }
    const F = params._suspForceAccum
    const q = state.quaternion
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z)
    const g = (F[0] + F[1]) / (params.mass * params.weightFront * 9.81)
    const raw = Math.max(0, Math.abs(g - upY) - HEAD_TUNE.flickerDeadG)
    joltHeld = Math.max(raw, joltHeld * Math.exp(-dt / HEAD_TUNE.flickerHoldS))
    const shake = Math.min(1, joltHeld / (HEAD_TUNE.flickerFullG - HEAD_TUNE.flickerDeadG))
    const low = HEAD_TUNE.flickerLow
    const step = HEAD_TUNE.flickerFadeS > 0 ? (1 - low) * dt / HEAD_TUNE.flickerFadeS : 1   // one swing per fade
    for (let i = 0; i < 2; i++) {
      switchLamp(i, f[i] * shake, dt)
      const target = lampOut[i] ? 1 : low
      lampLevel[i] += Math.max(-step, Math.min(step, target - lampLevel[i]))
    }
  }
  /** Advance one lamp's on/off state. `agitation` = damage amount × shake, 0..1. */
  const switchLamp = (i, agitation, dt) => {
    lampLock[i] -= dt
    lampDrop[i] -= dt
    if (lampOut[i] === 0) {
      // Off: come back on once the dropout has run out AND the debounce allows it.
      if (lampDrop[i] <= 0 && lampLock[i] <= 0) { lampOut[i] = 1; lampLock[i] = HEAD_TUNE.flickerDebounceS }
    } else if (lampLock[i] <= 0 && Math.random() < agitation * HEAD_TUNE.flickerRate * dt) {
      lampOut[i] = 0
      lampDrop[i] = HEAD_TUNE.flickerMinS + Math.random() * HEAD_TUNE.flickerSpanS
      lampLock[i] = HEAD_TUNE.flickerDebounceS
    }
  }

  const applyHeadlights = () => {
    const on = headlightMode !== 0
    const high = headlightMode === 2
    const lensHex = HEAD_TUNE.color
    const lensIntensity = on ? (high ? HEAD_TUNE.lensHigh : HEAD_TUNE.lensLow) : 0
    // Imported-model headlight lens (front split of the shared white-lens material).
    for (const m of modelHeadMats) {
      m.emissive.setHex(on ? lensHex : 0x000000)
      m.emissiveIntensity = lensIntensity
    }
    // FEAT-204: the light bar's pods burn on HIGH beam only (owner, 2026-11-17: "Low beams should not turn on the
    // light bar, only high beams should turn it on").
    for (const m of modReflectorMats) {
      m.emissive.setHex(high ? lensHex : 0x000000)
      m.emissiveIntensity = high ? HEAD_TUNE.lensHigh : 0
    }
    // Beam shape per mode (intensity handled per-frame in syncMeshesToState). Low beam swaps in the
    // half-cone cutoff cookie; high beam the full-cone (uniform) one. Both are always non-null so the
    // swap never changes numSpotLightMaps (no shader recompile).
    const full = high
    for (const s of headlightSpots) {
      const sx = Math.sign(s.position.x) || 1
      s.color.setHex(lensHex)
      s.map       = full ? highCookie.tex : lowCookie.tex
      s.angle     = full ? HEAD_TUNE.highAngle    : HEAD_TUNE.lowAngle
      s.penumbra  = full ? HEAD_TUNE.highPenumbra : HEAD_TUNE.lowPenumbra
      s.target.position.set(sx * 0.60, full ? HEAD_TUNE.highAimY : HEAD_TUNE.lowAimY, full ? HEAD_TUNE.highAimZ : HEAD_TUNE.lowAimZ)
    }
  }
  applyHeadlights()
  /** Set the lamps directly: 0 = off, 1 = low, 2 = high. The stage parks a DEAD truck, so it wants 0. */
  const setHeadlightMode = (m) => { headlightMode = m & 3; applyHeadlights() }
  const getHeadlightMode = () => headlightMode   // FEAT-34: the cluster's headlamp lamp (1 low = green, 2 high = blue)
  if (keyBindings && typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'l' || e.key === 'L') { headlightMode = (headlightMode + 1) % 3; applyHeadlights() }
    })
  }

  // ── Wheels (steelie) ───────────────────────────────────────────────────────
  // Two shared geometries, built ONCE and referenced by all four wheels:
  //   tireGeom — near-black P235/75R15 carcass: one lathed profile (outboard sidewall annulus, so
  //              the rim can sit DOWN inside it, rounded shoulders, tread) + inboard end caps that
  //              stop you seeing through the wheel
  //   rimGeom  — merged steel "steelie": barrel + dished disc with 5 lightening HOLES + hub boss
  //              + 5 lug nuts. The holes are the point: they are arc-interrupted detail, so
  //              wheel spin is legible (a smooth cylinder reads as stationary at any speed).
  // Both are built with the cylinder's default Y axis and then rotateZ(-PI/2) (Pitfall 5 — must
  // happen BEFORE mesh creation): height ends up along +X, so wheels spin about their local X
  // axis, the correct lateral roll axis, and the build-frame +Y face becomes the OUTBOARD (+X)
  // face. Left-side wheels get the whole tire+rim assembly flipped back out via rotation.y = PI on
  // an inner group (see below) — never on the wheel group itself, whose quaternion syncMeshesToState owns.
  const TIRE_W  = params.wheelWidth    // tire section width — one source, shared with the physics core
  const HALF_W  = TIRE_W / 2
  const RIM_R   = params.rimRadius      // 15 in rim ≈ 0.381 m diameter — one source, shared with damage.js
  const DISC_T  = 0.012                // disc face thickness
  const DISC_Y  = HALF_W - 0.042       // inboard side of the disc — the dish: face sits ~30 mm in
  const wRad    = params.wheelRadius
  // Shoulder radius: a square-edged tread band reads as a much bigger tire than it is. Visual only —
  // the contact radius and the physics core stay the full section. 4 facets per quarter-arc keeps
  // it in the faceted art style.
  const SHOULDER_R = 0.045
  const SHOULDER_SEGS = 4

  // Lathe profile (x = radius, y = axial), ordered inboard → outboard so faces point outward:
  // inboard shoulder, tread, outboard shoulder, then down the outboard sidewall to the bead.
  const profile = []
  const shoulder = (cy, a0) => {
    for (let k = 0; k <= SHOULDER_SEGS; k++) {
      const a = a0 + (k / SHOULDER_SEGS) * (Math.PI / 2)
      profile.push(new THREE.Vector2(wRad - SHOULDER_R + SHOULDER_R * Math.cos(a), cy + SHOULDER_R * Math.sin(a)))
    }
  }
  shoulder(-HALF_W + SHOULDER_R, -Math.PI / 2)   // inboard: from the cap edge up to the tread
  shoulder(HALF_W - SHOULDER_R, 0)               // outboard: from the tread over to the sidewall
  profile.push(new THREE.Vector2(RIM_R, HALF_W))
  const capR = wRad - SHOULDER_R

  const tireParts = [
    new THREE.LatheGeometry(profile, 24),
    // Inboard end, closed both ways: the +Y-facing disc is what the lightening holes look through
    // (dark, not sky), the -Y-facing one keeps the wheel solid when seen from under the truck.
    new THREE.CircleGeometry(capR, 24).rotateX(-Math.PI / 2).translate(0, -HALF_W, 0),
    new THREE.CircleGeometry(capR, 24).rotateX(Math.PI / 2).translate(0, -HALF_W - 0.001, 0),
  ]
  const tireGeom = mergeGeometries(tireParts.map((g) => (g.index ? g.toNonIndexed() : g)))
  tireGeom.rotateZ(-Math.PI / 2)

  // Disc face: one ExtrudeGeometry from a circular Shape with 5 circular holes punched in it, so
  // the perforation is real geometry (you see into the dark wheel well — no decal, no alpha).
  const discShape = new THREE.Shape().absarc(0, 0, RIM_R - 0.006, 0, Math.PI * 2)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 5
    const hole = new THREE.Path().absarc(Math.cos(a) * 0.128, Math.sin(a) * 0.128, 0.042, 0, Math.PI * 2)
    discShape.holes.push(hole)
  }
  const discGeom = new THREE.ExtrudeGeometry(discShape, { depth: DISC_T, bevelEnabled: false, curveSegments: 16 })
  discGeom.rotateX(-Math.PI / 2).translate(0, DISC_Y, 0)   // extrude axis +Z -> +Y (outboard)

  // Barrel closes the gap between the recessed disc and the tire's outboard annulus — that visible
  // step of steel wall is what reads as a dished steel wheel.
  const rimParts = [
    discGeom,
    new THREE.CylinderGeometry(RIM_R, RIM_R, TIRE_W, 24, 1, true),   // meets the sidewall annulus
    new THREE.CylinderGeometry(0.052, 0.052, 0.022, 14).translate(0, DISC_Y + DISC_T + 0.011, 0),  // hub boss
  ]
  for (let i = 0; i < 5; i++) {                                                                    // lug nuts
    const a = (i / 5) * Math.PI * 2
    rimParts.push(new THREE.CylinderGeometry(0.013, 0.013, 0.014, 6)
      .translate(Math.cos(a) * 0.068, DISC_Y + DISC_T + 0.007, Math.sin(a) * 0.068))
  }
  // mergeGeometries needs a uniform index state; ExtrudeGeometry is non-indexed, cylinders are not.
  const rimGeom = mergeGeometries(rimParts.map((g) => (g.index ? g.toNonIndexed() : g)))
  rimGeom.rotateZ(-Math.PI / 2)

  // ── Out-of-round wheel (SM-3) ───────────────────────────────────────────────
  // params.wheelRunout is PEAK-TO-PEAK radial runout, so the amplitude about the nominal radius is
  // A = runout/2, and suspension.js's RUNOUT_HARMONIC sets how many high spots carry it (2 = OVAL,
  // the shipped model). effectiveWheelRadius() makes the CONTACT radius follow that shape; this
  // bakes the SAME shape into the mesh, so the bulge you can see is the bulge being rolled on.
  //
  // BOTH the tire and the steel rim are deformed — a bent wheel, not just a bad tire. The rim is
  // what makes it legible: rubber has no hard edges, but an oval steel barrel and a swinging ring
  // of lightening holes are unmistakable, and they stay lit and visible where a black sidewall does
  // not. The tire is stretched over that rim and follows it, so the bead stays seated.
  //
  // ONE weight ramp, shared by both geometries, so they cannot tear apart at the bead:
  //
  //   w(r) = clamp((r − HUB_R) / (RIM_R − HUB_R), 0, 1)
  //
  // Zero out to HUB_R, which covers the hub boss and the whole lug circle: those bolt to the axle
  // flange and CANNOT be out of round — the axle still runs true, which is what keeps the physics
  // model honest (the hub CENTER never moves; only the metal and rubber around it). Full by RIM_R,
  // so the barrel, the bead and everything outboard of it — the entire tire carcass, tread included
  // — carry the whole amplitude rigidly. The disc face is caught mid-ramp, so the lightening holes
  // visibly orbit off-centre while the lug nuts sit dead still. That contrast IS the read.
  //
  // Four geometries each, not one shared: every corner carries its own RUNOUT_PHASE so the wheels
  // do not hop in lockstep, and that offset is a fixed rotation of the wheel, i.e. geometry.
  //
  // Vertex normals are deliberately NOT recomputed. At the 50 mm slider maximum the radial
  // displacement is 6.7% of the radius, tilting the true surface normal by a couple of degrees at
  // worst; recomputing on these non-indexed merged geometries would flat-shade the tread band and
  // pop the tire's shading the instant the slider left zero.
  //
  // The signed offset itself is carcassRadialOffset() in suspension.js — it lives next to
  // effectiveWheelRadius() because the two ARE one model, and its docblock carries the phase
  // derivation for the build frame / mirror / spin chain used here.
  const HUB_R = 0.085                  // axle-flange radius: clears the hub boss and the lug nuts

  const tireBase  = Float32Array.from(tireGeom.attributes.position.array)
  const rimBase   = Float32Array.from(rimGeom.attributes.position.array)
  const tireGeoms = [0, 1, 2, 3].map(() => tireGeom.clone())
  const rimGeoms  = [0, 1, 2, 3].map(() => rimGeom.clone())

  // `grow` (FEAT-330): this corner's tire is that much taller than the one built here. The tread moves out by all
  // of it and the bead not at all, linearly between, so a taller tire keeps its rim and stays watertight.
  function deformWheelPart (geom, base, corner, runout, grow = 0) {
    const out = geom.attributes.position.array
    for (let v = 0; v < out.length; v += 3) {
      const y = base[v + 1]
      const z = base[v + 2]
      const r = Math.hypot(y, z)
      let s = 1
      if ((runout || grow) && r > 1e-6) {
        let dr = grow * Math.min(1, Math.max(0, (r - RIM_R) / (wRad - RIM_R)))
        if (runout) {
          const d = carcassRadialOffset(corner, Math.atan2(z, y), runout)
          dr += Math.min(1, Math.max(0, (r - HUB_R) / (RIM_R - HUB_R))) * d
        }
        s = (r + dr) / r
      }
      out[v + 1] = y * s
      out[v + 2] = z * s
    }
    geom.attributes.position.needsUpdate = true
    geom.computeBoundingSphere()
  }

  function applyWheelRunout (runout) {
    for (let c = 0; c < 4; c++) applyWheelRunoutAt(c, runout)
  }

  function applyWheelRunoutAt (corner, runout) {
    const grow = wheelRadiusOf(corner, params) - wRad
    deformWheelPart(tireGeoms[corner], tireBase, corner, runout, grow)
    deformWheelPart(rimGeoms[corner],  rimBase,  corner, runout)
    _bakedRunout[corner] = runout
    _bakedGrow[corner] = grow
  }

  // Last runout actually baked into each corner's geometry. Re-deforming rewrites every tread and
  // rim vertex, so it must not happen per frame — but SM-3 makes runout a function of WHEEL
  // CONDITION, which creeps as the truck is driven and cannot be baked once at build time either.
  // Re-bake only when a corner has actually moved, by enough to see.
  const _bakedRunout = [0, 0, 0, 0]
  const _bakedGrow = [0, 0, 0, 0]   // FEAT-330: and the tire size, which changes only on a tire swap
  const RUNOUT_REBAKE_M = 5e-4   // 0.5 mm — below this the change is invisible at any camera distance

  /** Re-bake any corner whose effective runout has drifted from what its mesh is currently showing. */
  function refreshWheelRunout (params) {
    for (let c = 0; c < 4; c++) {
      const want = wheelRunoutOf(c, params)
      if (Math.abs(want - _bakedRunout[c]) >= RUNOUT_REBAKE_M || wheelRadiusOf(c, params) - wRad !== _bakedGrow[c]) applyWheelRunoutAt(c, want)
    }
  }

  const tireMat = new THREE.MeshStandardMaterial({ color: COLOR_TIRE, roughness: 0.95, metalness: 0 })
  // DoubleSide on the rim only: the dish recess shows the INSIDE of the barrel, which would
  // otherwise be culled away into a see-through slot. ~1k tris, so the backfaces cost nothing.
  const rimMat  = new THREE.MeshStandardMaterial({ color: COLOR_RIM, roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide })

  // Local-frame offsets for wheel center positions relative to vehicle CG.
  // Car forward = -Z (GLOSSARY.md §Coordinate System).
  const L  = params.wheelbase
  const wF = params.weightFront
  const wR = params.weightRear
  const tF = params.trackFront / 2
  const tR = params.trackRear / 2
  const wr = params.wheelRadius

  // Wheel local offsets in carGroup local space (body-relative), indexed 0=FL, 1=FR, 2=RL, 3=RR.
  // Y offset: wheel center is wheelRadius above ground; CG is cgHeight above ground.
  // So wheel center Y relative to CG = wr - cgHeight (negative — wheels are below CG).
  const wheelLocalOffsets = [
    new THREE.Vector3(-tF, wr - params.cgHeight, -(L * wR)),  // 0: FL — left, front
    new THREE.Vector3( tF, wr - params.cgHeight, -(L * wR)),  // 1: FR — right, front
    new THREE.Vector3(-tR, wr - params.cgHeight,  (L * wF)),  // 2: RL — left, rear
    new THREE.Vector3( tR, wr - params.cgHeight,  (L * wF)),  // 3: RR — right, rear
  ]

  // Build-time rest positions only — syncMeshesToState re-derives each hub every frame from the
  // live params and strutComp (D-07), so a slider or preset moves the drawn wheels too.
  // Each wheel is ONE Group (tire + rim children, shared geometry): syncMeshesToState writes the
  // group's position/quaternion exactly as it did the old single mesh, and the GLB import path
  // still hides a whole wheel with a single `.visible` toggle.
  applyWheelRunout(params.wheelRunout)

  const tireMeshes = []   // FEAT-186: a collapsed wheel hides its tire
  const wheelMeshes = wheelLocalOffsets.map((offset, corner) => {
    const wheel = new THREE.Group()
    // Wheels are children of carGroup — position is in carGroup local space (body-relative).
    // carGroup carries world position and orientation; wheels follow automatically (Bug 5 fix).
    wheel.position.set(offset.x, offset.y, offset.z)
    const tire = new THREE.Mesh(tireGeoms[corner], tireMat)
    const rim  = new THREE.Mesh(rimGeoms[corner], rimMat)
    // Both geometries face outboard = +X, correct for the right-hand wheels. Mirror the WHOLE
    // assembly (tire is asymmetric too: open outboard annulus vs closed inboard caps) for the left
    // (negative X) side via an inner group, keeping the outer group's quaternion free for steer∘spin.
    const assembly = new THREE.Group()
    if (offset.x < 0) assembly.rotation.y = Math.PI
    tire.castShadow = true
    rim.castShadow = true
    assembly.add(tire, rim)
    tireMeshes.push(tire)
    wheel.add(assembly)
    carGroup.add(wheel)
    return wheel
  })

  // Scratch vectors reused each frame (avoid per-frame allocation churn).
  const _fwd = new THREE.Vector3()
  const _spinQ = new THREE.Quaternion(), _steerQ = new THREE.Quaternion(), _camberQ = new THREE.Quaternion()
  const _AXIS_X = new THREE.Vector3(1, 0, 0), _AXIS_Y = new THREE.Vector3(0, 1, 0), _AXIS_NEG_Z = new THREE.Vector3(0, 0, -1)

  // Imported-model state (carGroup's transform drives the model). paintMaterials are the GLB's recolorable coats.
  const paintMaterials = []
  const modelTailMats = []          // GLB rear-lamp materials, driven as tail/brake lights
  const modelReverseMats = []       // split-out rear white-lens materials, driven on reverse
  // (modelHeadMats declared earlier — front split of the white-lens material, driven as headlights)
  let pendingBodyColor = COLOR_BODY
  let antenna = null              // createAntenna's { mesh, step }, once the GLB has loaded
  // The model's `SteeringWheel` node (data/vehicle-models.js), turned about its column axis — node-local Y — by the steer
  // angle × spec.steeringRatio (positive steer = left = counter-clockwise to the driver). null on a model without one.
  let steeringWheel = null
  const _swRest = new THREE.Quaternion(), _swQ = new THREE.Quaternion()
  let dash = null                 // the cockpit's cluster quad — syncDashCluster
  const cabinMats = []            // [material, its .glb color, its cockpit-view color], from the spec's `cabin`
  const glassMats = []            // [material, its .glb opacity, its cockpit-view opacity], from the spec's `glass`

  // ── Mesh sync ──────────────────────────────────────────────────────────────
  // Called every render frame to update mesh transforms from vehicleState.
  // carGroup carries world position and quaternion — body and wheels inherit it (Bug 5 fix).
  // Do NOT use Euler rotation for body orientation (Pitfall 3 / CLAUDE.md).
  function syncMeshesToState (state) {
    // SM-3: a wheel bent by damage is visibly out of round, and its condition creeps while driving.
    // This is a no-op on all but the rare frame where a corner has actually changed (see the
    // 0.5 mm threshold), so the per-frame cost is four subtractions.
    refreshWheelRunout(params)

    // Sync carGroup transform — body and wheels inherit this automatically (Bug 5 fix).
    carGroup.position.copy(state.position)
    carGroup.quaternion.copy(state.quaternion)  // quaternion-only rotation, never Euler (GLOSSARY.md)

    // Per-wheel: spin, steer, and hub-Y visual travel in carGroup local space.
    // wheelLocalOffsets[i] provides rest position; Y is overridden each frame by hub deviation.
    for (let i = 0; i < 4; i++) {
      // Spin quaternion: wheel rolling axis is X (geometry was rotateZ(PI/2) at creation).
      // wheelPhase accumulates positive for forward roll (omega·r ≈ forward speed), but forward
      // roll is a NEGATIVE rotation about +X: positive X-rotation carries the tire top toward +Z,
      // which is rearward (forward = −Z). Negate here — visual only, physics owns the sign upstream.
      // The angle comes from wheelPhase (physics fixed step), NOT a render-rate accumulator: the
      // out-of-round high spot is baked into this tire's geometry, so the mesh has to sit at the
      // exact angle effectiveWheelRadius() was evaluated at. Wrapping to [0, 2π) is invisible here.
      const spinQ = _spinQ.setFromAxisAngle(_AXIS_X, -(state.wheelPhase?.[i] ?? 0))

      // Steer (Y) carries static toe on every corner — rear wheels are only ever toed, never steered.
      const steerInput = i < 2
        ? (state.wheelSteerAngles ? state.wheelSteerAngles[i] : state.steerAngle)
        : 0
      const steer  = steerInput + toeOffset(i, params)
      const steerQ = _steerQ.setFromAxisAngle(_AXIS_Y, steer)
      // Camber leans the whole assembly about its forward axis (−Z), applied OUTSIDE steer+spin so
      // it reads as suspension geometry rather than something the wheel does as it turns. Same
      // signed lean physics.js uses, so what you see is what the tire model is actually doing.
      const lean = camberLean(i, params)
      const camberQ = lean !== 0
        ? _camberQ.setFromAxisAngle(_AXIS_NEG_Z, lean)
        : null
      wheelMeshes[i].quaternion.copy(steerQ).multiply(spinQ)
      // FEAT-162 / FEAT-186 (owner, 2026-11-07: "stop rendering the tire, show only the wheel, and show it at max
      // deformation"): a collapsed wheel is the BARE RIM — the tire is off the bead — bent by the 0 % runout already
      // baked into it (wheelRunoutAtZero, the most a wheel bends). It is scaled (the spin axis is local X) so its
      // radius where it meets the road is the contact radius physics drags on: MESH == PHYSICS. The rim carries the
      // tread's runout offset there (w = 1 from RIM_R out), so k = collapseR / (RIM_R + that offset).
      const cr = params._wheelCollapseR?.[i]
      tireMeshes[i].visible = !cr && !state.rimOnRoad?.[i]   // FEAT-315: a failed tire (flat and worn to 0) is off the bead too: the bare rim carries the truck
      const k = cr ? cr / (RIM_R + runoutAtContact(i, state, params)) : 1
      wheelMeshes[i].scale.set(1, k, k)
      if (camberQ) wheelMeshes[i].quaternion.premultiply(camberQ)

      // Hub position in body space, from the LIVE params — the same mount suspension.js uses
      // (getWheelPosition: track/wheelbase/weight split, (cgHeight − wheelRadius) below the CG, plus the
      // ride-height body offset) minus the strut length along body-down, which in body space is just
      // −Y. Read live rather than baked at build so a CG-height / weight-split slider or a vehicle
      // preset moves the drawn wheels with the physics ones (2026-10-02).
      {
        const front = i < 2
        const mx = (i === 0 || i === 2 ? -1 : 1) * (front ? params.trackFront : params.trackRear) / 2
        const mz = front ? -(params.wheelbase * params.weightRear) : (params.wheelbase * params.weightFront)
        const my = -(params.cgHeight - params.wheelRadius) +
          (front ? (params.suspensionBodyOffsetFront || 0) : (params.suspensionBodyOffsetRear || 0))
        const strutLen = (front ? params.suspensionRestLengthFront : params.suspensionRestLengthRear) - (state.strutComp?.[i] ?? 0)
        wheelMeshes[i].position.set(mx, my - strutLen, mz)
        // FEAT-402: this tire's contact point, world, for the contact shadow: hub minus the wheel radius along body-down,
        // plus the tire's deflection (wheelDebug.c, the ground's depth into the wheel; 0 airborne). Without it the point
        // sat 31–37 mm under the road at rest (51 mm cornering) and the shadow drew under the ground (DEC-808).
        _contacts[i].set(mx, my - strutLen - params.wheelRadius + (state.wheelDebug?.[i]?.c ?? 0), mz)
          .applyQuaternion(state.quaternion).add(state.position)
      }
    }
    {
      let loaded = 0
      for (let i = 0; i < 4; i++) if ((state.wheelDebug?.[i]?.fn ?? 0) > 0) loaded++
      contactShadow.update(_contacts, loaded, _csFwd.set(0, 0, -1).applyQuaternion(state.quaternion),
        (params.trackFront + params.trackRear) / 2, params.wheelbase)
    }

    if (steeringWheel) steeringWheel.quaternion.copy(_swRest).multiply(_swQ.setFromAxisAngle(_AXIS_Y, (state.steerAngle ?? 0) * spec.steeringRatio))

    // ── Light response ──────────────────────────────────────────────────────
    // Longitudinal velocity along the car's forward axis (-Z local). Negative = reversing.
    _fwd.set(0, 0, -1).applyQuaternion(state.quaternion)
    const vLong = state.velocity ? state.velocity.dot(_fwd) : 0
    // Brake lights are the brake-pedal switch: lit exactly when physics.js applies the service brake.
    // The automatic's S drives reverse below REV_THRESHOLD and brakes above it; a manual's S is always
    // the brake (reverse is a gear). W never lights them — since FEAT-23 W while rolling back is drive
    // through the converter, not a brake (owner 2026-11-05: tapping W in reverse lit them).
    const brake   = state.brake || 0
    const braking = brake > 0.1 && (vLong > REV_THRESHOLD || params.transmissionType === 'manual')
    const reversing = vLong < -0.4
    const lightsRunning = headlightMode !== 0

    // Cast intensities (FEAT-14): scaled by the day/night factor so the pools are subtle by day and
    // bright at night. Driven here (not in applyHeadlights) so headlights pick up the live factor too.
    // The spots are carGroup children, so they light before the GLB has loaded.
    const castScale = LIGHT_ENV.dayScale + (1 - LIGHT_ENV.dayScale) * nightFactor
    const headCast = headlightMode === 0 ? 0 : (headlightMode === 2 ? HEAD_TUNE.highIntensity : HEAD_TUNE.lowIntensity)
    stepLampFlicker(state)
    antenna?.step(state)
    // Per-lamp output = flicker level × the wear dimming damage.js publishes (absent = a stock lamp).
    const dim = params._headlightBrightness
    const lampGain = (i) => lampLevel[i] * (dim?.[i] ?? 1)
    // FEAT-204: a fitted light bar burns with the HIGH beams through these two spots (no lamp of its own, DEC-229;
    // never on low, DEC-373): intensity × headlightGain, range × headlightReach (data/parts.js lightBar; 1 / 1 without one).
    const barGain  = headlightMode === 2 ? (params.headlightGain ?? 1) : 1
    const barReach = headlightMode === 2 ? (params.headlightReach ?? 1) : 1
    const reach = (headlightMode === 2 ? HEAD_TUNE.highDistance : HEAD_TUNE.lowDistance) * barReach
    for (let i = 0; i < 2; i++) {
      headlightSpots[i].intensity = headCast * castScale * lampGain(i) * barGain
      headlightSpots[i].distance = reach
    }
    // The lens glow follows its lamp's flicker (applyHeadlights sets color; intensity is per frame).
    const lensBase = headlightMode === 0 ? 0 : (headlightMode === 2 ? HEAD_TUNE.lensHigh : HEAD_TUNE.lensLow)
    for (const m of modelHeadMats) m.emissiveIntensity = lensBase * lampGain(m.userData.lamp)
    const tailCast = braking ? REAR_TUNE.tailBrakeIntensity : (lightsRunning ? REAR_TUNE.tailRunIntensity : 0)
    // The red pool is a NIGHT thing (DEC-748 keeps it at full strength there): by day none at all, not dayScale's tenth.
    // Parked counts as braking, so a tenth of 120 cd stood as a pink pool behind the truck at noon. The lenses light by day.
    for (const s of tailSpots) s.intensity = tailCast * nightFactor
    for (const s of reverseSpots) s.intensity = (reversing ? REAR_TUNE.reverseIntensity : 0) * castScale
    // PERF-21: a spotlight at intensity 0 still occupies the per-fragment spotlight loop of EVERY
    // lit material in the scene (terrain, all prop meshes, road, water) — 6 spots + 2 cookie samples
    // paid on every pixel with the lamps dark. visible=false removes them from the light state, so
    // the common lamps-off program has zero spotlights. The light-count program variants this
    // toggling switches between are precompiled at boot (prewarmLightPrograms) — after that a
    // toggle is just a cached-program bind, not the shader recompile the old design avoided.
    for (const p of [headlightSpots, tailSpots, reverseSpots]) p[0].visible = p[1].visible = pairLit(p[0].intensity, p[1].intensity)

    // Imported model: drive the GLB rear-lamp material's emissive. Bright red on brake,
    // a dim glow as a running light when headlights are on, otherwise dark (the lens base
    // color stays red, so it still reads as a taillight when unlit).
    const tailEmis = braking ? TAIL_BRK : (lightsRunning ? TAIL_DIM : 0x000000)
    for (const m of modelTailMats) {
      m.emissive.setHex(tailEmis)
      m.emissiveIntensity = braking ? REAR_TUNE.lensBrake : (lightsRunning ? REAR_TUNE.lensRun : 0)
    }
    // Reverse lights: white lens glows when actually moving backward.
    for (const m of modelReverseMats) {
      m.emissive.setHex(reversing ? REV_ON : 0x000000)
      m.emissiveIntensity = reversing ? REAR_TUNE.lensReverse : 0
    }
  }

  // ── Light tuning GUI (FEAT-14) ──────────────────────────────────────────────
  // Self-contained lil-gui folder (mirrors sky.js addGui). Rear intensities are read live each frame
  // in syncMeshesToState, so editing them needs no re-apply; headlight params do (applyHeadlights).
  function addLightGui (gui) {
    const f = gui.addFolder('Vehicle Lights (FEAT-14)')
    f.close()
    f.add({ cycle: () => { headlightMode = (headlightMode + 1) % 3; applyHeadlights() } }, 'cycle')
      .name('cycle headlights (L)')

    const reapply = () => applyHeadlights()
    const cs = f.addFolder('Contact shadow (FEAT-402)'); cs.close()
    cs.add(CONTACT_SHADOW, 'enabled').name('contact shadow')
    cs.add(CONTACT_SHADOW, 'opacity', 0, 1, 0.01)
    cs.add(CONTACT_SHADOW, 'padW', 0, 1, 0.01).name('pad width (m)')
    cs.add(CONTACT_SHADOW, 'padL', 0, 2, 0.01).name('pad length (m)')
    // Day/night: how dim the CAST pools are in full daylight (0 = invisible, 1 = same as night).
    f.add(LIGHT_ENV, 'dayScale', 0, 1, 0.01).name('day cast scale')

    const h = f.addFolder('Headlights'); h.close()
    h.add(HEAD_TUNE, 'lensLow', 0, 80, 1).name('lens low').onChange(reapply)
    h.add(HEAD_TUNE, 'lensHigh', 0, 80, 1).name('lens high').onChange(reapply)
    h.add(HEAD_TUNE, 'lowIntensity', 0, 2000, 10).onChange(reapply)
    h.add(HEAD_TUNE, 'highIntensity', 0, 3000, 10).onChange(reapply)
    h.addColor(HEAD_TUNE, 'color').name('color (halogen ≈3300 K)').onChange(reapply)
    const redraw = () => { lowCookie.redraw(); highCookie.redraw() }
    h.add(HEAD_TUNE, 'lowCutoffDeg', -3, 1, 0.01).name('low cutoff (deg)').onChange(redraw)
    h.add(HEAD_TUNE, 'lowSoftDeg', 0.1, 3, 0.05).name('low cutoff softness (deg)').onChange(redraw)
    h.add(HEAD_TUNE, 'highCoreDeg', 5, 40, 0.5).name('high core radius (deg)').onChange(redraw)
    h.add(HEAD_TUNE, 'highCoreDownDeg', 3, 40, 0.5).name('high core radius below (deg)').onChange(redraw)
    h.add(HEAD_TUNE, 'spill', 0, 0.2, 0.005).name('spill (frac of peak)').onChange(redraw)
    h.add(HEAD_TUNE, 'haloDeg', 5, 50, 1).name('spill halo width (deg)').onChange(redraw)
    // distance = hard range cap. NOTE: 0 (three's "infinite") collapses the spot-map projection frustum
    // and breaks the cookie mask, so keep it > 0. Sliders centered on 120.
    h.add(HEAD_TUNE, 'lowDistance', 20, 220, 1).name('low distance').onChange(reapply)
    h.add(HEAD_TUNE, 'highDistance', 20, 220, 1).name('high distance').onChange(reapply)
    h.add(HEAD_TUNE, 'lowAngle', 0.1, 1.4, 0.01).name('low envelope (rad)').onChange(() => { reapply(); lowCookie.redraw() })
    h.add(HEAD_TUNE, 'highAngle', 0.1, 1.4, 0.01).name('high envelope (rad)').onChange(() => { reapply(); highCookie.redraw() })
    h.add(HEAD_TUNE, 'lowAimY', -8, 2, 0.1).onChange(reapply)
    h.add(HEAD_TUNE, 'highAimY', -8, 2, 0.1).onChange(reapply)
    h.add(HEAD_TUNE, 'decay', 0, 3, 0.1).onChange(() => {
      for (const s of headlightSpots) s.decay = HEAD_TUNE.decay
    })
    // Shadows are COSTLY: enabling them adds a full shadow-map render pass over every castShadow object
    // (the car + all instanced props) for EACH headlight, every frame, plus a one-time material
    // recompile when the shadow-light count changes. Off by default; use sparingly on weak GPUs.
    h.add(HEAD_TUNE, 'shadows').name('cast shadows (costly)').onChange((v) => {
      for (const s of headlightSpots) s.castShadow = v
    })

    const r = f.addFolder('Rear lamps'); r.close()
    r.add(REAR_TUNE, 'lensRun', 0, 5, 0.1).name('lens run')
    r.add(REAR_TUNE, 'lensBrake', 0, 6, 0.1).name('lens brake')
    r.add(REAR_TUNE, 'lensReverse', 0, 60, 1).name('lens reverse')
    r.add(REAR_TUNE, 'tailRunIntensity', 0, 300, 1)
    r.add(REAR_TUNE, 'tailBrakeIntensity', 0, 500, 1)
    r.add(REAR_TUNE, 'reverseIntensity', 0, 400, 1)
    r.add(REAR_TUNE, 'tailDistance', 2, 60, 1).onChange(() => { for (const s of tailSpots) s.distance = REAR_TUNE.tailDistance })
    r.add(REAR_TUNE, 'reverseDistance', 2, 60, 1).onChange(() => { for (const s of reverseSpots) s.distance = REAR_TUNE.reverseDistance })
    r.add(REAR_TUNE, 'decay', 0, 3, 0.1).onChange(() => {
      for (const s of tailSpots) s.decay = REAR_TUNE.decay
      for (const s of reverseSpots) s.decay = REAR_TUNE.decay
    })
    return f
  }

  // Set the day/night factor (0 = day, 1 = night) that scales the cast beams. Called each frame from
  // main.js with the sky system's nightFactor() so the pools dim by day and brighten at night.
  function setNightFactor (f) {
    nightFactor = f < 0 ? 0 : (f > 1 ? 1 : f)
  }

  // BUG-112: the truck darkens in a bore like everything else in the tube (RoadSystem.boreShade): its diffuse
  // color × one shared uniform, set each frame from main.js (setBoreShade). Emissive — the lamps — is untouched,
  // and unlit (Basic) materials are skipped. Patched when the parts are built and when the GLB lands, never on
  // the first tunnel entry: that would compile shaders at the portal.
  //
  // FEAT-223: the truck also RECEIVES the sun's shadow (it always cast it). The realtime maps then shade it
  // under cut banks, POIs and hills (near map + far cascade) and, in a bore, under the tube and the hill over
  // it, so inside it is lit only by the fill, like the lining (the bore ramp above still applies on top).
  // Trees cast nothing realtime (PERF-07 bakes them into a ground atlas), so the truck reads that atlas
  // itself: a body point h above the ground is shaded when the ground point its sun ray leaves from,
  // p.xz + h·shear, is (the bake's own projection, prop-shadow-bake.js shearFromSun). Same 5-tap blur and
  // the same light as the ground (the far cascade, terrain.js), so the truck and the ground under a tree
  // match. Gated on three's `receiveShadow` uniform, so a mesh that does not receive gets no baked shade.
  const boreShadeU = { value: 1 }
  const bakedU = { uRsAtlas: { value: null }, uRsAtlasN: { value: 12 }, uRsTilePx: { value: 256 },
    uRsShadeK: { value: 0 }, uRsShear: { value: new THREE.Vector2() }, uRsGroundY: { value: 0 } }
  const LFB_HOOK = 'getDirectionalLightInfo( directionalLight, directLight );'
  // Self-shadow acne (the body speckling and streaking in its own shadow-map depth): the near map's texel is
  // 2–2.6 cm (main.js tiers) and the light has no bias, which the ground never needed. A truck-only normal offset,
  // ~2 texels, so the ground and the truck's shadow on it are untouched. FEAT-223 pictures: 0 still streaked the bed.
  const TRUCK_SHADOW_NORMAL_BIAS = 0.05   // m
  // The cabin's own offset, 0 in the cockpit view: 5 cm up from the dash is outside the raked windshield, so the sun leaked in
  // as a sawtooth band along the glass's foot (and over the visors).
  const bodyBiasU = { value: TRUCK_SHADOW_NORMAL_BIAS }, cabinBiasU = { value: TRUCK_SHADOW_NORMAL_BIAS }
  const NB_HOOK = 'directionalLightShadows[ i ].shadowNormalBias'
  const BAKED_FN = `
uniform sampler2D uRsAtlas; uniform float uRsAtlasN, uRsTilePx, uRsShadeK, uRsGroundY; uniform vec2 uRsShear; varying vec3 vRsWorld;
float rsBakedShade () {
  if (!receiveShadow || uRsShadeK <= 0.0) return 1.0;
  vec2 cf = (vRsWorld.xz + max(vRsWorld.y - uRsGroundY, 0.0) * uRsShear) / ${CHUNK_SIZE.toFixed(1)};
  vec2 tile = mod(floor(cf), uRsAtlasN), inT = fract(cf);
  float htx = 0.5 / uRsTilePx, stp = 1.0 / uRsTilePx, a = 0.0;
  vec2 off[5]; off[0] = vec2(0.0); off[1] = vec2(stp, 0.0); off[2] = vec2(-stp, 0.0); off[3] = vec2(0.0, stp); off[4] = vec2(0.0, -stp);
  for (int i = 0; i < 5; i++) a += texture2D(uRsAtlas, (tile + clamp(inT + off[i], htx, 1.0 - htx)) / uRsAtlasN).r;
  return 1.0 - min(1.0, 0.2 * a * uRsShadeK);
}`
  function shadeInBore (root) {
    root.traverse((o) => {
      if (!o.isMesh) return
      o.receiveShadow = true   // FEAT-223
      for (const m of [o.material].flat()) {
        if (!m || m.isMeshBasicMaterial || m.userData.boreShade) continue
        m.userData.boreShade = true
        const prev = m.onBeforeCompile, key0 = m.customProgramCacheKey()
        m.onBeforeCompile = (sh, r) => {
          prev.call(m, sh, r)
          sh.uniforms.uBoreShade = boreShadeU
          sh.uniforms.uTruckBias = cabinMats.some((c) => c[0] === m) ? cabinBiasU : bodyBiasU
          sh.fragmentShader = 'uniform float uBoreShade;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= uBoreShade;')
          // FEAT-223: the baked tree shade, on the far cascade only (index 1 = sunFar, as terrain.js).
          const LFB = THREE.ShaderChunk.lights_fragment_begin
          if (!LFB.includes(LFB_HOOK)) { console.warn('[vehicle-model] lights_fragment_begin shape changed — no baked tree shade on the truck'); return }
          Object.assign(sh.uniforms, bakedU)
          sh.vertexShader = 'uniform float uTruckBias;\nvarying vec3 vRsWorld;\n' + sh.vertexShader.replace('#include <worldpos_vertex>',
            '#include <worldpos_vertex>\n\tvRsWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
            .replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(NB_HOOK,
              '( ' + NB_HOOK + ' + uTruckBias )'))
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + BAKED_FN)
            .replace('#include <lights_fragment_begin>', 'float rsBaked = rsBakedShade();\n' + LFB.replace(LFB_HOOK,
              LFB_HOOK + '\n\t\t#if UNROLLED_LOOP_INDEX == 1\n\t\tdirectLight.color *= rsBaked;\n\t\t#endif'))
          sh.fragmentShader = gateSunInBore(sh.fragmentShader, 'uBoreShade')   // BUG-259: no sun on the truck deep in a bore
        }
        m.customProgramCacheKey = () => key0 + '|bore'
        m.needsUpdate = true
      }
    })
  }
  function setBoreShade (v) { boreShadeU.value = v }
  // FEAT-223: the baked prop-shadow atlas as the ground samples it. k = strength × far-light gain (0 = off);
  // shear = the bake's COMMITTED shear (its tiles use it, not the live sun); groundY = the plane h is measured from.
  function setBakedShade (atlas, atlasN, tilePx, k, shear, groundY) {
    bakedU.uRsAtlas.value = atlas; bakedU.uRsAtlasN.value = atlasN; bakedU.uRsTilePx.value = tilePx
    bakedU.uRsShadeK.value = atlas ? k : 0; bakedU.uRsShear.value.copy(shear); bakedU.uRsGroundY.value = groundY
  }

  // Recolor the body paint. Safe to call before the model finishes loading — the
  // color is remembered and applied to the paint materials on load.
  function setBodyColor (color) {
    pendingBodyColor = color
    for (const m of paintMaterials) m.color.set(color)
  }

  // ── Load the imported GLB: the body ──────────────────────────────────────
  // Async: until it lands (or if it fails) the truck is its procedural wheels alone.
  new GLTFLoader().load(spec.url, (gltf) => {
    const root = gltf.scene
    // Orient first (game forward = -Z), then measure for auto scale + ground plant.
    root.rotation.y = spec.yaw || 0
    root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(root)   // post-rotation, pre-scale (scale=1)
    const size = new THREE.Vector3(); box.getSize(size)
    const center = new THREE.Vector3(); box.getCenter(center)
    const s = (spec.targetLength / Math.max(size.x, size.z)) * (spec.bodyScale || 1) // longest axis = truck length, ×body scale
    root.scale.setScalar(s)
    // Center on the CG in X/Z; plant the model's bottom on the ground plane (y = -cgHeight).
    // Then apply the spec's fine-alignment offsets (rearward + down) relative to the wheels.
    root.position.set(
      -center.x * s,
      -params.cgHeight - box.min.y * s - (spec.shiftDown || 0),
      -center.z * s + (spec.shiftRear || 0)
    )

    const lensMeshes = []
    let antennaMat = null
    root.traverse((o) => {
      if (!o.isMesh) return
      o.castShadow = true
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of mats) {
        if (!m || typeof m.name !== 'string') continue
        if (spec.paint && m.name.includes(spec.paint)) paintMaterials.push(m)
        if (spec.tail && m.name.includes(spec.tail) && !modelTailMats.includes(m)) modelTailMats.push(m)
        if (spec.reverse && m.name.includes(spec.reverse.material)) lensMeshes.push(o)
        if (spec.cabin?.[m.name] && !cabinMats.some((c) => c[0] === m)) cabinMats.push([m, m.color.clone(), new THREE.Color(...spec.cabin[m.name])])
        if (spec.glass?.[m.name] != null && !glassMats.some((c) => c[0] === m)) glassMats.push([m, m.opacity, spec.glass[m.name]])
        if (spec.antenna && !antennaMat && m.name.includes(spec.antenna.material)) antennaMat = m
      }
    })
    setBodyColor(pendingBodyColor)

    // Split the shared white-lens mesh into front (headlights) + rear (reverse) so each lights
    // independently — the rest of that material stays plain white. Then push current state in
    // (the lens mats didn't exist when applyHeadlights() first ran at construction).
    for (const m of lensMeshes) {
      const split = splitRearGroup(m, spec.reverse.rearZ)
      if (split) { modelReverseMats.push(split.rearMat); modelHeadMats.push(...split.frontMats) }
    }
    applyHeadlights()

    carGroup.add(root)
    if (antennaMat) { antenna = createAntenna(spec.antenna, antennaMat); carGroup.add(antenna.mesh) }
    shadeInBore(carGroup)                   // BUG-112: the GLB's materials (and the antenna's)

    // Strip the model's own wheels so the procedural wheels (which spin/steer/show suspension
    // travel) show through. Wheels are separate nodes sitting low under the body (Mesh2–5).
    // Detect them as "much smaller than the body" rather than by name, so a re-export still works.
    // If the model is one merged node, keep its static wheels instead.
    //
    // ASSET-34: a model may instead declare `ownWheels: false`, meaning it was authored WITHOUT
    // wheels because the procedural set is the only set. The heuristic cannot infer that — a
    // wheel-less model is one big node, which is indistinguishable from a merged model whose
    // wheels are baked in — so it has to be stated in the spec.
    let stripped = 0
    if (spec.ownWheels === false) {
      stripped = 1                        // nothing to hide; the procedural wheels are the wheels
    } else {
      const longest = (o) => { const sz = new THREE.Vector3(); new THREE.Box3().setFromObject(o).getSize(sz); return Math.max(sz.x, sz.y, sz.z) }
      const kids = root.children.filter((c) => longest(c) > 0)
      if (kids.length > 1) {
        const dims = kids.map(longest)
        const bodyDim = Math.max(...dims)
        kids.forEach((c, i) => { if (dims[i] < 0.5 * bodyDim) { c.visible = false; stripped++ } })
      }
    }
    for (const w of wheelMeshes) w.visible = stripped > 0   // show procedural wheels only if we removed the model's
    steeringWheel = root.getObjectByName('SteeringWheel') ?? null
    if (steeringWheel && spec.steeringRatio) _swRest.copy(steeringWheel.quaternion)
    else steeringWheel = null
    modBody = root   // FEAT-204: AFTER the strip above, which would hide a small root child
    setMods(modWant)
    setBedLook(...bedWant)   // FEAT-231
  }, undefined, (err) => console.warn('[vehicle-model] GLB load failed; the truck has no body:', err))

  // ── FEAT-204: bolt-on models (data/parts.js `model`; src/parts.js modModels picks the stems) ─────────
  // Each .glb is authored in ranger.glb's frame (ASSET-85..89), so it is a child of the loaded body at identity.
  // Loaded once, on the first fit, then only shown or hidden. Nothing before the body loads.
  const mods = new Map()   // stem → its scene, or null while it loads
  let modBody = null, modWant = []
  function setMods (stems) {
    modWant = stems
    if (!modBody) return
    for (const stem of stems) {
      if (mods.has(stem)) continue
      mods.set(stem, null)
      new GLTFLoader().load(`assets/models/${stem}.glb`, (g) => {
        g.scene.name = 'mod:' + stem
        g.scene.traverse((o) => {
          if (!o.isMesh) return
          o.castShadow = true
          for (const m of [o.material].flat()) if (m?.name?.includes('LightBarReflector')) modReflectorMats.push(m)
        })
        shadeInBore(g.scene)   // BUG-112: as the body's materials
        modBody.add(g.scene)
        mods.set(stem, g.scene)
        setMods(modWant)       // shows it, and lights a reflector that arrives with the lamps on
      }, undefined, (err) => console.warn(`[vehicle-model] ${stem}.glb failed to load:`, err))
    }
    for (const [stem, o] of mods) if (o) o.visible = modWant.includes(stem)
    applyHeadlights()   // a newly loaded light bar's pods take the current beam (lit on high only)
  }

  // ── FEAT-231 (DEC-352): the bed mat and the bedliner, as solids built from `spec.bed` (ranger.glb's bed
  // interior shares RangerPaint with the whole body, so a recolor is not possible; no re-export). Each is ONE merged
  // box mesh in body-local meters (carGroup is the body frame, as `bed` is). The mat: a black slab between the
  // wheelhouses, the bed's length. The liner: floor + front wall + side walls + a cover over each wheelhouse, a hair
  // inside the real surfaces. Owning the liner hides the mat (it lies over it). Shown only while owned (setBedLook).
  let bedMat = null, bedLiner = null, bedWant = [false, false]
  function _bedSolid (boxes, color, name) {
    const geom = mergeGeometries(boxes.map(([x0, x1, y0, y1, z0, z1]) =>
      new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)).map((g) => g.toNonIndexed()))
    const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, flatShading: true }))
    mesh.name = name; mesh.receiveShadow = true
    shadeInBore(mesh)
    carGroup.add(mesh)
    return mesh
  }
  function setBedLook (mat, liner) {
    bedWant = [mat, liner]
    const b = spec.bed
    if (!modBody || !b) return
    const e = 0.012   // skin thickness
    if (mat && !bedMat) {   // 1 cm proud of the rib crests; stops short of the front wall and the tailgate
      bedMat = _bedSolid([[-b.wheelhouseHalfW, b.wheelhouseHalfW, b.floorY - 0.005, b.floorY + 0.01, b.frontZ + 0.015, b.tailZ - 0.015]], 0x0b0b0c, 'bed-mat')
    }
    if (liner && !bedLiner) {
      const w = b.innerHalfW, top = b.railY - 0.02, f = b.frontZ, t = b.tailZ - 0.003
      const arch = (sx) => [Math.min(sx * (b.wheelhouseHalfW - e), sx * (w + 0.003)), Math.max(sx * (b.wheelhouseHalfW - e), sx * (w + 0.003)), b.floorY, b.wheelhouseY + e, b.archZ0 - e, b.archZ1 + e]   // BUG-250: its inner face stands a skin PROUD of the wheelhouse's (it was coplanar: z-fight)
      bedLiner = _bedSolid([
        [-w, w, b.floorY - 0.005, b.floorY + 0.018, f, t],                       // floor
        [-w, w, b.floorY, top, f - 0.003, f + e],                                // front wall
        [w - e, w + 0.003, b.floorY, top, f, t], [-w - 0.003, -w + e, b.floorY, top, f, t],   // sides
        arch(1), arch(-1),                                                       // wheelhouse covers
      ], 0x2b2d31, 'bed-liner')
    }
    if (bedLiner) bedLiner.visible = liner
    if (bedMat) bedMat.visible = mat && !liner
  }

  // FEAT-400 (finding 2): a small job's parcels, a picture in the bed (data/freight.js PARCELS). A drawn one is a single merged box
  // mesh with its colors on the vertices: a kraft box with a tape line under a strap that runs down to the floor, or a paper bag with a folded top.
  let parcels = null, parcelKey = ''
  const KRAFT = 0xb98d5a, KRAFT_DARK = 0x8f6a40, TAPE = 0xd8c08a, STRAP = 0xc4551f
  function _parcelGeom ({ size: [w, h, d], bag }) {
    const box = (x0, x1, y0, y1, z0, z1, hex) => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed()
      const c = new THREE.Color(hex), n = g.attributes.position.count
      g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: 3 * n }, (_, i) => [c.r, c.g, c.b][i % 3]), 3))
      return g
    }
    const x = w / 2, z = d / 2, e = 0.006
    return mergeGeometries(bag
      ? [box(-x, x, 0, h * 0.82, -z, z, KRAFT), box(-x, x, h * 0.82, h, -z * 0.35, z * 0.35, KRAFT_DARK)]
      : [box(-x, x, 0, h, -z, z, KRAFT), box(-x - e, x + e, h * 0.7, h + e / 2, -0.03, 0.03, TAPE),
         box(-0.025, 0.025, 0, h + e, -z - e, z + e, STRAP)])
  }
  function setBedParcels (kind, n) {
    const key = kind && n > 0 ? `${kind}:${n}` : ''
    if (key === parcelKey || !spec.bed) return
    parcelKey = key
    if (parcels) { carGroup.remove(parcels); parcels.traverse(o => { if (o.userData.drawn) { o.geometry.dispose(); o.material.dispose() } }); parcels = null }
    if (!key) return
    const p = PARCELS[kind], at = parcelSpots(spec.bed, p.size, n)
    if (p.model) {
      parcels = new THREE.Group()
      for (const s of at) { const m = spawnModel(p.model, { receiveShadow: true }); m.position.set(...s); parcels.add(m) }
    } else {
      parcels = new THREE.Mesh(mergeGeometries(at.map(s => _parcelGeom(p).translate(...s))),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }))
      parcels.castShadow = true; parcels.userData.drawn = true
      shadeInBore(parcels)
    }
    parcels.name = 'bed-parcels'
    carGroup.add(parcels)
  }

  // PERF-21: every light-COUNT state the lamps can put the scene in. A lit material's program is
  // keyed on counts (spots, spots carrying a cookie map — the headlights — and point lights), not on
  // which lamp is which, so this list is by count: reverse alone = tails alone, for instance.
  // Tails + reverse (braking while reversing by day: 4 spots, no maps) was missing until 2026-10-29
  // and compiled mid-drive. × 0, 1 or 2 point lights (the campfire, lit only at camp, where the lamps may
  // still be in any of these states; the POI light, in the scene only near a station: FEAT-227 light cull).
  const LAMP_STATES = WARM_LAMPS.map((on) => [headlightSpots, tailSpots, reverseSpots].filter((_, k) => on[k]).flat())
  const LAMPS = [...headlightSpots, ...tailSpots, ...reverseSpots]
  ;[['headlight', headlightSpots], ['tail', tailSpots], ['reverse', reverseSpots]].forEach(([n, a]) => a.forEach((s, k) => { s.name = n + 'LR'[k] }))
  const MAX_POINTS = 2   // the campfire + the POI light; a program is keyed on the count, not on which
  const LIGHT_STATE_COUNT = LAMP_STATES.length * (MAX_POINTS + 1)
  // BUG-344: the warmed states count these, not the real point lights: the campfire's hangs in a hidden group until a camp is
  // up, so a state that "showed" it had one light too few, and a fire near a station (two) was never compiled.
  const warmPoints = Array.from({ length: MAX_POINTS }, () => { const p = new THREE.PointLight(0xffffff, 0); p.visible = false; scene.add(p); return p })

  /** Put the lights in state i (see LAMP_STATES), returning a function that puts them back. */
  function _lightState (i, points) {
    const all = [...LAMPS, ...points, ...warmPoints], saved = all.map(l => l.visible)
    const on = LAMP_STATES[i % LAMP_STATES.length]
    for (const s of LAMPS) s.visible = on.includes(s)
    const n = Math.floor(i / LAMP_STATES.length)
    for (const p of points) p.visible = false
    warmPoints.forEach((p, k) => { p.visible = k < n })
    return () => all.forEach((l, k) => { l.visible = saved[k] })
  }

  /**
   * PERF-21: precompile every light state's program variants. Spot visibility changes the light count
   * in every lit material's program — compiling those lazily would hitch the first brake or headlight
   * toggle of a session. Call once at boot, after the scene is populated; async
   * (KHR_parallel_shader_compile) so it never blocks a frame.
   * @param {THREE.Light[]} points  the point lights that toggle (see LAMP_STATES)
   */
  async function prewarmLightPrograms (renderer, scene, camera, points = []) {
    for (let i = 0; i < LIGHT_STATE_COUNT; i++) {
      const restore = _lightState(i, points)
      try { await renderer.compileAsync(scene, camera); _drawWarm(renderer, scene, camera) } catch (_) { /* prewarm is best-effort */ }
      restore()
    }
  }

  /**
   * BUG-175: compiling a variant is not enough. Its FIRST DRAW still made the GPU driver build the draw's pipeline
   * on the spot: the first headlights of a session hitched 150 ms with +0 programs (headless Metal, cold driver
   * cache). So every warm-up also DRAWS the state, into one scissored pixel of the canvas (the same framebuffer,
   * so the same pipelines), which the next frame's render overwrites.
   */
  function _drawWarm (renderer, scene, camera) {
    renderer.compile(scene, camera)   // sets this state's light counts BEFORE the shadow pass, whose depth programs are keyed on them too (three sets them after it)
    renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1)
    renderer.render(scene, camera)
    renderer.setScissorTest(false)
  }

  /**
   * The same, for ONE state, synchronously — for materials that arrive after boot (streamed terrain,
   * road tiles, props, the truck's own .glb), which the boot prewarm never saw and which would
   * otherwise compile the first time each lamp state appears (the "first headlights lag").
   * Synchronous so no rendered frame ever sees the borrowed light state. It draws (BUG-175, _drawWarm), which
   * compiles too. draw = false only issues the compile (renderer.compile never waits on the driver), so a caller
   * can draw once the programs are ready (BUG-186, main.js _lampSweepStep).
   */
  function compileLightState (i, renderer, scene, camera, points = [], draw = true) {
    const restore = _lightState(i, points)
    if (draw) _drawWarm(renderer, scene, camera)
    else renderer.compile(scene, camera)
    restore()
  }

  /**
   * The cockpit's live cluster: `canvas` (#cluster, src/cluster.js) as a texture on a quad at the spec's `cluster` face.
   * Per frame from main.js. Built, hidden, on the first frame after the .glb lands (so the lamp sweep
   * compiles its programs, not the first cockpit frame); re-uploaded only when `paints` (the cluster's repaint
   * count) moved, so a parked or cruising truck costs nothing. Hidden whenever `on` is false. No-op without a face.
   */
  function syncDashCluster (canvas, on, paints) {
    if (!dash) {
      if (!modBody || !spec.cluster) return
      const c = spec.cluster, aspect = canvas.width / canvas.height
      const w = Math.min(c.x1 - c.x0, (c.y1 - c.y0) * aspect)   // fit the canvas in the face, its aspect kept
      const map = new THREE.CanvasTexture(canvas)
      map.colorSpace = THREE.SRGBColorSpace
      // DEC-864: the markings, needles and lit lamps are backlit and read the same day or night, untone-mapped as the 2D
      // overlay; the faces and the housing are plastic, lit by the scene like the dash around them.
      const mat = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.95 })
      mat.onBeforeCompile = (sh) => { sh.fragmentShader = dashGlowShader(sh.fragmentShader) }
      mat.customProgramCacheKey = () => 'dash-cluster'
      cabinMats.push([mat, mat.color, mat.color])   // no color of its own: takes the cabin's shadow offset
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w / aspect), mat)
      mesh.position.set((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, c.z)   // PlaneGeometry faces +z: toward the driver
      modBody.add(mesh)
      shadeInBore(mesh)
      dash = { mesh, map, paints: -1 }
    }
    dash.mesh.visible = on
    for (const [m, dark, lit] of cabinMats) m.color.copy(on ? lit : dark)   // `cabin` (data/vehicle-models.js)
    for (const [m, tinted, clear] of glassMats) m.opacity = on ? clear : tinted   // `glass`: the driver does not look through the tint
    cabinBiasU.value = on ? 0 : TRUCK_SHADOW_NORMAL_BIAS
    if (on && paints !== dash.paints) { dash.paints = paints; dash.map.needsUpdate = true }
  }

  shadeInBore(carGroup)   // BUG-112: the procedural parts (the wheels)
  return { carGroup, syncDashCluster, wheelMeshes, syncMeshesToState, setBodyColor, addLightGui, setNightFactor, setHeadlightMode, getHeadlightMode,
    prewarmLightPrograms, compileLightState, LIGHT_STATE_COUNT, setBoreShade, setBakedShade, headlightSpots, setMods, setBedLook, setBedParcels }   // BUG-133: the billboards read the head spots
}
