// GATE (FEAT-62): scenarios — the run rules, the leaderboard, and the authored poses vs the real road.
//
// Two halves:
//   A. RULES (pure, fast). src/scenario.js + src/leaderboard.js on synthetic lines:
//      1. a line counts only when crossed FORWARDS, and only inside its half-width (judged at the
//         crossing point, not at either sample);
//      2. countdown holds, then GO starts the clock at zero; the clock runs on update(dt) only;
//      3. gates in any order; finishing with every gate is a valid time and lands on the board,
//         finishing with one missed is a time with no board entry;
//      4. restart is a clean sheet (gates, clock, result);
//      5. the board keeps fastest-first, caps its size, reports rank + new best, and drops junk a
//         store hands back (the save-file hook treats load() as untrusted).
//   B. WORLD (heavy). Every pose in data/scenarios.js — spawn, start, gates, finish — is re-checked
//      against the road the game builds for that seed with the CURRENT params: on the road
//      (debugSampleAt hit), within POSE_LAT_M of the centerline, and facing along it. The poses are
//      plain world coordinates; a router or param change that moves the road fails here instead of
//      leaving gates standing in a field. Fix by re-extracting the poses, never by loosening this.
//      A `storyRoads` trial (FEAT-381) is checked on the road main.js _holdStoryRoads builds: the story region at the seed's
//      spawn + buildBossWorld with no POIs, and every pose must sit on the boss road itself.
//   C. CIRCUITS (FEAT-363, inside B's world). The loop is stitched from the road graph through the gates in order
//      and must close; every gate and both grids face the lap direction (signed, not |cos|) in BOTH directions, each
//      grid sits just behind the line; laps are driven along that centerline: 3, 5 and 7 laps in both directions end
//      exactly on the Nth line crossing; a lap round a skipped gate is voided, and driving it the wrong way counts nothing.
//   GPS (FEAT-363, DEC-645). The guide target (ScenarioSystem.nextGate, what main.js hands gps.js): a trial's is the first
//      gate not yet passed, then the finish; a circuit's is the next gate in driving order, in both directions, and moves
//      on just as each is passed; and the GPS line the game plans from just past each gate (main.js _planFromTruck's
//      options) runs FORWARD round the loop to the next one, the length of the loop between them, never the other way.
import * as THREE from 'three'
import { crossedLine, ScenarioSystem, COUNTDOWN_S, GATE_SLACK_M, CIRCUIT_LAPS } from '../src/scenario.js'
import { buildGraphAdj, graphDijkstra, MissionSystem, joinLegs } from '../src/mission.js'
import { roadOrigin } from '../src/paper-route.js'
import { Leaderboard, memoryStore, localStore, STORE_PREFIX } from '../src/leaderboard.js'
import { SCENARIOS } from '../data/scenarios.js'
import { RANGER_PARAMS } from '../data/ranger.js'
import { parseWorldSeed } from '../src/seed.js'
import { RoadSystem } from '../src/road.js'
import { WaterSystem } from '../src/water.js'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { buildRoadRegion } from './lib/story-region.mjs'
import { buildBossWorld } from '../src/boss-slide.js'
import { REGION_RADIUS_M } from '../src/story.js'

let fails = 0
const check = (label, ok, detail = '') => {
    console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
    if (!ok) fails++
}

// ── A. rules ─────────────────────────────────────────────────────────────────────────────────────
// heading 0 → forward is −Z. A line at the origin, 5 m half-width.
const L = { x: 0, z: 0, fx: 0, fz: -1, halfW: 5 }
check('1 forward crossing counts', crossedLine(L, 0, 1, 0, -1))
check('1 backward crossing does not', !crossedLine(L, 0, -1, 0, 1))
check('1 outside the half-width does not', !crossedLine(L, 6, 1, 6, -1))
check('1 judged at the crossing point', crossedLine(L, 9, 1, 1, -1) && !crossedLine(L, 11, 1, 1, -1))
check('1 no crossing while short of the line', !crossedLine(L, 0, 3, 0, 1))

const def = {
    id: 'unit', name: 'unit', gateHalfWidth: 7,
    spawn: { x: 0, z: 10, heading: 0 }, start: { x: 0, z: 5, heading: 0 },
    gates: [{ x: 0, z: -20, heading: 0 }, { x: 0, z: -40, heading: 0 }],
    finish: { x: 0, z: -60, heading: 0 },
}
const car = { x: 0, z: 10 }
const board = new Leaderboard()
const sys = new ScenarioSystem({ getCar: () => car, leaderboard: board })
const DT = 1 / 60
const drive = (toZ, x = 0) => {   // straight line at 1 m per step, one fixed step each
    while (car.z > toZ) { car.z = Math.max(toZ, car.z - 1); car.x = x; sys.update(DT) }
}
sys.enter(def)
check('2 enter → countdown, held', sys.state === 'countdown' && sys.isHeld())
for (let i = 0; i < Math.round(COUNTDOWN_S * 60) - 1; i++) sys.update(DT)
check('2 still counting one step before GO', sys.state === 'countdown')
sys.update(DT); sys.update(DT)
check('2 GO → running, not held', sys.state === 'running' && !sys.isHeld())
drive(-30)
check('3 gate 1 passed, gate 2 not', sys.passed[0] && !sys.passed[1] && sys.gatesPassed() === 1)
drive(-61)
check('3 all gates → valid finish on the board', sys.state === 'done' && sys.result.valid && sys.result.rank === 1 && sys.result.newBest)
const t1 = sys.result.elapsed
// 70 one-meter steps from z = 10 to the finish at z = −60, ±1 for where float drift lands GO.
const steps = t1 / DT
check('2 clock is whole fixed steps of driving', Math.abs(steps - Math.round(steps)) < 1e-6 && steps >= 70 && steps <= 71, `elapsed ${t1} = ${steps} steps`)

car.x = 0; car.z = 10
sys.restart()
check('4 restart is a clean sheet', sys.state === 'countdown' && sys.gatesPassed() === 0 && sys.result === null && sys.elapsed === 0)
for (let i = 0; i < Math.round(COUNTDOWN_S * 60) + 1; i++) sys.update(DT)
drive(-30, 0)
drive(-50, def.gateHalfWidth + GATE_SLACK_M + 2)   // round gate 2 through the trees
drive(-61, 0)
check('3 missed gate → time, no board entry', sys.state === 'done' && !sys.result.valid && sys.result.missed === 1 && sys.result.rank === null)
check('3 missed run left the board alone', board.entries('unit').length === 1)
sys.exit()
check('exit → idle', sys.state === 'idle' && !sys.isActive())

const b2 = new Leaderboard({ size: 3 })
const r1 = b2.submit('s', 60), r2 = b2.submit('s', 50), r3 = b2.submit('s', 70), r4 = b2.submit('s', 80)
check('5 rank + new best', r1.rank === 1 && r1.newBest && r2.rank === 1 && r2.newBest && r3.rank === 3 && !r3.newBest)
check('5 capped, off the board → rank null', r4.rank === null && b2.entries('s').length === 3)
check('5 fastest first', b2.entries('s').map(e => e.elapsed).join() === '50,60,70')
const junkStore = memoryStore()
junkStore.save(STORE_PREFIX + 'j', [{ elapsed: 40, at: 'x' }, null, { elapsed: 'fast' }, { elapsed: -1 }, { elapsed: NaN }])
check('5 junk from the store is dropped', new Leaderboard({ store: junkStore }).entries('j').length === 1)
// FEAT-366: each entry carries the gearbox the run was driven with; an old entry (none stored) reads without the field.
{ const g = new Leaderboard({ gearbox: () => 'manual' }); g.submit('g', 5)
  check('5b entry carries its gearbox', g.entries('g')[0].gearbox === 'manual')
  check('5c an old entry shows no tag', !('gearbox' in new Leaderboard({ store: { load: () => [{ elapsed: 3, at: 'x' }], save () {} } }).entries('o')[0])) }
// localStore: a reload sees the times (a fresh board on the same storage), junk text reads as empty,
// and a storage that throws on every call neither throws nor loses the session's submit result.
const fakeLS = (() => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } })()
new Leaderboard({ store: localStore(fakeLS) }).submit('p', 61.5)
check('5 localStore survives a reload', new Leaderboard({ store: localStore(fakeLS) }).entries('p').map(e => e.elapsed).join() === '61.5')
fakeLS.setItem(STORE_PREFIX + 'q', '{not json')
check('5 localStore junk reads as an empty board', new Leaderboard({ store: localStore(fakeLS) }).entries('q').length === 0)
const deadLS = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
let deadR = null
try { deadR = new Leaderboard({ store: localStore(deadLS) }).submit('d', 70) } catch { deadR = 'threw' }
check('5 blocked storage neither throws nor loses the result', deadR && deadR !== 'threw' && deadR.rank === 1, JSON.stringify(deadR))

{   // GPS: a trial's target — none in the count, then the first gate not passed, then the finish, then none
    const c = { x: 0, z: 10 }, t = new ScenarioSystem({ getCar: () => c, leaderboard: new Leaderboard() })
    t.enter(def)
    const seq = [t.nextGate()]
    const see = () => { const g = t.nextGate(); if (g !== seq.at(-1)) seq.push(g) }
    for (let k = 0; k < (COUNTDOWN_S + 0.1) / DT; k++) { t.update(DT); see() }
    while (c.z > -62) { c.z -= 1; t.update(DT); see() }
    const want = [null, def.gates[0], def.gates[1], def.finish, null]
    check('GPS a trial guides to each gate in turn, then the finish', seq.length === want.length && seq.every((g, i) => g === want[i]),
        seq.map(g => g === def.finish ? 'finish' : g ? `gate ${def.gates.indexOf(g)}` : 'none').join(' → '))
    // DEC-648: nextGates(2) is the next gate and the one after, ending at the finish
    const t2 = new ScenarioSystem({ getCar: () => c, leaderboard: new Leaderboard() })
    t2.enter(def); c.x = 0; c.z = 10
    for (let k = 0; k < (COUNTDOWN_S + 0.1) / DT; k++) t2.update(DT)
    const w0 = t2.nextGates(2); while (c.z > -30) { c.z -= 1; t2.update(DT) }
    const w1 = t2.nextGates(2); while (c.z > -50) { c.z -= 1; t2.update(DT) }
    const w2 = t2.nextGates(2)
    check('GPS trial nextGates(2): gate 0+1, then gate 1+finish, then the finish alone',
        w0[0] === def.gates[0] && w0[1] === def.gates[1] && w1[0] === def.gates[1] && w1[1] === def.finish && w2.length === 1 && w2[0] === def.finish)
}

// ── B. world ─────────────────────────────────────────────────────────────────────────────────────
const POSE_LAT_M = 1.5    // m off the centerline
const POSE_DOT = 0.95     // |cos| between the pose heading and the road tangent (~18°)
for (const s of SCENARIOS) {
    if (s.kind === 'paper') continue   // FEAT-62: no authored poses — the world's own POIs place it (test/paper-scenario.mjs)
    const seed = parseWorldSeed(s.seed)
    const params = RANGER_PARAMS
    if (s.storyRoads) { checkStoryRoads(s); continue }
    const { rawHeightWorld } = makeTerrainHeadless(seed, params, null)
    const water = new WaterSystem(seed, params, rawHeightWorld)
    const road = new RoadSystem(seed, params)
    road.setWaterNoGo((x, z) => water.isRoadNoGo(x, z), (x0, z0, x1, z1) => {
        const d = []
        for (const p of water.pondsNear(x0, z0, x1, z1)) d.push(p.floorX, p.floorZ, p.radius + p.skirt)
        return d
    })
    const poses = s.kind === 'circuit'
        ? [['spawn', s.spawn], ['spawn reverse', s.spawnReverse], ...s.gates.map((g, i) => [i ? `gate ${i}` : 'line', g])]
        : [['spawn', s.spawn], ['start', s.start], ...s.gates.map((g, i) => [`gate ${i + 1}`, g]), ['finish', s.finish]]
    for (const [label, p] of poses) {
        road.update(new THREE.Vector3(p.x, 0, p.z))
        checkPose(s, label, p, road)
    }
    if (s.kind === 'circuit') checkCircuit(s, road)
}

function checkPose (s, label, p, road, runs = null) {
    const hit = road.debugSampleAt(p.x, p.z)
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading)
    const tan = hit.hit ? road.runProfile(hit.arcS, hit.runKey) : null
    const dot = tan ? Math.abs(fx * tan.tx + fz * tan.tz) : 0
    check(`B ${s.id} ${label}: on the ${runs ? 'boss ' : ''}road, centred, aligned`,
        hit.hit === 1 && Math.abs(hit.lat) <= POSE_LAT_M && dot >= POSE_DOT && (!runs || runs.includes(hit.runKey)),
        `hit ${hit.hit} lat ${hit.lat?.toFixed(2)} m |cos| ${dot.toFixed(3)} run ${hit.runKey}`)
}

function checkStoryRoads (s) {
    const { seed, C, road, rep } = buildRoadRegion(s.seed)
    const terr = makeTerrainHeadless(seed, RANGER_PARAMS, road)
    const water = new WaterSystem(seed, RANGER_PARAMS, (x, z) => terr.rawHeightWorld(x, z))
    const isWet = (x, z) => { const h = water.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || !!water.isRoadNoGo(x, z) }
    const bw = buildBossWorld({ road, pois: null, center: C, R: REGION_RADIUS_M, nodes: rep.mainNodes, isWet,
        rawH: (x, z) => terr.rawHeightWorld(x, z), heightAt: (x, z) => terr.analyticHeight(x, z) })
    check(`B ${s.id}: the seed builds a boss road`, !!bw?.boss)
    if (!bw?.boss) return
    const poses = [['spawn', s.spawn], ['start', s.start], ...s.gates.map((g, i) => [`gate ${i + 1}`, g]), ['finish', s.finish]]
    for (const [label, p] of poses) checkPose(s, label, p, road, bw.boss.keys)
    // GPS: main.js hands the planner the held region with no wall ({ centre, r: Infinity }, _scnRoadsHeld); the free-roam
    // band's wall fenced the boss road out. Every leg (start → gate 1 → … → finish) plans, as long as the road between.
    const ms = new MissionSystem({ getRoad: () => road, getCar: () => s.start, getSeed: () => seed, getRegion: () => ({ x: C.x, z: C.z, r: Infinity }),
        teleport () {}, setMapOpen () {}, onChange () {} })
    const { points: bp, polyCum } = bw.boss.path
    const arcOf = (p) => polyCum[bp.reduce((b, q, i) => Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(bp[b].x - p.x, bp[b].z - p.z) ? i : b, 0)]
    const legs = [s.start, ...s.gates, s.finish]
    let worst = 0, detail = ''
    for (let k = 0; k + 1 < legs.length; k++) {
        const from = roadOrigin(road, legs[k]), to = roadOrigin(road, legs[k + 1])
        const r = from && to && ms.planOffer(from, { rng: () => 0.2, dest: { kind: 'poi', pois: [{ ...to, id: 'scenario-gate' }], strict: true, anyLeg: true, nearest: true, nearerEnd: true } })
        const m = r?.segments?.reduce((t, g) => t + Math.abs(g.s1 - g.s0), 0) ?? Infinity, want = arcOf(legs[k + 1]) - arcOf(legs[k])
        if (!(Math.abs(m - want) < worst)) { worst = Math.abs(m - want); detail = `leg ${k}: line ${m.toFixed(0)} m, road ${want.toFixed(0)} m` }
    }
    check(`B ${s.id} GPS: every leg plans along the boss road`, worst < 10, detail)
}

// ── C. circuits ──────────────────────────────────────────────────────────────────────────────────
/** The loop through the gates in order, as a closed polyline [{x, z}] (≤ 1 m spacing) in the FORWARD lap direction. */
function stitchLoop (s, road) {
    road.update(new THREE.Vector3(s.gates[0].x, 0, s.gates[0].z))
    const g = road.networkGraph(), K = g.key
    const byRun = new Map(g.edges.map(e => [e[2], e]))
    const { adj, idOf } = buildGraphAdj(g)
    const ends = (a, b) => {   // the edge's sampler, and its arc at node a and at node b
        const ed = road.edgeParData(a, b), off = ed.arcOffset ?? 0, L = ed.arcLength ?? ed.centerline.length
        const pa = g.pos(a), p0 = ed.centerline.pointAt(off), p1 = ed.centerline.pointAt(off + L)
        const aLow = Math.hypot(p0.x - pa.x, p0.z - pa.z) < Math.hypot(p1.x - pa.x, p1.z - pa.z)
        return { cl: ed.centerline, sa: aLow ? off : off + L, sb: aLow ? off + L : off }
    }
    const out = []
    const arc = (cl, s0, s1) => {
        const n = Math.max(1, Math.ceil(Math.abs(s1 - s0)))
        for (let i = out.length ? 1 : 0; i <= n; i++) { const p = cl.pointAt(s0 + (s1 - s0) * i / n); out.push({ x: p.x, z: p.z }) }
    }
    // Each gate: its edge, its arc, and the node it drives towards (the pose heading against the arc tangent).
    const at = s.gates.map(p => {
        const hit = road.debugSampleAt(p.x, p.z), e = byRun.get(hit.runKey)
        const t = road.runProfile(hit.arcS, hit.runKey), up = -Math.sin(p.heading) * t.tx - Math.cos(p.heading) * t.tz > 0
        const E = ends(e[0], e[1]), towardB = up === (E.sb > E.sa)
        return { e, E, s: hit.arcS, exit: towardB ? e[1] : e[0], entry: towardB ? e[0] : e[1], exitS: towardB ? E.sb : E.sa, entryS: towardB ? E.sa : E.sb }
    })
    for (let k = 0; k < at.length; k++) {
        const A = at[k], B = at[(k + 1) % at.length]
        if (A.e[2] === B.e[2] && (B.s - A.s) * (A.exitS - A.s) > 0) { arc(A.E.cl, A.s, B.s); continue }   // same road, ahead
        arc(A.E.cl, A.s, A.exitS)
        const { prev } = graphDijkstra(adj, K(A.exit)), path = [K(B.entry)]
        while (path[0] !== K(A.exit)) { const p = prev.get(path[0]); if (p == null) return null; path.unshift(p) }
        for (let i = 0; i + 1 < path.length; i++) { const E = ends(idOf.get(path[i]), idOf.get(path[i + 1])); arc(E.cl, E.sa, E.sb) }
        arc(B.E.cl, B.entryS, B.s)
    }
    return out
}

function checkCircuit (s, road) {
    const loop = stitchLoop(s, road)
    check(`C ${s.id}: the gates stitch into a loop on the road graph`, !!loop)
    if (!loop) return
    const gap = Math.hypot(loop.at(-1).x - loop[0].x, loop.at(-1).z - loop[0].z)
    let L = 0
    for (let i = 1; i < loop.length; i++) L += Math.hypot(loop[i].x - loop[i - 1].x, loop[i].z - loop[i - 1].z)
    check(`C ${s.id}: the loop closes (${L.toFixed(0)} m)`, gap < 0.5 && L > 100, `end gap ${gap.toFixed(2)} m`)
    loop.pop()
    const N = loop.length, wrapI = (i) => ((i % N) + N) % N
    const nearest = (p) => loop.reduce((b, q, i) => Math.hypot(q.x - p.x, q.z - p.z) < Math.hypot(loop[b].x - p.x, loop[b].z - p.z) ? i : b, 0)
    const tangent = (i) => { const a = loop[wrapI(i - 2)], b = loop[wrapI(i + 2)], l = Math.hypot(b.x - a.x, b.z - a.z); return { x: (b.x - a.x) / l, z: (b.z - a.z) / l } }
    // Facing the lap direction, SIGNED: the lines ScenarioSystem builds (reverse = derived) and the grid it seats.
    for (const rev of [false, true]) {
        const sys = new ScenarioSystem({ getCar: () => ({ x: 0, z: 0 }), leaderboard: new Leaderboard() })
        sys.enter(s, { reverse: rev })
        const sg = rev ? -1 : 1, fw = (p) => { const t = tangent(nearest(p)); return sg * (-Math.sin(p.heading) * t.x - Math.cos(p.heading) * t.z) }
        const worst = Math.min(...sys._gates.map(l => { const t = tangent(nearest(l)); return sg * (l.fx * t.x + l.fz * t.z) }), fw(sys.spawn))
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'}: every line and the grid face the lap direction`, worst >= POSE_DOT, `worst cos ${worst.toFixed(3)}`)
        const l0 = sys._gates[0], back = (sys.spawn.x - l0.x) * l0.fx + (sys.spawn.z - l0.z) * l0.fz
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'}: the grid is 5–15 m behind the line`, back <= -5 && back >= -15, `${back.toFixed(1)} m`)
    }
    // Drive it: from the grid along the centerline, one loop point (≤ 1 m) per fixed step. `dodge(q)` shoves the car
    // sideways (m) at centerline point q; `turnAt` = the step after which the car turns round and drives the other way.
    const DT = 1 / 60
    const run = ({ laps, rev, steps, dodge = () => 0, turnAt = Infinity, watch = () => {} }) => {
        const car = { x: 0, z: 0 }
        const sys = new ScenarioSystem({ getCar: () => car, leaderboard: new Leaderboard() })
        sys.enter(s, { laps, reverse: rev })
        let i = nearest(sys.spawn)
        Object.assign(car, loop[i])
        for (let k = 0; k < Math.round(COUNTDOWN_S * 60) + 2; k++) sys.update(DT)
        for (let m = 1; m <= steps && sys.state === 'running'; m++) {
            i = wrapI(i + ((m > turnAt) !== rev ? -1 : 1))
            const q = loop[i], t = tangent(i), off = dodge(q, m)
            car.x = q.x - t.z * off; car.z = q.z + t.x * off
            sys.update(DT)
            watch(sys, car)
        }
        return sys
    }
    const toLine = (rev) => { const i0 = nearest(rev ? s.spawnReverse : s.spawn), j = nearest(s.gates[0]); return wrapI(rev ? i0 - j : j - i0) }
    for (const rev of [false, true]) for (const laps of CIRCUIT_LAPS) {
        const full = toLine(rev) + laps * N
        const short = run({ laps, rev, steps: full - 3 }), done = run({ laps, rev, steps: full + 3 })
        check(`C ${s.id} ${laps} laps ${rev ? 'reverse' : 'forward'}: running 3 m short of the last line, done 3 m past it`,
            short.state === 'running' && short.lapTimes.length === laps - 1 && done.state === 'done' && done.result.lapTimes.length === laps
            && Math.abs(done.result.lapTimes.reduce((a, b) => a + b, 0) - done.result.elapsed) < 1e-6 && done.result.rank === 1,
            `short ${short.state}/${short.lapTimes.length} done ${done.state}/${done.result?.lapTimes.length}`)
    }
    for (const rev of [false, true]) {
        // Lap 2 goes round gate 2 (20 m off the centerline within 15 m of it — through the trees): voided, not counted.
        const g2 = s.gates[2], lap1 = toLine(rev) + N
        const skip = run({ laps: 3, rev, steps: lap1 + N + 5, dodge: (q, m) => m > lap1 && m < lap1 + N && Math.hypot(q.x - g2.x, q.z - g2.z) < 15 ? 20 : 0 })
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'}: a lap round a skipped gate is voided, not counted`,
            skip.state === 'running' && skip.lapTimes.length === 1 && skip.lapVoided(), `laps ${skip.lapTimes.length} voided ${skip.lapVoided()}`)
        // Over the line, turn round 10 m later, then four laps the wrong way: nothing counts.
        const wrong = run({ laps: 3, rev, steps: toLine(rev) + 10 + 4 * N, turnAt: toLine(rev) + 10 })
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'}: over the line, then four laps the wrong way count nothing`,
            wrong.state === 'running' && wrong.lapTimes.length === 0 && wrong.gatesPassed() === 0 && !wrong.lapVoided(),
            `laps ${wrong.lapTimes.length} gates ${wrong.gatesPassed()}`)
    }
    // GPS (DEC-645): the target is the next gate in driving order and moves on as each is passed (written out here as
    // authored indices, not read from ScenarioSystem._order).
    const n = s.gates.length, ord = (rev) => rev ? [0, ...[...s.gates.keys()].slice(1).reverse()] : [...s.gates.keys()]
    for (const rev of [false, true]) {
        const seen = []
        let far = 0, badTwo = 0
        run({ laps: 3, rev, steps: toLine(rev) + 3 * N + 3, watch: (sys, car) => {
            const i = s.gates.indexOf(sys.nextGate())
            if (i >= 0) { const w = sys.nextGates(2); if (w.length !== (sys.lapTimes.length === 2 && sys._next === s.gates.length ? 1 : 2) || w[0] !== sys.nextGate()) badTwo++ }
            if (seen.length && seen.at(-1) === i) return
            if (seen.length) { const p = s.gates[seen.at(-1)]; far = Math.max(far, Math.hypot(car.x - p.x, car.z - p.z)) }
            seen.push(i)
        } })
        const want = [0]
        for (let l = 0; l < 3; l++) want.push(...ord(rev).slice(1), 0)
        want.push(-1)
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'} GPS: the target is the next gate after each pass, 3 laps`,
            seen.join() === want.join() && far < 2 && badTwo === 0, `targets ${seen.join(' ')} (want ${want.join(' ')}), switched up to ${far.toFixed(1)} m from the gate passed`)
    }
    // GPS line: planned from 3 m past each gate (main.js _planFromTruck's call, both tie orders), it must run FORWARD to the
    // next gate: its length within 5 m of the loop's arc between them (the other way round is the rest of the loop).
    const cum = [0]
    for (let i = 1; i < N; i++) cum.push(cum[i - 1] + Math.hypot(loop[i].x - loop[i - 1].x, loop[i].z - loop[i - 1].z))
    const arcTo = (i, j, rev) => (((rev ? cum[i] - cum[j] : cum[j] - cum[i]) % L) + L) % L
    const ms = new MissionSystem({ getRoad: () => road, getCar: () => loop[0], getSeed: () => parseWorldSeed(s.seed), getRegion: () => null,
        teleport () {}, setMapOpen () {}, onChange () {} })
    for (const rev of [false, true]) {
        const o = ord(rev)
        let worst = 0, detail = ''
        for (let k = 0; k < n; k++) for (const r0 of [0.2, 0.8]) {
            const i = wrapI(nearest(s.gates[o[k]]) + (rev ? -3 : 3)), g = s.gates[o[(k + 1) % n]]
            const from = roadOrigin(road, loop[i]), to = roadOrigin(road, g)
            const r = from && to && ms.planOffer(from, { rng: () => r0, dest: { kind: 'poi', pois: [{ ...to, id: 'scenario-gate' }], strict: true, anyLeg: true, nearest: true, nearerEnd: true } })
            const m = r?.segments?.reduce((t, sg) => t + Math.abs(sg.s1 - sg.s0), 0) ?? Infinity, want = arcTo(i, nearest(g), rev)
            if (Math.abs(m - want) >= worst) { worst = Math.abs(m - want); detail = `gate ${o[k]} → ${o[(k + 1) % n]}: line ${m.toFixed(0)} m, forward arc ${want.toFixed(0)} m` }
        }
        // DEC-648: the guided route is two legs joined (gate k → k+1, then k+1 → k+2): continuous, and as long as both arcs
        let worst2 = 0, detail2 = ''
        for (let k = 0; k < n; k++) {
            const i = wrapI(nearest(s.gates[o[k]]) + (rev ? -3 : 3)), g1 = s.gates[o[(k + 1) % n]], g2 = s.gates[o[(k + 2) % n]]
            const mk = (d, f) => ms.planOffer(f, { rng: () => 0.2, dest: { kind: 'poi', pois: [{ ...d, id: 'scenario-gate' }], strict: true, anyLeg: true, nearest: true, nearerEnd: true } })
            const f0 = roadOrigin(road, loop[i]), o1 = roadOrigin(road, g1), o2 = roadOrigin(road, g2)
            const r1 = mk(o1, f0), r2 = mk(o2, o1), j = r1 && r2 && joinLegs([r1, r2])
            const m = j?.segments?.reduce((t, sg) => t + Math.abs(sg.s1 - sg.s0), 0) ?? Infinity
            const want = arcTo(i, nearest(g1), rev) + arcTo(nearest(g1), nearest(g2), rev)
            let gap = 0
            for (let q = 1; j && q < j.poly.length; q++) gap = Math.max(gap, Math.hypot(j.poly[q].x - j.poly[q - 1].x, j.poly[q].z - j.poly[q - 1].z))
            const bad = Math.abs(m - want) + (gap > 30 ? 1e3 : 0)
            if (bad >= worst2) { worst2 = bad; detail2 = `gates ${o[k]} → ${o[(k + 1) % n]} → ${o[(k + 2) % n]}: line ${m.toFixed(0)} m, forward arcs ${want.toFixed(0)} m, biggest poly step ${gap.toFixed(1)} m` }
        }
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'} GPS: two legs through gate n to gate n+1, no gap`, worst2 < 5, detail2)
        check(`C ${s.id} ${rev ? 'reverse' : 'forward'} GPS: the line from each gate runs forward round the loop to the next`, worst < 5, detail)
    }
}

console.log(fails ? `\nscenario-route: ${fails} FAIL` : '\nscenario-route: all pass')
process.exit(fails ? 1 : 0)
