// test/hints.mjs — FEAT-395: the first-time hint rules (src/hints.js): shown once, queued one at a time, retired by use,
// a dismissed-unused hint returns once RETURN_RUNS runs later and then never, off means off, a taught hint starts seen.
const mem = {}
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v) } }
const el = { cls: new Set(), innerHTML: '', classList: { add (c) { el.cls.add(c) }, remove (c) { el.cls.delete(c) } } }
globalThis.setTimeout = () => 0   // the show / gap timers never fire: the first hint stays "up", the rest wait their turn
const { initHints, hintsNewRun, hintFire, hintUse, hintsSeen } = await import('../src/hints.js')
let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; console.error('FAIL', msg) } }
let on = true
initHints(el, () => on)

hintFire('offers'); check(el.cls.has('on') && el.innerHTML.includes('flip between'), 'the first hint did not show')
hintFire('camp'); check(!el.innerHTML.includes('cook'), 'a second hint stacked on the first')
check(hintsSeen().length === 2, `the queued hint counts as seen: ${hintsSeen().length}`)
hintFire('offers'); hintFire('offers')
check(JSON.parse(mem['autos-hints/1']).h.offers.n === 1, 'a hint fired again while it was up showed twice')
hintsNewRun(); hintsNewRun()
hintFire('offers'); check(JSON.parse(mem['autos-hints/1']).h.offers.n === 1, 'it came back before its 3 runs')
hintsNewRun()
hintFire('offers'); check(JSON.parse(mem['autos-hints/1']).h.offers.n === 2, 'an unused hint did not return after 3 runs')
for (let i = 0; i < 9; i++) hintsNewRun()
hintFire('offers'); check(JSON.parse(mem['autos-hints/1']).h.offers.n === 2, 'it came back a third time')
hintUse('camp'); hintsNewRun(); hintsNewRun(); hintsNewRun(); hintFire('camp')
check(JSON.parse(mem['autos-hints/1']).h.camp.used === true && JSON.parse(mem['autos-hints/1']).h.camp.n === 1, 'a used hint returned')
on = false; hintFire('quick'); check(!JSON.parse(mem['autos-hints/1']).h.quick, 'a hint fired with hints off')
if (fails) process.exit(1)
console.log('hints: ok')
