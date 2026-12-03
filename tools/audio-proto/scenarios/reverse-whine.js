// FEAT-345 owner take: creep in reverse at idle (800 rpm), rev to ~2800 under throttle, lift, back to idle.
const FD = 3.73, RR = 3.40, w = rpm => rpm / 60 * 2 * Math.PI / (FD * RR)
const lerp = (k, t) => { for (let i = 1; i < k.length; i++) if (t <= k[i][0]) { const a = k[i - 1], b = k[i], u = (t - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * u } return k[k.length - 1][1] }
return { secs: 5, async setup () { const m = await import('/src/gearbox-audio.js'); m.ensureReverseWhine(); m.setReverseWhine(true, 0.5); return m },
  tick (t, m) {
    const rpm = lerp([[0, 0], [0.4, 800], [1.0, 800], [2.8, 2800], [3.8, 900], [4.6, 800], [5, 0]], t)
    const thr = lerp([[0, 0], [1.0, 0], [1.4, 0.8], [2.8, 0.8], [3.0, 0], [5, 0]], t)
    m.updateReverseWhine(true, -1, w(rpm), RR, FD, thr, 1) } }
