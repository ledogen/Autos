// ── FEAT-189 (DEC-595, owner 2026-12-02: "can we render a dyno curve graph for the power mods in the shop interface?") ──
//
// A power mod's open shop row draws a dyno sheet: wide-open-throttle torque and power against rpm, the fitted engine stock
// (thin) and with this one mod (bold), its rev limiter dashed. Every point is the drivetrain's own torque — engineTorqueAt
// on engineFor's curve × revLimiterCut — so there is no second curve table to drift. Torque in lb·ft and power in hp share
// one y axis, as on any dyno sheet (they cross at 5252 rpm). Pure (a string of SVG + HTML): src/service-screen.js shows
// it, test/parts.mjs reads the plotted points back.

import { PARTS } from '../data/parts.js'
import { engineFor } from './parts.js'
import { engineTorqueAt, revLimiterCut } from './drivetrain.js'
import { powerOf, torqueOf } from './units.js'   // FEAT-408: hp + lb·ft, or kW + N·m by the units setting

export const DYNO_STEP_RPM = 50
/** The plot box, in SVG units (the card's body is ~490 CSS px wide, so 1 unit ≈ 1 px and the 12-unit labels read 12 px). */
export const DYNO_BOX = { W: 480, H: 88, L: 30, R: 4, T: 6, B: 16 }   // H: the open row (text, sheet, two buttons) fits Big UI's 1280×720 card

/** A part the dyno is drawn for: it changes the torque curve or the limiter (the light flywheel changes neither). */
export const isPowerMod = (id) => !!(PARTS[id]?.torque || PARTS[id]?.redlineRpm)

/** Wide-open-throttle torque [N·m] and power [kW] of a fitted set, idle to where the limiter has cut it all. */
export function dynoCurve (fitted, step = DYNO_STEP_RPM) {
  const e = engineFor(fitted)
  const pts = []
  for (let rpm = e.engineIdleRPM; rpm <= e.engineRedlineRPM + 200; rpm += step) {
    const nm = engineTorqueAt(rpm, e.engineTorqueCurve) * revLimiterCut(rpm, e.engineRedlineRPM)
    pts.push({ rpm, nm, kW: nm * rpm * Math.PI / 30 / 1000 })
  }
  return { redline: e.engineRedlineRPM, pts }
}

const hp = (p) => powerOf(p.kW)[0]
const lbft = (p) => torqueOf(p.nm)[0]

/** The scales a sheet uses: x 0 → the next 1000 rpm past the higher limiter's cut, y 0 → the next 50 past the highest value. */
export function dynoScale (curves) {
  const { W, H, L, R, T, B } = DYNO_BOX
  const xMax = Math.ceil((Math.max(...curves.map(c => c.redline)) + 200) / 1000) * 1000
  const yMax = Math.ceil(Math.max(...curves.flatMap(c => c.pts.flatMap(p => [hp(p), lbft(p)]))) / 50) * 50
  return { xMax, yMax, x: (rpm) => L + (W - L - R) * rpm / xMax, y: (v) => T + (H - T - B) * (1 - v / yMax) }
}

/** The dyno sheet for power mod `id` on `engine` (a PARTS engine id): an inline SVG and a two-line legend. */
export function dynoHtml (id, engine) {
  const stock = dynoCurve({ engine }), mod = dynoCurve({ engine, [PARTS[id].slot]: id })
  const { W, H, L, T, B } = DYNO_BOX, { xMax, yMax, x, y } = dynoScale([stock, mod])
  const line = (c, f, cls) => `<polyline class="${cls}" points="${c.pts.map(p => `${x(p.rpm).toFixed(1)},${y(f(p)).toFixed(1)}`).join(' ')}"/>`
  let grid = ''
  for (let r = 1000; r <= xMax; r += 1000) grid += `<line class="g" x1="${x(r)}" x2="${x(r)}" y1="${T}" y2="${H - B}"/><text x="${x(r)}" y="${H - 3}" text-anchor="middle">${r / 1000}</text>`
  for (let v = 50; v <= yMax; v += 50) grid += `<line class="g" x1="${L}" x2="${x(xMax)}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`
  const red = (c, cls) => `<line class="red${cls}" x1="${x(c.redline)}" x2="${x(c.redline)}" y1="${T}" y2="${H - B}"/>`
  const svg = `<svg class="sv-dyno" viewBox="0 0 ${W} ${H}" role="img" aria-label="Dyno curve: ${PARTS[id].name}">${grid}`
    + `<line class="axis" x1="${L}" x2="${L}" y1="${T}" y2="${H - B}"/><line class="axis" x1="${L}" x2="${x(xMax)}" y1="${H - B}" y2="${H - B}"/>`
    + (stock.redline !== mod.redline ? red(stock, ' stock') : '') + red(mod, '')
    + line(stock, lbft, 'tq stock') + line(stock, hp, 'hp stock') + line(mod, lbft, 'tq') + line(mod, hp, 'hp') + `</svg>`
  const pk = (c, f) => c.pts.reduce((a, p) => f(p) > f(a) ? p : a)
  const peak = (f, unit) => {
    const a = pk(stock, f), b = pk(mod, f)
    return `${Math.round(f(a))} → ${Math.round(f(b))} ${unit} @ ${b.rpm}`
  }
  const redTxt = stock.redline === mod.redline ? `redline ${mod.redline}` : `redline ${stock.redline} → ${mod.redline}`
  return svg + `<div class="sv-dyleg"><span><i class="hp"></i>power ${peak(hp, powerOf(1)[1])}</span><span><i class="tq"></i>torque ${peak(lbft, torqueOf(1)[1])}</span></div>`
    + `<div class="sv-dyleg"><span>thin = stock · rpm × 1000</span><span><i class="red"></i>${redTxt}</span></div>`
}
