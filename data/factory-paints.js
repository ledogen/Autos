// data/factory-paints.js — FEAT-241: the seven factory paints a story run's truck is rolled with.
// Ford 2002 Ranger exterior paint names + Ford paint codes, WRITTEN FROM MEMORY (no photo/chart was checked: the owner's
// contact sheet is the check; a wrong name/code is a one-line edit here); `hex` is the flat art-style colour (ART-STYLE.md), a VEHICLE
// paint (data), not a UI colour. The roll lives in main.js (the run's `paint` id is saved); this file is pure data.

export const FACTORY_PAINTS = [
  { id: 'blue',      name: 'Medium Wedgewood Blue', code: 'WE', hex: '#3f6a94' },
  { id: 'green',     name: 'Estate Green',     code: 'FM', hex: '#2d4a3a' },
  { id: 'red',       name: 'Bright Red',       code: 'E4', hex: '#b3211f' },   // Ford E4 Vermillion/Bright Red family
  { id: 'black',     name: 'Black',            code: 'UA', hex: '#1c1c1e' },
  { id: 'silver',    name: 'Silver Frost',     code: 'CZ', hex: '#aeb3b8' },   // Silver Frost Metallic
  { id: 'champagne', name: 'Harvest Gold',     code: 'EK', hex: '#c8b27c' },   // champagne-toned gold of the year
  { id: 'white',     name: 'Oxford White',     code: 'YZ', hex: '#ecebe4' },
]

/** Roll one paint id; `rng` is any () => [0,1) source. */
export const rollPaint = (rng) => FACTORY_PAINTS[Math.min(FACTORY_PAINTS.length - 1, Math.floor(rng() * FACTORY_PAINTS.length))].id

/** The flat hex of paint `id`, or null (unknown / no paint: the caller keeps today's colour). */
export const paintHex = (id) => FACTORY_PAINTS.find(p => p.id === id)?.hex ?? null
