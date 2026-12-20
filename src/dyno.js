// ── FEAT-189 (DEC-595, owner 2026-12-02: "can we render a dyno curve graph for the power mods in the shop interface?") ──
//
// A power mod's shelf row draws a dyno sheet: wide-open-throttle torque and power against rpm, the truck as it is NOW
// (ink) and with this one part fitted in its socket (olive), each limiter marked. FEAT-411 (owner 2026-12-17: "two curves
// plotted, one for current and one for after the mod. Current can be black and after the mod can be dark green"): "now" is the
// whole fitted set, not the bare engine, so a mod that replaces a better one shows the loss. Every point is the drivetrain's
// own torque — engineTorqueAt on engineFor's curve × revLimiterCut — so there is no second curve table to drift. Torque
// (lb·ft, dashed) and power (hp, solid) share one y axis, as on any dyno sheet (they cross at 5252 rpm). Wear and fuel scale
// both runs alike and are left out: the sheet is the healthy engine. Pure (a string of SVG + HTML): src/service-screen.js
// shows it to the left of the card, test/parts.mjs reads the plotted points back.

import { PARTS } from '../data/parts.js'
import { engineFor } from './parts.js'
import { engineTorqueAt, revLimiterCut } from './drivetrain.js'
import { powerOf, torqueOf } from './units.js'   // FEAT-408: hp + lb·ft, or kW + N·m by the units setting

export const DYNO_STEP_RPM = 50
/** The plot box, in SVG units (the card's body is ~490 CSS px wide, so 1 unit ≈ 1 px and the 12-unit labels read 12 px). */
export const DYNO_BOX = { W: 340, H: 210, L: 36, R: 6, T: 6, B: 20 }   // FEAT-411: its own panel left of the card, ~340 CSS px wide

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

/** Peak power of a fitted set, hp, off the same sampled curve the sheet draws (so the figure and the plot agree). */
export const peakHp = (fitted) => Math.max(...dynoCurve(fitted).pts.map(hp))

/** `fitted` with part `id` in its socket: what fitting it from the shelf makes. */
export const withPart = (fitted, id) => ({ ...fitted, [PARTS[id].slot]: id })

/** FEAT-411: a power item's figure — the whole-hp change in peak power fitting it makes ("+13 hp", "−4 hp", "±0 hp"). */
export function hpFigure (id, fitted) {
  const d = Math.round(peakHp(withPart(fitted, id))) - Math.round(peakHp(fitted))
  return `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} ${powerOf(1)[1]}`
}

/** The dyno sheet for power mod `id` on the fitted set `fitted` (socket → part id, with an engine): an inline SVG and a
 *  two-line legend. */
export function dynoHtml (id, fitted) {
  const cur = dynoCurve(fitted), mod = dynoCurve(withPart(fitted, id))
  const { W, H, L, T, B } = DYNO_BOX, { xMax, yMax, x, y } = dynoScale([cur, mod])
  const line = (c, f, cls) => `<polyline class="${cls}" points="${c.pts.map(p => `${x(p.rpm).toFixed(1)},${y(f(p)).toFixed(1)}`).join(' ')}"/>`
  let grid = ''
  for (let r = 1000; r <= xMax; r += 1000) grid += `<line class="g" x1="${x(r)}" x2="${x(r)}" y1="${T}" y2="${H - B}"/><text x="${x(r)}" y="${H - 5}" text-anchor="middle">${r / 1000}</text>`
  for (let v = 50; v <= yMax; v += 50) grid += `<line class="g" x1="${L}" x2="${x(xMax)}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${v}</text>`
  const red = (c, cls) => `<line class="red ${cls}" x1="${x(c.redline)}" x2="${x(c.redline)}" y1="${T}" y2="${H - B}"/>`
  const svg = `<svg class="sv-dyno" viewBox="0 0 ${W} ${H}" role="img" aria-label="Dyno curve: ${PARTS[id].name}">${grid}`
    + `<line class="axis" x1="${L}" x2="${L}" y1="${T}" y2="${H - B}"/><line class="axis" x1="${L}" x2="${x(xMax)}" y1="${H - B}" y2="${H - B}"/>`
    + (cur.redline !== mod.redline ? red(cur, 'cur') : '') + red(mod, 'mod')
    + line(cur, lbft, 'tq cur') + line(cur, hp, 'hp cur') + line(mod, lbft, 'tq mod') + line(mod, hp, 'hp mod') + `</svg>`
  const pk = (c, f) => c.pts.reduce((a, p) => f(p) > f(a) ? p : a)
  const peak = (f, unit) => {
    const a = pk(cur, f), b = pk(mod, f)
    return `${Math.round(f(a))} → ${Math.round(f(b))} ${unit} @ ${b.rpm}`
  }
  const redTxt = cur.redline === mod.redline ? `redline ${mod.redline}` : `redline ${cur.redline} → ${mod.redline}`
  return `<div class="sv-slothead">Dyno <span class="sv-desc">· ${PARTS[id].name}</span></div>` + svg
    + `<div class="sv-dyleg"><span><i class="cur"></i>now</span><span><i class="mod"></i>with this part</span><span>rpm × 1000</span></div>`
    + `<div class="sv-dyleg"><span><i class="hp"></i>power ${peak(hp, powerOf(1)[1])}</span></div>`
    + `<div class="sv-dyleg"><span><i class="tq"></i>torque ${peak(lbft, torqueOf(1)[1])}</span></div>`
    + `<div class="sv-dyleg"><span><i class="red"></i>${redTxt}</span></div>`
}
