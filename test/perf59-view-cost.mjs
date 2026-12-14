// test/perf59-view-cost.mjs — PERF-59 BROWSER probe (not a gate; the orchestrator runs it, DEC-630).
// What does draw distance cost TODAY? Per config and seed, at two fixed freecam views (the PERF-41 pair: chase
// height and a 45 m vista), it reads GPU active cycles (busy % × MHz, test/lib/ioreport.py — the PERF-40 metric,
// never GPU ms or watts), draw calls and triangles (renderer.info), and saves a screenshot.
//   normal       the Normal tier as shipped (7×7 chunks built, fog opaque at 184 m)
//   normal-r44   Normal, but the terrain ring forced to Ultra's 4 + 4 (17×17 built) with Normal's fog edge kept:
//                the extra 240 chunks are drawn wholly behind fog — the GPU price of far terrain at the FULL
//                terrain shader (the ceiling a cheap far mesh must beat)
//   ultra        the Ultra tier (ring 4 + 4, fog 504 m, native resolution: resolution confounds it, read with care)
// Configs alternate A B C A B C per rep to cancel heat drift.
//   node test/perf59-view-cost.mjs [--seeds=2654449719,1172941705] [--reps=2] [--out=/Users/ledogen/CodeShit/CarGame/wip/perf-59/view-cost]
import { launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const SEEDS = arg('seeds', '2654449719,1172941705').split(','), REPS = +arg('reps', 2), HOLD = +arg('hold', 8)
const OUT = arg('out', '/Users/ledogen/CodeShit/CarGame/wip/perf-59/view-cost')
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const CONFIGS = {
  'normal':     `window.__q('Normal')`,
  'normal-r44': `(window.__q('Normal'), window.__terrain().setRingRadius(4, 4))`,
  'ultra':      `window.__q('Ultra')`,
}
const VIEWS = [['near', 7, 2.6, -0.18], ['vista', 30, 45, -0.45]]   // [name, m back along the nose, m up, pitch]
mkdirSync(OUT, { recursive: true })
const pw = []; const io = spawn('python3', ['-I', `${ROOT}/test/lib/ioreport.py`, '0.5'])
io.stdout.on('data', b => { for (const l of String(b).trim().split('\n')) try { pw.push(JSON.parse(l)) } catch {} })
process.on('exit', () => io.kill())
const gpu = async ms => { const t0 = Date.now(); await sleep(ms); const a = pw.filter(p => p.t > t0)
  return { mcyc: Math.round(a.reduce((s, p) => s + (p.gpuBusy ?? 0) / 100 * (p.gpuMHz ?? 0), 0) / Math.max(1, a.length)) } }
const [HTTP, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HTTP, 20000)
launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })   // the owner's 2090×1226 canvas
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 400)); return m.result?.result?.value }
const rows = []
for (let rep = 0; rep < REPS; rep++) for (const seed of SEEDS) for (const [cfg, apply] of Object.entries(CONFIGS)) {
  await client.cmd('Page.navigate', { url: `http://localhost:${HTTP}/index.html?nomenu=1&prof=1&seed=${seed}` })
  await until(() => js(`window.__rsReady === true && !!window.__vs`), 120000, 1000)
  await sleep(4000)
  const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
  await js(apply)
  for (const [vn, back, up, pitch] of VIEWS) {
    await js(`window.__view(${sp.x + Math.sin(sp.h) * back}, ${sp.y + up}, ${sp.z + Math.cos(sp.h) * back}, ${sp.h}, ${pitch})`)
    // settle: the ring fills (chunk count stops rising for 3 s), then the GPU reading
    let last = -1, still = 0
    for (let i = 0; i < 60 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === last ? still + 1 : 0; last = c; await sleep(1000) }
    const g = await gpu(HOLD * 1000), ri = await js(`window.__ri()`), w = await js(`window.__world()`)
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    const f = `${OUT}/${seed}-${vn}-${cfg}-r${rep + 1}.png`; writeFileSync(f, Buffer.from(shot.result?.data ?? shot.data, 'base64'))
    rows.push({ seed, view: vn, cfg, rep: rep + 1, ...g, calls: ri.calls, tris: ri.triangles, chunks: w.chunks, shot: f })
    console.log(`${seed} ${vn.padEnd(5)} ${cfg.padEnd(10)} r${rep + 1}: GPU ${g.mcyc} Mcyc/s · ${ri.calls} calls · ${(ri.triangles / 1e3).toFixed(0)} k tris · ${w.chunks} chunks`)
  }
}
writeFileSync(`${OUT}/results.json`, JSON.stringify(rows, null, 1))
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / Math.max(1, a.length)
for (const seed of SEEDS) for (const [vn] of VIEWS) {
  const by = c => rows.filter(r => r.seed === seed && r.view === vn && r.cfg === c), base = mean(by('normal'), 'mcyc')
  console.log(`seed ${seed} ${vn}: ` + Object.keys(CONFIGS).map(c => { const m = mean(by(c), 'mcyc')
    return `${c} ${m.toFixed(0)} Mcyc/s` + (c === 'normal' ? '' : ` (${((m / base - 1) * 100).toFixed(1)} %)`) + ` ${mean(by(c), 'calls').toFixed(0)} calls ${(mean(by(c), 'tris') / 1e3).toFixed(0)} k tris` }).join(' · '))
}
client.close(); process.exit(0)
