// FEAT-411 row 2 look: the auto shop with the truck framed left of the card (main.js _shopLens). At UI 100 % and 140 %:
// the shop as fitted, the lift kit's row hovered (ServiceCenter.preview fits it live: the truck stands taller), and a power
// part's row open and hovered (the dyno panel over the free half's right side). Not a gate. One command from the worktree root:
//   node test/feat411-truck-shots.mjs [--out=<dir>] [--seed=6] [--lift=liftKit] [--power=chipRace] [--fake-audio]
// Writes <out>/truck-<ui>-fitted.png, truck-<ui>-lift.png, truck-<ui>-power.png and prints the body's rise.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening, parkAtAutoShop } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', new URL('../wip/FEAT-411', import.meta.url).pathname), SEED = arg('seed', '6')
const LIFT = arg('lift', 'liftKit'), POWER = arg('power', 'chipRace')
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
  const shopId = await parkAtAutoShop(ctl)   // the nearest auto shop's lift, parked, the screen up past the chooser
  // Both parts on the shelf, slots 0 and 1 (the same module instance main.js reads).
  await js(`(async () => { const m = await import('/src/shop-stock.js'), s = m.runShelves.shops[${JSON.stringify(shopId)}].slots
    s[0] = { id: '${LIFT}', cond: 1, expiresAt: window.__day().clockH() + 30 }; s[1] = { id: '${POWER}', cond: 1, expiresAt: window.__day().clockH() + 30 } })()`)
  await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()'); await sleep(300)
  const mouse = (x, y) => client.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  const hover = async (id) => {
    const r = await js(`(() => { const b = document.querySelector('#svc-screen [data-item="${id}"]')?.getBoundingClientRect(); return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()`)
    if (!r) throw new Error(`no shelf row for ${id}`)
    await mouse(r.x, r.y)
  }
  const bodyY = () => js('window.__vs.position.y')
  const lines = []
  for (const ui of [100, 140]) {
    await js(`window.__applyUiScale(${ui})`); await mouse(40, 450); await sleep(1500)   // off the card: the fitted truck
    const y0 = await bodyY()
    await screenshot(client, `${OUT}/truck-${ui}-fitted.png`)
    await hover(LIFT); await sleep(2000)   // the live fit resettles the truck on its new struts
    const y1 = await bodyY()
    await screenshot(client, `${OUT}/truck-${ui}-lift.png`)
    await js(`document.querySelector('#svc-screen [data-act=node][data-item="${POWER}"]')?.click()`); await sleep(300)
    await hover(POWER); await sleep(1500)
    const panel = await js('!!document.querySelector("#svc-screen .sv-dypanel .sv-dyno")')
    await screenshot(client, `${OUT}/truck-${ui}-power.png`)
    await js(`document.querySelector('#svc-screen [data-act=node][data-item="${POWER}"]')?.click()`); await sleep(200)   // closed again for the next pass
    lines.push(`UI ${ui} %: ${LIFT} hovered: body ${((y1 - y0) * 1000).toFixed(0)} mm · dyno ${panel ? 'drawn' : 'MISSING'}`)
  }
  console.log(`FEAT-411 truck shots in ${OUT}\n${lines.join('\n')}`)
} finally { cleanup(); try { v.proc.kill() } catch {} }
