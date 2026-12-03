// test/reverse-whine.mjs — FEAT-345: the reverse whine's pure drive. Mesh rate from the real input-shaft speed (wheels x final
// drive x reverse ratio), 25 teeth x 0.68 countershaft; silent unless the box is in reverse (either box, DEC-584), and at standstill.
import { reverseMeshHz, reverseWhineDrive } from '../src/gearbox-audio.js'
import { TRANSMISSIONS } from '../data/transmissions.js'
let bad = 0
const ok = (c, m) => { if (!c) { bad++; console.error('FAIL', m) } }
const near = (a, b, tol) => Math.abs(a - b) <= tol
ok(near(reverseMeshHz(800), 226.7, 0.5), 'mesh at 800 rpm ~227 Hz: ' + reverseMeshHz(800))
ok(near(reverseMeshHz(2800), 793.3, 0.5), 'mesh at 2800 rpm ~793 Hz: ' + reverseMeshHz(2800))
const { reverseRatio } = TRANSMISSIONS.m5odr1, FD = 3.73, o = {}
// An axle speed that puts the input shaft at exactly 2800 rpm.
const w = 2800 / 60 * 2 * Math.PI / (FD * reverseRatio)
const r = reverseWhineDrive(o, true, w, reverseRatio, FD, 1, 1)
ok(near(r.hz, 793.3, 0.5) && near(r.level, 1, 1e-9), 'in reverse, 2800 rpm, full load: ' + JSON.stringify(r))
ok(reverseWhineDrive(o, true, -w, reverseRatio, FD, 1, 1).hz > 790, 'rolling the other way reads the same speed')
ok(reverseWhineDrive(o, false, w, reverseRatio, FD, 1, 1).level === 0, 'not in reverse: silent')
const ar = TRANSMISSIONS[Object.keys(TRANSMISSIONS).find(k => TRANSMISSIONS[k].reverseRatio === 2.47)].reverseRatio
const a = reverseWhineDrive(o, true, w, ar, FD, 1, 1)   // DEC-584: an automatic in reverse whines, pitched by its own ratio
ok(a.level > 0 && near(a.hz, 793.3 * ar / reverseRatio, 0.5), 'automatic in reverse: ' + JSON.stringify(a))
ok(reverseWhineDrive(o, true, 0, reverseRatio, FD, 1, 0).level === 0, 'standstill, clutch in: silent')
const coast = reverseWhineDrive(o, true, w, reverseRatio, FD, 0, 1).level
ok(coast > 0 && coast < 0.5, 'coasting is quieter than loaded: ' + coast)
if (bad) process.exit(1)
console.log('reverse-whine: OK')
