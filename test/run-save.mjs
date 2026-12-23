// GATE (FEAT-42): the run save — one rolling slot, and the mission board's replayable history.
//
// Pure node, a Map-backed storage. What is pinned:
//   1. ONE SLOT, ALWAYS NOW — put → load hands the data back; a second put overwrites it (there is
//      never an older record beside it); loading leaves it (a crash during a resume's own load must
//      not lose the run); clear deletes it.
//   2. FAILURE IS "NO SAVE" — corrupt JSON, another version, a missing payload, and a storage that
//      throws all come back null, and a corrupt record is gone afterwards (the run is lost, which is
//      the correct direction — never a half-restored run).
//   3. THE BOARD REPLAYS EXACTLY — a board driven through takes, completions and a cancel at scattered
//      hours, logged by logBoard, then JSON round-tripped and replayed onto a fresh board, lands on the
//      identical board at every later hour. A call that did not take (an offer no longer live) is not
//      logged, so a replay never re-tries it.
import * as save from '../src/save.js'
import { putTruck, loadTruck, loadTrucks, truckName, putRun, loadRun, hasRun, clearRun, logBoard, RUN_SAVE_VERSION } from '../src/save.js'
import { OfferBoard } from '../src/offer-board.js'
import { PaperRouteSystem } from '../src/paper-route.js'

let fails = 0
const check = (label, ok, detail = '') => {
  console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok ? '' : '  ' + detail}`)
  if (!ok) fails++
}
const memory = () => {
  const m = new Map()
  return { m, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }
}

// ── FEAT-205: the winning truck — its own slot, survives the run's end, one truck, bad records drop ──
{
  const st = memory()
  const truck = { parts: { fitted: { tireFront: 'tireStock' }, condition: { engine: 0.4 }, flat: [false, true, false, false] }, gearbox: 'manual' }
  check('no truck yet is null', loadTruck(0, st) === null && loadTrucks(st).length === 0)
  check('putTruck stores', putTruck(truck, st))
  check('truck round-trips', JSON.stringify(loadTruck(0, st)) === JSON.stringify(truck))
  putRun({ x: 1 }, st); clearRun(st)
  check('the run save ending leaves the truck', loadTruck(0, st) !== null)
  putTruck({ ...truck, gearbox: 'auto' }, st)   // DEC-575: each win is kept, in win order
  check('the next win is truck 2, truck 1 stays', loadTrucks(st).length === 2 && loadTruck(0, st).gearbox === 'manual' && loadTruck(1, st).gearbox === 'auto')
  check('named by win order', truckName(0) === 'Winning truck 1' && truckName(3) === 'Winning truck 4')
  { // migration: the pre-DEC-575 single slot becomes truck 1, ahead of newer wins, and is retired
    const m = memory()
    m.m.set('autos-truck/1', JSON.stringify({ v: RUN_SAVE_VERSION, truck }))
    check('old single truck reads as truck 1', loadTrucks(m).length === 1 && loadTruck(0, m).gearbox === 'manual' && !m.m.has('autos-truck/1'))
    putTruck({ ...truck, gearbox: 'auto' }, m)
    check('a win after migration is truck 2', loadTrucks(m).length === 2 && loadTruck(1, m).gearbox === 'auto')
  }
  // The row needs its button: FEAT-205 shipped the option table without one, so the row never drew (owner, 2026-11-28).
  const { readFileSync } = await import('node:fs')
  check('index.html has the winning-truck row button', readFileSync(new URL('../index.html', import.meta.url), 'utf8').includes('class="mm-sel" data-key="truck"'))
  st.m.set('autos-trucks/1', '{junk'); check('corrupt list reads as none', loadTrucks(st).length === 0)
}

// ── 1. one slot, always now ──────────────────────────────────────────────────────────────────────
{
  const st = memory()
  const run = { seed: '6', day: { day: 3, hour: 14.25 }, economy: { money: 41.5, halfPoints: 3 } }
  check('nothing saved → no run', !hasRun(st) && loadRun(st) === null)
  check('putRun reports success', putRun(run, st) === true)
  const back = loadRun(st)
  check('loadRun returns the data', JSON.stringify(back) === JSON.stringify(run), JSON.stringify(back))
  check('…and leaves it (a crash mid-resume keeps the run)', hasRun(st) && JSON.stringify(loadRun(st)) === JSON.stringify(run))
  const later = { ...run, day: { day: 3, hour: 14.27 } }
  putRun(later, st)
  check('a second write overwrites: one record, the newest', st.m.size === 1 && loadRun(st).day.hour === 14.27)
  clearRun(st)
  check('clearRun discards it', !hasRun(st) && loadRun(st) === null)
  // FEAT-176: a save from before front and rear springs became one part loads with the part it is now — as a value
  // (fitted, inventory) and as a key — and a socket name that merely starts the same is left alone.
  putRun({ parts: { fitted: { springsRear: 'springsRearHD', dampersFront: 'dampersFrontOEM' } }, inventory: { entries: [{ id: 'springsFrontSport' }] }, n: { dampersRearHD: 1 } }, st)
  const old = loadRun(st)
  check('a save with retired part ids loads them renamed', old.parts.fitted.springsRear === 'springsHD' && old.parts.fitted.dampersFront === 'dampersOEM'
    && old.inventory.entries[0].id === 'springsSport' && old.n.dampersHD === 1, JSON.stringify(old))
  clearRun(st)
  check('save.js exports no second slot or history', !Object.keys(save).some(k => /slot|history|list|backup/i.test(k)))
}

// ── 2. every failure is "no save" ────────────────────────────────────────────────────────────────
{
  const st = memory()
  const key = () => [...st.m.keys()][0]
  putRun({ a: 1 }, st)
  const k = key()
  for (const [label, raw] of [['corrupt JSON', '{"v":1,"data":'], ['another version', JSON.stringify({ v: RUN_SAVE_VERSION + 1, data: { a: 1 } })],
                              ['no payload', JSON.stringify({ v: RUN_SAVE_VERSION })], ['not an object', '42']]) {
    st.m.set(k, raw)
    check(`${label} → null, and the slot is emptied`, loadRun(st) === null && !hasRun(st))
  }
  const boom = { getItem () { throw new Error('blocked') }, setItem () { throw new Error('blocked') }, removeItem () { throw new Error('blocked') } }
  check('throwing storage: put false, take null, has false, clear quiet',
        putRun({ a: 1 }, boom) === false && loadRun(boom) === null && hasRun(boom) === false && (clearRun(boom), true))
}

// Site data blocked: merely reading globalThis.localStorage throws (Chrome's SecurityError). The defaults must survive it.
{
  const { loadSettings, saveSettings, SETTINGS_DEFAULTS } = await import('../src/settings.js')
  const { localStore } = await import('../src/leaderboard.js')
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get () { throw new Error('Access is denied for this document.') } })
  let threw = null
  try {
    save.claimRun(); clearRun(); loadTrucks(); saveSettings({}); localStore().save('k', [])
    check('site data blocked: no save, default settings, nothing throws', !hasRun() && loadRun() === null && !putRun({ a: 1 }) && !putTruck({ parts: { fitted: {} } })
      && localStore().load('k') === null && loadSettings().hints === SETTINGS_DEFAULTS.hints)
  } catch (e) { threw = e }
  // the run log's own store (IndexedDB) is made as its module loads, so main.js dies with it: the same throwing getter
  const wasDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get () { throw new Error('Access is denied for this document.') } })
  const logUp = await import('../src/run-log.js?blocked').then(() => true, () => false)
  if (wasDb) Object.defineProperty(globalThis, 'indexedDB', wasDb); else delete globalThis.indexedDB
  check('…and the run log loads with indexedDB blocked', logUp)
  if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage
  check('…a throwing localStorage getter never escapes', threw === null, String(threw))
}

// Two tabs, one slot: the one that last started or continued the run writes it; the other neither writes nor deletes it.
{
  const st = memory(), a = await import('../src/save.js?tabA'), b = await import('../src/save.js?tabB')
  a.claimRun(st); a.putRun({ from: 'a' }, st)
  b.claimRun(st)
  check('two tabs: the older one stops writing', a.runTaken(st) && a.putRun({ from: 'a2' }, st) === false && loadRun(st).from === 'a')
  check('two tabs: the newer one writes', !b.runTaken(st) && b.putRun({ from: 'b' }, st) && loadRun(st).from === 'b')
  a.clearRun(st); check('two tabs: a run ending in the older one leaves the newer one its save', hasRun(st))
  b.clearRun(st); a.putRun({ from: 'a3' }, st); check('two tabs: a run ended in the newer one is not written back', !hasRun(st))
  a.claimRun(st); check('…and a new game there takes the slot', a.putRun({ from: 'a4' }, st) && b.runTaken(st))
}

// The writer's own guards, and a save this build cannot restore (main.js; the browser half is not in this gate).
{
  const { readFileSync } = await import('node:fs')
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  check('no autosave while a seat is in flight (a tow paid for, the truck not moved yet)', /function _autosave \(\) \{[\s\S]{0,600}_seatsPending > 0/.test(main))
  check('a resume that throws goes back to the menu, never a hung loading screen', /try \{ _restoreRun\(_pendingResume\) \} catch \(e\) \{[\s\S]{0,400}setTimeout\(_backToMenu\)/.test(main))
}

// ── 3. the board replays exactly ─────────────────────────────────────────────────────────────────
const POIS = [
  { id: 'poi:1|2', type: 'momsHouse', modelKey: 'trailerHomeA' }, { id: 'poi:3|4', type: 'larrysHouse', modelKey: 'trailerHomeA' },
  { id: 'poi:5|6', type: 'gasStation' }, { id: 'poi:9|10', type: 'autoShop' }, { id: 'poi:13|14', type: 'foodVendor' },
  { id: 'poi:15|16', type: 'generalStore' }, { id: 'poi:19|20', type: 'residence', modelKey: 'trailerHomeA' },
  { id: 'poi:21|22', type: 'residence', modelKey: 'winnebago' }, { id: 'poi:23|24', type: 'strandedMotorist', modelKey: 'brokenCar' },
  { id: 'poi:29|30', type: 'firewoodYard' }, { id: 'poi:31|32', type: 'workSite' }, { id: 'poi:35|36', type: 'farm' },
]
const T0 = 6
const errorsOf = (fn) => {   // console.error lines fn() printed
  const errs = [], e0 = console.error
  console.error = (...a) => errs.push(a.join(' '))
  try { fn() } finally { console.error = e0 }
  return errs
}
const state = (b) => b._slots.map(s => `${s.slot}:${s.poiId}:${s.offer?.id}@${s.offer?.expiresH?.toFixed(9)}:${s.offer?.dueH}:${s.state}:${s.until}`).join('|')
for (const seed of [6, 1536014377, 42]) {
  const live = new OfferBoard({ seed, pois: POIS, nowH: T0 })
  const log = logBoard(live, T0)
  // A run: take the first live offer at a POI, finish or cancel it a little later, move on.
  let h = T0, n = 0
  for (let i = 0; i < 12; i++) {
    h += 0.7 + (i % 4) * 1.9
    const poi = POIS[(i * 5) % POIS.length].id
    const o = live.offers(poi, h)[0]
    if (!o) continue
    if (!live.take(o.id, h, 300 + 60 * i)) continue
    n++
    h += 0.4 + (i % 3)
    if (i % 4 === 3) live.abandon(o.id, h); else live.complete(o.id, h)
  }
  live.take('poi:5|6#nope#0', h, 300)   // not live → not logged
  const saved = JSON.parse(JSON.stringify(log))
  check(`seed ${seed}: the log holds every call that took (${n} jobs)`, saved.events.length === 2 * n, `${saved.events.length} vs ${2 * n}`)
  const back = new OfferBoard({ seed, pois: POIS, nowH: saved.t0H })
  let log2
  check(`seed ${seed}: a faithful replay reports no dropped events`, !errorsOf(() => { log2 = logBoard(back, saved.t0H, saved.events) }).length)
  // BUG-152: a roster re-sited between sessions (every POI id new) leaves no event able to take — say so loudly.
  const moved = POIS.map(p => ({ ...p, id: p.id + '@moved' }))
  const errs = errorsOf(() => logBoard(new OfferBoard({ seed, pois: moved, nowH: saved.t0H }), saved.t0H, saved.events))
  check(`seed ${seed}: a replay onto a re-sited roster reports every event dropped`,
        errs.some(e => e.includes(`dropped ${saved.events.length} of ${saved.events.length} events`)), JSON.stringify(errs))
  let same = true
  for (const at of [h, h + 0.5]) { live.advance(at); back.advance(at); same &&= state(live) === state(back) }
  check(`seed ${seed}: the replayed board equals the live one, now and half an hour on`, same)
  const bare = new OfferBoard({ seed, pois: POIS, nowH: saved.t0H })
  bare.advance(h + 0.5); back.advance(h + 0.5)
  check(`seed ${seed}: non-vacuous — the same board WITHOUT the history differs`, state(bare) !== state(back))
  for (const at of [h + 13, h + 49]) { live.advance(at); back.advance(at); same &&= state(live) === state(back) }
  check(`seed ${seed}: …and still equal a day and two later`, same)
  check(`seed ${seed}: the replay re-logs the same history`, JSON.stringify(log2.events) === JSON.stringify(saved.events))
}

// BUG-305: the board's clock never moves back, so a call stamped earlier than a query already advanced it (a rewound day
// clock) lands on a later board than a replay, which only advances at events, would have. The log carries that clock.
{
  const types = ['gasStation', 'autoShop', 'generalStore', 'workSite', 'residence', 'farm', 'doctor', 'foodVendor']
  const pois = types.flatMap((type, i) => [0, 1].map(k => ({ id: `poi:${i}|${k}`, type, modelKey: 'trailerHomeA' })))
  for (const seed of [1, 2, 3]) {
    const live = new OfferBoard({ seed, pois, nowH: T0 }), log = logBoard(live, T0)
    let h = T0, took = 0
    for (let i = 0; i < 120; i++) {
      h += 0.5 + (i % 5)
      live.offers(pois[0].id, h + 7)   // a query runs the board's clock ahead of the stamp below
      const o = live.offers(pois[(i * 3) % pois.length].id, h)[0]
      if (o && live.take(o.id, h, 300)) { took++; if (i % 3) live.abandon(o.id, h + 1); else live.complete(o.id, h + 1) }
    }
    const saved = JSON.parse(JSON.stringify(log))
    const errs = errorsOf(() => logBoard(new OfferBoard({ seed, pois, nowH: T0 }), T0, saved.events))
    check(`rewound clock, seed ${seed}: ${took} jobs replay with nothing dropped`, took > 10 && !errs.length, JSON.stringify(errs))
  }
}

// A requisition line in hand (FEAT-103) re-plans as the same line: its spec is fixed, not rolled.
{
  const b = new OfferBoard({ seed: 6, pois: [...POIS, { id: 'poi:camp', type: 'expeditionCamp' }], nowH: T0 })
  b.openLines(T0)
  const o = b.offers('poi:camp', T0).find(o => b.spec(o).line), was = JSON.stringify(b.spec(o))
  b.replan(o, { n: 0, exclude: [], placeName: null }, () => ({ par: 300 }))
  check('a requisition line resumes as the same line', !!b.spec(o).line && JSON.stringify(b.spec(o)) === was, JSON.stringify(b.spec(o)))
}

// Larry's last paper in the air at the save: it is back in the truck, or nothing would ever end the round.
{
  const p = new PaperRouteSystem({ getRoad: () => null, getPois: () => null, getCar: () => null })
  Object.assign(p, { state: 'running', offer: { id: 'l#0' }, giver: { id: 'l' }, route: { par: 300, customers: [] },
    run: { n: 4, stock: 1, inFlight: 0, hits: new Map([['c1', 1]]), trace: [], traceTick: 0 } })
  p.takePaper()
  const run = JSON.parse(JSON.stringify(p.snapshot())).run
  check('a paper in the air is saved as stock', p.run.stock === 0 && run.stock === 1 && !('inFlight' in run), JSON.stringify(run))
}

// ── FEAT-326: the final mission's attempt rides the save, at the last slide boundary ─────────────────
{
  const { saveAttempt, resumeAttempt, reachSite, clearPassed, seatShort, failRun, heapLenM, RESUME } = await import('../src/boss-slide.js')
  const poly = Array.from({ length: 1001 }, (_, i) => ({ x: 0, y: 0, z: -4 * i })), polyCum = poly.map(p => -p.z)   // 4 km due north
  const world = () => ({ taken: false, done: false, deadlineH: null, end: poly.at(-1), route: { poly, polyCum }, sites: [600, 1400, 2200].map(at => ({ s: at, leftM: 4000 - at, built: false })) })
  const reload = (run, charges) => { const st = memory(); putRun({ boss: saveAttempt(run, charges) }, st); return loadRun(st).boss }
  const run = world()
  check('no attempt saves as null', reload(run, 0) === null)
  Object.assign(run, { taken: true, deadlineH: 93.3 })
  let s = reload(run, 18), back = world()
  check('taken, no slide reached: live again, deadline and charges kept', resumeAttempt(back, s) && back.taken && back.deadlineH === 93.3 && s.charges === 18 && !back.sites.some(q => q.built))
  reachSite(run.sites[0], 18); clearPassed(run, 0, -600)
  check('a truck in the middle of the heap has not cleared it', !run.sites[0].cleared)
  clearPassed(run, 0, -600 - heapLenM() / 2 - RESUME.pastM - 4)
  check('past it, it is cleared; the ones ahead are not', run.sites[0].cleared && !run.sites[1].cleared)
  check('between slides the charges in hand are saved', reload(run, 14).charges === 14)
  reachSite(run.sites[1], 14)
  s = reload(run, 9); back = world(); resumeAttempt(back, s)
  check('a partly broken slide comes back whole with the charges it was reached with', s.charges === 14 && !back.sites[1].built && !back.sites[1].cleared)
  check('a cleared slide stays cleared: it counts as built, so nothing rebuilds it', back.sites[0].built && back.sites[0].cleared)
  check('a second reload before that slide is reached again changes nothing', JSON.stringify(reload(back, s.charges)) === JSON.stringify(s))
  const at = seatShort(back, 3, -1400)
  check('a truck inside the slide to be rebuilt is seated on the road short of it, facing it', at && Math.abs(at.x) < 1e-6 && Math.abs(at.heading) < 1e-6
    && Math.abs(-at.z - (1400 - heapLenM() / 2 - RESUME.seatM)) < 1e-6, JSON.stringify(at))
  check('...and one on a cleared slide, or clear of any, stays where it was', !seatShort(back, 0, -600) && !seatShort(back, 0, -1370) && !seatShort(back, 0, -1000))
  check('an attempt this world cannot take is refused, the run untouched', [null, 'lost', { ...s, cleared: [true] }, { ...s, charges: null }].every(q => { const w = world(); return !resumeAttempt(w, q) && !w.taken })
    && !resumeAttempt(null, s) && !resumeAttempt({ sites: [], done: true }, s))
  check('a failed attempt forgets its cleared slides', !failRun(back).sites.some(q => q.built || q.cleared) && reload(back, 0) === null)
}

console.log(fails ? `RUN-SAVE: ${fails} FAIL` : 'ALL RUN-SAVE CHECKS PASSED')
process.exit(fails ? 1 : 0)
