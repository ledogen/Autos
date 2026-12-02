return { secs: 1.5, async setup () { (await import('/src/engine-audio.js')).getAudioContext(); const m = await import('/src/result-audio.js'); for (const [k, f] of Object.entries(m)) if (/^ensure\w*Audio$/.test(k)) f(); return { m, fired: 0 } },
  tick (t, s) { if (t === 0) s.m.playPaperThrow(); if (t >= 0.5 && !s.fired) { s.fired = 1; s.m.playPaperSlap() } } }
