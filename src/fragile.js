/**
 * FEAT-97 fragile cargo — the load's HEALTH, from the shocks it feels through its strap.
 *
 * Pure: no engine, no Three.js. main.js feeds it one number per fixed step — the acceleration the
 * load actually feels, in g: its own change in velocity across the step ÷ the step (feltG). At rest
 * that is 0 whatever the truck's attitude, so only real motion counts. Mass
 * does not enter: a piano and a vase feel the same g over the same bump and differ only in what
 * they can take (`shockFloorG` / `onePctG` / `breakG` on their data/offers.js tier).
 *
 * EVENTS, priced on their PEAK — the bump-stop / rim-strike shape in damage.js: a run of steps above
 * the floor is held at its peak and banked once the signal falls back to the floor or below half its
 * peak (damage.js eventDecayFrac). One bank costs
 *
 *     ((peak − floor) / (break − floor))^p     of health, clamped to [0, 1]
 *
 * — superlinear with a floor at zero (design-amendments-2026-08-17 §4): chatter below the floor is
 * free, one hit at `breakG` destroys the load outright. Health only goes down. The exponent p is set
 * per row so ONE hit at `onePctG` costs exactly 1 % (owner, 2026-10-24: the 1 % line stayed where the
 * old p = 2 curve put it while the break moved up). A row without `onePctG` gets that p = 2 point,
 * a tenth of the way from floor to break.
 * ponytail: translation only — a yaw jolt that spins the load without moving it is not counted; add
 * the joint torque term if a real case shows the gap.
 */

export const G = 9.81
const EVENT_DECAY_FRAC = 0.5   // same release rule as damage.js eventDecayFrac

/**
 * Felt acceleration in g: the load's own Δv across one fixed step [m/s] over the step [s].
 *
 * BUG-166 (owner 2026-11-14, "yes, a crash breaks it"; DEC-168): NOT the weld's joint force. Box3D
 * reports that from the LAST substep, which carries our tire and strut forces (spread over the step)
 * but none of a chassis contact (solved in the first substep or two): a 53 g body strike read 0.47 g.
 * The step-averaged Δv / dt is the same quantity, equal to the joint force to the hundredth in
 * driving (washboard 0.78 g, a 0.15 m ledge 3.39 g), and it sees strikes. Gravity is in Δv and in the
 * weld's force alike, so free fall reads 1 g in both and rest reads 0.
 */
export function feltG (v0, v1, dt) {
  return Math.hypot(v1.x - v0.x, v1.y - v0.y, v1.z - v0.z) / dt / G
}

/** Where one hit costs 1 % of health, in g. */
export const onePctG = (row) => row.onePctG ?? row.shockFloorG + 0.1 * (row.breakG - row.shockFloorG)

/** Where one hit costs 10 % of health, in g (the inverse of shockCost's curve; FEAT-237's gray tick). */
export const tenPctG = (row) => {
  const floor = row.shockFloorG, span = row.breakG - floor
  return floor + span * 0.1 ** (Math.log((onePctG(row) - floor) / span) / Math.log(0.01))
}

/** FEAT-237: the felt-g meter is logarithmic from JG_G0 g (the bottom) to `top` g: height 0..1 for a felt g. With
 *  JG_G0 = 0.8 and top = 1.2 x break, the 10 % tick lands at 49-53 % of the height on all three tiers. */
export const JG_G0 = 0.8
export const meterPos = (g, top) => g <= JG_G0 ? 0 : Math.min(1, Math.log(g / JG_G0) / Math.log(top / JG_G0))

/** Health cost of one event that peaked at `peakG`, on a row's { shockFloorG, onePctG?, breakG }. */
export function shockCost (peakG, row) {
  const floor = row.shockFloorG, span = row.breakG - floor
  if (!(peakG > floor)) return 0
  const p = Math.log(0.01) / Math.log((onePctG(row) - floor) / span)
  return Math.min(1, ((peakG - floor) / span) ** p)
}

/**
 * FEAT-116: a tier row under cargo protection. `prot` is the items' `protect` fields ({ thr, red }, data/items.js).
 * Every effect is proportional (owner, 2026-10-14): `thr` multiplies the row's shock floor,
 * 1 % line and break (a big hit still breaks it, scaled up); `red` takes that share off each hit's health cost. Several items
 * stack: thresholds multiply, the kept shares (1 − red) multiply. Returns { row, red } for makeFragile.
 */
export function protectRow (row, prot) {
  let thr = 1, keep = 1
  for (const p of prot) {
    thr *= p.thr ?? 1
    keep *= 1 - (p.red ?? 0)
  }
  const out = { ...row, shockFloorG: row.shockFloorG * thr, breakG: row.breakG * thr }
  if (row.onePctG != null) out.onePctG = row.onePctG * thr
  return { row: out, red: 1 - keep }
}

/**
 * FEAT-116 (DEC-514): the mission card's warning — the pads held but not applied that would help this load, in the owner's words.
 * `held` / `applied` are item ids, `items` data/items.js. Null when there is nothing to suggest.
 */
export function padWarning (held, applied, items) {
  const names = [...new Set(held)].filter(id => items[id]?.protect && !applied.includes(id)).map(id => items[id].name)
  return names.length ? `consider using your ${names.join(' and ')} for this fragile cargo` : null
}

/**
 * A fragile load's condition. `row` is its data/offers.js tier ({ shockFloorG, onePctG, breakG }).
 * `red` (FEAT-116): the share of every hit's cost protection takes off. step(g) returns the banked event `{ peakG, cost }` on the step one lands, else null.
 */
export function makeFragile (row, red = 0) {
  const floor = row.shockFloorG
  let peak = 0
  const s = {
    health: 1,
    step (g) {
      if (s.health <= 0) return null
      if (g > peak) { if (g > floor) peak = g; return null }   // still building
      if (peak > floor && (g <= floor || g < peak * EVENT_DECAY_FRAC)) {
        const cost = Math.min(s.health, shockCost(peak, row) * (1 - red))
        const peakG = peak
        peak = 0
        s.health = Math.max(0, s.health - cost)
        return { peakG, cost }
      }
      if (g <= floor) peak = 0
      return null
    },
  }
  return s
}

/** FEAT-400: a loss this big from one blow is said out loud (main.js): 10 points, the meter's 10 % tick. Hits KNOCK_MERGE_S apart are one blow. */
export const KNOCK_LOSS = 0.10
const KNOCK_MERGE_S = 0.5, KNOCK_AIR_S = 0.15   // s; all four wheels off the ground this long makes the blow that follows a landing
/**
 * What broke the load. step(dt, ev, health, mps, air) per fixed step: `ev` / `health` are makeFragile's after its own step, `mps` the truck's
 * speed, `air` no wheel touching. Returns `{ from, to, mps, landing }` once per blow that cost KNOCK_LOSS or more, else null.
 * The speed is the one the blow was met at: `fast` gives up only 10 m/s² (a hard stop), so a crash does not read 0.
 */
export function makeKnock () {
  let from = 0, left = 0, fast = 0, airS = 0, landS = 0, hit = null
  return {
    step (dt, ev, health, mps, air) {
      fast = Math.max(mps, fast - 10 * dt)
      airS = air ? airS + dt : 0
      landS = airS >= KNOCK_AIR_S ? KNOCK_MERGE_S : Math.max(0, landS - dt)
      if (ev?.cost > 0 && left <= 0) { from = health + ev.cost; left = KNOCK_MERGE_S; hit = { mps: fast, landing: landS > 0 } }
      if (left <= 0 || ((left -= dt) > 0 && health > 0)) return null
      left = 0
      return from - health >= KNOCK_LOSS - 1e-9 ? { from, to: health, ...hit } : null
    },
  }
}

const RING_STEPS = 60   // fixed steps: 1 s
/**
 * DEC-820: a piano rings on every bump, not only the ones that cost health. The same event tracker as the load's own, from
 * the g meter's bottom (JG_G0) and taking no health. step(g) returns the note on the step a bump lands, else null: `level`
 * 0..1 is the bump's height on the meter (1 = the break), `hard` is a hit past the 10 % tick. A padded `row` rings softer.
 * A light note is dropped within RING_STEPS of the last one unless it is louder, so a washboard is an odd plink, not a rattle.
 */
export function makePianoRing (row) {
  const bumps = makeFragile({ shockFloorG: JG_G0, breakG: row.breakG }, 1)
  const hardG = tenPctG(row)
  let since = RING_STEPS, last = 0
  return {
    step (g) {
      since++
      const ev = bumps.step(g)
      if (!ev) return null
      const hard = ev.peakG >= hardG, level = meterPos(ev.peakG, row.breakG)
      if (!hard && since < RING_STEPS && level <= last) return null
      since = 0; last = level
      return { hard, level }
    },
  }
}
