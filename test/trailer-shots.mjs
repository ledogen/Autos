// DEC-815: the trailer's shot table, filmed by test/trailer-film.mjs (its `film` doc comment gives the fields).
const BLUE = `window.__bodyColor('#3f6a94')`
export const SHOTS = {
  probe: {
    seed: 1193926225, desc: 'capture test: AI drive from the spawn, three views in one take', prep: BLUE,
    hour: 9, at: [-166.2, 13.5, 0.55], drive: 'window.__T.ai(1, 1)', pre: 1, secs: 14,
    cuts: [[0, 'chase'], [6, { t: 'side', off: [2.6, 0.45, 1.2], aim: [0, 0.55, 0], fov: 55 }], [10, 'cockpit']],
  },
}
