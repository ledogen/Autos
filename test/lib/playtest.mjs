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

/** Lane H5: the key a toast names ("turn on your headlights with [L]"), once per showing of it; null: none. S.say: { text, keys } (the game's own word, #say-toast; the first-time tips
 *  and the "hold M to skip" line are not asks). It waits while a card or a window would take the key, and is kept when the toast has gone by then. `st` is the caller's {}. */
export function sayKey (S, st) {
  const t = S.say?.text ?? null
  if (t && t !== st.last) st.due = S.say.keys.find(k => keyOf(k) && !/^(Space|Enter|Esc)$/.test(k)) ?? null
  st.last = t
  if (!st.due || cardTurns(S.dlg) || S.menus?.length || S.screens?.length || S.title || S.loading) return null
  const k = st.due; st.due = null; return k
}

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

/** Run 5c fix 11: a card that asks only for a key ("Press N to see the job again") does not stop the drive (it stood 3 s with the rank clock running). A card that says
 *  stop / park / handbrake, or names a button, still does. ponytail: a key the lesson needs is then pressed at the line's end (arrived), not on the spot. */
/** Run 5e fix 5: does a card stop the drive? A card still typing out has no keys on screen yet (keyOnlyCard read it as "not key-only" and stopped the drive for
 *  the 2 s it took to type "Press N to see the job again"): it stops only when the words so far say stop / park / handbrake. */
/** 12-22 fix 5: nor does a card that turns on any key (the phone's ring): it is turned while the Driving AI still steers. Stopping for it switched the AI off, the held brake
 *  key only turned the card, and the truck coasted for 33 s. */
export const cardTurns = d => !!d && !!d.any && !d.waits && !d.live
export const cardStopsDrive = d => !!d && (!d.typed || cardTurns(d) ? /\bstop\b|handbrake|\bpark\b/i.test(d.text ?? '') : !keyOnlyCard(d))
/** 12-22 fix 12: is a JPEG frame near uniform (all black, all one colour)? Read off its size: a flat frame has nothing to compress. Quality 70: the six black 960 x 600 frames
 *  of 12-22 were 4177 bytes each, the emptiest real one (the title, still loading) 18892. */
export const flatFrame = (bytes, w = 960, h = 600) => bytes / (w * h) < 0.014
/** 12-22 fix 6: a chore in words. `did` is what it really did (the page says); the auto shop never claims a purchase nobody made. */
export const choreWords = c => ({ fuel: 'went to the nearest pump [travel-free], parked, held F until it stopped, released the handbrake to pay',
  eat: c.did ?? 'ate from the bag where the truck stood (Tab, a slot, use), buying food at the nearest store first if there was none and no job in hand [travel-free]',
  stock: 'went to the nearest general store [travel-free], parked, bought the day\'s food, checked out',
  sleep: 'went to a flat camp within 600 m of the road if one was there, else 9 m off it [travel-free], pressed Z, parked, slept (to the morning at dusk)',
  service: `went to the nearest auto shop [travel-free], parked, opened Service & parts: ${c.did ?? 'looked, bought nothing'}` })[c.kind] ?? c.kind
export const keyOnlyCard = d => !!d && !!d.waits && !!d.typed && (d.keys?.length ?? 0) > 0 && d.keys.every(k => keyOf(k)) && !/\bstop\b|handbrake|\bpark\b/i.test(d.text ?? '')
/** Run 5g fix 6: a key-only card ("Press N to see the job again") on the drive is answered: its key is pressed ONCE per card text (it covered the rank meter for 3 min 38 s). */
export const keyToPress = (d, pressed) => !d || pressed.has(d.text) ? null : keyOnlyCard(d) ? d.keys[0] : d.any && !/\bstop\b|handbrake|\bpark\b/i.test(d.text ?? '') ? 'Enter' : null   // run 5h fix 12: a "press any key" card (a ringing phone sat 45 s over the drive) is answered with Enter, once
/** Run 5c fix 10: a click that left the screen unchanged is made once more at once (the shop's "Esc back" waited 17 s for the 15 s retry). seen: Set of 'sig|index'. */
/** Run 5e fix 5b: a screen's signature with its button labels in it (digits dropped: prices tick). The shop's shelf and the station menu share every other part
 *  of the signature, so "Esc back" on the menu counted as tried on the shelf and waited 15 s. */
export const withBtnSig = S => { if (S && S.sig != null && !S.btnSig) { S.btnSig = 1; S.sig += '|' + (S.buttons ?? []).map(b => b.text.replace(/[\d$.,]+/g, '')).join(',') } return S }
/** Run 5j item 5: driving seconds only while the truck moved (d metres since the last read; a jump of 60 m is a seat, a stand-still under 0.2 m is not driving). */
export const driveStep = (d, dtS) => d >= 0.2 && d < 60 ? Math.min(2, dtS) : 0
/** The loop breaker (12-22: 387 reseats of one flat, 900 frames of it): STALL_N troubles in a row with under STALL_M m DRIVEN between each and the next is a stall, whatever was tried.
 *  Driven, not moved: a reseat puts the truck 60 m on, so "the same spot" would never match. Feed it each trouble { t, why, action, droveM (the odometer) } → null, or the stall's words. */
export const clock = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const STALL_N = 5, STALL_M = 100
export function stallWatch (t0) {
  let n = 0, first = 0, m = -Infinity
  return r => {
    if (r.droveM - m < STALL_M) n++; else { n = 1; first = r.t }
    m = r.droveM
    return n < STALL_N ? null : `the bot is stuck: ${r.why} (${r.action}, ${n} times with no drive between) at ${clock(first - t0)}`
  }
}
/** A tow is the last resort: never a second one until the truck has driven STALL_M m since the last. */
export const towAllowed = (towM, droveM) => towM == null || droveM - towM >= STALL_M

/** Run 5e fix 4: a playtest whose hour stayed in the tutorial reports it. The free-play recorders read 0 then, so the headline km, drive time, stucks, reseats and
 *  the tutorial's own time come from the tutorial tally (labelled `tutorialOnly`). A summary with free-play km is left as it is. */
export function tutorialOnlyFill (sum, t) {
  if ((sum.km ?? 0) > 0 || !(t.km > 0 || t.tutorialS > 0)) return sum
  return { ...sum, tutorialOnly: true, km: +t.km.toFixed(2), driveS: Math.round(t.driveS), stuckS: t.stuckS, reseats: (sum.reseats ?? 0) + (t.reseats ?? 0), tutorialS: t.tutorialS }
}
export function clickAgain (sigBefore, sigAfter, i, seen) { const k = sigBefore + '|' + i; if (sigAfter !== sigBefore || seen.has(k)) return false; seen.add(k); return true }

/** The words the decider reads a target slider value from: "slide it until it reads wake 6 am" → "wake 6 am". */
export const slideTarget = text => /reads\s+(wake (?:\d{1,2}:\d\d|[^.,:])+?)(?:,|\.|:|\s+then\b|$)/i.exec(text ?? '')?.[1] ?? null   // 12-20: "wake 06:30" whole

// Buttons that carry a screen's main action once its choice is made (a selected slot's use, the picker's do, the tow's
// confirm, an offer's accept): pressed when nothing on the card names anything else.
export const CONFIRM = ['use', 'action', 'pick-do', 'towGo', 'accept', 'continue']

/** The objective's distance in metres, read off the HUD line ("0.4 mi - the gas station", "360 ft Drive to Mom's"), or null when none shows. Lane H4: the dash (DEC-785)
 *  was not read, so every distance was null and the pump stop was "reached" from the road 0.4 mi off (the 12-22T23 review's wrong pump). */
export function objectiveLeftM (strings) {
  for (const t of strings ?? []) {
    const m = /^([\d,.]+)\s*(ft|mi|km|m)\s+(?:-\s+)?[A-Za-z]/.exec(t); if (!m) continue
    return +m[1].replace(/,/g, '') * { ft: 0.3048, mi: 1609.34, km: 1000, m: 1 }[m[2]]
  }
  return null
}
/** The objective's place, read off the HUD line ("the gas station, 1.2 mi" → "the gas station"), or null. */
export function objectiveName (strings) {
  for (const t of strings ?? []) { const m = /^(.+), [\d,.]+\s*(?:ft|mi|km|m)(?: \(.*)?$/.exec(t); if (m) return m[1] }
  return null
}
/** Farther than this from the objective, a card that says "park" is not yet the moment: the line is driven to its end first (FEAT-400). */
export const PARK_REACH_M = 8   // run 2 fix 1: 30 m parked the truck 21 m short, in the lane; the helper (seatPlace) puts it in the spot from here
/** Farther than this from the objective, a park prompt is only a place on the way (the drive's stop uses the same 80 m). */
export const PARK_PROMPT_FAR_M = 80
/** Lane H4: the truck is put at a pump only within this of the objective's own station; farther, the line is driven. */
export const PUMP_REACH_M = 120
/** Lane H4: how long a card is read before it is turned: 0.25 s a word (240 words a minute, a person reading to themselves), 1.5 s at least, 8 s at most. */
export const readMs = t => Math.min(8000, Math.max(1500, 250 * (t ?? '').split(/\s+/).length))
/** ...and is this card still being read? `upMs` (the page's stamp) is how long its whole text has stood. A truck rolling with nobody steering does not wait: the card owns the brake key. */
export const stillReading = (d, coasting = false) => !!d && !coasting && (d.upMs ?? Infinity) < readMs(d.text)
/** A stall in the tutorial: reseat on the GPS line while the tries last, the skip only as a last resort (FEAT-400). */
// 12-20 (run 18-24-39): never while a card's screen is up (a waiting card over an open map or screen): the seat closes every menu, and
// run 18-24-39 then pressed the waypoint card's ↑ ↓ N on the road for 4 reseats (8 min) before the skip.
export const stallAction = (gps, reseats, max = 4, screenUp = false) => gps && reseats < max && !screenUp ? 'reseat' : 'skip'
/** A key that opens a screen the card names it for: pressed again with that screen up it shuts it (breakfast's Tab under the
 *  open inventory), so it is not pressed then, unless the card says close ("Close the map (M)"). */
export const KEY_OPENS = { Tab: S => S.screens?.includes('inv-screen'), V: S => S.screens?.includes('dmg-screen'), X: S => S.screens?.includes('recovery-card'), M: S => S.menus?.includes('map') }
/** Run 5h fix 1: a reseat cures a DRIVING stall only; a menu stall (a screen or menu open, the truck parked) fired four "spawn point set" moves to Mom's with a flat. */
export const drivingStall = S => !S.screens?.length && !S.menus?.length

/**
 * The next thing to do, from one screen snapshot S (test/autoplay.mjs PT_PAGE read()). Returns { do, …, why } where do is
 * wait | click | key | hold | walk | slide | fill | park | drive | assist | free | stuck. `tried` is the set of action keys already done
 * on this same screen (the caller keys it by S.sig): a candidate already tried is skipped, so a press that did nothing
 * leads to the next one, and to 'stuck' when none is left. Nothing here reads game state the screen does not show,
 * except the few named in `why` (the tutorial's phase, to know the hour has reached free roam).
 */
export function decide (S, tried = new Set()) {
  // 12-22 (PC 21-30, 8 min and the skip): the game opens the camp card on the PULL of the brake. The Driving AI ends its line parked, so the truck was seated on the site already
  // latched, the box said "park again", and every park step here stood down for a parked truck. At the camp stop a parked truck on a site still has to be parked (parkNow lets go, then pulls).
  const onCamp = !!S.campSite && S.tut?.stop === 'camp'   // lane H6 fix 11: standing on a flat site at the camp stop, how far the objective is does not matter (a 47 % site was driven off for a 14 % one)
  const unparked = !S.parked || onCamp
  if (S.loading) return { do: 'wait', why: 'a loading screen' }
  if (S.live === false && !S.title && !S.dlg && !S.tutCard) return { do: 'wait', why: 'the run is not live yet' }
  if (S.title === 'root') return pick([btn(S, /^new game$/i)], tried, 'the title screen: new game')
  if (S.title === 'setup') return pick([btn(S, /^start$/i)], tried, 'the new-game page: start (the seed left blank: a first playthrough gets the tutorial\'s own world)')
  if (S.tutCard?.length) return pick([btn({ buttons: S.tutCard }, /play/i)], tried, 'the tutorial card: play it (a new player)')
  // FEAT-403 round 2 (DEC-804): a live card is read on the move and turns by itself; it asks nothing (run 18-24-39 pressed mom's
  // "Press M for the map" 4 times, the map open and shut), so the HUD's asks go on under it.
  const d = S.dlg?.live ? null : S.dlg
  if (d && !d.typed) return { do: 'wait', why: 'the card is still typing out' }
  if (d && !d.waits) return { do: 'key', label: 'Enter', why: d.any ? 'the card says press any key' : 'turn the card' }
  // A card that waits for an action, or a screen with a ringed control: the ring first (the lesson's own control), then
  // the keys the card names, then the buttons it names, then a screen's confirm.
  const c = [], text = d?.text ?? ''
  if (d && S.quest) c.push({ do: 'assist', what: 'quest' })   // "park next to it": the marked thing first
  { const left = objectiveLeftM(S.strings)   // "park" with the objective still a distance away: drive the line to its end first (a player rolls on)
    if (/\bpark\b/i.test(text) && S.gps && left != null && left > PARK_REACH_M && !onCamp) c.push({ do: 'drive', text: 'the line to its end' }) }
  if (/\bstop\b|handbrake|\bpark\b/i.test(text) && unparked) c.push({ do: 'park' })
  // run 5f: Katie's shelf card ("↑ ↓ to the row, Enter to open it") came up with the truck still rolling in, "park Space to shop" on the HUD
  // and no shop open: ↑ ↓ Enter had nothing to act on, 11 min. A card's menu keys with no screen up and a park prompt in reach: park first.
  if (!S.parked && /\bpark\b/i.test(S.prompt ?? '') && !(S.screens?.length) && /[↑↓]|\benter\b|\bshelf\b|\bcart\b/i.test(text)) c.push({ do: 'park' })   // a card that says stop or park: first, or its keys find no screen
  // run 5g item 0: "use" on the spare opens the Vehicle condition screen in PICKING mode over the bag ("Pick a tire"): the bag is no longer the target, the ringed
  // .ds-pbtn is (the walker re-clicked slot + use x6, then the skip). While picking, the bag's confirm and its ring filter step aside.
  const invUp = S.screens?.includes('inv-screen') && !S.picking
  // run 5g: an item's own confirm ("eat") goes FIRST while the bag is open. Selecting the slot brings up eat / drop, which changes the screen
  // signature (button labels joined it in 43624449), so the slot click was forgotten and clicked again, deselecting it: "2" ×10, then the skip.
  if (invUp) for (const b of S.buttons ?? []) if (b.inv && CONFIRM.includes(b.act)) c.push({ do: 'click', i: b.i, text: b.text })
  // run 5j: once a corner is picked the screen shows its own confirm ("Swap it on — 2h 00m", data-act="pick-do"); the bag's ringed slot "1"
  // under it was clicked ×10 instead. While picking: the screen's confirm first, and the bag's rings are not targets.
  if (S.picking) for (const b of S.buttons ?? []) if (b.act === 'pick-do') c.push({ do: 'click', i: b.i, text: b.text })
  const late = []   // run 5e fix 1: a ring that is only a display highlight (a part on the condition screen) waits behind the key the card names
  const namesKey = !!d && keyPlan(text, d.keys ?? []).some(k => k.key)
  for (const r of S.rings ?? []) {
    if (r.on || r.hint) continue
    if (S.picking && r.inv) continue   // run 5j: the bag under the picking screen
    if (invUp && !r.inv) continue   // run 5b: the inventory is open, so the ringed "inventory" button under it is not the target (clicking it again shut the bag, ten times); the slot and its use button are
    if (r.range) c.push({ do: 'slide', i: r.i, text: r.text, target: slideTarget(text || S.lastCard) })
    else if (r.row) c.push({ do: 'walk', label: '↓', text: r.text, i: r.i, press: !r.list })   // a list row under a card, or a screen's control under it (run 19-37-51: the shop's peanuts row, below the fold and under Katie's card): the arrows walk to it, then its keys (Enter) press it
    else (r.disp && namesKey && !S.picking ? late : c).push({ do: 'click', i: r.i, text: r.text, ring: true })
  }
  if (d) {
    let rowRing = (S.rings ?? []).some(r => r.row)   // run 3 fix 9: also once the row is ON: the card's arrows would walk off it
    const arrows = (d.keys ?? []).some(k => /^[↑↓]$/.test(k)), open = !!(S.screens?.length || S.menus?.length)
    // 12-20 (run 18-24-39): no ringed row on the map's list: the row the objective names ("1.2 mi - the gas station"), else the list's other tab
    if (arrows && !rowRing && S.menus?.includes('map')) {
      const name = objectiveName(S.strings)?.toLowerCase(), row = name && (S.listRows ?? []).find(t => t.toLowerCase().includes(name))
      if (row) { c.push({ do: 'walk', label: '↓', text: row, name }); rowRing = true }
      else for (const t of S.mapTabs ?? []) if (!t.on) c.push({ do: 'click', i: t.i, text: t.text })
    }
    for (const k of keyPlan(text, d.keys ?? [])) {
      if (k.key && /^[↑↓]$/.test(k.label) && (rowRing || !open)) continue   // the arrows walk to the ringed row (the walk above); with no list open they would drive the truck
      if (k.label === 'Enter' && c.some(x => x.press)) continue   // the walk presses its control itself: a second Enter would shut the shop's row again
      if (k.key && KEY_OPENS[k.label]?.(S) && !/\bclose\b/i.test(text)) continue   // its screen is up: a press would shut it
      if (k.label === 'N' && S.wpt && /waypoint/i.test(text)) continue   // 12-20 (run 19-08-25): N toggles: the pin is down, a second press would lift it
      if (k.key) c.push({ do: k.hold ? 'hold' : 'key', label: k.label })
      else if (/^park$/i.test(k.label)) c.push({ do: 'park' })
    }
    // 12-20 (run 19-08-25): N on the picked row dropped no pin (the leg's own pin and line stayed): the map's controls say
    // "N click waypoint", so a click on the row's place (the sheet center, where the pick put it) is the next way
    if (/waypoint/i.test(text) && (d.keys ?? []).includes('N') && S.menus?.includes('map') && !S.wpt) c.push({ do: 'mapclick', text: 'the picked row\'s place' })
  }
  c.push(...late)
  const said = (text || S.lastCard || '').toLowerCase()
  // run 5c: with the bag open the slot's own confirm ("eat", data-act use) comes before a button the card names: "select inventory and eat"
  // named the camp card's inventory button, which shut the bag again (slot, inventory, inventory ×5, then the skip)
  for (const b of S.buttons ?? []) if (b.text.length >= 3 && said.includes(b.text.toLowerCase()) && !(invUp && !b.inv)) c.push({ do: 'click', i: b.i, text: b.text, named: true })
  for (const b of S.under ?? []) if (b.text.length >= 3 && said.includes(b.text.toLowerCase())) c.push({ do: 'walk', label: '↓', text: b.text, i: b.i, press: true })   // 12-20 (world 500433158): covered, on the card the arrows walk: walk there, Enter
  if (S.screens?.includes('recovery-card')) for (const b of S.buttons ?? []) if (/^tow/.test(b.act ?? '')) c.push({ do: 'click', i: b.i, text: b.text })   // the card's choices: a tow
  for (const b of S.buttons ?? []) if (CONFIRM.includes(b.act)) c.push({ do: 'click', i: b.i, text: b.text })
  const r = pick(c, tried, d ? 'the card asks for this' : 'the ringed or named control')
  if (r.do !== 'stuck' || d) return r   // a card that waits and nothing left to try is stuck; otherwise the HUD's own asks below
  // No card asks anything. What the HUD puts up: an offer, a pump's hold-and-pay, a park prompt in reach.
  if (S.offer && S.tut?.phase !== 'free') { const a = (S.buttons ?? []).find(b => b.act === 'accept'); if (a) return pick([{ do: 'click', i: a.i, text: a.text }], tried, 'the offer card') }
  { const m = /\bhold\s+(\S+)\s/i.exec(S.toast ?? ''); if (m && keyOf(m[1])) return pick([{ do: 'hold', label: m[1] }], tried, 'the prompt: ' + S.toast) }   // "hold I to start the truck"
  // run 5: the pump face stays up after the lesson's fill; F again bought the last dollar and the face reopened 114 times. Fill only while a card,
  // the lesson's stop or the objective asks for fuel; otherwise close the face with the handbrake off (Space pays what is on the counter and closes it).
  // run 5b: Esc never closes a pump (src/main.js _topWindowClose has no pump entry, so Esc fell through to the pause menu, 10 times); only the brake does.
  if (S.pump && wantsFuel(S)) return pick([{ do: 'fill', label: 'F' }, { do: 'key', label: 'Space' }], tried, 'the pump: hold F, then the handbrake off pays')
  if (S.pump && !tried.has('key:Space::')) return pick([{ do: 'key', label: 'Space' }], tried, 'the pump face is up and nothing asks for fuel: handbrake off closes it')
  // DEC-835: the ask is the game's own stop, never a card's words
  const pumpLeft = objectiveLeftM(S.strings), pumpAsk = pumpLeft == null ? (S.strings ?? []).includes('OBJECTIVE') : pumpLeft < PUMP_REACH_M   // at the stop the objective is its action alone, no distance, whatever its words
  if (pumpAsk && !S.pump && S.tut?.stop === 'pump') return pick([{ do: 'assist', what: 'pump' }], tried, 'the card or the objective said pump gas')
  // run 4 fix 4: a park prompt far from the objective (the pump the lesson just paid at) does not beat the GPS line; near it, or with no line, it does
  { const left = objectiveLeftM(S.strings)
    if ((S.campSite || /\bpark\b/i.test(S.prompt ?? '')) && unparked && (onCamp || !(S.gps && left != null && left > PARK_PROMPT_FAR_M))) return pick([{ do: 'park' }], tried, 'the park prompt: ' + S.prompt) }
  if (S.makeLocked) return { do: 'wait', why: 'the camp card\'s "make camp" is greyed out while she talks' }   // lane H4: five clicks on it, 12-22
  if (S.screens?.includes('camp-panel')) { const b = (S.buttons ?? []).find(x => x.act === 'camp-make'); if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'the camp card offers "make camp": the one live button') }   // run 3 fix 4
  if (S.campRow && S.tut?.stop === 'camp' && !S.screens?.length && !tried.has(akey({ do: 'assist', what: 'campsite' }))) return pick([{ do: 'assist', what: 'campsite' }], tried, 'the camp hunt')   // run 3 fix 3: before the GPS line, which won and left toCampsite unrun
  // 12-20: mom's card in the morning says "leave" (the 12-15 run drove against it for 4 min); 3 s with no card, so a card still to come (breakfast) is not left
  if (S.gps && S.screens?.includes('camp-panel')) {
    const b = (S.buttons ?? []).find(x => x.act === 'camp-break')
    if (b && S.quietMs < 3000) return { do: 'wait', why: 'a camp card just came up: a card may still follow (breakfast)' }
    if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'camp is done and the line goes on')
  }
  if (S.tut?.phase === 'free') return { do: 'free', why: 'the tutorial is over (free roam)' }
  // A screen open and nothing on it asked for: its own back button (never a bare Esc: on a card it opens the pause menu)
  if (S.screens?.length) { const b = (S.buttons ?? []).find(x => x.act === 'close'); if (b) return pick([{ do: 'click', i: b.i, text: b.text }], tried, 'a screen is open and nothing on it is asked for: its back button') }
  if (S.gps) return pick([{ do: 'drive' }], tried, 'the GPS line')
  if (S.quest) return pick([{ do: 'assist', what: 'quest' }], tried, 'the quest mark')
  return { do: 'stuck', why: 'nothing on screen says what to do' }
}
const OBJ = /^\s*[\d.,]+\s*(?:mi|ft|km|m|yd)\s+(.*)$/i
/** The objective line the HUD shows ("0.5 mi Drive out to the old McGill ranch" → its words), or ''. */
export const objectiveText = S => { for (const x of S.strings ?? []) { const m = OBJ.exec(x); if (m) return m[1] } return '' }
/** Run 5: does a card, the lesson's stop or the objective ask for fuel? (The pump face's own words never count.) */
export const wantsFuel = S => /\b(pump|gas|fuel|fill)\b|three dollars|\$3\b/i.test(S.dlg?.text ?? '') || S.tut?.stop === 'pump' || /\b(pump|gas|fuel|fill)\b/i.test(objectiveText(S))
/** Run 5c: driving off from a pump lane (the prompt "park … to use the pump" is up) with nothing to buy: the Driving AI's start reopened the
 *  face every time (Space ×5, then the loop guard and a reseat, 40 s). So seat clear of the lane at once instead. */
export const leavePumpBySeat = S => /use the pump/i.test(S.prompt ?? '') && !wantsFuel(S)
function btn (S, re) { const b = (S.buttons ?? []).find(x => re.test(x.text)); return b && { do: 'click', i: b.i, text: b.text } }
const akey = a => [a.do, a.label ?? '', a.text ?? '', a.what ?? ''].join(':')
function pick (cands, tried, why) {
  const a = cands.filter(Boolean).find(x => !tried.has(akey(x)))
  return a ? { ...a, key: akey(a), why } : { do: 'stuck', why: `${why}: every way was tried` }
}

/** 12-20 loop guard: an input done LOOP_MAX times with no tutorial progress (its phase, stop, card or objective place) is
 *  banned until progress comes. The tries are per screen and a screen that leaves forgets them, so a two-screen
 *  oscillation re-ran one input for ever (run 5: "inventory" re-clicked under the open inventory for 9 min). `g` is the
 *  caller's state ({}); call it with a = null on every read, so progress clears the bans. → true when `a` was just banned. */
export const LOOP_MAX = 20
export const progressOf = S => [S.tut?.phase, S.tut?.stop, S.marks?.dlg, objectiveName(S.strings)].join('|')
export const LOOP_ROUNDS = 3
export function loopGuard (g, S, a, max = LOOP_MAX) {
  const p = progressOf(S)
  if (g.p !== p) Object.assign(g, { p, n: new Map(), banned: new Set(), last: null })
  if (!a?.key) return false
  const last = g.last; g.last = a.key
  // Run 12-20T23-16-57 fix 2: a drive that follows another input (the card it reopened, then its back button) is one round
  // of a (back, drive) loop; LOOP_ROUNDS of them → true, and the caller reseats on the line (a drive is never banned).
  if (a.do === 'drive') {
    if (!last || last === a.key) return false
    const n = (g.n.get(a.key) ?? 0) + 1
    if (n < LOOP_ROUNDS) { g.n.set(a.key, n); return false }
    g.n.delete(a.key); return true
  }
  const n = (g.n.get(a.key) ?? 0) + 1; g.n.set(a.key, n)
  if (n < max) return false
  g.banned.add(a.key); return true
}

/** A held key lets go when the screen has answered (the card turned, the engine caught: `s` differs from `s0`), held at
 *  least `minMs` the way a hand does, and at most `maxMs`. M is the skip's fixed 1.3 s hold (held longer it means nothing more). */
export function holdDone (label, t, s0, s, { minMs = 1000, maxMs = 6000 } = {}) {
  if (/^m$/i.test(label)) return t >= 1300
  return t >= maxMs || (t >= minMs && s !== s0)
}

/** Run 12-20T23-16-57 fix 1: a shop's or a house's pad ("park Space for service", "park Space to sleep at mom's house"): a
 *  handbrake pull there opens its card, and the Driving AI pulls it as it starts (it holds the handbrake while it cranks and at
 *  a standstill, src/autopilot.js), so the truck is rolled off the pad by hand first. */
export const onPad = prompt => /\b(park\s+Space|Space\s+twice)\s+(for|to)\b|\bto drive off$/i.test(prompt ?? '')
/** Run 12-20T23-16-57 fix 4: the line runs back past the truck (its heading > 120° off the line's way at the nearest point):
 *  the Driving AI's turn round on the road fails ("could not turn round"), so the truck is reseated facing along it at once.
 *  line [{x, z}], p {x, z}, fwd {x, z} the truck's nose. */
export function lineReversed (line, p, fwd) {
  if (!line || line.length < 2) return false
  let k = 0; for (let i = 1; i < line.length; i++) if (Math.hypot(line[i].x - p.x, line[i].z - p.z) < Math.hypot(line[k].x - p.x, line[k].z - p.z)) k = i
  const a = line[Math.min(k, line.length - 2)], b = line[Math.min(k + 3, line.length - 1)], tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) * Math.hypot(fwd.x, fwd.z)
  return l > 0 && (tx * fwd.x + tz * fwd.z) / l < -0.5
}
/** Lane H4: the line lies behind the truck (over 4 m off it, its nearest point > 120° off the nose): at the pack by Mom's steps the Driving AI
 *  set off away from the road and tipped on the slope. Seated on the line first. */
export function lineBehind (line, p, fwd) {
  const q = (line ?? []).reduce((b, a) => !b || Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b, null)
  if (!q) return false
  const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz)
  return d > 4 && (dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z)) < -0.5
}
/** Run 12-20T23-16-57 fix 3: a key the screen named, now or earlier this session (a person remembers a lesson): a keycap or a
 *  card's key, or the label as its own token in a visible string ("W gas · S brake", the pump face's "hold [F] till…"). I and A
 *  count only bracketed ("[I]"): as words they are the pronoun and the article. `seen` is the caller's { caps, strings } (Sets). */
export function noteSeen (seen, S) {
  for (const k of [...(S.keycaps ?? []), ...(S.dlg?.keys ?? [])]) seen.caps.add(k.toLowerCase())
  for (const t of S.strings ?? []) { seen.strings.delete(t); seen.strings.add(t) }
  for (const t of seen.strings) { if (seen.strings.size <= 3000) break; seen.strings.delete(t) }   // the oldest go first
}
export function keyNamed (label, S, seen) {
  if (label === 'Enter' && S.dlg?.any) return true
  noteSeen(seen, S)
  if (seen.caps.has(label.toLowerCase())) return true
  const e = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = /^[AI]$/.test(label) ? new RegExp(`\\[${e}\\]`) : new RegExp(`(^|[\\s\\[(·])${e}(?=[\\s\\])·,:]|$)`)
  for (const t of seen.strings) if (re.test(t)) return true
  return false
}
/** Run 12-20T23-16-57 fix 6: the 2 s after a seat take no frame (the "spawn point set" toast), except a page-asked one or a card
 *  that has typed out (Larry's line 1 turned inside the window and was never framed). */
export const seatHolds = (S, prev) => !!S.seated && !(S.want && S.want !== prev?.want) && !(S.marks?.dlg && S.marks.dlg !== prev?.marks?.dlg)
/** Run 4 fix 1: the drive action asks the line BEFORE it lets the handbrake go (a refused line left the truck rolling free, twice).
 *  `ask` is the dry run, `release` lets the brake off, `start` starts the AI. Returns { r, released }. */
export async function driveFirst ({ parked, ask, release, start }) {
  const q = await ask()
  if (!q.ok) return { r: q, released: false }
  if (parked) await release()
  return { r: await start(), released: !!parked }
}
/** Run 4 fix 2: only N arms the "close what the key opened" step (M and the rest open nothing that outlives their card),
 *  and it closes only a screen that key itself opened. `opened` is read at the first step after the press. */
export const armKeyOpened = (label, S) => /^n$/i.test(label) ? { card: S.dlg?.text ?? null, before: S.screens ?? [], opened: null } : null
/** → { ko, close } : `close` is true when the card has turned and a screen this key opened is still up. */
export function stepKeyOpened (ko, S) {
  if (!ko) return { ko: null, close: false }
  if (ko.opened === null) { const opened = (S.screens ?? []).filter(x => !ko.before.includes(x)); return opened.length ? { ko: { ...ko, opened }, close: false } : { ko: null, close: false } }
  // run 5j item 7: the card the key answered has GONE with no next card (4 steps, ~2 s, so the sheet is read): closed too (the job card sat open for the whole pack run)
  if (!S.dlg) { const gone = (ko.gone ?? 0) + 1; if (gone < 4) return { ko: { ...ko, gone }, close: false } }
  else if (!(S.dlg.typed && S.dlg.text !== ko.card)) return { ko: ko.gone ? { ...ko, gone: 0 } : ko, close: false }
  return { ko: null, close: ko.opened.some(x => (S.screens ?? []).includes(x)) }
}
/** Run 4 fix 10: when to press Z to switch the camp hunt off. Z is a toggle and is ignored while the tent row (campRow) is hidden, so:
 *  not pending → 'done'; row hidden → 'wait' (stay pending); row shown → 'press' when the hunt is on, else 'done' (a press would turn it ON). */
/** Run 5g fixes 17 and 21: before the skip as a last resort, once per screen: Z when the hunt is lit with the tent showing (the skip lands where Z is ignored), then Esc, then the card is tried again. */
export const preSkipStep = (S, zDone, escDone) => S.campRow && S.campOn && !zDone ? 'z' : !escDone ? 'esc' : 'skip'
export const disarmStep = (pending, S) => !pending ? 'done' : !S.campRow ? 'wait' : S.campOn ? 'press' : 'done'
/** Run 5b fix 1: the line has ended ("already at the line's end") and the objective still gives a distance of 30 m or less: the marked spot is the way on at once. null (no objective) never seats. */
export const seatAtLineEnd = (leftM) => leftM != null && leftM <= 30
/** Run 4 fix 13: a stall ends. Its WHOLE span (since `startMs`) joins tally.stuckS; every exit from a stall goes through here (the reseat, the seat and the skip
 *  paths used to drop it: 46.7 min reported against 11.3 min of stalls). → the span in s */
export const closeStall = (tally, startMs, now = Date.now()) => { const s = (now - startMs) / 1000; tally.stuckS += s; return s }
/** Run 4 fix 14: no frame while a dialogue card is still typing (any reason: a toast, the 15 s clock); the frame comes once the line has typed out. */
export const frameWaits = S => !!S.dlg && !S.dlg.typed
/** Run 4 fix 3: a screen that is left forgets what was tried on it (the maps are keyed by the screen's signature), so a screen that comes back gets a fresh try. */
export const forgetSig = (maps, sig) => { for (const m of maps) m.delete(sig) }

/** The input in human words, for the timeline. */
export function inWords (a) {
  if (a.do === 'click') return `clicked "${a.text}"`
  if (a.do === 'key') return a.label === 'Enter' ? 'pressed Enter' : `pressed ${a.label}`
  if (a.do === 'hold') return `held ${a.label}`
  if (a.do === 'fill') return `held ${a.label} until the pump stopped`
  if (a.do === 'walk') return `pressed ${a.label} until "${a.text}" was picked${a.press ? ', then Enter' : ''}`
  if (a.do === 'slide') return `slid "${a.text}"${a.target ? ` until it read "${a.target}"` : ''}`
  if (a.do === 'park') return 'stopped and set the handbrake (Space)'
  if (a.do === 'drive') return 'drove along the GPS line'
  if (a.do === 'mapclick') return `clicked the map at ${a.text}`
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
  ? `the tutorial ${{ free: 'ended (free play reached)', skipped: 'was SKIPPED (held M), then free play', time: 'ran out of time', stuck: 'got stuck' }[t.tutorialHow] ?? t.tutorialHow} after ${t.tutorialS} s`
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
  { // 12-20 (run 19-37-51): the shop card: the peanuts row walked to by its index (the walk reads the real highlight), then Enter, never a blind ↑ ↓
    const shop = { ...base, screens: ['svc-screen'], dlg: { typed: true, waits: true, text: 'Got it? Pick the peanuts off the shelf: ↑ ↓ to the row, Enter to open it, then add to cart.', keys: ['↑', '↓', 'Enter'] },
      rings: [{ i: 9, text: '▸ Bag of peanuts $1.44 always', row: true }] }
    const a = decide(shop); ok(a.do === 'walk' && a.i === 9 && a.press, 'run 19-37-51: the shop row is walked to by its index, then pressed: ' + JSON.stringify(a))
    const b = decide(shop, new Set([a.key])); ok(b.do === 'stuck', 'run 19-37-51: no blind ↑ ↓, no second Enter: ' + JSON.stringify(b))
    // 12-20 (world 500433158): breakfast: the slot under mom's card is walked to and pressed; then the covered "eat" (named: "Eat one") likewise
    const bf = { ...base, screens: ['inv-screen'], dlg: { typed: true, waits: true, text: 'Morning! I packed you some lunches for the road. Eat one before you go — you\'ll run out of steam early on an empty stomach. Open your inventory, Tab, then a packed lunch.', keys: ['Tab'] },
      rings: [{ i: 4, text: 'Packed lunch', row: true, inv: true }] }
    const s1 = decide(bf); ok(s1.do === 'walk' && s1.i === 4 && s1.press, 'breakfast: the covered slot is walked to, then pressed: ' + JSON.stringify(s1))
    const s2 = decide({ ...bf, rings: [{ ...bf.rings[0], row: false }], under: [{ i: 6, text: 'eat' }] }, new Set())
    ok(s2.do === 'click' && s2.i === 4, 'breakfast: an uncovered slot is clicked: ' + JSON.stringify(s2))
    const s3 = decide({ ...bf, rings: [], under: [{ i: 6, text: 'eat' }] }); ok(s3.do === 'walk' && s3.i === 6 && s3.press, 'breakfast: the covered "eat" is walked to and pressed: ' + JSON.stringify(s3))
    ok(decide({ ...wp, rings: [{ i: 7, text: 'Gas station', row: true, list: true }] }).press === false, 'a map row is walked, never pressed (N is the card\'s)')
  }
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
  ok(decide({ ...base, strings: ['OBJECTIVE', 'pump gas'], tut: { stop: 'pump' }, prompt: 'park Space · park to shop' }).what === 'pump', 'pull up at a pump')
  // every named control tried and no card: the HUD's own asks still come (the line)
  ok(decide({ ...base, lastCard: 'then sleep', buttons: [{ i: 1, text: 'sleep' }], gps: true }, new Set(['click::sleep:'])).do === 'drive', 'tried named buttons fall through to the line')
  // FEAT-400 fix 2: Mom's card says park while the objective is 360 ft away: drive; near the end: park; retried drive is a new key per call
  const mom = (d) => ({ ...base, gps: true, strings: [d + " Drive to Mom's"], dlg: { typed: true, waits: true, text: 'Park next to the house.', keys: ['Park'] } })
  ok(decide(mom('360 ft')).do === 'drive' && decide({ ...mom('360 ft'), parked: true }).do === 'drive' && decide(mom('1.8 mi')).do === 'drive', 'park card far: drive')
  ok(decide(mom('20 ft')).do === 'park' && decide(mom('60 ft')).do === 'drive' && PARK_REACH_M < 12 && decide({ ...mom('360 ft'), gps: false }).do === 'park', 'park card near or no line: park')
  ok(Math.round(objectiveLeftM(['x', '360 ft Drive to Mom\'s'])) === 110 && objectiveLeftM(['1.8 mi Drive to Mom\'s']) > 2800 && objectiveLeftM(['Day 0, 7 am']) === null, 'objectiveLeftM')
  { const loop = stallWatch(0), row = (i, droveM) => ({ t: 1719000 + i * 5000, why: 'flat tire', action: 'reseat (tow failed: no tow offered)', droveM })
    const said = [0, 1, 2, 3, 4].map(i => loop(row(i, 1400 + i)))
    ok(said.slice(0, 4).every(x => x === null) && /^the bot is stuck: flat tire .* at 28:39$/.test(said[4]), 'the loop breaker: the 5th trouble with no drive between ends the capture and names the first: ' + said[4])
    const far = stallWatch(0); ok([0, 1, 2, 3, 4, 5, 6].every(i => far(row(i, i * 150)) === null), 'the loop breaker: troubles with a drive between them are not a stall')
    ok(towAllowed(null, 0) && !towAllowed(1400, 1420) && towAllowed(1400, 1500), 'no second tow without a drive between') }
  ok(drivingStall({ screens: [], menus: [] }) && !drivingStall({ screens: ['inv-screen'], menus: [] }) && !drivingStall({ menus: ['pause'] }), 'run 5h fix 1: no reseat on a menu stall')
  ok(stallAction(true, 3) === 'reseat' && stallAction(true, 4) === 'skip' && stallAction(false, 0) === 'skip', 'stallAction: bounded reseats, then the skip')
  { const camp = { ...base, dlg: { typed: true, waits: true, text: 'Go ahead and break out that snack: select inventory and eat the peanuts.', keys: [] } }   // run 5b
    const closed = { ...camp, rings: [{ i: 1, text: 'inventory' }, { i: 9, text: '' , hint: true }] }
    const open = { ...camp, screens: ['inv-screen'], rings: [{ i: 1, text: 'inventory' }, { i: 2, text: '2', inv: true }], buttons: [{ i: 1, text: 'inventory' }] }   // run 5c/5g: the card names the inventory button; the slot's text is its quick-slot badge; eat shows only once it is selected
    const picked = { ...open, buttons: [{ i: 1, text: 'inventory' }, { i: 5, text: 'eat', act: 'use', inv: true }] }
    ok(decide(closed).i === 1, 'run 5b: bag shut: click the ringed inventory button')
    const t = new Set(); let steps = []
    for (let n = 0; n < 4; n++) { const a = decide(n < 1 ? open : picked, t); steps.push(a.i); t.add(a.key) }
    ok(decide(picked, new Set()).i === 5, 'run 5g: with eat up and nothing tried (selecting changed the signature), eat wins over re-clicking the slot, which would deselect it')
    ok(steps[0] === 2 && steps[1] === 5 && steps[2] === undefined && steps[3] === undefined && decide(picked, new Set(['click::2:', 'click::eat:'])).do === 'stuck', 'run 5b: bag open: the slot, then eat, never the inventory button again (tried-once and stuck, not an endless loop): ' + steps)
  }
  ok(decide({ ...base, pump: true, tut: { stop: 'pump' } }).do === 'fill', 'the pump fills while the lesson asks for fuel')
  { const face = { ...base, pump: true, gps: true, strings: ['0.5 mi Drive out to the old McGill ranch', '$0.00', "that's all you can afford · release the handbrake Space to pay"] }   // run 5
    ok(decide(face).do === 'key' && decide(face).label === 'Space', 'run 5b: pump face up, objective moved on: the handbrake closes it (never Esc, never fill)')
    ok(decide(face, new Set(['key:Space::'])).do === 'drive', 'run 5: closed (tried): the line drives off')
    ok(decide({ ...face, strings: ['300 ft Pump gas at the station'] }).do === 'fill' && decide({ ...face, dlg: { typed: true, waits: true, text: 'Hold F to fill her up, three dollars.', keys: ['F'] } }).do !== 'key', 'run 5: the objective or a card asks for fuel: fill') }
  { const shelf = { ...base, prompt: 'park Space to shop', parked: false, strings: ['90 ft Buy peanuts at the gas station'], dlg: { typed: true, waits: true, text: 'Got it? Pick the peanuts off the shelf: ↑ ↓ to the row, Enter to open it, then add to cart.', keys: ['↑', '↓', 'Enter'] } }   // run 5f
    ok(decide(shelf).do === 'park' && decide({ ...shelf, parked: true }).do !== 'park' && decide({ ...shelf, screens: ['svc-screen'] }).do !== 'park', 'run 5f: a shelf card with no shop open and "park … to shop" up parks first; parked or shop open, the keys') }
  ok(decide({ ...base, toast: 'hold I to start the truck', gps: true }).label === 'I', 'the ignition prompt holds I')
  { const st = {}, on = { text: 'turn on your headlights with L', keys: ['L'] }   // lane H5
    ok(sayKey({ say: on }, st) === 'L' && sayKey({ say: on }, st) === null && sayKey({ say: null }, st) === null && sayKey({ say: on }, st) === 'L', 'a toast\'s key is pressed once per showing')
    ok(sayKey({ say: null }, st) === null && sayKey({ say: on, dlg: { any: true } }, st) === null && sayKey({ say: null }, st) === 'L', 'a card holds the key back, and it is pressed once the card has gone')
    ok(sayKey({ say: { text: 'the tow: 4 h', keys: [] } }, {}) === null, 'a toast with no key asks nothing') }
  ok(decide({ ...base, gps: true }).do === 'drive', 'a line → drive')
  ok(decide({ ...base, gps: true, campRow: true, tut: { stop: 'camp' } }).what === 'campsite', 'run 3 fix 3: the camp hunt wins over the GPS line')
  ok(decide({ ...base, gps: true, campRow: true, tut: { stop: 'camp' } }, new Set(['assist:::campsite'])).do === 'drive', 'the hunt tried: the line')
  ok(decide({ ...base, screens: ['camp-panel'], campRow: true, tut: { stop: 'camp' }, buttons: [{ i: 5, text: 'make camp · 30 min', act: 'camp-make' }, { i: 6, text: 'back' }] }).i === 5, 'run 3 fix 4: an open camp card: make camp')
  ok(decide({ ...base, gps: true, screens: ['camp-panel'], buttons: [{ i: 3, text: 'Spaceleave', act: 'camp-break' }, { i: 4, text: 'sleep' }, { i: 5, text: 'inventory' }] }).i === 3, 'run 21dd32aa: Mom\'s house card with the line on: Space leave, not a drive under the open card')
  const rowOn = { ...base, dlg: { typed: true, waits: true, text: 'Press N on the row.', keys: ['↓', 'N'] }, rings: [{ i: 2, text: 'row', row: true, on: true }] }
  ok(decide(rowOn).label === 'N', 'run 3 fix 9: the row is on: no arrow, N')
  ok(decide({ ...base, tut: { phase: 'free' } }).do === 'free', 'free roam')
  // run 4 fixes 1-6, each aimed at its own failure mode
  { const calls = []
    const mk = okAsk => ({ parked: true, ask: async () => (calls.push('ask'), okAsk ? { ok: true } : { ok: false, why: 'already at the line\'s end' }), release: async () => calls.push('release'), start: async () => (calls.push('start'), { ok: true }) })
    const no = await driveFirst(mk(false)); ok(no.released === false && !calls.includes('release') && !calls.includes('start'), 'fix 1: a refused line never lets the handbrake go: ' + calls)
    calls.length = 0; const yes = await driveFirst(mk(true)); ok(calls.join() === 'ask,release,start' && yes.released, 'fix 1: asked, then released, then started: ' + calls) }
  { let ko = armKeyOpened('N', { dlg: { text: 'press N' }, screens: [] })
    ok(armKeyOpened('M', { screens: [] }) === null && armKeyOpened('Enter', { screens: [] }) === null && ko, 'fix 2: only N arms')
    ko = stepKeyOpened(ko, { screens: ['job-sheet'], dlg: { typed: true, text: 'press N' } }).ko; ok(ko?.opened?.join() === 'job-sheet', 'fix 2: records the screen N opened')
    const keep = stepKeyOpened(ko, { screens: ['job-sheet'], dlg: { typed: true, text: 'press N' } }); ok(!keep.close && keep.ko, 'fix 2: same card: kept')
    ok(stepKeyOpened(ko, { screens: ['job-sheet'], dlg: { typed: true, text: 'next' } }).close, 'fix 2: the card turned and N\'s screen is up: close it')
    { let g = ko; const sc = { screens: ['job-sheet'] }; for (let i = 0; i < 3; i++) { const r = stepKeyOpened(g, sc); g = r.ko; ok(!r.close, 'run 5j item 7: the sheet is read 2 s first') }
      ok(stepKeyOpened(g, sc).close && !stepKeyOpened(g, { screens: [] }).close, 'run 5j item 7: the card gone, no next card: the sheet is closed after 4 steps')
      const back = stepKeyOpened(stepKeyOpened(ko, { screens: ['job-sheet'] }).ko, { screens: ['job-sheet'], dlg: { typed: true, text: 'press N' } }); ok(!back.ko.gone, 'run 5j item 7: the same card back resets the count') }
    const shop = stepKeyOpened(ko, { screens: ['svc-screen'], dlg: { typed: true, text: 'Pick the peanuts off the shelf' } }); ok(!shop.close && shop.ko === null, 'fix 2: run 4 shop stall: a different screen is NEVER closed')
    ok(stepKeyOpened(armKeyOpened('N', { screens: ['inv'] }), { screens: ['inv'] }).ko === null, 'fix 2: N opened nothing new: disarmed') }
  { const tried = new Map([['A', new Set(['drive'])]]), dt = new Map([['A', 4]])
    forgetSig([tried, dt], 'A'); ok(!tried.has('A') && !dt.has('A') && !decide({ buttons: [], rings: [], strings: [], gps: true }, tried.get('A') ?? new Set()).do.match(/stuck/), 'fix 3: a screen that left starts clean on return') }
  { const pump = { ...base, gps: true, prompt: 'park Space · park to use the pump', parked: false, strings: ['1.2 mi Drive out to the old McGill ranch'] }
    ok(decide(pump).do === 'drive', 'fix 4: after the lesson the pump prompt does not beat the line')
    ok(leavePumpBySeat(pump) && !leavePumpBySeat({ ...pump, tut: { stop: 'pump' } }) && !leavePumpBySeat({ ...pump, prompt: '' }), 'run 5c: off a pump lane with nothing to buy, seat clear; never while the lesson asks for fuel')
    ok(decide({ ...pump, strings: ['20 ft Take the pack to Larry\'s'] }).do === 'park' && decide({ ...pump, gps: false }).do === 'park', 'fix 4: near the objective or without a line: park') }
  ok(decide({ ...base, gps: true, strings: ['OBJECTIVE', 'pump gas'], tut: { stop: 'pump' } }).what === 'pump', 'run 5 (12-20): the objective "pump gas" alone pulls up at a pump')
  // 12-20 (pt1220): the round-2 tutorial walk, each fix aimed at its own failure
  { const c7 = { ...base, menus: ['map'], strings: ['OBJECTIVE', '1.2 mi - the gas station'], listRows: ['▸ Nice Muffler 1.6 mi', '▸ The gas station 1.0 mi $0.45/gal'],
      dlg: { typed: true, waits: true, text: 'There\'s the station. Walk the list to it with ↑ ↓ and drop a waypoint on it: N .', keys: ['↑', '↓', 'N'] } }
    const w = decide(c7); ok(w.do === 'walk' && w.name === 'the gas station' && /gas station/.test(w.text), '12-20 waypoint: no ringed row: walk to the row the objective names: ' + JSON.stringify(w))
    const n = decide(c7, new Set([w.key])); ok(n.do === 'key' && n.label === 'N', '12-20 waypoint: then N, the arrows skipped: ' + JSON.stringify(n))
    const mc = decide(c7, new Set([w.key, n.key])); ok(mc.do === 'mapclick', 'run 19-08-25: N dropped no pin: a click on the row\'s place: ' + JSON.stringify(mc))
    ok(decide({ ...c7, wpt: true }, new Set([w.key])).do === 'stuck', 'run 19-08-25: the pin is down: N is not pressed again (it would lift it), no click')
    const ringed = decide({ ...c7, listRows: ['▸ The gas station 1.0 mi', '▸ The gas station 2.4 mi'], rings: [{ i: 9, text: '▸ The gas station 2.4 mi', row: true }] })
    ok(ringed.do === 'walk' && ringed.text === '▸ The gas station 2.4 mi' && !ringed.name, 'run 19-08-25: a ringed row wins over the same-named row: ' + JSON.stringify(ringed))
    const tab = decide({ ...c7, listRows: ['▸ Nice Muffler 1.6 mi'], mapTabs: [{ i: 4, text: 'Missions', on: false }, { i: 5, text: 'Shopping', on: true }] })
    ok(tab.do === 'click' && tab.i === 4, '12-20 waypoint: the row on no list: the list\'s other tab: ' + JSON.stringify(tab))
    const shut = { ...c7, menus: [] }; let t = new Set(), seen = []
    for (let k = 0; k < 5; k++) { const x = decide(shut, t); if (x.do === 'stuck') break; seen.push(x.label); t.add(x.key) }
    ok(!seen.includes('↑') && !seen.includes('↓'), '12-20 waypoint: with no list open the arrows are never pressed (they drive the truck): ' + seen)
    ok(stallAction(true, 0, 4, true) === 'skip' && stallAction(true, 0, 4, false) === 'reseat', '12-20 waypoint: no reseat while a card\'s screen is up (the seat shuts the map)') }
  { const live = { ...base, gps: true, dlg: { typed: true, waits: true, live: true, text: 'Press M for the map if you forgot the way.', keys: ['M'] } }
    ok(decide(live).do === 'drive' && decide({ ...live, dlg: { ...live.dlg, typed: false } }).do === 'drive', '12-20 waypoint: a live card asks nothing: the line goes on (no M toggled 4 times)') }
  { const bf = { ...base, screens: ['camp-panel', 'inv-screen'], dlg: { typed: true, waits: true, text: 'Morning! Eat one before you go. Open your inventory, Tab , then a packed lunch.', keys: ['Tab'] },
      buttons: [{ i: 2, text: 'eat', act: 'use' }] }
    const e = decide(bf); ok(e.do === 'click' && e.i === 2, 'breakfast: Tab is not pressed under the open inventory (it would shut it): ' + JSON.stringify(e))
    ok(decide({ ...bf, screens: ['camp-panel'] }).label === 'Tab', 'breakfast: the inventory shut: Tab')
    const cl = decide({ ...base, menus: ['map'], dlg: { typed: true, waits: true, text: 'And the key to all those little marks is down in the corner. Close the map ( M ) and holler.', keys: ['M'] } })
    ok(cl.label === 'M', 'a card that says close presses the key over its open screen: ' + JSON.stringify(cl)) }
  { const moms = { ...base, gps: true, screens: ['camp-panel'], buttons: [{ i: 3, text: 'Space leave', act: 'camp-break' }, { i: 4, text: 'sleep' }], quietMs: 5000 }
    ok(decide(moms).i === 3 && decide({ ...moms, quietMs: 800 }).do === 'wait', 'the 12-15 morning stall: mom\'s card says leave, once no card has come for 3 s') }
  ok(slideTarget('Set your alarm clock for 06:30: pick sleep and slide it until it reads wake 06:30, then sleep.') === 'wake 06:30', 'slideTarget: wake 06:30 whole')
  ok(objectiveName(['OBJECTIVE', 'the gas station, 1.2 mi']) === 'the gas station' && objectiveName(['Mom\'s, 360 ft (2.1 mi) · stop 1 of 2']) === 'Mom\'s' && objectiveName(['take the pack']) === null, 'objectiveName')
  { const g = {}, S1 = { tut: { phase: 'day', stop: 'camp' }, marks: { dlg: 'Katie: Nice spot!' }, strings: [] }, a = { key: 'click::inventory:' }
    let fired = 0; for (let k = 0; k < LOOP_MAX; k++) { loopGuard(g, S1, null); if (loopGuard(g, S1, a)) fired = k + 1 }
    ok(fired === LOOP_MAX && g.banned.has(a.key), 'loop guard: the 20th same input with no progress is banned: ' + fired)
    ok(decide({ ...base, screens: ['inv-screen'], dlg: { typed: true, waits: true, text: 'select inventory and eat', keys: [] }, buttons: [{ i: 0, text: 'inventory' }, { i: 1, text: 'eat', act: 'use' }] }, g.banned).i === 1, 'loop guard: the banned input gives way to the next')
    loopGuard(g, { ...S1, marks: { dlg: 'Katie: So what are you gonna do' } }, null); ok(!g.banned.size, 'loop guard: progress clears the bans')
    ok(!loopGuard({}, S1, { key: 'drive::::', do: 'drive' }), 'loop guard: a first drive is not counted') }
  { const g = {}, S1 = { tut: { phase: 'day', stop: 'shop' }, marks: { dlg: '' }, strings: ['0.5 mi - Mom\'s'] }, back = { key: 'click:::Esc back', do: 'click' }, dr = { key: 'drive::::', do: 'drive' }
    const fired = []; for (let k = 1; k <= 4; k++) { loopGuard(g, S1, null); loopGuard(g, S1, back); if (loopGuard(g, S1, dr)) fired.push(k) }
    ok(fired.join() === '3', 'fix 2 (12-20T23): the (back, drive) pair fires on its 3rd round, and counts afresh: ' + fired)
    ok(!g.banned.has(dr.key), 'fix 2: a drive is never banned (the caller reseats)')
    const h = {}; let f2 = 0; for (let k = 0; k < 6; k++) if (loopGuard(h, S1, dr)) f2++
    ok(!f2, 'fix 2: drive after drive (the line restarted with nothing between) is no loop') }
  ok(onPad('park Space for service') && onPad("park Space to sleep at mom's house") && onPad('tap Space twice for service hold I to start, then W to drive off') && onPad('hold I to start, then W to drive off') && !onPad('park') && !onPad(null), 'fix 1 (12-20T23): onPad')
  { const L = [0, 10, 20, 30, 40].map(x => ({ x, z: 0 }))
    ok(lineReversed(L, { x: 12, z: 2 }, { x: -1, z: 0 }) && !lineReversed(L, { x: 12, z: 2 }, { x: 1, z: 0.2 }) && !lineReversed(L, { x: 12, z: 2 }, { x: 0, z: 1 }) && lineReversed(L, { x: 41, z: 0 }, { x: -1, z: 0 }), 'fix 4 (12-20T23): lineReversed') }
  { // lane H4 (the 12-22T23 review): the pump of the objective, the reading time, the greyed button, the pack's start
    const far = { ...base, gps: true, strings: ['OBJECTIVE', '0.4 mi - the gas station'], tut: { stop: 'pump' } }
    ok(Math.round(objectiveLeftM(far.strings)) === 644, 'H4: the distance is read with the dash')
    ok(decide(far).do === 'drive', 'H4: the station 0.4 mi off is driven to, not seated at')
    ok(decide({ ...far, strings: ['OBJECTIVE', 'any words'] }).what === 'pump' && decide({ ...far, strings: ['OBJECTIVE', '200 ft - the gas station'] }).what === 'pump', 'H4: at the station, the pump')
    const w = n => Array(n).fill('word').join(' ')
    ok(readMs('click') === 1500 && readMs(w(20)) === 5000 && readMs(w(90)) === 8000, 'H4: readMs')
    ok(stillReading({ text: w(20), upMs: 4900 }) && !stillReading({ text: w(20), upMs: 5000 }) && !stillReading({ text: w(20), upMs: 0 }, true) && !stillReading(null), 'H4: stillReading')
    const cp = { ...base, gps: true, screens: ['camp-panel'], tut: { stop: 'camp' }, buttons: [{ i: 3, text: 'back', act: 'close' }] }
    ok(decide({ ...cp, makeLocked: true }).do === 'wait' && decide({ ...cp, buttons: [{ i: 5, text: 'make camp', act: 'camp-make' }] }).i === 5, 'H4: a greyed "make camp" is waited for')
    const R = [{ x: -50, z: 0 }, { x: 0, z: 0 }, { x: 50, z: 0 }]
    ok(lineBehind(R, { x: 0, z: 12 }, { x: 0, z: 1 }) && !lineBehind(R, { x: 0, z: 12 }, { x: 0, z: -1 }) && !lineBehind(R, { x: 0, z: 12 }, { x: 1, z: 0 }) && !lineBehind(R, { x: 0, z: 2 }, { x: 0, z: 1 }), 'H4: lineBehind') }
  { const seen = { caps: new Set(), strings: new Set() }
    ok(keyNamed('S', { strings: ['W gas · S brake · A D steer'] }, seen), 'fix 3 (12-20T23): S in the hint text')
    ok(keyNamed('S', { strings: [] }, seen), 'fix 3: still named once the hint has closed')
    ok(keyNamed('F', { strings: ['hold [F] till the sale reads $3.00'] }, seen), 'fix 3: the pump face\'s [F]')
    ok(!keyNamed('I', { strings: ['I need a hand here'] }, seen) && keyNamed('I', { keycaps: ['I'], strings: [] }, seen), 'fix 3: I as a word is no key; its keycap is')
    ok(!keyNamed('Q', { strings: ['Quarry road', 'FAQ'] }, seen) && !keyNamed('Space', { strings: ['Spacey'] }, seen) && keyNamed('Space', { strings: ['park Space for service'] }, seen), 'fix 3: only a whole token')
    ok(keyNamed('Enter', { dlg: { any: true }, strings: [] }, { caps: new Set(), strings: new Set() }), 'fix 3: press any key')
    const big = { caps: new Set(), strings: new Set() }; noteSeen(big, { strings: Array.from({ length: 3500 }, (_, i) => 's' + i) }); ok(big.strings.size === 3000 && !big.strings.has('s0') && big.strings.has('s3499'), 'fix 3: the oldest strings drop past 3000') }
  { const prev = { marks: { dlg: '' }, want: '' }
    ok(seatHolds({ seated: true, marks: { dlg: '' }, want: '' }, prev) && !seatHolds({ seated: true, marks: { dlg: 'Larry: Hey' }, want: '' }, prev) && !seatHolds({ seated: false, marks: {} }, prev)
      && seatHolds({ seated: true, marks: { dlg: 'Larry: Hey' }, want: '' }, { marks: { dlg: 'Larry: Hey' } }), 'fix 6 (12-20T23): a typed card is framed inside the seat window, once') }
  { const t = { stuckS: 0 }; closeStall(t, 0, 120000); closeStall(t, 130000, 145000); ok(t.stuckS === 135, 'fix 13 (run 4): a 120 s stall counts whole, and the next adds') }
  ok(/SKIPPED/.test(tutorialWords({ tutorialHow: 'skipped', tutorialS: 2400 })) && !/SKIPPED/.test(tutorialWords({ tutorialHow: 'free', tutorialS: 5 })), 'fix 13 (run 4): a skip is reported as a skip')
  ok(keyToPress({ any: true, text: 'Ring ring ring' }, new Set()) === 'Enter' && keyToPress({ any: true, text: 'Ring ring ring' }, new Set(['Ring ring ring'])) === null && keyToPress({ any: true, text: 'Stop here' }, new Set()) === null, 'run 5h fix 12: a press-any-key card is answered once on the drive')
  { const ring = { typed: true, waits: false, any: true, text: 'Ring ring ring' }   // 12-22 fixes 5, 6, 12
    ok(cardTurns(ring) && !cardTurns({ ...ring, live: true }) && !cardTurns({ ...ring, waits: true }) && !cardTurns(null), 'fix 5 (12-22): cardTurns')
    ok(!cardStopsDrive(ring) && cardStopsDrive({ ...ring, text: 'Now stop the truck' }) && keyToPress(ring, new Set()) === 'Enter', 'fix 5 (12-22): the phone\'s ring is turned on the drive, it does not stop it')
    ok(flatFrame(4177) && !flatFrame(18892) && !flatFrame(36624), 'fix 12 (12-22): the black frames of 12-22 are flat, the emptiest real one is not')
    ok(/looked, bought nothing/.test(choreWords({ kind: 'service' })) && !/oil/.test(choreWords({ kind: 'service' })) && /changed the oil/.test(choreWords({ kind: 'service', did: 'changed the oil' })) && /general store/.test(choreWords({ kind: 'stock' })), 'fix 6 (12-22): the service words say what was done') }
  ok(frameWaits({ dlg: { typed: false } }) && !frameWaits({ dlg: { typed: true } }) && !frameWaits({ dlg: null }) && !frameWaits({}), 'fix 14 (run 4): a typing card is not framed')
  ok(seatAtLineEnd(9.1) && seatAtLineEnd(30) && !seatAtLineEnd(31) && !seatAtLineEnd(null), 'fix 1 (run 5b): at the line end, objective within 30 m seats; none or far does not')
  ok(preSkipStep({ campRow: true, campOn: true }, false, false) === 'z' && preSkipStep({ campRow: true, campOn: true }, true, false) === 'esc' && preSkipStep({ campRow: false, campOn: true }, false, false) === 'esc' && preSkipStep({}, false, true) === 'skip', 'run 5g fixes 17/21: before the skip Z (hunt lit), then Esc, then the skip')
  ok(disarmStep(true, { campRow: false, campOn: true }) === 'wait' && disarmStep(true, { campRow: true, campOn: true }) === 'press' && disarmStep(true, { campRow: true, campOn: false }) === 'done' && disarmStep(false, { campRow: true, campOn: true }) === 'done', 'fix 10 (run 4): Z only once the tent row shows, never when the hunt is already off')
  // 12-22 (PC 21-30): the stalled screen itself: seated on the site already parked, the box says "park Space again to make camp", the line refuses ("already at the line's end")
  { const site = { ...base, prompt: 'park Space again to make camp', parked: true, campSite: true, campRow: true, campOn: true, gps: true, tut: { phase: 'day', stop: 'camp' }, strings: ['OBJECTIVE', 'make camp'] }, seated = new Set(['assist:::campsite'])
    ok(decide(site, seated).do === 'park', 'PC 21-30: parked on a campsite at the camp stop: the brake is pulled again, not the line driven: ' + JSON.stringify(decide(site, seated)))
    ok(decide({ ...site, prompt: 'any other words', strings: ['OBJECTIVE', 'pitch the tent'] }, seated).do === 'park', 'PC 21-30: whatever the box and the objective say')
    ok(decide({ ...site, dlg: { typed: true, waits: true, live: true, text: 'See that bar?', keys: [] } }, seated).do === 'park', 'PC 21-30: her live card over it changes nothing')
    // lane H6 fix 11 (12-23 11:45): on a 47 % site, the objective still 0.1 mi off: the line was driven to a 14 % one
    { const far = ['OBJECTIVE', '0.1 mi - the old McGill ranch'], ask = { typed: true, waits: true, text: 'Then park and make camp.', keys: [] }
      ok(decide({ ...site, strings: far }, seated).do === 'park' && decide({ ...site, strings: far, dlg: ask }, seated).do === 'park' && decide({ ...site, strings: far, dlg: ask, campSite: false }, seated).do === 'drive', 'lane H6: on a flat site at the camp stop the truck parks, however far the objective is') }
    ok(decide({ ...site, campSite: false }, seated).do !== 'park' && decide({ ...site, tut: { phase: 'free' } }).do === 'free', 'PC 21-30: not off a site, and never in free roam (a parked truck stays parked)')
    ok(decide({ ...site, screens: ['camp-panel'], campSite: false, prompt: null, buttons: [{ i: 7, text: 'pitch it', act: 'camp-make' }] }, seated).i === 7, 'PC 21-30: then the camp card\'s make button, by its id') }
  { const camp = { ...base, prompt: 'park Space to make camp', parked: false, strings: ['240 ft Make camp'] }
    ok(decide(camp).do === 'park', 'fix 5: the camp box reads as a park prompt')
    ok(decide({ ...camp, dlg: { typed: true, waits: false, any: true, text: 'Katie: wow' } }).label === 'Enter', 'fix 6: cards turn first, the park comes after them (Space would turn a card)') }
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
  { const seen = new Set(), d = { waits: true, typed: true, keys: ['N'], text: 'Press N to see the job again' }
    ok(keyOnlyCard(d) && !keyOnlyCard({ ...d, text: 'Press N, then park by the sign' }) && !keyOnlyCard({ ...d, keys: [] }) && !keyOnlyCard({ ...d, waits: false }) && !keyOnlyCard(null), 'keyOnlyCard')
    ok(clickAgain('a', 'a', 3, seen) && !clickAgain('a', 'a', 3, seen) && !clickAgain('a', 'b', 4, seen) && clickAgain('a', 'a', 4, seen), 'clickAgain: once per screen and control, never after a change') }
  { // run 5e fixes
    const cond = { dlg: { typed: true, waits: true, text: "The front left's flat. Back out with Esc.", keys: ['Esc'] }, rings: [{ i: 7, text: 'tire', disp: true }], buttons: [], strings: [] }
    ok(decide(cond).do === 'key' && decide(cond).label === 'Esc', 'fix 1: a display ring (condition-screen part) waits behind the key the card names')
    ok(decide({ ...cond, dlg: { ...cond.dlg, keys: [], text: 'Look at the tire.' } }).do === 'click', 'fix 1: no key named: the ring is still clicked')
    ok(decide({ ...cond, rings: [{ i: 7, text: 'shelf', disp: false }] }).do === 'click', 'fix 1: a ring that is the target (shelf, slot, row) stays first')
    { const pk = { dlg: { typed: true, waits: true, text: 'Now put your spare on: Tab, then the mounted tire', keys: ['Tab'] }, screens: ['inv-screen', 'dmg-screen'],
        rings: [{ i: 5, text: 'Front left', inv: false }, { i: 6, text: '1', inv: true }], buttons: [{ i: 9, text: 'use', act: 'use', inv: true }] }
      { const sw = { ...pk, picking: true, rings: [{ i: 2, text: '1', inv: true }, { i: 5, text: 'Front left', on: true }], buttons: [...(pk.buttons ?? []), { i: 7, text: 'Swap it on — 2h 00m', act: 'pick-do' }] }   // run 5j
        ok(decide(sw).i === 7 && decide({ ...sw, buttons: pk.buttons ?? [] }).i !== 2, 'run 5j: corner picked: the screen\'s "Swap it on" wins, and the bag\'s ringed slot under it is never clicked') }
      ok(decide({ ...pk, picking: true }).i === 5 && decide({ ...pk, picking: false }).i === 9 && decide({ ...pk, picking: true, rings: [{ i: 5, text: 'Front left', disp: true }] }).i === 5, 'run 5g item 0: the picking screen\'s ring beats the bag\'s use') }
    ok(!cardStopsDrive({ typed: false, waits: true, text: 'Forget where you\'re going? Press', keys: [] }) && cardStopsDrive({ typed: false, text: 'Now stop the truck' }) && !cardStopsDrive({ typed: true, waits: true, text: 'Press N to see the job again.', keys: ['N'] }) && cardStopsDrive({ typed: true, waits: true, text: 'Press N and park', keys: ['N'] }), 'fix 5: a card still typing does not stop the drive; a finished non-key card does')
    { const d = { waits: true, typed: true, keys: ['N'], text: 'Press N to see the job again' }, seen = new Set()
      ok(keyToPress(d, seen) === 'N' && keyToPress(d, new Set([d.text])) === null && keyToPress({ ...d, text: 'Press N and park' }, seen) === null && keyToPress(null, seen) === null, 'run 5g fix 6: a key-only card is pressed once') }
    const shelf = { sig: 'x', buttons: [{ text: 'Esc back' }, { text: 'Bag of peanuts $1.44' }] }, menu = { sig: 'x', buttons: [{ text: 'Esc back' }, { text: 'Shop' }] }
    ok(withBtnSig({ ...shelf }).sig !== withBtnSig({ ...menu }).sig && withBtnSig({ ...shelf, buttons: [{ text: 'Esc back' }, { text: 'Bag of peanuts $2.10' }] }).sig === withBtnSig({ ...shelf }).sig, 'fix 5: the shelf and the menu differ by their buttons, a price tick does not')
    const ts = { km: 25.5, driveS: 900, stuckS: 46, reseats: 2, tutorialS: 3600 }
    ok(driveStep(0, 0.5) === 0 && driveStep(5, 0.5) === 0.5 && driveStep(5, 9) === 2 && driveStep(80, 0.5) === 0, 'run 5j item 5: a stand-still adds no drive time, a seat jump neither')
    ok(tutorialOnlyFill({ km: 0, reseats: 0 }, ts).km === 25.5 && tutorialOnlyFill({ km: 0, reseats: 0 }, ts).tutorialOnly && tutorialOnlyFill({ km: 3 }, ts).km === 3 && tutorialOnlyFill({ km: 0 }, { km: 0, tutorialS: 0 }).km === 0, 'fix 4: a tutorial-only summary is filled, a free-play one is not') }
  console.log(fails.length ? 'FAIL\n  ' + fails.join('\n  ') : 'PASS'); process.exit(fails.length ? 1 : 0)
}
