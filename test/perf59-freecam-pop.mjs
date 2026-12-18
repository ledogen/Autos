// test/perf59-freecam-pop.mjs — PERF-59 BROWSER job (not a gate; the orchestrator runs it, DEC-630): the far-ring pop.
// Owner 2026-12-17: "on high when freecaming, especially freecaming backwards, it looks like we lose the entire far ring
// occasionally and then it pops back in after a second". Per seed: boot on --tier (High), wait for the far ring, then fly
// the free-cam BACKWARDS (opposite its yaw) at --speed m/s (100 = Shift boost) for --secs, sampling __world().farRing
// every 50 ms. Reports the drop-outs (samples with no far ring) and the longest one; exit 1 if any. The fix keeps the old
// ring up until the new square is built (terrain.js _updateFar); the pure-node half is the terrain-far gate.
//   node test/perf59-freecam-pop.mjs [--seeds=a,b (default: 2 random)] [--tier=High] [--speed=100] [--secs=40]
import { randomInt } from 'node:crypto'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const SEEDS = arg('seeds', '') ? arg('seeds').split(',') : [0, 1].map(() => String(randomInt(1, 2 ** 32 - 1)))
const TIER = arg('tier', 'High'), SPEED = +arg('speed', 100), SECS = +arg('secs', 40)

const [HA, CDP] = [await freePort(), await freePort()]
await startVite(ROOT, HA, 20000)
launchChrome('about:blank', { port: CDP, windowSize: '1045,613' })
const client = await connect({ port: CDP, cmdTimeoutMs: 120000 })
const js = async e => { const m = await client.cmd('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })
  const x = m.result?.exceptionDetails
  if (x) throw new Error(`${x.exception?.description ?? x.text} — in: ${e.slice(0, 120)}`)
  return m.result?.result?.value }

let bad = 0
for (const seed of SEEDS) {
  await client.cmd('Page.navigate', { url: `http://localhost:${HA}/index.html?nomenu=1&prof=1&seed=${seed}` })
  await until(() => js(`window.__rsReady === true && !!window.__vs`), 120000, 1000)
  await js(`window.__q('${TIER}')`)
  const p = await js(`(() => { const v = window.__vs.position; return { x: v.x, y: v.y + 40, z: v.z } })()`)
  const yaw = 0
  await js(`window.__view(${p.x}, ${p.y}, ${p.z}, ${yaw}, -0.1)`)
  await until(() => js(`window.__world().farRing`), 60000, 500)
  // Backwards = against the camera's forward (-sin yaw, -cos yaw): +sin, +cos. The page moves it; we only sample.
  await js(`(() => { const t0 = performance.now(), p0 = ${JSON.stringify(p)}; window.__popRun = { drops: 0, n: 0, run: 0, worst: 0 }
    const r = window.__popRun
    const tick = () => { const t = (performance.now() - t0) / 1000; if (t > ${SECS}) { r.done = true; return }
      const d = ${SPEED} * t; window.__view(p0.x + Math.sin(${yaw}) * d, p0.y, p0.z + Math.cos(${yaw}) * d, ${yaw}, -0.1)
      r.n++; if (window.__world().farRing) r.run = 0; else { r.drops++; r.run++; r.worst = Math.max(r.worst, r.run) }
      setTimeout(tick, 50) }
    tick() })()`)
  await until(() => js(`window.__popRun.done === true`), (SECS + 30) * 1000, 1000)
  const r = await js(`window.__popRun`)
  console.log(`seed ${seed} · ${TIER} · backwards ${SPEED} m/s × ${SECS} s: ${r.drops}/${r.n} samples without the far ring, longest ${(r.worst * 0.05).toFixed(2)} s`)
  if (r.drops) bad++
}
console.log(bad ? `FAIL: the far ring dropped out on ${bad} seed(s)` : 'PASS: the far ring never dropped out')
client.close(); process.exit(bad ? 1 : 0)
