/**
 * test/trailer-shots.mjs: the trailer's shot table, filmed by test/trailer-film.mjs (its header has the rigs and the usage).
 * Every shot is a real drive: the driving AI or a held throttle on a heading, on the unmodified physics.
 * cuts = [[seconds from the driver's start, camera], …]; one take can hold several angles, picked apart in the edit.
 */
import { parkAtAutoShop } from './lib/story-boot.mjs'

const BLUE = `window.__bodyColor('#3f6a94')`
const MODS = `${BLUE}; for (const p of ['liftKit', 'tireOffroad', 'bullBar', 'lightBar']) window.__parts.fit(p)`
// beside the truck at wheel height; off → off2 over `over` s, so the camera slides along it
const side = (r, u, b, b2 = b, over = 4, more) => ({ t: 'side', off: [r, u, b], off2: [r, u, b2], over, aim: [0, 0.6, -0.4], fov: 46, ...more })
const WHEEL = { t: 'side', off: [2.1, 0.34, -0.1], aim: [0, 0.1, -1.7], fov: 46 }   // the front right wheel and its arch
const NOSE = { t: 'side', off: [2.3, 0.55, -6.2], aim: [0, 0.65, 0], fov: 40, tau: 0.35 }   // ahead of it, looking back
const pan = (x, z, h = 0.7, fov = 38, more) => ({ t: 'pan', g: 1, p: [x, h, z], fov, ...more })
const road = { seed: 1193926225, at: [-166.2, 13.5, 0.555], hour: 9, prep: MODS, drive: 'window.__T.ai(1, 1)' }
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

export const SHOTS = {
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
  dip2: { ...dip, desc: 'the same drive, on the front wheel', view: WHEEL },
  fly: { ...fly, desc: 'across the meadow, off the crest, over the road: alongside', cuts: [[0, side(4.2, 0.6, 1.8)], [8.6, pan(-183, -530, 1.2, 50)]] },
  fly2: { ...fly, desc: 'the same drive from three tripods', cuts: [[0, pan(-219, -452, 0.5, 40)], [5.6, pan(-213, -472.7, 0.5, 42)], [6.9, pan(-193, -507.4, 0.8, 26, { fov2: 46, over: 1.9 })], [9.2, 'chase']] },
  // 40-45 s
  title: { seed: 1193926225, desc: 'the title card: the main menu\'s creased paper across the whole frame', run: async (T, n) => {
    await T.size(1); await T.js(`(() => { const m = document.getElementById('main-menu'), d = document.body.appendChild(document.createElement('div')), s = document.head.appendChild(document.createElement('style'))
      const b = getComputedStyle(m, '::before'); Object.assign(d.style, { position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: b.backgroundColor, backgroundImage: b.backgroundImage, backgroundSize: '240px 240px' + ', 100% 100%'.repeat(7), display: 'grid', placeItems: 'center', color: 'var(--accent-system)', font: '112px var(--font)', letterSpacing: '32px', textIndent: '32px' })
      d.textContent = 'THE ROAMER' })()`); await T.sleep(1500); await T.still(n)
  } },
}
