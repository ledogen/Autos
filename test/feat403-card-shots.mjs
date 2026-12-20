// FEAT-403 slice 8 (rainy-day script, not a gate): do the tutorial's cards stay clear of what they teach?
//   node test/feat403-card-shots.mjs [--minutes=40] [--strict] [--fake-audio] [--shots=wip/feat-403/s8]
// Plays the tutorial through the UI with test/autoplay.mjs --playtest (the harness that already walks every lesson), and at EACH new
// card moment re-lays the page at UI Normal (100 %) and Big (160 %) x 1600x900 and 1280x720, then for each: screenshot + the rect of
// every card (dialogue panel, Katie's ghost, tut-card, hint toast) against the rect of everything it can be teaching: the ringed
// controls (.tut-hi), the accept button, the open screens, the job block, the camp panel, the cluster (fuel gauge). Overlap in px².
// Output: <out>/<scale>-<w>/NN-<slug>.jpg, <out>/overlaps.json, <out>/index.html (contact sheet, overlapping moments first).
// --strict: exit 1 when any card overlaps a teach target by more than 0 px² (the pass/fail of the slice).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { jsOrThrow } from './lib/cdp.mjs'

const argv = process.argv.slice(2)
const arg = (k, d) => { const a = argv.find(s => s.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d }
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT = resolve(ROOT, arg('shots', 'wip/feat-403/s8'))
const CONFIGS = [['normal', 100, 1600, 900], ['normal', 100, 1280, 720], ['big', 160, 1600, 900], ['big', 160, 1280, 720]]
mkdirSync(OUT, { recursive: true })

// Page side: every card up, every teach target up, rects in viewport px.
const MEASURE = String.raw`(() => {
  const vis = e => e && e.checkVisibility() && e.getBoundingClientRect().width > 0
  const r = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round) }
  const name = e => e.id || e.dataset?.act || e.dataset?.tab || e.className.toString().split(' ')[0] || e.tagName
  const cards = ['dialogue-panel', 'tut-card', 'hint-toast'].map(id => document.getElementById(id)).concat([...document.querySelectorAll('.dlg-ghost')])
    .filter(e => vis(e) && (e.id !== 'hint-toast' || e.classList.contains('on')))
  const cardText = cards.map(e => (e.textContent || '').trim()).join(' ')
  const sels = ['.tut-hi', '#mp-accept', '[data-act=accept]', '#dmg-screen', '#svc-screen', '#inv-screen', '#map-window', '#job-block', '#mission-panel', '#camp-panel', '#recovery-card']
  if (/fuel|gas|gauge/i.test(cardText)) sels.push('#cluster')
  const teach = [...new Set(sels.flatMap(s => [...document.querySelectorAll(s)]))].filter(vis).filter(e => !cards.includes(e) && !cards.some(c => c.contains(e)))
  const hits = []
  for (const c of cards) for (const t of teach) {
    const a = r(c), b = r(t), w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
    if (w > 0 && h > 0) hits.push({ card: name(c), target: name(t), px2: w * h, cardRect: a, targetRect: b })
  }
  const off = cards.filter(c => { const a = r(c); return a[0] < -1 || a[1] < -1 || a[2] > innerWidth + 1 || a[3] > innerHeight + 1 }).map(name)
  return { cards: cards.map(c => [name(c), r(c)]), teach: teach.map(t => [name(t), r(t)]), hits, off, text: cardText.slice(0, 90) }
})()`

const results = []   // one per moment: { n, slug, text, per: { '<scale>-<w>': measure } }
let n = 0, last = ''
globalThis.__cardHook = async (client, S) => {
  const js = e => jsOrThrow(client, e)
  const probe = await js(MEASURE).catch(() => null)
  if (!probe?.cards.length) return
  if (S.dlg && !S.dlg.typed) return   // a card still typing out is measured once it has typed
  const key = JSON.stringify([probe.text, probe.teach.map(t => t[0])])
  if (key === last) return
  last = key
  const slug = (probe.text || 'card').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36).replace(/^-|-$/g, '')
  const id = String(++n).padStart(2, '0'), moment = { n: id, slug, text: probe.text, per: {} }
  const orig = await js('window.__settings?.uiScale ?? 100')
  for (const [name, pct, w, h] of CONFIGS) {
    await client.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await js(`window.__applyUiScale(${pct})`)
    await new Promise(r => setTimeout(r, 500))
    const m = await js(MEASURE).catch(() => null); if (!m) continue
    const dir = `${name}-${w}`; mkdirSync(join(OUT, dir), { recursive: true })
    const { result } = await client.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 75 })
    writeFileSync(join(OUT, dir, `${id}-${slug}.jpg`), Buffer.from(result.data, 'base64'))
    moment.per[dir] = m
    for (const x of m.hits) console.log(`   CARD-OVERLAP #${id} ${dir}: ${x.card} over ${x.target} ${x.px2} px² (${moment.text.slice(0, 50)})`)
    for (const c of m.off) console.log(`   CARD-OFFSCREEN #${id} ${dir}: ${c}`)
  }
  await js(`window.__applyUiScale(${orig})`)
  await client.cmd('Emulation.clearDeviceMetricsOverride')
  results.push(moment); writeFileSync(join(OUT, 'overlaps.json'), JSON.stringify(results, null, 1))
}

process.on('exit', code => {
  const bad = results.filter(m => Object.values(m.per).some(p => p.hits.length || p.off.length))
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  const cell = (m, dir) => { const p = m.per[dir]; return p ? `<td><a href="${dir}/${m.n}-${m.slug}.jpg"><img src="${dir}/${m.n}-${m.slug}.jpg" width="380"></a><br><small>${p.hits.map(h => `${esc(h.card)} over ${esc(h.target)}: ${h.px2} px²`).concat(p.off.map(o => 'OFFSCREEN ' + esc(o))).join('<br>') || 'clear'}</small></td>` : '<td></td>' }
  const rows = [...bad, ...results.filter(m => !bad.includes(m))].map(m => `<tr><th>#${m.n}<br>${esc(m.text)}</th>${CONFIGS.map(([nm, , w]) => cell(m, `${nm}-${w}`)).join('')}</tr>`).join('\n')
  writeFileSync(join(OUT, 'index.html'), `<!doctype html><meta charset=utf-8><title>FEAT-403 s8 card shots</title><body style="background:#111;color:#ddd;font:12px monospace"><h1>${results.length} moments, ${bad.length} with an overlap or off-screen card</h1><table>${rows}</table>`)
  console.log(`CARD-SHOTS: ${results.length} moments, ${bad.length} overlapping -> ${OUT}/index.html`)
  if (code === 0 && bad.length && argv.includes('--strict')) process.exitCode = 1
})

process.argv.push('--playtest', ...(argv.some(a => a.startsWith('--minutes=')) ? [] : ['--minutes=40']), `--out=${join(OUT, 'playtest')}`)
await import('./autoplay.mjs')
