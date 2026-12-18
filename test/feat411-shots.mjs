// FEAT-411 look: the auto shop's Shop tab with a power part's row open — the dyno panel left of the card (now in ink, with
// the part in olive) and the "+N hp" figure on the row; then the Maintenance tab's Power mods row with the truck's peak hp.
// Not a gate. One command from the worktree root (its own Vite, its own Chrome):
//   node test/feat411-shots.mjs [--out=<dir>] [--seed=6] [--part=chipRace] [--fake-audio]
// Writes <out>/shop-<part>.png, <out>/shop-<part>-big.png (Big UI) and <out>/maint-power-mods.png.
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { startVite, pageCtl, goLive, skipOpening, parkAtAutoShop } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', `${homedir()}/CodeShit/CarGame/wip/FEAT-411`), SEED = arg('seed', '6'), PART = arg('part', 'chipRace')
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
  await js(`(async () => { const m = await import('/src/shop-stock.js'); m.runShelves.shops[${JSON.stringify(shopId)}].slots[0] = { id: '${PART}', cond: 1, expiresAt: window.__day().clockH() + 30 }; m.runShelves.shops[${JSON.stringify(shopId)}].slots[1] = { id: 'arbFrontSport', cond: 1, expiresAt: window.__day().clockH() + 30 } })()`)
  await js('document.querySelector("#svc-screen [data-tab=maint]")?.click()'); await sleep(200)
  await js(`document.querySelector('#svc-screen [data-act=node][data-d="0"][data-id="engine"]')?.click()`); await sleep(300)
  await screenshot(client, `${OUT}/maint-engine-row.png`)   // item 4: the engine row's labelled figures
  await js(`document.querySelector('#svc-screen [data-act=node][data-id="mods"]')?.click()`); await sleep(300)
  await screenshot(client, `${OUT}/maint-power-mods.png`)
  await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()'); await sleep(200)
  await js(`document.querySelector('#svc-screen [data-act=node][data-item="${PART}"]')?.click()`); await sleep(400)
  const panel = await js('!!document.querySelector("#svc-screen .sv-dypanel .sv-dyno")')
  await screenshot(client, `${OUT}/shop-${PART}.png`)
  // dyno tick size as drawn (floor 12 px), at 100 % and 140 %
  const tick = `(() => { const t = document.querySelector('#svc-screen .sv-dyno text'), sv = t.ownerSVGElement; return +(parseFloat(getComputedStyle(t).fontSize) * sv.clientWidth / sv.viewBox.baseVal.width).toFixed(2) })()`
  const tick100 = await js(tick)
  await js('window.__applyUiScale(140)'); await sleep(400)   // FEAT-355: the UI size slider at 140 % (the old Big)
  await screenshot(client, `${OUT}/shop-${PART}-big.png`)
  const tick140 = await js(tick)
  // item 3: a long name hovered, mid-scroll (slot 1 holds the sport front anti-roll bar)
  await js('window.__applyUiScale(100)'); await sleep(300)
  await js('document.querySelector("#svc-screen [data-act=node][data-item=\'' + PART + '\']")?.click()'); await sleep(200)
  await sleep(500)
  const r = await js(`(() => { const b = document.querySelector('#svc-screen [data-slot="1"]')?.getBoundingClientRect(); return b && [b.x + 40, b.y + b.height / 2] })()`)
  if (r) { await client.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] }); await sleep(1000); await screenshot(client, `${OUT}/shop-name-scroll-1s.png`)
    const t = await js('(document.querySelector("#svc-screen .sv-scroll .sv-slide")?.getAnimations()[0]?.effect.getTiming().duration ?? 0) / 1000')
    await sleep(Math.max(0, t * 1000 - 1000 - 250)); await screenshot(client, `${OUT}/shop-name-scroll-hold.png`) }   // ~250 ms before the cycle ends = inside the 0.5 s hold
  console.log(`FEAT-411 shots in ${OUT} · dyno panel ${panel ? 'drawn' : 'MISSING'} · tick px @100% ${tick100} @140% ${tick140} (want >= 12)`)
  if (!panel) process.exitCode = 1
} finally { cleanup(); try { v.proc.kill() } catch {} }
