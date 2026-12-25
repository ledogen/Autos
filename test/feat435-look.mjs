// FEAT-435 look: what an offer card says about pay — a fetch job with an S-rank optional item, and a pay range. Not a gate.
//   tools/chrome-slot.sh node test/feat435-look.mjs --out=<dir> [--tag=after] [--seed=6]
// Real offers at real givers; only the fetch job's rolled item is replaced with an S-gated jerry can (rare to roll on demand).
// The arrow / D-pad focus is walked up the card from Accept and every stop printed.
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
const { cleanup } = launchChrome('about:blank', { port: cdp, windowSize: '1280,800', extraArgs: ['--disable-audio-output'] })
try {
  const client = await connect({ port: cdp, cmdTimeoutMs: 120000 })
  const ctl = pageCtl(client), { js, tap } = ctl
  await client.cmd('Page.enable')
  await goLive(client, ctl, { port: v.port, seed: SEED })
  await skipOpening(ctl)
  const shot = (name) => screenshot(client, `${OUT}/${TAG}-${name}.png`)
  const vis = (id) => js(`document.getElementById(${JSON.stringify(id)}).checkVisibility()`)
  const text = (id) => js(`document.getElementById(${JSON.stringify(id)}).innerText.replace(/\\n+/g, ' | ')`)

  // the map's offer card: the live offers' own words
  console.log('MAP CARD LINES\n' + (await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH(), out = []
    for (const q of window.__map2d()._getPois()) for (const o of b.offers(q.id, now)) { const c = b.card(o, { nowH: now, route: { par: 300, distance: 3000 } }); out.push([...c.facts.slice(1), c.bonus].filter(Boolean).join(' | ')) }
    return out.slice(0, 14) })()`)).join('\n'))

  for (const [name, want] of [['fetch', 's.shape === "fetch"'], ['pay', 's.family === "delivery" && s.shape !== "fetch"'], ['haul', 's.family === "haul"'], ['fragile', 's.family === "fragile"']]) {
    // the clock moved on to the first half hour, in the coming three days, that has such an offer
    await js(`(() => { const b = window.__cargo().board, d = window.__day(), t0 = d.clockH(), ps = window.__map2d()._getPois().filter(q => q.jobs && q.park && !q.hidden && !q.drop && q.type !== 'expeditionCamp')
      for (let h = 0; h < 72; h += 0.5) if (ps.some(q => b.offers(q.id, t0 + h).some(o => { const s = b.spec(o); return s && !s.line && ${want} && o.expiresH > t0 + h + 0.3 }))) { d._advanceHours(h); return h }
      return -1 })()`).then(h => console.log(`\n${name}: clock +${h} h`))
    await sleep(500)
    const pick = await js(`(() => { const b = window.__cargo().board, now = window.__day().clockH()
      for (const q of window.__map2d()._getPois()) {
        if (!q.jobs || !q.park || q.hidden || q.drop || q.type === 'expeditionCamp') continue
        const o = b.offers(q.id, now).find(o => { const s = b.spec(o); return s && !s.line && ${want} })
        if (!o) continue
        if (${name === 'fetch'}) { const s = b.spec(o); s.bonusPick = null; s.bonus = s.rawBonus = s.giverBonus = { rewardId: 'jerryCan', name: 'Jerry can', gate: 'S' } }
        return { poi: q.id, id: o.id }
      }
      return null })()`)
    if (!pick) { console.log(`${name}: no such offer on this seed`); continue }
    await js(`(async () => { const s = window.__towSeat(window.__map2d()._getPois().find(q => q.id === ${JSON.stringify(pick.poi)})); await window.__teleport(s.x, s.z, s.heading ?? 0, 0.1) })()`)
    await sleep(1500)
    if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(500) }
    await tap(' ')
    await until(async () => await vis('mp-accept') || await js('!!document.getElementById("svc-screen")?.checkVisibility()'), 5000)
    if (!await vis('mp-accept')) { await js('document.querySelector("#svc-screen [data-act=jobs]")?.click()'); await until(() => vis('mp-accept'), 3000) }
    for (let i = 0; i < 8 && await js(`window.__mission().offer?.id !== ${JSON.stringify(pick.id)}`); i++) { await js('document.getElementById("mp-next").click()'); await sleep(250) }
    await until(() => js('window.__mission().mission?.par > 0'), 20000)
    await sleep(500)
    console.log(`\n${name} CARD`, await text('mission-panel'))
    await shot(name)
    const seen = []
    for (let i = 0; i < 6; i++) {
      await tap('ArrowUp'); await sleep(150)
      const at = await js(`(e => e && (e.id || e.className + ':' + e.textContent.slice(0, 60)))(document.querySelector('.nav-focus'))`)
      if (seen.includes(at)) break
      seen.push(at)
      if (i === 1) { await sleep(700); await shot(`${name}-focus`) }   // one Up from Accept, rested: a fact's detail is open
    }
    console.log(`${name} FOCUS STOPS`, JSON.stringify(seen))
    if (name === 'fragile') {   // last: the job box under way
      await js('document.getElementById("mp-accept").click()'); await sleep(1500)
      await shot(`${name}-jobbox`); console.log('JOB BOX', await text('job-block'))
    }
    await tap('Escape'); await sleep(500)
  }
} finally { cleanup(); try { v.proc.kill() } catch {} }
