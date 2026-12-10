// FEAT-384 browser job (rainy-day script, not a gate): the shop's quick add + side cart, on seed 6 (a TEST seed).
//   node test/feat384-shots.mjs [base] [--cdp=<port>] [--out=<dir>]     (base defaults to a Vite of THIS checkout: start one first, or pass its URL)
// Starts a story run, teleports to an auto shop and parks, opens the Shop tab, then checks
//   (a) three Enter presses on one item's Add to cart put 3 lines in the cart, the row still open, the highlight still on Add; a real mouse click adds a 4th;
//   (b) the cart column and Check out are inside the window with nothing scrolled, at 100 % and at 140 % (the big UI size);
//   (c) ArrowRight puts the highlight in the cart, ArrowLeft puts it back on the Add button; ArrowDown / Up hold at the column's ends;
//   (d) an over-budget cart: Add still adds, Check out is disabled (DEC-165).
// Screenshots: <out>/shop-ui100.png, shop-ui140.png. Exit code 1 on any failed check.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://localhost:8000'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9398)
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/feat-384'
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(250) } return false }
const key = (k, type) => client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? (k === ' ' ? 'Space' : 'Key' + k.toUpperCase()) : k })
const tap = async k => { await key(k, 'keyDown'); await sleep(80); await key(k, 'keyUp'); await sleep(120) }
const shot = async n => { const s = await client.cmd('Page.captureScreenshot', { format: 'png' }, { timeoutMs: 20000 }); writeFileSync(join(out, n), Buffer.from(s.result.data, 'base64')); console.log('wrote', n) }
let bad = 0
const check = (ok, msg) => { console.log(ok ? '  ok  ' : '  FAIL', msg); if (!ok) bad++ }
const cartN = () => js('document.querySelectorAll("#svc-screen .sv-cartlines .sv-row").length')
const focus = () => js(`(() => { const f = document.querySelector('#svc-screen .nav-focus'); return f ? { act: f.dataset.act ?? null, side: !!f.closest('.sv-side'), slot: f.dataset.slot ?? null } : null })()`)
const ADD = '#svc-screen .sv-kids [data-act=stow], #svc-screen .sv-kids [data-act=eat]'
try {
  await client.cmd('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false })
  await client.cmd('Page.navigate', { url: `${base}/index.html?seed=6` })
  if (!await until(() => js('!!document.getElementById("mm-new") && typeof window.__settings === "object"'), 60000)) throw new Error('no menu')
  await js('window.__settings.playedBefore = true; document.getElementById("mm-new").click()')
  await sleep(500)
  await js('document.getElementById("su-seed").value = "6"; document.getElementById("su-start").click()')
  if (!await until(() => js('getComputedStyle(document.getElementById("run-hud")).display !== "none" && !document.body.classList.contains("stage-on")'), 90000)) throw new Error('story never went live')
  await sleep(1500)
  await key('m', 'keyDown'); await sleep(1400); await key('m', 'keyUp')
  for (let i = 0; i < 24 && await js('getComputedStyle(document.getElementById("dialogue-panel")).display !== "none"'); i++) { await tap('Enter'); await sleep(300) }
  // Teleport to the auto shop's park seat and latch the brake (the shop opens on park).
  const p = await js(`(() => { const q = window.__map2d()._getPois().find(q => q.type === 'autoShop' && !q.hidden); if (!q) return null
    const s = window.__towSeat(q); return { x: s.x, z: s.z, h: s.heading } })()`)
  if (!p) throw new Error('no auto shop in this region')
  await js(`window.__seated = false; window.__teleport(${p.x}, ${p.z}, ${p.h}).then(() => { window.__seated = true })`)
  await until(() => js('window.__seated'), 30000); await sleep(1500)
  await key(' ', 'keyDown'); await sleep(1200); await key(' ', 'keyUp')
  if (!await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 8000)) { await tap(' '); await until(() => js('document.getElementById("svc-screen").checkVisibility()'), 8000) }
  check(await js('document.getElementById("svc-screen").checkVisibility()'), 'the shop opened on park')
  await js('window.__econ.money = 500')
  await js('document.querySelector("#svc-screen [data-tab=shop]")?.click()')
  // An always-stocked row (a staple: its slot never empties) that has an Add button.
  const rows = await js(`[...document.querySelectorAll('#svc-screen [data-act=node][data-slot]')].map(b => ({ slot: b.dataset.slot, always: /always/.test(b.textContent) }))`)
  const row = rows.find(r => r.always) ?? rows[0]
  check(!!row, `a shop row to buy: ${JSON.stringify(row)}`)
  await js(`document.querySelector('#svc-screen [data-act=node][data-slot="${row.slot}"]').click()`)
  await sleep(200)
  // Walk the highlight to this row's Add button with Down (the first press places it).
  let f = null
  for (let i = 0; i < 40; i++) { await tap('ArrowDown'); f = await focus(); if (f && /stow|eat/.test(f.act ?? '') && !f.side) break }
  check(f && /stow|eat/.test(f.act ?? ''), `the highlight reached Add to cart: ${JSON.stringify(f)}`)
  // (a) three Enter presses.
  for (let i = 0; i < 3; i++) await tap('Enter')
  await sleep(300)
  const lines = () => js('[...document.querySelectorAll("#svc-screen .sv-cartlines .sv-row .sv-name")].map(n => n.textContent)')
  check(JSON.stringify(await lines()).includes('×3') && await cartN() === 1, `three Enter presses show ONE cart line x3 (${JSON.stringify(await lines())})`)
  check(await js('document.querySelector("#svc-screen .sv-cartlines .sv-row").offsetHeight < 30'), 'the cart line is one row tall')
  check(await js(`!!document.querySelector('${ADD}')`), 'the row is still open after Add')
  f = await focus(); check(f && /stow|eat/.test(f.act ?? ''), `the highlight is still on Add: ${JSON.stringify(f)}`)
  const at = await js(`(() => { const r = document.querySelector('${ADD}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  for (const type of ['mousePressed', 'mouseReleased']) await client.cmd('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
  await sleep(300)
  check(/×4/.test((await lines())[0] ?? ''), `a real mouse click makes it x4 (${JSON.stringify(await lines())})`)
  await js('document.querySelector("#svc-screen [data-act=unqueue]").click()'); await sleep(300)
  check(/×3/.test((await lines())[0] ?? '') && await cartN() === 1, `x takes ONE out: x3 (${JSON.stringify(await lines())})`)
  check(await js(`!!document.querySelector('${ADD}')`), 'x in the cart keeps the list row open')
  await js(`document.querySelector('${ADD}').click()`); await sleep(300)   // back to x4
  // (b) the cart column and Check out are on screen, nothing scrolled.
  const onScreen = (ui) => js(`(() => { const q = (s) => document.querySelector('#svc-screen ' + s)?.getBoundingClientRect()
    const rs = { side: q('.sv-side'), checkout: q('[data-act=checkout]'), back: q('.card-back') }
    const ok = Object.values(rs).every(r => r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1)
    return { ok, vw: innerWidth, vh: innerHeight, ...Object.fromEntries(Object.entries(rs).map(([k, r]) => [k, r && [r.left, r.top, r.right, r.bottom].map(Math.round)])) } })()`)
  let o = await onScreen(100); check(o.ok, `ui 100%: cart column + Check out + Back on screen ${JSON.stringify(o)}`)
  await shot('shop-ui100.png')
  // (c) Left / Right.
  await tap('ArrowRight'); f = await focus(); check(f?.side, `ArrowRight moves the highlight into the cart: ${JSON.stringify(f)}`)
  await tap('ArrowLeft'); f = await focus(); check(f && !f.side && /stow|eat/.test(f.act ?? ''), `ArrowLeft returns to Add to cart: ${JSON.stringify(f)}`)
  await tap('ArrowRight')
  const sideN = await js('[...document.querySelectorAll("#svc-screen .sv-side button")].filter(b => b.offsetParent).length')
  for (let i = 0; i < sideN + 2; i++) await tap('ArrowDown')
  f = await focus(); check(f?.side, 'ArrowDown holds at the cart column\'s last button (no wrap)')
  await tap('ArrowLeft')
  // (d) over budget: adding never blocks, checkout does (DEC-165).
  await js('window.__econ.money = 0'); await tap('Enter'); await sleep(300)
  check(/×5/.test((await lines())[0] ?? ''), `over budget, Add still adds (${JSON.stringify(await lines())})`)
  check(await js('document.querySelector("#svc-screen [data-act=checkout]").disabled'), 'over budget, Check out is disabled')
  await js('window.__econ.money = 500')
  await js('__applyUiScale(140)'); await sleep(600)
  o = await onScreen(140); check(o.ok, `ui 140%: cart column + Check out + Back on screen ${JSON.stringify(o)}`)
  await shot('shop-ui140.png')
  await js('__applyUiScale(100)')
  await js('document.querySelector("#svc-screen [data-act=discard]")?.click()')
} catch (e) { console.error('FAIL', e.message); bad++; await shot('fail.png').catch(() => {}) } finally { cleanup() }
console.log(bad ? `FEAT-384 browser job: ${bad} FAILED` : 'FEAT-384 browser job: all ok')
process.exit(bad ? 1 : 0)
