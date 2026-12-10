// CENSUS (not a gate): node test/bug323-switchback-census.mjs --seeds=1385724447,<s>,…  → per-seed lines + one JSON
// line per seed on stdout (prefix `JSON `).
//
// BUG-323: can the Ranger turn through every junction? For every node of the story region (spawn → validateArea, as
// test/lib/story-region.mjs builds it) and every ordered pair of its legs (in on A, out on B), the WIDEST constant-radius
// arc the paved deck holds: a path that runs in along leg A's mouth heading at any lateral offset, turns on one circle
// of radius R and runs out along leg B's mouth heading, every point of it (5 m lead-in and lead-out included) at least
// MARGIN m inside the pavement. Pavement = the welded pad rings, the deg-2 connector strips and the ribbons (±halfWidth,
// trimmed at each node's mouth) of every run near the node, rasterised at 0.25 m. R is the path of the rear-axle centre
// (the bicycle model's reference); MARGIN 1.0 m keeps the tyres on the deck (half track 0.72 + tyre 0.12, rounded).
//
// The cause of each node is read from how its id was made: a lattice site (corridors meeting where they were routed),
// a T promotion (_v2CommitPromotion / _v2CommitMidSpan), an overlap join (_v2JoinOne), a no-junction crossing made an X
// (_v2CrossOne), or a deg-2 connector (a 2-leg kink, node.deg2).
import * as THREE from 'three'
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'
import { REGION_RADIUS_M } from '../src/story.js'
import { buildRoadRegion } from './lib/story-region.mjs'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const seeds = arg('seeds', '1385724447').split(',')
const AT = arg('at', null)?.split(',').map(Number)
const MARGIN = +arg('margin', 1.0), CELL = 0.25, BOX = 70, RCAP = 30, LEAD = 5, MINTURN = 20
const G = 9.81, HW = P.roadHalfWidth ?? 5

// The Ranger (data/ranger.js): rear-axle-centre radius at full lock, kerb-to-kerb (outer front tyre) radius, and the
// radius a 15 km/h turn takes at a comfortable 0.25 g (DEC-501's comfort figure) — the speed envelope's own limit at
// 15 km/h (vehicle.js: maxSteer / (1 + v / speedSteerRef)) is looser, so 0.25 g sets it.
const L = P.wheelbase, d = P.maxSteerAngle, t2 = P.trackFront / 2
const R_LOCK = L / Math.tan(d)
const R_KERB = Math.hypot(R_LOCK + t2 + 0.12, L)
const v15 = 15 / 3.6, R_15 = Math.max(v15 * v15 / (0.25 * G), L / Math.tan(d / (1 + v15 / P.speedSteerRef)))

// Tag every promoted node id with the pass that made it (the census reads, never changes, the build).
const made = new Map()
for (const m of ['_v2CommitPromotion', '_v2CommitMidSpan', '_v2JoinOne', '_v2CrossOne']) {
  const f = RoadSystem.prototype[m]
  RoadSystem.prototype[m] = function (...a) {
    const before = new Set(this._promoted.keys())
    const r = f.apply(this, a)
    for (const k of this._promoted.keys()) if (!before.has(k)) made.set(k, m)
    return r
  }
}
const CAUSE = { _v2CommitPromotion: 'T-promotion', _v2CommitMidSpan: 'T-promotion', _v2JoinOne: 'overlap-join', _v2CrossOne: 'crossing-X' }

function census (seedStr) {
  made.clear()
  const { road, C } = buildRoadRegion(seedStr)
  const nodes = road._detectNodeJunctions()
  const net = road._network
  // Ribbon trims: a run's end at a padded / connector node is cut back to the mouth.
  const trim = new Map()   // runKey → [lo, hi] arc kept
  for (const n of nodes.values()) {
    if (!n.ring && !n.deg2) continue
    for (const g of n.legs) {
      const e = net.get(g.runKey); if (!e) continue
      const Lr = e.polyCum.at(-1), cut = g.weld ? g.mouth : (g.cutback ?? g.mouth ?? 10)
      const t = trim.get(g.runKey) ?? [0, Lr]
      if (g.arc < 1e-6) t[0] = Math.max(t[0], cut); else t[1] = Math.min(t[1], Lr - cut)
      trim.set(g.runKey, t)
    }
  }
  const N = Math.round(2 * BOX / CELL)
  const rows = []
  for (const node of nodes.values()) {
    if (node.legs.length < 2 || (!node.ring && !node.deg2)) continue
    const ox = node.pos.x, oz = node.pos.z
    if (Math.hypot(ox - C.x, oz - C.z) > REGION_RADIUS_M) continue
    // ── pavement raster around the node
    const pav = new Uint8Array(N * N)
    const ix = x => Math.floor((x - ox + BOX) / CELL), iz = z => Math.floor((z - oz + BOX) / CELL)
    const stampSeg = (ax, az, bx, bz, r) => {
      const x0 = Math.max(0, ix(Math.min(ax, bx) - r)), x1 = Math.min(N - 1, ix(Math.max(ax, bx) + r))
      const z0 = Math.max(0, iz(Math.min(az, bz) - r)), z1 = Math.min(N - 1, iz(Math.max(az, bz) + r))
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const px = ox - BOX + (i + 0.5) * CELL, pz = oz - BOX + (j + 0.5) * CELL
        const u = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2))
        const qx = ax + dx * u - px, qz = az + dz * u - pz
        if (qx * qx + qz * qz <= r * r) pav[j * N + i] = 1
      }
    }
    const near = (x, z) => Math.abs(x - ox) < BOX + 10 && Math.abs(z - oz) < BOX + 10
    for (const [k, e] of net) {
      const pts = e.points, cum = e.polyCum; if (!pts || pts.length < 2) continue
      const [lo, hi] = trim.get(k) ?? [0, cum.at(-1)]
      for (let i = 0; i < pts.length - 1; i++) {
        if (cum[i + 1] <= lo || cum[i] >= hi) continue
        const a = pts[i], b = pts[i + 1]
        if (!near(a.x, a.z) && !near(b.x, b.z)) continue
        const ua = Math.max(0, (lo - cum[i]) / (cum[i + 1] - cum[i] || 1)), ub = Math.min(1, (hi - cum[i]) / (cum[i + 1] - cum[i] || 1))
        stampSeg(a.x + (b.x - a.x) * ua, a.z + (b.z - a.z) * ua, a.x + (b.x - a.x) * ub, a.z + (b.z - a.z) * ub, HW)
      }
    }
    for (const m of nodes.values()) {
      if (!near(m.pos.x, m.pos.z)) continue
      if (m.deg2) { const q = m.deg2.points; for (let i = 0; i < q.length - 1; i++) stampSeg(q[i].x, q[i].z, q[i + 1].x, q[i + 1].z, m.deg2.halfWidth ?? HW) }
      if (m.ring) {
        const ring = m.ring
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
        for (const p of ring) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z) }
        for (let j = Math.max(0, iz(z0)); j <= Math.min(N - 1, iz(z1)); j++) for (let i = Math.max(0, ix(x0)); i <= Math.min(N - 1, ix(x1)); i++) {
          const px = ox - BOX + (i + 0.5) * CELL, pz = oz - BOX + (j + 0.5) * CELL
          let inside = false
          for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
            const A = ring[a], B = ring[b]
            if ((A.z > pz) !== (B.z > pz) && px < (B.x - A.x) * (pz - A.z) / (B.z - A.z) + A.x) inside = !inside
          }
          if (inside) pav[j * N + i] = 1
        }
      }
    }
    // erode by MARGIN (a disc): ok = every cell within MARGIN paved
    const rc = Math.ceil(MARGIN / CELL), disc = []
    for (let dj = -rc; dj <= rc; dj++) for (let di = -rc; di <= rc; di++) if (Math.hypot(di, dj) * CELL <= MARGIN) disc.push([di, dj])
    const ok = new Uint8Array(N * N)
    for (let j = rc; j < N - rc; j++) for (let i = rc; i < N - rc; i++) {
      if (!pav[j * N + i]) continue
      let all = 1
      for (const [di, dj] of disc) if (!pav[(j + dj) * N + i + di]) { all = 0; break }
      ok[j * N + i] = all
    }
    const okAt = (x, z) => { const i = ix(x), j = iz(z); return i >= 0 && j >= 0 && i < N && j < N && ok[j * N + i] === 1 }
    // ── per leg: the mouth point and the OUTWARD heading there
    const legs = node.legs.map(g => {
      const e = net.get(g.runKey); if (!e) return null
      const Lr = e.polyCum.at(-1), st = g.arc < 1e-6, mo = g.mouth ?? g.cutback ?? 10
      const s = st ? mo : Lr - mo, s2 = st ? Math.min(Lr, s + 3) : Math.max(0, s - 3)
      const p = road.runPointAt(g.runKey, s), q = road.runPointAt(g.runKey, s2)
      if (!p || !q) return null
      const l = Math.hypot(q.x - p.x, q.z - p.z) || 1
      return { g, x: p.x, z: p.z, hx: (q.x - p.x) / l, hz: (q.z - p.z) / l }
    })
    // the cause
    let cause
    if (node.deg2) cause = 'connector'
    else if (node.legs.length === 2) cause = 'kink-pad'
    else {
      const g = node.legs[0], e = net.get(g.runKey), cell = String(g.arc < 1e-6 ? e.cellA : e.cellB), k = road._promoted
      const key = [...k.keys()].find(kk => Math.hypot(k.get(kk).pos.x - ox, k.get(kk).pos.z - oz) < 1)
      cause = key ? (CAUSE[made.get(key)] ?? 'promoted?') : (cell.endsWith(',-2') ? 'bend-node' : 'lattice-site')
    }
    for (const A of legs) for (const B of legs) {
      if (!A || !B || A === B) continue
      const hA = { x: -A.hx, z: -A.hz }, hB = { x: B.hx, z: B.hz }   // inbound on A, outbound on B
      const cr = hA.x * hB.z - hA.z * hB.x, th = Math.atan2(cr, hA.x * hB.x + hA.z * hB.z)
      const deg = Math.abs(th) * 180 / Math.PI
      const legDeg = 180 - Math.acos(Math.max(-1, Math.min(1, A.g.dir.x * B.g.dir.x + A.g.dir.z * B.g.dir.z))) * 180 / Math.PI
      if (deg < MINTURN || deg > 178) { if (deg > 178) rows.push({ x: ox, z: oz, legs: node.legs.length, cause, turn: deg, legTurn: legDeg, R: 0, uturn: true }); continue }
      const sg = Math.sign(th), pA = { x: -hA.z, z: hA.x }, pB = { x: -hB.z, z: hB.x }
      const feasible = (a, b, R) => {
        const PAx = A.x + a * pA.x, PAz = A.z + a * pA.z, PBx = B.x + b * pB.x, PBz = B.z + b * pB.z
        const Dx = PBx + sg * R * pB.x - PAx - sg * R * pA.x, Dz = PBz + sg * R * pB.z - PAz - sg * R * pA.z
        // t·hA − u·hB = D
        const det = -hA.x * hB.z + hB.x * hA.z
        const t = (Dx * -hB.z + hB.x * Dz) / det, u = (hA.x * Dz - hA.z * Dx) / det
        const TAx = PAx + t * hA.x, TAz = PAz + t * hA.z, TBx = PBx + u * hB.x, TBz = PBz + u * hB.z
        const Cx = TAx + sg * R * pA.x, Cz = TAz + sg * R * pA.z
        for (let s = -LEAD; s <= 0; s += CELL) if (!okAt(TAx + s * hA.x, TAz + s * hA.z)) return false
        for (let s = 0; s <= LEAD; s += CELL) if (!okAt(TBx + s * hB.x, TBz + s * hB.z)) return false
        const a0 = Math.atan2(TAz - Cz, TAx - Cx), n = Math.ceil(Math.abs(th) * R / CELL)
        for (let i = 1; i < n; i++) { const an = a0 + th * i / n; if (!okAt(Cx + R * Math.cos(an), Cz + R * Math.sin(an))) return false }
        return { TAx, TAz, TBx, TBz, Cx, Cz }
      }
      const offs = []; for (let a = -HW; a <= HW + 1e-9; a += HW / 4) offs.push(a)
      const fits = R => { for (const a of offs) for (const b of offs) { const f = feasible(a, b, R); if (f) return { a, b, ...f } } return null }
      let R = 0, at = null
      for (let r = RCAP; r >= 1; r -= 1) { const f = fits(r); if (f) { R = r; at = f; break } }
      if (R && R < RCAP) for (let r = R + 0.75; r > R; r -= 0.25) { const f = fits(r); if (f) { R = r; at = f; break } }
      rows.push({ x: ox, z: oz, legs: node.legs.length, cause, turn: deg, legTurn: legDeg, R, a: at?.a, b: at?.b, kA: A.g.runKey, kB: B.g.runKey })
      if (AT && Math.hypot(ox - AT[0], oz - AT[1]) < 3 && at) {
        const a0 = Math.atan2(at.TAz - at.Cz, at.TAx - at.Cx), pts = [0, 0.25, 0.5, 0.75, 1].map(f => [at.Cx + R * Math.cos(a0 + th * f), at.Cz + R * Math.sin(a0 + th * f)])
        console.log(`AT turn ${deg.toFixed(0)} R ${R} A mouth (${A.x.toFixed(1)},${A.z.toFixed(1)}) h(${hA.x.toFixed(2)},${hA.z.toFixed(2)}) B mouth (${B.x.toFixed(1)},${B.z.toFixed(1)}) h(${hB.x.toFixed(2)},${hB.z.toFixed(2)}) C (${at.Cx.toFixed(1)},${at.Cz.toFixed(1)})`)
        for (const [x, z] of pts) { const q = road.queryNearest(x, z, 40); console.log(`   arc (${x.toFixed(1)},${z.toFixed(1)}) nearest road ${q?.point ? Math.hypot(q.point.x - x, q.point.z - z).toFixed(1) : '-'} m`) }
      }
    }
  }
  return { rows, nodes: [...nodes.values()].filter(n => n.legs.length >= 2 && (n.ring || n.deg2) && Math.hypot(n.pos.x - C.x, n.pos.z - C.z) <= REGION_RADIUS_M).length }
}

console.log(`Ranger: full-lock rear-axle radius ${R_LOCK.toFixed(2)} m, kerb-to-kerb radius ${R_KERB.toFixed(2)} m (circle ${(2 * R_KERB).toFixed(1)} m), comfortable 15 km/h radius ${R_15.toFixed(2)} m; margin ${MARGIN} m`)
for (const s of seeds) {
  const t0 = Date.now()
  const { rows, nodes } = census(s)
  const lock = rows.filter(r => r.R < R_LOCK), comf = rows.filter(r => r.R < R_15)
  const key = r => `${r.x.toFixed(0)},${r.z.toFixed(0)}`
  const nLock = new Set(lock.map(key)).size, nComf = new Set(comf.map(key)).size
  const byCause = {}; for (const r of comf) byCause[r.cause] = (byCause[r.cause] ?? 0) + 1
  const byCauseNodes = {}; for (const r of rows) (byCauseNodes[r.cause] ??= new Set()).add(key(r))
  console.log(`seed ${s}: ${nodes} nodes, ${rows.length} turning pairs; below lock ${lock.length} pairs at ${nLock} nodes; below 15 km/h ${comf.length} pairs at ${nComf} nodes  (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  for (const r of [...comf].sort((a, b) => a.R - b.R).slice(0, 8)) console.log(`   (${r.x.toFixed(0)}, ${r.z.toFixed(0)}) ${r.cause} legs ${r.legs} turn ${r.turn.toFixed(0)}° (node ${r.legTurn.toFixed(0)}°) R ${r.R.toFixed(2)} m${r.uturn ? ' U' : ''}`)
  console.log('JSON ' + JSON.stringify({ seed: s, nodes, pairs: rows.length, nodesByCause: Object.fromEntries(Object.entries(byCauseNodes).map(([k, v]) => [k, v.size])), rows: rows.map(r => ({ ...r, x: +r.x.toFixed(1), z: +r.z.toFixed(1), turn: +r.turn.toFixed(1), legTurn: +r.legTurn.toFixed(1) })) }))
}
