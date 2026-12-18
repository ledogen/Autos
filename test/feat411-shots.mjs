// FEAT-411 look: the auto shop's Shop tab with a power part's row open — the dyno panel left of the card (now in ink, with
// the part in olive) and the "+N hp" figure on the row; then the Maintenance tab's Power mods row with the truck's peak hp.
// Not a gate. One command from the worktree root (its own Vite, its own Chrome):
//   node test/feat411-shots.mjs [--out=<dir>] [--seed=6] [--part=chipRace] [--fake-audio]
// Writes <out>/shop-<part>.png, <out>/shop-<part>-big.png (Big UI) and <out>/maint-power-mods.png.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening, parkAtAutoShop } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', new URL('../wip/FEAT-411', import.meta.url).pathname), SEED = arg('seed', '6'), PART = arg('part', 'chipRace')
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
  // The look needs the part on the shelf: put it in random slot 0 (the same module instance main.js reads).
  await js(`(async () => { const m = await import('/src/shop-stock.js'); m.runShelves.shops[${JSON.stringify(shopId)}].slots[0] = { id: '${PART}', cond: 1, expiresAt: window.__day().clockH() + 30 } })()`)
  await js('document.querySelector("#svc-screen [data-tab=maint]")?.click()'); await sleep(200)
  await js(`document.querySelector('#svc-screen [data-act=node][data-id="mods"]')?.click()`); await sleep(300)
  await screenshot(client, `${OUT}/maint-power-mods.png`)
  await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()'); await sleep(200)
  await js(`document.querySelector('#svc-screen [data-act=node][data-item="${PART}"]')?.click()`); await sleep(400)
  const panel = await js('!!document.querySelector("#svc-screen .sv-dypanel .sv-dyno")')
  await screenshot(client, `${OUT}/shop-${PART}.png`)
  await js('window.__applyUiScale(140)'); await sleep(400)   // FEAT-355: the UI size slider at 140 % (the old Big)
  await screenshot(client, `${OUT}/shop-${PART}-big.png`)
  console.log(`FEAT-411 shots in ${OUT} · dyno panel ${panel ? 'drawn' : 'MISSING'}`)
  if (!panel) process.exitCode = 1
} finally { cleanup(); try { v.proc.kill() } catch {} }
