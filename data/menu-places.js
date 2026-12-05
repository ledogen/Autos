/**
 * data/menu-places.js — where the main-menu truck sits (FEAT-365, DEC-635).
 *
 * The menu stage (src/stage.js) builds the ground around the truck from THE world's terrain function
 * (src/terrain-height.js `height()`) for the row's seed, so a row is a real place: type the seed into
 * new game, drive to (x, z), and it is the same landform. Only the bare land is built: no roads,
 * water, trees or POIs (the stage is a second world that must keep running while the real one is
 * rebuilt, see stage.js), so a place is picked off-road.
 *
 * The owner hand-picks the scene (DEC-635: "a bespoke hand selected outdoor scene"). Rows 0..2 are
 * the three candidates FEAT-365 prepared from a terrain scan; `?menuplace=<row>` shows another row
 * for the pictures. When he picks, his row goes first.
 *
 *   seed     what a player would type (parseWorldSeed: text or a number)
 *   x, z     world metres (north = -Z, east = +X, as the map draws it)
 *   heading  compass degrees the truck's nose points (0 = north, 90 = east). The camera looks
 *            ~152 deg round from it (back-right of the truck), so that bearing is the backdrop.
 *   hour     clock time of the sun (sky.js sunAt: the Eastern Sierra on 21 June)
 */
export const MENU_PLACES = [
  // A high granite bench, the land dropping ~180 m to the south across the backdrop: the long view.
  { seed: 'pull-out', x: 2200, z: -1040, heading: 30, hour: 19.0, note: 'long view off a high bench, golden hour' },
  // A meadow basin floor, every side 200 m out at least 44 m higher: enclosed, green, noon.
  { seed: 'owens valley', x: 600, z: 1240, heading: 150, hour: 12.5, note: 'basin floor, hills all round, midday' },
  // The valley floor at the foot of a ~250 m rise that fills the backdrop: a mountain wall, morning.
  { seed: 'bishop', x: 200, z: -440, heading: 60, hour: 8.0, note: 'valley floor under a mountain wall, morning' },
]
