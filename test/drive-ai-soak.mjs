// test/drive-ai-soak.mjs — FEAT-293's soak: the driving AI (src/autopilot.js) at the wheel of the real physics
// (stepPhysics, the damage model) on the real world (test/lib/world-rig.mjs), as many km as asked, counting what it cannot
// drive through. NOT a gate (the gate is `--gate`, below) — a rainy-day measurement. Random seeds only for claims about
// the world (seed 6 is a test seed).
//
//   node test/drive-ai-soak.mjs [--seeds=4 | --seed=1234] [--km=5] [--radius=1500] [--out=wip/feat-293/soak.jsonl]
//
// The controls go on vehicleState the way src/vehicle.js puts the player's pad on it (pedals unramped, the steer slewed at
// the pad's rate inside the game's speed envelope, the handbrake), on the default box (the 4R44E automatic).
// The route is fenced 150 m inside the built region (a story region's wall does the same); a turn-round at the fence is a
// manoeuvre, not an intervention. An INTERVENTION is the AI giving up (its `trouble`): each is logged with its cause,
// position, speed, the road's grade and bend radius there; the truck is then re-seated 40 m on (a tow) and drives on.
// Per seed one JSON line; the last line of the run is the table: km and interventions per grade band (|grade| of the
// road under the truck: < 8 %, 8–15 %, 15–24 %, > 24 %), speeds, lateral error from its lane, time off the deck, tire
// wear per km, the cost of one autopilot step (µs, median / worst).
//
// --profiles (FEAT-388): the four named drivers (PRESETS, src/autopilot.js) plus today's driver (no profile, DEC-678)
// over the same stretches (the seeds given, default the gate's seed and one pinned random one, --km each), then one table:
// speeds, lateral error from its intended line, error from its LANE CENTRE on straights (R > 200 m, no bore), in bends
// (R < 60 m) and in bores, time off the deck, trouble (interventions, spins, rejoins, reverse-outs), lateral g used,
// braking g (deceleration while the brake is on, p99), countersteer seconds (v > 8 m/s, the wheel against a yaw over
// 0.15 rad/s) and the pedals. --skill=0.3 --pace=0.9 (either) adds that point as a row.
//
//   node test/drive-ai-soak.mjs --profiles [--seed=909892992,1385724447] [--km=3] [--rows=drunk,today]
//
// --gate, or run as test/drive-ai.mjs (the gate registered in test/gates.mjs): ONE fixed short drive on a gentle stretch (seed and start below),
// 600 m: it must finish with no trouble, never off the deck, the lateral error from its lane under 3.5 m p99; then the
// autopilot's own kinematic self-check must pass. Baseline (DEC-678's default, 2026-12-10): p99 2.48 m, worst 2.50 m (it
// was 2.86 / 2.92 before the default got the lane fixes, when the near-hairpin junction ran ~3 m wide at full lock).

import * as THREE from 'three'
import { mkdirSync, appendFileSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { stepPhysics, readRimStrikes, classifyImpactRegion } from '../src/physics.js'
import { computeStaticEquilibrium } from '../src/suspension.js'
import { DamageModel, TIRE_IDS } from '../src/damage.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { buildWorld } from './lib/world-rig.mjs'
import { ackermann } from './lib/physics-replay.mjs'
import { makeRoute, createAutopilot, deckOf, PRESETS } from '../src/autopilot.js'
import { makeClutchAssist, stepClutchAssist } from '../src/clutch-assist.js'
import { fitTransmission } from '../src/drivetrain.js'
import { computePar, rankBand, RANK_THRESHOLDS_DEFAULT } from '../src/par.js'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const GATE = process.argv.includes('--gate') || process.argv[1]?.endsWith('drive-ai.mjs')
// Run as test/drive-ai-manual.mjs or drive-ai-manual-2.mjs (BUG-240's gate, one registered gate per pinned random seed,
// INFRA-19): the same 2 km drive on the automatic and on the manual with the clutch assistant OFF (the AI's own clutch
// foot alone). The assistant ON is manual-gearbox.mjs's section 10 (INFRA-19 dropped this drive's copy: it read the same).
const MGATE = process.argv[1]?.match(/drive-ai-manual(-2)?\.mjs$/)
const MSEEDS = MGATE ? [MGATE[1] ? 1385724447 : 220671609] : [], MKM = 2, MTOL = 0.10   // mean-speed tolerance, manual vs automatic
const BOX = arg('box', null)   // --box=m5odr1: the manual (data/transmissions.js), driven through the clutch assistant as vehicle.js does
const ASSIST = arg('assist', 'on') !== 'off'   // --assist=off: the manual with the clutch assistant off (the player's setting), the AI's own clutch foot
const PED_ON = 0.02   // BUG-324: a pedal counts as pressed above this
const DT = 1 / 60, SLEW = 2.0   // rad/s — PAD_PARAMS.steerSlewRate
// The gate's stretch: seed 909892992 [DEFAULT], 600 m from the network edge nearest the origin in an 800 m region: 480 m
// of it under 8 %, two junctions (one a near-hairpin turn taken at full lock), a short 15 % descent.
const KM = GATE ? 0.6 : MGATE ? MKM : +arg('km', 5), RADIUS = GATE ? 800 : +arg('radius', 1500), OUT = arg('out', GATE ? null : 'wip/feat-293/soak.jsonl')
const PROFILES = process.argv.includes('--profiles')
// DIAG_PAR=1: where the drive loses time to par's reference (src/par.js), per the reference's own phase on each sample:
// accelerating, braking, or holding (a corner's cap or the cruise). The drive's distance is scaled onto par's.
const DIAG_PAR = !!process.env.DIAG_PAR
function parSplit (rec, par, tr) {
  const D = tr.at(-1)[1], k = par.distance / Math.max(1, D), sp = rec.parSplit ??= { accel: [0, 0], brake: [0, 0], hold: [0, 0] }
  let j = 0
  const tAt = (d) => { while (j < tr.length - 2 && tr[j + 1][1] * k < d) j++; const a = tr[j], b = tr[j + 1] ?? a, f = b[1] > a[1] ? (d / k - a[1]) / (b[1] - a[1]) : 0; return a[0] + (b[0] - a[0]) * clamp01(f) }
  const v = par.speeds, x = par.dist
  let t0 = 0
  for (let i = 0; i + 1 < x.length; i++) {
    const dd = x[i + 1] - x[i], dv = v[i + 1] - v[i], c = dv > 0.02 * dd ? 'accel' : dv < -0.02 * dd ? 'brake' : 'hold'
    const t1 = tAt(x[i + 1]); sp[c][0] += dd / Math.max(0.5, 0.5 * (v[i] + v[i + 1])); sp[c][1] += t1 - t0; t0 = t1
  }
}
// The plan-limit time: the drive's own route at the plan's speed at the car (ap.dbg.vC as the car passed each point), under a
// forward pass the plan does not have: the Vulcan's peak power (≤ redline) × 0.85 through the driveline, ≤ 4 m/s² of rear
// traction, less aero drag and the grade, from the speed the stretch started at. An optimistic bound (no shift time).
// With `curve` (m/s² on the flat by 2 m/s speed bin: the truck's own full-throttle acceleration measured in this run), the
// forward pass is the truck as it drove, gears and shifts included.
function planLimit (rec, tr, parT, curve = null, key = 'planLim') {
  const R = RANGER_PARAMS, m = R.mass, Pw = 0.85 * R.engineTorqueCurve.reduce((p, [r, T]) => r <= R.engineRedlineRPM ? Math.max(p, T * r * Math.PI / 30) : p, 0)
  let vf = tr[1]?.[4] ?? 0, t = 0, t0 = 0
  for (let i = 1; i < tr.length; i++) {
    const ds = tr[i][1] - tr[i - 1][1], vp = Math.max(0.5, tr[i][2]), gr = tr[i][3]
    const a = (curve ? curve[Math.min(curve.length - 1, Math.floor(vf / 2))] : Math.min(4, Pw / (m * Math.max(2, vf))) - 0.6125 * (R.aeroDragArea ?? 0) * vf * vf / m) - 9.81 * gr / Math.sqrt(1 + gr * gr)
    vf = Math.min(vp, Math.sqrt(Math.max(0.25, vf * vf + 2 * a * ds)))
    t += ds / Math.max(0.5, vf); t0 += ds / vp
  }
  const L = rec[key] ??= { t: 0, t0: 0, par: 0 }
  L.t += t; L.t0 += t0; L.par += parT
}
const clamp01 = (f) => f < 0 ? 0 : f > 1 ? 1 : f
const AT = arg('at', PROFILES ? '296,-101' : null)?.split(',').map(Number)   // --at=x,z: off-deck seconds within 30 m of it (BUG-323's junction)
const PROF = arg('skill') || arg('pace') ? { skill: +arg('skill', 1), pace: +arg('pace', 0.4) } : null
  ?? (arg('pacex') ? {   // --pacex=1.3: test/autoplay.mjs's baseline driver, the default's budgets × 1.3 (corner and brake × 1.3²)
     vMax: 24 * +arg('pacex'), kLat: 0.42 * arg('pacex') ** 2, kBrake: 0.38 * arg('pacex') ** 2 } : null)   // --skill=0.3 --pace=0.9: one driver (FEAT-388)
const seeds = PROFILES && !arg('seed') ? [909892992, 1385724447, 220671609] : GATE ? [+arg('seed', 909892992)] : arg('seed') ? arg('seed').split(',').map(Number) : Array.from({ length: +arg('seeds', 4) }, () => (Math.random() * 2 ** 31) >>> 0)
// --from=x,z,dx,dz: the route starts at the network point nearest (x, z), heading (dx, dz) (a repro at a place: FEAT-388's
// 24 % hairpin is --seed=3260616168 --from=-1010.6,-446.9,2.4,-7.7). --params=<capture.json>: the truck as the capture had it.
const FROM = arg('from', null)?.split(',').map(Number), PARAMS = arg('params', null)
// --job=map|deck (with --from): drive a one-edge route made from the network route the way test/autoplay.mjs drives a board job.
// map: the mission's map line as autoplay took it before FEAT-388 f388j (src/mission.js samplePoly: x, z every 25 m, no height,
// so every grade reads 0 and a tight hairpin is a polygon); deck: what autoplay drives now (every 4 m, heights off the deck).
const JOB = arg('job', null)
function jobRoute (net, road) {
  while (net.path.at(-1).s < KM * 1000 + 300 && net.extend()) { /* grow */ }
  const P = net.path, i0 = !FROM ? 0 : P.reduce((b, q, i) => Math.hypot(q.x - FROM[0], q.z - FROM[1]) < Math.hypot(P[b].x - FROM[0], P[b].z - FROM[1]) ? i : b, 0)
  const step = JOB === 'map' ? 25 : 4, pts = []
  // every `step` m, and at each junction's node point (the one before the mark), as the game's own segments end there
  const at = Array.from({ length: Math.ceil((P.at(-1).s - P[i0].s) / step) }, (_, k) => P[i0].s + k * step)
    .concat(JOB === 'deck' ? P.filter((q, k) => k >= i0 && P[k + 1]?.turn !== undefined).map(q => q.s) : []).sort((a, b) => a - b)
  let j = i0
  for (const s of at) {
    while (j < P.length - 1 && P[j + 1].s < s) j++
    const a = P[j], b = P[Math.min(j + 1, P.length - 1)], t = b.s > a.s ? clamp01((s - a.s) / (b.s - a.s)) : 0, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t
    pts.push(JOB === 'map' ? { x, y: 0, z } : { x, y: road.sampleRoadTopY(x, z) ?? 0, z })
  }
  return makeRoute([{ points: pts }], () => 0.5, { x: pts[0].x, z: pts[0].z, dir: { x: pts[1].x - pts[0].x, z: pts[1].z - pts[0].z } }, { onDeck: deckOf(road, RANGER_PARAMS.roadHalfWidth ?? 5) })
}
// --passages (BUG-352): one line per passage of a junction (a node of degree 3 or more, entered to 40 m): seconds inside, entry
// and lowest speed, stops, seconds off the deck, trouble. With --job=deck and no --from the line is a mission's: node to node along
// the network, a point every 4 m, one edge, which is how the playtest drives the tutorial (--pace=0.75) and the jobs (--pacex=1.3).
const PASS = process.argv.includes('--passages'), NODE_R = 40
function junctionsOf (road) {
  const nodes = []
  for (const e of road._network.values()) if (e.points?.length >= 2) for (const [q, q2] of [[e.points[0], e.points[1]], [e.points.at(-1), e.points.at(-2)]]) {
    const n = nodes.find(n => Math.hypot(n.x - q.x, n.z - q.z) < 6)
    if (n) n.deg++; else nodes.push({ x: q.x, z: q.z, deg: 1 })
  }
  return nodes.filter(n => n.deg >= 3)
}
const BANDS = [0.08, 0.15, 0.24, Infinity], BAND_NAMES = ['<8%', '8-15%', '15-24%', '>24%']
const band = g => BANDS.findIndex(b => Math.abs(g) < b)

function freshState (P, x, y, z, heading) {
  const eq = computeStaticEquilibrium(P)
  return {
    position: new THREE.Vector3(x, y, z), velocity: new THREE.Vector3(),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading), angularVelocity: new THREE.Vector3(),
    steerAngle: 0, throttle: 0, brake: 0, smoothThrottle: 0, smoothBrake: 0, handbrake: false,
    wheelSteerAngles: [0, 0, 0, 0], wheelOmega: [0, 0, 0, 0], wheelPhase: [0, 0, 0, 0], slipLong: [0, 0, 0, 0], slipLat: [0, 0, 0, 0],
    wheelDebug: [0, 1, 2, 3].map(() => ({ fn: 0, fy: 0, sa: 0, c: 0, omega: 0, fz: 0 })),
    strutComp: [...eq.strutComp], strutCompVel: [0, 0, 0, 0],
    drivetrain: { engineRPM: 750, gear: 1, shiftTimer: 0, activeGear: 1, SR: 0, TR: 2 },
    rimForce: [0, 0, 0, 0], rimHazard: [0, 0, 0, 0], slipVel: [0, 0, 0, 0], tireFlat: [0, 0, 0, 0], bumpForce: [0, 0, 0, 0], brakeTorque: [0, 0, 0, 0],   // the damage model reads these (wear)
  }
}
// BUG-324: pedal switching per km over runs rs — swaps / fast swaps / brake presses / throttle presses, near-target flip share
const pedStr = (rs) => {
  const km = Math.max(0.01, rs.reduce((a, r) => a + r.km, 0)), S = k => rs.reduce((a, r) => a + r.ped[k], 0)
  return `${(S('swap') / km).toFixed(0)}/${(S('fast') / km).toFixed(0)}/${(S('brkOn') / km).toFixed(0)}/${(S('thrOn') / km).toFixed(0)} ${(S('nearFlipS') / Math.max(1e-9, S('nearS')) * 100).toFixed(0)}%`
}
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }

async function soakSeed (seed, { box = BOX, assist = ASSIST, prof = PROF } = {}) {
  const P = { ...RANGER_PARAMS, ...(PARAMS && JSON.parse(readFileSync(PARAMS, 'utf8')).world.params), clutchAssist: assist }
  P._tireFz = [0, 0, 0, 0]; P._suspForceAccum = [0, 0, 0, 0]; P._hubNormalXZ = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, z: 0 }))
  let s = seed >>> 0
  const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const vs = freshState(P, 0, 0, 0, 0)
  const t0 = performance.now()
  const w = await buildWorld(seed, P, vs, { radius: RADIUS })
  const buildS = (performance.now() - t0) / 1000
  const damage = new DamageModel({ params: P }); damage.setAll(1); damage.publish(P)
  const keep = (x, z) => Math.hypot(x, z) < RADIUS - 150
  const clutch = makeClutchAssist()
  const deck = deckOf(w.road, P.roadHalfWidth ?? 5)   // BUG-323: the real deck, junction pads included (the off-deck test)
  let route = makeRoute(() => w.road._network.values(), rng, FROM ? { x: FROM[0], z: FROM[1], dir: { x: FROM[2], z: FROM[3] } } : { x: 0, z: 0 }, { keep, onDeck: JOB ? null : deck })   // across pads on an arc (BUG-323, DEC-678)
  if (JOB && !FROM) for (let k = 0; k < 20; k++) {   // the longest of 20 random walks: a walk ends at its first dead end
    const far = makeRoute(() => w.road._network.values(), rng, { x: 0, z: 0 }, { keep })
    while (far.path.at(-1).s < KM * 1000 + 300 && far.extend()) { /* grow */ }
    if (far.path.at(-1).s > route.path.at(-1).s) route = far
  }
  if (JOB) route = jobRoute(route, w.road)
  const nodes = PASS ? junctionsOf(w.road) : []
  const inBore = (x, z) => { const nr = w.road.queryNearest(x, z, 15); return !!nr && !!w.road.tunnelSpanAt?.(nr.runKey ?? '', nr.arcS ?? 0, -20) }
  const ap = createAutopilot({ car: P, route, inBore, surfaceAt: (x, z) => w.road.surfaceAt(x, z), flat: () => damage.flat.some(Boolean), ...(prof && { ...prof, seed: seed ^ 0x5bd1e995 }) })
  const seat = (i) => {
    const a = route.path[i], b = route.path[Math.min(i + 3, route.path.length - 1)]
    const top = w.road.sampleRoadTopY(a.x, a.z) ?? w.terr.analyticHeight(a.x, a.z)
    const f = freshState(P, a.x, top + 1.0, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z)))
    for (const k in f) if (vs[k]?.isVector3 || vs[k]?.isQuaternion) vs[k].copy(f[k]); else vs[k] = f[k]   // the rig holds the vectors
    if (box) fitTransmission(P, vs, box)
    vs.engineHealth = 1   // the damage model writes it each step; a tow comes back running
    w.stream(a.x, a.z)
    ap.locate(a)
  }
  seat(0)
  const rec = { seed, km: 0, buildS: +buildS.toFixed(1), bandKm: [0, 0, 0, 0], bandInt: [0, 0, 0, 0], interventions: [], manoeuvres: {}, junctions: 0,
    reseats: 0, reseatWhy: {}, missShift: 0, stalls: 0, latWorst: { lat: 0 }, topV: 0, vSum: 0, vTSum: 0, n: 0, lat: [], offDeckS: 0, stepUs: [], tireWear: 0, yErr: [], offDeckAtS: 0, laneBend: [], laneBore: [], laneStraight: [], gBrake: [], gAcc: [], counterS: 0, spins: 0, gLat: [], vMaxSeen: 0,
    ped: { swap: 0, fast: 0, brkOn: 0, thrOn: 0, nearS: 0, nearFlipS: 0 } }
  rec.rpmBrk = []; rec.rpmDrive = []
  rec.apex = []; rec.lineErr = { L: [], R: [] }; rec.osc = []
  rec.oscS = 0; rec.oscN = 0
  const rv = { dir: 0, ext: 0, t: [], on: false }
  let cor = null, hpM = 0, yM = 0, win = { s: 0, y: 0, n: 0 }
  const atS = (i, ds) => { const P = route.path, s1 = P[i].s + ds; let j = i; if (ds > 0) while (j < P.length - 1 && P[j].s < s1) j++; else while (j > 0 && P[j].s > s1) j--; return P[j] }
  const kAt = (i) => { const A = atS(i, -10), B = route.path[i], C = atS(i, 10), h = (p, q) => Math.hypot(q.x - p.x, q.z - p.z)
    return -2 * ((B.x - A.x) * (C.z - A.z) - (B.z - A.z) * (C.x - A.x)) / (h(A, B) * h(B, C) * h(C, A) + 1e-9) }
  let spinning = false, vPrev = 0, pedLast = null, swapT = -1e9, brkWas = false, thrWas = false, steerPrev = 0, steerRate = 0, v6 = 0
  rec.ctx = {}; rec.thrMax = 0; rec.thrFullS = 0
  // DEC-690's contexts. A path point's bore flag is the road's own (cached on the point: no driver query is added).
  const boreAt = (q) => q.boreS ??= inBore(q.x, q.z)
  const context = (i, Rn) => {
    const path = route.path, s0 = path[i].s, b0 = boreAt(path[i])
    for (let j = i; j >= 0 && s0 - path[j].s < 30; j--) { if (path[j].turn !== undefined && !path[j].uturn) return 'junction'; if (boreAt(path[j]) !== b0) return 'portal' }
    for (let j = i; j < path.length && path[j].s - s0 < 30; j++) { if (path[j].turn !== undefined && !path[j].uturn) return 'junction'; if (boreAt(path[j]) !== b0) return 'portal' }
    return Rn < 30 ? 'hairpin' : Rn < 200 ? 'sweeper' : 'straight'
  }
  let t = 0, lastStream = 0, settle = 1.5, prevState = 'drive'
  const simCap = KM * 1000 / 3 + 120
  const tire0 = TIRE_IDS.reduce((a, id) => a + damage.condition[id], 0)
  // DEC-685: drive time against par (src/par.js, the mission oracle) over the edges it drove, in stretches broken where no
  // mission route goes: a tow (re-seat) and a turn round (par has no U-turn). A stretch starts where the truck stands, the
  // first edge from where it stood, each next one node to node, the last to where it is; time counts every state between
  // (a rejoin or a reverse-out is the driver's). Priced on road.edgeParData, the curve a mission's par is priced on.
  const arcOf = (e) => e.offCurveSpans ? e.polyCum : e.clArc ?? e.polyCum
  let st = null
  rec.driveT = 0; rec.parT = 0
  const closeStretch = () => {
    const legs = st?.legs ?? []
    if (legs.length && legs.every(l => l.e.cellA && l.e.cellB)) {
      const segs = legs.map(l => { const d = w.road.edgeParData(l.e.cellA, l.e.cellB); return d && { centerline: d.centerline, gradeAt: d.gradeAt, s0: l.s0, s1: l.s1 } })
      const par = segs.every(Boolean) ? computePar(segs) : null
      if (par && par.distance > 100) {
        rec.driveT += st.t; rec.parT += par.time
        if (DIAG_PAR) { parSplit(rec, par, st.tr); planLimit(rec, st.tr, par.time); (rec.stretches ??= []).push([st.tr, par.time]) }
      }
    }
    st = null
  }
  while (ap.dist < KM * 1000 && t < simCap) {
    if (JOB && !FROM && ap.state === 'turn') break   // the line's end
    const t1 = performance.now(), j0 = route.junctions
    const c = ap.step(vs, DT)
    const us = (performance.now() - t1) * 1000
    if (rec.stepUs.length < 2e5) rec.stepUs.push(us)
    if (us > (rec.worstStep?.us ?? 0)) rec.worstStep = { us: Math.round(us), t: +t.toFixed(1), junction: route.junctions !== j0, state: c.state }
    const v = Math.hypot(vs.velocity.x, vs.velocity.z), i = ap.idx, path = route.path
    const a = path[Math.max(0, i - 3)], b = path[Math.min(path.length - 1, i + 3)]
    const grade = (b.y - a.y) / Math.max(1, b.s - a.s)
    if (c.state !== prevState) { if (c.state !== 'drive' && c.state !== 'stopped') rec.manoeuvres[c.state] = (rec.manoeuvres[c.state] ?? 0) + 1; prevState = c.state }
    if (process.env.SOAK_LOG && Math.round(t * 60) % (t > +(process.env.SOAK_T0 ?? 1e9) && t < +(process.env.SOAK_T1 ?? 0) ? 6 : 60) === 0) console.log(`  t ${t.toFixed(0)} ${c.state} v ${v.toFixed(1)}/${ap.vT.toFixed(1)} lat ${ap.lat.toFixed(2)} lane ${ap.lane} off ${ap.offset.toFixed(2)} steer ${c.steer.toFixed(3)}/${vs.steerAngle.toFixed(3)} yawr ${vs.angularVelocity.y.toFixed(3)} thr ${c.throttle.toFixed(2)} brk ${c.brake.toFixed(2)} grade ${(grade * 100).toFixed(1)} R ${ap.dbg?.rNear?.toFixed(0)} thR ${ap.dbg?.thR?.toFixed(3)} k ${ap.dbg?.k?.toFixed(4)} at (${vs.position.x.toFixed(1)}, ${vs.position.z.toFixed(1)})${c.state === 'turn' ? (() => { const E = route.path.at(-1), B = route.path.at(-4), l = Math.hypot(E.x - B.x, E.z - B.z) || 1, ux = (E.x - B.x) / l, uz = (E.z - B.z) / l, px = vs.position.x - E.x, pz = vs.position.z - E.z; return ` E(${E.x.toFixed(1)},${E.z.toFixed(1)}) EB ${l.toFixed(1)} along ${(px * ux + pz * uz).toFixed(1)} latE ${(px * -uz + pz * ux).toFixed(1)}` })() : ''}`)
    if (DIAG_PAR && c.state === 'drive' && settle <= 0 && ap.dbg?.vC > 3) {
      // the drive against its own plan at the car (ap.dbg.vC): phase by the plan's slope aP (m/s², + = braking there)
      const d = ap.dbg, T = rec.trk ??= { brk: [0, 0, 0, 0, 0], acc: [0, 0, 0, 0, 0], flat: [0, 0, 0, 0, 0], onset: [], apex: [], was: false, vp: v }
      const ph = c.brake > 0.05 ? 'brk' : c.throttle < 0.05 ? 'acc' : 'flat', q = T[ph], aAct = (T.vp - v) / DT
      q[0] += DT; q[1] += DT * Math.max(0, 1 - v / d.vC); q[2] += DT * aAct; q[3] += DT * Math.max(0, v - d.vC); q[4] += DT * d.aB
      const on = ph === 'brk'
      { const R = RANGER_PARAMS, m = R.mass, Pw = 0.85 * 117e3, aM = Math.min(4, Pw / (m * Math.max(2, v))) - 0.6125 * R.aeroDragArea * v * v / m - 9.81 * grade / Math.sqrt(1 + grade * grade)
        if (c.throttle > 0.98 && v > 5) { (T.wot ??= []).push([-aAct, aM]) }
        if (Math.abs(c.steer) >= 0.95 * c.steerLimit && c.steerLimit > 0) { T.lockT = (T.lockT ?? 0) + DT; if (!T.lockW) { T.lockN = (T.lockN ?? 0) + 1; (T.lockV ??= []).push(v) }; T.lockW = true } else T.lockW = false
        T.wotG = (T.wotG ?? []); if (c.throttle > 0.98 && v > 5) T.wotG.push([v, -aAct + 9.81 * grade / Math.sqrt(1 + grade * grade)])
        if (process.env.DIAG_PAR === '4' && t > +(process.env.T0 ?? 0) && t < +(process.env.T1 ?? 1e9) && Math.round(t * 60) % 6 === 0) { const P = d.plan; let line = ''; for (let i = 0; i < P.n; i += process.env.PLANX ? 1 : 2) if (P.ss[i] > d.s - 8 && P.ss[i] < d.s + (process.env.PLANX ? +process.env.PLANX : 90)) line += ` ${(P.ss[i] - d.s).toFixed(0)}:${P.sv[i].toFixed(1)}${process.env.PLANX ? `/R${Math.min(999, P.sr[i]).toFixed(0)}/d${P.sd[i].toFixed(2)}/c${P.cx[i].toFixed(1)},${P.cz[i].toFixed(1)}` : ''}`
          console.log(`  t ${t.toFixed(2)} v ${v.toFixed(1)} vC ${d.vC.toFixed(1)} vT ${d.vT.toFixed(1)} brk ${c.brake.toFixed(2)} ff ${(d.ff ?? 0).toFixed(2)} crit ${d.ffS != null ? (d.ffS - d.s).toFixed(0) + 'm@' + d.ffV.toFixed(1) : '-'} a ${(-aAct).toFixed(2)} gr ${(grade * 100).toFixed(0)} |${line}`) }
        if (process.env.DIAG_PAR === '3') {   // follow 4 critical stations: their planned speed and radius every 0.25 s until the car is there
          T.fol ??= []
          if (d.ffS != null && c.brake > 0.05 && T.fol.length < 4 && !T.fol.some(x => x.s === d.ffS) && (T.folDone ?? 0) < 4) { T.fol.push({ s: d.ffS }); T.folDone = (T.folDone ?? 0) + 1 }
          for (const x of T.fol) if (Math.round(t * 60) % 15 === 0) { const P = d.plan; let k = -1; for (let i = 0; i < P.n; i++) if (Math.abs(P.ss[i] - x.s) < 0.01) k = i
            console.log(`  st ${x.s.toFixed(0)} t ${t.toFixed(2)} ahead ${(x.s - d.s).toFixed(1)} sv ${k >= 0 ? P.sv[k].toFixed(2) : '-'} R ${k >= 0 ? P.sr[k].toFixed(1) : '-'} v ${v.toFixed(1)} brk ${c.brake.toFixed(2)} ff ${(d.ff ?? 0).toFixed(2)} ffS ${d.ffS?.toFixed(0)} ffV ${d.ffV?.toFixed(2)}`) }
          T.fol = T.fol.filter(x => x.s > d.s)
        }
        // the feed-forward's critical station: the speed it braked for then, against the plan there when the car arrives
        if (d.ffS != null && c.brake > 0.05 && (d.ff ?? 0) >= c.brake - 0.01) (T.ffq ??= []).push([d.ffS, d.ffV, d.ffS - d.s, v])
        if (T.ffq) while (T.ffq.length && T.ffq[0][0] <= d.s) { const [, v0, dd, vAt] = T.ffq.shift(); (T.ffm ??= []).push([d.vC - v0, dd, vAt]) }
        if (process.env.DIAG_PAR === '2' && Math.round(t * 60) % +(process.env.EVERY ?? 30) === 0 && t > +(process.env.T0 ?? 0) && t < +(process.env.T1 ?? 1e9)) console.log(`  t ${t.toFixed(1)} v ${v.toFixed(1)} vC ${d.vC.toFixed(1)} vT ${d.vT.toFixed(1)} aP ${d.aP.toFixed(2)} ff ${d.ff.toFixed(2)} thr ${c.throttle.toFixed(2)} brk ${c.brake.toFixed(2)} a ${(-aAct).toFixed(2)} aModel ${aM.toFixed(2)} gear ${vs.drivetrain?.mGear ?? vs.drivetrain?.gear} rpm ${Math.round(vs.drivetrain?.engineRPM ?? 0)} grade ${(grade * 100).toFixed(1)} by ${d.thrBy} lat ${d.lat.toFixed(2)} thR ${d.thR.toFixed(3)} k ${d.k.toFixed(4)} steer ${c.steer.toFixed(3)}/${c.steerLimit.toFixed(3)} y ${vs.position.y.toFixed(2)} pyv ${(()=>{ const f = (ds) => { let k = i; const s0 = path[i].s + ds; while (k < path.length - 1 && path[k + 1].s < s0) k++; while (k > 0 && path[k].s > s0) k--; const A = path[k], B = path[Math.min(path.length - 1, k + 1)], u = B.s > A.s ? (s0 - A.s) / (B.s - A.s) : 0; return A.y + (B.y - A.y) * Math.max(0, Math.min(1, u)) }; return [-20, -10, 0, 10, 20, 30].map(f).map(q => q.toFixed(2)).join(',') })()} cR ${Math.round(vs.drivetrain?.coupledRPM ?? 0)} wd ${(vs.wheelDebug ?? []).map(w => `${((w.omega ?? 0) * RANGER_PARAMS.wheelRadius - (w.vLong ?? 0)).toFixed(1)}/${Math.round(w.fn ?? 0)}`).join(' ')}`) }
      if (d.aP > 0.5) { (T.pz ??= []).push(d.aP / d.aB); T.pzA = (T.pzA ?? 0) + DT * aAct; T.pzT = (T.pzT ?? 0) + DT; T.pzP = (T.pzP ?? 0) + DT * d.aP; T.pzB = (T.pzB ?? 0) + DT * d.aB }
      if (on && !T.was) T.onset.push(v - d.vC)
      if (!on && T.was) T.apex.push(v - d.vC)
      T.was = on; T.vp = v
    } else if (rec.trk) { rec.trk.was = false; rec.trk.vp = v }
    if (c.trouble && settle <= 0) {
      const R = ap.dbg?.rNear
      rec.interventions.push({ why: c.trouble, at: [Math.round(vs.position.x), Math.round(vs.position.z)], v: +v.toFixed(1), grade: +(grade * 100).toFixed(1), R: R && isFinite(R) ? Math.round(R) : null, t: +t.toFixed(0) })
      if (DIAG_PAR) console.log(`  intervention seed ${seed}: ${JSON.stringify(rec.interventions.at(-1))}`)
      rec.bandInt[band(grade)]++
      closeStretch()
      ap.resume(40); seat(ap.idx); settle = 1.5; damage.setAll(1); damage.flat.fill(false); damage.publish(P)
      continue
    }
    // Trouble straight off a seat is the seat's, not the driver's: move on 40 m more (sim time still runs, so a spot that
    // keeps failing cannot spin this loop for ever).
    if (c.trouble) { closeStretch(); rec.reseats++; rec.reseatWhy[c.trouble] = (rec.reseatWhy[c.trouble] ?? 0) + 1; t += 0.5; ap.resume(40); seat(ap.idx); damage.setAll(1); damage.flat.fill(false); damage.publish(P); continue }
    // the player's control path (src/vehicle.js, the pad branch)
    vs.throttle = vs.smoothThrottle = c.throttle; vs.brake = vs.smoothBrake = c.brake; vs.handbrake = c.hand
    vs.throttleDemand = Math.max(c.throttle, c.throttleDemand ?? 0)   // DEC-749: the asked pedal, as vehicle.js hands it on
    const lim = P.maxSteerAngle / (1 + v / P.speedSteerRef)
    vs.steerAngle = Math.max(-lim, Math.min(lim, vs.steerAngle + Math.max(-SLEW * DT, Math.min(SLEW * DT, c.steer - vs.steerAngle))))
    vs.wheelSteerAngles = ackermann(vs.steerAngle, P)
    if (P.transmissionType === 'manual') {
      const o = stepClutchAssist(clutch, { pedal: c.clutch, shift: c.shift, throttle: c.throttle }, { rpm: vs.drivetrain.engineRPM ?? 0, shifting: !!vs.drivetrain.shifting }, P, DT)
      vs.clutch = o.clutch; if (o.shiftRequest) vs.shiftRequest = o.shiftRequest
    }
    const pos = vs.position, vel = vs.velocity
    const f = w.props.bushDragForce(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, { x: 0, y: 0, z: 0 })
    if (f.x || f.y || f.z) { const k = DT / P.mass; vel.x += f.x * k; vel.y += f.y * k; vel.z += f.z * k }
    stepPhysics(vs, P, DT, w.queryContacts, w.ctx)
    const hit = readRimStrikes(w.engine, w.chassis, vs.rimForce, DT, vs.rimHazard)
    damage.step(vs, P, DT)
    damage.feedContact(classifyImpactRegion(hit.point, hit.normal), hit.impulse, P.mass, DT, vs.velocity)
    t += DT; settle -= DT
    if (vs.drivetrain.missShift) rec.missShift++
    if (vs.drivetrain.stalled) rec.stalls++
    if (!Number.isFinite(vs.position.x + vs.position.y + vs.position.z)) { rec.interventions.push({ why: 'nan', at: null, t }); ap.resume(40); seat(ap.idx); continue }
    if (t - lastStream > 1) { w.stream(vs.position.x, vs.position.z); lastStream = t }
    if (c.state === 'turn' || c.state === 'stopped') closeStretch()
    else {
      st ??= { legs: [], t: 0, tr: [[0, 0]] }
      st.t += DT
      if (DIAG_PAR) st.tr.push([st.t, st.tr.at(-1)[1] + v * DT, c.state === 'drive' && ap.dbg?.vC > 0 ? ap.dbg.vC : v, grade, v, c.brake > 0.05 ? 0 : c.throttle < 0.05 ? 1 : c.throttle < 0.95 ? 2 : 3, c.brake <= 0.05 ? -1 : c.steerLimit > 0 && Math.abs(c.steer) >= 0.95 * c.steerLimit ? 2 : (ap.dbg?.ff ?? 0) >= c.brake - 0.01 ? 0 : 1, c.brake, ap.dbg?.thrBy ?? -1, ap.dbg?.lat ?? 0, Math.abs(ap.dbg?.thR ?? 0)])
      const q = path[i], L = st.legs.at(-1)
      if (q.e && !JOB) {   // a --job route's one edge is no network edge: no par
        const A = arcOf(q.e), s = A[q.ei], end = (e, ed) => ed === 0 ? arcOf(e).at(-1) : 0
        if (!L || L.e !== q.e || L.ed !== q.ed) {
          if (L) L.s1 = end(L.e, L.ed)
          st.legs.push({ e: q.e, ed: q.ed, s0: L ? end(q.e, 1 - q.ed) : s, s1: s })
        } else L.s1 = s
      }
    }
    for (const n of nodes) {
      const d = Math.hypot(n.x - vs.position.x, n.z - vs.position.z), hd = Math.atan2(vs.velocity.x, vs.velocity.z)
      if (d < NODE_R) {
        n.p ??= { seed, at: [Math.round(n.x), Math.round(n.z)], deg: n.deg, t0: +t.toFixed(1), s: 0, vIn: +v.toFixed(1), vMin: 99, stopS: 0, offS: 0, near: 99, hd, trouble: [] }
        const q = n.p; q.s += DT; q.near = Math.min(q.near, d); if (v < 0.5) q.stopS += DT; if (!deck(vs.position.x, vs.position.z)) q.offS += DT
        if (v < q.vMin) { q.vMin = v; q.rNear = ap.dbg?.rNear; q.vT = ap.vT; q.lock = Math.abs(c.steer) > 0.95 * c.steerLimit }
        if (c.state !== 'drive' && q.trouble.at(-1) !== c.state) q.trouble.push(c.state)
      } else if (n.p) {
        const q = n.p; n.p = null
        if (q.near < 25) { const f1 = x => +x.toFixed(1), { hd: h0, ...o } = q; (rec.passages ??= []).push({ ...o, s: f1(q.s), vMin: f1(q.vMin), vOut: f1(v), stopS: f1(q.stopS), offS: f1(q.offS), near: f1(q.near), rNear: f1(q.rNear ?? 0), vT: f1(q.vT), turn: Math.round(Math.atan2(Math.sin(hd - h0), Math.cos(hd - h0)) * 180 / Math.PI) }) }
      }
    }
    // book-keeping
    // BUG-324: the pedals' switching while driving. A pedal is ON above PED_ON. A swap = the pressed pedal changes from
    // throttle to brake or back (a coast between them included); fast = a swap within 0.5 s of the one before (the strobe);
    // near-flip = the share of the time within 1.5 m/s of its target speed that falls within 1 s of a swap.
    if (c.state === 'drive' && !ap.detouring) {
      const P2 = rec.ped, thr = c.throttle > PED_ON, brk = c.brake > PED_ON, ped = brk ? 'b' : thr ? 't' : null
      if (brk && !brkWas) P2.brkOn++
      if (thr && !thrWas) P2.thrOn++
      if (ped && pedLast && ped !== pedLast) { P2.swap++; if (t - swapT < 0.5) P2.fast++; if (process.env.SOAK_SWAPS) console.log(`  swap t ${t.toFixed(2)} ${pedLast}>${ped} after ${(t - swapT).toFixed(2)} s v ${v.toFixed(1)}/${ap.vT.toFixed(1)} thr ${c.throttle.toFixed(2)} brk ${c.brake.toFixed(2)} grade ${(grade * 100).toFixed(1)} R ${ap.dbg?.rNear?.toFixed(0)}`); swapT = t }
      if (ped) pedLast = ped
      brkWas = brk; thrWas = thr
      if (Math.abs(ap.vT - v) < 1.5) { P2.nearS += DT; if (t - swapT < 1) P2.nearFlipS += DT }
    }
    rec.bandKm[band(grade)] += v * DT / 1000
    rec.topV = Math.max(rec.topV, v)
    if (c.state === 'drive' && !ap.detouring) {
      rec.vSum += v; rec.vTSum += ap.vT; rec.n++
      if (rec.n % 6 === 0) rec.lat.push(Math.abs(ap.lat))
      if (Math.abs(ap.lat) > rec.latWorst.lat) rec.latWorst = { lat: +Math.abs(ap.lat).toFixed(2), at: [Math.round(vs.position.x), Math.round(vs.position.z)], v: +v.toFixed(1), R: Math.round(ap.dbg?.rNear ?? 0), grade: +(grade * 100).toFixed(1), t: Math.round(t) }
    }
    // BUG-323: off the deck = off the pavement, a junction pad included (it was |lateral from the route| > halfWidth, which
    // counted a truck crossing a 23 m pad as off). The default's number changes, its driving does not.
    const off = !deck(vs.position.x, vs.position.z)
    if (off) rec.offDeckS += DT
    if (off && AT && Math.hypot(vs.position.x - AT[0], vs.position.z - AT[1]) < 30) rec.offDeckAtS += DT
    if (process.env.SOAK_OFFDECK && off && Math.round(t * 60) % 15 === 0) console.log(`  off deck t ${t.toFixed(1)} ${c.state} v ${v.toFixed(1)} latC ${(ap.lat + ap.offset).toFixed(2)} lane ${ap.offset.toFixed(2)} R ${ap.dbg?.rNear?.toFixed(0)} steer ${vs.steerAngle.toFixed(2)} at (${vs.position.x.toFixed(0)}, ${vs.position.z.toFixed(0)})`)
    // FEAT-386: error from the lane centre (not from the line it chose: a cut bend counts), spins, lateral g
    if (c.state === 'drive' && !ap.detouring && rec.n % 6 === 0) {
      const e = Math.abs(ap.lat + ap.offset - ap.lane)
      const Rn = ap.dbg?.rNear ?? Infinity
      if (boreAt(path[i])) rec.laneBore.push(e); else if (Rn < 60) rec.laneBend.push(e); else if (Rn > 200) { rec.laneStraight.push(e); if (process.env.DIAG && e > 1.4) console.log(`DIAG t ${t.toFixed(1)} e ${e.toFixed(2)} lat ${ap.lat.toFixed(2)} off ${ap.offset.toFixed(2)} v ${v.toFixed(1)} steer ${vs.steerAngle.toFixed(3)} yaw ${vs.angularVelocity.y.toFixed(3)} at ${vs.position.x.toFixed(0)},${vs.position.z.toFixed(0)}`) }
      rec.gLat.push(Math.abs(vs.angularVelocity.y * v) / 9.81)
      // DEC-690: where it is (junction ±30 m of a junction mark, portal ±30 m of a bore's end, hairpin R < 30, sweeper
      // 30–200, straight > 200 m: the ROAD's bend, so a racing line that straightens a bend is not a straight) and what it does there: a lane VIOLATION is the body over the centreline (the left side,
      // half the body width 0.83 m, left of it); the commanded steer's rate and the brake g per context.
      const ctx = context(i, ap.dbg?.rRoad ?? Rn), C = rec.ctx[ctx] ??= { s: 0, viol: 0, ent: 0, lane: [], steerRate: [], brakeG: [], was: false }
      if (process.env.DIAG_J && ctx === 'junction') {   // one line per junction: what the driver did within 30 m of it
        let m = null; for (let k = Math.max(0, i - 40); k < Math.min(route.path.length, i + 40) && !m; k++) if (route.path[k].turn !== undefined && Math.abs(route.path[k].s - route.path[i].s) < 30) m = route.path[k]
        if (m) { const J = (rec.jd ??= new Map()).get(m) ?? { turn: m.turn, arcR: m.arcR ?? null, at: [Math.round(m.x), Math.round(m.z)], vMax: 0, vMin: 99, vTmin: 99, rMin: 1e9, steerMax: 0, viol: 0, offMin: 9, offMax: -9, latMax: 0 }; rec.jd.set(m, J)
          J.vMax = Math.max(J.vMax, v); J.vMin = Math.min(J.vMin, v); J.vTmin = Math.min(J.vTmin, ap.vT); J.rMin = Math.min(J.rMin, Math.round(Rn)); J.steerMax = Math.max(J.steerMax, +steerRate.toFixed(2)); if (ap.lat + ap.offset < 0.83) J.viol += 0.1; J.offMin = Math.min(J.offMin, +ap.offset.toFixed(2)); J.offMax = Math.max(J.offMax, +ap.offset.toFixed(2)); J.latMax = Math.max(J.latMax, +Math.abs(ap.lat).toFixed(2)) }
      }
      const viol = ap.lat + ap.offset < 0.83 && settle < -1.5   // not the 3 s after a seat (it is seated on the centreline)
      C.s += 6 * DT; if (viol) C.viol += 6 * DT; if (viol && !C.was) { C.ent++; if (process.env.DIAG_V) console.log(`  V seed ${seed} t ${t.toFixed(1)} ${ctx} at (${vs.position.x.toFixed(0)}, ${vs.position.z.toFixed(0)}) v ${v.toFixed(1)} R ${Rn.toFixed(0)} line ${ap.offset.toFixed(2)} err ${ap.lat.toFixed(2)} bore ${boreAt(path[i])}`) } C.was = viol
      C.lane.push(e); C.steerRate.push(steerRate)
      if (c.brake > PED_ON && v > 3 && v6 > v) C.brakeG.push((v6 - v) / (6 * DT) / 9.81)
      if (P.transmissionType === 'manual' && v > 8) (c.brake > PED_ON ? rec.rpmBrk : rec.rpmDrive).push(vs.drivetrain.engineRPM ?? 0)   // DEC-699: the power band
      v6 = v
    }
    if (c.state === 'drive' && !ap.detouring) { rec.thrMax = Math.max(rec.thrMax, c.throttle); if (c.throttle > 0.98) rec.thrFullS += DT }
    // FEAT-388 (DEC-699): apexes, line error and oscillation. A corner is a run of road |κ| > 1/60 at the car (the
    // centreline's signed curvature over ±10 m, + = left); its apex the tightest point. At the apex: the body's and the
    // line's offset toward the INSIDE (+ = inside, m). Inside every corner the body's error from its line (RMS), split
    // left / right. Oscillation: the steer's high-pass (steer − its 0.4 s mean) at v > 12 m/s, its RMS per 2 s window.
    if (c.state === 'drive' && !ap.detouring && settle < -1.5) {
      const kc = kAt(i), dir = Math.sign(kc), latC = ap.lat + ap.offset
      if (Math.abs(kc) > 1 / 60) {
        cor ??= { dir, kMax: 0 }
        const L = rec.lineErr[dir > 0 ? 'L' : 'R']; L.push(ap.lat)
        if (Math.abs(kc) > cor.kMax && dir === cor.dir) Object.assign(cor, { kMax: Math.abs(kc), body: -dir * latC, line: -dir * ap.offset, v, at: [Math.round(vs.position.x), Math.round(vs.position.z)], t: +t.toFixed(1) })
      } else if (cor) { if (cor.body !== undefined) rec.apex.push(cor); cor = null }
      if (v > 12) {
        hpM += (vs.steerAngle - hpM) * DT / 0.4; const hp = vs.steerAngle - hpM, hy = vs.angularVelocity.y - (yM += (vs.angularVelocity.y - yM) * DT / 0.4)
        win.s += hp * hp; win.y += hy * hy; win.n++
        // reversals: a steer extreme is booked once the wheel has come back 0.015 rad from it; four within 2.5 s (two
        // whole cycles, ≥ 0.8 Hz) is an oscillation, its time counted while it lasts
        const sa = vs.steerAngle
        if (rv.dir >= 0 ? sa > rv.ext : sa < rv.ext) rv.ext = sa
        else if (Math.abs(sa - rv.ext) > 0.015) { rv.t.push(t); if (rv.t.length > 4) rv.t.shift(); rv.dir = rv.dir >= 0 ? -1 : 1; rv.ext = sa }
        if (rv.t.length === 4 && t - rv.t[0] < 2.5 && t - rv.t[3] < 0.8) { rec.oscS += DT; if (!rv.on) { rec.oscN++; if (process.env.DIAG_OSC) console.log(`  osc seed ${seed} t ${t.toFixed(1)} v ${v.toFixed(1)} at (${vs.position.x.toFixed(0)}, ${vs.position.z.toFixed(0)}) R ${Math.round(1 / Math.max(1e-6, Math.abs(kc)))} steer ${sa.toFixed(3)}`) } rv.on = true } else rv.on = false
        if (win.n >= 120) { const r = Math.sqrt(win.s / win.n), ry = Math.sqrt(win.y / win.n); rec.osc.push(r); if (r > (rec.oscWorst?.r ?? 0)) rec.oscWorst = { seed, r: +r.toFixed(4), yaw: +ry.toFixed(3), v: +v.toFixed(1), t: +t.toFixed(1), at: [Math.round(vs.position.x), Math.round(vs.position.z)] }; win = { s: 0, y: 0, n: 0 } }
      }
    } else if (cor) cor = null
    steerRate = Math.max(steerRate * 0.9, Math.abs(c.steer - steerPrev) / DT); steerPrev = c.steer
    const q = vs.quaternion, fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y))
    const slip = v > 4 ? Math.acos(Math.min(1, Math.abs(vs.velocity.x * fx + vs.velocity.z * fz) / (v * Math.hypot(fx, fz)))) : 0
    if (slip > 30 * Math.PI / 180 && !spinning) rec.spins++
    // FEAT-388: braking g (the speed's fall per step while braking), countersteer (the wheel against the yaw)
    if (c.brake > PED_ON && v > 3 && vPrev > v) rec.gBrake.push((vPrev - v) / DT / 9.81)
    if (c.throttle > PED_ON && v > 1 && v > vPrev) rec.gAcc.push((v - vPrev) / DT / 9.81)
    if (v > 8 && Math.abs(vs.angularVelocity.y) > 0.15 && vs.steerAngle * vs.angularVelocity.y < 0 && Math.abs(vs.steerAngle) > 0.01) rec.counterS += DT
    vPrev = v
    spinning = slip > 20 * Math.PI / 180
    if (rec.n % 600 === 1) { const top = w.road.sampleRoadTopY(path[i].x, path[i].z); if (top != null) rec.yErr.push(Math.abs(top - path[i].y)) }
  }
  closeStretch()
  if (rec.jd) for (const J of rec.jd.values()) console.log(`  J seed ${seed} ${JSON.stringify({ ...J, vMax: +J.vMax.toFixed(1), vMin: +J.vMin.toFixed(1), vTmin: +J.vTmin.toFixed(1), viol: +J.viol.toFixed(1) })}`)
  rec.km = +(ap.dist / 1000).toFixed(2); rec.simS = +t.toFixed(0); rec.junctions = route.junctions
  rec.tireWear = +((tire0 - TIRE_IDS.reduce((a, id) => a + damage.condition[id], 0)) / 4 / Math.max(0.01, rec.km) * 100).toFixed(3)   // % of a tire per km
  w.dispose()
  return rec
}

if (MGATE) {
  let bad = 0
  for (const seed of MSEEDS) {
    const runs = [['automatic', {}], ['manual, assist off', { box: 'm5odr1', assist: false }]]
    let vAuto = null
    for (const [name, cfg] of runs) {
      const r = await soakSeed(seed, cfg), meanV = r.vSum / Math.max(1, r.n)
      vAuto ??= meanV
      const dv = Math.abs(meanV - vAuto) / vAuto
      const ok = r.km >= MKM - 0.01 && !r.interventions.length && !r.reseats && !r.stalls && !r.missShift && dv <= MTOL
      if (!ok) bad++
      console.log(`  ${ok ? '✓' : '✗'} seed ${seed} ${name}: ${r.km.toFixed(2)} km in ${r.simS} s, mean ${(meanV * 3.6).toFixed(1)} km/h (${(dv * 100).toFixed(1)} % off the automatic, ≤ ${MTOL * 100} %), ` +
        `${r.interventions.length} interventions${r.interventions.length ? ` (${r.interventions.map(i => i.why).join(', ')})` : ''}, ${r.reseats} reseats, ${r.stalls} stall steps, ${r.missShift} missed shifts`)
    }
  }
  console.log(`drive-ai-manual gate: ${bad ? `${bad} FAILURE(S)` : 'PASS'}`)
  process.exit(bad ? 1 : 0)
}
if (PROFILES) {
  const runs = [['today', null], ...Object.entries(PRESETS), ...(PROF ? [[`s${PROF.skill}/p${PROF.pace}`, PROF]] : [])]
  const f = (x, d = 1) => x.toFixed(d)
  console.log(`profiles over seeds ${seeds.join(', ')}, ${KM} km each`)
  console.log(`profile          mean  max km/h | line p50/p99 m | lane straight p99 | lane bend p50/p99 | lane bore p50/p99 | off-deck s (at ${AT}) | trouble (int/spin/rejoin/rev) | lat g p99/max | brake/accel g p99 | counter s | pedals /km swap/fast/brk/thr near-flip | time/par (rank, S ≤ ${RANK_THRESHOLDS_DEFAULT.S})`)
  for (const [name, prof] of runs) {
    if (arg('rows') && !arg('rows').split(',').some(r => name.startsWith(r))) continue   // --rows=bad,today: only those
    const rs = []
    for (const seed of seeds) rs.push(await soakSeed(seed, { prof }))
    const cat = k => rs.flatMap(r => r[k]), n = rs.reduce((a, r) => a + r.n, 0), vS = rs.reduce((a, r) => a + r.vSum, 0)
    const lat = cat('lat'), bend = cat('laneBend'), bore = cat('laneBore'), g = cat('gLat'), str = cat('laneStraight'), gb = cat('gBrake'), ga = cat('gAcc')
    const int = rs.reduce((a, r) => a + r.interventions.length, 0), spins = rs.reduce((a, r) => a + r.spins, 0)
    const rej = rs.reduce((a, r) => a + (r.manoeuvres.rejoin ?? 0), 0), rev = rs.reduce((a, r) => a + (r.manoeuvres.reverse ?? 0), 0)
    const why = rs.flatMap(r => r.interventions.map(i => i.why))
    console.log(`${name.padEnd(16)} ${f(vS / Math.max(1, n) * 3.6).padStart(5)} ${f(Math.max(...rs.map(r => r.topV)) * 3.6).padStart(5)}      | ${f(pct(lat, 0.5), 2)}/${f(pct(lat, 0.99), 2)}      | ${f(pct(str, 0.99), 2)} (${str.length}) | ${f(pct(bend, 0.5), 2)}/${f(pct(bend, 0.99), 2)} (${bend.length})   | ${f(pct(bore, 0.5), 2)}/${f(pct(bore, 0.99), 2)} (${bore.length}) | ${f(rs.reduce((a, r) => a + r.offDeckS, 0)).padStart(6)} (${f(rs.reduce((a, r) => a + r.offDeckAtS, 0))})  | ${int}/${spins}/${rej}/${rev}${why.length ? ` (${why.join(', ')})` : ''} | ${f(pct(g, 0.99), 2)}/${f(Math.max(0, ...g), 2)} | ${f(pct(gb, 0.99), 2)}/${f(pct(ga, 0.99), 2)} | ${f(rs.reduce((a, r) => a + r.counterS, 0))} | ${pedStr(rs)}  ${rs.map(r => r.km).join('+')} km | ${f(rs.reduce((a, r) => a + r.driveT, 0) / Math.max(1e-9, rs.reduce((a, r) => a + r.parT, 0)), 3)} (${rankBand(rs.reduce((a, r) => a + r.driveT, 0) / Math.max(1e-9, rs.reduce((a, r) => a + r.parT, 0)), RANK_THRESHOLDS_DEFAULT)}) ${rs.map(r => f(r.driveT / Math.max(1e-9, r.parT), 3)).join('/')}`)
    // DEC-690: the throttle's ceiling and the lane by context (s driven · s over the centreline / times · lane p99 m ·
    // commanded steer rate p99 rad/s · brake g p99)
    const cx = ['straight', 'sweeper', 'hairpin', 'junction', 'portal'].map(k => {
      const C = rs.map(r => r.ctx[k]).filter(Boolean), S = q => C.reduce((a, c) => a + c[q], 0), A = q => C.flatMap(c => c[q])
      return `${k} ${f(S('s'), 0)}s ${f(S('viol'))}s/${S('ent')} ${f(pct(A('lane'), 0.99), 2)} ${f(pct(A('steerRate'), 0.99), 2)} ${f(pct(A('brakeG'), 0.99), 2)}`
    })
    // DEC-699: apexes (inside offset p50 of body / line, m; apexes with the body left of the centreline / over the outside
    // lane), RMS body−line in corners, the steer oscillation (2 s RMS of its high-pass, p99 / worst, mrad)
    const ap = cat('apex'), side = (d, tight) => { const A = ap.filter(a => a.dir === d && (tight ? 1 / a.kMax < 30 : 1 / a.kMax >= 30)); return `${A.length} body ${f(pct(A.map(a => a.body), 0.5), 2)} line ${f(pct(A.map(a => a.line), 0.5), 2)} outside-lane ${A.filter(a => a.body < 0).length}` }
    const rms = a => Math.sqrt(a.reduce((x, y) => x + y * y, 0) / Math.max(1, a.length)), osc = cat('osc'), ow = rs.map(r => r.oscWorst).filter(Boolean).sort((a, b) => b.r - a.r)[0]
    console.log(`${''.padEnd(16)} apex R<30 L ${side(1, true)} · R ${side(-1, true)} | R30-60 L ${side(1, false)} · R ${side(-1, false)} | line rms L ${f(rms(rs.flatMap(r => r.lineErr.L)), 2)} R ${f(rms(rs.flatMap(r => r.lineErr.R)), 2)} | osc ${rs.reduce((a, r) => a + r.oscN, 0)} × ${f(rs.reduce((a, r) => a + r.oscS, 0))} s, hp p99 ${f(pct(osc, 0.99) * 1000)} worst ${f((ow?.r ?? 0) * 1000)} mrad ${JSON.stringify(ow)}`)
    const rb = cat('rpmBrk'), rd = cat('rpmDrive'), band = a => f(a.filter(r => r >= 3000 && r <= 5500).length / Math.max(1, a.length) * 100, 0)
    if (rb.length || rd.length) console.log(`${''.padEnd(16)} rpm (v > 8 m/s) braking p10/p50 ${f(pct(rb, 0.1), 0)}/${f(pct(rb, 0.5), 0)}, ${band(rb)} % in 3000-5500 · driving p50 ${f(pct(rd, 0.5), 0)}, ${band(rd)} % in band · missed shifts ${rs.reduce((a, r) => a + r.missShift, 0)} stall steps ${rs.reduce((a, r) => a + r.stalls, 0)}`)
    if (process.env.DIAG_APEX) for (const a of ap) console.log(`  apex ${a.dir > 0 ? "L" : "R"} R ${(1 / a.kMax).toFixed(0)} body ${a.body.toFixed(2)} line ${a.line.toFixed(2)} v ${a.v.toFixed(1)} t ${a.t} at ${a.at}`)
    const us = cat('stepUs')
    if (DIAG_PAR) { const P = {}; for (const r of rs) for (const c in r.parSplit ?? {}) { P[c] ??= [0, 0]; P[c][0] += r.parSplit[c][0]; P[c][1] += r.parSplit[c][1] }
      const K = { brk: [0, 0, 0, 0, 0], acc: [0, 0, 0, 0, 0], flat: [0, 0, 0, 0, 0] }, on = [], apx = []
      for (const r of rs) if (r.trk) { for (const c in K) for (let i = 0; i < 5; i++) K[c][i] += r.trk[c][i]; on.push(...r.trk.onset); apx.push(...r.trk.apex) }
      console.log(`${''.padEnd(16)} vs its plan at the car by pedal: brk / coast / thr (s, s lost under the plan, mean decel m/s² / mean overspeed m/s / brake budget m/s²): ${Object.entries(K).map(([c, q]) => `${c} ${f(q[0])} ${f(q[1])} ${f(q[2] / q[0], 2)}/${f(q[3] / q[0], 2)}/${f(q[4] / q[0], 2)}`).join(' · ')} | v − plan at brake pedal on p10/p50/p90 ${f(pct(on, 0.1), 2)}/${f(pct(on, 0.5), 2)}/${f(pct(on, 0.9), 2)} (${on.length}), at pedal off ${f(pct(apx, 0.1), 2)}/${f(pct(apx, 0.5), 2)}/${f(pct(apx, 0.9), 2)}`)
      const L = rs.reduce((a, r) => (r.planLim && (a.t += r.planLim.t, a.t0 += r.planLim.t0, a.par += r.planLim.par), a), { t: 0, t0: 0, par: 0 })
      const pz = rs.flatMap(r => r.trk?.pz ?? []), sum = k => rs.reduce((a, r) => a + (r.trk?.[k] ?? 0), 0)
      const wot = rs.flatMap(r => r.trk?.wot ?? []), wa = wot.reduce((a, w) => a + w[0], 0), wm = wot.reduce((a, w) => a + w[1], 0)
      const lv = rs.flatMap(r => r.trk?.lockV ?? [])
      console.log(`${''.padEnd(16)} steer at ≥ 0.95 of its limit (the full-lock ease-off): ${rs.reduce((a, r) => a + (r.trk?.lockN ?? 0), 0)} times, ${f(rs.reduce((a, r) => a + (r.trk?.lockT ?? 0), 0))} s, entry v p50/p90 ${f(pct(lv, 0.5))}/${f(pct(lv, 0.9))} m/s`)
      const bins = Array.from({ length: 24 }, () => [0, 0]); for (const r of rs) for (const [vv, aa] of r.trk?.wotG ?? []) { const b = bins[Math.min(23, Math.floor(vv / 2))]; b[0] += aa; b[1]++ }
      const curve = []; for (let i = 0; i < 24; i++) curve.push(bins[i][1] > 30 ? bins[i][0] / bins[i][1] : i ? curve[i - 1] : 3)
      const LM = { t: 0, par: 0 }; for (const r of rs) for (const [tr, pT] of r.stretches ?? []) { const x = {}; planLimit(x, tr, pT, curve); LM.t += x.planLim.t; LM.par += pT }
      // the drive against the feasible plan (vC under the measured full-throttle forward pass): seconds lost, and the gap
      // v_feasible − v opened (m/s summed over its rises), by pedal: brake / coast / part throttle / full throttle
      const G4 = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], GB = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], PT = Array.from({ length: 6 }, () => [0, 0, 0]), CV = Array.from({ length: 8 }, () => [0, 0, 0]), OV = [], EP = { pre: 0, n: 0 }
      for (const r of rs) for (const [tr] of r.stretches ?? []) {
        let vf = tr[1]?.[4] ?? 0, gap = 0
        for (let i = 1; i < tr.length; i++) {
          const ds = tr[i][1] - tr[i - 1][1], gr = tr[i][3], q = G4[tr[i][5] ?? 3]
          vf = Math.min(Math.max(0.5, tr[i][2]), Math.sqrt(Math.max(0.25, vf * vf + 2 * (curve[Math.min(23, Math.floor(vf / 2))] - 9.81 * gr / Math.sqrt(1 + gr * gr)) * ds)))
          const vv = Math.max(0.5, tr[i][4]), g2 = vf - vv
          q[0] += tr[i][0] - tr[i - 1][0]; q[1] += ds / vv - ds / vf; if (g2 > gap) q[2] += g2 - gap
          const b = GB[tr[i][6]]; if (b) { b[0] += tr[i][0] - tr[i - 1][0]; b[1] += ds / vv - ds / vf; if (g2 > gap) b[2] += g2 - gap; b[3] += (tr[i][0] - tr[i - 1][0]) * tr[i][7] }
          if (tr[i][5] === 2 && tr[i][8] === 2) { const q2 = CV[Math.min(7, Math.floor(tr[i][4] / 5))]; q2[0] += tr[i][0] - tr[i - 1][0]; q2[1] += ds / vv - ds / vf; q2[2] += (tr[i][0] - tr[i - 1][0]) * (tr[i][9] ?? 0) }
          if (tr[i][5] === 2 && tr[i][8] === 4) OV.push(tr[i][10] ?? 0)
          if (tr[i][5] === 2) { const b = PT[tr[i][8]] ?? PT[5]; b[0] += tr[i][0] - tr[i - 1][0]; b[1] += ds / vv - ds / vf; if (g2 > gap) b[2] += g2 - gap }
          if (tr[i][5] === 0 && tr[i - 1][5] !== 0) { EP.pre += g2; EP.n++ }
          gap = g2
        }
      }
      const ffm = rs.flatMap(r => r.trk?.ffm ?? []), near = ffm.filter(x => x[1] < 40), far = ffm.filter(x => x[1] >= 80)
      console.log(`${''.padEnd(16)} feed-forward's critical station, plan there on arrival − the speed braked for (m/s) p10/p50/p90: all ${f(pct(ffm.map(x => x[0]), 0.1), 2)}/${f(pct(ffm.map(x => x[0]), 0.5), 2)}/${f(pct(ffm.map(x => x[0]), 0.9), 2)} (${ffm.length} frames) · < 40 m ${f(pct(near.map(x => x[0]), 0.5), 2)} (${near.length}) · ≥ 80 m ${f(pct(far.map(x => x[0]), 0.5), 2)} (${far.length}) · distance p50 ${f(pct(ffm.map(x => x[1]), 0.5))} m`)
      console.log(`${''.padEnd(16)} braking by source (s, s lost, gap opened m/s, mean pedal): ${['feed-forward', 'speed loop', 'full lock'].map((k, i) => `${k} ${f(GB[i][0])} ${f(GB[i][1])} ${f(GB[i][2], 0)} ${f(GB[i][3] / Math.max(1e-9, GB[i][0]), 2)}`).join(' · ')} | gap at pedal on: mean ${f(EP.pre / Math.max(1, EP.n), 2)} m/s over ${EP.n}`)
      console.log(`${''.padEnd(16)} part throttle by what held it (s, s lost, gap opened m/s): ${['loop', 'travel', 'circle', 'foot', 'oversteer', '?'].map((k, i) => `${k} ${f(PT[i][0])} ${f(PT[i][1])} ${f(PT[i][2], 0)}`).join(' · ')}`)
      console.log(`${''.padEnd(16)} circle-held throttle by 5 m/s bin (s, s lost, mean lateral g): ${CV.map((q, i) => `${i * 5}: ${f(q[0])} ${f(q[1])} ${f(q[2] / Math.max(1e-9, q[0]) / 9.81, 2)}`).join(' · ')}`)
      console.log(`${''.padEnd(16)} oversteer lift: rear slip angle p10/p50/p90 ${f(pct(OV, 0.1), 3)}/${f(pct(OV, 0.5), 3)}/${f(pct(OV, 0.9), 3)} rad (${OV.length} samples)`)
      console.log(`${''.padEnd(16)} vs the feasible plan (s, s lost, gap opened m/s): ${['brake', 'coast', 'part thr', 'full thr'].map((k, i) => `${k} ${f(G4[i][0])} ${f(G4[i][1])} ${f(G4[i][2], 0)}`).join(' · ')}`)
      console.log(`${''.padEnd(16)} plan-limit time/par with the truck's measured full-throttle accel: ${f(LM.t / Math.max(1e-9, LM.par), 3)} · accel by 2 m/s bin from 6 m/s: ${curve.slice(3, 18).map(a => f(a, 2)).join(' ')}`)
      console.log(`${''.padEnd(16)} full throttle (v > 5): ${f(wot.length * DT)} s, mean accel ${f(wa / Math.max(1, wot.length), 2)} vs the plan-limit model's ${f(wm / Math.max(1, wot.length), 2)} m/s² (ratio ${f(wa / Math.max(1e-9, wm), 2)})`)
      console.log(`${''.padEnd(16)} plan-limit time/par ${f(L.t / Math.max(1e-9, L.par), 3)} (the plan as is, no power limit: ${f(L.t0 / Math.max(1e-9, L.par), 3)}) · plan braking zones ${f(sum('pzT'))} s: plan decel ${f(sum('pzP') / Math.max(1e-9, sum('pzT')), 2)} vs budget ${f(sum('pzB') / Math.max(1e-9, sum('pzT')), 2)} m/s² (aP/aB p50/p90 ${f(pct(pz, 0.5), 2)}/${f(pct(pz, 0.9), 2)}), the car's ${f(sum('pzA') / Math.max(1e-9, sum('pzT')), 2)}`)
      console.log(`${''.padEnd(16)} vs par's reference (s ref → s drive, ×PAR_SLACK = par): ${Object.entries(P).map(([c, [a, b]]) => `${c} ${f(a)} → ${f(b)} (${f(b / a / 1.495, 3)})`).join(' · ')}`) }
    console.log(`${''.padEnd(16)} thr max ${f(Math.max(...rs.map(r => r.thrMax)), 2)} full ${f(rs.reduce((a, r) => a + r.thrFullS, 0))}s | ${cx.join(' | ')} | step µs p50/p99 ${f(pct(us, 0.5))}/${f(pct(us, 0.99))}`)
  }
  process.exit(0)
}
const all = []
for (const seed of seeds) {
  const r = await soakSeed(seed)
  const lat = r.lat, us = r.stepUs
  const line = { seed, km: r.km, simS: r.simS, buildS: r.buildS, junctions: r.junctions, bandKm: r.bandKm.map(x => +x.toFixed(2)), bandInt: r.bandInt,
    interventions: r.interventions, manoeuvres: r.manoeuvres, reseats: r.reseats, reseatWhy: r.reseatWhy, missShift: r.missShift, stalls: r.stalls, topV: +r.topV.toFixed(1), meanV: +(r.vSum / Math.max(1, r.n)).toFixed(1), meanPlan: +(r.vTSum / Math.max(1, r.n)).toFixed(1),
    lat: { med: +pct(lat, 0.5).toFixed(2), p99: +pct(lat, 0.99).toFixed(2), worst: +Math.max(0, ...lat).toFixed(2) }, offDeckS: +r.offDeckS.toFixed(1), latWorst: r.latWorst,
    tireWearPctPerKm: r.tireWear, stepUs: { med: +pct(us, 0.5).toFixed(1), p99: +pct(us, 0.99).toFixed(1), worst: r.worstStep },
    pathYErr: +pct(r.yErr, 0.5).toFixed(2), pedals: pedStr([r]) }
  if (PASS) for (const p of r.passages ?? []) console.log('P ' + JSON.stringify(p))
  all.push(line)
  console.log(JSON.stringify(line))
  if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); appendFileSync(OUT, JSON.stringify(line) + '\n') }
}
if (GATE) {
  const r = all[0], ok = r.interventions.length === 0 && r.lat.p99 < 3.5 && r.offDeckS === 0 && r.km >= KM - 0.01
  console.log(`drive-ai gate: ${r.km} km, ${r.interventions.length} interventions, lateral p99 ${r.lat.p99} m (worst ${r.lat.worst}), ${r.offDeckS} s off the deck, step ${r.stepUs.med} µs median — ${ok ? 'PASS' : 'FAIL'}`)
  let self = ''
  try { self = execFileSync('node', [fileURLToPath(new URL('../src/autopilot.js', import.meta.url))], { encoding: 'utf8' }) } catch (e) { self = (e.stdout ?? '') + 'FAIL' }
  console.log(self.trim())
  process.exit(ok && /PASS$/.test(self.trim()) ? 0 : 1)
}
const sum = (k, i) => all.reduce((a, r) => a + r[k][i], 0)
console.log('band       km     interventions  km/intervention')
for (let i = 0; i < 4; i++) { const km = sum('bandKm', i), n = sum('bandInt', i); console.log(`${BAND_NAMES[i].padEnd(8)} ${km.toFixed(1).padStart(6)}  ${String(n).padStart(6)}         ${n ? (km / n).toFixed(1) : '∞ (none)'}`) }
