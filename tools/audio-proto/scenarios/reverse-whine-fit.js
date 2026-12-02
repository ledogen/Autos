// FEAT-345 spectral fit: a steady rise 1750 -> 2900 input rpm (mesh 495 -> 820 Hz, the reference's range), full load.
const FD = 3.73, RR = 3.40, w = rpm => rpm / 60 * 2 * Math.PI / (FD * RR)
return { secs: 6, async setup () { const m = await import('/src/gearbox-audio.js'); m.ensureReverseWhine(); m.setReverseWhine(true, 0.5); return m },
  tick (t, m) { m.updateReverseWhine(true, -1, w(1750 + 1150 * Math.min(1, t / 5.5)), RR, FD, 1, 1) } }
