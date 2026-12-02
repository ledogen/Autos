return { secs: 5.5, async setup () { const m = await import('/src/knock-audio.js'); m.ensureKnockAudio(); return m },
  tick (t, m) { t < 5 ? m.updateKnockAudio(0.1, 800 + 3200 * t / 5, 1, true) : m.updateKnockAudio(1, 800, 0, false) } }
