// test/reverse-whine.mjs — FEAT-345 / BUG-304 / FEAT-360: the reverse whine's pure drive and the birds' speed factor.
// Whine: mesh rate from the real input-shaft speed (wheels x final drive x reverse ratio), 25 teeth x 0.68 countershaft;
// silent unless the box is in reverse (either box, DEC-584), at rest, and with no axle torque; gain = peak x f(torque) x g(speed).
// Birds: 1 at <= 10 mph, linear to 0 at 20, fade-in held 5 s after the speed last dropped below 20 mph.
import { reverseMeshHz, reverseWhineDrive } from '../src/gearbox-audio.js'
import { makeBirdsFade, stepBirdsFade } from '../src/birds-fade.js'
import { REVERSE_WHINE } from '../data/audio.js'
import { TRANSMISSIONS } from '../data/transmissions.js'
let bad = 0
const ok = (c, m) => { if (!c) { bad++; console.error('FAIL', m) } }
const near = (a, b, tol) => Math.abs(a - b) <= tol
ok(near(reverseMeshHz(800), 226.7, 0.5), 'mesh at 800 rpm ~227 Hz: ' + reverseMeshHz(800))
ok(near(reverseMeshHz(2800), 793.3, 0.5), 'mesh at 2800 rpm ~793 Hz: ' + reverseMeshHz(2800))
const { reverseRatio } = TRANSMISSIONS.m5odr1, FD = 3.73, o = {}
// An axle speed that puts the input shaft at exactly 2800 rpm.
const w = 2800 / 60 * 2 * Math.PI / (FD * reverseRatio)
const BIG = 5000, FAST = 20   // N m, m/s: past both curve ends
const r = reverseWhineDrive(o, true, w, reverseRatio, FD, BIG, FAST)
ok(near(r.hz, 793.3, 0.5) && near(r.level, REVERSE_WHINE.peak, 1e-9), 'in reverse, 2800 rpm, full torque and speed: ' + JSON.stringify(r))
ok(reverseWhineDrive(o, true, -w, reverseRatio, FD, -BIG, -FAST).level === r.level, 'sign of torque, speed and spin does not matter (engine braking loads the gears too)')
ok(reverseWhineDrive(o, false, w, reverseRatio, FD, BIG, FAST).level === 0, 'not in reverse: silent')
const ar = TRANSMISSIONS[Object.keys(TRANSMISSIONS).find(k => TRANSMISSIONS[k].reverseRatio === 2.47)].reverseRatio
const a = reverseWhineDrive(o, true, w, ar, FD, BIG, FAST)   // DEC-584: an automatic in reverse whines, pitched by its own ratio
ok(a.level > 0 && near(a.hz, 793.3 * ar / reverseRatio, 0.5), 'automatic in reverse: ' + JSON.stringify(a))
ok(reverseWhineDrive(o, true, 0, reverseRatio, FD, 0, 0).level === 0, 'at rest, no torque: silent')
ok(reverseWhineDrive(o, true, w, reverseRatio, FD, 0, FAST).level === 0, 'rolling with no axle torque: silent')
ok(reverseWhineDrive(o, true, w, reverseRatio, FD, BIG, 0).level === 0, 'torque at standstill: silent')
// Monotone in torque and in speed.
let prev = -1
for (let t = 0; t <= 1500; t += 50) { const l = reverseWhineDrive(o, true, w, reverseRatio, FD, t, FAST).level; ok(l >= prev, 'monotone in torque at ' + t); prev = l }
prev = -1
for (let v = 0; v <= 12; v += 0.5) { const l = reverseWhineDrive(o, true, w, reverseRatio, FD, BIG, v).level; ok(l >= prev, 'monotone in speed at ' + v); prev = l }

// BUG-304 table (printed): the old gain (REV_LEVEL x min(1, rpm/600) x (0.35 + 0.65 x load), load 1 at >= 1500 N m) against the new, in dB re the old peak.
const MPS = 0.44704, R_W = 0.368, REV_LEVEL = 0.1
const oldGain = (rpm, load) => REV_LEVEL * Math.min(1, rpm / 600) * (0.35 + 0.65 * Math.min(1, load))
const dB = (x) => x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf'
console.log('mph  axleNm  rpm   old dB(re old peak)  new dB(re old peak)')
for (const [mph, tq] of [[0, 0], [0, 1000], [5, -150], [5, 800], [15, -200], [15, 1000], [15, 1500]]) {
  const v = mph * MPS, om = v / R_W, rpm = om * FD * reverseRatio * 60 / (2 * Math.PI)
  const nw = REV_LEVEL * reverseWhineDrive(o, true, om, reverseRatio, FD, tq, v).level
  console.log(String(mph).padStart(3), String(tq).padStart(7), String(Math.round(rpm)).padStart(5), dB(oldGain(rpm, Math.abs(tq) / 1500) / REV_LEVEL).padStart(10), dB(nw / REV_LEVEL).padStart(18))
}
ok(near(20 * Math.log10(REVERSE_WHINE.peak), -12.04, 0.01), 'new peak is -12 dB from the old')

// FEAT-360: a simulated speed trace, real seconds at 60 Hz.
const trace = (mphAt, secs) => {
  const st = makeBirdsFade(), out = []
  for (let i = 0; i < secs * 60; i++) { const t = i / 60; out.push(stepBirdsFade(st, mphAt(t) * MPS, 1 / 60)) }
  return (t) => out[Math.min(out.length - 1, Math.round(t * 60))]
}
// 0 -> 30 mph over 6 s, hold 4 s, brake to 0 over 8 s (t 10..18), wait to t = 28.
const drive = (t) => t < 6 ? t * 5 : t < 10 ? 30 : t < 18 ? 30 * (1 - (t - 10) / 8) : 0
const f = trace(drive, 28)
ok(f(0) === 1 && near(f(2), 1, 1e-9), 'birds full at <= 10 mph (t 0..2 s = 0..10 mph)')
ok(near(f(3), 0.5, 0.02) && near(f(4), 0, 0.02) && f(8) === 0, 'birds fade out with the speed: 15 mph 0.5, 20 mph 0')
// below 20 mph since speed = 20 at t = 10 + 8/3 = 12.667; birds must stay 0 until 17.667 (5 s later).
let first = null
for (let t = 10; t < 28; t += 1 / 60) if (f(t) > 0) { first = t; break }
console.log('birds return at t = ' + first.toFixed(2) + ' s (speed passed 20 mph at 12.67 s)')
ok(first !== null && near(first, 12.667 + 5, 0.05), 'braking from 30: no birds for 5 s after dropping below 20 mph')
ok(near(f(28 - 1 / 60), 1, 1e-9), 'stopped: birds back to full')
// a dip 30 -> 15 -> 30 (15 mph reached at t 4, back above 20 at t 6.4): no birds the whole time.
const dip = (t) => t < 2 ? 30 : t < 4 ? 30 - 7.5 * (t - 2) : t < 6 ? 15 + 7.5 * (t - 4) : 30
const g = trace(dip, 10)
let any = 0
for (let t = 0; t < 10; t += 1 / 60) any = Math.max(any, g(t))
ok(any === 0, 'a 2 s dip to 15 mph brings no birds back: max ' + any)
// the delay is real seconds: a sustained crawl at 15 mph gets the ramp value (0.5) after the hold, not before.
const crawl = (t) => t < 2 ? 30 : 15
const h = trace(crawl, 12)
ok(h(6.9) === 0 && near(h(7.5), 0.5, 1e-9), 'crawl at 15 mph after 30: 0 until 5 s below 20, then 0.5')
if (bad) process.exit(1)
console.log('reverse-whine: OK')
