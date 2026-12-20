// test/feat418-cost.mjs — FEAT-418 BROWSER probe (not a gate; the orchestrator runs it, DEC-630): is ground look 3
// "Sharp maps" (dirt + rock maps at 512 px, not 256) free at frame time? (The rock map alone at 512 shipped as look 0, owner 12-20.)
// 2026-12-18 run, look 3 vs 0: High +2.2 % / +2.0 % (chase / ground, drift ≤ 1.1 %), Low +0.3 % / −0.9 %.
// Same map taps either way (the terrain shader samples all six surface maps unconditionally); the 4x larger texture can
// only cost texture-cache misses where its top mip is sampled, i.e. on ground close enough to be magnified. So it
// measures near-ground framings from the truck's spawn, on the PERF-40 metric (GPU active cycles = busy % x MHz,
// test/lib/ioreport.py), in an A-B-A-B order per (seed, tier, view) so heat drift shows as A != A'.
//   views    chase  7 m back, 2.6 m up, pitch -0.18 (the PERF-59 near view)
//            ground 3 m back, 1.8 m up, pitch -0.6 (mostly near ground: the worst case for the 512 map)
//   tiers    High, Low (window.__q); Chrome at the owner's 2090x1226 canvas (dpr 2), as test/feat402-light-probe.mjs
// Once per seed, the boot delta: the CPU ms of the surface-map bake at 256 vs 512 (TerrainSystem._bakeSurfaceTextures,
// median of 5), and the worst frame in the 2.5 s after each live switch (bake + upload + mip build + the far re-bake).
//   node test/feat418-cost.mjs [--seeds=a,b] [--tiers=High,Low] [--order=0,3,5,0,3,5] [--hold=6] [--out=<dir>]
// Output: <out>/results.json and one table per (tier, view) on stdout: look 3 vs look 0 in % of active cycles.
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { launchChrome, connect, sleep, freePort, startVite, until, jsOrThrow } from './lib/cdp.mjs'
import { SPOT_SEEDS } from './feat418-spots.mjs'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = new URL('..', import.meta.url).pathname
const SEEDS = arg('seeds', SPOT_SEEDS.join(',')).split(','), TIERS = arg('tiers', 'High,Low').split(',')
const HOLD = +arg('hold', 6), OUT = arg('out', 'wip/feat-418/cost')
const VIEWS = [['chase', 7, 2.6, -0.18], ['ground', 3, 1.8, -0.6]]   // [name, m back, m up, pitch]
const ORDER = arg('order', '0,3,0,3').split(',').map(Number)   // the rock map is always 512 now (look 0); 3 adds the dirt map
mkdirSync(OUT, { recursive: true })

const pw = []; const io = spawn('python3', ['-I', join(ROOT, 'test/lib/ioreport.py'), '0.5'])
io.stdout.on('data', b => { for (const l of String(b).trim().split('\n')) try { pw.push(JSON.parse(l)) } catch {} })
process.on('exit', () => io.kill())
const gpu = async ms => { const t0 = Date.now(); await sleep(ms); const a = pw.filter(p => p.t > t0)
  return Math.round(a.reduce((s, p) => s + (p.gpuBusy ?? 0) / 100 * (p.gpuMHz ?? 0), 0) / Math.max(1, a.length)) }
const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HTTP, 20000)
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = e => jsOrThrow(client, e)
// rAF frame log for the switch hitch.
const FRAMES = `(() => { if (window.__f418) return; const f = window.__f418 = { frames: [] }; let last = performance.now()
  const tick = t => { f.frames.push([t, t - last]); last = t; if (f.frames.length > 2000) f.frames.splice(0, 1000); requestAnimationFrame(tick) }; requestAnimationFrame(tick) })()`
const sw = async n => { const t = await js(`(window.__groundLook(${n}), performance.now())`); await sleep(2500)
  return js(`Math.round(Math.max(...window.__f418.frames.filter(([t]) => t > ${t} && t < ${t} + 2500).map(([, d]) => d)))`) }
const rows = [], boot = []
try {
  for (const seed of SEEDS) {
    await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&prof=1&seed=${seed}` })
    await until(() => js('window.__rsReady === true && !!window.__vs && !!window.__q && typeof window.__groundLook === "function"'), 240000, 1000)
    await sleep(4000); await js(FRAMES)
    const bake = await js(`(() => { const T = window.__terrain(), p = T._params, was = p.terrainGroundLook, ms = {}
      for (const n of [0, 3, 5]) { p.terrainGroundLook = n; const a = []
        for (let i = 0; i < 5; i++) { const t0 = performance.now(); T._bakeSurfaceTextures(); a.push(performance.now() - t0) }
        ms[n] = Math.round(a.sort((x, y) => x - y)[2]) }
      p.terrainGroundLook = was; return ms })()`)
    const hitch = { to3: await sw(3), to0: await sw(0) }
    boot.push({ seed, bakeMs256: bake[0], bakeMs512: bake[3], bakeMsRock512: bake[5], worstFrameMs: hitch })
    console.log(`${seed} bake 256 ${bake[0]} ms · 512 ${bake[3]} ms · rock-only 512 ${bake[5]} ms · worst frame after switch 0→3 ${hitch.to3} ms, 3→0 ${hitch.to0} ms`)
    const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
    for (const tier of TIERS) {
      await js(`window.__q('${tier}')`); await js('window.sky.setTimeOfDay(13)')
      for (const [vn, back, up, pitch] of VIEWS) {
        await js(`window.__view(${sp.x + Math.sin(sp.h) * back}, ${sp.y + up}, ${sp.z + Math.cos(sp.h) * back}, ${sp.h}, ${pitch})`)
        let lastC = -1, still = 0
        for (let i = 0; i < 60 && still < 3; i++) { const c = await js('window.__terrain()._chunkMap.size'); still = c === lastC ? still + 1 : 0; lastC = c; await sleep(1000) }
        for (const [i, n] of ORDER.entries()) {
          await sw(n); await sleep(1000)
          const mcyc = await gpu(HOLD * 1000), ri = await js('window.__ri()')
          rows.push({ seed, tier, view: vn, look: n, pass: ORDER.slice(0, i).filter(m => m === n).length, mcyc, calls: ri?.calls, tris: ri?.triangles })
          console.log(`${seed} ${tier.padEnd(4)} ${vn.padEnd(6)} look ${n} pass ${ORDER.slice(0, i).filter(m => m === n).length}: GPU ${mcyc} Mcyc/s · ${ri?.calls} calls`)
        }
      }
    }
  }
} finally {
  writeFileSync(join(OUT, 'results.json'), JSON.stringify({ rows, boot }, null, 1) + '\n')
  client.close?.(); cleanup()
}
const mean = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)
for (const tier of TIERS) for (const [vn] of VIEWS) {
  const at = (n, pass) => rows.filter(r => r.tier === tier && r.view === vn && r.look === n && (pass == null || r.pass === pass)).map(r => r.mcyc)
  const a = mean(at(0)), drift = (mean(at(0, 1)) - mean(at(0, 0))) / Math.max(1, mean(at(0, 0))) * 100
  console.log(`${tier.padEnd(4)} ${vn.padEnd(6)} look 0 ${a.toFixed(0)} Mcyc/s · ` + [...new Set(ORDER)].filter(n => n).map(n => { const b = mean(at(n))
    return `look ${n} ${b.toFixed(0)} (${((b - a) / Math.max(1, a) * 100).toFixed(1)} %)` }).join(' · ') + ` · drift A→A' ${drift.toFixed(1)} %`)
}
process.exit(0)
