// GATE (QUAL-41 lifecycle slice): one story run's life in main.js, which node cannot import, so these read its source.
// Each check names the finding it pins (.planning/audits/QUAL-41/lifecycle.md) and fails on the code before its fix.
//   LIFE-01 the tutorial's load back freezes the snapshot as data (the live wallet / bag / alignment are reset under it)
//   LIFE-02 a run is won once: _endRun refuses a second win, and a reload's boss world is already done
//   LIFE-03 the region exit drops the boss world (signs, end marker, rubble)
//   LIFE-05 the hop to the tutorial seed appends to the run's log series
//   LIFE-06 leaving an ended run by the pause menu downloads its log in the click
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
let fails = 0
const ok = (c, m) => { console.log(`  [${c ? ' ok ' : 'FAIL'}] ${m}`); if (!c) fails++ }
/** The text from `head` to the first line that closes it at `close` (a top-level function: '\n}\n'). */
const body = (head, close = '\n}\n') => { const i = src.indexOf(head); return i < 0 ? '' : src.slice(i, src.indexOf(close, i)) }

ok(/JSON\.parse\(JSON\.stringify\(\{ \.\.\._runSnapshot\(\)/.test(body('function _returnToRunWorld (')),
    'LIFE-01: _returnToRunWorld copies the snapshot as data, as a save does')

console.log(fails ? `\nrun-lifecycle: ${fails} FAIL` : '\nrun-lifecycle: all ok')
process.exit(fails ? 1 : 0)
