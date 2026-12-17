// tools/audio-proto/engine-audio-node.mjs — stands in for src/engine-audio.js when squeal-r4-render.mjs imports
// src/tire-audio.js in node: the same helpers (setT, whiteNoiseBuffer, loopNoise copied as they are there), the context
// from webaudio-node.mjs (globalThis.__audioCtx), the world bus = its destination, the clock always live.
export const getAudioContext = () => globalThis.__audioCtx
export const getWorldBus = () => globalThis.__audioCtx.destination
export const audioClockLive = () => true
export function setT (p, v, now, tc) {
  if (p._t === v && p._tc === tc) return
  p._t = v; p._tc = tc; p.setTargetAtTime(v, now, tc)
}
export function whiteNoiseBuffer (ac, seconds) {
  const n = Math.floor(ac.sampleRate * seconds)
  const buf = ac.createBuffer(1, n, ac.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
  return buf
}
export function loopNoise (ac, buf) {
  const src = ac.createBufferSource()
  src.buffer = buf
  src.loop = true
  src.start(0, Math.random() * buf.duration)
  return src
}
