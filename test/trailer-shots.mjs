/**
 * test/trailer-shots.mjs: the trailer's shot table, filmed by test/trailer-film.mjs (its header has the rigs and the usage).
 * Every shot is a real drive: the driving AI or a held throttle on a heading, on the unmodified physics.
 * cuts = [[seconds from the driver's start, camera], …]; one take can hold several angles, picked apart in the edit.
 */
import { parkAtAutoShop } from './lib/story-boot.mjs'

export const STOCK = `for (const p of ['liftNone', 'tireStandard', 'bullBarNone', 'lightBarNone']) window.__parts.fit(p)`
export const BLUE = `window.__bodyColor('#3f6a94')`
const MODS = `${BLUE}; for (const c of ['tireFL', 'tireFR', 'tireRL', 'tireRR']) window.__parts.fit('tireOffroad', null, c); for (const p of ['liftKit', 'bullBar', 'lightBar']) window.__parts.fit(p)`
// beside the truck at wheel height; off → off2 over `over` s, so the camera slides along it
const side = (r, u, b, b2 = b, over = 4, more) => ({ t: 'side', off: [r, u, b], off2: [r, u, b2], over, aim: [0, 0.6, -0.4], fov: 46, ...more })
const WHEEL = { t: 'side', off: [2.1, 0.34, -0.1], aim: [0, 0.1, -1.7], fov: 46 }   // the front right wheel and its arch
const NOSE = { t: 'side', off: [2.3, 0.55, -6.2], aim: [0, 0.65, 0], fov: 40, tau: 0.35 }   // ahead of it, looking back
const pan = (x, z, h = 0.7, fov = 38, more) => ({ t: 'pan', g: 1, p: [x, h, z], fov, ...more })
const road = { seed: 1193926225, at: [-166.2, 13.5, 0.555], hour: 9, prep: MODS, drive: 'window.__T.ai(1, 1)' }
/** The fly meadow with 14 loose firewood bundles, held at v km/h. */
const wood = v => ({ ...fly, pre: 3, prep: `${MODS}; window.__T.bundles(14)`, drive: `window.__T.line(-250, -400, -0.393, vs => ({ throttle: Math.hypot(vs.velocity.x, vs.velocity.z) * 3.6 < ${v} ? 1 : 0.1 }))` })
const fly = { seed: 3235915338, at: [-250, -400, -0.393], hour: 9, prep: MODS, drive: 'window.__T.line(-250, -400, -0.393)', pre: 4, secs: 8 }
const dip = { seed: 777123941, at: [-612.4, -212.7, -0.13], hour: 9, prep: MODS, pre: 21, secs: 7,
  drive: `window.__T.follow([[-612,-224,82],[-613,-238,81],[-615,-252,84],[-618,-266,83],[-623,-279,82],[-629,-292,86],[-634,-306,84],[-637,-319,80],[-638,-333,78],[-638,-348,76],[-635,-362,73],[-631,-375,73],[-626,-388,74],[-619,-401,69],[-611,-413,59],[-601,-423,58],[-592,-433,60],[-583,-445,60],[-576,-457,64],[-568,-469,69],[-561,-481,73],[-554,-493,78],[-548,-506,83],[-542,-519,88],[-538,-533,92],[-535,-547,96],[-533,-561,95],[-532,-575,89],[-532,-589,85],[-533,-604,87],[-534,-618,90],[-535,-632,89],[-535,-646,83],[-535,-660,75],[-535,-674,68],[-536,-688,65]], { brake: 0.7 })` }

/** A parked truck in a wide frame. va = the way the camera looks, truck = its heading; back / right / up place the camera, fwd / side / aim the point it looks at; drift = m/s to the right. */
const park = (seed, x, z, va, truck, hour, secs, { back, right, up, fov, fwd = 10, side = 0, aim = 0.8, drift = 0.12 }, more) => {
  const f = [Math.sin(va), Math.cos(va)], r = [-f[1], f[0]], v = [r[0] * drift, 0, r[1] * drift]
  return { seed, at: [x, z, truck], hour, secs, prep: BLUE, view: { t: 'static', g: 1, v, vat: v, fov, p: [x - f[0] * back + r[0] * right, up, z - f[1] * back + r[1] * right], at: [x + f[0] * fwd + r[0] * side, aim, z + f[1] * fwd + r[1] * side] }, ...more }
}

const shop = { seed: 1193926225, story: true }, row = p => `#svc-screen [data-act=node][data-item="${p}"]`
/** Park at the auto shop, open the Shop tab with these parts at the top of the shelf. Returns the function that puts the shelf back. */
const shelf = async (T, parts) => {
  const id = await parkAtAutoShop(T); await T.js(`${BLUE}; window.__econ.money = 240; document.getElementById('hint-toast').style.visibility = 'hidden'`)
  const put = async () => { await T.js(`import('/src/shop-stock.js').then(m => { const s = m.runShelves.shops['${id}']; ${JSON.stringify(parts)}.forEach((p, i) => { s.slots[i] = { id: p, cond: 1, expiresAt: window.__day().clockH() + 30 } }); document.querySelector('#svc-screen [data-tab=shop]').click() })`); await T.sleep(1200) }
  await put(); return put
}

/** A center line [[x, z], …] moved `d` m to the right of the way it runs: the driver's own lane. */
const lane = (P, d) => P.map(([x, z], i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [+(x - (b[1] - a[1]) / L * d).toFixed(1), +(z + (b[0] - a[0]) / L * d).toFixed(1)] })
/** The seat at the start of a line, nose along it. */
const at0 = P => [...P[0], +Math.atan2(P[0][0] - P[1][0], P[0][1] - P[1][1]).toFixed(3)]

// ── v2 (DEC-818): the loop. Story mode, the real offer cards, the real arrival, the real yard. ──
const STORE = 'poi:-3,1,2|', YARD = 'poi:-1120943,-889907'
/** The page shows the 3D view and the offer / result card only, the card `zoom` times its size with its right edge `right` px from the frame's. */
const cardOnly = (zoom, right, top = '50%') => `(() => { window.__fs ??= document.head.appendChild(document.createElement('style')); window.__fs.textContent =
  'body *{visibility:hidden!important} body>canvas,#mission-panel,#mission-panel *{visibility:visible!important} #cluster{visibility:hidden!important} #mission-panel{zoom:${zoom};left:auto!important;right:${right}px!important;top:${top}!important;bottom:auto!important;transform:translateY(-50%)!important}' })()`
/** Park at a giver and put up its first offer card. roll = which roll of the board's own stream that offer is (0: as it was posted). Repeatable. */
export const offerUp = async (T, giver, roll = 0, seat = null) => {
  await T.js(`window.__fs && (window.__fs.textContent = ''); document.body.classList.remove('ui-hidden'); (() => {
    const M = window.__mission(); if (M.isOnJob()) M.cancel(); if (M.state !== 'idle') M.exit()
    const b = window.__board(), q = window.__poi().list().find(q => q.id.startsWith(${JSON.stringify(giver)})), K = window.__kept ??= {}
    if (!K[q.id]) { const o = b.offers(q.id, window.__day().clockH())[0]; o._spec = b._rollSpec(o, ${roll}); K[q.id] = [b._slots.find(s => s.offer === o), o] }
    const [s, o] = K[q.id]; s.offer = o; s.state = 'live'; o.route = undefined; o.expiresH = window.__day().clockH() + 14 })()`)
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
/** The piano job taken: the piano is strapped in the bed. */
export const pianoAboard = async T => {
  if (await T.js('window.__cargo().freight?.key === "uprightPiano" && window.__mission().isOnJob()')) return
  await offerUp(T, STORE, 4); await T.js('document.getElementById("mp-accept").click()')
  if (!await T.until(() => T.js('window.__cargo().freight?.key'), 8000)) throw new Error('no piano')
}

export const SHOTS = {
  // v2: take a job, make a delivery, get paid, go camping, take another job
  job: { seed: 1193926225, story: true, desc: 'the map with the job\'s route drawn, the offer card beside it, a slow push in', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await offerUp(T, STORE, 4)
    await T.js(`document.getElementById('mp-map').click(); document.getElementById('map-legend').style.display = 'none'`)
    await T.js(`(() => { const P = window.__mission().markers().poly, X = P.map(p => p.x), Z = P.map(p => p.z), x0 = Math.min(...X), x1 = Math.max(...X), w = x1 - x0
      document.head.appendChild(window.__fs ??= document.createElement('style')).textContent = '#mission-panel{left:auto!important;right:128px!important;top:46%!important;bottom:auto!important;transform:translateY(-50%)!important}'
      window.__map2d().frameBounds(x0 - 0.02 * w, Math.min(...Z), x1 + 0.86 * w, Math.max(...Z)) })()`); await T.sleep(9000)
    await T.filmUI(n, { secs: 5, zoom: [98, 56, 1722], zoom2: [240, 130, 1560], acts: [] })
    await T.js(`window.__fs.textContent = ''; document.getElementById('map-legend').style.display = ''; window.__map2d().hide()`)
  } },
  piano: { seed: 1193926225, story: true, desc: 'the piano on the road to its new house, unhurried', run: async (T, n) => {
    await T.js(`${BLUE}; ${STOCK}`); await pianoAboard(T)
    // The bump: a real step in the road at (-180, -1084). At about 75 km/h the piano feels about 1.1 g there (one plink, no damage: its floor is 1.3 g).
    await T.film(n, { secs: 12, hour: 13, at: [-281, -1147, -2.12], pre: 8.2, drive: `window.__T.ai(0.75, 0.8)`,
      cuts: [[0, { t: 'side', off: [-3.4, 2.7, 4.6], off2: [-3.0, 2.4, 4.0], over: 14, aim: [0, 1.0, -0.6], fov: 46, tau: 0.5 }],
        [14.6, { t: 'dolly', g: 1, p: [-122, 1.6, -1019], p2: [-117.5, 1.6, -1011], over: 5, up: 0.7, fov: 42 }]] })
  } },
  paid: { seed: 1193926225, story: true, desc: 'the piano handed over: the result card, the money counting up', run: async (T, n) => {
    const P = lane([[741, 690], [739, 675], [737, 660], [735, 645], [734, 637]], 1.6), S = [738.5, 700, 0.1]
    const ready = async () => {
      await T.js(`${BLUE}; ${STOCK}`); await offerUp(T, STORE, 4); await T.js('document.getElementById("mp-accept").click()'); await T.until(() => T.js('window.__cargo().freight?.key'), 8000)
      await T.js(`window.__T.seat(${S}); window.__T.hour(14.5)`); await T.sleep(2500)
      await T.js(`window.__T.view({ t: 'dolly', p: [727.4, window.terrain(727, 623) + 1.7, 623], p2: [728, window.terrain(727, 623) + 1.6, 624.5], over: 11, at: [732.8, window.terrain(733, 640) + 1, 642], fov: 46 }); document.body.classList.remove('ui-hidden'); ${cardOnly(1.45, 60, '44%')}`)
      await T.settle(12)
    }
    await ready()
    await T.filmUI(n, { secs: 11, reset: ready, acts: [[0.1, () => T.js(`window.__T.follow(${JSON.stringify(P.map(p => [...p, 34]))}, vs => Math.hypot(vs.velocity.x, vs.velocity.z) > 0.6 ? { brake: 0.45 } : { hand: true })`)]] })
    await T.js(`window.__T.hands(null); window.__fs.textContent = ''`)
  } },
  camp: { seed: 1193926225, story: true, desc: 'dusk: the fire, then the bedroll, the tent, the cooking kit, one at a time, the truck behind them', run: async (T, n) => {
    // The site the game itself grades from the road at (2032.6, 738.7); the truck is seated beside its pad first, since a seat breaks camp.
    await T.js(`${MODS}; document.body.classList.contains('camp-on') && document.getElementById('cp-break').click()`)
    const p = await T.js(`(() => { const cs = window.__campSys(); delete cs.evaluate; cs._eval = null; const g = cs.evaluate(2032.6, 738.7); cs.evaluate = () => g; return g.pad })()`)
    const at = (u, v) => [p.x + p.tx * u + p.nx * v, p.z + p.tz * u + p.nz * v], [tx, tz] = at(6.2, -0.6), [ax, az] = at(6.2 + Math.sin(0.6), -0.6 - Math.cos(0.6))
    await T.js(`window.__T.seat(${tx}, ${tz}, ${Math.atan2(tx - ax, tz - az)}, 0.4)`); await T.sleep(3000)
    await T.js(`[...document.querySelectorAll('.lil-gui .controller')].find(c => c.textContent.trim() === 'skip to camp dialogue').querySelector('button').click(); window.__vs.ignition.state = 'off'`); await T.sleep(1500); await T.tap('l')
    const cam = (a, d) => { const c = at(2.4 + Math.sin(a) * d, Math.cos(a) * d); return [+c[0].toFixed(2), 2.3, +c[1].toFixed(2)] }, c = at(2.2, 0)
    await T.film(n, { secs: 9, hour: 18.7, prep: `window.__dress = ids => { const g = window.__campGear, l = g._last; g.show(l.pad, ids, l.groundAt) }; __dress(['bedroll', 'tent', 'cookingKit']); setTimeout(() => __dress([]), 1500)`,
      drive: `window.__T.hands((vs, t, s) => { s.n ??= 0; if (s.n < 3 && t > 1.2 * (s.n + 1)) window.__dress(['bedroll', 'tent', 'cookingKit'].slice(0, ++s.n)); return { hand: true } })`,
      view: { t: 'dolly', g: 1, p: cam(4.25, 8.4), p2: cam(3.8, 7.6), over: 9, at: [c[0], -0.1, c[1]], fov: 48 } })
    await T.tap('l'); await T.js(`document.getElementById('cp-break').click(); delete window.__campSys().evaluate`)
  } },
  job2: { seed: 1193926225, story: true, desc: 'the next morning at the firewood yard: the job taken, the bundles drop into the bed one by one', run: async (T, n) => {
    const ready = async () => {
      await T.js(`${MODS}; window.__econ.money = 60`)
      const seat = await T.js(`Promise.all([import('/src/poi.js'), import('/data/vehicle-models.js')]).then(([m, v]) => { const z = m.dropZoneWorld(window.__poi().list().find(q => q.id.startsWith('${YARD}'))), b = v.DEFAULT_VEHICLE_MODEL.bed, k = (b.frontZ + b.tailZ) / 2
        return [z.x + Math.cos(z.yaw) * k, z.z - Math.sin(z.yaw) * k, z.yaw - Math.PI / 2] })`)   // backed in: the bed over the painted box
      const [x, z, h] = await offerUp(T, YARD, 0, seat), f = [-Math.sin(h), -Math.cos(h)]
      await T.js(`(e => { e.value = 8; e.dispatchEvent(new Event('input')) })(document.getElementById('mp-count'))`)
      await T.js(`window.__map2d().hide(); window.__T.hour(9.6); window.__T.view({ t: 'zoom', g: 1, p: [${x - f[0] * 7 + f[1] * 4.2}, 3.4, ${z - f[1] * 7 - f[0] * 4.2}], at: [${x - f[0] * 1.2 - f[1] * 1.2}, 0.5, ${z - f[1] * 1.2 + f[0] * 1.7}], fov: 50, fov2: 40, over: 6 }); document.body.classList.remove('ui-hidden'); ${cardOnly(1.25, 70, '46%')}`)
      await T.sleep(5000); await T.settle(12)
    }
    await ready()
    await T.filmUI(n, { secs: 6, reset: ready, acts: [[1.2, () => T.js('document.getElementById("mp-accept").click()')]] })
    await T.js(`window.__fs.textContent = ''`)
  } },
  spill: { ...wood(45), secs: 7, desc: 'firewood in the bed off the crest at 45 km/h: three or four bundles go over the side',
    view: { t: 'side', off: [5.2, 2.3, 3], aim: [0, 0.7, 0.9], fov: 50, tau: 0.3 } },
  haul: { ...road, desc: 'the road drive again with the firewood aboard: from behind, the roadside pass, the hairpin', pre: 3, secs: 26, prep: `${MODS}; window.__T.bundles(12)`,
    cuts: [[0, { t: 'side', off: [2.6, 2.4, 6.4], aim: [0, 0.9, 0], fov: 48, tau: 0.35 }], [11.6, pan(-378.2, -133.8)], [15.3, side(3.6, 1.5, 2.6, -0.6)], [24, pan(-521, -240)]] },
  haul2: { ...dip, desc: 'the road compression with the firewood aboard', prep: `${MODS}; window.__T.bundles(12)`, view: pan(-526, -574, 0.5) },
  wreck: { ...wood(55), secs: 9, desc: 'the same load at 55 km/h: off the bank, on the nose, over', cuts: [[0, { t: 'side', off: [4.6, 1.1, -3.4], aim: [0, 0.6, 0.3], fov: 50, tau: 0.3 }], [7.1, pan(-193.5, -511, 0.9, 25, { fov2: 50, over: 1.6 })]] },
  screech: { ...road, at: [-1015.2, 163.5, 2.79], desc: 'for its sound: full handbrake and lock from 80 km/h on dry asphalt', pre: 7, secs: 6, prep: MODS, view: 'chase',
    drive: `window.__T.follow([[-1016,167,37],[-1016,181,48],[-1013,195,61],[-1010,209,72],[-1008,223,80],[-1006,237,85],[-1004,251,85]], { hand: true, steer: 0.4, brake: 0.5 })` },
  // 0-12 s, quiet
  pond: park(3321769050, 2410.5, 235.8, 0.2, -37 * Math.PI / 180, 18, 7, { back: 15, right: 0.5, up: 1.1, fov: 34, aim: 1.2, side: 0.5 }, { desc: 'parked by the pond, low sun' }),
  valley: park(1193926225, 900, 540, 5.89, 1.8, 8.4, 7, { back: 11, right: 3, up: 1.9, fov: 42, side: 1.5 }, { desc: 'the truck in the grass over the valley road' }),
  cab: { seed: 1193926225, at: [-166.2, 13.5, 0.555], hour: 8.6, prep: BLUE, drive: 'window.__T.ai(1, 0.55)', pre: 5, secs: 9, view: 'cockpit', desc: 'from the seat, rolling down the empty road' },
  // 12-20 s, the shop: the real service screen and shelf, the parts put on sale and the money set for the camera
  lift: { ...shop, desc: 'a lift kit bought and fitted: the truck stands up', run: async (T, n) => {
    const stock = await shelf(T, ['liftKit', 'springsOffroad', 'dampersOffroad'])
    const reset = async () => { await T.js(`window.__parts.fit('liftNone'); window.__econ.money = 240`); await stock() }
    await T.filmUI(n, { secs: 4.2, zoom: [240, 80, 1340], reset, acts: [[0.5, () => T.click(row('liftKit'))], [1.7, () => T.click('#svc-screen [data-act=buy][data-slot="0"]')], [2.6, () => T.click('#svc-screen [data-act=checkout]')]] })
  } },
  dyno: { ...shop, desc: 'exhaust, ECU, turbo on the dyno chart', run: async (T, n) => {
    const ps = ['exhaustRace', 'chipRace', 'turbo'], reset = await shelf(T, ps)
    await T.filmUI(n, { secs: 3, zoom: [690, 90, 890], reset, acts: ps.map((p, i) => [0.3 + 0.6 * i, () => T.click(row(p))]) })
  } },
  bay: { ...shop, desc: 'the parts go on, one a beat: tires, lift, bull bar, light bar', run: async (T, n) => {
    await shelf(T, []); const p = await T.js('(p => [p.x, p.y, p.z])(window.__vs.position)')
    const strip = `for (const p of ['tireStandard', 'liftNone', 'bullBarNone', 'lightBarNone']) window.__parts.fit(p)`
    await T.film(n, { secs: 3.6, hour: 9, prep: strip, view: { t: 'static', p: [p[0] + 1.6, p[1] + 0.6, p[2] - 3.7], v: [-0.06, -0.02, 0], at: [p[0] + 0.3, p[1] + 0.05, p[2]], fov: 56 },
      drive: `window.__T.hands((vs, t, s) => { s.n ??= 0; const w = ['tireOffroad', 'liftKit', 'bullBar', 'lightBar'][s.n]; if (w && t > 0.6 * (s.n + 1)) { window.__parts.fit(w); s.n++ } return { brake: 1, hand: true } })` })
  } },
  // 20-40 s, hauling
  road: { ...road, desc: 'twisty descent at 95 km/h, the roadside pass, hard braking, the bank-cutting hairpin', pre: 3, secs: 26,
    cuts: [[0, side(3.6, 0.42, 2.6, -1.2, 8)], [7.5, 'cockpit'], [11.6, pan(-378.2, -133.8)], [15.3, side(3.6, 0.42, 1.6, -0.6)], [20.5, 'chase'], [24, pan(-521, -240)]] },
  road2: { ...road, desc: 'the same drive: the front wheel, then the nose', pre: 5, secs: 13, cuts: [[0, WHEEL], [11.5, NOSE]] },
  ditch: { ...road, at: [-1015.2, 163.5, 2.79], desc: 'straight on at the bend at 119 km/h: over the edge, the ditch, the spin', pre: 18.5, secs: 7,
    drive: `window.__T.follow([[-1016,167,37],[-1016,181,48],[-1013,195,61],[-1010,209,72],[-1008,223,81],[-1006,237,89],[-1004,251,95],[-1002,266,100],[-1001,280,103],[-1001,294,104],[-1002,309,106],[-1003,323,109],[-1006,337,112],[-1009,351,115],[-1013,365,116],[-1018,378,115],[-1024,391,113],[-1030,404,114],[-1038,416,114],[-1045,428,112],[-1054,440,113],[-1063,450,115],[-1072,461,117],[-1082,471,119],[-1093,482,121],[-1103,491,122],[-1113,502,123],[-1124,511,122],[-1134,521,120],[-1144,531,118],[-1154,541,117],[-1164,551,117],[-1174,561,117],[-1183,571,117],[-1193,582,118],[-1203,592,119],[-1213,602,119],[-1224,612,119]], { throttle: 0, steer: -0.1 })`,
    cuts: [[0, pan(-1240, 639, 1)], [22.05, 'chase']] },
  dip: { ...dip, desc: 'road compression at 97 km/h, from the ditch', view: pan(-526, -574, 0.5) },
  fly: { ...fly, desc: 'across the meadow, off the crest, over the road: alongside', cuts: [[0, side(4.2, 0.6, 1.8)], [8.6, pan(-183, -530, 1.2, 50)]] },
  fly2: { ...fly, desc: 'the same drive from three tripods', cuts: [[0, pan(-219, -452, 0.5, 40)], [5.6, pan(-213, -472.7, 0.5, 42)], [6.9, pan(-193, -507.4, 0.8, 26, { fov2: 46, over: 1.9 })], [9.2, 'chase']] },
  // 40-45 s
  title: { seed: 1193926225, desc: 'the title card: the main menu\'s creased paper across the whole frame', run: async (T, n) => {
    await T.size(1); await T.js(`(() => { const m = document.getElementById('main-menu'), d = document.body.appendChild(document.createElement('div')), s = document.head.appendChild(document.createElement('style'))
      const b = getComputedStyle(m, '::before'); Object.assign(d.style, { position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: b.backgroundColor, backgroundImage: b.backgroundImage, backgroundSize: '240px 240px' + ', 100% 100%'.repeat(7), display: 'grid', placeItems: 'center', color: 'var(--accent-system)', font: '112px var(--font)', letterSpacing: '32px', textIndent: '32px' })
      d.textContent = 'THE ROAMER' })()`); await T.sleep(1500); await T.still(n)
  } },
}
