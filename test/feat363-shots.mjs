// FEAT-363 picture driver (rainy-day script, not a gate): node test/feat363-shots.mjs <base url> --out=<dir> [--cdp=<port>]
// The hillside short circuit's GPS at its two junctions (DEC-645), both layouts: start the circuit from the real menu, seat
// the truck just past the gate before the junctions (forward: gate 3, reverse: gate 4) facing the lap, make the gate
// after the junctions the next one, and picture the chevrons from the chase cam, then the map's line. 1600x900.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://localhost:3924'
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? 'shots'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9393)
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const frames = (n) => js(`new Promise(r => { let k = 0; const f = () => ++k >= ${n} ? r(1) : requestAnimationFrame(f); requestAnimationFrame(f) })`)
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')); step(`wrote ${name}`) }
const tapM = async () => { for (const type of ['keyDown', 'keyUp']) { await client.cmd('Input.dispatchKeyEvent', { type, key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 }); await sleep(100) } }

try {
  for (const rev of [false, true]) {
    const tag = rev ? 'reverse' : 'forward'
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
    await client.cmd('Page.navigate', { url: `${base}/index.html` })
    // new game → mode "scenarios" → (reverse: the layout row once) → the circuit, by name (the cdp-smoke menuRace pattern)
    const pick = () => js(`(() => { const mm = document.getElementById('main-menu'); if (!mm) return false
      if (!mm.classList.contains('setup')) { document.getElementById('mm-new')?.click(); if (!mm.classList.contains('setup')) return false }
      const p = [...document.querySelectorAll('#mm-scenario-list button')].find(b => b.textContent.startsWith('hillside short circuit'))
      if (!p) { for (let i = 0; i < 4 && document.getElementById('mm-setup-panel').dataset.mode !== 'scenarios'; i++) document.querySelector('button[data-key=gameMode]').click(); return false }
      p.click()   // FEAT-366: the options page; the layout row lives there
      if (${rev}) document.querySelector('#mm-scn-opts button.mm-sel[data-key=scnReverse]').click()
      document.getElementById('so-start').click(); return true })()`).catch(() => false)
    if (!await until(pick, 60000, 100)) throw new Error(`${tag}: the circuit's button never came up`)
    if (!await until(() => js('window.__scenario.state === "running"'), 180000)) throw new Error(`${tag}: the circuit never started running`)
    if (await js('window.__scenario.reverse') !== rev) throw new Error(`${tag}: the layout row did not take`)
    step(`${tag}: running`)
    // Just past the gate before the junctions, facing the lap; that gate's successor (in _order) is made the next.
    const gi = rev ? 4 : 3, nextPos = rev ? 2 : 4   // reverse _order is [0, 4, 3, 2, 1]: gate 3 sits at 2
    await js(`(() => { const s = window.__scenario, g = s.def.gates[${gi}], h = g.heading + (${rev} ? Math.PI : 0)
      window.__teleport(g.x - Math.sin(h) * 4, g.z - Math.cos(h) * 4, h); s._last = null; s._next = ${nextPos} })()`)
    const fail = m => { throw new Error(`${tag}: ${m}`) }
    const want = rev ? 3 : 4
    // (a) the GPS has a route to the expected gate, (b) chevrons are placed, (c) the spawn toast is gone and the timer runs
    if (!await until(() => js(`window.__scenario.nextGate() === window.__scenario.def.gates[${want}] && window.__gps()?.segments?.length > 0`), 20000)) fail(`no GPS route to gate ${want}`)
    if (!await until(() => js('window.__gpsChevrons() > 0'), 20000)) fail('no chevrons placed on the road')
    await until(() => js(`getComputedStyle(document.getElementById('spawn-toast')).opacity === '0'`), 8000)
    if (!await until(() => js('window.__scenario.elapsed > 0.5'), 10000)) fail('the run timer is not advancing')
    const info = await js(`({ gate: window.__scenario.def.gates.indexOf(window.__scenario.nextGate()), segs: window.__gps().segments.length,
      len: Math.round(window.__gps().segments.reduce((a, s) => a + Math.abs(s.s1 - s.s0), 0)), chev: window.__gpsChevrons(), t: window.__scenario.elapsed.toFixed(1) })`)
    step(`${tag}: next gate ${info.gate}, route ${info.segs} segments / ${info.len} m, ${info.chev} chevrons, timer ${info.t} s`)
    // DEC-648: the route runs on through the next gate to the one after it (forward: 4 then 0, reverse: 3 then 2)
    const after = rev ? 2 : 0
    const endGap = await js(`(() => { const p = window.__gps().poly, g = window.__scenario.def.gates[${after}]; return p?.length ? Math.round(Math.hypot(p.at(-1).x - g.x, p.at(-1).z - g.z)) : null })()`)
    step(`${tag}: route ends ${endGap} m from gate ${after}`)
    if (endGap === null || endGap > 15) fail(`the route does not run on to gate ${after} (${endGap} m)`)
    await frames(30)
    await shot(`${tag}-chevrons.png`)
    await tapM()
    if (!await until(() => js('window.__map2d().isOpen()'), 8000)) throw new Error(`${tag}: the map did not open`)
    // (c) the network has finished streaming and the map's GPS line is drawn
    if (!await until(() => js('!window.__map2d()._streaming'), 90000)) fail('the map never finished streaming')
    if (!await until(() => js('window.__map2d()._getWaypoint()?.poly?.length > 1'), 10000)) fail('the map has no GPS line')
    step(`${tag}: map line ${await js('window.__map2d()._getWaypoint().poly.length')} points`)
    await frames(30)
    await shot(`${tag}-map.png`)
    await tapM()
  }
} finally {
  client.close?.()
  cleanup()
}
process.exit(0)
