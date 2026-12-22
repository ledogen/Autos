// FEAT-410 / BUG-334: the System feedback lines (DEC-765, DEC-767) — numbers in, exact words out.
import { check, done } from './lib/check.mjs'
import { dockedLine, towLine, morningLine, skipLine, rotLines, clockText } from '../src/feedback-lines.js'
import { readFileSync } from 'node:fs'
import { EconomySystem } from '../src/economy.js'

check('docked amount', dockedLine(1.5) === 'docked $1.50 for damage' && dockedLine(0) === 'docked for damage')
check('tow bill', towLine(1.9312, 13.2, 2 / 3) === 'Towed 1.2 mi · $13.20 · 40 min', towLine(1.9312, 13.2, 2 / 3))
check('free tow', towLine(1.9312, 0, 3).includes('free'))
check('clock text', clockText(6.5) === '6:30 am' && clockText(24 + 12.08) === '12:05 pm' && clockText(-0.5) === '11:30 pm')
check('morning', morningLine(8, 30.5, 'rested') === 'Slept 8h 00m · woke 6:30 am · rested', morningLine(8, 30.5, 'rested'))
check('skip: afternoon', skipLine(12, 279 / 60) === 'You spent the afternoon · 4h 39m passed', skipLine(12, 279 / 60))
check('skip: short is silent', skipLine(12, 0.5) === null)
{
  const w = new Set(), row = (id, h) => ({ id, name: id, spoilH: h })
  check('rot: warns once on crossing', rotLines([row('peanuts', 1.5), row('milk', 30)], w).join() === 'peanuts spoils in 1h 30m' && rotLines([row('peanuts', 1.4)], w).length === 0)
  check('rot: safe again re-arms', rotLines([row('peanuts', 9)], w).length === 0 && rotLines([row('peanuts', 1)], w).length === 1)
}
{
  const eco = new EconomySystem({ getDay: () => 1 }); eco.start()
  const t = eco.terms(), r = { par: 180, ratio: 0.95, letter: 'C' }
  const whole = eco.settle({ ...r, health: 1 }, { terms: t }), hurt = eco.settle({ ...r, health: 0.5 }, { terms: t })
  check('BUG-334: undamaged docks nothing, half health docks a quarter of base', whole.docked === 0 && hurt.docked > 0 && Math.abs(hurt.docked - whole.base / 4) < 0.02, `${whole.base} ${hurt.docked}`)
}
{
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const say = main.match(/function _say \([^)]*\) \{[^\n]*/)?.[0] ?? ''
  check('transient: the lines ride #say-toast (_flash), never the critical alert strip', /say-toast/.test(say) && /_flash/.test(say) && !/_alerts/.test(say), say)
  check('transient: #say-toast is queued while a window is open', /\['spawn-toast', 'say-toast'/.test(main))
}
done()
