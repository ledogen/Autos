/**
 * data/menu-places.js — where the main-menu truck sits, and the menu camera (FEAT-365, DEC-637).
 *
 * The world behind the main menu is the REAL world at a pinned seed (DEC-637 amends DEC-058 for the menu
 * only), built cold like any other (DEC-057), with the truck seated at (x, z) and the camera fixed on it.
 * Roads, water, trees, props and the player's quality level come with it. The roads in view are the same at
 * any road-planner radius from 100 to 1000 m (FEAT-365 measured), so the place does not move with quality.
 *
 * The owner has picked: row 0 ("My favorite is 3930", chat 2026-12-06, DEC-639), the default. Rows 1..2 stay behind `?menuplace=<row>`.
 * They were the candidates FEAT-365 found with a pure-node scan of the
 * seed's roads, ponds and tree scatter (the menu world is a free-roam world: no POIs). All rows share ONE seed, so the menu world is one build whichever row is shown. Every row is clear
 * of trees and collidable props within 6 m of the truck and within 1.5 m of the camera's line to it.
 *
 *   seed     what a player would type (parseWorldSeed: text or a number)
 *   x, z     world metres (north = -Z, east = +X, as the map draws it)
 *   heading  compass degrees the truck's nose points (0 = north, 90 = east)
 *   hour     the sky clock while the menu is up (sky.js setTimeOfDay)
 */
export const MENU_PLACES = [
  // Parked 6-14 m off a road, parallel to it; the land falls ~5 deg away within 100 m, horizon 4 deg high: the long view.
  // (Was -108, -192: a tree stood 3.6 m from the truck, through the cab in the picture.)
  { seed: 'roamer', x: 636, z: -468, heading: 66, hour: 18.0, note: 'roadside pull-out, long view, evening' },
  // A 50 m pond (centre -576, 352) in the camera's cone, ~130 m off; the ground drops ~8 deg toward it.
  { seed: 'roamer', x: -540, z: 480, heading: 195, hour: 9.5, note: 'above a pond, morning' },
  // A road through a wood: 6-14 m off it, 30 trees within 40 m, the ground falling ~5 deg away. (Not "by a POI": free roam builds
  // no POIs, main.js onRegionLive is story's.)
  { seed: 'roamer', x: 804, z: 372, heading: 228, hour: 13.0, note: 'roadside in the trees, midday' },
]

/**
 * The menu camera, in truck-local metres: model forward = -Z, left = -X, y above the ground under the truck.
 * In front of the truck looking back at the front-left wheel, the body running away to the right, which leaves
 * the frame's left third for the menu type (the FEAT-41 shot; stage.js and main.js both aim by it).
 * CAM_RISE (FEAT-281: "slide the main menu camera up a little bit") lifts target and eye together.
 */
export const MENU_CAM = { fov: 38, lensShiftMm: -4.5, rise: 0.35, ahead: 5.9, aside: 3.1, up: 1.45 }
export function menuCamLocal (p) {
  const target = { x: -p.trackFront / 2, y: p.wheelRadius * 1.25 + MENU_CAM.rise, z: -(p.wheelbase * p.weightRear) }
  return { target, eye: { x: target.x - MENU_CAM.aside, y: target.y + MENU_CAM.up, z: target.z - MENU_CAM.ahead } }
}
