// BUG-337 find: orange streaks over the truck in the auto shop. Not a gate. One command from the worktree root:
//   node test/bug337-shop.mjs [--out=<dir>] [--seed=6] [--fake-audio]
// Dumps the scene's top-level children (type, name, visible, orange-ish materials) to <out>/scene.json, then shoots the shop
// view as: base, and with each suspect scene child hidden alone (every InstancedMesh / Points / camp / particle-ish one).
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening, parkAtAutoShop } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', `${homedir()}/CodeShit/CarGame/wip/bug-337`), SEED = arg('seed', '6')
mkdirSync(OUT, { recursive: true })

const v = await startVite(process.cwd())
if (!v) throw new Error('vite never came up')
const cdp = await freePort()
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1600,900', extraArgs: process.argv.includes('--fake-audio') ? ['--disable-audio-output'] : [] })
try {
  const client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
  const ctl = pageCtl(client), { js } = ctl
  await goLive(client, ctl, { port: v.port, seed: SEED })
  await skipOpening(ctl)
  await parkAtAutoShop(ctl)
  await js('document.querySelector("#svc-screen [data-act=back], #svc-screen .sv-close")?.click()')   // best effort; the card stays if absent
  await sleep(800)
  // Suspects: top-level scene children that draw particles / fire; indexes are stable inside this one run.
  const info = await js(`(() => { const sc = window.__scene(); return sc.children.map((o, i) => {
    let n = 0, orange = []; o.traverse(d => { n++; const m = d.material; for (const mm of [].concat(m || [])) { const c = mm.color; if (c && c.r > 0.6 && c.g > 0.15 && c.g < 0.75 && c.b < 0.35) orange.push((d.name || d.type) + ':' + (mm.name || '')) } })
    return { i, type: o.type, name: o.name, visible: o.visible, nodes: n, blend: o.material?.blending, orange: orange.slice(0, 6) } }) })()`)
  writeFileSync(`${OUT}/scene.json`, JSON.stringify(info, null, 1))
  const suspects = info.filter(o => o.visible && (/Instanced|Points/.test(o.type) || /camp|fire|dust|smoke|spray|spark|ember|flame|heat/i.test(o.name) || o.orange.length)).map(o => o.i)
  await screenshot(client, `${OUT}/base.png`)
  for (const i of suspects) {
    await js(`window.__scene().children[${i}].visible = false`); await sleep(250)
    await screenshot(client, `${OUT}/hide-${i}-${(info[i].name || info[i].type).replace(/\W+/g, '_')}.png`)
    await js(`window.__scene().children[${i}].visible = true`)
  }
  console.log(`BUG-337 shots in ${OUT}: base + ${suspects.length} hidden-one-at-a-time (${suspects.join(',')}); see scene.json`)
} finally { cleanup(); try { v.proc.kill() } catch {} }
