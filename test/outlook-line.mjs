// FEAT-372: the service checkout's warning line (outlookLine) says nothing in the good bands and names the bad ones.
import { outlookLine } from '../src/service-screen.js'
let fails = 0
const check = (l, ok, d = '') => { console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${l}${ok ? '' : '  ' + d}`); if (!ok) fails++ }
const o = (energyStage, hungerWord) => ({ energyStage, hungerWord })
check('rested + content: no line', outlookLine(o('rested', 'content')) === null)
check('sleepy + full: no line', outlookLine(o('sleepy', 'full')) === null)
check('exhausted + hungry', outlookLine(o('exhausted', 'hungry')) === "you'll come out starving and exhausted", outlookLine(o('exhausted', 'hungry')))
check('peckish alone', outlookLine(o('rested', 'peckish')) === "you'll come out hungry")
check('spoilage names the item', outlookLine(o('rested', 'full'), [{ id: 'burger', n: 2 }]) === 'your 2 burgers will spoil')
check('line and spoilage together', outlookLine(o('tired', 'full'), [{ id: 'burger', n: 1 }]) === "you'll come out tired · your burger will spoil")
console.log(fails ? `\nFAIL outlook-line (${fails})` : '\nPASS outlook-line'); process.exit(fails ? 1 : 0)
