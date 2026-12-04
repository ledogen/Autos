// ── SM-3: the jalopy — the truck a story run starts in (SM-INV-7) ────────────────────────────────
//
// A seeded roll over the parts and every damage track (owner, 2026-10-21): a used Ranger that still
// runs. The architecture stays the factory's — stock springs, shocks and brakes, the open diff, no
// lift — and the roll is WEAR, plus one old tire and sometimes no front bar, so every run is still
// winnable. Each corner and each axle draws its own number.
//
// Run-layer randomness (DESIGN.md: "jalopy rolls" stay free): main.js hands it a fresh seed per run,
// the gate a fixed one. Pure: no THREE, no DOM.

import { SLOTS, takes, stockPart } from '../data/parts.js'
import { TRACKS } from './damage.js'
import { mulberry32 } from './seed.js'

/** Starting condition per damage class, [lo, hi], drawn evenly per track.
 *  FEAT-325 (arc trial, owner 2026-11-23): tires "around 50%" → 40–60 %; shocks and springs "roll at 30-50%"; FEAT-357 / DEC-624 (owner 2026-12-03, springs came out 34 %): springs and dampers 60–80 %, centred on 70. */
export const JALOPY_COND = {
  tire: [0.4, 0.6], wheel: [0.7, 1], alignment: [0.75, 1],
  spring: [0.6, 0.8], damper: [0.6, 0.8], brake: [0.35, 0.75],
  engine: [0.55, 0.85], filter: [0.4, 0.8], oil: [0.6, 0.8], radiator: [0.5, 0.9], transmission: [0.5, 0.85],
  headlights: [0.6, 1], armor: [0.5, 0.9],
}
/** The sockets that don't always get the stock part: per kind of socket, part id → weight. */
export const JALOPY_PARTS = {
  arbFront: { arbFrontStock: 90, arbFrontNone: 10 },
}
// FEAT-325 (arc trial, owner 2026-11-23: "start with all 4 tires old"), replacing FEAT-201's one old front tire.
export const JALOPY_OLD_TIRES = ['tireFL', 'tireFR', 'tireRL', 'tireRR']
// FEAT-325 (arc trial): the run starts on the detuned four-cylinder (data/parts.js engineI4); the V6 is the shop's swap.
export const JALOPY_ENGINE = 'engineI4'
/**
 * BUG-270: what a run's truck started with in `socket` — the baseline the run-end card reads upgrades against. It is NOT the
 * catalogue's `stock` flag (that is free roam's V6): the jalopy's own four-cylinder is not an upgrade, the shop's V6 swap is.
 */
export const jalopyStart = (socket) => socket === 'engine' ? JALOPY_ENGINE : stockPart(socket)
/** The spare in the inventory: always one (FEAT-201), an old tire on the steel wheel, worn. */
export const JALOPY_SPARE = { tire: 'tireOld', cond: [0.4, 0.8] }

/**
 * Roll the run's truck onto `parts`, `damage` and `inventory` (all freshly started: stock, new, the
 * starting kit). The caller republishes the damage model.
 */
export function rollJalopy ({ parts, damage, inventory }, seed) {
  const rand = mulberry32(seed)
  const span = ([lo, hi]) => lo + (hi - lo) * rand()
  const pick = (w) => {
    let r = rand() * Object.values(w).reduce((a, b) => a + b, 0)
    return Object.keys(w).find(id => (r -= w[id]) < 0)
  }
  // Parts first: fitting one sets its track new, and the wear goes on after.
  for (const socket of Object.keys(SLOTS)) {
    const w = JALOPY_PARTS[takes(socket)]
    if (w) parts.fit(pick(w), null, socket)
  }
  for (const corner of JALOPY_OLD_TIRES) parts.fit('tireOld', null, corner)
  parts.fit(JALOPY_ENGINE, null, 'engine')
  for (const [id, t] of Object.entries(TRACKS)) {
    if (t.clutchOnly) continue   // FEAT-166: the jalopy's diff is open; clutch packs fitted later come new
    const range = JALOPY_COND[t.cls]
    // Alignment is bent GEOMETRY with the track as its readout (damage.js _bendWheel): a bend of at
    // most 1 − lo of full keeps the readout inside the range.
    if (t.cls === 'alignment') damage._bendWheel(t.wheel, span([0, 1 - range[0]]))
    else damage.set(id, span(range))
  }
  inventory.grant('spareTire', 1, { tire: JALOPY_SPARE.tire, cond: span(JALOPY_SPARE.cond) }, 'start')
}
