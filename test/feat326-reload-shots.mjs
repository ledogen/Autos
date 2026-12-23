// FEAT-326 look: the final mission's attempt across a reload (DEC-056). Not a gate.
//   tools/chrome-slot.sh node test/feat326-reload-shots.mjs --out=<dir> [--seed=6]
// The run is taken at the camp card; slide 1 is passed, slide 2 partly broken with thrown charges, the page reloaded and
// Continue pressed: once with the truck short of slide 2, once from inside it, once with the attempt cut out of the save.
import { mkdirSync } from 'node:fs'
import { launchChrome, connect, sleep, screenshot, freePort } from './lib/cdp.mjs'
import { until, startVite, pageCtl, goLive, skipOpening } from './lib/story-boot.mjs'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const OUT = arg('out', null), SEED = arg('seed', '6')
if (!OUT) throw new Error('--out=<dir> is required')
mkdirSync(OUT, { recursive: true })
let fails = 0
const ok = (c, m) => { console.log(`  [${c ? ' ok ' : 'FAIL'}] ${m}`); if (!c) fails++ }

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
  const shot = (name) => screenshot(client, `${OUT}/${name}.png`)
  const vis = (id) => js(`document.getElementById(${JSON.stringify(id)}).checkVisibility()`)
  /** Seat the truck `m` metres along the road past slide `k`'s middle (negative: short of it), facing up the road. */
  const seatAt = async (k, m) => {
    await js(`(async () => { const r = window.__bossRun.route, want = r.polyCum.at(-1) - window.__bossRun.sites[${k}].leftM + ${m}
      const i = r.polyCum.findIndex(c => c >= want), a = r.poly[i - 1], b = r.poly[i]
      await window.__teleport(a.x, a.z, Math.atan2(-(b.x - a.x), -(b.z - a.z)), 0.3) })()`)
    await sleep(2500)
  }
  /** What stands: the attempt, the rocks, and where the truck is along the road from slide `k`'s middle; the nearest rock surface ahead of or around it. */
  const state = (k) => js(`(() => { const b = window.__bossRun, s = window.__bossSlide, r = b.route, p = window.__vs.position
    let bi = 0, bd = Infinity; r.poly.forEach((q, i) => { const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < bd) { bd = d; bi = i } })
    let near = Infinity; const P = p.clone(), Q = window.__vs.quaternion.clone()
    for (const [h, size] of s.rocks) { s._debris.pose(h, P, Q); near = Math.min(near, Math.hypot(P.x - p.x, P.z - p.z) - s.P.sizeR[size]) }
    return { taken: b.taken, deadlineH: b.deadlineH, clockH: +window.__day().clockH().toFixed(2), charges: s.charges, rocks: s.rocks.size, shoulders: s.shoulders.length, built: b.sites.map(q => +q.built).join(''), cleared: b.sites.map(q => +!!q.cleared).join(''),
      fromSlide: +(r.polyCum[bi] - (r.polyCum.at(-1) - b.sites[${k}].leftM)).toFixed(1), rockGap: +near.toFixed(1), offRoad: +Math.sqrt(bd).toFixed(1), freight: window.__cargo().freight?.key ?? null,
      speed: +window.__vs.velocity.length().toFixed(2), ign: window.__vs.ignition.state, save: JSON.parse(localStorage.getItem('autos-run/1'))?.data.boss, x: p.x, z: p.z } })()`)
  const reload = async (edit = '') => {
    await js('window.__autosave()')
    await client.cmd('Page.navigate', { url: `http://localhost:${v.port}/index.html?prof=1` })
    if (!await until(() => js('window.__rsReady === true && document.getElementById("mm-continue")?.offsetParent != null'), 90000)) throw new Error('no continue button')
    if (edit) await js(`(() => { const s = JSON.parse(localStorage.getItem('autos-run/1')), d = s.data; ${edit}; localStorage.setItem('autos-run/1', JSON.stringify(s)) })()`)
    await js('document.getElementById("mm-continue").click()')
    if (!await until(() => js('document.getElementById("resume-card").style.display === "flex"'), 180000)) throw new Error('never resumed')
    await sleep(3000)
  }

  // Take the run at the camp's card, at 05:00 with six good deeds.
  await js(`window.__econ.halfPoints = 20; window.__day()._hour = 5`)
  await js(`(async () => { const q = window.__poi().list().find(q => q.type === 'expeditionCamp'), s = window.__towSeat(q); await window.__teleport(s.x, s.z, s.heading ?? 0, 0.1) })()`)
  await sleep(2000)
  if (await js('!!window.__vs.parked')) { await tap(' '); await sleep(500) }
  await tap(' ')
  if (!await until(() => vis('cp-boss'), 5000)) throw new Error('the camp offers no run')
  await js('document.getElementById("cp-boss").click()'); await until(() => vis('cp-prep-go'), 3000)
  await js('document.getElementById("cp-prep-go").click()')
  if (!await until(() => js('window.__bossRun.taken'), 8000)) throw new Error('no run taken')

  await seatAt(0, -35)
  ok(await until(() => js('window.__bossRun.sites[0].built'), 10000), 'slide 1 built')
  await js('window.__bossSlide.charges -= 3')   // spent on slide 1
  await seatAt(0, 40)
  const past = await state(0); console.log('past slide 1', JSON.stringify(past))
  ok(past.cleared === '10000' && past.save.cleared[0], 'driven past, slide 1 is cleared')

  await seatAt(1, -28)
  ok(await until(() => js('window.__bossRun.sites[1].built'), 10000), 'slide 2 built')
  await sleep(3000); await shot('1-slide-whole')
  for (let i = 0; i < 4; i++) {   // four charges into its face, as the throw key would launch them
    await js(`(() => { const p = window.__vs.position, r = window.__bossRun.route, w = r.polyCum.at(-1) - window.__bossRun.sites[1].leftM, q = r.poly[r.polyCum.findIndex(c => c >= w)]
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); window.__bossSlide.throwCharge({ x: p.x + dx / d * 3, y: p.y + 2, z: p.z + dz / d * 3 }, { x: dx / d * 18, y: 5, z: dz / d * 18 }) })()`)
    await sleep(4500)
  }
  const broken = await state(1); console.log('partly broken', JSON.stringify(broken)); await shot('2-partly-broken-before-reload')
  ok(broken.charges === 11 && broken.save.charges === 15, 'four thrown; the save holds the 15 it was reached with')

  await reload()
  const held = await state(1); console.log('resumed, held', JSON.stringify(held)); await shot('3-resumed-held')
  ok(held.taken && held.charges === 15 && held.cleared === '10000' && held.deadlineH === broken.deadlineH && held.freight === 'expeditionLoad', 'live again: clock, 15 charges, slide 1 cleared, the load strapped')
  ok(Math.hypot(held.x - broken.x, held.z - broken.z) < 0.5, 'short of the slide, the truck stands where it was saved')
  await tap('F8'); await sleep(6000)
  const back = await state(1); console.log('resumed, slide 2 rebuilt', JSON.stringify(back)); await shot('4-resumed-slide-whole')
  ok(back.rocks === 150 && back.built === '11000', 'slide 2 whole again; slide 1 has no rocks')
  await seatAt(0, 0); const s1 = await state(0); console.log('on slide 1\'s spot', JSON.stringify(s1)); await shot('5-slide-1-stays-clear')
  ok(s1.offRoad < 5 && s1.rockGap > 100, 'slide 1\'s road is clear')

  await seatAt(1, -28)
  await js('window.__bossSlide.charges = 9; for (const h of [...window.__bossSlide.rocks.keys()].slice(0, 110)) { window.__bossSlide._debris.remove([h]); window.__bossSlide.rocks.delete(h) }')
  await seatAt(1, 2); console.log('inside the rubble', JSON.stringify(await state(1))); await shot('6-inside-before-reload')
  await reload(); await tap('F8')
  let gap = Infinity; for (let i = 0; i < 16; i++) { await sleep(500); gap = Math.min(gap, (await state(1)).rockGap) }
  const seated = await state(1); console.log('resumed from inside', JSON.stringify(seated), 'closest rock', gap); await shot('7-resumed-short-of-slide')
  ok(seated.rocks === 150 && seated.fromSlide < -15 && seated.offRoad < 4 && gap > 4, 'seated on the road short of the rebuilt slide, no rock within reach')

  await reload('delete d.boss'); await tap('F8')
  const said = await until(() => js('(e => e.style.display === "block" && /the run is off/.test(e.textContent) && e.textContent)(document.getElementById("throw-readout"))'), 5000, 50)
  await shot('8-lost-attempt-said'); console.log('said:', said)
  await sleep(4000); const lost = await state(1)
  const camp = await js('(q => Math.hypot(q.x - window.__vs.position.x, q.z - window.__vs.position.z))(window.__poi().list().find(q => q.type === "expeditionCamp"))')
  await shot('9-lost-attempt-at-camp'); console.log('lost', camp.toFixed(1), 'm from the camp', JSON.stringify(lost))
  ok(said && !lost.taken && camp < 60, 'a save without the attempt ends it aloud, at the camp')
} finally { cleanup(); try { v.proc.kill() } catch {} }
console.log(fails ? `${fails} FAIL` : 'ALL OK')
