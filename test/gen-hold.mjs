// test/gen-hold.mjs — QUAL-38 step 4 gate: the PERF-33 freeze guard's timing (src/gen-hold.js).
// The constants as found in main.js before the move: enter when ready ground ahead < 2 s of travel, release
// at >= 3 s (hysteresis), give up after > 8 s held, then a 5 s cooldown; the warning lingers 3 s after a hold.
// `readyAheadS(lookS)` is stubbed: `ahead` is the seconds of ready ground the world reports this frame.
import { createGenHold } from '../src/gen-hold.js'

const fails = []
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails.push(msg) }
const looks = []
const stub = ahead => lookS => { looks.push(lookS); return ahead }

// No hold when ready, and none when stopped (Infinity).
{ const g = createGenHold()
  check(!g(10, true, stub(2.0)).hold, 'ahead = 2.0 s (not < 2) does not hold')
  check(!g(10.1, true, stub(Infinity)).hold, 'all ready / stopped does not hold')
  check(!g(10.2, true, stub(2.0)).warn, 'no hold, no warning') }

// Enter under 2 s; hysteresis: stays held at 2.9 s, releases at 3 s.
{ const g = createGenHold(); looks.length = 0
  let r = g(10, true, stub(1.99))
  check(r.hold && r.warn, 'ahead 1.99 s holds and warns')
  check(looks.join() === '2', 'entry looks 2 s ahead')
  looks.length = 0
  check(g(11, true, stub(2.9)).hold, 'held: 2.9 s ahead stays held (release needs 3 s)')
  check(looks.join() === '3', 'while held it looks 3 s ahead')
  r = g(12, true, stub(3.0))
  check(!r.hold, 'released at 3.0 s ahead')
  check(r.warn && g(13.99, true, stub(5)).warn && !g(14, true, stub(5)).warn, 'warning lingers 3 s after the last held frame (11 → 14)')
  check(g(15.1, true, stub(1)).hold, 'a normal release has no cooldown: holds again at once') }

// Give up after > 8 s, then a 5 s cooldown.
{ const g = createGenHold()
  g(100, true, stub(0))
  check(g(108, true, stub(0)).hold, 'held at exactly 8 s (give-up is > 8)')
  check(!g(108.01, true, stub(0)).hold, 'gives up past 8 s even with no ground ready')
  looks.length = 0
  check(!g(113, true, stub(0)).hold, 'cooldown: no hold 4.99 s after giving up')
  check(looks.length === 0, 'cooldown: the world is not even queried')
  check(g(113.01, true, stub(0)).hold, 'cooldown over at give-up + 5 s: holds again') }

// Guard off: releases at once, never queries the world (the systems may not exist), no cooldown after.
{ const g = createGenHold()
  g(50, true, stub(0)); looks.length = 0
  const r = g(51, false, stub(0))
  check(!r.hold && r.warn, 'guard off mid-hold: releases, warning still lingers')
  check(looks.length === 0, 'guard off: readyAheadS never called')
  check(g(51.1, true, stub(0)).hold, 'guard back on: may hold at once (no cooldown)') }

// Time going backwards neither times a hold out nor ends a cooldown early; a long gap (hidden tab) gives up.
{ const g = createGenHold()
  g(200, true, stub(0))
  check(g(150, true, stub(0)).hold, 'clock steps back: hold continues')
  check(!g(230, true, stub(0)).hold, 'a 30 s gap past entry gives up')
  check(!g(220, true, stub(0)).hold, 'clock steps back into the cooldown: still standing down') }

if (fails.length) { console.log(`\nFAIL ${fails.length}`); process.exit(1) }
console.log('\nALL PASS')
