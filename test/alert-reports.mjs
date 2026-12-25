// FEAT-216 / DEC-327: the machine-word rules in src/alerts.js — criticals persist, oil/filter words at 50/40/30, 10 % re-reports.
import assert from 'node:assert/strict'
import { wordAction, wearLevel, engineLevel, tireWornLevel, AlertCycle, pollWords } from '../src/alerts.js'

// oil / air filter: dirty at 50 %, again at 40 %, very dirty at 30 % and every 10 % below
assert.deepEqual([0.45, 0.4, 0.1, 0].map(tireWornLevel), [0, 1, 1, 0])   // FEAT-377
assert.deepEqual([0.6, 0.5, 0.4, 0.31, 0.3, 0.2, 0.1].map(wearLevel), [0, 1, 1, 1, 2, 2, 2])
const reports = []   // walk the condition down in 1 % steps, collect (percent, level) at each 'show'
let prev = 0, said = 1
for (let p = 100; p >= 0; p--) {
  const c = p / 100, l = wearLevel(c)
  if (wordAction(prev, l, c, said, false) === 'show') { reports.push([p, l]); said = c }
  prev = l
}
assert.deepEqual(reports, [[50, 1], [40, 1], [30, 2], [20, 2], [10, 2], [0, 2]])

// a non-critical re-reports once per further 10 %, and not on a rise
assert.equal(wordAction(1, 1, 0.8, 0.9, false), 'show')
assert.equal(wordAction(1, 1, 0.9, 0.9, false), 'none')
assert.equal(wordAction(1, 1, 0.9, 0.8, false), 'none')
assert.equal(wordAction(1, 0, 1, 0.9, false), 'close')
// a critical is never closed by a worse/same poll, and swaps text when its level changes
assert.equal(wordAction(1, 1, 0, 0, true), 'none')
assert.equal(wordAction(1, 2, 0, 0, true), 'show')
assert.equal(wordAction(2, 1, 0, 0, true), 'show')
assert.equal(wordAction(2, 0, 1, 0, true), 'close')

// two criticals held open cycle 2 s each
const a = new AlertCycle()
a.open('w9', 'flat', false); a.open('w10', 'failed', true)
assert.equal(a.tick(0.1).text, 'flat'); assert.equal(a.tick(2).text, 'failed'); assert.equal(a.tick(2).text, 'flat')
// DEC-330: engine knocking from 20 % (inclusive) and seized at 0 are criticals: nothing closes them while true
assert.deepEqual([0.21, 0.2, 0.05, 0].map(c => engineLevel(c, 0.2)), [0, 1, 1, 2])
assert.equal(wordAction(1, 1, 0.1, 0.2, true), 'none')   // knocking keeps going down: no re-open, no fade
assert.equal(wordAction(1, 2, 0, 0.1, true), 'show')   // seized replaces knocking
assert.equal(wordAction(2, 0, 1, 0, true), 'close') // repaired / new run (main.js closes every slot on entry)

// BUG-215: a shop visit swings two wheels' bent level 0/1 many times (preview fit / unfit, cart replay); held, it raises nothing.
const opened = []
const al = { open: (id) => opened.push(id), close () {} }
const st = { levels: null, said: null }, ex = new Map(), txt = Array.from({ length: 6 }, () => [null, 'bent'])
const poll = (lv, held) => pollWords(al, ex, st, lv, lv.map(() => 0.9), () => false, txt, 0, 4, held)
poll([0, 0, 0, 0, 0, 0])
for (let k = 0; k < 14; k++) { poll(k % 2 ? [0, 0, 0, 0, 0, 0] : [1, 0, 1, 0, 0, 0], true) }
assert.equal(opened.length, 0)
poll([1, 0, 1, 0, 0, 0], true); poll([0, 0, 0, 0, 0, 0], true)   // closed with the wheels back to the old level: still nothing
poll([0, 0, 0, 0, 0, 0], false); assert.equal(opened.length, 0)
poll([1, 0, 1, 0, 0, 0], false); poll([1, 0, 1, 0, 0, 0], false)  // a real bend after the visit: once per wheel
assert.deepEqual(opened, ['w0', 'w2'])

// BUG-227: free roam (a sound truck, 100 %), then New game rolls a jalopy with a wheel bent to 85 %. The reset
// on entry nulls the levels only; the first poll of the new truck must take it in, not read it against the old truck's.
{
  const opened = [], al = { open: (id) => opened.push(id), close () {} }
  const st = { levels: null, said: null }, ex = new Map(), txt = [[null, 'bent']]
  pollWords(al, ex, st, [0], [1], () => false, txt, 0, 4)   // free-roam truck, sound
  st.levels = null                                           // main.js _machineWords: the new-run reset
  pollWords(al, ex, st, [1], [0.85], () => false, txt, 0, 4)    // the jalopy's first poll: its own condition, no alert
  assert.deepEqual(opened, [])
  pollWords(al, ex, st, [1], [0.75], () => false, txt, 0, 4)    // a real 10 % more after the start still alerts
  assert.deepEqual(opened, ['w0'])
}

// BUG-342: a bent wheel is an EVENT with a size (main.js gives the slot level 1 throughout). The jalopy starts one at 71 %: losing
// a point or two says nothing, on either side of 70 %; a real bend says it once; the small hits after it say nothing.
{
  const run = (...conds) => {
    const said = [], st = { levels: null, said: null }, ex = new Map()
    for (const c of conds) pollWords({ open: () => said.push(c), close () {} }, ex, st, [1], [c], () => false, [[null, 'bent']], 0, 4)
    return said
  }
  assert.deepEqual(run(0.7138, 0.6957), [])                 // the review's run, its real numbers
  assert.deepEqual(run(0.71, 0.70, 0.69), [])
  assert.deepEqual(run(0.91, 0.90, 0.89), [])               // nor across the old 90 % line
  assert.deepEqual(run(1, 0.6, 0.59, 0.58), [0.6])          // a sound wheel bent hard: once, no repeat on the next small hits
  assert.deepEqual(run(0.71, 0.60, 0.59), [0.6])            // the worn one bent for real: once
  assert.deepEqual(run(0.95, 0.91, 0.87, 0.85), [0.85])     // small hits add up: every further 10 % (DEC-327)
  assert.deepEqual(run(0.6, 0.9, 0.85, 0.8), [0.8])         // repaired: counted from the repair
}
// FEAT-400: a part bought already under its line says nothing when the shop closes, then speaks 10 points lower. A flat still does.
{
  const said = [], al = { open: (id, t) => said.push(t), close () {} }, st = { levels: null, said: null }, ex = new Map(), txt = [[null, 'worn', 'badly worn'], [null, 'flat']]
  const poll = (c, flat, held = false) => pollWords(al, ex, st, [wearLevel(c), flat], [c, 1], (i, l) => i === 1 && l > 0, txt, 0, 4, held)
  poll(0.63, 0); poll(0.45, 0, true); poll(0.45, 0); poll(0.40, 0)
  assert.deepEqual(said, [])                                // the review's springs: 63 % off, 45 % on
  poll(0.35, 0); assert.deepEqual(said, ['worn'])           // 10 points lost since: once
  poll(0.35, 1, true); poll(0.35, 1); assert.equal(said.at(-1), 'flat')
}
console.log('alert-reports: ok')
