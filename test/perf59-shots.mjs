// test/perf59-shots.mjs — PERF-59 BROWSER job (not a gate; the orchestrator runs it, DEC-630): before → after shots
// of the far ring (option A, DEC-726) for the owner's look. Same seed, tier and camera pose in both builds:
//   before = --b=<checkout> (main: today's world edge), after = this checkout (the far ring).
// Per seed × tier (Normal, Ultra) × view it saves <seed>-<tier>-<view>-before.png / -after.png and writes
// index.html, the pairs side by side. Views start from the truck's spawn pose: 'road' at chase height looking
// level down the nose (the horizon), 'vista' 45 m up looking slightly down.
//   node test/perf59-shots.mjs [--b=~/CodeShit/CarGame] [--seeds=a,b,c (default: 3 random)]
//        [--tiers=Normal,Ultra] [--hours=13,19.6 (default: the boot clock)] [--out=~/CodeShit/CarGame/wip/perf-59/shots]
// --hours (DEC-807 fog look): one shot set per clock hour, the sky put there with window.sky.setTimeOfDay.
import { homedir } from 'node:os'
import { launchChrome, connect, sleep, freePort, startVite, until } from './lib/cdp.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomInt } from 'node:crypto'

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const B = arg('b', homedir() + '/CodeShit/CarGame')
const SEEDS = arg('seeds', '') ? arg('seeds').split(',') : [0, 1, 2].map(() => String(randomInt(1, 2 ** 32 - 1)))
const TIERS = arg('tiers', 'Normal,Ultra').split(',')
const HOURS = arg('hours', '') ? arg('hours').split(',').map(Number) : [null]
const OUT = arg('out', homedir() + '/CodeShit/CarGame/wip/perf-59/shots')
const VIEWS = [['road', 7, 2.6, -0.04], ['vista', 30, 45, -0.22]]   // [name, m back along the nose, m up, pitch]
mkdirSync(OUT, { recursive: true })
console.log(`seeds ${SEEDS.join(', ')} · tiers ${TIERS.join(', ')} · before = ${B}`)

const [HA, HB, CDP] = [await freePort(), await freePort(), await freePort()]
await startVite(ROOT, HA, 20000)
await startVite(B, HB, 20000)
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

const pairs = []
for (const seed of SEEDS) for (const tier of TIERS) for (const [build, port] of [['before', HB], ['after', HA]]) {
  await client.cmd('Page.navigate', { url: `http://localhost:${port}/index.html?nomenu=1&prof=1&seed=${seed}` })
  await until(() => js(`window.__rsReady === true && !!window.__vs`), 120000, 1000)
  await sleep(3000)
  await checkHooks(build)
  const sp = await js(`(() => { const v = window.__vs, q = v.quaternion; const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y)); return { x: v.position.x, y: v.position.y, z: v.position.z, h: Math.atan2(-fx, -fz) } })()`)
  await js(`window.__q('${tier}')`)
  for (const hr of HOURS) for (const [vn0, back, up, pitch] of VIEWS) {
    const vn = hr === null ? vn0 : `${vn0}@${hr}`
    if (hr !== null) await js(`(() => { window.sky._playH = ${hr}; window.sky.setTimeOfDay(${hr}) })()`)
    await js(`window.__view(${sp.x + Math.sin(sp.h) * back}, ${sp.y + up}, ${sp.z + Math.cos(sp.h) * back}, ${sp.h}, ${pitch})`)
    let last = -1, still = 0   // settle: the chunk count stops rising for 3 s, then 2 s for the far ring's swap
    for (let i = 0; i < 60 && still < 3; i++) { const c = (await js(`window.__world()`)).chunks; still = c === last ? still + 1 : 0; last = c; await sleep(1000) }
    await sleep(2000)
    const shot = await client.cmd('Page.captureScreenshot', { format: 'png' })
    const f = `${seed}-${tier}-${vn}-${build}.png`
    writeFileSync(`${OUT}/${f}`, Buffer.from(shot.result?.data ?? shot.data, 'base64'))
    if (build === 'after') pairs.push([`${seed} · ${tier} · ${vn}`, f.replace('-after', '-before'), f])
    console.log(`${OUT}/${f}`)
  }
}
writeFileSync(`${OUT}/index.html`, `<!doctype html><meta charset="utf-8"><title>PERF-59 far ring</title>
<style>body{background:#111;color:#ddd;font:12px monospace;margin:16px}img{width:49%;margin-right:1%}h3{margin:18px 0 6px}</style>
<p>Left: before (today's world edge). Right: after (the far ring to the haze). Same seed, tier and camera.</p>
${pairs.map(([t, a, b]) => `<h3>${t}</h3><img src="${a}"><img src="${b}">`).join('\n')}`)
console.log(`${OUT}/index.html`)
client.close(); process.exit(0)
