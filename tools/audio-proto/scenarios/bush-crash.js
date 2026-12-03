// FEAT-345 bush crash at 3, 8 and 15 m/s (7, 18, 34 mph), 1 s apart
const at = [[0.2, 3], [1.2, 8], [2.2, 15]]
return { secs: 3.0, async setup () { const m = await import('/src/ambient-audio.js'); m.ensureAmbientAudio(); return { m, i: 0 } },
  tick (t, st) { while (st.i < at.length && t >= at[st.i][0]) st.m.playBushCrash(at[st.i++][1]) } }
