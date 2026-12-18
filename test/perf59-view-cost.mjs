// test/perf59-view-cost.mjs — PERF-59 BROWSER probe (not a gate; the orchestrator runs it, DEC-630).
// What does the far ring (option A, DEC-726) cost on the GPU? Per tier, seed and build, at two fixed freecam views
// (the PERF-41 pair: chase height and a 45 m vista), it reads GPU active cycles (busy % × MHz, test/lib/ioreport.py —
// the PERF-40 metric, never GPU ms or watts), draw calls and triangles (renderer.info), and saves a screenshot.
//   A  = this checkout (the far ring); B = --b=<other checkout> (main: today's world edge), alternated A B per
//   config and rep to cancel heat drift. Without --b only A is read.
// Configs: the four tiers (Ultra at native resolution: resolution confounds it across tiers, never across builds).
//   node test/perf59-view-cost.mjs [--b=~/CodeShit/CarGame] [--seeds=2654449719,1172941705] [--reps=2]
//        [--tiers=Low,Normal,High,Ultra] [--out=~/CodeShit/CarGame/wip/perf-59/view-cost]
import { homedir } from 'node:os'
import { launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const SEEDS = arg('seeds', '2654449719,1172941705').split(','), REPS = +arg('reps', 2), HOLD = +arg('hold', 8)
const OUT = arg('out', homedir() + '/CodeShit/CarGame/wip/perf-59/view-cost')
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const B = arg('b', '')
// <Tier>@<m> (e.g. Normal@0, High@550) sets the far billboards' reach (PERF-59 F) on top: 0 = canopy shell only. Its cost
// inside one build; on a build without the hook (main) it is the plain tier.
const CONFIGS = Object.fromEntries(arg('tiers', 'Low,Normal,High,Ultra').split(',').map(t => { const [q, m] = t.split('@')
  return [t, m === undefined ? `window.__q('${q}')` : `window.__q('${q}'); window.__farTrees?.(${+m})`] }))
const VIEWS = [['near', 7, 2.6, -0.18], ['vista', 30, 45, -0.45]]   // [name, m back along the nose, m up, pitch]
mkdirSync(OUT, { recursive: true })
const pw = []; const io = spawn('python3', ['-I', `${ROOT}/test/lib/ioreport.py`, '0.5'])
io.stdout.on('data', b => { for (const l of String(b).trim().split('\n')) try { pw.push(JSON.parse(l)) } catch {} })
process.on('exit', () => io.kill())
const gpu = async ms => { const t0 = Date.now(); await sleep(ms); const a = pw.filter(p => p.t > t0)
  return { mcyc: Math.round(a.reduce((s, p) => s + (p.gpuBusy ?? 0) / 100 * (p.gpuMHz ?? 0), 0) / Math.max(1, a.length)) } }
const [HTTP, HTTP_B, CDP] = [await freePort(), await freePort(), await freePort()]
await startVite(ROOT, HTTP, 20000)
if (B) await startVite(B, HTTP_B, 20000)
const BUILDS = B ? [['A', HTTP], ['B', HTTP_B]] : [['A', HTTP]]
launchChrome('about:blank', { port: CDP, windowSize: '1045,613', extraArgs: ['--force-device-scale-factor=2'] })   // the owner's 2090×1226 canvas
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  const x = m.result?.exceptionDetails
  if (x) throw new Error(`${x.exception?.description ?? x.text} — in: ${e.slice(0, 120)}`)
  return m.result?.result?.value }
// The page hooks this script uses. __q / __ri / __world are ?prof=1-only (main.js PERF-08 block), on main and branch alike.
const HOOKS = ['__rsReady', '__vs', '__q', '__view', '__world', '__ri']
const checkHooks = async (build) => { const miss = await js(`${JSON.stringify(HOOKS)}.filter(h => window[h] === undefined)`)
  if (miss.length) throw new Error(`build ${build}: page hooks missing: ${miss.join(', ')} (the URL needs ?prof=1)`) }
// renderer.info resets on every renderer.render(), and some frames end on a small pass after the scene (the exposure
// meter's 1-call render into its target), so one read can land on that pass ("1 calls · 0 k tris"). Read it ~40 times
// across frames, keep the reads that are the scene pass (≥ 5 calls) and take their median; none = an invalid sample.
const sceneInfo = async () => { const r = []
  for (let i = 0; i < 40; i++) { const ri = await js(`new Promise(res => setTimeout(() => res(window.__ri()), 7))`); if (ri.calls >= 5) r.push(ri) }
  r.sort((a, b) => a.calls - b.calls)
  return r.length ? { ...r[r.length >> 1], kept: r.length } : null }
const rows = []
for (let rep = 0; rep < REPS; rep++) for (const seed of SEEDS) for (const [cfg, apply] of Object.entries(CONFIGS)) for (const [build, port] of BUILDS) {
  await client.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?nomenu=1&prof=1&seed=${seed}` })
  await until(() => js(`window.__rsReady === true && !!window.__vs`), 120000, 1000)
  await sleep(4000)
  await checkHooks(build)
  const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
  await js(apply)
  for (const [vn, back, up, pitch] of VIEWS) {
    await js(`window.__view(${sp.x + Math.sin(sp.h) * back}, ${sp.y + up}, ${sp.z + Math.cos(sp.h) * back}, ${sp.h}, ${pitch})`)
    // settle: the ring fills (chunk count stops rising for 3 s), then the GPU reading
    let last = -1, still = 0
    for (let i = 0; i < 60 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === last ? still + 1 : 0; last = c; await sleep(1000) }
    const g = await gpu(HOLD * 1000), ri = await sceneInfo(), w = await js(`window.__world()`)
    if (!ri) { console.log(`${seed} ${vn.padEnd(5)} ${cfg.padEnd(7)} ${build} r${rep + 1}: INVALID — no scene-pass read of renderer.info in 40 tries, dropped`); rows.push({ seed, view: vn, cfg, build, rep: rep + 1, invalid: true }); continue }
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    const f = `${OUT}/${seed}-${vn}-${cfg}-${build}-r${rep + 1}.png`; writeFileSync(f, Buffer.from(shot.result?.data ?? shot.data, 'base64'))
    rows.push({ seed, view: vn, cfg, build, rep: rep + 1, ...g, calls: ri.calls, tris: ri.triangles, chunks: w.chunks, farTrees: w.farTrees ?? 0, shot: f })
    console.log(`${seed} ${vn.padEnd(5)} ${cfg.padEnd(7)} ${build} r${rep + 1}: GPU ${g.mcyc} Mcyc/s · ${ri.calls} calls · ${(ri.triangles / 1e3).toFixed(0)} k tris · ${w.chunks} chunks · ${w.farTrees ?? 0} far trees`)
  }
}
writeFileSync(`${OUT}/results.json`, JSON.stringify(rows, null, 1))
console.log(`calls/tris: the median of the scene-pass reads (≥ 5 calls) per sample; ${rows.filter(r => r.invalid).length} of ${rows.length} samples INVALID and left out of the means below`)
const mean = (a, k) => a.reduce((s, r) => s + r[k], 0) / Math.max(1, a.length)
for (const cfg of Object.keys(CONFIGS)) for (const [vn] of VIEWS) {
  const by = b => rows.filter(r => r.cfg === cfg && r.view === vn && r.build === b && !r.invalid), base = mean(by('B'), 'mcyc')
  console.log(`${cfg.padEnd(7)} ${vn.padEnd(5)}: ` + BUILDS.map(([b]) => { const m = mean(by(b), 'mcyc')
    return `${b} ${m.toFixed(0)} Mcyc/s` + (b === 'B' || !B ? '' : ` (${((m / base - 1) * 100).toFixed(1)} % vs B)`) + ` ${mean(by(b), 'calls').toFixed(0)} calls ${(mean(by(b), 'tris') / 1e3).toFixed(0)} k tris` }).join(' · '))
}
client.close(); process.exit(0)
