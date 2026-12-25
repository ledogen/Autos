// src/frame-cap.js — PERF-48 / DEC-185 / BUG-169 / PERF-63: the render frame cap's decision, pure so a node gate can
// feed it synthetic rAF timestamps. rAF (requestAnimationFrame, the browser's once-per-display-refresh
// callback) fires at the display's rate. `cap` is frames per second, 0 = no cap (every refresh draws).
// EVEN GAPS, NOT THE AVERAGE: every Nth refresh draws, N = round(display rate / cap), so 60 on a 165 Hz screen is a steady 55
// (every 3rd), never a 2-3-3 beat that averages 60. An exact tie takes the larger N (90 Hz at 60: 45), so it stays under the cap.
// "Every Nth" is counted in TIME, not in callbacks. A frame may come 0.6 of a refresh early, which absorbs vsync timestamp jitter.
// A frame drawn on time sets the next one N refreshes after ITSELF, so the estimate's error never adds up.
// NO STEADY BEAT (fewer than 3 gaps in 4 are one refresh: a machine that cannot keep up, or a full screen timed by a second
// display, measured on a PC as 59.94 callbacks a second on 165 Hz): there is nothing even to pick, so the cap is the plain rate,
// kept on average. A callback that came late keeps its place in the schedule; a stall starts again from its frame (over one step late on a steady beat, over three without one).
// THE DISPLAY RATE has no browser API, so it is read from the callback gaps. Late and dropped frames only make gaps longer, so
// over the last 120 gaps (50 ms and over ignored) the 10th percentile finds "one refresh", and the mean of the gaps within 1.35
// of it takes out the jitter. First reading after 16 gaps (until then every callback draws), renewed every 16. On a move to a
// faster screen it follows in 12 to 28 callbacks; to a slower one in about 110, and meanwhile the frames are already evenly spaced.
// Chrome's own hold (PERF-63) sends every second refresh on a fast display: that reads as 82 Hz on 165, so "60" draws them all.
const WINDOW = 120, RENEW = 16
export function createFrameCap () {
  const gaps = new Float64Array(WINDOW), sorted = new Float64Array(WINDOW)
  let count = 0, last = 0, due = -Infinity   // due: when the next frame is wanted
  let refresh = 0     // ms, one display refresh; 0 = not known yet
  let steadyHz = 0    // the last rate read off an EVEN stream, for the settings row; 0 = none yet
  let steady = false  // the callbacks now come on one beat (3 in 4 gaps are one refresh)

  function measure () {
    const n = Math.min(count, WINDOW)
    sorted.fill(Infinity); sorted.set(gaps.subarray(0, n)); sorted.sort()
    const top = sorted[Math.floor(n * 0.1)] * 1.35
    let sum = 0, k = 0
    while (k < n && sorted[k] <= top) sum += sorted[k++]
    refresh = sum / k
    steady = k >= n * 0.75
    if (steady) steadyHz = Math.round(1000 / refresh)
  }
  // + 0.02: an exact tie must not flip with the reading's last decimal.
  const every = (cap, ms) => cap > 0 ? Math.max(1, Math.round(1000 / ms / cap + 0.02)) : 1

  /** @returns {boolean} true = draw this rAF callback. */
  function frameDue (t, cap) {
    if (t === undefined) return true
    const gap = t - last
    last = t
    if (gap > 1 && gap < 50) { gaps[count++ % WINDOW] = gap; if (count % RENEW === 0) measure() }
    if (cap > 0 && refresh) {
      const step = steady ? every(cap, refresh) * refresh : 1000 / cap, late = t - due
      if (late < -0.6 * refresh) return false
      due = late < 0.6 * refresh || late > (steady ? 1 : 3) * step ? t + step : due + step
    }
    return true
  }
  /** The frames per second `cap` really gives on this display; 0 = not known (no even stream of callbacks seen yet). */
  frameDue.rate = (cap) => steadyHz && steadyHz / every(cap, 1000 / steadyHz)
  return frameDue
}

// FEAT-432 / DEC-980: the player's fps counter. Fed the rAF timestamp of every DRAWN frame; returns the text to show every
// half second, else null. fps is over that half second; the ms figure is the longest frame of the last two halves (a hitch
// an average hides). No allocation per frame.
export function createFpsMeter () {
  let start = 0, last = 0, n = 0, worst = 0, prevWorst = 0
  return function fpsTick (t) {
    if (t === undefined) return null
    if (!last) { start = last = t; return null }
    worst = Math.max(worst, t - last); last = t; n++
    if (t - start < 500) return null
    const text = `${Math.round(n * 1000 / (t - start))} fps  ${Math.round(Math.max(worst, prevWorst))} ms`
    prevWorst = worst; worst = 0; n = 0; start = t
    return text
  }
}
