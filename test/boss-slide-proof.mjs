// test/boss-slide-proof.mjs — FEAT-326 slice 1 rainy-day proof (NOT a gate): the boss slide's step cost.
//
// One real world (test/lib/rockslide-hit.mjs hitWorld), the real DebrisSystem and src/boss-slide.js BossSlide: the
// 150-rock slide built 40 m ahead of the parked truck on a straight road, settled; then one charge thrown at the
// face's middle, then three more down the road's center line, then the truck driven through at 20 km/h.
// Each step runs what main.js runs: debris.beforeStep → stepPhysics → debris.update, plus boss.update per step.
// Reported per state (ms/step, p50 / p99): total step, and "slide" = engine step (b3World_GetProfile) + debris JS.
// The truck's own share is the no-rock base (node's ground query is uncached, so the base is not the game's).
//
// Slice 2 (DEC-496), the BLOCK checks, first: on `--sites` road sites picked the way a player spawns one (a random run
// near the origin, the truck parked on it, the slide 40 m ahead, bends included) the settled slide is mapped from above
// (a ray per 0.2 × 0.3 m cell against rocks and static solids). A cell is an obstacle where the pile stands ≥ H_BLOCK
// above the deck / ground, or where the ground's own grade is ≥ GRADE_BLOCK (a hillside face or a drop). The WIDEST
// CORRIDOR is the widest truck that has a path from the asphalt PRE_M short of the heap to anywhere past its far side
// between obstacles (twice the largest clearance a path keeps), over a band ±BAND_M across the center line; a truck is TRACK_W wide at its tires'
// outer faces. Then the truck is really driven at the slide along lines across the road (center, lanes, shoulders) at
// 12 km/h: "through" = past the slide's far end. Then: a blast beside a shoulder rock leaves it where it was, and the
// throw delay (BOSS.cooldownS) refuses a second charge until it has run out.
//
// Run: node test/boss-slide-proof.mjs [--sites=4] [--drives=1] [--reps=3] [--seed=1828043085]   (0 skips a part)
//   narrow a --boss run: --site=4 drives only that site (0-based, as printed); --ram=3.5,-3.5 drives only those lines, at RAM_KMH;
//   --variants=K drives each line on K heaps (build seeds si+1, +7919, …: the heap is chaotic, one heap is one sample);
//   --opt=depthM:3,rocks:200 sets BOSS numbers for the site drives only (after the boss world is planned on the defaults);
//   TRACE=1 prints each drive every 0.25 s (s past the near face, speed, body over its rest height, pitch, tire–rock contacts)

import { registerHooks } from 'node:module'
import fs from 'node:fs'
registerHooks({
  load (url, ctx, next) {
    const r = next(url, ctx)
    if (url.endsWith('/src/physics-engine.js')) r.source = String(r.source) + '\nexport const __b3 = () => _b3\n'
    return r
  },
})

const THREE = await import('three')
const { hitWorld } = await import('./lib/rockslide-hit.mjs')
const { __b3 } = await import('../src/physics-engine.js')
const { stepPhysics } = await import('../src/physics.js')
const { computeStaticEquilibrium } = await import('../src/suspension.js')
const { runAt } = await import('../src/rockslide.js')
const { BossSlide, BOSS, SITE, ROUTE: BROUTE, buildBossWorld, heapLenM, onWayOut } = await import('../src/boss-slide.js')
const { POI_PARAMS } = await import('../src/poi.js')
const { candidateAt } = await import('../src/rockslide.js')
const { DEFAULT_VEHICLE_MODEL } = await import('../data/vehicle-models.js')
const { GROUP_DEBRIS, GROUP_STATIC } = await import('../src/physics-engine.js')
const { mulberry32 } = await import('../src/seed.js')
const { ackermann } = await import('./lib/physics-replay.mjs')
const { parseWorldSeed } = await import('../src/seed.js')
const { spawnDecision } = await import('./lib/spawn-decision.mjs')
const { validateArea, discArea } = await import('../src/world-validate.js')
const { REGION_MARGIN } = await import('../src/mission.js')
const { REGION_RADIUS_M, REGION_WARM_RADIUS_M } = await import('../src/story.js')

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const ROUTE = arg('boss', null)    // slice 4: one seed's story region, the boss world (implies --sites=0 --reps=0)
const REPS = ROUTE ? 0 : +arg('reps', 3), SEED = ROUTE ? parseWorldSeed(ROUTE) : +arg('seed', 1828043085), SITES = ROUTE ? 0 : +arg('sites', 4), DRIVES = +arg('drives', 1)
const ONLY_SITE = arg('site', null), VARIANTS = +arg('variants', 1), RAM_ONLY = arg('ram', null)?.split(',').map(Number)
const DT = 1 / 60, BED = DEFAULT_VEHICLE_MODEL.bed ?? null
const q = (a, f) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))] }
const st = a => `${q(a, 0.5).toFixed(3)} / ${q(a, 0.99).toFixed(3)}`

const C = ROUTE ? spawnDecision(SEED, (await import('../data/ranger.js')).RANGER_PARAMS) : null
const { w, debris, heightAt } = ROUTE ? await hitWorld(SEED, { center: { x: C.x, z: C.z }, radius: REGION_WARM_RADIUS_M }) : await hitWorld(SEED)
const b3 = __b3(), E = w.engine, P = w.P, vs = w.vs
const boss = new BossSlide({ debris, engine: E, scene: new THREE.Scene(), road: () => w.road, heightAt })
// The wheels see the shoulder rocks the way main.js's queryContacts `extra` hands them in.
const qc = (cx, cy, cz, r, fp, ax) => { const h = w.queryContacts(cx, cy, cz, r, fp, ax); boss.wheelContacts?.(cx, cy, cz, r, h); return h }
await Promise.all([...boss._kinds, 'bossCharge'].map(k => debris.load(k)))

let run = null
const at = s => runAt(run.e.points, run.e.polyCum, s)
const deckY = (x, z) => w.road.sampleRoadTopY(x, z) ?? heightAt(x, z)

// A straight road stretch near the origin (the rigid-body-ceiling harness's pick): < 6° heading change over 90 m.
function straightRun () {
  for (const [, e] of w.road._network) {
    if (!e.points || e.points.length < 2 || !e.polyCum || e.polyCum.at(-1) < 200) continue
    for (let s = 60; s < e.polyCum.at(-1) - 120; s += 10) {
      const a = runAt(e.points, e.polyCum, s), b = runAt(e.points, e.polyCum, s + 80), c = runAt(e.points, e.polyCum, s + 40)
      if (Math.hypot(c.x, c.z) < 1000 && Math.acos(Math.min(1, a.tx * b.tx + a.tz * b.tz)) < 6 * Math.PI / 180) return { e, s }
    }
  }
  throw new Error('no straight road stretch')
}

function park (s, c = 0, dir = 1) {
  const eq = computeStaticEquilibrium(P), q0 = at(s), p = { x: q0.x - q0.tz * c, z: q0.z + q0.tx * c }
  vs.position.set(p.x, (Math.abs(c) <= 5 ? deckY(p.x, p.z) : heightAt(p.x, p.z)) + eq.bodyY + 0.05, p.z)   // off the asphalt: the terrain
  vs.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-q0.tx * dir, -q0.tz * dir))
  vs.velocity.set(0, 0, 0); vs.angularVelocity.set(0, 0, 0)
  vs.strutComp = [...eq.strutComp]; vs.strutCompVel = [0, 0, 0, 0]; vs.wheelOmega = [0, 0, 0, 0]
  vs.steerAngle = 0; vs.wheelSteerAngles = ackermann(0, P); vs.throttle = 0; vs.brake = 0; vs.handbrake = true   // brake at rest is reverse on the auto box
}
const fwd = new THREE.Vector3()
let sNear = 0
// Pure pursuit along the run (`dir` its travel sense), `c` m to the left of its center line.
function pursue (v, c = 0, dir = 1) {
  let best = Infinity, sb = sNear
  for (let ds = -6; ds <= 6; ds++) { const p = at(sNear + ds), d = Math.hypot(p.x - vs.position.x, p.z - vs.position.z); if (d < best) { best = d; sb = sNear + ds } }
  sNear = sb
  const look = Math.max(8, 0.9 * v), q0 = at(sNear + dir * look), fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const tg = { x: q0.x - q0.tz * c, z: q0.z + q0.tx * c }
  const al = Math.atan2(tg.x - vs.position.x, tg.z - vs.position.z) - Math.atan2(fw.x, fw.z), a = Math.atan2(Math.sin(al), Math.cos(al))
  const want = Math.max(-P.maxSteerAngle, Math.min(P.maxSteerAngle, Math.atan2(2 * P.wheelbase * Math.sin(a), look)))
  vs.steerAngle += Math.max(-4.8 * DT, Math.min(4.8 * DT, want - vs.steerAngle)); vs.wheelSteerAngles = ackermann(vs.steerAngle, P)
  const vf = vs.velocity.dot(fw)
  vs.throttle = Math.max(0, Math.min(1, (v - vf) * 0.5)); vs.brake = Math.max(0, Math.min(1, (vf - v) * 0.5))
}
function step () {
  const t0 = performance.now()
  debris.beforeStep(w.chassis, BED)
  const t1 = performance.now()
  stepPhysics(vs, P, DT, qc, w.ctx)
  const t2 = performance.now()
  debris.update(1); boss.update(DT)
  const t3 = performance.now()
  return { total: t3 - t0, slide: b3.b3World_GetProfile(E._world).step + (t1 - t0) + (t3 - t2) }
}
function rec (n, fn) { const r = { total: [], slide: [] }; for (let k = 0; k < n; k++) { fn?.(k); const s = step(); r.total.push(s.total); r.slide.push(s.slide) } return r }
const asleep = () => { let n = 0; for (const h of boss.rocks.keys()) if (!E.isAwake(h)) n++; return n / boss.rocks.size }
// A lob that lands on `t` in T s from the truck's throw point (main.js _throwRoll: 1.6 m up, 1.6 m out).
function throwAt (t, T = 0.9) {
  const fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const p = { x: vs.position.x + fw.x * 1.6, y: vs.position.y + 1.6, z: vs.position.z + fw.z * 1.6 }
  return boss.throwCharge(p, { x: (t.x - p.x) / T, y: (t.y - p.y) / T + 9.81 * T / 2, z: (t.z - p.z) / T })
}

// ── Slice 2 block checks (DEC-496) ─────────────────────────────────────────────────────────────────────────────────
const H_BLOCK = 0.35                                  // m of pile over the ground the truck rolls over (its wheel radius is 0.37)
const GRADE_BLOCK = Math.tan(45 * Math.PI / 180)      // ground steeper than 45° is a face or a drop (the truck drove past along 30°)
const TRACK_W = P.trackRear + P.wheelWidth            // m, the truck across its tires' outer faces (1.68)
const BAND_M = 24, CELL_C = 0.2, CELL_S = 0.3, CLEAR_CAP = 4
const PRE_M = 15                                      // the map starts this far short of the heap: a way round must leave the road there
const LINES = [0, 3.5, -3.5, 6.5, -6.5, 9, -9, 14, -14]       // m left of the center line: the lanes, the shoulders, past them
const RAMS = [0, 3.5, -3.5]                           // the same lanes rammed at RAM_KMH (the owner's 40 m run-up)
const DRIVE_KMH = 12, RAM_KMH = 30
let fails = 0
const _pp = new THREE.Vector3(), _qq = new THREE.Quaternion()
const check = (ok, msg) => { if (!ok) fails++; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${msg}`) }

/** The settled slide from above: obstacle cells, the pile's crest per column across the deck, the widest corridor. */
function mapSlide (sl) {
  const n = Math.ceil((sl.len + PRE_M + 4) / CELL_S), m = Math.round(2 * BAND_M / CELL_C) + 1
  const ob = new Uint8Array(n * m), crest = new Float64Array(m), down = { x: 0, y: -1, z: 0 }
  for (let i = 0; i < n; i++) {
    const q = at(sl.s0 + sl.dir * (i * CELL_S - PRE_M))
    for (let j = 0; j < m; j++) {
      // The ground: the road's top on the asphalt, the terrain off it (sampleRoadTopY extends the deck's plane far past
      // its edge, so it is no ground there). The asphalt is never a grade obstacle.
      const c = -BAND_M + j * CELL_C, x = q.x - q.tz * c, z = q.z + q.tx * c, onDeck = Math.abs(c) <= 5
      const g = onDeck ? deckY(x, z) : heightAt(x, z)
      const grade = onDeck ? 0 : Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5))
      const hit = E.castRay({ x, y: g + 12, z }, down, 24, { collidesWith: GROUP_DEBRIS | GROUP_STATIC })
      const h = hit ? hit.point.y - g : 0
      crest[j] = Math.max(crest[j], h)
      // The band's two edge columns are walls: the claim is "no way round within ±BAND_M"; past that (8 rocks reach
      // ~24 m) the ground decides, and flat ground lets a truck round anything.
      ob[i * m + j] = h >= H_BLOCK || grade >= GRADE_BLOCK || j === 0 || j === m - 1 ? 1 : 0
    }
  }
  // Clearance of every open cell: the distance to the nearest obstacle (center to center, less half a cell), capped.
  const cl = new Float64Array(n * m), wi = Math.ceil(CLEAR_CAP / CELL_S), wj = Math.ceil(CLEAR_CAP / CELL_C)
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    if (ob[i * m + j]) continue
    let d2 = CLEAR_CAP * CLEAR_CAP
    for (let a = Math.max(0, i - wi); a <= Math.min(n - 1, i + wi); a++) for (let b = Math.max(0, j - wj); b <= Math.min(m - 1, j + wj); b++) {
      if (!ob[a * m + b]) continue
      const e2 = ((a - i) * CELL_S) ** 2 + ((b - j) * CELL_C) ** 2
      if (e2 < d2) d2 = e2
    }
    cl[i * m + j] = Math.max(0, Math.sqrt(d2) - CELL_C / 2)
  }
  // Widest corridor = the bottleneck of the best path from the near row to the far row: add cells widest first
  // (union-find, 8-neighbors) until the two rows join; the clearance then is the path's narrowest point.
  const N = n * m, par = Int32Array.from({ length: N + 2 }, (_, k) => k), NEAR = N, FAR = N + 1
  const find = k => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k] } return k }
  const join = (a, b) => { par[find(a)] = find(b) }
  const order = [...Array(N).keys()].filter(k => !ob[k]).sort((a, b) => cl[b] - cl[a])
  const on = new Uint8Array(N)
  let widest = 0
  for (const k of order) {
    on[k] = 1
    const i = (k / m) | 0, j = k % m
    if (i === 0 && Math.abs(-BAND_M + j * CELL_C) < 5) join(k, NEAR)   // the truck arrives on the asphalt
    if (i === n - 1) join(k, FAR)
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const ii = i + a, jj = j + b
      if (ii >= 0 && ii < n && jj >= 0 && jj < m && on[ii * m + jj]) join(k, ii * m + jj)
    }
    if (find(NEAR) === find(FAR)) { widest = 2 * cl[k]; break }
  }
  // A 1 m × 1 m picture (# obstacle somewhere in the square, . open), near side at the top, printed when a corridor is found.
  const pic = []
  for (let i = 0; i < n; i += Math.round(1 / CELL_S)) {
    let row = ''
    for (let j = 0; j < m; j += Math.round(1 / CELL_C)) {
      let o = 0
      for (let a = i; a < Math.min(n, i + Math.round(1 / CELL_S)); a++) for (let b = j; b < Math.min(m, j + Math.round(1 / CELL_C)); b++) o |= ob[a * m + b]
      row += o ? '#' : '.'
    }
    pic.push(row)
  }
  const deck = [...crest].filter((_, j) => Math.abs(-BAND_M + j * CELL_C) < 5)
  return { widest, pic, deckBlocked: deck.filter(h => h >= H_BLOCK).length / deck.length, deckMinCrest: Math.min(...deck) }
}

/** Step until every rock sleeps (≤ 12 s): { s, ms } the settle time and the slide's median ms/step meanwhile (engine + debris JS). */
function settle () {
  const ms = []; let k = 0
  for (; k < 12 * 60; k++) { ms.push(step().slide); if (k % 30 === 29 && asleep() === 1) break }
  return { s: (k + 1) / 60, ms: q(ms, 0.5), p99: q(ms, 0.99) }
}

/** Park BOSS.aheadM short of the site's near face (`s0`, travel sense `dir` on run `e`), build the slide, settle it. */
function buildAt (site, seed) {
  run = site; boss.clear(); park(site.s0 - site.dir * BOSS.aheadM, 0, site.dir); for (let k = 0; k < 30; k++) step()
  const sl = boss.buildOn(site.e, site.s0, site.dir, seed)
  if (!sl) return null
  const st = settle()
  return { ...sl, settleS: st.s, settleMs: st.ms, settleP99: st.p99 }
}

/** Drive at the slide from 25 m short along line `c` at `kmh` for 14 s: m past its far end (> 0 = through). */
const TR = process.env.TRACE ? { n: 0, down: 0, downD: 0, bodyY: computeStaticEquilibrium(P).bodyY } : null
if (TR) { const cs = E.contactSphere.bind(E); E.contactSphere = (c, r, o) => { const hs = cs(c, r, o); if (o?.skipWeldedTo !== undefined) for (const h of hs) { TR.n++; if (h.normal.y < -0.1) { TR.down++; TR.downD = Math.max(TR.downD, h.depth) } } return hs } }
function driveLine (sl, c, kmh = DRIVE_KMH) {
  park(sl.s0 - sl.dir * 25, c, sl.dir); sNear = sl.s0 - sl.dir * 25
  for (let i = 0; i < 20; i++) step()
  const v = kmh / 3.6
  vs.handbrake = false
  vs.velocity.copy(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion).multiplyScalar(v)); vs.wheelOmega = [0, 1, 2, 3].map(() => v / P.wheelRadius)
  for (let i = 0; i < 14 * 60; i++) {
    pursue(v, c, sl.dir); if (TR) TR.n = TR.down = TR.downD = 0
    step()
    if (TR && i % 15 === 14) { const fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion), e = new THREE.Euler().setFromQuaternion(vs.quaternion, 'YXZ')
      console.log(`      t ${((i + 1) / 60).toFixed(2)} s ${((sNear - sl.s0) * sl.dir).toFixed(1)} v ${(vs.velocity.dot(fw) * 3.6).toFixed(1)} km/h lift ${(vs.position.y - deckY(vs.position.x, vs.position.z) - TR.bodyY).toFixed(2)} m pitch ${(e.x * 180 / Math.PI).toFixed(1)}° thr ${vs.throttle.toFixed(2)} rock contacts ${TR.n} (face down ${TR.down}, deepest ${TR.downD.toFixed(3)} m)`) }
  }
  return (sNear - (sl.s0 + sl.dir * sl.len)) * sl.dir
}

/** Build, map and drive at one site ({ e, s0, dir, mid }): the corridor check, then every line at 12 and 30 km/h. */
function blockSite (site, si) {
  w.stream(site.mid.x, site.mid.z)
  const sl = buildAt(site, si + 1)
  if (!sl) { console.log(`  site ${si}: not on its run, skipped`); return false }
  const a = at(sl.s0), b = at(sl.s0 + sl.len), bend = Math.acos(Math.min(1, a.tx * b.tx + a.tz * b.tz)) * 180 / Math.PI
  const mp = mapSlide(sl)
  const sh = boss.shoulders?.map(r => `${r.c.toFixed(1)}`).join(' ') ?? 'none'
  console.log(`  site ${si} (${site.mid.x.toFixed(0)}, ${site.mid.z.toFixed(0)}), bend ${bend.toFixed(0)}° over the heap: rocks ${sl.n}, heap ${sl.len.toFixed(1)} m, settle ${sl.settleS.toFixed(1)} s, slide ${sl.settleMs.toFixed(2)} ms/step (p99 ${sl.settleP99.toFixed(2)}) | deck columns blocked ${(100 * mp.deckBlocked).toFixed(0)} %, lowest crest across the deck ${mp.deckMinCrest.toFixed(2)} m | widest corridor ${mp.widest >= 2 * CLEAR_CAP - 0.3 ? `≥ ${(2 * CLEAR_CAP).toFixed(0)}` : mp.widest.toFixed(2)} m | shoulder rocks at c = ${sh}`)
  check(mp.widest < TRACK_W, `site ${si}: no corridor as wide as the truck (${mp.widest.toFixed(2)} < ${TRACK_W.toFixed(2)} m)`)
  if (mp.widest >= TRACK_W) console.log(`    map, c = −${BAND_M} … +${BAND_M} m left to right (1 m squares), ${PRE_M} m short of the heap at the top:\n      ` + mp.pic.join('\n      '))
  for (const [kmh, lines] of !DRIVES ? [] : RAM_ONLY ? [[RAM_KMH, RAM_ONLY]] : [[DRIVE_KMH, LINES], [RAM_KMH, RAMS]]) {
    const through = []
    for (const c of lines) for (let j = 0; j < VARIANTS; j++) {
      const past = driveLine(buildAt(site, si + 1 + 7919 * j), c, kmh)
      through.push(`${c}${VARIANTS > 1 ? `#${j}` : ''}: ${past > 0 ? 'THROUGH' : 'held'} (${past.toFixed(1)} m)`)
      if (past > 0 && kmh !== RAM_KMH) fails++   // DEC-523: "its ok if ramming works", so the ram drives are report-only
    }
    console.log(`    drives at ${kmh} km/h, line c → m past the far end: ${through.join(' · ')}`)
  }
  return true
}

if (SITES > 0) {
  // Sites the way a player spawns one: a random run near the origin, any bend, the truck parked on it facing +s.
  const rng = mulberry32(SEED ^ 0x5173), runs = [...w.road._network.values()].filter(e => e.points?.length > 1 && e.polyCum?.at(-1) > 220)
  const sites = []
  for (let t = 0; t < 400 && sites.length < SITES; t++) {
    const e = runs[(rng() * runs.length) | 0], s = 30 + rng() * (e.polyCum.at(-1) - 180), mid = runAt(e.points, e.polyCum, s + 45)
    if (Math.hypot(mid.x, mid.z) > 1200 || e.tunnelSpans?.length || e.bridgeSpans?.length) continue
    if (sites.some(o => Math.hypot(o.mid.x - mid.x, o.mid.z - mid.z) < 300)) continue
    sites.push({ e, s0: s + BOSS.aheadM, dir: 1, mid })
  }
  console.log(`BLOCK (DEC-496): ${sites.length} sites, seed ${SEED}; obstacle = pile ≥ ${H_BLOCK} m or ground ≥ 45°; truck ${TRACK_W.toFixed(2)} m wide`)
  let shoulderDone = false
  for (const [si, site] of sites.entries()) {
    if (!blockSite(site, si)) continue
    if (!shoulderDone && boss.shoulders?.length) {
      // A charge against a shoulder rock's road face: the rock is a static body, so it stays put; the pile beside it moves.
      shoulderDone = true
      const r = boss.shoulders[0], p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), p1 = new THREE.Vector3(), q1 = new THREE.Quaternion()
      E.getTransform(boss.shoulderBody, p0, q0)
      const pose0 = [...boss.rocks.keys()].map(h => { debris.pose(h, _pp, _qq); return _pp.clone() })
      const f = -Math.sign(r.c) * (r.hx + 0.3)   // toward the center line, just off the rock's road face
      boss.detonate({ x: r.x + r.nx * f, y: r.y + 0.3, z: r.z + r.nz * f })
      for (let i = 0; i < 120; i++) step()
      E.getTransform(boss.shoulderBody, p1, q1)
      const moved = [...boss.rocks.keys()].filter((h, k) => pose0[k] && (debris.pose(h, _pp, _qq), _pp.distanceTo(pose0[k]) > 0.1)).length
      check(p0.distanceTo(p1) === 0 && q0.equals(q1) && r.mesh.position.equals(r.p0), `a blast at a shoulder rock's road face leaves it where it was (pile rocks moved > 0.1 m: ${moved})`)
    }
  }
  // The throw delay.
  if (BOSS.cooldownS !== undefined) {
    if (!boss.rocks.size) buildAt(sites[0], 1)
    const p = { x: vs.position.x, y: vs.position.y + 1.6, z: vs.position.z }, v = { x: 0, y: 6, z: 0 }
    const r1 = boss.throwCharge(p, v), r2 = boss.throwCharge(p, v)
    boss.update(BOSS.cooldownS - 0.05); const r3 = boss.throwCharge(p, v)
    boss.update(0.1); const r4 = boss.throwCharge(p, v)
    check(r1 && !r2 && !r3 && r4, `throw delay ${BOSS.cooldownS} s: throw ${r1}, at once ${r2}, at ${BOSS.cooldownS - 0.05} s ${r3}, at ${BOSS.cooldownS + 0.05} s ${r4}`)
  } else check(false, 'no throw delay (BOSS.cooldownS)')
  boss.clear(); for (let i = 0; i < 10; i++) step()
}

if (ROUTE) {
  // Slice 4, the boss world: the story region as story mode builds it (validateArea → the main piece, the POIs with it),
  // then buildBossWorld (src/boss-slide.js — the trim, the open exit, the camp leg, the boss road and its five sites),
  // each site checked on the built ground, its numbers, and every site driven.
  const t0 = Date.now()
  const rep = validateArea(w.road, C, discArea(REGION_RADIUS_M, REGION_MARGIN), w.P)
  w.pois.build(C, REGION_RADIUS_M, rep.mainNodes)
  const isWet = (x, z) => { const h = w.water.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || w.water.isRoadNoGo(x, z) }
  const rawH = (x, z) => w.terr.rawHeightWorld(x, z)
  if (arg('vias', null) === '0') BROUTE.vias = false   // the first slice-4 build, for a before/after
  const pre0 = process.env.XROW && new Map([...w.road._network].map(([k, e]) => [k, e.points]))
  if (process.env.DIAG) {   // slice 9: why a story road does not route — every addStoryRun call, every piece that finds no corridor or no profile
    const R0 = w.road, ec = R0._edgeCenterline.bind(R0), gp = R0._v2GradePts.bind(R0), asr = R0.addStoryRun.bind(R0)
    let cur = null
    R0._edgeCenterline = (a, b, d, m) => { const t = performance.now(), c = ec(a, b, d, m); cur = { a, b, m, ms: performance.now() - t }; if (!c || !(c.length > 1e-6)) console.log(`    DIAG no corridor ${JSON.stringify(a)}→${JSON.stringify(b)} rung ${m ?? 0} ${cur.ms.toFixed(0)} ms`); return c }
    R0._v2GradePts = (P, A, o) => { const i0 = R0._v2Infeasible || 0, r = gp(P, A, o); if ((R0._v2Infeasible || 0) > i0) console.log(`    DIAG infeasible profile rung ${cur?.m ?? 0}, piece ${A.at(-1).toFixed(0)} m, yA ${o?.yA?.toFixed?.(1)} yB ${o?.yB?.toFixed?.(1)}`); return r }
    R0.addStoryRun = (nodes, o) => { const t = performance.now(), r = asr(nodes, o); console.log(`  DIAG addStoryRun ${nodes.length} nodes (${nodes.filter(n => n.hold).length} stretches): ${r ? 'ok' : 'NULL'} ${(performance.now() - t).toFixed(0)} ms; nodes ${nodes.map(n => `${n.x.toFixed(0)},${n.z.toFixed(0)}${n.hold ? 'S' : ''}`).join(' ')}`); return r }
  }
  if (process.env.XROW) { const c0 = w.pois.list().find(q => q.type === 'expeditionCamp'); console.log(`    camp before: (${c0?.x.toFixed(0)}, ${c0?.z.toFixed(0)}) edge ${c0?.edge} rowS ${c0?.rowS?.toFixed(0)}; campWallRows ${w.pois._campWallRows?.length}`) }
  const bw = buildBossWorld({ road: w.road, pois: w.pois, center: C, R: REGION_RADIUS_M, nodes: rep.mainNodes, rawH, heightAt, isWet })
  w.pois.buildHouses(C, REGION_RADIUS_M, rep.mainNodes)
  if (process.env.XROW && bw?.leg) console.log(`    leg pieces m ${bw.leg.entries.map(e => e.polyCum.at(-1).toFixed(0)).join(' ')}; edgeParData last ${!!w.road.edgeParData(bw.leg.entries.at(-1).cellA, bw.leg.entries.at(-1).cellB)}`)
  console.log(`BOSS seed ${ROUTE}: spawn (${C.x.toFixed(0)}, ${C.z.toFixed(0)}), region built ${((Date.now() - t0) / 1000 - bw.ms / 1000).toFixed(0)} s, boss world ${bw.ms.toFixed(0)} ms`)
  if (!bw?.boss) { console.log(`RESULT ${JSON.stringify({ seed: ROUTE, ms: bw && Math.round(bw.ms), fail: !bw ? 'no plan' : !bw.leg ? 'leg did not route' : 'boss road did not route',
    sites: bw?.plan.sites.filter(Boolean).length, scores: bw?.plan.scores, legKm: bw?.leg && +(bw.leg.path.polyCum.at(-1) / 1000).toFixed(2) })}`); process.exit(1) }
  // Slice 12: the cut-off party's pad stands beside the boss road's end, off the deck, and its colliders are the registry's boxes.
  { const q = bw.party, end = bw.boss?.path.points.at(-1)
    console.log(q ? `PARTY pad ${q.id}: ${Math.hypot(q.modelX - end.x, q.modelZ - end.z).toFixed(0)} m from the road's end, cut ${q.cut.toFixed(2)} m, ${q.collision.boxes.length} solid boxes`
      : 'PARTY pad: none fits within 300 m of the end (the orange disc stands)')
    if (q && (q.type !== 'cutOffParty' || !w.pois.list().includes(q) || q.collision.boxes.length !== 3)) { console.log('FAIL party pad record'); process.exit(1) } }
  const { plan, leg, boss, holds } = bw, camp = w.pois.list().find(q => q.type === 'expeditionCamp')
  if (arg('clock', null)) {
    // Slice 6 (--clock=1, DEC-511): the boss's clock on this seed's road, then the take / fail / guard / shelf / bed rules,
    // each the pure function main.js calls (main.js adds only the fade, the teleport and the DOM).
    const { bossClock, slideAllowS, takeSkipH, failSkipH, BypassGuard, failRun, CLOCK, sparedOnWay } = await import('../src/boss-slide.js')
    const { DaySystem, DAY_PARAMS } = await import('../src/day.js')
    const { startShelves, shelf } = await import('../src/shop-stock.js')
    const { SOLD } = await import('../data/shop-stock.js')
    const hm = h => { const m = ((Math.round(h * 60) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
    const ck = bossClock(w.road, boss)
    check(!!ck && ck.parS > 0 && ck.allowS.length === 5, `clock: par ${ck?.parS.toFixed(0)} s over ${ck?.km.toFixed(2)} km, allowances ${ck?.allowS.map(a => a.toFixed(1)).join(' ')} s`)
    const gameH = s => s * 24 / DAY_PARAMS.dayLengthSec
    check(ck.endH === 21.3 && Math.abs(ck.startH + gameH(ck.totalS) - ck.endH) < 1e-9 && ck.startH > 0, `DEC-527: start ${hm(ck.startH)} = 21:18 − par − the five allowances`)
    console.log(`  start ${hm(ck.startH)} · ends ${hm(ck.endH)} · length ${gameH(ck.totalS).toFixed(2)} game h (par ${gameH(ck.parS).toFixed(2)} h + slides ${gameH(ck.totalS - ck.parS).toFixed(2)} h)`)
    console.log(`  allowance at 10 / 15 / 20 m/s: ${[10, 15, 20].map(v => slideAllowS(v).toFixed(1)).join(' / ')} s`)
    const S = ck.startH
    check(Math.abs(takeSkipH(S - 2, S) - 2) < 1e-9 && takeSkipH(S + 0.25, S) === null && Math.abs(takeSkipH(1, S) - (S - 1)) < 1e-9,
      `take: 2 h early skips 2 h; 15 min late refused; at 01:00 skips to ${hm(S)}`)
    // A fail at 21:18: the day clock to 22:00 of the same day, the run open again, every site unbuilt; the take reissues 18.
    const day = new DaySystem({ setTimeOfDay () {} }); day.start(3, ck.endH)
    const e0 = day.energyH(); day.advanceMinutes(failSkipH(day.hour()) * 60)
    const run = { taken: true, deadlineH: 1, sites: [1, 2, 3, 4, 5].map(() => ({ built: true })) }; failRun(run)
    check(Math.abs(day.hour() - CLOCK.failH) < 1e-9 && day.day() === 3 && !run.taken && run.sites.every(st => !st.built) && BOSS.charges === 18,
      `21:18 fail: clock ${hm(day.hour())} day ${day.day()}, energy ${e0.toFixed(1)} → ${day.energyH().toFixed(1)} h, run ${run.taken ? 'TAKEN' : 'open'}, sites unbuilt ${run.sites.filter(st => !st.built).length}/5, next take ${BOSS.charges} charges`)
    // The bed (mom's sleep path, vibe 0.5): from 22:00, 8 h → 06:00 the next day, before the start hour.
    day.sleep(8, 0.5)
    check(Math.abs(day.hour() - 6) < 1e-9 && day.day() === 4 && day.energyH() === DAY_PARAMS.fullEnergyH && takeSkipH(day.hour(), S) !== null,
      `bed: 8 h → ${hm(day.hour())} day ${day.day()}, energy ${day.energyH().toFixed(1)} h, the take ${takeSkipH(day.hour(), S) !== null ? 'open' : 'REFUSED'}`)
    // The bypass guard: 30 m off the center line (the edge + 25 m) for 5 s calls it off; back on resets; no teleport meanwhile.
    const bp = boss.path, mid = Math.floor(bp.points.length / 2), a = bp.points[mid], b2 = bp.points[mid + 1], l = Math.hypot(b2.x - a.x, b2.z - a.z)
    const off = d => ({ x: a.x - (b2.z - a.z) / l * d, z: a.z + (b2.x - a.x) / l * d })
    const g = new BypassGuard(), far = off(45), near = off(20)
    let r = 0; for (let k = 0; k < 45; k++) r = g.step(0.1, BypassGuard.off(bw, far.x, far.z))
    const warn = r; g.step(0.1, BypassGuard.off(bw, near.x, near.z)); const reset = g.offS
    for (let k = 0; k < 51; k++) r = g.step(0.1, BypassGuard.off(bw, far.x, far.z))
    check(warn > 0 && reset === 0 && r === -1 && !BypassGuard.off(bw, near.x, near.z) && sparedOnWay(bw, true, far.x, far.z, true) && !sparedOnWay(bw, true, far.x, far.z),
      `bypass guard: 45 m off for 4.5 s warns (${warn.toFixed(1)} s left), 20 m off resets, 5 s at 45 m calls it off; 45 m off spared while live (no teleport), not after`)
    // The camp's shelf: its always rows on 50 rolls (50 run seeds, a random hour each).
    const camps = Object.keys(SOLD.expeditionCamp).filter(id => SOLD.expeditionCamp[id] === 'staple'), rng = mulberry32(SEED ^ 0x5e1f)
    let miss = 0, rot = 0
    for (let k = 0; k < 50; k++) { startShelves((rng() * 2 ** 32) >>> 0); const sh = shelf('camp', 24 + rng() * 200, 'expeditionCamp'); const ids = sh.filter(Boolean).map(e => e.id); rot += sh.filter(e => e && e.expiresAt !== Infinity).length; if (!camps.every(id => ids.includes(id))) miss++ }
    check(miss === 0, `camp shelf: staples on ${50 - miss}/50 rolls; upgrades out ${(rot / 50).toFixed(2)} on average`)
    console.log(`RESULT ${JSON.stringify({ seed: ROUTE, parS: +ck.parS.toFixed(0), km: +ck.km.toFixed(2), allowS: ck.allowS.map(x => +x.toFixed(1)), startH: +ck.startH.toFixed(3), start: hm(ck.startH), lengthH: +gameH(ck.totalS).toFixed(2), fails })}`)
    process.exit(fails ? 1 : 0)
  }
  if (arg('camp', null)) {
    // Slice 5 (--camp=1): the camp is a place (a pad and a PARK spot at the leg's end), the deed gate and the boss road's
    // barrier, then the camp leg's live slides — the real RockslideDirector fed by LegSlides — driven kinematically along
    // the leg at 15 m/s, `--legdrives` times each way, and a drive on a region road (no slide may fire there).
    const { campOffer, sparedOnWay, LegSlides, LEG, legSignSpots, legRuns } = await import('../src/boss-slide.js')
    const { RockslideDirector, SLIDE } = await import('../src/rockslide.js')
    const dC = q => Math.hypot(q.x - C.x, q.z - C.z), legEnd = leg.path.points.at(-1)
    check(!!camp?.park && Math.hypot(camp.x - legEnd.x, camp.z - legEnd.z) < 420, `camp: pad ${camp?.padKind} at ${camp && Math.hypot(camp.x - legEnd.x, camp.z - legEnd.z).toFixed(0)} m from the leg's end, PARK spot ${camp?.park ? 'yes' : 'none'}`)
    // The deed gate (DEC-120) and the barrier (DEC-509): a point on the boss road 30 m past the row.
    const run = { taken: false, done: false }, bp = boss.path
    const pastI = bp.polyCum.findIndex(c => c >= 30 + 20), past = bp.points[pastI]
    const rowUp = () => bw.gate?.length > 0 && bw.gate.every(b => w.pois.barricades().includes(b))
    const back = w.pois.returnPoint(past.x, past.z)
    check(campOffer(2 * 5, run) === 'deeds' && rowUp() && !sparedOnWay(bw, run.taken, past.x, past.z) && Math.hypot(back.x - bp.points[0].x, back.z - bp.points[0].z) < 25,
      `5 deeds: camp ${campOffer(2 * 5, run)}, barrier row ${rowUp() ? 'stands' : 'MISSING'}, past it ${sparedOnWay(bw, run.taken, past.x, past.z) ? 'SPARED' : 'reset'} to ${back && Math.hypot(back.x - bp.points[0].x, back.z - bp.points[0].z).toFixed(0)} m from the camp's node`)
    check(campOffer(2 * 6, run) === 'offer', `6 deeds: camp ${campOffer(2 * 6, run)}`)
    run.taken = true; w.pois.openBossGate(bw.gate)   // main.js _bossTake, less the readout
    let unspared = 0
    for (let i = 0; i < bp.points.length; i += 5) if (!sparedOnWay(bw, run.taken, bp.points[i].x, bp.points[i].z)) unspared++
    check(campOffer(2 * 6, run) === 'taken' && !rowUp() && unspared === 0 && BOSS.charges === 18,
      `taken: camp ${campOffer(2 * 6, run)}, ${BOSS.charges} charges, barrier row ${rowUp() ? 'STANDS' : 'gone'}, boss road points not spared ${unspared}`)
    const signs = legSignSpots(w.road, leg)
    check(signs.length === 2, `ROCK SLIDE signs: ${signs.length} (${signs.map(s => `${s.x.toFixed(0)},${s.z.toFixed(0)}`).join(' / ')})`)
    // The leg's candidate slopes (the director's own test, candidateAt, every SLIDE.stepM, each way at V m/s), ≥ 100 m apart
    // (candidatesNear's spacing): what a drive's arm points have to choose from.
    const V = 15, cand = { out: [], back: [] }
    for (const r of legRuns(leg)) for (let s = 0; s <= r.e.polyCum.at(-1); s += SLIDE.stepM) for (const d of [1, -1]) {
      const k = (d === 1) === r.fwd ? 'out' : 'back', ls = r.legS(s)
      if (cand[k].every(o => Math.abs(o - ls) >= 100) && candidateAt(w.road, heightAt, r.e, s, d, V)) cand[k].push(ls)
    }
    const nOut = cand.out.length, nBack = cand.back.length
    const legs = new LegSlides({ road: w.road, leg, rng: mulberry32(SEED ^ 0x1e6) })
    console.log(`  leg ${(legs.L / 1000).toFixed(2)} km: candidate slopes ≥ 100 m apart, out ${nOut}, back ${nBack} (at ${V} m/s)`)
    const dir = new RockslideDirector({ debris, road: () => w.road, heightAt, rng: mulberry32(SEED ^ 0x51d) })
    await Promise.all(dir._kinds.map(k => debris.load(k)))   // the rocks' hulls load async (a release before that spawns nothing)
    const drive = (pts, cum, from, to, gate) => {   // kinematic: the truck on the center line at V, 10 Hz (node's ground query is slow)
      const sg = Math.sign(to - from), ev0 = dir.events, at = []
      for (let s = from; sg * (to - s) > 0; s += sg * V / 10) {
        const c = runAt(pts, cum, s), t = { x: c.x, y: c.y, z: c.z, vx: sg * c.tx * V, vz: sg * c.tz * V }
        const ev = dir.events
        dir.update(1 / 10, t, true, gate(t))
        if (dir.events > ev) at.push(dir.last.imp)
      }
      return { n: dir.events - ev0, at }
    }
    const N = +arg('legdrives', 3), counts = { out: [], back: [] }
    let inside = 0
    for (const out of [true, false]) {
      for (let k = 0; k < N; k++) {
        legs.drive = null; dir.pick = null; dir.armed = false
        const r = drive(leg.path.points, leg.path.polyCum, out ? 0 : legs.L, out ? legs.L : 0, t => legs.gate(t, dir))
        counts[out ? 'out' : 'back'].push(r.n); inside += r.at.filter(q => dC(q) <= REGION_RADIUS_M).length
      }
    }
    const inRange = a => a.filter(n => n >= LEG.min && n <= LEG.max).length
    console.log(`  slides per drive: out ${counts.out.join(' ')} · back ${counts.back.join(' ')}`)
    check(inRange(counts.out) === N && inRange(counts.back) === N && inside === 0,
      `leg slides: ${inRange(counts.out)}/${N} drives out and ${inRange(counts.back)}/${N} back fire ${LEG.min}–${LEG.max}; inside the region: ${inside}`)
    // A region road: the run nearest the spawn, driven end to end both ways under the same gate — nothing may fire.
    const reg = [...w.road._network.values()].filter(e => !e.story && e.points.length > 1 && e.points.every(q => dC(q) < REGION_RADIUS_M - 300))
      .sort((a, b) => dC(a.points[0]) - dC(b.points[0]))[0]
    let regionFired = 0
    for (const sg of [1, -1]) { legs.drive = null; regionFired += drive(reg.points, reg.polyCum, sg > 0 ? 0 : reg.polyCum.at(-1), sg > 0 ? reg.polyCum.at(-1) : 0, t => legs.gate(t, dir)).n }
    check(regionFired === 0, `a region road (${(reg.polyCum.at(-1) / 1000).toFixed(2)} km near the spawn, both ways): ${regionFired} slides`)
    console.log(`RESULT ${JSON.stringify({ seed: ROUTE, legKm: +(legs.L / 1000).toFixed(2), candOut: nOut, candBack: nBack, out: counts.out, back: counts.back, inside, regionFired, fails })}`)
    process.exit(fails ? 1 : 0)
  }
  if (arg('straight', null)) {
    // Slice 8 (--straight=1, DEC-524 "a super long straightaway"): the longest straight on a road = the longest stretch
    // over which every 50 m window turns less than 2° (radius > ~1430 m held for the whole stretch), headings sampled
    // every 5 m. Per road: the leg and the boss road end to end, against every region run (whole, inside the region).
    // `--mark=x,z` names the straight holding the mark and the piece it lies on. Then the default checks run on.
    const WIN = 50, DEG = 2, STEP = 5
    const { straights } = await import('../src/boss-slide.js')   // slice 9: the build re-routes on the same measure
    const longest = (pts, cum) => straights(pts, cum).reduce((m, r) => Math.max(m, r.s1 - r.s0), 0)
    const LP = leg.path, BP = boss.path
    const reg = [...w.road._network.values()].filter(e => !e.story && e.points.length > 1 && e.polyCum && e.points.every(q => Math.hypot(q.x - C.x, q.z - C.z) <= REGION_RADIUS_M))
    const RL = reg.map(e => longest(e.points, e.polyCum)), lLeg = longest(LP.points, LP.polyCum), lBoss = longest(BP.points, BP.polyCum)
    const regKm = reg.reduce((t, e) => t + e.polyCum.at(-1), 0) / 1000
    const boreMax = rs => Math.max(0, ...rs.flatMap(e => (e.tunnelSpans ?? []).map(t => t.s1 - t.s0)))
    console.log(`  longest bore: region ${boreMax(reg).toFixed(0)} m · leg ${boreMax(leg.entries).toFixed(0)} m · boss road ${boreMax(boss.entries).toFixed(0)} m`)
    console.log(`  straights (every ${WIN} m turning < ${DEG}°): leg ${lLeg.toFixed(0)} m (${(LP.polyCum.at(-1) / 1000).toFixed(2)} km) · boss road ${lBoss.toFixed(0)} m (${(BP.polyCum.at(-1) / 1000).toFixed(2)} km) · ` +
      `region runs ${reg.length} (${regKm.toFixed(1)} km) p50 / p90 / max ${[0.5, 0.9, 1].map(f => q(RL, f).toFixed(0)).join(' / ')} m`)
    for (const [nm, R] of [['leg', leg], ['boss', boss]]) for (const [i, e] of R.entries.entries()) {
      const l = longest(e.points, e.polyCum)
      if (l > q(RL, 1)) console.log(`    ${nm} piece ${i}/${R.entries.length}: ${(e.polyCum.at(-1)).toFixed(0)} m, ${e.storyCut ? 'a site stretch' : 'routed'}, longest straight ${l.toFixed(0)} m, bores ${(e.tunnelSpans ?? []).map(t => (t.s1 - t.s0).toFixed(0)).join(' ') || 'none'} m`)
    }
    if (arg('mark', null)) {
      const [mx, mz] = arg('mark').split(',').map(Number)
      for (const [nm, R] of [['leg', leg], ['boss', boss]]) for (const [i, e] of R.entries.entries()) {
        let bi = 0, bd = Infinity
        e.points.forEach((p, k) => { const d = Math.hypot(p.x - mx, p.z - mz); if (d < bd) { bd = d; bi = k } })
        if (bd > 15) continue
        const s = e.polyCum[bi], r = straights(e.points, e.polyCum).find(x => x.s0 <= s && x.s1 >= s)
        const a = e.points[0], b = e.points.at(-1), anch = (p) => { let m = Infinity; const SP = w.road._params?.roadSiteSpacing ?? 640
          for (let ii = -1; ii <= 1; ii++) for (let jj = -1; jj <= 1; jj++) for (const st of w.road._anchorSites(Math.floor(p.x / SP) + ii, Math.floor(p.z / SP) + jj)) m = Math.min(m, Math.hypot(st.pos0.x - p.x, st.pos0.z - p.z)); return m }
        const flatness = (() => { const g = []; for (let k = 0; k < e.points.length; k += 4) g.push(rawH(e.points[k].x, e.points[k].z)); return Math.max(...g) - Math.min(...g) })()
        console.log(`  mark on the ${nm} road, piece ${i}/${R.entries.length} (${e.storyCut ? 'a site stretch' : 'routed'}, ${e.polyCum.at(-1).toFixed(0)} m, chord ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(0)} m), ` +
          `${bd.toFixed(1)} m off its line at s ${s.toFixed(0)}; the straight there ${r ? `${(r.s1 - r.s0).toFixed(0)} m (s ${r.s0}–${r.s1.toFixed(0)})` : 'none'}; ` +
          `ends ${anch(a).toFixed(0)} / ${anch(b).toFixed(0)} m from a world road site; raw ground relief along it ${flatness.toFixed(1)} m; ` +
          `${e.centerline?.primitives?.length} primitives, bores ${(e.tunnelSpans ?? []).map(t => `${t.s0.toFixed(0)}–${t.s1.toFixed(0)}`).join(' ') || 'none'}, deck ${e.points[0].y.toFixed(0)} → ${e.points.at(-1).y.toFixed(0)} m, ` +
          `max |deck − ground| ${Math.max(...e.points.map(p => Math.abs(p.y - rawH(p.x, p.z)))).toFixed(1)} m; at the mark deck ${e.points[bi].y.toFixed(1)} ground ${rawH(e.points[bi].x, e.points[bi].z).toFixed(1)} m`)
      }
    }
    console.log(`STRAIGHT ${JSON.stringify({ seed: ROUTE, leg: +lLeg.toFixed(0), boss: +lBoss.toFixed(0), regP50: +q(RL, 0.5).toFixed(0), regP90: +q(RL, 0.9).toFixed(0), regMax: +q(RL, 1).toFixed(0), bossPieces: boss.entries.length, legPieces: leg.entries.length, boreReg: +boreMax(reg).toFixed(0), boreLeg: +boreMax(leg.entries).toFixed(0), boreBoss: +boreMax(boss.entries).toFixed(0) })}`)
    check(lBoss <= q(RL, 1) + 100, `the boss road's longest straight ${lBoss.toFixed(0)} m within the region's longest + 100 m (${q(RL, 1).toFixed(0)} m)`)
  }   // then the slice-4/7 checks (road character, exits)
  if (arg('lead', null)) {
    // Slice 8 (--lead=1, DEC-524 "triggered slightly too late when the player was traveling fast"): the camp leg driven out
    // and back at each speed (--speeds), the truck kinematic in the travel-right lane at constant v, 60 Hz, the real
    // RockslideDirector under LegSlides and the real rocks in the engine (they never meet the truck). Per release: the truck's
    // distance short of the impact station when the FIRST rock reaches the deck (|lateral| ≤ 5 m) and when the MEDIAN rock
    // does (of those that reach it in 12 s), and when the first rock reaches the truck's own lane; each is the rock's own
    // distance ahead of the truck along the road at that moment: + = on the road ahead of the truck, − = behind it (late).
    const { LegSlides } = await import('../src/boss-slide.js')
    const { RockslideDirector, runNear } = await import('../src/rockslide.js')   // runNear: the director's own road lookup
    const speeds = arg('speeds', '10,15,20,25').split(',').map(Number), rows = []
    const p3 = new THREE.Vector3(), q4 = new THREE.Quaternion()
    for (const V of speeds) {
      const legs = new LegSlides({ road: w.road, leg, rng: mulberry32(SEED ^ 0x1e6 ^ V) })
      const dir = new RockslideDirector({ debris, road: () => w.road, heightAt, rng: mulberry32(SEED ^ 0x51d ^ V) })
      await Promise.all(dir._kinds.map(k => debris.load(k)))
      const pts = leg.path.points, cum = leg.path.polyCum, L = cum.at(-1)
      for (const out of [true, false]) {
        legs.drive = null; dir.clear()
        const sg = out ? 1 : -1, open = []
        let lastStream = { x: 1e9, z: 1e9 }
        for (let s = out ? 0 : L; sg * ((out ? L : 0) - s) > 0; s += sg * V * DT) {
          const c = runAt(pts, cum, s), t = { x: c.x - sg * c.tz * 2.5, y: c.y, z: c.z + sg * c.tx * 2.5, vx: sg * c.tx * V, vz: sg * c.tz * V }
          // The colliders stream round the live slide's face (else ~3 s ahead): the kinematic truck needs none, and the rig's
          // 3 × 3 chunk ring round the truck left a fast truck's face (~90 m ahead) over no ground, its rocks falling through.
          const live = open.find(o => !o.done), fo = live ? live.pk.face.rel : runAt(pts, cum, Math.max(0, Math.min(L, s + sg * 3 * V)))
          if (Math.hypot(fo.x - lastStream.x, fo.z - lastStream.z) > 30) { w.stream(fo.x, fo.z); lastStream = fo }
          const pk = dir.pick, ev = dir.events
          dir.update(DT, t, true, legs.gate(t, dir))
          // ahead0 = the truck's distance to the impact station at the release, on the pick's own run (the director's measure);
          // the truck holds v along the road, so t s later it is ahead0 − v·t from it.
          const on0 = dir.events > ev && pk && runNear(w.road, t)
          if (on0) open.push({ e: w.road._network.get(pk.key), pk, bodies: dir.slides.at(-1).bodies, t0: 0, deck: [], lane: [], ahead0: on0.key === pk.key ? (pk.s - on0.s) * pk.dir : null })
          if (open.some(o => !o.done)) E.step(DT, 8)
          for (const o of open) {
            if (o.done) continue
            o.t0 += DT
            const c2 = runAt(o.e.points, o.e.polyCum, o.pk.s)
            for (const b of o.bodies) {
              const onD = o.deck.some(d => d.b === b), onL = o.lane.some(d => d.b === b)
              if (onD && onL) continue
              E.getTransform(b, p3, q4)
              // m = how far ahead of the truck, along the road, the rock is as it gets there (its own station, not the impact's)
              const lat = (p3.x - c2.x) * -c2.tz + (p3.z - c2.z) * c2.tx, along = (p3.x - c2.x) * c2.tx + (p3.z - c2.z) * c2.tz
              if (Math.abs(along) >= 30 || p3.y > c2.y + 3 || p3.y < c2.y - 2) continue   // near the deck, not falling through it
              const m = o.ahead0 == null ? null : o.ahead0 - V * o.t0 + along * o.pk.dir   // the rock's place ahead of the truck
              if (!onD && Math.abs(lat) <= 5) o.deck.push({ b, m, off: along * o.pk.dir })
              if (!onL && Math.abs(lat - 2.5 * o.pk.dir) <= 1.25) o.lane.push({ b, m })   // the truck's own lane (travel-right)
            }
            if (o.t0 > 12) o.done = true
          }
        }
        for (const o of open) {
          const ms = o.deck.map(d => d.m).filter(m => m != null)
          const ml = o.lane.map(d => d.m).filter(m => m != null)
          rows.push({ V, out, T: o.pk.T, rocks: o.bodies.length, onDeck: o.deck.length, first: ms[0] ?? null, med: ms.length ? q(ms, 0.5) : null, lane: ml[0] ?? null, off: o.deck[0]?.off ?? null })
        }
        dir.clear()
      }
    }
    for (const V of speeds) {
      const r = rows.filter(x => x.V === V), f = r.map(x => x.first).filter(x => x != null), m = r.map(x => x.med).filter(x => x != null)
      const late = r.filter(x => x.first == null || x.first < 0).length, ln = r.map(x => x.lane).filter(x => x != null)
      console.log(`  lead ${V} m/s: ${r.length} slides · first rock on the deck p10/p50/p90 ${[0.1, 0.5, 0.9].map(k => q(f, k)?.toFixed(1)).join(' / ')} m ahead ` +
        `(${(q(f, 0.5) / V).toFixed(2)} s) · median rock ${q(m, 0.5)?.toFixed(1)} m (${(q(m, 0.5) / V).toFixed(2)} s) · first rock behind the truck ${late}/${r.length} · first rock in the truck's lane p50 ${q(ln, 0.5)?.toFixed(1)} m (${(q(ln, 0.5) / V).toFixed(2)} s), never/behind ${r.filter(x => x.lane == null || x.lane < 0).length}`)
    }
    console.log(`RESULT ${JSON.stringify({ seed: ROUTE, lead: speeds.map(V => { const r = rows.filter(x => x.V === V); return { V, n: r.length, T: r.map(x => +x.T.toFixed(2)), first: r.map(x => x.first == null ? null : +x.first.toFixed(1)), med: r.map(x => x.med == null ? null : +x.med.toFixed(1)), lane: r.map(x => x.lane == null ? null : +x.lane.toFixed(1)), off: r.map(x => x.off == null ? null : +x.off.toFixed(1)) } }), fails })}`)
    process.exit(fails ? 1 : 0)
  }
  // Grade (max over 10 m), the deepest cut (raw ground over the deck, center line) and the deepest fill, per run.
  const stats = (e) => {
    const p = e.points, c = e.polyCum
    let g = 0, gAt = 0, cut = 0, fill = 0, j = 0
    for (let i = 0; i < p.length; i++) {
      while (j < p.length - 1 && c[j] - c[i] < 10) j++
      if (c[j] - c[i] >= 10 && Math.abs(p[j].y - p[i].y) / (c[j] - c[i]) > g) { g = Math.abs(p[j].y - p[i].y) / (c[j] - c[i]); gAt = c[i] }
      if (e.tunnelSpans?.some(t => c[i] >= t.s0 - 20 && c[i] <= t.s1 + 20)) continue   // a bore and its portals: not an open cut
      const r = rawH(p[i].x, p[i].z) - p[i].y; cut = Math.max(cut, r); fill = Math.max(fill, -r)
    }
    return { km: c.at(-1) / 1000, grade: 100 * g, gAt, cut, fill, bores: e.tunnelSpans?.length ?? 0 }
  }
  const LP = leg.path ?? leg.entry, BP = boss.path ?? boss.entry, keysOf = r => r.keys ?? [r.key]   // the road end to end (each piece is its own run)
  const L = stats(LP), B = stats(BP)
  // The world's own earthwork, for comparison (2026-11-27): the region's runs under the normal rules, per run.
  const RS = [...w.road._network.values()].filter(e => !e.story && e.points.every(q => Math.hypot(q.x - C.x, q.z - C.z) <= REGION_RADIUS_M)).map(stats)
  const rq = (f, k) => +q(RS.map(f), k).toFixed(1)
  console.log(`  region runs (${RS.length}): open cut p50 / p90 / max ${rq(r => r.cut, 0.5)} / ${rq(r => r.cut, 0.9)} / ${rq(r => r.cut, 1)} m · fill max ${rq(r => r.fill, 1)} m · grade max ${rq(r => r.grade, 1)} %`)
  if (arg('mark', null)) { const [mx, mz] = arg('mark').split(',').map(Number); console.log('  mark', JSON.stringify(w.road.debugSampleAt(mx, mz)))
    for (const d of [-6, -4, -3, -2, 0, 2, 3, 4, 6]) for (const ax of [0, 1]) { const x = mx + (ax ? d : 0), z = mz + (ax ? 0 : d), r = w.road._resolveRoadSurface(x, z); console.log(`    ${ax ? 'dx' : 'dz'} ${d}: top ${w.road.sampleRoadTopY(x, z)?.toFixed(2)} ground ${heightAt(x, z).toFixed(2)} on ${r?.runKey?.slice(0, 24)} arc ${r?.arcS?.toFixed(1)}`) }
    if (arg('xs', null)) { let c = 0; for (const p of LP.centerline.primitives) { if (c + p.length > 640 && c < 820) console.log(`    prim s ${c.toFixed(1)}–${(c + p.length).toFixed(1)} κ ${p.kappa.toFixed(4)} θ0 ${p.theta0.toFixed(3)} θ1 ${p.theta1.toFixed(3)} (${p.x0.toFixed(1)}, ${p.z0.toFixed(1)})`); c += p.length } } }   // a place capture's mark (node test/replay.mjs reads the same)
  // Road character (owner, 2026-11-27: the leg "was very very straight"): heading change per km and bends per km, the
  // center line resampled every 10 m; a bend = a run of same-handed 10 m steps each turning ≥ 1.5° (R ≲ 380 m), ≥ 10° in all.
  const character = (lines) => {
    let km = 0, turn = 0, bends = 0
    for (const P of lines) {
      const S = []; let acc = 0, next = 0
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z)
        for (; next <= acc + l && l > 0; next += 10) { const t = (next - acc) / l; S.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]) }
        acc += l
      }
      km += acc / 1000
      let run = 0, sgn = 0
      for (let k = 2; k < S.length; k++) {
        const h1 = Math.atan2(S[k - 1][1] - S[k - 2][1], S[k - 1][0] - S[k - 2][0]), h2 = Math.atan2(S[k][1] - S[k - 1][1], S[k][0] - S[k - 1][0])
        const d = ((h2 - h1 + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * 180 / Math.PI
        turn += Math.abs(d)
        if (Math.abs(d) >= 1.5 && (Math.sign(d) === sgn || !run)) { run += Math.abs(d); sgn = Math.sign(d) }
        else { if (run >= 10) bends++; run = Math.abs(d) >= 1.5 ? Math.abs(d) : 0; sgn = Math.sign(d) }
      }
      if (run >= 10) bends++
    }
    return { degKm: Math.round(turn / km), bendsKm: +(bends / km).toFixed(2), km: +km.toFixed(1) }
  }
  // Ride defects (owner, 2026-11-27: "sharp dips, camber transitions, bumps"): per 10 m of deck, the change of grade (|Δg|,
  // %/10 m — dips and crests) and of camber (°/10 m); and heading kinks where two primitives meet (> 2°). p99 and max.
  // Measured on the DRIVEN surface, the way the truck meets it: every run's ribbon between its mouths, and every deg-2
  // connector (lead-in, fillet, lead-in) at a node one of the runs ends on, each resampled every 1 m. Heights are the
  // asphalt top (sampleRoadTopY, mesh == physics); camber is the top 3 m either side of the center line. A kink is a
  // heading step > 2° on the drawn line: a join of two center-line primitives, or a node the world left without a
  // connector. Min radius: 10 m over the heading change across 10 m of the line.
  const defects = (keys) => {
    const dg = [], dc = [], rs = [], pct = (a, q) => a.length ? +[...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))].toFixed(2) : 0
    const R = w.road, nodes = R._detectNodeJunctions(), arcs = R._junctionCarveArcs, set = new Set(keys), paths = []
    let kinks = 0, km = 0
    const kinkAt = [], joins = []
    for (const k of keys) {
      const e = R._network.get(k), L = e.polyCum.at(-1)
      let m0 = 0, m1 = 0
      for (const r of arcs.get(k) ?? []) { const m = r.mouth ?? r.cutback ?? 0; if (r.arc < 1e-6) m0 = m; else m1 = m }
      const P = []
      for (let s = m0; s <= L - m1; s += 1) P.push(R.runPointAt(k, s))
      P.tag = k; paths.push(P); km += L / 1000
      const pm = e.centerline?.primitives ?? []
      let ps = 0
      for (let i = 1; i < pm.length; i++) { ps += pm[i - 1].length; const d = Math.abs(((pm[i].theta0 - pm[i - 1].theta1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (d > 2 * Math.PI / 180 && ps > m0 && ps < L - m1) { kinks++; kinkAt.push(`${k.slice(0, 20)} s ${ps.toFixed(0)} m: ${(d * 180 / Math.PI).toFixed(1)}°`) } }
    }
    for (const nd of nodes.values()) {
      if (!nd.legs.some(a => set.has(a.runKey))) continue
      if (nd.legs.length === 2 && !nd.deg2) {
        const [A, B] = nd.legs, kink = Math.PI - Math.acos(Math.max(-1, Math.min(1, A.dir.x * B.dir.x + A.dir.z * B.dir.z)))
        if (kink > 2 * Math.PI / 180) { kinks++; kinkAt.push(`bare node (${nd.pos.x.toFixed(0)}, ${nd.pos.z.toFixed(0)}): ${(kink * 180 / Math.PI).toFixed(1)}°`) }
      }
      if (!nd.deg2) continue
      if (nd.legs.length === 2) { const [A, B] = nd.legs; joins.push((Math.PI - Math.acos(Math.max(-1, Math.min(1, A.dir.x * B.dir.x + A.dir.z * B.dir.z)))) * 180 / Math.PI) }   // slice 9: the heading change a connector takes
      const C = nd.deg2.points, P = []
      for (let i = 1; i < C.length; i++) { const a = C[i - 1], b = C[i], l = Math.hypot(b.x - a.x, b.z - a.z); for (let t = 0; t < l; t += 1) P.push({ x: a.x + (b.x - a.x) * t / l, z: a.z + (b.z - a.z) * t / l }) }
      P.tag = `connector (${nd.pos.x.toFixed(0)}, ${nd.pos.z.toFixed(0)})`; paths.push(P)
    }
    const worst = { g: [0], c: [0] }
    for (const P of paths) {
      const h = (i) => Math.atan2(P[i + 1].z - P[i - 1].z, P[i + 1].x - P[i - 1].x)
      for (let i = 1; i + 11 < P.length; i += 2) { const d = Math.abs(((h(i + 10) - h(i) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); rs.push(d > 1e-4 ? 10 / d : 1e4) }
      let g0 = null
      for (let i = 10; i < P.length; i += 10) {
        const y0 = R.sampleRoadTopY(P[i - 10].x, P[i - 10].z), y1 = R.sampleRoadTopY(P[i].x, P[i].z)
        if (y0 == null || y1 == null) { g0 = null; continue }
        const g = (y1 - y0) / Math.hypot(P[i].x - P[i - 10].x, P[i].z - P[i - 10].z)
        if (g0 !== null) { dg.push(100 * Math.abs(g - g0)); if (100 * Math.abs(g - g0) > worst.g[0]) worst.g = [100 * Math.abs(g - g0), P.tag, P[i - 10].x.toFixed(0), P[i - 10].z.toFixed(0)] } g0 = g
      }
      let c0 = null
      for (let i = 1; i + 1 < P.length; i += 10) {
        const l = Math.hypot(P[i + 1].x - P[i - 1].x, P[i + 1].z - P[i - 1].z) || 1, nx = -(P[i + 1].z - P[i - 1].z) / l, nz = (P[i + 1].x - P[i - 1].x) / l
        const yl = R.sampleRoadTopY(P[i].x + 3 * nx, P[i].z + 3 * nz), yr = R.sampleRoadTopY(P[i].x - 3 * nx, P[i].z - 3 * nz)
        if (yl == null || yr == null) { c0 = null; continue }
        const c = Math.atan2(yl - yr, 6) * 180 / Math.PI
        if (c0 !== null) { dc.push(Math.abs(c - c0)); if (Math.abs(c - c0) > worst.c[0]) worst.c = [Math.abs(c - c0), P.tag, P[i].x.toFixed(0), P[i].z.toFixed(0)] } c0 = c
      }
    }
    if (arg('xs', null) && !keys.some(k => !R._network.get(k)?.story)) { for (const s of kinkAt) console.log(`    kink ${s}`); console.log(`    worst Δgrade ${worst.g.map(v => v.toFixed?.(1) ?? v).join(' ')} · worst Δcamber ${worst.c.map(v => v.toFixed?.(1) ?? v).join(' ')}`) }
    return { gradeStepP99: pct(dg, 0.99), gradeStepMax: pct(dg, 1), camberStepP99: pct(dc, 0.99), camberStepMax: pct(dc, 1),
      kinks, kinksKm: +(kinks / km).toFixed(2), joinP90: pct(joins, 0.9), joinMax: pct(joins, 1), joins: joins.length, minR: pct(rs, 0), rP001: pct(rs, 0.001), km: +km.toFixed(1) }
  }
  const inR = q => Math.hypot(q.x - C.x, q.z - C.z) <= REGION_RADIUS_M
  const CH = { region: character([...w.road._network.values()].filter(e => !e.story && e.points.every(inR)).map(e => e.points)),
    leg: character([LP.points]), boss: character([BP.points]) }
  const DF = { region: defects([...w.road._network].filter(([k, e]) => !e.story && e.points.every(inR)).map(([k]) => k)), leg: defects(keysOf(leg)), boss: defects(keysOf(boss)) }
  console.log(`  defects (Δgrade %/10 m p99 / max · Δcamber °/10 m p99 / max · heading kinks > 2° · min radius / 0.1 %): ` + Object.entries(DF).map(([n, d]) => `${n} ${d.gradeStepP99} / ${d.gradeStepMax} · ${d.camberStepP99} / ${d.camberStepMax} · ${d.kinks} kinks over ${d.km} km · R ${d.minR} / ${d.rP001} m`).join(' | '))
  if (arg('xs', null) && boss.sites) { const nodes = w.road._detectNodeJunctions(), W = heapLenM() / 2 + SITE.marginM + 5
    for (const [k, st] of boss.sites.entries()) { const key = boss.keys[boss.entries.indexOf(st.e)], L = st.e.polyCum.at(-1)
      const kn = [...nodes.values()].filter(nd => nd.legs.some(a => a.runKey === key)).map(nd => { const [A, B] = nd.legs; return nd.legs.length === 2 ? `${((Math.PI - Math.acos(Math.max(-1, Math.min(1, A.dir.x * B.dir.x + A.dir.z * B.dir.z)))) * 180 / Math.PI).toFixed(0)}°${nd.deg2 ? ' mouth ' + nd.deg2.mouthD.map(v => v.toFixed(1)).join('/') : ' bare'}` : `deg ${nd.legs.length}` })
      console.log(`    stretch ${k + 1}: reach ${(st.s - W).toFixed(0)} / ${(L - st.s - W).toFixed(0)} m, joins ${kn.join(' · ')}`) } }
  // PROF=x,z[;x,z]: the leg and boss road's profile within ±60 m of a point, every 5 m (s: solved y / road top / raw ground)
  if (process.env.PROF) for (const xz of process.env.PROF.split(';')) { const [x, z] = xz.split(',').map(Number)
    for (const [n, P] of [['exit', w.road._network.get(bw.plan.exit.key)], ['leg', LP], ['boss', BP]]) { const p = P.points, c = P.polyCum, out = []; let last = -9
      for (let i = 0; i < p.length; i++) if (Math.hypot(p[i].x - x, p[i].z - z) < 60 && c[i] - last >= 5) { last = c[i]; out.push(`${c[i].toFixed(0)}(${p[i].x.toFixed(0)},${p[i].z.toFixed(0)}):${p[i].y.toFixed(1)}/${w.road.sampleRoadTopY(p[i].x, p[i].z)?.toFixed(1)}/${rawH(p[i].x, p[i].z).toFixed(1)}`) }
      if (out.length) console.log(`    prof ${n} @${xz} s:y/top/raw ` + out.join(' ')) }
    for (const [k, e] of w.road._network) { const i = e.points.findIndex(q => Math.hypot(q.x - x, q.z - z) < 40); if (i >= 0) console.log(`    prof near @${xz}: ${k}${e.story ? ' story' : ''} L ${e.polyCum.at(-1).toFixed(0)} at s ${e.polyCum[i].toFixed(0)} y ${e.points[i].y.toFixed(1)} ends (${e.points[0].x.toFixed(0)},${e.points[0].z.toFixed(0)}) (${e.points.at(-1).x.toFixed(0)},${e.points.at(-1).z.toFixed(0)})`) } }
  if (process.env.PEEK) for (const k of process.env.PEEK.split(';')) { const e = w.road._network.get(k); if (!e) { console.log('    peek: no', k); continue }; const L = e.polyCum.at(-1); console.log(`    peek ${k.slice(0, 26)} L ${L.toFixed(0)}: ` + e.points.filter((p, i) => e.polyCum[i] < 45 || e.polyCum[i] > L - 45).map((p, i) => `${p.x.toFixed(1)},${p.z.toFixed(1)},${p.y.toFixed(1)}`).join(' ')) }
  // The owner's tear (2026-11-27, R 8.4 m at a join): the story roads take no kink the world does not, and no bend tighter.
  check(DF.leg.kinks <= DF.region.kinksKm * DF.leg.km && DF.boss.kinks <= DF.region.kinksKm * DF.boss.km && Math.min(DF.leg.minR, DF.boss.minR) >= DF.region.minR - 0.5,
    `story roads inside the region's line: kinks leg ${DF.leg.kinks} / boss ${DF.boss.kinks} (region ${DF.region.kinksKm}/km), min radius leg ${DF.leg.minR} / boss ${DF.boss.minR} m (region ${DF.region.minR} m)`)
  console.log(`  character (heading change °/km, bends/km): region ${CH.region.degKm} / ${CH.region.bendsKm} over ${CH.region.km} km · leg ${CH.leg.degKm} / ${CH.leg.bendsKm} · boss ${CH.boss.degKm} / ${CH.boss.bendsKm}`)
  if (arg('xs', null)) { const p = BP.points, c = BP.polyCum, out = []; for (let i = 0; i < p.length; i++) if (Math.abs(c[i] - B.gAt) < 40) out.push(`${c[i].toFixed(0)}(${p[i].x.toFixed(0)},${p[i].z.toFixed(0)}):${p[i].y.toFixed(1)}/${rawH(p[i].x, p[i].z).toFixed(1)}`); console.log('    steepest: s:deck/raw ' + out.join(' ') + ` | infeasible ${w.road._v2Infeasible} siteS ${boss.siteS.map(v => v.toFixed(0))}`) }
  // DEC-507 live slides on the leg (not built in this slice): the live slide finder's candidates, both senses, every 20 m.
  let liveCands = 0
  for (const dir of [1, -1]) for (let s = 60; s < LP.polyCum.at(-1) - 60; s += 20) if (candidateAt(w.road, heightAt, LP, s, dir, 60 / 3.6)) liveCands++
  // The boss sites' dig as built: raw over the deck at each site.
  const siteDeck = boss.siteS.map(s => runAt(BP.points, BP.polyCum, s))
  const digBuilt = siteDeck.map(q => rawH(q.x, q.z) - q.y)
  console.log(`  exits scored ${plan.scores.length}: ${plan.scores.map(o => `${o.key.slice(0, 26)} ${o.found}/5 dig ${o.dig}`).join(' · ')}`)
  console.log(`  open exit ${plan.exit.key} cut at (${plan.exit.x.toFixed(0)}, ${plan.exit.z.toFixed(0)}); camp ${camp ? `(${camp.x.toFixed(0)}, ${camp.z.toFixed(0)}) on ${keysOf(leg).includes(camp.runKey) ? 'the leg' : 'NOT the leg'}` : 'NONE'}`)
  console.log(`  leg ${L.km.toFixed(2)} km, grade ≤ ${L.grade.toFixed(1)} %, open cut ≤ ${L.cut.toFixed(1)} m, fill ≤ ${L.fill.toFixed(1)} m, bores ${L.bores}; live-slide candidates ${liveCands}`)
  console.log(`  boss ${B.km.toFixed(2)} km, grade ≤ ${B.grade.toFixed(1)} % (at ${B.gAt.toFixed(0)} m), open cut ≤ ${B.cut.toFixed(1)} m, fill ≤ ${B.fill.toFixed(1)} m, bores ${B.bores}; sites ${plan.sites.filter(Boolean).length}/5, re-pick rounds ${bw.rounds}`)
  plan.sites.filter(Boolean).forEach((st, k) => console.log(`    site ${k + 1} (${siteDeck[k].x.toFixed(0)}, ${siteDeck[k].z.toFixed(0)}) ${(boss.siteS[k] / 1000).toFixed(2)} km: dig ${st.dig.toFixed(2)} m, raw over deck ${digBuilt[k].toFixed(2)} m | built: ${holds[k].ok ? 'HOLDS' : `FAILS at ${holds[k].fails} station-sides`}, open ground to the barrier L ${holds[k].gap[0].toFixed(1)} / R ${holds[k].gap[1].toFixed(1)} m (${holds[k].kind.join(' / ')})`))
  if (arg('xs', null)) for (const [k, s] of boss.siteS.entries()) for (const [o, side] of holds[k].bad?.slice(0, 2) ?? []) {
    const q = runAt(BP.points, BP.polyCum, s + o), row = [], raw = []
    for (let d = 5; d <= 16; d += 0.5) { row.push((heightAt(q.x - q.tz * side * d, q.z + q.tx * side * d) - q.y).toFixed(2)); raw.push((rawH(q.x - q.tz * side * d, q.z + q.tx * side * d) - q.y).toFixed(1)) }
    console.log(`    bad site ${k + 1} at ${o.toFixed(1)} m side ${side}: built 5…16 by 0.5: ${row.join(' ')}\n       raw: ${raw.join(' ')}`)
  }
  if (arg('xs', null) === '2') for (const [k, s] of boss.siteS.entries()) {   // --xs=1: the built cross-sections at each site's middle
    const q = runAt(BP.points, BP.polyCum, s), row = []
    for (let d = -24; d <= 24; d += 2) row.push((heightAt(q.x - q.tz * d, q.z + q.tx * d) - q.y).toFixed(1))
    const raw = []
    for (let d = -24; d <= 24; d += 4) raw.push((rawH(q.x - q.tz * d, q.z + q.tx * d) - q.y).toFixed(1))
    console.log(`    xs site ${k + 1} built (−24…24 m by 2, over the deck): ${row.join(' ')}\n       raw (by 4): ${raw.join(' ')} | tunnel ${!!BP.tunnelSpans?.some(t => t.s0 < s + 30 && t.s1 > s - 30)}`)
  }
  // The way out, DRIVEN (the owner, 2026-11-27: the soft barrier reset him on the way to the camp): poses every 5 m and
  // 0, ±4 and ±8 m across, from 300 m inside the region line out the open exit and along the leg to the camp, each judged as main.js's
  // edge fade (_checkEdge: past R − REGION_MARGIN + poiEdgeFadeM) and story.js's wall (past R, within R + 100) judge it.
  const keys = new Set([plan.exit.key, ...keysOf(leg), ...keysOf(boss)]), edgeR = REGION_RADIUS_M - REGION_MARGIN + POI_PARAMS.poiEdgeFadeM
  const dC = q => Math.hypot(q.x - C.x, q.z - C.z)
  let ex = w.road._network.get(plan.exit.key).points
  if (dC(ex[0]) > dC(ex.at(-1))) ex = [...ex].reverse()
  // Every road a truck can come to the exit by: the region runs into its inner end, and on back while their far end is
  // out past R − 300 m — never a closed exit (a run cut by the trim). Then the exit and the leg.
  const lines = [ex], used = new Set([...keys, ...plan.scores.map(o => o.key)]), open = [ex[0]]
  for (let k = 0; k < 40 && open.length; k++) {
    const p0 = open.shift(); if (dC(p0) < REGION_RADIUS_M - 300) continue
    const at = q => Math.hypot(q.x - p0.x, q.z - p0.z) < 1
    for (const [kk, e] of w.road._network) if (!used.has(kk) && !e.story && (at(e.points[0]) || at(e.points.at(-1)))) {
      used.add(kk); lines.push(e.points); open.push(at(e.points[0]) ? e.points.at(-1) : e.points[0])
    }
  }
  lines.push(LP.points)
  const sweep = { poses: 0, edge: [], wall: [], before: 0 }
  for (const path of lines) for (let i = 1, acc = 0; i < path.length; i++) {
    const a = path[i - 1], b = path[i], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 1e-6) continue
    const tx = (b.x - a.x) / L, tz = (b.z - a.z) / L
    for (let t = (5 - acc % 5) % 5; t < L; t += 5) {
      const q0 = { x: a.x + tx * t, z: a.z + tz * t }
      if (dC(q0) < REGION_RADIUS_M - 300) continue
      for (const o of [-8, -4, 0, 4, 8]) {
        const q = { x: q0.x - tz * o, z: q0.z + tx * o }, d = dC(q), on = onWayOut(bw.way, q.x, q.z); sweep.poses++
        if (d > edgeR && !keys.has(w.road.queryNearest(q.x, q.z, 80)?.runKey)) sweep.before++   // the slice-4 test (nearest run's key), for the record
        if (d > edgeR && !on) sweep.edge.push({ x: q.x, z: q.z, d, o })
        if (d > REGION_RADIUS_M && d <= REGION_RADIUS_M + 100 && !on) sweep.wall.push({ x: q.x, z: q.z, d, o })
      }
    }
    acc += L
  }
  const fmt = f => `(${f.x.toFixed(0)}, ${f.z.toFixed(0)}) r ${f.d.toFixed(0)} m, ${f.o} m across`
  console.log(`  way out driven: ${sweep.poses} poses on ${lines.length} runs (exit run starts ${dC(ex[0]).toFixed(0)} m out): edge fade fires at ${sweep.edge.length} (nearest-run test: ${sweep.before}), wall at ${sweep.wall.length}` +
    (sweep.edge.length ? ` | first edge ${fmt(sweep.edge[0])} · last ${fmt(sweep.edge.at(-1))}` : '') + (sweep.wall.length ? ` | first wall ${fmt(sweep.wall[0])}` : ''))
  check(!sweep.edge.length && !sweep.wall.length, 'the way out (open exit, leg, camp) is never returned by the edge fade or the wall')
  // Slice 7 (DEC-509): every exit but the open one has a barricade row on asphalt at the line, none stands on the way out,
  // and a drive out through each closed exit is returned by the edge fade inside its row. Rows = poi.js barricades() in
  // threes, as main.js _placeBarricades groups them; the boss road's own row (bw.gate) is not an exit's.
  const { sparedOnWay } = await import('../src/boss-slide.js')
  const wallR = REGION_RADIUS_M - REGION_MARGIN, per = POI_PARAMS.poiRowBarricades, bars = w.pois.barricades(), rows = []
  for (let i = 0; i < bars.length; i += per) if (!bw.gate?.includes(bars[i])) rows.push(bars.slice(i, i + per))
  const segOn = (pts, x, z, r) => { const seg = []; for (let i = 1; i < pts.length; i++) seg.push(pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z); return onWayOut({ seg }, x, z, r) }
  // An exit = a crossing of the line (the planners' wall) by a region road; the open one is the one on the way out.
  const cross = []
  for (const [key, e] of w.road._network) if (!e.story) for (let i = 1; i < e.points.length; i++) {
    const a = e.points[i - 1], b = e.points[i]
    if ((dC(a) > wallR) === (dC(b) > wallR)) continue
    const out = dC(b) > wallR, pts = out ? e.points.slice(i - 1) : e.points.slice(0, i + 1).reverse()   // from the crossing outward
    cross.push({ key, x: b.x, z: b.z, pts, open: onWayOut(bw.way, b.x, b.z) })
  }
  // A crossing on a run with both ends inside the line is a bulge of a region road, not an exit (FEAT-154 gives it no row:
  // it may carry a job); counted apart.
  if (process.env.XROW) for (const [k, e] of w.road._network) for (const p of [e.points[0], e.points.at(-1)]) if (Math.hypot(p.x - ex[0].x, p.z - ex[0].z) < 30) console.log(`    AT EXIT START ${k} story ${!!e.story} ends r ${dC(e.points[0]).toFixed(0)}/${dC(e.points.at(-1)).toFixed(0)} pre ${pre0?.has(k)}`)
  if (process.env.XROW && pre0) for (const [k, p] of pre0) if (!w.road._network.has(k) && [p[0], p.at(-1)].some(q => Math.hypot(q.x - ex[0].x, q.z - ex[0].z) < 30)) console.log(`    GONE AT EXIT START ${k} ends r ${dC(p[0]).toFixed(0)}/${dC(p.at(-1)).toFixed(0)}`)
  if (process.env.XROW) for (const c of cross) { const p = w.road._network.get(c.key).points; console.log(`    X ${c.key.slice(0, 30)} at r ${dC(c).toFixed(0)} (${c.x.toFixed(0)}, ${c.z.toFixed(0)}) ends r ${dC(p[0]).toFixed(0)}/${dC(p.at(-1)).toFixed(0)} open ${c.open} exitRun ${c.key === plan.exit.key} to exit start ${Math.hypot(c.x - ex[0].x, c.z - ex[0].z).toFixed(0)}`) }
  const inLine = k => { const p = w.road._network.get(k).points; return dC(p[0]) <= wallR && dC(p.at(-1)) <= wallR }
  const bulges = cross.filter(c => !c.open && inLine(c.key)), bulgeOut = bulges.filter(c => c.pts.some(p => dC(p) > edgeR)).length
  console.log(`  bulges past the line (region roads, both ends inside): ${bulges.length} crossings on ${new Set(bulges.map(c => c.key)).size} runs, ${bulgeOut} reaching past the edge fade`)
  // Slice 8: a bulge is spared by the edge fade and the wall (sparedOnWay, as main.js asks), every pose on it past the line.
  let bPast = 0, bSpared = 0
  for (const k of new Set(bulges.map(c => c.key))) for (const p of w.road._network.get(k).points) if (dC(p) > wallR) { bPast++; if (sparedOnWay(bw, false, p.x, p.z)) bSpared++ }
  check(bSpared === bPast, `bulge roads: ${bSpared}/${bPast} poses past the line spared by the edge fade and the wall`)
  const closed = cross.filter(c => !c.open && !inLine(c.key)).map(c => {
    // its row: within 30 m of the crossing (poiRowSlideM along the road, or just across a junction mouth on the line, where the
    // row stands on the neighboring run), on a road through the crossing
    const pts = c.pts, mine = rows.filter(r => Math.hypot(r[1].x - c.x, r[1].z - c.z) <= 30 && Math.abs(dC(r[1]) - wallR) <= POI_PARAMS.poiRowSlideM + 5)
    const deck = mine.every(r => r.every(b => w.road.sampleRoadTopY(b.x, b.z) != null))
    let past = 0, spared = 0, backIn = 0
    for (let i = 1; i < pts.length; i++) for (const o2 of [-3, 0, 3]) {
      const a = pts[i - 1], b = pts[i], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, q = { x: b.x - (b.z - a.z) / l * o2, z: b.z + (b.x - a.x) / l * o2 }
      if (dC(q) <= edgeR) continue
      past++; if (sparedOnWay(bw, false, q.x, q.z)) { spared++; continue }
      const back = w.pois.returnPoint(q.x, q.z); if (back && dC(back) < wallR - 5) backIn++
    }
    if (!mine.length && process.env.XROW) console.log('    no row at', c.x.toFixed(0), c.z.toFixed(0), 'nearest rows', rows.map(r => Math.hypot(r[1].x - c.x, r[1].z - c.z)).sort((a, b) => a - b).slice(0, 2).map(v => v.toFixed(0)).join(' '), 'run ends r', dC(w.road._network.get(c.key).points[0]).toFixed(0), dC(w.road._network.get(c.key).points.at(-1)).toFixed(0), 'L', w.road._network.get(c.key).polyCum.at(-1).toFixed(0), 'pre', pre0.has(c.key) ? `ends r ${dC(pre0.get(c.key)[0]).toFixed(0)} ${dC(pre0.get(c.key).at(-1)).toFixed(0)}` : 'NEW')
    if (!mine.length && process.env.XROW) { const e = w.road._network.get(c.key), cl = e.centerline, tr = []; let pv = null
      if (cl) for (let t = 0; t <= cl.length; t += 5) { const q = cl.pointAt(t), o = dC(q) > wallR; if (pv !== null && o !== pv) tr.push(`${t}:(${q.x.toFixed(0)},${q.z.toFixed(0)}) r ${dC(q).toFixed(1)}`); pv = o }
      console.log(`    no-row run: centerline ${cl ? cl.length.toFixed(0) : 'none'} m, crossings ${tr.join(' · ')}; min r of points ${Math.min(...e.points.map(dC)).toFixed(1)}; wallR ${wallR}`) }
    return { key: c.key, rows: mine.length, deck, past, spared, backIn, at: mine[0] && Math.round(dC(mine[0][1])) }
  })
  // Slice 9: a row ON the way out = a barricade within 8 m of its line (the 5 m half deck + shoulder): it blocks the road. One
  // within 25 m (the spared reach) but off the deck is beside it — 3635579653's closed-exit row 20–25 m from a rim road of the way.
  const onWay = rows.filter(r => r.some(b => onWayOut(bw.way, b.x, b.z, 8))).length, besideWay = rows.filter(r => r.some(b => onWayOut(bw.way, b.x, b.z))).length - onWay
  for (const r of rows.filter(r => r.some(b => onWayOut(bw.way, b.x, b.z)))) {   // where a row near the way out stands
    const near = [5, 10, 15, 20, 25].find(d => r.some(b => onWayOut(bw.way, b.x, b.z, d))), hit = w.road.queryNearest(r[1].x, r[1].z, 30)
    console.log(`    row on the way out at (${r[1].x.toFixed(0)}, ${r[1].z.toFixed(0)}) r ${dC(r[1]).toFixed(0)} m: within ${near} m of the way, on run ${hit?.runKey} (open exit ${plan.exit.key})`)
  }
  for (const c of closed) console.log(`    closed exit ${c.key.slice(0, 26)}: rows ${c.rows} at r ${c.at} m, on asphalt ${c.deck}, ${c.past} poses past the fade: spared (within 25 m of the way out) ${c.spared}, returned inside the row ${c.backIn}`)
  const placed = closed.filter(c => c.rows >= 1).length
  const openX = cross.filter(c => c.open).length, nEx = closed.length + (openX ? 1 : 0)   // the way out's crossings (the exit and the region roads that reach it past the line) are ONE exit
  check(placed === closed.length && openX > 0 && closed.every(c => c.deck && c.backIn + c.spared === c.past && (c.past === 0 || c.backIn > 0)) && onWay === 0,
    `exits ${nEx} (the open one crosses the line ${openX}×; ${plan.scores.length} runs cut by the trim): barriers on ${placed} closed exits (of ${closed.length}), all on asphalt at the line, rows on the way out ${onWay} (beside it ${besideWay}), every closed-exit drive returned inside its row; rows in all ${rows.length} (+ the boss road's)`)
  // The map (DEC-507): the boss road is never drawn (mapHidden on every piece, mapOpen on none); the fog lets through the exit and the leg only.
  const opened = [...w.road._network].filter(([, e]) => e.mapOpen).map(([k]) => k), want = [plan.exit.key, ...keysOf(leg)]
  check(boss.entries.every(e => e.mapHidden && !e.mapOpen) && opened.length === want.length && want.every(k => opened.includes(k)),
    `map: boss road ${boss.entries.length} pieces hidden, drawn through the fog ${opened.length} (the exit + ${keysOf(leg).length} leg pieces)`)
  const exitsRes = { exits: nEx, openCross: openX, bulges: bulges.length, bulgeOut, bulgeSpared: `${bSpared}/${bPast}`, trimCuts: plan.scores.length, barriers: placed, rowsAll: rows.length, onWay, besideWay, returned: closed.filter(c => c.backIn + c.spared === c.past).length, sparedBeside: closed.reduce((n, c) => n + c.spared, 0), poses: closed.reduce((n, c) => n + c.past, 0) }
  const res = { seed: ROUTE, ms: Math.round(bw.ms), msPlan: Math.round(bw.msPlan), legKm: +L.km.toFixed(2), bossKm: +B.km.toFixed(2), sites: plan.sites.filter(Boolean).length, rounds: bw.rounds, rescued: bw.rescued, holds: holds.filter(h => h.ok).length,
    wayOutReturns: sweep.edge.length + sweep.wall.length, wayOutBefore: sweep.before, exitStart: Math.round(dC(ex[0])), character: CH, defects: DF, gradeLeg: +L.grade.toFixed(1), gradeBoss: +B.grade.toFixed(1), gradeReg: rq(r => r.grade, 1), deepestCut: +B.cut.toFixed(1), maxDig: +Math.max(0, ...digBuilt).toFixed(2), grade: +Math.max(L.grade, B.grade).toFixed(1), liveCands, ...exitsRes }
  console.log(`RESULT ${JSON.stringify(res)}`)
  // The sheet's data: the region, the network, the story roads, the sites.
  const xz = e => Array.from(e.points, p => [+p.x.toFixed(0), +p.z.toFixed(0)]).filter((_, i, a) => i % 5 === 0 || i === a.length - 1)
  fs.mkdirSync('wip/feat-326', { recursive: true })
  fs.writeFileSync(`wip/feat-326/boss-${ROUTE}.json`, JSON.stringify({ ...res, center: { x: C.x, z: C.z }, R: REGION_RADIUS_M, trimR: REGION_RADIUS_M + BROUTE.trimM,
    roads: [...w.road._network].filter(([k, e]) => !e.story).map(([k, e]) => xz(e)), exit: w.road._network.get(plan.exit.key) ? xz(w.road._network.get(plan.exit.key)) : null,
    leg: xz(LP), boss: xz(BP), camp: camp && { x: camp.x, z: camp.z }, end: plan.end, sites: siteDeck.map((q, k) => ({ x: q.x, z: q.z, ok: holds[k].ok })) }))
  const OPT = arg('opt', null)
  if (OPT) { for (const kv of OPT.split(',')) { const [k, v] = kv.split(':'); BOSS[k] = +v } console.log(`  site drives with BOSS ${OPT}`) }
  if (DRIVES) for (const [k, s] of boss.siteS.entries()) {
    if (ONLY_SITE !== null && k !== +ONLY_SITE) continue
    const q = siteDeck[k]
    console.log(`  driven: site ${k + 1}`)
    blockSite({ e: BP, s0: s - heapLenM() / 2, dir: 1, mid: { x: q.x, z: q.z } }, k)
  }
}

const out = []
if (REPS > 0) { run = straightRun(); w.stream(at(run.s + 40).x, at(run.s + 40).z) }
for (let rep = 0; rep < REPS; rep++) {
  park(run.s); for (let k = 0; k < 60; k++) step()
  const base = rec(120)
  const fw = fwd.set(0, 0, -1).applyQuaternion(vs.quaternion)
  const sl = boss.build({ x: vs.position.x, z: vs.position.z, fx: fw.x, fz: fw.z }, rep + 1)
  let k = 0; for (; k < 40 * 60; k++) { step(); if (k % 30 === 29 && asleep() === 1) break }
  const settleS = (k + 1) / 60
  const rest = rec(300)
  // Charge 1 at the face's middle, thrown from 12 m short of it.
  const face = at(sl.s0), faceY = deckY(face.x, face.z) + 0.8
  park(sl.s0 - 12); for (let i = 0; i < 30; i++) step()
  const blasts0 = boss.blasts
  throwAt({ x: face.x, y: faceY, z: face.z })
  const after = rec(180), sleep = {}
  for (let i = 180; i < 900; i++) { step(); if (i === 299) sleep['5s'] = asleep() }
  sleep['15s'] = asleep()
  // Three more down the center line, 2 m apart into the pile, 4 s between.
  for (let c = 1; c <= 3; c++) {
    const t = at(sl.s0 + 1.5 * c); throwAt({ x: t.x, y: deckY(t.x, t.z) + 0.6, z: t.z }, 1.0)
    for (let i = 0; i < 240; i++) step()
  }
  const hit = boss.blasts - blasts0
  // Drive through from 20 m short at 20 km/h for 12 s.
  park(sl.s0 - 20); sNear = sl.s0 - 20
  for (let i = 0; i < 30; i++) step()
  const v = 20 / 3.6
  vs.handbrake = false
  vs.velocity.copy(fwd.set(0, 0, -1).applyQuaternion(vs.quaternion).multiplyScalar(v)); vs.wheelOmega = [0, 1, 2, 3].map(() => v / P.wheelRadius)
  const drive = rec(720, () => pursue(v))
  const past = sNear - (sl.s0 + sl.len)   // m past the slide's far end (heap length) at the end
  const r = { rep, rocks0: sl.n, rocksEnd: boss.rocks.size, len: +sl.len.toFixed(1), settleS, chargesHit: hit, chargesLeft: boss.charges, sleep, past: +past.toFixed(1),
    base: q(base.total, 0.5), rest, after, drive }
  out.push(r)
  console.log(`rep ${rep}: rocks ${r.rocks0} → ${r.rocksEnd}, heap ${r.len} m, settle ${settleS.toFixed(1)} s, charges went off ${hit}/4 (left ${r.chargesLeft}) | base ${r.base.toFixed(3)} | slide ms rest ${st(rest.slide)} · 3 s after charge ${st(after.slide)} · drive ${st(drive.slide)} | total rest ${st(rest.total)} · after ${st(after.total)} · drive ${st(drive.total)} | asleep 5 s ${sleep['5s'].toFixed(2)} 15 s ${sleep['15s'].toFixed(2)} | truck ${r.past} m past the far end`)
  boss.clear(); for (let i = 0; i < 10; i++) step()
}
const med = f => { const a = out.map(f).sort((x, y) => x - y); return `${a[a.length >> 1].toFixed(3)} (${a[0].toFixed(3)}–${a.at(-1).toFixed(3)})` }
if (REPS > 0) {
console.log(`median (spread) of ${REPS}: slide ms p50 rest ${med(r => q(r.rest.slide, 0.5))} · after charge ${med(r => q(r.after.slide, 0.5))} · drive ${med(r => q(r.drive.slide, 0.5))}`)
console.log(`  slide ms p99 rest ${med(r => q(r.rest.slide, 0.99))} · after charge ${med(r => q(r.after.slide, 0.99))} · drive ${med(r => q(r.drive.slide, 0.99))}`)
console.log(`  total ms p50 base ${med(r => r.base)} · rest ${med(r => q(r.rest.total, 0.5))} · after ${med(r => q(r.after.total, 0.5))} · drive ${med(r => q(r.drive.total, 0.5))}`)
console.log(`  asleep 5 s ${med(r => r.sleep['5s'])} · 15 s ${med(r => r.sleep['15s'])} · settle s ${med(r => r.settleS)} · past far end m ${med(r => r.past)}`)
}
w.dispose()
process.exit(fails ? 1 : 0)
