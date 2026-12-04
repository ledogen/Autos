// FEAT-359 picture driver (rainy-day script, not a gate): node test/feat359-shots.mjs <tag>=<baseUrl> ... --out=<dir> [--cdp=<port>]
// Boots a story run (seed 6 = test seed), opens the map, hovers one card per job kind, screenshots at 1600x900 small and 1280x720 big.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? 'shots'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9391)
const builds = args.filter(a => !a.startsWith('--')).map(a => a.split('='))
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
// every wait is a bounded retry: a throwing probe counts as "not yet"; each step names itself so a failure says where
const until = async (f, ms, every = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(every) } return false }
const step = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const key = async (k, down) => client.cmd('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: k, code: `Key${k.toUpperCase()}`, windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0) })
const holdM = async () => { await key('m', true); await sleep(1300); await key('m', false) }
const frames = (n) => js(`new Promise(r => { let k = 0; const f = () => ++k >= ${n} ? r(1) : requestAnimationFrame(f); requestAnimationFrame(f) })`)
const shot = async name => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, name), Buffer.from(s.result.data, 'base64')) }

for (const [tag, base] of builds) {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  step(`${tag}: navigate ${base}`)
  await client.cmd('Page.navigate', { url: `${base}/index.html?nomenu=1&seed=6` })
  if (!await until(() => js('window.__rsReady === true'), 120000)) throw new Error(`${tag}: never ready`)
  step(`${tag}: ready, starting the story run`)
  await js('window.__settings.playedBefore = false')
  await js('document.getElementById("pm-story").click()')
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  const live = 'getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on") && window.__map2d()._getPois().length > 0'
  if (!await until(() => js(live), 180000)) throw new Error(`${tag}: story never live`)
  step(`${tag}: story live, skipping the opening`)
  await sleep(1500)
  if (!await until(() => js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'), 20000)) throw new Error('no firing card')
  await sleep(500)
  const skipDone = () => js('window.__tutorial().phase === "free" && window.__mission().state === "idle" && window.__day().clockH() > 6.9')
  await holdM()
  await until(() => js('/are you sure/.test(document.getElementById("skip-hint").textContent)'), 3000)
  await holdM()
  if (!await until(skipDone, 20000)) throw new Error(`${tag}: skip failed`)
  step(`${tag}: opening skipped, closing cards, opening the map`)
  // close any dialogue cards
  for (let i = 0; i < 24; i++) {
    if (!await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"')) { if (i > 2) break }
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(80)
    await client.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(250)
  }
  // The truck starts parked at a giver with its offer card up: the map then LOCKS its hover to that giver (hoverLocked,
  // BUG-219), so every picture showed the start POI's card. Leave the offer (the card's Back button) before opening the map.
  if (await js('window.__mission().state') === 'offer') {
    step(`${tag}: leaving the start giver's offer card`)
    await js('document.getElementById("mp-decline").click()')
    if (!await until(() => js('window.__mission().state !== "offer"'), 8000)) throw new Error(`${tag}: still in the offer state`)
  }
  await key('m', true); await sleep(100); await key('m', false)
  if (!await until(() => js('window.__map2d().isOpen()'), 8000)) throw new Error(`${tag}: map did not open`)
  step(`${tag}: map open, picking one card per kind`)
  // one card per kind: [poi id, idx]; the map's own board (has status/view; window.__cargo().board does not)
  const picks = await js(`(() => { const m = window.__map2d(), b = m._getBoard(), got = {}
    for (const q of m._getPois()) {
      if (q.hidden || !b.status(q.id)?.source) continue
      for (let i = 0; i < 12; i++) {
        const v = b.view(q.id, i); if (!v || !v.card) break
        const c = v.card, line = /Unpaid/.test((c.rows ?? [])[0]?.value ?? '') || /Unpaid/.test(c.pay ?? '')
        const kind = line ? 'line' : (c.rows ?? []).some(r => r.label === 'Stock') || c.family === 'haul' ? 'haul' : c.family
        const bonus = !!c.bonus, k2 = bonus ? kind + '-bonus' : kind
        const name = b.name?.(q.id) ?? null
        if (!got[kind]) got[kind] = { id: q.id, i, x: q.x, z: q.z, bonus, name }
        if (bonus && !got[k2]) got[k2] = { id: q.id, i, x: q.x, z: q.z, bonus, name }
        if ((v.count ?? 1) <= i + 1) break
      }
    }
    return got })()`)
  writeFileSync(join(out, `${tag}-picks.json`), JSON.stringify(picks, null, 1))
  step(`${tag}: picked ${Object.keys(picks).join(', ')}`)
  for (const [w, h, sc] of [[1600, 900, 'small'], [1280, 720, 'big']]) {
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false })   // 2x: the crops are for reading the text
    await js(`document.documentElement.dataset.uiScale = '${sc}'`); await sleep(1200)
    for (const [kind, p] of Object.entries(picks)) {
      step(`${tag}: ${kind} ${w}x${h} ${sc}`)
      try {
      await js(`(() => { const m = window.__map2d(); m._panX = ${p.x}; m._panZ = ${p.z}; m._bgDirty = true })()`)
      await frames(6)
      const pos = await js(`(() => { const m = window.__map2d(), r = document.getElementById('map2d').getBoundingClientRect(); return { x: r.left + m._sx(${p.x}), y: r.top + m._sy(${p.z}) } })()`)
      // The Missions list's highlight (`_listId`, FEAT-211) answers INSTEAD of the cursor (_updateHover): the start giver's row is
      // highlighted on open, which is why every card was Gilbert's. Drop it the way a mouse move on the sheet does (`_leaveList`),
      // then hover with the cursor; if that still misses, pick the row through the list's own path (`_pickRow`).
      await js('window.__map2d()._leaveList()')
      await client.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x + 30, y: pos.y + 30 })
      await client.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y })
      await frames(4)
      if (await js(`window.__map2d()._hoverPoi !== ${JSON.stringify(p.id)}`)) {
        step(`${tag}: cursor missed ${kind}, picking its list row`)
        await js(`window.__map2d()._pickRow(${JSON.stringify(p.id)})`)
        await frames(4)
      }
      await js(`window.__map2d()._hoverIdx = ${p.i}`)
      await frames(6); await sleep(300)
      const hv = await js(`(() => { const m = window.__map2d(), v = m._hoverView, s = m._sheet(), r = document.getElementById('map2d').getBoundingClientRect()
        return v ? { id: m._hoverPoi, idx: v.idx, fam: v.card?.family, name: v.name, corner: m._cardCorner, x0: r.left + s.x0, x1: r.left + s.x1, y0: r.top + s.y0, y1: r.top + s.y1 } : null })()`)
      console.log(tag, kind, w, sc, JSON.stringify(hv))
      // the card must be THIS pick's: its POI, offer index and title (a locked hover shows the start giver's card instead)
      if (!hv || hv.id !== p.id || hv.idx !== p.i || hv.name !== p.name) { console.log(`  FAILED ${tag} ${kind} ${w} ${sc}: card is ${JSON.stringify(hv && [hv.id, hv.idx, hv.name])}, wanted ${JSON.stringify([p.id, p.i, p.name])}`); continue }
      // crop to the docked corner's card (up to 620 x 620 CSS px, a little margin), at device scale 2
      const CW = Math.min(620, hv.x1 - hv.x0), CH = Math.min(620, hv.y1 - hv.y0)
      const cx = hv.corner?.endsWith('r') ? hv.x1 - CW : hv.x0, cy = hv.corner?.startsWith('b') ? hv.y1 - CH : hv.y0
      const s = await client.cmd('Page.captureScreenshot', { format: 'png', clip: { x: cx, y: cy, width: CW, height: CH, scale: 1 } }, { timeoutMs: 20000 })
      writeFileSync(join(out, `${tag}-${kind}-${w}x${h}-${sc}.png`), Buffer.from(s.result.data, 'base64'))
      } catch (e) { console.log(`  FAILED ${tag} ${kind} ${w} ${sc}: ${e.message.slice(0, 200)}`) }   // one card failing must not lose the rest
    }
  }
}
cleanup()
process.exit(0)
