// test/vertical-curvature.mjs — BUG-90: no sharp vertical kink where a wheel drives. A CEILING gate.
//
// The owner's yardstick (2026-10-26): the RATE OF CHANGE OF SLOPE the wheels see over one wheelbase.
// κ = (grade ahead − grade behind) / WB, each grade over WB m of the physics surface (analyticHeight).
// A crest of κ unloads the wheels at v = √(g/κ); a sag of κ adds 1 g at the same v. The captures that
// set the scale (κ over ±WB):
//   dip 1 (deg-2 connector apex crest, 477662008 188,1003)  ≈ 0.10 /m — vaulted at 10 m/s
//   dip 2 (mid-run station corner, 2840746967 −169,−625)    0.074 /m — "unacceptable", bottomed out
//   dip 3 (junction-blend sag, 2840746967 1762,−616)       ≤ 0.021 /m — "fun and fair", must stay
//
// It is a TRIPWIRE, not a fix, and a CEILING (like bore-junction-clearance): the first full scan
// (2026-10-26, after the BUG-90 fixes) found 218 spots over 0.03 /m in ~245 km — down from 279 on main
// — and ~200 of them sit within 40 m of a node, mostly a one-wheel-track sag of 0.03–0.10 /m at
// junction speed. Whether those are fair is the owner's call (ticket BUG-97), so they are PINNED, not
// failed: the counts may not grow, and nothing may get sharper than the line each zone holds today.
//   OPEN ROAD — run samples ≥ JN_ZONE m from both run ends: you arrive at speed, so dip 2's class must
//               never recur here: κ ≤ OPEN_KMAX (under dip 2's 0.074).
//   JUNCTION  — < JN_ZONE m from a run end, plus every deg-2 connector line: κ ≤ JN_KMAX (main had
//               0.19 /m at the seed-7 and seed-11 orphaned-T hairpins, 0.12 at seed-3's bank crest).
// Each window drives every run on three wheel tracks (−2.5, 0, +2.5 m) and every deg-2 connector on
// three lines through its fillet. Bores are skipped: inside one analyticHeight is the hill's skin, not
// the deck (the tube floor is its own collider — road-tunnel.mjs owns it).
//
// Run: node test/vertical-curvature.mjs [--report]   (exit 0 = every ceiling holds)

import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { WaterSystem } from '../src/water.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { WINDOWS, buildWindow } from './lib/road-battery.mjs'
import { makeTerrainHeadless } from './lib/terrain-headless.mjs'
import { parseWorldSeed } from '../src/seed.js'

const KFLAG = 0.03       // 1/m — counted as a kink (R 33 m; between dip 3 and dip 2)
const OPEN_KMAX = 0.07   // 1/m — hard line on open road
const BORE_KMAX = 0.04   // 1/m — hard line on a bore's deck (BUG-216): +1 g at 15.7 m/s; spot A read 0.054
const JN_KMAX = 0.11     // 1/m — hard line in junction zones
// Kink counts over KFLAG at 2026-10-26 — may only go DOWN. open 17 → 19 (2026-11-01, BUG-81 item 4,
// portalCover 2 → 6): no deck changed — the portals moved IN, so two mild crests that were inside a
// bore (skipped above) now sit in the open approach cut and are counted: 0.031 /m at seed 6
// (1618, 1673), arc 140 of a span that now ends at 135; 0.035 /m at seed 11 (958, −162), arc 707 of
// one now ending at 703. Both were driven at the same speed inside the tube before.
// junction 200 → 204 (2026-11-01, BUG-63): the restored mid-span Ts — seed 7 (-1423,558) and seed 11
// (the T on g:-922808,-1316138,-1) — each get back the trunk piece a key collision used to delete, and each
// window counts +2 kinks on its legs; every other window is unchanged.
// junction 204 → 205 (2026-11-04, BUG-67 re-seat): seed 6 origin 30 → 32 — node 1,0,0 re-seats 40 m off a
// face and its legs carry two mild kinks under the 0.11 line; main counts 203 here, every other window equal.
// junction 205 → 206, open 19 → 18 (2026-11-06, BUG-105 Stage 1): seed 11 origin only. The 0,-1,1|0,0,0 pair
// (pass-1 line 5.1 m off its sibling 0,-1,1|0,-2,0) is joined by a new T at 184204,-310345,-1 (184, −310); its leg toward 0,0,0
// carries a 0.048 /m sag 18 m from that node, under the 0.11 line. The 0.030 /m sag at (668.6, −596.4) on the
// re-keyed run past it falls under KFLAG. Total kinks unchanged (224); every other window equal.
// junction 206 → 203 (2026-11-07, BUG-127): a run's lanes are driven only where asphalt is drawn under them. Inside a
// junction end's trim at a sharp deg-2 bend the outer lanes crossed the gravel corner the connector arc cuts (730
// samples dropped); 3 kinks sat there. The connector arcs themselves are driven as before.
// open 18 → 19, junction 203 → 201 (2026-11-09, BUG-153 + BUG-154/155, landed together; main counted 202 here). The open
// +1 is no new kink: BUG-90 dip 1 world's sag at (903.5, 1584.6) sits 51.5 m along g:858041,1593089,-1:2,2,1, inside
// that promoted T's 58 m departure band, where BUG-154's continuous band frame moves physics ≤ 1.1 cm — 0.0299 → 0.0303
// /m, across KFLAG. Junction: the ribbon frame turns the ring's mouth chords (pad surface ≤ 7.5 cm within 21 m of
// nodes) and BUG-155's one-sided clamp re-shapes the mouth blends; ~9 mild 0.030–0.035 kinks cross KFLAG each way,
// net −1, sharpest unchanged (0.092 /m).
// junction 201 → 202 (2026-11-12, PERF-39: Centerline.nearest's foot refine is the exact arc step, so the carve's arc
// position off the centreline on a bend is exact — it was up to 9 cm off at the deck edge). No new kink: seed 11's
// crest pair on g:2,1,2:3,1,1 track −2.5 (s 810.7 −0.035 /m and s 820.2 −0.041 /m) is the same surface within 2 mm on
// main; one sample between them moved 0.0297 → 0.0305 /m, across KFLAG, and the 15 m merge now counts the pair as two
// (2039.1, 710.6). Sharpest unchanged (0.092 /m).
// junction 202 → 169 (2026-11-17, BUG-200 / DEC-409): a junction's recovery is held to the design maximum grade, so it
// climbs back over a longer, gentler curve than the 38 % pass did and 31 junction kinks over KFLAG went away.
// open 19 → 18, bore added at 1 (2026-11-18, BUG-216: the near-bore corner-rounding bound is gone and bores are scanned
// on their deck). Before the fix these windows held 10 bore kinks, the sharpest 0.097 /m (seed 20 (11, −92)); after, one:
// 0.032 /m at seed 6 (−1036, −913), was 0.077. On 12 random seeds + 660454599 (--seeds): 11 → 0, sharpest 0.062 → none
// (spot A 0.054). Open: seed 6's portal crest at (1618, 1673) (0.031, the BUG-81 item 4 one) rounds away; seed 11's at
// (959, −162) 0.050 → 0.034. Junction unchanged (201).
// bore 1 → 3 (2026-11-18, BUG-200 x BUG-216): E's longer recovery reached 26 m into a tube on seed 11 (981, −171) and
// left a 0.041 /m sag on its floor, over the line. The recovery now stops at the first bore sample (the floor stays the
// solver's rounded deck); its handoff at the portal adds two kinks under the line: seed 3 (−992, −464) crest 0.036 and
// seed 20 (316, −1302) sag 0.035. Driven fresh (wip/bug-200/drive216.mjs, both ways): no bump-stop event at 60 or 80 km/h.
// bore 3 → 1 (2026-11-29, BUG-273 / DEC-542): the recovery runs on into a bore, held to the 0.04 line on every sample
// whose stencil touches one; seed 3's portal crest (0.041) goes, seed 6's 0.032 sag stays. 15-seed census: bore 3 → 2.
const CEIL = { open: 18, junction: 169, bore: 1 }
const JN_ZONE = 40       // m from a run end
const WB = 2.85          // m — Ranger wheelbase: the span the chassis bridges
const DS = 0.5
const W = Math.round(WB / DS)
const LANES = [-2.5, 0, 2.5]
const REPORT = process.argv.includes('--report')

// The owner's capture worlds are built the way the game builds them (water no-go wired), so the
// network matches the drive.
const captureWorld = (seed, cx, cz) => () => {
  const ws = parseWorldSeed(seed)
  const { rawHeightWorld } = makeTerrainHeadless(ws, P, null)
  const water = new WaterSystem(ws, P, rawHeightWorld)
  const road = new RoadSystem(ws, P)
  road.setWaterNoGo((x, z) => water.isRoadNoGo(x, z), (a, b, c, d) => {
    const o = []; for (const p of water.pondsNear(a, b, c, d)) o.push(p.floorX, p.floorZ, p.radius + p.skirt); return o })
  road.update(new THREE.Vector3(cx, 0, cz))
  return road
}
const windows = [
  ...WINDOWS.filter(w => ['seed6 origin', 'seed3 origin', 'seed7 origin', 'seed20 origin', 'seed11 origin'].includes(w.name))
    .map(w => ({ name: w.name, seed: w.seed, build: () => buildWindow(w, P) })),
  { name: 'BUG-90 dip 1 world', seed: '477662008', build: captureWorld('477662008', 197, 999) },
  { name: 'BUG-90 dip 2 world', seed: '2840746967', build: captureWorld('2840746967', -169, -625) },
  { name: 'BUG-90 dip 3 world', seed: '2840746967', build: captureWorld('2840746967', 1762, -616) },
]

// `--seeds=a,b,…` scans those seeds' origin windows INSTEAD (1500 m, water wired): a census for a claim about the world
// (random seeds, never seed 6 alone). The ceilings are the gate windows' own, so read its counts, not its verdict.
const SEEDS = process.argv.find(a => a.startsWith('--seeds='))?.slice(8).split(',')
if (SEEDS) windows.splice(0, windows.length, ...SEEDS.map(sd => ({ name: `seed ${sd}`, seed: sd, build: () => {
  const r = captureWorld(sd, 0, 0); return r() } })))

// Drive a polyline of {x,z}, resampled at DS and offset `off` m to its left. `zoneOf(s, L)` names the
// zone at arc s; `skip(x, z, y)` drops a sample from every window it is in (a bore).
function scanLine(line, off, h, skip, zoneOf, hits) {
  const cum = [0]
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z))
  const L = cum.at(-1), pts = []
  for (let s = 0, j = 0; s <= L; s += DS) {
    while (j < cum.length - 2 && cum[j + 1] < s) j++
    const t = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1)
    // `a`: the RUN's own arc when the line carries it. The resample's chord length runs short of it on
    // a curve, and a bore skip keyed on the chord arc let a sample just inside a portal count as open
    // road — measured against the skin, which over a bore stands at the portal mound (BUG-81 item 5).
    const a = line[j].a != null ? line[j].a + t * (line[j + 1].a - line[j].a) : s
    pts.push({ s, a, x: line[j].x + t * (line[j + 1].x - line[j].x), z: line[j].z + t * (line[j + 1].z - line[j].z) })
  }
  const y = [], bad = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 3)], b = pts[Math.min(pts.length - 1, i + 3)]
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
    const x = pts[i].x + (b.z - a.z) / l * off, z = pts[i].z - (b.x - a.x) / l * off
    y.push(h(x, z, pts[i].a)); bad.push(skip(pts[i].a, x, z, y[i]))
  }
  let n = 0
  for (let i = W; i < y.length - W; i++) {
    let skipped = false
    for (let j = i - W; j <= i + W && !skipped; j++) skipped = bad[j]
    if (skipped) continue
    n++
    const k = ((y[i + W] - y[i]) - (y[i] - y[i - W])) / (WB * WB)
    if (Math.abs(k) <= KFLAG) continue
    const q = { x: pts[i].x, z: pts[i].z, k, off, zone: zoneOf(pts[i].s, L, pts[i].a) }
    const near = hits.find(o => Math.hypot(o.x - q.x, o.z - q.z) < 15)
    if (!near) hits.push(q)
    else if (Math.abs(k) > Math.abs(near.k)) Object.assign(near, q)
  }
  return n
}

let fail = 0, samples = 0
const all = []
for (const Wn of windows) {
  const road = Wn.build()
  const terr = makeTerrainHeadless(parseWorldSeed(Wn.seed), P, road)
  road._detectNodeJunctions()
  const h = (x, z) => terr.analyticHeight(x, z)
  const hits = []
  // BUG-127: a run's line runs on into its node, but inside a junction end's trim the ribbon is not drawn: the pad is,
  // or at a deg-2 bend the connector strip (scanned below), and at a sharp bend the line's outer lanes cross gravel
  // there. A sample is driven only where asphalt is drawn under it; elsewhere it is off the road (a kerb is a kerb).
  const hw = P.roadHalfWidth ?? 5, cut0 = road.junctionCutbackDist()
  const drawn = (x, z) => {
    const raw = terr.rawHeightWorld(x, z), nr = road._resolveRoadSurface(x, z)
    if (nr) {
      const dx = x - nr.point.x, dz = z - nr.point.z, arc = nr.arcS + dx * nr.tangent.x + dz * nr.tangent.z
      if (Math.abs(dx * nr.tangent.z - dz * nr.tangent.x) < hw && road._ribbonDrawnAt(nr.runKey, arc)) return true
    }
    const co = road._connectorCarve(x, z, raw); if (co && co.lat < hw) return true
    return road._junctionPadCarve(x, z, raw)?.padTopY != null
  }
  for (const [key, e] of road._network) {
    const L = e.polyCum?.at(-1); if (!(L > 2 * WB)) continue
    const line = []
    for (let s = 0; s <= L; s += 2) line.push({ ...road.runPointAt(key, s), a: s })
    const spans = e.tunnelSpans, ends = road._junctionCarveArcs.get(key) ?? []
    const inBore = spans ? (s) => spans.some(sp => s >= sp.s0 && s <= sp.s1) : () => false
    const nearEnd = (s) => ends.some(j => Math.abs(s - j.arc) < (j.mouth ?? j.cutback ?? cut0))
    // BUG-216: inside a bore the wheels ride the tube's DECK, not the hill's skin — analyticHeight resolves the deck for a
    // probe below the apex (the run's grade + 1 m), the same height the contact query asks with. Bores used to be skipped
    // here, and a station corner on a bore floor (7.3 %/m, seed 660454599 (461, 976)) bottomed a new truck at 60 km/h.
    // BUG-258 (B2): the height read takes the deck probe 5 cm either side of a span too. A span that starts exactly on the
    // 0.5 m sample grid (seed 11's g:-3,1,0:-2,1,0 portal at s0 = 40.000) put a sample at the face with a = 39.99999 by
    // the resample and ≥ 40 by the carve's own resolve, so the probe-less read returned the hill's skin 9.5 m up: a
    // "2.3 /m crest" no wheel can meet (the contact query asks with the probe). The zone (open / bore) is unchanged.
    const nearBore = spans ? (s) => spans.some(sp => s >= sp.s0 - 0.05 && s <= sp.s1 + 0.05) : () => false
    const hRun = (x, z, a) => nearBore(a) ? terr.analyticHeight(x, z, undefined, road.runProfile(a, key).gradeY + 1) : h(x, z)
    const skip = (s, x, z) => nearEnd(s) && !drawn(x, z)
    const zone = (s, L, a) => inBore(a) ? 'bore' : Math.min(s, L - s) < JN_ZONE ? 'junction' : 'open'
    for (const off of LANES) samples += scanLine(line, off, hRun, skip, zone, hits)
  }
  // A connector carries no span list of its own; a lead-in that runs into a portal shows as the hill's
  // skin standing over the deck it draws.
  const connBore = (s, x, z, y) => { const d = road.sampleRoadTopY(x, z); return d != null && y - d > 0.5 }
  for (const node of road._nodeJunctions.values()) {
    const arc = node.deg2
    if (!arc?.points || arc.points.length < 3) continue
    for (const off of LANES) samples += scanLine(arc.points, off, h, connBore, () => 'junction', hits)
  }
  for (const q of hits) q.win = Wn.name
  all.push(...hits)
  console.log(`  ${Wn.name}: open ${hits.filter(q => q.zone === 'open').length}, junction ${hits.filter(q => q.zone === 'junction').length}, bore ${hits.filter(q => q.zone === 'bore').length} kink(s) over ${KFLAG} /m`)
}
const fmt = (q) => `${q.k > 0 ? 'sag  ' : 'crest'} ${Math.abs(q.k).toFixed(3)} /m (${q.k > 0 ? '+1 g' : 'lift-off'} at ${Math.sqrt(9.81 / Math.abs(q.k)).toFixed(1)} m/s) @ ${q.win} (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) track ${q.off}`
for (const [zone, kmax] of [['open', OPEN_KMAX], ['junction', JN_KMAX], ['bore', BORE_KMAX]]) {
  const zs = all.filter(q => q.zone === zone).sort((a, b) => Math.abs(b.k) - Math.abs(a.k))
  const worst = zs[0] ? Math.abs(zs[0].k) : 0
  const okK = worst <= kmax, okN = zs.length <= CEIL[zone]
  if (!okK) fail++
  if (!okN) fail++
  console.log(`[${okK ? 'PASS' : 'FAIL'}] ${okK ? '✓' : '✗'} ${zone}: sharpest ${worst.toFixed(3)} /m (line ${kmax})${zs[0] ? ' — ' + fmt(zs[0]) : ''}`)
  console.log(`[${okN ? 'PASS' : 'FAIL'}] ${okN ? '✓' : '✗'} ${zone}: ${zs.length} kink(s) over ${KFLAG} /m (ceiling ${CEIL[zone]}${zs.length < CEIL[zone] ? ' — lower CEIL to ' + zs.length : ''})`)
  for (const q of zs.slice(0, REPORT ? 400 : 3)) console.log('      ' + fmt(q))
}
if (!samples) { console.log('[FAIL] ✗ sampled nothing'); fail++ }
console.log(`\n${fail ? 'FAIL' : 'PASS'}: ${samples} samples over ${windows.length} windows`)
process.exit(fail ? 1 : 0)
