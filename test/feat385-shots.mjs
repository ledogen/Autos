// FEAT-385 browser job (rainy-day script, not a gate): the "hold B" row's arrowhead, seed 6 (a TEST seed).
//   node test/feat385-shots.mjs <base> [--cdp=<port>] [--out=<dir>]
// Starts a story run, skips the opening (hold M), then at 100 % and 140 % UI checks the ::before arrowhead of #hud-b-hint:
// it is drawn, and its box (left of the row, row height) DIFFERS in pixels from a shot with the head hidden; the list open removes it.
// Screenshots (top-right, whole column): <out>/arrow-ui100.png, arrow-ui140.png. Exit code 1 on any failed check.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChrome, connect, sleep } from './lib/cdp.mjs'

const args = process.argv.slice(2)
const base = args.find(a => !a.startsWith('--')) ?? 'http://localhost:8000'
const CDP = +(args.find(a => a.startsWith('--cdp='))?.slice(6) ?? 9399)
const out = args.find(a => a.startsWith('--out='))?.slice(6) ?? '/Users/ledogen/CodeShit/CarGame/wip/feat-385'
mkdirSync(out, { recursive: true })
const { cleanup } = launchChrome('about:blank', { port: CDP, windowSize: '1600,900' })
const client = await connect({ port: CDP })
const js = async e => { const r = await client.evalJS(e); if (r.err) throw new Error(`${r.err} in ${e.slice(0, 80)}`); return r.val }
const until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true } catch {} await sleep(250) } return false }
const key = (k, type) => client.cmd('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k })
const tap = async k => { await key(k, 'keyDown'); await sleep(80); await key(k, 'keyUp'); await sleep(120) }
const grab = async clip => (await client.cmd('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } }, { timeoutMs: 20000 })).result.data
const shot = async (n, clip) => { writeFileSync(join(out, n), Buffer.from(await grab(clip), 'base64')); console.log('wrote', n) }
// Pixels that differ between two PNGs (base64), decoded in the page; resolves a count.
const diffPx = async (a, b) => (await client.cmd('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(async () => {
  const px = async d => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height
    const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height).data }
  const A = await px(${JSON.stringify(a)}), B = await px(${JSON.stringify(b)}); let n = 0
  for (let k = 0; k < A.length; k += 4) if (Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]) + Math.abs(A[k + 2] - B[k + 2]) > 30) n++
  return n })()` })).result.result.value
let bad = 0
const check = (ok, msg) => { console.log(ok ? '  ok  ' : '  FAIL', msg); if (!ok) bad++ }
const probe = () => js(`(() => { const row = document.getElementById('hud-b-hint'), col = document.getElementById('hud-icons')
  const cs = getComputedStyle(row, '::before'), r = row.getBoundingClientRect(), c = col.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1
  return { shown: row.checkVisibility(), content: cs.content, w: parseFloat(cs.width), h: parseFloat(cs.height), rowTop: r.top, rowLeft: r.left, rowBot: r.bottom, colLeft: c.left, rowH: r.height, z } })()`)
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
  for (const ui of [100, 140]) {
    await js(`__applyUiScale(${ui})`); await sleep(600)
    const p = await probe()
    console.log(ui, JSON.stringify(p))
    check(p.shown, `${ui} %: the hold-B row shows`)
    check(p.content !== 'none' && p.content !== 'normal' && p.w > 0 && p.h > 0, `${ui} %: the arrowhead is drawn (${p.w} x ${p.h})`)
    // the pseudo-element has no rect of its own: it sits at right: 100% + 2 of the row, i.e. left of the column edge, centred on the row.
    // The real check: pixels. The head's box (left of the row, 24 css px wide x 44 tall, in screen px via the row's own scale) must differ with the head hidden.
    const k = p.rowH / 40, rl = p.rowLeft, box = { x: Math.floor(rl - 26 * k), y: Math.floor(p.rowTop - 4 * k), width: Math.ceil(26 * k), height: Math.ceil(p.rowH + 8 * k) }
    const withHead = await grab(box)
    await js(`(() => { const s = document.createElement('style'); s.id = 'no385'; s.textContent = '#hud-b-hint::before, #hud-b-hint::after { display: none !important }'; document.head.append(s) })()`); await sleep(200)
    const without = await grab(box)
    await js(`document.getElementById('no385').remove()`); await sleep(200)
    const n = await diffPx(withHead, without)
    check(n > 0.25 * box.width * box.height * 0.5, `${ui} %: head box ${JSON.stringify(box)} differs from the head-hidden shot in ${n} px (a triangle fills ~half of ${box.width * box.height})`)
    await shot(`arrow-ui${ui}.png`, { x: 1000, y: 0, width: 600, height: Math.min(900, Math.ceil(p.rowBot + 140)) })
  }
  await js('document.body.classList.add("hud-list")'); await sleep(300)
  check((await js(`getComputedStyle(document.getElementById('hud-b-hint'), '::before').content`)) === 'none', 'the open list removes the arrowhead')
  await js('document.body.classList.remove("hud-list"); __applyUiScale(100)')
} catch (e) { console.error('FAIL', e.message); bad++ } finally { cleanup() }
process.exit(bad ? 1 : 0)
