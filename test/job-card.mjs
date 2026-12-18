// test/job-card.mjs — QUAL-38 step 2 gate: the job / result card HTML builders (src/job-card.js) for a fixed card.
//
// Pure strings, no DOM. Pins: the offer card's rows keep their order and escaping, the modifier box, the family band,
// the abandoned card's row order (word, time, cargo, bought, pay), the expired card and the line rows.
// NOT covered: _payRows (Base pay, Tip, deeds, Bonus) — it reads main.js's run economy, so it stayed there.
import { _esc, _expand, _jobBand, _jobCardHtml, _lineRows, _expiredCard, _abandonedCard, _upgradeRows } from '../src/job-card.js'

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

const lr = _lineRows({ line: { delivered: true, done: 2, of: 4, supply: 'a crate' }, loaded: 6, aboard: 5, targets: 4, smashed: 3 })
check(inOrder(lr, ['Firewood delivered', '5 / 6', 'Smashed', '3 / 4', 'Requisition 2 / 4', 'a crate']), 'line rows: load, smashed, requisition, supply in order')
check(_lineRows({ line: { delivered: false, need: 4 } }).includes('not counted'), 'line rows: an undelivered line says not counted')

check(_upgradeRows((a, b, c) => `[${a}|${b}|${c}]`) === '[truck|stock|true]', 'upgrade rows: an unmodified run reads "truck stock"')

if (fails.length) { console.error(`\n${fails.length} FAILED`); process.exit(1) }
console.log('\njob-card: all checks passed')
