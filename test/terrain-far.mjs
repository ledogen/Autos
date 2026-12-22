// test/terrain-far.mjs — PERF-59 (DEC-726) gate: the far ring (src/terrain-far.js) and its swap rule (src/terrain.js).
//
// Part 1, the builder, per quality tier (ring + warm, the haze reach main.js gives it) on three pinned random seeds:
//   heights   every surface vertex IS height() (bit-exact); between vertices the coarse mesh stays within its
//             spacing's error (p95 bound), so no far hill floats or sinks off the land;
//   seam      every segment of the hole's edge is closed twice: a ring triangle owns it on the outside and a
//             skirt quad hangs FAR_SKIRT below it facing the hole, deeper than the ring edge ever sits above the
//             1 m ground there — so no sky shows through the seam;
//   covers    no ring triangle reaches into the hole (the near chunks' built square); skirts lie on its edge;
//   reach     the ring reaches E in every direction (the fog closes inside it), surface normals point up.
// Part 3, the far roads: the ribbon runs unbroken from the near square to the fog, faces up, skips tunnels, no far land covers it.
// Part 2, the swap rule (TerrainSystem with a stub Worker pool): a ring is requested only when the whole square
//   around the stream chunk is built; the old ring stays while the new row builds; after the swap the kept band
//   behind is hidden; a fast run keeps the old ring and its hole until a new square is built, following the build
//   front at sustained speed; a stream jump keeps the old ring until the new one lands (never no ring).
import { height, makeTerrainNoise, CHUNK_SIZE as C } from '../src/terrain-height.js'
import { buildFarRing, farLook, farSpacing, FAR_HAZE_K, FAR_SKIRT } from '../src/terrain-far.js'
import { RANGER_PARAMS as P } from '../data/ranger.js'

let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; console.log('  FAIL ' + msg) } }
const SEEDS = [2654449719, 1172941705, 3913390307]   // pinned random seeds (never the test seed 6)
const TIERS = { Low: [1, 1, 0.008], Normal: [2, 1, 0.004], High: [3, 3, 0.0027], Ultra: [4, 4, 0.002] }   // main.js QUALITY_PRESETS

console.log('Part 1: the builder')
for (const [tier, [ring, warm, rho]] of Object.entries(TIERS)) {
  const k = ring + warm, built = k * C - 8
  const R = Math.max(built, Math.min(990, FAR_HAZE_K / rho)), E = R + C, s = farSpacing(k)
  for (const seed of SEEDS) {
    const n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
    const hx = (seed % 7) - 3, hz = (seed % 5) - 2
    const g = buildFarRing(h, { hx, hz, k, E, s, seed, look: farLook(P) })
    const { pos, col, idx, ox, oz } = g
    const W = (2 * k + 1) * C   // hole [0, W]² in mesh-local coordinates
    const lcx = W / 2, lcz = W / 2
    const tag = `${tier} seed ${seed}`
    const nv = pos.length / 3
    // Skirt vertices: y is FAR_SKIRT under height(); surface vertices: y is height().
    const skirt = new Uint8Array(nv)
    let badH = 0, nSkirt = 0
    for (let v = 0; v < nv; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], t = Math.fround(h(ox + x, oz + z))
      if (y === t) continue
      if (Math.abs(y + FAR_SKIRT - t) < 1e-3) { skirt[v] = 1; nSkirt++; continue }
      badH++
    }
    check(badH === 0, `${tag}: ${badH} vertices off height()`)
    check(nSkirt === 8 * W / s, `${tag}: ${nSkirt} skirt vertices, want ${8 * W / s}`)
    for (let c = 0; c < col.length; c++) if (!(col[c] >= 0 && col[c] <= 1)) { check(false, `${tag}: colour ${col[c]} out of [0, 1]`); break }

    // Triangles: surface (no skirt vertex) vs skirt.
    const inside = (x, z) => x > 1e-6 && x < W - 1e-6 && z > 1e-6 && z < W - 1e-6
    const onEdge = (x, z) => (Math.abs(x) < 1e-6 || Math.abs(x - W) < 1e-6) ? (z > -1e-6 && z < W + 1e-6)
      : (Math.abs(z) < 1e-6 || Math.abs(z - W) < 1e-6) && x > -1e-6 && x < W + 1e-6
    const edgeOwners = new Map()   // "x0,z0|x1,z1" (sorted) → { surf, skirt }
    const ek = (a, b) => { const A = `${pos[a * 3]},${pos[a * 3 + 2]}`, B = `${pos[b * 3]},${pos[b * 3 + 2]}`; return A < B ? `${A}|${B}` : `${B}|${A}` }
    let intrude = 0, down = 0, badSkirt = 0, rMaxByAz = new Float64Array(36), errs = []
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2]
      const vs = [a, b, c], sk = vs.filter(v => skirt[v]).length
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2]
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az
      const wx = pos[c * 3] - ax, wy = pos[c * 3 + 1] - ay, wz = pos[c * 3 + 2] - az
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
      if (sk === 0) {
        const cx = (ax + pos[b * 3] + pos[c * 3]) / 3, cz = (az + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3
        if (inside(cx, cz) || vs.some(v => inside(pos[v * 3], pos[v * 3 + 2]))) intrude++
        if (ny <= 0) down++
        for (const [p, q] of [[a, b], [b, c], [c, a]]) {
          if (onEdge(pos[p * 3], pos[p * 3 + 2]) && onEdge(pos[q * 3], pos[q * 3 + 2])) {
            const e = edgeOwners.get(ek(p, q)) ?? { surf: 0, skirt: 0 }; e.surf++; edgeOwners.set(ek(p, q), e)
          }
        }
        const d = Math.hypot(cx - lcx, cz - lcz), az36 = Math.floor(((Math.atan2(cz - lcz, cx - lcx) + Math.PI) / (2 * Math.PI)) * 36) % 36
        rMaxByAz[az36] = Math.max(rMaxByAz[az36], d)
        // interior error: a random point of the triangle against height()
        const r1 = ((t * 7919) % 1000) / 1000, r2 = ((t * 104729) % 1000) / 1000, [u, w] = r1 + r2 > 1 ? [1 - r1, 1 - r2] : [r1, r2]
        errs.push(Math.abs(ay + uy * u + wy * w - h(ox + ax + ux * u + wx * w, oz + az + uz * u + wz * w)))
      } else {
        // skirt: on the edge, and facing the hole centre
        if (vs.some(v => !onEdge(pos[v * 3], pos[v * 3 + 2]))) badSkirt++
        const mx = (ax + pos[b * 3] + pos[c * 3]) / 3, mz = (az + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3
        if (nx * (lcx - mx) + nz * (lcz - mz) <= 0) badSkirt++
        const tops = vs.filter(v => !skirt[v])
        if (tops.length === 2) { const e = edgeOwners.get(ek(tops[0], tops[1])) ?? { surf: 0, skirt: 0 }; e.skirt++; edgeOwners.set(ek(tops[0], tops[1]), e) }
      }
    }
    check(intrude === 0, `${tag}: ${intrude} ring triangles reach into the near chunks' square`)
    check(down === 0, `${tag}: ${down} surface triangles face down`)
    check(badSkirt === 0, `${tag}: ${badSkirt} skirt triangles off the edge or facing away from the hole`)
    let open = 0
    for (const [, e] of edgeOwners) if (e.surf !== 1 || e.skirt !== 1) open++
    check(edgeOwners.size === 4 * W / s && open === 0, `${tag}: hole edge ${edgeOwners.size} segments (want ${4 * W / s}), ${open} not closed by ring + skirt`)
    const reach = Math.min(...rMaxByAz)
    check(reach >= E - 2 * s, `${tag}: ring reaches only ${reach.toFixed(0)} m in its shortest direction (want ≥ ${E - 2 * s})`)
    errs.sort((x, y) => x - y)
    const p95 = errs[Math.floor(errs.length * 0.95)], bound = s === 8 ? 1.0 : 2.5
    check(p95 < bound, `${tag}: interior error p95 ${p95.toFixed(2)} m (bound ${bound})`)
    // Seam depth: along the hole edge at 1 m, how far the ring's edge (linear between nodes) sits above the ground.
    let above = 0
    for (let side = 0; side < 4; side++) for (let m = 0; m <= W; m++) {
      const [x, z] = [[m, 0], [W, m], [m, W], [0, m]][side]
      const t0 = Math.floor(m / s) * s, t1 = Math.min(W, t0 + s), f = (m - t0) / s
      const pt = (q) => side % 2 === 0 ? [q, z] : [x, q]
      const [x0, z0] = pt(t0), [x1, z1] = pt(t1)
      const edgeY = h(ox + x0, oz + z0) * (1 - f) + h(ox + x1, oz + z1) * f
      above = Math.max(above, edgeY - h(ox + x, oz + z))
    }
    check(above < FAR_SKIRT, `${tag}: ring edge sits ${above.toFixed(1)} m over the ground, the skirt hangs only ${FAR_SKIRT}`)
    if (seed === SEEDS[0]) console.log(`  ${tier.padEnd(6)} k ${k}  land ${built} → ${Math.round(R)} m  s ${s} m  ${(nv / 1e3).toFixed(1)} k verts  ${(idx.length / 3 / 1e3).toFixed(1)} k tris  err p95 ${p95.toFixed(2)} m  seam max ${above.toFixed(2)} m`)
  }
}

console.log('Part 2: the swap rule')
{
  const posted = []
  globalThis.Worker = class { constructor () { this.onmessage = null } postMessage (m) { posted.push([this, m]) } }
  const { TerrainSystem } = await import('../src/terrain.js')
  const scene = { add () {}, remove () {} }
  const seed = SEEDS[0], n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
  const ts = new TerrainSystem(scene, P, seed)
  ts.setRingRadius(2, 1)   // Normal
  ts.setFarRadius(494)
  const k = 3
  const add = (cx, cz) => ts._chunkMap.set(ts._chunkKey(cx, cz), { cx, cz, mesh: { visible: true, geometry: { dispose () {} } } })
  const answer = () => {   // the pool answers every far request
    for (const [w, m] of posted.splice(0)) {
      if (m.type !== 'far') continue
      const r = buildFarRing(h, { ...m, seed })
      w.onmessage({ data: { type: 'far', seq: m.seq, epoch: m.epoch, key: m.key, hx: m.hx, hz: m.hz, k: m.k, ...r, ms: 0 } })
    }
  }
  const step = (cx, cz) => { ts._lastCcx = cx; ts._lastCcz = cz; ts._updateFar(cx, cz); answer() }
  const vis = (cx, cz) => ts._chunkMap.get(ts._chunkKey(cx, cz))?.mesh.visible
  for (let x = -k; x <= k; x++) for (let z = -k; z <= k; z++) if (x !== 2 || z !== -1) add(x, z)
  step(0, 0)
  check(!ts._far.mesh, 'a ring was built over a square with a chunk missing')
  add(2, -1); step(0, 0)
  check(ts._far.mesh && ts._far.hx === 0 && ts._far.hz === 0, 'no ring once the square around (0,0) is built')
  // Drive one chunk +x: the new row (x = 4) builds; the old ring stays until it is whole.
  for (let z = -k; z <= k; z++) if (z !== 0) add(4, z)
  step(1, 0)
  check(ts._far.mesh && ts._far.hx === 0, 'the old ring was dropped while the new row was still building')
  check(vis(4, 1) === true && vis(-3, 0) === true, 'mid-swap: the new row and the old hole must both draw')
  add(4, 0); step(1, 0)
  check(ts._far.hx === 1 && ts._far.hz === 0, 'the ring did not re-centre once the new square was built')
  check(vis(-3, 0) === false && vis(-3, 3) === false, 'the kept band behind the new hole still draws under the far ring')
  check(vis(-2, 0) === true && vis(4, 0) === true, 'a chunk of the new hole is hidden')
  // A fast run (owner 2026-12-17, free-cam backwards on High): the stream races two chunks on before the new rows build.
  // The old ring must stay up (it used to drop at two chunks off: the whole far ring vanished for ~a second), and the
  // chunk ring must keep its hole's trailing row past the keep ring, so the hole never opens over missing ground.
  step(2, 0); step(3, 0)
  check(ts._far.mesh && ts._far.hx === 1, 'a fast run two chunks past the ring dropped the far ring (the far-ring pop)')
  ts._updateChunkRing(3, 0)
  check(ts._chunkMap.has(ts._chunkKey(-2, 0)) && !ts._chunkMap.has(ts._chunkKey(-3, 0)), 'the chunk ring disposed the live far ring\'s hole (or kept past it)')
  for (const x of [5, 6]) for (let z = -k; z <= k; z++) add(x, z)
  step(3, 0)
  check(ts._far.hx === 3, 'the ring did not re-centre once the run\'s square was built')
  // Sustained speed (browser job, 100 m/s on High: the square around the stream chunk never completes): the ring
  // follows the build front — it re-centres on the nearest built square back along the run, not on nothing.
  for (const x of [7, 8, 9]) for (let z = -k; z <= k; z++) add(x, z)
  step(8, 0)
  check(ts._far.mesh && ts._far.hx === 6 && ts._far.hz === 0, `streaming lags: the ring did not follow to the nearest built square (hx ${ts._far.hx})`)
  // A stream jump onto unbuilt ground: the old ring stays drawn (a far ring that could be drawn is never absent),
  // then re-centres once the new square is built.
  step(9, 9)
  check(ts._far.mesh && ts._far.hx === 6, 'a stream jump dropped the far ring before a new one was ready')
  for (let x = 9 - k; x <= 9 + k; x++) for (let z = 9 - k; z <= 9 + k; z++) add(x, z)
  step(9, 9)
  check(ts._far.hx === 9 && ts._far.hz === 9, 'the ring did not re-centre after the jump once its square was built')
  // The lab hides everything, whatever the ring says.
  step(1, 0); ts.setChunksVisible(false)
  check(vis(0, 0) === false && (!ts._far.mesh || ts._far.mesh.visible === false), 'setChunksVisible(false) left land drawn')
  ts.setChunksVisible(true)
  check(vis(0, 0) === true, 'setChunksVisible(true) left the hole hidden')
}

console.log('Part 3: the far roads')
for (const [tier, [ring, warm, rho]] of Object.entries(TIERS)) {
  const k = ring + warm, R = Math.max(k * C - 8, Math.min(990, FAR_HAZE_K / rho)), E = R + C, s = farSpacing(k), W = (2 * k + 1) * C
  const seed = SEEDS[1], n = makeTerrainNoise(seed), h = (x, z) => height(x, z, n.noiseCoarse, n.noiseFine, n.noiseRegional, P)
  // A winding run through the hole centre, 1.6 km each way, deck = the ground averaged over ±60 m (real cuts and fills), one tunnel.
  const xy = (a) => [32 + 40 * Math.sin(a / 90), 32 + a], pts = []
  for (let a = -1600; a <= 1600; a += 4) {
    const [x, z] = xy(a), [x1, z1] = xy(a + 1), L = Math.hypot(x1 - x, z1 - z)
    let y = 0
    for (let q = -60; q <= 60; q += 10) y += h(...xy(a + q)) / 13
    pts.push(x, y, z, a, (x1 - x) / L, (z1 - z) / L)
  }
  const spans = [{ s0: W / 2 + 40, s1: W / 2 + 80 }], half = P.roadHalfWidth
  const g = buildFarRing(h, { hx: 0, hz: 0, k, E, s, seed, look: farLook(P), roads: { half, dirt: P.roadDirtColor, runs: [{ key: 'r', spans, pts: Float32Array.from(pts) }] } })
  const land = new Map()
  for (let v = 0; v < g.pos.length / 3; v++) { const q = `${g.pos[v * 3] / s},${g.pos[v * 3 + 2] / s}`; if (!land.has(q)) land.set(q, g.pos[v * 3 + 1]) }   // surface vertices come before the skirt's
  const landAt = (x, z) => {
    const i = Math.floor(x / s), j = Math.floor(z / s), u = x / s - i, w = z / s - j
    const [a, b, c, d] = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([p, q]) => land.get(`${p},${q}`))
    return u + w <= 1 ? a + (b - a) * u + (c - a) * w : d + (c - d) * (1 - u) + (b - d) * (1 - w)
  }
  const { pos, mark, idx } = g.road, arcs = []
  let buried = 0, down = 0, inside = 0
  for (let t = 6; t < idx.length; t += 18) {   // a section's middle quad: the pavement, left/right x here/next
    const l0 = idx[t], l1 = idx[t + 1], r0 = idx[t + 2], r1 = idx[t + 5]
    arcs.push([mark[l0 * 4 + 1], mark[l1 * 4 + 1]])
    for (let u = 0; u <= 4; u++) for (let w = 0; w <= 4; w++) {
      const at = (c) => ((pos[l0 * 3 + c] * (4 - u) + pos[r0 * 3 + c] * u) * (4 - w) + (pos[l1 * 3 + c] * (4 - u) + pos[r1 * 3 + c] * u) * w) / 16
      const x = at(0), z = at(2)
      if (x > 0 && x < W && z > 0 && z < W) inside++
      else if (landAt(x, z) > at(1)) buried++
    }
    const e = (p, q, c) => pos[q * 3 + c] - pos[p * 3 + c]
    if (e(l0, l1, 2) * e(l0, r0, 0) - e(l0, l1, 0) * e(l0, r0, 2) <= 0) down++
  }
  check(down === 0, `${tier}: ${down} road quads face down`)
  check(buried === 0, `${tier}: the far land covers the pavement at ${buried} points`)
  check(inside <= 2 * 25, `${tier}: the far road runs ${inside} points into the near square`)
  let gap = 0
  for (let a = Math.ceil(W / 2); a < R; a++) for (const q of [a, -a]) {
    const covered = arcs.some(([a0, a1]) => q >= a0 && q <= a1)
    if (!covered && !(q > spans[0].s0 - 8 && q < spans[0].s1 + 8)) gap++
    if (covered && q > spans[0].s0 + 8 && q < spans[0].s1 - 8) gap++
  }
  check(gap === 0, `${tier}: ${gap} m of road missing between the near tiles and the fog (or drawn through the tunnel)`)
  console.log(`  ${tier.padEnd(6)} road ${arcs.length} sections out to ${Math.round(R)} m, ${idx.length / 3} tris`)
}

console.log(fails ? `FAIL: ${fails} check(s)` : 'PASS: far ring heights, seam, coverage and swap rule')
process.exit(fails ? 1 : 0)
