// BUG-261 rainy-day script (NOT a gate): the BUG-258 crease census's STEP segments (> 0.5 m within 0.1 m), each located
// and classed by cause (boreNotch; armflip; sweep = a bend's center of curvature; union; jpad; connector; stream; poiPad;
// footprint; other). portalMound = the designed BUG-81 mound face at a portal line, behind the collar: NOT a step (DEC-604),
// so the summary reports it apart and leaves it out of the step count. portalFill (BUG-299) = a step on a portal line beyond
// the mound where the approach rides on fill: the fill bank outside the span against the funnel's ground inside it.
//   node test/bug261-step-census.mjs census <seed…>  |  site <seed> <x> <z> [half]  |  summary <file.jsonl…>
import { buildWorld, rig, scanWindow } from './bug258-crease-census.mjs'
import { REGION_RADIUS_M } from '../src/story.js'
import { seedFor } from '../src/seed.js'

const S = 64, EW_N = +(process.env.EW_N ?? 40)

// The census's jump probe, returning the jump's two sides a, b (0.1 m apart).
function locate (h, x, z) {
  let best = null
  for (let k = 0; k < 8; k++) {
    const ux = Math.cos(k * Math.PI / 8), uz = Math.sin(k * Math.PI / 8)
    let prev = h(x - 1.5 * ux, z - 1.5 * uz)
    for (let t = -1.4; t <= 1.5001; t += 0.1) {
      const cur = h(x + t * ux, z + t * uz)
      if (Math.abs(cur - prev) > Math.max(0.5, best?.j ?? 0)) best = { j: Math.abs(cur - prev), a: [x + (t - 0.1) * ux, z + (t - 0.1) * uz], b: [x + t * ux, z + t * uz] }
      prev = cur
    }
  }
  return best
}

// Bisect the jump down to 1 mm so a/b straddle the discontinuity itself.
function tighten (h, a, b) {
  let ha = h(...a), hb = h(...b)
  for (let i = 0; i < 7; i++) {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], hm = h(...m)
    if (Math.abs(hm - ha) > Math.abs(hb - hm)) { b = m; hb = hm } else { a = m; ha = hm }
  }
  return { a, b, j: Math.abs(hb - ha) }
}

export function classify (ctx, x, z) {
  const { terr, off, restore, road } = ctx, H = terr.analyticHeight
  const L = locate(H, x, z); if (!L) return null
  const { a, b } = L, jt = tighten(H, L.a, L.b).j, j = L.j
  const ra = road._resolveRoadSurface(...a), rb = road._resolveRoadSurface(...b)
  const ja = road._junctionPadCarve(a[0], a[1], 1), jb = road._junctionPadCarve(b[0], b[1], 1)
  const ca = road._connectorCarve(a[0], a[1], 1), cb = road._connectorCarve(b[0], b[1], 1)
  const lat = (r, p) => r ? +Math.hypot(p[0] - r.point.x, p[1] - r.point.z).toFixed(1) : null
  const fact = {
    j: +j.toFixed(2), jt: +jt.toFixed(2), a: a.map((v) => +v.toFixed(3)), run: [ra?.runKey ?? null, rb?.runKey ?? null],
    arc: [ra?.arcS != null ? +ra.arcS.toFixed(1) : null, rb?.arcS != null ? +rb.arcS.toFixed(1) : null],
    lat: [lat(ra, a), lat(rb, b)], riv: [ra?.rivals.length ?? 0, rb?.rivals.length ?? 0], end: [!!ra?.endRadial, !!rb?.endRadial],
    jpad: [ja ? +ja.blendW.toFixed(2) : null, jb ? +jb.blendW.toFixed(2) : null], conn: [!!ca, !!cb],
  }
  // Ablation: which source switched off takes the jump under 0.5 m.
  const abl = {}
  for (const c of ['poiPad', 'jpad', 'stream', 'union']) { off[c](); abl[c] = +Math.abs(H(...a) - H(...b)).toFixed(2); restore() }
  const cc = road._connectorCarve; road._connectorCarve = () => null; abl.conn = +Math.abs(H(...a) - H(...b)).toFixed(2); road._connectorCarve = cc
  fact.abl = abl
  // Bore spans: which side of the jump is inside one (the resolved run's arc), and how far from its nearer portal.
  const bore = (r) => { const sp = r && road.boreSpanAt(r.runKey, r.arcS); return sp ? +road._boreDepthIn(r.runKey, sp, r.arcS).toFixed(1) : null }
  fact.bore = [bore(ra), bore(rb)]
  const latMin = Math.min(fact.lat[0] ?? 99, fact.lat[1] ?? 99), rm = (road._params.tunnelBoreRadius ?? 8) + 1.5
  // Cause.
  let cause
  const portalLine = (fact.bore[0] == null) !== (fact.bore[1] == null)
  const outSide = fact.bore[0] == null ? a : b                  // BUG-299: the side outside the span, on its approach
  if (portalLine && latMin <= rm + 0.5) cause = 'portalMound'
  else if (portalLine && H(...outSide) > terr.rawHeightWorld(...outSide) + 0.25) cause = 'portalFill'
  else if (fact.bore[0] != null || fact.bore[1] != null) cause = 'boreNotch'
  else if (fact.lat[0] >= 34 || fact.lat[1] >= 34) cause = 'footprint'
  else if (ra && rb && ra.runKey === rb.runKey && Math.abs(ra.arcS - rb.arcS) > 15) cause = 'armflip'
  else if (ra && rb && ra.runKey === rb.runKey && Math.abs(ra.arcS - rb.arcS) > 1) cause = 'sweep'
  else if (ra && rb && ra.runKey !== rb.runKey) cause = 'runflip'
  else if (!ra !== !rb) cause = 'resolverEdge'
  else if (abl.jpad < 0.5 || (!ja !== !jb)) cause = 'jpad'
  else if (abl.conn < 0.5) cause = 'connector'
  else if (abl.union < 0.5) cause = 'union'
  else if (abl.stream < 0.5) cause = 'stream'
  else if (abl.poiPad < 0.5) cause = 'poiPad'
  else cause = 'other'
  return { cause, ...fact }
}

function rng (s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

function earthworkChunks (road) {
  const set = new Set(), REACH = 50
  for (const [, e] of road._network) {
    const p = e.points; if (!p || p.length < 2) continue
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], m = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 8))
      for (let t = 0; t <= m; t++) {
        const x = a.x + (b.x - a.x) * t / m, z = a.z + (b.z - a.z) * t / m
        for (let cx = Math.floor((x - REACH) / S); cx <= Math.floor((x + REACH) / S); cx++)
          for (let cz = Math.floor((z - REACH) / S); cz <= Math.floor((z + REACH) / S); cz++) set.add(cx + ',' + cz)
      }
    }
  }
  return set
}

const [mode, ...args] = process.argv.slice(2)
if (mode === 'census') {
  for (const s of args) {
    const W = buildWorld(s), ctx = rig(W.seed, W.road)
    const inR = (cx, cz) => Math.hypot((cx + 0.5) * S - W.C.x, (cz + 0.5) * S - W.C.z) <= REGION_RADIUS_M
    const ew = [...earthworkChunks(W.road)].map((k) => k.split(',').map(Number)).filter(([cx, cz]) => inR(cx, cz))
    const r = rng(seedFor(W.seed, 'bug258')), a = ew.slice()
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
    const sample = a.slice(0, EW_N), steps = []
    for (const [cx, cz] of sample) for (const g of scanWindow(ctx, cx * S, cz * S, S)) {
      if (g.edges < 3 || g.cls !== 'step') continue
      steps.push({ x: g.x, z: g.z, len: g.len, dmax: g.dmax, ...classify(ctx, g.x, g.z) })
    }
    console.log(JSON.stringify({ seed: s, ewChunks: ew.length, ewSampled: sample.length, steps }))
  }
} else if (mode === 'site') {
  const [s, X, Z, Hf] = args, half = +(Hf ?? 32), W = buildWorld(s), ctx = rig(W.seed, W.road)
  for (const g of scanWindow(ctx, Math.round(+X - half), Math.round(+Z - half), 2 * half)) {
    if (g.edges < 3 || g.cls !== 'step') continue
    console.log(JSON.stringify({ x: g.x, z: g.z, len: g.len, dmax: g.dmax, ...classify(ctx, g.x, g.z) }))
  }
} else if (mode === 'summary') {
  const { readFileSync } = await import('node:fs')
  const rows = args.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
  const q = (v, f) => v.length ? v.slice().sort((x, y) => x - y)[Math.floor(f * (v.length - 1))] : 0
  const by = {}, all = []
  let designed = 0
  for (const w of rows) {
    const sc = w.ewChunks / w.ewSampled
    for (const st of w.steps) {
      if (st.cause === 'portalMound') { designed += sc; continue }   // DEC-604: designed, not a step
      const c = st.cause ?? 'unlocated', b = by[c] ??= { n: 0, js: [], sites: [] }
      b.n += sc; b.js.push(st.j ?? 0); b.sites.push({ seed: w.seed, x: st.x, z: st.z, j: st.j }); all.push(st.j ?? 0)
    }
  }
  const N = rows.length
  console.log(`${N} worlds, ${all.length} sampled steps; per world (scaled) ${(Object.values(by).reduce((a, b) => a + b.n, 0) / N).toFixed(0)}; jump med/p90/max ${q(all, .5).toFixed(2)}/${q(all, .9).toFixed(2)}/${q(all, 1).toFixed(2)} m`)
  console.log(`(not counted: ${(designed / N).toFixed(1)} portal mound faces per world, designed — DEC-604)`)
  for (const [c, b] of Object.entries(by).sort((x, y) => y[1].n - x[1].n)) {
    console.log(`${c.padEnd(13)} ${(b.n / N).toFixed(1).padStart(6)}/world  sampled ${String(b.js.length).padStart(4)}  jump med/p90/max ${q(b.js, .5).toFixed(2)}/${q(b.js, .9).toFixed(2)}/${q(b.js, 1).toFixed(2)} m`)
    if (process.env.SITES) for (const t of b.sites.sort((x, y) => y.j - x.j).slice(0, +process.env.SITES)) console.log('   ', JSON.stringify(t))
  }
}
