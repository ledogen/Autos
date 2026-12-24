// DEC-822 / DEC-823 look: a fragile job's offer card, live bar and result card, and a courier's offer card. Not a gate.
//   tools/chrome-slot.sh node test/dec822-shots.mjs --out=<dir> [--tag=after] [--seed=6] [--cases='[["care",0.95,0.99]]']
// Real jobs taken from real givers. Only the job's clock, the load's condition and the truck's seat are set by the script. Prints
// each job's result object and the texts it photographed.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { until, startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', null), TAG = arg('tag', 'after'), SEED = arg('seed', '6')
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })

const v = await startVite(process.cwd())
if (!v) throw new Error('vite never came up')
const cdp = await freePort()
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1280,800', extraArgs: ['--disable-audio-output'] })   // the host's coreaudiod can stall
try {
  const client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
  const ctl = pageCtl(client), { js, tap } = ctl
  // The strapped load is private to main.js; its per-step `f.gPeak = …` write lands in this setter once and hands it over.
  await client.cmd('Page.enable')
  await client.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(Object.prototype, 'gPeak', { configurable: true, get () { return undefined },
    set (v) { window.__fr = this; Object.defineProperty(this, 'gPeak', { value: v, writable: true, enumerable: true, configurable: true }) } })` })
  await goLive(client, ctl, { port: v.port, seed: SEED })
  await skipOpening(ctl)
  const shot = (name) => screenshot(client, `${OUT}/${TAG}-${name}.png`)
  const vis = (id) => js(`document.getElementById(${JSON.stringify(id)}).checkVisibility()`)
  const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).innerText.replace(/\\n+/g, ' | ')`)
  const go = async (expr) => { await js(`(async () => { const s = ${expr}; await window.__teleport(s.x, s.z, s.heading ?? 0, 0.1) })()`); await sleep(1500) }
  const used = []

  /** Park at a giver with an offer of `family`, bring that offer's card up. → its id or null. */
  const openOffer = async (family) => {
    const pick = await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH(), used = ${JSON.stringify(used)}
      for (const q of window.__map2d()._getPois()) {
        if (!q.jobs || !q.park || q.hidden || q.drop || q.type === 'expeditionCamp') continue
        const o = b.offers(q.id, now).find(o => { const s = b.spec(o); return s?.family === ${JSON.stringify(family)} && s.shape !== 'fetch' && !used.includes(o.id) })
        if (o) return { poi: q.id, id: o.id }
      }
      return null })()`)
    if (!pick) return null
    used.push(pick.id)
    await go(`window.__towSeat(window.__map2d()._getPois().find(q => q.id === ${JSON.stringify(pick.poi)}))`)
    if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(500) }
    await tap(' ')
    if (!await until(async () => await vis('mp-accept') || await js('!!document.getElementById("svc-screen")?.checkVisibility()'), 5000)) return null
    if (!await vis('mp-accept')) { await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()'); await until(() => vis('mp-accept'), 3000) }
    for (let i = 0; i < 8 && await js(`window.__mission().offer?.id !== ${JSON.stringify(pick.id)}`); i++) { await js('document.getElementById("mp-next").click()'); await sleep(250) }
    await until(() => js('window.__mission().mission?.par > 0'), 20000)
    await sleep(500)
    return pick.id
  }

  if (await openOffer('delivery')) { await shot('offer-courier'); console.log('COURIER OFFER', await text('mp-body')); await tap('Escape'); await sleep(500) }

  // [name, elapsed / par, condition on arrival]
  for (const [name, ratio, health] of (arg('cases', null) ? JSON.parse(arg('cases')) : [['dock', 0.68, 0.78], ['nodock', 0.5, 0.99]])) {
    if (!await openOffer('fragile')) { console.log(`${name}: no fragile offer left`); continue }
    await shot(`offer-fragile-${name}`); console.log(`\n${name} OFFER`, await text('mp-body'))
    await js('document.getElementById("mp-accept").click()')
    if (!await until(() => js('window.__mission().isOnJob() && !!window.__fr?.health'), 5000)) { console.log(`${name}: the job was not taken`); continue }
    await js('window.__fr.health.step = () => null')   // the script's teleports cost the load nothing
    if (await js('!!window.__vs.parked')) await tap(' ')
    // near the goal (the bar shows there), then the clock and the condition
    await go(`(p => ({ x: p.at(-6).x, z: p.at(-6).z }))(window.__mission().markers().poly)`)
    await until(() => js('window.__mission().state === "running"'), 5000)
    if (await js('!window.__vs.parked')) await tap(' ')
    await js(`(m => { m._t0H -= (${ratio} * m.mission.par - m.elapsed) / 60 })(window.__mission()); window.__fr.health.health = ${health}`)
    await sleep(1200)
    await shot(`live-${name}`); console.log(`${name} LIVE`, await text('job-block'))
    if (name === 'dock') {   // the deed pips across the whole bar, in a 960 px window
      await client.cmd('Emulation.setDeviceMetricsOverride', { width: 960, height: 640, deviceScaleFactor: 1, mobile: false })
      for (const r of [0.3, 0.66, 0.7, 0.75, 0.78, 0.9, 1.0, 1.6, ratio]) {
        await js(`(m => { m._t0H -= (${r} * m.mission.par - m.elapsed) / 60 })(window.__mission())`); await sleep(1700)
        const at = await js(`(() => { const v = document.querySelector('#rank-timer .sc-v').getBoundingClientRect(), f = id => { const e = document.getElementById(id), q = e.getBoundingClientRect()
          return { l: +(q.left - v.left).toFixed(1), r: +(q.right - v.left).toFixed(1), cls: e.className } }
          return { w: v.width, blockH: document.getElementById('job-block').offsetHeight, whole: f('rt-pip'), half: f('rt-half') } })()`)
        console.log(`PIPS at ${r}`, at.whole.l >= 0 && at.half.r <= at.w && (!at.half.r || at.whole.r < at.half.l) ? 'ok' : 'CUT', JSON.stringify(at))
        await shot(`pips-960-${r}`)
      }
      await client.cmd('Emulation.clearDeviceMetricsOverride')
    }
    await go('window.__mission().mission.end')
    if (!await until(() => js('window.__mission().state === "done"'), 5000)) { console.log(`${name}: never arrived`); continue }
    await sleep(4000)
    await shot(`result-${name}`); console.log(`${name} RESULT`, await text('mp-body'))
    console.log(JSON.stringify(await js(`(r => ({ letter: r.letter, ratio: r.ratio, par: r.par, health: r.health, base: r.base, tip: r.tip, dock: r.dock, dockPct: r.dockPct, payout: r.payout, points: r.points }))(window.__mission().result)`)))
    await js('document.getElementById("mp-accept").click()'); await sleep(1500)
  }
} finally { cleanup(); try { v.proc.kill() } catch {} }
