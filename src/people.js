// src/people.js — DEC-836: who stands at a POI, and where. World dressing: a pure function of the placed POI and the names
// the offer board rolled for it, both from the seed; nothing here is saved, and nothing in the game waits on a figure.
// Pure (no THREE): main.js draws `q.people`, and their boxes join the model's own on `q.collision` (poi.js), so the wheels,
// the chassis and the landing scan meet a person as they meet a wall. A person therefore never stands where the truck is
// put or driven: not in a park box, a pump lane, a drop zone, a lot or a driveway. test/story-start-clear.mjs holds that.

import { AT_POI, ONE_ON_DUTY, STAND_AT, UNDERFOOT, PEOPLE } from '../data/people.js'
import { PROP_MODELS } from '../data/prop-models.js'
import { personLabel } from './offer-board.js'
import { withStanding, satReach, POI_PARAMS } from './poi.js'
import { padSd, driveAt } from './road-carve.js'
import { figureFor } from './portraits.js'

const REACH = 0.35      // m — a figure's plan reach (its 0.55 x 0.40 box's half diagonal, 0.34)
const TRUCK_GAP = 0.6   // m — and this much more to any ground the truck uses
const GAP = 0.15        // m — to the model's solids and the yard's pieces
const APART = 0.9       // m — between two people
const STEP = 0.25       // m — the search grid
const CHASE_M = 6.5     // m — the chase camera behind the parked truck

/** The people at POI `q`: those of data/people.js AT_POI, then the offer board's (`people` = offerBoard.people(q.id)) where it
 *  posts work. [{ name, sex, pose }]: name and sex are the card's own, so the face is the card's (src/portraits.js). */
export function whoAt (q, people) {
  return [...(AT_POI[q.type] ?? []).map(p => ({ sex: null, pose: 'stand', ...p })),
    ...(!q.jobs ? [] : ONE_ON_DUTY.includes(q.type) ? people.slice(0, 1) : people).map(person => ({ name: personLabel(person), sex: person.sex, pose: 'stand' }))]
}

/** The model key of person `p` (a whoAt row) in `pose`. */
export const figureKey = (p, pose = p.pose) => figureFor(p.name, p.sex, pose)

/**
 * Stand `who` at POI `q`: sets q.people = [{ ...who, key, x, y, z, yaw }] in the MODEL's frame, on the pad's flat ground or a step of the model's, and
 * adds their boxes to q.collision. Someone with no free spot is left out. Call once, after PoiSystem.build has settled the
 * pad's parking spot, driveway and yard.
 */
export function standPeople (q, who) {
  q.people = []
  if (!who.length) return
  const yaw = q.modelYaw ?? q.yaw, cs = Math.cos(yaw), sn = Math.sin(yaw)
  const ox = (q.modelX ?? q.x) - q.x, oz = (q.modelZ ?? q.z) - q.z
  const local = (dx, dz) => [cs * (dx - ox) - sn * (dz - oz), sn * (dx - ox) + cs * (dz - oz)]   // pad-relative world → model
  const c = q.collision, cube = POI_PARAMS.poiCubeSize
  const solids = (c?.boxes ?? [{ c: [0, 0, 0], s: c?.size ?? [cube, cube, cube] }]).map(b => ({ x: b.c[0], z: b.c[2], hx: b.s[0] / 2, hz: b.s[2] / 2, tall: b.s[1] > 1.2 }))
  const inBox = (b, x, z, r) => {
    const s = Math.sin(b.dyaw ?? 0), k = Math.cos(b.dyaw ?? 0), dx = x - b.x, dz = z - b.z
    return Math.abs(k * dx - s * dz) < (b.halfX ?? b.hx) + r && Math.abs(s * dx + k * dz) < (b.halfZ ?? b.hz) + r
  }
  const spec = PROP_MODELS[q.modelKey], truckGround = [q.park, q.drop, spec?.lot, ...(q.pumpZones ?? [])].filter(Boolean)
  const yard = (q.satellites ?? []).map(s => [...local(s.x - q.x, s.z - q.z), satReach(s.key)])
  // The parked truck: the middle of its spot, nose in at a stall or a lift, else along the road (from the right-hand lane
  // the pad is on its right).
  const p = q.park ?? q.drop ?? { x: 0, z: -3, halfX: 1, halfZ: 0 }, a = p.dyaw ?? 0
  const nose = p.halfZ > p.halfX || (!p.strip && spec?.lot) ? [Math.sin(a), Math.cos(a)] : [Math.cos(a), -Math.sin(a)]
  const [nx, nz] = local(ox + q.nx, oz + q.nz)   // away from the road, model frame
  const right = p.strip && nose[0] * nz - nose[1] * nx < 0 ? -1 : 1, fx = nose[0] * right, fz = nose[1] * right
  const at = STAND_AT[q.modelKey]
  /** Lower is better: near its own spot, or in view of the chase camera whichever way the truck is parked (degrees off its axis). */
  const cost = (x, z) => {
    if (at) return Math.hypot(x - at[0], z - at[1])
    const dx = x - p.x, dz = z - p.z, along = dx * fx + dz * fz, off = Math.abs(dx * fz - dz * fx)
    return Math.atan2(off, CHASE_M + along) + 0.6 * Math.atan2(off, CHASE_M - along)
  }
  /** No wall (nor Larry's van) between the person and the truck, or the camera behind it. */
  const seen = (x, z) => [0, CHASE_M].every(back => {
    const ex = p.x - fx * back, ez = p.z - fz * back
    for (let t = 0.05; t < 1; t += 0.05) if (solids.some(b => b.tall && inBox(b, ex + (x - ex) * t, ez + (z - ez) * t, 0))) return false
    return true
  })
  /** The height underfoot at (x, z): 0 the pad, a deck's own, null at an edge or on something nobody stands on. */
  const footing = (x, z) => {
    for (const [x0, x1, z0, z1, y] of UNDERFOOT[q.modelKey] ?? []) {
      if (x < x0 - REACH || x > x1 + REACH || z < z0 - REACH || z > z1 + REACH) continue
      return y !== undefined && x > x0 + 0.3 && x < x1 - 0.3 && z > z0 + 0.25 && z < z1 - 0.25 ? y : null
    }
    return 0
  }
  const spots = []
  for (let u = -q.halfLen; u <= q.halfLen; u += STEP) for (let v = -q.halfWid; v <= q.halfWid; v += STEP) {
    const dx = q.tx * u + q.nx * v, dz = q.tz * u + q.nz * v, [x, z] = local(dx, dz)
    if (padSd(q, dx, dz) > -REACH || (driveAt(q, dx, dz)?.sd ?? Infinity) < REACH + TRUCK_GAP) continue
    // A mouth that ends at the pad points up it: whoever drives in stops there.
    if (p.strip && !q.drive?.parts.some(m => m.run) && q.drive?.parts.some(m => Math.abs(u - m.u - m.shear) < m.hw + REACH)) continue
    // On a step no truck climbs, the lot round it is not the truck's; a lane beside it still is, to its own edge.
    const y = footing(x, z), step = y > 0
    if (truckGround.some(b => !(step && b === spec?.lot) && inBox(b, x, z, step ? REACH : REACH + TRUCK_GAP)) || solids.some(b => inBox(b, x, z, REACH + GAP))) continue
    if (yard.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + REACH + GAP) || (at?.[2] === undefined && !seen(x, z))) continue
    if (y !== null) spots.push({ x, y, z, k: cost(x, z) })
  }
  spots.sort((a, b) => a.k - b.k)
  for (const w of who) {
    const s = spots.find(s => q.people.every(o => Math.hypot(o.x - s.x, o.z - s.z) >= APART))
    if (!s) break
    // Facing the cab, a little toward the camera behind it; in the service bay, that screen's fixed camera.
    const [ex, , ez] = q.camera?.eye ?? [p.x - fx * 2, 0, p.z - fz * 2], tx = ex - s.x, tz = ez - s.z
    q.people.push({ ...w, key: figureKey(w), x: s.x, y: s.y, z: s.z, yaw: at?.[2] ?? Math.atan2(-tx, -tz) })
  }
  q.collision = withStanding(q.collision, q.people, PEOPLE)
}
