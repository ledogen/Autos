// FEAT-332 (DEC-519): the game is set in California, so every distance and speed the player READS is miles / feet / mph.
// Internal units, saves and the run log stay metric; convert only here, at the display edge. Pure, no imports.

export const M_PER_MI = 1609.344
export const FT_PER_M = 3.28084
export const NM_TO_LBFT = 0.737562   // FEAT-189: the shop's dyno sheet reads torque in lb·ft…
export const KW_TO_HP = 1 / 0.745700  // …and power in hp (mechanical horsepower, 745.7 W)

// FEAT-408 (DEC-743): ONE menu setting, imperial (default, DEC-519) or metric, applies to every number the player reads.
// main.js calls setUnits() at boot and on change; every display goes through the formatters below. Nothing else converts.
let _sys = 'imperial'
export function setUnits (sys) { _sys = sys === 'metric' ? 'metric' : 'imperial' }
export const isMetric = () => _sys === 'metric'

export const MPS_TO_MPH = 2.23694
export const KG_TO_LB = 2.20462
export const L_PER_GAL = 3.78541

/**
 * Meters -> "0.4 mi" or feet below 0.1 mi ("340 ft"); metric "1.5 km" or meters below 100 m. [DEFAULT] the 0.1 mi switch and the
 * rounding step are the agent's proposal, not the owner's ruling. `ftStep` is the feet/meters rounding (10 for a HUD that
 * updates every frame, 1 for a short measured throw).
 */
export function formatDistance (m, { ftStep = 10 } = {}) {
  if (_sys === 'metric') return m < 100 ? `${Math.round(m / ftStep) * ftStep} m` : `${(m / 1000).toFixed(1)} km`
  return m / M_PER_MI < 0.1 ? `${Math.round(m * FT_PER_M / ftStep) * ftStep} ft` : `${(m / M_PER_MI).toFixed(1)} mi`
}

/** m/s -> the speed number in the chosen system (mph or km/h), unrounded. */
export const speedValue = (mps) => mps * (_sys === 'metric' ? 3.6 : MPS_TO_MPH)
export const speedUnit = () => _sys === 'metric' ? 'km/h' : 'mph'
/** m/s -> "45 mph" / "72 km/h". */
export const formatSpeed = (mps) => `${Math.round(speedValue(mps))} ${speedUnit()}`
/** A speed given in mph (the damage tables are authored in mph) -> the chosen system's string. */
export const formatMph = (mph) => formatSpeed(mph / MPS_TO_MPH)

/** kg -> "200 kg" / "441 lb". */
export const formatMass = (kg) => _sys === 'metric' ? `${Math.round(kg)} kg` : `${Math.round(kg * KG_TO_LB)} lb`
/** US gallons -> "7.2 gal" / "27.3 L". */
export const formatVolume = (gal, dp = 1) => _sys === 'metric' ? `${(gal * L_PER_GAL).toFixed(dp)} L` : `${gal.toFixed(dp)} gal`
/** FEAT-103: the eight words for a bearing, clockwise from north (0° = −Z, the map's up). */
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
/** The compass word for a direction on the ground (0,−1 = north, the map's up). */
export const bearingWord = (dx, dz) => COMPASS[Math.round((Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360 / 45) % 8]
/** A price per US gallon -> the "$/gal" or "$/L" per-unit string body (number only, no $). */
export const pricePerVolume = (perGal) => _sys === 'metric' ? `${(perGal / L_PER_GAL).toFixed(2)}/L` : `${perGal.toFixed(2)}/gal`
/** Dyno sheet: [value, unit] for power from kW and torque from N·m. */
export const powerOf = (kW) => _sys === 'metric' ? [kW, 'kW'] : [kW * KW_TO_HP, 'hp']
export const torqueOf = (nm) => _sys === 'metric' ? [nm, 'N·m'] : [nm * NM_TO_LBFT, 'lb·ft']
