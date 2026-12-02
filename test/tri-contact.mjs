// test/tri-contact.mjs — QUAL-38 step 1 gate: the sphere-vs-triangle contact (src/world-contacts.js `_triContacts`,
// `closestPointOnTriangle`, Ericson §5.1.5) that the lab ramp and the barrel cube's kick ramp collide through.
//
// One triangle on the y = 0 plane, A(0,0,0) B(1,0,0) C(0,0,1), a sphere of r = 0.5 at hand-placed centres:
//   face    over the interior: closest point straight below, normal +y, depth r − height
//   edge    beyond each edge (AB, AC, BC): closest point the foot on that edge
//   vertex  beyond each corner: closest point the corner itself
//   miss    too high over the face: no contact; centre ON the face: skipped (WR-05, zero-length normal)
// Every expected value is worked out by hand in the comment beside it.
import { _triContacts, closestPointOnTriangle } from '../src/world-contacts.js'

const fails = []
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails.push(msg) }
const near = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol

const A = [0, 0, 0], B = [1, 0, 0], C = [0, 0, 1]
const TRIS = [[A, B, C]]
const r = 0.5

// closestPointOnTriangle: every Voronoi region of the triangle
const cases = [
  ['face interior', [0.25, 0.3, 0.25], [0.25, 0, 0.25]],
  ['edge AB', [0.5, 0.3, -0.2], [0.5, 0, 0]],
  ['edge AC', [-0.2, 0.3, 0.5], [0, 0, 0.5]],
  ['edge BC', [0.75, 0.3, 0.75], [0.5, 0, 0.5]],   // foot of (0.75, 0.75) on x + z = 1 is its midpoint
  ['vertex A', [-0.2, 0.3, -0.2], A],
  ['vertex B', [1.2, 0.3, -0.2], B],
  ['vertex C', [-0.2, 0.3, 1.2], C],
]
for (const [name, p, want] of cases) {
  const cp = closestPointOnTriangle(...p, ...A, ...B, ...C)
  check(near(cp.x, want[0]) && near(cp.y, want[1]) && near(cp.z, want[2]),
    `closest point, ${name}: (${cp.x}, ${cp.y}, ${cp.z}) = (${want})`)
}

// _triContacts: depth = r − |P − cp|, normal = (P − cp)/|P − cp|, contactPoint = cp, appended to `hits` in place
function contact (name, p, wantCp, wantDist) {
  const hits = [{ keep: true }]
  _triContacts(TRIS, ...p, r, hits)
  const h = hits[1]
  check(hits[0].keep && hits.length === 2, `${name}: one contact appended after the existing hit (${hits.length - 1})`)
  if (!h) return
  const d = [p[0] - wantCp[0], p[1] - wantCp[1], p[2] - wantCp[2]]
  check(near(h.depth, r - wantDist), `${name}: depth ${h.depth} = ${r - wantDist}`)
  check(near(h.normal.x, d[0] / wantDist) && near(h.normal.y, d[1] / wantDist) && near(h.normal.z, d[2] / wantDist),
    `${name}: normal (${h.normal.x.toFixed(6)}, ${h.normal.y.toFixed(6)}, ${h.normal.z.toFixed(6)}) points from the triangle to the centre`)
  check(near(h.contactPoint.x, wantCp[0]) && near(h.contactPoint.y, wantCp[1]) && near(h.contactPoint.z, wantCp[2]),
    `${name}: contact point (${h.contactPoint.x}, ${h.contactPoint.y}, ${h.contactPoint.z})`)
}
contact('face', [0.25, 0.3, 0.25], [0.25, 0, 0.25], 0.3)                    // depth 0.2, normal +y
contact('edge AB', [0.5, 0.3, -0.2], [0.5, 0, 0], Math.sqrt(0.13))         // √(0.3² + 0.2²) = 0.3606, depth 0.1394
contact('edge BC', [0.75, 0.3, 0.75], [0.5, 0, 0.5], Math.sqrt(0.215))     // √(0.25² + 0.3² + 0.25²) = 0.4637, depth 0.0363
contact('vertex A', [-0.2, 0.3, -0.2], A, Math.sqrt(0.17))                 // √(0.2² + 0.3² + 0.2²) = 0.4123, depth 0.0877

const miss = []
_triContacts(TRIS, 0.25, 0.6, 0.25, r, miss)
check(miss.length === 0, `miss: a centre 0.6 m over the face (> r) makes no contact (${miss.length})`)
const far = []
_triContacts(TRIS, 1.2, 0.3, 1.2, r, far)                                     // nearest is BC's midpoint, √(0.49+0.09+0.49) = 1.03 m
check(far.length === 0, `miss: a centre 1.03 m beyond edge BC makes no contact (${far.length})`)
const on = []
_triContacts(TRIS, 0.25, 0, 0.25, r, on)
check(on.length === 0, `on the face: dist 0 is skipped, no zero-length normal (WR-05) (${on.length})`)

if (fails.length) { console.log(`\n${fails.length} FAIL`); process.exit(1) }
console.log('\ntri-contact: all PASS')
