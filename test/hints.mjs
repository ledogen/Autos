// test/hints.mjs — FEAT-395: the first-time hint rules (src/hints.js): shown once, queued one at a time, retired by use,
// a dismissed-unused hint returns once RETURN_RUNS runs later and then never, off means off, a taught hint starts seen.
const mem = {}
globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v) } }
const el = { cls: new Set(), dataset: {}, innerHTML: '', style: {}, offsetWidth: 200, getBoundingClientRect: () => ({ width: 200, height: 40 }), classList: { add (c) { el.cls.add(c) }, remove (c) { el.cls.delete(c) } } }
const timers = []; globalThis.setTimeout = (f) => timers.push(f)   // the show / gap timers never fire: the first hint stays "up", the rest wait their turn
const { initHints, hintsNewRun, hintFire, hintUse, hintsSeen, hintLoadingHtml } = await import('../src/hints.js')
globalThis.document = { getElementById: () => null, querySelector: () => ({ getBoundingClientRect: () => ({ left: 100, right: 300, top: 60, bottom: 80, width: 200 }) }) }
globalThis.innerWidth = 1000; globalThis.innerHeight = 700
let fails = 0
const check = (ok, msg) => { if (!ok) { fails++; console.error('FAIL', msg) } }
for (let i = 0; i < 4; i++) check(hintLoadingHtml(false).includes('to change the camera view'), "a new player's first loading screen, whose stages each ask, is not the camera line")
let on = true
initHints(el, () => on)
{ const a = { cls: new Set(), dataset: {}, innerHTML: '', offsetWidth: 200, offsetHeight: 40, getBoundingClientRect: () => ({ width: 200, height: 40 }), style: {}, classList: { add () {}, remove () {} } }
  initHints(a, () => true); hintFire('due')
  check(a.style.left === '100px' && a.style.top === '12px' && a.innerHTML.includes('Due in is the deadline'), `the anchored hint sat at ${a.style.left},${a.style.top}`)
  while (timers.length) timers.shift()()   // drain: the anchored hint's show + gap timers
  initHints(el, () => on) }

{ const main = (await import('node:fs')).readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  check(main.includes("if (!store && !_tutDrive() && inventorySystem.list().some(r => r.flat)) hintFire('spareFlat')") && main.includes("l.m === 'patchOwned')) hintUse('spareFlat')"),
    'FEAT-400: a flat spare at the auto shop in free play brings its hint, and patching it retires it') }
{ const css = (await import('node:fs')).readFileSync(new URL('../index.html', import.meta.url), 'utf8'), { HINTS } = await import('../data/hints.js')
  check(HINTS.filter(h => /\{C\}/.test(h.kb)).every(h => h.on) && css.includes('body.map-open #hint-toast[data-on=road], body:not(.map-open) #hint-toast[data-on=map] { visibility: hidden; }'),
    'C has two jobs: a hint that names it says where it holds and hides elsewhere') }
hintFire('offers'); check(el.cls.has('on') && el.innerHTML.includes('to flip between the offers') && el.innerHTML.includes('h-pad'), 'the first hint did not show')
hintFire('camp'); check(!el.innerHTML.includes('cook'), 'a second hint stacked on the first')
check(hintsSeen().length === 3, `(due, offers, camp) the queued hint counts as seen: ${hintsSeen().length}`)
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
// FEAT-400: a hint with no anchor stands over the objective, and over a card that is up in that corner
{ const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top }), b = { 'job-block': box(10, 620, 230, 690) }
  const was = globalThis.document, node = (id) => b[id] && { contains: (x) => x === id, getBoundingClientRect: () => b[id] }
  globalThis.document = { getElementById: node, querySelector: (s) => node(s.slice(1)), querySelectorAll: () => [] }
  while (timers.length) timers.shift()()   // the bottom-left hint that is up leaves
  hintFire('camera'); check(el.style.left === '10px' && el.style.top === '572px', `an unanchored hint sat at ${el.style.left},${el.style.top}, not over the job block`)
  b['dialogue-panel'] = box(200, 540, 800, 690); while (timers.length) timers.shift()()
  hintFire('mapPan'); check(el.style.left === '10px' && el.style.top === '492px', `with a card up it sat at ${el.style.left},${el.style.top}, not over the card`)
  while (timers.length) timers.shift()()
  globalThis.document = was }
on = false; hintFire('quick'); check(!JSON.parse(mem['autos-hints/1']).h.quick, 'a hint fired with hints off')
// FEAT-403 slice 1 (DEC-746): the loading screen shows a hint line; the developer note is gone
{ const { readFileSync } = await import('node:fs')
  check(!readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').includes('LOAD_HINT_STORY'), 'the developer loading note is back in main.js')
  for (const pad of [false, true]) { let prev = ''; for (let i = 0; i < 20; i++) { const h = hintLoadingHtml(pad); check(h && !h.includes('this meter') && !/to aim/.test(h) && h !== prev, `loading hint (pad=${pad}) empty, anchored, the paper throw or repeated: ${h}`); prev = h } } }
if (fails) process.exit(1)
console.log('hints: ok')
