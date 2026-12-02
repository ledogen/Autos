// test/poi-nearest-type.mjs — FEAT-345: nearest() can ask for one POI type, so a nearer shop never hides the job site.
import { PoiSystem } from '../src/poi.js'
const sys = new PoiSystem({})
sys._list = [{ type: 'shop', x: 10, z: 0 }, { type: 'workSite', x: 50, z: 0 }, { type: 'workSite', x: 500, z: 0, hidden: true }]
let bad = 0
const ok = (c, m) => { if (!c) { bad++; console.error('FAIL', m) } }
ok(sys.nearest(0, 0, 70)?.type === 'shop', 'untyped: the nearer shop')
ok(sys.nearest(0, 0, 70, false, 'workSite')?.x === 50, 'typed: the job site past the nearer shop')
ok(sys.nearest(0, 0, 40, false, 'workSite') === null, 'typed: none inside the reach')
console.log(bad ? `FAIL ${bad}` : 'PASS poi-nearest-type')
process.exit(bad ? 1 : 0)
