// INFRA-19: the HUD colour tables, moved verbatim out of the simulation modules (day.js, economy.js) so a colour
// edit selects only the gates that read colours. Presentation only: no simulation module may import this file.

/** Rank colours (DEC-559, replacing DESIGN.md's white A): S blue, then A·B·C·D = olive · mustard · orange · red, the Roamer palette. */
export const RANK_COLOR = { D: '#C4302A', C: '#B5622A', B: '#A8862A', A: '#556B1C', S: '#2F6FA8' }

/**
 * Deprivation-stage colours: the sleep slider and the energy scroller wear the stage. FEAT-342 (DEC-558): the Roamer
 * ramp, olive → mustard → orange → red, the same escalation as the rank scroller (RANK_COLOR). White text
 * sits on every one of them.
 */
export const STAGE_COLOR = { rested: '#556B1C', sleepy: '#A8862A', tired: '#B5622A', exhausted: '#C4302A' }

/**
 * FEAT-198: the hunger words' colours (the hunger scroller), on the same ramp as STAGE_COLOR so no new hex enters the
 * UI: fed is olive, content mustard, peckish orange, hungry red (DEC-558).
 */
export const HUNGER_COLOR = {
    stuffed: STAGE_COLOR.rested, full: STAGE_COLOR.rested, content: STAGE_COLOR.sleepy,
    peckish: STAGE_COLOR.tired, hungry: STAGE_COLOR.exhausted,
}

/** The tint behind a part's icon, per rarity (owner, 2026-10-20: gray, green, blue, orange). Moved from data/parts.js. */
export const RARITY_COLOR = { common: '#8a929b', uncommon: '#4fa35a', rare: '#3f7fd6', legendary: '#e0892c' }
