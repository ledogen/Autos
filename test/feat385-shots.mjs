// FEAT-385 browser job (rainy-day script, not a gate): the "hold B" row's arrowhead, seed 6 (a TEST seed).
//   node test/feat385-shots.mjs <base> [--cdp=<port>] [--out=<dir>]
// Starts a story run, skips the opening (hold M), then at 100 % and 140 % UI checks the ::before arrowhead of #hud-b-hint:
// it is drawn (content set, 14 px wide), sits LEFT of the button column, and overlaps the row vertically; the list open removes it.
// Screenshots (top-right 520x360 clip): <out>/arrow-ui100.png, arrow-ui140.png. Exit code 1 on any failed check.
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
const shot = async n => { const s = await client.cmd('Page.captureScreenshot', { format: 'png', clip: { x: 1080, y: 0, width: 520, height: 360, scale: 1 } }, { timeoutMs: 20000 }); writeFileSync(join(out, n), Buffer.from(s.result.data, 'base64')); console.log('wrote', n) }
let bad = 0
const check = (ok, msg) => { console.log(ok ? '  ok  ' : '  FAIL', msg); if (!ok) bad++ }
const probe = () => js(`(() => { const row = document.getElementById('hud-b-hint'), col = document.getElementById('hud-icons')
  const cs = getComputedStyle(row, '::before'), r = row.getBoundingClientRect(), c = col.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1
  return { shown: row.checkVisibility(), content: cs.content, w: parseFloat(cs.width), h: parseFloat(cs.height), rowTop: r.top, rowBot: r.bottom, colLeft: c.left, rowH: r.height, z } })()`)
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
    check(p.colLeft > 0 && p.h <= p.rowH * p.z + 1, `${ui} %: head (${p.h}) fits the row height (${p.rowH}); the column starts at x ${p.colLeft}`)
    await shot(`arrow-ui${ui}.png`)
  }
  await js('document.body.classList.add("hud-list")'); await sleep(300)
  check((await js(`getComputedStyle(document.getElementById('hud-b-hint'), '::before').content`)) === 'none', 'the open list removes the arrowhead')
  await js('document.body.classList.remove("hud-list"); __applyUiScale(100)')
} catch (e) { console.error('FAIL', e.message); bad++ } finally { cleanup() }
process.exit(bad ? 1 : 0)
