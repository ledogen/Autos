// test/tut-gate.mjs — FEAT-288 P2: the tutorial gate's pure logic and its data (src/tut-gate.js, data/dialogue.js).
//
// 1. Every lesson card (`until`) is a step: it carries `allow`; every allow / hi entry is a locked BINDINGS action or a
//    selector whose #ids and data-ids exist (index.html / src, data/items.js).
// 2. The base lock refuses exactly LOCKED — never driving, the brake, the key, lights, the map, pause, back, the reset.
// 3. Elements: a step with `allow` locks the in-game cards' other elements; back always works; pause / settings never lock.
// 3b. P3a's lessons (FEAT-288 P3a; FEAT-403 DEC-781: the spare from the condition screen): the flat → diagnostics → spare → tow path, break camp under Katie's talk,
//     eating only the lesson's item, the sleep card's slider, and between cards (BETWEEN) the inventory / damage screen
//     locked while the shop, the camp card, the job card and the tow stay free.
// 3c. P3b's lessons (FEAT-288 P3b, DEC-835): Larry's map beat (the map, Shopping, a waypoint for practice, the map shut) and the shop beat (the peanuts only, check out only, leave only); every until is a main.js _UNTIL action.
// 4. Release (BUG-183) and the quest mark (P5): no step → everything allowed, and main.js hands the gate null outside the tutorial and after a
//    run's end (the browser half — nothing marked after a skip — is test/cdp-smoke.mjs's opening step).
// 5. P8's speaker slide (src/dialogue.js cardSlide, DEC-426 Q2): over every played script as framed, the same speaker cycles
//    in place, a change of speaker slides the old card out to the right and the new one in from the left (FEAT-305: one
//    way, every change), the first card enters from the left and the last leaves to the right. (The browser
//    half — the slide on screen, a press mid-slide, reduced motion — is test/cdp-smoke.mjs's opening step.)
// 6. FEAT-403 (DEC-775): the first drive — Mom's call as live cards, no card before the first control.

import { readFileSync, readdirSync } from 'node:fs'
import { BINDINGS, PAD_PARAMS, PAD_LAYOUTS, cardButton } from '../src/gamepad.js'
import { LOCKED, ICON_ACT, ZONES, BETWEEN, isSelector, allows, allowsEl, stepFor, betweenFor, storeShut } from '../src/tut-gate.js'
import * as DLG from '../data/dialogue.js'
import { ITEMS } from '../data/items.js'
import { DialogueSystem, cardSlide, soundCue } from '../src/dialogue.js'

let fails = 0
const ok = (c, msg) => { if (!c) { fails++; console.log('  FAIL ' + msg) } }

// ── 1. data ──
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const src = readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js'))
  .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n')
const idExists = (id) => html.includes(`id="${id}"`) || new RegExp(`id\\s*[=:]\\s*['"\`]${id}['"\`]|id="${id}"|getElementById\\(['"]${id}['"]\\)`).test(src)
const svcSrc = readFileSync(new URL('../src/service-screen.js', import.meta.url), 'utf8')
const actions = new Set(BINDINGS.map(b => b.action))
const cards = [...Object.entries(DLG.TUT).flatMap(([k, cs]) => cs.map((c, i) => [`${k}[${i}]`, c])),
  ...['MOM_CALL', 'FIRING', 'LARRY_CALL', 'PAYCHECK', 'SKIP_HOME', 'LARRY_PACK'].flatMap(k => (DLG[k] ?? []).map((c, i) => [`${k}[${i}]`, c]))]
let steps = 0
for (const [name, c] of cards) {
  if (!c.until && !c.allow && !c.hi) continue
  steps++
  ok(!c.until || Array.isArray(c.allow), `${name}: a lesson card (until '${c.until}') carries allow`)
  for (const q of [...(c.allow ?? []), ...(c.hi ?? [])]) {
    if (!isSelector(q)) { ok(LOCKED.includes(q), `${name}: '${q}' is a locked action`); continue }
    for (const [, id] of q.matchAll(/#([\w-]+)/g)) ok(idExists(id), `${name}: #${id} exists (index.html or src/)`)
    // an inventory slot's data-id is an item; a service-screen tree row's is a node of its tree (FEAT-305)
    for (const [, sv, id] of q.matchAll(/(\.sv-line[^\s]*)?\[data-id="(\w+)"\]/g)) ok(sv ? svcSrc.includes(`'${id}'`) : !!ITEMS[id], `${name}: data-id ${id} is ${sv ? 'a service-screen node' : 'an item'}`)
  }
  for (const q of c.hi ?? []) ok(isSelector(q), `${name}: hi '${q}' is a selector`)
  if (c.quest) ok(!!ITEMS[c.quest], `${name}: quest '${c.quest}' is an item`)
}
ok(steps >= 10, `the existing lesson cards are steps (${steps} found, ≥ 10)`)
for (const a of LOCKED) ok(actions.has(a), `LOCKED '${a}' is a BINDINGS action`)
for (const [id, a] of Object.entries(ICON_ACT)) { ok(LOCKED.includes(a), `icon ${id} → a locked action`); ok(idExists(id), `icon #${id} exists`) }
for (const z of ZONES.split(',').map(s => s.trim().slice(1))) ok(idExists(z), `zone #${z} exists`)

// ── 2. the base lock ──
const BASE = {}
for (const a of LOCKED) ok(!allows(a, BASE), `base lock refuses '${a}'`)
for (const a of ['throttle', 'brake / reverse', 'steer', 'look around', 'handbrake / park (tap)', 'ignition (hold)', 'headlights',
  'pause', 'back (menus, cards, map)', 'map', 'reset truck', 'pump (hold)', 'cards: pick / press', 'pick up / load lost cargo (parked)'])
  ok(actions.has(a) && allows(a, BASE), `base lock never refuses '${a}'`)
const flat = DLG.TUT['tut-flat'][0]
ok(allows('damage screen', flat) && !allows('inventory', flat) && !allows('camp', flat) && !allows('recovery', flat),
  'the flat card opens the damage screen only')

// ── 3. elements (a stand-in: `in` = the zone / ancestors it sits in, `is` = selectors it matches itself) ──
const el = (id, inside = [], is = []) => {
  const all = [...inside, ...is, ...(id ? ['#' + id] : [])]
  const hit = (q) => q.split(/,(?![^(]*\))/).map(s => s.trim()).some(s => all.includes(s))
  return { id, closest: (q) => hit(q) ? {} : null, matches: (q) => q.split(',').map(s => s.trim()).some(s => is.includes(s)) }
}
const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
const camp = DLG.TUT['tut-campmade'][0]
const nuts = el('', ['#inv-screen'], ['.inv-slot[data-id="bagOfPeanuts"]'])
ok(allowsEl(nuts, camp), 'campmade: the peanuts slot is live')
ok(!allowsEl(el('', ['#inv-screen'], ['.inv-slot[data-id="packedLunch"]']), camp), 'campmade: a packed lunch is locked')
ok(!allowsEl(el('cp-break', ['#camp-panel']), camp), 'campmade: break camp is locked')
ok(allowsEl(el('cp-item', ['#camp-panel']), camp), 'campmade: the camp card\'s inventory button is live')
ok(allowsEl(el('', ['#inv-screen'], ['[data-act="close"]']), camp), 'campmade: back is live')
ok(allowsEl(el('pm-resume', ['#pause-menu']), camp), 'pause is never locked')
ok(!allowsEl(el('dmg-icon', ['#hud-icons']), BASE) && allowsEl(el('dmg-icon', ['#hud-icons']), flat), 'the V icon: locked by the base, live on the flat')
ok(!allowsEl(el('camp-icon', ['#hud-icons']), flat) && !allowsEl(el('inv-icon', ['#hud-icons']), flat), 'the flat card: the other B-menu entries are refused')
ok(allowsEl(el('', ['#svc-screen'], ['button']), BASE), 'a step without allow leaves the cards free (the shop)')

// ── 3b. P3a's lessons ──
// FEAT-403 (DEC-781): one card — the condition screen's own "Fit the spare", then the flat corner.
const [diag] = DLG.TUT['tut-damage'], spare = diag
const swap = el('', ['#dmg-screen'], ['button', '.ds-swap']), fit = el('', ['#dmg-screen'], ['button', '#dmg-screen [data-act="spare"]'])
ok(DLG.TUT['tut-damage'].length === 1 && diag.until === 'spare', 'DEC-781: the damage card waits for the spare, on the condition screen')
// FEAT-424 (DEC-858): the inventory's own way to the same picker works too, and her card names both; nothing else in the bag does.
ok(allows('damage screen', diag) && allows('inventory', diag) && !allows('recovery', diag) && allowsEl(el('', ['#inv-screen'], ['.inv-slot', '.inv-slot[data-id="spareTire"]']), diag) && !allowsEl(el('', ['#inv-screen'], ['.inv-slot', '.inv-slot[data-id="bagOfPeanuts"]']), diag)
  && /Fit the spare/.test(diag.text) && /inventory/.test(diag.text), 'diagnostics card: the condition screen and the inventory, the spare only, and it says so')
ok(DLG.TUT['tut-lights'][1].text === "It's dark out there. Take your time and make sure you get home safe.", "DEC-859: the night drive's line is the owner's")
ok(allowsEl(el('', ['#dmg-screen'], ['.ds-row']), diag) && allowsEl(el('', ['#dmg-screen'], ['.ds-part']), diag), 'diagnostics card: the rows and the diagram stay live (hover)')
ok(!allowsEl(swap, diag) && allowsEl(fit, diag), 'diagnostics card: "Swap two wheels" is locked, "Fit the spare" is live')
ok(allowsEl(el('', ['#dmg-screen'], ['[data-act="close"]']), diag), 'diagnostics card: back is live')
ok(allowsEl(el('', ['#dmg-screen', '#dmg-screen.picking'], ['button']), spare), 'spare card: the tire picker is live')
ok(/damageScreen\.onSpare = \(\) => inventorySystem\.use\('spareTire'\)/.test(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'))
  && /data-act="spare">Fit the spare</.test(readFileSync(new URL('../src/damage-screen.js', import.meta.url), 'utf8')), 'DEC-781: the condition screen fits the spare itself')
const sleep = DLG.TUT['tut-moms'].at(-1)
ok(sleep.until === 'slept' && /\{alarm\}/.test(sleep.text), "mom's last card waits for the night on the alarm")
for (const id of ['cp-sleep', 'cp-hours', 'cp-sleep-go']) ok(allowsEl(el(id, ['#camp-panel']), sleep), `sleep card: #${id} is live`)
ok(!allowsEl(el('cp-break', ['#camp-panel']), sleep) && !allowsEl(el('cp-item', ['#camp-panel']), sleep), "sleep card: leave and the inventory are locked")
const bfast = DLG.TUT['tut-breakfast'][0]
ok(allowsEl(el('cp-item', ['#camp-panel']), bfast) && allowsEl(el('', ['#inv-screen'], ['.inv-slot[data-id="packedLunch"]']), bfast)
  && !allowsEl(el('', ['#inv-screen'], ['.inv-slot[data-id="bagOfPeanuts"]']), bfast), 'breakfast card: the inventory and a packed lunch only')
// a press-any-key card locks what lies beneath it; a lesson card is its own step; no card is BETWEEN
const talk = stepFor(DLG.TUT['tut-katie'][0])
ok(Array.isArray(talk.allow) && !talk.allow.length && !allowsEl(el('cp-break', ['#camp-panel']), talk), "Katie's talk: break camp is locked under her cards")
ok(!allowsEl(el('cp-sleep', ['#camp-panel']), stepFor(DLG.TUT['tut-moms'][0])), "mom's first cards: sleep is locked under them")
ok(stepFor(camp) === camp && stepFor(null) === BETWEEN, 'stepFor: a lesson card is its own step; no card is BETWEEN')
ok(stepFor({ text: '', hi: ['#x'] }).hi?.[0] === '#x', 'stepFor: a press-any-key card keeps its rings')
ok(!allowsEl(el('cp-item', ['#camp-panel']), BETWEEN) && !allowsEl(el('', ['#inv-screen'], ['.inv-slot[data-id="packedLunch"]']), BETWEEN),
  'between cards: no eating (the camp card\'s inventory button and a slot left open are locked)')
ok(!allowsEl(swap, BETWEEN) && allowsEl(el('', ['#inv-screen'], ['[data-act="close"]']), BETWEEN), 'between cards: the damage screen\'s swap is locked; back is live')
for (const [z, id] of [['#svc-screen', ''], ['#camp-panel', 'cp-break'], ['#camp-panel', 'cp-make'], ['#mission-panel', ''], ['#recovery-card', '']])
  ok(allowsEl(el(id, [z], ['button']), BETWEEN), `between cards: ${z} ${id} stays free`)
ok(!BETWEEN.allow.some(q => !isSelector(q)), 'BETWEEN unlocks no locked action')

// ── 3c. P3b's lessons: Larry's map beat (LARRY_PACK, DEC-835) and mom's shop beat (tut-shop) ──
const mapBeat = DLG.LARRY_PACK.filter(c => c.until)
ok(mapBeat.map(c => c.until).join() === 'map,shoptab,mapshut', `the map beat waits for: the map, Shopping, the map shut (${mapBeat.map(c => c.until)})`)
ok(DLG.LARRY_PACK.length === 5 && DLG.LARRY_PACK.every(c => !c.phone && c.speaker === 'Uncle Larry') && !Object.values(DLG.TUT).flat().some(c => ['map', 'shoptab', 'mapshut'].includes(c.until)),
  'DEC-835: Larry teaches the map himself, five cards in all, and nobody teaches it again')
ok(mapBeat.every(c => allows('map', c) && allows('back (menus, cards, map)', c)), 'the map beat never locks the map or back')
ok(mapBeat.every(c => allows('map: drop / clear the waypoint', c) === (c.until === 'mapshut')), 'the waypoint: refused on every map card but the waypoint card')
ok(mapBeat.at(-1)?.hi.some(q => q.includes('.ml-shop')), 'the waypoint card rings a shop row')
ok(/old McGill ranch.*first on the list/i.test(mapBeat.at(-1).text) && mapBeat.at(-1).hi.includes('#map-list .ml-shop:first-child') && /old McGill ranch/.test(DLG.TUT['tut-picnic'].map(c => c.text).join()),
  'FEAT-400: the waypoint card names the first row, the ranch, where the next call sends you')
// FEAT-424 (DEC-854): a lesson's screen shut under it loses nothing. Larry's map: the lesson stays on its card and asks for the
// map back; mom's patch: put back unheard, so her shop's next opening says it again.
{ const d = new DialogueSystem(DLG.PHONE); d.play(DLG.DLG.larryPack, DLG.LARRY_PACK)
  while (d.current().until !== 'shoptab') d.advance()
  const left = d.current(); d.cutIn(DLG.MAP_AGAIN)
  ok(d.current() === DLG.MAP_AGAIN && DLG.MAP_AGAIN.until === 'map' && (d.advance(), d.current() === left) && (d.advance(), d.current().until === 'mapshut'), 'the map shut early: Larry asks for it back, then goes on from the same card')
  const p = new DialogueSystem(DLG.PHONE); p.play('tut-shopfix', DLG.TUT['tut-shopfix']); p.putBack()
  ok(!p.active && !p.has('tut-shopfix') && p.play('tut-shopfix', DLG.TUT['tut-shopfix']), 'the shop left before the patch: her lesson is not heard, and plays again')
  const U = mainSrc.slice(mainSrc.indexOf('const _UNTIL = {'), mainSrc.indexOf('let _callWaited'))
  ok(/shoptab: \(\) => map2d\.isOpen\(\) && map2d\.tab === 'shopping'/.test(U) && /mapshut: \(\) => !map2d\.isOpen\(\) && \(_cardUp\.pin \|\| _cardRead\(\)\)/.test(U) && /patched: \(\) => !\(_momOwes\.part && _momOwes\.patch\),/.test(U) && !/\|\| !(serviceScreen\.isOpen|map2d\.isOpen\(\)),/.test(U),
    'main.js: no lesson is done because its screen was closed') }
// FEAT-424 (DEC-853): her first job is not for dropping, and she says so; the gate tells main.js which locked action was tried.
ok(DLG.TUT['tut-nodrop'][0].text === 'No, not this one, honey.' && DLG.TUT['tut-nodrop'][0].speaker === 'Mom' && !allows('abandon job (parked; twice)', stepFor(DLG.TUT['tut-abandon'][0])) && /if \(act !== 'abandon job \(parked; twice\)' \|\| !_tutJobOn\(\)/.test(mainSrc),
  'the abandon is refused under her lesson on it, and she answers in the owner\'s words')
// FEAT-424 (DEC-855): a live card locks nothing more than no card does: make camp and break camp work while Katie talks.
{ const hunt = betweenFor({ stop: 'camp', camped: false, has: () => true })
  for (const c of DLG.TUT['tut-vibe']) ok(['cp-make', 'cp-cancel', 'cp-break'].every(id => allowsEl(el(id, ['#camp-panel'], ['button']), stepFor(c, hunt))) && allows('camp', stepFor(c, hunt)), 'Katie on the vibe bar: make camp, break camp and the hunt all work')
  ok(!allowsEl(el('cp-break', ['#camp-panel'], ['button']), stepFor(DLG.TUT['tut-katie'][0], hunt)), 'her talk at the camp still holds the card under it')
  ok(/\(i === 1 && \(card \|\| map \|\| menu\)\)/.test(readFileSync(new URL('../src/gamepad.js', import.meta.url), 'utf8')), 'the pad\'s B turns a live card over an open card too') }
// FEAT-424: at Larry's, her job delivered, the line is the owner's.
ok(/larry: "Park at Larry's"/.test(mainSrc) && /_dayStop\(\) === 'larry' && dialogueSystem\.has\(DLG\.tutJob\)/.test(mainSrc), 'the objective at Larry\'s: Park at Larry\'s')
const [pick, pay, bye] = DLG.TUT['tut-shop']
ok(pick.answered && pick.phone && !bye.holds && [pick, pay, bye].map(c => c.until).join() === 'cart,bought,shopshut',
  'tut-shop: the held call, the cart, the check out, the shop left, then the click')
const nutRow = el('', ['#svc-screen', '#svc-screen [data-item="bagOfPeanuts"]'], ['button'])
const gumRow = el('', ['#svc-screen', '#svc-screen [data-item="gummyWorms"]'], ['button'])
const svc = (act) => el('', ['#svc-screen', `#svc-screen [data-act="${act}"]`], ['button', `[data-act="${act}"]`])
ok(allowsEl(nutRow, pick) && !allowsEl(gumRow, pick) && !allowsEl(svc('checkout'), pick), 'shop card 1: the peanuts row and its add to cart only')
ok(allowsEl(svc('checkout'), pay) && !allowsEl(svc('discard'), pay) && !allowsEl(svc('unqueue'), pay) && !allowsEl(nutRow, pay), 'shop card 2: check out only (no discard, no ×)')
ok(!allowsEl(svc('checkout'), bye) && !allowsEl(nutRow, bye) && allowsEl(el('', ['#svc-screen'], ['[data-act="close"]']), bye), 'shop card 3: leave only')
for (const c of [pick, pay, bye]) ok(['inventory', 'damage screen', 'camp', 'recovery'].every(a => !allows(a, c)), `shop card '${c.until}': the B menu's screens stay locked`)

// Every until a card names is a main.js _UNTIL action; mom's gas call no longer waits on the brake (DEC-422); every waypoint
// drop (N, pad Y, a click) passes the gate.
const untils = new Set([...(mainSrc.match(/const _UNTIL = \{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^  (\w+): /gm)].map(m => m[1]))
for (const [name, c] of cards) if (c.until) ok(untils.has(c.until), `${name}: until '${c.until}' is a main.js _UNTIL action`)
// DEC-776, DEC-777, DEC-801, DEC-835: one call; the station nearest the joint is the stop from the start, her $3 lands on the
// card that names it and the pump waits for it; every other pump of the day is shut. main.js's own _gasCallPaid, run here.
ok(DLG.MOM_CALL.filter(c => c.pays === 'gas').length === 1 && DLG.MOM_CALL.at(-1).pays === 'gas', 'DEC-777: her last card pays the $3')
// DEC-835: main.js's own _dayStop, run here over the whole day and over saves of the old script.
{ const body = mainSrc.match(/const _dayStop = \(\) => ([\s\S]*?)\n\n/)[1]
  const stopOf = ({ keys = [], pumped = true, nuts = false, pack = false, morning = false }) => Function('_morningLeg', '_evePump', 'dialogueSystem', 'DLG', '_snackBought', '_packOnBoard', '_tutJobOk', `return ${body}`)(
    () => morning, { done: pumped }, { has: k => keys.includes(k) }, DLG.DLG, () => nuts, () => pack, () => true)
  const { tutJob: J, larryPack: L } = DLG.DLG, H = 'tut-handover'
  for (const [name, at, want] of [
    ['the start', { pumped: false }, 'pump'], ['the tank paid for', {}, 'snack'], ['the peanuts bought', { nuts: true }, 'mom'], ['her hand-over', { keys: [H], nuts: true }, 'pack'],
    ['the pack loaded', { keys: [H], nuts: true, pack: true }, 'offer'], ['her job taken', { keys: [H, J], nuts: true, pack: true }, 'larry'],
    ["Larry's cards", { keys: [H, J, L], nuts: true, pack: true }, 'camp'], ["Katie's talk", { keys: [H, J, L, 'tut-katie'], pack: true }, 'home'], ['the night slept', { keys: [H, J, L, 'tut-katie'], morning: true }, 'morning'],
    // saves from the old script: each lands on a stop that still exists, going forward
    ['old save: her job taken', { keys: [H, 'tut-abandon'], pack: true }, 'larry'], ['old save: on the drive for peanuts', { keys: [H, 'tut-abandon', L, 'tut-calldeeds'], pack: true }, 'camp'],
    ['old save: the peanuts bought', { keys: [H, 'tut-abandon', L, 'tut-snackcamp'], nuts: true, pack: true }, 'camp'], ['old save: on the drive to the joint', { keys: [H, L, 'tut-katie', 'tut-morning'], morning: true }, 'morning'],
  ]) { const got = stopOf(at); ok(got === want, `DEC-835: ${name}: the stop is '${want}' (${got})`) }
  ok(/morning: campSystem\.atMoms\([^\n]*\) \? null : _mom\(\) \}\[_dayStop\(\)\]/.test(mainSrc), 'DEC-835: the morning is at her table; a truck that left it is led back')
  ok(/if \(vehicleState\.parked && campSystem\.atMoms\(vp\.x, vp\.z\)\) \{[\s\S]{0,400}_tut\('tut-breakfast'\)\n[^\n]*current\(\)\?\.until !== 'lunch'\) \{ _stampClock\('morning'\); _tut\(DLG\.paycheck, PAYCHECK, _renderCampUI, true\)/.test(mainSrc) && DLG.PAYCHECK.every(c => c.speaker === 'Mom'), "DEC-835: the last paycheck comes from mom's hand, and 07:00, once breakfast is eaten (DEC-357: 06:30 until then)") }
{ const paidOf = Function('dialogueSystem', 'DLG', 'MOM_CALL', `return ${mainSrc.match(/const _gasCallPaid = (.*)\n/)[1]}`)
  const d = new DialogueSystem(DLG.PHONE), paid = paidOf(d, DLG.DLG, DLG.MOM_CALL), at = []
  ok(!paid(), 'DEC-804: no $3 before her call')
  d.play(DLG.DLG.momCall, DLG.MOM_CALL)
  while (d.active) { at.push(paid()); d.advance() }
  ok(at.join() === 'false,false,false,true' && paid(), `DEC-777: her money lands on her fourth card and stays (${at})`)
  // a save from before DEC-835, taken between her two calls (or in the second): she is not heard again, the $3 is in hand, the pump is open
  for (const keys of [['mom-call'], ['mom-call', 'tut-gas']]) { const r = new DialogueSystem(DLG.PHONE); r.restoreSeen(keys)
    ok(paidOf(r, DLG.DLG, DLG.MOM_CALL)(), `an old save with ${keys} heard still gets her $3 at the pump`) } }
for (const k of ['tut-gas', 'tut-fuel', 'tut-service', 'tut-tow', 'tut-hungry', 'tut-topup', 'tut-morning', 'tut-calltires', 'tut-snackcamp']) ok(!(k in DLG.TUT) && !mainSrc.includes(k), `DEC-835: ${k} is gone`)
ok(DLG.TUT['tut-abandon'].every(c => c.live) && /skipped \? _runIntro\(\) : LARRY_CALL\.map\(c => \(\{ \.\.\.c, live: true \}\)\)/.test(mainSrc), "DEC-835: dropping a job and Larry's last call are read on the move")
ok(/function _planEvePump \(\) \{\n  const q = _gasShop\(\)/.test(mainSrc) && /function _pumpsShut \(\) \{ return _firingDay\(\) && dialogueSystem\.has\(DLG\.played\) && \(_dayStop\(\) !== 'pump'/.test(mainSrc), 'DEC-801: the fill-up at the station nearest the joint; every other pump that day shut')
// DEC-874: a skip lands where the played tutorial ends, on the same money, tank and spare.
{ const m = mainSrc, end = m.slice(m.indexOf('function _checkOpeningEnd'), m.indexOf('// ── FEAT-61: the paper route'))
  ok(/if \(!_returnSeed\) _seatAt\(_mom\(\) \?\? _joint\(\)\)/.test(m) && /if \(!s\.pose\) \{ _seatAt\(_mom\(\)\)/.test(m), "DEC-874: a skip seats the truck at mom's, on this world and on the run's own")
  ok(DLG.SKIP_HOME.length === DLG.PAYCHECK.length + 1 && DLG.SKIP_HOME[0].speaker === 'Mom' && DLG.SKIP_HOME.at(-1) === DLG.PAYCHECK.at(-1), 'DEC-874: one bridging line, then her own last card')
  ok(/fuelTankGal \* TUT_PARAMS\.lowTankFrac \+ TUT_PARAMS\.gasCash \/ _pumpPrice\(_evePump\.q\)/.test(m), "DEC-874: a skip's tank is the near-empty one plus mom's gas money")
  ok(/clockH\(\) <= FREE_WILL_H \+ 0\.1\) daySystem\.start/.test(end) && /if \(_eveSpare\) _undoSpare\(\)/.test(end) && end.indexOf('SKIP_HOME') < end.indexOf('payPaycheck()'), 'DEC-874: both ends open fed and rested with a sound spare, and the paycheck lands with her card') }
// FEAT-424 (DEC-870): every card prints the button that turns it, and that button turns it: A where A is free, else B; the layouts by the gearbox.
{ const was = PAD_PARAMS.padLayout, got = {}
  for (const l of Object.keys(PAD_LAYOUTS)) { PAD_PARAMS.padLayout = l; got[l] = [cardButton(false), cardButton(true), cardButton(false, true)].join() }
  PAD_PARAMS.padLayout = was
  ok(JSON.stringify(got) === '{"Professor":"A,B,B","Ventura Highway":"B,RB,B","do not be late":"B,B,B"}', `the button a card names (automatic, manual, over an open screen): ${JSON.stringify(got)}`)
  const g = readFileSync(new URL('../src/gamepad.js', import.meta.url), 'utf8')
  ok(src.includes("press ${keycap(!card.live ? 'any key' : pad.cardUnder() ? 'Esc' : 'Enter', pad.cardKey())}to ${card.live ? 'skip' : 'continue'}") && /NAMES\[i\] === pad\.cardKey\(\) && i !== menuBtn\)\) && pad\.cardTurn\(\)/.test(g) && /pad\.cardKey = \(\) => cardButton\(damageModel\.manualBox/.test(mainSrc), 'the card prints it, by device, and the pad reads the same one') }
// FEAT-424: the first word on rank says what a rank is before it names the letter.
{ const t = DLG.TUT['tut-callrank'].map(c => c.text).join(' '), r = t.indexOf('rank'), S = t.search(/\bS\b/); ok(r > 0 && r < S && t.includes('whole tip'), 'tut-callrank: a rank, then the S') }
// FEAT-424 (DEC-849): at the fill-up only the pumps are lit; the store's stall lights with the store itself, one rule for both.
ok(['pump', 'mom', 'pack', 'offer', 'larry', 'camp', 'home'].every(storeShut) && !storeShut('snack'), 'the station\'s store is open on the firing day at the peanuts alone')
ok(/id !== shutStore && !onMission/.test(mainSrc) && /shutStore = _firingDay\(\) && storeShut\(_dayStop\(\)\) \? _gasShop\(\)/.test(mainSrc) && /\(q !== _gasShop\(\) \|\| storeShut\(_dayStop\(\)\)\)/.test(mainSrc),
  'main.js: the store\'s halo and the store follow the same rule')
ok(/onWaypoint: \(p\) => [^\n]*allows\('map: drop \/ clear the waypoint'\) && _setWaypoint\(p\)/.test(mainSrc) && /if \(_waypoint && !map2d\.isOpen\(\)\) _setWaypoint\(null\)/.test(mainSrc),
  'main.js: every waypoint drop passes the gate, and the practice pin goes with the map')
// DEC-835: the flat is the most worn tire, under half its life, and the lesson's cards name and unlock that corner, whichever it is.
{ const block = mainSrc.match(/if \(!damageModel\.flat\.some\(Boolean\)\) \{\n([\s\S]*?)\n      \}/)[1], C4 = ['FL', 'FR', 'RL', 'RR'], W = ['front left', 'front right', 'rear left', 'rear right']
  const fillSrc = mainSrc.match(/const _fillTire = ([\s\S]*?\)\) \})\n/)[1]
  for (const [worn, want] of [[[0.54, 0.43, 0.6, 0.55], 1], [[0.42, 0.5, 0.6, 0.41], 3], [[0.58, 0.52, 0.51, 0.6], 2]]) {
    const cond = Object.fromEntries(C4.map((k, i) => [`tire${k}`, worn[i]]))
    const dm = { flat: [false, false, false, false], popped: [], get: k => cond[k], set: (k, v) => { cond[k] = v } }
    Function('damageModel', '_CORNER', block)(dm, C4)
    ok(dm.flat.indexOf(true) === want && dm.flat.filter(Boolean).length === 1 && dm.popped.join() === `${want}` && cond[`tire${C4[want]}`] < 0.5, `the flat: ${worn} pops the ${W[want]}, under half (${dm.flat}, ${cond[`tire${C4[want]}`]})`)
    const fill = Function('damageModel', '_CORNER', '_CORNER_WORD', `return ${fillSrc}`)(dm, C4, W)
    for (const k of ['tut-damage', 'tut-shopfix']) { const c = JSON.stringify(fill(DLG.TUT[k]))
      ok(c.includes(W[want]) && c.includes(`tire${C4[want]}`) && !/\{(tire|corner)\}/.test(c) && !JSON.stringify(DLG.TUT[k]).includes('tireFL'), `${k}: names and rings the ${W[want]}`) }
  } }
// DEC-835: the first job's own rank lines: a calm drive, 1.10 of par, is a C (on the table everybody else uses it is a D).
{ const { TUT_JOB } = await import('../data/tutorial.js'), { gradeRun, RANK_THRESHOLDS_DEFAULT: T } = await import('../src/par.js')
  const own = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v * TUT_JOB.spec.thresholdScale]))
  ok(gradeRun(110, 100, own).letter === 'C' && gradeRun(110, 100).letter === 'D', `the first job: 1.10 of par is a ${gradeRun(110, 100, own).letter}`) }

// ── 4. release ──
for (const a of actions) ok(allows(a, null), `no step: '${a}' allowed`)
ok(allowsEl(el('cp-break', ['#camp-panel']), null) && allowsEl(el('dmg-icon', ['#hud-icons']), null), 'no step: every element allowed')
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
const dlgView = readFileSync(new URL('../src/dialogue-view.js', import.meta.url), 'utf8')   // QUAL-38 step 3: the card's DOM lives here now
ok(/const _tutStep = \(\) => !_tutDrive\(\) \|\| _runEnded \|\| !storySystem\.isActive\(\) \? null\s*: stepFor\(/.test(main)
  && /initTutGate\(_tutStep, /.test(main),
  'main.js: the step is null outside the tutorial (skip, end), after the run\'s end and outside a story run; else stepFor')
// P5: the quest mark is read off that same step every frame (no state of its own), so it goes when the step does.
ok(/function _questMark \(\) \{\n  const id = _tutStep\(\)\?\.quest\n/.test(main) && betweenFor({ stop: 'pack', has: () => true }).quest === 'pack',
  'main.js: the quest mark reads _tutStep().quest; the pack is marked while it is the stop')
// The sleep card's value lock is the button's own disabled state, recomputed from the tutorial's state on every sync — so a
// skip, the night's end or a reload (fresh DOM, _firingDay() read off the save) leaves Sleep live.
ok(/go\.disabled = _firingDay\(\) && /.test(main) && !/cp-sleep-go[^\n]*disabled = true/.test(main), 'main.js: Sleep is greyed only while _firingDay() (DEC-426 Q1)')
// PC playtest 8: after the night's wake the next thing is mom's breakfast, never a second sleep. main.js's own noBed, run over the tutorial.
{ const noBed = Function('_firingDay', '_morningLeg', '_bossLive', 'st', `return ${main.match(/const noBed = (.*?)   \/\//)[1]}`)
  const bed = (leg, st) => !noBed(() => leg === 'day', () => leg === 'morning', () => false, st)
  ok(bed('day', { moms: true }) && !bed('day', {}), 'the firing night: a bed at mom\'s alone (DEC-308)')
  ok(!bed('morning', { moms: true }) && !bed('morning', {}), 'the morning, breakfast due: no second sleep, at mom\'s or anywhere')
  ok(bed('free', { moms: true }) && bed('free', {}), 'free play: every bed is open')
  ok(/function _sleepAtCamp \(\) \{\n  if \([^\n]*_morningLeg\(\)\) return/.test(main) && /_endEvening\(\)[\s\S]{0,1800}?_renderCampUI\(\)\n  \}\)/.test(main)
    && /_tut\(DLG\.paycheck, PAYCHECK, _renderCampUI, true\)/.test(main), 'main.js: the night ends before the card is drawn again, and her last card gives the bed back')
  // Breakfast waits for a parked truck, so no camp card may stand on a brake let go under it (Space with "leave" locked).
  ok(/if \(vehicleState\.parked && campSystem\.atMoms/.test(main) && /updateVehicle\(vehicleState, RANGER_PARAMS, PHYSICS_DT\)\n(?:    \/\/[^\n]*\n)*    if \(_campUi\) vehicleState\.parked = true/.test(main), 'main.js: the latch holds as long as a camp card is up')
  // Behind the fade's black (4 s more over a midnight) the card's Sleep is refused: the card is gone with it.
  ok(/body:has\(#camp-fade\.on\) #camp-panel \{ visibility: hidden;/.test(html), 'index.html: no camp card to press behind the black') }

// ── 5. P8: the speaker slide (FEAT-305: one way, out to the right, in from the left) ──
{ const S = (speaker) => ({ speaker })
  const walk = (cards) => { let prev = null; const out = []
    for (const c of [...cards, null]) { out.push(cardSlide(prev, c)); prev = c }
    return out }
  // Katie, Katie, the manager, then nothing: in from the left; cycle; out right + in left; out right.
  const w = walk([S('Katie'), S('Katie'), S('The manager')])
  ok(w[0].out === 0 && w[0].in === -1, `P8: the first card enters from the left, nothing leaves: ${JSON.stringify(w[0])}`)
  ok(w[1].out === 0 && w[1].in === 0, `P8: the same speaker's next card cycles in place: ${JSON.stringify(w[1])}`)
  ok(w[2].out === 1 && w[2].in === -1, `FEAT-305: a change of speaker: out to the right, in from the left: ${JSON.stringify(w[2])}`)
  ok(w[3].out === 1 && w[3].in === 0, `FEAT-305: the last card leaves to the right: ${JSON.stringify(w[3])}`)
  // Every played script, framed as main.js frames it (DEC-354's ring and <click> cards included): each step obeys the rule.
  const dlg = new DialogueSystem(DLG.PHONE)
  const scripts = [...Object.values(DLG.TUT), ...['FIRING', 'MOM_CALL', 'LARRY_CALL', 'PAYCHECK', 'SKIP_HOME', 'LARRY_PACK', 'RUN_INTRO', 'PAPER_ROUTE_INTRO'].map(k => DLG[k])]
    .filter(cs => Array.isArray(cs) && cs.length)
  let changes = 0
  for (const cs of scripts) {
    const f = dlg._frame(cs), m = walk(f)
    for (let i = 1; i < f.length; i++) {
      const same = f[i].speaker === f[i - 1].speaker
      if (!same) changes++
      ok(same ? !m[i].out && !m[i].in : m[i].out === 1 && m[i].in === -1,
        `P8: ${f[i - 1].speaker} → ${f[i].speaker} (${same ? 'cycle' : 'slide'}): ${JSON.stringify(m[i])}`)
    }
  }
  ok(changes >= 5, `P8 (FEAT-403: the firing and her first call lost one each): the scripts hold ${changes} changes of speaker (the ring card → the caller counts)`)
  // DEC-354's <click> is drawn as a stage direction (dialogue-view.js), never as the literal "<click>" line
  const click = dlg._frame(DLG.TUT['tut-callrank']).find(c => c.call === 'click')
  ok(soundCue(click?.text) === 'click' && soundCue('<i>greasebeard</i> let you go') === null && soundCue('Ring ring ring') === null,
    `the phone's <click> is a sound cue, a line is not: ${JSON.stringify(click)}`)
  ok(/tx\.innerHTML = cue \? `<i class="dlg-cue">\$\{cue\}<\/i>` : card\.text/.test(dlgView), 'the view draws a sound cue as an italic stage direction') }

// ── 6. FEAT-305 (tutorial round 5) ──
{ const nav = readFileSync(new URL('../src/menu-nav.js', import.meta.url), 'utf8'), hud = readFileSync(new URL('../src/hud-menu.js', import.meta.url), 'utf8')
  // DEC-443: the highlight and the B menu walk every item; a locked one is refused only when pressed (the click listener)
  ok(/const live = \(c\) => \[\.\.\.c\.querySelectorAll\(c\.classList\.contains\('picking'\) \? PICK_ITEMS : ITEMS\)\]\.filter\(el => el\.offsetParent !== null && el\.checkVisibility\(\{ visibilityProperty: true \}\)\)[^\n]*\n/.test(nav), 'DEC-443: menu-nav live() fences nothing (but a tire pick)')
  ok(/PICK_ITEMS = '\.ds-pick button:not\(:disabled\)'/.test(nav), 'FEAT-336: a tire pick lets the arrows reach only the picker column')
  ok(/data-act="pick-do" data-primary/.test(readFileSync(new URL('../src/damage-screen.js', import.meta.url), 'utf8')), 'FEAT-336: the pick\'s confirm is the primary, so pick + confirm is two presses')
  ok(/if \(!allowsEl\(cur\)\) return/.test(nav), "DEC-443: a locked slider takes no arrow step")
  ok(/const list = usable\(\)/.test(hud) && !/\bitems\(\)/.test(hud) && !/refuse\(/.test(hud), 'DEC-443: the B menu walks every usable icon, and a wrong pick is silent')
  ok(/ \.tut-locked \{ opacity: 0\.35 !important; \}/.test(html) && /input\.tut-locked \{ pointer-events: none/.test(html),
    'DEC-443: a locked element keeps the pointer and the highlight (only a locked slider takes no drag)')
  // DEC-442: no tip after the tutorial — every non-story card is gated on _inTutorial(), and the three that only ever came after it are gone
  ok(/function _tut \(key, cards = TUT\[key\], done = null, always = false, here = null\) \{\n  if \(!always && !_inTutorial\(\)\) return\n/.test(main), 'DEC-442: _tut plays only inside the tutorial (or a story beat, `always`)')
  for (const k of ['tut-offer', 'tut-rank', 'tut-sleep', 'tut-camp']) ok(!(k in DLG.TUT) && !main.includes(`'${k}'`), `DEC-442: the after-the-tutorial tip ${k} is gone`)
  // item 4: a key inside a pad half is the pad's own button (the map's X), never put through the keyboard's keycap
  ok(/if \(!k\.closest\('\.kc-pad'\) && _DLG_PAD_KEYS\.has/.test(dlgView), 'item 4: a pad half\'s dlg-key is not re-read as a keyboard key')
  ok(Object.values(DLG.TUT).flat().every(c => !/>View</.test(c.text)), 'item 6: no card names the pad\'s View')
  // item 11: a press-any card shuts the screens under it; item 12: the lesson's spare fits only the flat corner
  ok(/if \(card && card !== _dlg\.card && !card\.until && !card\.live\) \{ damageScreen\.close\(\); inventoryScreen\.close\(\) \}/.test(dlgView), 'item 11: a card that owns every key shuts the inventory under it (FEAT-403: a live one owns none)')
  ok(/corner: \(c\) => trap \? damageModel\.flat\[c\] : !e\.flat/.test(main), 'item 12: the trap\'s spare is offered the flat corner alone') }

// FEAT-350 (DEC-578): the inventory opens moving, eating works moving, every other action keeps the parking brake.
{ const inv = readFileSync(new URL('../src/inventory-screen.js', import.meta.url), 'utf8'), hud = readFileSync(new URL('../src/hud-menu.js', import.meta.url), 'utf8')
  ok(/_locked \(\) \{ return this\.isBlocked\(\) \}/.test(inv) && !/hintPark\(\)/.test(inv), 'DEC-578: the inventory opens moving (only a POI / cart shuts it)')
  ok(/_canAct \(row\) \{ return !!this\.vehicleState\.parked \|\| row\?\.use === 'eat' \}/.test(inv), 'DEC-578: moving, eating is the one live item action')
  ok(/!\['close', 'take', 'leave'\]\.includes\(b\.dataset\.act\) && !this\._canAct/.test(inv), 'DEC-578: a moving click on any other action is refused')
  ok(/btn\('use', r\.kind === 'food' \? 'eat' : 'use', this\._canAct\(r\)\)/.test(inv) && /btn\('drop', 'drop', still\)/.test(inv) && /\(a\.enabled \?\? true\) && still/.test(inv), 'DEC-578: tool actions, drop and pack read disabled moving')
  ok(/el\.matches\('#inv-icon\.ready'\)/.test(hud) && /#hud-icons \.hud-icon:not\(#camp-icon, #close-icon, #jobdet-icon, #inv-icon\.ready\)|\.hud-icon:not\(#camp-icon, #close-icon, #jobdet-icon, #inv-icon\.ready\)/.test(html), 'DEC-578: the side list walks Inventory and inks it moving')
  const day = readFileSync(new URL('../src/day.js', import.meta.url), 'utf8')
  ok(!/eat \(satietyH\) \{[^}]*advance/.test(day), 'DEC-578: eating advances no game time (day.js eat() only sets the satiety counter)') }

// 6. FEAT-403 (DEC-775): the first drive. Mom's call is live cards (read while driving): none holds the sim or the keys,
//    each turns by itself after liveS on a pausable clock, the framing click is live too, and no card plays before the
//    first control (the key and the pedals are System prompts, index.html #ignition-hint / #drive-hint).
{ const { liveS, shownS, LIVE_MIN_S } = await import('../src/dialogue.js')
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  ok(DLG.MOM_CALL.every(c => c.live && c.phone && !c.until && !c.allow), 'DEC-775: every MOM_CALL card is live, on the phone, waits for nothing')
  ok(DLG.MOM_CALL[0].answered && !/how's everything going/.test(DLG.MOM_CALL.map(c => c.text).join(' ')), 'DEC-775: Billy called her (no ring), as if he just told her')
  { const r = new DialogueSystem(DLG.PHONE); r.play('run-intro', DLG.RUN_INTRO)   // DEC-805: Katie's call, then Larry's — two calls
    const calls = r._queue.map(c => `${c.rings ? 'ring+' : ''}${c.call ?? c.speaker}${c.hangs ? '+click' : ''}`).join(',')
    ok(calls === 'ring+Katie,Katie+click,ring+Uncle Larry,Uncle Larry+click', `DEC-805, DEC-835: a skip hears Katie's call, then Larry's; ring and click are sounds, not presses: ${calls}`)
    ok(/if \(card !== _dlg\.card && _dlg\.card\?\.hangs\) playPhoneShut\(\)/.test(dlgView) && /if \(card\.call === 'ring' \|\| card\.rings\) playRing\(\)/.test(dlgView), 'DEC-835: the view plays them')
    ok(!/expedition|good deed/i.test(DLG.LARRY_CALL.map(c => c.text).join(' ')), "DEC-805: Larry's call leaves the camp to Katie") }
  const d = new DialogueSystem(DLG.PHONE)
  d.play('mom-call', DLG.MOM_CALL)
  const framed = d._queue.length
  ok(framed === DLG.MOM_CALL.length && d._queue.every(c => c.live && !c.call), 'DEC-835: no ring (Billy called), and she stays on the line to the store')
  ok(d.active && !d.holding, 'a live card holds neither the sim nor the keys')
  let t = 100, turns = 0
  ok(!d.tickLive(t), 'the first tick only starts its clock')
  const need = liveS(d.current())
  ok(need >= LIVE_MIN_S && !d.tickLive(t + need - 0.01), `a live card stays up its reading time (${need.toFixed(1)} s)`)
  ok(d.tickLive(t + need + 1e-6) && d.progress().n === 2, 'a live card turns by itself once its reading time has run')
  for (let i = 0; i < 20 && d.active; i++) { t += 60; d.tickLive(t); t += 60; if (d.tickLive(t)) turns++ }
  ok(!d.active && turns === framed - 1, `the whole call plays out on its own (${turns + 1} of ${framed})`)
  ok(liveS({ text: 'Hi.' }) === LIVE_MIN_S && liveS({ text: Array(30).fill('word').join(' ') }) > 10, 'liveS: a floor, then longer with the words')
  { // FEAT-400: a call never lies over an offer or a result card
    const w = new DialogueSystem(DLG.PHONE); let offer = true; w.covered = () => offer
    const call = [{ speaker: 'Uncle Larry', phone: true, live: true, text: 'Hey sport!' }]
    ok(w.waits(call[0]) && w.waits(DLG.LARRY_CALL[0]) && !w.waits(DLG.TUT['tut-joboffer'][0]) && !w.waits(DLG.TUT['tut-handover'][0]), 'a call waits under an open offer; a lesson about the offer does not')
    offer = false; w.play('c', call); w.tickLive(0)   // ringing, then a job card opens
    offer = true
    for (let t = 1; t < 60; t++) w.tickLive(t)
    ok(w.active && w.waiting && w.progress().n === 1, 'a call the offer opens on stands still under it, for as long as it is up')
    offer = false; w.tickLive(60)
    ok(!w.waiting && w.current().call === 'ring' && !w.tickLive(60 + liveS(w.current()) - 0.01) && w.tickLive(60 + liveS(w.current())), 'the offer closed, it is back and has its whole reading time')
    { // …and a card already shown whole is not said again: the call goes on with the next; one cut off mid-line is
      const two = [{ speaker: 'Uncle Larry', phone: true, live: true, text: 'one two three four five six' }, { speaker: 'Uncle Larry', phone: true, live: true, text: 'the second card' }]
      const from = (shown) => { const d = new DialogueSystem(DLG.PHONE); let up = false; d.covered = () => up; d.play('p', two)
        d.tickLive(0); d.tickLive(liveS(d.current())); d.tickLive(10); d.tickLive(10 + shown); up = true
        for (let t = 10 + shown + 0.1; t < 60; t++) d.tickLive(t)
        up = false; d.tickLive(60); return d.current().text }
      ok(from(shownS(two[0]) - 0.2) === two[0].text && from(shownS(two[0])) === two[1].text && shownS(two[0]) < liveS(two[0]), 'a call back from under an offer: a card cut off mid-line again, one shown whole never again') }
    w.tickLive(100); w.tickLive(200); offer = true
    ok(w.current().call === 'click', 'at the hang-up'); w.tickLive(201); ok(!w.active, 'a bare "click" does not come back')
    ok(/const card = dialogueSystem\.waiting \? null/.test(dlgView) && /findIndex\(q => !dialogueSystem\.waits\(q\.cards\[0\]\)\)\n  if \(i < 0\) return/.test(main)
      && /if \(dialogueSystem\.waiting\) return/.test(main) && /covered = \(\) => \['offer', 'done'\]\.includes\(missionSystem\?\.state\)/.test(main), 'main.js and the view: not drawn, not started, no key taken') }
  ok(!/'tut-drive'/.test(main) && !('tut-drive' in DLG.TUT), "the pedals card ('tut-drive') is retired")
  ok(!/dialogueSystem\.play\(DLG\.momCall/.test(main) && /_tut\(DLG\.momCall, MOM_CALL\)/.test(main), 'no card on "play": mom\'s call is queued by _firstDrive once rolling')
  ok(/if \(dialogueSystem\.tickLive\(_cardS\)\) _renderDialogue\(\)/.test(main) && /\n  if \(!\(_simHeld \|\| _genHold \|\| _heldPause\(\)\)\) _cardS \+= frameTime\n/.test(main), 'live cards turn on _cardS (BUG-342: the pause menu does not stop it)')
  ok(idExists('drive-hint') && /'ignition-hint', 'drive-hint'/.test(main), 'the pedals prompt exists and hides under a window like the key\'s')
  // DEC-804: the cards read on the move are live; Enter (the pad's B) turns one early and no other key does; the pump waits for her $3
  ok(DLG.TUT['tut-vibe'].every(c => c.live) && DLG.TUT['tut-lights'][1].live, 'DEC-804: the hunt\'s vibe cards and the night drive\'s advice are live')
  ok(/if \(dialogueSystem\.current\(\)\?\.live\) \{\n    if \(e\.key !== 'Enter' \|\| e\.repeat \|\| pad\.cardUnder\(\)\) return/.test(main), 'DEC-804: Enter turns a live card early, every other key drives on')
  const gp = readFileSync(new URL('../src/gamepad.js', import.meta.url), 'utf8')
  ok(/const k = pad\.cardLive\(\) \? 'Enter' : 'Escape'/.test(gp) && /pad\.cardLive = \(\) => !!dialogueSystem\.current\(\)\?\.live/.test(main), "DEC-804: the pad's B turns a live card as Enter")
  ok(/_dayStop\(\) !== 'pump' \|\| !_gasCallPaid\(\)\)/.test(main), 'DEC-804: the early pump stays shut until her $3 card')
  ok(/if \(fuelStop\.isOpen && _momMakesYouFill\(\)\) return/.test(main) && /_momMakesYouFill\(\) \? `mom's \$\$\{TUT_PARAMS\.gasCash\}/.test(main),
    "FEAT-404 row 3: mom's pump states her $3 and Esc does nothing there")
  { const lock = (type, id, on, day = true) => Function('_firingDay', '_servicePoi', 'TUT_SNACK', '_snackOnBoard', 'e', `return ${main.match(/const _snackLock = \(e\) => ([\s\S]*?)\n\/\*\*/)[1]}`)(() => day, { type }, 'bagOfPeanuts', () => on, { id })
    ok(lock('gasStation', 'bagOfPeanuts', false) === null && lock('gasStation', 'bagOfPeanuts', true) && lock('gasStation', 'gummyWorms', false) && lock('gasStation', 'gummyWorms', false, false) === null,
      'DEC-356: that day the station sells one bag of peanuts and nothing else') } }

// 7. DEC-821, DEC-835: what is said on the long drives. Each call is live cards and fits its drive (the leg's census length, read
//    from test/tutorial-seed.mjs) at CALL.kmh; driven here through the real DialogueSystem at a crawl, the test bot's pace and a
//    fast one, each plays once, in order, and is over before the stop; at the bot's pace no drive goes 90 s in silence; a
//    resume (the seen keys back) replays none, and one near the stop starts none.
{ const { DRIVE_CALLS, CALL, callDue } = await import('../data/tutorial.js')
  const KM = Function(`return ${readFileSync(new URL('./tutorial-seed.mjs', import.meta.url), 'utf8').match(/const KM = (\{[^}]*\})/)[1]}`)()
  const LEG = { mom: 'gasMom', larry: 'momLarry', camp: 'larryCamp' }, BOT_KMH = 45
  ok(Object.keys(DRIVE_CALLS).join() === Object.keys(LEG).join(), `DEC-821: something said on each long drive (${Object.keys(DRIVE_CALLS)})`)
  // main.js _driveCall + _pumpTut + _untilTick at the HUD poll's 10 Hz, over a leg of `m` meters at `kmh`
  const drive = (d, calls, m, kmh, from = 0) => { const seen = []; let last = null, end = null, quiet = 0, worst = 0, asked = 0
    for (let t = 0, x = from; x < m; t += 0.1, x += kmh / 36) {
      for (const [key, atM] of calls) if (!d.active && !d.has(key) && callDue(x, m - x, d.runS(DLG.TUT[key]), atM)) d.play(key, DLG.TUT[key])
      d.tickLive(t)
      if (!d.current()?.until) asked = t; else if (t - asked > 4) d.advance()   // a lesson on the move (the job's details, N): done 4 s after it is asked
      quiet = d.active ? 0 : quiet + 0.1; worst = Math.max(worst, quiet)
      if (d.current() !== last) { last = d.current(); if (last) seen.push(last); else end = m - x }
    }
    return { seen, end, worst } }
  for (const [stop, calls] of Object.entries(DRIVE_CALLS)) {
    const cs = calls.flatMap(([k]) => DLG.TUT[k]), m = KM[LEG[stop]] * 1000, name = `DEC-821 the drive to '${stop}'`
    ok(cs.every(c => c.live ? !c.until && !c.allow : c.until === 'details'), `${name}: live cards, waiting for nothing but the job's details`)
    for (const kmh of [25, BOT_KMH, CALL.kmh]) {
      const d = new DialogueSystem(DLG.PHONE), r = drive(d, calls, m, kmh)
      ok(r.seen.filter(c => !c.call).map(c => c.text).join('|') === cs.map(c => c.text).join('|'), `${name}: at ${kmh} km/h every card once, in order (${r.seen.length} shown)`)
      ok(r.end >= CALL.spareM - 30, `${name}: at ${kmh} km/h it is all over ${r.end?.toFixed(0)} m before the stop`)
      if (kmh === BOT_KMH) ok(r.worst <= 90, `${name}: at the bot's ${kmh} km/h the longest silence is ${r.worst.toFixed(0)} s (90 at most)`)
      const again = new DialogueSystem(DLG.PHONE); again.restoreSeen(d.seen())
      ok(!drive(again, calls, m, kmh, 400).seen.length, `${name}: a resume mid-drive says nothing again`)
    }
    ok(!drive(new DialogueSystem(DLG.PHONE), calls, m, 50, m - 200).seen.length, `${name}: none starts 200 m from the stop`)
  }
  ok(!/expedition|good deed/i.test(DLG.TUT['tut-callrank'].map(c => c.text).join(' ')), "DEC-348: the deeds and the camp are Katie's to tell, not mom's")
  ok(/\n  _driveCall\(stop, vp\)\n/.test(mainSrc) && /if \(!calls \|\| dialogueSystem\.active \|\| _tutQueue\.length \|\| vehicleState\.parked\) return/.test(mainSrc)
    && /if \(!dialogueSystem\.has\(key\) && callDue\([^\n]*_tut\(key, cards\); return/.test(mainSrc), 'main.js: _driveCall runs on every leg, each call once, never behind another card, never parked') }

// 9. FEAT-396 (DEC-826): the free-play story beats. Each fires once on its trigger, not twice, never in the tutorial, and not again after a resume.
{ const { beatDue, shopBeat, BEAT } = await import('../src/story-beats.js'), { liveS } = await import('../src/dialogue.js')
  const B = DLG.BEATS, idle = { missions: 0, day: 1, hour: 9, deedsMet: false, bossTaken: false, bossLive: false, campM: 2000, closing: false }
  const run = [   // one run, in order: what changed, and the beat it must bring (null: none)
    [{}, null], [{ missions: 1 }, 'beat-firstjob'], [{ missions: 2 }, null], [{ day: 2, hour: 2 }, null], [{ hour: 7 }, 'beat-morning'],
    [{ campM: 60 }, null], [{ campM: 900, closing: true }, null], [{ closing: false, day: 3, hour: 3 }, null], [{ hour: 8, pricesUp: true }, 'beat-morning3'], [{ hour: 12 }, 'beat-prices'], [{ hour: 14, half: true }, 'beat-halfway'], [{ oneShort: true }, 'beat-oneshort'],
    [{ deedsMet: true }, 'beat-deeds'], [{}, null],
    [{ closing: true }, 'beat-road'], [{ campM: 300 }, null], [{ campM: 60 }, 'beat-camp'], [{ day: 4, hour: 13, bossTaken: true, bossLive: true }, 'beat-final'], [{ bossLive: false }, null]]
  let d = new DialogueSystem(DLG.PHONE), s = { ...idle }
  for (const [ch, want] of run) {
    Object.assign(s, ch)
    const key = beatDue(s, k => d.has(k)); ok(key === want, `beat: after ${JSON.stringify(ch)} got ${key}, want ${want}`)
    if (key) { ok(d.play(key, B[key]) && !d.holding, `${key} plays and holds nothing`); for (let t = 0; d.active; t += 0.1) d.tickLive(t) }
    ok(beatDue(s, k => d.has(k)) === null, `beat: ${want} is not said twice`)
    const back = new DialogueSystem(DLG.PHONE); back.restoreSeen(JSON.parse(JSON.stringify(d.seen()))); d = back   // a save and a resume at every step
    ok(beatDue(s, k => d.has(k)) === null, `beat: ${want} is not said again after a resume`)
  }
  ok(beatDue(idle, k => k === 'note-given') === 'beat-note' && beatDue(idle, k => ['note-given', 'beat-note'].includes(k)) === null
    && /thingId === 'note'\) dialogueSystem\.restoreSeen\(\['note-given'\]\)/.test(mainSrc), 'beat: the private note, delivered, brings its call, once')
  ok(beatDue({ ...idle, half: true, oneShort: true }, k => k === 'beat-oneshort') === null, 'beat: no "halfway" after "one more deed"')
  ok(beatDue({ ...idle, missions: 1 }, () => false) === 'beat-firstjob', 'beat: a save made before it was said still brings it')
  ok(beatDue({ ...idle, day: 3, hour: 8, deedsMet: true, oneShort: true }, k => k === 'beat-deeds') === null, 'beat: no "one more deed" and no "one of these days" once the camp takes him')
  ok(/expedition/.test(B['beat-morning3'].map(c => c.text).join()) && /expedition/.test(B['beat-oneshort'].map(c => c.text).join()), 'FEAT-400: both late calls say "expedition"')
  ok(/^\{deeds\} good deeds/.test(DLG.CAMP_GATE) && /expedition/.test(DLG.CAMP_GATE) && /CAMP_GATE\.replace\('\{deeds\}', ECONOMY_PARAMS\.campDeeds\)/.test(mainSrc), 'FEAT-400: the camp turns him away with the number and where they are going')
  ok(B['beat-prices'].length <= 2 && /drying up/.test(B['beat-prices'][0].text) && /every day/.test(B['beat-prices'][0].text) && /^It won't stop until that new supply route opens\. .*never going to be cheaper/.test(B['beat-prices'][1].text)
    && /pricesUp: economySystem\.tierNow\(\) > dayTier\(1\)/.test(mainSrc), 'the prices call: two cards at most, why, that it goes on, and that waiting costs; off the live cost curve')
  ok(beatDue({ ...idle, day: 9, hour: 14, pricesUp: true, bossTaken: true }, k => k === 'beat-final') === null, 'beat: no prices call once the boss run is taken')
  const said = new Set(), buy = (spend, ...lines) => { const k = shopBeat(lines, spend, x => said.has(x)); if (k) said.add(k); return k }
  const tire = (family) => ({ m: 'buyAndFit', goal: family === 'oem' ? null : 'tires', tire: true, family }), food = { m: 'buyAndEat', goal: 'eat', tire: false }
  ok(buy(0, food) === null, 'shop: nothing spent, nothing said')
  ok([buy(60, tire('sport'), food), buy(60, tire('offroad')), buy(60, tire('hd')), buy(20, { m: 'buyAndFit', goal: 'truck' }), buy(BEAT.bigOrder, tire('sport')),
    buy(5, food), buy(8, tire('oem')), buy(500, tire('sport'))].join() === 'beat-tire-sport,beat-tire-offroad,beat-tire-hd,beat-upgrade,beat-bigorder,beat-order,beat-order2,', 'shop: each line once a run, the rarest first')
  for (const [key, cs] of Object.entries(B)) {
    ok(cs.length <= 3 && cs.every(c => c.live && !c.until && !/dlg-key/.test(c.text)), `${key}: 1-3 live cards, no key named (DEC-695, DEC-692)`)
    ok(cs.reduce((t, c) => t + liveS(c), 0) < 25, `${key}: short`) }
  const m = mainSrc, fn = m.slice(m.indexOf('function _beatTick'), m.indexOf('function _pumpTut'))
  ok(/const _beatsOn = [^\n]*!_paperScenario && dialogueSystem\.has\(DLG\.runIntro\)/.test(m) && /if \(!_beatsOn\(\) \|\| dialogueSystem\.active \|\| _tutQueue\.length \|\| vehicleState\.parked \|\| _winOpen\(\)/.test(fn)
    && /'idle', 'running'\]\.includes\(missionSystem\.state\)/.test(fn) && /const who = _beatsOn\(\) &&/.test(fn), 'main.js: no beat in the tutorial, parked, or over a card, a menu or a result')
  ok(/\n  _beatTick\(\)[^\n]*\n  _pumpTut\(\)/.test(m) && /dialogueSeen: dialogueSystem\.seen\(\)/.test(m), 'main.js: the beats run on the HUD poll and what was said is in the save')
  ok(/null, true, \(\) => serviceScreen\.isOpen && _servicePoi === at\)/.test(fn), 'BUG-342: a shopkeeper\'s line holds at that counter only (test/card-clear.mjs runs it)') }

// 10. FEAT-400 (findings 2 and 8): the person at the door, the passenger in the cab, the parcel in the bed.
{ const { doorLine, doorMood, rideLine, RIDE_AT } = await import('../src/story-beats.js')
  const { THINGS, REQUISITION, SOURCES } = await import('../data/offers.js'), { smallLoad, parcelSpots, PARCELS } = await import('../data/freight.js')
  const { DEFAULT_VEHICLE_MODEL: { bed } } = await import('../data/vehicle-models.js'), { AT_POI } = await import('../data/people.js'), { PROP_MODELS } = await import('../data/prop-models.js')
  const types = [...new Set([...Object.keys(SOURCES), null])].filter(t => t !== 'strandedMotorist'), silent = []
  for (const t of [...THINGS, ...REQUISITION]) for (const mood of ['good', 'late', 'rough']) for (const type of t.passenger || t.family === 'papers' ? [null] : types) for (const fetch of t.fetchBy ? [true, false] : [false])
    if (!doorLine({ id: 'x', type, family: t.family, thingId: t.id, passenger: t.passenger, fetch, mood })?.text) silent.push(`${t.id} ${mood} ${type}`)
  ok(!silent.length, `door: every job kind in data/offers.js has a line, however it went (${silent.slice(0, 3)})`)
  const job = { family: 'delivery', thingId: 'note', type: 'residence', mood: 'good' }
  let last = null, twice = 0; const said = new Set(), heard = new DialogueSystem(DLG.PHONE), doors = () => heard.seen().map(k => k.slice(5))
  for (let i = 0; i < 400; i++) { const o = { ...job, id: `p#0#${i}`, leg: i % 3, mood: i % 5 ? 'good' : 'late' }, d = doorLine(o, doors())
    if (d.text === last || doorLine(o, doors()).text !== d.text) twice++; last = d.text; said.add(last); heard.hear('door:' + last) }
  ok(!twice && said.size === 7, `door: the same hand-over says the same line, never the one before it, and all ${said.size} are heard`)
  for (const mood of ['good', 'late']) { const run = [], pool = DLG.DOOR.kind.freight[mood]; for (let i = 0; i < 9; i++) run.push(doorLine({ family: 'freight', type: 'farm', id: `f#${i * 7}`, mood }, run).text)
    ok(pool.length === 2 && run.every((t, i) => !run.slice(Math.max(0, i - pool.length + 1), i).includes(t)), `door: freight, ${mood}: no line twice until the pool is used up`) }
  { const run = []; for (let i = 0; i < 5; i++) run.push(doorLine({ ...job, id: `q#${i}`, leg: 0 }, run).text)
    ok(new Set(run.slice(0, 4)).size === 4 && run[4] === run[0], 'door: a pool of four says four lines, then the oldest again') }
  ok(mainSrc.split('_doorSaid())').length === 3 && mainSrc.split("dialogueSystem.hear('door:'").length === 3, 'main.js: what was said at the doors is kept for the run, in the save')
  ok(doorLine({ ...job, type: 'momsHouse' }) === null, "door: nobody speaks at mom's (DEC-714)")
  for (const [type, c] of Object.entries(DLG.DOOR.cast)) ok(c.good && c.late && c.rough && (type === 'larrysHouse' || AT_POI[type][0].name === c.who), `door: ${c.who} answers at his own place, every way it can go`)
  const lines = [...Object.values(DLG.DOOR.cast), ...Object.values(DLG.DOOR.kind)].flatMap(r => ['good', 'late', 'rough'].flatMap(m => r[m] ?? [])).concat(Object.values(DLG.DOOR.place))
  ok(new Set(lines).size === lines.length && lines.every(l => /[.!?]$/.test(l) && l.split(' ').length <= 14 && !/[<&]/.test(l)), `door: ${lines.length} lines, no two the same, one breath each`)
  ok(doorMood('delivery', { letter: 'B' }) === 'good' && doorMood('delivery', { letter: 'C' }) === 'late' && doorMood('freight', { letter: 'C' }) === 'late' && doorMood('freight', { letter: 'B' }) === 'good'
    && doorMood('fragile', { letter: 'S', dockPct: 10 }) === 'rough' && doorMood('haul', { letter: 'A', aboard: 11, loaded: 12 }) === 'rough' && doorMood('haul', { letter: 'D', aboard: 12, loaded: 12 }) === 'good'
    && doorMood('papers', { letter: 'S', meanAccuracy: 0.3 }) === 'rough' && doorMood('delivery', { letter: 'D', line: { delivered: false } }) === 'late', 'door: late is the clock, rough is the load')
  // a ride driven at 10 Hz, at two paces: three lines, in order, spaced, over before the stop; a resume repeats none; a short one says less
  const ride = (m, kmh, seen = []) => { const d = new DialogueSystem(DLG.PHONE), got = []; d.restoreSeen(seen); let end = null
    for (let t = 0, x = 0; x < m; t += 0.1, x += kmh / 36) {
      const l = d.active ? null : rideLine('m#0#1', x, m - x, s => d.runS([{ live: true, text: s }]), k => d.has(k))
      if (l) { d.play(l.key, [{ speaker: 'Dan Black', live: true, text: l.text }]); got.push([l.text, t]) }
      if (d.active) { d.tickLive(t); if (!d.active) end = m - x } }
    return { got, end, seen: d.seen() } }
  for (const kmh of [40, 90]) { const r = ride(2600, kmh)
    ok(r.got.length === RIDE_AT.length && DLG.RIDE.some(s => s.join() === r.got.map(g => g[0]).join()) && r.got.every((g, i) => !i || g[1] - r.got[i - 1][1] > 15) && r.end >= 170, `ride: at ${kmh} km/h all three lines, spaced, over ${r.end?.toFixed(0)} m before the stop`)
    ok(!ride(2600, kmh, r.seen).got.length, `ride: at ${kmh} km/h a resume says none again`) }
  ok(ride(250, 60).got.length === 0 && !/your pick/.test(readFileSync(new URL('../data/offers.js', import.meta.url), 'utf8')), 'ride: a hop says nothing, and nobody offers a pick there is not')
  ok(/!_beatsOn\(\) \|\| missionSystem\.state !== 'running'[^\n]*dialogueSystem\.active \|\| _tutQueue\.length \|\| vehicleState\.parked \|\| _winOpen\(\)/.test(mainSrc), 'main.js: a passenger never talks over a card, a menu or a result')
  // the bed: every courier thing shows something, nothing shows twice, all of it stands inside the walls
  const drop = (t, x = {}) => smallLoad({ family: t.family, thingId: t.id, load: t.load, loose: t.loose, targets: t.targets, passenger: t.passenger, massKg: t.massKg?.[1] ?? t.massKg, ...x }, 0)
  ok(THINGS.every(t => !!drop(t, { bundles: t.family === 'haul' ? 5 : null })[0] === (t.family === 'delivery' && !t.loose && !t.passenger || t.family === 'papers')), 'bed: a courier job shows a parcel, and no job with a load of its own, or a passenger, does')
  const four = { family: 'delivery', thingId: 'takeout', massKg: 4, legs: [1, 2, 3, 4] }
  ok(smallLoad(four, 0).join() === 'bag,4' && smallLoad(four, 3).join() === 'bag,1' && smallLoad({ ...four, legs: null }, 0)[1] === 2 && smallLoad({ ...four, thingId: 'rope', fetch: true, legs: [1, 2] }, 0)[1] === 0 && smallLoad({ ...four, thingId: 'rope', fetch: true, legs: [1, 2] }, 1)[1] === 1, 'bed: one bag a stop, one fewer after each, two for one door as its card says; a fetch once it is picked up')
  for (const [k, p] of Object.entries(PARCELS)) ok((!p.model || !!PROP_MODELS[p.model]) && parcelSpots(bed, p.size, k === 'large' ? 1 : 4).every(([x, , z]) => Math.abs(x) + p.size[0] / 2 < bed.innerHalfW && z + p.size[2] / 2 < bed.tailZ
    && (Math.abs(x) + p.size[0] / 2 < bed.wheelhouseHalfW || z + p.size[2] / 2 < bed.archZ0)), `bed: ${k === 'large' ? 'one' : 'four'} of '${k}' inside the walls, clear of the wheelhouses`) }

// 8. EVERY STOP RESUMES. A card plays once, so a save taken at one (or R, or a screen closed) can bring its stop back with the
//    card gone. Two rules hold that: a lesson still waiting for its action is saved as not heard (dialogue.js seen), and the
//    step with no card up allows the locked action its stop still needs (betweenFor). Quitting in the camp lesson and at the
//    flat were dead ends without them.
{ const lessons = [...Object.entries(DLG.TUT), [DLG.DLG.larryPack, DLG.LARRY_PACK]].filter(([, cs]) => cs.some(c => c.until))
  for (const [key, cs] of lessons) {
    const d = new DialogueSystem(DLG.PHONE); d.play(key, cs)
    while (d.active) { const waits = d._queue.slice(d._i).some(c => c.until)
      ok(d.has(key) && d.seen().includes(key) === !waits, `resume: ${key} card ${d.progress().n} is saved as ${waits ? 'not heard: its lesson is still to do' : 'heard'}`)
      d.advance() }
    ok(d.seen().includes(key), `resume: ${key}, done, is saved as heard`)
  }
  // The lessons that unlock a LOCKED action, each with its stop and that very card already heard.
  const AT = { 'tut-flat': { stop: 'home', flat: true }, 'tut-damage': { stop: 'home', flat: true }, 'tut-spareflat': { stop: 'home', flat: true },
    'tut-ranch': { stop: 'camp' }, 'tut-campmade': { stop: 'camp', camped: true } }
  const FREE = { [DLG.DLG.larryPack]: 'the pin is a map lesson: the drive goes on without it', 'tut-breakfast': 'eating at her table is no gate: the morning goes on' }
  const order = Object.keys(DLG.TUT), path = ['tut-ranch', 'tut-campmade', 'tut-flat', 'tut-damage', 'tut-spareflat']
  for (const [key, cs] of lessons) {
    const acts = cs.filter(c => c.until).flatMap(c => c.allow).filter(a => LOCKED.includes(a))
    if (!acts.length || FREE[key]) continue
    ok(!!AT[key] && order.includes(key), `resume: ${key} unlocks ${acts}: name its stop here`)
    const heard = path.slice(0, path.indexOf(key) + 1), s = betweenFor({ ...AT[key], has: k => heard.includes(k) })
    for (const a of acts) ok(allows(a, s), `resume: ${key} heard and gone, its stop still allows '${a}'`)
  }
  // FEAT-424: THE FLAT IS NEVER A DEAD END. From every place a truck can be when it is owed (camped, a camp card open, the shop
  // open, nothing open), under every card of the lesson and between them, what stands in front can be put away and the lesson's
  // own control is live. The camp card was the dead end: the pad has no B menu over it, and only "break camp" gives it back.
  { const F = ['tut-flat', 'tut-damage', 'tut-spareflat'], act = ['damage screen', 'damage screen', 'recovery']
    const back = (z) => el('', [z], ['[data-act="close"]'])
    const PLACES = { 'nothing open': [], 'a made camp': [el('cp-break', ['#camp-panel'])], 'a site not made yet': [el('cp-cancel', ['#camp-panel'])], 'the shop open': [back('#svc-screen')], 'the inventory open': [back('#inv-screen')], 'the damage screen open': [back('#dmg-screen')] }
    for (const [place, ways] of Object.entries(PLACES)) F.forEach((k, n) => {
      const heard = F.slice(0, n + 1), btw = betweenFor({ stop: 'home', flat: true, place: false, camped: place === 'a made camp', has: q => heard.includes(q) })
      for (const [when, s] of [['up', stepFor(DLG.TUT[k][0], btw)], ['gone', btw]])
        ok(allows(act[n], s) && ways.every(w => allowsEl(w, s)), `the flat, ${place}, ${k} ${when}: the way out and '${act[n]}' are both live`)
    })
    ok(/_flatOwed\(\) && !_eveTowed\) \|\| recoveryCard/.test(mainSrc) && /pump = island && !_flatOwed\(\)/.test(mainSrc), 'the flat, on a place\'s ground: the tow and the damage screen are still there') }
  const flat = betweenFor({ stop: 'home', flat: true, has: k => k !== 'tut-spareflat' })
  ok(allowsEl(fit, flat) && !allowsEl(swap, flat) && !allows('recovery', flat), 'resume at the flat: the spare can be fitted, the swap and the tow stay locked')
  const eat = betweenFor({ stop: 'camp', camped: true, has: () => true }), hunt = betweenFor({ stop: 'camp', has: () => true })
  ok(allowsEl(nuts, eat) && allowsEl(el('cp-item', ['#camp-panel']), eat), 'resume at the made camp: the peanuts can be eaten')
  ok(allows('camp', hunt) && !allows('inventory', hunt), 'R while camped: the camp can be made again')
  ok(!allows('camp', betweenFor({ stop: 'camp', has: () => false })), 'before her call at the ranch Z stays locked')
  ok(betweenFor({ stop: 'home', flat: true, place: true, has: () => true }) === BETWEEN, 'towed to the shop: its buttons are free, on a resume too')
  ok(allows('recovery', betweenFor({ stop: 'home', flat: true, has: () => true })), 'the flat owed off the shop\'s ground: the tow is open')
  ok(/eve: \{ pump: [^\n]*flat: _eveFlat, towed: _eveTowed, spare: _eveSpare, momOwes: _momOwes \}/.test(main) && /_eveFlat = s\.eve\.flat; _eveTowed = s\.eve\.towed/.test(main)
    && /if \(_eveTowed && _flatOwed\(\)\) _towOwed = true/.test(main) && /\n  if \(_flatOwed\(\)\) _tut\('tut-flat'\)/.test(main), 'main.js: the worst day\'s flags ride the save (no second flat, no lost pump), and the flat\'s card is not tied to the bang')
  ok(/_campUi = \{ mode: 'camp', site, moms: false, fireOut: s\.camp\.fireOut \}/.test(main), 'main.js: a made camp comes back with its card, so its bench can be un-dug') }

console.log(fails ? `tut-gate: ${fails} FAIL` : `tut-gate: PASS (${steps} steps)`)
process.exit(fails ? 1 : 0)
