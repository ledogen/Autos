// test/bug281-rubble-pop-lab.mjs — BUG-281 gate + lab: the truck crawls into a heap of boss rocks and no tire pops.
//
// Flat ground, a heap of 80 FEAT-326 boss rocks (the real rockGeo / thinHull / hazard flag, BOSS sizes) dropped over
// 8 × 4 m and settled ahead of the truck, then the truck held at a crawl into it (throttle up to full when it stalls).
// The cause it pins (BUG-281): physics.js skipped every rock contact whose normal pointed down (n.y < −0.1), so a tire
// pressed into a rock face leaning OVER the tread drove 25-36 cm into it with no force, and when the rock turned and
// the normal crossed −0.1 the whole overlap came on in one substep: ~200 kN on the soft path, past the 80 kN pinch, a
// pop at 2 m/s. With that skip the heaps below pop 3 tires at 2 m/s and 6 at 5 m/s (soft-path peaks 150-170 kN).
// GATE (no args): those heaps pop nothing and stay under the pinch; a 10 m/s ram still pops (the strike path is live).
// LAB: --seeds=N [--v=2] [--rocks=80] sweeps heaps 1..N; --trace adds a loader hook that prints, per substep, every
// contact the suspension saw before a pop (depth, normal in the body frame, force) and the raw engine hits.
//
// Run: node test/bug281-rubble-pop-lab.mjs            (gate, ~10 s)
//      node test/bug281-rubble-pop-lab.mjs --seeds=40 --v=5 [--trace] [--family=offroad]

const TRACE = process.argv.includes('--trace')
if (TRACE) {
  const { registerHooks } = await import('node:module')
  registerHooks({
    load (url, ctx, next) {
      const r = next(url, ctx)
      if (url.endsWith('/src/suspension.js')) {
        const s = String(r.source)
        const at = 'if (vehicleState.rimForceRoad && c.depth > WHEEL_SOFT_BAND) {'
        if (!s.includes(at)) throw new Error('trace anchor gone from suspension.js')
        r.source = s.replace(at, `globalThis.__bug281?.(i, s, c, tireFnAtContact, _cSpring[ci], _cDamp[ci], _cCvE[ci] - newStrutCompVel * _cCvV[ci], newStrutCompVel, strutCompVelI);\n        ${at}`)
      }
      if (url.endsWith('/src/physics.js')) {
        const s = String(r.source)
        const at = 'const p = proxyFor(h)'
        if (!s.includes(at)) throw new Error('trace anchor gone from physics.js')
        r.source = s.replace(at, `globalThis.__bug281raw?.(corner, h, ahead, t); ${at}`)
      }
      return r
    },
  })
}

const THREE = await import('three')
const { RANGER_PARAMS } = await import('../data/ranger.js')
const { createPhysicsEngine, GROUP_TERRAIN, GROUP_DEBRIS } = await import('../src/physics-engine.js')
const { stepPhysics, createVehicleChassis, readRimStrikes } = await import('../src/physics.js')
const { makeVehicleState } = await import('../src/vehicle-state.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { RUNNING } = await import('../src/ignition.js')
const { thinHull } = await import('../src/debris.js')
const { DamageModel, DAMAGE_PARAMS } = await import('../src/damage.js')
const { rockGeo, SLIDE } = await import('../src/rockslide.js')
// The FEAT-326 boss rock sizes, inlined: boss-slide.js is not on main yet. Use its BOSS when it lands.
const BOSS = { sizeR: Array.from({ length: 7 }, (_, i) => 0.25 * (1.2 / 0.25) ** (i / 6)), sizeW: [30, 24, 18, 12, 8, 5, 3], axisScale: [1, 0.5, 0.65], hullPts: 12 }
const { mulberry32 } = await import('../src/seed.js')

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const SEEDS = +arg('seeds', 0), V = +arg('v', 2), ROCKS = +arg('rocks', 80)
const FAMILY = arg('family', null)   // FEAT-340: a DEC-531 tire family (data/parts.js TIRE_STRENGTH) on all four corners
const { TIRE_STRENGTH } = await import('../data/parts.js')
const DT = 1 / 60

// The boss rock kinds exactly as BossSlide builds them (same rng seed, so the same seven shapes).
const rng0 = mulberry32(0xb055)
const KINDS = BOSS.sizeR.map(r => {
  const geo = rockGeo(r, rng0, BOSS.axisScale)
  return { hull: thinHull(geo.attributes.position.array, BOSS.hullPts), halfY: (geo.boundingBox.max.y - geo.boundingBox.min.y) / 2 }
})
const pickSize = (rng) => { const W = BOSS.sizeW, T = W.reduce((a, b) => a + b, 0); let u = rng() * T; for (let i = 0; i < W.length; i++) if ((u -= W[i]) < 0) return i; return 0 }

async function run (seed, { rocks = 80, v: V = 2 } = {}) {
  const P = structuredClone(RANGER_PARAMS)
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]
  P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  if (FAMILY) P._tireStrength = [0, 1, 2, 3].map(() => TIRE_STRENGTH[FAMILY])
  const engine = await createPhysicsEngine()
  const ground = engine.createBody({ type: 'static', position: { x: 0, y: -5, z: 0 } })
  engine.addBox(ground, { x: 3000, y: 5, z: 3000 }, { friction: 0.9, group: GROUP_TERRAIN })
  const vs = makeVehicleState(P, RUNNING)
  const eq = computeStaticEquilibrium(P)
  vs.position.set(0, eq.bodyY, 0)
  vs.strutComp = [...eq.strutComp]
  const chassis = createVehicleChassis(engine, vs, P)
  const rng = mulberry32(seed)
  // The heap: rocks dropped over 8 m (across) × 4 m (along), its near face 8 m ahead of the front axle.
  for (let k = 0; k < rocks; k++) {
    const K = KINDS[pickSize(rng)]
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4))
    const b = engine.createBody({ type: 'dynamic', position: { x: (rng() - 0.5) * 8, y: K.halfY + 0.05 + rng() * 2.5, z: -9 - rng() * 4 },
      quaternion: { x: q.x, y: q.y, z: q.z, w: q.w }, userData: { kind: 'debris', debrisType: 'bossRock', hazard: true } })
    engine.addHull(b, K.hull, { density: SLIDE.density, friction: SLIDE.friction, restitution: SLIDE.restitution, group: GROUP_DEBRIS })
  }
  const flat = (cx, cy, cz, r) => { const d = r - cy; return d > 0 ? [{ normal: new THREE.Vector3(0, 1, 0), depth: d, contactPoint: new THREE.Vector3(cx, 0, cz) }] : [] }
  const ctx = { engine, chassis }
  const dmg = new DamageModel({ params: P }); dmg.setAll(1); dmg.publish(P)
  const fwd = new THREE.Vector3()
  const out = { seed, pops: [], maxStrutV: 0, maxRoad: 0, worst: null }
  let step = 0, sub = []
  const hist = [[], [], [], []], raw = [[], [], [], []]
  globalThis.__bug281raw = (i, h, ahead, t) => { if (i !== undefined) raw[i].push(`raw d${(h.depth - ahead).toFixed(3)} ny${h.normal.y.toFixed(2)}`) }
  globalThis.__bug281 = (i, s, c, F, spring, damp, close, vNew, vOld) => {
    sub.push({ i, s, depth: c.depth, debris: !!c.surfaceVel, n: [c.normal.x, c.normal.y, c.normal.z], F, spring, dampF: damp * close, close, vNew, vOld,
      sv: c.surfaceVel ? Math.hypot(c.surfaceVel.x, c.surfaceVel.y, c.surfaceVel.z) : 0 })
  }
  for (; step < 30 * 60; step++) {
    const settle = step < 4 * 60
    const v = vs.velocity.dot(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion))
    vs.throttle = settle ? 0 : Math.max(0, Math.min(1, (V - v) * 0.5))
    vs.brake = settle ? 0 : Math.max(0, Math.min(1, (v - V) * 0.5))
    sub = []; for (const r of raw) r.length = 0
    stepPhysics(vs, P, DT, flat, ctx)
    readRimStrikes(engine, chassis, vs.rimForce, DT, vs.rimHazard)
    const before = dmg.flat.slice()
    dmg.step(vs, P, DT)
    for (let i = 0; i < 4; i++) {
      out.maxStrutV = Math.max(out.maxStrutV, Math.abs(vs.strutCompVel[i]))
      if (vs.rimForceRoad[i] > out.maxRoad) {
        out.maxRoad = vs.rimForceRoad[i]
        const hot = sub.filter(x => x.i === i).sort((a, b) => b.F - a.F)[0]
        out.worst = { step, t: +(step * DT).toFixed(2), corner: i, rimRoadN: Math.round(vs.rimForceRoad[i]), truckV: +vs.velocity.length().toFixed(2),
          strutV: +vs.strutCompVel[i].toFixed(2), omega: +vs.wheelOmega[i].toFixed(1), contact: hot && {
            depth: +hot.depth.toFixed(3), debris: hot.debris, ny: +hot.n[1].toFixed(2), F: Math.round(hot.F), spring: Math.round(hot.spring),
            damper: Math.round(hot.dampF), closing: +hot.close.toFixed(2), rockSpeed: +hot.sv.toFixed(2), vIn: +hot.vOld.toFixed(2), vOut: +hot.vNew.toFixed(2) },
          trail: TRACE ? sub.filter(x => x.i === i).map(x => `s${x.s} d=${x.depth.toFixed(3)} F=${(x.F / 1000).toFixed(0)}k spr=${(x.spring / 1000).toFixed(0)}k dmp=${(x.dampF / 1000).toFixed(0)}k cl=${x.close.toFixed(1)} rock=${x.sv.toFixed(1)} v ${x.vOld.toFixed(1)}→${x.vNew.toFixed(1)}`) : undefined }
      }
      if (dmg.flat[i] && !before[i]) {
        out.pops.push({ t: +(step * DT).toFixed(2), corner: i, truckV: +vs.velocity.length().toFixed(2), strutV: +vs.strutCompVel[i].toFixed(2) })
        if (TRACE) console.log(`  pop corner ${i} @ step ${step}; last steps (deepest contact per substep; n in the body frame: fwd / left / up):\n` + hist[i].slice(-30).join('\n'))
      }
    }
    // The body frame: forward −Z, left −X, up +Y of the chassis.
    const qi = vs.quaternion.clone().invert()
    for (let i = 0; i < 4; i++) {
      const line = sub.filter(x => x.i === i).map(x => { const n = new THREE.Vector3(...x.n).applyQuaternion(qi)
        return `d${x.depth.toFixed(3)} n(${(-n.z).toFixed(2)},${(-n.x).toFixed(2)},${n.y.toFixed(2)}) F${(x.F / 1000).toFixed(0)}k` }).join(' | ') + ' || ' + [...new Set(raw[i])].join(' ')
      hist[i].push(`   ${step} v${vs.velocity.length().toFixed(2)} sc${vs.strutComp[i].toFixed(3)} sv${vs.strutCompVel[i].toFixed(2)} thr${vs.throttle.toFixed(2)} :: ${line}`)
      if (hist[i].length > 30) hist[i].shift()
    }
    if (vs.position.z < -20) break
  }
  out.endZ = vs.position.z; out.finite = Number.isFinite(vs.position.x + vs.velocity.x)
  engine.dispose()
  globalThis.__bug281 = null
  return out
}

const line = (s, r) => `seed ${s}: pops ${JSON.stringify(r.pops)}  max|strutV| ${r.maxStrutV.toFixed(1)} m/s  max road residual ${(r.maxRoad / 1000).toFixed(0)} kN  end z ${r.endZ.toFixed(1)}${r.finite ? '' : ' NaN!'}`
if (SEEDS) {
  let pops = 0
  for (let s = 1; s <= SEEDS; s++) {
    const r = await run(s, { rocks: ROCKS, v: V })
    pops += r.pops.length
    console.log(line(s, r))
    if (r.worst && r.maxRoad > 40e3) console.log('   worst ' + JSON.stringify(r.worst, null, TRACE ? 1 : 0))
  }
  console.log(`\n${pops} pops over ${SEEDS} heaps at ${V} m/s`)
} else {
  let fail = 0
  const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
  const PINCH = DAMAGE_PARAMS.rimPinchRoadMult * DamageModel.staticWheelLoad(RANGER_PARAMS)
  // The heaps that popped a tire before the fix (40-heap sweep, 2026-11-28): 3/15/36 at 2 m/s, 3/6/11/15/33/36 at 5 m/s.
  for (const [v, seeds] of [[2, [3, 15, 36]], [5, [3, 6, 11, 15, 33, 36]]]) {
    for (const s of seeds) {
      const r = await run(s, { v })
      console.log('    ' + line(s, r))
      ok(r.finite && !r.pops.length && r.maxRoad < PINCH, `heap ${s} at ${v} m/s: no pop, soft-path rim load ${(r.maxRoad / 1000).toFixed(0)} kN < ${(PINCH / 1000).toFixed(0)} kN pinch`)
    }
  }
  // The other side: ramming the same kind of heap at 10 m/s still pops a tire. Heap 3, not 11, since the pinch moved 24 → 36
  // (DEC-847, draft): heap 11 puts 96 kN on the rim, under the new 120.
  const ram = await run(3, { v: 10 })
  console.log('    ' + line(3, ram))
  ok(ram.pops.length > 0, 'heap 3 rammed at 10 m/s still pops a tire — the strike path is live, not switched off')
  console.log(fail ? '\nFAIL — BUG-281: a crawl into rubble pops a tire again' : '\nPASS — crawling into boss rubble pops nothing; ramming it still can')
  process.exit(fail)
}
