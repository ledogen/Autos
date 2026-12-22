/**
 * data/menu-places.js — where the main-menu truck sits, and the menu camera (FEAT-365, DEC-637).
 *
 * The world behind the main menu is the REAL world at a pinned seed (DEC-637 amends DEC-058 for the menu
 * only), built cold like any other (DEC-057), with the truck seated at (x, z) and the camera fixed on it.
 * Roads, water, trees, props and the player's quality level come with it. The roads in view are the same at
 * any road-planner radius from 100 to 1000 m (FEAT-365 measured), so the place does not move with quality.
 *
 * The owner has picked: row 0, seed 3321769050's pond from the far road's SE shoulder (DEC-711, card bug326-menu-pick-3,
 * 2026-12-13; the search: DEC-693, DEC-706, DEC-710). Rows 1..3 stay behind `?menuplace=<row>`: the earlier pick (DEC-639) and the
 * candidates FEAT-365 found with a pure-node scan of the `roamer` seed's roads, ponds and tree scatter (the menu world is a
 * free-roam world: no POIs). Rows 1..3 are clear of trees and collidable props within 6 m of the truck and within 1.5 m of the
 * camera's line to it.
 *
 *   seed     what a player would type (parseWorldSeed: text or a number)
 *   x, z     world metres (north = -Z, east = +X, as the map draws it)
 *   heading  compass degrees the truck's nose points (0 = north, 90 = east)
 *   hour     the sky clock while the menu is up (sky.js setTimeOfDay)
 */
export const MENU_PLACES = [
  // DEC-711: lane b326's far-road scan (main checkout wip/bug-326/b326c/): the truck 6.3 m off the centreline of run g:3,0,1:4,1,2,
  // wholly on the shoulder, heading up the road (it climbs ~6 deg here); water 1.0 % of the frame's right 2/3, rise 15 m, road 30 %.
  // Hour 18.0 puts the sun on the driver (left) side: sky.js sunAt(18) = azimuth 281.6, elevation 24.6; the left flank faces 307,
  // so the sun sits 34.8 deg off the flank's normal (cos 0.82 on the panel; at noon it was behind the right side, cos -0.31).
  { seed: '3321769050', x: 2410.5, z: 235.8, heading: 37, hour: 18.0, note: 'far road, SE shoulder by a pond, evening sun on the driver side' },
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
/**
 * The lens shift [mm of 35 mm film] for a W x H px window at UI zoom z (FEAT-365, DEC-647). The cut page (index.html
 * --wash-tear, 590 px at its widest (cap 604), zoomed with the UI) is fixed in px, so a fixed shift let it cover the truck's nose at
 * 1280 x 720. This keeps the truck's centre the reference frame's clearance right of the page: the reference is
 * MENU_CAM.lensShiftMm at 1600 x 900, zoom 1, and the clearance scales with the window height (the truck does: the fov is
 * vertical). three.js shifts the frustum by filmOffset / 35 of the near plane, so a fraction f of the frame width is
 * -f * 35 * 2 tan(fov / 2) * aspect mm. A wide window, where that would pull the truck left of the reference framing, keeps
 * the reference's fraction of the frame.
 */
const WASH_W_PX = 604
export function menuLensShiftMm (w, h, z = 1) {
  const k = 35 * 2 * Math.tan(MENU_CAM.fov * Math.PI / 360)
  const clear0 = (0.5 - MENU_CAM.lensShiftMm / (k * 1600 / 900)) * 1600 - WASH_W_PX
  const f = (WASH_W_PX * z + clear0 * h / 900) / w - 0.5
  return Math.min(MENU_CAM.lensShiftMm * (w / h) / (1600 / 900), -f * k * (w / h))   // never left of the reference framing (a wide window)
}
export const uiZoom = () => parseFloat(document.documentElement.style.getPropertyValue('--ui-zoom')) || 1

export function menuCamLocal (p) {
  const target = { x: -p.trackFront / 2, y: p.wheelRadius * 1.25 + MENU_CAM.rise, z: -(p.wheelbase * p.weightRear) }
  return { target, eye: { x: target.x - MENU_CAM.aside, y: target.y + MENU_CAM.up, z: target.z - MENU_CAM.ahead } }
}
