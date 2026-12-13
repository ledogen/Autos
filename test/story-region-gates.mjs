// test/story-region-gates.mjs — INFRA-19: the story-region gates (camp-reach, poi-headroom, poi-driveway, stub-turnaround) in ONE process on
// the shared STORY_SEEDS (test/lib/story-region.mjs), each seed's region built once and handed to every gate (shareRegions()).
// Each gate's own file is unchanged in behavior and still runs alone: `node test/<gate>.mjs`. camp-reach runs first: it reads
// the road half only, before the POI build touches the region.
// To move a gate off the shared set: delete its line below and register its file in test/gates.mjs again. The imports are
// string literals on purpose: run-all.mjs's import graph reads them.
import { shareRegions } from './lib/story-region.mjs'

const GATES = [
  ['camp-reach',    () => import('./camp-reach.mjs')],
  ['poi-headroom',  () => import('./poi-headroom.mjs')],
  ['poi-driveway',  () => import('./poi-driveway.mjs')],
  ['stub-turnaround', () => import('./stub-turnaround.mjs')],
]

shareRegions()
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
console.log(`\nstory region gates: ${failed.length ? `FAILED ${failed.join(', ')}` : `all ${GATES.length} PASS`}`)
exit(failed.length ? 1 : 0)
