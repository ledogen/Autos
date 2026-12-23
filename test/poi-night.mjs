// test/poi-night.mjs — FEAT-214: the night-light rules, and that every shop/pump/residence model
// still carries a lamp material the table matches (a re-export that renames one silently drops it).
import fs from 'fs'
import { lampsOn, porchOn, PORCH, NIGHT_PARAMS as P } from '../src/poi-night.js'
import { PROP_MODELS } from '../data/prop-models.js'
let bad = 0
const ok = (c, m) => { if (!c) { bad++; console.error('FAIL', m) } }
for (const h of [19, 20, 3, 6.9]) ok(lampsOn('shop', h), `shop lit ${h}`)
for (const h of [7, 12, 18.9]) ok(!lampsOn('shop', h), `shop dark ${h}`)
ok(lampsOn('home', 19) && lampsOn('home', 22.9), 'home lit 19..23')
ok(!lampsOn('home', 23) && !lampsOn('home', 2), 'home off after 23')
ok(lampsOn('home', 23.5, true) && lampsOn('home', 2, true), 'home keeps on while offering/delivering')
ok(!lampsOn('home', 12, true) && !lampsOn('home', 18, true), 'daylight: nothing lit')
// DEC-844: mom's porch lamp — porchOn(hour, tutorial, keep, distM, was)
const far = 2000, edge = PORCH.nearM + PORCH.slackM / 2
ok(porchOn(20, true, false, far) && porchOn(3, true, false, far), 'porch lit all through the tutorial night')
ok(porchOn(2, false, true, far), 'porch lit for a job that ends at mom\'s')
ok(porchOn(2, false, false, PORCH.nearM - 1) && !porchOn(2, false, false, far), 'porch lit in sight of her place only')
ok(!porchOn(2, false, false, edge, false) && porchOn(2, false, false, edge, true), 'porch does not flicker at the edge')
ok(!porchOn(2, false, false, PORCH.nearM + PORCH.slackM, true), 'porch goes off past the slack')
for (const h of [P.dayOpenHour, 12, 18.9]) ok(!porchOn(h, true, true, 0, true), `porch dark by day ${h}`)
const names = (k) => { const b = fs.readFileSync(PROP_MODELS[k].url); const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString()); return (j.materials ?? []).map(m => m.name) }
const want = { serviceStation: 'ShopLight', gasStation: 'StationLamp', burgerJoint: 'BurgerLight', generalStore: 'StoreSign', tackleShop: 'TackleSign', gasPump: 'PumpGraphic', trailerHomeA: 'Curtain', winnebago: 'Curtain' }
for (const [k, s] of Object.entries(want)) ok(names(k).some(n => n.includes(s)), `${k} has a ${s} material`)
console.log(bad ? `FAIL ${bad}` : 'PASS poi-night')
process.exit(bad ? 1 : 0)
