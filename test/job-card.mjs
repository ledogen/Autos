// test/job-card.mjs — QUAL-38 step 2 gate: the job / result card HTML builders (src/job-card.js) for a fixed card.
//
// Pure strings, no DOM. Pins: the offer card's rows keep their order and escaping, the modifier box, the family band,
// the abandoned card's row order (word, time, cargo, bought, pay), the expired card and the line rows.
// NOT covered: _payRows (Base pay, Tip, deeds, Bonus) — it reads main.js's run economy, so it stayed there.
import { _esc, _expand, _jobBand, _jobCardHtml, _lineRows, _expiredCard, _abandonedCard, _upgradeRows, _totalLine } from '../src/job-card.js'
import { EconomySystem } from '../src/economy.js'
import { readFileSync } from 'node:fs'

const fails = []
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails.push(msg) }
const inOrder = (html, parts) => { let at = -1; for (const p of parts) { const i = html.indexOf(p, at + 1); if (i < 0) return false; at = i } return true }

check(_esc('a<b&c') === 'a&lt;b&amp;c', '_esc escapes < and &')
check(_expand('x', null) === 'x' && _expand('x', 'why').includes('data-expand') && _expand('x', 'why').includes('why'), '_expand wraps only an item with a detail')

const card = {
  flavor: 'Mind <the> bridge', sentence: [{ t: 'Haul ', b: false }, { t: 'firewood', b: true }],
  rows: [{ label: 'Base pay', value: '$12.00', lead: true }, { label: 'Par', value: '4:00', detail: 'the clock' }, { label: 'Bonus', value: 'item' }],
  traits: ['fragile:the load breaks'],
}
const html = _jobCardHtml(card, '<i id="notes"></i>')
check(inOrder(html, ['jc-flavor', 'jc-sentence', 'jc-table', 'Base pay', 'Par', 'Bonus', 'id="notes"', 'jc-mod']), 'job card: flavor, sentence, table rows in order, notes, modifier')
check(html.includes('Mind &lt;the&gt; bridge') && html.includes('<b>firewood</b>') && html.includes('jc-lead'), 'job card: escaped flavor, bold sentence run, lead row')
check(html.includes('FRAGILE') && html.includes('the load breaks'), 'job card: modifier name upper-cased, detail kept')

const band = _jobBand('papers', 'PR')
check(band.includes('JOB OFFER') && band.includes('PAPER ROUTE') && band.includes('mp-diamond') && band.includes('>PR<'), 'band: papers family shows PAPER ROUTE and the diamond badge')

const ab = _abandonedCard({ elapsed: 75, payout: 0, cargo: { kind: 'haul', aboard: 3, loaded: 5, bought: 2 } }, '<br>EXTRA')
check(inOrder(ab, ['Abandoned', 'EXTRA', 'Firewood remaining', '3 / 5', 'Stock bought', 'Pay']) && ab.includes('$0.00'), 'abandoned card: word, extra, cargo, stock bought, $0 pay in order')
check(_abandonedCard({ elapsed: 5, payout: 4.5, cargo: null }).includes('Paid per target'), 'abandoned card: demolition shares are kept')

const ex = _expiredCard(8, { smashed: 2, of: 5 }, 3)
check(ex.includes('Expired') && ex.includes('no tip') && ex.includes('2 / 5') && ex.includes('$3.00') && _expiredCard(8).includes('no pay'), 'expired card: tip dropped with a site, pay dropped without')
check(_expiredCard(8, null, 0, 1).includes('1 h to unstrap') && !_expiredCard(8).includes('unstrap'), 'BUG-335: the expired card names the clean-up hour the clock spent')

{ const html = _jobCardHtml({ sentence: [], rows: [{ label: 'Bundle', value: 'costs $0.17 · sells for $0.34 – $0.69' }, { label: 'Deed', value: '1 if 18+ bundles delivered · 1/2 at 14+' }] })
  check(html.includes('$0.34\u00a0–\u2060\u00a0$0.69') && html.includes('1/2\u00a0at\u00a014+'), 'a row breaks between its facts, never inside a range') }

const lr = _lineRows({ line: { delivered: true, done: 2, of: 4, supply: 'a crate' }, loaded: 6, aboard: 5, targets: 4, smashed: 3 })
check(inOrder(lr, ['Firewood delivered', '5 / 6', 'Smashed', '3 / 4', 'Requisition 2 / 4', 'a crate']), 'line rows: load, smashed, requisition, supply in order')
check(_lineRows({ line: { delivered: false, need: 4 } }).includes('not counted'), 'line rows: an undelivered line says not counted')

check(_upgradeRows((a, b, c) => `[${a}|${b}|${c}]`) === '[truck|stock|true]', 'upgrade rows: an unmodified run reads "truck stock"')

// The card never lies: Total is the wallet's own change at settle, and the lines over it sum to it, to the cent.
{
  const eco = new EconomySystem({ getDay: () => 1 }); eco.start()
  const c = (x) => Math.round(x * 100), terms = eco.terms()
  const jobs = { courier: {}, 'fragile, docked': { fragile: { tier: 'sturdy' }, distance: 0 }, 'fragile, cared for': { fragile: { tier: 'sturdy' }, distance: 0, h: 0.99 }, haul: { payMult: 0.7 }, freight: { cargoKg: 300, tipMult: 0.5 } }
  for (const [name, job] of Object.entries(jobs)) for (const ratio of [0.5, 0.68, 0.9, 3]) {
    const before = eco.money(), s = eco.settle({ par: 187.3, ratio, letter: 'A', health: job.fragile ? job.h ?? 0.87 : undefined }, { terms, ...job })
    const shown = c(+_totalLine(s.payout).match(/\$([\d.]+)</)[1])
    check(shown === c(eco.money() - before) && shown === c(s.base) + c(s.tip) + c(s.care ?? 0) - c(s.dock ?? 0) && (!job.fragile || (job.h ? s.care : s.dock) > 0), `total line: ${name} at ${ratio} par reads the wallet's change, $${s.payout}`)
  }
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  check((main.match(/_payRows\(\{ base: r\.base, tip: r\.tip, total: r\.payout,/g) ?? []).length === 2 && main.includes('_totalLine(total + (spot ?? 0))'), 'both result cards hand the total line settle\'s payout')
}

// FEAT-424 (DEC-851): the ACCEPTED stamp is a child of the job card and drawn only with a job on it, the map closed; no fallback spot.
{ const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), panel = page.slice(page.indexOf('<div id="jb-panel">'), page.indexOf('<div id="job-stack">'))
  check(panel.includes('id="accept-stamp"') && page.split('id="accept-stamp"').length === 2 && page.includes('#accept-stamp { display: none; position: absolute;')
    && page.includes('\n    body:not(.map-open) #job-block.has-job #accept-stamp.on { display: block;'), 'the ACCEPTED stamp is on the job card and never on screen without it') }

if (fails.length) { console.error(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\njob-card: all checks passed')
