// FEAT-410 / BUG-334 (DEC-765, DEC-767): the plain System lines that say what just happened: the docked pay, the tow bill, the
// morning after a sleep, a time skip, food about to rot. PURE: strings from numbers the owning systems hand in (economy.js the
// pay and the tow, day.js the clock and energy, inventory.js the spoil time). Words are the lane's, awaiting the owner's check (DEC-767).
import { formatMoney } from './economy.js'
import { formatDistance, formatSpeed } from './units.js'
import { formatGameDuration } from './offer-board.js'

/** Food spoiling within this many game hours is warned about, once, as it crosses the line. */
export const ROT_WARN_H = 2
/** A time skip shorter than this stays silent (a 30 min chore, a 10 min pour). */
export const SKIP_SAY_H = 2

const pctOf = (h) => `${Math.floor(h * 100)}%`   // as the condition bar prints it (main.js _updateFragileG)
/** A load's phrase (data/offers.js) at the head of a sentence: "a crate of eggs" → "The crate of eggs", "grandma's vase" → "Grandma's vase". */
const theLoad = (phrase = 'load') => {
  const p = phrase.split(',')[0].replace(/^(a|an|the) /, '')
  return /^\S+'s /.test(p) ? p[0].toUpperCase() + p.slice(1) : `The ${p}`
}
const atSpeed = (k) => k.mps > 2 ? ` at ${formatSpeed(k.mps)}` : ''
/** FEAT-400: one blow took a big share of a fragile load (fragile.js makeKnock's `k`): what happened, how fast, what it cost. [DEFAULT] words. */
export const knockLine = (phrase, k) => `${theLoad(phrase)} took a hard ${k.landing ? 'landing' : 'knock'}${atSpeed(k)}`
  + (k.to > 0 ? `: ${pctOf(k.from)} → ${pctOf(k.to)}.` : ' and broke.')

/** DEC-823: a fragile job's damage line, [what, how much]; null when nothing was docked (the card then says nothing). `worst`: the job's
 *  worst blow (knockLine's `k`), named when there was one. */
export const damageLine = (dockPct, dock, worst = null) => dockPct > 0 ? [`−${dockPct} % damage`
  + (worst ? ` (worst ${worst.landing ? 'landing' : 'knock'}: ${pctOf(worst.from)} → ${pctOf(worst.to)}${atSpeed(worst)})` : ''), `−$${formatMoney(dock)}`] : null

/** FEAT-400: how close a time-ranked drive came to the next better rank (par.js gradeRun `next`): "16 s off a B". Null at the
 *  top rank. Rounded up, so a miss never reads 0 s. [DEFAULT] words. */
export function rankGapLine (next) {
  if (!next) return null
  const s = Math.ceil(next.s), m = Math.floor(s / 60)
  return `${m ? `${m} min ` : ''}${s % 60 || !m ? `${s % 60} s ` : ''}off ${'AS'.includes(next.letter) ? 'an' : 'a'} ${next.letter}`
}
/** FEAT-400: a haul's or a freight job's letter is its count or its weight (DEC-018) while the tip under it is paid on time, so a slow
 *  B reads as wrong pay. Said only when the two differ: "B for the weight, C on time". Null on every other job. [DEFAULT] words. */
export const rankAxisLine = (kind, letter, onTime) => kind && letter !== onTime
  ? `${letter} for the ${kind === 'haul' ? 'bundles delivered' : 'weight'}, ${onTime} on time` : null
/** The care bonus's line, [what, how much]: a fragile load at or above its top dock line (economy.js splitPayout `care`), with
 *  FEAT-400's praise in its place at 100 % (the live bar's own floor: anything under 1 reads 99 %). A job that pays no bonus
 *  (the tutorial's flat pay) keeps the praise alone. Null otherwise. [DEFAULT] words. */
export const careLine = (health, care = 0) => {
  const what = health >= 1 ? 'Delivered without a scratch' : care > 0 ? 'Handled with care' : null
  return what && [what, care > 0 ? `+$${formatMoney(care)}` : null]
}
/** DEC-848: why a fragile job's deed is not its letter's (economy.js settle `deedMove`), for the deed row's brackets; null when it
 *  is. [DEFAULT] words. */
export const deedMoveLine = (letter, health, move = 0) => move > 0 ? `${letter}, and ${health >= 1 ? 'not a scratch on it' : 'handled with care'}`
  : move < 0 ? 'the load arrived badly knocked about' : null
/** FEAT-400: the ONE wording of a lost item, the offer card's own words (DEC-254): the rank bar's beat and the result card. [DEFAULT] */
export const ITEM_LOST = 'Optional item lost'

/** FEAT-400: what a barricade row across a road says the first time the truck comes up to one (DEC-509): the region's edge, whose way out is
 *  the expedition's (data/dialogue.js CAMP_GATE's words), or the boss road (`boss`), which the camp opens when its run is taken.
 *  `met`: he has the deeds. [DEFAULT] words. */
export const closedRoadLine = (boss, met, deeds) => 'Road closed. ' + (boss
  ? met ? 'The expedition opens it when you take their run.' : `The expedition opens it for their driver: ${deeds} good deeds and you're in.`
  : met ? 'The way out is with the expedition, and they will take you now.' : `The way out is with the expedition: ${deeds} good deeds and you're in.`)

export const towLine = (km, price, hours) =>
  `Towed ${formatDistance(km * 1000)} · ${price > 0 ? '$' + formatMoney(price) : 'free'} · ${formatGameDuration(hours)}`

const hourOf = (clockH) => ((clockH % 24) + 24) % 24
/** "6:30 am", "12:05 pm". */
export function clockText (clockH) {
  const m = Math.round(hourOf(clockH) * 60) % 1440, h = Math.floor(m / 60)
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** After sleep: `hours` slept, the clock now, the energy stage read off day.js (rested / sleepy / tired / exhausted). */
export const morningLine = (hours, clockH, stage) => `Slept ${formatGameDuration(hours)} · woke ${clockText(clockH)} · ${stage}`

const periodOf = (clockH) => { const h = hourOf(clockH); return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night' }
/** After an awake skip from clock `fromH` of `hours` game hours: null when short. Named by the middle of the span. */
export const skipLine = (fromH, hours) =>
  hours >= SKIP_SAY_H ? `You spent the ${periodOf(fromH + hours / 2)} · ${formatGameDuration(hours)} passed` : null

/**
 * Food about to rot. `rows` are InventorySystem.list() rows ({id, name, spoilH}); `warned` the Set of ids already warned.
 * Mutates `warned` (adds a crossing id, drops one that is safe again) and returns the lines to say now.
 */
export function rotLines (rows, warned) {
  const out = [], near = new Set()
  for (const r of rows) {
    if (r.spoilH == null || r.spoilH > ROT_WARN_H) continue
    near.add(r.id)
    if (!warned.has(r.id)) { warned.add(r.id); out.push(`${r.name} spoils in ${formatGameDuration(r.spoilH)}`) }
  }
  for (const id of warned) if (!near.has(id)) warned.delete(id)
  return out
}

/** FEAT-400: what the inventory's slots hold, by name with a count: "Old tire ×2, Air filter, Pack". `rows`: InventorySystem.list(). */
export function heldNames (rows) {
  const n = new Map()
  for (const r of rows) n.set(r.name, (n.get(r.name) ?? 0) + 1)
  return [...n].map(([name, k]) => k > 1 ? `${name} ×${k}` : name).join(', ')
}
