/**
 * FEAT-90 — the player's damage screen: a top-down pictogram of the truck, every damageable part
 * shaded by its condition band (see BANDS), a list of the five worst parts beside it, plus the
 * icon in the top-right column that tells you when it is worth a look.
 *
 * This is the PLAYER surface. The diagnostic text readout (damage-hud.js) is the development
 * instrument, and it now lives behind the debug panel's Damage folder.
 *
 * Owner rulings (2026-09-29) that shape it:
 *   - The screen is GATED BEHIND PARKING. V or a click on the icon opens it only while the parking
 *     brake is latched. Driving, the same input pulses the PARK stencil instead. Releasing the brake
 *     closes the screen, because the truck is driving away. Esc closes it too (main.js gives it
 *     the key ahead of the pause menu).
 *   - The icon is a .hud-icon chip in the top-right column under the wallet (owner, 2026-10-16),
 *     with V drawn on its corner so the key is learnable before the alert ever fires. Backgrounded
 *     while driving, READY once parked. A damage event flashes it and holds it lit until the screen
 *     is opened. There is no alert card beside it any more (owner, 2026-10-21: "get rid of all this
 *     stuff"); V while driving pulses the park zone's PARK stencil, as Tab does.
 *   - BLOCKED where parking already means something else (owner, 2026-10-16): while a POI's offer
 *     card is up, at a pump or a shop, V does nothing and the icon stays backgrounded. A declined
 *     offer frees it again while you stay parked (owner, 2026-11-05). main.js sets `blocked` from
 *     the same poll that owns the park trigger.
 *   - What counts as a damage event: a landed impact (main.js calls alert()), a puncture, or any
 *     part losing more than DROP_ALERT in one 10 Hz sample. Slow wear (tread, filter, brakes) never
 *     loses that much in a tenth of a second, so driving alone never flashes it.
 *   - Hover a part to see its name, health, and what that damage DOES. The explanation is always on
 *     (owner, 2026-10-15): the screen exists to share information, so it is not hidden behind a toggle.
 *   - Springs and dampers are drawn differently: a zigzag coil and a piston.
 *   - Quiet when fine, loud when broken (owner, 2026-10-15): a sound part is drawn in a muted tone,
 *     and only a part below the top band takes a saturated colour, so damage stands out on its own.
 *     Colour is STEPPED into bands, not a gradient. The exact number lives in the list and the card.
 *   - A symptom line ("vulnerable to punctures under 50%") appears only once a part has actually
 *     crossed the threshold that causes it, so a healthy truck shows no warnings at all.
 *   - PICK MODE (owner, 2026-10-22): roadside tire work picks its tire HERE, on the same pictogram,
 *     instead of the game choosing one. Only the tires and wheels stay live; hovering a corner shows
 *     its tire, its wheel and whether it is flat. The side column lists the four corners (and, for a
 *     plug, the tires in the inventory), and once one is picked the confirm buttons say how long the
 *     job takes. pick(job) — main.js builds the jobs (the spare, the plug kit). A field repair (zip
 *     ties, duct tape) picks a PART instead: its `tracks` are what stays live and what the column lists.
 *
 * Imports nothing from the physics stack. It reads the DamageModel (conditions, flat flags, the
 * alignment/runout readouts) and vehicleState.parked, and writes only to the DOM.
 */

import { TRACKS, DAMAGE_PARAMS, fatalMph } from './damage.js'
import { CLASS_INFO, infoHtml } from '../data/component-info.js'
import { keycap, hintPark, BACK_BUTTON } from './park-badge.js'

const REFRESH_S = 0.1      // 10 Hz — condition moves on the scale of minutes
const DROP_ALERT = 0.03    // a part losing more than 3 points in one sample is a damage event
const CORNERS = ['FL', 'FR', 'RL', 'RR']   // wheel index 0..3 (GLOSSARY.md §Wheel Index)
const CORNER_NAME = ['Front left', 'Front right', 'Rear left', 'Rear right']
const pct = (c) => Math.round(c * 100) + '%'

/** One line per class: what the damage does to the truck. Shown in the hover card. */
const CONSEQUENCE = {
  armor:      'Soaks up hits for the parts behind it. A battered panel lets more of the next hit through.',
  tire:       'Grip holds until the tread is nearly gone, then falls away fast. A worn tire punctures more easily.',
  wheel:      'A dent makes the wheel lose its roundness, so the tire hops twice every turn.',
  spring:     'A tired spring sags. The truck sits lower and bottoms out on bumps sooner.',
  damper:     'A worn damper stops controlling the spring, so the truck keeps bouncing after a bump.',
  brake:      'Worn brakes need more distance to stop.',
  engine:     'Less power. It falls away fast below half. A worn engine still starts, just slower.',
  filter:     'A clogged filter wears the engine out faster. Cheap to replace.',
  oil:        'Old oil wears the engine out faster, more the older it gets. Any auto shop changes it.',
  radiator:   'Cools the engine. Below half it cannot hold full throttle; near zero it barely holds idle.',
  headlights: 'A worn lamp dims, down to 40% when broken. Below half health it flickers over bumps.',
  alignment:  'Knocked-out toe and camber make the truck pull to one side.',
  transmission: 'Forcing a shift without the clutch wears the synchros. A worn box takes longer to change gear.',
}

/**
 * Condition bands, best first: a part takes the colour of the first band whose floor it is at or
 * above. 30% sits on the spring/damper/brake knee and 50% on the puncture and lamp thresholds, so
 * a band change means the truck has started doing something new. The top band is deliberately
 * muted: a sound part should not compete with a damaged one for the eye.
 */
// The colours are custom properties (:root below; body.roamer redefines them, DEC-568: olive / mustard / orange / red, every part inked).
const BANDS = [
  { min: 0.8, color: 'var(--ds-sound)' },   // sound — desaturated grey-green (was 0.9; owner 2026-11-05)
  { min: 0.5, color: 'var(--ds-worn)' },   // worn
  { min: 0.3, color: 'var(--ds-damaged)' },   // damaged
  { min: 0,   color: 'var(--ds-failing)' },   // failing
]
export const bandColor = (c) => BANDS.find(b => c >= b.min).color
/** Condition as the eye should read it: a flat tire is failing however much tread it has left. */
const shownCond = (m, id) => (TRACKS[id].cls === 'tire' && m.flat[TRACKS[id].wheel] ? 0 : m.get(id))
const LIST_ROWS = 5
const PANE_EMPTY = '<div class="dp-empty">Point at a part, or move the cursor to it, for its condition.</div>'   // FEAT-342

// ── FEAT-336 PROTOTYPE (owner 2026-12-03, DEC-612): three navigation models behind ?diagnav=1|2|3; absent = main's.
// Plumbing for his pick only: the switch and the two models he does not choose are deleted when he picks.
//   1 One list: every part in one list, worst first, ▴▾ only; Swap is the row above the first part; the drawing only lights.
//   2 Round the truck: the cursor lives on the drawing; ◂▸ walk a fixed clockwise ring (drawn dashed), ▾ is Swap under it.
//   3 Systems: ◂▸ pick a system tab (Wheels / Chassis / Engine / Body), ▴▾ the part inside it; Swap heads the Wheels tab.
// In all three the ends hold (the side menu's rule, DEC-579), B leaves, and the cursor opens on the worst part.
const DIAGNAV = +new URLSearchParams(globalThis.location?.search ?? '').get('diagnav') || 0
/** Every track in one fixed order, grouped by system: option 1's order for sound parts and ties, option 3's tabs. */
const ORDER = ['tireFL', 'tireFR', 'tireRL', 'tireRR', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR', 'alignFL', 'alignFR', 'alignRL', 'alignRR',
  'brakeFront', 'brakeRear', 'springFront', 'springRear', 'damperFront', 'damperRear',
  'engine', 'oil', 'airFilter', 'radiator', 'transmission', 'diff',
  'armorFront', 'armorLeft', 'armorRight', 'armorRear', 'headlightL', 'headlightR']
const SYSTEMS = [['Wheels', 0, 12], ['Chassis', 12, 18], ['Engine', 18, 24], ['Body', 24, 30]]   // [tab, from, to) in ORDER
/** Option 2: the drawn parts clockwise from the left side, one stop per track (.R = the right-hand shape of an axle's pair). */
const RING = ['armorLeft', 'alignFL', 'tireFL', 'wheelFL', 'brakeFront', 'springFront', 'damperFront', 'headlightL', 'armorFront', 'radiator',
  'headlightR', 'airFilter', 'engine', 'oil', 'tireFR', 'wheelFR', 'alignFR', 'armorRight', 'alignRR', 'tireRR', 'wheelRR',
  'brakeRear.R', 'springRear.R', 'damperRear.R', 'armorRear', 'tireRL', 'wheelRL', 'alignRL']
const NAV_HINT = ['', '▴ ▾ walk the parts, worst first', '◂ ▸ round the truck · ▾ swap', '◂ ▸ system · ▴ ▾ part']

/** FEAT-126: a manualOnly track (the transmission) exists only on a truck with a manual fitted; FEAT-166:
 *  a clutchOnly track (the diff's packs) only with a clutch-type LSD. */
const shown = (m, id) => (!TRACKS[id]?.manualOnly || m.manualBox) && (!TRACKS[id]?.clutchOnly || m.clutchDiff)

/**
 * The `n` worst parts, a flat tire counting as zero: { id, label, c (its condition), color (its band) }.
 * The screen's list and FEAT-146's run summary read this one ranking, so the two never disagree.
 */
export function worstParts (m, n) {
  return Object.keys(TRACKS).filter(id => shown(m, id)).sort((a, b) => shownCond(m, a) - shownCond(m, b)).slice(0, n)
    .map(id => ({ id, label: TRACKS[id].label, c: m.get(id), color: bandColor(shownCond(m, id)) }))
}

/**
 * What a part is doing to the truck RIGHT NOW: one line per active symptom, none while it is above
 * every threshold. Thresholds are read live from DAMAGE_PARAMS, so the debug sliders keep the text
 * honest.
 */

function symptoms (m, id) {
  const t = TRACKS[id], c = m.get(id), P = DAMAGE_PARAMS
  const pct = (x) => Math.round(x * 100) + '%'
  const out = []
  switch (t.cls) {
    case 'tire': {
      if (m.flat[t.wheel]) out.push('Flat')
      else if (c < P.punctureKneeC) out.push(`Punctures easily under ${pct(P.punctureKneeC)}`)
      else if (c < P.punctureCond) out.push(`Vulnerable to punctures under ${pct(P.punctureCond)}`)
      const mu = m.tireMuScale(t.wheel)
      if (mu < 0.95) out.push(`Grip down to ${pct(mu)} of new`)
      break
    }
    case 'wheel': {
      const mm = m.wheelRunout(t.wheel) * 1000
      if (mm >= 0.5) out.push(`${mm.toFixed(1)} mm out of round`)
      break
    }
    case 'alignment': {
      const cam = m.camberOffsetDeg[t.wheel], toe = m.toeOffsetDeg[t.wheel]
      if (Math.abs(cam) >= 0.05 || Math.abs(toe) >= 0.05) {
        const sg = (v) => (v >= 0 ? '+' : '') + v.toFixed(1)
        out.push(`Camber ${sg(cam)}° · toe ${sg(toe)}°`)
      }
      break
    }
    case 'spring': if (c < P.springKnee) out.push(`Sagging, bottoms out sooner under ${pct(P.springKnee)}`); break
    case 'damper': if (c < P.damperKnee) out.push(`More bouncy under ${pct(P.damperKnee)}`); break   // owner's words, 2026-11-05
    case 'brake':  if (c < P.brakeKnee)  out.push(`Reduced stopping power under ${pct(P.brakeKnee)}`); break
    case 'engine': if (c < P.engineKnee) out.push(`Losing power fast under ${pct(P.engineKnee)}`); break
    case 'radiator': if (c < 0.5) out.push(`Overheats under full load below 50%`); break
    case 'filter': if (c < P.filterKnee) out.push(`Wearing out the engine under ${pct(P.filterKnee)}`); break
    case 'oil': {
      const k = m.oilEngineMultiplier()
      if (k > 1.05) out.push(`The engine wears ${k.toFixed(1)}× as fast`)
      break
    }
    case 'transmission': {
      const k = m.transShiftScale()
      if (k > 1.05) out.push(`Shifts take ${k.toFixed(1)}× as long`)
      break
    }
    case 'headlights':
      if (c < P.headlightFlickerCond) out.push(`Flickers over bumps under ${pct(P.headlightFlickerCond)}`)
      break
    case 'armor':
      // Fatal speed scales with this panel's condition (fatalMphBare..fatalMphFull). Only worth
      // saying once the panel has left the sound band.
      if (P.fatalEnabled && c < BANDS[0].min) out.push(`${Math.round(fatalMph(c))} mph impact is fatal`)
      break
  }
  return out
}

// ── Pictogram geometry ──────────────────────────────────────────────────────────────────────────
// Forward = up, the driver's left on screen-left. Drawn to the 2002 Ranger's real plan dimensions at
// S = 56 units per metre, so the outline reads as a truck rather than a bus (owner, 2026-10-01):
//   body 1.77 m wide × 4.76 m long → 100 × 267 (aspect 2.7, same as the truck)
//   front overhang 0.80 m, wheelbase 2.83 m, rear overhang 1.14 m → axles at y 65 and 223
//   tire 0.74 m × 0.235 m → 41 × 14
// The liberty is the wheels: they sit OUTBOARD of the body line instead of under it, drawn wider than
// scale (20, not 14), with the brake caliper in the gap between tire and body. The gap keeps wheel and
// body visibly separate parts (owner, 2026-10-15), and every corner part has room to be pointed at.
const CX = 120                            // body centreline; mx() mirrors about it
const BODY_L = 70, BODY_R = 170           // body side lines
const FRONT_Y = 20, REAR_Y = 287          // bumper lines
const AXLE_Y = [65, 223]                  // front, rear
const TIRE_W = 20, TIRE_H = 41
const TIRE_X = 34                         // left tire's outer edge; its inner edge is 16 clear of the body line
const BRAKE_X = 59, BRAKE_W = 5           // left caliper, centred in the tire-to-body gap
const VIEWBOX = '14 8 212 290'            // trimmed to the drawing, alignment text included
const NEUTRAL = '#56616c'                 // non-damageable linework (cab, bed, hood)

/** Mirror an x coordinate to the right side. */
const mx = (x) => 2 * CX - x

/**
 * One damageable shape. `paint` says which attribute carries the condition colour; `hit` queues an
 * invisible, larger hover target (onto `hits`) for parts too thin to point at. The targets are drawn
 * UNDER every visible part, so a neighbour's target can never steal the hover from the part itself.
 */
function part (id, shape, paint = 'fill', hit = null, hits = null) {
  if (hit && hits) hits.push(`<rect class="ds-hit" data-track="${id}" data-paint="none" x="${hit[0]}" y="${hit[1]}" width="${hit[2]}" height="${hit[3]}"/>`)
  return shape.replace(/^<(\w+)/, `<$1 class="ds-part" data-track="${id}" data-paint="${paint}"`)
}

/** The zigzag coil spring, centred on (cx, cy). */
function springPath (cx, cy) {
  const w = 4, h = 24, n = 6
  let d = `M${cx},${cy - h / 2}`
  for (let i = 0; i < n; i++) {
    const y = cy - h / 2 + (i + 0.5) * (h / n)
    d += ` L${cx + (i % 2 ? -w : w)},${y}`
  }
  return d + ` L${cx},${cy + h / 2}`
}

function buildPictogram () {
  const s = [], hits = []
  const P = (id, shape, paint, hit) => part(id, shape, paint, hit, hits)
  // Neutral body: hood seam, windshield, cab roof, back glass, bed. Drawn first, under the parts.
  s.push(`<g class="ds-neutral" fill="none" stroke="${NEUTRAL}" stroke-width="1.5" stroke-linejoin="round">`
    + `<path d="M80,108 L160,108 L153,121 L87,121 Z"/>`                // windshield
    + `<rect x="84" y="121" width="72" height="42" rx="4"/>`           // cab roof
    + `<path d="M86,166 L154,166"/>`                                    // back glass
    + `<rect x="80" y="176" width="80" height="102" rx="3"/>`           // bed
    + `</g>`)

  // Armor: the four body edges, drawn as thick strokes.
  s.push(P('armorFront', `<path d="M${BODY_L},36 Q${BODY_L},${FRONT_Y} 86,${FRONT_Y} L154,${FRONT_Y} Q${BODY_R},${FRONT_Y} ${BODY_R},36"/>`, 'stroke'))
  s.push(P('armorRear',  `<path d="M${BODY_L},271 Q${BODY_L},${REAR_Y} 86,${REAR_Y} L154,${REAR_Y} Q${BODY_R},${REAR_Y} ${BODY_R},271"/>`, 'stroke'))
  s.push(P('armorLeft',  `<path d="M${BODY_L},42 L${BODY_L},265"/>`, 'stroke', [BODY_L - 6, 42, 12, 223]))
  s.push(P('armorRight', `<path d="M${BODY_R},42 L${BODY_R},265"/>`, 'stroke', [BODY_R - 6, 42, 12, 223]))

  // Front end. Headlights and the radiator grille share one row, set well back from the bumper
  // (≈ 8 units of clear air below its stroke) so the lamps read as lamps, not as bumper.
  s.push(P('headlightL', `<rect x="80" y="31" width="17" height="7" rx="2.5"/>`))
  s.push(P('headlightR', `<rect x="143" y="31" width="17" height="7" rx="2.5"/>`))
  s.push(P('radiator', `<rect x="102" y="30" width="36" height="9" rx="1.5"/>`))
  s.push(`<path class="ds-detail" d="M108,31.5 V37.5 M114,31.5 V37.5 M120,31.5 V37.5 M126,31.5 V37.5 M132,31.5 V37.5"/>`)
  // Air filter ahead of the engine: a cone filter in plan, narrow closed end forward, its neck
  // running back into the intake. Pleat lines in the dark detail colour, like the grille.
  s.push(P('airFilter', `<path d="M114,43 L126,43 L131,55 L124,55 L124,59 L116,59 L116,55 L109,55 Z"/>`))
  s.push(`<path class="ds-detail" d="M117,44.5 L115,53.5 M120,44.5 V53.5 M123,44.5 L125,53.5"/>`)
  // FEAT-202 (owner, 2026-11-13; squatter 2026-11-14): the engine is drawn FRONT-ON, the one part of the
  // plan that is not — a V6 (the Ranger's 4.0) seen as a wide, short block, 44 x 23 (was 38 x 31): shallow
  // banks lean out from the crank, the filter's neck running into the valley, head-gasket lines across
  // both banks and the crank pulley in the dark detail colour. The oil pan sits under the crankcase,
  // so engine and oil read as one assembly.
  s.push(P('engine', `<path d="M98,68 L109,62 L120,73 L131,62 L142,68 L136,76 L136,85 L104,85 L104,76 Z"/>`))
  s.push(`<path class="ds-detail" d="M103,72 L111,67.5 M137,72 L129,67.5"/>`)
  s.push(`<g class="ds-detail-dot"><circle cx="120" cy="80" r="3"/></g>`)
  s.push(P('oil', `<path d="M106,87 L134,87 L134,90 L129,95 L111,95 L106,90 Z"/>`))

  // Corners: tire (outline), wheel (rim), and the alignment readout as text under the wheel.
  for (let c = 0; c < 4; c++) {
    const right = c % 2 === 1
    const y = AXLE_Y[c < 2 ? 0 : 1]
    const tx = right ? mx(TIRE_X) - TIRE_W : TIRE_X
    s.push(P(`tire${CORNERS[c]}`, `<rect x="${tx}" y="${y - TIRE_H / 2}" width="${TIRE_W}" height="${TIRE_H}" rx="4.5"/>`, 'stroke'))
    s.push(P(`wheel${CORNERS[c]}`, `<rect x="${tx + (TIRE_W - 8) / 2}" y="${y - 10}" width="8" height="20" rx="2"/>`))
    // Anchored on the tire's INNER edge and growing outboard, so it never crosses the body line.
    const ty = y + TIRE_H / 2 + 9
    const ax = right ? tx : tx + TIRE_W
    s.push(P(`align${CORNERS[c]}`,
      `<text x="${ax}" y="${ty}" text-anchor="${right ? 'start' : 'end'}"></text>`, 'fill',
      [right ? ax : ax - 36, ty - 7, 36, 16]))
  }

  // Axles: brake caliper in the gap outboard of the body; coil spring and damper inboard of it.
  // Left and right share one track per axle.
  for (let a = 0; a < 2; a++) {
    const y = AXLE_Y[a]
    const sfx = a === 0 ? 'Front' : 'Rear'
    for (const right of [false, true]) {
      const X = (x) => (right ? mx(x) : x)
      s.push(P(`brake${sfx}`, `<rect x="${right ? mx(BRAKE_X + BRAKE_W) : BRAKE_X}" y="${y - 8}" width="${BRAKE_W}" height="16" rx="2"/>`))
      s.push(P(`spring${sfx}`, `<path d="${springPath(X(82), y)}"/>`, 'stroke', [X(82) - 6, y - 13, 12, 26]))
      // Damper: a cylinder body with a rod and an end cap, so it never reads as a spring.
      const bx = right ? mx(96) : 90
      s.push(P(`damper${sfx}`,
        `<path d="M${bx},${y - 12} h6 v14 h-6 Z M${bx + 3},${y + 2} V${y + 10} M${bx},${y + 11} h6"/>`,
        'stroke', [bx - 2, y - 13, 10, 26]))
    }
  }
  // Neutral linework first, then the hover targets, then the parts on top.
  return `<svg class="ds-svg" viewBox="${VIEWBOX}" xmlns="http://www.w3.org/2000/svg">${s[0]}${hits.join('')}${s.slice(1).join('')}</svg>`
}

/** The alignment readout under a wheel: nothing while aligned, else the bent camber and toe on two lines. */
function alignText (m, wheel, x) {
  const cam = m.camberOffsetDeg[wheel], toe = m.toeOffsetDeg[wheel]
  if (Math.abs(cam) < 0.05 && Math.abs(toe) < 0.05) return ''
  const sg = (v) => (v >= 0 ? '+' : '\u2212') + Math.abs(v).toFixed(1) + '\u00b0'
  return `cam ${sg(cam)}<tspan x="${x}" dy="7.5">toe ${sg(toe)}</tspan>`
}

/** The stepped legend: one segment per band, worst on the left, ticks at the band floors. */
function buildLegend () {
  const bands = BANDS.slice().reverse()
  const top = (i) => (i + 1 < bands.length ? bands[i + 1].min : 1)
  const seg = bands.map((b, i) => `<span style="flex:${top(i) - b.min};background:${b.color}"></span>`).join('')
  const ticks = bands.slice(1).map(b => `<span style="left:${b.min * 100}%">${Math.round(b.min * 100)}</span>`).join('')
  return `<span>0%</span><div class="ds-scale"><div class="ds-bar">${seg}</div><div class="ds-ticks">${ticks}</div></div><span>100%</span>`
}

/** The column icon: the same truck, reduced to body, wheels and powertrain. */
function buildIcon () {
  return `<svg viewBox="0 0 40 64" xmlns="http://www.w3.org/2000/svg">`
    + `<rect data-agg="armor" x="10" y="5" width="20" height="54" rx="5" fill="none" stroke-width="2.5"/>`
    + `<rect data-agg="power" x="15" y="10" width="10" height="12" rx="1.5"/>`
    + `<path d="M14,27 h12 M13,38 h14" stroke="${NEUTRAL}" stroke-width="1.5" fill="none"/>`
    + `<rect data-agg="c0" x="3"  y="12" width="5" height="12" rx="1.5"/>`
    + `<rect data-agg="c1" x="32" y="12" width="5" height="12" rx="1.5"/>`
    + `<rect data-agg="c2" x="3"  y="42" width="5" height="12" rx="1.5"/>`
    + `<rect data-agg="c3" x="32" y="42" width="5" height="12" rx="1.5"/>`
    + `</svg>`
}

const CSS = `
:root { --ds-sound: #5f7a6b; --ds-worn: #d9c04a; --ds-damaged: #e8893a; --ds-failing: #e5574a; }
body.roamer { --ds-sound: var(--r-olive); --ds-worn: var(--r-mustard); --ds-damaged: var(--r-orange); --ds-failing: var(--r-red); }
body.roamer #dmg-screen .ds-part:not([data-paint="stroke"]):not([data-paint="none"]) { stroke: var(--r-ink); stroke-width: 1.2; }   /* an ink outline, so mustard reads on paper */
body.roamer #dmg-screen .ds-bar { border: 1px solid var(--r-ink); height: 8px; border-radius: 0; gap: 0; }
/* The chip itself is the shared .hud-icon (index.html), square like every other (owner, 2026-10-21;
   it was 62 px tall for the truck); only the alert look is specific to it. */
#dmg-icon.on { border-color: var(--bad); }
#dmg-icon.pulse { animation: dmg-pulse 0.55s ease-in-out 3; }
@keyframes dmg-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(224,112,92,0); transform: scale(1); }
  50%      { box-shadow: 0 0 14px 3px rgba(224,112,92,0.75); transform: scale(1.08); } }

#dmg-screen { display: none; position: fixed; inset: 0; z-index: 95; background: rgba(6,8,10,0.45);
  align-items: center; justify-content: center; font-family: var(--font); color: var(--text); }
#dmg-screen.open { display: flex; }
#dmg-screen .ds-card { background: rgba(14,17,20,0.92); border: 1px solid var(--line); border-radius: 8px;
  padding: 12px 18px 12px; display: flex; flex-direction: column; align-items: center; }
#dmg-screen .ds-head { width: 100%; margin-bottom: 4px; }
#dmg-screen .ds-title { font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-dim); }
/* FEAT-342 (DEC-560): the damage screen is trouble, so the Roamer card wears the red band (paper, ink border, no corners). */
body.roamer #dmg-screen .ds-card { background: var(--r-paper); border: 2px solid var(--r-ink); border-radius: 0; padding-top: 0; }
body.roamer #dmg-screen .ds-head { align-self: stretch; width: auto; margin: 0 -18px 4px; padding: 12px 18px; background: var(--r-red); }
body.roamer #dmg-screen .ds-title { font-size: 14px; font-weight: 800; color: var(--r-white); }
body.roamer #dmg-screen .ds-row:hover, body.roamer #dmg-screen .ds-row.hot { background: color-mix(in srgb, var(--r-ink) 10%, transparent); }
#dmg-screen .card-foot { align-self: stretch; }
#dmg-screen .ds-svg { height: min(60vh, 460px); width: auto; display: block; margin: 4px 0; }
#dmg-screen .ds-part { cursor: help; transition: filter 0.15s; }
#dmg-screen .ds-part[data-paint="stroke"] { fill: none; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
#dmg-screen .ds-part[data-track^="tire"] { fill: #1b2026; stroke-width: 4; }
#dmg-screen .ds-part[data-track^="spring"] { stroke-width: 2.4; }
#dmg-screen .ds-part[data-track^="damper"] { stroke-width: 2.4; fill: none; }
#dmg-screen .ds-part[data-track^="align"] { font: 6.5px/1 var(--font); }   /* SVG user units — scaled with the drawing */
#dmg-screen .ds-part.flat { stroke-dasharray: 5 4; }
#dmg-screen .ds-part.hot { filter: brightness(1.45) drop-shadow(0 0 3px rgba(255,255,255,0.55)); }
#dmg-screen .ds-hit { fill: transparent; cursor: help; }
#dmg-screen .ds-detail { stroke: #0e1114; stroke-width: 1.4; pointer-events: none; }
#dmg-screen .ds-detail-dot { fill: #0e1114; pointer-events: none; }
#dmg-screen .ds-body { display: flex; align-items: stretch; gap: 18px; }
#dmg-screen .ds-side { width: 210px; display: flex; flex-direction: column; padding-top: 10px; }
#dmg-screen .ds-sub { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-faint);
  margin-bottom: 6px; }
#dmg-screen .ds-row { padding: 5px 7px; border-radius: 4px; border-left: 3px solid; cursor: help;
  margin-bottom: 3px; background: rgba(255,255,255,0.03); }
#dmg-screen .ds-row:hover, #dmg-screen .ds-row.hot { background: rgba(255,255,255,0.10); }
#dmg-screen .ds-row > * { pointer-events: none; }
#dmg-screen .dr-top { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-body); }
#dmg-screen .dr-pct { font-weight: bold; }
#dmg-screen .dr-sym { font-size: 12px; line-height: 1.35; color: var(--bad-text); margin-top: 2px; }
#dmg-screen .ds-legend { margin-top: auto; display: flex; align-items: flex-start; gap: 6px;
  font-size: 12px; line-height: 6px; color: var(--text-dim); }
#dmg-screen .ds-scale { flex: 1; }
#dmg-screen .ds-bar { display: flex; height: 6px; border-radius: 3px; overflow: hidden; gap: 1px; }
#dmg-screen .ds-ticks { position: relative; height: 12px; margin-top: 5px; color: var(--text-faint); }
#dmg-screen .ds-ticks span { position: absolute; transform: translateX(-50%); }
/* Pick mode: only what the job can pick stays live (.pickable); the side column becomes the picker. */
#dmg-screen.picking .ds-side > .ds-sub, #dmg-screen.picking .ds-list { display: none; }
#dmg-screen .ds-pick { display: none; flex-direction: column; gap: 4px; }
#dmg-screen.picking .ds-pick { display: flex; }
#dmg-screen.picking .ds-part:not(.pickable), #dmg-screen.picking .ds-hit:not(.pickable),
#dmg-screen.picking .ds-neutral, #dmg-screen.picking .ds-detail, #dmg-screen.picking .ds-detail-dot { opacity: 0.25; pointer-events: none; }
#dmg-screen.picking .pickable { cursor: pointer; }
#dmg-screen .ds-part.picked { filter: brightness(1.6) drop-shadow(0 0 4px rgba(255,255,255,0.8)); }
#dmg-screen .ds-pick .ds-sub { margin: 6px 0 0; }
#dmg-screen .ds-pbtn { display: block; width: 100%; text-align: left; font: 12px var(--font); color: var(--text-body);
  background: transparent; border: 1px solid var(--line-control); border-left: 3px solid; border-radius: 3px;
  padding: 4px 7px; cursor: pointer; transition: background 0.1s, border-color 0.1s; }
#dmg-screen .ds-pbtn:hover:not(:disabled) { background: rgba(255,255,255,0.09); border-color: var(--line-hover); }
#dmg-screen .ds-pbtn.on { background: rgba(255,255,255,0.12); border-color: var(--text-bright); }
#dmg-screen .ds-pbtn:disabled { opacity: 0.4; cursor: default; }
#dmg-screen .ds-pbtn.ok { border-left-width: 1px; }
#dmg-screen .ds-pbtn.ok { display: flex; align-items: center; gap: 6px; border-color: var(--accept); color: var(--accept-text); }
#dmg-screen .ds-pbtn img { width: 28px; height: 28px; object-fit: contain; }
#dmg-screen .ds-pbtn .dr-top > * { pointer-events: none; }
#dmg-screen .dp-line { display: block; color: var(--text-dim); margin-top: 2px; }
#dmg-screen .dp-flat { color: var(--bad-text); }
#dmg-screen .ds-scroll { max-height: 160px; padding: 4px; margin: -4px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; }
#dmg-screen .dp-about { font-size: 12px; line-height: 1.4; color: var(--text-body); margin-top: 6px; }
#dmg-screen .dp-hint { font-size: 12px; color: var(--text-faint); margin-top: 6px; }
.info-part { color: var(--accent-story); }   /* FEAT-213: also used by the shop's (i) text */
.info-item { color: var(--poi-text); }
/* FEAT-342 (DEC-573, owner 2026-12-02: "Style B"): the wide list on the RIGHT, the truck on the left with the colour legend UNDER it (.ds-fig),
   the part's detail (.ds-pane) directly under the list. One layout; the pane replaced the old hover card. */
#dmg-screen .ds-body { display: grid; grid-template-columns: 300px 360px; grid-template-areas: "fig side" "fig pane"; gap: 4px 18px; align-items: start; }
#dmg-screen .ds-pane { grid-area: pane; font: 12px/1.45 var(--font); color: var(--text); padding: 8px 10px 8px 12px;
  border: 1px solid var(--line); border-left: 6px solid var(--r-ink, var(--line)); min-height: 4.4em; box-sizing: border-box; }
#dmg-screen .ds-pane .dt-pct { font-size: 16px; font-weight: bold; margin-right: 8px; }
#dmg-screen .ds-pane .dt-name { font-weight: 700; }
#dmg-screen .ds-pane .dt-extra { color: var(--bad-text); }
#dmg-screen .ds-pane .dt-why { margin-top: 4px; color: var(--text-dim); }
#dmg-screen .ds-pane .dp-empty { color: var(--text-dim); }
#dmg-screen .ds-list { padding: 4px 0 2px; margin: -4px 0 0; flex: 1; display: flex; flex-direction: column; }   /* 4 px of air above: the focus ring is never clipped */
#dmg-screen .ds-row { margin-bottom: 0; background: none; border-bottom: 1px solid var(--r-rule, var(--line)); padding: 8px 10px;
  flex: 1 0 auto; display: flex; flex-direction: column; justify-content: center; }
#dmg-screen .ds-row:last-child { border-bottom-color: transparent; }
body.roamer #dmg-screen .ds-row:hover, body.roamer #dmg-screen .ds-row.hot { background: color-mix(in srgb, var(--r-ink) 10%, transparent); }
#dmg-screen .dr-top { font-size: 14px; }
/* The legend sits UNDER the truck, as wide as the drawing; a short list fills its column: the rows share the height. */
#dmg-screen .ds-fig { grid-area: fig; align-self: center; display: flex; flex-direction: column; justify-self: center; }
#dmg-screen .ds-fig .ds-legend { margin-top: 6px; }
#dmg-screen .ds-svg { height: calc(min(50vh, 380px) / var(--ui-zoom, 1)); }
#dmg-screen .ds-side { grid-area: side; width: auto; display: flex; flex-direction: column; }
/* Big UI (1.4x zoom, 514 css px of a 720 screen): the window keeps the on-screen width it has at normal size (718 px, so 513 css px here); the
   columns give way, the text grows. The description takes the whole width under both columns; the list is only as tall as the drawing and
   scrolls (contain: size = it asks the row for no height); .more fades its bottom edge while rows are hidden below. */
html[data-ui-scale=big] #dmg-screen .ds-card { width: calc(718px / var(--ui-zoom)); box-sizing: border-box; }
html[data-ui-scale=big] #dmg-screen .ds-body { grid-template-columns: minmax(0, 1fr) 230px; grid-template-areas: "fig side" "pane pane"; align-items: stretch; }
html[data-ui-scale=big] #dmg-screen .ds-side { contain: size; }
html[data-ui-scale=big] #dmg-screen.picking .ds-pick { flex: 1; min-height: 0; overflow-y: auto; }   /* the picker scrolls inside the drawing's height, with the same fade */
html[data-ui-scale=big] #dmg-screen .ds-fig { min-width: 190px; }   /* the legend's 30 / 50 / 80 ticks need the room */
html[data-ui-scale=big] #dmg-screen .ds-list { min-height: 0; overflow-y: auto; }
#dmg-screen .ds-list.more, #dmg-screen .ds-pick.more { mask-image: linear-gradient(to bottom, #000 calc(100% - 22px), transparent); }
html[data-ui-scale=big] #dmg-screen .ds-pane { min-height: 0; }
html[data-ui-scale=big] #dmg-screen .ds-svg { height: calc(27vh / var(--ui-zoom)); }
html[data-ui-scale=big] #dmg-screen .ds-row { padding: 3px 8px; }
html[data-ui-scale=big] #dmg-screen .dr-top { font-size: 12px; }
html[data-ui-scale=big] #dmg-screen .dr-sym { line-height: 1.2; margin-top: 0; }
html[data-ui-scale=big] #dmg-screen .ds-fig .ds-legend { margin-top: 4px; }
/* FEAT-336 prototype (?diagnav=N). 1 and 3: the list scrolls in a fixed height, so moving the cursor never resizes the card. */
#dmg-screen .ds-keys { font-size: 12px; color: var(--text-dim); align-self: center; margin-right: auto; }
#dmg-screen.nav1:not(.picking) .ds-side, #dmg-screen.nav3:not(.picking) .ds-side { height: calc(min(50vh, 380px) / var(--ui-zoom, 1) - 90px); }
#dmg-screen.nav1:not(.picking) .ds-list, #dmg-screen.nav3:not(.picking) .ds-list { flex: 1; min-height: 0; overflow-y: auto; display: block; }
#dmg-screen.nav1 .ds-row, #dmg-screen.nav3 .ds-row { padding: 4px 10px; scroll-margin: 6px 0 26px; }   /* the cursor never stops under the .more fade */
#dmg-screen.nav1:not(.picking) .ds-list, #dmg-screen.nav3:not(.picking) .ds-list { padding: 4px; margin: -4px; }   /* room for the cursor ring inside the scroller */
/* The cursor's part on the drawing wears the cursor ring too (the list leads, the drawing shows where). */
#dmg-screen.nav1 .ds-part.hot, #dmg-screen.nav3 .ds-part.hot { outline: 2px solid var(--accent-system); outline-offset: 2px; }
body.roamer #dmg-screen.nav1 .ds-part.hot, body.roamer #dmg-screen.nav3 .ds-part.hot { outline-color: var(--r-ink); }
#dmg-screen.nav1 .ds-swap, #dmg-screen.nav3 .ds-swap { order: -1; margin: 0 0 6px; }
#dmg-screen.nav1 .ds-pane, #dmg-screen.nav3 .ds-pane { min-height: 21em; }
#dmg-screen.picking .ds-tabs { display: none; }
#dmg-screen .ds-sep { font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-faint); padding: 6px 10px 2px; }
#dmg-screen .ds-tabs { display: flex; gap: 4px; margin-bottom: 6px; }
#dmg-screen .ds-tab { flex: 1; font: 12px var(--font); color: var(--text-body); background: transparent; border: 1px solid var(--line-control);
  border-bottom: 4px solid var(--ds-sound); border-radius: 0; padding: 4px 2px; cursor: pointer; }
#dmg-screen .ds-tab.on { font-weight: 800; color: var(--text-bright); background: rgba(255,255,255,0.12); }
body.roamer #dmg-screen .ds-tab.on { color: var(--r-ink); background: color-mix(in srgb, var(--r-ink) 12%, transparent); border-color: var(--r-ink); }
#dmg-screen.nav3:not(.picking) .ds-part.ds-off { opacity: 0.3; }
/* 2: Swap sits under the drawing (▾ from any part), the ring is drawn dashed round the truck. */
#dmg-screen.nav2 .ds-body { grid-template-areas: "fig side" "fig pane" "act pane"; }
#dmg-screen.nav2 .ds-body > .ds-swap { grid-area: act; justify-self: center; width: auto; margin-top: 4px; }
html[data-ui-scale=big] #dmg-screen.nav2 .ds-body { grid-template-areas: "fig side" "act side" "pane pane"; }
#dmg-screen .ds-ring { fill: none; stroke: var(--text-faint); stroke-width: 1; stroke-dasharray: 2 4; }
#dmg-screen .ds-ring-arrow { fill: var(--text-faint); }
#dmg-screen.picking .ds-ring, #dmg-screen.picking .ds-ring-arrow { opacity: 0.25; }
html[data-ui-scale=big] #dmg-screen.nav1:not(.picking) .ds-side, html[data-ui-scale=big] #dmg-screen.nav3:not(.picking) .ds-side { height: auto; }
html[data-ui-scale=big] #dmg-screen.nav1 .ds-pane, html[data-ui-scale=big] #dmg-screen.nav3 .ds-pane { min-height: 0; }
/* The swap picker, all three: at Big UI it takes the column's full height (the pane, short in pick mode, moves under the drawing),
   so its corners and actions show at once and nothing scrolls; the picked corner reads as picked. */
html[data-ui-scale=big] #dmg-screen:is(.nav1, .nav2, .nav3).picking .ds-body { grid-template-areas: "fig side" "pane side"; }
html[data-ui-scale=big] #dmg-screen:is(.nav1, .nav2, .nav3).picking .ds-side { contain: none; }
html[data-ui-scale=big] #dmg-screen:is(.nav1, .nav2, .nav3).picking .ds-pick { overflow: visible; mask-image: none; }
body.roamer #dmg-screen:is(.nav1, .nav2, .nav3) .ds-pbtn.on { font-weight: 800; border-color: var(--r-ink); background: color-mix(in srgb, var(--r-ink) 12%, transparent); }
`

export class DamageScreen {
  /**
   * @param {import('./damage.js').DamageModel} model
   * @param {object} vehicleState - read-only; `parked` gates the screen.
   * @param {() => boolean} [isSuppressed] - true while the dock must not show (the menu stage).
   */
  constructor (model, vehicleState, isSuppressed = () => false) {
    this.model = model
    this.vehicleState = vehicleState
    this.isSuppressed = isSuppressed
    // FEAT-165 (owner 2026-11-04: "we should be able to tell if a tire is standard or old"): main.js sets
    // this to the fitted part's name for a track; a tire's row and pane then say which tire is on.
    this.partName = null
    this.isOpen = false
    this.alerting = false
    this._acc = REFRESH_S
    this._hover = null
    this._prev = { ...model.condition }
    this._prevFlat = model.flat.slice()

    const style = document.createElement('style')
    style.textContent = CSS
    document.head.appendChild(style)

    // A row in the park zone: the icon.
    this.blocked = false
    this.dock = document.createElement('div')
    this.dock.id = 'dmg-dock'
    this.dock.className = 'hud-row'
    this.dock.dataset.name = 'Truck'   // FEAT-342: the Roamer hold-B list's row name
    this.dock.innerHTML = `<div id="dmg-icon" class="hud-icon" title="vehicle condition (V)">${buildIcon()}${keycap('V')}</div>`
    // FEAT-122: inside the park zone (index.html), the top of the right-hand icon column.
    const column = document.getElementById('park-zone') || document.getElementById('hud-icons') || document.body
    column.append(this.dock)
    this.iconEl = this.dock.querySelector('#dmg-icon')
    this.iconAgg = [...this.iconEl.querySelectorAll('[data-agg]')]
    // mousedown preventDefault keeps focus off the icon: Space is the parking brake, and a focused
    // element would swallow the tap.
    this.iconEl.addEventListener('mousedown', (e) => e.preventDefault())
    this.iconEl.addEventListener('click', () => this.request())

    // The screen.
    this.screen = document.createElement('div')
    this.screen.id = 'dmg-screen'
    this.screen.innerHTML =
      `<div class="ds-card">`
      + `<div class="ds-head"><span class="ds-title"></span></div>`
      + `<div class="ds-body"><div class="ds-fig">${buildPictogram()}<div class="ds-legend">${buildLegend()}</div></div>`
      + `<div class="ds-pane"></div>`
      + `<div class="ds-side"><div class="ds-sub">Worst parts</div><div class="ds-list"></div><div class="ds-pick"></div>`
      + `<button class="ds-pbtn ds-swap" data-act="swap">Swap two wheels</button>`   // FEAT-177: shown while onSwap is set
      + `</div></div>`
      + BACK_BUTTON
      + `</div>`
    document.body.appendChild(this.screen)
    this.parts = [...this.screen.querySelectorAll('[data-track]')]   // pictogram only: the list is still empty
    // FEAT-196 (owner, 2026-11-12): ←/→ on the pad walk each axle in the diagram's order, inside out —
    // damper, spring, body, brake, tire, wheel — instead of by distance, where a tire and its wheel share
    // a centre and the body side's centre is mid-truck. menu-nav.js asks the card through navStep.
    const at = (t, side = 0) => this.screen.querySelectorAll(`.ds-part[data-track="${t}"]`)[side]   // a shared axle part: left first
    this._navRows = ['Front', 'Rear'].map((ax) => {
      const c = ax[0], half = (s, side) => [`damper${ax}`, `spring${ax}`, `armor${s}`, `brake${ax}`].map(t => at(t, t.startsWith('armor') ? 0 : side))
      return [at(`wheel${c}L`), at(`tire${c}L`), ...half('Left', 0).reverse(), ...half('Right', 1), at(`tire${c}R`), at(`wheel${c}R`)]
    })
    this._navRow = this._navRows[0]
    this.screen.navStep = (el, dx, dy) => {
      if (dy) return null
      const rows = this._navRows.filter(r => r.includes(el))   // a body side is on both axles: stay on the last
      if (!rows.length) return null
      const row = this._navRow = rows.includes(this._navRow) ? this._navRow : rows[0]
      const live = row.filter(p => p === el || !this._job || p.classList.contains('pickable'))   // pick mode: only what it offers
      return live[live.indexOf(el) + dx] ?? null
    }
    this.listEl = this.screen.querySelector('.ds-list')
    this.listEl.addEventListener('scroll', () => this._cue())
    this.pickEl = this.screen.querySelector('.ds-pick')
    this.pickEl.addEventListener('scroll', () => this._cue())
    this.titleEl = this.screen.querySelector('.ds-title')
    this.paneEl = this.screen.querySelector('.ds-pane')
    this.paneEl.innerHTML = PANE_EMPTY
    this._listKey = ''
    this._job = null       // pick mode's job (pick()), else null
    this.onSwap = null     // FEAT-177: main.js's corner swap — the "Swap two wheels" button opens it
    this._target = null    // what it has picked: { corner }, { index } (an inventory entry) or { track }
    this.screen.querySelector('.card-back').addEventListener('mousedown', (e) => e.preventDefault())
    this.screen.querySelector('[data-act="close"]').addEventListener('click', () => this.close())
    this.screen.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault() })
    this.screen.addEventListener('click', (e) => {
      if (e.target === this.screen) this.close()
      else if (this._job) this._onPick(e)
      else if (e.target.closest('[data-act="swap"]')) this.onSwap?.()
      else if (e.target.closest('[data-act="dtab"]')) this._setTab(+e.target.closest('[data-act="dtab"]').dataset.i)   // FEAT-336 prototype 3
    })
    if (DIAGNAV) this._protoInit()

    // The detail pane follows the hovered part.
    this.screen.addEventListener('mousemove', (e) => {
      // closest(): a list row and an SVG part both carry data-track, so hovering either lights both.
      const id = e.target?.closest?.('[data-track]')?.dataset.track || null
      if (id !== this._hover) this._setHover(id)
    })
    this.screen.addEventListener('mouseleave', () => this._setHover(null))

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'v' && e.key !== 'V') return
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      this.request()
    })

    this._paintIcon()
  }

  /** V or an icon click: open while parked, close if open, otherwise pulse the PARK stencil. */
  request () {
    if (this.isSuppressed() || this.blocked) return
    if (this.isOpen) { this.close(); return }
    if (!this.vehicleState.parked) { hintPark(); return }
    this.open()
  }

  open () {
    this.isOpen = true
    this.titleEl.textContent = this._job?.title ?? 'Vehicle condition'
    if (DIAGNAV) this._protoOpen()
    this.screen.querySelector('.ds-swap').style.display = this.onSwap && !this._job && (DIAGNAV !== 3 || this._tab === 0) ? '' : 'none'
    this.alerting = false        // viewed — the icon goes back to being an optional tab
    this.iconEl.classList.remove('on')
    this.screen.classList.add('open')
    this._paintScreen()
    if (DIAGNAV) { this.listEl.scrollTop = 0; this.listEl.querySelector('.ds-row[data-primary]')?.scrollIntoView({ block: 'nearest' }); this._cue() }   // the start row in view (the wake never scrolls, BUG-255)
  }

  close () {
    if (!this.isOpen) return
    this.isOpen = false
    this.screen.classList.remove('open', 'picking')
    this._setHover(null)
    const job = this._job
    this._job = null
    this._target = null
    this._markPicked()
    job?.onClose?.()
  }

  /**
   * Open in pick mode. `job`:
   *   title                     the card's title
   *   corner(c) → bool          can corner c (0=FL..3=RR) be picked
   *   tracks                    instead of corners: the parts on offer [{ id, ok, line }] (a field repair)
   *   note(c) → string          optional: what is on that corner (its tire's name)
   *   loose                     optional: inventory tires [{ index, name, line, ok }] — `ok` = pickable
   *   about                     optional: one line under the list (the spare's own condition)
   *   target                    optional: picked at open ({ corner }, { index } or { track })
   *   actions(target)           the confirm buttons [{ label, icon?, run }]; the screen closes after run
   *   onClose()                 called however it closes (main.js goes back to the inventory)
   * Parked only, like V: otherwise it shows the park hint and returns false.
   */
  pick (job) {
    if (this.isOpen) this.close()
    if (this.isSuppressed() || this.blocked) return false
    if (!this.vehicleState.parked) { this._hintT = HINT_S; this._renderCard(); return false }
    this._job = job
    this._target = job.target ?? null
    for (const el of this.parts) {
      const t = TRACKS[el.dataset.track]
      el.classList.toggle('pickable', job.tracks ? job.tracks.some(r => r.id === el.dataset.track) : t.cls === 'tire' || t.cls === 'wheel')
    }
    this.screen.classList.add('picking')
    this.open()
    this._renderPick()
    return true
  }

  _onPick (e) {
    const b = e.target.closest('button[data-act]')
    if (b?.dataset.act === 'pick-do') {
      this._job.actions(this._target)[+b.dataset.i]?.run()
      this.close()
      return
    }
    const inv = e.target.closest('[data-inv]')
    const id = e.target.closest('[data-track]')?.dataset.track, t = TRACKS[id]
    if (inv) this._target = { index: +inv.dataset.inv }
    else if (this._job.tracks) {
      if (!this._job.tracks.find(r => r.id === id)?.ok) return
      this._target = { track: id }
    } else if ((t?.cls === 'tire' || t?.cls === 'wheel') && this._job.corner(t.wheel)) this._target = { corner: t.wheel }
    else return
    this._renderPick()
  }

  /** Pick mode's side column: the corners, the inventory's tires, and the confirm once one is picked. */
  _renderPick () {
    const m = this.model, j = this._job, T = this._target
    const row = (attrs, ok, on, band, name, flat, line) =>
      `<button class="ds-pbtn${on ? ' on' : ''}" ${attrs}${ok ? '' : ' disabled'} style="border-left-color:${band}">`
      + `<span class="dr-top"><span>${name}</span>${flat ? '<span class="dp-flat">flat</span>' : ''}</span>`
      + `<span class="dp-line">${line}</span></button>`
    let h = `<div class="ds-sub">On the truck</div>`
    if (j.tracks) h += j.tracks.map(r => row(`data-track="${r.id}"`, r.ok, T?.track === r.id, bandColor(shownCond(m, r.id)),
      TRACKS[r.id].label, false, r.line)).join('')
    else for (let c = 0; c < 4; c++) {
      const C = CORNERS[c]
      h += row(`data-track="tire${C}"`, j.corner(c), T?.corner === c, bandColor(shownCond(m, `tire${C}`)),
        CORNER_NAME[c], m.flat[c], `${j.note?.(c) ?? 'Tire'} ${pct(m.get(`tire${C}`))} · wheel ${pct(m.get(`wheel${C}`))}`)
    }
    if (j.loose?.length) {
      h += `<div class="ds-sub">In your inventory</div><div class="ds-scroll">`
        + j.loose.map(r => row(`data-inv="${r.index}"`, r.ok, T?.index === r.index, NEUTRAL, r.name, r.flat, r.line)).join('')
        + `</div>`
    }
    if (j.about && !DIAGNAV) h += `<div class="dp-about">${j.about}</div>`   // FEAT-336 prototypes: it reads in the pane instead (_setHover)
    const what = T == null ? null : T.track ? TRACKS[T.track].label : T.corner != null ? CORNER_NAME[T.corner]
      : j.loose.find(r => r.index === T.index)?.name
    h += what
      ? `<div class="ds-sub">${what}</div>` + j.actions(T).map((a, i) => `<button class="ds-pbtn ok" data-act="pick-do" data-primary data-i="${i}">`
        + (a.icon ? `<img src="assets/items/${a.icon}.png" alt="">` : '') + `${a.label}</button>`).join('')
      : `<div class="dp-hint">Pick a ${j.tracks ? 'part' : 'tire'}.</div>`
    this.pickEl.innerHTML = h
    this._markPicked()
    this._cue()
  }

  /** Light the picked part, or the picked corner's tire and wheel, on the pictogram. */
  _markPicked () {
    const c = this._target?.corner, id = this._target?.track
    for (const el of this.parts) {
      const t = TRACKS[el.dataset.track]
      el.classList.toggle('picked', el.dataset.track === id || (c != null && t.wheel === c && (t.cls === 'tire' || t.cls === 'wheel')))
    }
  }

  /** The truck was made whole under the alert (a free-roam reseat): there is nothing left to see. */
  clearAlert () {
    this.alerting = false
    this.iconEl.classList.remove('on')
    // BUG-184: …and the drop detector's baseline is this truck: against the last one's, a new run's jalopy roll read as a hit
    this._prev = { ...this.model.condition }
    this._prevFlat = this.model.flat.slice()
  }

  /** A damage event: flash the icon and hold the alert until the screen is opened. */
  alert () {
    if (this.isOpen) return       // already looking at it
    this.alerting = true
    this.iconEl.classList.add('on')
    // Restart the pulse even if one is mid-flight: drop the class, force a reflow, re-add.
    this.iconEl.classList.remove('pulse')
    void this.iconEl.offsetWidth
    this.iconEl.classList.add('pulse')
  }

  /** @param {number} dt - real seconds since the last frame. */
  update (dt) {
    const hidden = this.isSuppressed()
    this.dock.style.display = hidden ? 'none' : 'flex'
    if (hidden || this.blocked) this.close()
    if (hidden) return
    this.iconEl.classList.toggle('ready', !this.blocked && !!this.vehicleState.parked)
    this._acc += dt
    if (this._acc < REFRESH_S) return
    this._acc = 0

    // Damage-event detection. Skipped while damage is disabled: toggling it snaps every track to
    // the nominal condition, which is a debug action, not a hit.
    const m = this.model
    let hit = false
    for (const id in m.condition) {
      if (!shown(m, id)) continue
      const c = m.condition[id]
      if (DAMAGE_PARAMS.enabled && (this._prev[id] ?? c) - c > DROP_ALERT) hit = true
      this._prev[id] = c
    }
    for (let i = 0; i < 4; i++) {
      if (m.flat[i] && !this._prevFlat[i]) hit = true
      this._prevFlat[i] = m.flat[i]
    }
    if (hit) this.alert()

    if (this.isOpen && !this.vehicleState.parked) this.close()   // driving away
    this._paintIcon()
    if (this.isOpen) { this._paintScreen(); if (this._hover) this._fillPane(this._hover) }
  }

  // ── rendering ────────────────────────────────────────────────────────────────────────────────

  _paintIcon () {
    const m = this.model
    const min = (...ids) => Math.min(...ids.map(id => m.get(id)))
    for (const el of this.iconAgg) {
      const a = el.dataset.agg
      let c
      if (a === 'armor') c = min('armorFront', 'armorLeft', 'armorRight', 'armorRear')
      else if (a === 'power') c = min('engine', 'oil', 'radiator', 'airFilter')
      else {
        const k = +a[1]
        c = m.flat[k] ? 0 : min(`tire${CORNERS[k]}`, `wheel${CORNERS[k]}`)
      }
      const col = bandColor(c)
      if (a === 'armor') el.style.stroke = col
      else el.style.fill = col
    }
  }

  _paintScreen () {
    const m = this.model
    for (const el of this.parts) {
      const paint = el.dataset.paint
      if (paint === 'none') continue
      const id = el.dataset.track
      const col = bandColor(shownCond(m, id))
      if (paint === 'stroke') el.style.stroke = col
      else el.style.fill = col
      const t = TRACKS[id]
      if (t.cls === 'tire') el.classList.toggle('flat', !!m.flat[t.wheel])
      else if (t.cls === 'alignment') el.innerHTML = alignText(m, t.wheel, el.getAttribute('x'))
    }
    this._renderList()
    this._cue()
  }

  /** Big UI scrolls the list: .more fades its bottom edge while rows are hidden below (a scroll cue, no new colour). */
  _cue () {
    for (const l of [this.listEl, this.pickEl]) l.classList.toggle('more', l.scrollHeight - l.scrollTop - l.clientHeight > 2)
  }

  /** The five worst parts, a flat tire counting as zero. Rebuilt only when what it shows changes. */
  _renderList () {
    const m = this.model
    const ids = DIAGNAV === 1 ? this._protoAll() : DIAGNAV === 3 ? this._protoTab() : worstParts(m, LIST_ROWS).map(r => r.id)
    const rows = ids.map(id => ({ id, c: m.get(id), color: bandColor(shownCond(m, id)), label: this._label(id), sym: symptoms(m, id) }))
    const key = rows.map(r => `${r.id}:${r.label}:${Math.round(r.c * 100)}:${r.sym.join('|')}`).join(',') + (DIAGNAV ? ':' + this._start + this._tab : '')
    if (DIAGNAV === 3) this._protoChips()
    if (key === this._listKey) return
    this._listKey = key
    const sound = DIAGNAV === 1 ? rows.findIndex(r => shownCond(m, r.id) >= BANDS[0].min) : -1   // prototype 1: where the sound parts start
    this.listEl.innerHTML = rows.map(({ id, label, c, color: col, sym }, i) => {
      return (i === sound ? `<div class="ds-sep">Sound</div>` : '')
        + `<div class="ds-row${id === this._hover ? ' hot' : ''}" data-track="${id}"${DIAGNAV !== 2 && id === this._start ? ' data-primary' : ''} style="border-left-color:${col}">`
        + `<div class="dr-top"><span>${label}</span><span class="dr-pct" style="color:${col}">${Math.round(c * 100)}%</span></div>`
        + sym.map(l => `<div class="dr-sym">${l}</div>`).join('')
        + `</div>`
    }).join('')
  }

  // ── FEAT-336 prototype (?diagnav=N): the three models' plumbing. Deleted with the switch. ───────────────────────────

  /** Worst first by the shown percentage, ties (a healthy truck) in the fixed ORDER, so the order never shuffles. */
  _protoSorted () {
    const m = this.model, o = (id) => ORDER.indexOf(id), p = (id) => Math.round(shownCond(m, id) * 100)   // by the % it SHOWS: two '100%' tires never swap on a 0.001
    return ORDER.filter(id => shown(m, id)).sort((a, b) => p(a) - p(b) || o(a) - o(b))
  }

  /** 1: the damaged parts worst first, then every sound part in the fixed order. */
  _protoAll () {
    const m = this.model, bad = this._protoSorted().filter(id => shownCond(m, id) < BANDS[0].min)
    return [...bad, ...ORDER.filter(id => shown(m, id) && !bad.includes(id))]
  }

  /** 3: the open tab's parts, fixed order. */
  _protoTab () { const [, a, b] = SYSTEMS[this._tab]; return ORDER.slice(a, b).filter(id => shown(this.model, id)) }

  /** 3: each tab's bottom edge takes its worst part's band. */
  _protoChips () {
    const m = this.model
    this._tabs.forEach((t, i) => {
      const ids = ORDER.slice(SYSTEMS[i][1], SYSTEMS[i][2]).filter(id => shown(m, id))
      t.style.borderBottomColor = bandColor(Math.min(...ids.map(id => shownCond(m, id))))
    })
  }

  _protoInit () {
    this.screen.classList.add('nav' + DIAGNAV)
    this._tab = 0
    this._start = null
    // A highlight left on a drawing shape survived a close (an SVG shape has no offsetParent, so menu-nav's sync never dropped
    // it) and the screen reopened wherever it was left. Here every shape reads "hidden" while the screen is shut, so each
    // open starts on its data-primary: the worst part. (Main has the same stale start; the real fix is menu-nav's sync.)
    for (const el of this.parts) Object.defineProperty(el, 'offsetParent', { get: () => (this.isOpen ? this.screen : null) })
    this.screen.querySelector('.card-foot').insertAdjacentHTML('afterbegin', `<span class="ds-keys">${NAV_HINT[DIAGNAV]}</span>`)
    const swap = this.screen.querySelector('.ds-swap')
    if (DIAGNAV === 1) this.screen.querySelector('.ds-side > .ds-sub').textContent = 'All parts, worst first'
    if (DIAGNAV === 2) {
      this.screen.querySelector('.ds-body').append(swap)
      this.screen.querySelector('.ds-neutral').insertAdjacentHTML('beforebegin', `<rect class="ds-ring" x="22" y="11" width="196" height="284" rx="26"/>`
        + `<path class="ds-ring-arrow" d="M116,8 L124,11 L116,14 Z M124,292 L116,295 L124,298 Z M19,157 L22,149 L25,157 Z M215,149 L218,157 L221,149 Z"/>`)
    }
    if (DIAGNAV === 3) {
      const sub = this.screen.querySelector('.ds-side > .ds-sub')
      sub.outerHTML = `<div class="ds-tabs">${SYSTEMS.map(([n], i) => `<button class="ds-tab" data-act="dtab" data-i="${i}">${n}</button>`).join('')}</div>`
      this._tabs = [...this.screen.querySelectorAll('.ds-tab')]
    }
    this.screen.navStep = (el, dx, dy) => this._protoStep(el, dx, dy)
  }

  /** Each open: the cursor's start is the worst part (data-primary; menu-nav's wake lands on it), and 3 opens that part's tab. */
  _protoOpen () {
    this._start = this._protoSorted()[0]
    for (const el of this.screen.querySelectorAll('.ds-part[data-primary]')) el.removeAttribute('data-primary')
    if (DIAGNAV === 2) (this._ringStops().find(s => s.dataset.track === this._start) ?? this._ringStops()[0]).setAttribute('data-primary', '')
    if (DIAGNAV === 3) this._setTab(SYSTEMS.findIndex(([, a, b]) => ORDER.indexOf(this._start) >= a && ORDER.indexOf(this._start) < b), false)
    this._listKey = ''
    this.screen.querySelector('.ds-keys').textContent = this._job ? '▴ ▾ choose · A picks' : NAV_HINT[DIAGNAV]
    if (this._job) this._setHover(null)   // the job's own line (the spare's condition) fills the pane until a corner is pointed at
  }

  /** 3: show tab t (mouse click or ◂▸); the drawing dims every part outside it. */
  _setTab (t, render = true) {
    this._tab = t
    this._tabs.forEach((b, i) => b.classList.toggle('on', i === t))
    const [, a, b] = SYSTEMS[t], ids = ORDER.slice(a, b)
    for (const el of this.parts) el.classList.toggle('ds-off', !ids.includes(el.dataset.track))
    this.screen.querySelector('.ds-swap').style.display = this.onSwap && !this._job && t === 0 ? '' : 'none'
    if (render) { this._listKey = ''; this._renderList(); this.listEl.scrollTop = 0; this._cue() }
  }

  /** 2: the ring's shapes, live (an alignment readout is a stop only while it shows a bend). */
  _ringStops () {
    return RING.map(s => { const [id, side] = s.split('.'); return shown(this.model, id) && this.screen.querySelectorAll(`.ds-part[data-track="${id}"]`)[side ? 1 : 0] })
      .filter(el => el && (TRACKS[el.dataset.track].cls !== 'alignment' || el.textContent !== ''))
  }

  /** menu-nav's hook: the next item for a D-pad step. Always an item (the ends hold), never null, so nearest() never runs. */
  _protoStep (el, dx, dy) {
    const clamp = (list, i) => list[Math.max(0, Math.min(list.length - 1, i))]
    if (this._job) { const b = [...this.pickEl.querySelectorAll('button:not(:disabled)')]; return dx || !b.includes(el) ? el : clamp(b, b.indexOf(el) + dy) }
    const swap = this.screen.querySelector('.ds-swap'), hasSwap = swap.style.display !== 'none'
    const id = el.dataset?.track
    if (DIAGNAV === 2) {
      const stops = this._ringStops(), i = stops.findIndex(s => s.dataset.track === id)
      if (el === swap) return dy < 0 ? (this._ringAt?.isConnected ? this._ringAt : stops[0]) : el
      if (i < 0) return stops[0]
      if (dy > 0) { this._ringAt = stops[i]; return hasSwap ? swap : stops[i] }
      return dy ? stops[i] : stops[(i + dx + stops.length) % stops.length]
    }
    if (DIAGNAV === 3 && dx) {
      const t = Math.max(0, Math.min(SYSTEMS.length - 1, this._tab + dx))
      if (t === this._tab) return el
      this._setTab(t)
      return this.listEl.querySelector('.ds-row')
    }
    const stops = [...(hasSwap ? [swap] : []), ...this.listEl.querySelectorAll('.ds-row')]
    if (dx) return el
    const i = stops.indexOf(el) >= 0 ? stops.indexOf(el) : stops.findIndex(s => id && s.dataset.track === id)
    return i < 0 ? stops.find(s => s.hasAttribute('data-primary')) ?? stops[0] : clamp(stops, i + dy)
  }

  /** A track's label; a tire's says which tire is on ("Tire FL · Old tire"). */
  _label (id) {
    const name = TRACKS[id].cls === 'tire' && this.partName?.(id)
    return name ? `${TRACKS[id].label} · ${name}` : TRACKS[id].label
  }

  _setHover (id) {
    const all = () => [...this.parts, ...this.listEl.children]
    if (this._hover) for (const el of all()) if (el.dataset.track === this._hover) el.classList.remove('hot')
    this._hover = id
    if (!id) { this.paneEl.innerHTML = DIAGNAV && this._job?.about ? `<div class="dp-about">${this._job.about}</div>` : PANE_EMPTY; return }
    for (const el of all()) if (el.dataset.track === id) el.classList.add('hot')
    this._fillPane(id)
  }

  _fillPane (id) {
    const m = this.model
    const t = TRACKS[id]
    const c = m.get(id)
    if (this._job && !this._job.tracks && (t.cls === 'tire' || t.cls === 'wheel')) {
      // Pick mode: the corner as a whole — what you are choosing between.
      const C = CORNERS[t.wheel], tc = shownCond(m, `tire${C}`)
      this.paneEl.innerHTML = `<div class="dt-name">${CORNER_NAME[t.wheel]}</div>`
        + `<div>${this._job.note?.(t.wheel) ?? 'Tire'} <b style="color:${bandColor(tc)}">${pct(m.get(`tire${C}`))}</b>`
        + `${m.flat[t.wheel] ? ' <span class="dt-extra">flat</span>' : ''}</div>`
        + `<div>Wheel <b style="color:${bandColor(m.get(`wheel${C}`))}">${pct(m.get(`wheel${C}`))}</b></div>`
      return
    }
    this.paneEl.innerHTML =
      `<div class="dt-name">${this._label(id)}</div>`
      + `<div class="dt-pct" style="color:${bandColor(shownCond(m, id))}">${Math.round(c * 100)}%</div>`
      + symptoms(m, id).map(l => `<div class="dt-extra">${l}</div>`).join('')
      + `<div class="dt-why">${infoHtml(CLASS_INFO[t.cls], DAMAGE_PARAMS) || CONSEQUENCE[t.cls] || ''}</div>`
  }
}
