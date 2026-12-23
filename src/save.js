// src/save.js — the story run's ONE save slot (FEAT-42; run-shape.md "Saving").
//
// A ROLLING autosave, NOT a checkpoint (owner, 2026-10-29, amending the 2026-07-29 "written on quit,
// deleted on load"): main.js overwrites this one record about once a second while a run is live, and
// again the instant the tab is hidden or closed — so a closed tab, a browser crash, a lid close or a
// power cut costs about a second, never the run. There is never more than one record and it is never
// older than "now", so there is no earlier state to scum back to; that, not deleting on load, is what
// keeps death permanent. A resume therefore reads the record and leaves it — a crash during the
// resume's own load must not lose the run either. No export (a downloadable save is a reload button).
//
// The world is never in here: every resume regenerates it cold from the seed (owner, 2026-09-22).
// Same storage discipline as settings.js — storage can be missing, blocked or hold junk, and every
// failure lands on "no save", which for a run save is the correct direction (the run is gone).

import { RENAMED } from '../data/parts.js'
import { browserStorage } from './settings.js'

const KEY = 'autos-run/1'
// A part id the catalog retired (data/parts.js RENAMED, FEAT-176), quoted as a key or a value, anywhere in the record.
const RETIRED = new RegExp(`"(${Object.keys(RENAMED).join('|')})"`, 'g')
export const RUN_SAVE_VERSION = 1

// ONE TAB WRITES. The slot is shared by every tab of the site: with the run open in two, each overwrote the other every
// second, and a run that ended in one was written back by the other. The tab that last started or continued a run owns
// the slot; an older tab neither writes nor clears it.
const TAB_KEY = 'autos-run-tab/1'
let _tab = null
/** This tab starts or continues the run: the slot is its own from here. */
export function claimRun (storage = browserStorage()) {
  const id = Math.random().toString(36).slice(2)
  try { storage.setItem(TAB_KEY, id); _tab = id } catch { _tab = null }
}
/** Has another tab taken the slot since this one claimed it? */
export function runTaken (storage = browserStorage()) {
  try { return _tab !== null && (storage.getItem(TAB_KEY) ?? _tab) !== _tab } catch { return false }
}

/** Write the run. Returns false when storage refused it (blocked, full) or another tab owns it — the caller says so. */
export function putRun (data, storage = browserStorage()) {
  if (runTaken(storage)) return false
  try { storage.setItem(KEY, JSON.stringify({ v: RUN_SAVE_VERSION, data })); return true } catch { return false }
}

/** The saved run, or null. A corrupt or other-version record is DISCARDED (the run is gone — never half-restored). */
export function loadRun (storage = browserStorage()) {
  let raw = null
  try { raw = storage.getItem(KEY) } catch { return null }
  if (raw == null) return null
  try {
    const rec = _parse(raw)
    if (rec?.v === RUN_SAVE_VERSION && rec.data) return rec.data
  } catch { /* corrupt */ }
  clearRun(storage)
  return null
}

/** Is there a run to continue? */
export function hasRun (storage = browserStorage()) {
  try { return storage.getItem(KEY) != null } catch { return false }
}

/** Discard the run: a new game over it, or the run's end. */
export function clearRun (storage = browserStorage()) {
  if (runTaken(storage)) return
  try { storage.removeItem(KEY) } catch { /* blocked → there was nothing to clear */ }
}

// ── The winning trucks (FEAT-205, DEC-575) ──────────────────────────────────────────────────────
// A won run appends its truck here, in its own slot, beside the run save — and the run's end deletes the run save,
// not this. Player state only (DEC-008): { parts: PartsSystem.snapshot(), gearbox } — never the world. Every win is kept,
// in win order: index 0 is "Winning truck 1" (truckName; renaming comes later). Free roam fits one; the wear is not
// carried (free roam wipes damage on every seat).
const TRUCKS_KEY = 'autos-trucks/1'
const TRUCK_KEY = 'autos-truck/1'   // DEC-575: the old single-truck slot, adopted as truck 1 by the first read

/** The name of the winning truck at list index `i`. */
export const truckName = (i) => `Winning truck ${i + 1}`

const _validTruck = (t) => !!t?.parts?.fitted
const _parse = (raw) => JSON.parse(raw.replace(RETIRED, (_, id) => `"${RENAMED[id]}"`))

/** All winning trucks, oldest first; [] when none (corrupt, other version — a bad record is dropped). */
export function loadTrucks (storage = browserStorage()) {
  let raw = null, old = null
  try { raw = storage.getItem(TRUCKS_KEY); old = storage.getItem(TRUCK_KEY) } catch { return [] }
  let list = []
  if (raw != null) {
    try { const rec = _parse(raw); if (rec?.v === RUN_SAVE_VERSION && Array.isArray(rec.trucks)) list = rec.trucks.filter(_validTruck) } catch { /* corrupt */ }
  }
  if (old != null) {   // migrate the single truck to truck 1 (ahead of any later list: it was won first)
    try { const t = _parse(old); if (t?.v === RUN_SAVE_VERSION && _validTruck(t.truck)) list = [t.truck, ...list] } catch { /* corrupt */ }
    try { storage.setItem(TRUCKS_KEY, JSON.stringify({ v: RUN_SAVE_VERSION, trucks: list })); storage.removeItem(TRUCK_KEY) } catch { /* blocked: read again next time */ }
  }
  return list
}

/** Append a winning truck. Returns false when storage refused it. */
export function putTruck (truck, storage = browserStorage()) {
  const trucks = [...loadTrucks(storage), truck]
  try { storage.setItem(TRUCKS_KEY, JSON.stringify({ v: RUN_SAVE_VERSION, trucks })); return true } catch { return false }
}

/** Winning truck at list index `i`, or null. */
export const loadTruck = (i, storage = browserStorage()) => loadTrucks(storage)[i] ?? null

// ── The mission board's history ─────────────────────────────────────────────────────────────────
// OfferBoard is a pure function of (seed, roster, creation hour) and the calls made on it, and each
// mutator advances the board's own clock to its nowH. So the board's history IS its call list: wrap
// every mutator once, where the board is built, log the calls that took (a truthy return), and a
// resume rebuilds the board and replays them. Every caller is covered without touching one — a new
// mutator only has to be named here and return truthy when it changed something.
const BOARD_OPS = ['postTutorial', 'take', 'complete', 'abandon', 'openLines', 'spend']   // spend: DEC-289; postTutorial: FEAT-395
const TIME_ARG = { postTutorial: 3, take: 1, complete: 1, abandon: 1, openLines: 0 }   // where each op carries its clock stamp

/** Wrap `board`'s mutators to log into the returned { t0H, events }, after replaying `events` onto it. */
export function logBoard (board, t0H, events = []) {
  const log = { t0H, events: [] }
  for (const op of BOARD_OPS) {
    const f = board[op]
    if (typeof f !== 'function') continue
    board[op] = (...a) => {
      // BUG-305: the board's clock only moves forward and queries (not logged) move it. A call stamped EARLIER than that
      // clock (a rewound day clock) finds the board already at its later time; a replay, which only advances at events,
      // would not. So log the board's own clock first, when the call's stamp does not cover it (spend has no stamp).
      const n0 = board._now, at = a[TIME_ARG[op]] ?? -Infinity
      const r = f.apply(board, a)
      if (r) { if (n0 > at) log.events.push(['advance', n0]); log.events.push([op, ...a]) }
      return r
    }
  }
  // BUG-152: a faithful replay takes every event (the board is pure, and only calls that took were
  // logged). One that no longer takes is dropped from the new log and every later save carries the
  // loss: a roster re-sited between sessions lost mom's take + complete and her casserole came back.
  // An integrity check at load, so any future drift is loud instead of quiet.
  // FEAT-184: an op the board no longer has (the casserole's openFirst) counts as dropped, never a throw.
  const dropped = events.filter(([op, ...a]) => op === 'advance' ? (board.advance(...a), false) : !BOARD_OPS.includes(op) || !board[op](...a)).length
  if (dropped) console.error(`[save] board replay dropped ${dropped} of ${events.length} events`)
  return log
}
