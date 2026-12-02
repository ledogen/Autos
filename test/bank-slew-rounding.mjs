// GATE (BUG-277, DEC-589) — the bank's slew corners are rounded over camberRoundM (16 m), at the root.
// _computeCamberArrays is the one bank routine the ribbon, the carve, physics and gradeY/surface read. On a synthetic
// S-bend (4 m points, like the network's) this pins:
//   1. the in-lane wheel track's bank bump (l·sin θ under an 8 m straightedge, l = 3.215 m) at the slew corners is
//      small, and the unrounded march (camberRoundM 0) is large on the same road, so the check bites;
//   2. the rate limit holds (|θ'| ≤ roadCamberRate);
//   3. a steady corner's bank is unchanged (the raw march held over the 16 m window → rounded == raw);
//   4. the run's ends are untouched (start = seed, end = the march's end: the BUG-19 seed chain).
// Pure maths on one RoadSystem method; no world build.
import { RoadSystem } from '../src/road.js'
import { RANGER_PARAMS } from '../data/ranger.js'

const D = Math.PI / 180, H = 0.5, LANE = 2.5 + RANGER_PARAMS.trackRear / 2, SEED = 0.02
const R = RANGER_PARAMS.roadCamberRate * D
let fails = 0
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++ }

// S-bend: 120 m straight, 90 m left at R 30, 90 m right at R 30, 120 m straight; points every 4 m.
const pts = [], step = 4
let x = 0, z = 0, h = 0
const go = (len, k) => { for (let s = 0; s < len; s += step) { pts.push({ x, z }); h += k * step; x += step * Math.cos(h); z += step * Math.sin(h) } }
go(120, 0); go(90, 1 / 30); go(90, -1 / 30); go(120, 0); pts.push({ x, z })

const road = new RoadSystem(6, RANGER_PARAMS)
const prof = (roundM) => { const keep = road._params.camberRoundM; road._params.camberRoundM = roundM
  const r = road._computeCamberArrays(pts, 0, SEED); road._params.camberRoundM = keep; return r }
const lerp = ({ arcPos, camberRad }, s) => {
  let lo = 0, hi = arcPos.length - 1
  if (s <= arcPos[0]) return camberRad[0]; if (s >= arcPos[hi]) return camberRad[hi]
  while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (arcPos[m] <= s) lo = m; else hi = m }
  return camberRad[lo] + (camberRad[hi] - camberRad[lo]) * (s - arcPos[lo]) / (arcPos[hi] - arcPos[lo])
}
const built = prof(RANGER_PARAMS.camberRoundM), raw = prof(0)
const L = built.arcPos.at(-1), n = Math.floor(L / H)
const th = (p) => Float64Array.from({ length: n + 1 }, (_, i) => lerp(p, i * H))
const tb = th(built), tr = th(raw)
const worstBump = (t) => { let w = 0; for (let i = 8; i <= n - 8; i++) w = Math.max(w, Math.abs(LANE * (Math.sin(t[i]) - (Math.sin(t[i - 8]) + Math.sin(t[i + 8])) / 2))); return w }

check(RANGER_PARAMS.camberRoundM === 16, `camberRoundM is 16 m (DEC-589): ${RANGER_PARAMS.camberRoundM}`)
const bB = worstBump(tb), bR = worstBump(tr)
check(bR > 0.12, `unrounded march: in-lane bank bump ${(bR * 100).toFixed(1)} cm > 12 cm (the check bites)`)
check(bB < 0.06, `rounded: in-lane bank bump ${(bB * 100).toFixed(1)} cm < 6 cm`)
let rate = 0; for (let i = 1; i <= n; i++) rate = Math.max(rate, Math.abs(tb[i] - tb[i - 1]) / H)
check(rate <= R * (1 + 1e-9), `rate ${(rate / D).toFixed(3)} °/m ≤ ${(R / D).toFixed(2)} °/m`)
let steady = 0, nSteady = 0
for (let i = 16; i <= n - 16; i++) {
  let lo = Infinity, hi = -Infinity; for (let q = -16; q <= 16; q++) { lo = Math.min(lo, tr[i + q]); hi = Math.max(hi, tr[i + q]) }
  if (hi - lo < 1e-9 && Math.abs(tr[i]) > 2 * D) { nSteady++; steady = Math.max(steady, Math.abs(tb[i] - tr[i])) }
}
const peak = (t) => t.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
check(nSteady > 20 && steady < 1e-9, `steady corner bank unchanged: worst ${(steady / D).toExponential(1)}° over ${nSteady} samples; peak ${(peak(tr) / D).toFixed(2)}° → ${(peak(tb) / D).toFixed(2)}°`)
check(built.camberRad[0] === SEED && built.camberRad.at(-1) === raw.camberRad.at(-1), 'run ends untouched (start = seed, end = march end)')

console.log(fails ? `\nbank-slew-rounding: ${fails} FAIL` : '\nbank-slew-rounding: PASS')
process.exit(fails ? 1 : 0)
