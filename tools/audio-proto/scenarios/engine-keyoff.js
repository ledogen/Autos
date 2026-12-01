return { secs: 4,
async setup () {
  const e = await import('/src/engine-audio.js'), P = (await import('/data/ranger.js')).RANGER_PARAMS
  e.ensureEngineAudio()
  e.setEngineAudioTuning(P.engineAudioDynamics, true, P.engineChaseBrightDb, P.engineChaseBoomDb, P.starterAudioLevel, P.engineAudioCompRatio)
  e.updateEngineAudio(800, 0, true, P.cylinders, P.engine)
  await new Promise(r => setTimeout(r, 6000))      // the bake's FLACs decode
  const c = await import('/src/contact-audio.js')
  return { e, P, c, fired: {} }
},
tick (t, { e, P }) {
  if (t < 1.5) e.updateEngineAudio(800, 0, true, P.cylinders, P.engine)
  else e.updateEngineAudio(Math.max(0, 800 * (1 - (t - 1.5) / 1.0)), 0, false, P.cylinders, P.engine, true)
} }
