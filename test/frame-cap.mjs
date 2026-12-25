// BUG-169 / PERF-48 / PERF-63: the frame cap draws EVENLY, fed synthetic rAF timestamps: every gap the same whole number of refreshes.
import { createFrameCap, createFpsMeter } from '../src/frame-cap.js'
let bad = 0
const say = (ok, line) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`) }
const jitter = (i) => Math.sin(i * 12.9898) * 0.3   // +-0.3 ms vsync timestamp noise
/** Refresh numbers drawn, over refreshes [from, to) of an `hz` display that starts at time t0. */
function run (f, hz, cap, from, to, t0 = 1000, meter = null) {
  const out = []
  for (let i = from; i < to; i++) {
    const t = t0 + i * 1000 / hz + jitter(i)
    if (f(t, cap)) { out.push(i); const s = meter?.(t); if (s) out.text = s }
  }
  return out
}
const steps = (drawn) => [...new Set(drawn.slice(1).map((d, i) => d - drawn[i]))]
const even = (drawn, n) => { const s = steps(drawn); return s.length === 1 && s[0] === n }

// The refreshes between drawn frames, per display.
const CAPS = [60, 30, 90, 120, 0]
const EVERY = [[60, [1, 2, 1, 1, 1]], [90, [2, 3, 1, 1, 1]], [120, [2, 4, 1, 1, 1]], [144, [2, 5, 2, 1, 1]], [165, [3, 6, 2, 1, 1]], [240, [4, 8, 3, 2, 1]]]
for (const [hz, row] of EVERY) {
  row.forEach((n, k) => {
    const cap = CAPS[k], f = createFrameCap()
    run(f, hz, cap, 0, 30)   // settling
    const drawn = run(f, hz, cap, 30, hz * 10, 1000, createFpsMeter()), fps = hz / n
    // An 80 ms stall, then even again from the first frame after it.
    const from = hz * 10 + Math.round(0.08 * hz), after = run(f, hz, cap, from, from + hz * 2)
    const shown = parseInt(drawn.text)
    say(even(drawn, n) && even(after, n) && after[0] === from && f.rate(cap) === fps && Math.abs(shown - fps) <= 1,
      `${hz} Hz cap ${cap || 'display'}: every ${steps(drawn)} refreshes = ${fps.toFixed(1)} fps, ${(1000 / fps).toFixed(1)} ms (want every ${n}); after a stall every ${steps(after)}; row ${f.rate(cap)}, counter ${shown}`)
  })
}
// The window moves from a 165 Hz screen to a 60 Hz one and back.
for (const [cap, n165, n60] of [[60, 3, 1], [30, 6, 2]]) {
  const f = createFrameCap()
  run(f, 165, cap, 0, 1650)
  const slow = run(f, 60, cap, 0, 600, 11100), fast = run(f, 165, cap, 0, 1650, 21200).filter(i => i > 130)   // the old screen's gaps leave the window within 120 callbacks; until then the plain rate, on average
  say(even(slow, n60) && even(fast, n165) && f.rate(cap) === 165 / n165,
    `165 to 60 to 165 Hz at cap ${cap}: every ${steps(slow)}, then every ${steps(fast)} (want ${n60}, ${n165})`)
}
// A page too slow for its display: each drawn frame takes 2 refreshes, so the browser drops a callback. Still every 3rd refresh.
{
  const f = createFrameCap(), all = []
  for (let i = 0; i < 1650; i++) if (f(1000 + i * 1000 / 165 + jitter(i), 60)) { all.push(i); if (i > 40) i++ }
  const drawn = all.filter(i => i > 60)
  say(even(drawn, 3), `165 Hz, a dropped callback after every drawn frame: every ${steps(drawn)} (want 3)`)
}
// PERF-63: Chrome's own 60 Hz hold on a 165 Hz display: callbacks 2 and 3 refreshes apart. Every one draws, and the row keeps its plain names.
{
  const f = createFrameCap()
  let t = 1000, drawn = 0
  for (let i = 0; i < 600; i++) { t += 2000 / 165; if (f(t + jitter(i), 60)) drawn++ }   // Chrome's own hold: every second refresh of 165 Hz
  say(drawn === 600 && f.rate(60) === 82, `callbacks every second refresh of 165 Hz at cap 60: ${drawn} of 600 drawn, row ${f.rate(60)}`)
}
{
  // A stream with no steady beat: the gap shares measured on the owner's PC in full screen (165 Hz display, callbacks off a 59.94 Hz
  // clock: 1 refresh 14 %, 2: 28 %, 3: 37 %, 4: 12 %, 5: 9 %). with no beat to pick from, "60" gives 60 on average and "30" gives 30.
  const share = [0, 14, 42, 79, 91, 100]
  for (const [cap, lo, hi] of [[60, 56, 61], [30, 28.5, 31]]) {
    const f = createFrameCap()
    let t = 1000, drawn = 0, t0 = 0
    for (let i = 0; i < 3000; i++) {
      const r = (Math.sin(i * 78.233) * 43758.5453 % 1 + 1) % 1 * 100
      t += share.findIndex(x => r < x) * 1000 / 165
      if (i === 600) { t0 = t; drawn = 0 }
      if (f(t + jitter(i), cap)) drawn++
    }
    const fps = drawn * 1000 / (t - t0)
    say(fps > lo && fps < hi, `callbacks with no steady beat (59.9 a second on 165 Hz) at cap ${cap}: ${fps.toFixed(1)} fps drawn`)
  }
}
// FEAT-432: the fps counter — 100 fps, with one 80 ms frame that must show for two readings and then clear.
const tick = createFpsMeter(), shown = []
for (let i = 0, t = 1000; i < 400; i++) { t += i === 120 ? 80 : 10; const s = tick(t); if (s) shown.push(s) }
const hitch = shown.filter(s => s.endsWith('  80 ms')).length
say(shown[0] === '100 fps  10 ms' && hitch === 2 && shown.at(-1) === '100 fps  10 ms', `fps counter: ${shown.join(' | ')}`)
process.exit(bad ? 1 : 0)
