return {
  secs: 7,
  async setup () { const m = await import('/src/tire-audio.js'); m.ensureTireAudio(); const P = (await import('/data/ranger.js')).RANGER_PARAMS; return { m, P } },
  tick (t, { m, P }) {
    const v = 10, fn = P.mass * 9.81 / 4
    const st = { position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, velocity: { x: v, y: 0, z: 0 },
      wheelDebug: [0, 1, 2, 3].map(i => ({ fn, vLong: (i >= 2 && t > 1 && t < 6 ? 12 * Math.min(1, (t - 1) / 1.5) * Math.min(1, (6 - t) / 1) : 0), vLat: 0 })), rimOnRoad: [false, false, false, false],
      wheelOmega: [0, 1, 2, 3].map(() => v / P.wheelRadius) }
    m.updateTireAudio(st, P, () => 0)
  }
}
