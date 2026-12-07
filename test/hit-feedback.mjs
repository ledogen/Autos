// test/hit-feedback.mjs — FEAT-367 gate: the hit shake and edge flash (src/hit-feedback.js), headless (no DOM).
//   nothing before a hit; a bigger hit shakes and flashes more, both capped; both decay to exactly 0; the off setting kills the shake only.
import { noteHit, stepHitFeedback, setShakeOn, flashPeak, FLASH_MAX, FLASH_MIN, SHAKE_POS_M } from '../src/hit-feedback.js'
let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
const peak = (s) => { noteHit(s); let m = 0; for (let i = 0; i < 90; i++) { const o = stepHitFeedback(1 / 60); m = Math.max(m, Math.abs(o.x), Math.abs(o.y)) } return m }
const q = stepHitFeedback(1 / 60)
ok(q.x === 0 && q.y === 0 && q.roll === 0, 'no hit, no offset')
const small = peak(0.2), big = peak(1), huge = peak(9)
ok(small < big && big <= SHAKE_POS_M && huge <= SHAKE_POS_M, `shake grows with severity and is capped (${(small * 100).toFixed(1)} < ${(big * 100).toFixed(1)} cm <= ${SHAKE_POS_M * 100})`)
const o = stepHitFeedback(1)
ok(o.x === 0 && o.y === 0 && o.roll === 0, 'shake is gone after a second')
ok(flashPeak(0) === FLASH_MIN && flashPeak(1) === FLASH_MAX && flashPeak(5) === FLASH_MAX && flashPeak(0.5) > FLASH_MIN && flashPeak(0.5) < FLASH_MAX, 'flash opacity: monotone in severity, capped')
setShakeOn(false); noteHit(1); const off = stepHitFeedback(1 / 60)
ok(off.x === 0 && off.roll === 0, 'shake off: no offset')
process.exit(fail)
