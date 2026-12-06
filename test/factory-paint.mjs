// GATE (FEAT-241): the seven factory paints. Pure node.
//   1. Seven distinct, named paints with a valid flat hex.
//   2. rollPaint is deterministic for a given random stream and always returns one of the seven (edges 0 and 0.999..).
//   3. Over a sweep every paint comes up (the roll is not stuck).
//   4. The run's paint id survives the run save (putRun/loadRun JSON) and resolves back to the same hex; a null paint
//      (free roam, the tutorial, an old save) resolves to null so main.js keeps today's colour.
import { FACTORY_PAINTS, rollPaint, paintHex } from '../data/factory-paints.js'
import { putRun, loadRun } from '../src/save.js'

let fails = 0
const check = (label, ok) => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}`); if (!ok) fails++ }
const lcg = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
const ids = FACTORY_PAINTS.map(p => p.id)

check('seven paints', FACTORY_PAINTS.length === 7)
check('ids and hexes distinct, hex valid, named', new Set(ids).size === 7 && new Set(FACTORY_PAINTS.map(p => p.hex)).size === 7 &&
  FACTORY_PAINTS.every(p => /^#[0-9a-f]{6}$/.test(p.hex) && p.name && p.code))
check('roll deterministic for a stream', rollPaint(lcg(7)) === rollPaint(lcg(7)))
check('roll edges stay in range', ids.includes(rollPaint(() => 0)) && ids.includes(rollPaint(() => 0.9999999)))
const seen = new Set(); const r = lcg(1)
for (let i = 0; i < 500; i++) seen.add(rollPaint(r))
check('every paint comes up', seen.size === 7 && [...seen].every(id => ids.includes(id)))
const m = new Map(); const st = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }
for (const id of ids) { putRun({ paint: id }, st); check(`${id} survives save and resume`, paintHex(loadRun(st).paint) === FACTORY_PAINTS.find(p => p.id === id).hex) }
check('null paint keeps today\'s colour', paintHex(null) === null && paintHex(undefined) === null)

if (fails) { console.log(`${fails} FAILED`); process.exit(1) }
console.log('PASS')
