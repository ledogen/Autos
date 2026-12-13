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
  // DEC-693 CANDIDATES (BUG-326 re-pick, orchestrator 2026-12-12): water up against a hill; the owner picks from ?menuplace=4..9
  // screenshots, then the pick becomes row 0 and these go. Picked by a pure-node scan of the menu camera (lane b326,
  // wip/bug-326/b326b/menu-scan.mjs): truck 4-14 m off a road within 400 m of each loop, headings every 15 deg, rays cast
  // through the frame's right two thirds at 1600 x 900 against the carved terrain, the stream water (0.6 m over the bed)
  // and the trees; rows 1..3's clearance rules. `water` = share of those rays that land on water, `rise` = median height
  // of the ground seen above the water. The streams run 1.9 m below their banks, so a few % is what a stream shows.
  { seed: '2277446537', x: -723.7, z: 446.3, heading: 285, hour: 12.0, note: 'candidate a1: water 3.6 %, hill 74 m behind it' },
  { seed: '2277446537', x: -558.4, z: 398.5, heading: 150, hour: 12.0, note: 'candidate a2: water 3.4 %, hill 35 m behind it' },
  { seed: '2878278425', x: 527.4, z: 2290.5, heading: 150, hour: 12.0, note: 'candidate b1: water 8.5 %, hill 42 m behind it' },
  { seed: '2878278425', x: 473.8, z: 2326.5, heading: 180, hour: 12.0, note: 'candidate b2: water 6.0 %, hill 35 m behind it' },
  { seed: '287558511', x: 2739.7, z: 41.9, heading: 0, hour: 12.0, note: 'candidate c1: water 1.5 %, hill 77 m behind it' },
  { seed: '287558511', x: 2604.6, z: 26.7, heading: 300, hour: 12.0, note: 'candidate c2: water 1.1 %, hill 32 m behind it' },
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
