// INFRA-19: the HUD colour tables, moved verbatim out of the simulation modules (day.js, economy.js) so a colour
// edit selects only the gates that read colours. Presentation only: no simulation module may import this file.

/** Rank colours, ratified: D·C·B·A·S = red·orange·yellow·white·blue (DESIGN.md). */
export const RANK_COLOR = { D: '#ff5a4e', C: '#ff9f43', B: '#ffdc3c', A: '#ffffff', S: '#5ab6ff' }

/**
 * Deprivation-stage colours (owner, 2026-08-02): the sleep slider + energy meter wear the stage.
 * sleepy/tired/exhausted deliberately reuse the ratified rank hexes for B/C/D (economy.js
 * RANK_COLOR — yellow/orange/red mean the same escalation everywhere); rested is green
 * (owner, 2026-08-02 — was white for a day; green reads "healthy" on the energy meter).
 */
export const STAGE_COLOR = { rested: '#7ed957', sleepy: '#ffdc3c', tired: '#ff9f43', exhausted: '#ff5a4e' }

/**
 * FEAT-198: the hunger words' colours (the energy box's hunger line and bar), on the same escalation ramp as
 * STAGE_COLOR so no new hex enters the UI: fed is green, peckish yellow, hungry orange.
 */
export const HUNGER_COLOR = {
    stuffed: STAGE_COLOR.rested, full: STAGE_COLOR.rested, content: STAGE_COLOR.rested,
    peckish: STAGE_COLOR.sleepy, hungry: STAGE_COLOR.tired,
}

/** The tint behind a part's icon, per rarity (owner, 2026-10-20: gray, green, blue, orange). Moved from data/parts.js. */
export const RARITY_COLOR = { common: '#8a929b', uncommon: '#4fa35a', rare: '#3f7fd6', legendary: '#e0892c' }
