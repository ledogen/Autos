// test/road-battery-gates.mjs — INFRA-19: the eleven gates that each build the whole BUG-56 road battery
// (test/lib/road-battery.mjs WINDOWS, 9 windows on RANGER_PARAMS) run in ONE process, so each window is built once
// and handed to every gate (shareWindows() memoises buildWindow). Each gate's own file is unchanged and still runs
// alone: `node test/<gate>.mjs`. Its output here is the same as alone, line for line (proven at INFRA-19's landing).
//
// To move a gate off the shared battery (e.g. onto its own seeds): delete its line below and register its file in
// test/gates.mjs again. The imports are string literals on purpose: run-all.mjs's import graph reads them, so an
// edit to any gate below (or its closure) selects this file.
import { shareWindows } from './lib/road-battery.mjs'

const GATES = [
  ['junction-stitch',  () => import('./junction-stitch.mjs')],
  ['road-carve-walls', () => import('./road-carve-walls.mjs')],
  ['node-pin',         () => import('./node-pin.mjs')],
  ['road-grade',       () => import('./road-grade.mjs')],
  ['pad-census',       () => import('./pad-census.mjs')],
  ['wye-release',      () => import('./wye-release.mjs')],
  ['promoted-node-id', () => import('./promoted-node-id.mjs')],
  ['road-clearance',   () => import('./road-clearance.mjs')],
  ['vertical-curvature', () => import('./vertical-curvature.mjs')],
  ['road-pad-fill',    () => import('./road-pad-fill.mjs')],
  ['connector-deck',   () => import('./connector-deck.mjs')],
]

shareWindows()
const exit = process.exit, failed = []
for (const [name, load] of GATES) {
  const t0 = Date.now()
  console.log(`\n┄┄ ${name}`)
  let code = 0
  // A gate ends with process.exit(code); here that ends only the gate, not the run.
  process.exit = (c = 0) => { throw { gateExit: c } }
  try { await load() } catch (e) { if (e?.gateExit === undefined) { console.log(e); code = 1 } else code = e.gateExit }
  process.exit = exit
  if (code) failed.push(name)
  console.log(`┄┄ ${name}: ${code ? 'FAIL' : 'PASS'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
}
console.log(`\nroad battery gates: ${failed.length ? `FAILED ${failed.join(', ')}` : `all ${GATES.length} PASS`}`)
exit(failed.length ? 1 : 0)
