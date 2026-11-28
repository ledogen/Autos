/**
 * src/smoke.js — AUTOS tire smoke (FEAT — visual polish), plus FEAT-51 hood steam
 *
 * Hood steam rides the same pool as a fifth emitter (see STEAM_* below), and the dead campfire's wisps
 * (ASSET-90, DEC-397) as a sixth (FIRE_* below): a second system would be a second draw call for each.
 *
 * Grey burnout/wheelspin smoke, structurally identical to src/dust.js's instanced-billboard
 * puff pool, and built by its makeBillboardMesh (see that file's header for the rendering
 * rationale — one InstancedMesh, one draw call, no per-frame allocation). Kept as a SEPARATE system rather than folded into dust.js:
 * dust is dirt kicked up by a rolling/slipping tyre and fades on pavement; smoke is friction
 * heat off the rubber itself and needs its own emission model.
 *
 * BUG-38 (owner, 2026-09-21): smoke used to emit identically on ANY surface, on the argument that
 * pavement is where burnouts read strongest — true, but it made a wheel spinning on raw dirt smoke
 * like one on asphalt, on top of the clods dirt-spray.js is already throwing there. Emission is now
 * scaled by pavedness: full on the ribbon, SMOKE_OFFROAD_FLOOR off it. The floor is not zero on
 * purpose — a dirt burnout does smoke, just thinner (owner's call, 0.15).
 *
 * Emission (the point of this system): quantity is gated by contact-patch slip velocity AND
 * normal force TOGETHER (product, not sum) — vehicleState.wheelDebug[i].sa (slip, m/s) times
 * wheelDebug[i].fn (Pacejka normal force, N) normalized against static per-wheel weight. A
 * wheel slipping hard but unloaded/airborne (fn≈0) does not smoke; a heavily loaded wheel
 * rolling without slip does not smoke either. Only a loaded, slipping tyre does.
 *
 * Conventions: wheel index 0=FL 1=FR 2=RL 3=RR (GLOSSARY.md §Wheel Index).
 * Car forward = -Z, left = -X (GLOSSARY.md §Coordinate System).
 */

import * as THREE from 'three'
import { makeBillboardMesh, rotateByQuat, SUN_SHADE_VERT } from './dust.js'

// ── Pool / tuning constants ──────────────────────────────────────────────────
const POOL_SIZE      = 200     // max simultaneous puffs across all four wheels
const MAX_RATE        = 55     // puffs/sec emitted by a single wheel at full intensity
const LIFE_MIN        = 1.8    // s — smoke lingers longer than dust
const LIFE_MAX         = 3.6   // s
const SCALE_MIN       = 0.55   // m — initial billboard size
const SCALE_MAX        = 1.0
const SCALE_GROW      = 3.2    // smoke billows out more than dust over its life
const RISE_MIN         = 0.55  // m/s — initial upward drift
const RISE_MAX          = 1.35
const SPREAD           = 0.9   // m/s — random lateral scatter
const SETTLE           = 0.15  // m/s² — smoke is lighter than dust, rises longer before settling
const DRAG              = 3.5  // 1/s — horizontal velocity damping (kills the slip kick fast)
const PEAK_OPACITY     = 0.36  // alpha at a puff's strongest, before intensity scaling
const CONTACT_BAND     = 0.28  // m — wheel-bottom within this of the ground counts as in-contact
const SLIP_KICK         = 0.5  // fraction of contact-patch slip velocity kicked out backward
const SMOKE_OFFROAD_FLOOR = 0.15  // BUG-38 — emission multiplier on raw terrain; 1 on the paved
                               // ribbon. Not 0: rubber burning on dirt still smokes, thinner. The
                               // ramp below and looseSurfaceFactor's own 1.5 m shoulder feather
                               // between them keep the road edge from popping.
const SLIP_REF          = 20.0 // m/s — vLong at which the slip factor saturates to 1 (probe: hard
                               // grip-limited launches hit 2-4 m/s, burnouts 15-23 m/s — this only
                               // reaches full density in a near-max-slip burnout)
const RAMP_TIME          = 0.5 // s — per-wheel intensity ramps linearly to its target over this
                               // long, in both directions, so smoke builds up and dies down instead
                               // of popping instantly with the raw slip×load signal
const LOAD_REF_G        = 9.81 // m/s² — used to derive nominal static per-wheel load from mass

// FEAT-51 hood steam — a fifth emitter over the engine bay, driven by params._hoodSteam (0..1, set by
// DamageModel.publish while the engine is over 110 °C). Same pool and shader as the tire smoke.
const STEAM_RATE        = 28   // puffs/sec at full intensity
const STEAM_COLOR       = 0xf4f4f4
const STEAM_OPACITY     = 0.45
const HOOD_Y            = 1.0  // m above ground — the Ranger's hood line
const HOOD_BACK         = 0.35 // m behind the front axle — over the engine, not the grille
const HOOD_HALF_W       = 0.55 // m — steam leaks along the whole hood seam, not one point

// ASSET-90 / DEC-397 — the dead campfire's smoke: thin grey wisps off the ash heap, rising almost straight
// up, each one swelling as it climbs and fading out. Fed by setFireSmoke (main.js, from CampfireFx).
// ~FIRE_RATE × mean life ≈ 22 puffs alive: well under the live fire's 32-ember pool, in a draw this
// mesh already makes. Unlit like every puff here: setLight dims it at night, so it is never self-lit.
export const FIRE_SMOKE = {
  rate:     2.5,      // puffs/s
  lifeMin:  7.0,      // s — r3 (owner): 1.75× the first 4–6 s; growth is t = age/life, so the longer life stretches the swell, it does not enlarge it
  lifeMax:  10.5,
  sizeMin:  0.15,     // m — billboard size at birth (the ash heap is ~0.25 m across)
  sizeMax:  0.25,
  grow:     7.0,      // final size = birth × (1 + grow): ~1.2–2 m at the top of the rise, faded by then. That 2.0 m (sizeMax × (1+grow)) is the owner's cap (r3): never raise sizeMax/grow without lowering the other
  riseMin:  0.22,     // m/s — constant: no settle, the wisp keeps climbing until it fades
  riseMax:  0.34,
  spread:   0.10,     // m — birth scatter across the heap
  drift:    0.06,     // m/s — lateral wander, killed by DRAG, so the column stays mostly vertical
  opacity:  0.70,     // peak alpha before the puff texture's own soft edge
  color:    0xdcdad4, // pale ash grey (r3: was 0xa8a6a0, too dark against ground and night)
}

export class TireSmokeSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {object} params  RANGER_PARAMS — reads smokeEnabled / smokeColor / smokeAmount + vehicle geometry live
   */
  constructor (scene, params) {
    this._params = params
    const { mesh, aPos, aParam, aColor } = makeBillboardMesh(scene, POOL_SIZE, false, /* glsl */`
        attribute vec3 aPos;
        attribute vec3 aParam;   // scale, rotation, opacity
        attribute vec3 aColor;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vOpacity;
        #include <fog_pars_vertex>
        ${SUN_SHADE_VERT}
        void main () {
          vUv = uv;
          vColor = aColor;
          vOpacity = aParam.z;
          vShade = sunShade(aPos);   // FEAT-243: the terrain's shade at the puff centre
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
        #include <fog_pars_fragment>
        void main () {
          vec4 tex = texture2D(uMap, vUv);
          // Day/night: dim the COLOUR and the ALPHA. Colour alone only greys the puff out, and a
          // grey puff on a black road is still obvious — what sells "unlit smoke at night" is the
          // thing becoming transparent. uLightA is luminance(uLight) shaped by its own curve.
          gl_FragColor = vec4(vColor * tex.rgb * uLight * vShade, tex.a * vOpacity * uLightA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`)
    this._mesh = mesh
    this._aPos = aPos; this._aParam = aParam; this._aColor = aColor
    this._attrs = [aPos, aParam, aColor]   // upload set, built once (no per-frame array)

    this._p = []
    for (let i = 0; i < POOL_SIZE; i++) {
      this._p.push({
        active: false,
        age: 0,
        life: 1,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        scale0: 0.5,
        rot: 0,
        r: 1, g: 1, b: 1,
        peak: PEAK_OPACITY,
        grow: SCALE_GROW,
        settle: SETTLE,
      })
    }
    this._cursor = 0
    this._emitAccum = [0, 0, 0, 0, 0, 0]   // four wheels + hood steam + the dead campfire
    this._fire = null                    // {x,y,z} of the dead fire's ash heap, or null (setFireSmoke)
    this._smoothIntensity = [0, 0, 0, 0]   // per-wheel ramped intensity (RAMP_TIME below)
    this._smokeColor = new THREE.Color()
    this._tmpColor = new THREE.Color()
  }

  /** ASSET-90: the dead campfire smokes from `at` ({x,y,z}, world), or stops (null). Read each update. */
  setFireSmoke (at) { this._fire = at }

  /** Show/hide the smoke sheet (testing-lab teardown parity with dust — visibility only). */
  setVisible (visible) { this._mesh.visible = visible }

  _alloc () {
    for (let n = 0; n < POOL_SIZE; n++) {
      const idx = (this._cursor + n) % POOL_SIZE
      if (!this._p[idx].active) { this._cursor = (idx + 1) % POOL_SIZE; return this._p[idx] }
    }
    const idx = this._cursor
    this._cursor = (idx + 1) % POOL_SIZE
    return this._p[idx]
  }

  _spawn (x, y, z, intensity, slipV, backX, backZ, steam = false) {
    const part = this._alloc()
    const p = this._params

    this._smokeColor.set(steam ? STEAM_COLOR : (p.smokeColor ?? 0xcfcfcf))
    const jitter = 0.85 + Math.random() * 0.3
    this._tmpColor.copy(this._smokeColor).multiplyScalar(jitter)
    part.r = this._tmpColor.r; part.g = this._tmpColor.g; part.b = this._tmpColor.b
    part.rot = Math.random() * Math.PI * 2

    part.active = true
    part.age = 0
    part.life = LIFE_MIN + (LIFE_MAX - LIFE_MIN) * (0.4 + 0.6 * intensity) * (0.8 + Math.random() * 0.4)
    part.scale0 = SCALE_MIN + (SCALE_MAX - SCALE_MIN) * Math.random()
    part.peak = (steam ? STEAM_OPACITY : PEAK_OPACITY) * Math.min(1, 0.35 + intensity)
    part.grow = SCALE_GROW
    part.settle = SETTLE

    part.x = x + (Math.random() - 0.5) * 0.3
    part.y = y + 0.08 + Math.random() * 0.12
    part.z = z + (Math.random() - 0.5) * 0.3

    // Same slip-kick-behind-the-nose + high-drag model as dust.js: shoots out behind the
    // truck's heading at half the slip speed, drag bleeds it off fast, RISE/SETTLE (undamped)
    // carry the puff up and drifting afterward.
    const kick = slipV * SLIP_KICK
    part.vx = (Math.random() - 0.5) * SPREAD + backX * kick
    part.vy = RISE_MIN + (RISE_MAX - RISE_MIN) * Math.random()
    part.vz = (Math.random() - 0.5) * SPREAD + backZ * kick
  }

  _spawnWisp (at) {
    const F = FIRE_SMOKE, part = this._alloc(), j = 0.9 + Math.random() * 0.2
    this._tmpColor.set(F.color).multiplyScalar(j)
    part.r = this._tmpColor.r; part.g = this._tmpColor.g; part.b = this._tmpColor.b
    part.rot = Math.random() * Math.PI * 2
    part.active = true
    part.age = 0
    part.life = F.lifeMin + (F.lifeMax - F.lifeMin) * Math.random()
    part.scale0 = F.sizeMin + (F.sizeMax - F.sizeMin) * Math.random()
    part.peak = F.opacity
    part.grow = F.grow
    part.settle = 0
    part.x = at.x + (Math.random() - 0.5) * F.spread
    part.y = at.y
    part.z = at.z + (Math.random() - 0.5) * F.spread
    part.vx = (Math.random() - 0.5) * 2 * F.drift
    part.vy = F.riseMin + (F.riseMax - F.riseMin) * Math.random()
    part.vz = (Math.random() - 0.5) * 2 * F.drift
  }

  _pack () {
    const pos = this._aPos.array, par = this._aParam.array, col = this._aColor.array
    let n = 0
    for (let i = 0; i < POOL_SIZE; i++) {
      const part = this._p[i]
      if (!part.active) continue
      const t = part.age / part.life
      const fade = (1 - t) * (1 - t)
      const rampIn = Math.min(1, t * 6)
      const j3 = n * 3
      pos[j3] = part.x; pos[j3 + 1] = part.y; pos[j3 + 2] = part.z
      par[j3] = part.scale0 * (1 + part.grow * t)
      par[j3 + 1] = part.rot
      par[j3 + 2] = part.peak * fade * rampIn
      col[j3] = part.r; col[j3 + 1] = part.g; col[j3 + 2] = part.b
      n++
    }
    this._mesh.geometry.instanceCount = n
    // Hidden (testing lab) → no upload: three clears updateRanges only when it uploads, and it never
    // uploads an invisible mesh, so the ranges would pile up until the lab exits. The first visible
    // frame re-packs every live particle from scratch anyway.
    if (n > 0 && this._mesh.visible) {
      for (const a of this._attrs) {
        a.addUpdateRange(0, n * a.itemSize)
        a.needsUpdate = true
      }
    }
  }

  /**
   * Push the day/night irradiance multiplier (SkySystem.particleLight) into the shader. Called once
   * per render frame from main.js — these billboards are unlit, so this is their only light source.
   * @param {THREE.Color} c — linear RGB multiplier; 1,1,1 is the authored daylight look.
   * @param {number} alpha — opacity multiplier for the same reason (see the shader note).
   */
  setLight (c, alpha) {
    const u = this._mesh.material.uniforms
    u.uLight.value.copy(c)
    u.uLightA.value = alpha
  }

  /**
   * Advance + emit. Call once per render frame, after syncMeshesToState (same convention as
   * DustSystem.update — see dust.js).
   *
   * @param {number} dt          render frame time [s]
   * @param {object} vehicleState
   * @param {object} params      RANGER_PARAMS
   * @param {(x:number,z:number)=>number} groundYAt  ground surface height sampler
   * @param {((x:number,z:number)=>number)} [looseFactorAt]  optional 0..1 loose-surface factor —
   *        THE SAME callback dust/dirt-spray/tire-audio take (main.js looseSurfaceFactor:
   *        ~dustPavedFactor on the ribbon, 1 off it, feathered across the shoulder). BUG-38 reads
   *        it INVERTED: pavement smokes, dirt barely does. Omitted (lab, headless) → all pavement.
   */
  update (dt, vehicleState, params, groundYAt, looseFactorAt) {
    if (dt <= 0) return
    if (dt > 0.1) dt = 0.1
    const enabled = params.smokeEnabled !== false
    const amount = params.smokeAmount ?? 1.0
    // BUG-38: map the shared loose-surface factor to a pavedness multiplier. loose runs
    // [dustPavedFactor .. 1] (0.1 on the ribbon, 1 off it), so normalising against that same knob
    // puts the ribbon at exactly 1 and raw terrain at exactly the floor — no second edge feather,
    // and no drift if dustPavedFactor is retuned.
    const floor = params.smokeOffRoadFloor ?? SMOKE_OFFROAD_FLOOR
    const pavedRef = 1 - (params.dustPavedFactor ?? 0.1)

    for (let i = 0; i < POOL_SIZE; i++) {
      const part = this._p[i]
      if (!part.active) continue
      part.age += dt
      if (part.age >= part.life) { part.active = false; continue }
      part.vy -= part.settle * dt
      const dragF = Math.max(0, 1 - DRAG * dt)
      part.vx *= dragF
      part.vz *= dragF
      part.x += part.vx * dt
      part.y += part.vy * dt
      part.z += part.vz * dt
    }

    if (!enabled) { this._smoothIntensity.fill(0); this._pack(); return }

    const px = vehicleState.position.x
    const py = vehicleState.position.y
    const pz = vehicleState.position.z

    const q = vehicleState.quaternion
    // Body +Z in world — REARWARD (model forward is −Z): the direction the smoke trails.
    const backX = 2 * (q.x * q.z + q.y * q.w)
    const backZ = 1 - 2 * (q.x * q.x + q.y * q.y)

    const L = params.wheelbase
    const wF = params.weightFront, wR = params.weightRear
    const tF = params.trackFront / 2, tR = params.trackRear / 2
    const hubY = params.wheelRadius - params.cgHeight

    // Nominal static per-wheel load — the normal-force half of the slip×load emission model.
    const fzRef = (params.mass * LOAD_REF_G) / 4

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2
      const isLeft = i === 0 || i === 2
      const lx = isLeft ? -(isFront ? tF : tR) : (isFront ? tF : tR)
      const lz = isFront ? -(L * wR) : (L * wF)

      const r = rotateByQuat(lx, hubY, lz, vehicleState.quaternion)
      const wx = px + r.x, wy = py + r.y, wz = pz + r.z

      const groundY = groundYAt ? groundYAt(wx, wz) : 0
      const wheelBottom = wy - (params._wheelRadius?.[i] ?? params.wheelRadius)   // FEAT-330: this corner's tire
      const inContact = (wheelBottom - groundY) <= CONTACT_BAND

      // Raw (unramped) target intensity — 0 while airborne, so the ramp below still eases the
      // smoke OUT rather than cutting it the instant the wheel leaves the ground.
      let targetIntensity = 0
      let slipV = 0
      if (inContact) {
        // NOTE: wheelDebug[i].sa is a friction-circle-clamped value hard-capped at ≈0.06
        // (BUG-20 break-away clamp, see physics.js) — it never reflects real wheelspin magnitude.
        // vLong (= omega·r − longVel, unclamped, m/s) is the actual contact-patch slip speed;
        // confirmed via headless probe: ~2-4 m/s under hard grip-limited launch, 15-23 m/s in a
        // genuine low-traction burnout, while sa sits pinned at 0.06 throughout both.
        slipV = Math.abs(vehicleState.wheelDebug?.[i]?.vLong || 0)
        const fn = (vehicleState.wheelDebug?.[i]?.fn) || 0

        // Simultaneity is the point: smoke needs BOTH a slipping tyre AND a loaded one — a
        // product of the two normalized factors, not a sum. Either at zero kills the smoke.
        const slipFactor = Math.min(1, slipV / SLIP_REF)
        const loadFactor = Math.min(1.5, fn / fzRef)
        // BUG-38: surface term sampled at THIS wheel's contact patch, not the body — two wheels
        // straddling the road edge should not smoke alike. carveHint is memoized at exactly these
        // positions by the physics path, so the query is ~free.
        let surfaceFactor = 1
        if (looseFactorAt) {
          const paved = pavedRef > 0 ? (1 - looseFactorAt(wx, wz)) / pavedRef : 1
          surfaceFactor = floor + (1 - floor) * Math.max(0, Math.min(1, paved))
        }
        targetIntensity = Math.min(1, slipFactor * loadFactor * amount * surfaceFactor)
      }

      // Ramp toward the target linearly over RAMP_TIME — smoke builds up and dies down instead
      // of popping instantly whenever the raw slip×load signal crosses the threshold.
      const maxStep = dt / RAMP_TIME
      const cur = this._smoothIntensity[i]
      this._smoothIntensity[i] = cur + Math.max(-maxStep, Math.min(maxStep, targetIntensity - cur))
      const intensity = this._smoothIntensity[i]
      if (intensity <= 0.02) { this._emitAccum[i] = 0; continue }

      this._emitAccum[i] += intensity * MAX_RATE * dt
      let budget = 6
      while (this._emitAccum[i] >= 1 && budget-- > 0) {
        this._emitAccum[i] -= 1
        this._spawn(wx, groundY, wz, intensity, slipV, backX, backZ)
      }
      if (this._emitAccum[i] > 2) this._emitAccum[i] = 2
    }

    // Hood steam: no slip kick — it rises off the hood and the truck drives out from under it.
    const steam = params._hoodSteam ?? 0
    if (steam > 0) {
      this._emitAccum[4] += steam * STEAM_RATE * dt
      let budget = 4
      while (this._emitAccum[4] >= 1 && budget-- > 0) {
        this._emitAccum[4] -= 1
        const r = rotateByQuat((Math.random() * 2 - 1) * HOOD_HALF_W, HOOD_Y - params.cgHeight,
          HOOD_BACK - L * wR, q)
        this._spawn(px + r.x, py + r.y, pz + r.z, steam, 0, 0, 0, true)
      }
    } else this._emitAccum[4] = 0

    // ASSET-90: the dead campfire's wisps — no truck in it at all, just a point and a rate.
    if (this._fire) {
      this._emitAccum[5] += FIRE_SMOKE.rate * dt
      while (this._emitAccum[5] >= 1) { this._emitAccum[5] -= 1; this._spawnWisp(this._fire) }
    } else this._emitAccum[5] = 0

    this._pack()
  }
}
