/**
 * test/trailer-shots.mjs: the trailer's shot table, filmed by test/trailer-film.mjs (its header has the rigs and the usage).
 * Every shot is a real drive: the driving AI or a held throttle on a heading, on the unmodified physics.
 * cuts = [[seconds from the driver's start, camera], …]; one take can hold several angles, picked apart in the edit.
 */
import { parkAtAutoShop } from './lib/story-boot.mjs'

const TIRES = t => `for (const c of ['tireFL', 'tireFR', 'tireRL', 'tireRR']) window.__parts.fit('${t}', null, c)`
const STOCK = `${TIRES('tireStandard')}; for (const p of ['liftNone', 'bullBarNone', 'lightBarNone']) window.__parts.fit(p)`
const BLUE = `window.__bodyColor('#3f6a94')`
const MODS = `${BLUE}; ${TIRES('tireOffroad')}; for (const p of ['liftKit', 'bullBar', 'lightBar']) window.__parts.fit(p)`
// beside the truck at wheel height; off → off2 over `over` s, so the camera slides along it
const side = (r, u, b, b2 = b, over = 4, more) => ({ t: 'side', off: [r, u, b], off2: [r, u, b2], over, aim: [0, 0.6, -0.4], fov: 46, ...more })
const WHEEL = { t: 'side', off: [2.1, 0.34, -0.1], aim: [0, 0.1, -1.7], fov: 46 }   // the front right wheel and its arch
const NOSE = { t: 'side', off: [2.3, 0.55, -6.2], aim: [0, 0.65, 0], fov: 40, tau: 0.35 }   // ahead of it, looking back
const pan = (x, z, h = 0.7, fov = 38, more) => ({ t: 'pan', g: 1, p: [x, h, z], fov, ...more })
/** The seat at the start of a line, nose along it. */
const at0 = P => [...P[0], +Math.atan2(P[0][0] - P[1][0], P[0][1] - P[1][1]).toFixed(3)]
const road = { seed: 1193926225, at: [-166.2, 13.5, 0.555], hour: 9, prep: MODS, drive: 'window.__T.ai(1, 1)' }
/** The mods, then `n` bundles laid once the truck has settled on its springs (sooner, and no two takes load alike). A few roll off as they settle. */
const wood = n => `${MODS}; new Promise(r => setTimeout(r, 2000)).then(() => window.__T.bundles(${n}))`
// The road at (143, 520), seed 1193926225: 22 % down, flat for 20 m in an 80 m bend at (146, 535), then 24 % down again at (170, 572). [x, z] every 12 m, the right lane.
const STEPS = [[135.5,341.1],[143.8,349.8],[151,359.1],[156.7,369.4],[160.8,380.5],[163.2,392],[163.8,403.8],[162.7,415.5],[160,427.1],[157.1,438.7],[154.2,450.3],[151.3,462],[148.4,473.6],[145.5,485.3],[143.3,497.3],[142.6,509.4],[143.4,521.6],[146.1,533.5],[150.5,544.8],[156.5,555.4],[164,565],[172.5,573.6],[181,582.1],[189.5,590.6]]
/** The steps held at v km/h by scripted hands, from 190 m up the road. */
const steps = v => ({ at: at0(STEPS), drive: `window.__T.follow(${JSON.stringify(STEPS.slice(1).map(p => [...p, v]))}, { brake: 0.5 })` })
// The left-hander at (-935, 1528), same seed: a straight climb into it, trees on the inside. The last point is where the mistake starts.
const BEND = [[-744,1407.2],[-756.1,1407.8],[-768.1,1409.5],[-779.9,1412.4],[-791.3,1416.3],[-802.4,1421.3],[-812.9,1427.3],[-822.8,1434.3],[-832.1,1441.9],[-841.3,1449.6],[-850.6,1457.3],[-859.8,1465],[-869,1472.7],[-878.2,1480.4],[-887.4,1488],[-896.7,1495.7],[-905.9,1503.4],[-915.1,1511.1],[-924.3,1518.8],[-933.5,1526.5]]
/** A driver's mistake as follow()'s end: turns in left on the handbrake for 0.5 s, then opposite lock and the brakes, too late. */
const TOO_FAST = `(e => (vs, t) => { e.t ??= t; const u = t - e.t, w = Math.atan2(-vs.velocity.x, -vs.velocity.z) - window.__T.yawOf(vs.quaternion), slip = Math.atan2(Math.sin(w), Math.cos(w)); return u < 0.5 ? { steer: 0.35, hand: true } : { steer: Math.max(-0.6, Math.min(0.6, slip)), brake: u > 0.85 ? 0.7 : 0 } })({})`
const dip = { seed: 777123941, at: [-612.4, -212.7, -0.13], hour: 9, prep: MODS, pre: 21, secs: 7,
  drive: `window.__T.follow([[-612,-224,82],[-613,-238,81],[-615,-252,84],[-618,-266,83],[-623,-279,82],[-629,-292,86],[-634,-306,84],[-637,-319,80],[-638,-333,78],[-638,-348,76],[-635,-362,73],[-631,-375,73],[-626,-388,74],[-619,-401,69],[-611,-413,59],[-601,-423,58],[-592,-433,60],[-583,-445,60],[-576,-457,64],[-568,-469,69],[-561,-481,73],[-554,-493,78],[-548,-506,83],[-542,-519,88],[-538,-533,92],[-535,-547,96],[-533,-561,95],[-532,-575,89],[-532,-589,85],[-533,-604,87],[-534,-618,90],[-535,-632,89],[-535,-646,83],[-535,-660,75],[-535,-674,68],[-536,-688,65]], { brake: 0.7 })` }

/** A parked truck in a wide frame. va = the way the camera looks, truck = its heading; back / right / up place the camera, fwd / side / aim the point it looks at; drift = m/s to the right. */
const park = (seed, x, z, va, truck, hour, secs, { back, right, up, fov, fwd = 10, side = 0, aim = 0.8, drift = 0.12 }, more) => {
  const f = [Math.sin(va), Math.cos(va)], r = [-f[1], f[0]], v = [r[0] * drift, 0, r[1] * drift]
  return { seed, at: [x, z, truck], hour, secs, prep: BLUE, view: { t: 'static', g: 1, v, vat: v, fov, p: [x - f[0] * back + r[0] * right, up, z - f[1] * back + r[1] * right], at: [x + f[0] * fwd + r[0] * side, aim, z + f[1] * fwd + r[1] * side] }, ...more }
}


/** A center line [[x, z], …] moved `d` m to the right of the way it runs: the driver's own lane. */
const lane = (P, d) => P.map(([x, z], i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [+(x - (b[1] - a[1]) / L * d).toFixed(1), +(z + (b[0] - a[0]) / L * d).toFixed(1)] })

// ── v2 (DEC-818): the loop. Story mode, the real offer cards, the real arrival, the real yard. ──
const STORE = 'poi:-3,1,2|', YARD = 'poi:-1120943,-889907'
/** Page css. bare: the 3D view alone. card(zoom, x, y): the 3D view and the job card, drawn `zoom` times its size with its top left corner at (x, y): the frame crops the rest of it. */
const css = t => `(window.__fs ??= document.head.appendChild(document.createElement('style'))).textContent = ${JSON.stringify(t)}`
const BARE = 'body *{visibility:hidden!important} body>canvas:not([id]){visibility:visible!important}'
const card = (zoom, x, y) => `${BARE} #mission-panel,#mission-panel *{visibility:visible!important} #mission-panel{zoom:${zoom};left:${x / zoom}px!important;top:${y / zoom}px!important;right:auto!important;bottom:auto!important;transform:none!important}`
/** Park at a giver and put up its first offer card. roll = which roll of the board's own stream that offer is (0: as it was posted). The giver's other offers are taken down, so this is the one on the card. Repeatable. */
const offerUp = async (T, giver, roll = 0, seat = null) => {
  await T.js(`window.__fs && (window.__fs.textContent = ''); document.body.classList.remove('ui-hidden'); (() => {
    const M = window.__mission(); if (M.isOnJob()) M.cancel(); if (M.state !== 'idle') M.exit()
    const b = window.__board(), q = window.__poi().list().find(q => q.id.startsWith(${JSON.stringify(giver)})), K = window.__kept ??= {}
    if (!K[q.id]) { const L = b.offers(q.id, window.__day().clockH()), o = L.find(o => b._rollSpec(o, ${roll})?.thingId === 'uprightPiano') ?? L[0]; o._spec = b._rollSpec(o, ${roll}); K[q.id] = [b._slots.find(s => s.offer === o), o] }   // the store's piano, whichever slot it is in at this hour; elsewhere the first offer
    const [s, o] = K[q.id]; s.offer = o; s.state = 'live'; for (const x of b._slots) if (x !== s && x.poiId === q.id) Object.assign(x, { poiId: null, type: null, offer: null, state: 'idle', until: 1e9 }); o.route = undefined; o.expiresH = window.__day().clockH() + 14 })()`)
  const at = seat ?? await T.js(`(() => { const q = window.__poi().list().find(q => q.id.startsWith(${JSON.stringify(giver)})), s = window.__towSeat(q); return [s.x, s.z, s.heading] })()`)
  await T.js(`window.__T.seat(${at.join(', ')})`); await T.sleep(2500)
  const parked = () => T.js('!!window.__vs.parked'), up = () => T.js('document.getElementById("mp-accept").checkVisibility() && window.__mission().state === "offer"')
  for (let i = 0; i < 3 && !await up(); i++) {
    if (await parked()) { await T.tap(' '); await T.sleep(400) }
    await T.key(' ', true); await T.sleep(900); await T.key(' ', false); await T.sleep(300)
    if (!await parked()) await T.tap(' ')
    await T.sleep(1000); await T.js('document.querySelector("#svc-screen [data-act=jobs]")?.click()'); await T.sleep(700)
  }
  if (!await up()) throw new Error('no offer card at ' + giver)
  return at
}
/** No job, nothing in the bed. */
const NO_JOB = '(M => { if (M.isOnJob()) M.cancel(); if (M.state !== "idle") M.exit() })(window.__mission())'
/** The piano job taken: the piano is strapped in the bed. */
const pianoAboard = async T => {
  if (await T.js('window.__cargo().freight?.key === "uprightPiano" && window.__mission().isOnJob()')) return
  await offerUp(T, STORE, 4); await T.js('document.getElementById("mp-accept").click()')
  if (!await T.until(() => T.js('window.__cargo().freight?.key === "uprightPiano"'), 25000)) throw new Error('no piano')
}

/** The last 60 m to the piano's house, then the handbrake: the job is done. `page` = the css over it. */
const arrive = async (T, n, page) => {
  const P = lane([[741, 690], [739, 675], [737, 660], [735, 645], [734, 637]], 1.6), S = [738.5, 700, 0.1]
  const ready = async () => {
    await T.js(`${NO_JOB}; ${BLUE}; ${STOCK}`); await pianoAboard(T); await T.js('window.__T.hour(16.8)')
    await T.js(`window.__gpsSys().setEnabled(false); window.__T.seat(${S})`); await T.sleep(2500)
    await T.js(`window.__T.view({ t: 'dolly', p: [727.4, window.terrain(727, 623) + 1.7, 623], p2: [728, window.terrain(727, 623) + 1.6, 624.5], over: 11, at: [732.2, window.terrain(733, 640) + 1, 642], fov: 36 }); document.body.classList.remove('ui-hidden'); ${css(page)}`)
    await T.settle(12)
  }
  await ready()
  await T.filmUI(n, { secs: 11, reset: ready, acts: [[0.1, () => T.js(`window.__T.follow(${JSON.stringify(P.map(p => [...p, 34]))}, vs => Math.hypot(vs.velocity.x, vs.velocity.z) > 0.6 ? { brake: 0.45 } : { hand: true })`)]] })
  await T.js(`window.__T.hands(null); ${css('')}`)
}

export const SHOTS = {
  // the menu shots are close-ups: the map without its frame, a few rows of a card. The rest of each screen is out of frame.
  strap: { seed: 1193926225, story: true, desc: 'parked at the general store: the job is taken and the piano is in the bed', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`)
    const ready = async () => {
      const [x, z, h] = await offerUp(T, STORE, 4), f = [-Math.sin(h), -Math.cos(h)], r = [Math.cos(h), -Math.sin(h)], p = (a, b) => [+(x + f[0] * a + r[0] * b).toFixed(2), +(z + f[1] * a + r[1] * b).toFixed(2)]
      const a = p(-6.4, -4.6), b = p(-5.8, -4.2), c = p(-0.6, 0.2)
      await T.js(`window.__map2d().hide(); window.__T.hour(9); window.__T.view({ t: 'dolly', g: 1, p: [${a[0]}, 2.6, ${a[1]}], p2: [${b[0]}, 2.4, ${b[1]}], over: 7, at: [${c[0]}, 0.55, ${c[1]}], fov: 46 }); document.body.classList.remove('ui-hidden'); ${css(BARE)}`)
      await T.sleep(2500); await T.settle(12)
    }
    await ready()
    await T.filmUI(n, { secs: 6, reset: ready, acts: [[2.4, () => T.js('document.getElementById("mp-accept").click()')]] })
    await T.js(css(''))
  } },
  card: { seed: 1193926225, story: true, desc: 'the top rows of the offer card, close: an upright piano, and the pay', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await offerUp(T, STORE, 4); await T.js('window.__T.hour(9)')
    await T.js(`window.__map2d().hide(); ${css(card(2.6, 230, 130))}`); await T.settle(12)
    await T.filmUI(n, { secs: 3, zoom2: [60, 34, 1800], acts: [] }); await T.js(css(''))
  } },
  map: { seed: 1193926225, story: true, desc: 'the map alone, along the job\'s route', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await offerUp(T, STORE, 4); await T.js('window.__T.hour(9)')
    await T.js(`document.getElementById('mp-map').click(); ${css('body *{visibility:hidden!important} #map2d{visibility:visible!important}')}`)
    await T.js(`(() => { const P = window.__mission().markers().poly, X = P.map(p => p.x), Z = P.map(p => p.z); window.__map2d().frameBounds(Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)) })()`); await T.sleep(9000)
    await T.filmUI(n, { secs: 2.5, zoom: [64, 46, 1250], zoom2: [600, 330, 1250], acts: [] })
    await T.js(`${css('')}; window.__map2d().hide()`)
  } },
  piano: { seed: 1193926225, story: true, desc: 'the piano down the steps in the road at about 80 km/h: it takes one real hit and flashes red', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await pianoAboard(T); await T.js('window.__T.hour(10)'); await T.js('window.__gpsSys().setEnabled(false)')
    await T.film(n, { ...steps(76), secs: 6, hour: 10, pre: 10, view: { t: 'side', off: [-3.9, 2.0, 2.6], off2: [-3.7, 1.9, 3.4], over: 17, aim: [0, 1.0, 0], fov: 46, tau: 0.4 } })
  } },
  piano2: { seed: 1193926225, story: true, desc: 'the piano going by, unhurried', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await pianoAboard(T); await T.js('window.__T.hour(9.5)'); await T.js('window.__gpsSys().setEnabled(false)')
    await T.film(n, { secs: 5, hour: 9.5, at: [-281, -1147, -2.12], pre: 14, drive: `window.__T.ai(0.75, 0.8)`, view: { t: 'dolly', g: 1, p: [-122, 1.6, -1019], p2: [-117.5, 1.6, -1011], over: 5, up: 0.7, fov: 42 } })
  } },
  paid: { seed: 1193926225, story: true, desc: 'pulling up at the house with the piano', run: (T, n) => arrive(T, n, BARE) },
  result: { seed: 1193926225, story: true, desc: 'the same arrival, close on the result card: the letter, the money counting up', run: (T, n) => arrive(T, n, card(7.2, 330, -310)) },
  camp: { seed: 1193926225, story: true, desc: 'dusk: the fire, then the bedroll, the tent, the cooking kit, one at a time, the truck behind them', run: async (T, n) => {
    // The site the game itself grades from the road at (2032.6, 738.7); the truck is seated beside its pad first, since a seat breaks camp.
    await T.js(`${NO_JOB}; ${MODS}; document.body.classList.contains('camp-on') && document.getElementById('cp-break').click()`)
    const p = await T.js(`(() => { const cs = window.__campSys(); delete cs.evaluate; cs._eval = null; const g = cs.evaluate(2032.6, 738.7); cs.evaluate = () => g; return g.pad })()`)
    // The camera stands on the sun's side of the fire and the truck on the far side of it, so the low sun is on the truck.
    const H = 18.4; await T.js(`window.__T.hour(${H})`); const sun = await T.js('(s => [s.x, s.z])(window.sky.sunDirection)'), A = Math.atan2(...sun) + 0.95
    const c = [p.x + p.tx * 2.2, p.z + p.tz * 2.2], out = (a, d) => [+(c[0] + Math.sin(a) * d).toFixed(2), +(c[1] + Math.cos(a) * d).toFixed(2)]
    await T.js(`window.__T.seat(${out(A + Math.PI - 0.5, 5)}, ${A - 1.15}, 0.4)`); await T.sleep(3000)
    await T.js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue').querySelector('button').click(); window.__vs.ignition.state = 'off'`); await T.sleep(1500); await T.tap('l')
    const cam = (a, d) => { const [x, z] = out(a, d); return [x, 2.0, z] }
    await T.film(n, { secs: 9, hour: H, prep: `window.__dress = ids => { const g = window.__campGear, l = g._last; g.show(l.pad, ids, l.groundAt) }; __dress(['bedroll', 'tent', 'cookingKit']); setTimeout(() => __dress([]), 1500)`,
      drive: `window.__T.hands((vs, t, s) => { s.n ??= 0; if (s.n < 3 && t > 1.2 * (s.n + 1)) window.__dress(['bedroll', 'tent', 'cookingKit'].slice(0, ++s.n)); return { hand: true } })`,
      view: { t: 'dolly', g: 1, p: cam(A + 0.1, 8.2), p2: cam(A - 0.15, 7.4), over: 9, at: [c[0], 0.1, c[1]], fov: 48 } })
    await T.tap('l'); await T.js(`document.getElementById('cp-break').click(); delete window.__campSys().evaluate`)
  } },
  job2: { seed: 1193926225, story: true, desc: 'the next morning at the firewood yard: the job taken, the bundles drop into the bed one by one', run: async (T, n) => {
    const ready = async () => {
      await T.js(`${MODS}; window.__econ.money = 60`)
      const seat = await T.js(`Promise.all([import('/src/poi.js'), import('/data/vehicle-models.js')]).then(([m, v]) => { const z = m.dropZoneWorld(window.__poi().list().find(q => q.id.startsWith('${YARD}'))), b = v.DEFAULT_VEHICLE_MODEL.bed, k = (b.frontZ + b.tailZ) / 2
        return [z.x + Math.cos(z.yaw) * k, z.z - Math.sin(z.yaw) * k, z.yaw - Math.PI / 2] })`)   // backed in: the bed over the painted box
      await T.js('window.__T.hour(9.6)')
      const [x, z, h] = await offerUp(T, YARD, 0, seat), f = [-Math.sin(h), -Math.cos(h)]
      await T.js(`(e => { e.value = 25; e.dispatchEvent(new Event('input')) })(document.getElementById('mp-count'))`)
      await T.js(`window.__map2d().hide(); window.__T.hour(9.6); window.__T.view({ t: 'zoom', g: 1, p: [${x - f[0] * 7 + f[1] * 4.2}, 3.4, ${z - f[1] * 7 - f[0] * 4.2}], at: [${x - f[0] * 1.2 - f[1] * 1.2}, 0.5, ${z - f[1] * 1.2 + f[0] * 1.7}], fov: 50, fov2: 40, over: 10 }); document.body.classList.remove('ui-hidden'); ${css(BARE)}`)
      await T.sleep(5000); await T.settle(12)
    }
    await ready()
    await T.filmUI(n, { secs: 11, reset: ready, acts: [[0.6, () => T.js('document.getElementById("mp-accept").click()')]] })
    await T.js(css(''))
  } },
  spill: { seed: 1193926225, ...steps(77), hour: 9, pre: 10.5, secs: 8, prep: wood(33), desc: '25 or so bundles in the bed, down the steps in the road at 82 km/h: the tail steps out and some leave over the side',
    view: { t: 'side', off: [-2.9, 1.9, 5.6], aim: [0.9, 0.7, 1.0], fov: 47, tau: 0.6 } },
  haul: { ...road, desc: 'the road drive again with the firewood aboard: from behind, the roadside pass, the hairpin', pre: 3, secs: 26, prep: wood(30),
    cuts: [[0, { t: 'side', off: [2.6, 2.4, 6.4], aim: [0, 0.9, 0], fov: 48, tau: 0.35 }], [11.6, pan(-378.2, -133.8)], [15.3, side(3.6, 1.5, 2.6, -0.6)], [24, pan(-521, -240)]] },
  haul2: { ...dip, desc: 'the road compression with the firewood aboard', prep: wood(30), view: pan(-526, -574, 0.5) },
  wreck: { seed: 1193926225, at: at0(BEND), hour: 9, pre: 13, secs: 10, prep: wood(25), desc: 'too fast into the bend, the tail comes round, off the inside and into the trees: one take',
    drive: `window.__T.follow(${JSON.stringify(BEND.slice(1).map(p => [...p, 98]))}, ${TOO_FAST})`, view: { t: 'side', off: [-2.4, 1.1, 6], aim: [0, 0.6, -1], fov: 50, tau: 0.7 } },
  // 0-12 s, quiet
  pond: park(3321769050, 2410.5, 235.8, 0.2, -37 * Math.PI / 180, 18, 7, { back: 15, right: 0.5, up: 1.1, fov: 34, aim: 1.2, side: 0.5 }, { desc: 'parked by the pond, low sun' }),
  valley: park(1193926225, 900, 540, 5.89, 1.8, 8.4, 7, { back: 11, right: 3, up: 1.9, fov: 42, side: 1.5 }, { desc: 'the truck in the grass over the valley road' }),
  cab: { seed: 1193926225, at: [-166.2, 13.5, 0.555], hour: 8.6, prep: BLUE, drive: 'window.__T.ai(1, 0.55)', pre: 5, secs: 9, view: 'cockpit', desc: 'from the seat, rolling down the empty road' },
  bay: { seed: 1193926225, story: true, desc: 'in the auto shop\'s bay, one framing: tires, lift, bull bar, light bar go on, one a beat', run: async (T, n) => {
    await T.js(NO_JOB); await parkAtAutoShop(T); await T.js(`${BLUE}; document.getElementById('hint-toast').style.visibility = 'hidden'`); const p = await T.js('(p => [p.x, p.y, p.z])(window.__vs.position)')
    const on = [TIRES('tireOffroad'), ...['liftKit', 'bullBar', 'lightBar'].map(q => `window.__parts.fit('${q}')`)]
    await T.film(n, { secs: 6, hour: 14.5, prep: STOCK, view: { t: 'static', p: [p[0] + 1.6, p[1] + 0.6, p[2] - 3.7], v: [-0.06, -0.02, 0], at: [p[0] + 0.3, p[1] + 0.05, p[2]], fov: 56 },
      drive: `window.__T.hands((vs, t, s) => { s.n ??= 0; const w = [${on.map(q => `() => { ${q} }`).join(', ')}][s.n]; if (w && t > 1.5 + 0.6 * s.n) { w(); s.n++ } return { brake: 1, hand: true } })` })
  } },
  // 20-40 s, hauling
  road: { ...road, desc: 'twisty descent at 95 km/h, the roadside pass, hard braking, the bank-cutting hairpin', pre: 3, secs: 26,
    cuts: [[0, side(3.6, 0.42, 2.6, -1.2, 8)], [7.5, 'cockpit'], [11.6, pan(-378.2, -133.8)], [15.3, side(3.6, 0.42, 1.6, -0.6)], [20.5, 'chase'], [24, pan(-521, -240)]] },
  road2: { ...road, desc: 'the same drive: the front wheel, then the nose', pre: 5, secs: 13, cuts: [[0, WHEEL], [11.5, NOSE]] },
  dip: { ...dip, desc: 'road compression at 97 km/h, from the ditch', view: pan(-526, -574, 0.5) },
  // 40-45 s
  title: { seed: 1193926225, desc: 'the title card: the main menu\'s creased paper across the whole frame', run: async (T, n) => {
    await T.size(1); await T.js(`(() => { const m = document.getElementById('main-menu'), d = document.body.appendChild(document.createElement('div')), s = document.head.appendChild(document.createElement('style'))
      const b = getComputedStyle(m, '::before'); Object.assign(d.style, { position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: b.backgroundColor, backgroundImage: b.backgroundImage, backgroundSize: '240px 240px' + ', 100% 100%'.repeat(7), display: 'grid', placeItems: 'center', color: 'var(--accent-system)', font: '112px var(--font)', letterSpacing: '32px', textIndent: '32px' })
      d.textContent = 'THE ROAMER' })()`); await T.sleep(1500); await T.still(n)
  } },
}
