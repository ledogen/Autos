// BUG-321 repro (not a gate): walk a line of queries beside the road at the service station @ 52,1219 on seed 4194356868
// and print |query − queryNearest.point| against position. A polyline's distance is continuous along the walk.
//   node test/bug321-nearest-repro.mjs [--seed=4194356868] [--x=52] [--z=1219] [--off=5]
import { buildStoryRegion } from './lib/story-region.mjs'
const arg = (k, d) => Number((process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d)
const seed = String(arg('seed', 4194356868)), X = arg('x', 52), Z = arg('z', 1219), OFF = arg('off', 5)
const road = buildStoryRegion(seed).poi._d.getRoad()
const nr0 = road.queryNearest(X, Z, 30)
const t = nr0.tangent, nx = -t.z, nz = t.x
let prev = null, worst = 0
for (let s = -8; s <= 8.0001; s += 0.05) {
    const x = nr0.point.x + t.x * s + nx * OFF, z = nr0.point.z + t.z * s + nz * OFF
    const nr = road.queryNearest(x, z, 30), d = Math.hypot(nr.point.x - x, nr.point.z - z)
    const jump = prev == null ? 0 : d - prev
    if (Math.abs(jump) > Math.abs(worst)) worst = jump
    console.log(`s ${s.toFixed(2).padStart(6)}  d ${d.toFixed(4)}  Δ ${jump >= 0 ? '+' : ''}${jump.toFixed(4)}  run ${nr.runKey} arcS ${nr.arcS.toFixed(2)}`)
    prev = d
}
console.log(`worst step between 5 cm neighbours: ${worst.toFixed(4)} m`)
