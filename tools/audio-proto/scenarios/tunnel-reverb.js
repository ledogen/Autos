return { secs: 8,
async setup () {
  const e = await import('/src/engine-audio.js'), P = (await import('/data/ranger.js')).RANGER_PARAMS
  e.ensureEngineAudio()
  e.setEngineAudioTuning(P.engineAudioDynamics, true, P.engineChaseBrightDb, P.engineChaseBoomDb, P.starterAudioLevel, P.engineAudioCompRatio)
  e.updateEngineAudio(800, 0, true, P.cylinders, P.engine)
  await new Promise(r => setTimeout(r, 6000))      // the bake's FLACs decode
  const c = await import('/src/contact-audio.js')
  return { e, P, c, fired: {} }
},
tick (t, { e, P, c, fired }) {
  e.setTunnelReverb(true, P.tunnelReverbLevel ?? 0.9)
  e.setInTunnel(t >= 2 && t < 6)
  const blip = (t > 3.3 && t < 4.1) || (t > 0.6 && t < 1.2) || (t > 6.6 && t < 7.2)
  e.updateEngineAudio(blip ? 3200 : 1800, blip ? 1 : 0.25, true, P.cylinders, P.engine)
  for (const at of [1.6, 4.8, 7.5]) if (t >= at && !fired[at]) { fired[at] = 1; c.playBumpStop(0.8) }
} }
