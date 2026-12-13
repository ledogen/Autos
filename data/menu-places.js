/**
 * data/menu-places.js — where the main-menu truck sits, and the menu camera (FEAT-365, DEC-637).
 *
 * The world behind the main menu is the REAL world at a pinned seed (DEC-637 amends DEC-058 for the menu
 * only), built cold like any other (DEC-057), with the truck seated at (x, z) and the camera fixed on it.
 * Roads, water, trees, props and the player's quality level come with it. The roads in view are the same at
 * any road-planner radius from 100 to 1000 m (FEAT-365 measured), so the place does not move with quality.
 *
 * The owner has picked: row 0, the owner's own place capture beside the hillside short circuit (chat 2026-12-06, DEC-646; the
 * same seed as that scenario, data/scenarios.js). Rows 1..3 stay behind `?menuplace=<row>`: the earlier pick (DEC-639) and the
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
  // The owner's capture (autos-capture-1796626290905, 2026-12-06): truck at 1278.5, -611.1, quaternion yaw 153.2 deg = heading 207,
  // the sky at 12:00 as captured. The circuit's centre (1324, -570) is 60 m off.
  { seed: '3536081374', x: 1278.5, z: -611.1, heading: 207, hour: 12.0, note: 'hillside by the short circuit, midday (owner capture)' },
  // Parked 6-14 m off a road, parallel to it; the land falls ~5 deg away within 100 m, horizon 4 deg high: the long view.
  // (Was -108, -192: a tree stood 3.6 m from the truck, through the cab in the picture.)
  { seed: 'roamer', x: 636, z: -468, heading: 66, hour: 18.0, note: 'roadside pull-out, long view, evening' },
  // A 50 m pond (centre -576, 352) in the camera's cone, ~130 m off; the ground drops ~8 deg toward it.
  { seed: 'roamer', x: -540, z: 480, heading: 195, hour: 9.5, note: 'above a pond, morning' },
  // A road through a wood: 6-14 m off it, 30 trees within 40 m, the ground falling ~5 deg away. (Not "by a POI": free roam builds
  // no POIs, main.js onRegionLive is story's.)
  { seed: 'roamer', x: 804, z: 372, heading: 228, hour: 13.0, note: 'roadside in the trees, midday' },
  // DEC-693 + DEC-706 CANDIDATES (BUG-326 re-pick, 2026-12-13): a pond with ground rising behind it, the truck on the shoulder
  // (4-5.5 m off the centreline, heading along the road). The owner picks from ?menuplace=4..9 screenshots, then the pick becomes
  // row 0 and these go. Found by lane b326 (main checkout wip/bug-326/b326b/): pond-prefilter over 96 random seeds (a road within
  // 60 m of a pond, ground rising behind it), then shoulder-scan around the best 32 ponds with the menu camera (MENU_CAM at
  // 1600 x 900), rays through the frame's right two thirds. `water` = share of rays that reach the pond surface in line of sight
  // (streams are not counted: sunk 1.9 m under their banks, they don't read); floors 3 % of rays and 20 % of columns. `cols` =
  // share of columns with water, `rise` = median height of the ground seen above the water. The clear lake frame (seed
  // 2878278425, 527.4, 2290.5, heading 150, off road) scores water 8.5 %, cols 41 %, rise 42 m. `loop` = the nearest closed road
  // loop: none under 800 m round lies within 1.2 km of any of these.
  { seed: '3566969674', x: 746.2, z: -271.1, heading: 180, hour: 12.0, note: 'shoulder by a pond: water 6.7 %, cols 78 %, rise 15 m; loop 2.7 km round, 1.1 km off' },
  { seed: '1652321812', x: 1656.2, z: -901.2, heading: 269, hour: 12.0, note: 'shoulder by a pond: water 4.0 %, cols 59 %, rise 17 m; loop 1.8 km round, 1.1 km off' },
  { seed: '1040074958', x: -292.8, z: 2502.7, heading: 109, hour: 12.0, note: 'shoulder by a pond: water 4.0 %, cols 48 %, rise 16 m; loop 3.0 km round, 1.5 km off' },
  { seed: '2154342783', x: -1401, z: -630.3, heading: 238, hour: 12.0, note: 'shoulder by a pond: water 3.9 %, cols 44 %, rise 15 m; loop 2.3 km round, 1.7 km off' },
  { seed: '153908232', x: -717.9, z: 1992.8, heading: 301, hour: 12.0, note: 'shoulder by a pond: water 3.0 %, cols 45 %, rise 18 m; loop 2.8 km round, 1.1 km off' },
  { seed: '3321769050', x: 2356.7, z: 282.6, heading: 346, hour: 12.0, note: 'shoulder by a pond: water 6.0 %, cols 61 %, rise 7 m; loop 2.3 km round, 1.4 km off' },
  // DEC-710 CANDIDATES: row 9's pond from the FAR road (run g:3,0,1:4,1,2, NE out of the junction 17 m ahead of row 9; row 9's
  // own road filled 39 % of the frame). The truck 6.3 m off the centreline, wholly off the 5 m ribbon, inside the 2.5 m shoulder,
  // heading up the road (it climbs 5-9 deg here). Scored as rows 4..9 plus `road` = share of the same rays landing on a ribbon
  // (row 9: 42 %) and the four-wheel stance off the ground (pitch nose-up / roll). SE = the pond side: the camera stands on the
  // road, so the road shows; NW = the far side: almost no road, less water. Lane b326, main checkout wip/bug-326/b326c/.
  { seed: '3321769050', x: 2396.2, z: 255.0, heading: 37, hour: 12.0, note: 'far road, SE shoulder: water 3.3 %, cols 48 %, rise 8 m, road 31 %; pitch 8.5, roll 1.5' },
  { seed: '3321769050', x: 2405.7, z: 242.2, heading: 37, hour: 12.0, note: 'far road, SE shoulder: water 2.3 %, cols 42 %, rise 9 m, road 32 %; pitch 7.6, roll 1.5' },
  { seed: '3321769050', x: 2410.5, z: 235.8, heading: 37, hour: 12.0, note: 'far road, SE shoulder: water 1.0 %, cols 28 %, rise 15 m, road 30 %; pitch 5.8, roll 2.1' },
  { seed: '3321769050', x: 2405.1, z: 221.8, heading: 37, hour: 12.0, note: 'far road, NW shoulder: water 0.9 %, cols 31 %, rise 13 m, road 3 %; pitch 6.7, roll 0.5' },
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
