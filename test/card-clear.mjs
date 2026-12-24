// test/card-clear.mjs — BUG-342 (owner, 2026-12-24: at the burger joint "Lizzie Adler said, 'Thanks kid, come again' and I can't even clear
// that card"). Two rules, on main.js's OWN code (cut out of the file, run here with stand-ins round it) and the real gamepad.js:
//   1. a live dialogue card is cleared by the button it prints, on the keyboard and on the pad, whatever is open over the truck;
//   2. a line said in person is said where it was cued, or not at all: a shopkeeper's only beside that shop's screen.
//   node test/card-clear.mjs            CARD_MAIN=<an older main.js>: what that build did (never fails)
import { readFileSync } from 'node:fs'
import { DialogueSystem } from '../src/dialogue.js'
import { shopBeat } from '../src/story-beats.js'
import { PHONE, BEATS } from '../data/dialogue.js'

let fails = 0
const ok = (c, msg) => { console.log(`  [${c ? ' ok ' : 'FAIL'}] ${msg}`); if (!c) fails++ }
const src = readFileSync(process.env.CARD_MAIN ?? new URL('../src/main.js', import.meta.url), 'utf8')
const cut = (from, to) => { const i = src.indexOf(from), j = src.indexOf(to, i); if (i < 0 || j < 0) throw new Error(`main.js: no "${from}" … "${to}"`); return src.slice(i, j) }

// ── stand-ins: a page that hands a key to window's capture listeners, then document's, and a pad with 17 buttons ──
const caps = { win: [], doc: [] }
let fell = []   // keys nobody stopped: they reach the screen or the truck
const press = (key) => {
  const e = { key, repeat: false, stopped: false, preventDefault () {}, stopPropagation () { this.stopped = true }, stopImmediatePropagation () { this.stopped = true } }
  for (const f of [...caps.win, ...caps.doc]) if (!e.stopped) f(e)
  if (!e.stopped) fell.push(key)
}
globalThis.KeyboardEvent = class { constructor (type, o) { Object.assign(this, o, { type }) } }
const el = { dispatchEvent: (e) => { if (e.type === 'keydown') press(e.key) }, classList: { toggle () {}, contains: () => false }, addEventListener () {}, style: {} }
globalThis.document = { activeElement: el, body: el, addEventListener (t, f, o) { if (t === 'keydown' && o?.capture) caps.doc.push(f) }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }
globalThis.window = { addEventListener (t, f, o) { if (t === 'keydown' && o === true) caps.win.push(f) } }
let frame = null
globalThis.requestAnimationFrame = (f) => { frame = f }
const gp = { mapping: 'standard', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [gp] }, configurable: true })
const { pad, PAD_PARAMS, PAD_LAYOUTS, cardButton } = await import('../src/gamepad.js')
const poll = () => { const f = frame; frame = null; f?.() }
const BTN = { A: 0, B: 1, RB: 5 }
const tap = (name) => { for (const pressed of [true, false]) { gp.buttons[BTN[name]] = { pressed, value: +pressed }; poll() } }

// ── main.js's own card code ──
const dialogueSystem = new DialogueSystem(PHONE)
const W = { shop: null, mission: 'idle', gear: false }
dialogueSystem.covered = () => ['offer', 'done'].includes(W.mission)
const env = {
  dialogueSystem, pad, cardButton, BEATS, TUT: {}, document: globalThis.document, window: globalThis.window,
  serviceScreen: { get isOpen () { return !!W.shop } }, missionSystem: { get state () { return W.mission } }, damageModel: { get manualBox () { return W.gear } },
  _dlgFill: () => false, _renderDialogue () {}, _tutDrive: () => false, _inTutorial: () => false, _heldPause: () => false, storySystem: { isEntering: () => false, isActive: () => true },
  _beatsOn: () => true, personLabel: (p) => p, offerBoard: { people: (id) => [`the keeper of ${id}`] }, economySystem: {}, TUT_TOPUP: 0,
}
const api = new Function(...Object.keys(env), `let _servicePoi = null, _pauseOpen = false, _cardHold = false; const _tutQueue = []
${cut('pad.cardHolds = ', '\nlet _padReticle')}
${src.includes('// BUG-342: Esc (') ? cut('// BUG-342: Esc (', '// Press-any-key advances') : ''}
${cut("document.addEventListener('keydown', e => {\n  if (dialogueSystem.waiting) return", '\n// …and a click advances too')}
${cut('function _tut (', '\n/** DEC-359: the action a card')}
${cut('function _shopBeat (', '\n/** The tutorial is over')}
return { at: (p) => { _servicePoi = p }, beat: _shopBeat, poll: _pumpTut, clear: () => { _tutQueue.length = 0 } }`)(...Object.values(env))

// ── 2. the owner's case: an order at the counter, then a job ──
const said = () => { const c = dialogueSystem.current(); return c && !dialogueSystem.waiting ? `${c.speaker}: ${c.text}` : null }
const joint = { id: 'joint', type: 'foodVendor' }, store = { id: 'store', type: 'generalStore' }
const open = (p) => { api.at(p); W.shop = p; W.mission = 'idle' }
/** The second paid order of a run, at the joint. */
const order = () => { api.clear(); dialogueSystem.start(); dialogueSystem.restoreSeen(['beat-order']); open(joint); api.beat(shopBeat([{ m: 'buyAndEat' }], 6, k => dialogueSystem.has(k))) }
const offer = () => { W.shop = null; W.mission = 'offer'; api.poll() }
order(); api.poll()
ok(said() === 'the keeper of joint: Thanks, kid. Come again.', `beside the counter, at the order: ${said()}`)
offer(); W.mission = 'running'; api.poll()
ok(!said(), `cut off by the job card, then the job taken: ${said() ?? 'nothing'}`)
order(); offer(); W.mission = 'idle'; api.poll()
ok(!said(), `checked out on the way to the jobs, then the offer closed: ${said() ?? 'nothing'}`)
order(); offer(); open(store); api.poll()
ok(!said(), `…or the next place's counter: ${said() ?? 'nothing'}`)

// ── 1. every state, every device ──
const STATES = { 'nothing open': {}, 'the shop open': { card: true, shop: true }, 'a camp, damage or inventory card open': { card: true }, 'the map open': { map: true }, 'a card over the map': { card: true, map: true }, 'the pause menu open': { menu: true } }
const live = (n = 1) => { dialogueSystem.start(); dialogueSystem.play(null, Array.from({ length: n }, () => ({ speaker: 'x', live: true, text: 'one' }))); fell = [] }
W.mission = 'idle'
let cases = 0
for (const [name, s] of Object.entries(STATES)) {
  pad.cardActive = () => !!s.card; pad.mapActive = () => !!s.map; pad.menuActive = () => !!s.menu; W.shop = s.shop ? joint : null
  const nav = (e) => { if ((s.card || s.menu) && e.key === 'Enter') { fell.push('Enter'); e.stopPropagation() } }   // menu-nav.js takes Enter for the open screen, on window
  caps.win.unshift(nav)
  const one = (how, go) => { live(); go(); cases++; if (dialogueSystem.active || fell.length) ok(false, `${name}, ${how}: ${dialogueSystem.active ? 'the card stays' : 'the card goes'}${fell.length ? `, and ${fell} works what is under it` : ''}`) }
  live()
  const key = pad.cardUnder?.() ? 'Escape' : 'Enter'
  one(`keyboard ${key}`, () => press(key))
  for (const l of Object.keys(PAD_LAYOUTS)) for (const gear of [false, true]) {
    PAD_PARAMS.padLayout = l; W.gear = gear; live()
    const b = pad.cardUnder ? pad.cardKey() : 'B'
    one(`${l}, ${gear ? 'manual' : 'automatic'}, ${b}`, () => tap(b))
  }
  caps.win.splice(caps.win.indexOf(nav), 1)
}
console.log(`  ${cases} cases of state, layout and gearbox: the printed button clears the card and does nothing else`)
pad.cardActive = pad.mapActive = pad.menuActive = () => false; W.shop = null; PAD_PARAMS.padLayout = 'Professor'; W.gear = true
live(2); tap('B')
ok(dialogueSystem.progress()?.n === 2, 'one press turns one card')
dialogueSystem.start(); dialogueSystem.play(null, [{ speaker: 'x', text: 'held' }]); tap('A')
ok(!dialogueSystem.active, 'a card that holds the game clears too')

// ── DEC-873: on the pause menu the truck is still the pad's: RB is the handbrake in every layout, so "park to save" is done there ──
if (!process.env.CARD_MAIN) {
  dialogueSystem.start(); pad.menuActive = () => true
  for (const l of Object.keys(PAD_LAYOUTS)) {
    PAD_PARAMS.padLayout = l
    pad.menuDrives = () => true; fell = []; tap('RB'); const paused = fell.join()
    pad.menuDrives = () => false; fell = []; tap('RB')
    ok(paused === ' ' && !fell.length, `${l}: RB is the handbrake on the pause menu, and nothing on a menu that holds the truck`)
  }
  ok(/if \(_pauseOpen\) _syncPauseSave\(\)/.test(src) && /const why = live \? _saveExitBlock\(\) : null\n[^\n]*\n  saveBtn\.disabled = !!why/.test(src), 'main.js: save & exit is read again every frame the menu is up')
  ok(src.indexOf("if (e.key === ' ' && _pauseOpen) {") > 0 && src.indexOf("if (e.key === ' ' && _pauseOpen) {") < src.indexOf("if (e.key === ' ' && missionSystem?.state === 'offer')"), 'main.js: Space on the pause menu presses no button and declines no offer behind it')
}

console.log(fails ? `card-clear: ${fails} FAILED` : 'card-clear: ALL OK')
process.exit(fails && !process.env.CARD_MAIN ? 1 : 0)
