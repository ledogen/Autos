// FEAT-332 (DEC-519): the game is set in California, so every distance and speed the player READS is miles / feet / mph.
// Internal units, saves and the run log stay metric; convert only here, at the display edge. Pure, no imports.

export const M_PER_MI = 1609.344
export const FT_PER_M = 3.28084
export const MPS_TO_MPH = 2.23694
export const NM_TO_LBFT = 0.737562   // FEAT-189: the shop's dyno sheet reads torque in lb·ft…
export const KW_TO_HP = 1 / 0.745700  // …and power in hp (mechanical horsepower, 745.7 W)

/**
 * Metres → "0.4 mi", or feet below 0.1 mi ("340 ft"). [DEFAULT] the 0.1 mi switch and the 10 ft rounding step are the
 * agent's proposal, not the owner's ruling. `ftStep` is the feet rounding (10 for a HUD that updates every frame, 1 for a
 * short measured throw).
 */
export function formatDistance (m, { ftStep = 10 } = {}) {
  return m / M_PER_MI < 0.1 ? `${Math.round(m * FT_PER_M / ftStep) * ftStep} ft` : `${(m / M_PER_MI).toFixed(1)} mi`
}
