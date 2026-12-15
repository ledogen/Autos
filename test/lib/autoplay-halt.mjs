// test/lib/autoplay-halt.mjs — run 5c fixes 1 and 2: how the harness stops the truck, and which way it faces on a job's route. PURE (page + node).
// `node test/lib/autoplay-halt.mjs` runs the self-check, each fix against its own failure mode (run 5a's halt held Space at road speed, nobody steering).

/** The handbrake is pulled only below this (m/s). Above it the truck is slowed on the foot brake first. */
export const HAND_MAX = 2
const SLOW_TO = 1

/** Slow on the foot brake to under SLOW_TO m/s, steered the whole time (`brake(true)` = the Driving AI's own throttle 0 / brake 1, or S when it is off).
 *  Returns false when it never got slow enough (the caller must not pull the handbrake then). */
export async function slowStop ({ sp, brake, until }) {
  if (sp() < SLOW_TO) return true
  brake(true)
  const ok = await until(() => sp() < SLOW_TO, 15000)
  brake(false)
  return ok
}

/** Stop the way a driver does: foot brake to a crawl, then the handbrake held until it stands. `hand(on)` is Space. */
export async function halt ({ sp, brake, hand, until, wait }) {
  if (!await slowStop({ sp, brake, until })) return false
  if (sp() > HAND_MAX) return false
  hand(true); await until(() => sp() < 0.3, 6000); hand(false); await wait(500)
  return true
}

/** Where the truck stands on a job's route (poly runs start to drop): the route's own heading there, and whether the truck faces against it (more than 90 deg).
 *  → { h: heading along the route, wrong, x, z: the nearest point }. Heading convention: forward = (-sin h, -cos h) (autoplay-jobs.mjs seatOn). */
export function routeFacing (poly, x, z, h) {
  let best = 0, bd = Infinity, bi = 0
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i], b = poly[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)), px = a.x + t * dx, pz = a.z + t * dz, d = Math.hypot(x - px, z - pz)
    if (d < bd) { bd = d; best = t; bi = i }
  }
  const a = poly[bi], b = poly[Math.min(bi + 1, poly.length - 1)], dx = b.x - a.x, dz = b.z - a.z, hr = Math.atan2(-dx, -dz)
  return { h: hr, wrong: h != null && Math.cos(h - hr) < 0, x: a.x + best * dx, z: a.z + best * dz, dir: { x: dx, z: dz } }
}

// ── self-check ──
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('autoplay-halt.mjs') && import.meta.url.endsWith('autoplay-halt.mjs')) {
  const run = async (v0, decel) => {   // a truck on road speed; the foot brake sheds `decel` m/s2, the handbrake 8; log the speed at every Space press
    let v = v0, foot = false, handOn = false; const log = { handAt: [], foot: 0 }
    const tick = setInterval(() => { v = Math.max(0, v - (foot ? decel : handOn ? 8 : 0) * 0.1) }, 100)
    const wait = ms => new Promise(r => setTimeout(r, ms / 50)), until = async (f, ms) => { for (let t = 0; t < ms; t += 100) { if (f()) return true; await new Promise(r => setTimeout(r, 2)); v = Math.max(0, v - (foot ? decel : handOn ? 8 : 0) * 0.1) } return f() }
    const ok = await halt({ sp: () => v, brake: on => { foot = on; if (on) log.foot++ }, hand: on => { handOn = on; if (on) log.handAt.push(v) }, until, wait })
    clearInterval(tick); return { ok, ...log }
  }
  const fast = await run(13, 5), still = await run(0.2, 5), nobrake = await run(13, 0)   // 13 m/s = 47 km/h, run 5c's spin
  const poly = Array.from({ length: 11 }, (_, i) => ({ x: i * 10, z: 0 }))   // runs +X: heading atan2(-10, -0) = -pi/2
  const fw = routeFacing(poly, 42, 3, -Math.PI / 2), bw = routeFacing(poly, 42, 3, Math.PI / 2), side = routeFacing(poly, 42, 3, 0)
  const okH = fast.ok && fast.foot === 1 && fast.handAt.length === 1 && fast.handAt[0] <= HAND_MAX && still.ok && still.handAt.length === 1 &&
    !nobrake.ok && nobrake.handAt.length === 0   // a truck that will not slow never gets the handbrake (run 5a: Space at 13 m/s)
  const okR = !fw.wrong && bw.wrong && !side.wrong && Math.abs(fw.h + Math.PI / 2) < 1e-9 && fw.x === 42 && fw.z === 0 && routeFacing(poly, 5000, 0, 0).x === 100
  console.log(JSON.stringify({ fast, still, nobrake, okH, okR })); console.log(okH && okR ? 'PASS' : 'FAIL'); process.exit(okH && okR ? 0 : 1)
}
