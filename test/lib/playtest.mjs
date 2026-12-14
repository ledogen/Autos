// test/lib/playtest.mjs — FEAT-400: the playtest capture's pure parts. The harness plays a new player's first hour through
// the game's own UI and acts only on what the screen says; where it needs anything the screen does not show, it says so
// (a `hiddenKnowledge` event). test/autoplay.mjs --playtest drives it.
//   visibleBlocks  the on-screen text extractor (runs IN THE PAGE via .toString(); a fake DOM checks it here)
//   keyPlan        the keys a card names, in order, held or tapped
//   decide         the next action from one screen snapshot (what is up, what is ringed, what the card says)
//   tutorialWords / worldTotals  the summary's tutorial line, and the world's km + mean speed with the tutorial's drive in them
//   createTimeline timeline.jsonl's writer: one line per frame or event
// PURE: no browser, no files. `node test/lib/playtest.mjs` runs the self-check.

/**
 * Every visible string under `root`, one per text block: an element with its own text gives its whole VISIBLE text
 * (hidden children skipped: the pad's halves of a card, a card's words still streaming in) and is not descended
 * further; one without descends. `vis(el)` says whether an element shows. Self-contained: it is injected into the page.
 */
export function visibleBlocks (root, vis) {
  // An element is a block of text when it has text of its own or inline children (a card streams its words in as one
  // <span> each: the card is one string, not one per word); it is read whole and not descended further.
  const out = [], skip = /^(SCRIPT|STYLE|CANVAS|svg|NOSCRIPT|TEMPLATE)$/, inline = /^(SPAN|B|I|EM|STRONG|A|KBD|SMALL|SUB|SUP|BR|U|MARK|CODE)$/
  // Sibling fields are separate words: "$34.38" and "1.5 / 6 good deeds" are two spans, not "$34.381.5 / 6 good deeds" (run 2 fix 18).
  const text = n => n.nodeType === 3 ? n.data : n.nodeType === 1 && !skip.test(n.tagName) && vis(n)
    ? [...n.childNodes].reduce((a, c, i, all) => { const t = text(c); return a + ((c.nodeType === 1 || all[i - 1]?.nodeType === 1) && a && t && !/\s$/.test(a) && !/^\s/.test(t) ? ' ' : '') + t }, '') : ''   // run 3 fix 17: also text AFTER an element ("Esc" + "back": a keycap and its label)
  const walk = el => {
    if (skip.test(el.tagName) || !vis(el)) return
    if ([...el.childNodes].some(c => c.nodeType === 3 ? c.data.trim() : inline.test(c.tagName))) {
      const t = text(el).replace(/\s+/g, ' ').trim()
      if (t && out[out.length - 1] !== t) out.push(t)
      return
    }
    for (const c of el.childNodes) if (c.nodeType === 1) walk(c)
  }
  walk(root)
  return out
}

/** CDP keys by the label the game prints on a keycap. Letters map themselves. */
export const KEYS = {
  Space: { key: ' ', code: 'Space', vk: 32 }, Enter: { key: 'Enter', code: 'Enter', vk: 13 }, Esc: { key: 'Escape', code: 'Escape', vk: 27 },
  Tab: { key: 'Tab', code: 'Tab', vk: 9 }, '↑': { key: 'ArrowUp', code: 'ArrowUp', vk: 38 }, '↓': { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  '←': { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, '→': { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
}
export const keyOf = label => KEYS[label] ?? (/^[A-Za-z]$/.test(label) ? { key: label.toLowerCase(), code: `Key${label.toUpperCase()}`, vk: label.toUpperCase().charCodeAt(0) } : null)

/** The keys a card names, in reading order: { label, hold } ("Hold I to turn the key" holds I). Labels that are no key
 *  (a word in the key colour: "Park", "inventory") come back with key: null, so the caller can act on the word. */
export function keyPlan (text, labels) {
  const out = []
  let from = 0
  for (const label of labels) {
    const at = text.indexOf(label, from)
    const before = text.slice(Math.max(0, (at < 0 ? from : at) - 12), at < 0 ? from : at)
    out.push({ label, hold: /\bhold\s*$/i.test(before), key: !!keyOf(label) })
    if (at >= 0) from = at + label.length
  }
  return out
}

/** The words the decider reads a target slider value from: "slide it until it reads wake 6 am" → "wake 6 am". */
export const slideTarget = text => /reads\s+(wake [^.,:]+?)(?:,|\.|:|\s+then\b|$)/i.exec(text ?? '')?.[1] ?? null

// Buttons that carry a screen's main action once its choice is made (a selected slot's use, the picker's do, the tow's
// confirm, an offer's accept): pressed when nothing on the card names anything else.
export const CONFIRM = ['use', 'action', 'pick-do', 'towGo', 'accept', 'continue']

/** The objective's distance in metres, read off the HUD line ("360 ft Drive to Mom's", "1.8 mi Drive …"), or null when none shows. */
export function objectiveLeftM (strings) {
  for (const t of strings ?? []) {
    const m = /^([\d,.]+)\s*(ft|mi|km|m)\s+[A-Za-z]/.exec(t); if (!m) continue
    return +m[1].replace(/,/g, '') * { ft: 0.3048, mi: 1609.34, km: 1000, m: 1 }[m[2]]
  }
  return null
}
/** Farther than this from the objective, a card that says "park" is not yet the moment: the line is driven to its end first (FEAT-400). */
export const PARK_REACH_M = 8   // run 2 fix 1: 30 m parked the truck 21 m short, in the lane; the helper (seatPlace) puts it in the spot from here
/** A stall in the tutorial: reseat on the GPS line while the tries last, the skip only as a last resort (FEAT-400). */
export const stallAction = (gps, reseats, max = 4) => gps && reseats < max ? 'reseat' : 'skip'

/**
 * The next thing to do, from one screen snapshot S (test/autoplay.mjs PT_PAGE read()). Returns { do, …, why } where do is
 * wait | click | key | hold | walk | slide | fill | park | drive | assist | free | stuck. `tried` is the set of action keys already done
 * on this same screen (the caller keys it by S.sig): a candidate already tried is skipped, so a press that did nothing
 * leads to the next one, and to 'stuck' when none is left. Nothing here reads game state the screen does not show,
 * except the few named in `why` (the tutorial's phase, to know the hour has reached free roam).
 */
export function decide (S, tried = new Set()) {
  if (S.loading) return { do: 'wait', why: 'a loading screen' }
  if (S.live === false && !S.title && !S.dlg && !S.tutCard) return { do: 'wait', why: 'the run is not live yet' }
  if (S.title === 'root') return pick([btn(S, /^new game$/i)], tried, 'the title screen: new game')
  if (S.title === 'setup') return pick([btn(S, /^start$/i)], tried, 'the new-game page: start (the seed left blank: random)')
  if (S.tutCard?.length) return pick([btn({ buttons: S.tutCard }, /play/i)], tried, 'the tutorial card: play it (a new player)')
  const d = S.dlg
  if (d && !d.typed) return { do: 'wait', why: 'the card is still typing out' }
  if (d && !d.waits) return { do: 'key', label: 'Enter', why: d.any ? 'the card says press any key' : 'turn the card' }
  // A card that waits for an action, or a screen with a ringed control: the ring first (the lesson's own control), then
  // the keys the card names, then the buttons it names, then a screen's confirm.
  const c = [], text = d?.text ?? ''
  if (d && S.quest) c.push({ do: 'assist', what: 'quest' })   // "park next to it": the marked thing first
  { const left = objectiveLeftM(S.strings)   // "park" with the objective still a distance away: drive the line to its end first (a player rolls on)
    if (/\bpark\b/i.test(text) && S.gps && left != null && left > PARK_REACH_M) c.push({ do: 'drive', text: 'the line to its end' }) }
  if (/\bstop\b|handbrake|\bpark\b/i.test(text) && !S.parked) c.push({ do: 'park' })   // a card that says stop or park: first, or its keys find no screen
  for (const r of S.rings ?? []) {
    if (r.on || r.hint) continue
    if (r.range) c.push({ do: 'slide', i: r.i, text: r.text, target: slideTarget(text || S.lastCard) })
    else if (r.row) c.push({ do: 'walk', label: '↓', text: r.text })   // a list row under a card: the arrows walk to it (a click is the card's)
    else c.push({ do: 'click', i: r.i, text: r.text, ring: true })
  }
  if (d) {
    const rowRing = (S.rings ?? []).some(r => r.row)   // run 3 fix 9: also once the row is ON: the card's arrows would walk off it
    for (const k of keyPlan(text, d.keys ?? [])) {
      if (k.key && /^[↑↓]$/.test(k.label) && rowRing) continue   // the arrows walk to the ringed row: that is the walk above
      if (k.key) c.push({ do: k.hold ? 'hold' : 'key', label: k.label })
      else if (/^park$/i.test(k.label)) c.push({ do: 'park' })
    }
  }
  const said = (text || S.lastCard || '').toLowerCase()
  for (const b of S.buttons ?? []) if (b.text.length >= 3 && said.includes(b.text.toLowerCase())) c.push({ do: 'click', i: b.i, text: b.text, named: true })
  if (S.screens?.includes('recovery-card')) for (const b of S.buttons ?? []) if (/^tow/.test(b.act ?? '')) c.push({ do: 'click', i: b.i, text: b.text })   // the card's choices: a tow
  for (const b of S.buttons ?? []) if (CONFIRM.includes(b.act)) c.push({ do: 'click', i: b.i, text: b.text })
  const r = pick(c, tried, d ? 'the card asks for this' : 'the ringed or named control')
  if (r.do !== 'stuck' || d) return r   // a card that waits and nothing left to try is stuck; otherwise the HUD's own asks below
  // No card asks anything. What the HUD puts up: an offer, a pump's hold-and-pay, a park prompt in reach.
  if (S.offer && S.tut?.phase !== 'free') { const a = (S.buttons ?? []).find(b => b.act === 'accept'); if (a) return pick([{ do: 'click', i: a.i, text: a.text }], tried, 'the offer card') }
  { const m = /\bhold\s+(\S+)\s/i.exec(S.toast ?? ''); if (m && keyOf(m[1])) return pick([{ do: 'hold', label: m[1] }], tried, 'the prompt: ' + S.toast) }   // "hold I to start the truck"
  if (S.pump) return pick([{ do: 'fill', label: 'F' }, { do: 'key', label: 'Space' }], tried, 'the pump: hold F, then the handbrake off pays')
  if (/\bpump\b/i.test(S.lastCard ?? '') && !S.pump && S.tut?.stop === 'pump') return pick([{ do: 'assist', what: 'pump' }], tried, 'the card said pull up at a pump')
  if (S.prompt && /\bpark\b/i.test(S.prompt) && !S.parked) return pick([{ do: 'park' }], tried, 'the park prompt: ' + S.prompt)
  if (S.screens?.includes('camp-panel')) { const b = (S.buttons ?? []).find(x => /^make camp/i.test(x.text)); if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'the camp card offers "make camp": the one live button') }   // run 3 fix 4
  if (S.campRow && S.tut?.stop === 'camp' && !S.screens?.length && !tried.has(akey({ do: 'assist', what: 'campsite' }))) return pick([{ do: 'assist', what: 'campsite' }], tried, 'the camp hunt')   // run 3 fix 3: before the GPS line, which won and left toCampsite unrun
  if (S.gps && S.screens?.includes('camp-panel')) { const b = (S.buttons ?? []).find(x => /break camp/i.test(x.text)); if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'camp is done and the line goes on') }
  if (S.tut?.phase === 'free') return { do: 'free', why: 'the tutorial is over (free roam)' }
  // A screen open and nothing on it asked for: its own back button (never a bare Esc: on a card it opens the pause menu)
  if (S.screens?.length) { const b = (S.buttons ?? []).find(x => x.act === 'close'); if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'a screen is open and nothing on it is asked for: its back button') }
  if (S.gps) return pick([{ do: 'drive' }], tried, 'the GPS line')
  if (S.quest) return pick([{ do: 'assist', what: 'quest' }], tried, 'the quest mark')
  return { do: 'stuck', why: 'nothing on screen says what to do' }
}
function btn (S, re) { const b = (S.buttons ?? []).find(x => re.test(x.text)); return b && { do: 'click', i: b.i, text: b.text } }
const akey = a => [a.do, a.label ?? '', a.text ?? '', a.what ?? ''].join(':')
function pick (cands, tried, why) {
  const a = cands.filter(Boolean).find(x => !tried.has(akey(x)))
  return a ? { ...a, key: akey(a), why } : { do: 'stuck', why: `${why}: every way was tried` }
}

/** A held key lets go when the screen has answered (the card turned, the engine caught: `s` differs from `s0`), held at
 *  least `minMs` the way a hand does, and at most `maxMs`. M is the skip's fixed 1.3 s hold (held longer it means nothing more). */
export function holdDone (label, t, s0, s, { minMs = 1000, maxMs = 6000 } = {}) {
  if (/^m$/i.test(label)) return t >= 1300
  return t >= maxMs || (t >= minMs && s !== s0)
}

/** The input in human words, for the timeline. */
export function inWords (a) {
  if (a.do === 'click') return `clicked "${a.text}"`
  if (a.do === 'key') return a.label === 'Enter' ? 'pressed Enter' : `pressed ${a.label}`
  if (a.do === 'hold') return `held ${a.label}`
  if (a.do === 'fill') return `held ${a.label} until the pump stopped`
  if (a.do === 'walk') return `pressed ${a.label} until "${a.text}" was picked`
  if (a.do === 'slide') return `slid "${a.text}"${a.target ? ` until it read "${a.target}"` : ''}`
  if (a.do === 'park') return 'stopped and set the handbrake (Space)'
  if (a.do === 'drive') return 'drove along the GPS line'
  return a.do
}

/**
 * timeline.jsonl: one line per frame or event. `write(line)` appends the JSON text; `now()` gives ms. Each line carries the
 * real time (ISO and s since start), the game clock, the frame (or null), the input since the last line in human words,
 * every visible string, the sounds since the last line, the speed and the driver's state; spans carry { span, s }.
 */
export function createTimeline ({ write, now = () => Date.now(), t0 = now() }) {
  let inputs = [], sounds = [], frames = 0
  return {
    input (words) { inputs.push(words) },
    sound (names) { sounds.push(...names) },
    frameName () { return `frames/${String(++frames).padStart(4, '0')}.jpg` },
    line (o, S = null) {
      const t = now()
      const l = { rt: +((t - t0) / 1000).toFixed(1), t: new Date(t).toISOString(), game: S?.clock ?? null, frame: null, ...o,
        input: inputs.length ? inputs : undefined, screen: S?.strings ?? undefined, sounds: sounds.length ? sounds : undefined,
        kmh: S ? Math.round((S.v ?? 0) * 3.6) : undefined, driver: S?.driver }
      inputs = []; sounds = []
      write(JSON.stringify(l))
      return l
    },
    get frames () { return frames },
  }
}

/** Why a frame now: the first screen change worth a picture (a card, a dialogue line, a menu, a prompt, a toast, a load
 *  screen), else null. `a` and `b` are the previous and current snapshots' `marks`. */
/** The tutorial's end as a phrase: how it ended and when (`how` is free | time | stuck, null = never ended). */
export const tutorialWords = t => t.tutorialHow
  ? `the tutorial ${{ free: 'ended (free play reached)', time: 'ran out of time', stuck: 'got stuck' }[t.tutorialHow] ?? t.tutorialHow} after ${t.tutorialS} s`
  : 'the tutorial never finished'
/** The world's km and mean km/h: free play (`r`, the recorder's summary) plus the tutorial's drive (tally.tutorialKm / tutorialDriveS). */
export function worldTotals (r, t) {
  const km = +((r.km ?? 0) + (t.tutorialKm ?? 0)).toFixed(2), s = (r.driveS ?? 0) + (t.tutorialDriveS ?? 0)
  return { km, meanKmh: s > 0 ? +(km / s * 3600).toFixed(1) : null }
}
export function frameWhy (a, b) {
  if (!a) return 'the first screen'
  for (const k of ['loading', 'title', 'dlg', 'menus', 'screens', 'prompt', 'toast', 'want']) if (b[k] && b[k] !== a[k]) return k === 'dlg' ? 'dialogue line' : k === 'want' ? b.want.replace(/ #\d+$/, '') : k   // want: a frame the page asked for
  return null
}

// ── self-check ──────────────────────────────────────────────────────────────────────────────────────────────────────────
if (typeof process !== 'undefined' && process.argv[1]?.endsWith('playtest.mjs') && import.meta.url.endsWith('lib/playtest.mjs')) {
  const fails = []
  const ok = (c, m) => { if (!c) fails.push(m) }
  // a fake DOM: elements { tagName, hidden, childNodes }, text nodes { nodeType 3, data }
  const T = data => ({ nodeType: 3, data })
  const E = (tagName, kids = [], hidden = false) => ({ nodeType: 1, tagName, hidden, childNodes: kids })
  const card = E('DIV', [E('DIV', [T('Mom')]), E('DIV', [T('And honey — the truck won\'t start itself. '),
    E('SPAN', [T('Hold '), E('SPAN', [T('I')])]), E('SPAN', [T('Hold '), E('SPAN', [T('Y')])], true), T(' to turn the key.')]),
    E('DIV', [T('3 / 5')])])
  const root = E('BODY', [E('DIV', [E('BUTTON', [T('start')]), E('BUTTON', [T('  back ')])]), E('DIV', [T('secret')], true), E('SCRIPT', [T('x=1')]), card,
    E('DIV', [E('SPAN', [T('Hel')]), E('SPAN', [T('lo')], true)]),
    E('DIV', [E('SPAN', [T('Ring ')]), E('SPAN', [T('ring ')]), E('SPAN', [T('ring')])])])
  const vis = el => !el.hidden
  const b = visibleBlocks(root, vis)
  ok(JSON.stringify(b) === JSON.stringify(['start', 'back', 'Mom', 'And honey — the truck won\'t start itself. Hold I to turn the key.', '3 / 5', 'Hel', 'Ring ring ring']), 'visibleBlocks: ' + JSON.stringify(b))
  // keyPlan
  ok(JSON.stringify(visibleBlocks(E('BODY', [E('DIV', [E('SPAN', [T('$34.38')]), E('SPAN', [T('1.5 / 6 good deeds')]), E('SPAN', [T('Day 3')])])]), vis)) === JSON.stringify(['$34.38 1.5 / 6 good deeds Day 3']), 'visibleBlocks: sibling fields get a space')
  ok(JSON.stringify(visibleBlocks(E('BODY', [E('DIV', [E('SPAN', [T('Esc')]), T('back')]), E('DIV', [E('SPAN', [T('J')]), E('SPAN', [T('Abandon job')]), T('now')])]), vis)) === JSON.stringify(['Esc back', 'J Abandon job now']), 'run 3 fix 17: a keycap and the text after it get a space')
  const kp = keyPlan('And honey — the truck won\'t start itself. Hold I to turn the key.', ['I'])
  ok(kp.length === 1 && kp[0].hold && kp[0].key, 'keyPlan hold: ' + JSON.stringify(kp))
  const kp2 = keyPlan('There\'s the station. Walk the list to it with ↑ ↓ and drop a waypoint on it: N.', ['↑', '↓', 'N'])
  ok(kp2.map(k => k.label + (k.hold ? '!' : '')).join() === '↑,↓,N', 'keyPlan order: ' + JSON.stringify(kp2))
  ok(!keyPlan('Park next to it and press G', ['Park', 'G'])[0].key && keyPlan('Park next to it and press G', ['Park', 'G'])[1].key, 'keyPlan words')
  ok(slideTarget('Set your alarm clock for 6 am: pick sleep and slide it until it reads wake 6 am, then sleep.') === 'wake 6 am', 'slideTarget')
  ok(keyOf('↓').key === 'ArrowDown' && keyOf('g').code === 'KeyG' && keyOf('Park') === null, 'keyOf')
  // decide: the title, the card, a waiting card's key, a ring, the arrows skipped for a ringed row, tried → next → stuck
  const base = { buttons: [], rings: [], strings: [] }
  ok(decide({ ...base, loading: true }).do === 'wait', 'loading waits')
  ok(decide({ ...base, live: false, tut: { phase: 'free' } }).do === 'wait', 'not live yet: no free roam')
  ok(decide({ ...base, title: 'root', buttons: [{ i: 0, text: 'continue' }, { i: 1, text: 'new game' }] }).i === 1, 'title → new game')
  ok(decide({ ...base, tutCard: [{ i: 3, text: 'skip' }, { i: 4, text: 'play the tutorial' }] }).i === 4, 'tutorial card → play')
  ok(decide({ ...base, dlg: { typed: false } }).do === 'wait', 'typing waits')
  ok(decide({ ...base, dlg: { typed: true, waits: false, any: true } }).label === 'Enter', 'a card turns on Enter')
  const key = decide({ ...base, dlg: { typed: true, waits: true, text: 'And honey — Hold I to turn the key.', keys: ['I'] } })
  ok(key.do === 'hold' && key.label === 'I', 'the key card holds I: ' + JSON.stringify(key))
  const wp = { ...base, dlg: { typed: true, waits: true, text: 'There\'s the station. Walk the list to it with ↑ ↓ and drop a waypoint on it: N.', keys: ['↑', '↓', 'N'] }, rings: [{ i: 7, text: 'Gas station', row: true }] }
  const w1 = decide(wp)
  ok(w1.do === 'walk' && w1.label === '↓', 'the ringed row first: ' + JSON.stringify(w1))
  const w2 = decide(wp, new Set([w1.key]))
  ok(w2.do === 'key' && w2.label === 'N', 'then N (the arrows skipped): ' + JSON.stringify(w2))
  ok(decide(wp, new Set([w1.key, w2.key])).do === 'stuck', 'all tried → stuck')
  const sl = decide({ ...base, dlg: { typed: true, waits: true, text: 'Set your alarm for 6 am: pick sleep and slide it until it reads wake 6 am, then sleep.', keys: [] },
    rings: [{ i: 1, text: 'sleep' }, { i: 2, text: '8 h', range: true }], buttons: [{ i: 1, text: 'sleep' }] }, new Set(['click::sleep:']))
  ok(sl.do === 'slide' && sl.target === 'wake 6 am', 'the slider: ' + JSON.stringify(sl))
  ok(decide({ ...base, dlg: { typed: true, waits: true, text: 'Fill the bar, then park and make camp.', keys: [] }, parked: true, buttons: [{ i: 9, text: 'make camp' }] }).i === 9, 'a button the card names')
  ok(decide({ ...base, prompt: 'park Space · park to use the pump', parked: false }).do === 'park', 'the park prompt parks')
  const flat = decide({ ...base, dlg: { typed: true, waits: true, text: 'That\'s a flat, honey. Pull over, come to a full stop, set the handbrake, and press V to look at it.', keys: ['V'] }, rings: [{ i: 1, text: '', hint: true }, { i: 2, text: 'V' }] })
  ok(flat.do === 'park', 'the flat: stop first: ' + JSON.stringify(flat))
  ok(decide({ ...base, dlg: { typed: true, waits: true, text: 'Park next to it and press G', keys: ['Park', 'G'] }, quest: true }).what === 'quest', 'the pack: drive up first')
  const rec = { ...base, screens: ['recovery-card'], buttons: [{ i: 4, text: 'call it a night', act: 'close' }, { i: 5, text: 'tow to the auto shop', act: 'towShop' }] }
  ok(decide(rec).i === 5, 'the recovery card: the tow')
  ok(decide({ ...base, lastCard: 'pull up at a pump and fill her up', tut: { stop: 'pump' }, prompt: 'park Space · park to shop' }).what === 'pump', 'pull up at a pump')
  // every named control tried and no card: the HUD's own asks still come (the line)
  ok(decide({ ...base, lastCard: 'then sleep', buttons: [{ i: 1, text: 'sleep' }], gps: true }, new Set(['click::sleep:'])).do === 'drive', 'tried named buttons fall through to the line')
  // FEAT-400 fix 2: Mom's card says park while the objective is 360 ft away: drive; near the end: park; retried drive is a new key per call
  const mom = (d) => ({ ...base, gps: true, strings: [d + " Drive to Mom's"], dlg: { typed: true, waits: true, text: 'Park next to the house.', keys: ['Park'] } })
  ok(decide(mom('360 ft')).do === 'drive' && decide({ ...mom('360 ft'), parked: true }).do === 'drive' && decide(mom('1.8 mi')).do === 'drive', 'park card far: drive')
  ok(decide(mom('20 ft')).do === 'park' && decide(mom('60 ft')).do === 'drive' && PARK_REACH_M < 12 && decide({ ...mom('360 ft'), gps: false }).do === 'park', 'park card near or no line: park')
  ok(Math.round(objectiveLeftM(['x', '360 ft Drive to Mom\'s'])) === 110 && objectiveLeftM(['1.8 mi Drive to Mom\'s']) > 2800 && objectiveLeftM(['Day 0, 7 am']) === null, 'objectiveLeftM')
  ok(stallAction(true, 3) === 'reseat' && stallAction(true, 4) === 'skip' && stallAction(false, 0) === 'skip', 'stallAction: bounded reseats, then the skip')
  ok(decide({ ...base, pump: true }).do === 'fill', 'the pump fills')
  ok(decide({ ...base, toast: 'hold I to start the truck', gps: true }).label === 'I', 'the ignition prompt holds I')
  ok(decide({ ...base, gps: true }).do === 'drive', 'a line → drive')
  ok(decide({ ...base, gps: true, campRow: true, tut: { stop: 'camp' } }).what === 'campsite', 'run 3 fix 3: the camp hunt wins over the GPS line')
  ok(decide({ ...base, gps: true, campRow: true, tut: { stop: 'camp' } }, new Set(['assist:::campsite'])).do === 'drive', 'the hunt tried: the line')
  ok(decide({ ...base, screens: ['camp-panel'], campRow: true, tut: { stop: 'camp' }, buttons: [{ i: 5, text: 'make camp · 30 min' }, { i: 6, text: 'back' }] }).i === 5, 'run 3 fix 4: an open camp card: make camp')
  const rowOn = { ...base, dlg: { typed: true, waits: true, text: 'Press N on the row.', keys: ['↓', 'N'] }, rings: [{ i: 2, text: 'row', row: true, on: true }] }
  ok(decide(rowOn).label === 'N', 'run 3 fix 9: the row is on: no arrow, N')
  ok(decide({ ...base, tut: { phase: 'free' } }).do === 'free', 'free roam')
  // never a bare Esc: an open screen with nothing asked takes its back button, and without one nothing
  const scr = decide({ ...base, screens: ['inv-screen'], buttons: [{ i: 3, text: 'Esc back', act: 'close' }] })
  ok(scr.do === 'click' && scr.i === 3, 'an open screen: its back button: ' + JSON.stringify(scr))
  ok(decide({ ...base, screens: ['inv-screen'] }).do === 'stuck', 'an open screen without a back button: no Esc')
  const waitCard = { ...base, dlg: { typed: true, waits: true, text: 'Hold I to turn the key.', keys: ['I'] } }
  ok(decide(waitCard, new Set([decide(waitCard).key])).do === 'stuck', 'a waiting card, its key tried: stuck, not Esc')
  // the hold: the key card's I is held past the crank (cranking is no answer: s carries only the card and "running")
  ok(!holdDone('I', 250, 'card|off', 'card|off') && !holdDone('I', 600, 'a', 'b') && holdDone('I', 1000, 'a', 'b') && holdDone('I', 6000, 'a', 'a'), 'holdDone min/max')
  ok(!holdDone('M', 1000, 'a', 'b') && holdDone('M', 1300, 'a', 'a'), 'holdDone M')
  ok(decide({ ...base }).do === 'stuck', 'nothing → stuck')
  // the timeline: inputs and sounds land on the next line only, rt counts from t0, the frame names count up
  const lines = []
  let clock = 1000
  const tl = createTimeline({ write: l => lines.push(JSON.parse(l)), now: () => clock, t0: 1000 })
  tl.input('pressed Enter'); tl.sound(['handbrake/pull'])
  clock = 2500; const f = tl.frameName()
  tl.line({ ev: 'frame', frame: f, why: 'dialogue line' }, { strings: ['Mom', 'Hi'], v: 10, clock: 'Day 0, 7 am', driver: 'parked' })
  tl.line({ ev: 'hiddenKnowledge', what: 'x' })
  ok(lines[0].rt === 1.5 && lines[0].frame === 'frames/0001.jpg' && lines[0].input[0] === 'pressed Enter' && lines[0].sounds[0] === 'handbrake/pull' && lines[0].kmh === 36 && lines[0].game === 'Day 0, 7 am', 'timeline line 1: ' + JSON.stringify(lines[0]))
  ok(!lines[1].input && !lines[1].sounds && lines[1].ev === 'hiddenKnowledge', 'timeline line 2: ' + JSON.stringify(lines[1]))
  ok(frameWhy({ want: 'x #1' }, { want: 'the result card #2' }) === 'the result card' && frameWhy({ want: 'x #1' }, { want: 'x #1' }) === null, 'frameWhy: a page-asked frame')
  ok(frameWhy(null, {}) === 'the first screen' && frameWhy({ dlg: 'a' }, { dlg: 'b' }) === 'dialogue line' && frameWhy({ dlg: 'a' }, { dlg: 'a' }) === null && frameWhy({ menus: 'map' }, { menus: '' }) === null, 'frameWhy')
  ok(tutorialWords({ tutorialHow: 'free', tutorialS: 504 }) === 'the tutorial ended (free play reached) after 504 s' && /ran out of time after 30 s/.test(tutorialWords({ tutorialHow: 'time', tutorialS: 30 })) && /got stuck after 9 s/.test(tutorialWords({ tutorialHow: 'stuck', tutorialS: 9 })) && tutorialWords({}) === 'the tutorial never finished', 'tutorialWords')
  const wt = worldTotals({ km: 0, driveS: 0 }, { tutorialKm: 2.9, tutorialDriveS: 360 })
  ok(wt.km === 2.9 && wt.meanKmh === 29 && worldTotals({ km: 1, driveS: 120 }, { tutorialKm: 1, tutorialDriveS: 120 }).meanKmh === 30 && worldTotals({ km: 0, driveS: 0 }, { tutorialKm: 0, tutorialDriveS: 0 }).meanKmh === null, 'worldTotals: ' + JSON.stringify(wt))
  console.log(fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'PASS'); process.exit(fails.length ? 1 : 0)
}
